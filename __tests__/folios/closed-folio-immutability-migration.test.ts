import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
const migration = readFileSync("prisma/migrations/20261125120000_closed_folio_immutability/migration.sql", "utf8");
let db: PGlite;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text,"guestId" text,"reservationId" text,"isClosed" boolean NOT NULL);
    CREATE TABLE "FolioItem" (id text PRIMARY KEY,"folioId" text,total numeric(10,2));
    INSERT INTO "Folio" VALUES ('closed','hotel','guest','reservation',true),('open','hotel','guest','reservation',false);
    INSERT INTO "FolioItem" VALUES ('old','closed',100),('open-item','open',40);`);
  await db.exec(migration);
});
afterEach(async () => { await db.close(); });
describe("closed folio immutability", () => {
  it("blocks reopening, reparenting and alteration of historical closed-folio items", async () => {
    for (const sql of [`UPDATE "Folio" SET "isClosed"=false WHERE id='closed'`, `UPDATE "Folio" SET "guestId"='other' WHERE id='closed'`, `DELETE FROM "Folio" WHERE id='closed'`, `UPDATE "FolioItem" SET total=0 WHERE id='old'`, `DELETE FROM "FolioItem" WHERE id='old'`, `UPDATE "FolioItem" SET "folioId"='closed' WHERE id='open-item'`]) {
      await expect(db.exec(sql)).rejects.toMatchObject({ code: '23514' });
    }
    await db.exec(`UPDATE "FolioItem" SET total=50 WHERE id='open-item'; INSERT INTO "FolioItem" VALUES ('posting','closed',-10)`);
    expect((await db.query<{ total: string }>(`SELECT total::text FROM "FolioItem" WHERE id='old'`)).rows[0].total).toBe('100.00');
  });
  it("protects items after their folio is closed", async () => {
    await db.exec(`UPDATE "Folio" SET "isClosed"=true WHERE id='open'`);
    await expect(db.exec(`UPDATE "FolioItem" SET total=0 WHERE id='open-item'`)).rejects.toMatchObject({ code: '23514' });
  });
});
