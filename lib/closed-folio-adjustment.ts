import { prepareCorrectionCapability } from "@/lib/financial-settlement-capability";
import { checkedAdjustmentHistory } from "./closed-folio-adjustment-evidence";
import { assertFolioFinancialNumbers, assertFolioFinancialLinks } from "@/lib/financial-numeric-integrity";
import { Prisma, type PrismaClient } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { advanceFinancialRevisionForFolio } from "@/lib/financial-revision";
import { hasRole } from "@/lib/permissions";
import { ROLE_GROUPS } from "@/lib/authz";
import type { TenantContext } from "@/lib/tenant-context";

// The route enforces origin, active tenant, entitlement and authenticated session.
// This records ledger corrections, NOT a refund or a provider disbursement.
const inputSchema = z.strictObject({
  folioId: z.string().trim().min(1).max(200).refine(value => !/[\x00-\x1f\x7f]/.test(value)), sourceItemId: z.string().trim().min(1).max(200).refine(value => !/[\x00-\x1f\x7f]/.test(value)),
  direction: z.enum(["REDUCE_DEBT", "REDUCE_CREDIT"]),
  amount: z.string().regex(/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/),
  reason: z.string().trim().min(5).max(2000).refine(value => !/[\x00-\x1f\x7f]/.test(value)), idempotencyKey: z.string().trim().min(4).max(128).refine(value => !/[\x00-\x1f\x7f]/.test(value)),
});
export class ClosedAdjustmentError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export async function recordClosedFolioAdjustment(db: PrismaClient, tenant: TenantContext, input: unknown) {
  if (!hasRole(tenant.role, ROLE_GROUPS.MANAGEMENT)) throw new ClosedAdjustmentError("Management role required.", 403);
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) throw new ClosedAdjustmentError("Invalid adjustment request.", 400);
  const request = parsed.data;
  const amount = new Prisma.Decimal(request.amount);
  if (amount.lte(0)) throw new ClosedAdjustmentError("Amount must be positive.", 400);
  const canonicalAmount = amount.toFixed(2);
  const fingerprint = createHash("sha256").update(JSON.stringify(["closed-folio-adjustment-v1", tenant.hotelId, tenant.userId, request.folioId, request.sourceItemId, request.direction, canonicalAmount, request.reason])).digest("hex");
  return db.$transaction(async tx => {
    const lockKey = `hotel-${tenant.hotelId}-reservation-create`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text`;
    await assertFolioFinancialNumbers(tx, tenant.hotelId, { folioId: request.folioId });
    await assertFolioFinancialLinks(tx, tenant.hotelId, { folioId: request.folioId });
    const corrupt = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "FolioAdjustment" WHERE "hotelId"=${tenant.hotelId} AND ("folioId"=${request.folioId} OR "idempotencyKey"=${request.idempotencyKey}) AND amount::text IN ('NaN','Infinity','-Infinity') LIMIT 1`;
    if (corrupt.length) throw new ClosedAdjustmentError("Adjustment records contain invalid amounts. Investigate before continuing.", 409);
    try { await checkedAdjustmentHistory(tx, tenant.hotelId, request.folioId); }
    catch { throw new ClosedAdjustmentError("Adjustment history is inconsistent. Manual investigation is required.", 409); }
    const previous = await tx.$queryRaw<Array<{ id: string; fingerprint: string; folioId: string; sourceItemId: string; postingItemId: string; actorId: string; amount: Prisma.Decimal; postingTotal: Prisma.Decimal | null; sourceTotal: Prisma.Decimal | null; isClosed: boolean | null }>>`
      SELECT a.id, a."requestFingerprint" AS fingerprint, a."folioId", a."sourceItemId", a."postingItemId", a."actorId", a.amount,
        posting.total AS "postingTotal", source.total AS "sourceTotal", f."isClosed"
      FROM "FolioAdjustment" a
      LEFT JOIN "Folio" f ON f.id=a."folioId" AND f."hotelId"=a."hotelId"
      LEFT JOIN "FolioItem" posting ON posting.id=a."postingItemId" AND posting."folioId"=a."folioId"
      LEFT JOIN "FolioItem" source ON source.id=a."sourceItemId" AND source."folioId"=a."folioId"
      WHERE a."hotelId"=${tenant.hotelId} AND a."idempotencyKey"=${request.idempotencyKey}`;
    if (previous.length) {
      const prior = previous[0];
      if (previous.length !== 1 || prior.fingerprint !== fingerprint || prior.actorId !== tenant.userId || prior.folioId !== request.folioId || prior.sourceItemId !== request.sourceItemId) throw new ClosedAdjustmentError("Idempotency key conflicts with another request.", 409);
      const signed = request.direction === "REDUCE_DEBT" ? amount.negated() : amount;
      if (!prior.isClosed || !prior.postingTotal || !prior.sourceTotal || !prior.amount.equals(signed) || !prior.postingTotal.equals(signed) || prior.sourceItemId === prior.postingItemId || (request.direction === "REDUCE_DEBT" ? prior.sourceTotal.lte(0) : prior.sourceTotal.gte(0)) || prior.sourceTotal.abs().lt(amount)) throw new ClosedAdjustmentError("Stored adjustment is inconsistent. Manual investigation is required.", 409);
      const audits = await tx.auditLog.findMany({ where: { hotelId: tenant.hotelId, userId: tenant.userId, action: "CLOSED_FOLIO_ADJUSTED", entity: "FolioAdjustment", entityId: prior.id }, select: { id: true, metadata: true }, take: 2 });
      const metadata = audits[0]?.metadata;
      if (audits.length !== 1 || !metadata || typeof metadata !== "object" || Array.isArray(metadata) || metadata.folioId !== prior.folioId || metadata.sourceItemId !== prior.sourceItemId || metadata.postingItemId !== prior.postingItemId || metadata.amount !== signed.toFixed(2) || metadata.reason !== request.reason || metadata.direction !== request.direction) throw new ClosedAdjustmentError("Stored adjustment audit is inconsistent. Manual investigation is required.", 409);
      return { id: prior.id, folioId: prior.folioId, postingItemId: prior.postingItemId, replay: true };
    }
    const folio = await tx.folio.findUnique({ where: { id_hotelId: { id: request.folioId, hotelId: tenant.hotelId } }, include: {
      items: { select: { id: true, total: true } }, payments: { where: { hotelId: tenant.hotelId, status: "COMPLETED" }, select: { amount: true } },
    } });
    if (!folio) throw new ClosedAdjustmentError("Folio not found.", 404);
    if (!folio.isClosed) throw new ClosedAdjustmentError("A closed folio is required.", 409);
    const source = folio.items.find(item => item.id === request.sourceItemId);
    if (!source) throw new ClosedAdjustmentError("Original charge not found in this folio.", 404);
    // A prior adjustment is not an original source: no correction chains.
    const priorSource = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "FolioAdjustment" WHERE "hotelId"=${tenant.hotelId} AND "postingItemId"=${source.id}`;
    if (priorSource.length) throw new ClosedAdjustmentError("An adjustment cannot be corrected as an original charge.", 409);
    const sourceTotal = new Prisma.Decimal(source.total);
    if ((request.direction === "REDUCE_DEBT" && sourceTotal.lte(0)) || (request.direction === "REDUCE_CREDIT" && sourceTotal.gte(0))) throw new ClosedAdjustmentError("The source entry has the wrong sign for this correction.", 409);
    // Automated refunds are out of scope. Absence of the old proposal table is
    // normal; if it exists, do not ignore any historic or uncertain operation.
    // A present but incompatible table still fails closed in the transaction.
    const refundTable = await tx.$queryRaw<Array<{ name: string | null }>>`SELECT to_regclass('"RefundOperation"')::text AS name`;
    if (refundTable.length !== 1) throw new ClosedAdjustmentError("Cannot establish prior financial operation state.", 409);
    if (refundTable[0].name !== null) {
      const reserved = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "RefundOperation" WHERE "hotelId"=${tenant.hotelId} AND "folioId"=${folio.id} AND (state IS DISTINCT FROM 'FAILED' OR "verifiedNoDisbursement" IS DISTINCT FROM true) LIMIT 1`;
      if (reserved.length) throw new ClosedAdjustmentError("Resolve prior refund records before making an adjustment.", 409);
    }
    // Until a shared correction/reversal accounting policy is approved, do
    // not mix a new correction with any prior reversal on the same folio.
    // The actual reversal handler uses the same lock and reciprocal guard.
    const reversal = await tx.payment.findFirst({ where: { hotelId: tenant.hotelId, folioId: folio.id, reversalOfId: { not: null } }, select: { id: true } });
    if (reversal) throw new ClosedAdjustmentError("Review existing payment reversals before making a correction.", 409);
    const sums = await tx.$queryRaw<Array<{ corrected: Prisma.Decimal }>>`SELECT COALESCE(SUM(ABS(amount)),0) AS corrected FROM "FolioAdjustment" WHERE "hotelId"=${tenant.hotelId} AND "folioId"=${folio.id} AND "sourceItemId"=${source.id}`;
    if (amount.plus(sums[0].corrected).gt(sourceTotal.abs())) throw new ClosedAdjustmentError("Correction exceeds the remaining original charge.", 409);
    const chargeTotal = folio.items.reduce((total, item) => total.plus(item.total), new Prisma.Decimal(0));
    const paid = folio.payments.reduce((total, payment) => total.plus(payment.amount), new Prisma.Decimal(0));
    const balance = chargeTotal.minus(paid);
    if (request.direction === "REDUCE_DEBT" && (balance.lte(0) || amount.gt(balance))) throw new ClosedAdjustmentError("Correction exceeds outstanding debt.", 409);
    if (request.direction === "REDUCE_CREDIT" && (balance.gte(0) || amount.gt(balance.abs()))) throw new ClosedAdjustmentError("Correction exceeds available credit.", 409);
    const signed = request.direction === "REDUCE_DEBT" ? amount.negated() : amount;
    // The posting FK is deferred: reserve the correction identity first so the
    // database can reject unrelated new entries on an already closed folio.
    const id = randomUUID(), postingId = randomUUID();
    await prepareCorrectionCapability(tx, { correctionId:id, hotelId:tenant.hotelId, actorId:tenant.userId, folioId:folio.id,
      sourceId:source.id, postingId, amount:signed.toFixed(2), reason:request.reason,
      idempotencyKey:request.idempotencyKey, requestFingerprint:fingerprint });
    await tx.$executeRaw`INSERT INTO "FolioAdjustment" (id,"hotelId","folioId","sourceItemId","postingItemId",amount,reason,"actorId","idempotencyKey","requestFingerprint") VALUES (${id},${tenant.hotelId},${folio.id},${source.id},${postingId},${signed},${request.reason},${tenant.userId},${request.idempotencyKey},${fingerprint})`;
    const posting = await tx.folioItem.create({ data: { id: postingId, folioId: folio.id, type: request.direction === "REDUCE_DEBT" ? "DISCOUNT" : "OTHER_SERVICE", description: `Closed folio correction: ${request.reason}`, quantity: 1, unitPrice: amount, taxRate: 0, total: signed } });
    await advanceFinancialRevisionForFolio(tx, tenant.hotelId, folio.id);
    await recordAudit({ hotelId: tenant.hotelId, userId: tenant.userId, action: "CLOSED_FOLIO_ADJUSTED", entity: "FolioAdjustment", entityId: id, metadata: { folioId: folio.id, sourceItemId: source.id, postingItemId: posting.id, direction: request.direction, amount: signed.toFixed(2), reason: request.reason, balanceBefore: balance.toFixed(2), balanceAfter: balance.plus(signed).toFixed(2) } }, tx, { strict: true });
    // Force deferred posting/audit checks before Prisma returns the transaction result.
    await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
    return { id, folioId: folio.id, postingItemId: posting.id, replay: false };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 10_000 });
}
