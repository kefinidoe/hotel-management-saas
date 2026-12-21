import { describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { subscriptionSchedulerTick } from "@/lib/subscription-email/scheduler";
import type { SqlClient } from "@/proposals/subscription-automation/outbox-operations";

describe("integrated scheduler against the migration", () => {
  it("queues without sending when disabled, then handles restart, renewal and stale claims", async () => {
    const pg = new PGlite();
    try {
      await pg.exec(`CREATE TABLE "Hotel" ("id" text primary key,"name" text not null,"status" text not null);
        CREATE TABLE "Subscription" ("id" text primary key,"hotelId" text not null,"status" text not null,"trialEndsAt" timestamp,"currentPeriodEndsAt" timestamp);
        CREATE TABLE "User" ("id" text primary key,"email" text not null,"isActive" boolean not null);
        CREATE TABLE "HotelMembership" ("id" text primary key,"hotelId" text,"userId" text,"role" text,"status" text);
        CREATE TABLE "SubscriptionInvoice" ("id" text primary key,"hotelId" text,"subscriptionId" text,"status" text,"paidAt" timestamp);
        INSERT INTO "Hotel" VALUES ('h','Fictional Hotel','ACTIVE');
        INSERT INTO "Subscription" VALUES ('s','h','TRIALING','2027-01-31 12:00:00',null);
        INSERT INTO "User" VALUES ('u','owner@example.invalid',true);
        INSERT INTO "HotelMembership" VALUES ('m','h','u','HOTEL_OWNER','ACTIVE');`);
      await pg.exec(readFileSync("prisma/migrations/20261130120000_subscription_notification_outbox/migration.sql", "utf8"));
      const db = pg as unknown as SqlClient;
      const send = vi.fn().mockResolvedValue({ status: "accepted", providerId: "mock-provider" });
      const due = new Date("2027-01-24T12:00:00Z");
      const disabled = await subscriptionSchedulerTick(db, { now: due, deliveryEnabled: false, send });
      expect(disabled.queued).toBe(5); expect(disabled.results).toEqual([]); expect(send).not.toHaveBeenCalled();
      const started = await subscriptionSchedulerTick(db, { now: due, deliveryEnabled: true, adminEmail: "admin@example.invalid", send });
      expect(started.queued).toBe(0); expect(started.results).toEqual(["accepted"]); expect(send).toHaveBeenCalledTimes(1);
      const again = await subscriptionSchedulerTick(db, { now: due, deliveryEnabled: true, adminEmail: "admin@example.invalid", send });
      expect(again.results).toEqual([]); expect(send).toHaveBeenCalledTimes(1);
      await pg.exec(`UPDATE "Subscription" SET "status"='ACTIVE', "currentPeriodEndsAt"='2027-03-01' WHERE id='s';`);
      const renewed = await subscriptionSchedulerTick(db, { now: new Date("2027-01-31T12:00:00Z"), deliveryEnabled: true, adminEmail: "admin@example.invalid", send });
      expect(renewed.results.filter(x => x === "cancelled")).toHaveLength(4); expect(send).toHaveBeenCalledTimes(1);
      await pg.exec(`UPDATE "SubscriptionNotificationOutbox" SET "state"='CLAIMED',"claimToken"='crash',"claimedAt"='2027-01-01' WHERE "eventType"='PAID_EXPIRED' AND "recipientKind"='ADMIN'`);
      const recover = await subscriptionSchedulerTick(db, { now: new Date("2027-02-01"), deliveryEnabled: true, adminEmail: "admin@example.invalid", send });
      expect(recover.quarantined).toBe(1);
      const rows = await pg.query<{state:string}>(`SELECT "state" FROM "SubscriptionNotificationOutbox" WHERE "eventType"='PAID_EXPIRED' AND "recipientKind"='ADMIN'`);
      expect(rows.rows[0].state).toBe("UNKNOWN");
      // Paid confirmation uses an actual matching PAID invoice, and is not resent on restart.
      await pg.exec(`INSERT INTO "SubscriptionInvoice" VALUES ('i','h','s','PAID','2027-02-01');
        INSERT INTO "SubscriptionNotificationOutbox" ("id","hotelId","subscriptionId","eventKey","eventType","recipientKind","periodEnd","scheduledAt") VALUES ('payment','h','s','PAYMENT_CONFIRMED/i','PAYMENT_CONFIRMED','OWNER','2027-03-01','2027-02-01');`);
      const payment = await subscriptionSchedulerTick(db, { now: new Date("2027-02-01T01:00:00Z"), deliveryEnabled: true, adminEmail: "admin@example.invalid", send });
      expect(payment.results).toEqual(["accepted"]);
      expect(send.mock.calls.at(-1)?.[0].subject).toBe("Imarisha Lodge System payment recorded");
      const afterPayment = await subscriptionSchedulerTick(db, { now: new Date("2027-02-01T01:00:00Z"), deliveryEnabled: true, adminEmail: "admin@example.invalid", send });
      expect(afterPayment.results).toEqual([]);
      // Missing or ambiguous owner is quarantined instead of misdirected or lost.
      await pg.exec(`UPDATE "User" SET "isActive"=false WHERE "id"='u';`);
      const missingOwner = await subscriptionSchedulerTick(db, { now: new Date("2027-02-22T00:00:00Z"), deliveryEnabled: true, adminEmail: "admin@example.invalid", send });
      expect(missingOwner.results).toEqual(["unknown"]);
    } finally { await pg.close(); }
  }, 20_000);
});
