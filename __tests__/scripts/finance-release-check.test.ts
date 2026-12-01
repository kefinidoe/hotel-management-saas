import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { evaluateFinanceRelease, financeHistorySql, financeSnapshotSql } from "@/scripts/finance-release-check.mjs";

const migration = readFileSync("prisma/migrations/20261117120000_subscription_lifecycle_and_invoices/migration.sql", "utf8");
const constraints = readFileSync("proposals/financial-engine/006-subscription-invoice-integrity.DRAFT.sql", "utf8");
const manifest = { migrations: [{ name: "migration", sha256: "a".repeat(64) }] };
const ledger = [{ migration_name: "migration", checksum: "a".repeat(64), finished_at: "2026-01-01", rolled_back_at: null }];
let db: PGlite;
const status = (report: ReturnType<typeof evaluateFinanceRelease>, id: string) => report.checks.find((c: any) => c.id === id)?.status;
async function snapshot(): Promise<any> {
  const result = await db.query(financeSnapshotSql());
  return Object.values(result.rows[0] as object)[0];
}
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING','ACTIVE','PAST_DUE','SUSPENDED','CANCELLED');
    CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY','YEARLY');
    CREATE TABLE "Hotel" (id text PRIMARY KEY); CREATE TABLE "User" (id text PRIMARY KEY);
    CREATE TABLE "Subscription" (id text PRIMARY KEY,"hotelId" text NOT NULL);
    INSERT INTO "Hotel" VALUES ('h1'),('h2');
    INSERT INTO "Subscription" VALUES ('s1','h1'),('s2','h2');`);
  await db.exec(migration);
});
afterEach(async () => { await db.close(); });

describe("financial release checks", () => {
  it("detects missing all-writer constraints despite a matching schema and empty data", async () => {
    await db.exec("BEGIN READ ONLY"); const data = await snapshot(); await db.exec("COMMIT");
    const report = evaluateFinanceRelease({ manifestOk: true, manifest, ledger, catalog: data.catalog, invoiceCounts: data.invoiceCounts });
    expect(status(report, "migration_files")).toBe("PASS");
    expect(status(report, "migration_ledger")).toBe("PASS");
    expect(status(report, "invoice_schema")).toBe("PASS");
    expect(status(report, "invoice_data")).toBe("PASS");
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "correction_schema")).toBe("FAIL");
    expect(status(report, "invoice_all_writer_constraints")).toBe("FAIL");
    expect(report.verdict).toBe("BLOCKED");
  }, 30000);
  it("recognizes exact validated candidate constraints but does not treat them as a release approval", async () => {
    await db.exec(constraints);
    const data = await snapshot();
    const report = evaluateFinanceRelease({ manifestOk: true, manifest, ledger, catalog: data.catalog, invoiceCounts: data.invoiceCounts,
      registry: { status: "COMPLETE", independent_review_status: "APPROVED", migrations: [{ coverage_status: "COMPLETE" }], effects: [{ verification_status: "VERIFIED", reviewer_status: "INDEPENDENTLY APPROVED" }] } });
    expect(status(report, "invoice_all_writer_constraints")).toBe("PASS");
    expect(status(report, "migration_review")).toBe("BLOCKED");
    expect(report.checks.some((check: { id: string }) => check.id === "provider_refund_evidence")).toBe(false);
    expect(report.verdict).toBe("BLOCKED");
  }, 30000);
  it("detects missing or disabled correction triggers without claiming complete schema verification", async () => {
    await db.exec(`CREATE TABLE "Folio" (id text PRIMARY KEY, "hotelId" text NOT NULL, UNIQUE(id,"hotelId"));
      CREATE TABLE "FolioItem" (id text PRIMARY KEY, "folioId" text NOT NULL REFERENCES "Folio"(id));`);
    await db.exec(readFileSync("prisma/migrations/20261118120000_closed_folio_corrections/migration.sql", "utf8"));
    let data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "correction_schema")).toBe("PASS");
    await db.exec('ALTER TABLE "FolioItem" DISABLE TRIGGER "FolioItem_corrected_immutable"');
    data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "correction_schema")).toBe("FAIL");
    expect(status(evaluateFinanceRelease({ manifest }), "correction_schema")).toBe("BLOCKED");
  }, 30000);
  it("detects missing or disabled reversal and mode triggers on the migrated schema", async () => {
    await db.exec(`CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text NOT NULL,"isClosed" boolean,"updatedAt" timestamp DEFAULT now(),"reservationId" text,UNIQUE(id,"hotelId"));
      CREATE TABLE "FolioItem" (id text PRIMARY KEY,"folioId" text,total numeric(10,2),quantity int,"unitPrice" numeric(10,2),"taxRate" numeric(5,2),type text,description text);
      CREATE TABLE "Payment" (id text PRIMARY KEY,"hotelId" text,"folioId" text,"paymentMethodId" text,amount numeric(10,2),reference text,"reversalOfId" text,"reversalReason" text,status text,"cashierId" text,"idempotencyKey" text,"requestFingerprint" text);
      CREATE TABLE "HotelMembership" ("hotelId" text,"userId" text,status text,role text);
      CREATE TABLE "PaymentMethod" (id text,"hotelId" text,"isActive" boolean);
      CREATE TABLE "Reservation" (id text PRIMARY KEY,"hotelId" text,"guestId" text,status text,"updatedAt" timestamp DEFAULT now());
      CREATE TABLE "AuditLog" ("hotelId" text,"userId" text,action text,entity text,"entityId" text,metadata jsonb);`);
    for (const file of ["20261118120000_closed_folio_corrections", "20261121120000_payment_reversal_integrity", "20261122120000_folio_correction_reversal_exclusion", "20261123120000_closed_adjustment_evidence", "20261124120000_correction_capacity_reservations", "20261125120000_closed_folio_immutability", "20261126120000_closed_folio_insertion_control", "20261127120000_closed_folio_settlement_control", "20261128120000_closed_folio_correction_balance_control", "20261129120000_checkout_evidence_control"]) {
      await db.exec(readFileSync(`prisma/migrations/${file}/migration.sql`, "utf8"));
    }
    const history = async () => Object.values((await db.query(financeHistorySql())).rows[0] as object)[0] as Record<string, number>;
    const clean = await history();
    expect(Object.values(clean)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(status(evaluateFinanceRelease({ manifest, historyCounts: clean }), "financial_history_preflight")).toBe("PASS");
    expect(status(evaluateFinanceRelease({ manifest }), "financial_history_preflight")).toBe("BLOCKED");
    await db.exec(`INSERT INTO "User" VALUES ('manager');
      INSERT INTO "Folio" (id,"hotelId","isClosed") VALUES ('corrected','h1',false);
      INSERT INTO "FolioItem" (id,"folioId",total,quantity,"unitPrice","taxRate",type,description) VALUES
        ('source','corrected',100,1,100,0,'ROOM_CHARGE','Charge'),
        ('posting','corrected',-10,1,10,0,'DISCOUNT','Closed folio correction: Test reason');
      UPDATE "Folio" SET "isClosed"=true WHERE id='corrected';
      ALTER TABLE "FolioAdjustment" DISABLE TRIGGER USER;
      INSERT INTO "FolioAdjustment" (id,"hotelId","folioId","sourceItemId","postingItemId",amount,reason,"actorId","idempotencyKey","requestFingerprint")
        VALUES ('adjust','h1','corrected','source','posting',-10,'Test reason','manager','key1','${"a".repeat(64)}');
      SET CONSTRAINTS ALL IMMEDIATE;
      ALTER TABLE "FolioAdjustment" ENABLE TRIGGER USER;
      INSERT INTO "FolioCorrectionCapacity" VALUES ('h1','corrected','source',100,10);
      INSERT INTO "FolioFinancialMode" VALUES ('h1','corrected','CORRECTION');
      INSERT INTO "AuditLog" ("hotelId","userId",action,entity,"entityId",metadata) VALUES
        ('h1','manager','CLOSED_FOLIO_ADJUSTED','FolioAdjustment','adjust',
          '{"folioId":"corrected","sourceItemId":"source","postingItemId":"posting","direction":"REDUCE_DEBT","amount":"-10.00","reason":"Test reason","balanceBefore":"100.00","balanceAfter":"90.00"}');`);
    expect(Object.values(await history())).toEqual([0, 0, 0, 0, 0, 0]);
    await db.exec(`UPDATE "AuditLog" SET metadata=jsonb_set(metadata, '{balanceAfter}', '"not numeric"') WHERE "entityId"='adjust'`);
    expect((await history()).correction_audits).toBe(1);
    await db.exec(`UPDATE "AuditLog" SET metadata=jsonb_set(metadata, '{balanceAfter}', '"90.00"') WHERE "entityId"='adjust'`);
    expect((await history()).correction_audits).toBe(0);
    await db.exec(`INSERT INTO "Folio" (id,"hotelId","isClosed") VALUES ('history','h1',false);
      INSERT INTO "FolioItem" (id,"folioId",total) VALUES ('history-source','history',100);
      UPDATE "Folio" SET "isClosed"=true WHERE id='history';
      INSERT INTO "FolioCorrectionCapacity" VALUES ('h1','history','history-source',100,10);
      ALTER TABLE "Payment" DISABLE TRIGGER USER;
      INSERT INTO "Payment" (id,"hotelId","folioId",amount,"reversalOfId",status,"cashierId") VALUES ('bad-reversal','h1','history',-5,'missing','COMPLETED','actor');
      ALTER TABLE "Payment" ENABLE TRIGGER USER;`);
    const corrupt = await history();
    expect(corrupt.capacity_mismatches).toBe(1);
    expect(corrupt.invalid_reversals).toBe(1);
    expect(corrupt.reversal_audits).toBe(1);
    expect(corrupt.mode_mismatches).toBe(1);
    expect(status(evaluateFinanceRelease({ manifest, historyCounts: corrupt }), "financial_history_preflight")).toBe("FAIL");
    let data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "reversal_and_mode_triggers")).toBe("PASS");
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "correction_evidence_and_capacity_triggers")).toBe("PASS");
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "closed_folio_immutability_triggers")).toBe("PASS");
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "closed_folio_insertion_control")).toBe("PASS");
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "financial_function_definitions")).toBe("PASS");
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "closed_folio_settlement_trigger")).toBe("PASS");
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "checkout_evidence_triggers")).toBe("PASS");
    await db.exec('ALTER TABLE "Reservation" DISABLE TRIGGER "Reservation_checkout_requires_evidence"');
    data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "checkout_evidence_triggers")).toBe("FAIL");
    await db.exec('ALTER TABLE "Reservation" ENABLE TRIGGER "Reservation_checkout_requires_evidence"');
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "correction_settlement_coordination")).toBe("PASS");
    await db.exec('ALTER TABLE "FolioAdjustment" DISABLE TRIGGER "FolioAdjustment_00_guard_balance"');
    data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "correction_settlement_coordination")).toBe("FAIL");
    await db.exec('ALTER TABLE "FolioAdjustment" ENABLE TRIGGER "FolioAdjustment_00_guard_balance"');
    await db.exec('ALTER TABLE "Payment" DISABLE TRIGGER "Payment_closed_folio_guard"');
    data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "closed_folio_settlement_trigger")).toBe("FAIL");
    await db.exec('ALTER TABLE "Payment" ENABLE TRIGGER "Payment_closed_folio_guard"');
    await db.exec(`CREATE OR REPLACE FUNCTION "guard_closed_folio_item_insert"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$`);
    data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "closed_folio_insertion_control")).toBe("PASS");
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "financial_function_definitions")).toBe("FAIL");
    // Restoring source is insufficient if security attributes have changed.
    const expected = readFileSync("prisma/migrations/20261126120000_closed_folio_insertion_control/migration.sql", "utf8").match(/CREATE FUNCTION "guard_closed_folio_item_insert"[\s\S]*?END \$\$;/)?.[0];
    if (!expected) throw new Error("Missing function fixture");
    await db.exec(expected.replace("CREATE FUNCTION", "CREATE OR REPLACE FUNCTION"));
    await db.exec('ALTER FUNCTION "guard_closed_folio_item_insert"() SECURITY DEFINER');
    data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "financial_function_definitions")).toBe("FAIL");
    await db.exec('ALTER FUNCTION "guard_closed_folio_item_insert"() SECURITY INVOKER');
    data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "financial_function_definitions")).toBe("PASS");
    await db.exec('ALTER TABLE "FolioItem" DISABLE TRIGGER "FolioItem_closed_insert_guard"');
    data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "closed_folio_insertion_control")).toBe("FAIL");
    await db.exec('ALTER TABLE "FolioItem" DISABLE TRIGGER "FolioItem_closed_immutable"');
    data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "closed_folio_immutability_triggers")).toBe("FAIL");
    await db.exec('ALTER TABLE "FolioAdjustment" DISABLE TRIGGER "FolioAdjustment_reserve_capacity"');
    data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "correction_evidence_and_capacity_triggers")).toBe("FAIL");
    await db.exec('ALTER TABLE "Payment" DISABLE TRIGGER "Payment_reversal_validate"');
    data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, correctionCatalog: data.correctionCatalog }), "reversal_and_mode_triggers")).toBe("FAIL");
    expect(status(evaluateFinanceRelease({ manifest }), "reversal_and_mode_triggers")).toBe("BLOCKED");
  }, 30000);
  it("recognizes validated core numeric constraints and rejects missing checks", async () => {
    await db.exec(`CREATE TABLE "Folio" (id text PRIMARY KEY, "hotelId" text NOT NULL, UNIQUE(id,"hotelId"));
      CREATE TABLE "FolioItem" (id text PRIMARY KEY, "folioId" text NOT NULL, "unitPrice" numeric(10,2), "taxRate" numeric(5,2), total numeric(10,2));
      CREATE TABLE "Payment" (amount numeric(10,2)); CREATE TABLE "Order" (total numeric(10,2));
      CREATE TABLE "OrderItem" ("unitPrice" numeric(10,2), total numeric(10,2));
      CREATE TABLE "Expense" (amount numeric(10,2)); CREATE TABLE "Reservation" (discount numeric(10,2));`);
    await db.exec(readFileSync("prisma/migrations/20261118120000_closed_folio_corrections/migration.sql", "utf8"));
    await db.exec(readFileSync("prisma/migrations/20261120120000_financial_numeric_guards/migration.sql", "utf8"));
    let data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, numericCatalog: data.numericCatalog }), "core_financial_numeric_constraints")).toBe("PASS");
    await db.exec('ALTER TABLE "Payment" DROP CONSTRAINT "Payment_finite_amount_check"');
    data = await snapshot();
    expect(status(evaluateFinanceRelease({ manifest, numericCatalog: data.numericCatalog }), "core_financial_numeric_constraints")).toBe("FAIL");
    expect(status(evaluateFinanceRelease({ manifest }), "core_financial_numeric_constraints")).toBe("BLOCKED");
  }, 30000);
  it("detects cross-tenant and NaN legacy rows and rejects malformed or unavailable evidence", async () => {
    await db.exec(`INSERT INTO "SubscriptionInvoice" (id,"hotelId","subscriptionId","invoiceNumber","planId","planName",subtotal,"periodStartsAt","periodEndsAt","updatedAt") VALUES ('bad','h1','s2','n','p','plan','NaN',now(),now(),now())`);
    const data = await snapshot();
    expect(data.invoiceCounts.cross_tenant_rows).toBe(1); expect(data.invoiceCounts.subtotal_nan_rows).toBe(1);
    const report = evaluateFinanceRelease({ manifestOk: false, manifest, ledger: [], catalog: data.catalog, invoiceCounts: data.invoiceCounts });
    expect(status(report, "invoice_data")).toBe("FAIL");
    expect(status(report, "migration_files")).toBe("FAIL");
    expect(status(report, "migration_ledger")).toBe("BLOCKED");
    expect(status(evaluateFinanceRelease({ manifest, invoiceCounts: {} }), "invoice_data")).toBe("BLOCKED");
  }, 30000);
});

describe("financial release check CLI", () => {
  it("offline mode never claims release approval", () => {
    const result = spawnSync(process.execPath, ["scripts/finance-release-check.mjs", "--offline", "--json"], { encoding: "utf8" });
    expect(result.status).toBe(1); expect(JSON.parse(result.stdout).verdict).toBe("BLOCKED");
  });
  it("refuses unknown flags and unsafe targets without leaking credentials", () => {
    const unsafe = "postgresql://postgres:super-secret@remote.example/postgres";
    const env = { ...process.env, DIRECT_URL: unsafe, SAAS_ENVIRONMENT: "saas", SAAS_DATABASE_IDENTIFIER: "not-target" };
    for (const args of [[], ["--approve"]]) {
      const result = spawnSync(process.execPath, ["scripts/finance-release-check.mjs", ...args], { encoding: "utf8", env });
      expect(result.status).toBe(2); expect(result.stderr).not.toContain("super-secret");
    }
  });
});
