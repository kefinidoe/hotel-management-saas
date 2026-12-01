import { PGlite } from "@electric-sql/pglite";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { HISTORY_SQL, evaluateHistory } from "@/scripts/financial-history-assessment.mjs";

describe("read-only historical assessment",()=>{
  it("classifies selected anomalies and unverified currency without rewriting history",async()=>{
    const db=new PGlite();
    try {
      await db.exec(`CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text,"isClosed" boolean);
        CREATE TABLE "FolioItem" (id text,"folioId" text,total numeric);
        CREATE TABLE "Payment" (id text,"folioId" text,"hotelId" text,"paymentMethodId" text,amount numeric,status text);
        CREATE TABLE "PaymentMethod" (id text,"hotelId" text);
        CREATE TABLE "Expense" (amount numeric);
        CREATE TABLE "ReservationPriceSnapshot" (currency text);
        CREATE TABLE "SubscriptionInvoice" (currency text);
        INSERT INTO "Folio" VALUES ('debt','h',true),('credit','h',true),('bad','h',false),('opencredit','h',false);
        INSERT INTO "FolioItem" VALUES ('i1','debt',100),('i2','credit',20),('i3','bad','NaN'),('i4','opencredit',5),('orphan','missing',2);
        INSERT INTO "PaymentMethod" VALUES ('cash','h');
        INSERT INTO "Payment" VALUES ('p1','debt','h','cash',40,'COMPLETED'),('p2','credit','h','cash',30,'COMPLETED'),('p3','opencredit','h','cash',10,'COMPLETED'),('p4','bad','other','cash',3,'COMPLETED');
        INSERT INTO "Expense" VALUES ('NaN'); INSERT INTO "ReservationPriceSnapshot" VALUES ('KES'),('bad'); INSERT INTO "SubscriptionInvoice" VALUES ('USD');`);
      await db.exec("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const result=await db.query<{assessment:any}>(HISTORY_SQL); const counts=result.rows[0].assessment;
      expect(counts).toMatchObject({folios:4,folios_invalid:1,closed_positive_arithmetic_balance:1,closed_negative_arithmetic_balance:1,open_negative_arithmetic_balance:1,orphan_items:1,orphan_or_cross_tenant_payments:1,orphan_or_cross_tenant_methods:1,invalid_item_amounts:1,invalid_expense_amounts:1,invalid_snapshot_currency:1,invalid_invoice_currency:0});
      expect(counts.currency_columns).toEqual({FolioItem:false,Payment:false,Expense:false,ReservationPriceSnapshot:true,SubscriptionInvoice:true});
      const report=evaluateHistory(counts); expect(report.verdict).toBe('BLOCKED'); expect(report.checks.find((x:any)=>x.id==='selected_integrity')?.status).toBe('FAIL');
      await expect(db.exec('INSERT INTO "Expense" VALUES (1)')).rejects.toThrow(); await db.exec('ROLLBACK');
      expect((await db.query<{n:number}>('SELECT count(*)::int n FROM "Expense"')).rows[0].n).toBe(1);
    } finally { await db.close(); }
  },30000);
  it("never approves clean or malformed evidence",()=>{
    expect(evaluateHistory(undefined).verdict).toBe('BLOCKED');
    expect(evaluateHistory({folios:0}).checks[0].id).toBe('observation');
  });
  it("refuses unsafe targets and does not print connection secrets",()=>{
    const secret='hidden-history-check-secret';
    const result=spawnSync(process.execPath,['scripts/financial-history-assessment.mjs','--connect'],{env:{...process.env,SAAS_ENVIRONMENT:'saas',SAAS_DATABASE_IDENTIFIER:'safe',DATABASE_URL:`postgresql://u:${secret}@127.0.0.1:55444/unsafe`,DIRECT_URL:''},encoding:'utf8'});
    expect(result.status).toBe(2); expect(result.stderr).not.toContain(secret);
  });
});
