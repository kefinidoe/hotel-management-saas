import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
const migration = readFileSync("prisma/migrations/20261127120000_closed_folio_settlement_control/migration.sql", "utf8");
let db: PGlite;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text,"isClosed" boolean);
    CREATE TABLE "FolioItem" ("folioId" text,total numeric(10,2));
    CREATE TABLE "PaymentMethod" (id text,"hotelId" text,"isActive" boolean);
    CREATE TABLE "HotelMembership" ("hotelId" text,"userId" text,status text,role text);
    CREATE TABLE "AuditLog" ("hotelId" text,"userId" text,action text,entity text,"entityId" text,metadata jsonb);
    CREATE TABLE "Payment" (id text PRIMARY KEY,"hotelId" text,"folioId" text,"paymentMethodId" text,amount numeric(10,2),status text,"cashierId" text,reference text,"reversalOfId" text);
    INSERT INTO "Folio" VALUES ('f','hotel',true),('open','hotel',false);
    INSERT INTO "FolioItem" VALUES ('f',100);
    INSERT INTO "PaymentMethod" VALUES ('cash','hotel',true),('foreign','other',true),('inactive','hotel',false);
    INSERT INTO "HotelMembership" VALUES ('hotel','manager','ACTIVE','MANAGER'),('hotel','staff','ACTIVE','CASHIER');`);
  await db.exec(migration);
});
afterEach(async () => db.close());
const payment = (id: string, amount = 40, actor = 'manager', method = 'cash', folio = 'f', status = 'COMPLETED') =>
  `INSERT INTO "Payment" VALUES ('${id}','hotel','${folio}','${method}',${amount},'${status}','${actor}',NULL,NULL)`;
const audit = (id: string, amount = '40.00', before = '100.00', after = '60.00', actor = 'manager') =>
  `INSERT INTO "AuditLog" VALUES ('hotel','${actor}','CLOSED_FOLIO_DEBT_PAYMENT_RECORDED','Payment','${id}',jsonb_build_object('folioId','f','amount','${amount}','reference',NULL,'reason','Late payment','balanceBefore','${before}','balanceAfter','${after}'))`;
describe('closed folio settlement database guard', () => {
  it('requires a manager, active hotel method, accurate atomic audit and no overpayment', async () => {
    await expect(db.exec(payment('missing'))).rejects.toMatchObject({ code: '23514' });
    await db.exec(audit('staff','40.00','100.00','60.00','staff'));
    await expect(db.exec(payment('staff',40,'staff'))).rejects.toMatchObject({ code: '23514' });
    await db.exec(audit('foreign')); await expect(db.exec(payment('foreign',40,'manager','foreign'))).rejects.toMatchObject({ code: '23514' });
    await db.exec(audit('inactive')); await expect(db.exec(payment('inactive',40,'manager','inactive'))).rejects.toMatchObject({ code: '23514' });
    await db.exec(audit('bad','40.00','100.00','99.00')); await expect(db.exec(payment('bad'))).rejects.toMatchObject({ code: '23514' });
    await db.exec('BEGIN'); await db.exec(audit('good')); await db.exec(payment('good')); await db.exec('COMMIT');
    await db.exec(audit('excess','70.00','60.00','-10.00')); await expect(db.exec(payment('excess',70))).rejects.toMatchObject({ code: '23514' });
    await db.exec(audit('remainder','60.00','60.00','0.00')); await db.exec(payment('remainder',60));
    expect((await db.query<{ n: number }>('SELECT count(*)::int n FROM "Payment"')).rows[0].n).toBe(2);
  });
  it('permits open folio writes and reversals, but blocks later completion of pending payments on a closed folio', async () => {
    await db.exec(payment('open',10,'staff','cash','open','PENDING'));
    await db.exec(`UPDATE "Folio" SET "isClosed"=true WHERE id='open'`);
    await expect(db.exec(`UPDATE "Payment" SET status='COMPLETED' WHERE id='open'`)).rejects.toMatchObject({ code: '23514' });
    // Separate reversal constraints must validate this branch on the full chain.
    await db.exec(`INSERT INTO "Payment" VALUES ('reverse','hotel','f','cash',-10,'COMPLETED','manager',NULL,'original')`);
  });
});
