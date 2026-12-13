// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyPendingMigrations, PGLITE_MIGRATION_TIMEOUT_MS } from "../schema/migration-runner";

const state = vi.hoisted(() => ({
  db: null as unknown as PGlite,
  userId: "user-a",
  hotelId: "hotel-a",
  txQueue: Promise.resolve(),
}));

vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.userId, role: "RECEPTIONIST" }),
  requireRole: () => null,
  requireModule: async () => null,
  ROLE_GROUPS: { ALL_STAFF: ["HOTEL_OWNER", "RECEPTIONIST"] },
}));

vi.mock("@/lib/prisma", () => {
  const query = async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const sql = parts.reduce((text, part, index) => text + part + (index < values.length ? `$${index + 1}` : ""), "");
    return state.db.query(sql, values);
  };
  const txDelegate = () => ({
    notification: {
      updateMany: async ({ where }: { where: { hotelId: string; userId?: string | null; id?: string; isRead?: boolean } }) => {
        const params = [where.hotelId, where.userId ?? null, where.id ?? null, where.isRead ?? null];
        const rows = (
          await state.db.query(
            `UPDATE "Notification" SET "isRead"=true WHERE "hotelId"=$1 AND "userId"=$2 AND ($3::text IS NULL OR id=$3) AND ($4::boolean IS NULL OR "isRead"=$4) RETURNING id`,
            params
          )
        ).rows;
        return { count: rows.length };
      },
    },
    $executeRaw: async (...args: [TemplateStringsArray, ...unknown[]]) => {
      const [parts, ...values] = args;
      const res = await query(parts, ...values);
      return res.affectedRows ?? 0;
    },
  });
  return {
    prisma: {
      notification: {
        findMany: async ({ where }: { where: { hotelId: string; OR: Array<{ userId?: string | null }> } }) => {
          const userId = where.OR.find((entry) => entry.userId)?.userId ?? null;
          return (
            await state.db.query(
              `SELECT id, "userId", type, title, message, "isRead", "createdAt" FROM "Notification" WHERE "hotelId"=$1 AND ("userId" IS NULL OR "userId"=$2) ORDER BY "createdAt" DESC LIMIT 30`,
              [where.hotelId, userId]
            )
          ).rows;
        },
        findFirst: async ({ where }: { where: { hotelId: string; userId: null; id?: string } }) => {
          const rows = (
            await state.db.query(
              `SELECT id FROM "Notification" WHERE "hotelId"=$1 AND "userId" IS NULL AND ($2::text IS NULL OR id=$2) LIMIT 1`,
              [where.hotelId, where.id ?? null]
            )
          ).rows;
          return rows[0] ?? null;
        },
        count: async ({ where }: { where: { hotelId: string; OR: Array<{ userId?: string | null; isRead?: boolean }> } }) => {
          const userId = where.OR.find((entry) => entry.userId)?.userId ?? null;
          const rows = (
            await state.db.query<{ count: string }>(
              `SELECT COUNT(*)::text AS count FROM "Notification" WHERE "hotelId"=$1 AND ("userId" IS NULL OR ("userId"=$2 AND "isRead"=false))`,
              [where.hotelId, userId]
            )
          ).rows;
          return Number(rows[0].count);
        },
        updateMany: txDelegate().notification.updateMany,
      },
      $queryRaw: async (...args: [TemplateStringsArray, ...unknown[]]) => {
        const [parts, ...values] = args;
        return (await query(parts, ...values)).rows;
      },
      $transaction: <T>(fn: (tx: ReturnType<typeof txDelegate>) => Promise<T>): Promise<T> => {
        const run = state.txQueue.then(async () => {
          await state.db.exec("BEGIN");
          try {
            const result = await fn(txDelegate());
            await state.db.exec("COMMIT");
            return result;
          } catch (error) {
            await state.db.exec("ROLLBACK");
            throw error;
          }
        });
        state.txQueue = run.then(() => undefined, () => undefined);
        return run;
      },
    },
  };
});

import { GET, PATCH } from "@/app/api/notifications/route";

const mark = (payload: object) =>
  new Request("https://hotel.test/api/notifications", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });

beforeAll(async () => {
  state.db = new PGlite();
  await applyPendingMigrations(state.db);
}, PGLITE_MIGRATION_TIMEOUT_MS);

beforeEach(async () => {
  vi.unstubAllEnvs();
  state.userId = "user-a";
  state.hotelId = "hotel-a";
  await state.db.exec(`
    DELETE FROM "NotificationReceipt";
    DELETE FROM "Notification";
    DELETE FROM "HotelMembership";
    DELETE FROM "User";
    DELETE FROM "Hotel";
    INSERT INTO "Hotel" (id, name, slug, "updatedAt") VALUES
      ('hotel-a', 'Hotel A', 'hotel-a', CURRENT_TIMESTAMP),
      ('hotel-b', 'Hotel B', 'hotel-b', CURRENT_TIMESTAMP);
    INSERT INTO "User" (id, name, email, "passwordHash", "updatedAt") VALUES
      ('user-a', 'Staff A', 'a@hotel.test', 'hash', CURRENT_TIMESTAMP),
      ('user-b', 'Staff B', 'b@hotel.test', 'hash', CURRENT_TIMESTAMP),
      ('user-foreign', 'Staff C', 'c@hotel.test', 'hash', CURRENT_TIMESTAMP);
    INSERT INTO "HotelMembership" (id, "hotelId", "userId", role, status, "updatedAt") VALUES
      ('mem-a', 'hotel-a', 'user-a', 'HOTEL_OWNER', 'ACTIVE', CURRENT_TIMESTAMP),
      ('mem-b', 'hotel-a', 'user-b', 'RECEPTIONIST', 'ACTIVE', CURRENT_TIMESTAMP),
      ('mem-foreign', 'hotel-b', 'user-foreign', 'HOTEL_OWNER', 'ACTIVE', CURRENT_TIMESTAMP);
    INSERT INTO "Notification" (id, "hotelId", "userId", type, title, message, "isRead") VALUES
      ('maint-1', 'hotel-a', NULL, 'MAINTENANCE', 'AC down', 'Room 101 AC needs check', false),
      ('stock-1', 'hotel-a', NULL, 'STOCK_ALERT', 'Low stock: Beans', 'Down to 2 kg', false),
      ('legacy-sys', 'hotel-a', NULL, 'SYSTEM', 'Legacy read flag', 'Older broadcast', true),
      ('direct-a', 'hotel-a', 'user-a', 'SYSTEM', 'Personal notice', 'Shift note', false),
      ('foreign-b', 'hotel-b', NULL, 'MAINTENANCE', 'Foreign notice', 'Not Hotel A', false);
  `);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await state.db.close();
});

describe("migrated per-user notification receipts", () => {
  it("keeps broadcast read state independent across staff on the migrated schema", async () => {
    const initialA = await (await GET()).json();
    expect(initialA.broadcastReadState).toBe("available");
    expect(initialA.unread).toBe(4);

    expect(await (await PATCH(mark({ id: "maint-1" }))).json()).toEqual({ updated: 1 });
    expect(await (await PATCH(mark({ id: "stock-1" }))).json()).toEqual({ updated: 1 });

    const flags = await state.db.query<{ id: string; isRead: boolean }>(
      `SELECT id, "isRead" FROM "Notification" WHERE id IN ('maint-1', 'stock-1') ORDER BY id`
    );
    expect(flags.rows).toEqual([
      { id: "maint-1", isRead: false },
      { id: "stock-1", isRead: true },
    ]);

    const afterA = await (await GET()).json();
    expect(afterA.unread).toBe(2);

    state.userId = "user-b";
    const initialB = await (await GET()).json();
    expect(initialB.unread).toBe(3);
    expect(initialB.notifications.find((n: { id: string }) => n.id === "maint-1")?.isRead).toBe(false);
    expect(initialB.notifications.find((n: { id: string }) => n.id === "stock-1")?.isRead).toBe(false);
    expect(initialB.notifications.find((n: { id: string }) => n.id === "legacy-sys")?.isRead).toBe(false);
  });

  it("handles simultaneous mark-read replays cleanly without duplicate receipt errors", async () => {
    const responses = await Promise.all([
      PATCH(mark({ id: "maint-1" })),
      PATCH(mark({ id: "maint-1" })),
    ]);
    expect(responses.every((r) => r.status === 200)).toBe(true);
    const receipts = await state.db.query(
      `SELECT * FROM "NotificationReceipt" WHERE "notificationId"='maint-1' AND "userId"='user-a'`
    );
    expect(receipts.rows).toHaveLength(1);
  });

  it("cascades receipts cleanly when membership or notification is deleted", async () => {
    await PATCH(mark({ all: true }));
    expect((await state.db.query(`SELECT * FROM "NotificationReceipt"`)).rows).toHaveLength(3);

    await state.db.exec(`DELETE FROM "Notification" WHERE id = 'maint-1'`);
    expect((await state.db.query(`SELECT * FROM "NotificationReceipt"`)).rows).toHaveLength(2);

    await state.db.exec(`DELETE FROM "HotelMembership" WHERE id = 'mem-a'`);
    expect((await state.db.query(`SELECT * FROM "NotificationReceipt"`)).rows).toHaveLength(0);
  });

  it("fails closed for broadcasts when NOTIFICATION_RECEIPTS_ENABLED=false", async () => {
    vi.stubEnv("NOTIFICATION_RECEIPTS_ENABLED", "false");
    const listRes = await (await GET()).json();
    expect(listRes.broadcastReadState).toBe("unavailable");
    expect((await PATCH(mark({ id: "maint-1" }))).status).toBe(503);
  });
});
