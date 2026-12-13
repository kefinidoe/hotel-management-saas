import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Handwritten SQL fixture, not the migration proposal, native Prisma or a race test.
const state = vi.hoisted(() => ({ db: null as any, userId: "user-a", hotelId: "hotel-a", failWrite: false }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.userId, role: "RECEPTIONIST" }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { ALL_STAFF: ["RECEPTIONIST"] } }));
vi.mock("@/lib/prisma", () => {
  const query = async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const sql = parts.reduce((text, part, index) => text + part + (index < values.length ? `$${index + 1}` : ""), "");
    return state.db.query(sql, values);
  };
  return { prisma: {
    $queryRaw: async (...args: any[]) => (await query(args[0], ...args.slice(1))).rows,
    $transaction: async (fn: (tx: any) => Promise<unknown>) => {
      await state.db.exec("BEGIN");
      try {
        const result = await fn({
          notification: { updateMany: async ({ where }: any) => {
            const params = [where.hotelId, where.userId, where.id ?? null, where.isRead ?? null];
            const rows = (await state.db.query('UPDATE "Notification" SET "isRead"=true WHERE "hotelId"=$1 AND "userId"=$2 AND ($3::text IS NULL OR id=$3) AND ($4::boolean IS NULL OR "isRead"=$4) RETURNING id', params)).rows;
            return { count: rows.length };
          } },
          $executeRaw: async (...args: any[]) => { if (state.failWrite) throw new Error("receipt write unavailable"); return (await query(args[0], ...args.slice(1))).affectedRows; },
        });
        await state.db.exec("COMMIT"); return result;
      } catch (error) { await state.db.exec("ROLLBACK"); throw error; }
    },
  } };
});
import { GET, PATCH } from "@/app/api/notifications/route";
const mark = (payload: object) => new Request("https://hotel.test/api/notifications", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(`CREATE TABLE "HotelMembership" ("hotelId" text, "userId" text, PRIMARY KEY("userId", "hotelId"));
    CREATE TABLE "Notification" (id text PRIMARY KEY, "hotelId" text NOT NULL, "userId" text, type text, title text, message text, "isRead" boolean NOT NULL DEFAULT false, "createdAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(id, "hotelId"));
    CREATE TABLE "NotificationReceipt" ("notificationId" text, "hotelId" text, "userId" text, "readAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY("notificationId", "userId"), FOREIGN KEY("notificationId", "hotelId") REFERENCES "Notification"(id, "hotelId"), FOREIGN KEY("userId", "hotelId") REFERENCES "HotelMembership"("userId", "hotelId"));`);
});
beforeEach(async () => {
  vi.unstubAllEnvs(); state.userId = "user-a"; state.hotelId = "hotel-a"; state.failWrite = false;
  await state.db.exec(`TRUNCATE "NotificationReceipt", "Notification", "HotelMembership";
    INSERT INTO "HotelMembership" VALUES ('hotel-a','user-a'), ('hotel-a','user-b'), ('hotel-b','user-b');
    INSERT INTO "Notification" (id,"hotelId","userId",type,title,message,"isRead") VALUES
      ('broadcast','hotel-a',NULL,'STOCK_ALERT','Stock alert','Message',true),
      ('personal-a','hotel-a','user-a','SYSTEM','A','Message',false),
      ('personal-b','hotel-a','user-b','SYSTEM','B','Message',false),
      ('foreign','hotel-b',NULL,'SYSTEM','Foreign','Message',false);`);
});
afterAll(async () => { vi.unstubAllEnvs(); await state.db.close(); state.db = null; });
describe("individual notification receipt route on handwritten SQL storage", () => {
  it("keeps staff read states independent and handles replay and tenant isolation", async () => {
    const response = await GET();
    expect(response.headers.get("cache-control")).toBe("no-store");
    let list = await response.json();
    expect(list.unread).toBe(2); // old shared read flag does not infer an individual's read state
    expect((await PATCH(mark({ id: "broadcast" }))).status).toBe(200);
    expect(await (await PATCH(mark({ id: "broadcast" }))).json()).toEqual({ updated: 0 });
    expect(await (await PATCH(mark({ id: "foreign" }))).json()).toEqual({ updated: 0 });
    list = await (await GET()).json(); expect(list.unread).toBe(1);
    state.userId = "user-b";
    list = await (await GET()).json(); expect(list.unread).toBe(2);
    expect(list.notifications.find((row: any) => row.id === "broadcast").isRead).toBe(false);
    expect(await (await PATCH(mark({ all: true }))).json()).toEqual({ updated: 2 });
    expect((await (await GET()).json()).unread).toBe(0);
    expect((await state.db.query('SELECT * FROM "NotificationReceipt"')).rows).toHaveLength(2);
  });
  it("rolls back personal and broadcast updates together if receipt storage fails", async () => {
    state.failWrite = true;
    expect((await PATCH(mark({ all: true }))).status).toBe(503);
    expect((await (await GET()).json()).unread).toBe(2);
    expect((await state.db.query('SELECT * FROM "NotificationReceipt"')).rows).toHaveLength(0);
  });
  it("rejects cross-hotel and nonexistent-membership receipt links in the fixture", async () => {
    await expect(state.db.query('INSERT INTO "NotificationReceipt" ("notificationId","hotelId","userId") VALUES ($1,$2,$3)', ['broadcast', 'hotel-b', 'user-b'])).rejects.toThrow();
    await expect(state.db.query('INSERT INTO "NotificationReceipt" ("notificationId","hotelId","userId") VALUES ($1,$2,$3)', ['broadcast', 'hotel-a', 'unknown-user'])).rejects.toThrow();
    expect((await state.db.query('SELECT * FROM "NotificationReceipt"')).rows).toHaveLength(0);
  });
  it("treats single personal mark-read replay as idempotent (1 then 0)", async () => {
    expect(await (await PATCH(mark({ id: "personal-a" }))).json()).toEqual({ updated: 1 });
    expect(await (await PATCH(mark({ id: "personal-a" }))).json()).toEqual({ updated: 0 });
  });
  it("acknowledges unread STOCK_ALERT globally without marking it read for another staff member", async () => {
    await state.db.exec(`INSERT INTO "Notification" (id,"hotelId","userId",type,title,message,"isRead") VALUES ('stock-unread','hotel-a',NULL,'STOCK_ALERT','Low stock','Down to 1',false);`);
    expect(await (await PATCH(mark({ id: "stock-unread" }))).json()).toEqual({ updated: 1 });
    const globalRow = await state.db.query(`SELECT "isRead" FROM "Notification" WHERE id = 'stock-unread'`);
    expect(globalRow.rows[0].isRead).toBe(true);
    state.userId = "user-b";
    const listB = await (await GET()).json();
    expect(listB.notifications.find((row: any) => row.id === "stock-unread").isRead).toBe(false);
  });
  it("counts unread notifications beyond the 30 rendered items", async () => {
    await state.db.exec(`INSERT INTO "Notification" (id,"hotelId","userId",type,title,message) SELECT 'bulk-' || i,'hotel-a',NULL,'SYSTEM','Bulk','Message' FROM generate_series(1, 35) i;`);
    const list = await (await GET()).json(); expect(list.notifications).toHaveLength(30); expect(list.unread).toBe(37);
  });
});
