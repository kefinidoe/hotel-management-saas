import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
  tenant: vi.fn(), role: vi.fn(), module: vi.fn(), category: vi.fn(), create: vi.fn(),
}));
vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: mocks.tenant, requireRole: mocks.role, requireModule: mocks.module,
  ROLE_GROUPS: { MANAGEMENT: ["MANAGER"], RESTAURANT_POS: ["MANAGER"] },
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  menuCategory: { findUnique: mocks.category }, menuItem: { create: mocks.create },
} }));
import { POST } from "@/app/api/menu/route";

const req = (categoryId: string) => new Request("https://hotel.test/api/menu", {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ name: "Tea", price: 50, categoryId, hotelId: "hotel-b" }),
});
beforeEach(() => {
  vi.resetAllMocks();
  mocks.tenant.mockResolvedValue({ hotelId: "hotel-a", userId: "user-a", role: "MANAGER" });
  mocks.role.mockReturnValue(null);
  mocks.module.mockResolvedValue(null);
  // Deliberately model a database without a composite FK: this test checks the
  // application boundary, not the behavior of a real PostgreSQL constraint.
  mocks.category.mockImplementation(async ({ where }) => where.id_hotelId.id === "category-a" && where.id_hotelId.hotelId === "hotel-a" ? { id: "category-a" } : null);
  mocks.create.mockResolvedValue({ id: "item-a" });
});

describe("menu category tenant boundary", () => {
  it("rejects a category belonging to a different hotel before creation", async () => {
    const response = await POST(req("category-b"));
    expect(response.status).toBe(404);
    expect(mocks.category).toHaveBeenCalledWith({ where: { id_hotelId: { id: "category-b", hotelId: "hotel-a" } }, select: { id: true } });
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("creates only under the authenticated hotel when the category is in scope", async () => {
    const response = await POST(req("category-a"));
    expect(response.status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith({ data: { hotelId: "hotel-a", name: "Tea", price: 50, categoryId: "category-a" } });
  });
  it("rejects a forbidden role before lookup or write", async () => {
    mocks.role.mockReturnValue(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
    expect((await POST(req("category-a"))).status).toBe(403);
    expect(mocks.category).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("rejects unauthenticated and unentitled requests before lookup or write", async () => {
    mocks.tenant.mockResolvedValueOnce(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    expect((await POST(req("category-a"))).status).toBe(401);
    mocks.module.mockResolvedValueOnce(NextResponse.json({ error: "Not entitled" }, { status: 403 }));
    expect((await POST(req("category-a"))).status).toBe(403);
    expect(mocks.category).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
