import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getTenantFromRoute, requireModule } from "@/lib/authz";
import { CheckOutError, executeCheckOut } from "@/lib/stay-service";
import { z } from "zod";

async function readBoundedJson(req: Request): Promise<unknown> {
  if (!req.body) throw new Error("Missing body");
  const reader = req.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength;
      if (size > 16_384) { await reader.cancel(); throw new RangeError("Body too large"); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export async function POST(req: Request) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;
  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;

  const keyed = req.headers.has("idempotency-key") || req.headers.has("x-idempotency-key");
  const primaryKey = req.headers.get("idempotency-key"), legacyKey = req.headers.get("x-idempotency-key");
  const rawKey = primaryKey ?? legacyKey ?? "";
  const requestKey = rawKey.trim();
  if (keyed && (req.headers.get("x-expected-hotel-id") !== tenant.hotelId || req.headers.get("x-expected-actor-id") !== tenant.userId)) return NextResponse.json({ error: "The hotel or user changed. Preserve the checkout request." }, { status: 409 });
  if (keyed && (rawKey !== requestKey || (primaryKey !== null && legacyKey !== null && primaryKey !== legacyKey) || requestKey.length < 4 || requestKey.length > 128 || /[\x00-\x1f\x7f]/.test(requestKey))) return NextResponse.json({ error: "Invalid checkout key." }, { status: 400 });
  let body: any;
  try {
    if (keyed && req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return NextResponse.json({ error: "Invalid content type." }, { status: 400 });
    body = keyed ? await readBoundedJson(req) : await req.json();
  } catch (error) {
    return NextResponse.json({ error: error instanceof RangeError ? "Checkout request is too large." : "Invalid JSON body." }, { status: error instanceof RangeError ? 413 : 400 });
  }

  if (keyed) {
    const id = z.string().min(1).max(200).refine(value => value.trim() === value && !/[\x00-\x1f\x7f]/.test(value));
    const input = z.strictObject({ reservationId: id, allowOutstandingBalance: z.boolean(), overrideReason: z.string().trim().min(5).max(2000).optional(), expectedFinancialRevision: z.string().regex(/^(0|[1-9]\d{0,18})$/).optional(), expectedFolioBalances: z.array(z.strictObject({ folioId: id, balance: z.string().regex(/^-?\d{1,14}(?:\.\d{1,2})?$/), fingerprint: z.string().regex(/^[a-f0-9]{64}$/) })).min(1).max(100) });
    if (!input.safeParse(body).success || new URL(req.url).search) return NextResponse.json({ error: "Invalid checkout request." }, { status: 400 });
  }
  const reservationId = typeof body?.reservationId === "string" ? body.reservationId.trim() : "";
  if (!reservationId) {
    return NextResponse.json({ error: "Reservation is required." }, { status: 400 });
  }

  try {
    const result = await executeCheckOut(tenant, {
      reservationId,
      allowOutstandingBalance: body?.allowOutstandingBalance === true,
      overrideReason: body?.overrideReason,
      expectedFolioBalances: body?.expectedFolioBalances,
      expectedFinancialRevision: body?.expectedFinancialRevision,
      ...(keyed ? { requestKey } : {}),
    });

    if (result instanceof Response) return result;

    return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CheckOutError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2034" || error.code === "P2002" || (error.code === "P2010" && ["40001", "40P01"].includes(String(error.meta?.code))))) {
      return NextResponse.json(
        { error: "The folio changed during checkout. Refresh and try again." },
        { status: 409 }
      );
    }
    console.error("Check-out failed:", error);
    return NextResponse.json({ error: "Could not complete checkout." }, { status: 500 });
  }
}
