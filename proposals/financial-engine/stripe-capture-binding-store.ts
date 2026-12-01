import "server-only";
import type { PrismaClient } from "@prisma/client";
import Decimal from "decimal.js";
import type { RefundOperation } from "@/lib/refunds/service";
import type { StripeCaptureBinding } from "./stripe-test-provider";

/** Uninstalled proposal. Reads a proposed provenance row; does not authenticate
 * its evidence reference. The approved vault and DB immutability are missing. */
export function proposedStripeCaptureResolver(db: PrismaClient) {
  return async (operation: RefundOperation): Promise<StripeCaptureBinding> => {
    const rows = await db.$queryRaw<Array<{ hotelId: string; folioId: string; paymentId: string; stripeAccountId: string; chargeId: string; currency: string; minorUnitExponent: number; capturedMinor: bigint; sourceEvidenceDigest: string; sourceEvidenceReference: string; paymentAmount: string; paymentCurrency: string | null; paymentStatus: string; reversalOfId: string | null }>>`
      SELECT b."hotelId", b."folioId", b."paymentId", b."stripeAccountId", b."chargeId", b.currency, b."minorUnitExponent", b."capturedMinor", b."sourceEvidenceDigest", b."sourceEvidenceReference", p.amount::text AS "paymentAmount", p."refundCurrency" AS "paymentCurrency", p.status::text AS "paymentStatus", p."reversalOfId"
      FROM "StripeCapturedPayment" b
      JOIN "Payment" p ON p.id=b."paymentId" AND p."hotelId"=b."hotelId" AND p."folioId"=b."folioId"
      WHERE b."hotelId"=${operation.hotelId} AND b."folioId"=${operation.folioId} AND b."paymentId"=${operation.originalPaymentId}`;
    if (rows.length !== 1) throw new Error("Capture provenance is unavailable.");
    const r = rows[0];
    if (r.currency !== operation.currency || r.paymentCurrency !== r.currency || r.paymentStatus !== "COMPLETED" || r.reversalOfId || !Number.isInteger(r.minorUnitExponent) || r.minorUnitExponent < 0 || r.minorUnitExponent > 3 || r.capturedMinor < 1n || r.capturedMinor > 99_999_999n || !/^[0-9a-f]{64}$/.test(r.sourceEvidenceDigest) || typeof r.sourceEvidenceReference !== "string" || r.sourceEvidenceReference.trim() !== r.sourceEvidenceReference || r.sourceEvidenceReference.length < 1 || r.sourceEvidenceReference.length > 500) throw new Error("Capture provenance is invalid.");
    const minor = new Decimal(r.paymentAmount).mul(new Decimal(10).pow(r.minorUnitExponent));
    if (!minor.isFinite() || !minor.isInteger() || !minor.eq(r.capturedMinor.toString())) throw new Error("Capture provenance does not match the payment.");
    return { hotelId: r.hotelId, folioId: r.folioId, paymentId: r.paymentId, stripeAccountId: r.stripeAccountId, chargeId: r.chargeId, currency: r.currency, capturedMinor: Number(r.capturedMinor), minorUnitExponent: r.minorUnitExponent };
  };
}
