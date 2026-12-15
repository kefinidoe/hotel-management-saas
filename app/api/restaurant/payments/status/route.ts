import { NextResponse } from "next/server";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { assertRestaurantPaymentEvidence } from "@/lib/restaurant-payment-evidence";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  // Prevent a stale POS tab from reconciling a different tenant's snapshot.
  // The authenticated tenant context remains the authorization source.
  const expectedTenantId = req.headers.get("x-expected-hotel-id");
  const expectedActorId = req.headers.get("x-expected-actor-id");
  if ((expectedTenantId && expectedTenantId !== tenant.hotelId) || (expectedActorId && expectedActorId !== tenant.userId)) {
    return NextResponse.json(
      { error: "The active hotel or user changed. Refresh the POS before recovering this attempt.", code: "TENANT_CONTEXT_MISMATCH", outcome: "UNKNOWN" },
      { status: 409 },
    );
  }

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.RESTAURANT_POS);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESTAURANT_POS", "read");
  if (blocked) return blocked;

  const { searchParams } = new URL(req.url);
  const idempotencyKey = searchParams.get("key")?.trim();
  const operation = searchParams.get("operation");
  const fingerprint = searchParams.get("fingerprint")?.trim();

  if (!idempotencyKey || idempotencyKey.length < 4 || idempotencyKey.length > 128) {
    return NextResponse.json(
      { error: "A valid idempotency key (4-128 characters) is required.", code: "INVALID_IDEMPOTENCY_KEY" },
      { status: 400 }
    );
  }
  if (operation !== "PAY_NOW") {
    return NextResponse.json(
      { error: "Payment status reconciliation requires the PAY_NOW operation.", code: "INVALID_OPERATION" },
      { status: 400 },
    );
  }
  if (!fingerprint || !/^[a-f0-9]{64}$/.test(fingerprint)) {
    return NextResponse.json(
      { error: "The exact request fingerprint is required for payment reconciliation.", code: "INVALID_REQUEST_FINGERPRINT" },
      { status: 400 },
    );
  }

  try {
    return await prisma.$transaction(async tx => {
      const payment = await tx.payment.findUnique({
        where: {
          hotelId_idempotencyKey: {
            hotelId: tenant.hotelId,
            idempotencyKey,
          },
        },
      });

      if (!payment) {
        return NextResponse.json({
          found: false,
          status: "NOT_FOUND",
          message: "No recorded payment exists for this idempotency key in this hotel.",
        }, { headers: { "Cache-Control": "no-store" } });
      }

      const matchesFingerprint = payment.hotelId === tenant.hotelId && payment.cashierId === tenant.userId &&
        typeof payment.requestFingerprint === "string" &&
        payment.requestFingerprint === fingerprint;
      if (!matchesFingerprint) {
        // Do not disclose another attempt's fingerprint, guest or payment details.
        // Preserve the caller's recovery attempt for independent verification.
        return NextResponse.json({ found: true, operation: null, matchesFingerprint: false }, { headers: { "Cache-Control": "no-store" } });
      }

      await assertRestaurantPaymentEvidence(tx, tenant.hotelId, payment.id);
      const details = await tx.payment.findUniqueOrThrow({ where: { id: payment.id }, include: { folio: { include: { guest: { select: { fullName: true } } } }, paymentMethod: { select: { name: true } } } });
      return NextResponse.json({
        found: true,
        hotelId: payment.hotelId,
        operation: matchesFingerprint ? "PAY_NOW" : null,
        idempotencyKey: payment.idempotencyKey,
        requestFingerprint: payment.requestFingerprint ?? null,
        status: payment.status,
        matchesFingerprint,
        paymentId: payment.id,
        folioId: payment.folioId,
        guestName: details.folio?.guest?.fullName ?? "Walk-in Guest",
        method: details.paymentMethod?.name ?? "Unknown",
        paymentMethodId: payment.paymentMethodId,
        reference: payment.reference ?? "",
        total: Number(payment.amount),
        createdAt: payment.createdAt
          ? (typeof payment.createdAt.toISOString === "function"
              ? payment.createdAt.toISOString()
              : new Date(payment.createdAt).toISOString())
          : new Date().toISOString(),
        isIdempotentReplay: true,
      }, { headers: { "Cache-Control": "no-store" } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
  } catch (error) {
    console.error("Failed to query payment status by idempotency key:", error);
    return NextResponse.json(
      { error: "Could not verify payment status. Preserve the original attempt and investigate.", code: "SERVER_ERROR", outcome: "UNKNOWN" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
