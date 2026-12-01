import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requirePageRole: vi.fn(),
  roomCount: vi.fn(),
  reservationCount: vi.fn(),
  paymentAggregate: vi.fn(),
  financialBalancesQuery: vi.fn(),
  folioItemAggregate: vi.fn(),
  membershipCount: vi.fn(),
  menuItemCount: vi.fn(),
  context: {
    hotelId: "hotel-a",
    userId: "user-a",
    role: "HOTEL_OWNER" as string,
    hotel: { name: "Hotel A", slug: "hotel-a", currency: "KES", timezone: "Africa/Nairobi" },
  },
  roles: {
    ALL_STAFF: ["HOTEL_OWNER", "HOTEL_ADMIN", "MANAGER", "RECEPTIONIST", "ACCOUNTANT", "HOUSEKEEPER", "WAITER", "CASHIER", "TECHNICIAN"],
    FINANCIAL_REPORTS: ["HOTEL_OWNER", "HOTEL_ADMIN", "MANAGER", "ACCOUNTANT"],
  },
}));

vi.mock("@/lib/page-auth", () => ({ requirePageRole: mocks.requirePageRole }));
vi.mock("@/lib/permissions", () => ({
  ROLE_GROUPS: mocks.roles,
  hasRole: (role: string, allowed: string[]) => allowed.includes(role),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    room: { count: mocks.roomCount },
    reservation: { count: mocks.reservationCount },
    payment: { aggregate: mocks.paymentAggregate },
    folioItem: { aggregate: mocks.folioItemAggregate },
    $queryRaw: mocks.financialBalancesQuery,
    hotelMembership: { count: mocks.membershipCount },
    menuItem: { count: mocks.menuItemCount },
  },
}));
vi.mock("next/link", () => ({ default: () => null }));
vi.mock("lucide-react", () => ({
  BedDouble: () => null,
  Users: () => null,
  Settings: () => null,
  UtensilsCrossed: () => null,
  ArrowRight: () => null,
  CheckCircle2: () => null,
  CalendarRange: () => null,
  Boxes: () => null,
}));

import DashboardPage from "@/app/dashboard/page";

function textContent(node: any): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join(" ");
  return textContent(node?.props?.children);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.role = "HOTEL_OWNER";
  mocks.requirePageRole.mockResolvedValue(mocks.context);
  mocks.roomCount.mockResolvedValue(10);
  mocks.reservationCount.mockResolvedValue(2);
  mocks.paymentAggregate.mockResolvedValue({ _sum: { amount: 500 } });
  mocks.folioItemAggregate.mockResolvedValue({ _sum: { total: 900 } });
  // SQL adapter double returns sums of distinct folio balances: 400 debt, 350 credit.
  mocks.financialBalancesQuery.mockResolvedValue([{ invalid: false, revenue: "500.00", debt: "400.00", credit: "350.00" }]);
  mocks.membershipCount.mockResolvedValue(4);
  mocks.menuItemCount.mockResolvedValue(8);
});

describe("dashboard financial KPI authorization", () => {
  it("loads and renders financial aggregates for a permitted role", async () => {
    const page = await DashboardPage();

    expect(mocks.requirePageRole).toHaveBeenCalledWith(mocks.roles.ALL_STAFF, "RESERVATIONS");
    expect(mocks.paymentAggregate).not.toHaveBeenCalled();
    expect(mocks.financialBalancesQuery).toHaveBeenCalledOnce();
    expect(mocks.financialBalancesQuery.mock.calls[0].slice(1)).toContain("hotel-a");
    expect(textContent(page)).toContain("Today's Net Payments");
    expect(textContent(page)).toContain("Outstanding Balance");
    expect(textContent(page)).toContain("Guest Credit");
    expect(textContent(page)).toContain("500");
    expect(textContent(page)).toContain("400");
    expect(textContent(page)).toContain("350");
    expect(textContent(page)).toContain("Historical transaction currency is unverified");
    expect(textContent(page)).not.toContain("KES 500");
  });

  it("uses the hotel's day for reservations and payment timestamps", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-03T22:30:00Z"));
      await DashboardPage();
      expect(mocks.reservationCount.mock.calls[0][0].where.checkInDate).toEqual({ gte: new Date("2026-11-04T00:00:00Z"), lt: new Date("2026-11-05T00:00:00Z") });
      expect(mocks.reservationCount.mock.calls[1][0].where.checkOutDate).toEqual({ gte: new Date("2026-11-04T00:00:00Z"), lt: new Date("2026-11-05T00:00:00Z") });
      const boundDates = mocks.financialBalancesQuery.mock.calls[0].slice(1).filter((v: unknown) => v instanceof Date).map((d: Date) => d.toISOString());
      expect(boundDates).toContain("2026-11-03T21:00:00.000Z");
      expect(boundDates).toContain("2026-11-04T21:00:00.000Z");
    } finally { vi.useRealTimers(); }
  });

  it("shows unavailable rather than zero when financial inputs are inconsistent", async () => {
    mocks.financialBalancesQuery.mockResolvedValue([{ invalid: true, revenue: "0", debt: "0", credit: "0" }]);
    const content = textContent(await DashboardPage());
    expect(content).toContain("Financial totals are unavailable");
    expect(content).toContain("Unavailable"); expect(content).not.toContain("KES 0");
  });
  it("does not query or serialize financial aggregates for a receptionist", async () => {
    mocks.context.role = "RECEPTIONIST";

    const page = await DashboardPage();

    expect(mocks.paymentAggregate).not.toHaveBeenCalled();
    expect(mocks.folioItemAggregate).not.toHaveBeenCalled();
    expect(mocks.financialBalancesQuery).not.toHaveBeenCalled();
    expect(textContent(page)).not.toContain("Today's Net Payments");
    expect(textContent(page)).not.toContain("Outstanding Balance");
    expect(textContent(page)).not.toContain("Guest Credit");
  });
});
