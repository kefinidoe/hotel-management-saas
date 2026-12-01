import { assertStayFinancialInputs } from "@/lib/stay-financial-integrity";
import { assertFolioFinancialNumbers, assertFolioFinancialLinks } from "@/lib/financial-numeric-integrity";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, requireModule, ROLE_GROUPS } from "@/lib/authz";
import { financialChargeSelect, financialPaymentSelect, folioFinancialFingerprint } from "@/lib/folio-financial-snapshot";
import { folioTotalsExact } from "@/lib/billing";
import { financialRevisionsEnabled, readFinancialRevision } from "@/lib/financial-revision";

const headers = { "Cache-Control": "no-store" };
/** Read-only review. Never enable before the independently reviewed revision
 * schema, all-writer triggers and coordinated cutover have been authorized. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;
  if (req.headers.get("x-expected-hotel-id") !== tenant.hotelId || req.headers.get("x-expected-actor-id") !== tenant.userId) return NextResponse.json({ error: "The active hotel or user changed. Refresh the financial review." }, { status: 409, headers });
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.GUEST_STAYS);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS", "read");
  if (blocked) return blocked;
  const { id } = await params;
  if (!id || id.trim() !== id || id.length > 200 || /[\x00-\x1f\x7f]/.test(id) || new URL(req.url).search) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers });
  if (!financialRevisionsEnabled()) return NextResponse.json({ error: "Financial revision review is not enabled." }, { status: 503, headers });
  try {
    const result = await prisma.$transaction(async (tx) => {
      const revision = await readFinancialRevision(tx, tenant.hotelId, id, false);
      if (revision === null) return null;
      // Reject malformed cross-tenant linkage rather than silently omitting it
      // from an apparently complete financial acknowledgement.
      const foreignFolio = await tx.folio.findFirst({ where: { reservationId: id, hotelId: { not: tenant.hotelId } }, select: { id: true } });
      const foreignPayment = await tx.$queryRaw<Array<{ id: string }>>`SELECT p.id FROM "Payment" p JOIN "Folio" f ON f.id=p."folioId" WHERE f."reservationId"=${id} AND f."hotelId"=${tenant.hotelId} AND p."hotelId" IS DISTINCT FROM ${tenant.hotelId} LIMIT 1`;
      if (foreignFolio || foreignPayment.length) throw new Error("Inconsistent financial tenant linkage.");
      await assertStayFinancialInputs(tx, tenant.hotelId, id);
      await assertFolioFinancialNumbers(tx, tenant.hotelId, { reservationId: id });
      await assertFolioFinancialLinks(tx, tenant.hotelId, { reservationId: id });
      const reservation = await tx.reservation.findUnique({
        where: { id_hotelId: { id, hotelId: tenant.hotelId } },
        select: { status: true, folios: { where: { hotelId: tenant.hotelId }, take: 101, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { items: { select: financialChargeSelect }, payments: { where: { hotelId: tenant.hotelId }, select: financialPaymentSelect } } } },
      });
      if (!reservation) return null;
      if (reservation.folios.length > 100) throw new Error("Financial review exceeds the supported folio limit.");
      return { revision, status: reservation.status, folios: reservation.folios.map(folio => ({
        id: folio.id, isClosed: folio.isClosed, balance: folioTotalsExact(folio.items.map(i => String(i.total)), folio.payments.filter(p => p.status === "COMPLETED").map(p => String(p.amount))).balance.toFixed(2), fingerprint: folioFinancialFingerprint(folio),
      })) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10_000 });
    if (!result) return NextResponse.json({ error: "Reservation not found." }, { status: 404, headers });
    if (result.status !== "CHECKED_IN") return NextResponse.json({ error: "Only a checked-in reservation can be checked out." }, { status: 409, headers });
    return NextResponse.json({ revision: result.revision, folios: result.folios }, { headers });
  } catch (error) {
    console.error("Checkout revision review unavailable:", error);
    return NextResponse.json({ error: "Checkout financial review is temporarily unavailable." }, { status: 503, headers });
  }
}
