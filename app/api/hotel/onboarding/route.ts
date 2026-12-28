import { readMutationBody, validateMutation, onboardingSchema } from "@/lib/staff-settings-validation";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isDatabaseConfigured } from "@/lib/db-safety-guard";
import { getNewHotelAdminEmailConfig, sendNewHotelOnboardedEmail } from "@/lib/transactional-email";
import {
  BillingInterval as PlansBillingInterval,
  calculateBandPricing,
  getBandForRoomCount,
  normaliseBillingCurrency,
} from "@/lib/plans";
import {
  BillingInterval,
  HotelRole,
  HotelStatus,
  MembershipStatus,
  SubscriptionStatus,
} from "@prisma/client";

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SUPPORTED_CURRENCIES = ["KES", "USD", "EUR", "GBP", "TZS", "UGX", "RWF", "ZAR", "AED"];
const MS_PER_DAY = 86_400_000;

function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function getUniqueConstraintTarget(error: unknown): string {
  if (!error || typeof error !== "object" || !("code" in error) || error.code !== "P2002") {
    return "";
  }
  const target = "meta" in error && error.meta && typeof error.meta === "object" && "target" in error.meta
    ? error.meta.target
    : undefined;
  if (Array.isArray(target)) return target.map((field) => String(field).toLowerCase()).join(",");
  return typeof target === "string" ? target.toLowerCase() : "";
}

function isSlugUniqueViolation(error: unknown): boolean {
  return getUniqueConstraintTarget(error).includes("slug");
}

function isSubscriptionUniqueViolation(error: unknown): boolean {
  const target = getUniqueConstraintTarget(error);
  return target.includes("hotelid") || target.includes("subscription");
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function POST(req: Request) {
  // 1. Authoritative Session Check
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "UNAUTHENTICATED", message: "Sign-in required to create a hotel workspace." },
      { status: 401 }
    );
  }

  const userId = session.user.id;

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Hotel setup is unavailable while the database is not configured." },
      { status: 503 }
    );
  }

  // Verify user is active in database
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true, name: true, email: true },
  });

  if (!user || !user.isActive) {
    return NextResponse.json(
      { error: "ACCOUNT_INACTIVE", message: "User account is inactive or not found." },
      { status: 403 }
    );
  }

  const validation = validateMutation(req, onboardingSchema, await readMutationBody(req), { onboarding: true });
  if (validation.response) return validation.response;
  const body = validation.data;

  const rawName = typeof body?.name === "string" ? body.name.trim() : "";
  let rawSlug = typeof body?.slug === "string" ? body.slug.trim().toLowerCase() : "";
  const currency = typeof body?.currency === "string" ? body.currency.trim().toUpperCase() : "KES";
  const timezone = typeof body?.timezone === "string" ? body.timezone.trim() : "Africa/Nairobi";
  const email = typeof body?.email === "string" && body.email.trim() ? body.email.trim() : null;
  const phone = typeof body?.phone === "string" && body.phone.trim() ? body.phone.trim() : null;
  const address = typeof body?.address === "string" && body.address.trim() ? body.address.trim() : null;

  if (!rawName || rawName.length < 2 || rawName.length > 100) {
    return NextResponse.json(
      { error: "INVALID_NAME", message: "Hotel name must be between 2 and 100 characters." },
      { status: 400 }
    );
  }

  if (!rawSlug) {
    rawSlug = slugify(rawName);
  }

  if (!rawSlug || rawSlug.length < 2 || rawSlug.length > 60 || !SLUG_REGEX.test(rawSlug)) {
    return NextResponse.json(
      {
        error: "INVALID_SLUG",
        message: "Hotel workspace slug must contain only lowercase alphanumeric characters and single hyphens (2-60 chars).",
      },
      { status: 400 }
    );
  }

  if (!SUPPORTED_CURRENCIES.includes(currency)) {
    return NextResponse.json(
      {
        error: "INVALID_CURRENCY",
        message: `Unsupported currency. Choose one of: ${SUPPORTED_CURRENCIES.join(", ")}.`,
      },
      { status: 400 }
    );
  }

  if (timezone.length < 2 || timezone.length > 60 || !isValidTimeZone(timezone)) {
    return NextResponse.json(
      { error: "INVALID_TIMEZONE", message: "A valid IANA timezone identifier is required." },
      { status: 400 }
    );
  }

  // 3. Atomic Hotel, Owner Membership, Subscription, and Payment Method Creation
  try {
    const result = await prisma.$transaction(async (tx) => {
      // Check slug uniqueness
      const existingHotel = await tx.hotel.findUnique({
        where: { slug: rawSlug },
      });

      if (existingHotel) {
        throw new Error("SLUG_ALREADY_EXISTS");
      }

      // Create Hotel Workspace aligned with initial TRIALING subscription lifecycle
      const hotel = await tx.hotel.create({
        data: {
          name: rawName,
          slug: rawSlug,
          currency,
          timezone,
          email,
          phone,
          address,
          status: HotelStatus.TRIALING,
        },
      });

      // Assign Creator as HOTEL_OWNER
      const membership = await tx.hotelMembership.create({
        data: {
          userId,
          hotelId: hotel.id,
          role: HotelRole.HOTEL_OWNER,
          status: MembershipStatus.ACTIVE,
        },
      });

      // Guard against duplicate subscriptions for the same hotel
      const existingSubscription = await tx.subscription.findUnique({
        where: { hotelId: hotel.id },
        select: { id: true },
      });

      if (existingSubscription) {
        throw new Error("SUBSCRIPTION_ALREADY_EXISTS");
      }

      // Create initial 30-day BAND_1_10 TRIALING subscription atomically
      const targetBand = getBandForRoomCount(0);
      const trialStartsAt = new Date();
      const trialEndsAt = new Date(trialStartsAt.getTime() + targetBand.trialDurationDays * MS_PER_DAY);
      const billingCurrency = normaliseBillingCurrency(currency);
      const pricing = calculateBandPricing({
        roomCount: 0,
        billingInterval: PlansBillingInterval.MONTHLY,
        currency: billingCurrency,
      });

      const subscription = await tx.subscription.create({
        data: {
          hotelId: hotel.id,
          planId: targetBand.id,
          status: SubscriptionStatus.TRIALING,
          trialStartsAt,
          trialEndsAt,
          currentPeriodStartsAt: trialStartsAt,
          currentPeriodEndsAt: trialEndsAt,
          billingInterval: BillingInterval.MONTHLY,
          amount: pricing.calculatedPrice,
          currency: billingCurrency,
          metadata: {
            source: "ONBOARDING",
            bootstrappedAt: trialStartsAt.toISOString(),
            initialRoomCount: 0,
            bandName: targetBand.name,
          },
        },
      });

      // Bootstrap initial standard payment methods for convenience
      const standardPaymentMethods = [
        "Cash",
        "Credit / Debit Card",
        "Mobile Money / M-Pesa",
        "Bank Transfer",
      ];

      for (const name of standardPaymentMethods) {
        await tx.paymentMethod.create({
          data: {
            hotelId: hotel.id,
            name,
          },
        });
      }

      return { hotel, membership, subscription };
    }, { maxWait: 10_000, timeout: 30_000 });

    // 3b. Best-effort admin alert (never fails hotel onboarding)
    try {
      const adminEmailConfig = getNewHotelAdminEmailConfig();
      if (adminEmailConfig.enabled) {
        const notifyResult = await sendNewHotelOnboardedEmail(
          {
            hotelId: result.hotel.id,
            hotelName: result.hotel.name,
            hotelSlug: result.hotel.slug,
            ownerName: user.name || session.user.name || "Hotel Owner",
            ownerEmail: user.email || session.user.email || "",
            hotelEmail: email,
            phone,
            address,
            currency: result.hotel.currency,
            timezone: result.hotel.timezone,
            planId: result.subscription.planId,
            trialEndsAt: result.subscription.trialEndsAt?.toISOString() ?? null,
            idempotencyKey: `hotel-onboarded/${result.hotel.id}`,
          },
          adminEmailConfig
        );
        if (notifyResult.status !== "accepted") {
          console.error("New hotel onboarding email delivery was not accepted", {
            hotelId: result.hotel.id,
            status: notifyResult.status,
            httpStatus: "httpStatus" in notifyResult ? notifyResult.httpStatus : undefined,
          });
        }
      }
    } catch (emailError) {
      console.error("New hotel onboarding email notification failed", {
        hotelId: result.hotel.id,
        error: emailError instanceof Error ? emailError.message : "unknown",
      });
    }

    // 4. Set Active Hotel Cookie & Return Context
    const response = NextResponse.json(
      {
        hotel: {
          id: result.hotel.id,
          name: result.hotel.name,
          slug: result.hotel.slug,
          currency: result.hotel.currency,
          timezone: result.hotel.timezone,
          status: result.hotel.status,
        },
        role: result.membership.role,
        subscription: {
          id: result.subscription.id,
          planId: result.subscription.planId,
          status: result.subscription.status,
          billingInterval: result.subscription.billingInterval,
          currency: result.subscription.currency,
          amount: Number(result.subscription.amount),
          trialStartsAt: result.subscription.trialStartsAt.toISOString(),
          trialEndsAt: result.subscription.trialEndsAt?.toISOString() ?? null,
        },
        message: "Hotel workspace created successfully.",
      },
      { status: 201 }
    );

    response.cookies.set("active_hotel_id", result.hotel.id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 30 * 24 * 60 * 60, // 30 days
    });

    return response;
  } catch (error: any) {
    if (error?.message === "SLUG_ALREADY_EXISTS" || isSlugUniqueViolation(error)) {
      return NextResponse.json(
        {
          error: "SLUG_ALREADY_EXISTS",
          message: `The workspace slug '${rawSlug}' is already taken. Please choose another slug.`,
        },
        { status: 409 }
      );
    }

    if (error?.message === "SUBSCRIPTION_ALREADY_EXISTS" || isSubscriptionUniqueViolation(error)) {
      return NextResponse.json(
        {
          error: "SUBSCRIPTION_ALREADY_EXISTS",
          message: "A subscription already exists for this hotel workspace.",
        },
        { status: 409 }
      );
    }

    console.error("Failed to onboard hotel workspace:", error);
    return NextResponse.json(
      { error: "SERVER_ERROR", message: "Failed to create hotel workspace. Please try again." },
      { status: 500 }
    );
  }
}
