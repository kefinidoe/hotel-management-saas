import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { queueVerifiedPaymentConfirmation } from "@/proposals/subscription-automation/payment-events";
import type { SqlClient } from "@/proposals/subscription-automation/outbox-operations";

describe("review-only verified payment notification", () => {
  it("deduplicates the invoice event and rolls back with its transaction", async () => {
    const db = new PGlite();
    try {
      await db.exec(`CREATE TABLE "Subscription" ("id" text PRIMARY KEY, "hotelId" text NOT NULL); INSERT INTO "Subscription" VALUES ('sub','hotel');`);
      await db.exec(readFileSync("proposals/subscription-automation/outbox.candidate.sql", "utf8"));
      const client = db as unknown as SqlClient;
      const input = { hotelId: "hotel", subscriptionId: "sub", invoiceId: "invoice", periodEnd: new Date("2027-02-01T00:00:00Z"), verifiedAt: new Date("2027-01-01T00:00:00Z") };
      await db.exec("BEGIN");
      expect(await queueVerifiedPaymentConfirmation(client, input)).toBe(true);
      await db.exec("ROLLBACK");
      expect((await db.query(`SELECT id FROM "SubscriptionNotificationOutbox"`)).rows).toHaveLength(0);
      expect(await queueVerifiedPaymentConfirmation(client, input)).toBe(true);
      expect(await queueVerifiedPaymentConfirmation(client, input)).toBe(false);
      await expect(queueVerifiedPaymentConfirmation(client, { ...input, hotelId: "other" })).rejects.toThrow("Conflicting");
      await expect(queueVerifiedPaymentConfirmation(client, { ...input, hotelId: "other", invoiceId: "different" })).rejects.toThrow();
      await expect(queueVerifiedPaymentConfirmation(client, { ...input, periodEnd: new Date("2027-03-01T00:00:00Z") })).rejects.toThrow("Conflicting");
    } finally { await db.close(); }
  }, 20_000);
});
