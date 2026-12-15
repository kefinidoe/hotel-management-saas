import { prepareSettlementCapability, SettlementCapabilityUnavailable } from "@/lib/financial-settlement-capability";
import { assertFolioFinancialNumbers, assertFolioFinancialLinks, InvalidFinancialNumericError, InvalidFinancialLinkError } from "@/lib/financial-numeric-integrity";
import { advanceFinancialRevisionForFolio } from "@/lib/financial-revision";
import { validateIdempotencyKey, validateFinancialMutation, paymentSchema } from "@/lib/financial-mutation-validation";
import { createHash, randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { paymentReferenceExists } from "@/lib/payment-reference";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { financialJsonTotals, FinancialPrecisionError, folioTotalsExact } from "@/lib/billing";

class PaymentError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

type PaymentRequest = {
  hotelId: string;
  folioId: string;
  paymentMethodId: string;
  amount: Decimal;
  reference: string;
  settlementReason: string | null;
  actorId: string;
};

function paymentRequestFingerprint(request: PaymentRequest): string {
  // Use a domain/version marker so this cannot be mistaken for the restaurant
  // POS fingerprint stored in the shared Payment.requestFingerprint column.
  const canonical = {
    scope: "accommodation-payment-v1",
    hotelId: request.hotelId,
    folioId: request.folioId,
    paymentMethodId: request.paymentMethodId,
    amount: request.amount.toFixed(2),
    reference: request.reference || null,
    ...(request.settlementReason ? { closedFolioSettlementReason: request.settlementReason } : {}),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

function isSamePaymentRequest(
  existing: {
    folioId: string;
    paymentMethodId: string;
    amount: unknown;
    reference: string | null;
    cashierId: string;
    requestFingerprint?: string | null;
  },
  request: PaymentRequest,
  fingerprint: string,
): boolean {
  // Fingerprints created by earlier versions omit the actor. Bind every
  // replay to the persisted cashier too, without rewriting history or breaking
  // the original actor's recovery of an uncertain result.
  if (existing.cashierId !== request.actorId) return false;
  if (existing.requestFingerprint && existing.requestFingerprint !== fingerprint) return false;
  // A legacy payment cannot prove it was an explicitly authorized settlement.
  if (!existing.requestFingerprint && request.settlementReason) return false;

  // A fingerprint alone does not prove that the actual recorded row still
  // matches it; verify the fields in both ordinary and race-winner replay.
  try {
    return existing.folioId === request.folioId &&
      existing.paymentMethodId === request.paymentMethodId &&
      new Decimal(String(existing.amount)).eq(request.amount) &&
      (existing.reference ?? null) === (request.reference || null);
  } catch { return false; }
}

async function verifySettlementAudit(tx: Prisma.TransactionClient, id: string, request: PaymentRequest) {
  if (!request.settlementReason) return true; // Legacy open payments may predate strict audit.
  const audits = await tx.auditLog.findMany({ where: { hotelId: request.hotelId, action: "CLOSED_FOLIO_DEBT_PAYMENT_RECORDED", entity: "Payment", entityId: id }, select: { metadata: true, userId: true }, take: 2 });
  const metadata = audits[0]?.metadata;
  return audits.length === 1 && audits[0].userId === request.actorId && !!metadata && typeof metadata === "object" && !Array.isArray(metadata) &&
    metadata.folioId === request.folioId && metadata.amount === request.amount.toFixed(2) &&
    metadata.reason === request.settlementReason && metadata.reference === (request.reference || null);
}

export async function POST(req: Request) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  // A stale client may reject a tenant-context switch, but cannot select the
  // authorized tenant. All ownership and queries remain session-derived.
  const expectedTenantId = req.headers.get("x-expected-hotel-id");
  const expectedActorId = req.headers.get("x-expected-actor-id");
  if ((expectedTenantId && expectedTenantId !== tenant.hotelId) || (expectedActorId && expectedActorId !== tenant.userId)) {
    return NextResponse.json(
      { error: "The active hotel or user changed. Refresh the folio before retrying this saved payment.", code: "TENANT_CONTEXT_MISMATCH", outcome: "UNKNOWN" },
      { status: 409 },
    );
  }

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.ACCOMMODATION_PAYMENTS);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "FOLIOS");
  if (blocked) return blocked;

  const hotelId = tenant.hotelId;

  const validation = await validateFinancialMutation(req, paymentSchema, {});
  if (validation.response) return validation.response;
  const body = validation.data;

  const folioId = typeof body?.folioId === "string" ? body.folioId.trim() : "";
  const paymentMethodId =
    typeof body?.paymentMethodId === "string" ? body.paymentMethodId.trim() : "";
  const reference = typeof body?.reference === "string" ? body.reference.trim() : "";
  const settlementReason = body.closedFolioSettlement?.reason.trim() ?? null;
  if (settlementReason) {
    const settlementForbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
    if (settlementForbidden) return settlementForbidden;
  }

  if (!folioId || !paymentMethodId) {
    return NextResponse.json(
      { error: "Folio and payment method are required." },
      { status: 400 }
    );
  }

  let amount: Decimal;
  try {
    amount = new Decimal(String(body.amount));
    if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 2 || amount.gt("99999999.99")) throw new Error("Payment amount is invalid.");
  } catch {
    return NextResponse.json({ error: "Payment amount is invalid." }, { status: 400 });
  }

  const rawIdempotencyKey =
    req.headers.get("x-idempotency-key") ||
    req.headers.get("idempotency-key") ||
    (typeof body?.idempotencyKey === "string" ? body.idempotencyKey : undefined);

  const idempotencyKey =
    typeof rawIdempotencyKey === "string" ? rawIdempotencyKey.trim() : undefined;

  const invalidKey = validateIdempotencyKey(idempotencyKey, "payment");
  if (invalidKey) return invalidKey;

  const paymentRequest: PaymentRequest = {
    hotelId,
    folioId,
    paymentMethodId,
    amount,
    reference,
    settlementReason,
    actorId: tenant.userId,
  };
  const requestFingerprint = paymentRequestFingerprint(paymentRequest);

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        // Coordinated per-hotel advisory lock across stay and financial operations
        const lockKey = `hotel-${hotelId}-reservation-create`;
        await tx.$queryRaw<Array<{ locked: string }>>`
          SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked
        `;

        await assertFolioFinancialNumbers(tx, hotelId, { folioId });
        await assertFolioFinancialLinks(tx, hotelId, { folioId });
        const folio = await tx.folio.findUnique({
          where: { id_hotelId: { id: folioId, hotelId } },
          include: {
            items: { select: { total: true } },
            payments: {
              where: { hotelId, status: "COMPLETED" },
              select: { id: true, amount: true, paymentMethodId: true, idempotencyKey: true },
            },
          },
        });
        if (!folio) throw new PaymentError("Folio not found.", 404);

        // Check if a payment with this idempotency key already exists for this hotel
        if (idempotencyKey) {
          const existingPayment = await tx.payment.findUnique({
            where: {
              hotelId_idempotencyKey: {
                hotelId,
                idempotencyKey,
              },
            },
          });

          if (existingPayment) {
            if (!isSamePaymentRequest(existingPayment, paymentRequest, requestFingerprint)) {
              throw new PaymentError(
                "Idempotency key was previously used with different payment details.",
                409
              );
            }

            if (existingPayment.status !== "COMPLETED") {
              throw new PaymentError("The existing payment is not completed. Reconcile its status before retrying.", 409);
            }

            if (!await verifySettlementAudit(tx, existingPayment.id, paymentRequest)) throw new PaymentError("The saved settlement audit is inconsistent. Investigate before retrying.", 409);
            // Return original recorded result without creating duplicate payment
            const totals = financialJsonTotals(folioTotalsExact(
              folio.items.map((item) => String(item.total)),
              folio.payments.map((payment) => String(payment.amount))
            ));

            return {
              id: existingPayment.id,
              required: totals.required,
              paid: totals.paid,
              balance: totals.balance,
              isIdempotentReplay: true,
            };
          }
        }

        if (folio.isClosed && !settlementReason) throw new PaymentError("Payments cannot be added to a closed folio without an authorized settlement.");
        if (!folio.isClosed && settlementReason) throw new PaymentError("Closed-folio settlement requires a closed folio.", 409);

        const method = await tx.paymentMethod.findUnique({
          where: { id_hotelId: { id: paymentMethodId, hotelId } },
        });
        if (!method || !method.isActive) {
          throw new PaymentError("That payment method is unavailable in this hotel.", 400);
        }

        const totals = folioTotalsExact(
          folio.items.map((item) => String(item.total)),
          folio.payments.map((payment) => String(payment.amount))
        );
        if (totals.balance.lte(0)) {
          throw new PaymentError("This folio has no outstanding balance.");
        }
        if (amount.gt(totals.balance)) {
          throw new PaymentError(
            `Payment cannot exceed the outstanding balance of ${totals.balance.toFixed(2)}. Historical transaction currency must be verified separately.`
          );
        }

        // Validate the response before any payment is written. A rounded JSON
        // result must never be reported as an exact balance or settlement.
        const responseTotals = financialJsonTotals({ required: totals.required, paid: totals.paid.plus(amount), balance: totals.balance.minus(amount) });

        // Reserve the audited settlement identity before inserting the payment.
        // Migration 44 checks this evidence synchronously; both writes roll back together.
        const paymentId = randomUUID();
        if (settlementReason) {
          await recordAudit({ hotelId, userId: tenant.userId, action: "CLOSED_FOLIO_DEBT_PAYMENT_RECORDED",
            entity: "Payment", entityId: paymentId,
            metadata: { folioId, amount: amount.toFixed(2), reference: reference || null, reason: settlementReason,
              balanceBefore: totals.balance.toFixed(2), balanceAfter: totals.balance.minus(amount).toFixed(2) },
          }, tx, { strict: true });
        }
        if (settlementReason) await prepareSettlementCapability(tx, {
          paymentId, hotelId, actorId: tenant.userId, folioId, methodId: method.id,
          amount: amount.toFixed(2), reference: reference || null, idempotencyKey: idempotencyKey || null,
          requestFingerprint: idempotencyKey ? requestFingerprint : null, reason: settlementReason,
        });
        const payment = await tx.payment.create({
          data: {
            ...(settlementReason ? { id: paymentId } : {}),
            hotelId,
            folioId,
            paymentMethodId: method.id,
            amount: amount.toFixed(2),
            reference: reference || null,
            idempotencyKey: idempotencyKey || null,
            requestFingerprint: idempotencyKey ? requestFingerprint : null,
            status: "COMPLETED",
            cashierId: tenant.userId,
          },
        });

        await advanceFinancialRevisionForFolio(tx, hotelId, folioId);

        // The payment and its audit record are one transaction. Replays return
        // above without creating another event; a failed audit rolls back the
        // payment instead of committing an unexplained financial change.
        if (!settlementReason) await recordAudit({
          hotelId,
          userId: tenant.userId,
          action: "PAYMENT_RECORDED",
          entity: "Payment",
          entityId: payment.id,
          metadata: { folioId, amount: amount.toFixed(2), reference: reference || null, ...(settlementReason ? { reason: settlementReason, balanceBefore: totals.balance.toFixed(2), balanceAfter: totals.balance.minus(amount).toFixed(2) } : {}) },
        }, tx, { strict: true });

        return {
          id: payment.id,
          ...responseTotals,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10_000,
        timeout: 30_000,
      }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof SettlementCapabilityUnavailable) return NextResponse.json({ error: "Signed settlement authorization is unavailable." }, { status: 503 });
    if (error instanceof FinancialPrecisionError) return NextResponse.json({ error: "Folio totals exceed supported precision. Investigate before recording payment." }, { status: 409 });
    if ((error instanceof InvalidFinancialNumericError || error instanceof InvalidFinancialLinkError)) return NextResponse.json({ error: "Folio contains invalid financial amounts or links. Investigate before recording payment." }, { status: 409 });
    if (error instanceof PaymentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        if (idempotencyKey) {
          try {
            // The transaction that lost the unique-key race has rolled back.
            // Resolve the winner outside that transaction and replay only when
            // the complete request fingerprint matches.
            const replay = await prisma.$transaction(async tx => {
            await assertFolioFinancialNumbers(tx, hotelId, { folioId });
            await assertFolioFinancialLinks(tx, hotelId, { folioId });
            const winner = await tx.payment.findUnique({
              where: { hotelId_idempotencyKey: { hotelId, idempotencyKey } },
            });
            if (winner) {
              if (!isSamePaymentRequest(winner, paymentRequest, requestFingerprint)) {
                return NextResponse.json({ error: "Idempotency key was previously used with different payment details." }, { status: 409 });
              }

              if (winner.status !== "COMPLETED") {
                return NextResponse.json({ error: "The existing payment is not completed. Reconcile its status before retrying." }, { status: 409 });
              }

              if (!await verifySettlementAudit(tx, winner.id, paymentRequest)) return NextResponse.json({ error: "The saved settlement audit is inconsistent. Investigate before retrying." }, { status: 409 });
              const winnerFolio = await tx.folio.findUnique({
                where: { id_hotelId: { id: folioId, hotelId } },
                include: {
                  items: { select: { total: true } },
                  payments: { where: { hotelId, status: "COMPLETED" }, select: { amount: true } },
                },
              });
              if (winnerFolio) {
                const totals = financialJsonTotals(folioTotalsExact(
                  winnerFolio.items.map((item) => String(item.total)),
                  winnerFolio.payments.map((payment) => String(payment.amount))
                ));
                return NextResponse.json(
                  {
                    id: winner.id,
                    required: totals.required,
                    paid: totals.paid,
                    balance: totals.balance,
                    isIdempotentReplay: true,
                  },
                  { status: 201 }
                );
              }
            }
            return null;
            }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
            if (replay) return replay;
          } catch (lookupError) {
            if (lookupError instanceof FinancialPrecisionError) return NextResponse.json({ error: "Folio totals exceed supported precision. Investigate before retrying payment." }, { status: 409 });
            console.error("Failed to resolve payment idempotency race:", lookupError);
          }
        }
        try {
          if (await paymentReferenceExists(hotelId, reference)) return NextResponse.json({ error: "This payment reference has already been recorded for this hotel." }, { status: 409 });
        } catch (lookupError) { console.error("Failed to inspect payment reference conflict:", lookupError); }
        return NextResponse.json(
          { error: "A payment with this idempotency key was submitted concurrently. Refresh and verify." },
          { status: 409 }
        );
      }
      if (error.code === "P2034") {
        try {
          if (await paymentReferenceExists(hotelId, reference)) return NextResponse.json({ error: "This payment reference has already been recorded for this hotel." }, { status: 409 });
        } catch (lookupError) { console.error("Failed to inspect payment reference conflict:", lookupError); }
        return NextResponse.json(
          { error: "The folio changed while recording payment. Refresh and try again." },
          { status: 409 }
        );
      }
    }
    console.error("Payment recording failed:", error);
    return NextResponse.json({ error: "Could not record the payment." }, { status: 500 });
  }
}
