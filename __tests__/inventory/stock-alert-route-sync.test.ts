// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const state = vi.hoisted(() => ({
  syncLowStockAlerts: vi.fn(async () => 0),
  inventoryRequestOutcome: { status: 201, body: { id: "item-1" } as Record<string, unknown> },
  findUniqueResult: { id: "item-1", hotelId: "hotel-a", sku: "SKU-1", stockVersion: 0, isActive: true } as any,
  updateResult: { id: "item-1", name: "Rice" } as any,
  txDeleteResult: { status: 200, body: { id: "item-1", mode: "deleted" } } as { status: number; body: Record<string, unknown> },
}));

vi.mock("@/lib/notifications", () => ({
  syncLowStockAlerts: state.syncLowStockAlerts,
}));
vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: async () => ({ hotelId: "hotel-a", userId: "manager-a", role: "MANAGER" }),
  requireRole: () => null,
  requireModule: async () => null,
  ROLE_GROUPS: { MANAGEMENT: ["MANAGER"] },
}));
vi.mock("@/lib/financial-mutation-validation", () => ({
  checkInventoryContext: () => null,
}));
vi.mock("@/lib/inventory-idempotency", () => ({
  inventoryRequest: vi.fn(async () => NextResponse.json(state.inventoryRequestOutcome.body, { status: state.inventoryRequestOutcome.status })),
}));
vi.mock("@/lib/inventory-metadata-update", () => ({
  updateInventoryMetadata: vi.fn(async () => NextResponse.json({ id: "item-1" }, { status: 200 })),
}));
vi.mock("@/lib/inventory-replay-evidence", () => ({
  assertAdjustmentReplayEvidence: async () => undefined,
  assertOpeningReplayEvidence: async () => undefined,
  InvalidInventoryReplayEvidenceError: class extends Error {},
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    inventoryItem: {
      findUnique: async () => state.findUniqueResult,
      update: async () => state.updateResult,
    },
    $transaction: async () => state.txDeleteResult,
  },
}));

import { POST as createItem } from "@/app/api/inventory/route";
import { PATCH as patchItem, DELETE as deleteItem } from "@/app/api/inventory/[id]/route";

describe("inventory CRUD alert synchronization triggers", () => {
  beforeEach(() => {
    state.syncLowStockAlerts.mockClear();
    state.inventoryRequestOutcome = { status: 201, body: { id: "item-1" } };
    state.findUniqueResult = { id: "item-1", hotelId: "hotel-a", sku: "SKU-1", stockVersion: 0, isActive: true };
    state.txDeleteResult = { status: 200, body: { id: "item-1", mode: "deleted" } };
  });

  it("syncs alerts after POST /api/inventory succeeds and skips when it does not", async () => {
    const req = () => new Request("http://localhost/api/inventory", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sku: "R1", name: "Rice", category: "Food", unit: "g", currentStock: 1, reorderLevel: 5, costPerUnit: 2 }),
    });
    const ok = await createItem(req());
    expect(ok.status).toBe(201);
    expect(state.syncLowStockAlerts).toHaveBeenCalledTimes(1);
    expect(state.syncLowStockAlerts).toHaveBeenCalledWith("hotel-a");

    state.syncLowStockAlerts.mockClear();
    state.inventoryRequestOutcome = { status: 409, body: { error: "Conflict" } };
    const conflict = await createItem(req());
    expect(conflict.status).toBe(409);
    expect(state.syncLowStockAlerts).not.toHaveBeenCalled();
  });

  it("syncs alerts after unkeyed metadata PATCH /api/inventory/[id]", async () => {
    const res = await patchItem(
      new Request("http://localhost/api/inventory/item-1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reorderLevel: 0 }),
      }),
      { params: Promise.resolve({ id: "item-1" }) }
    );
    expect(res.status).toBe(200);
    expect(state.syncLowStockAlerts).toHaveBeenCalledTimes(1);
    expect(state.syncLowStockAlerts).toHaveBeenCalledWith("hotel-a");
  });

  it("syncs alerts after keyed and unkeyed DELETE /api/inventory/[id] succeed", async () => {
    state.inventoryRequestOutcome = { status: 200, body: { id: "item-1", mode: "deactivated" } };
    const keyedRes = await deleteItem(
      new Request("http://localhost/api/inventory/item-1", {
        method: "DELETE",
        headers: {
          "content-type": "application/json",
          "idempotency-key": "k1",
          "x-expected-hotel-id": "hotel-a",
          "x-expected-actor-id": "manager-a",
        },
        body: JSON.stringify({ expectedSku: "SKU-1", expectedStockVersion: 0 }),
      }),
      { params: Promise.resolve({ id: "item-1" }) }
    );
    expect(keyedRes.status).toBe(200);
    expect(state.syncLowStockAlerts).toHaveBeenCalledTimes(1);

    state.syncLowStockAlerts.mockClear();
    const unkeyedRes = await deleteItem(
      new Request("http://localhost/api/inventory/item-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "item-1" }) }
    );
    expect(unkeyedRes.status).toBe(200);
    expect(state.syncLowStockAlerts).toHaveBeenCalledTimes(1);

    state.syncLowStockAlerts.mockClear();
    state.txDeleteResult = { status: 404, body: { error: "Item not found." } };
    const missingRes = await deleteItem(
      new Request("http://localhost/api/inventory/item-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "item-1" }) }
    );
    expect(missingRes.status).toBe(404);
    expect(state.syncLowStockAlerts).not.toHaveBeenCalled();
  });
});
