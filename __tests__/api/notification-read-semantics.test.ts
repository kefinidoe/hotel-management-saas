import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Exercises the real route against a stateful in-memory Prisma-shaped double;
// this verifies observed route behavior, not database isolation or persistence.
const state = vi.hoisted(() => ({ userId: "user-a", hotelId: "hotel-a", rows: [] as Array<{ id: string; hotelId: string; userId: string | null; isRead: boolean; type: string; title: string; message: string; createdAt: Date }> }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.userId, role: "RECEPTIONIST" }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { ALL_STAFF: ["RECEPTIONIST"] } }));
vi.mock("@/lib/prisma", () => {
  const visible = (where: any) => state.rows.filter((row) => row.hotelId === where.hotelId && (where.OR ? (row.userId === null || row.userId === state.userId) : row.userId === where.userId) && (where.id === undefined || row.id === where.id) && (where.isRead === undefined || row.isRead === where.isRead) && (where.OR?.[1]?.isRead !== false || row.userId === null || !row.isRead));
  return { prisma: { notification: {
    findMany: async ({ where }: any) => visible(where).map((row) => ({ ...row })),
    findFirst: async ({ where }: any) => visible(where)[0] ?? null,
    count: async ({ where }: any) => visible(where).length,
    updateMany: async ({ where, data }: any) => { const rows = visible(where); rows.forEach((row) => { row.isRead = data.isRead; }); return { count: rows.length }; },
  } } };
});
import { GET, PATCH } from "@/app/api/notifications/route";
const mark = (id: string) => new Request("https://hotel.test/api/notifications", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
beforeEach(() => {
  vi.stubEnv("NOTIFICATION_RECEIPTS_ENABLED", "false");
  state.userId = "user-a"; state.hotelId = "hotel-a";
  const common = { isRead: false, type: "SYSTEM", title: "Notice", message: "Message", createdAt: new Date("2026-11-01T00:00:00Z") };
  state.rows = [
    { ...common, id: "personal-a", hotelId: "hotel-a", userId: "user-a" },
    { ...common, id: "personal-b", hotelId: "hotel-a", userId: "user-b" },
    { ...common, id: "broadcast", hotelId: "hotel-a", userId: null },
    { ...common, id: "foreign", hotelId: "hotel-b", userId: "user-a" },
  ];
});
afterEach(() => {
  vi.unstubAllEnvs();
});
describe("notification read semantics across staff", () => {
  it("keeps targeted notifications private and prevents writing other staff or hotels", async () => {
    expect(await (await PATCH(mark("personal-b"))).json()).toEqual({ updated: 0 });
    expect(await (await PATCH(mark("foreign"))).json()).toEqual({ updated: 0 });
    expect(await (await PATCH(mark("personal-a"))).json()).toEqual({ updated: 1 });
    state.userId = "user-b";
    const result = await (await GET()).json();
    expect(result.notifications.map((n: any) => n.id)).toEqual(["personal-b", "broadcast"]);
    expect(result.unread).toBe(2);
  });
  it("refuses broadcast reads until receipt storage is enabled and does not attribute old global state to staff", async () => {
    state.rows.find((row) => row.id === "broadcast")!.isRead = true; // legacy shared flag
    expect((await PATCH(mark("broadcast"))).status).toBe(503);
    state.userId = "user-b";
    const result = await (await GET()).json();
    expect(result.broadcastReadState).toBe("unavailable");
    expect(result.notifications.find((n: any) => n.id === "broadcast").isRead).toBe(false);
    expect(result.unread).toBe(2);
  });
});
