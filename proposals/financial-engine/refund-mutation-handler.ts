import "server-only";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getTenantFromRoute, requireRole, requireModule, ROLE_GROUPS } from "@/lib/authz";
import { isSameOriginRequest } from "@/lib/request-origin";
import { RefundError, validateStoredOperation, validateRecordedTerminal, type RefundOperation, type RefundStore } from "@/lib/refunds/service";
import { initiateProposedRefund, recoverProposedRefund, type ProposedRefundProvider } from "./refund-workflow";

/** UNINSTALLED REVIEW CANDIDATE. No production dependencies or route are
 * supplied. The resolver must use trusted, immutable tenant/account/capture and
 * currency provenance, never user input, and must not call a provider itself.
 * All routes, database controls, verifier, provider contract and accounting
 * require separate review and approval. No test adapter is suitable for use. */
type ProviderBinding = { providerName: string; currency: string; provider: ProposedRefundProvider };
type Dependencies = {
  store: RefundStore;
  resolveForPayment(hotelId: string, folioId: string, paymentId: string): Promise<ProviderBinding>;
  resolveForOperation(operation: RefundOperation): Promise<ProviderBinding>;
};
type RouteContext = { params: Promise<{ id: string }> };
const validId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200 && v.trim() === v && !/[\x00-\x1f\x7f]/.test(v);
const payload = z.strictObject({ paymentId: z.string().refine(validId), amount: z.string().regex(/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/), reason: z.string().trim().min(5).max(2000) });
const recovery = z.strictObject({ operationId: z.string().refine(validId) });
const noStore = { "Cache-Control": "no-store" };
const reply = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore });
function privateResponse(response: Response) { response.headers.set("Cache-Control", "no-store"); return response; }
function origin(req: Request) {
  try {
    const given = req.headers.get("origin");
    const configured = process.env.NEXTAUTH_URL || (process.env.NODE_ENV === "production" ? "" : "http://localhost:3000");
    const expected = new URL(configured).origin;
    if (given) return given === new URL(given).origin && given === expected && isSameOriginRequest(req);
    // Some same-origin browser fetches omit Origin. Require explicit browser
    // fetch metadata plus the configured URL; do not use Host as an allowlist.
    return req.headers.get("sec-fetch-site") === "same-origin" && new URL(req.url).origin === expected && isSameOriginRequest(req);
  } catch { return false; }
}
async function body(req: Request): Promise<unknown> {
  if (!req.body) throw new Error("Missing body");
  const reader = req.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > 16384) { await reader.cancel(); throw new RangeError("Body too large"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const all = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(all));
}
async function authorize(req: Request, ctx: RouteContext) {
  if (!origin(req)) return { response: reply("Invalid origin.", 403) } as const;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return { response: privateResponse(tenant) } as const;
  if (req.headers.get("x-expected-hotel-id") !== tenant.hotelId || req.headers.get("x-expected-actor-id") !== tenant.userId) return { response: reply("The hotel or user changed. Preserve the original request.", 409) } as const;
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return { response: privateResponse(forbidden) } as const;
  const blocked = await requireModule(tenant.hotelId, "FOLIOS");
  if (blocked) return { response: privateResponse(blocked) } as const;
  const { id } = await ctx.params;
  if (!validId(id) || new URL(req.url).search || req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return { response: reply("Invalid request.", 400) } as const;
  return { tenant, folioId: id } as const;
}
function failure(error: unknown) {
  if (error instanceof RefundError) {
    if (error.code === "NOT_FOUND") return reply("Payment or refund not found.", 404);
    if (["INVALID_REQUEST", "INVALID_AMOUNT"].includes(error.code)) return reply("Invalid request.", 400);
    if (["IDEMPOTENCY_CONFLICT", "INSUFFICIENT_CAPACITY", "INSUFFICIENT_FOLIO_CREDIT", "REVERSAL_CONFLICT", "ADJUSTED_FOLIO", "INELIGIBLE_SOURCE"].includes(error.code)) return reply("Refund cannot be initiated. Preserve this request and review the folio.", 409);
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) return reply("Financial state changed. Preserve and retry the exact request.", 409);
  return reply("Outcome is unconfirmed. Preserve the request and investigate before attempting another refund.", 503);
}
function bindingValid(binding: ProviderBinding) {
  return validId(binding.providerName) && binding.providerName.length <= 100 && /^[A-Z]{3}$/.test(binding.currency) && typeof binding.provider?.dispatch === "function" && typeof binding.provider?.lookup === "function";
}
export function createProposedRefundHandlers(deps: Dependencies) {
  return {
    async initiate(req: Request, ctx: RouteContext) {
      const auth = await authorize(req, ctx); if (auth.response) return auth.response;
      const key = req.headers.get("idempotency-key") ?? "";
      if (key.length < 4 || key.length > 128 || !validId(key)) return reply("Invalid request.", 400);
      let parsed: z.infer<typeof payload>;
      try { const result = payload.safeParse(await body(req)); if (!result.success) return reply("Invalid request.", 400); parsed = result.data; }
      catch (e) { return e instanceof RangeError ? reply("Request is too large.", 413) : reply("Invalid request.", 400); }
      try {
        // Tenant/folio match is checked before selecting an adapter AND again
        // inside reservation under lock; it must not be inferred from input.
        const source = await deps.store.transaction(async tx => { await tx.lockHotel(auth.tenant.hotelId); return tx.findSource(auth.tenant.hotelId, parsed.paymentId); });
        if (!source || source.hotelId !== auth.tenant.hotelId || source.folioId !== auth.folioId || source.id !== parsed.paymentId) return reply("Payment or refund not found.", 404);
        const binding = await deps.resolveForPayment(auth.tenant.hotelId, auth.folioId, source.id);
        if (!bindingValid(binding) || binding.currency !== source.currency) throw new Error("Invalid provider binding");
        const result = await initiateProposedRefund(deps.store, binding.provider, { hotelId: auth.tenant.hotelId, actorId: auth.tenant.userId, originalPaymentId: source.id, expectedFolioId: auth.folioId, amount: parsed.amount, reason: parsed.reason, idempotencyKey: key, currency: binding.currency, provider: binding.providerName });
        return NextResponse.json(result, { status: result.replay ? 200 : 202, headers: noStore });
      } catch (error) { return failure(error); }
    },
    async recover(req: Request, ctx: RouteContext) {
      const auth = await authorize(req, ctx); if (auth.response) return auth.response;
      let parsed: z.infer<typeof recovery>;
      try { const result = recovery.safeParse(await body(req)); if (!result.success) return reply("Invalid request.", 400); parsed = result.data; }
      catch (e) { return e instanceof RangeError ? reply("Request is too large.", 413) : reply("Invalid request.", 400); }
      try {
        const operation = await deps.store.transaction(async tx => {
          await tx.lockHotel(auth.tenant.hotelId);
          const op = await tx.findOperation(auth.tenant.hotelId, parsed.operationId);
          if (!op || op.hotelId !== auth.tenant.hotelId || op.folioId !== auth.folioId || op.id !== parsed.operationId) return null;
          validateStoredOperation(op);
          await validateRecordedTerminal(tx, op);
          return op;
        });
        if (!operation) return reply("Payment or refund not found.", 404);
        if (operation.state !== "PROCESSING" && operation.state !== "UNKNOWN") return NextResponse.json({ operationId: operation.id, status: operation.state === "FAILED" && !operation.verifiedNoDisbursement ? "UNCONFIRMED" : operation.state, replay: true }, { headers: noStore });
        const binding = await deps.resolveForOperation(operation);
        if (!bindingValid(binding) || binding.providerName !== operation.provider || binding.currency !== operation.currency) throw new Error("Invalid provider binding");
        const result = await recoverProposedRefund(deps.store, binding.provider, auth.tenant.hotelId, operation.id, auth.tenant.userId, operation);
        return NextResponse.json(result, { headers: noStore });
      } catch (error) { return failure(error); }
    },
  };
}
