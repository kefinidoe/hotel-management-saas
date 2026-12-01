import { Prisma, type PrismaClient } from "@prisma/client";
import type { RefundOperation } from "@/lib/refunds/service";
import Decimal from "decimal.js";
import type { StripeCaptureBinding } from "./stripe-test-provider";
import type { StripeInboxEntry, StripeInboxStore } from "./stripe-test-webhook-inbox";

/** Uninstalled native Prisma candidate; backing schema is unapproved. This
 * stores only sanitized observations/digests, not durable proof or raw data. */
type Row = Omit<RefundOperation, "fingerprint"> & { requestFingerprint: string };
export function proposedStripeWebhookInboxStore(db: PrismaClient): StripeInboxStore {
  return { transaction: async <T>(fn: Parameters<StripeInboxStore["transaction"]>[0]): Promise<T> => db.$transaction(async tx => fn({
    lockHotel: async hotel => { const key = `hotel-${hotel}-reservation-create`; await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text`; },
    findOperation: async (hotel, operationId) => {
      const invalid = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "RefundOperation" WHERE id=${operationId} AND "hotelId"=${hotel} AND amount::text IN ('NaN','Infinity','-Infinity')`;
      if (invalid.length) throw new Error("Refund operation has invalid amount.");
      const rows = await tx.$queryRaw<Row[]>`SELECT * FROM "RefundOperation" WHERE id=${operationId} AND "hotelId"=${hotel}`;
      if (rows.length !== 1) return null;
      const { requestFingerprint, ...op } = rows[0];
      return { ...op, amount: new Prisma.Decimal(op.amount).toFixed(2), fingerprint: requestFingerprint };
    },
    findCapture: async (hotel, paymentId) => {
      const rows = await tx.$queryRaw<Array<Omit<StripeCaptureBinding, "capturedMinor"> & { capturedMinor: bigint; sourceEvidenceDigest: string; sourceEvidenceReference: string; paymentAmount: string; paymentCurrency: string | null; paymentStatus: string; reversalOfId: string | null; refundOperationId: string | null }>>`SELECT b."hotelId",b."folioId",b."paymentId",b."stripeAccountId",b."chargeId",b.currency,b."capturedMinor",b."minorUnitExponent",b."sourceEvidenceDigest",b."sourceEvidenceReference",p.amount::text AS "paymentAmount",p."refundCurrency" AS "paymentCurrency",p.status::text AS "paymentStatus",p."reversalOfId",p."refundOperationId" FROM "StripeCapturedPayment" b JOIN "Payment" p ON p.id=b."paymentId" AND p."hotelId"=b."hotelId" AND p."folioId"=b."folioId" WHERE b."hotelId"=${hotel} AND b."paymentId"=${paymentId}`;
      if (rows.length !== 1) return null;
      const r = rows[0];
      if (r.capturedMinor < 1n || r.capturedMinor > 99_999_999n || !Number.isInteger(r.minorUnitExponent) || r.minorUnitExponent < 0 || r.minorUnitExponent > 3 || r.paymentCurrency !== r.currency || r.paymentStatus !== "COMPLETED" || r.reversalOfId !== null || r.refundOperationId !== null || typeof r.sourceEvidenceDigest !== "string" || !/^[a-f0-9]{64}$/.test(r.sourceEvidenceDigest) || typeof r.sourceEvidenceReference !== "string" || r.sourceEvidenceReference.trim() !== r.sourceEvidenceReference || !r.sourceEvidenceReference.length || r.sourceEvidenceReference.length > 500) return null;
      const minor = new Decimal(r.paymentAmount).mul(new Decimal(10).pow(r.minorUnitExponent));
      if (!minor.isFinite() || !minor.isInteger() || !minor.eq(r.capturedMinor.toString())) return null;
      return { hotelId: r.hotelId, folioId: r.folioId, paymentId: r.paymentId, stripeAccountId: r.stripeAccountId, chargeId: r.chargeId, currency: r.currency, capturedMinor: Number(r.capturedMinor), minorUnitExponent: r.minorUnitExponent };
    },
    findEvent: async (accountId, eventId) => {
      const rows = await tx.$queryRaw<StripeInboxEntry[]>`SELECT kind,"eventId","eventType","accountId","operationId","providerKey","refundId","chargeId","amountMinor",currency,"providerStatus","bodyDigest","hotelId","folioId" FROM "StripeWebhookInbox" WHERE "accountId"=${accountId} AND "eventId"=${eventId}`;
      if (rows.length > 1) throw new Error("Duplicate inbox identity.");
      return rows[0] ?? null;
    },
    insert: async e => { await tx.$executeRaw`INSERT INTO "StripeWebhookInbox" (kind,"eventId","eventType","accountId","operationId","providerKey","refundId","chargeId","amountMinor",currency,"providerStatus","bodyDigest","hotelId","folioId") VALUES (${e.kind},${e.eventId},${e.eventType},${e.accountId},${e.operationId},${e.providerKey},${e.refundId},${e.chargeId},${e.amountMinor},${e.currency},${e.providerStatus},${e.bodyDigest},${e.hotelId},${e.folioId})`; },
  }) as Promise<T>, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 10_000 }) };
}
