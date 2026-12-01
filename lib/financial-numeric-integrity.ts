import type { Prisma } from "@prisma/client";

/** Prisma's PostgreSQL engine may decode numeric NaN as zero (or fail in a
 * joined result). Inspect original values before using them for decisions.
 * This is not a database constraint or an all-writer concurrency mechanism. */
export class InvalidFinancialNumericError extends Error {}

export async function assertFolioFinancialNumbers(tx: Prisma.TransactionClient, hotelId: string, scope: { folioId: string } | { reservationId: string }) {
  const folioId = "folioId" in scope ? scope.folioId : null;
  const reservationId = "reservationId" in scope ? scope.reservationId : null;
  const result = await tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "Folio" f JOIN "FolioItem" i ON i."folioId"=f.id
      WHERE f."hotelId"=${hotelId} AND (${folioId}::text IS NULL OR f.id=${folioId}) AND (${reservationId}::text IS NULL OR f."reservationId"=${reservationId})
        AND (i.total::text IN ('NaN','Infinity','-Infinity') OR i."unitPrice"::text IN ('NaN','Infinity','-Infinity') OR i."taxRate"::text IN ('NaN','Infinity','-Infinity')
          OR abs(i.total) > 99999999.99 OR i.total <> round(i.total, 2)
          OR abs(i."unitPrice") > 99999999.99 OR i."unitPrice" <> round(i."unitPrice", 2)
          OR abs(i."taxRate") > 999.99 OR i."taxRate" <> round(i."taxRate", 2))
      UNION ALL
      SELECT 1 FROM "Folio" f JOIN "Payment" p ON p."folioId"=f.id
      WHERE f."hotelId"=${hotelId} AND (${folioId}::text IS NULL OR f.id=${folioId}) AND (${reservationId}::text IS NULL OR f."reservationId"=${reservationId})
        AND (p.amount::text IN ('NaN','Infinity','-Infinity') OR abs(p.amount) > 99999999.99 OR p.amount <> round(p.amount, 2))
    ) AS invalid
  `;
  if (result.length !== 1 || result[0].invalid !== false) throw new InvalidFinancialNumericError();
}

/** Relation filters can hide a malformed payment, yielding an understated or
 * overstated balance. Check raw globally unique IDs before the filtered read. */
export class InvalidFinancialLinkError extends Error {}
export async function assertFolioFinancialLinks(tx: Prisma.TransactionClient, hotelId: string, scope: { folioId: string } | { reservationId: string }) {
  const folioId = "folioId" in scope ? scope.folioId : null;
  const reservationId = "reservationId" in scope ? scope.reservationId : null;
  const result = await tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "Folio" f WHERE ${reservationId}::text IS NOT NULL AND f."reservationId"=${reservationId} AND f."hotelId" IS DISTINCT FROM ${hotelId}
      UNION ALL
      SELECT 1 FROM "Folio" f JOIN "Payment" p ON p."folioId"=f.id
      LEFT JOIN "PaymentMethod" m ON m.id=p."paymentMethodId"
      WHERE f."hotelId"=${hotelId} AND (${folioId}::text IS NULL OR f.id=${folioId}) AND (${reservationId}::text IS NULL OR f."reservationId"=${reservationId})
        AND (p."hotelId" IS DISTINCT FROM ${hotelId} OR m.id IS NULL OR m."hotelId" IS DISTINCT FROM ${hotelId})
    ) AS invalid
  `;
  if (result.length !== 1 || result[0].invalid !== false) throw new InvalidFinancialLinkError("Inconsistent financial tenant or payment method link.");
}
