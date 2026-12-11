// Disposable-only security experiment. This is not a deployment recommendation.
import { afterEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { applyPendingMigrations } from "./migration-runner";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const role = readFileSync("proposals/runtime-role-v2.candidate.sql", "utf8");
const boundary = readFileSync("proposals/financial-trigger-boundary.candidate.sql", "utf8");
let db: PGlite;
async function fixture() {
  db = new PGlite(); await applyPendingMigrations(db);
  await db.exec(`ALTER TABLE "_prisma_migrations" ADD COLUMN id text, ADD COLUMN checksum text, ADD COLUMN rolled_back_at timestamptz;`);
  await db.exec(role);
}
afterEach(async () => { if (db) await db.close(); });

describe("experimental financial trigger boundary", () => {
  it("rejects inherited access to coordination tables and rolls back owner creation", async () => {
    await fixture(); await db.exec(`GRANT INSERT ON "FolioFinancialMode" TO PUBLIC`);
    await expect(db.exec(boundary)).rejects.toThrow(/unsafe access/);
    await db.exec("ROLLBACK");
    expect((await db.query(`SELECT 1 FROM pg_roles WHERE rolname='hms_financial_trigger_owner'`)).rows).toHaveLength(0);
  });
  it("rejects retained explicit EXECUTE grants on the definer functions", async () => {
    await fixture();
    await db.exec(`GRANT EXECUTE ON FUNCTION public."reserve_folio_correction_capacity"() TO hotel_saas_runtime`);
    await expect(db.exec(boundary)).rejects.toThrow(/function or schema grants are unsafe/);
    await db.exec("ROLLBACK");
    expect((await db.query(`SELECT 1 FROM pg_roles WHERE rolname='hms_financial_trigger_owner'`)).rows).toHaveLength(0);
  });
  it("executes an audited correction without giving runtime direct internal table access", async () => {
    await fixture(); await db.exec(boundary);
    await db.exec(`
      INSERT INTO "Hotel" (id,name,slug,"updatedAt") VALUES ('h','Fictional','h',now());
      INSERT INTO "User" (id,name,email,"passwordHash","updatedAt") VALUES ('u','Fictional manager','manager@example.invalid','fake',now());
      INSERT INTO "HotelMembership" (id,"hotelId","userId",role,status,"updatedAt") VALUES ('m','h','u','MANAGER','ACTIVE',now());
      INSERT INTO "Guest" (id,"hotelId","fullName","updatedAt") VALUES ('g','h','Fictional guest',now());
      INSERT INTO "Folio" (id,"hotelId","guestId","isClosed","updatedAt") VALUES ('f','h','g',false,now());
      INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total) VALUES ('source','f','ROOM_CHARGE','Fictional',1,100,0,100);
      UPDATE "Folio" SET "isClosed"=true WHERE id='f';
      SET SESSION AUTHORIZATION hotel_saas_runtime;`);
    const privileges = await db.query<{execute: boolean}>(`SELECT has_function_privilege(current_user, 'public."reserve_folio_correction_capacity"()', 'EXECUTE') AS execute`);
    expect(privileges.rows[0].execute).toBe(false);
    await expect(db.exec(`SET ROLE hms_financial_trigger_owner`)).rejects.toMatchObject({code:"42501"});
    await db.exec(`CREATE TEMP TABLE spoof_trigger (id text)`);
    await expect(db.exec(`CREATE TRIGGER spoof BEFORE INSERT ON spoof_trigger FOR EACH ROW EXECUTE FUNCTION public."reserve_folio_correction_capacity"()`)).rejects.toMatchObject({code:"42501"});
    await expect(db.exec(`SELECT * FROM public."FolioCorrectionCapacity"`)).rejects.toMatchObject({code:"42501"});
    await expect(db.exec(`UPDATE public."FolioCorrectionCapacity" SET used=capacity`)).rejects.toMatchObject({code:"42501"});
    await expect(db.exec(`INSERT INTO public."FolioFinancialMode" ("hotelId","folioId",kind) VALUES ('h','f','REVERSAL')`)).rejects.toMatchObject({code:"42501"});
    await db.exec(`
      CREATE TEMP TABLE "FolioCorrectionCapacity" (dummy text);
      CREATE TEMP TABLE "FolioFinancialMode" (dummy text);
      BEGIN;
      INSERT INTO public."FolioAdjustment" (id,"hotelId","folioId","sourceItemId","postingItemId",amount,reason,"actorId","idempotencyKey","requestFingerprint")
        VALUES ('a','h','f','source','posting',-60,'Correction reason','u','test-key','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
      INSERT INTO public."FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total)
        VALUES ('posting','f','DISCOUNT','Closed folio correction: Correction reason',1,60,0,-60);
      INSERT INTO public."AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata)
        VALUES ('audit','h','u','CLOSED_FOLIO_ADJUSTED','FolioAdjustment','a',jsonb_build_object('folioId','f','sourceItemId','source','postingItemId','posting','direction','REDUCE_DEBT','amount','-60.00','reason','Correction reason','balanceBefore','100.00','balanceAfter','40.00'));
      COMMIT;`);
    const rows=await db.query<{amount: string}>(`SELECT amount::text AS amount FROM public."FolioAdjustment" WHERE id='a'`);
    expect(rows.rows).toEqual([{amount:"-60.00"}]);
    // Remaining release blocker: a shared DB login can attribute a fabricated
    // audit entry to an existing manager; neither actor nor source is bound.
    await db.exec("BEGIN");
    const spoof = await db.query(`INSERT INTO public."AuditLog" (id,"hotelId","userId",action,entity) VALUES ('fiction-spoof','h','u','FICTIONAL_FORGED','Test') RETURNING id`);
    expect(spoof.rows).toHaveLength(1);
    await db.exec("ROLLBACK");
  });
});
