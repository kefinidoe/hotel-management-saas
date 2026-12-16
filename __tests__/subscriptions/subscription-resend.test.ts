import { describe, expect, it, vi } from "vitest";
import { sendSubscriptionEmail } from "@/lib/subscription-email/resend";
const input = { recipient: "owner@example.invalid", subject: "Trial reminder", text: "Your trial ends soon.", idempotencyKey: "trial/subscription-1/7" };
const config = { enabled: true, from: "Imarisha Lodge <test@example.invalid>", apiKey: "test-only" };
describe("subscription email transport", () => {
  it("never contacts the provider while disabled", async () => {
    const fetcher = vi.fn(); expect(await sendSubscriptionEmail(input, { enabled: false }, fetcher)).toEqual({ status: "disabled" }); expect(fetcher).not.toHaveBeenCalled();
  });
  it("reports provider acceptance rather than delivery", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "provider-1" }), { status: 200 }));
    expect(await sendSubscriptionEmail(input, config, fetcher)).toEqual({ status: "accepted", providerId: "provider-1" });
    expect(fetcher.mock.calls[0][0]).toBe("https://api.resend.com/emails");
    expect(fetcher.mock.calls[0][1].headers["Idempotency-Key"]).toBe(input.idempotencyKey);
  });
  it("does not turn provider errors or uncertain network outcomes into success", async () => {
    expect(await sendSubscriptionEmail(input, config, vi.fn().mockResolvedValue(new Response("", { status: 429 })))).toEqual({ status: "rejected", httpStatus: 429 });
    expect(await sendSubscriptionEmail(input, config, vi.fn().mockResolvedValue(new Response("", { status: 500 })))).toEqual({ status: "unknown" });
    expect(await sendSubscriptionEmail(input, config, vi.fn().mockRejectedValue(new Error("lost")))).toEqual({ status: "unknown" });
    expect(await sendSubscriptionEmail(input, config, vi.fn().mockResolvedValue(new Response("{}", { status: 200 })))).toEqual({ status: "unknown" });
  });
  it("requires configuration and prevents invalid headers", async () => {
    await expect(sendSubscriptionEmail(input, { enabled: true })).rejects.toThrow("not configured");
    await expect(sendSubscriptionEmail({ ...input, subject: "bad\r\nheader" }, config)).rejects.toThrow("Invalid");
  });
});
