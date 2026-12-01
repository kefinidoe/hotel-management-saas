import type { Prisma } from "@prisma/client";
import { InvalidFinancialNumericError, assertFolioFinancialNumbers } from "@/lib/financial-numeric-integrity";

/** Validate the raw values that the detail response reads, in its snapshot.
 * Child rows are intentionally not tenant-filtered: malformed links are read
 * and rejected separately by the detail handler. */
export async function assertReservationDetailNumbers(tx: Prisma.TransactionClient, hotelId: string, id: string) {
  const rows = await tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "Reservation" r WHERE r.id=${id} AND r."hotelId"=${hotelId} AND r.discount::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "ReservationRoom" rr JOIN "Reservation" r ON r.id=rr."reservationId" WHERE r.id=${id} AND r."hotelId"=${hotelId} AND rr.rate::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "ReservationPriceSnapshot" p JOIN "Reservation" r ON r.id=p."reservationId" WHERE r.id=${id} AND r."hotelId"=${hotelId} AND (
        p."nightlyRate"::text IN ('NaN','Infinity','-Infinity') OR p."roomTotal"::text IN ('NaN','Infinity','-Infinity') OR p."mealsTotal"::text IN ('NaN','Infinity','-Infinity') OR p."extrasTotal"::text IN ('NaN','Infinity','-Infinity') OR p."adjustmentsTotal"::text IN ('NaN','Infinity','-Infinity') OR p."discountTotal"::text IN ('NaN','Infinity','-Infinity') OR p."taxTotal"::text IN ('NaN','Infinity','-Infinity') OR p."grandTotal"::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "ReservationPriceChange" p JOIN "Reservation" r ON r.id=p."reservationId" WHERE r.id=${id} AND r."hotelId"=${hotelId} AND (p."previousTotal"::text IN ('NaN','Infinity','-Infinity') OR p."newTotal"::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "ReservationExtension" e JOIN "Reservation" r ON r.id=e."reservationId" WHERE r.id=${id} AND r."hotelId"=${hotelId} AND (e."nightlyRate"::text IN ('NaN','Infinity','-Infinity') OR e."additionalCharge"::text IN ('NaN','Infinity','-Infinity'))
    ) AS invalid
  `;
  if (rows.length !== 1 || rows[0].invalid !== false) throw new InvalidFinancialNumericError("Reservation detail contains non-finite values.");
  await assertFolioFinancialNumbers(tx, hotelId, { reservationId: id });
}
