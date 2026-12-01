import { NextResponse } from "next/server";
import { getTenantFromRoute, requireRole, requireModule, ROLE_GROUPS } from "@/lib/authz";
import { prisma } from "@/lib/prisma";

/** Read-only. Does not enable refunds, invoke a provider, or prove payout.
 * Remains disabled until the refund schema has independently been reviewed and
 * authorized for activation. No new mutating API is exposed here. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.ACCOMMODATION_PAYMENTS);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "FOLIOS", "read");
  if (blocked) return blocked;
  const { id } = await params;
  if (typeof id !== "string" || id.trim() !== id || id.length < 1 || id.length > 200 || /[\x00-\x1f\x7f]/.test(id) || new URL(req.url).search) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  // Deliberately do not touch the proposal-only table until reviewed activation.
  if (process.env.REFUND_HISTORY_ENABLED !== "true") {
    return NextResponse.json({ available: false, refunds: [] }, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    const folio = await prisma.folio.findUnique({ where: { id_hotelId: { id, hotelId: tenant.hotelId } }, select: { id: true } });
    if (!folio) return NextResponse.json({ error: "Folio not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    const rows = await prisma.$queryRaw<Array<{ id: string; originalPaymentId: string; amount: string; currency: string; state: string; createdAt: Date }>>`
      SELECT r.id, r."originalPaymentId", r.amount::text AS amount, r.currency, r.state, r."createdAt"
      FROM "RefundOperation" r
      JOIN "Payment" p ON p.id = r."originalPaymentId" AND p."hotelId" = r."hotelId" AND p."folioId" = r."folioId"
      WHERE r."hotelId" = ${tenant.hotelId} AND r."folioId" = ${folio.id}
      ORDER BY r."createdAt" DESC, r.id DESC LIMIT 51`;
    if (rows.some(r => !["PENDING", "PROCESSING", "UNKNOWN", "SUCCEEDED", "FAILED"].includes(r.state))) throw new Error("Unsupported refund state.");
    return NextResponse.json({ available: true, refunds: rows.slice(0, 50).map(row => ({ ...row, createdAt: row.createdAt.toISOString() })), hasMore: rows.length > 50 }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Refund history unavailable:", error);
    return NextResponse.json({ error: "Refund history is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
