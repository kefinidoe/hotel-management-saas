// Experimental only: tests demonstrate compatibility and known security limits, not deployment readiness.
import { afterEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { applyPendingMigrations } from "./migration-runner";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const proposal = readFileSync("proposals/runtime-role-v2.candidate.sql", "utf8");
let db: PGlite;
async function fixture() {
  db = new PGlite();
  await applyPendingMigrations(db);
  // The test-only name ledger is deliberately smaller than Prisma's real ledger.
  await db.exec(`ALTER TABLE "_prisma_migrations" ADD COLUMN id text, ADD COLUMN checksum text, ADD COLUMN rolled_back_at timestamptz;`);
}
afterEach(async () => { if (db) await db.close(); });

describe("experimental v2 role: disposable database only", () => {
  it("permits the exact startup ledger columns without allowing writes or unrelated columns", async () => {
    await fixture(); await db.exec(proposal); await db.exec("SET ROLE hotel_saas_runtime");
    const result = await db.query(`SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations"`);
    expect(result.rows.length).toBeGreaterThan(0);
    await expect(db.exec(`SELECT id FROM "_prisma_migrations"`)).rejects.toMatchObject({ code: "42501" });
    await expect(db.exec(`UPDATE "_prisma_migrations" SET checksum='bad'`)).rejects.toMatchObject({ code: "42501" });
    await expect(db.exec(`DELETE FROM "AuditLog"`)).rejects.toMatchObject({ code: "42501" });
  });
  it("fails closed if PUBLIC exposes another ledger column", async () => {
    await fixture(); await db.exec(`GRANT SELECT (id) ON "_prisma_migrations" TO PUBLIC`);
    await expect(db.exec(proposal)).rejects.toThrow(/make the proposed role unsafe/);
    await db.exec("ROLLBACK");
    expect((await db.query(`SELECT 1 FROM pg_roles WHERE rolname='hotel_saas_runtime'`)).rows).toHaveLength(0);
  });
  it("rejects unsafe inherited access to financial coordination tables", async () => {
    await fixture(); await db.exec(`GRANT DELETE ON "FolioCorrectionCapacity" TO PUBLIC`);
    await expect(db.exec(proposal)).rejects.toThrow(/make the proposed role unsafe/);
    await db.exec("ROLLBACK");
    expect((await db.query(`SELECT 1 FROM pg_roles WHERE rolname='hotel_saas_runtime'`)).rows).toHaveLength(0);
  });
  it("permits a fictional, audited closed-folio correction through real migration triggers", async () => {
    await fixture(); await db.exec(proposal);
    await db.exec(`
      INSERT INTO "Hotel" (id,name,slug,"updatedAt") VALUES ('h','Fictional','h',now());
      INSERT INTO "User" (id,name,email,"passwordHash","updatedAt") VALUES ('u','Fictional manager','manager@example.invalid','fake',now());
      INSERT INTO "HotelMembership" (id,"hotelId","userId",role,status,"updatedAt") VALUES ('m','h','u','MANAGER','ACTIVE',now());
      INSERT INTO "Guest" (id,"hotelId","fullName","updatedAt") VALUES ('g','h','Fictional guest',now());
      INSERT INTO "Folio" (id,"hotelId","guestId","isClosed","updatedAt") VALUES ('f','h','g',false,now());
      INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total) VALUES ('source','f','ROOM_CHARGE','Fictional',1,100,0,100);
      UPDATE "Folio" SET "isClosed"=true WHERE id='f';
      SET ROLE hotel_saas_runtime; BEGIN;
      INSERT INTO "FolioAdjustment" (id,"hotelId","folioId","sourceItemId","postingItemId",amount,reason,"actorId","idempotencyKey","requestFingerprint")
        VALUES ('a','h','f','source','posting',-60,'Correction reason','u','test-key','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
      INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total)
        VALUES ('posting','f','DISCOUNT','Closed folio correction: Correction reason',1,60,0,-60);
      INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata)
        VALUES ('audit','h','u','CLOSED_FOLIO_ADJUSTED','FolioAdjustment','a',jsonb_build_object('folioId','f','sourceItemId','source','postingItemId','posting','direction','REDUCE_DEBT','amount','-60.00','reason','Correction reason','balanceBefore','100.00','balanceAfter','40.00'));
      COMMIT;`);
    const result = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM "FolioAdjustment"`);
    expect(result.rows[0].n).toBe(1);
    // Explicitly document an unresolved blocker: this grant permits a writer to
    // consume capacity directly without a matching correction or audit.
    await db.exec("BEGIN");
    const unsafe = await db.query(`UPDATE "FolioCorrectionCapacity" SET used=capacity WHERE "folioId"='f' RETURNING used`);
    expect(unsafe.rows).toHaveLength(1);
    await db.exec("ROLLBACK");
    await expect(db.exec(`UPDATE "FolioAdjustment" SET reason='Changed'`)).rejects.toMatchObject({ code: "42501" });
  });
});
