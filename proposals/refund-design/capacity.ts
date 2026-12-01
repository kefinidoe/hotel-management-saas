import Decimal from "decimal.js";

/**
 * UNAPPROVED DESIGN PROTOTYPE. Not used by the application and not a database
 * concurrency, idempotency, authorization, or provider-disbursement boundary.
 * A future implementation must calculate and reserve under the same database
 * lock and transaction as legacy reversal and all competing refund writers.
 */
export type CandidateRefund = {
  amount: string;
  state: "PENDING" | "PROCESSING" | "UNKNOWN" | "SUCCEEDED" | "FAILED";
  /** A failed operation only releases its reservation after independent proof. */
  verifiedNoDisbursement?: boolean;
};

function amount(value: string, label: string): Decimal {
  if (typeof value !== "string" || !/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) {
    throw new Error(`${label} must be a non-negative decimal with at most two fractional digits.`);
  }
  const parsed = new Decimal(value);
  if (!parsed.isFinite() || parsed.gt("99999999.99")) throw new Error(`${label} exceeds the supported limit.`);
  return parsed;
}

export function candidateRefundCapacity(input: {
  originalAmount: string;
  legacyReversedAmount: string;
  refunds: readonly CandidateRefund[];
}): { reserved: string; refundable: string } {
  const original = amount(input.originalAmount, "Original amount");
  if (original.isZero()) throw new Error("Original amount must be positive.");
  const legacy = amount(input.legacyReversedAmount, "Legacy reversal amount");
  let reserved = legacy;
  for (const refund of input.refunds) {
    const value = amount(refund.amount, "Refund amount");
    if (value.isZero()) throw new Error("Refund amount must be positive.");
    if (!["PENDING", "PROCESSING", "UNKNOWN", "SUCCEEDED", "FAILED"].includes(refund.state)) throw new Error("Unknown refund state.");
    // Failed without proof remains reserved: an external outcome may be uncertain.
    if (refund.state !== "FAILED" || refund.verifiedNoDisbursement !== true) reserved = reserved.plus(value);
  }
  if (reserved.gt(original)) throw new Error("Reserved or settled refunds exceed the original payment.");
  return { reserved: reserved.toFixed(2), refundable: original.minus(reserved).toFixed(2) };
}
