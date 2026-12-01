import { createHash, createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { authenticateStripeTestWebhook, ingestStripeTestWebhook, type StripeInboxEntry, type StripeInboxStore } from "@/proposals/financial-engine/stripe-test-webhook-inbox";
import type { RefundOperation } from "@/lib/refunds/service";

const secret = "whsec_abcdefghijklmnopqrstuvwxyz123456";
const now = 1700000000000;
const op: RefundOperation = { id: "operation-1", hotelId: "hotel-a", folioId: "folio-a", originalPaymentId: "payment-a", amount: "10.25", currency: "USD", actorId: "manager", reason: "Guest credit", idempotencyKey: "client-key", fingerprint: "hash", provider: "stripe-test", providerKey: "operation-1", state: "PROCESSING", verifiedNoDisbursement: false };
op.fingerprint = createHash("sha256").update(JSON.stringify(["refund-v1", op.hotelId, op.originalPaymentId, op.amount, op.currency, op.actorId, op.reason, op.provider])).digest("hex");
const source = { hotelId: "hotel-a", folioId: "folio-a", paymentId: "payment-a", stripeAccountId: "acct_12345", chargeId: "ch_12345", currency: "USD", capturedMinor: 10000, minorUnitExponent: 2 };
const event = () => ({ id: "evt_12345", object: "event", type: "refund.updated", account: "acct_12345", api_version: "2026-09-30.endive", livemode: false, data: { object: { id: "re_12345", object: "refund", charge: "ch_12345", amount: 1025, currency: "usd", status: "succeeded", metadata: { hms_refund_operation: "operation-1", hms_provider_key: "operation-1" } } } });
const bytes = (x: unknown) => Buffer.from(JSON.stringify(x));
const sign = (raw: Uint8Array, timestamp = 1700000000, key = secret) => `t=${timestamp},v1=${createHmac("sha256", key).update(`${timestamp}.`).update(raw).digest("hex")}`;
function harness(operation: RefundOperation | null = op, capture: typeof source | null = source) {
  let entry: StripeInboxEntry | null = null;
  const insert = vi.fn(async (e: StripeInboxEntry) => { entry = e; });
  const store: StripeInboxStore = { transaction: async fn => fn({ lockHotel: vi.fn(), findOperation: async () => operation, findCapture: async () => capture, findEvent: async () => entry, insert }) };
  return { store, insert };
}
describe("uninstalled Stripe test webhook observation inbox", () => {
  it("authenticates exact raw bytes, binds tenant/source, deduplicates without altering financial state", async () => {
    const raw = bytes(event()), h = harness(), resolve = vi.fn(async () => "hotel-a");
    expect(await ingestStripeTestWebhook(h.store, raw, sign(raw), [secret], resolve, now)).toEqual({ accepted: true, duplicate: false });
    expect(await ingestStripeTestWebhook(h.store, raw, sign(raw), [secret], resolve, now)).toEqual({ accepted: true, duplicate: true });
    expect(h.insert).toHaveBeenCalledOnce();
    expect(h.insert.mock.calls[0][0]).toMatchObject({ kind: "STRIPE_TEST_WEBHOOK_OBSERVATION", providerStatus: "succeeded", hotelId: "hotel-a", amountMinor: 1025 });
    expect(h.insert.mock.calls[0][0]).not.toHaveProperty("decision");
    expect(op.state).toBe("PROCESSING");
    const changed = event(); changed.data.object.status = "failed"; const raw2 = bytes(changed);
    await expect(ingestStripeTestWebhook(h.store, raw2, sign(raw2), [secret], resolve, now)).rejects.toThrow();
  });
  it("accepts rotation signatures but rejects stale, future, changed bytes and malformed signatures", () => {
    const raw = bytes(event());
    const other = "whsec_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456";
    expect(authenticateStripeTestWebhook(raw, `${sign(raw, 1700000000, other)},${sign(raw).split(",")[1]}`, [secret, other], now).eventId).toBe("evt_12345");
    for (const header of [sign(raw, 1699999699), sign(raw, 1700000301), `${sign(raw)},t=1700000000`, "t=1700000000,v1=bad", sign(Buffer.from("different"))]) expect(() => authenticateStripeTestWebhook(raw, header, [secret], now)).toThrow();
    expect(() => authenticateStripeTestWebhook(Buffer.alloc(262145), sign(raw), [secret], now)).toThrow();
  });
  it.each([
    (e: ReturnType<typeof event>) => { e.livemode = true; },
    (e: ReturnType<typeof event>) => { e.account = "acct_other"; },
    (e: ReturnType<typeof event>) => { e.api_version = "old"; },
    (e: ReturnType<typeof event>) => { e.type = "charge.refunded"; },
    (e: ReturnType<typeof event>) => { e.data.object.amount = 1024; },
    (e: ReturnType<typeof event>) => { e.data.object.charge = "ch_other"; },
    (e: ReturnType<typeof event>) => { e.data.object.metadata.hms_provider_key = "other-key"; },
    (e: ReturnType<typeof event>) => { e.data.object.status = "future"; },
  ])("rejects invalid payload or binding", async change => {
    const e = event(); change(e); const raw = bytes(e); const h = harness();
    await expect(ingestStripeTestWebhook(h.store, raw, sign(raw), [secret], async () => "hotel-a", now)).rejects.toThrow();
    expect(h.insert).not.toHaveBeenCalled();
  });
  it("fails closed on unknown mapping, state, source and production mode", async () => {
    const raw = bytes(event());
    await expect(ingestStripeTestWebhook(harness().store, raw, sign(raw), [secret], async () => null, now)).rejects.toThrow();
    await expect(ingestStripeTestWebhook(harness({ ...op, state: "PENDING" }).store, raw, sign(raw), [secret], async () => "hotel-a", now)).rejects.toThrow();
    await expect(ingestStripeTestWebhook(harness(op, { ...source, hotelId: "hotel-b" }).store, raw, sign(raw), [secret], async () => "hotel-a", now)).rejects.toThrow();
    vi.stubEnv("NODE_ENV", "production");
    try { expect(() => authenticateStripeTestWebhook(raw, sign(raw), [secret], now)).toThrow(); } finally { vi.unstubAllEnvs(); }
  });
});
