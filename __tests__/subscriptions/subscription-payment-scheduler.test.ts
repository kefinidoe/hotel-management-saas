import { describe, it, expect, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { queueVerifiedPaymentConfirmation } from "@/proposals/subscription-automation/payment-events";
import { testSchedulerTick } from "@/proposals/subscription-automation/test-scheduler";
import { sendSubscriptionEmail } from "@/lib/subscription-email/resend";
import type { SqlClient } from "@/proposals/subscription-automation/outbox-operations";

describe("offline payment confirmation delivery", () => {
  it("only sends for the matching paid invoice and never twice", async () => {
    const db = new PGlite();
    try {
      await db.exec(`CREATE TABLE "Subscription" ("id" text PRIMARY KEY, "hotelId" text NOT NULL); INSERT INTO "Subscription" VALUES ('sub','hotel');`);
      await db.exec(readFileSync("proposals/subscription-automation/outbox.candidate.sql", "utf8"));
      const client = db as unknown as SqlClient;
      const now = new Date("2027-01-01T00:00:00Z");
      const end = new Date("2027-02-01T00:00:00Z");
      await queueVerifiedPaymentConfirmation(client, { hotelId: "hotel", subscriptionId: "sub", invoiceId: "invoice", periodEnd: end, verifiedAt: now });
      const state = { hotelId: "hotel", subscriptionId: "sub", hotelName: "Example Hotel", hotelStatus: "ACTIVE", subscriptionStatus: "ACTIVE", trialEndsAt: null, currentPeriodEndsAt: end };
      const invoice = { id: "invoice", hotelId: "hotel", subscriptionId: "sub", status: "PAID", paidAt: now };
      const readCurrent = async () => ({ state, invoice, recipient: "owner@example.invalid" });
      const provider = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "fictional" }), { status: 200 }));
      const deliver = (message: Parameters<typeof sendSubscriptionEmail>[0]) => sendSubscriptionEmail(message, { enabled: true, apiKey: "fictional", from: "Example <test@example.invalid>" }, provider);
      const first = await testSchedulerTick({ db: client, snapshots: [], now, readCurrent, deliver });
      expect(first.results).toEqual(["accepted"]);
      const second = await testSchedulerTick({ db: client, snapshots: [], now, readCurrent, deliver });
      expect(second.results).toEqual([]);
      expect(provider).toHaveBeenCalledTimes(1);
      expect(JSON.parse(provider.mock.calls[0][1].body).subject).toBe("Imarisha Lodge System payment recorded");
    } finally { await db.close(); }
  }, 20_000);
});
