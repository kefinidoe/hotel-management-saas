import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
vi.mock("server-only", () => ({}));
import { createStripeTestRefundProvider, type StripeCaptureBinding } from "@/proposals/financial-engine/stripe-test-provider";
import type { RefundOperation } from "@/lib/refunds/service";

const op: RefundOperation = { id: "operation-1", hotelId: "hotel-a", folioId: "folio-a", originalPaymentId: "payment-a", amount: "10.25", currency: "USD", actorId: "manager", reason: "Guest credit", idempotencyKey: "client-key", fingerprint: "hash", provider: "stripe-test", providerKey: "provider-key-1", state: "PROCESSING", verifiedNoDisbursement: false };
const source: StripeCaptureBinding = { hotelId: "hotel-a", folioId: "folio-a", paymentId: "payment-a", stripeAccountId: "acct_12345", chargeId: "ch_12345", currency: "USD", capturedMinor: 10000, minorUnitExponent: 2 };
const charge = { object: "charge", id: "ch_12345", livemode: false, currency: "usd", status: "succeeded", paid: true, captured: true, amount_captured: 10000, amount_refunded: 0, payment_method_details: { type: "card" } };
const refund = { object: "refund", id: "re_12345", charge: "ch_12345", amount: 1025, currency: "usd", status: "succeeded", metadata: { hms_refund_operation: "operation-1", hms_provider_key: "provider-key-1" } };
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const fakeSecret = "sk_test_NOTAREALKEY123456";
let transport: ReturnType<typeof vi.fn>;
let resolveCapture: Mock<(operation: RefundOperation) => Promise<StripeCaptureBinding>>;
function adapter() { return createStripeTestRefundProvider({ testSecretKey: fakeSecret, stripeAccountId: "acct_12345", resolveCapture, transport: transport as typeof fetch }); }
beforeEach(() => { transport = vi.fn(); resolveCapture = vi.fn(async (_operation: RefundOperation) => ({ ...source })); });

describe("uninstalled Stripe test-mode protocol candidate", () => {
  it("uses the real test API protocol and returns only a non-evidence observation", async () => {
    transport.mockResolvedValueOnce(response(charge)).mockResolvedValueOnce(response(refund));
    expect(await adapter().dispatch(op)).toEqual({ kind: "STRIPE_TEST_OBSERVATION", operationId: "operation-1", accountId: "acct_12345", chargeId: "ch_12345", refundId: "re_12345", amountMinor: 1025, currency: "USD", providerStatus: "succeeded" });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[0][0]).toBe("https://api.stripe.com/v1/charges/ch_12345");
    const [url, init] = transport.mock.calls[1];
    expect(url).toBe("https://api.stripe.com/v1/refunds");
    expect(init).toMatchObject({ method: "POST", redirect: "error", headers: { Authorization: `Bearer ${fakeSecret}`, "Stripe-Account": "acct_12345", "Stripe-Version": "2026-09-30.endive", "Idempotency-Key": "provider-key-1" } });
    expect(Object.fromEntries(new URLSearchParams(init.body))).toEqual({ charge: "ch_12345", amount: "1025", "metadata[hms_refund_operation]": "operation-1", "metadata[hms_provider_key]": "provider-key-1" });
  });
  it.each([{ ...charge, livemode: true }, { ...charge, currency: "kes" }, { ...charge, captured: false }, { ...charge, amount_captured: 9999 }, { ...charge, amount_refunded: 9500 }, { ...charge, payment_method_details: { type: "mpesa" } }])("does not send a refund when the captured source is invalid", async invalid => {
    transport.mockResolvedValue(response(invalid));
    await expect(adapter().dispatch(op)).rejects.toThrow("unconfirmed");
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("rejects source mismatches or unsupported minor amounts before network I/O", async () => {
    resolveCapture.mockResolvedValueOnce({ ...source, hotelId: "hotel-b" });
    await expect(adapter().dispatch(op)).rejects.toThrow();
    resolveCapture.mockResolvedValueOnce({ ...source, minorUnitExponent: 0 });
    await expect(adapter().dispatch(op)).rejects.toThrow();
    await expect(adapter().dispatch({ ...op, state: "PENDING" })).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });
  it.each([{ ...refund, amount: 1024 }, { ...refund, charge: "ch_wrong" }, { ...refund, metadata: {} }, { ...refund, status: "future_status" }])("rejects an unbound or unsupported refund response", async invalid => {
    transport.mockResolvedValueOnce(response(charge)).mockResolvedValueOnce(response(invalid));
    await expect(adapter().dispatch(op)).rejects.toThrow("unconfirmed");
  });
  it("searches all pages by server-bound metadata and never redispatches in recovery", async () => {
    const unrelated = { ...refund, id: "re_other", metadata: {} };
    transport.mockResolvedValueOnce(response({ object: "list", data: [unrelated], has_more: true })).mockResolvedValueOnce(response({ object: "list", data: [refund], has_more: false }));
    const result = await adapter().lookup(op);
    expect(result).toMatchObject({ kind: "STRIPE_TEST_OBSERVATION", providerStatus: "succeeded" });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[1][0]).toContain("starting_after=re_other");
    expect(transport.mock.calls.every((call: any[]) => call[1].method === "GET")).toBe(true);
  });
  it("treats missing, conflicting, malformed and incomplete lookups as uncertain", async () => {
    transport.mockResolvedValueOnce(response({ object: "list", data: [], has_more: false }));
    await expect(adapter().lookup(op)).rejects.toThrow("unconfirmed");
    transport.mockResolvedValueOnce(response({ object: "list", data: [refund, { ...refund, id: "re_duplicate" }], has_more: false }));
    await expect(adapter().lookup(op)).rejects.toThrow("unconfirmed");
    transport.mockResolvedValueOnce(response({ object: "list", data: [], has_more: true }));
    await expect(adapter().lookup(op)).rejects.toThrow("unconfirmed");
  });
  it.each(["pending", "requires_action", "succeeded", "failed", "canceled"])("treats Stripe %s as an observation, never verified payout evidence", async status => {
    transport.mockResolvedValueOnce(response(charge)).mockResolvedValueOnce(response({ ...refund, status }));
    const value = await adapter().dispatch(op) as Record<string, unknown>;
    expect(value).toMatchObject({ kind: "STRIPE_TEST_OBSERVATION", providerStatus: status });
    expect(value).not.toHaveProperty("decision"); expect(value).not.toHaveProperty("evidenceDigest");
  });
  it("keeps non-success HTTP, oversized responses and source-vault errors unconfirmed without leaking details", async () => {
    transport.mockResolvedValueOnce(response({ error: fakeSecret }, 500));
    await expect(adapter().dispatch(op)).rejects.toThrow(/^Stripe test refund outcome is unconfirmed/);
    transport.mockResolvedValueOnce(new Response("x".repeat(524_289), { status: 200 }));
    await expect(adapter().dispatch(op)).rejects.toThrow(/^Stripe test refund outcome is unconfirmed/);
    resolveCapture.mockRejectedValueOnce(new Error(`vault secret ${fakeSecret}`));
    await expect(adapter().dispatch(op)).rejects.toThrow(/^Stripe test refund outcome is unconfirmed/);
  });
  it("does not accept production keys or production execution, or reveal provider errors", async () => {
    expect(() => createStripeTestRefundProvider({ testSecretKey: "sk_live_testplaceholder123456", stripeAccountId: "acct_12345", resolveCapture })).toThrow();
    vi.stubEnv("NODE_ENV", "production");
    try { expect(() => adapter()).toThrow(); } finally { vi.unstubAllEnvs(); }
    transport.mockRejectedValue(new Error(`secret ${fakeSecret}`));
    await expect(adapter().dispatch(op)).rejects.toThrow(/^Stripe test refund outcome is unconfirmed/);
  });
});
