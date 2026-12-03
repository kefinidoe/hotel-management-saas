/** Review-only database operations. Not connected to the application or email.
 * The adapter must bind parameters and run on the approved candidate schema.
 */
export interface SqlClient {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}
export interface ClaimedEvent {
  id: string;
  hotelId: string;
  subscriptionId: string;
  eventKey: string;
  eventType: string;
  recipientKind: string;
  periodEnd: Date;
  claimToken: string;
}

/** Atomically reserve one due event; callers must independently revalidate the
 * subscription and recipient before attempting delivery. SKIP LOCKED avoids
 * two concurrent workers claiming the same row. */
export async function claimDueEvent(db: SqlClient, token: string, now: Date): Promise<ClaimedEvent | null> {
  if (!token.trim() || !Number.isFinite(now.getTime())) throw new Error("Invalid claim arguments");
  const result = await db.query<ClaimedEvent>(`
    UPDATE "SubscriptionNotificationOutbox" SET "state" = 'CLAIMED', "claimToken" = $1,
      "claimedAt" = $2, "updatedAt" = $2
    WHERE "id" = (
      SELECT "id" FROM "SubscriptionNotificationOutbox"
      WHERE "state" = 'PENDING' AND "scheduledAt" <= $2
      ORDER BY "scheduledAt", "id" FOR UPDATE SKIP LOCKED LIMIT 1
    )
    RETURNING "id", "hotelId", "subscriptionId", "eventKey", "eventType", "recipientKind", "periodEnd", "claimToken"
  `, [token, now]);
  return result.rows[0] ?? null;
}

/** Record only a confirmed provider acceptance, a no-send cancellation or an
 * uncertain outcome. Never retry UNKNOWN automatically. */
export async function finishClaim(db: SqlClient, id: string, token: string, outcome: "ACCEPTED" | "UNKNOWN" | "CANCELLED", providerId?: string): Promise<boolean> {
  if (!id.trim() || !token.trim() || !["ACCEPTED", "UNKNOWN", "CANCELLED"].includes(outcome)) throw new Error("Invalid completion arguments");
  if (outcome === "ACCEPTED" && !providerId?.trim()) throw new Error("Provider acceptance ID required");
  const result = await db.query<{id: string}>(`
    UPDATE "SubscriptionNotificationOutbox"
    SET "state" = $3, "providerId" = $4, "claimToken" = NULL, "claimedAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $1 AND "state" = 'CLAIMED' AND "claimToken" = $2
    RETURNING "id"
  `, [id, token, outcome, outcome === "ACCEPTED" ? providerId : null]);
  return result.rows.length === 1;
}

/** A crashed worker may have sent the email; quarantine rather than resend. */
export async function quarantineStaleClaims(db: SqlClient, before: Date): Promise<number> {
  if (!Number.isFinite(before.getTime())) throw new Error("Invalid stale claim cutoff");
  const result = await db.query<{id: string}>(`
    UPDATE "SubscriptionNotificationOutbox" SET "state" = 'UNKNOWN', "claimToken" = NULL,
      "claimedAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP
    WHERE "state" = 'CLAIMED' AND "claimedAt" < $1 RETURNING "id"
  `, [before]);
  return result.rows.length;
}
