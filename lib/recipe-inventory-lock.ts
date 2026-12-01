import type { Prisma } from "@prisma/client";

/** Lock recipe ingredients in a stable order, coordinating with item removal
 * and stock writes. Call inside the transaction that creates recipe links. */
export async function lockRecipeInventory(tx: Prisma.TransactionClient, hotelId: string, itemIds: string[]): Promise<boolean> {
  const ids = [...new Set(itemIds)].sort();
  for (const id of ids) {
    const rows = await tx.$queryRaw<{ id: string; isActive: boolean }[]>`
      SELECT id, "isActive" FROM "InventoryItem" WHERE id = ${id} AND "hotelId" = ${hotelId} FOR UPDATE
    `;
    if (rows.length !== 1 || !rows[0].isActive) return false;
  }
  return true;
}
