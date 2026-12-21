import { beforeEach, describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";

const mocks = vi.hoisted(() => ({
  getTenantFromRoute: vi.fn(),
  requireRole: vi.fn(() => null),
  requireModule: vi.fn(async () => null),
  recordAudit: vi.fn(async () => undefined),
  reservationFindUnique: vi.fn(),
  reservationUpdate: vi.fn(),
  reservationRoomUpdate: vi.fn(),
  reservationPriceSnapshotCreate: vi.fn(),
  reservationPriceChangeCreate: vi.fn(),
  roomTypeFindUnique: vi.fn(),
  hotelMealPricingFindMany: vi.fn(),
  mealPlanRateFindFirst: vi.fn(),
  occupancyRateRuleFindFirst: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: mocks.getTenantFromRoute,
  requireRole: mocks.requireRole,
  requireModule: mocks.requireModule,
  ROLE_GROUPS: {
    MANAGEMENT: ["HOTEL_OWNER", "HOTEL_ADMIN", "MANAGER"],
  },
}));

vi.mock("@/lib/audit", () => ({
  AuditPersistenceError: class AuditPersistenceError extends Error {},
  recordAudit: mocks.recordAudit,
}));

vi.mock("@/lib/prisma", () => {
  const tx = {
    $queryRaw: vi.fn(async (sql: TemplateStringsArray) => {
      const query = sql.join("");
      if (query.includes("AS invalid")) return [{ invalid: false }];
      if (query.includes('FROM "Hotel"')) return [{ currency: "USD" }];
      if (query.includes('FROM "Reservation"')) return [{ id: "res-1" }];
      return [{ locked: "1" }];
    }),
    $executeRaw: vi.fn(async () => 0),
    reservation: {
      findUnique: mocks.reservationFindUnique,
      update: mocks.reservationUpdate,
    },
    reservationRoom: {
      update: mocks.reservationRoomUpdate,
    },
    reservationPriceSnapshot: {
      create: mocks.reservationPriceSnapshotCreate,
    },
    reservationPriceChange: {
      create: mocks.reservationPriceChangeCreate,
    },
    roomType: {
      findUnique: mocks.roomTypeFindUnique,
    },
    hotelMealPricing: {
      findMany: mocks.hotelMealPricingFindMany,
    },
    mealPlanRate: {
      findFirst: mocks.mealPlanRateFindFirst,
    },
    occupancyRateRule: {
      findFirst: mocks.occupancyRateRuleFindFirst,
    },
  };

  return {
    prisma: {
      ...tx,
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) =>
        callback(tx)
      ),
    },
  };
});

import { POST as repriceReservation } from "@/app/api/reservations/[id]/reprice/route";

const tenant = {
  hotelId: "hotel-1",
  userId: "user-1",
  role: "MANAGER",
  hotel: {
    id: "hotel-1",
    name: "Jamo Resort",
    slug: "jamo-resort",
    currency: "USD",
    timezone: "UTC",
    status: "ACTIVE",
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getTenantFromRoute.mockResolvedValue(tenant);
  mocks.requireRole.mockReturnValue(null);
  mocks.requireModule.mockResolvedValue(null);
  mocks.reservationUpdate.mockResolvedValue(undefined);
  mocks.reservationRoomUpdate.mockResolvedValue(undefined);
  mocks.reservationPriceChangeCreate.mockResolvedValue({ id: "chg-1" });
  mocks.reservationPriceSnapshotCreate.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({ id: "snap-2", ...data })
  );
});

describe("POST /api/reservations/[id]/reprice for MODULAR_PRICING and CUSTOM_RATE_RULES", () => {
  it("reprices a MODULAR_PRICING reservation at current room and meal rates and appends version 2", async () => {
    mocks.reservationFindUnique.mockResolvedValue({
      id: "res-1",
      status: "CONFIRMED",
      checkInDate: new Date("2026-12-25T00:00:00.000Z"),
      checkOutDate: new Date("2026-12-27T00:00:00.000Z"),
      adults: 2,
      children: 0,
      discount: null,
      rooms: [{ id: "rr-1", roomId: "room-1", room: { id: "room-1", roomTypeId: "rt-1" } }],
      priceSnapshots: [
        {
          version: 1,
          pricingModel: "MODULAR_PRICING",
          occupancyName: null,
          mealPlanName: "Half Board",
          grandTotal: new Decimal("4000.00"),
          breakdown: { pricingModel: "MODULAR_PRICING", mealPlanName: "Half Board" },
        },
      ],
      folios: [],
    });
    mocks.roomTypeFindUnique.mockResolvedValue({
      id: "rt-1",
      name: "Deluxe",
      baseRate: new Decimal("2200.00"),
      extraAdultFee: new Decimal("300.00"),
      maxAdults: 3,
      maxChildren: 2,
    });
    mocks.hotelMealPricingFindMany.mockResolvedValue([
      {
        mealPlan: "HALF_BOARD",
        adultSurcharge: new Decimal("250.00"),
        childSurcharge: new Decimal("125.00"),
        isActive: true,
      },
    ]);

    const res = await repriceReservation(
      new Request("http://localhost/api/reservations/res-1/reprice", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Seasonal rate update" }),
      }),
      { params: Promise.resolve({ id: "res-1" }) }
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    // 2 nights * (room 2200 + extra adult 300 + meal 2*250=500) = 2 * 3000 = 6000
    expect(data.version).toBe(2);
    expect(data.previousTotal).toBe(4000);
    expect(data.total).toBe(6000);
    expect(data.currency).toBe("USD");
    expect(mocks.reservationRoomUpdate).toHaveBeenCalledWith({
      where: { id: "rr-1" },
      data: { rate: 2500 },
    });
    expect(mocks.reservationPriceSnapshotCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        version: 2,
        pricingModel: "MODULAR_PRICING",
        roomTotal: 5000,
        mealsTotal: 1000,
        grandTotal: 6000,
      }),
    });
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "RESERVATION_REPRICED",
        metadata: expect.objectContaining({
          previousTotal: 4000,
          newTotal: 6000,
          previousVersion: 1,
          newVersion: 2,
          reason: "Seasonal rate update",
        }),
      }),
      expect.anything(),
      { strict: true }
    );
  });

  it("reprices a CUSTOM_RATE_RULES reservation using snapshot occupancy and meal IDs", async () => {
    mocks.reservationFindUnique.mockResolvedValue({
      id: "res-1",
      status: "PENDING",
      checkInDate: new Date("2026-12-25T00:00:00.000Z"),
      checkOutDate: new Date("2026-12-28T00:00:00.000Z"),
      adults: 2,
      children: 1,
      discount: null,
      rooms: [{ id: "rr-1", roomId: "room-1", room: { id: "room-1", roomTypeId: "rt-1" } }],
      priceSnapshots: [
        {
          version: 1,
          pricingModel: "CUSTOM_RATE_RULES",
          occupancyName: "Double",
          mealPlanName: "Full Board",
          grandTotal: new Decimal("5000.00"),
          breakdown: {
            pricingModel: "CUSTOM_RATE_RULES",
            occupancyTypeId: "occ-1",
            mealPlanId: "meal-1",
          },
        },
      ],
      folios: [],
    });
    mocks.roomTypeFindUnique.mockResolvedValue({
      id: "rt-1",
      name: "Suite",
      baseRate: new Decimal("1500.00"),
      maxAdults: 3,
      maxChildren: 2,
    });
    mocks.mealPlanRateFindFirst.mockResolvedValue({
      id: "meal-1",
      name: "Full Board",
      pricePerNight: 200,
      perGuest: true,
      isActive: true,
    });
    mocks.occupancyRateRuleFindFirst.mockResolvedValue({
      id: "occ-1",
      label: "Double",
      includedAdults: 2,
      surchargeAmount: 300,
      extraAdultRate: 150,
      isActive: true,
    });

    const res = await repriceReservation(
      new Request("http://localhost/api/reservations/res-1/reprice", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Updated custom rules" }),
      }),
      { params: Promise.resolve({ id: "res-1" }) }
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    // roomNight = 1500 + 300 = 1800, mealNight = 200 * 3 guests = 600, total/night = 2400, 3 nights = 7200
    expect(data.version).toBe(2);
    expect(data.previousTotal).toBe(5000);
    expect(data.total).toBe(7200);
    expect(mocks.reservationRoomUpdate).toHaveBeenCalledWith({
      where: { id: "rr-1" },
      data: { rate: 1800 },
    });
    expect(mocks.reservationPriceSnapshotCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        version: 2,
        pricingModel: "CUSTOM_RATE_RULES",
        roomTotal: 5400,
        mealsTotal: 1800,
        grandTotal: 7200,
      }),
    });
  });

  it("returns 409 when the reservation already has folio charges or payments", async () => {
    mocks.reservationFindUnique.mockResolvedValue({
      id: "res-1",
      status: "CONFIRMED",
      checkInDate: new Date("2026-12-25T00:00:00.000Z"),
      checkOutDate: new Date("2026-12-27T00:00:00.000Z"),
      adults: 1,
      children: 0,
      discount: null,
      rooms: [{ id: "rr-1", roomId: "room-1", room: { id: "room-1", roomTypeId: "rt-1" } }],
      priceSnapshots: [
        {
          version: 1,
          pricingModel: "MODULAR_PRICING",
          occupancyName: null,
          mealPlanName: "Room Only",
          grandTotal: new Decimal("2000.00"),
          breakdown: {},
        },
      ],
      folios: [{ id: "folio-1", items: [], payments: [{ id: "pay-1", status: "COMPLETED" }] }],
    });

    const res = await repriceReservation(
      new Request("http://localhost/api/reservations/res-1/reprice", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: "res-1" }) }
    );

    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.code).toBe("RESERVATION_HAS_FINANCIAL_ACTIVITY");
    expect(mocks.reservationPriceSnapshotCreate).not.toHaveBeenCalled();
  });

  it("returns 409 when a modular meal plan cannot be resolved from the snapshot", async () => {
    mocks.reservationFindUnique.mockResolvedValue({
      id: "res-1",
      status: "CONFIRMED",
      checkInDate: new Date("2026-12-25T00:00:00.000Z"),
      checkOutDate: new Date("2026-12-27T00:00:00.000Z"),
      adults: 1,
      children: 0,
      discount: null,
      rooms: [{ id: "rr-1", roomId: "room-1", room: { id: "room-1", roomTypeId: "rt-1" } }],
      priceSnapshots: [
        {
          version: 1,
          pricingModel: "MODULAR_PRICING",
          occupancyName: null,
          mealPlanName: "Unknown Plan",
          grandTotal: new Decimal("2000.00"),
          breakdown: {},
        },
      ],
      folios: [],
    });

    const res = await repriceReservation(
      new Request("http://localhost/api/reservations/res-1/reprice", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: "res-1" }) }
    );

    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.code).toBe("INVALID_SNAPSHOT_BREAKDOWN");
    expect(mocks.reservationPriceSnapshotCreate).not.toHaveBeenCalled();
  });
});
