import { describe, expect, it, vi } from "vitest";
import { queueManualPaymentNotice } from "@/lib/subscription-email/queue-payment";
const input = { hotelId: "hotel", subscriptionId: "sub", invoiceId: "invoice", periodEnd: new Date("2027-02-01T00:00:00Z"), recordedAt: new Date("2027-01-01T00:00:00Z") };
describe("manual payment notification integration", () => {
  it("does nothing when disabled", async () => {
    const execute = vi.fn(); await queueManualPaymentNotice({ $executeRaw: execute }, input, false); expect(execute).not.toHaveBeenCalled();
  });
  it("inserts in the supplied transaction when enabled", async () => {
    const execute = vi.fn().mockResolvedValue(1); await queueManualPaymentNotice({ $executeRaw: execute }, input, true);
    expect(execute).toHaveBeenCalledOnce(); expect(execute.mock.calls[0]).toContain("PAYMENT_CONFIRMED/invoice");
  });
  it("fails rather than silently losing a notification", async () => {
    const execute = vi.fn().mockResolvedValue(0); await expect(queueManualPaymentNotice({ $executeRaw: execute }, input, true)).rejects.toThrow();
    await expect(queueManualPaymentNotice({ $executeRaw: execute }, { ...input, invoiceId: "" }, true)).rejects.toThrow();
  });
});
