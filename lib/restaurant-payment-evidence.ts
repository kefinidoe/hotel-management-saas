import type { Prisma } from "@prisma/client";

/** Scoped consistency evidence for an existing pay-now transaction, not an
 * immutable receipt or proof of external payment. Read in the same snapshot as
 * the payment. Later non-restaurant adjustments and reversals are not summed. */
export async function assertRestaurantPaymentEvidence(tx: Prisma.TransactionClient, hotelId: string, paymentId: string) {
  const rows = await tx.$queryRaw<Array<{ valid: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "Payment" p
      JOIN "Folio" f ON f.id=p."folioId" AND f."hotelId"=${hotelId}
      JOIN "Guest" g ON g.id=f."guestId" AND g."hotelId"=${hotelId}
      JOIN "PaymentMethod" m ON m.id=p."paymentMethodId" AND m."hotelId"=${hotelId}
      WHERE p.id=${paymentId} AND p."hotelId"=${hotelId} AND p."reversalOfId" IS NULL
        AND f."isClosed" AND f."reservationId" IS NULL
        AND p.amount::text NOT IN ('NaN','Infinity','-Infinity') AND p.amount>=0
        AND EXISTS (SELECT 1 FROM "FolioItem" i WHERE i."folioId"=f.id AND i.type::text='RESTAURANT')
        AND NOT EXISTS (
          SELECT 1 FROM "FolioItem" i WHERE i."folioId"=f.id AND i.type::text='RESTAURANT' AND
          (i.total::text IN ('NaN','Infinity','-Infinity') OR i."unitPrice"::text IN ('NaN','Infinity','-Infinity') OR i."taxRate"::text IN ('NaN','Infinity','-Infinity') OR i.quantity<=0 OR i."unitPrice"<0 OR i."taxRate"<>0 OR i.total<>i."unitPrice"*i.quantity)
        )
        AND p.amount=(SELECT SUM(i.total) FROM "FolioItem" i WHERE i."folioId"=f.id AND i.type::text='RESTAURANT')
    ) AS valid
  `;
  if (rows.length !== 1 || rows[0].valid !== true) throw new Error("Restaurant payment evidence is inconsistent.");
}
