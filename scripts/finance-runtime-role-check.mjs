#!/usr/bin/env node
/** Inspect the effective role of the actual runtime connection. No privileges,
 * roles, configuration or data are changed. This does not authenticate actors. */
import { pathToFileURL } from "node:url";
import pg from "pg";
import { loadEnvFiles } from "./env-file.mjs";
import { assertDatabaseTarget } from "./database-target-safety.mjs";
import { sanitiseForPgTools } from "./pg-url.mjs";
import { assertNoLibpqTargetOverrides } from "./rehearsal-target-safety.mjs";

// The complete set is deliberate: a missing post-migration table is unknown,
// not evidence that a role is safe. Privileges are effective, including PUBLIC.
const financialTables = ["Folio", "FolioItem", "Payment", "Reservation", "FolioAdjustment", "FolioFinancialMode", "FolioCorrectionCapacity", "Order", "OrderItem", "Expense", "Subscription", "SubscriptionInvoice", "InventoryItem", "StockMovement", "ReservationPriceSnapshot", "ReservationPriceChange"];
const tables = [...financialTables, "AuditLog", "_prisma_migrations"];
export const FINANCE_RUNTIME_SQL = `SELECT json_build_object(
  'readOnly',current_setting('transaction_read_only'), 'runtimeRole',current_user, 'sessionRole',session_user,
  'replicationRole',current_setting('session_replication_role'),
  'schemaCreate',has_schema_privilege(current_user,'public','CREATE'),
  'schemaOwner',pg_has_role(current_user,(SELECT nspowner FROM pg_namespace WHERE nspname='public'),'MEMBER'),
  'databaseOwner',pg_has_role(current_user,(SELECT datdba FROM pg_database WHERE datname=current_database()),'MEMBER'),
  'functionOwner',EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND pg_has_role(current_user,p.proowner,'MEMBER')),
  'riskyRoles',COALESCE((SELECT json_agg(r.rolname ORDER BY r.rolname) FROM pg_roles r
    WHERE pg_has_role(current_user,r.oid,'MEMBER') AND
      (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)), '[]'::json),
  'executableDefiners',COALESCE((SELECT json_agg(p.proname ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prosecdef AND has_function_privilege(current_user,p.oid,'EXECUTE')), '[]'::json),
  'tables', (SELECT json_agg(json_build_object('name',q.name,'exists',c.oid IS NOT NULL,
    'owner',CASE WHEN c.oid IS NULL THEN NULL ELSE pg_has_role(current_user,c.relowner,'MEMBER') END,
    'select',CASE WHEN c.oid IS NULL THEN NULL ELSE has_table_privilege(current_user,c.oid,'SELECT') END,
    'insert',CASE WHEN c.oid IS NULL THEN NULL ELSE has_table_privilege(current_user,c.oid,'INSERT') OR has_any_column_privilege(current_user,c.oid,'INSERT') END,
    'update',CASE WHEN c.oid IS NULL THEN NULL ELSE has_table_privilege(current_user,c.oid,'UPDATE') OR has_any_column_privilege(current_user,c.oid,'UPDATE') END,
    'delete',CASE WHEN c.oid IS NULL THEN NULL ELSE has_table_privilege(current_user,c.oid,'DELETE') END,
    'truncate',CASE WHEN c.oid IS NULL THEN NULL ELSE has_table_privilege(current_user,c.oid,'TRUNCATE') END,
    'trigger',CASE WHEN c.oid IS NULL THEN NULL ELSE has_table_privilege(current_user,c.oid,'TRIGGER') END) ORDER BY q.name)
    FROM unnest(ARRAY[${tables.map(t => `'${t}'`).join(",")}]) AS q(name)
    LEFT JOIN pg_namespace n ON n.nspname='public' LEFT JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=q.name AND c.relkind IN ('r','p'))
) AS assessment`;

export function evaluateFinanceRuntime(data) {
  const checks = [];
  const add = (id, status, detail) => checks.push({ id, status, detail });
  const wellFormed = data && data.readOnly === "on" && typeof data.runtimeRole === "string" && typeof data.sessionRole === "string" && typeof data.replicationRole === "string" && typeof data.schemaCreate === "boolean" && typeof data.schemaOwner === "boolean" && typeof data.databaseOwner === "boolean" && typeof data.functionOwner === "boolean" && Array.isArray(data.riskyRoles) && data.riskyRoles.every(x => typeof x === "string") && Array.isArray(data.executableDefiners) && data.executableDefiners.every(x => typeof x === "string") && Array.isArray(data.tables) && tables.every(name => data.tables.filter(t => t?.name === name).length === 1) && data.tables.length === tables.length && data.tables.every(t => typeof t.exists === "boolean" && (!t.exists || [t.owner,t.select,t.insert,t.update,t.delete,t.truncate,t.trigger].every(v => typeof v === "boolean")));
  if (!wellFormed) return { verdict: "BLOCKED", checks: [{ id: "runtime_observation", status: "BLOCKED", detail: "A complete server-confirmed read-only runtime observation is unavailable." }] };
  const missing = data.tables.filter(t => !t.exists).map(t => t.name);
  add("financial_tables", missing.length ? "BLOCKED" : "PASS", missing.length ? `Required tables are missing: ${missing.join(", ")}` : "Selected financial tables are present.");
  const owner = data.tables.filter(t => t.exists && t.owner).map(t => t.name);
  const danger = data.riskyRoles.length || data.schemaCreate || data.schemaOwner || data.databaseOwner || data.functionOwner || owner.length || data.executableDefiners.length || data.runtimeRole !== data.sessionRole || data.replicationRole !== "origin";
  add("runtime_administration_boundary", danger ? "FAIL" : "PASS", danger ? "Runtime can administer, own, assume, bypass triggers, or execute unreviewed security-definer functions; inspect grants and memberships." : "Selected administration and bypass checks passed; other schemas and external roles remain unverified.");
  const audit = data.tables.find(t => t.name === "AuditLog");
  const ledger = data.tables.find(t => t.name === "_prisma_migrations");
  add("audit_and_ledger_privileges", !audit.exists || !ledger.exists ? "BLOCKED" : audit.select && audit.insert && !audit.update && !audit.delete && !audit.truncate && !audit.trigger && !ledger.insert && !ledger.update && !ledger.delete && !ledger.truncate && !ledger.trigger ? "PASS" : "FAIL", "Audit must be append-only for runtime and the migration ledger must not be writable; this does not authenticate audit actors.");
  const writable = data.tables.filter(t => t.exists && financialTables.includes(t.name) && (t.insert || t.update || t.delete)).map(t => t.name);
  add("authenticated_financial_writer", "BLOCKED", writable.length ? `Direct financial writes are effective on: ${writable.join(", ")}. The shared runtime identity cannot establish an authenticated end-user merely from a supplied actor ID.` : "No verified end-user-bound database authorization mechanism is configured; absence of direct writes alone does not prove usable or secure application writes.");
  add("deployed_runtime_identity", "BLOCKED", "This connection alone cannot establish that all deployed application instances and pools use the inspected role.");
  return { verdict: "BLOCKED", checks };
}

async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== "--connect") throw new Error("Usage: finance-runtime-role-check.mjs --connect");
  loadEnvFiles();
  assertDatabaseTarget({ environment: process.env.SAAS_ENVIRONMENT, identifier: process.env.SAAS_DATABASE_IDENTIFIER, databaseUrl: process.env.DATABASE_URL, directUrl: process.env.DIRECT_URL, requireDirectUrl: "remote" });
  assertNoLibpqTargetOverrides(new URL(process.env.DATABASE_URL));
  const client = new pg.Client({ connectionString: sanitiseForPgTools(process.env.DATABASE_URL), connectionTimeoutMillis: 10000 });
  try {
    await client.connect(); await client.query("BEGIN READ ONLY");
    const { rows } = await client.query(FINANCE_RUNTIME_SQL);
    const report = evaluateFinanceRuntime(rows[0]?.assessment);
    await client.query("ROLLBACK");
    console.log(JSON.stringify(report, null, 2));
    if (report.verdict !== "PASS") process.exitCode = 1;
  } finally { await client.end(); }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main().catch(() => {
  console.error("Runtime role inspection could not safely verify the configured target. No authorization or release approval was granted.");
  process.exitCode = 2;
});
