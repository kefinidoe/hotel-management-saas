import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
const state = vi.hoisted(() => ({ hotelId: "hotel-a", role: "RECEPTIONIST", authorized: true, entitled: true, folios: [{ id: "folio-a", hotelId: "hotel-a" }, { id: "folio-b", hotelId: "hotel-b" }], rows: [] as any[], fail: false, lookups: 0 }));
vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: async () => state.authorized ? { hotelId: state.hotelId, userId: "user-a", role: state.role } : NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
  requireRole: (role: string, allowed: string[]) => allowed.includes(role) ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 }),
  requireModule: async () => state.entitled ? null : NextResponse.json({ error: "Unavailable" }, { status: 403 }),
  ROLE_GROUPS: { ACCOMMODATION_PAYMENTS: ["MANAGER", "RECEPTIONIST"] },
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  folio: { findUnique: async ({ where }: any) => { state.lookups++; return state.folios.find(f => f.id === where.id_hotelId.id && f.hotelId === where.id_hotelId.hotelId) ?? null; } },
  $queryRaw: async (_query: TemplateStringsArray, hotel: string, folio: string) => {
    if (state.fail) throw new Error("database details must not leak");
    return state.rows.filter(r => r.hotelId === hotel && r.folioId === folio).map(({ hotelId: _h, folioId: _f, ...entry }) => entry).slice(0, 51);
  },
} }));
import { GET } from "@/app/api/folios/[id]/refunds/route";
const request = (id = "folio-a", query = "") => GET(new Request(`https://hotel.test/api/folios/${id}/refunds${query}`), { params: Promise.resolve({ id }) });
beforeEach(() => {
  vi.stubEnv("REFUND_HISTORY_ENABLED", "false"); state.hotelId = "hotel-a"; state.role = "RECEPTIONIST"; state.authorized = true; state.entitled = true; state.fail = false; state.lookups = 0;
  state.rows = [{ id: "refund-a", originalPaymentId: "payment-a", amount: "25.00", currency: "KES", state: "UNKNOWN", createdAt: new Date("2026-01-01T00:00:00Z"), hotelId: "hotel-a", folioId: "folio-a" }, { id: "refund-b", originalPaymentId: "payment-b", amount: "5.00", currency: "KES", state: "SUCCEEDED", createdAt: new Date("2026-01-01T00:00:00Z"), hotelId: "hotel-b", folioId: "folio-b" }];
});
afterEach(() => vi.unstubAllEnvs());
describe("read-only refund history API", () => {
  it("requires authentication, allowed role and folio entitlement even when disabled", async () => {
    state.authorized = false; expect((await request()).status).toBe(401);
    state.authorized = true; state.role = "WAITER"; expect((await request()).status).toBe(403);
    state.role = "RECEPTIONIST"; state.entitled = false; expect((await request()).status).toBe(403);
    expect(state.lookups).toBe(0);
  });
  it("defaults to unavailable without consulting schema or folio data", async () => {
    const res = await request(); expect(res.status).toBe(200); expect(await res.json()).toEqual({ available: false, refunds: [] });
    expect(res.headers.get("cache-control")).toBe("no-store"); expect(state.lookups).toBe(0);
  });
  it("when enabled returns only entries for the active tenant and folio", async () => {
    vi.stubEnv("REFUND_HISTORY_ENABLED", "true");
    const res = await request(); expect(await res.json()).toEqual({ available: true, refunds: [{ id: "refund-a", originalPaymentId: "payment-a", amount: "25.00", currency: "KES", state: "UNKNOWN", createdAt: "2026-01-01T00:00:00.000Z" }], hasMore: false });
    expect((await request("folio-b")).status).toBe(404);
    state.hotelId = "hotel-b"; expect((await request("folio-a")).status).toBe(404);
  });
  it("fails closed if the table is unavailable or state is unknown", async () => {
    vi.stubEnv("REFUND_HISTORY_ENABLED", "true"); state.fail = true;
    let response = await request(); expect(response.status).toBe(503); expect(JSON.stringify(await response.json())).not.toContain("database details");
    state.fail = false; state.rows[0].state = "FUTURE"; response = await request(); expect(response.status).toBe(503);
  });
  it("marks a truncated history and rejects query parameters", async () => {
    vi.stubEnv("REFUND_HISTORY_ENABLED", "true"); state.rows = Array.from({ length: 51 }, (_, i) => ({ id: `r${i}`, originalPaymentId: "p", amount: "1.00", currency: "KES", state: "PENDING", createdAt: new Date(), hotelId: "hotel-a", folioId: "folio-a" }));
    const body = await (await request()).json(); expect(body.refunds).toHaveLength(50); expect(body.hasMore).toBe(true);
    expect((await request("folio-a", "?extra=1")).status).toBe(400);
  });
});
