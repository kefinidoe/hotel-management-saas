import { assertFolioFinancialNumbers, assertFolioFinancialLinks, InvalidFinancialNumericError, InvalidFinancialLinkError } from "@/lib/financial-numeric-integrity";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { financialJsonTotals, FinancialPrecisionError, folioTotalsExact } from "@/lib/billing";
import { folioFinancialFingerprint } from "@/lib/folio-financial-snapshot";
import { hasRole } from "@/lib/permissions";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const expectedHotel = req.headers.get("x-expected-hotel-id");
  const expectedActor = req.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== tenant.hotelId) || (expectedActor && expectedActor !== tenant.userId)) {
    return NextResponse.json({ error: "The active hotel or user changed. Refresh the folio.", code: "TENANT_CONTEXT_MISMATCH" }, { status: 409, headers: { "Cache-Control": "no-store" } });
  }

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.ACCOMMODATION_PAYMENTS);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "FOLIOS", "read");
  if (blocked) return blocked;

  const hotelId = tenant.hotelId;

  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
  await assertFolioFinancialNumbers(tx, hotelId, { folioId: id });
  await assertFolioFinancialLinks(tx, hotelId, { folioId: id });
  const folio = await tx.folio.findUnique({
    relationLoadStrategy: "join",
    where: { id_hotelId: { id, hotelId } },
    include: {
      guest: true,
      items: { orderBy: { createdAt: "asc" } },
      payments: {
        where: { hotelId },
        include: { paymentMethod: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!folio) return null;

  const completedPayments = folio.payments.filter((payment) => payment.status === "COMPLETED");
  const totals = financialJsonTotals(folioTotalsExact(
    folio.items.map((item) => String(item.total)),
    completedPayments.map((payment) => String(payment.amount))
  ));
  // Reasons and audit actors are management-only. The query is constrained to
  // payment IDs already loaded through the authenticated hotel's folio.
  const manager = hasRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  const paymentIds = folio.payments.map(payment => payment.id);
  const settlementAudit = manager && paymentIds.length ? await tx.auditLog.findMany({
    where: { hotelId, action: "CLOSED_FOLIO_DEBT_PAYMENT_RECORDED", entity: "Payment", entityId: { in: paymentIds } },
    select: { id: true, entityId: true, userId: true, createdAt: true, metadata: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 201,
  }) : [];

  return {
    id: folio.id,
    guestName: folio.guest.fullName,
    isClosed: folio.isClosed,
    financialFingerprint: folioFinancialFingerprint(folio),
    settlementAudit: manager ? { events: settlementAudit.slice(0, 200).map(event => {
      const metadata = event.metadata && typeof event.metadata === "object" && !Array.isArray(event.metadata) ? event.metadata as Record<string, unknown> : {};
      return { id: event.id, paymentId: event.entityId, actorId: event.userId, createdAt: event.createdAt.toISOString(), reason: typeof metadata.reason === "string" ? metadata.reason : null };
    }), truncated: settlementAudit.length > 200 } : null,
    items: folio.items.map((item) => ({
      id: item.id,
      description: item.description,
      type: item.type,
      createdAt: item.createdAt.toISOString(),
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice),
      total: Number(item.total),
    })),
    payments: folio.payments.map((payment) => ({
      id: payment.id,
      amount: Number(payment.amount),
      status: payment.status,
      reversalOfId: payment.reversalOfId ?? null,
      reversalReason: payment.reversalReason ?? null,
      recordedById: payment.cashierId,
      method: payment.paymentMethod.name,
      reference: payment.reference,
      createdAt: payment.createdAt.toISOString(),
    })),
    required: totals.required,
    total: totals.required,
    paid: totals.paid,
    balance: totals.balance,
  };
    }, { isolationLevel: "RepeatableRead", timeout: 30_000 });
  } catch (error) {
    if (error instanceof FinancialPrecisionError) return NextResponse.json({ error: "Folio totals exceed supported precision. Contact an administrator for investigation." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    if ((error instanceof InvalidFinancialNumericError || error instanceof InvalidFinancialLinkError)) return NextResponse.json({ error: "Folio contains invalid financial amounts or links. Contact an administrator for investigation." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    throw error;
  }
  if (!result) return NextResponse.json({ error: "Folio not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
