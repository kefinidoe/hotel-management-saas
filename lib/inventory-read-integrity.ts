import type { Prisma } from "@prisma/client";

// Prisma's native PostgreSQL engine can decode numeric NaN as zero. Check
// original SQL text inside the same repeatable-read snapshot as the results.
export class InvalidInventoryReadError extends Error {}

export async function assertInventoryItemsFinite(tx: Prisma.TransactionClient, hotelId: string, includeInactive: boolean) {
  const invalid = await tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "InventoryItem" i
      WHERE i."hotelId" = ${hotelId} AND (${includeInactive} OR i."isActive" = true)
        AND (i."currentStock"::text IN ('NaN', 'Infinity', '-Infinity')
          OR i."reorderLevel"::text IN ('NaN', 'Infinity', '-Infinity')
          OR i."costPerUnit"::text IN ('NaN', 'Infinity', '-Infinity'))
    ) AS invalid
  `;
  if (invalid.length !== 1 || invalid[0].invalid !== false) throw new InvalidInventoryReadError();
}

export async function assertInventoryDailyTotalsFinite(tx: Prisma.TransactionClient, hotelId: string, since: Date, until: Date) {
  const invalid = await tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "StockMovement" m JOIN "InventoryItem" i ON i.id = m."inventoryItemId" AND i."hotelId" = m."hotelId"
      WHERE m."hotelId" = ${hotelId} AND m."createdAt" >= ${since} AND m."createdAt" < ${until}
        AND m.type IN ('MEAL_SALE', 'WASTAGE')
        AND (m.quantity::text IN ('NaN', 'Infinity', '-Infinity') OR i."costPerUnit"::text IN ('NaN', 'Infinity', '-Infinity'))
      UNION ALL
      SELECT 1 FROM "Purchase" p JOIN "InventoryItem" i ON i.id = p."inventoryItemId" AND i."hotelId" = p."hotelId"
      WHERE p."hotelId" = ${hotelId} AND p."purchaseDate" >= ${since} AND p."purchaseDate" < ${until}
        AND p."totalCost"::text IN ('NaN', 'Infinity', '-Infinity')
    ) AS invalid
  `;
  if (invalid.length !== 1 || invalid[0].invalid !== false) throw new InvalidInventoryReadError();
}

// Validate only rows returned to the caller, and retain tenant predicates even
// though IDs come from tenant-scoped Prisma queries in the same snapshot.
export async function assertHistoryFinite(
  tx: Prisma.TransactionClient,
  hotelId: string,
  rows: { purchases?: string[]; wastages?: string[]; movements?: string[]; items?: string[]; ingredients?: string[] },
) {
  const { Prisma: runtime } = await import("@prisma/client");
  const checks: Promise<Array<{ invalid: boolean }>>[] = [];
  if (rows.purchases?.length) checks.push(tx.$queryRaw`
    SELECT EXISTS (SELECT 1 FROM "Purchase" p WHERE p."hotelId" = ${hotelId} AND p.id IN (${runtime.join(rows.purchases)})
      AND (p.quantity::text IN ('NaN','Infinity','-Infinity') OR p."unitCost"::text IN ('NaN','Infinity','-Infinity') OR p."totalCost"::text IN ('NaN','Infinity','-Infinity'))) AS invalid
  `);
  if (rows.wastages?.length) checks.push(tx.$queryRaw`
    SELECT EXISTS (SELECT 1 FROM "Wastage" w JOIN "InventoryItem" i ON i.id=w."inventoryItemId" AND i."hotelId"=w."hotelId"
      WHERE w."hotelId" = ${hotelId} AND w.id IN (${runtime.join(rows.wastages)}) AND (w.quantity::text IN ('NaN','Infinity','-Infinity') OR i."costPerUnit"::text IN ('NaN','Infinity','-Infinity'))) AS invalid
  `);
  if (rows.movements?.length) checks.push(tx.$queryRaw`
    SELECT EXISTS (SELECT 1 FROM "StockMovement" m WHERE m."hotelId" = ${hotelId} AND m.id IN (${runtime.join(rows.movements)})
      AND (m.quantity::text IN ('NaN','Infinity','-Infinity') OR m."beforeQty"::text IN ('NaN','Infinity','-Infinity') OR m."afterQty"::text IN ('NaN','Infinity','-Infinity'))) AS invalid
  `);
  if (rows.items?.length) checks.push(tx.$queryRaw`
    SELECT EXISTS (SELECT 1 FROM "InventoryItem" i WHERE i."hotelId" = ${hotelId} AND i.id IN (${runtime.join(rows.items)})
      AND (i."currentStock"::text IN ('NaN','Infinity','-Infinity') OR i."reorderLevel"::text IN ('NaN','Infinity','-Infinity') OR i."costPerUnit"::text IN ('NaN','Infinity','-Infinity'))) AS invalid
  `);
  if (rows.ingredients?.length) checks.push(tx.$queryRaw`
    SELECT EXISTS (SELECT 1 FROM "RecipeIngredient" r WHERE r."hotelId" = ${hotelId} AND r.id IN (${runtime.join(rows.ingredients)})
      AND r.quantity::text IN ('NaN','Infinity','-Infinity')) AS invalid
  `);
  for (const result of await Promise.all(checks)) {
    if (result.length !== 1 || result[0].invalid !== false) throw new InvalidInventoryReadError();
  }
}
