import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { scanSubscriptions } from "@/proposals/subscription-automation/scan-subscriptions";
import type { SqlClient } from "@/proposals/subscription-automation/outbox-operations";

describe("authoritative subscription scan", () => {
  it("paginates eligible subscriptions and is idempotent across restarts", async () => {
    const db = new PGlite();
    try {
      await db.exec(`CREATE TABLE "Hotel" (id text primary key, status text not null);
        CREATE TABLE "Subscription" (id text primary key, "hotelId" text not null, status text not null, "trialEndsAt" timestamp, "currentPeriodEndsAt" timestamp);
        INSERT INTO "Hotel" VALUES ('h1','ACTIVE'),('h2','ACTIVE'),('h3','CANCELLED');
        INSERT INTO "Subscription" VALUES ('a','h1','TRIALING','2027-01-30',null),('b','h2','ACTIVE',null,'2027-02-01'),('c','h3','ACTIVE',null,'2027-02-01');`);
      await db.exec(readFileSync("proposals/subscription-automation/outbox.candidate.sql", "utf8"));
      const client = db as unknown as SqlClient;
      expect(await scanSubscriptions(client, { batchSize: 1, maxRows: 10 })).toEqual({ scanned: 2, queued: 10, nextCursor: null });
      expect(await scanSubscriptions(client, { batchSize: 1, maxRows: 10 })).toEqual({ scanned: 2, queued: 0, nextCursor: null });
      expect(await scanSubscriptions(client, { batchSize: 1, maxRows: 1 })).toEqual({ scanned: 1, queued: 0, nextCursor: "a" });
      expect(await scanSubscriptions(client, { batchSize: 1, maxRows: 1, after: "a" })).toEqual({ scanned: 1, queued: 0, nextCursor: "b" });
      expect(await scanSubscriptions(client, { batchSize: 1, maxRows: 1, after: "b" })).toEqual({ scanned: 0, queued: 0, nextCursor: null });
      await expect(scanSubscriptions(client, { batchSize: 0 })).rejects.toThrow();
    } finally { await db.close(); }
  }, 20_000);
});
