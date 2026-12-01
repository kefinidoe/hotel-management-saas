import { PGlite } from '@electric-sql/pglite';
import { spawnSync } from 'node:child_process';
import { describe, it, expect } from 'vitest';
import { INVENTORY_SQL, inventoryReport, validateScope, MAX_ROWS } from '@/scripts/financial-history-inventory.mjs';

describe('scoped financial historical inventory',()=>{
  it('reads only the requested hotel and UTC window in a read-only snapshot without inventing currency',async()=>{
    const db=new PGlite();
    try {
      await db.exec(`CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text);
        CREATE TABLE "FolioItem" (id text,"folioId" text,"createdAt" timestamptz,total numeric,type text);
        CREATE TABLE "Payment" (id text,"folioId" text,"hotelId" text,"paymentMethodId" text,"createdAt" timestamptz,amount numeric,status text);
        CREATE TABLE "PaymentMethod" (id text,"hotelId" text);
        CREATE TABLE "Expense" (id text,"hotelId" text,"createdAt" timestamptz,amount numeric,status text);
        INSERT INTO "Folio" VALUES ('f','h'),('other','foreign'); INSERT INTO "PaymentMethod" VALUES ('cash','h'),('foreign-method','foreign');
        INSERT INTO "FolioItem" VALUES ('item','f','2026-01-01 00:00Z',12.34,'ROOM_CHARGE'),('foreign-item','other','2026-01-01 00:00Z',100,'OTHER_SERVICE'),('orphan','missing','2026-01-01 00:00Z',9,'OTHER_SERVICE'),('end','f','2026-02-01 00:00Z',4,'ROOM_CHARGE');
        INSERT INTO "Payment" VALUES ('payment','f','h','cash','2026-01-02 00:00Z',5,'COMPLETED'),('bad-link','other','h','foreign-method','2026-01-03 00:00Z','NaN','FAILED'),('foreign-payment','other','foreign','foreign-method','2026-01-02 00:00Z',99,'COMPLETED');
        INSERT INTO "Expense" VALUES ('expense','h','2026-01-04 00:00Z',2,'APPROVED'),('foreign-expense','foreign','2026-01-04 00:00Z',20,'APPROVED');`);
      await db.exec('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const result=await db.query(INVENTORY_SQL,['h','2026-01-01T00:00:00Z','2026-02-01T00:00:00Z',MAX_ROWS+1]);
      const limited=await db.query(INVENTORY_SQL,['h','2026-01-01T00:00:00Z','2026-02-01T00:00:00Z',3]);
      expect(limited.rows).toHaveLength(3);
      const report=inventoryReport(validateScope('h','2026-01-01','2026-02-01'),result.rows);
      expect(report).toMatchObject({verdict:'BLOCKED',truncated:false});
      expect(report.records.map((r:any)=>r.recordId)).toEqual(['item','payment','bad-link','expense']);
      expect(report.records[0]).toMatchObject({kind:'FOLIO_ITEM',amountDecimal:'12.34',linkIntegrity:'SELECTED_LINKS_VALID'});
      expect(report.records[2]).toMatchObject({amountDecimal:'NaN',status:'FAILED',linkIntegrity:'INVALID_SELECTED_LINK'});
      expect(JSON.stringify(report)).not.toContain('foreign-method');
      expect(report.records.every((r:any)=>!('currency' in r))).toBe(true);
      await expect(db.exec(`DELETE FROM "Expense"`)).rejects.toThrow(); await db.exec('ROLLBACK');
    } finally {await db.close();}
  },30000);
  it('rejects invalid and excessive scopes and explicitly marks truncation',()=>{
    for(const args of [['','2026-01-01','2026-02-01'],['h','2026-02-30','2026-03-01'],['h','2026-01-01','2026-01-01'],['h','2025-01-01','2027-01-01'],['h\n','2026-01-01','2026-02-01']]) expect(()=>validateScope(...args)).toThrow();
    const scope=validateScope('h','2026-01-01','2026-02-01');
    const row={kind:'EXPENSE',id:'id',createdAt:'2026-01-01T00:00:00Z',amount:'1.00',status:'APPROVED',link_ok:true};
    const report=inventoryReport(scope,Array.from({length:MAX_ROWS+1},()=>row));
    expect(report.records).toHaveLength(MAX_ROWS); expect(report.truncated).toBe(true);
    expect(()=>inventoryReport(scope,Array.from({length:MAX_ROWS+2},()=>row))).toThrow();
  });
  it('rejects unsafe invocation without disclosing credentials or input',()=>{
    const secret='inventory-secret';
    const result=spawnSync(process.execPath,['scripts/financial-history-inventory.mjs','h','2026-01-01','2026-02-01'],{env:{...process.env,SAAS_ENVIRONMENT:'saas',SAAS_DATABASE_IDENTIFIER:'safe',DATABASE_URL:`postgresql://u:${secret}@127.0.0.1:55444/unsafe`,DIRECT_URL:''},encoding:'utf8'});
    expect(result.status).toBe(2); expect(result.stderr).not.toContain(secret); expect(result.stdout).toBe('');
  });
});
