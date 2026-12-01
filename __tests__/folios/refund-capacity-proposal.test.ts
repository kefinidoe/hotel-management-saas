import { describe, expect, it } from "vitest";
import { candidateRefundCapacity } from "@/proposals/refund-design/capacity";

// Unit tests of an unapproved, unwired design prototype, not a refund feature.
describe("proposed refund capacity arithmetic", () => {
  it("counts completed, pending and uncertain operations using exact decimals", () => {
    expect(candidateRefundCapacity({ originalAmount: "100.10", legacyReversedAmount: "0", refunds: [
      { amount: "0.10", state: "SUCCEEDED" }, { amount: "25.15", state: "PENDING" }, { amount: "10.00", state: "UNKNOWN" },
    ] })).toEqual({ reserved: "35.25", refundable: "64.85" });
  });
  it("reserves a failed operation unless non-disbursement has been verified", () => {
    expect(candidateRefundCapacity({ originalAmount: "100", legacyReversedAmount: "0", refunds: [
      { amount: "15", state: "FAILED" }, { amount: "10", state: "FAILED", verifiedNoDisbursement: true },
    ] })).toEqual({ reserved: "15.00", refundable: "85.00" });
  });
  it("includes legacy reversals and refuses capacity that exceeds the original", () => {
    expect(candidateRefundCapacity({ originalAmount: "100", legacyReversedAmount: "100", refunds: [] }).refundable).toBe("0.00");
    expect(() => candidateRefundCapacity({ originalAmount: "100", legacyReversedAmount: "100", refunds: [{ amount: "0.01", state: "PENDING" }] })).toThrow(/exceed/);
  });
  it.each(["-1", "0", "1.001", "NaN", "1e2", "100000000.00"])("fails closed on invalid original amount %s", (originalAmount) => {
    expect(() => candidateRefundCapacity({ originalAmount, legacyReversedAmount: "0", refunds: [] })).toThrow();
  });
  it("fails closed on invalid refund amounts and states, even when a failed reservation is released", () => {
    expect(() => candidateRefundCapacity({ originalAmount: "10", legacyReversedAmount: "0", refunds: [{ amount: "-5", state: "FAILED", verifiedNoDisbursement: true }] })).toThrow();
    expect(() => candidateRefundCapacity({ originalAmount: "10", legacyReversedAmount: "0", refunds: [{ amount: "1", state: "BOGUS" as never }] })).toThrow(/state/);
  });
});

describe("processing refund capacity", () => {
  it("holds capacity while provider processing is in progress", () => {
    expect(candidateRefundCapacity({ originalAmount: "100", legacyReversedAmount: "0", refunds: [
      { amount: "70", state: "PROCESSING" }, { amount: "15", state: "UNKNOWN" },
    ] })).toEqual({ reserved: "85.00", refundable: "15.00" });
  });
});
