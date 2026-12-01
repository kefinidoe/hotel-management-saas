import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
const migration = readFileSync("prisma/migrations/20261124120000_correction_capacity_reservations/migration.sql", "utf8");
let db: PGlite;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text NOT NULL,UNIQUE(id,"hotelId"));
    CREATE TABLE "FolioItem" (id text PRIMARY KEY,"folioId" text NOT NULL,total numeric(10,2),UNIQUE(id,"folioId"));
    CREATE TABLE "FolioAdjustment" (id text PRIMARY KEY,"hotelId" text,"folioId" text,"sourceItemId" text,amount numeric(10,2));
    INSERT INTO "Folio" VALUES ('folio','hotel'); INSERT INTO "FolioItem" VALUES ('source','folio',100);
    INSERT INTO "FolioAdjustment" VALUES ('legacy','hotel','folio','source',-20);`);
});
afterEach(async () => { await db.close(); });
describe("atomic correction capacity", () => {
  it("backfills, reserves capacity and refuses reductions or overcorrection", async () => {
    await db.exec(migration);
    expect((await db.query<{ used: string }>('SELECT used::text FROM "FolioCorrectionCapacity"')).rows[0].used).toBe('20.00');
    await db.exec(`INSERT INTO "FolioAdjustment" VALUES ('next','hotel','folio','source',-50)`);
    await expect(db.exec(`INSERT INTO "FolioAdjustment" VALUES ('over','hotel','folio','source',-31)`)).rejects.toMatchObject({ code: '23514' });
    await expect(db.exec('UPDATE "FolioCorrectionCapacity" SET used=0')).rejects.toMatchObject({ code: '23514' });
    await expect(db.exec('DELETE FROM "FolioCorrectionCapacity"')).rejects.toMatchObject({ code: '23514' });
    await expect(db.exec('TRUNCATE "FolioCorrectionCapacity"')).rejects.toMatchObject({ code: '23514' });
    expect((await db.query<{ used: string }>('SELECT used::text FROM "FolioCorrectionCapacity"')).rows[0].used).toBe('70.00');
  });
  it("rejects bad historical totals rather than rewriting them", async () => {
    await db.exec(`INSERT INTO "FolioAdjustment" VALUES ('legacy-bad','hotel','folio','source',-90)`);
    await db.exec('BEGIN'); await expect(db.exec(migration)).rejects.toMatchObject({ code: '23514' }); await db.exec('ROLLBACK');
    expect((await db.query<{ n: number }>('SELECT count(*)::int n FROM "FolioAdjustment"')).rows[0].n).toBe(2);
  });
});
