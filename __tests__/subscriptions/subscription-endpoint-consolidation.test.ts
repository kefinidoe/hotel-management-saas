// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
  getBillingTenantFromRoute: vi.fn(),
  getTenantFromRoute: vi.fn(),
  requireRole: vi.fn(),
  getHotelUsageAndSubscription: vi.fn(),
  getSubscriptionLifecycleSummary: vi.fn(),
  getBillingHistoryForHotel: vi.fn(),
  subscriptionFindUnique: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({
  getBillingTenantFromRoute: mocks.getBillingTenantFromRoute,
  getTenantFromRoute: mocks.getTenantFromRoute,
  requireRole: mocks.requireRole,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    subscription: {
      findUnique: mocks.subscriptionFindUnique,
    },
  },
}));

vi.mock("@/lib/entitlements", () => ({
  PAST_DUE_GRACE_PERIOD_DAYS: 7,
  SubscriptionStatusUnavailableError: class extends Error {
    code = "SUBSCRIPTION_STATUS_UNAVAILABLE";
    statusCode = 503;
  },
  getHotelUsageAndSubscription: mocks.getHotelUsageAndSubscription,
  getSubscriptionLifecycleSummary: mocks.getSubscriptionLifecycleSummary,
}));

vi.mock("@/lib/subscription-invoices", () => ({
  getBillingHistoryForHotel: mocks.getBillingHistoryForHotel,
}));

import { GET as canonicalGET, dynamic as canonicalDynamic } from "@/app/api/subscription/route";
import { GET as legacyGET, dynamic as legacyDynamic } from "@/app/api/hotel/subscription/route";

describe("Subscription endpoint consolidation (/api/subscription & /api/hotel/subscription)", () => {
  const suspendedTenant = {
    userId: "owner-1",
    hotelId: "hotel-a",
    role: "HOTEL_OWNER",
    hotel: {
      id: "hotel-a",
      name: "Hotel Alpha",
      slug: "hotel-alpha",
      currency: "KES",
      status: "SUSPENDED",
    },
  };

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getBillingTenantFromRoute.mockResolvedValue(suspendedTenant);
    mocks.getTenantFromRoute.mockImplementation(() => {
      throw new Error("Legacy getTenantFromRoute must not be called");
    });
    mocks.requireRole.mockReturnValue(null);
    mocks.subscriptionFindUnique.mockResolvedValue({ metadata: null });
    mocks.getHotelUsageAndSubscription.mockResolvedValue({
      subscription: {
        id: "sub-a",
        hotelId: "hotel-a",
        planId: "BAND_1_10",
        plan: {
          id: "BAND_1_10",
          name: "1–10 Rooms",
          tagline: "Boutique",
          description: "Desc",
          modules: ["RESERVATIONS", "FOLIOS"],
          limits: { maxRooms: 10, maxStaff: 10 },
        },
        storedStatus: "SUSPENDED",
        effectiveStatus: "SUSPENDED",
        isOperational: false,
        isOverdue: false,
        daysRemaining: null,
        trialStartsAt: new Date("2026-01-01T00:00:00Z"),
        trialEndsAt: new Date("2026-01-31T00:00:00Z"),
        currentPeriodStartsAt: new Date("2026-01-01T00:00:00Z"),
        currentPeriodEndsAt: new Date("2026-01-31T00:00:00Z"),
        billingInterval: "MONTHLY",
        amount: 3500,
        currency: "KES",
        suspensionReason: "Payment overdue",
      },
      breakdown: {
        totalConfiguredRooms: 4,
        billableActiveRooms: 4,
        decommissionedRooms: 0,
        statusBreakdown: {
          available: 4,
          occupied: 0,
          reserved: 0,
          dirty: 0,
          outOfOrder: 0,
          maintenance: 0,
        },
        isOverBandCapacity: false,
        roomsRemainingInBand: 6,
        currentBand: { id: "BAND_1_10", name: "1–10 Rooms" },
        recommendedBand: { id: "BAND_1_10", name: "1–10 Rooms" },
      },
      pricing: { calculatedPrice: 3500, currency: "KES" },
      usage: { rooms: { current: 4, max: 10 }, staff: { current: 2, max: 10 }, reservations: { total: 1 } },
    });
    mocks.getSubscriptionLifecycleSummary.mockReturnValue({
      stage: "SUSPENDED",
      accessMode: "BILLING_EXPORT_ONLY",
      canReadOperations: false,
      canWriteOperations: false,
      canExportRecords: true,
      canRecoverBilling: true,
    });
    mocks.getBillingHistoryForHotel.mockResolvedValue([
      {
        id: "inv-hotel-a-1",
        hotelId: "hotel-a",
        invoiceNumber: "INV-2026-0001",
        status: "ISSUED",
        amount: 3500,
        currency: "KES",
      },
    ]);
  });

  it("delegates /api/hotel/subscription directly to the canonical /api/subscription handler", async () => {
    expect(legacyDynamic).toBe(canonicalDynamic);
    expect(legacyGET).toBe(canonicalGET);

    const [canonicalRes, legacyRes] = await Promise.all([canonicalGET(), legacyGET()]);
    expect(canonicalRes.status).toBe(200);
    expect(legacyRes.status).toBe(200);

    const [canonicalJson, legacyJson] = await Promise.all([canonicalRes.json(), legacyRes.json()]);
    expect(legacyJson).toEqual(canonicalJson);
    expect(legacyJson.lifecycle.stage).toBe("SUSPENDED");
    expect(legacyJson.billingHistory).toHaveLength(1);
    expect(legacyJson.invoices).toEqual(legacyJson.billingHistory);
    expect(mocks.getBillingTenantFromRoute).toHaveBeenCalledTimes(2);
    expect(mocks.getTenantFromRoute).not.toHaveBeenCalled();
  });

  it("enforces STAFF_ADMIN role check and tenant scoping on both routes", async () => {
    mocks.requireRole.mockReturnValue(
      NextResponse.json({ error: "FORBIDDEN", message: "Insufficient permissions" }, { status: 403 })
    );

    const res = await legacyGET();
    expect(res.status).toBe(403);
    expect(mocks.getHotelUsageAndSubscription).not.toHaveBeenCalled();

    // Verify hotelId scoping passed to usage and billing history
    mocks.requireRole.mockReturnValue(null);
    await legacyGET();
    expect(mocks.getHotelUsageAndSubscription).toHaveBeenCalledWith("hotel-a");
    expect(mocks.getBillingHistoryForHotel).toHaveBeenCalledWith(
      "hotel-a",
      expect.objectContaining({ id: "sub-a" })
    );
  });
});
