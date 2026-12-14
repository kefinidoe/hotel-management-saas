import { assertOpeningReplayEvidence } from "@/lib/inventory-replay-evidence";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { roundMoneyDecimal } from "@/lib/billing";
import { inventoryRequest } from "@/lib/inventory-idempotency";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { checkInventoryContext } from "@/lib/financial-mutation-validation";
import { syncLowStockAlerts } from "@/lib/notifications";
import { assertInventoryItemsFinite, InvalidInventoryReadError } from "@/lib/inventory-read-integrity";
import { getStockStatus } from "@/lib/inventory";

export async function GET(req: Request) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "INVENTORY", "read");
  if (blocked) return blocked;

  const mismatch = checkInventoryContext(req, tenant.hotelId, tenant.userId);
  if (mismatch) return mismatch;
  const { searchParams } = new URL(req.url);
  const includeInactive = searchParams.get("includeInactive") === "true";

  let items;
  try {
    items = await prisma.$transaction(async tx => {
      await assertInventoryItemsFinite(tx, tenant.hotelId, includeInactive);
      return tx.inventoryItem.findMany({
        where: { hotelId: tenant.hotelId, ...(includeInactive ? {} : { isActive: true }) },
        orderBy: { name: "asc" },
      });
    }, { isolationLevel: "RepeatableRead", timeout: 30_000 });
  } catch (error) {
    if (error instanceof InvalidInventoryReadError) return NextResponse.json({ error: "Inventory contains invalid numeric data. Contact an administrator for investigation." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    if ((error as { code?: unknown } | null)?.code === "P2028") {
      console.error("Inventory read transaction expired:", error);
      return NextResponse.json({ error: "Inventory is temporarily unavailable. Please try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    throw error;
  }

  return NextResponse.json(
    items.map((i) => {
      const currentStock = Number(i.currentStock);
      const reorderLevel = Number(i.reorderLevel);
      const costPerUnit = Number(i.costPerUnit);
      return {
        id: i.id,
        sku: i.sku,
        name: i.name,
        category: i.category,
        unit: i.unit,
        currentStock,
        stockVersion: i.stockVersion,
        reorderLevel,
        costPerUnit,
        supplier: i.supplier,
        isActive: i.isActive,
        stockValue: roundMoneyDecimal(
          new Decimal(String(i.currentStock)).mul(String(i.costPerUnit))
        ).toNumber(),
        status: getStockStatus(String(i.currentStock), String(i.reorderLevel)),
      };
    }),
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "INVENTORY");
  if (blocked) return blocked;

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { sku, name, category, unit, currentStock, reorderLevel, costPerUnit, supplier } = body;

  if (!sku || !name || !category || !unit) {
    return NextResponse.json(
      { error: "SKU, name, category, and unit are required." },
      { status: 400 }
    );
  }
  if (![sku, name, category].every((value) => typeof value === "string" && value.trim())) return NextResponse.json({ error: "SKU, name, and category must be valid strings." }, { status: 400 });
  if (!["g", "ml", "pcs"].includes(unit)) {
    return NextResponse.json({ error: "Unit must be g, ml, or pcs." }, { status: 400 });
  }

  const parseDecimalInput = (raw: unknown, fallback = "0"): Prisma.Decimal | null => {
    if (raw == null || raw === "") return new Prisma.Decimal(fallback);
    if (typeof raw !== "number" && typeof raw !== "string") return null;
    const value = typeof raw === "string" ? raw.trim() : raw;
    if (typeof value === "number" && !Number.isFinite(value)) return null;
    if (value === "") return new Prisma.Decimal(fallback);
    try {
      const parsed = new Prisma.Decimal(value);
      return parsed.isFinite() ? parsed : null;
    } catch {
      return null;
    }
  };

  const opening = parseDecimalInput(currentStock);
  if (!opening || opening.isNegative() || opening.decimalPlaces() > 2) {
    return NextResponse.json({ error: "Opening stock must be non-negative with at most two decimal places." }, { status: 400 });
  }

  const reorder = parseDecimalInput(reorderLevel);
  const cost = parseDecimalInput(costPerUnit);
  if (!reorder || reorder.isNegative() || reorder.decimalPlaces() > 2 ||
      !cost || cost.isNegative() || cost.decimalPlaces() > 4) {
    return NextResponse.json({ error: "Reorder level or unit cost is invalid." }, { status: 400 });
  }

  try {
    const response = await inventoryRequest(req, tenant.hotelId, tenant.userId, "OPENING_BALANCE", body, async (tx) => {
      const created = await tx.inventoryItem.create({
        data: {
          hotelId: tenant.hotelId,
          sku,
          name,
          category,
          unit,
          currentStock: opening,
          reorderLevel: reorder,
          costPerUnit: cost,
          supplier: supplier || null,
        },
      });

      let openingMovementId: string | null = null;
      if (opening.gt(0)) {
        const movement = await tx.stockMovement.create({
          data: {
            hotelId: tenant.hotelId,
            inventoryItemId: created.id,
            type: "OPENING_BALANCE",
            quantity: opening,
            beforeQty: 0,
            afterQty: opening,
            reference: "Item created",
            userId: tenant.userId,
          },
        });
        openingMovementId = movement.id;
      }

      return { status: 201, body: { ...created, openingMovementId } };
    }, { fingerprintVersion: "inventory-evidence-v1", expectedStatus: 201, validateReplay: (tx, saved) => assertOpeningReplayEvidence(tx, tenant.hotelId, tenant.userId, body, saved) });
    if (response.ok) await syncLowStockAlerts(tenant.hotelId);
    return response;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return NextResponse.json({ error: "An item with that SKU already exists." }, { status: 409 });
    throw error;
  }
}