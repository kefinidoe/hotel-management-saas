import { assertHistoryFinite, InvalidInventoryReadError } from "@/lib/inventory-read-integrity";
import { hasFiniteStock } from "@/lib/stock-integrity";
import { validateIdempotencyKey, validateFinancialMutation, purchaseSchema, checkInventoryContext } from "@/lib/financial-mutation-validation";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { inventoryRequest, InvalidStockBalanceError } from "@/lib/inventory-idempotency";
import { syncLowStockAlerts } from "@/lib/notifications";
import { assertInventoryReplayEvidence } from "@/lib/inventory-replay-evidence";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";

export async function GET() {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "INVENTORY", "read");
  if (blocked) return blocked;

  let purchases;
  try {
    purchases = await prisma.$transaction(async tx => {
      const ids = await tx.purchase.findMany({ where: { hotelId: tenant.hotelId, inventoryItem: { is: { hotelId: tenant.hotelId } } }, select: { id: true }, orderBy: [{ purchaseDate: "desc" }, { id: "desc" }], take: 100 });
      await assertHistoryFinite(tx, tenant.hotelId, { purchases: ids.map(row => row.id) });
      const rows = await tx.purchase.findMany({
    where: { hotelId: tenant.hotelId, inventoryItem: { is: { hotelId: tenant.hotelId } } },
    include: { inventoryItem: { select: { name: true, unit: true } }, createdBy: { select: { name: true, memberships: { where: { hotelId: tenant.hotelId }, select: { id: true }, take: 1 } } } },
    orderBy: [{ purchaseDate: "desc" }, { id: "desc" }],
    take: 100,
      });
      return rows;
    }, { isolationLevel: "RepeatableRead", timeout: 30_000 });
  } catch (error) {
    if (error instanceof InvalidInventoryReadError) return NextResponse.json({ error: "Purchase history contains invalid numeric data. Contact an administrator for investigation." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    throw error;
  }

  return NextResponse.json(
    purchases.map((p) => ({
      id: p.id,
      itemName: p.inventoryItem.name,
      unit: p.inventoryItem.unit,
      supplier: p.supplier,
      invoiceNumber: p.invoiceNumber,
      quantity: Number(p.quantity),
      unitCost: Number(p.unitCost),
      totalCost: Number(p.totalCost),
      purchaseDate: p.purchaseDate,
      createdByName: p.createdBy.memberships.length ? p.createdBy.name : "Former staff",
    })),
    { headers: { "Cache-Control": "no-store" } }
  );
}

// Recording a purchase increases stock and logs a StockMovement, atomically.
export async function POST(req: Request) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "INVENTORY");
  if (blocked) return blocked;

  const contextMismatch = checkInventoryContext(req, tenant.hotelId, tenant.userId);
  if (contextMismatch) return contextMismatch;

  const validation = await validateFinancialMutation(req, purchaseSchema, {});
  if (validation.response) return validation.response;
  const body = validation.data;
  const invalidKey = validateIdempotencyKey(req.headers.get("idempotency-key") || req.headers.get("x-idempotency-key"), "inventory");
  if (invalidKey) return invalidKey;

  const { inventoryItemId, supplier, invoiceNumber, quantity, unitCost, purchaseDate } = body;
  const date = purchaseDate ? new Date(purchaseDate) : new Date();
  let qty: Prisma.Decimal | null = null;
  let price: Prisma.Decimal | null = null;
  try {
    if (
      (typeof quantity === "number" && Number.isFinite(quantity)) ||
      (typeof quantity === "string" && quantity.trim() !== "")
    ) {
      qty = new Prisma.Decimal(typeof quantity === "string" ? quantity.trim() : quantity);
    }
    if (
      (typeof unitCost === "number" && Number.isFinite(unitCost)) ||
      (typeof unitCost === "string" && unitCost.trim() !== "")
    ) {
      price = new Prisma.Decimal(typeof unitCost === "string" ? unitCost.trim() : unitCost);
    }
  } catch {
    qty = null;
    price = null;
  }
  if (typeof inventoryItemId !== "string" || !inventoryItemId.trim() || typeof supplier !== "string" || !supplier.trim() ||
      !qty || !qty.isFinite() || qty.lte(0) || qty.decimalPlaces() > 2 ||
      !price || !price.isFinite() || price.isNegative() || price.decimalPlaces() > 4 ||
      !Number.isFinite(date.getTime()) || (invoiceNumber != null && typeof invoiceNumber !== "string")) {
    return NextResponse.json({ error: "Provide a valid item, supplier, quantity (two decimals), cost (four decimals), and date." }, { status: 400 });
  }
  const response = await inventoryRequest(req, tenant.hotelId, tenant.userId, "PURCHASE", body, async (tx) => {
    const changed = await tx.inventoryItem.updateMany({
      where: { id: inventoryItemId.trim(), hotelId: tenant.hotelId, isActive: true, currentStock: { gte: 0 } },
      data: { currentStock: { increment: qty }, stockVersion: { increment: 1 }, costPerUnit: price },
    });
    if (changed.count !== 1) {
      const existing = await tx.inventoryItem.findUnique({ where: { id_hotelId: { id: inventoryItemId.trim(), hotelId: tenant.hotelId } } });
      return existing
        ? { status: 409, body: { error: existing.isActive ? "Existing stock is negative. Reconcile it with a stocktake first." : "Inventory item is inactive. Refresh the inventory list." } }
        : { status: 404, body: { error: "Inventory item not found." } };
    }
    const item = await tx.inventoryItem.findUniqueOrThrow({
      where: { id_hotelId: { id: inventoryItemId.trim(), hotelId: tenant.hotelId } },
    });
    const after = item.currentStock;
    // PostgreSQL numeric NaN compares greater than finite quantities and can
    // pass the conditional update. Reject it inside the same transaction.
    if (!(await hasFiniteStock(tx, tenant.hotelId, item.id))) throw new InvalidStockBalanceError();
    const purchase = await tx.purchase.create({
      data: {
        hotelId: tenant.hotelId, inventoryItemId: item.id, supplier: supplier.trim(),
        invoiceNumber: invoiceNumber?.trim() || null, quantity: qty, unitCost: price,
        totalCost: qty.mul(price).toDecimalPlaces(2), purchaseDate: date, createdById: tenant.userId,
      },
    });
    await tx.stockMovement.create({
      data: {
        hotelId: tenant.hotelId, inventoryItemId: item.id, type: "PURCHASE", quantity: qty,
        beforeQty: after.sub(qty), afterQty: after,
        reference: invoiceNumber ? `Invoice ${invoiceNumber.trim()}` : `Purchase from ${supplier.trim()}`,
        userId: tenant.userId,
      },
    });
    return { status: 201, body: purchase };
  }, { fingerprintVersion: "inventory-evidence-v1", expectedStatus: 201, validateReplay: (tx, saved) => assertInventoryReplayEvidence(tx, "PURCHASE", tenant.hotelId, tenant.userId, body, saved) });

  if (response.ok) await syncLowStockAlerts(tenant.hotelId);

  return response;
}