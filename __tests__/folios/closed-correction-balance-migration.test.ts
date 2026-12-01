import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
const migration = readFileSync("prisma/migrations/20261128120000_closed_folio_correction_balance_control/migration.sql", "utf8");
let db: PGlite;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text,"isClosed" boolean,"updatedAt" timestamp DEFAULT now());
    CREATE TABLE "FolioItem" ("folioId" text,total numeric(10,2));
    CREATE TABLE "Payment" ("folioId" text,"hotelId" text,amount numeric(10,2),status text);
    CREATE TABLE "FolioAdjustment" (id text,"hotelId" text,"folioId" text,amount numeric(10,2));
    INSERT INTO "Folio" (id,"hotelId","isClosed") VALUES ('debt','hotel',true),('credit','hotel',true),('balanced','hotel',true),('open','hotel',false);
    INSERT INTO "FolioItem" VALUES ('debt',100),('credit',100),('balanced',100),('open',100);
    INSERT INTO "Payment" VALUES ('debt','hotel',60,'COMPLETED'),('credit','hotel',120,'COMPLETED'),('balanced','hotel',100,'COMPLETED');`);
  await db.exec(migration);
});
afterEach(async () => db.close());
const insert = (folio: string, amount: number, hotel = 'hotel') => `INSERT INTO "FolioAdjustment" VALUES ('id','${hotel}','${folio}',${amount})`;
describe('closed correction balance control', () => {
  it('allows only a correction that reduces an existing debt or credit without crossing zero', async () => {
    await db.exec(insert('debt',-40)); await db.exec(insert('credit',20));
    for (const sql of [insert('debt',-40.01),insert('debt',1),insert('credit',20.01),insert('credit',-1),insert('balanced',-1),insert('open',-1),insert('debt',-1,'other')])
      await expect(db.exec(sql)).rejects.toMatchObject({ code: '23514' });
  });
  it('ignores non-completed payments and rejects non-finite balances', async () => {
    await db.exec(`INSERT INTO "Payment" VALUES ('debt','hotel',999,'FAILED')`);
    await db.exec(insert('debt',-40));
    await db.exec(`INSERT INTO "FolioItem" VALUES ('debt','NaN')`);
    await expect(db.exec(insert('debt',-1))).rejects.toMatchObject({ code: '23514' });
  });
});
