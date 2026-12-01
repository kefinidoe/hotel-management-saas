import type { Prisma } from "@prisma/client";

/** Raw checks before Prisma can coerce NaN or a tenant relation filter hides a
 * row. The board and this query must share one repeatable-read snapshot. */
export class InvalidFrontDeskInputError extends Error {}
export async function assertFrontDeskInputs(tx: Prisma.TransactionClient, hotelId: string, start: Date, end: Date) {
  const rows = await tx.$queryRaw<Array<{ invalid: boolean }>>`
    WITH stays AS (
      SELECT id FROM "Reservation" WHERE "hotelId"=${hotelId} AND
        (("checkInDate">=${start} AND "checkInDate"<${end} AND status::text IN ('CONFIRMED','PENDING')) OR status::text='CHECKED_IN')
    )
    SELECT EXISTS (
      SELECT 1 FROM "Reservation" r LEFT JOIN "Guest" g ON g.id=r."guestId"
        WHERE r.id IN (SELECT id FROM stays) AND (g.id IS NULL OR g."hotelId" IS DISTINCT FROM ${hotelId} OR r.discount::text IN ('NaN','Infinity','-Infinity') OR NOT EXISTS (SELECT 1 FROM "ReservationRoom" rr WHERE rr."reservationId"=r.id))
      UNION ALL SELECT 1 FROM "ReservationRoom" rr LEFT JOIN "Room" room ON room.id=rr."roomId"
        WHERE rr."reservationId" IN (SELECT id FROM stays) AND (rr."hotelId" IS DISTINCT FROM ${hotelId} OR room.id IS NULL OR room."hotelId" IS DISTINCT FROM ${hotelId} OR rr.rate::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "ReservationRoom" rr WHERE rr."reservationId" IN (SELECT id FROM stays) GROUP BY rr."reservationId",rr."roomId" HAVING count(*)>1
      UNION ALL SELECT 1 FROM "ReservationPriceSnapshot" p WHERE p."reservationId" IN (SELECT id FROM stays) AND (p."hotelId" IS DISTINCT FROM ${hotelId} OR p."nightlyRate"::text IN ('NaN','Infinity','-Infinity') OR p."roomTotal"::text IN ('NaN','Infinity','-Infinity') OR p."mealsTotal"::text IN ('NaN','Infinity','-Infinity') OR p."extrasTotal"::text IN ('NaN','Infinity','-Infinity') OR p."adjustmentsTotal"::text IN ('NaN','Infinity','-Infinity') OR p."discountTotal"::text IN ('NaN','Infinity','-Infinity') OR p."taxTotal"::text IN ('NaN','Infinity','-Infinity') OR p."grandTotal"::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "Folio" f LEFT JOIN "Guest" g ON g.id=f."guestId" WHERE f."reservationId" IN (SELECT id FROM stays) AND (f."hotelId" IS DISTINCT FROM ${hotelId} OR g.id IS NULL OR g."hotelId" IS DISTINCT FROM ${hotelId})
      UNION ALL SELECT 1 FROM "Folio" f JOIN "FolioItem" i ON i."folioId"=f.id WHERE f."reservationId" IN (SELECT id FROM stays) AND (i.total::text IN ('NaN','Infinity','-Infinity') OR i."unitPrice"::text IN ('NaN','Infinity','-Infinity') OR i."taxRate"::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "Folio" f JOIN "Payment" p ON p."folioId"=f.id LEFT JOIN "PaymentMethod" m ON m.id=p."paymentMethodId" WHERE f."reservationId" IN (SELECT id FROM stays) AND (p."hotelId" IS DISTINCT FROM ${hotelId} OR m.id IS NULL OR m."hotelId" IS DISTINCT FROM ${hotelId} OR p.amount::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "Room" room LEFT JOIN "RoomType" rt ON rt.id=room."roomTypeId" WHERE room."hotelId"=${hotelId} AND room."isActive" AND (rt.id IS NULL OR rt."hotelId" IS DISTINCT FROM ${hotelId})
    ) AS invalid
  `;
  if (rows.length !== 1 || rows[0].invalid !== false) throw new InvalidFrontDeskInputError("Front desk inputs contain inconsistent links or nonfinite financial values.");
}
