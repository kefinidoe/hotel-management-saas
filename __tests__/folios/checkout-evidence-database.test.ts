import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
const sql = readFileSync("prisma/migrations/20261129120000_checkout_evidence_control/migration.sql", "utf8");
let db: PGlite;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`CREATE TABLE "Reservation" (id text PRIMARY KEY,"hotelId" text,"guestId" text,status text,"updatedAt" timestamp DEFAULT now());
    CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text,"reservationId" text,"isClosed" boolean);
    CREATE TABLE "FolioItem" ("folioId" text,total numeric(10,2));
    CREATE TABLE "Payment" ("folioId" text,"hotelId" text,amount numeric(10,2),status text);
    CREATE TABLE "HotelMembership" ("hotelId" text,"userId" text,status text,role text);
    CREATE TABLE "AuditLog" ("hotelId" text,"userId" text,action text,entity text,"entityId" text,metadata jsonb);
    INSERT INTO "Reservation" (id,"hotelId","guestId",status) VALUES ('r','h','g','CHECKED_IN');
    INSERT INTO "Folio" VALUES ('f','h','r',false); INSERT INTO "FolioItem" VALUES ('f',100);
    INSERT INTO "HotelMembership" VALUES ('h','manager','ACTIVE','MANAGER'),('h','reception','ACTIVE','RECEPTIONIST');`);
  await db.exec(sql);
});
afterEach(async () => db.close());
const audit = (actor='manager', total=100, action='CHECK_OUT_WITH_BALANCE', reason='Balance override', entries=`[{"folioId":"f","balance":"100.00","wasClosed":false}]`) =>
  `INSERT INTO "AuditLog" VALUES ('h','${actor}','${action}','Reservation','r',jsonb_build_object('acknowledgedBy','${actor}','balance',${total},'overrideReason','${reason}','folioBalances','${entries}'::jsonb))`;
async function checkout(auditSql: string | null, close=true) {
  await db.exec('BEGIN'); if (close) await db.exec(`UPDATE "Folio" SET "isClosed"=true WHERE id='f'`);
  await db.exec(`UPDATE "Reservation" SET status='CHECKED_OUT' WHERE id='r'`);
  if (auditSql) await db.exec(auditSql);
  return db.exec('COMMIT');
}
describe('checkout evidence database guard', () => {
  it('permits an audited manager debt checkout and protects its identity', async () => {
    await checkout(audit());
    await expect(db.exec(`UPDATE "Reservation" SET status='CHECKED_IN' WHERE id='r'`)).rejects.toMatchObject({code:'23514'});
    await expect(db.exec(`UPDATE "Reservation" SET "guestId"='other' WHERE id='r'`)).rejects.toMatchObject({code:'23514'});
    await expect(db.exec(`DELETE FROM "Reservation" WHERE id='r'`)).rejects.toMatchObject({code:'23514'});
    await expect(db.exec(`INSERT INTO "Reservation" (id,"hotelId","guestId",status) VALUES ('new','h','g','CHECKED_OUT')`)).rejects.toMatchObject({code:'23514'});
    await expect(db.exec(`INSERT INTO "Folio" VALUES ('late','h','r',false)`)).rejects.toMatchObject({code:'23514'});
  });
  it('rolls back missing audit, unauthorized override, open folio and mismatched review', async () => {
    for (const [evidence,close] of [[null,true],[audit('reception'),true],[audit(),false],[audit('manager',99),true],[audit('manager',100,'CHECK_OUT_WITH_BALANCE','bad'),true],[audit('manager',100,'CHECK_OUT_WITH_BALANCE','valid reason','[{"folioId":"f","balance":"99.00","wasClosed":false}]'),true]] as const) {
      await expect(checkout(evidence,close)).rejects.toMatchObject({code:'23514'});
      expect((await db.query<{status:string}>('SELECT status FROM "Reservation"')).rows[0].status).toBe('CHECKED_IN');
    }
  });
  it('allows reception to close a balanced folio but refuses a credit', async () => {
    await db.exec(`INSERT INTO "Payment" VALUES ('f','h',100,'COMPLETED')`);
    await checkout(audit('reception',0,'CHECK_OUT','unused','[{"folioId":"f","balance":"0.00","wasClosed":false}]'));
  });
  it('rejects checkout with credit even with a forged balanced audit', async () => {
    await db.exec(`INSERT INTO "Payment" VALUES ('f','h',120,'COMPLETED')`);
    await expect(checkout(audit('manager',0,'CHECK_OUT','unused','[{"folioId":"f","balance":"0.00","wasClosed":false}]'))).rejects.toMatchObject({code:'23514'});
  });
});
