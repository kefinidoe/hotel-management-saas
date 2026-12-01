#!/usr/bin/env node
/** Read-only financial release checks. A passing individual check never proves
 * the entire product safe; unknown evidence fails closed. No DB mutation, no
 * migrations, no provider dispatch, and no ability to override missing gates. */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertDatabaseTarget } from "./database-target-safety.mjs";
import { assertNoLibpqTargetOverrides } from "./rehearsal-target-safety.mjs";
import { readMigrations, readReleaseManifest, repoRoot, verifyReleaseManifest } from "./migration-ledger.mjs";
import { compareStartupLedger } from "./startup-ledger-check.mjs";
import { compareMigration34Catalog } from "./migration-34-catalog-check.mjs";
import { queryReadOnlyJson } from "./read-only-query.mjs";
import { resolvePsql } from "./psql.mjs";
import { sanitiseForPgTools } from "./pg-url.mjs";

const constraintRequirements = {
  SubscriptionInvoice_subscription_tenant_integrity_fkey: ["f", 'FOREIGN KEY ("subscriptionId", "hotelId") REFERENCES "Subscription"(id, "hotelId") ON UPDATE RESTRICT ON DELETE RESTRICT'],
  SubscriptionInvoice_amounts_finite_integrity_check: ["c", `CHECK (subtotal <> 'NaN'::numeric AND "taxAmount" <> 'NaN'::numeric AND amount <> 'NaN'::numeric AND "amountPaid" <> 'NaN'::numeric)`],
};
const numericRequirements = {
  FolioItem_finite_financial_values_check: ["FolioItem", `CHECK ((("unitPrice" <> 'NaN'::numeric) AND ("taxRate" <> 'NaN'::numeric) AND (total <> 'NaN'::numeric)))`],
  Payment_finite_amount_check: ["Payment", `CHECK ((amount <> 'NaN'::numeric))`],
  Order_finite_total_check: ["Order", `CHECK ((total <> 'NaN'::numeric))`],
  OrderItem_finite_financial_values_check: ["OrderItem", `CHECK ((("unitPrice" <> 'NaN'::numeric) AND (total <> 'NaN'::numeric)))`],
  Expense_finite_amount_check: ["Expense", `CHECK ((amount <> 'NaN'::numeric))`],
  Reservation_finite_discount_check: ["Reservation", `CHECK (((discount IS NULL) OR (discount <> 'NaN'::numeric)))`],
};
// Bodies are extracted from the checked-in migration, never inferred from the
// inspected database. The migration manifest check is a separate prerequisite.
const functionMigrations = {
  reject_folio_adjustment_mutation: "20261118120000_closed_folio_corrections",
  protect_folio_adjustment_items: "20261118120000_closed_folio_corrections",
  protect_completed_payment_financial_identity: "20261121120000_payment_reversal_integrity",
  validate_new_payment_reversal: "20261121120000_payment_reversal_integrity",
  require_payment_reversal_audit: "20261121120000_payment_reversal_integrity",
  protect_folio_financial_mode: "20261122120000_folio_correction_reversal_exclusion",
  claim_folio_financial_mode: "20261122120000_folio_correction_reversal_exclusion",
  reject_payment_truncate: "20261122120000_folio_correction_reversal_exclusion",
  validate_closed_adjustment_evidence: "20261123120000_closed_adjustment_evidence",
  require_new_correction_manager: "20261123120000_closed_adjustment_evidence",
  require_closed_adjustment_evidence: "20261123120000_closed_adjustment_evidence",
  protect_folio_correction_capacity: "20261124120000_correction_capacity_reservations",
  reserve_folio_correction_capacity: "20261124120000_correction_capacity_reservations",
  protect_closed_folio_identity: "20261125120000_closed_folio_immutability",
  protect_closed_folio_items: "20261125120000_closed_folio_immutability",
  guard_closed_folio_item_insert: "20261126120000_closed_folio_insertion_control",
  guard_closed_folio_payment: "20261127120000_closed_folio_settlement_control",
  guard_closed_folio_correction_balance: "20261128120000_closed_folio_correction_balance_control",
  serialize_folio_payment_balance: "20261128120000_closed_folio_correction_balance_control",
  protect_checked_out_reservation: "20261129120000_checkout_evidence_control",
  require_checkout_financial_evidence: "20261129120000_checkout_evidence_control",
  guard_checked_out_folio_association: "20261129120000_checkout_evidence_control",
};
function expectedFunctionBodies() {
  return Object.entries(functionMigrations).map(([name, migration]) => {
    const sql = readFileSync(resolve(repoRoot, "prisma/migrations", migration, "migration.sql"), "utf8");
    const matches = [...sql.matchAll(new RegExp(`CREATE FUNCTION "${name}"\\(([^)]*)\\) RETURNS (trigger|void)\\s+LANGUAGE plpgsql AS \\$\\$([\\s\\S]*?)\\$\\$;`, "g"))];
    if (matches.length !== 1) throw new Error(`Expected function definition missing or ambiguous: ${name}`);
    return { name, args: name === "validate_closed_adjustment_evidence" ? "text" : "", result: matches[0][2], source: matches[0][3] };
  });
}
const sha256 = source => createHash("sha256").update(source).digest("hex");

const countKeys = ["orphan_subscription_rows", "cross_tenant_rows", "subtotal_nan_rows", "tax_nan_rows", "amount_nan_rows", "paid_nan_rows"];

export function evaluateFinanceRelease({ manifestOk, registry, catalog, invoiceCounts, correctionCatalog, numericCatalog, historyCounts, ledger, manifest } = {}) {
  const checks = [];
  const add = (id, status, detail) => checks.push({ id, status, detail });
  add("migration_files", manifestOk === true ? "PASS" : "FAIL", manifestOk === true ? "Release manifest matches migration files." : "Missing, mismatched, or unsafe migration files.");
  try { compareStartupLedger(manifest, ledger); add("migration_ledger", "PASS", "Ledger checksums and completion match the release manifest."); }
  catch { add("migration_ledger", "BLOCKED", "Ledger is absent, unavailable, incomplete, or inconsistent."); }
  const reviewComplete = registry?.independent_review_status === "APPROVED" && registry?.status === "COMPLETE" &&
    Array.isArray(registry.migrations) && registry.migrations.length === manifest?.migrations?.length &&
    registry.migrations.every(m => m.coverage_status === "COMPLETE") && Array.isArray(registry.effects) && registry.effects.length > 0 &&
    registry.effects.every(e => e.verification_status === "VERIFIED" && e.reviewer_status === "INDEPENDENTLY APPROVED");
  // No reviewed approval-evidence format/verification is implemented. Text labels
  // alone are not evidence; keep this blocked even if all fields are changed.
  add("migration_review", "BLOCKED", reviewComplete ? "Registry labels require independently verifiable review evidence." : "Migration effect inventory and independent review remain incomplete.");
  if (!catalog) {
    add("invoice_schema", "BLOCKED", "Migration 34 catalog could not be read.");
    add("invoice_all_writer_constraints", "BLOCKED", "Invoice constraint definitions could not be read.");
  } else {
    const result = compareMigration34Catalog(catalog);
    add("invoice_schema", result.selectedEffectsMatch ? "PASS" : "FAIL", result.selectedEffectsMatch ? "Selected migration 34 catalog properties match." : `Selected schema mismatch: ${result.problems.join("; ")}`);
    const missing = Object.entries(constraintRequirements).filter(([name, [type, definition]]) => {
      const matches = (catalog.constraints ?? []).filter(c => c.name === name);
      const c = matches[0];
      return matches.length !== 1 || c.type !== type || c.definition !== definition || c.validated !== true || c.deferrable !== false || c.initiallyDeferred !== false ||
        (type === "f" && (c.referencedSchema !== "public" || c.referencedTable !== "Subscription"));
    }).map(([name]) => name);
    add("invoice_all_writer_constraints", missing.length ? "FAIL" : "PASS", missing.length ? `Missing or incompatible constraints: ${missing.join(", ")}` : "Selected invoice tenant and finite-value constraints are validated.");
  }
  if (!correctionCatalog || typeof correctionCatalog.tablePresent !== "boolean" || !Array.isArray(correctionCatalog.triggers)) {
    add("correction_schema", "BLOCKED", "Correction table and trigger metadata are unavailable.");
  } else {
    const expected = [
      ["FolioAdjustment_immutable", "FolioAdjustment", "reject_folio_adjustment_mutation"],
      ["FolioItem_corrected_immutable", "FolioItem", "protect_folio_adjustment_items"],
    ];
    const ok = correctionCatalog.tablePresent && expected.every(([name, table, fn]) => {
      const matches = correctionCatalog.triggers.filter(t => t.name === name && t.table === table && t.function === fn && t.functionSchema === "public" && t.enabled === "O" && t.rowLevel === true && t.before === true && t.update === true && t.delete === true && t.insert === false && t.truncate === false && t.internal === false);
      return matches.length === 1;
    });
    add("correction_schema", ok ? "PASS" : "FAIL", ok ? "Correction table and selected trigger metadata are present; function bodies and complete schema are not verified." : "Correction table or selected trigger metadata is missing or incompatible.");
  }
  if (!correctionCatalog || !Array.isArray(correctionCatalog.triggers)) {
    add("reversal_and_mode_triggers", "BLOCKED", "Payment and folio-mode trigger metadata are unavailable.");
  } else {
    const requirements = [
      ["Payment_completed_identity_immutable", "Payment", "protect_completed_payment_financial_identity", true, true, false, true, true, false, false],
      ["Payment_reversal_validate", "Payment", "validate_new_payment_reversal", true, true, true, true, false, false, false],
      ["Payment_reversal_requires_audit", "Payment", "require_payment_reversal_audit", true, false, true, false, false, true, true],
      ["Payment_claim_folio_financial_mode", "Payment", "claim_folio_financial_mode", true, true, true, false, false, false, false],
      ["FolioAdjustment_claim_financial_mode", "FolioAdjustment", "claim_folio_financial_mode", true, true, true, false, false, false, false],
      ["FolioFinancialMode_immutable", "FolioFinancialMode", "protect_folio_financial_mode", true, true, false, true, true, false, false],
      ["FolioFinancialMode_reject_truncate", "FolioFinancialMode", "protect_folio_financial_mode", false, true, false, false, false, false, false],
      ["Payment_reject_truncate", "Payment", "reject_payment_truncate", false, true, false, false, false, false, false],
    ];
    const missing = requirements.filter(([name, table, fn, rowLevel, before, insert, update, del, deferrable, deferred]) => {
      const matches = correctionCatalog.triggers.filter(t => t.name === name && t.table === table && t.function === fn && t.functionSchema === "public" && t.enabled === "O" && t.rowLevel === rowLevel && t.before === before && t.insert === insert && t.update === update && t.delete === del && t.truncate === !rowLevel && t.internal === false && t.deferrable === deferrable && t.deferred === deferred);
      return matches.length !== 1;
    }).map(([name]) => name);
    add("reversal_and_mode_triggers", missing.length ? "FAIL" : "PASS", missing.length ? `Missing or incompatible selected triggers: ${missing.join(", ")}` : "Selected reversal and financial-mode trigger metadata match; function bodies and authorization are not verified.");
  }
  if (!correctionCatalog || typeof correctionCatalog.capacityTablePresent !== "boolean" || !Array.isArray(correctionCatalog.triggers)) {
    add("correction_evidence_and_capacity_triggers", "BLOCKED", "Correction evidence and capacity metadata are unavailable.");
  } else {
    const requirements = [
      ["FolioAdjustment_require_manager", "FolioAdjustment", "require_new_correction_manager", true, true, true, false, false, false, false],
      ["FolioAdjustment_requires_evidence", "FolioAdjustment", "require_closed_adjustment_evidence", true, false, true, false, false, true, true],
      ["FolioAdjustment_reserve_capacity", "FolioAdjustment", "reserve_folio_correction_capacity", true, true, true, false, false, false, false],
      ["FolioCorrectionCapacity_immutable", "FolioCorrectionCapacity", "protect_folio_correction_capacity", true, true, false, true, true, false, false],
      ["FolioCorrectionCapacity_reject_truncate", "FolioCorrectionCapacity", "protect_folio_correction_capacity", false, true, false, false, false, false, false],
    ];
    const missing = requirements.filter(([name, table, fn, row, before, insert, update, del, deferrable, deferred]) => {
      const matches = correctionCatalog.triggers.filter(t => t.name === name && t.table === table && t.function === fn && t.functionSchema === "public" && t.enabled === "O" && t.rowLevel === row && t.before === before && t.insert === insert && t.update === update && t.delete === del && t.truncate === !row && t.internal === false && t.deferrable === deferrable && t.deferred === deferred);
      return matches.length !== 1;
    }).map(([name]) => name);
    const ok = correctionCatalog.capacityTablePresent && missing.length === 0;
    add("correction_evidence_and_capacity_triggers", ok ? "PASS" : "FAIL", ok ? "Selected correction evidence and capacity trigger metadata match; function bodies and privileges remain unverified." : `Capacity table or selected triggers missing or incompatible: ${missing.join(", ")}`);
  }
  if (!correctionCatalog || !Array.isArray(correctionCatalog.triggers)) {
    add("closed_folio_immutability_triggers", "BLOCKED", "Closed-folio trigger metadata are unavailable.");
  } else {
    const requirements = [["Folio_closed_identity_immutable", "Folio", "protect_closed_folio_identity"], ["FolioItem_closed_immutable", "FolioItem", "protect_closed_folio_items"]];
    const missing = requirements.filter(([name, table, fn]) => correctionCatalog.triggers.filter(t => t.name === name && t.table === table && t.function === fn && t.functionSchema === "public" && t.enabled === "O" && t.rowLevel === true && t.before === true && t.insert === false && t.update === true && t.delete === true && t.truncate === false && t.internal === false && t.deferrable === false && t.deferred === false).length !== 1).map(([name]) => name);
    add("closed_folio_immutability_triggers", missing.length ? "FAIL" : "PASS", missing.length ? `Missing or incompatible closed-folio triggers: ${missing.join(", ")}` : "Selected closed-folio update/delete trigger metadata match; insert guard and function bodies are checked separately.");
  }
  if (!correctionCatalog || !Array.isArray(correctionCatalog.triggers) || !Object.hasOwn(correctionCatalog, "postingConstraint")) {
    add("closed_folio_insertion_control", "BLOCKED", "Closed-folio insert guard and posting foreign key metadata are unavailable.");
  } else {
    const matches = correctionCatalog.triggers.filter(t => t.name === "FolioItem_closed_insert_guard" && t.table === "FolioItem" && t.function === "guard_closed_folio_item_insert" && t.functionSchema === "public" && t.enabled === "O" && t.rowLevel === true && t.before === true && t.insert === true && t.update === false && t.delete === false && t.truncate === false && t.internal === false && t.deferrable === false && t.deferred === false);
    const fk = correctionCatalog.postingConstraint;
    const expected = 'FOREIGN KEY ("postingItemId", "folioId") REFERENCES "FolioItem"(id, "folioId") ON UPDATE RESTRICT ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED';
    const ok = matches.length === 1 && fk && fk.type === "f" && fk.validated === true && fk.deferrable === true && fk.deferred === true && fk.referencedSchema === "public" && fk.definition === expected;
    add("closed_folio_insertion_control", ok ? "PASS" : "FAIL", ok ? "Selected insertion trigger and deferred posting FK metadata match; function body and runtime privileges remain unverified." : "Closed-folio insertion trigger or deferred posting FK is missing or incompatible.");
  }
  if (!correctionCatalog || !Array.isArray(correctionCatalog.triggers)) {
    add("closed_folio_settlement_trigger", "BLOCKED", "Closed-folio settlement trigger metadata is unavailable.");
  } else {
    const matches = correctionCatalog.triggers.filter(t => t.name === "Payment_closed_folio_guard" && t.table === "Payment" && t.function === "guard_closed_folio_payment" && t.functionSchema === "public" && t.enabled === "O" && t.rowLevel === true && t.before === true && t.insert === true && t.update === true && t.delete === false && t.truncate === false && t.internal === false && t.deferrable === false && t.deferred === false);
    add("closed_folio_settlement_trigger", matches.length === 1 ? "PASS" : "FAIL", matches.length === 1 ? "Selected settlement trigger metadata match; source is checked separately and database actors are not authenticated." : "Settlement trigger missing or incompatible.");
  }
  if (!correctionCatalog || !Array.isArray(correctionCatalog.triggers)) {
    add("correction_settlement_coordination", "BLOCKED", "Correction/settlement coordination trigger metadata is unavailable.");
  } else {
    const required = [["FolioAdjustment_00_guard_balance", "FolioAdjustment", "guard_closed_folio_correction_balance", false], ["Payment_00_serialize_balance", "Payment", "serialize_folio_payment_balance", true]];
    const missing = required.filter(([name, table, fn, update]) => correctionCatalog.triggers.filter(t => t.name === name && t.table === table && t.function === fn && t.functionSchema === "public" && t.enabled === "O" && t.rowLevel === true && t.before === true && t.insert === true && t.update === update && t.delete === false && t.truncate === false && t.internal === false && t.deferrable === false && t.deferred === false).length !== 1).map(([name]) => name);
    add("correction_settlement_coordination", missing.length ? "FAIL" : "PASS", missing.length ? `Missing or incompatible selected triggers: ${missing.join(", ")}` : "Selected correction/settlement coordination trigger metadata match; function source is checked separately.");
  }
  if (!correctionCatalog || !Array.isArray(correctionCatalog.triggers)) {
    add("checkout_evidence_triggers", "BLOCKED", "Checkout evidence trigger metadata is unavailable.");
  } else {
    const required = [["Reservation_checked_out_immutable", "Reservation", "protect_checked_out_reservation", true, true, true, true, false, false], ["Reservation_checkout_requires_evidence", "Reservation", "require_checkout_financial_evidence", false, false, true, false, true, true], ["Folio_checked_out_association_guard", "Folio", "guard_checked_out_folio_association", true, true, true, false, false, false]];
    const missing = required.filter(([name, table, fn, before, insert, update, del, deferrable, deferred]) => correctionCatalog.triggers.filter(t => t.name === name && t.table === table && t.function === fn && t.functionSchema === "public" && t.enabled === "O" && t.rowLevel === true && t.before === before && t.insert === insert && t.update === update && t.delete === del && t.truncate === false && t.internal === false && t.deferrable === deferrable && t.deferred === deferred).length !== 1).map(([name]) => name);
    add("checkout_evidence_triggers", missing.length ? "FAIL" : "PASS", missing.length ? `Missing or incompatible selected checkout triggers: ${missing.join(", ")}` : "Selected checkout trigger metadata match; source, privileges and authenticated actors are separate concerns.");
  }
  if (!correctionCatalog || !Array.isArray(correctionCatalog.functions)) {
    add("financial_function_definitions", "BLOCKED", "Financial function definitions could not be read.");
  } else {
    let mismatches;
    try {
      mismatches = expectedFunctionBodies().filter(expected => {
        const found = correctionCatalog.functions.filter(f => f.name === expected.name);
        if (found.length !== 1) return true;
        const f = found[0];
        return f.schema !== "public" || f.args !== expected.args || f.result !== expected.result || f.language !== "plpgsql" || f.kind !== "f" ||
          f.securityDefiner !== false || f.strict !== false || f.leakproof !== false || f.returnsSet !== false || f.parallel !== "u" || f.defaultArgs !== 0 || f.volatile !== "v" || f.config !== null ||
          typeof f.source !== "string" || sha256(f.source) !== sha256(expected.source);
      }).map(f => f.name);
      add("financial_function_definitions", mismatches.length ? "FAIL" : "PASS", mismatches.length ? `Missing or changed selected functions: ${mismatches.join(", ")}` : "Selected function source and execution attributes match migration files; search-path resolution, dependencies, ownership and privileges are not verified.");
    } catch {
      add("financial_function_definitions", "BLOCKED", "Expected migration function definitions could not be safely loaded.");
    }
  }
  if (!Array.isArray(numericCatalog)) {
    add("core_financial_numeric_constraints", "BLOCKED", "Core financial constraint metadata is unavailable.");
  } else {
    const missing = Object.entries(numericRequirements).filter(([name, [table, definition]]) => {
      const matches = numericCatalog.filter(c => c.name === name && c.table === table);
      return matches.length !== 1 || matches[0].definition !== definition || matches[0].type !== "c" || matches[0].validated !== true || matches[0].deferrable !== false;
    }).map(([name]) => name);
    add("core_financial_numeric_constraints", missing.length ? "FAIL" : "PASS", missing.length ? `Missing or incompatible finite-value checks: ${missing.join(", ")}` : "Selected core financial NaN checks are validated; other invariants are not verified.");
  }
  const validCounts = invoiceCounts && countKeys.every(k => Number.isSafeInteger(invoiceCounts[k]) && invoiceCounts[k] >= 0);
  add("invoice_data", !validCounts ? "BLOCKED" : countKeys.some(k => invoiceCounts[k] !== 0) ? "FAIL" : "PASS", !validCounts ? "Aggregate invoice preflight was unavailable or malformed." : countKeys.some(k => invoiceCounts[k] !== 0) ? "Aggregate preflight found invoice inconsistencies." : "No orphan, cross-tenant or non-finite invoice amounts observed.");
  const historyKeys = ["invalid_corrections", "correction_audits", "capacity_mismatches", "mode_mismatches", "invalid_reversals", "reversal_audits"];
  const historyValid = historyCounts && historyKeys.every(k => Number.isSafeInteger(historyCounts[k]) && historyCounts[k] >= 0);
  add("financial_history_preflight", !historyValid ? "BLOCKED" : historyKeys.some(k => historyCounts[k] !== 0) ? "FAIL" : "PASS", !historyValid ? "Historical correction and reversal aggregates are unavailable." : historyKeys.some(k => historyCounts[k] !== 0) ? `Historical evidence anomalies: ${historyKeys.filter(k => historyCounts[k] !== 0).map(k => `${k}=${historyCounts[k]}`).join(", ")}` : "Selected correction, capacity, reversal, mode and audit aggregates are consistent; this is not full accounting reconciliation.");
  // These are explicit, non-bypassable gates until the relevant production
  // evidence/integration is implemented. A local fixture or an env var cannot
  // turn an accounting decision or provider payout into evidence.
  add("historical_currency_and_accounting", "BLOCKED", "Transaction-level currency provenance and accounting reconciliation are not established.");
  add("all_writer_financial_controls", "BLOCKED", "Selected constraints and triggers do not establish all checkout, authorization, audit and financial invariants for every writer.");
  add("release_environment_verification", "BLOCKED", "Representative restore, deployed-image, production-role, concurrency and real-provider release evidence is not yet verifiable by this tool.");
  return { mode: "finance-release-check", verdict: checks.every(c => c.status === "PASS") ? "PASS" : "BLOCKED", checks,
    limitations: "Checks are read-only point-in-time observations. They cannot replace independent review, authorizations or a coordinated cutover." };
}

export function financeSnapshotSql() {
  const catalogFile = readFileSync(resolve(repoRoot, "scripts/sql/migration-34-catalog.READONLY.sql"), "utf8");
  const start = catalogFile.indexOf("SELECT json_build_object(");
  if (start < 0) throw new Error("Catalog query is unavailable.");
  const catalog = catalogFile.slice(start).trim().replace(/;$/, "");
  return `WITH catalog AS (${catalog}), counts AS (
    SELECT count(*) AS invoice_rows,
      count(*) FILTER (WHERE s.id IS NULL) AS orphan_subscription_rows,
      count(*) FILTER (WHERE s.id IS NOT NULL AND i."hotelId" IS DISTINCT FROM s."hotelId") AS cross_tenant_rows,
      count(*) FILTER (WHERE i.subtotal = 'NaN'::numeric) AS subtotal_nan_rows,
      count(*) FILTER (WHERE i."taxAmount" = 'NaN'::numeric) AS tax_nan_rows,
      count(*) FILTER (WHERE i.amount = 'NaN'::numeric) AS amount_nan_rows,
      count(*) FILTER (WHERE i."amountPaid" = 'NaN'::numeric) AS paid_nan_rows
    FROM public."SubscriptionInvoice" i LEFT JOIN public."Subscription" s ON s.id=i."subscriptionId"
  ) SELECT json_build_object('catalog',(SELECT migration_34_catalog FROM catalog),
      'invoiceCounts',(SELECT row_to_json(counts) FROM counts),
    'numericCatalog', coalesce((SELECT json_agg(json_build_object('name', con.conname, 'table', c.relname,
      'definition', pg_get_constraintdef(con.oid), 'type',con.contype::text,'validated',con.convalidated,'deferrable',con.condeferrable))
      FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND con.conname IN ('FolioItem_finite_financial_values_check','Payment_finite_amount_check',
        'Order_finite_total_check','OrderItem_finite_financial_values_check','Expense_finite_amount_check','Reservation_finite_discount_check')), '[]'::json),
    'correctionCatalog', json_build_object(
      'tablePresent',to_regclass('public."FolioAdjustment"') IS NOT NULL,
       'capacityTablePresent',to_regclass('public."FolioCorrectionCapacity"') IS NOT NULL,
      'postingConstraint', (SELECT json_build_object('definition',pg_get_constraintdef(con.oid),'type',con.contype::text,
        'validated',con.convalidated,'deferrable',con.condeferrable,'deferred',con.condeferred,'referencedSchema',nref.nspname)
        FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
        LEFT JOIN pg_class cref ON cref.oid=con.confrelid LEFT JOIN pg_namespace nref ON nref.oid=cref.relnamespace
        WHERE n.nspname='public' AND c.relname='FolioAdjustment' AND con.conname='FolioAdjustment_postingItemId_folioId_fkey'),
      'functions', coalesce((SELECT json_agg(json_build_object(
        'name',p.proname,'schema',pn.nspname,'args',oidvectortypes(p.proargtypes),
        'result',pg_get_function_result(p.oid),'language',l.lanname,'kind',p.prokind::text,
        'securityDefiner',p.prosecdef,'strict',p.proisstrict,'leakproof',p.proleakproof,'returnsSet',p.proretset,'parallel',p.proparallel::text,'defaultArgs',p.pronargdefaults,'volatile',p.provolatile::text,'config',p.proconfig,'source',p.prosrc))
        FROM pg_proc p JOIN pg_namespace pn ON pn.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
        WHERE pn.nspname='public' AND p.proname IN (${Object.keys(functionMigrations).map(name => `'${name}'`).join(",")})), '[]'::json),
      'triggers', coalesce((SELECT json_agg(json_build_object(
        'name',t.tgname,'table',c.relname,'function',p.proname,'functionSchema',pn.nspname,'enabled',t.tgenabled::text,
        'rowLevel',(t.tgtype & 1) <> 0,'before',(t.tgtype & 2) <> 0,'insert',(t.tgtype & 4) <> 0,'deferrable',t.tgdeferrable,'deferred',t.tginitdeferred,
        'delete',(t.tgtype & 8) <> 0,'update',(t.tgtype & 16) <> 0,'truncate',(t.tgtype & 32) <> 0,'internal',t.tgisinternal))
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
      WHERE n.nspname='public' AND t.tgname IN ('FolioAdjustment_immutable','FolioItem_corrected_immutable','Payment_completed_identity_immutable','Payment_reversal_validate','Payment_reversal_requires_audit','Payment_claim_folio_financial_mode','FolioAdjustment_claim_financial_mode','FolioFinancialMode_immutable','FolioFinancialMode_reject_truncate','Payment_reject_truncate','FolioAdjustment_require_manager','FolioAdjustment_requires_evidence','FolioAdjustment_reserve_capacity','FolioCorrectionCapacity_immutable','FolioCorrectionCapacity_reject_truncate','Folio_closed_identity_immutable','FolioItem_closed_immutable','FolioItem_closed_insert_guard','Payment_closed_folio_guard','FolioAdjustment_00_guard_balance','Payment_00_serialize_balance','Reservation_checked_out_immutable','Reservation_checkout_requires_evidence','Folio_checked_out_association_guard')), '[]'::json)),
    'ledgerExists',to_regclass('public."_prisma_migrations"') IS NOT NULL)`;
}

// Aggregate-only point-in-time checks: no guest, payment, audit or credential
// values leave the database. Keep this separate so pre-35 databases can still
// obtain the earlier snapshot rather than failing to parse nonexistent tables.
export function financeHistorySql() {
  return `WITH corrections AS (
    SELECT a.*, f."isClosed", s.id AS source_found, s.total AS source_total,
      p.id AS posting_found, p.total AS posting_total, p.quantity AS posting_quantity,
      p."unitPrice" AS posting_unit_price, p."taxRate" AS posting_tax_rate,
      p.type::text AS posting_type, p.description AS posting_description
    FROM public."FolioAdjustment" a
    LEFT JOIN public."Folio" f ON f.id=a."folioId" AND f."hotelId"=a."hotelId"
    LEFT JOIN public."FolioItem" s ON s.id=a."sourceItemId" AND s."folioId"=a."folioId"
    LEFT JOIN public."FolioItem" p ON p.id=a."postingItemId" AND p."folioId"=a."folioId"
  ), aggregates AS (
    SELECT "hotelId","folioId","sourceItemId",sum(abs(amount)) used FROM public."FolioAdjustment"
    GROUP BY "hotelId","folioId","sourceItemId"
  ) SELECT json_build_object(
    'invalid_corrections', (SELECT count(*) FROM corrections a WHERE a."isClosed" IS DISTINCT FROM true OR a.source_found IS NULL OR a.posting_found IS NULL
      OR a.amount=0 OR a.amount='NaN'::numeric OR a.source_total='NaN'::numeric OR a.source_total=0
      OR (a.source_total>0)=(a.amount>0) OR abs(a.amount)>abs(a.source_total)
      OR (SELECT sum(abs(x.amount)) FROM public."FolioAdjustment" x WHERE x."hotelId"=a."hotelId" AND x."folioId"=a."folioId" AND x."sourceItemId"=a."sourceItemId") > abs(a.source_total)
      OR a.posting_total IS DISTINCT FROM a.amount OR a.posting_quantity IS DISTINCT FROM 1
      OR a.posting_unit_price IS DISTINCT FROM abs(a.amount) OR a.posting_tax_rate IS DISTINCT FROM 0
      OR a.posting_type IS DISTINCT FROM CASE WHEN a.amount<0 THEN 'DISCOUNT' ELSE 'OTHER_SERVICE' END
      OR a.posting_description IS DISTINCT FROM ('Closed folio correction: ' || a.reason)
      OR EXISTS (SELECT 1 FROM public."FolioAdjustment" prev WHERE prev."postingItemId"=a."sourceItemId")),
    'correction_audits', (SELECT count(*) FROM corrections a WHERE
      (SELECT count(*) FROM public."AuditLog" l WHERE l.action='CLOSED_FOLIO_ADJUSTED' AND l.entity='FolioAdjustment' AND l."entityId"=a.id) <> 1
      OR NOT EXISTS (SELECT 1 FROM public."AuditLog" l WHERE l.action='CLOSED_FOLIO_ADJUSTED' AND l.entity='FolioAdjustment' AND l."entityId"=a.id
        AND l."hotelId"=a."hotelId" AND l."userId"=a."actorId" AND l.metadata->>'folioId'=a."folioId"
        AND l.metadata->>'sourceItemId'=a."sourceItemId" AND l.metadata->>'postingItemId'=a."postingItemId"
        AND l.metadata->>'direction'=(CASE WHEN a.amount<0 THEN 'REDUCE_DEBT' ELSE 'REDUCE_CREDIT' END)
        AND l.metadata->>'amount'=a.amount::text AND l.metadata->>'reason'=a.reason
        AND CASE WHEN (l.metadata->>'balanceBefore') ~ '^-?[0-9]+[.][0-9]{2}$' AND (l.metadata->>'balanceAfter') ~ '^-?[0-9]+[.][0-9]{2}$'
          THEN (l.metadata->>'balanceBefore')::numeric + a.amount = (l.metadata->>'balanceAfter')::numeric ELSE false END)),
    'capacity_mismatches', (SELECT count(*) FROM aggregates a FULL JOIN public."FolioCorrectionCapacity" c
       ON c."hotelId"=a."hotelId" AND c."folioId"=a."folioId" AND c."sourceItemId"=a."sourceItemId"
       LEFT JOIN public."FolioItem" s ON s.id=c."sourceItemId" AND s."folioId"=c."folioId"
       WHERE a."sourceItemId" IS NULL OR c."sourceItemId" IS NULL OR c.used IS DISTINCT FROM a.used OR c.capacity IS DISTINCT FROM abs(s.total) OR s.id IS NULL),
    'mode_mismatches', (SELECT count(*) FROM public."FolioFinancialMode" m WHERE
       (m.kind='CORRECTION' AND (NOT EXISTS (SELECT 1 FROM public."FolioAdjustment" a WHERE a."hotelId"=m."hotelId" AND a."folioId"=m."folioId") OR EXISTS (SELECT 1 FROM public."Payment" p WHERE p."hotelId"=m."hotelId" AND p."folioId"=m."folioId" AND p."reversalOfId" IS NOT NULL)))
       OR (m.kind='REVERSAL' AND (NOT EXISTS (SELECT 1 FROM public."Payment" p WHERE p."hotelId"=m."hotelId" AND p."folioId"=m."folioId" AND p."reversalOfId" IS NOT NULL) OR EXISTS (SELECT 1 FROM public."FolioAdjustment" a WHERE a."hotelId"=m."hotelId" AND a."folioId"=m."folioId"))))
       + (SELECT count(*) FROM public."FolioAdjustment" a WHERE NOT EXISTS (SELECT 1 FROM public."FolioFinancialMode" m WHERE m."hotelId"=a."hotelId" AND m."folioId"=a."folioId" AND m.kind='CORRECTION'))
       + (SELECT count(*) FROM public."Payment" p WHERE p."reversalOfId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."FolioFinancialMode" m WHERE m."hotelId"=p."hotelId" AND m."folioId"=p."folioId" AND m.kind='REVERSAL')),
    'invalid_reversals', (SELECT count(*) FROM public."Payment" r LEFT JOIN public."Payment" p ON p.id=r."reversalOfId" AND p."hotelId"=r."hotelId"
      WHERE r."reversalOfId" IS NOT NULL AND (p.id IS NULL OR p."reversalOfId" IS NOT NULL OR p.status::text<>'COMPLETED'
        OR p.amount<=0 OR p.amount='NaN'::numeric OR r.amount='NaN'::numeric OR r.status::text<>'COMPLETED'
        OR r."folioId" IS DISTINCT FROM p."folioId" OR r."paymentMethodId" IS DISTINCT FROM p."paymentMethodId"
        OR r.amount IS DISTINCT FROM -p.amount OR r.reference IS NOT NULL OR r."reversalReason" IS NULL
        OR char_length(btrim(r."reversalReason")) NOT BETWEEN 5 AND 2000)),
    'reversal_audits', (SELECT count(*) FROM public."Payment" r WHERE r."reversalOfId" IS NOT NULL AND
      ((SELECT count(*) FROM public."AuditLog" l WHERE l.action='PAYMENT_REVERSED' AND l.entity='Payment' AND l."entityId"=r.id) <> 1
       OR NOT EXISTS (SELECT 1 FROM public."AuditLog" l WHERE l.action='PAYMENT_REVERSED' AND l.entity='Payment' AND l."entityId"=r.id
         AND l."hotelId"=r."hotelId" AND l."userId"=r."cashierId" AND l.metadata->>'originalPaymentId'=r."reversalOfId"
         AND l.metadata->>'folioId'=r."folioId" AND l.metadata->>'reason'=r."reversalReason" AND l.metadata->>'amount'=r.amount::text)))
  )`;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some(a => !["--json", "--offline", "--help"].includes(a))) throw new Error("Unknown option.");
  if (args.includes("--help")) { console.log("Usage: node scripts/finance-release-check.mjs [--offline] [--json]\nRequires SAAS_ENVIRONMENT, SAAS_DATABASE_IDENTIFIER and DIRECT_URL or DATABASE_URL for read-only checks. No writes or approval bypass."); return 0; }
  const migrations = readMigrations(); const manifest = readReleaseManifest();
  const verification = verifyReleaseManifest(migrations, manifest);
  const registry = JSON.parse(readFileSync(resolve(repoRoot, "prisma/migration-effect-registry.json"), "utf8"));
  let catalog, invoiceCounts, correctionCatalog, numericCatalog, historyCounts, ledger;
  if (!args.includes("--offline")) {
    const raw = process.env.DIRECT_URL || process.env.DATABASE_URL;
    if (!raw) throw new Error("A configured database target is required; use --offline to inspect local release artifacts only.");
    assertDatabaseTarget({ environment: process.env.SAAS_ENVIRONMENT, identifier: process.env.SAAS_DATABASE_IDENTIFIER, databaseUrl: raw });
    const parsed = new URL(raw); assertNoLibpqTargetOverrides(parsed);
    if (parsed.port === "6543") throw new Error("Transaction-pooler targets are not accepted for release inspection.");
    const url = sanitiseForPgTools(raw); const psqlBin = resolvePsql();
    const snapshot = queryReadOnlyJson({ url, psqlBin, sql: financeSnapshotSql() });
    catalog = snapshot.catalog; invoiceCounts = snapshot.invoiceCounts; correctionCatalog = snapshot.correctionCatalog; numericCatalog = snapshot.numericCatalog;
    if (correctionCatalog?.tablePresent && correctionCatalog?.capacityTablePresent) {
      try { historyCounts = queryReadOnlyJson({ url, psqlBin, sql: financeHistorySql() }); }
      catch { /* Missing tables or insufficient privileges are unknown evidence. */ }
    }
    if (snapshot.ledgerExists) ledger = queryReadOnlyJson({ url, psqlBin, sql: `SELECT coalesce(json_agg(row_to_json(rows)), '[]'::json) FROM (SELECT migration_name, checksum, finished_at, rolled_back_at FROM public."_prisma_migrations") rows` });
  }
  const report = evaluateFinanceRelease({ manifestOk: verification.problems.length === 0 && verification.warnings.length === 0, registry, catalog, invoiceCounts, correctionCatalog, numericCatalog, historyCounts, ledger, manifest });
  if (args.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else { console.log("Financial release checks (read-only)"); for (const c of report.checks) console.log(`${c.status.padEnd(8)} ${c.id}: ${c.detail}`); console.log(`\nResult: ${report.verdict}`); }
  return report.verdict === "PASS" ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then(code => { process.exitCode = code; }).catch(() => {
    // Driver/URL messages may contain credentials; do not echo them.
    console.error("Financial release check could not safely inspect the configured target. No release approval was granted.");
    process.exitCode = 2;
  });
}
