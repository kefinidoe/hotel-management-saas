import Decimal from "decimal.js";
import { roundMoneyDecimal } from "@/lib/billing";
import { hotelBusinessDay } from "@/lib/business-day";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import { prisma } from "@/lib/prisma";
import { assertInventoryItemsFinite, assertInventoryDailyTotalsFinite, InvalidInventoryReadError } from "@/lib/inventory-read-integrity";
import { getStockStatus } from "@/lib/inventory";
import InventoryClient from "@/components/inventory/InventoryClient";
import { requirePageRole } from "@/lib/page-auth";
import { ROLE_GROUPS } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function InventoryPage(props: { searchParams?: Promise<{ tab?: string }> } = {}) {
  const resolvedSearchParams = props?.searchParams ? await props.searchParams : undefined;
  const tenant = await requirePageRole(ROLE_GROUPS.MANAGEMENT, "INVENTORY");

  const { instantStart: startOfToday, instantEnd: endOfToday } = hotelBusinessDay(tenant.hotel.timezone);

  const readSnapshot = () => prisma.$transaction(async tx => {
    await assertInventoryItemsFinite(tx, tenant.hotelId, false);
    await assertInventoryDailyTotalsFinite(tx, tenant.hotelId, startOfToday, endOfToday);
    return Promise.all([
    tx.inventoryItem.findMany({
      where: { hotelId: tenant.hotelId, isActive: true },
      orderBy: { name: "asc" },
    }),
    tx.stockMovement.findMany({
      where: {
        hotelId: tenant.hotelId,
        inventoryItem: { is: { hotelId: tenant.hotelId } },
        createdAt: { gte: startOfToday, lt: endOfToday },
        type: { in: ["MEAL_SALE", "WASTAGE"] },
      },
      include: { inventoryItem: true },
    }),
    tx.purchase.findMany({
      where: {
        hotelId: tenant.hotelId,
        inventoryItem: { is: { hotelId: tenant.hotelId } },
        purchaseDate: { gte: startOfToday, lt: endOfToday },
      },
    }),
    ]);
  }, { isolationLevel: "RepeatableRead", timeout: 30_000 });
  let snapshot: Awaited<ReturnType<typeof readSnapshot>>;
  try { snapshot = await readSnapshot(); }
  catch (error) {
    if (error instanceof InvalidInventoryReadError) return <div role="alert"><h1>Inventory unavailable</h1><p>Inventory contains invalid numeric data. Contact an administrator for investigation before relying on stock or totals.</p></div>;
    if ((error as { code?: unknown } | null)?.code === "P2028") {
      console.error("Inventory snapshot transaction expired:", error);
      return <div role="alert"><h1>Inventory temporarily unavailable</h1><p>The inventory read took too long. Please refresh and try again. If the problem continues, check the database connection.</p></div>;
    }
    throw error;
  }
  const [items, todaysMovements, todaysPurchases] = snapshot;

  const initialItems = items.map((item) => {
    const currentStock = Number(item.currentStock);
    const reorderLevel = Number(item.reorderLevel);
    const costPerUnit = Number(item.costPerUnit);
    return {
      id: item.id,
      sku: item.sku,
      name: item.name,
      category: item.category,
      unit: item.unit,
      currentStock,
      stockVersion: item.stockVersion,
      reorderLevel,
      costPerUnit,
      supplier: item.supplier,
      stockValue: roundMoneyDecimal(
        new Decimal(String(item.currentStock)).mul(String(item.costPerUnit))
      ).toNumber(),
      status: getStockStatus(String(item.currentStock), String(item.reorderLevel)),
    };
  });

  const todaysConsumption = roundMoneyDecimal(
    todaysMovements.reduce(
      (sum, movement) =>
        sum.plus(
          new Decimal(String(movement.quantity))
            .abs()
            .mul(String(movement.inventoryItem.costPerUnit))
        ),
      new Decimal(0)
    )
  ).toNumber();
  const todaysPurchasesValue = roundMoneyDecimal(
    todaysPurchases.reduce(
      (sum, purchase) => sum.plus(String(purchase.totalCost)),
      new Decimal(0)
    )
  ).toNumber();

  const kpis = {
    totalItems: initialItems.length,
    totalValue: roundMoneyDecimal(
      items.reduce(
        (sum, item) => sum.plus(roundMoneyDecimal(new Decimal(String(item.currentStock)).mul(String(item.costPerUnit)))),
        new Decimal(0)
      )
    ).toNumber(),
    lowStock: initialItems.filter((item) => item.status === "LOW_STOCK" || item.status === "CRITICAL").length,
    outOfStock: initialItems.filter((item) => item.status === "OUT_OF_STOCK").length,
    todaysConsumption,
    todaysPurchases: todaysPurchasesValue,
  };

  return <DurableMutationProvider hotelId={tenant.hotelId} actorId={tenant.userId}><InventoryClient currency={tenant.hotel.currency} initialItems={initialItems} kpis={kpis} hotelId={tenant.hotelId} actorId={tenant.userId} initialTab={resolvedSearchParams?.tab} /></DurableMutationProvider>;
}
