import { queueSnapshot } from "./worker";
import type { SqlClient } from "./outbox-operations";

/** Re-read authoritative rows every tick. A keyset cursor bounds memory and a
 * fresh scan on the next tick catches rows inserted behind the cursor. No
 * delivery happens here. This is not enabled on a shared database. */
export async function scanSubscriptions(db: SqlClient, options: { batchSize?: number; maxRows?: number; after?: string } = {}) {
  const batchSize = options.batchSize ?? 100;
  const maxRows = options.maxRows ?? 10_000;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000 || !Number.isInteger(maxRows) || maxRows < batchSize || maxRows > 1_000_000) throw new Error("Invalid subscription scan limits");
  let cursor = options.after ?? "";
  let scanned = 0;
  let queued = 0;
  while (scanned < maxRows) {
    const page = await db.query<{ subscriptionId: string; hotelId: string; status: string; periodEnd: Date }>(`
      SELECT s."id" AS "subscriptionId", s."hotelId", s."status"::text AS "status",
        CASE WHEN s."status"::text = 'TRIALING' THEN s."trialEndsAt" ELSE s."currentPeriodEndsAt" END AS "periodEnd"
      FROM "Subscription" s JOIN "Hotel" h ON h."id" = s."hotelId"
      WHERE s."id" > $1 AND h."status"::text IN ('ACTIVE', 'TRIALING')
        AND ((s."status"::text = 'TRIALING' AND s."trialEndsAt" IS NOT NULL)
          OR (s."status"::text IN ('ACTIVE', 'PAST_DUE') AND s."currentPeriodEndsAt" IS NOT NULL))
      ORDER BY s."id" LIMIT $2`, [cursor, Math.min(batchSize, maxRows - scanned)]);
    if (!page.rows.length) return { scanned, queued, nextCursor: null };
    for (const row of page.rows) {
      if (row.subscriptionId <= cursor) throw new Error("Subscription scan ordering invalid");
      queued += await queueSnapshot(db, row);
      cursor = row.subscriptionId;
      scanned++;
    }
    if (page.rows.length < batchSize && scanned < maxRows) return { scanned, queued, nextCursor: null };
  }
  return { scanned, queued, nextCursor: cursor };
}
