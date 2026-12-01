import { PGlite } from "@electric-sql/pglite";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { evaluateFinanceRuntime, FINANCE_RUNTIME_SQL } from "@/scripts/finance-runtime-role-check.mjs";
const names = ["Folio", "FolioItem", "Payment", "Reservation", "AuditLog", "FolioAdjustment", "FolioFinancialMode", "FolioCorrectionCapacity", "Order", "OrderItem", "Expense", "Subscription", "SubscriptionInvoice", "InventoryItem", "StockMovement", "ReservationPriceSnapshot", "ReservationPriceChange", "_prisma_migrations"];
function data() {
  return { readOnly:"on", runtimeRole:"runtime", sessionRole:"runtime", replicationRole:"origin", schemaCreate:false, schemaOwner:false, databaseOwner:false, functionOwner:false, riskyRoles:[], executableDefiners:[], tables:names.map(name => ({ name, exists:true, owner:false, select:true, insert:name !== "_prisma_migrations", update:["Folio","FolioItem","Payment","Reservation"].includes(name), delete:false, truncate:false, trigger:false })) };
}
const status = (report: ReturnType<typeof evaluateFinanceRuntime>, id: string) => report.checks.find((c: { id: string }) => c.id===id)?.status;
describe("financial runtime role inspection", () => {
  it("never claims actor authentication just because selected grants look restricted", () => {
    const report = evaluateFinanceRuntime(data());
    expect(status(report,"runtime_administration_boundary")).toBe("PASS");
    expect(status(report,"audit_and_ledger_privileges")).toBe("PASS");
    expect(status(report,"authenticated_financial_writer")).toBe("BLOCKED"); expect(report.verdict).toBe("BLOCKED");
  });
  it("includes direct writers beyond folios in its blocked authorization evidence", () => {
    const x = data();
    for (const table of x.tables) { table.insert = false; table.update = false; }
    x.tables.find(t => t.name === "Expense")!.update = true;
    const check = evaluateFinanceRuntime(x).checks.find((c: {id:string}) => c.id === "authenticated_financial_writer");
    expect(check?.status).toBe("BLOCKED"); expect(check?.detail).toContain("Expense");
  });
  it("fails closed on privilege escalation, ownership and audit or ledger mutation", () => {
    for (const change of [(x:any)=>x.riskyRoles.push("owner"),(x:any)=>x.schemaCreate=true,(x:any)=>x.schemaOwner=true,(x:any)=>x.databaseOwner=true,(x:any)=>x.functionOwner=true,(x:any)=>x.executableDefiners.push("danger"),(x:any)=>x.replicationRole="replica",(x:any)=>x.sessionRole="other",(x:any)=>x.tables[0].owner=true]) {
      const x=data(); change(x); expect(status(evaluateFinanceRuntime(x),"runtime_administration_boundary")).toBe("FAIL");
    }
    for (const [name,property] of [["AuditLog","update"],["AuditLog","delete"],["AuditLog","truncate"],["AuditLog","trigger"],["_prisma_migrations","insert"],["_prisma_migrations","update"]]) {
      const x=data(); (x.tables.find(t=>t.name===name) as any)[property]=true;
      expect(status(evaluateFinanceRuntime(x),"audit_and_ledger_privileges")).toBe("FAIL");
    }
  });
  it("blocks missing, malformed and non-read-only evidence", () => {
    const x=data(); x.tables.pop(); expect(evaluateFinanceRuntime(x).verdict).toBe("BLOCKED");
    const missing=data(); (missing.tables[0] as any).exists=false;
    expect(status(evaluateFinanceRuntime(missing),"financial_tables")).toBe("BLOCKED");
    const rw=data(); rw.readOnly="off"; expect(status(evaluateFinanceRuntime(rw),"runtime_observation")).toBe("BLOCKED");
  });
  it("runs the actual catalog query in a read-only PostgreSQL transaction", async () => {
    const db=new PGlite();
    try {
      for (const n of names) await db.exec(`CREATE TABLE "${n}" (id text PRIMARY KEY)`);
      await db.exec("BEGIN READ ONLY");
      const result = await db.query<{ assessment: any }>(FINANCE_RUNTIME_SQL);
      const report = evaluateFinanceRuntime(result.rows[0].assessment);
      expect(status(report,"financial_tables")).toBe("PASS");
      expect(status(report,"runtime_administration_boundary")).toBe("FAIL");
      expect(status(report,"authenticated_financial_writer")).toBe("BLOCKED");
      await db.exec("ROLLBACK");
    } finally { await db.close(); }
  },30000);
  it("observes PUBLIC, inherited privileges and executable security-definer functions under a restricted role", async () => {
    const db=new PGlite();
    try {
      for (const n of names) await db.exec(`CREATE TABLE "${n}" (id text PRIMARY KEY)`);
      await db.exec(`REVOKE CREATE ON SCHEMA public FROM PUBLIC;
        CREATE ROLE finance_test_parent NOLOGIN;
        CREATE ROLE finance_test_runtime NOLOGIN;
        GRANT finance_test_parent TO finance_test_runtime;
        GRANT USAGE ON SCHEMA public TO finance_test_runtime;
        GRANT SELECT, INSERT, UPDATE ON "Payment" TO finance_test_parent;
        GRANT SELECT, INSERT ON "AuditLog" TO finance_test_runtime;
        CREATE FUNCTION financial_test_definer() RETURNS integer LANGUAGE sql SECURITY DEFINER AS 'SELECT 1';
        SET ROLE finance_test_runtime; BEGIN READ ONLY;`);
      const result=await db.query<{assessment:any}>(FINANCE_RUNTIME_SQL);
      const actual=result.rows[0].assessment;
      const payment=actual.tables.find((t:any)=>t.name==="Payment");
      expect(payment.insert).toBe(true); expect(payment.update).toBe(true); expect(payment.owner).toBe(false);
      expect(actual.executableDefiners).toContain("financial_test_definer");
      expect(actual.runtimeRole).not.toBe(actual.sessionRole);
      expect(status(evaluateFinanceRuntime(actual),"runtime_administration_boundary")).toBe("FAIL");
      expect(status(evaluateFinanceRuntime(actual),"authenticated_financial_writer")).toBe("BLOCKED");
      await db.exec("ROLLBACK; RESET ROLE");
    } finally { await db.close(); }
  },30000);

  it("refuses unsafe CLI targets without leaking the supplied secret", () => {
    const secret="do-not-print-runtime-test-secret";
    const env = { ...process.env, SAAS_ENVIRONMENT:"saas", SAAS_DATABASE_IDENTIFIER:"hotel_saas_test_roles46",
      DATABASE_URL:`postgresql://user:${secret}@127.0.0.1:55444/hotel_saas_test_roles46?host=bad`, DIRECT_URL:"" };
    const result = spawnSync(process.execPath,["scripts/finance-runtime-role-check.mjs","--connect"],{env,encoding:"utf8"});
    expect(result.status).toBe(2); expect(result.stderr).not.toContain(secret);
    expect(result.stderr).toMatch(/could not safely verify/i);
    const bad = spawnSync(process.execPath,["scripts/finance-runtime-role-check.mjs","--ignore-safety"],{env,encoding:"utf8"});
    expect(bad.status).toBe(2); expect(bad.stderr).not.toContain(secret);
  });

});
