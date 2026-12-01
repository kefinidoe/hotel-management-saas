import { assertFolioFinancialNumbers, assertFolioFinancialLinks } from "@/lib/financial-numeric-integrity";
import "server-only";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, requireModule, ROLE_GROUPS } from "@/lib/authz";
import { isSameOriginRequest } from "@/lib/request-origin";
import { checkedAdjustmentHistory } from "./closed-folio-adjustment-evidence";
import { ClosedAdjustmentError, recordClosedFolioAdjustment } from "./closed-folio-adjustment";

/** REVIEW-ONLY handler candidate, NOT installed as an app route. Neither these
 * handlers nor their database design have independent approval. Never activate
 * by copying or importing into app/api; see the review package first. */
const headers = { "Cache-Control": "no-store" };
const validId = (v: string) => v.length > 0 && v.length <= 200 && v.trim() === v && !/[\x00-\x1f\x7f]/.test(v);
const payload = z.strictObject({
  sourceItemId: z.string().refine(validId),
  direction: z.enum(["REDUCE_DEBT", "REDUCE_CREDIT"]),
  amount: z.string().regex(/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/),
  reason: z.string().trim().min(5).max(2000).refine(value => !/[\x00-\x1f\x7f]/.test(value)),
});
const validKey = (v: string) => v.length >= 4 && v.length <= 128 && v.trim() === v && !/[\x00-\x1f\x7f]/.test(v);
function sameContext(req: Request, hotelId: string, userId: string) {
  return req.headers.get("x-expected-hotel-id") === hotelId && req.headers.get("x-expected-actor-id") === userId;
}
function canonicalOrigin(req: Request) {
  const origin = req.headers.get("origin");
  try {
    const expected = process.env.NEXTAUTH_URL || (process.env.NODE_ENV === "production" ? "" : "http://localhost:3000");
    return !!origin && origin === new URL(origin).origin && origin === new URL(expected).origin && isSameOriginRequest(req);
  } catch { return false; }
}
function response(error: string, status: number) { return NextResponse.json({ error }, { status, headers }); }
async function boundedJson(req: Request): Promise<unknown> {
  if (!req.body) throw new Error("Missing body.");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 16_384) { await reader.cancel(); throw new RangeError("Body too large."); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export async function proposedAdjustmentPost(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!canonicalOrigin(req)) return response("Invalid origin.", 403);
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;
  if (!sameContext(req, tenant.hotelId, tenant.userId)) return response("The active hotel or user changed. Preserve this attempt and return to its original context.", 409);
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "FOLIOS");
  if (blocked) return blocked;
  const { id } = await params;
  const key = req.headers.get("idempotency-key") ?? "";
  if (!validId(id) || !validKey(key) || new URL(req.url).search) return response("Invalid request.", 400);
  let input: unknown;
  try {
    input = await boundedJson(req);
  } catch (error) { return error instanceof RangeError ? response("Request is too large.", 413) : response("Invalid request.", 400); }
  const parsed = payload.safeParse(input);
  if (!parsed.success) return response("Invalid request.", 400);
  try {
    const result = await recordClosedFolioAdjustment(prisma, tenant, { ...parsed.data, folioId: id, idempotencyKey: key });
    return NextResponse.json(result, { status: result.replay ? 200 : 201, headers });
  } catch (error) {
    if (error instanceof ClosedAdjustmentError) return response(error.message, error.status);
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) return response("Financial state changed. Review and retry the exact request with the same key.", 409);
    // Database commit outcome may be unknown. Do not expose DB details or tell
    // the caller it is safe to issue a new key.
    return response("Adjustment outcome is unconfirmed. Preserve this request and verify using the same key.", 503);
  }
}

/** Manager-only review candidate; broken source/posting associations fail the
 * complete read rather than hiding or misrepresenting historical adjustments. */
export async function proposedAdjustmentHistory(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;
  if (!sameContext(req, tenant.hotelId, tenant.userId)) return response("The active hotel or user changed. Refresh the folio.", 409);
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "FOLIOS", "read");
  if (blocked) return blocked;
  const { id } = await params;
  if (!validId(id) || new URL(req.url).search) return response("Invalid request.", 400);
  try {
    const history = await prisma.$transaction(async tx => {
      const folio = await tx.folio.findUnique({ where: { id_hotelId: { id, hotelId: tenant.hotelId } }, select: { id: true, isClosed: true } });
      if (!folio) return null;
      await assertFolioFinancialNumbers(tx, tenant.hotelId, { folioId: id });
      await assertFolioFinancialLinks(tx, tenant.hotelId, { folioId: id });
      const rows = await checkedAdjustmentHistory(tx, tenant.hotelId, id);
      if (rows.length && !folio.isClosed) throw new Error("Adjusted folio is not closed.");
      return { isClosed: folio.isClosed, adjustments: rows.slice(0, 100).map(row => ({ id: row.id, sourceItemId: row.sourceItemId, postingItemId: row.postingItemId, amount: row.amount.toFixed(2), sourceTotal: row.sourceTotal!.toFixed(2), reason: row.reason, actorId: row.actorId, createdAt: row.createdAt.toISOString() })), hasMore: rows.length > 100 };
    }, { isolationLevel: "RepeatableRead" });
    if (!history) return response("Folio not found.", 404);
    return NextResponse.json(history, { headers });
  } catch {
    return response("Adjustment history is unavailable. Do not assume there are no corrections.", 503);
  }
}
