import { assertHistoryFinite, InvalidInventoryReadError } from "@/lib/inventory-read-integrity";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";

export async function GET(req: Request) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "INVENTORY", "read");
  if (blocked) return blocked;

  const { searchParams } = new URL(req.url);
  const requestedItemId = searchParams.get("itemId")?.trim();
  const hotelId = tenant.hotelId;

  let movements;
  try {
    movements = await prisma.$transaction(async tx => {
  if (requestedItemId) {
    const item = await tx.inventoryItem.findFirst({
      where: { id: requestedItemId, hotelId },
      select: { id: true },
    });
    if (!item) return null;
  }

  const ids = await tx.stockMovement.findMany({ where: { hotelId, inventoryItem: { is: { hotelId } }, ...(requestedItemId ? { inventoryItemId: requestedItemId } : {}) }, select: { id: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 200 });
  await assertHistoryFinite(tx, hotelId, { movements: ids.map(row => row.id) });
  const rows = await tx.stockMovement.findMany({
    where: {
      hotelId,
      inventoryItem: { is: { hotelId } },
      ...(requestedItemId ? { inventoryItemId: requestedItemId } : {}),
    },
    include: {
      inventoryItem: { select: { name: true, unit: true } },
      user: {
        select: {
          name: true,
          memberships: {
            where: { hotelId, status: "ACTIVE" },
            select: { id: true },
            take: 1,
          },
        },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
  });

      return rows;
    }, { isolationLevel: "RepeatableRead", timeout: 30_000 });
  } catch (error) {
    if (error instanceof InvalidInventoryReadError) return NextResponse.json({ error: "Stock movement history contains invalid numeric data. Contact an administrator for investigation." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    throw error;
  }
  if (!movements) return NextResponse.json({ error: "Inventory item not found." }, { status: 404 });

  return NextResponse.json(
    movements.map((movement) => ({
      id: movement.id,
      itemName: movement.inventoryItem.name,
      unit: movement.inventoryItem.unit,
      type: movement.type,
      quantity: Number(movement.quantity),
      beforeQty: Number(movement.beforeQty),
      afterQty: Number(movement.afterQty),
      reference: movement.reference,
      userName:
        movement.user?.memberships.length
          ? movement.user.name
          : "Former staff",
      createdAt: movement.createdAt,
    })),
    { headers: { "Cache-Control": "no-store" } }
  );
}
