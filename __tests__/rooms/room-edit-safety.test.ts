import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ active: false, status: "AVAILABLE", writes: 0, data: {} as any, locks: [] as string[] }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: "hotel-a", userId: "manager", role: "MANAGER" }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ["MANAGER"] } }));
vi.mock("@/lib/room-response-integrity", () => ({ lockRoomResponseType: async (_tx: unknown, hotel: string, type: string) => { if (hotel !== "hotel-a" || !["type-a", "type-b"].includes(type)) throw new Error("invalid type"); }, RoomResponseIntegrityError: class extends Error {}, RoomTypeMissingError: class extends Error {}, isRoomWriteConflict: () => false }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  room: { findUnique: async () => ({ id: "r", hotelId: "hotel-a", roomTypeId: "type-a", status: state.status, isActive: true }) },
  $transaction: async (fn: any) => fn({
    $queryRaw: async (parts: TemplateStringsArray) => { const sql = parts.join("?"); state.locks.push(sql); return sql.includes("FOR UPDATE") ? [{ id: "r" }] : []; },
    room: { findUnique: async () => ({ id: "r", roomTypeId: "type-a", status: state.status, isActive: true }), update: async ({ data }: any) => { state.writes++; state.data = data; return { id: "r", ...data, roomType: { baseRate: 100 } }; } },
    reservationRoom: { findFirst: async ({ where }: any) => { expect(where.reservation.hotelId).toBe("hotel-a"); return state.active ? { id: "booking" } : null; } },
  }),
} }));
import { PUT } from "@/app/api/rooms/[id]/route";
const request = (body: object) => new Request("http://localhost/api/rooms/r", { method: "PUT", body: JSON.stringify(body) });
const ctx = { params: Promise.resolve({ id: "r" }) };
beforeEach(() => { state.active = false; state.status = "AVAILABLE"; state.writes = 0; state.locks = []; });
describe("room editing", () => {
  it("saves metadata and coordinates a room type change", async () => {
    expect((await PUT(request({ number: "202", floor: "2", notes: "Quiet", roomTypeId: "type-b" }), ctx)).status).toBe(200);
    expect(state.data).toMatchObject({ number: "202", floor: "2", notes: "Quiet", roomTypeId: "type-b" });
    expect(state.locks[0]).toContain("pg_advisory_xact_lock");
  });
  it("refuses a type change with active bookings", async () => { state.active = true; expect((await PUT(request({ roomTypeId: "type-b" }), ctx)).status).toBe(409); expect(state.writes).toBe(0); });
  it("refuses a type change for an occupied room", async () => { state.status = "OCCUPIED"; expect((await PUT(request({ roomTypeId: "type-b" }), ctx)).status).toBe(409); expect(state.writes).toBe(0); });
  it("allows notes on a booked room without changing its type", async () => { state.active = true; expect((await PUT(request({ notes: "updated", roomTypeId: "type-a" }), ctx)).status).toBe(200); });
});
