import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

// The route uses a tiny SQL-backed test adapter, not a native Prisma engine.
// This in-memory fixture is hand-written and does not run repository migrations.
const state = vi.hoisted(() => ({ db: null as any, tenant: vi.fn(), role: vi.fn(), module: vi.fn() }));
vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: state.tenant, requireRole: state.role, requireModule: state.module,
  ROLE_GROUPS: { MANAGEMENT: ["MANAGER"], RESTAURANT_POS: ["MANAGER"] },
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  menuCategory: { findUnique: async ({ where }: any) => {
    const { id, hotelId } = where.id_hotelId;
    const result = await state.db.query('SELECT id FROM "MenuCategory" WHERE id = $1 AND "hotelId" = $2', [id, hotelId]);
    return result.rows[0] ?? null;
  } },
  menuItem: { create: async ({ data }: any) => {
    const result = await state.db.query('INSERT INTO "MenuItem" ("hotelId", "categoryId", name, price) VALUES ($1, $2, $3, $4) RETURNING id', [data.hotelId, data.categoryId, data.name, data.price]);
    return result.rows[0];
  } },
} }));
import { POST } from "@/app/api/menu/route";

const request = (categoryId: string) => new Request("https://hotel.test/api/menu", {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ name: "Tea", price: 50, categoryId, hotelId: "hotel-b" }),
});
beforeEach(async () => {
  vi.resetAllMocks();
  state.db = new PGlite();
  await state.db.exec(`CREATE TABLE "MenuCategory" (id TEXT NOT NULL, "hotelId" TEXT NOT NULL, PRIMARY KEY (id, "hotelId"));
    CREATE TABLE "MenuItem" (id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY, "hotelId" TEXT NOT NULL, "categoryId" TEXT NOT NULL, name TEXT NOT NULL, price NUMERIC(10,2) NOT NULL);
    INSERT INTO "MenuCategory" VALUES ('category-a', 'hotel-a'), ('category-b', 'hotel-b');`);
  state.tenant.mockResolvedValue({ hotelId: "hotel-a", userId: "user-a", role: "MANAGER" });
  state.role.mockReturnValue(null);
  state.module.mockResolvedValue(null);
});
afterEach(async () => { await state.db.close(); state.db = null; });

describe("menu category tenant boundary with disposable SQL storage", () => {
  it("refuses a foreign category even when this fixture has no foreign key", async () => {
    expect((await POST(request("category-b"))).status).toBe(404);
    expect((await state.db.query('SELECT * FROM "MenuItem"')).rows).toEqual([]);
  });
  it("persists an in-scope category under the authenticated hotel", async () => {
    expect((await POST(request("category-a"))).status).toBe(201);
    expect((await state.db.query('SELECT "hotelId", "categoryId", name, price::text FROM "MenuItem"')).rows)
      .toEqual([{ hotelId: "hotel-a", categoryId: "category-a", name: "Tea", price: "50.00" }]);
  });
  it("leaves storage unchanged when authorization rejects the request", async () => {
    state.role.mockReturnValue(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
    expect((await POST(request("category-a"))).status).toBe(403);
    expect((await state.db.query('SELECT * FROM "MenuItem"')).rows).toEqual([]);
  });
});
