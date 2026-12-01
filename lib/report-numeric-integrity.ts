import type { Prisma } from "@prisma/client";

/** Check SQL values before Prisma can coerce numeric NaN to zero. This is
 * scoped to the report's selected inputs and shares its repeatable snapshot. */
export class InvalidReportNumericError extends Error {}
export async function assertReportNumbers(tx: Prisma.TransactionClient, hotelId: string, start: Date, end: Date) {
  const rows = await tx.$queryRaw<Array<{ invalid: boolean }>>`
    WITH stays AS (
      SELECT r.id FROM "Reservation" r JOIN "Guest" g ON g.id=r."guestId" AND g."hotelId"=${hotelId}
      WHERE r."hotelId"=${hotelId} AND r."checkInDate"<${end} AND r."checkOutDate">${start}
    ), selected_stock AS (
      SELECT i.id FROM "InventoryItem" i WHERE i."hotelId"=${hotelId} AND
        (i."isActive" OR EXISTS (SELECT 1 FROM "StockMovement" s WHERE s."inventoryItemId"=i.id AND s."hotelId"=${hotelId} AND s."createdAt">=${start} AND s."createdAt"<${end}))
    )
    SELECT EXISTS (
      SELECT 1 FROM "FolioItem" i JOIN "Folio" f ON f.id=i."folioId" WHERE f."hotelId"=${hotelId}
        AND ((i."createdAt">=${start} AND i."createdAt"<${end}) OR f."reservationId" IN (SELECT id FROM stays))
        AND (i.total::text IN ('NaN','Infinity','-Infinity') OR i."unitPrice"::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "Payment" p WHERE p."hotelId"=${hotelId} AND p.status::text='COMPLETED'
        AND ((p."createdAt">=${start} AND p."createdAt"<${end}) OR EXISTS (SELECT 1 FROM "Folio" f WHERE f.id=p."folioId" AND f."hotelId"=${hotelId} AND f."reservationId" IN (SELECT id FROM stays)))
        AND p.amount::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "Payment" p LEFT JOIN "Folio" f ON f.id=p."folioId" LEFT JOIN "PaymentMethod" m ON m.id=p."paymentMethodId"
        WHERE p.status::text='COMPLETED' AND ((p."hotelId"=${hotelId} AND p."createdAt">=${start} AND p."createdAt"<${end}) OR (f."hotelId"=${hotelId} AND f."reservationId" IN (SELECT id FROM stays)))
        AND (p."hotelId" IS DISTINCT FROM ${hotelId} OR f.id IS NULL OR f."hotelId" IS DISTINCT FROM ${hotelId} OR m.id IS NULL OR m."hotelId" IS DISTINCT FROM ${hotelId})
      UNION ALL SELECT 1 FROM "Folio" f WHERE f."reservationId" IN (SELECT id FROM stays) AND f."hotelId" IS DISTINCT FROM ${hotelId}
      -- Do not silently omit a selected stay or room because its tenant links
      -- are malformed. The report otherwise understates booking obligations.
      UNION ALL SELECT 1 FROM "Reservation" r LEFT JOIN "Guest" g ON g.id=r."guestId"
        WHERE r."hotelId"=${hotelId} AND r."checkInDate"<${end} AND r."checkOutDate">${start}
          AND (g.id IS NULL OR g."hotelId" IS DISTINCT FROM ${hotelId})
      UNION ALL SELECT 1 FROM "ReservationRoom" rr LEFT JOIN "Room" room ON room.id=rr."roomId" LEFT JOIN "RoomType" rt ON rt.id=room."roomTypeId"
        WHERE rr."reservationId" IN (SELECT id FROM stays)
          AND (rr."hotelId" IS DISTINCT FROM ${hotelId} OR room.id IS NULL OR room."hotelId" IS DISTINCT FROM ${hotelId} OR rt.id IS NULL OR rt."hotelId" IS DISTINCT FROM ${hotelId})
      -- An in-period posting contributes to billed totals even when its guest
      -- or reservation would be filtered from the restaurant detail section.
      UNION ALL SELECT 1 FROM "Folio" f LEFT JOIN "Guest" g ON g.id=f."guestId" LEFT JOIN "Reservation" r ON r.id=f."reservationId"
        WHERE f."hotelId"=${hotelId} AND (f."reservationId" IN (SELECT id FROM stays) OR EXISTS (SELECT 1 FROM "FolioItem" i WHERE i."folioId"=f.id AND i."createdAt">=${start} AND i."createdAt"<${end}) OR EXISTS (SELECT 1 FROM "Payment" p WHERE p."folioId"=f.id AND p."hotelId"=${hotelId} AND p.status::text='COMPLETED' AND p."createdAt">=${start} AND p."createdAt"<${end}))
          AND (g.id IS NULL OR g."hotelId" IS DISTINCT FROM ${hotelId} OR (f."reservationId" IS NOT NULL AND (r.id IS NULL OR r."hotelId" IS DISTINCT FROM ${hotelId})))
      UNION ALL SELECT 1 FROM "StockMovement" s JOIN "InventoryItem" i ON i.id=s."inventoryItemId"
        WHERE i."hotelId"=${hotelId} AND s."createdAt">=${start} AND s."createdAt"<${end} AND s.type::text IN ('MEAL_SALE','WASTAGE','ADJUSTMENT') AND s."hotelId" IS DISTINCT FROM ${hotelId}
      UNION ALL SELECT 1 FROM "Expense" e WHERE e."hotelId"=${hotelId} AND e.status::text='APPROVED' AND e."createdAt">=${start} AND e."createdAt"<${end} AND e.amount::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "Reservation" r WHERE r.id IN (SELECT id FROM stays) AND r.discount::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "ReservationRoom" rr JOIN "Room" room ON room.id=rr."roomId" AND room."hotelId"=${hotelId} JOIN "RoomType" rt ON rt.id=room."roomTypeId" AND rt."hotelId"=${hotelId}
        WHERE rr."hotelId"=${hotelId} AND rr."reservationId" IN (SELECT id FROM stays) AND rr.rate::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "InventoryItem" i WHERE i.id IN (SELECT id FROM selected_stock) AND (i."currentStock"::text IN ('NaN','Infinity','-Infinity') OR i."reorderLevel"::text IN ('NaN','Infinity','-Infinity') OR i."costPerUnit"::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "StockMovement" s WHERE s."inventoryItemId" IN (SELECT id FROM selected_stock) AND s."hotelId"=${hotelId} AND s."createdAt">=${start} AND s."createdAt"<${end} AND s.type::text IN ('MEAL_SALE','WASTAGE','ADJUSTMENT') AND s.quantity::text IN ('NaN','Infinity','-Infinity')
    ) AS invalid
  `;
  if (rows.length !== 1 || rows[0].invalid !== false) throw new InvalidReportNumericError("Report inputs contain inconsistent financial links or non-finite values.");
}
