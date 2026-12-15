import { describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { queueSnapshot, runOne } from "@/proposals/subscription-automation/worker";
import type { SqlClient } from "@/proposals/subscription-automation/outbox-operations";

describe("review-only reminder worker", () => {
  it("queues idempotently, suppresses stale state, and quarantines a lost provider reply", async () => {
    const db = new PGlite();
    try {
      await db.exec(`CREATE TABLE "Subscription" ("id" text PRIMARY KEY, "hotelId" text NOT NULL); INSERT INTO "Subscription" VALUES ('sub','hotel');`);
      await db.exec(readFileSync("proposals/subscription-automation/outbox.candidate.sql", "utf8"));
      const client = db as unknown as SqlClient;
      const snapshot = { hotelId: "hotel", subscriptionId: "sub", status: "TRIALING", periodEnd: new Date("2027-01-31T12:00:00Z") };
      expect(await queueSnapshot(client, snapshot)).toBe(5);
      expect(await queueSnapshot(client, snapshot)).toBe(0);
      const send = vi.fn();
      expect(await runOne(client, new Date("2027-01-24T12:00:00Z"), async () => null, send)).toBe("cancelled");
      expect(send).not.toHaveBeenCalled();
      const resolve = async () => ({ recipient: "example@example.invalid", subject: "Reminder", text: "Sample" });
      expect(await runOne(client, new Date("2027-01-28T12:00:00Z"), resolve, async () => { throw new Error("lost response"); })).toBe("unknown");
      expect(await runOne(client, new Date("2027-01-28T12:00:00Z"), resolve, send)).toBe("idle");
      expect(await runOne(client, new Date("2027-01-30T12:00:00Z"), resolve, async () => ({ status: "accepted", providerId: "sample" }))).toBe("accepted");
    } finally { await db.close(); }
  }, 20_000);
});
