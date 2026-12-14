// @vitest-environment node
import { randomUUID } from "node:crypto";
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
  getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.userId, role: "MANAGER" }),
  requireRole: () => null,
  requireModule: async () => null,
  ROLE_GROUPS: { ALL_STAFF: ["HOTEL_OWNER", "MANAGER", "RECEPTIONIST"], MANAGEMENT: ["HOTEL_OWNER", "MANAGER"] },
}));

vi.mock("@/lib/prisma", () => {
  const runTagged = async (parts: TemplateStringsArray, values: unknown[]) => {
    const sql = parts.reduce(
      (text, part, index) => text + part + (index < values.length ? `$${index + 1}` : ""),
      ""
    );
    return state.db.query(sql, values);
  };

  function matchTitleClause(
    filter: { startsWith?: string; notIn?: string[]; in?: string[] } | undefined,
    params: unknown[],
    conditions: string[]
  ) {
    if (!filter) return;
    if (filter.startsWith !== undefined) {
      params.push(`${filter.startsWith}%`);
      conditions.push(`title LIKE $${params.length}`);
    }
    if (filter.notIn !== undefined && filter.notIn.length > 0) {
      params.push(filter.notIn);
      conditions.push(`title <> ALL($${params.length}::text[])`);
    }
    if (filter.in !== undefined) {
      params.push(filter.in);
      conditions.push(`title = ANY($${params.length}::text[])`);
    }
  }

  const txDelegate = {
    $queryRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => {
      const res = await runTagged(parts, values);
      return res.rows;
    },
    $executeRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => {
      const res = await runTagged(parts, values);
      return res.affectedRows ?? 0;
    },
    notification: {
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          hotelId: string;
          type?: string;
          isRead?: boolean;
          title?: { startsWith?: string; notIn?: string[] };
        };
        data: { isRead: boolean };
      }) => {
        const params: unknown[] = [data.isRead, where.hotelId];
        const conditions = [`"hotelId" = $2`];
        if (where.type !== undefined) {
          params.push(where.type);
          conditions.push(`type = $${params.length}::"NotificationType"`);
        }
        if (where.isRead !== undefined) {
          params.push(where.isRead);
          conditions.push(`"isRead" = $${params.length}`);
        }
        matchTitleClause(where.title, params, conditions);
        const res = await state.db.query(
          `UPDATE "Notification" SET "isRead" = $1 WHERE ${conditions.join(" AND ")}`,
          params
        );
        return { count: res.affectedRows ?? 0 };
      },
      findMany: async ({
        where,
      }: {
        where: {
          hotelId: string;
          userId?: string | null;
          type?: string;
          isRead?: boolean;
          title?: { startsWith?: string; notIn?: string[]; in?: string[] };
        };
      }) => {
        const params: unknown[] = [where.hotelId];
        const conditions = [`"hotelId" = $1`];
        if (where.userId === null) {
          conditions.push(`"userId" IS NULL`);
        } else if (where.userId !== undefined) {
          params.push(where.userId);
          conditions.push(`"userId" = $${params.length}`);
        }
        if (where.type !== undefined) {
          params.push(where.type);
          conditions.push(`type = $${params.length}::"NotificationType"`);
        }
        if (where.isRead !== undefined) {
          params.push(where.isRead);
          conditions.push(`"isRead" = $${params.length}`);
        }
        matchTitleClause(where.title, params, conditions);
        const res = await state.db.query(
          `SELECT id, title, "isRead", type::text AS type FROM "Notification" WHERE ${conditions.join(" AND ")}`,
          params
        );
        return res.rows;
      },
      createMany: async ({
        data,
      }: {
        data: Array<{ hotelId: string; type: string; title: string; message: string; userId?: string | null }>;
      }) => {
        for (const row of data) {
          await state.db.query(
            `INSERT INTO "Notification" (id, "hotelId", "userId", type, title, message) VALUES ($1, $2, $3, $4::"NotificationType", $5, $6)`,
            [randomUUID(), row.hotelId, row.userId ?? null, row.type, row.title, row.message]
          );
        }
        return { count: data.length };
      },
    },
  };

  const runTransaction = <T>(fn: (tx: typeof txDelegate) => Promise<T>) => {
    const next = state.txQueue.then(async () => {
      await state.db.exec("BEGIN");
      try {
        const out = await fn(txDelegate);
        await state.db.exec("COMMIT");
        return out;
      } catch (err) {
        await state.db.exec("ROLLBACK");
        throw err;
      }
    });
    state.txQueue = next.then(() => undefined, () => undefined);
    return next;
  };

  return {
    prisma: {
      ...txDelegate,
      $transaction: runTransaction,
    },
  };
});

import { reconcileLowStockAlerts } from "@/lib/notifications";
import { GET as listNotifications, PATCH as markNotifications } from "@/app/api/notifications/route";

describe("stale low-stock alert reconciliation on migrated PostgreSQL (PGlite)", () => {
  beforeAll(async () => {
    state.db = new PGlite();
    await applyPendingMigrations(state.db);
    await state.db.exec(`
      INSERT INTO "Hotel" (id, name, slug, currency, timezone, "updatedAt") VALUES ('hotel-a', 'Hotel A', 'hotel-a', 'KES', 'UTC', CURRENT_TIMESTAMP);
      INSERT INTO "User" (id, email, name, "passwordHash", "updatedAt") VALUES
        ('user-a', 'a@hotel.test', 'Manager A', 'hash', CURRENT_TIMESTAMP),
        ('user-b', 'b@hotel.test', 'Staff B', 'hash', CURRENT_TIMESTAMP);
      INSERT INTO "HotelMembership" (id, "userId", "hotelId", role, status, "updatedAt") VALUES
        ('mem-a', 'user-a', 'hotel-a', 'MANAGER', 'ACTIVE', CURRENT_TIMESTAMP),
        ('mem-b', 'user-b', 'hotel-a', 'RECEPTIONIST', 'ACTIVE', CURRENT_TIMESTAMP);
    `);
  }, PGLITE_MIGRATION_TIMEOUT_MS);

  afterAll(async () => {
    await state.db?.close();
  });

  beforeEach(async () => {
    state.userId = "user-a";
    state.hotelId = "hotel-a";
    await state.db.exec(`DELETE FROM "NotificationReceipt"; DELETE FROM "Notification"; DELETE FROM "InventoryItem";`);
  });

  it("clears unread and per-user broadcast bell state when restocked, and re-raises on a future drop", async () => {
    await state.db.exec(`
      INSERT INTO "InventoryItem" (id, "hotelId", sku, name, category, unit, "currentStock", "reorderLevel", "costPerUnit", "isActive", "updatedAt")
      VALUES ('rice-1', 'hotel-a', 'R-1', 'Rice', 'Dry Goods', 'g', 2, 5, 1, true, CURRENT_TIMESTAMP);
    `);

    expect(await reconcileLowStockAlerts("hotel-a")).toBe(1);

    // Manager A marks it read -> Notification.isRead becomes true and A gets a receipt,
    // while Staff B still sees 1 unread broadcast alert.
    const alertId = (await state.db.query<{ id: string }>(`SELECT id FROM "Notification" WHERE "hotelId"='hotel-a'`)).rows[0].id;
    state.userId = "user-a";
    const markRes = await markNotifications(new Request("http://localhost/api/notifications", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: alertId }),
    }));
    expect(markRes.status).toBe(200);

    state.userId = "user-b";
    const beforeRestock = await (await listNotifications()).json();
    expect(beforeRestock.unread).toBe(1);
    expect(beforeRestock.notifications[0].isRead).toBe(false);

    // Now Rice is restocked above reorderLevel -> reconciliation clears B's unread bell too!
    await state.db.exec(`UPDATE "InventoryItem" SET "currentStock" = 20 WHERE id = 'rice-1'`);
    expect(await reconcileLowStockAlerts("hotel-a")).toBe(0);

    const afterRestock = await (await listNotifications()).json();
    expect(afterRestock.unread).toBe(0);
    expect(afterRestock.notifications[0].isRead).toBe(true);

    // Dropping below reorder level again raises a brand-new unread alert for both users.
    await state.db.exec(`UPDATE "InventoryItem" SET "currentStock" = 3 WHERE id = 'rice-1'`);
    expect(await reconcileLowStockAlerts("hotel-a")).toBe(1);

    state.userId = "user-a";
    expect((await (await listNotifications()).json()).unread).toBe(1);
    state.userId = "user-b";
    expect((await (await listNotifications()).json()).unread).toBe(1);
  });

  it("clears alerts on deactivation, zeroed reorder level, deletion, and keeps same-name alerts while one item remains low", async () => {
    await state.db.exec(`
      INSERT INTO "InventoryItem" (id, "hotelId", sku, name, category, unit, "currentStock", "reorderLevel", "costPerUnit", "isActive", "updatedAt") VALUES
        ('rice-a', 'hotel-a', 'R-A', 'Rice', 'Dry Goods', 'g', 1, 5, 1, true, CURRENT_TIMESTAMP),
        ('rice-b', 'hotel-a', 'R-B', 'Rice', 'Dry Goods', 'g', 2, 5, 1, true, CURRENT_TIMESTAMP),
        ('milk-1', 'hotel-a', 'M-1', 'Milk', 'Dairy', 'ml', 1, 5, 1, true, CURRENT_TIMESTAMP),
        ('sugar-1', 'hotel-a', 'S-1', 'Sugar', 'Dry Goods', 'g', 1, 5, 1, true, CURRENT_TIMESTAMP);
    `);

    expect(await reconcileLowStockAlerts("hotel-a")).toBe(3);

    // Deactivate one Rice item while the other Rice item is still low -> alert stays unread.
    await state.db.exec(`UPDATE "InventoryItem" SET "isActive" = false WHERE id = 'rice-a'`);
    // Lower Milk reorderLevel to 0 and delete Sugar.
    await state.db.exec(`UPDATE "InventoryItem" SET "reorderLevel" = 0 WHERE id = 'milk-1'`);
    await state.db.exec(`DELETE FROM "InventoryItem" WHERE id = 'sugar-1'`);

    expect(await reconcileLowStockAlerts("hotel-a")).toBe(0);
    const listAfterPartial = await (await listNotifications()).json();
    expect(listAfterPartial.unread).toBe(1);
    expect(listAfterPartial.notifications.find((n: any) => n.title === "Low stock: Rice").isRead).toBe(false);
    expect(listAfterPartial.notifications.find((n: any) => n.title === "Low stock: Milk").isRead).toBe(true);
    expect(listAfterPartial.notifications.find((n: any) => n.title === "Low stock: Sugar").isRead).toBe(true);

    // Now deactivate the remaining Rice item -> Rice clears too!
    await state.db.exec(`UPDATE "InventoryItem" SET "isActive" = false WHERE id = 'rice-b'`);
    expect(await reconcileLowStockAlerts("hotel-a")).toBe(0);
    expect((await (await listNotifications()).json()).unread).toBe(0);
  });
});
