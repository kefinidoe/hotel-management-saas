import { describe, it, expect, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { testSchedulerTick } from "@/proposals/subscription-automation/test-scheduler";
import { sendSubscriptionEmail } from "@/lib/subscription-email/resend";
import type { SqlClient } from "@/proposals/subscription-automation/outbox-operations";

describe("offline subscription scheduler integration", () => {
  it("runs reminders and suppresses stale expiry events after renewal", async () => {
    const db = new PGlite();
    try {
      await db.exec(`CREATE TABLE "Subscription" ("id" text PRIMARY KEY, "hotelId" text NOT NULL); INSERT INTO "Subscription" VALUES ('sub-a','hotel-a');`);
      await db.exec(readFileSync("proposals/subscription-automation/outbox.candidate.sql", "utf8"));
      const client = db as unknown as SqlClient;
      const end = new Date("2027-01-31T12:00:00Z");
      const snapshot = { hotelId: "hotel-a", subscriptionId: "sub-a", status: "TRIALING", periodEnd: end };
      const state = { hotelId: "hotel-a", subscriptionId: "sub-a", hotelName: "Fictional Hotel", hotelStatus: "TRIALING", subscriptionStatus: "TRIALING", trialEndsAt: end, currentPeriodEndsAt: end };
      const fetcher = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ id: "simulated-provider-id" }), { status: 200 }));
      const deliver = (message: Parameters<typeof sendSubscriptionEmail>[0]) => sendSubscriptionEmail(message, { enabled: true, from: "Example <test@example.invalid>", apiKey: "dummy-key" }, fetcher);
      const readCurrent = vi.fn(async (event: { recipientKind: string }) => ({ state, recipient: event.recipientKind === "OWNER" ? "owner@example.invalid" : "admin@example.invalid" }));
      const first = await testSchedulerTick({ db: client, now: new Date("2027-01-24T12:00:00Z"), snapshots: [snapshot], readCurrent, deliver });
      expect(first).toEqual({ queued: 5, results: ["accepted"] });
      const repeat = await testSchedulerTick({ db: client, now: new Date("2027-01-24T12:00:00Z"), snapshots: [snapshot], readCurrent, deliver });
      expect(repeat).toEqual({ queued: 0, results: [] });
      expect(fetcher).toHaveBeenCalledTimes(1);
      state.subscriptionStatus = "ACTIVE";
      const renewal = await testSchedulerTick({ db: client, now: end, snapshots: [], readCurrent, deliver });
      expect(renewal.results).toEqual(["cancelled", "cancelled", "cancelled", "cancelled"]);
      expect(fetcher).toHaveBeenCalledTimes(1);
      state.subscriptionStatus = "TRIALING";
      const secondEnd = new Date("2027-02-10T12:00:00Z");
      state.trialEndsAt = secondEnd; state.currentPeriodEndsAt = secondEnd;
      const expiry = await testSchedulerTick({ db: client, now: secondEnd, snapshots: [{ ...snapshot, periodEnd: secondEnd }], readCurrent, deliver });
      expect(expiry.results.filter(result => result === "cancelled")).toHaveLength(3);
      expect(expiry.results.filter(result => result === "accepted")).toHaveLength(2);
      expect(fetcher).toHaveBeenCalledTimes(3);
      const destinations = fetcher.mock.calls.slice(1).map(call => JSON.parse(call[1].body).to[0]).sort();
      expect(destinations).toEqual(["admin@example.invalid", "owner@example.invalid"]);
    } finally { await db.close(); }
  }, 20_000);
});
