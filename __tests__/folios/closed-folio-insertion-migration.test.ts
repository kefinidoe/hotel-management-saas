import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
const creation = readFileSync("prisma/migrations/20261118120000_closed_folio_corrections/migration.sql", "utf8");
const guard = readFileSync("prisma/migrations/20261126120000_closed_folio_insertion_control/migration.sql", "utf8");
let db: PGlite;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`CREATE TABLE "User" (id text PRIMARY KEY); CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text NOT NULL,"isClosed" boolean NOT NULL,UNIQUE(id,"hotelId"));
    CREATE TABLE "FolioItem" (id text PRIMARY KEY,"folioId" text NOT NULL,total numeric(10,2));
    INSERT INTO "User" VALUES ('manager'); INSERT INTO "Folio" VALUES ('closed','hotel',true),('open','hotel',false);
    INSERT INTO "FolioItem" VALUES ('source','closed',100);`);
  await db.exec(creation); await db.exec(guard);
});
afterEach(async () => { await db.close(); });
const reserve = (id = 'adjust', posting = 'posting') => `INSERT INTO "FolioAdjustment" (id,"hotelId","folioId","sourceItemId","postingItemId",amount,reason,"actorId","idempotencyKey","requestFingerprint") VALUES ('${id}','hotel','closed','source','${posting}',-10,'Correction reason','manager','key-${id}','${'a'.repeat(64)}')`;
describe('closed folio insertion database guard', () => {
  it('rejects unrelated closed-folio inserts and permits open-folio entries', async () => {
    await expect(db.exec(`INSERT INTO "FolioItem" VALUES ('bad','closed',5)`)).rejects.toMatchObject({ code: '23514' });
    await db.exec(`INSERT INTO "FolioItem" VALUES ('ordinary','open',5)`);
  });
  it('allows a reserved posting only when the deferred foreign key is satisfied', async () => {
    await db.exec('BEGIN'); await db.exec(reserve()); await db.exec(`INSERT INTO "FolioItem" VALUES ('posting','closed',-10)`); await db.exec('COMMIT');
    await db.exec('BEGIN'); await db.exec(reserve('missing','missing-posting')); await expect(db.exec('COMMIT')).rejects.toMatchObject({ code: '23503' });
    expect((await db.query<{ n: number }>('SELECT count(*)::int n FROM "FolioAdjustment"')).rows[0].n).toBe(1);
  });
});
