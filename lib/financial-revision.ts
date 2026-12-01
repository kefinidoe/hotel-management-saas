import type { Prisma } from "@prisma/client";

/** This flag may only be enabled after independently reviewed DB enforcement
 * covers every writer, a quiescent cutover, and separate migration approval.
 * A column alone is NOT a monotonic financial revision implementation. */
export function financialRevisionsEnabled() { return process.env.FINANCIAL_REVISIONS_ENABLED === "true"; }
export function isFinancialRevision(value: unknown): value is string {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,18})$/.test(value)) return false;
  return BigInt(value) <= 9223372036854775807n;
}
export async function readFinancialRevision(tx: Prisma.TransactionClient, hotelId: string, reservationId: string, lock: boolean): Promise<string | null> {
  const rows = lock
    ? await tx.$queryRaw<Array<{ revision: string }>>`SELECT "ledgerRevision"::text AS revision FROM "Reservation" WHERE id = ${reservationId} AND "hotelId" = ${hotelId} FOR UPDATE`
    : await tx.$queryRaw<Array<{ revision: string }>>`SELECT "ledgerRevision"::text AS revision FROM "Reservation" WHERE id = ${reservationId} AND "hotelId" = ${hotelId}`;
  if (rows.length === 0) return null;
  if (rows.length !== 1 || !isFinancialRevision(rows[0].revision)) throw new Error("Financial revision is invalid.");
  return rows[0].revision;
}

/** Application-side candidate: call once per successful financial transaction,
 * after its writes, inside the same Prisma transaction. This is NOT an
 * all-writer database invariant: do not combine with row-level bump triggers,
 * enable the flag, or rely on it until a single enforcement strategy is reviewed. */
export async function advanceFinancialRevision(tx: Prisma.TransactionClient, hotelId: string, reservationId: string): Promise<void> {
  if (!financialRevisionsEnabled()) return;
  const rows = await tx.$queryRaw<Array<{ revision: string }>>`
    UPDATE "Reservation" SET "ledgerRevision" = "ledgerRevision" + 1
    WHERE id = ${reservationId} AND "hotelId" = ${hotelId}
    RETURNING "ledgerRevision"::text AS revision`;
  if (rows.length !== 1 || !isFinancialRevision(rows[0].revision)) throw new Error("Financial revision could not be advanced.");
}

export async function advanceFinancialRevisionForFolio(tx: Prisma.TransactionClient, hotelId: string, folioId: string): Promise<void> {
  if (!financialRevisionsEnabled()) return;
  const folio = await tx.folio.findUnique({ where: { id_hotelId: { id: folioId, hotelId } }, select: { reservationId: true } });
  if (!folio) throw new Error("Financial revision folio not found.");
  // Walk-in restaurant folios have no reservation and cannot be checked out.
  if (folio.reservationId) await advanceFinancialRevision(tx, hotelId, folio.reservationId);
}
