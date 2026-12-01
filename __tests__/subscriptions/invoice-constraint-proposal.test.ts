import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const draft = readFileSync("proposals/financial-engine/006-subscription-invoice-integrity.DRAFT.sql", "utf8");
const migration = readFileSync("prisma/migrations/20261119120000_invoice_financial_integrity/migration.sql", "utf8");
const preflight = readFileSync("proposals/financial-engine/006-subscription-invoice-preflight.READONLY.sql", "utf8");
let db: PGlite;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE TABLE "Subscription" (id text PRIMARY KEY, "hotelId" text NOT NULL UNIQUE);
    CREATE TABLE "SubscriptionInvoice" (id text PRIMARY KEY, "hotelId" text NOT NULL,
      "subscriptionId" text NOT NULL REFERENCES "Subscription"(id),
      subtotal numeric(10,2) NOT NULL DEFAULT 0, "taxAmount" numeric(10,2) NOT NULL DEFAULT 0,
      amount numeric(10,2) NOT NULL DEFAULT 0, "amountPaid" numeric(10,2) NOT NULL DEFAULT 0,
      CHECK (subtotal >= 0 AND "taxAmount" >= 0 AND amount >= 0 AND "amountPaid" >= 0));
    INSERT INTO "Subscription" VALUES ('a','hotel-a'), ('b','hotel-b');
    INSERT INTO "SubscriptionInvoice" VALUES ('ok','hotel-a','a',10,2,12,0);
  `);
});
afterEach(async () => { await db.close(); });

describe.each([["draft", draft], ["migration", migration]])("subscription invoice database constraints: %s", (_label, sql) => {
  it("accepts valid records and rejects tenant mismatches and each NaN from direct writers", async () => {
    await db.exec(sql);
    await db.exec(`UPDATE "SubscriptionInvoice" SET amount=13 WHERE id='ok'`);
    await expect(db.exec(`UPDATE "SubscriptionInvoice" SET "subscriptionId"='b' WHERE id='ok'`)).rejects.toMatchObject({ code: "23503" });
    await expect(db.exec(`UPDATE "Subscription" SET "hotelId"='hotel-c' WHERE id='a'`)).rejects.toMatchObject({ code: "23001" });
    for (const column of ["subtotal", "taxAmount", "amount", "amountPaid"]) {
      await expect(db.exec(`UPDATE "SubscriptionInvoice" SET "${column}"='NaN' WHERE id='ok'`)).rejects.toMatchObject({ code: "23514" });
    }
  });
  it("reports corrupt legacy rows and rolls back the complete proposed change", async () => {
    await db.exec(`UPDATE "SubscriptionInvoice" SET "subscriptionId"='b', amount='NaN' WHERE id='ok'`);
    const { rows } = await db.query<Record<string, number>>(preflight);
    expect(Number(rows[0].cross_tenant_rows)).toBe(1);
    expect(Number(rows[0].amount_nan_rows)).toBe(1);
    await db.exec("BEGIN");
    await expect(db.exec(sql)).rejects.toMatchObject({ code: "23503" });
    await db.exec("ROLLBACK");
    const result = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_indexes WHERE indexname='Subscription_id_hotelId_integrity_key'`);
    expect(result.rows[0].n).toBe(0);
  });
  it("rejects legacy NaN even when tenant relationships are valid", async () => {
    await db.exec(`UPDATE "SubscriptionInvoice" SET subtotal='NaN' WHERE id='ok'`);
    await db.exec("BEGIN");
    await expect(db.exec(sql)).rejects.toMatchObject({ code: "23514" });
    await db.exec("ROLLBACK");
  });
});
