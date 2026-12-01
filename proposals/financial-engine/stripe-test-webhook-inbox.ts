import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import Decimal from "decimal.js";
import { validateStoredOperation, type RefundOperation } from "@/lib/refunds/service";
import type { StripeCaptureBinding } from "./stripe-test-provider";

/** REVIEW ONLY. Not a webhook endpoint and not VerifiedProviderEvidence.
 * Authenticating a notification does not establish payout or finality. The
 * tenant/account resolver and durable store below are unapproved candidates. */
type State = "pending" | "requires_action" | "succeeded" | "failed" | "canceled";
export type StripeTestWebhookObservation = {
  kind: "STRIPE_TEST_WEBHOOK_OBSERVATION"; eventId: string; eventType: string; accountId: string;
  operationId: string; providerKey: string; refundId: string; chargeId: string;
  amountMinor: number; currency: string; providerStatus: State; bodyDigest: string;
};
export type StripeInboxEntry = StripeTestWebhookObservation & { hotelId: string; folioId: string };
export interface StripeInboxTransaction {
  lockHotel(hotelId: string): Promise<void>;
  findOperation(hotelId: string, operationId: string): Promise<RefundOperation | null>;
  findCapture(hotelId: string, paymentId: string): Promise<StripeCaptureBinding | null>;
  findEvent(accountId: string, eventId: string): Promise<StripeInboxEntry | null>;
  insert(entry: StripeInboxEntry): Promise<void>;
}
export interface StripeInboxStore { transaction<T>(fn: (tx: StripeInboxTransaction) => Promise<T>): Promise<T> }
const id = (v: unknown, prefix: string): v is string => typeof v === "string" && new RegExp(`^${prefix}_[A-Za-z0-9]{1,200}$`).test(v);
const token = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{4,128}$/.test(v);
const invalid = (): never => { throw new Error("Stripe test webhook could not be accepted. Investigate before acknowledging delivery."); };

/** Strict subset of Stripe signature protocol; bounded bytes, test secrets and
 * key rotation. Reject future timestamps as well as stale timestamps. Both
 * bounds are stricter than the provider library and require provider review. */
export function authenticateStripeTestWebhook(raw: Uint8Array, signature: string, secrets: readonly string[], nowMs = Date.now()): StripeTestWebhookObservation {
  if (process.env.NODE_ENV === "production" || !(raw instanceof Uint8Array) || !raw.length || raw.length > 262_144 || typeof signature !== "string" || signature.length > 2048 || !Number.isSafeInteger(nowMs) || secrets.length < 1 || secrets.length > 3 || secrets.some(secret => typeof secret !== "string" || !/^whsec_[A-Za-z0-9]{24,200}$/.test(secret))) return invalid();
  const parts = signature.split(",");
  if (parts.length > 20) return invalid();
  const timestamps: string[] = [], signatures: Buffer[] = [];
  for (const part of parts) {
    const match = /^([A-Za-z0-9_]+)=([^,\s]+)$/.exec(part.trim());
    if (!match) return invalid();
    if (match[1] === "t") timestamps.push(match[2]);
    if (match[1] === "v1") {
      if (!/^[a-f0-9]{64}$/.test(match[2])) return invalid();
      signatures.push(Buffer.from(match[2], "hex"));
    }
  }
  if (timestamps.length !== 1 || !/^[1-9]\d{0,11}$/.test(timestamps[0]) || !signatures.length || signatures.length > 8) return invalid();
  const timestamp = Number(timestamps[0]);
  if (!Number.isSafeInteger(timestamp) || Math.abs(Math.floor(nowMs / 1000) - timestamp) > 300) return invalid();
  let matches = 0;
  for (const secret of secrets) {
    const digest = createHmac("sha256", secret).update(`${timestamps[0]}.`).update(raw).digest();
    for (const candidate of signatures) matches |= Number(timingSafeEqual(digest, candidate));
  }
  if (!matches) return invalid();
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)); } catch { return invalid(); }
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  const event = value as Record<string, unknown>;
  const data = event.data;
  if (!id(event.id, "evt") || event.object !== "event" || event.livemode !== false || event.api_version !== "2026-09-30.endive" || !id(event.account, "acct") || typeof event.type !== "string" || !["refund.created", "refund.updated", "refund.failed"].includes(event.type) || !data || typeof data !== "object" || Array.isArray(data)) return invalid();
  const refund = (data as Record<string, unknown>).object;
  if (!refund || typeof refund !== "object" || Array.isArray(refund)) return invalid();
  const r = refund as Record<string, unknown>; const metadata = r.metadata;
  if (r.object !== "refund" || !id(r.id, "re") || !id(r.charge, "ch") || !Number.isSafeInteger(r.amount) || (r.amount as number) <= 0 || (r.amount as number) > 99_999_999 || typeof r.currency !== "string" || !/^[a-z]{3}$/.test(r.currency) || typeof r.status !== "string" || !["pending", "requires_action", "succeeded", "failed", "canceled"].includes(r.status) || !metadata || typeof metadata !== "object" || Array.isArray(metadata)) return invalid();
  const m = metadata as Record<string, unknown>;
  if (!token(m.hms_refund_operation) || !token(m.hms_provider_key)) return invalid();
  return { kind: "STRIPE_TEST_WEBHOOK_OBSERVATION", eventId: event.id, eventType: event.type, accountId: event.account, operationId: m.hms_refund_operation, providerKey: m.hms_provider_key, refundId: r.id, chargeId: r.charge, amountMinor: r.amount as number, currency: r.currency.toUpperCase(), providerStatus: r.status as State, bodyDigest: createHash("sha256").update(raw).digest("hex") };
}
function amountMinor(amount: string, exponent: number) {
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 3) return invalid();
  const minor = new Decimal(amount).mul(new Decimal(10).pow(exponent));
  if (!minor.isInteger() || minor.lte(0) || minor.gt(99_999_999)) return invalid();
  return minor.toNumber();
}
/** Called only after authenticating bytes. resolveHotel must be a trusted,
 * one-to-one immutable test-account mapping, never request input. A duplicate
 * with a changed body/account/tenant is an incident, not an accepted retry.
 * No financial state, ledger, capacity or provider dispatch is changed. */
export async function ingestStripeTestWebhook(store: StripeInboxStore, raw: Uint8Array, signature: string, secrets: readonly string[], resolveHotel: (accountId: string) => Promise<string | null>, nowMs = Date.now()): Promise<{ accepted: true; duplicate: boolean }> {
  const observation = authenticateStripeTestWebhook(raw, signature, secrets, nowMs);
  const hotel = await resolveHotel(observation.accountId);
  if (typeof hotel !== "string" || !hotel || hotel.trim() !== hotel || hotel.length > 200 || /[\x00-\x1f\x7f]/.test(hotel)) return invalid();
  return store.transaction(async tx => {
    await tx.lockHotel(hotel);
    const op = await tx.findOperation(hotel, observation.operationId);
    if (!op || op.hotelId !== hotel || op.id !== observation.operationId) return invalid();
    validateStoredOperation(op);
    if (op.provider !== "stripe-test" || op.providerKey !== observation.providerKey || op.currency !== observation.currency || !["PROCESSING", "UNKNOWN", "SUCCEEDED", "FAILED"].includes(op.state)) return invalid();
    const source = await tx.findCapture(hotel, op.originalPaymentId);
    if (!source || source.hotelId !== hotel || source.folioId !== op.folioId || source.paymentId !== op.originalPaymentId || source.stripeAccountId !== observation.accountId || source.chargeId !== observation.chargeId || source.currency !== op.currency || !Number.isSafeInteger(source.capturedMinor) || source.capturedMinor < observation.amountMinor || amountMinor(op.amount, source.minorUnitExponent) !== observation.amountMinor) return invalid();
    const entry: StripeInboxEntry = { ...observation, hotelId: hotel, folioId: op.folioId };
    const previous = await tx.findEvent(entry.accountId, entry.eventId);
    if (previous) {
      if ((Object.keys(entry) as Array<keyof StripeInboxEntry>).some(key => previous[key] !== entry[key])) return invalid();
      return { accepted: true, duplicate: true };
    }
    await tx.insert(entry);
    return { accepted: true, duplicate: false };
  });
}
