import type { Prisma } from "@prisma/client";

/** Raw SELECT FOR UPDATE can report PostgreSQL serialization/deadlock errors as
 * Prisma P2010 instead of P2034. Never treat them as a definitive outcome. */
export function isRecipeLockConflict(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("code" in error)) return false;
  if (error.code === "P2034") return true;
  if (error.code !== "P2010" || !("meta" in error) || !error.meta || typeof error.meta !== "object" || !("code" in error.meta)) return false;
  return error.meta.code === "40001" || error.meta.code === "40P01";
}

/** All first-party recipe editors and stock-consuming transactions coordinate on
 * the menu item, including when no recipe exists. Call before inventory locks.
 * Editors write a new row version: a serializable POS transaction with an older
 * snapshot then receives a serialization conflict rather than using stale data. */
export async function lockRecipeMenus(tx: Prisma.TransactionClient, hotelId: string, menuIds: string[], writeVersion: boolean): Promise<boolean> {
  for (const id of [...new Set(menuIds)].sort()) {
    const rows = writeVersion
      ? await tx.$queryRaw<{ id: string }[]>`UPDATE "MenuItem" SET name = name WHERE id = ${id} AND "hotelId" = ${hotelId} RETURNING id`
      : await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "MenuItem" WHERE id = ${id} AND "hotelId" = ${hotelId} FOR UPDATE`;
    if (rows.length !== 1) return false;
  }
  return true;
}
