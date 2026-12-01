import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const migration = readFileSync("prisma/migrations/20261120120000_financial_numeric_guards/migration.sql", "utf8");
let db: PGlite;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE TABLE "FolioItem" ("unitPrice" numeric(10,2), "taxRate" numeric(5,2), total numeric(10,2));
    CREATE TABLE "Payment" (amount numeric(10,2));
    CREATE TABLE "Order" (total numeric(10,2));
    CREATE TABLE "OrderItem" ("unitPrice" numeric(10,2), total numeric(10,2));
    CREATE TABLE "Expense" (amount numeric(10,2));
    CREATE TABLE "Reservation" (discount numeric(10,2));
    CREATE TABLE "FolioAdjustment" (id text);
    CREATE FUNCTION "reject_folio_adjustment_mutation"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'append-only' USING ERRCODE='23514'; END $$;
    INSERT INTO "FolioItem" VALUES (5, 0, 5); INSERT INTO "Payment" VALUES (5);
    INSERT INTO "Order" VALUES (5); INSERT INTO "OrderItem" VALUES (5, 5);
    INSERT INTO "Expense" VALUES (5); INSERT INTO "Reservation" VALUES (NULL);
    INSERT INTO "FolioAdjustment" VALUES ('existing');
  `);
});
afterEach(async () => { await db.close(); });

describe("database financial numeric safeguards", () => {
  it("rejects NaN for each protected field and preserves valid negative corrections and nullable discounts", async () => {
    await db.exec(migration);
    for (const [table, column] of [["FolioItem", "unitPrice"], ["FolioItem", "taxRate"], ["FolioItem", "total"], ["Payment", "amount"], ["Order", "total"], ["OrderItem", "unitPrice"], ["OrderItem", "total"], ["Expense", "amount"], ["Reservation", "discount"]]) {
      await expect(db.exec(`UPDATE "${table}" SET "${column}"='NaN'`)).rejects.toMatchObject({ code: "23514" });
    }
    await db.exec(`UPDATE "FolioItem" SET total=-10; UPDATE "Payment" SET amount=-10; UPDATE "Reservation" SET discount=NULL`);
    await expect(db.exec('TRUNCATE "FolioAdjustment"')).rejects.toMatchObject({ code: "23514" });
    expect((await db.query<{ count: number }>('SELECT count(*)::int AS count FROM "FolioAdjustment"')).rows[0].count).toBe(1);
  });
  it("rolls back the migration without rewriting invalid historical data", async () => {
    await db.exec(`UPDATE "Payment" SET amount='NaN'`);
    await db.exec("BEGIN");
    await expect(db.exec(migration)).rejects.toMatchObject({ code: "23514" });
    await db.exec("ROLLBACK");
    const result = await db.query<{ amount: string; n: number }>(`SELECT (SELECT amount::text FROM "Payment") AS amount, (SELECT count(*)::int FROM pg_constraint WHERE conname='FolioItem_finite_financial_values_check') AS n`);
    expect(result.rows[0]).toEqual({ amount: "NaN", n: 0 });
  });
});
