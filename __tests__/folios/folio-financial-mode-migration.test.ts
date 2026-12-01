import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
const migration = readFileSync("prisma/migrations/20261122120000_folio_correction_reversal_exclusion/migration.sql", "utf8");
let db: PGlite;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`CREATE TABLE "Folio" (id text PRIMARY KEY, "hotelId" text NOT NULL, UNIQUE(id,"hotelId"));
    CREATE TABLE "Payment" (id text PRIMARY KEY,"hotelId" text,"folioId" text,"reversalOfId" text);
    CREATE TABLE "FolioAdjustment" (id text PRIMARY KEY,"hotelId" text,"folioId" text);
    INSERT INTO "Folio" VALUES ('f1','h1'),('f2','h1'),('f3','h1');`);
});
afterEach(async () => { await db.close(); });
describe("folio financial mode migration", () => {
  it("backfills existing modes, refuses mixing in both directions and protects mode history", async () => {
    await db.exec(`INSERT INTO "Payment" VALUES ('legacy','h1','f1','p'); INSERT INTO "FolioAdjustment" VALUES ('legacy-c','h1','f2')`);
    await db.exec(migration);
    await expect(db.exec(`INSERT INTO "FolioAdjustment" VALUES ('wrong','h1','f1')`)).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec(`INSERT INTO "Payment" VALUES ('wrong','h1','f2','p')`)).rejects.toMatchObject({ code: "23514" });
    await db.exec(`INSERT INTO "FolioAdjustment" VALUES ('a','h1','f3'); INSERT INTO "FolioAdjustment" VALUES ('b','h1','f3')`);
    await expect(db.exec(`UPDATE "FolioFinancialMode" SET kind='REVERSAL' WHERE "folioId"='f3'`)).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec(`DELETE FROM "FolioFinancialMode" WHERE "folioId"='f3'`)).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec('TRUNCATE "FolioFinancialMode"')).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec('TRUNCATE "Payment"')).rejects.toMatchObject({ code: "23514" });
  });
  it("aborts on incompatible historical data without changing records", async () => {
    await db.exec(`INSERT INTO "Payment" VALUES ('legacy','h1','f1','p'); INSERT INTO "FolioAdjustment" VALUES ('legacy-c','h1','f1')`);
    await db.exec('BEGIN'); await expect(db.exec(migration)).rejects.toMatchObject({ code: "23514" }); await db.exec('ROLLBACK');
    const result = await db.query<{ n: number }>(`SELECT (SELECT count(*)::int FROM "Payment") + (SELECT count(*)::int FROM "FolioAdjustment") AS n`);
    expect(result.rows[0].n).toBe(2);
  });
});
