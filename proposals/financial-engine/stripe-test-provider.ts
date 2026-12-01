import "server-only";
import Decimal from "decimal.js";
import type { RefundOperation } from "@/lib/refunds/service";
import type { ProposedRefundProvider } from "./refund-workflow";

/** REVIEW ONLY — Stripe TEST mode, not a production adapter. This cannot be
 * enabled by an application route and observations are deliberately NOT
 * VerifiedProviderEvidence. No observation is proof of disbursement. */
export type StripeCaptureBinding = {
  hotelId: string; folioId: string; paymentId: string; stripeAccountId: string;
  chargeId: string; currency: string; capturedMinor: number; minorUnitExponent: number;
};
export type StripeTestObservation = {
  kind: "STRIPE_TEST_OBSERVATION"; operationId: string; accountId: string;
  chargeId: string; refundId: string; amountMinor: number; currency: string;
  providerStatus: "pending" | "requires_action" | "succeeded" | "failed" | "canceled";
};
type Config = {
  /** Must come from a secret manager in a future independently reviewed integration. */
  testSecretKey: string;
  stripeAccountId: string;
  /** Must read an immutable, independently verified tenant-bound capture record. */
  resolveCapture: (operation: RefundOperation) => Promise<StripeCaptureBinding>;
  /** Test seam. Default is real HTTPS Stripe test API, never invoked by the app. */
  transport?: typeof fetch;
};
const stripeOrigin = "https://api.stripe.com";
const version = "2026-09-30.endive";
const provider = "stripe-test";
const safeId = (v: unknown, prefix: string): v is string => typeof v === "string" && new RegExp(`^${prefix}_[A-Za-z0-9]{1,200}$`).test(v);
const token = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{4,128}$/.test(v);
function unavailable(): never { throw new Error("Stripe test refund outcome is unconfirmed; preserve the original attempt."); }
async function boundedResponse(response: Response): Promise<unknown> {
  if (!response.ok || !response.body) return unavailable();
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 524_288) { await reader.cancel(); return unavailable(); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const data = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data)); } catch { return unavailable(); }
}
function amountMinor(amount: string, exponent: number): number {
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(amount) || !Number.isInteger(exponent) || exponent < 0 || exponent > 3) return unavailable();
  const minor = new Decimal(amount).mul(new Decimal(10).pow(exponent));
  if (!minor.isInteger() || minor.lte(0) || minor.gt(99_999_999)) return unavailable();
  return minor.toNumber();
}
function bindingValid(op: RefundOperation, source: StripeCaptureBinding, accountId: string): boolean {
  return op.provider === provider && token(op.id) && token(op.providerKey) && source.hotelId === op.hotelId && source.folioId === op.folioId && source.paymentId === op.originalPaymentId && source.stripeAccountId === accountId && safeId(source.chargeId, "ch") && /^[A-Z]{3}$/.test(source.currency) && source.currency === op.currency && Number.isSafeInteger(source.capturedMinor) && source.capturedMinor > 0 && source.capturedMinor <= 99_999_999 && Number.isInteger(source.minorUnitExponent) && source.minorUnitExponent >= 0 && source.minorUnitExponent <= 3;
}
function observation(value: unknown, op: RefundOperation, binding: StripeCaptureBinding, minor: number): StripeTestObservation {
  if (!value || typeof value !== "object" || Array.isArray(value)) return unavailable();
  const row = value as Record<string, unknown>;
  const metadata = row.metadata;
  if (row.object !== "refund" || !safeId(row.id, "re") || row.charge !== binding.chargeId || row.amount !== minor || row.currency !== binding.currency.toLowerCase() || !metadata || typeof metadata !== "object" || Array.isArray(metadata) || (metadata as Record<string, unknown>).hms_refund_operation !== op.id || (metadata as Record<string, unknown>).hms_provider_key !== op.providerKey || typeof row.status !== "string" || !["pending", "requires_action", "succeeded", "failed", "canceled"].includes(row.status)) return unavailable();
  return { kind: "STRIPE_TEST_OBSERVATION", operationId: op.id, accountId: binding.stripeAccountId, chargeId: binding.chargeId, refundId: row.id, amountMinor: minor, currency: binding.currency, providerStatus: row.status as StripeTestObservation["providerStatus"] };
}

/** Executes only with Stripe test keys, never in NODE_ENV=production. This
 * adapter reports observations; `reconcileRefund` must reject them until a
 * reviewed verifier and durable evidence vault exist. */
export function createStripeTestRefundProvider(config: Config): ProposedRefundProvider {
  if (process.env.NODE_ENV === "production" || !/^sk_test_[A-Za-z0-9]{10,200}$/.test(config.testSecretKey) || !safeId(config.stripeAccountId, "acct")) throw new Error("Stripe test provider configuration is invalid.");
  const transport = config.transport ?? fetch;
  async function call(path: string, method: "GET" | "POST", body?: URLSearchParams, key?: string): Promise<unknown> {
    try {
      const response = await transport(`${stripeOrigin}${path}`, { method, redirect: "error", signal: AbortSignal.timeout(10_000), headers: {
        Authorization: `Bearer ${config.testSecretKey}`, "Stripe-Account": config.stripeAccountId, "Stripe-Version": version,
        ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": key! } : {}),
      }, ...(body ? { body: body.toString() } : {}) });
      return await boundedResponse(response);
    } catch { return unavailable(); }
  }
  async function sourceFor(op: RefundOperation) {
    let source: StripeCaptureBinding;
    try { source = await config.resolveCapture(op); } catch { return unavailable(); }
    if (!bindingValid(op, source, config.stripeAccountId)) return unavailable();
    const minor = amountMinor(op.amount, source.minorUnitExponent);
    if (minor > source.capturedMinor) return unavailable();
    return { source, minor };
  }
  async function validateCharge(source: StripeCaptureBinding, minor: number) {
    const value = await call(`/v1/charges/${source.chargeId}`, "GET");
    if (!value || typeof value !== "object" || Array.isArray(value)) return unavailable();
    const c = value as Record<string, unknown>;
    const paymentDetails = c.payment_method_details;
    if (c.object !== "charge" || c.id !== source.chargeId || c.livemode !== false || c.currency !== source.currency.toLowerCase() || c.status !== "succeeded" || c.paid !== true || c.captured !== true || c.amount_captured !== source.capturedMinor || !Number.isSafeInteger(c.amount_refunded) || (c.amount_refunded as number) < 0 || (c.amount_refunded as number) + minor > source.capturedMinor || !paymentDetails || typeof paymentDetails !== "object" || (paymentDetails as Record<string, unknown>).type !== "card") return unavailable();
  }
  return {
    async dispatch(op) {
      if (op.state !== "PROCESSING") return unavailable();
      const { source, minor } = await sourceFor(op);
      await validateCharge(source, minor);
      const body = new URLSearchParams({ charge: source.chargeId, amount: String(minor), "metadata[hms_refund_operation]": op.id, "metadata[hms_provider_key]": op.providerKey });
      return observation(await call("/v1/refunds", "POST", body, op.providerKey), op, source, minor);
    },
    async lookup(op) {
      if (op.state !== "PROCESSING" && op.state !== "UNKNOWN") return unavailable();
      const { source, minor } = await sourceFor(op);
      let cursor: string | undefined;
      let found: StripeTestObservation | undefined;
      // Missing or incomplete results are NEVER interpreted as failure.
      for (let page = 0; page < 20; page++) {
        const query = new URLSearchParams({ charge: source.chargeId, limit: "10", ...(cursor ? { starting_after: cursor } : {}) });
        const value = await call(`/v1/refunds?${query}`, "GET");
        if (!value || typeof value !== "object" || Array.isArray(value)) return unavailable();
        const list = value as Record<string, unknown>;
        if (list.object !== "list" || !Array.isArray(list.data) || list.data.length > 10 || typeof list.has_more !== "boolean") return unavailable();
        for (const item of list.data) {
          if (!item || typeof item !== "object" || Array.isArray(item)) return unavailable();
          const row = item as Record<string, unknown>;
          const metadata = row.metadata;
          if (metadata && typeof metadata === "object" && !Array.isArray(metadata) && ((metadata as Record<string, unknown>).hms_refund_operation === op.id || (metadata as Record<string, unknown>).hms_provider_key === op.providerKey)) {
            if (found) return unavailable();
            found = observation(row, op, source, minor);
          }
        }
        if (!list.has_more) return found ?? unavailable();
        const last = list.data.at(-1) as Record<string, unknown> | undefined;
        if (!last || !safeId(last.id, "re") || last.id === cursor) return unavailable();
        cursor = last.id;
      }
      return unavailable();
    },
  };
}
