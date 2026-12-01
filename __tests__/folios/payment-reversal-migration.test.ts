import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
const migration = readFileSync("prisma/migrations/20261121120000_payment_reversal_integrity/migration.sql", "utf8");
let db: PGlite;
const reversal = (opts: { id?: string; amount?: string; folio?: string; actor?: string; original?: string } = {}) => `INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,"reversalOfId","reversalReason",status,"cashierId") VALUES ('${opts.id ?? "rev"}','hotel-a','${opts.folio ?? "folio-a"}','cash',${opts.amount ?? "-40"},'${opts.original ?? "original"}','Correcting entry','COMPLETED','${opts.actor ?? "manager"}')`;
const audit = `INSERT INTO "AuditLog" ("hotelId","userId",action,entity,"entityId",metadata) VALUES ('hotel-a','manager','PAYMENT_REVERSED','Payment','rev','{"originalPaymentId":"original","folioId":"folio-a","reason":"Correcting entry","amount":"-40.00"}')`;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`CREATE TABLE "Payment" (id text PRIMARY KEY,"hotelId" text NOT NULL,"folioId" text NOT NULL,"paymentMethodId" text NOT NULL,amount numeric(10,2) NOT NULL,reference text,"reversalOfId" text UNIQUE,"reversalReason" text,status text NOT NULL,"cashierId" text NOT NULL,"idempotencyKey" text,"requestFingerprint" text);
  CREATE TABLE "HotelMembership" ("hotelId" text,"userId" text,role text,status text);
  CREATE TABLE "AuditLog" ("hotelId" text,"userId" text,action text,entity text,"entityId" text,metadata jsonb);
  INSERT INTO "HotelMembership" VALUES ('hotel-a','manager','MANAGER','ACTIVE'), ('hotel-a','clerk','RECEPTIONIST','ACTIVE');
  INSERT INTO "Payment" VALUES ('original','hotel-a','folio-a','cash',40,NULL,NULL,NULL,'COMPLETED','clerk',NULL,NULL);`);
});
afterEach(async () => { await db.close(); });
describe("payment reversal database integrity", () => {
  it("requires valid same-folio reversal and active management membership", async () => {
    await db.exec(migration);
    for (const sql of [reversal({ amount: "-39" }), reversal({ folio: "folio-b" }), reversal({ actor: "clerk" }), reversal({ original: "missing" })]) {
      await expect(db.exec(sql)).rejects.toMatchObject({ code: "23514" });
    }
    await db.exec('BEGIN'); await db.exec(reversal()); await db.exec(audit); await db.exec('COMMIT');
    expect((await db.query<{ n: number }>('SELECT count(*)::int n FROM "Payment"')).rows[0].n).toBe(2);
  });
  it("atomically rejects missing or mismatched audit and preserves original financial identity", async () => {
    await db.exec(migration);
    await db.exec('BEGIN'); await db.exec(reversal());
    await expect(db.exec('COMMIT')).rejects.toMatchObject({ code: "23514" });
    expect((await db.query<{ n: number }>('SELECT count(*)::int n FROM "Payment"')).rows[0].n).toBe(1);
    await db.exec('BEGIN'); await db.exec(reversal()); await db.exec(audit.replace('-40.00', '-39.00'));
    await expect(db.exec('COMMIT')).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec(`UPDATE "Payment" SET amount=5 WHERE id='original'`)).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec(`DELETE FROM "Payment" WHERE id='original'`)).rejects.toMatchObject({ code: "23514" });
  });
  it("refuses invalid historical reversals without rewriting them", async () => {
    await db.exec(reversal({ amount: "-39" })); await db.exec('BEGIN');
    await expect(db.exec(migration)).rejects.toMatchObject({ code: "23514" }); await db.exec('ROLLBACK');
    const rows = await db.query<{ amount: string }>(`SELECT amount::text AS amount FROM "Payment" WHERE id='rev'`);
    expect(rows.rows[0].amount).toBe('-39.00');
  });
});
