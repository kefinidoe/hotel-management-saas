import type { Prisma } from "@prisma/client";

/** Check raw persisted values before Prisma can decode numeric NaN as zero or
 * tenant-filtered relations hide inconsistent rows. Called under the shared
 * hotel advisory lock; uncoordinated writers still require DB enforcement. */
export class InvalidStayFinancialInputError extends Error {}
export async function assertStayFinancialInputs(tx: Prisma.TransactionClient, hotelId: string, reservationId: string) {
  const rows = await tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "Reservation" r LEFT JOIN "Guest" g ON g.id=r."guestId"
        WHERE r.id=${reservationId} AND r."hotelId"=${hotelId}
          AND (g.id IS NULL OR g."hotelId" IS DISTINCT FROM ${hotelId} OR r.discount::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "ReservationRoom" rr JOIN "Reservation" r ON r.id=rr."reservationId" LEFT JOIN "Room" room ON room.id=rr."roomId"
        WHERE r.id=${reservationId} AND r."hotelId"=${hotelId}
          AND (rr."hotelId" IS DISTINCT FROM ${hotelId} OR room.id IS NULL OR room."hotelId" IS DISTINCT FROM ${hotelId} OR rr.rate::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "ReservationRoom" rr JOIN "Reservation" r ON r.id=rr."reservationId" WHERE r.id=${reservationId} AND r."hotelId"=${hotelId} GROUP BY rr."roomId" HAVING count(*)>1
      UNION ALL SELECT 1 FROM "ReservationPriceSnapshot" p JOIN "Reservation" r ON r.id=p."reservationId" WHERE r.id=${reservationId} AND r."hotelId"=${hotelId} AND (
        p."hotelId" IS DISTINCT FROM ${hotelId} OR p."nightlyRate"::text IN ('NaN','Infinity','-Infinity') OR p."roomTotal"::text IN ('NaN','Infinity','-Infinity') OR p."mealsTotal"::text IN ('NaN','Infinity','-Infinity') OR p."extrasTotal"::text IN ('NaN','Infinity','-Infinity') OR p."adjustmentsTotal"::text IN ('NaN','Infinity','-Infinity') OR p."discountTotal"::text IN ('NaN','Infinity','-Infinity') OR p."taxTotal"::text IN ('NaN','Infinity','-Infinity') OR p."grandTotal"::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "Folio" f JOIN "Reservation" r ON r.id=f."reservationId" LEFT JOIN "Guest" fg ON fg.id=f."guestId"
        WHERE r.id=${reservationId} AND r."hotelId"=${hotelId}
          AND (f."hotelId" IS DISTINCT FROM ${hotelId} OR fg.id IS NULL OR fg."hotelId" IS DISTINCT FROM ${hotelId})
    ) AS invalid
  `;
  if (rows.length !== 1 || rows[0].invalid !== false) throw new InvalidStayFinancialInputError("Stay financial inputs or tenant links are inconsistent.");
}
