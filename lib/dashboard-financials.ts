import type { PrismaClient } from "@prisma/client";

/** One SQL statement gives the three financial KPIs a single database snapshot.
 * Never let PostgreSQL/Prisma NaN coercion become a valid-looking zero. */
export async function getDashboardFinancials(db: PrismaClient, hotelId: string, start: Date, end: Date) {
  const rows = await db.$queryRaw<Array<{ invalid: boolean; revenue: string; debt: string; credit: string }>>`
    WITH selected_folios AS (SELECT f.id, f."reservationId" FROM "Folio" f WHERE f."hotelId"=${hotelId}),
    checks AS (SELECT EXISTS (
      SELECT 1 FROM "FolioItem" i JOIN selected_folios f ON f.id=i."folioId" WHERE i.total::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "Payment" p LEFT JOIN "Folio" f ON f.id=p."folioId" LEFT JOIN "PaymentMethod" m ON m.id=p."paymentMethodId"
        WHERE (f."hotelId"=${hotelId} OR (p."hotelId"=${hotelId} AND p.status::text='COMPLETED' AND p."createdAt">=${start} AND p."createdAt"<${end}))
          AND (p.amount::text IN ('NaN','Infinity','-Infinity') OR p."hotelId" IS DISTINCT FROM ${hotelId} OR f.id IS NULL OR f."hotelId" IS DISTINCT FROM ${hotelId} OR m.id IS NULL OR m."hotelId" IS DISTINCT FROM ${hotelId})
      UNION ALL SELECT 1 FROM selected_folios f LEFT JOIN "Reservation" r ON r.id=f."reservationId" WHERE f."reservationId" IS NOT NULL AND (r.id IS NULL OR r."hotelId" IS DISTINCT FROM ${hotelId})
    ) AS invalid),
    balances AS (
      SELECT COALESCE(SUM(GREATEST(charges.total - paid.total,0)),0)::text AS debt,
             COALESCE(SUM(GREATEST(paid.total - charges.total,0)),0)::text AS credit
      FROM selected_folios f
      CROSS JOIN LATERAL (SELECT COALESCE(SUM(i.total),0) AS total FROM "FolioItem" i WHERE i."folioId"=f.id) charges
      CROSS JOIN LATERAL (SELECT COALESCE(SUM(p.amount),0) AS total FROM "Payment" p WHERE p."folioId"=f.id AND p."hotelId"=${hotelId} AND p.status::text='COMPLETED') paid
    ), daily AS (
      SELECT COALESCE(SUM(p.amount),0)::text AS revenue FROM "Payment" p
      WHERE p."hotelId"=${hotelId} AND p.status::text='COMPLETED' AND p."createdAt">=${start} AND p."createdAt"<${end}
    ) SELECT checks.invalid, daily.revenue, balances.debt, balances.credit FROM checks, daily, balances
  `;
  if (rows.length !== 1 || rows[0].invalid !== false) return null;
  const value = rows[0];
  if (![value.revenue, value.debt, value.credit].every(v => typeof v === "string" && Number.isFinite(Number(v)))) return null;
  return value;
}
