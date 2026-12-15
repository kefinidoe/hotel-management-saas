import { Prisma, type PrismaClient } from "@prisma/client";

export class InvalidExpenseListError extends Error {}
/** Select and validate the exact same bounded, ordered list in one snapshot. */
export function readExpenseList(db: PrismaClient, hotelId: string, requesterId: string | null) {
  return db.$transaction(async tx => {
    const check = await tx.$queryRaw<Array<{ invalid: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM (
        SELECT amount FROM "Expense" WHERE "hotelId"=${hotelId} AND (${requesterId}::text IS NULL OR "requestedById"=${requesterId})
        ORDER BY "createdAt" DESC, id DESC LIMIT 200
      ) e WHERE e.amount::text IN ('NaN','Infinity','-Infinity')) AS invalid
    `;
    if (check.length !== 1 || check[0].invalid !== false) throw new InvalidExpenseListError();
    return tx.expense.findMany({
      where: { hotelId, ...(requesterId === null ? {} : { requestedById: requesterId }) },
      include: { requestedBy: { select: { name: true, memberships: { where: { hotelId }, select: { id: true }, take: 1 } } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 200,
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
}
