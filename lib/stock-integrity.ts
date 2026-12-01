import type { Prisma } from "@prisma/client";

/** Read the locked updated row as text: Prisma's native PostgreSQL engine can
 * decode numeric NaN as zero, so a Decimal.isFinite() check is insufficient. */
export async function hasFiniteStock(tx: Prisma.TransactionClient, hotelId: string, itemId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ stock: string }>>`
    SELECT "currentStock"::text AS stock FROM "InventoryItem"
    WHERE id = ${itemId} AND "hotelId" = ${hotelId}
  `;
  return rows.length === 1 && Number.isFinite(Number(rows[0].stock));
}
