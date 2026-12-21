import { beforeEach, describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import { resolveSnapshotExtensionRates } from "@/lib/pricing/extension";

const mocks = vi.hoisted(() => ({
  getTenantFromRoute: vi.fn(),
  requireRole: vi.fn(() => null),
  requireModule: vi.fn(async () => null),
  validateRoomStayMutation: vi.fn(),
  recordAudit: vi.fn(async () => undefined),
  reservationFindUnique: vi.fn(),
  reservationExtensionFindFirst: vi.fn(async () => null),
  reservationExtensionCreate: vi.fn(),
  reservationRoomFindFirst: vi.fn(async () => null),
  reservationPriceSnapshotFindFirst: vi.fn(async () => null),
  reservationUpdate: vi.fn(async () => undefined),
  folioItemCreate: vi.fn(),
  createdFolioItems: [] as Array<Record<string, unknown>>,
  createdExtensions: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: mocks.getTenantFromRoute,
  requireRole: mocks.requireRole,
  requireModule: mocks.requireModule,
  ROLE_GROUPS: {
    GUEST_STAYS: ["HOTEL_OWNER", "HOTEL_ADMIN", "MANAGER", "RECEPTIONIST"],
  },
}));

vi.mock("@/lib/room-stay-mutation-validation", () => ({
  validateRoomStayMutation: mocks.validateRoomStayMutation,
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
      if (query.includes("UNION ALL")) return [];
      return [{ locked: "1" }];
    }),
    $executeRaw: vi.fn(async () => 0),
    reservation: {
      findUnique: mocks.reservationFindUnique,
      update: mocks.reservationUpdate,
    },
    reservationExtension: {
      findFirst: mocks.reservationExtensionFindFirst,
      create: mocks.reservationExtensionCreate,
    },
    reservationRoom: {
      findFirst: mocks.reservationRoomFindFirst,
    },
    reservationPriceSnapshot: {
      findFirst: mocks.reservationPriceSnapshotFindFirst,
    },
    folioItem: {
      create: mocks.folioItemCreate,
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

import { POST as extendStay } from "@/app/api/reservations/[id]/extend/route";

const tenant = {
  hotelId: "hotel-1",
  userId: "user-1",
  role: "HOTEL_OWNER",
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
  mocks.createdFolioItems = [];
  mocks.createdExtensions = [];
  mocks.getTenantFromRoute.mockResolvedValue(tenant);
  mocks.requireRole.mockReturnValue(null);
  mocks.requireModule.mockResolvedValue(null);
  mocks.reservationExtensionFindFirst.mockResolvedValue(null);
  mocks.reservationRoomFindFirst.mockResolvedValue(null);
  mocks.reservationPriceSnapshotFindFirst.mockResolvedValue(null);
  mocks.folioItemCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    const id = `fi-${mocks.createdFolioItems.length + 1}`;
    const row = { id, ...data };
    mocks.createdFolioItems.push(row);
    return row;
  });
  mocks.reservationExtensionCreate.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: "ext-1", ...data };
      mocks.createdExtensions.push(row);
      return row;
    }
  );
});

describe("resolveSnapshotExtensionRates", () => {
  it("resolves MODULAR_PRICING room and meal plan rates and ignores one-time discounts", () => {
    const result = resolveSnapshotExtensionRates(
      {
        pricingModel: "MODULAR_PRICING",
        breakdown: {
          lines: [
            { kind: "ROOM", code: "ROOM", label: "Deluxe", quantity: 1, unitPrice: 2000, amount: 2000 },
            { kind: "MEAL_PLAN", code: "MEAL_PLAN", label: "Half Board", quantity: 1, unitPrice: 400, amount: 400 },
            { kind: "DISCOUNT", code: "DISCOUNT", label: "Discount", quantity: 1, unitPrice: 150, amount: -150 },
          ],
        },
      },
      1
    );

    expect(result).toEqual({
      ok: true,
      pricingModel: "MODULAR_PRICING",
      roomNightlyRate: 2000,
      mealNightlyRate: 400,
      mealLabel: "Half Board",
      totalNightlyRate: 2400,
      addons: [{ type: "OTHER_SERVICE", label: "Half Board", nightlyRate: 400 }],
    });
  });

  it("handles room-only MODULAR_PRICING snapshots without addons", () => {
    const result = resolveSnapshotExtensionRates(
      {
        pricingModel: "MODULAR_PRICING",
        breakdown: {
          lines: [
            { kind: "ROOM", code: "ROOM", label: "Standard", quantity: 2, unitPrice: 120, amount: 240 },
          ],
        },
      },
      1
    );

    expect(result).toEqual({
      ok: true,
      pricingModel: "MODULAR_PRICING",
      roomNightlyRate: 120,
      mealNightlyRate: 0,
      mealLabel: null,
      totalNightlyRate: 120,
      addons: [],
    });
  });

  it("combines ROOM and ADJUSTMENT into roomNightlyRate for CUSTOM_RATE_RULES", () => {
    const result = resolveSnapshotExtensionRates(
      {
        pricingModel: "CUSTOM_RATE_RULES",
        breakdown: {
          lines: [
            { kind: "ROOM", code: "ROOM", label: "Suite", quantity: 3, unitPrice: 1500, amount: 4500 },
            { kind: "ADJUSTMENT", code: "OCCUPANCY", label: "Double", quantity: 3, unitPrice: 300, amount: 900 },
            { kind: "MEAL_PLAN", code: "MEAL_PLAN", label: "Full Board", quantity: 3, unitPrice: 400, amount: 1200 },
          ],
        },
      },
      1
    );

    expect(result).toEqual({
      ok: true,
      pricingModel: "CUSTOM_RATE_RULES",
      roomNightlyRate: 1800,
      mealNightlyRate: 400,
      mealLabel: "Full Board",
      totalNightlyRate: 2200,
      addons: [{ type: "OTHER_SERVICE", label: "Full Board", nightlyRate: 400 }],
    });
  });

  it("fails closed for multi-room stays, missing room lines, bad values, and unknown line kinds", () => {
    const validBreakdown = {
      lines: [{ kind: "ROOM", unitPrice: 100, label: "Room" }],
    };

    expect(resolveSnapshotExtensionRates({ pricingModel: "MODULAR_PRICING", breakdown: validBreakdown }, 2)).toMatchObject({
      ok: false,
      code: "MULTI_ROOM_EXTENSION_UNAVAILABLE",
    });

    expect(resolveSnapshotExtensionRates({ pricingModel: "MODULAR_PRICING", breakdown: null }, 1)).toMatchObject({
      ok: false,
      code: "INVALID_SNAPSHOT_BREAKDOWN",
    });

    expect(
      resolveSnapshotExtensionRates(
        { pricingModel: "MODULAR_PRICING", breakdown: { lines: [{ kind: "MEAL_PLAN", unitPrice: 50, label: "BB" }] } },
        1
      )
    ).toMatchObject({ ok: false, code: "INVALID_SNAPSHOT_BREAKDOWN" });

    expect(
      resolveSnapshotExtensionRates(
        { pricingModel: "CUSTOM_RATE_RULES", breakdown: { lines: [{ kind: "ROOM", unitPrice: -10, label: "Room" }] } },
        1
      )
    ).toMatchObject({ ok: false, code: "INVALID_SNAPSHOT_BREAKDOWN" });

    expect(
      resolveSnapshotExtensionRates(
        {
          pricingModel: "MODULAR_PRICING",
          breakdown: {
            lines: [
              { kind: "ROOM", unitPrice: 100, label: "Room" },
              { kind: "EXTRA_BED", unitPrice: 25, label: "Extra bed" },
            ],
          },
        },
        1
      )
    ).toMatchObject({ ok: false, code: "INVALID_SNAPSHOT_BREAKDOWN" });
  });
});

describe("POST /api/reservations/[id]/extend for MODULAR_PRICING and CUSTOM_RATE_RULES", () => {
  const baseReservation = {
    id: "res-mod",
    hotelId: "hotel-1",
    status: "CHECKED_IN",
    checkInDate: new Date("2026-12-21T00:00:00.000Z"),
    checkOutDate: new Date("2026-12-22T00:00:00.000Z"),
    rooms: [
      {
        roomId: "room-1",
        rate: new Decimal("2000.00"),
        room: { id: "room-1", number: "101", roomTypeId: "rt-1" },
      },
    ],
    folios: [
      {
        id: "folio-1",
        items: [{ total: "2000.00" }, { total: "400.00" }],
        payments: [{ amount: "2000.00" }],
      },
    ],
  };

  it("extends a MODULAR_PRICING stay with room and meal plan charges and records strict audit metadata", async () => {
    mocks.validateRoomStayMutation.mockResolvedValue({
      response: null,
      data: { checkOutDate: "2026-12-23T00:00:00.000Z", note: "Guest stayed extra night" },
    });
    mocks.reservationFindUnique.mockResolvedValue(baseReservation);
    mocks.reservationPriceSnapshotFindFirst.mockResolvedValue({
      version: 2,
      currency: "USD",
      nights: 1,
      grandTotal: new Decimal("2400.00"),
      pricingModel: "MODULAR_PRICING",
      breakdown: {
        lines: [
          { kind: "ROOM", code: "ROOM", label: "Deluxe", quantity: 1, unitPrice: 2000, amount: 2000 },
          { kind: "MEAL_PLAN", code: "MEAL_PLAN", label: "Half Board", quantity: 1, unitPrice: 400, amount: 400 },
          { kind: "DISCOUNT", code: "DISCOUNT", label: "Discount", quantity: 1, unitPrice: 100, amount: -100 },
        ],
      },
    });

    const res = await extendStay(
      new Request("http://localhost/api/reservations/res-mod/extend", { method: "POST" }),
      { params: Promise.resolve({ id: "res-mod" }) }
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.additionalNights).toBe(1);
    expect(data.additionalCharge).toBe(2400);
    expect(data.nightlyRate).toBe(2400);
    expect(data.roomNightlyRate).toBe(2000);
    expect(data.mealNightlyRate).toBe(400);
    expect(data.totalNightlyRate).toBe(2400);
    expect(data.required).toBe(4800);
    expect(data.paid).toBe(2000);
    expect(data.balance).toBe(2800);

    expect(mocks.createdFolioItems).toEqual([
      {
        id: "fi-1",
        folioId: "folio-1",
        type: "ROOM_CHARGE",
        description: "Room 101 — extension: 1 night(s)",
        quantity: 1,
        unitPrice: 2000,
        taxRate: 0,
        total: 2000,
      },
      {
        id: "fi-2",
        folioId: "folio-1",
        type: "OTHER_SERVICE",
        description: "Half Board — extension: 1 night(s)",
        quantity: 1,
        unitPrice: 400,
        taxRate: 0,
        total: 400,
      },
    ]);

    expect(mocks.createdExtensions[0]).toMatchObject({
      nightlyRate: 2400,
      additionalCharge: 2400,
      folioItemIds: ["fi-1", "fi-2"],
      priceVersion: 2,
    });
    expect((mocks.createdExtensions[0].rooms as Array<Record<string, unknown>>)[0]).toMatchObject({
      nightlyRate: 2000,
      amount: 2000,
    });

    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "RESERVATION_EXTENDED",
        metadata: expect.objectContaining({
          pricingModel: "MODULAR_PRICING",
          roomNightlyRate: 2000,
          mealNightlyRate: 400,
          totalNightlyRate: 2400,
          additionalCharge: 2400,
          folioItemIds: ["fi-1", "fi-2"],
          addons: [
            { type: "OTHER_SERVICE", label: "Half Board", nightlyRate: 400, nights: 1, amount: 400 },
          ],
        }),
      }),
      expect.anything(),
      { strict: true }
    );
  });

  it("extends a CUSTOM_RATE_RULES stay across multiple nights with exact Decimal arithmetic", async () => {
    mocks.validateRoomStayMutation.mockResolvedValue({
      response: null,
      data: { checkOutDate: "2026-12-25T00:00:00.000Z" },
    });
    mocks.reservationFindUnique.mockResolvedValue({
      ...baseReservation,
      rooms: [
        {
          roomId: "room-1",
          rate: new Decimal("1800.10"),
          room: { id: "room-1", number: "101", roomTypeId: "rt-1" },
        },
      ],
      folios: [
        {
          id: "folio-1",
          items: [{ total: "2200.30" }],
          payments: [{ amount: "500.00" }],
        },
      ],
    });
    mocks.reservationPriceSnapshotFindFirst.mockResolvedValue({
      version: 1,
      currency: "USD",
      nights: 1,
      grandTotal: new Decimal("2200.30"),
      pricingModel: "CUSTOM_RATE_RULES",
      breakdown: {
        lines: [
          { kind: "ROOM", code: "ROOM", label: "Suite", quantity: 1, unitPrice: 1500.05, amount: 1500.05 },
          { kind: "ADJUSTMENT", code: "OCCUPANCY", label: "Double", quantity: 1, unitPrice: 300.05, amount: 300.05 },
          { kind: "MEAL_PLAN", code: "MEAL_PLAN", label: "Full Board", quantity: 1, unitPrice: 400.2, amount: 400.2 },
        ],
      },
    });

    const res = await extendStay(
      new Request("http://localhost/api/reservations/res-mod/extend", { method: "POST" }),
      { params: Promise.resolve({ id: "res-mod" }) }
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.additionalNights).toBe(3);
    expect(data.roomNightlyRate).toBe(1800.1);
    expect(data.mealNightlyRate).toBe(400.2);
    expect(data.totalNightlyRate).toBe(2200.3);
    expect(data.additionalCharge).toBe(6600.9);
    expect(data.required).toBe(8801.2);
    expect(data.balance).toBe(8301.2);
  });

  it("returns 409 without creating folio items when a modular snapshot breakdown is invalid", async () => {
    mocks.validateRoomStayMutation.mockResolvedValue({
      response: null,
      data: { checkOutDate: "2026-12-23T00:00:00.000Z" },
    });
    mocks.reservationFindUnique.mockResolvedValue(baseReservation);
    mocks.reservationPriceSnapshotFindFirst.mockResolvedValue({
      version: 1,
      currency: "USD",
      nights: 1,
      grandTotal: new Decimal("2400.00"),
      pricingModel: "MODULAR_PRICING",
      breakdown: { lines: [] },
    });

    const res = await extendStay(
      new Request("http://localhost/api/reservations/res-mod/extend", { method: "POST" }),
      { params: Promise.resolve({ id: "res-mod" }) }
    );

    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.code).toBe("INVALID_SNAPSHOT_BREAKDOWN");
    expect(mocks.createdFolioItems).toHaveLength(0);
    expect(mocks.createdExtensions).toHaveLength(0);
  });
});
