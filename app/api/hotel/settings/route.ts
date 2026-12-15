import { readMutationBody, validateMutation, settingsSchema } from "@/lib/staff-settings-validation";
import { NextResponse } from "next/server";
import { getTenantFromRoute, requireRole, ROLE_GROUPS } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { normaliseBillingCurrency, priceForSubscription, BillingInterval, PRICING_CONFIG } from "@/lib/plans";

class BillingScheduleUnapproved extends Error {}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUPPORTED_CURRENCIES = ["KES", "USD", "EUR", "GBP", "TZS", "UGX", "RWF", "ZAR", "AED"];

export const dynamic = "force-dynamic";

export async function GET() {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.STAFF_ADMIN);
  if (forbidden) return forbidden;

  try {
    const hotel = await prisma.hotel.findUnique({
      where: { id: tenant.hotelId },
      select: {
        id: true,
        name: true,
        slug: true,
        logo: true,
        logoUrl: true,
        email: true,
        phone: true,
        address: true,
        currency: true,
        timezone: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!hotel) {
      return NextResponse.json({ error: "Hotel not found" }, { status: 404 });
    }

    return NextResponse.json({ hotel });
  } catch (error) {
    console.error("Failed to fetch hotel settings:", error);
    return NextResponse.json(
      { error: "Could not load hotel settings" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.STAFF_ADMIN);
  if (forbidden) return forbidden;

  const expectedHotel = req.headers.get("x-expected-hotel-id");
  const expectedActor = req.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== tenant.hotelId) || (expectedActor && expectedActor !== tenant.userId)) {
    return NextResponse.json({ error: "The active hotel or user changed. Refresh settings before saving." }, { status: 409 });
  }
  const validation = validateMutation(req, settingsSchema, await readMutationBody(req), {});
  if (validation.response) return validation.response;
  const body = validation.data;

  const updateData: {
    name?: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    currency?: string;
    timezone?: string;
  } = {};

  if (body.name !== undefined) {
    const cleanName = typeof body.name === "string" ? body.name.trim() : "";
    if (cleanName.length < 2 || cleanName.length > 100) {
      return NextResponse.json(
        { error: "Hotel name must be between 2 and 100 characters." },
        { status: 400 }
      );
    }
    updateData.name = cleanName;
  }

  if (body.email !== undefined) {
    if (body.email === null || body.email === "") {
      updateData.email = null;
    } else {
      const cleanEmail = typeof body.email === "string" ? body.email.trim() : "";
      if (!EMAIL_REGEX.test(cleanEmail)) {
        return NextResponse.json({ error: "Invalid email format." }, { status: 400 });
      }
      updateData.email = cleanEmail;
    }
  }

  if (body.phone !== undefined) {
    updateData.phone =
      body.phone && typeof body.phone === "string" ? body.phone.trim() : null;
  }

  if (body.address !== undefined) {
    updateData.address =
      body.address && typeof body.address === "string" ? body.address.trim() : null;
  }

  if (body.currency !== undefined) {
    const cleanCurrency = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "";
    if (!SUPPORTED_CURRENCIES.includes(cleanCurrency)) {
      return NextResponse.json(
        { error: `Supported currencies: ${SUPPORTED_CURRENCIES.join(", ")}` },
        { status: 400 }
      );
    }
    updateData.currency = cleanCurrency;
  }

  if (body.timezone !== undefined) {
    const cleanTimezone = typeof body.timezone === "string" ? body.timezone.trim() : "";
    if (cleanTimezone.length < 2 || cleanTimezone.length > 60) {
      return NextResponse.json({ error: "Invalid timezone identifier." }, { status: 400 });
    }
    updateData.timezone = cleanTimezone;
  }

  try {
    // Keep the read, hotel/subscription updates and required audit in one
    // serializable transaction. Concurrent currency edits must not make the
    // subscription decision using an obsolete hotel currency.
    const { updated, repriced } = await prisma.$transaction(async (tx) => {
      const before = await tx.hotel.findUnique({
        where: { id: tenant.hotelId },
        select: { currency: true },
      });
      const currencyChanges =
        updateData.currency !== undefined && before?.currency !== updateData.currency;
      const updated = await tx.hotel.update({
        where: { id: tenant.hotelId },
        data: updateData,
        select: {
          id: true,
          name: true,
          slug: true,
          email: true,
          phone: true,
          address: true,
          currency: true,
          timezone: true,
          status: true,
          updatedAt: true,
        },
      });

      let repriced: { currency: string; amount: number } | null = null;
      if (currencyChanges) {
        const sub = await tx.subscription.findUnique({ where: { hotelId: tenant.hotelId } });
        if (sub) {
          const nextCurrency = normaliseBillingCurrency(updated.currency);
          if (nextCurrency !== normaliseBillingCurrency(sub.currency)) {
            // An unapproved placeholder schedule cannot silently rewrite a
            // customer's stored subscription amount or currency.
            if (!PRICING_CONFIG.isScheduleApproved) throw new BillingScheduleUnapproved();
            const nextAmount = priceForSubscription({
              planId: sub.planId,
              billingInterval: sub.billingInterval ?? BillingInterval.MONTHLY,
              currency: nextCurrency,
            });
            if (nextAmount !== null) {
              await tx.subscription.update({
                where: { hotelId: tenant.hotelId },
                data: { currency: nextCurrency, amount: nextAmount },
              });
              repriced = { currency: nextCurrency, amount: nextAmount };
            }
          }
        }
      }

      await recordAudit(
        {
          hotelId: tenant.hotelId,
          userId: tenant.userId,
          action: "HOTEL_SETTINGS_UPDATED",
          entity: "HOTEL",
          entityId: tenant.hotelId,
          metadata: {
            fields: Object.keys(updateData),
            previousCurrency: before?.currency ?? null,
            newCurrency: updated.currency,
            subscriptionRepriced: repriced,
          },
        },
        tx,
        { strict: true }
      );

      return { updated, repriced };
    }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 });

    return NextResponse.json({
      hotel: updated,
      message: "Hotel settings updated successfully.",
      ...(repriced ? { subscriptionRepriced: repriced } : {}),
    });
  } catch (error) {
    if (error instanceof BillingScheduleUnapproved) return NextResponse.json({ error: "This change would alter subscription billing using an unapproved price schedule. Contact platform billing to review the currency before changing it." }, { status: 409 });
    console.error("Failed to update hotel settings:", error);
    return NextResponse.json(
      { error: "Could not save hotel settings. Please try again." },
      { status: 500 }
    );
  }
}
