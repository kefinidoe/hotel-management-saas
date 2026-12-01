import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), role: vi.fn(), module: vi.fn(), category: vi.fn(), categories: vi.fn(), recipeOwners: vi.fn(), ingredientOwners: vi.fn(), stock: vi.fn(), transaction: vi.fn(), create: vi.fn(), updateMany: vi.fn() }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: mocks.tenant, requireRole: mocks.role, requireModule: mocks.module, ROLE_GROUPS: { MANAGEMENT: ["MANAGER"], RESTAURANT_POS: ["MANAGER"] } }));
vi.mock("@/lib/prisma", () => ({ prisma: { menuCategory: { findUnique: mocks.category, findMany: mocks.categories }, recipe: { findMany: mocks.recipeOwners }, recipeIngredient: { findMany: mocks.ingredientOwners }, inventoryItem: { findMany: mocks.stock }, $transaction: mocks.transaction, menuItem: { create: mocks.create, updateMany: mocks.updateMany } } }));
import { GET, POST } from "@/app/api/menu/route";
import { PUT } from "@/app/api/menu/items/[id]/route";

const params = { params: Promise.resolve({ id: "item-a" }) };
const request = (method: string, body: unknown) => new Request("https://hotel.test/api/menu", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.tenant.mockResolvedValue({ hotelId: "hotel-a", userId: "user-a", role: "MANAGER" });
  mocks.role.mockReturnValue(null);
  mocks.module.mockResolvedValue(null);
  mocks.category.mockResolvedValue({ id: "category-a" });
  mocks.recipeOwners.mockResolvedValue([]);
  mocks.ingredientOwners.mockResolvedValue([{ recipeId: "recipe", hotelId: "hotel-a", inventoryItemId: "item", quantity: 1 }]);
  mocks.stock.mockResolvedValue([{ id: "item", name: "Rice", unit: "g", currentStock: 10, isActive: false }]);
  mocks.transaction.mockImplementation(async (fn: any) => fn({ $queryRaw: async () => [{ invalid: false }], menuCategory: { findMany: mocks.categories }, recipe: { findMany: mocks.recipeOwners }, recipeIngredient: { findMany: mocks.ingredientOwners }, inventoryItem: { findMany: mocks.stock } }));
  mocks.create.mockResolvedValue({ id: "item-a" });
  mocks.updateMany.mockResolvedValue({ count: 1 });
});

describe("restaurant menu price input", () => {
  it.each([null, false, true, "", "  ", [], {}, -1, "1.001", "100000000", "Infinity"]) ("rejects invalid price %j before any writes", async price => {
    expect((await POST(request("POST", { name: "Tea", categoryId: "category-a", price }))).status).toBe(400);
    expect((await PUT(request("PUT", { price }), params)).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
  it.each([0, "0", 25.5, "25.50", "99999999.99"]) ("accepts valid non-negative decimal price %j and scopes writes", async price => {
    expect((await POST(request("POST", { name: "Tea", categoryId: "category-a", price }))).status).toBe(201);
    expect((await PUT(request("PUT", { price }), params)).status).toBe(200);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ hotelId: "hotel-a", price: Number(price) }) }));
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "item-a", hotelId: "hotel-a" }, data: expect.objectContaining({ price: Number(price) }) }));
  });
  it("rejects malformed and non-object bodies without writes", async () => {
    for (const method of ["POST", "PUT"]) {
      for (const raw of ["{", "null", "[]", '"hello"']) {
        const req = new Request("https://hotel.test/api/menu", { method, body: raw });
        const response = method === "POST" ? await POST(req) : await PUT(req, params);
        expect(response.status).toBe(400);
      }
    }
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
  it("does not write when the role check denies access", async () => {
    mocks.role.mockReturnValue(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
    expect((await POST(request("POST", { name: "Tea", categoryId: "category-a", price: 1 }))).status).toBe(403);
    expect((await PUT(request("PUT", { price: 1 }), params)).status).toBe(403);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
  it("allows a name-only update without changing price", async () => {
    expect((await PUT(request("PUT", { name: " Coffee " }), params)).status).toBe(200);
    expect(mocks.updateMany).toHaveBeenCalledWith({ where: { id: "item-a", hotelId: "hotel-a" }, data: { name: "Coffee", price: undefined } });
  });
});


describe("restaurant menu availability", () => {
  it("marks dishes with inactive stock unavailable", async () => {
    mocks.categories.mockResolvedValue([{ id: "category", name: "Food", items: [{ id: "dish", name: "Dish", price: 2, recipe: { id: "recipe", hotelId: "hotel-a", portions: 1, ingredients: [{ hotelId: "hotel-a", inventoryItemId: "item", quantity: 1, inventoryItem: { hotelId: "hotel-a", name: "Rice", unit: "g", currentStock: 10, isActive: false } }] } }] }]);
    mocks.recipeOwners.mockResolvedValue([{ id: "recipe", menuItemId: "dish", hotelId: "hotel-a", portions: 1 }]);
    const response = await GET();
    const result = await response.json();
    expect(result[0].items[0].availablePortions).toBe(0);
    expect(mocks.categories.mock.calls[0][0].include.items.where).toEqual({ isActive: true, hotelId: "hotel-a" });
  });
  it("does not mistake a hidden foreign recipe for an untracked menu item", async () => {
    mocks.categories.mockResolvedValue([{ id: "category", name: "Food", items: [{ id: "dish", name: "Dish", price: 2, recipe: null }] }]);
    mocks.recipeOwners.mockResolvedValue([{ menuItemId: "dish", hotelId: "hotel-b" }]);
    const result = await (await GET()).json();
    expect(result[0].items[0].availablePortions).toBe(0);
    expect(JSON.stringify(result)).not.toContain("hotel-b");
  });
  it.each(["recipe", "ingredient", "item"])("fails closed for foreign %s in a malformed recipe", async foreign => {
    const recipe = { id: "recipe", hotelId: foreign === "recipe" ? "hotel-b" : "hotel-a", portions: 1, ingredients: [{ hotelId: foreign === "ingredient" ? "hotel-b" : "hotel-a", inventoryItemId: "item", quantity: 1, inventoryItem: { hotelId: foreign === "item" ? "hotel-b" : "hotel-a", name: "Foreign secret", unit: "g", currentStock: 100, isActive: true } }] };
    mocks.categories.mockResolvedValue([{ id: "category", name: "Food", items: [{ id: "dish", name: "Dish", price: 2 }] }]);
    mocks.recipeOwners.mockResolvedValue([{ ...recipe, menuItemId: "dish" }]);
    mocks.ingredientOwners.mockResolvedValue(recipe.ingredients.map((ingredient) => ({ ...ingredient, recipeId: "recipe" })));
    mocks.stock.mockResolvedValue(foreign === "item" ? [] : [{ id: "item", name: "Rice", unit: "g", currentStock: 10, isActive: true }]);
    const result = await (await GET()).json();
    expect(result[0].items[0].availablePortions).toBe(0);
    expect(JSON.stringify(result)).not.toContain("Foreign secret");
  });
});
