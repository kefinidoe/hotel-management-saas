import type { Prisma } from "@prisma/client";

export class InvalidExpenseNumericError extends Error {}
/** Hold a row lock through verification. Prisma can otherwise decode NaN as zero. */
export async function assertExpenseAmount(tx: Prisma.TransactionClient, hotelId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ amount: string }>>`SELECT amount::text AS amount FROM "Expense" WHERE id=${id} AND "hotelId"=${hotelId} FOR SHARE`;
  if (rows.length === 0) return false;
  if (rows.length !== 1 || ['NaN', 'Infinity', '-Infinity'].includes(rows[0].amount)) throw new InvalidExpenseNumericError("Expense amount cannot be verified.");
  return true;
}
