import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { claimDueEvent, finishClaim, quarantineStaleClaims, type SqlClient } from "@/proposals/subscription-automation/outbox-operations";

describe("review-only outbox worker operations", () => {
  it("claims due work once, rejects wrong tokens and quarantines uncertain crashes", async () => {
    const db = new PGlite();
    try {
      await db.exec(`CREATE TABLE "Subscription" ("id" text PRIMARY KEY, "hotelId" text NOT NULL); INSERT INTO "Subscription" VALUES ('sub-a','hotel-a');`);
      await db.exec(readFileSync("proposals/subscription-automation/outbox.candidate.sql", "utf8"));
      await db.exec(`INSERT INTO "SubscriptionNotificationOutbox" ("id","hotelId","subscriptionId","eventKey","eventType","recipientKind","periodEnd","scheduledAt") VALUES ('one','hotel-a','sub-a','trial-7','TRIAL_REMINDER','OWNER','2027-01-31','2027-01-24'), ('two','hotel-a','sub-a','trial-3','TRIAL_REMINDER','OWNER','2027-01-31','2027-01-28')`);
      const client = db as unknown as SqlClient;
      const now = new Date("2027-01-25T00:00:00Z");
      expect((await claimDueEvent(client, "token-a", now))?.id).toBe("one");
      expect(await claimDueEvent(client, "token-b", now)).toBeNull();
      expect(await finishClaim(client, "one", "wrong", "ACCEPTED", "provider-1")).toBe(false);
      expect(await quarantineStaleClaims(client, new Date("2027-01-26T00:00:00Z"))).toBe(1);
      expect(await finishClaim(client, "one", "token-a", "ACCEPTED", "provider-1")).toBe(false);
      expect(await claimDueEvent(client, "token-c", now)).toBeNull();
      expect((await claimDueEvent(client, "token-c", new Date("2027-01-29T00:00:00Z")))?.id).toBe("two");
      expect(await finishClaim(client, "two", "token-c", "ACCEPTED", "provider-2")).toBe(true);
      const rows = await db.query<{id: string; state: string}>(`SELECT "id", "state" FROM "SubscriptionNotificationOutbox" ORDER BY "id"`);
      expect(rows.rows).toEqual([{id: "one", state: "UNKNOWN"}, {id: "two", state: "ACCEPTED"}]);
    } finally { await db.close(); }
  }, 20_000);
});
