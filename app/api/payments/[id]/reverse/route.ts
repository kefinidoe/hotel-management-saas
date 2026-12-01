import { assertFolioFinancialNumbers, assertFolioFinancialLinks, InvalidFinancialNumericError, InvalidFinancialLinkError } from "@/lib/financial-numeric-integrity";
import { advanceFinancialRevisionForFolio } from "@/lib/financial-revision";
import { createHash, randomUUID } from "node:crypto";
import { prepareReversalCapability, SettlementCapabilityUnavailable } from "@/lib/financial-settlement-capability";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { recordAudit } from "@/lib/audit";
import { validateFinancialMutation, validateIdempotencyKey } from "@/lib/financial-mutation-validation";

const reversalSchema = z.strictObject({ reason: z.string().trim().min(5).max(2000), idempotencyKey: z.string().trim().min(4).max(128) });
class ReversalError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;
  const expectedHotel = req.headers.get("x-expected-hotel-id");
  const expectedActor = req.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== tenant.hotelId) || (expectedActor && expectedActor !== tenant.userId)) {
    return NextResponse.json({ error: "The active hotel or user changed. Refresh before retrying this reversal.", code: "TENANT_CONTEXT_MISMATCH", outcome: "UNKNOWN" }, { status: 409 });
  }
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "FOLIOS");
  if (blocked) return blocked;
  const parsed = await validateFinancialMutation(req, reversalSchema, { id });
  if (parsed.response) return parsed.response;
  const reason = parsed.data.reason.trim();
  const key = parsed.data.idempotencyKey.trim();
  const invalidKey = validateIdempotencyKey(key, "payment");
  if (invalidKey) return invalidKey;
  const hotelId = tenant.hotelId;
  const fingerprint = createHash("sha256").update(JSON.stringify({ scope: "payment-reversal-v1", hotelId, id, reason })).digest("hex");

  try {
    const result = await prisma.$transaction(async (tx) => {
      const lockKey = `hotel-${hotelId}-reservation-create`;
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;
      const original = await tx.payment.findUnique({ where: { id_hotelId: { id, hotelId } }, include: { folio: true } });
      if (!original) throw new ReversalError("Payment not found.", 404);
      await assertFolioFinancialNumbers(tx, hotelId, { folioId: original.folioId });
      await assertFolioFinancialLinks(tx, hotelId, { folioId: original.folioId });
      const priorKey = await tx.payment.findUnique({ where: { hotelId_idempotencyKey: { hotelId, idempotencyKey: key } } });
      if (priorKey) {
        if (priorKey.requestFingerprint !== fingerprint || priorKey.reversalOfId !== original.id || priorKey.cashierId !== tenant.userId) {
          throw new ReversalError("Idempotency key was previously used for a different request.", 409);
        }
        if (priorKey.status !== "COMPLETED" || original.status !== "COMPLETED" || original.reversalOfId !== null || original.amount.lte(0) || priorKey.folioId !== original.folioId || priorKey.paymentMethodId !== original.paymentMethodId || !priorKey.amount.equals(original.amount.negated()) || priorKey.reference !== null || priorKey.reversalReason !== reason) {
          throw new ReversalError("The existing reversal is inconsistent. Reconcile it before retrying.", 409);
        }
        const audits = await tx.auditLog.findMany({ where: { hotelId, action: "PAYMENT_REVERSED", entity: "Payment", entityId: priorKey.id }, select: { metadata: true, userId: true }, take: 2 });
        const metadata = audits[0]?.metadata;
        if (audits.length !== 1 || audits[0].userId !== tenant.userId || !metadata || typeof metadata !== "object" || Array.isArray(metadata) || metadata.originalPaymentId !== original.id || metadata.folioId !== original.folioId || metadata.reason !== reason || metadata.amount !== priorKey.amount.toFixed(2)) throw new ReversalError("The existing reversal audit is inconsistent. Reconcile it before retrying.", 409);
        return { id: priorKey.id, replay: true, folioId: original.folioId, closed: original.folio.isClosed };
      }
      if (original.reversalOfId || original.amount.lte(0) || original.status !== "COMPLETED") {
        throw new ReversalError("Only an original completed payment can be reversed.", 409);
      }
      const existing = await tx.payment.findFirst({ where: { hotelId, reversalOfId: original.id }, select: { id: true } });
      if (existing) throw new ReversalError("This payment has already been reversed.", 409);
      // Refund storage is not yet deployed. Detect it rather than trusting a
      // feature flag: once present, an unavailable/incompatible table must fail
      // closed, including when a rollout is only partially configured. The
      // shared hotel advisory lock above is also used by the refund coordinator.
      const refundTable = await tx.$queryRaw<Array<{ name: string | null }>>`SELECT to_regclass('"RefundOperation"')::text AS name`;
      if (refundTable.length !== 1) throw new Error("Could not establish refund schema state.");
      if (refundTable[0].name !== null) {
        const conflicts = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "RefundOperation"
          WHERE "hotelId" = ${hotelId} AND "folioId" = ${original.folioId}
            AND (state IS DISTINCT FROM 'FAILED' OR "verifiedNoDisbursement" IS DISTINCT FROM true)
          LIMIT 1`;
        if (conflicts.length > 0) throw new ReversalError("This folio has a refund that is reserved, uncertain or already completed. Reconcile it before attempting a reversal.", 409);
      }
      // A closed-folio correction and a legacy reversal have not yet received
      // an approved shared accounting policy. If the proposed table exists,
      // conservatively reject a new reversal on an adjusted folio. As with the
      // refund guard, absence is compatible with today's uninstalled schema;
      // an incompatible present table fails the transaction closed. Replays of
      // an already committed reversal are handled above.
      const adjustmentTable = await tx.$queryRaw<Array<{ name: string | null }>>`SELECT to_regclass('"FolioAdjustment"')::text AS name`;
      if (adjustmentTable.length !== 1) throw new Error("Could not establish adjustment schema state.");
      if (adjustmentTable[0].name !== null) {
        const adjustments = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "FolioAdjustment" WHERE "hotelId"=${hotelId} AND "folioId"=${original.folioId} LIMIT 1`;
        if (adjustments.length) throw new ReversalError("This folio has a correction. Review its accounting before attempting a reversal.", 409);
      }
      const sum = await tx.payment.aggregate({ where: { hotelId, folioId: original.folioId, status: "COMPLETED" }, _sum: { amount: true } });
      const paid = sum._sum.amount ?? new Prisma.Decimal(0);
      const paidAfter = paid.minus(original.amount);
      if (paidAfter.lt(0)) throw new ReversalError("This reversal would make the total paid negative.", 409);
      const charges = await tx.folioItem.aggregate({ where: { folioId: original.folioId, folio: { hotelId } }, _sum: { total: true } });
      const balanceAfter = (charges._sum.total ?? new Prisma.Decimal(0)).minus(paidAfter);
      const reversalId = randomUUID();
      await prepareReversalCapability(tx, {paymentId:reversalId, hotelId, actorId:tenant.userId, folioId:original.folioId,
        methodId:original.paymentMethodId, amount:original.amount.negated().toFixed(2), originalId:original.id, reason,
        idempotencyKey:key, requestFingerprint:fingerprint});
      const reversed = await tx.payment.create({ data: {
        id: reversalId, hotelId, folioId: original.folioId, paymentMethodId: original.paymentMethodId,
        amount: original.amount.negated(), reference: null, reversalOfId: original.id,
        reversalReason: reason, idempotencyKey: key, requestFingerprint: fingerprint,
        status: "COMPLETED", cashierId: tenant.userId,
      } });
      await advanceFinancialRevisionForFolio(tx, hotelId, original.folioId);
      await recordAudit({ hotelId, userId: tenant.userId, action: "PAYMENT_REVERSED", entity: "Payment", entityId: reversed.id,
        metadata: { originalPaymentId: original.id, folioId: original.folioId, reason, amount: reversed.amount.toFixed(2), folioWasClosed: original.folio.isClosed, balanceAfter: balanceAfter.toFixed(2) } }, tx, { strict: true });
      // Do not rely on Prisma propagating a deferred constraint failure at COMMIT.
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
      return { id: reversed.id, replay: false, folioId: original.folioId, closed: original.folio.isClosed };
    }, { isolationLevel: "Serializable", timeout: 10_000 });
    return NextResponse.json(result, { status: result.replay ? 200 : 201 });
  } catch (error) {
    if (error instanceof SettlementCapabilityUnavailable) return NextResponse.json({ error: "Signed financial authorization is unavailable." }, { status: 503 });
    if ((error instanceof InvalidFinancialNumericError || error instanceof InvalidFinancialLinkError)) return NextResponse.json({ error: "Folio contains invalid financial amounts or links. Investigate before reversing payment." }, { status: 409 });
    if (error instanceof ReversalError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return NextResponse.json({ error: "The payment changed or was reversed concurrently. Refresh and retry using the same idempotency key." }, { status: 409 });
    }
    console.error("Payment reversal failed:", error);
    return NextResponse.json({ error: "Could not reverse the payment." }, { status: 500 });
  }
}
