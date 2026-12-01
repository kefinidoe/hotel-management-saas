import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
const mocks = vi.hoisted(() => ({ role: "MANAGER", transaction: vi.fn(), reservations: vi.fn(), folioGroup: vi.fn(), payment: vi.fn(), expense: vi.fn(), restaurant: vi.fn(), inventory: vi.fn(), tariffs: vi.fn(), methods: vi.fn() }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: "hotel-a", role: mocks.role }), requireRole: (role: string, roles: string[]) => roles.includes(role) ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 }), requireModule: async () => null, ROLE_GROUPS: { FINANCIAL_REPORTS: ["MANAGER"] } }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  $transaction: mocks.transaction,
  folioItem: { groupBy: mocks.folioGroup, findMany: mocks.restaurant }, payment: { findMany: mocks.payment }, expense: { findMany: mocks.expense },
  reservation: { findMany: mocks.reservations }, inventoryItem: { findMany: mocks.inventory }, roomType: { findMany: mocks.tariffs }, paymentMethod: { findMany: mocks.methods },
} }));
import { GET } from "@/app/api/reports/route";
const req = () => new Request("https://hotel.test/api/reports?start=2026-11-01&end=2026-11-30");
beforeEach(() => {
  vi.clearAllMocks(); mocks.role = "MANAGER";
  mocks.transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn({ $queryRaw: async () => [{ invalid: false }], folioItem: { groupBy: mocks.folioGroup, findMany: mocks.restaurant }, payment: { findMany: mocks.payment }, expense: { findMany: mocks.expense }, reservation: { findMany: mocks.reservations }, inventoryItem: { findMany: mocks.inventory }, roomType: { findMany: mocks.tariffs }, paymentMethod: { findMany: mocks.methods } }));
  mocks.folioGroup.mockResolvedValue([]); mocks.payment.mockResolvedValue([]); mocks.expense.mockResolvedValue([]); mocks.restaurant.mockResolvedValue([]); mocks.inventory.mockResolvedValue([]); mocks.tariffs.mockResolvedValue([]); mocks.methods.mockResolvedValue([]);
  mocks.reservations.mockResolvedValue([{ id: "stay", code: "RSV-1", checkInDate: new Date("2026-11-02T00:00:00Z"), checkOutDate: new Date("2026-11-03T00:00:00Z"), createdAt: new Date("2026-11-01T00:00:00Z"), status: "CHECKED_IN", source: "WALK_IN", adults: 1, children: 0, discount: 0, guest: { id: "guest", fullName: "Guest", phone: null, email: null }, rooms: [{ rate: "50", room: { number: "101", roomType: { name: "Standard" } } }], folios: [
    { id: "debt", isClosed: true, items: [{ type: "OTHER_SERVICE", total: "100" }], payments: [{ amount: "20" }] },
    { id: "credit", isClosed: false, items: [{ type: "OTHER_SERVICE", total: "50" }], payments: [{ amount: "100" }] },
  ] }]);
});
describe("booking report folio balances", () => {
  it("reports debt and credit independently even when they belong to the same reservation", async () => {
    const response = await GET(req()); expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.bookingSummary).toMatchObject({ balanceDue: 80, creditBalance: 50 });
    expect(result.bookingHistory[0]).toMatchObject({ balance: 30, balanceDue: 80, creditBalance: 50 });
    expect(mocks.reservations.mock.calls[0][0].where.hotelId).toBe("hotel-a");
    expect(mocks.transaction.mock.calls[0][1]).toEqual({ isolationLevel: "RepeatableRead", timeout: 30_000 });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
  it("withholds a report rather than inventing a zero booking value for an incomplete stay", async () => {
    const rows = await mocks.reservations(); rows[0].rooms = [];
    expect((await GET(req())).status).toBe(503);
  });
  it("does not query financial data for unauthorized staff", async () => {
    mocks.role = "RECEPTIONIST";
    expect((await GET(req())).status).toBe(403);
    expect(mocks.reservations).not.toHaveBeenCalled(); expect(mocks.payment).not.toHaveBeenCalled();
  });
});
