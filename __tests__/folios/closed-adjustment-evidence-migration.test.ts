import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
const migration = readFileSync("prisma/migrations/20261123120000_closed_adjustment_evidence/migration.sql", "utf8");
let db: PGlite;
const insert = (id: string, posting: string, actor = 'manager') => `INSERT INTO "FolioAdjustment" VALUES ('${id}','hotel','folio','source','${posting}',-60,'Correction reason','${actor}')`;
const audit = (id: string, posting: string, actor = 'manager') => `INSERT INTO "AuditLog" VALUES ('hotel','${actor}','CLOSED_FOLIO_ADJUSTED','FolioAdjustment','${id}',jsonb_build_object('folioId','folio','sourceItemId','source','postingItemId','${posting}','direction','REDUCE_DEBT','amount','-60.00','reason','Correction reason','balanceBefore','100.00','balanceAfter','40.00'))`;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`CREATE TABLE "Folio" (id text,"hotelId" text,"isClosed" boolean);
    CREATE TABLE "FolioItem" (id text,"folioId" text,total numeric(10,2),quantity int,"unitPrice" numeric(10,2),"taxRate" numeric(5,2),type text,description text);
    CREATE TABLE "FolioAdjustment" (id text PRIMARY KEY,"hotelId" text,"folioId" text,"sourceItemId" text,"postingItemId" text,amount numeric(10,2),reason text,"actorId" text);
    CREATE TABLE "HotelMembership" ("userId" text,"hotelId" text,status text,role text);
    CREATE TABLE "AuditLog" ("hotelId" text,"userId" text,action text,entity text,"entityId" text,metadata jsonb);
    INSERT INTO "Folio" VALUES ('folio','hotel',true);
    INSERT INTO "HotelMembership" VALUES ('manager','hotel','ACTIVE','MANAGER'),('clerk','hotel','ACTIVE','RECEPTIONIST');
    INSERT INTO "FolioItem" VALUES ('source','folio',100,1,100,0,'ROOM_CHARGE','Room'),('p1','folio',-60,1,60,0,'DISCOUNT','Closed folio correction: Correction reason'),('p2','folio',-60,1,60,0,'DISCOUNT','Closed folio correction: Correction reason');`);
});
afterEach(async () => { await db.close(); });
describe("closed adjustment database evidence", () => {
  it("requires active management, a matching posting and an atomic matching audit", async () => {
    await db.exec(migration);
    await expect(db.exec(insert('bad','p1','clerk'))).rejects.toMatchObject({ code: '23514' });
    await db.exec('BEGIN'); await db.exec(insert('first','p1')); await expect(db.exec('COMMIT')).rejects.toMatchObject({ code: '23514' });
    await db.exec('BEGIN'); await db.exec(insert('first','p1')); await db.exec(audit('first','p1')); await db.exec('COMMIT');
    await db.exec('BEGIN'); await db.exec(insert('second','p2')); await db.exec(audit('second','p2')); await expect(db.exec('COMMIT')).rejects.toMatchObject({ code: '23514' });
    expect((await db.query<{ n: number }>('SELECT count(*)::int n FROM "FolioAdjustment"')).rows[0].n).toBe(1);
  });
  it("aborts migration when historical evidence is incomplete", async () => {
    await db.exec(insert('legacy','p1')); await db.exec('BEGIN');
    await expect(db.exec(migration)).rejects.toMatchObject({ code: '23514' }); await db.exec('ROLLBACK');
    expect((await db.query<{ n: number }>('SELECT count(*)::int n FROM "FolioAdjustment"')).rows[0].n).toBe(1);
  });
});
