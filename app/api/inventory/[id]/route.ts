import { updateInventoryMetadata } from "@/lib/inventory-metadata-handler";
import { assertHistoryFinite, InvalidInventoryReadError } from "@/lib/inventory-read-integrity";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { inventoryRequest } from "@/lib/inventory-idempotency";
import { checkInventoryContext } from "@/lib/financial-mutation-validation";
import { syncLowStockAlerts } from "@/lib/notifications";
import { assertAdjustmentReplayEvidence, InvalidInventoryReplayEvidenceError } from "@/lib/inventory-replay-evidence";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "INVENTORY", "read");
  if (blocked) return blocked;

  let item;
  try {
    item = await prisma.$transaction(async tx => {
      const exists = await tx.inventoryItem.findUnique({ where: { id_hotelId: { id, hotelId: tenant.hotelId } }, select: { id: true } });
      if (!exists) return null;
      const movements = await tx.stockMovement.findMany({ where: { hotelId: tenant.hotelId, inventoryItemId: id }, select: { id: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 });
      const ingredients = await tx.recipeIngredient.findMany({ where: { hotelId: tenant.hotelId, inventoryItemId: id, recipe: { is: { hotelId: tenant.hotelId } } }, select: { id: true } });
      await assertHistoryFinite(tx, tenant.hotelId, { items: [id], movements: movements.map(m => m.id), ingredients: ingredients.map(i => i.id) });
      const row = await tx.inventoryItem.findUnique({
    where: { id_hotelId: { id, hotelId: tenant.hotelId } },
    include: {
      stockMovements: {
        where: { hotelId: tenant.hotelId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
        include: { user: { select: { name: true, memberships: { where: { hotelId: tenant.hotelId, status: "ACTIVE" }, select: { id: true }, take: 1 } } } },
      },
      recipeIngredients: {
        where: { hotelId: tenant.hotelId, recipe: { is: { hotelId: tenant.hotelId } } },
        include: { recipe: { include: { menuItem: true } } },
      },
    },
      });
      return row;
    }, { isolationLevel: "RepeatableRead", timeout: 30_000 });
  } catch (error) {
    if (error instanceof InvalidInventoryReadError) return NextResponse.json({ error: "Inventory detail contains invalid numeric data. Contact an administrator for investigation." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    if ((error as { code?: unknown } | null)?.code === "P2028") {
      console.error("Inventory read transaction expired:", error);
      return NextResponse.json({ error: "Inventory is temporarily unavailable. Please try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    throw error;
  }

  if (!item) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  return NextResponse.json({
    id: item.id,
    sku: item.sku,
    name: item.name,
    category: item.category,
    unit: item.unit,
    currentStock: Number(item.currentStock),
    reorderLevel: Number(item.reorderLevel),
    costPerUnit: Number(item.costPerUnit),
    supplier: item.supplier,
    isActive: item.isActive,
    stockMovements: item.stockMovements.map((m) => ({
      id: m.id,
      type: m.type,
      quantity: Number(m.quantity),
      beforeQty: Number(m.beforeQty),
      afterQty: Number(m.afterQty),
      reference: m.reference,
      userName: m.user?.memberships.length ? m.user.name : "Former staff",
      createdAt: m.createdAt,
    })),
    usedIn: item.recipeIngredients
      .filter((ri) => ri.recipe?.menuItem?.hotelId === tenant.hotelId)
      .map((ri) => ({
        menuItemName: ri.recipe.menuItem.name,
        quantity: Number(ri.quantity),
        portions: ri.recipe.portions,
      })),
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "INVENTORY");
  if (blocked) return blocked;

  const contextMismatch = checkInventoryContext(req, tenant.hotelId, tenant.userId);
  if (contextMismatch) return contextMismatch;
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }); }

  if ((req.headers.has("idempotency-key") || req.headers.has("x-idempotency-key")) && ("expected" in body || "data" in body)) {
    const response = await updateInventoryMetadata(req, id, tenant.hotelId, tenant.userId, body);
    // Reorder levels and item names affect alerts, just as stock changes do.
    // This remains best-effort and runs after the edit has committed.
    if (response.ok) await syncLowStockAlerts(tenant.hotelId);
    return response;
  }

  const item = await prisma.inventoryItem.findUnique({
    where: { id_hotelId: { id, hotelId: tenant.hotelId } },
  });

  if (!item) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  if (body.newQuantity !== undefined) {
    const adjustmentFields = new Set(["newQuantity", "expectedQuantity", "expectedVersion", "reason"]);
    if (Object.keys(body).some(key => !adjustmentFields.has(key))) return NextResponse.json({ error: "Invalid stocktake fields." }, { status: 400 });
    const expectedVersion = body.expectedVersion;
    const parseStockDecimal = (raw: unknown): Prisma.Decimal | null => {
      if (typeof raw !== "number" && typeof raw !== "string") return null;
      if (typeof raw === "number" && !Number.isFinite(raw)) return null;
      if (typeof raw === "string" && raw.trim() === "") return null;
      try { const value = new Prisma.Decimal(typeof raw === "string" ? raw.trim() : raw); return value.isFinite() ? value : null; } catch { return null; }
    };
    const after = parseStockDecimal(body.newQuantity);
    const before = parseStockDecimal(body.expectedQuantity);
    if (!after || after.isNegative() || after.gte("10000000000") || after.decimalPlaces() > 2 ||
        typeof expectedVersion !== "number" || !Number.isInteger(expectedVersion) || expectedVersion < 0 ||
        !before || before.abs().gte("10000000000") || before.decimalPlaces() > 2 ||
        (body.reason !== undefined && typeof body.reason !== "string")) {
      return NextResponse.json({ error: "Valid non-negative quantities with at most two decimals and the expected stock balance are required." }, { status: 400 });
    }
    // A stocktake is an absolute count, not a delta. Compare against the
    // balance displayed to the user so concurrent activity cannot be erased.
    const response = await inventoryRequest(req, tenant.hotelId, tenant.userId, "ADJUSTMENT", { id, body }, async (tx) => {
      const updated = await tx.inventoryItem.updateMany({
        where: { id: item.id, hotelId: tenant.hotelId, isActive: true, currentStock: before, stockVersion: expectedVersion },
        data: { currentStock: after, stockVersion: { increment: 1 } },
      });
      if (updated.count !== 1) return { status: 409, body: { error: "Stock changed or the item is inactive. Refresh before retrying the stocktake." } };
      const movement = await tx.stockMovement.create({ data: {
        hotelId: tenant.hotelId, inventoryItemId: item.id, type: "ADJUSTMENT",
        quantity: after.sub(before), beforeQty: before, afterQty: after,
        reference: typeof body.reason === "string" ? body.reason.trim() || "Manual adjustment" : "Manual adjustment", userId: tenant.userId,
      } });
      return { status: 200, body: { ok: true, movement } };
    }, { fingerprintVersion: "inventory-evidence-v1", expectedStatus: 200, validateReplay: (tx, saved) => assertAdjustmentReplayEvidence(tx, tenant.hotelId, tenant.userId, id, body, saved) });

    if (response.ok) await syncLowStockAlerts(tenant.hotelId);
    return response;
  }

  // Do not pass untrusted values directly to Prisma: an object could be an
  // atomic update operator, and PostgreSQL numeric accepts the string NaN.
  const allowed = new Set(["name", "category", "reorderLevel", "costPerUnit", "supplier", "isActive"]);
  if (!Object.keys(body).length || Object.keys(body).some(key => !allowed.has(key))) return NextResponse.json({ error: "Invalid inventory fields." }, { status: 400 });
  for (const key of ["name", "category"] as const) {
    if (body[key] !== undefined && (typeof body[key] !== "string" || !(body[key] as string).trim())) return NextResponse.json({ error: `Invalid ${key}.` }, { status: 400 });
  }
  if (body.supplier !== undefined && body.supplier !== null && typeof body.supplier !== "string") return NextResponse.json({ error: "Invalid supplier." }, { status: 400 });
  if (body.isActive !== undefined && typeof body.isActive !== "boolean") return NextResponse.json({ error: "Invalid active state." }, { status: 400 });
  function validDecimal(value: unknown, places: number, limit: string): Prisma.Decimal | null {
    if ((typeof value !== "number" && typeof value !== "string") || (typeof value === "string" && !value.trim())) return null;
    try {
      const decimal = new Prisma.Decimal(value);
      return decimal.isFinite() && decimal.gte(0) && decimal.lt(limit) && decimal.decimalPlaces() <= places ? decimal : null;
    } catch { return null; }
  }
  const reorder = body.reorderLevel === undefined ? undefined : validDecimal(body.reorderLevel, 2, "10000000000");
  const cost = body.costPerUnit === undefined ? undefined : validDecimal(body.costPerUnit, 4, "1000000");
  if (reorder === null || cost === null) return NextResponse.json({ error: "Reorder level or unit cost is invalid." }, { status: 400 });

  const updated = await prisma.inventoryItem.update({
    where: { id_hotelId: { id: item.id, hotelId: tenant.hotelId } },
    data: {
      name: typeof body.name === "string" ? body.name.trim() : undefined,
      category: typeof body.category === "string" ? body.category.trim() : undefined,
      reorderLevel: reorder,
      costPerUnit: cost,
      supplier: body.supplier === null ? null : typeof body.supplier === "string" ? body.supplier.trim() || null : undefined,
      isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
    },
  });

  await syncLowStockAlerts(tenant.hotelId);
  return NextResponse.json(updated);
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "INVENTORY");
  if (blocked) return blocked;

  const mismatch = checkInventoryContext(req, tenant.hotelId, tenant.userId);
  if (mismatch) return mismatch;

  // Keyed first-party removals preserve the reviewed stock version and SKU and
  // store the outcome atomically, even when the item itself is deleted.
  const keyed = req.headers.has("idempotency-key") || req.headers.has("x-idempotency-key");
  let reviewed: { expectedSku: string; expectedStockVersion: number } | null = null;
  if (keyed) {
    if (req.headers.get("x-expected-hotel-id") !== tenant.hotelId || req.headers.get("x-expected-actor-id") !== tenant.userId) return NextResponse.json({ error: "Valid hotel and user context are required." }, { status: 409 });
    let input: unknown;
    try { input = await req.json(); } catch { return NextResponse.json({ error: "Reviewed item details are required." }, { status: 400 }); }
    if (!input || typeof input !== "object" || Array.isArray(input)) return NextResponse.json({ error: "Reviewed item details are required." }, { status: 400 });
    const data = input as Record<string, unknown>;
    if (Object.keys(data).sort().join(",") !== "expectedSku,expectedStockVersion" || typeof data.expectedSku !== "string" || !data.expectedSku.trim() || data.expectedSku.length > 200 ||
        typeof data.expectedStockVersion !== "number" || !Number.isSafeInteger(data.expectedStockVersion) || data.expectedStockVersion < 0) return NextResponse.json({ error: "Invalid reviewed item details." }, { status: 400 });
    reviewed = { expectedSku: data.expectedSku, expectedStockVersion: data.expectedStockVersion };
  }

  // Stock writers take the same item-row lock. At READ COMMITTED, history is
  // read only after that lock, including writers which committed while waiting.
  try {
    const remove = async (tx: Prisma.TransactionClient) => {
      const locked = await tx.$queryRaw<{ id: string; sku: string; stockVersion: number; isActive: boolean }[]>`
        SELECT id,sku,"stockVersion","isActive" FROM "InventoryItem" WHERE id = ${id} AND "hotelId" = ${tenant.hotelId} FOR UPDATE
      `;
      if (locked.length === 0) return { status: 404, body: { error: "Item not found." } };
      if (reviewed && (locked[0].sku !== reviewed.expectedSku || locked[0].stockVersion !== reviewed.expectedStockVersion || !locked[0].isActive)) return { status: 409, body: { error: "The item changed. Refresh inventory before removing it." } };
      const [purchaseCount, wastageCount, movementCount, recipeCount] = await Promise.all([
        tx.purchase.count({ where: { hotelId: tenant.hotelId, inventoryItemId: id } }),
        tx.wastage.count({ where: { hotelId: tenant.hotelId, inventoryItemId: id } }),
        tx.stockMovement.count({ where: { hotelId: tenant.hotelId, inventoryItemId: id } }),
        tx.recipeIngredient.count({ where: { inventoryItemId: id } }),
      ]);
      if (purchaseCount || wastageCount || movementCount || recipeCount) {
        await tx.inventoryItem.update({ where: { id_hotelId: { id, hotelId: tenant.hotelId } }, data: { isActive: false } });
        return { status: 200, body: { id, mode: "deactivated" } };
      }
      await tx.inventoryItem.delete({ where: { id_hotelId: { id, hotelId: tenant.hotelId } } });
      return { status: 200, body: { id, mode: "deleted" } };
    };
    if (reviewed) {
      const response = await inventoryRequest(req, tenant.hotelId, tenant.userId, "INVENTORY_REMOVE", { id, ...reviewed }, remove, {
        fingerprintVersion: "inventory-removal-v1", expectedStatus: 200, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        validateReplay: async (_tx, saved) => {
          if (!saved || typeof saved !== "object" || Array.isArray(saved) || (saved as { id?: unknown }).id !== id || !["deleted", "deactivated"].includes(String((saved as { mode?: unknown }).mode))) throw new InvalidInventoryReplayEvidenceError();
        },
      });
      if (response.ok) await syncLowStockAlerts(tenant.hotelId);
      return response;
    }
    const result = await prisma.$transaction(remove, { isolationLevel: "ReadCommitted", maxWait: 10_000, timeout: 30_000 });
    if (result.status === 200) await syncLowStockAlerts(tenant.hotelId);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    // A foreign-key or transaction conflict must not be presented as removal.
    if (error && typeof error === "object" && "code" in error && ["P2003", "P2025", "P2034"].includes(String(error.code))) {
      return NextResponse.json({ error: "Inventory changed concurrently. Refresh and try again." }, { status: 409 });
    }
    throw error;
  }
}
