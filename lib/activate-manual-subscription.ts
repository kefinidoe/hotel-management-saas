import { Prisma } from "@prisma/client";
import { queueManualPaymentNotice } from "@/lib/subscription-email/queue-payment";
import { prisma } from "@/lib/prisma";
import { getPlan, PRICING_CONFIG } from "@/lib/plans";
import { assertInvoiceRowsSafe, generateNextInvoiceNumber, roundSubscriptionMoney } from "@/lib/subscription-invoices";
import { calculateManualPaymentPeriod, type ManualSubscriptionPayment } from "@/lib/manual-subscription-payment";

export class ManualPaymentConflictError extends Error {}
export class InvoiceSettlementConflictError extends Error {}
export class ManualSubscriptionNotFoundError extends Error {}
export class ManualActivationForbiddenError extends Error {}
export class ManualSubscriptionIntegrityError extends Error {}

/** All manual activations share an advisory lock. The companion unique index is
 * also required to protect against other database writers. Never treat entry of
 * a reference as proof of payment: the administrator must verify it first. */
export async function activateManualSubscription(
  hotelId: string,
  admin: { userId: string; platformRole: string },
  payment: ManualSubscriptionPayment,
  now = new Date(),
) {
  return prisma.$transaction(async (tx) => {
    // Recheck and hold the authenticated actor's current account/role while
    // recording payment. This narrows role-revocation races; the shared DB
    // identity still does not independently authenticate an end user.
    const actors = await tx.$queryRaw<Array<{ isActive: boolean; platformRole: string | null }>>`
      SELECT "isActive", "platformRole"::text AS "platformRole" FROM "User"
      WHERE id = ${admin.userId} FOR SHARE
    `;
    const actor = actors[0];
    if (!actor?.isActive || actor.platformRole !== admin.platformRole || !["PLATFORM_SUPER_ADMIN", "PLATFORM_BILLING", "PLATFORM_SUPPORT"].includes(actor.platformRole)) {
      throw new ManualActivationForbiddenError("Your platform permissions changed. Sign in again and review the payment before retrying.");
    }
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('subscription-manual-payment'))::text AS locked`;
    const duplicate = await tx.$queryRaw<Array<{ duplicate: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM "AuditLog" WHERE "entity" = 'Subscription'
          AND upper(regexp_replace("metadata"->>'referenceCode', '^[[:space:]]+|[[:space:]]+$', '', 'g')) = ${payment.referenceCode}
        UNION ALL
        SELECT 1 FROM "Subscription" AS s
          CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN jsonb_typeof(s."metadata"->'payments') = 'array'
              THEN s."metadata"->'payments' ELSE '[]'::jsonb END
          ) AS p(payment)
          WHERE upper(regexp_replace(p.payment->>'referenceCode', '^[[:space:]]+|[[:space:]]+$', '', 'g')) = ${payment.referenceCode}
        UNION ALL
        SELECT 1 FROM "SubscriptionInvoice"
          WHERE "paymentReference" IS NOT NULL
            AND upper(regexp_replace("paymentReference", '^[[:space:]]+|[[:space:]]+$', '', 'g')) = ${payment.referenceCode}
      ) AS duplicate
    `;
    if (duplicate[0]?.duplicate !== false) throw new ManualPaymentConflictError("Payment reference has already been used, or could not be verified.");

    await tx.$queryRaw`SELECT id FROM "Hotel" WHERE id = ${hotelId} FOR UPDATE`;
    const hotel = await tx.hotel.findUnique({ where: { id: hotelId }, select: { status: true } });
    await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "hotelId" = ${hotelId} FOR UPDATE`;
    const current = await tx.subscription.findUnique({ where: { hotelId } });
    if (!hotel || !current) throw new ManualSubscriptionNotFoundError("Subscription not found.");
    // Never record a payment in an invented currency or overwrite a lifecycle
    // state introduced by a newer application version we cannot interpret.
    if (!["KES", "USD"].includes(current.currency) || !["TRIALING", "ACTIVE", "PAST_DUE", "RESTRICTED", "READ_ONLY", "SUSPENDED", "CANCELLED"].includes(current.status)) {
      throw new ManualSubscriptionIntegrityError("Subscription currency or status requires review before recording payment.");
    }
    if ((hotel.status === "CANCELLED" || current.status === "CANCELLED") && admin.platformRole !== "PLATFORM_SUPER_ADMIN") {
      throw new ManualActivationForbiddenError("Only Platform Super Administrators can reactivate a cancelled hotel.");
    }
    const metadata = current.metadata;
    if (metadata !== null && (typeof metadata !== "object" || Array.isArray(metadata))) throw new Error("Invalid subscription metadata.");
    const data = (metadata ?? {}) as Prisma.JsonObject;
    if (data.payments !== undefined && !Array.isArray(data.payments)) throw new Error("Invalid subscription payment history.");
    const amountDec = roundSubscriptionMoney(payment.amountPaid);
    let existingInvoice: Awaited<ReturnType<typeof tx.subscriptionInvoice.findFirst>> = null;
    if (payment.invoiceId) {
      // Lock after hotel/subscription, matching lifecycle writers. The void
      // operation takes the same invoice row lock before changing its status.
      await tx.$queryRaw`SELECT id FROM "SubscriptionInvoice" WHERE id = ${payment.invoiceId} AND "hotelId" = ${hotelId} FOR UPDATE`;
      await assertInvoiceRowsSafe(tx, hotelId, payment.invoiceId);
      existingInvoice = await tx.subscriptionInvoice.findFirst({ where: { id: payment.invoiceId, hotelId, subscriptionId: current.id } });
      if (!existingInvoice) throw new ManualSubscriptionNotFoundError("Invoice not found for this subscription.");
      if (!["ISSUED", "PAST_DUE"].includes(existingInvoice.status) || existingInvoice.paymentReference || existingInvoice.paidAt || !existingInvoice.amountPaid.equals(0)) {
        throw new InvoiceSettlementConflictError("Invoice is not an unpaid invoice available for settlement. Refresh invoice history before retrying.");
      }
      if (existingInvoice.currency !== current.currency || existingInvoice.planId !== current.planId || existingInvoice.billingInterval !== current.billingInterval || !existingInvoice.amount.equals(amountDec.toFixed(2)) || !existingInvoice.amount.greaterThan(0)) {
        throw new ManualSubscriptionIntegrityError("Invoice amount, currency, plan, or billing interval no longer matches. Review before settlement.");
      }
      const start = existingInvoice.periodStartsAt.getTime();
      const end = existingInvoice.periodEndsAt.getTime();
      const currentEnd = current.currentPeriodEndsAt?.getTime();
      const currentStart = current.currentPeriodStartsAt.getTime();
      const today = now.getTime();
      // Never double-cover a paid period. A future period must start exactly
      // when current coverage ends; after a lapse a new period may start later
      // than the expired end, but may not overlap it or begin in the future.
      if (![start, end, currentStart, today].every(Number.isFinite) || (currentEnd !== undefined && !Number.isFinite(currentEnd)) || start >= end || end <= today ||
          (currentEnd !== undefined && start < currentEnd) ||
          (currentEnd !== undefined && currentEnd > today ? currentEnd !== start : start > today)) {
        throw new ManualSubscriptionIntegrityError("Invoice period no longer matches the subscription. Review before settlement.");
      }
    }
    const period = existingInvoice ? {
      currentPeriodStartsAt: current.currentPeriodEndsAt && current.currentPeriodEndsAt > now ? current.currentPeriodStartsAt : existingInvoice.periodStartsAt,
      currentPeriodEndsAt: existingInvoice.periodEndsAt,
    } : calculateManualPaymentPeriod({ status: current.status, currentPeriodStartsAt: current.currentPeriodStartsAt, currentPeriodEndsAt: current.currentPeriodEndsAt, durationDays: payment.durationDays, now });
    const invoiceNumber = existingInvoice?.invoiceNumber ?? await generateNextInvoiceNumber(tx, now);
    const plan = getPlan(current.planId);

    const entry: Prisma.InputJsonObject = {
      referenceCode: payment.referenceCode, amountPaid: amountDec.toNumber(), currency: current.currency,
      ...(existingInvoice ? {} : { durationDays: payment.durationDays }), reason: payment.reason, adminUserId: admin.userId,
      adminRole: admin.platformRole, recordedAt: now.toISOString(),
      periodStartsAt: period.currentPeriodStartsAt.toISOString(), periodEndsAt: period.currentPeriodEndsAt.toISOString(),
      method: "MANUAL_COOP_MPESA", paymentVerification: "ADMIN_ATTESTED", previousHotelStatus: hotel.status, previousSubscriptionStatus: current.status,
      invoiceNumber,
      ...(existingInvoice ? { settledInvoiceId: existingInvoice.id } : {}),
    };
    await tx.hotel.update({ where: { id: hotelId }, data: { status: "ACTIVE" } });

    const updated = await tx.subscription.update({
      where: { hotelId },
      data: {
        status: "ACTIVE",
        suspendedAt: null,
        canceledAt: null,
        suspensionReason: null,
        cancelAtPeriodEnd: false,
        currentPeriodStartsAt: period.currentPeriodStartsAt,
        currentPeriodEndsAt: period.currentPeriodEndsAt,
        metadata: { ...data, payments: [...(Array.isArray(data.payments) ? data.payments : []), entry] } as Prisma.InputJsonObject,
      },
    });

    const invoice = existingInvoice ? await tx.subscriptionInvoice.update({
      where: { id: existingInvoice.id },
      data: {
        status: "PAID", amountPaid: new Prisma.Decimal(amountDec.toFixed(2)), paidAt: now,
        paymentMethod: "MANUAL_COOP_MPESA", paymentReference: payment.referenceCode,
        recordedByUserId: admin.userId,
      },
    }) : await tx.subscriptionInvoice.create({
      data: {
        hotelId,
        subscriptionId: updated.id,
        invoiceNumber,
        status: "PAID",
        planId: current.planId,
        planName: plan.name,
        billingInterval: current.billingInterval ?? "MONTHLY",
        currency: current.currency || "KES",
        subtotal: new Prisma.Decimal(amountDec.toFixed(2)),
        taxAmount: new Prisma.Decimal("0.00"),
        amount: new Prisma.Decimal(amountDec.toFixed(2)),
        amountPaid: new Prisma.Decimal(amountDec.toFixed(2)),
        periodStartsAt: period.currentPeriodStartsAt,
        periodEndsAt: period.currentPeriodEndsAt,
        issuedAt: now,
        dueAt: now,
        paidAt: now,
        paymentMethod: "MANUAL_COOP_MPESA",
        paymentReference: payment.referenceCode,
        recordedByUserId: admin.userId,
        notes: payment.reason,
        metadata: {
          durationDays: payment.durationDays,
          adminRole: admin.platformRole,
          isScheduleApproved: PRICING_CONFIG.isScheduleApproved,
        },
      },
    });

    // The audit insert is atomic with activation. Database trigger protection
    // requires its migration to be deployed; a separate restricted runtime role
    // and independent audit storage are still needed against privileged changes.
    await tx.auditLog.create({
      data: {
        hotelId,
        userId: admin.userId,
        action: "PLATFORM_MANUAL_PAYMENT_ACTIVATED",
        entity: "Subscription",
        entityId: updated.id,
        metadata: {
          ...entry,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
        },
      },
    });

    // Optional outbox is part of this same transaction; no mail is sent here.
    await queueManualPaymentNotice(tx, {
      hotelId, subscriptionId: updated.id, invoiceId: invoice.id,
      periodEnd: period.currentPeriodEndsAt, recordedAt: now,
    });

    return {
      ...updated,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
    };
  }, { maxWait: 10_000, timeout: 30_000 });
}
