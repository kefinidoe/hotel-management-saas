import { describe, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

describe("review-only subscription outbox candidate", () => {
  it("enforces tenant binding, event uniqueness and claim state on an in-memory fixture", async () => {
    const db = new PGlite();
    try {
      await db.exec('CREATE TABLE "Subscription" ("id" text PRIMARY KEY, "hotelId" text NOT NULL); INSERT INTO "Subscription" VALUES (\'sub-a\',\'hotel-a\'),(\'sub-b\',\'hotel-b\');');
      await db.exec(readFileSync("proposals/subscription-automation/outbox.candidate.sql", "utf8"));
      const insert = `INSERT INTO "SubscriptionNotificationOutbox" ("id","hotelId","subscriptionId","eventKey","eventType","recipientKind","periodEnd","scheduledAt") VALUES ($1,$2,$3,$4,$5,$6,'2027-01-31','2027-01-24')`;
      await db.query(insert, ["id-1", "hotel-a", "sub-a", "trial-7", "TRIAL_REMINDER", "OWNER"]);
      await expect(db.query(insert, ["id-2", "hotel-b", "sub-a", "trial-3", "TRIAL_REMINDER", "OWNER"])).rejects.toThrow();
      await expect(db.query(insert, ["id-3", "hotel-a", "sub-a", "trial-7", "TRIAL_REMINDER", "OWNER"])).rejects.toThrow();
      await expect(db.exec(`UPDATE "SubscriptionNotificationOutbox" SET "state"='CLAIMED' WHERE "id"='id-1'`)).rejects.toThrow();
      await db.exec(`UPDATE "SubscriptionNotificationOutbox" SET "state"='CLAIMED',"claimToken"='token',"claimedAt"=now() WHERE "id"='id-1'`);
      await expect(db.exec(`UPDATE "SubscriptionNotificationOutbox" SET "state"='ACCEPTED',"claimToken"=NULL,"claimedAt"=NULL WHERE "id"='id-1'`)).rejects.toThrow();
      await db.exec(`UPDATE "SubscriptionNotificationOutbox" SET "state"='UNKNOWN',"claimToken"=NULL,"claimedAt"=NULL WHERE "id"='id-1'`);
      const result = await db.query<{state: string}>(`SELECT "state" FROM "SubscriptionNotificationOutbox" WHERE "id"='id-1'`);
      expect(result.rows[0].state).toBe("UNKNOWN");
    } finally { await db.close(); }
  }, 20_000);
});
