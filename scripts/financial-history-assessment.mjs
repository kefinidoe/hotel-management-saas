#!/usr/bin/env node
// Read-only, aggregate-only triage. This is not a general ledger or proof of
// currency provenance. All observed values are from one PostgreSQL snapshot.
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { loadEnvFiles } from './env-file.mjs';
import { assertDatabaseTarget } from './database-target-safety.mjs';
import { assertNoLibpqTargetOverrides } from './rehearsal-target-safety.mjs';
import { sanitiseForPgTools } from './pg-url.mjs';

export const HISTORY_SQL = `WITH item_totals AS (
  SELECT "folioId", count(*)::int AS n, bool_or(total IS NULL OR total::text IN ('NaN','Infinity','-Infinity')) AS invalid,
    sum(total) FILTER (WHERE total::text NOT IN ('NaN','Infinity','-Infinity')) AS total
  FROM public."FolioItem" GROUP BY "folioId"
), payment_totals AS (
  SELECT "folioId", count(*)::int AS n,
    bool_or(amount IS NULL OR amount::text IN ('NaN','Infinity','-Infinity') OR status IS NULL) AS invalid,
    sum(amount) FILTER (WHERE status::text='COMPLETED' AND amount::text NOT IN ('NaN','Infinity','-Infinity')) AS paid
  FROM public."Payment" GROUP BY "folioId"
), folio_values AS (
  SELECT f.id,f."isClosed",coalesce(i.n,0) item_count,coalesce(p.n,0) payment_count,
    coalesce(i.invalid,false) OR coalesce(p.invalid,false) OR EXISTS
      (SELECT 1 FROM public."Payment" x WHERE x."folioId"=f.id AND x."hotelId" IS DISTINCT FROM f."hotelId") AS invalid,
    coalesce(i.total,0)-coalesce(p.paid,0) AS balance
  FROM public."Folio" f LEFT JOIN item_totals i ON i."folioId"=f.id LEFT JOIN payment_totals p ON p."folioId"=f.id
)
SELECT json_build_object(
  'folios',(SELECT count(*) FROM folio_values),
  'folios_invalid',(SELECT count(*) FROM folio_values WHERE invalid),
  'closed_positive_arithmetic_balance',(SELECT count(*) FROM folio_values WHERE "isClosed" AND NOT invalid AND balance>0),
  'closed_negative_arithmetic_balance',(SELECT count(*) FROM folio_values WHERE "isClosed" AND NOT invalid AND balance<0),
  'open_negative_arithmetic_balance',(SELECT count(*) FROM folio_values WHERE NOT "isClosed" AND NOT invalid AND balance<0),
  'orphan_items',(SELECT count(*) FROM public."FolioItem" i LEFT JOIN public."Folio" f ON f.id=i."folioId" WHERE f.id IS NULL),
  'orphan_or_cross_tenant_payments',(SELECT count(*) FROM public."Payment" p LEFT JOIN public."Folio" f ON f.id=p."folioId" WHERE f.id IS NULL OR f."hotelId" IS DISTINCT FROM p."hotelId"),
  'orphan_or_cross_tenant_methods',(SELECT count(*) FROM public."Payment" p LEFT JOIN public."PaymentMethod" m ON m.id=p."paymentMethodId" WHERE m.id IS NULL OR m."hotelId" IS DISTINCT FROM p."hotelId"),
  'invalid_payment_amounts',(SELECT count(*) FROM public."Payment" WHERE amount IS NULL OR amount::text IN ('NaN','Infinity','-Infinity')),
  'invalid_item_amounts',(SELECT count(*) FROM public."FolioItem" WHERE total IS NULL OR total::text IN ('NaN','Infinity','-Infinity')),
  'folio_items',(SELECT count(*) FROM public."FolioItem"),
  'payments',(SELECT count(*) FROM public."Payment"),
  'expenses',(SELECT count(*) FROM public."Expense"),
  'invalid_expense_amounts',(SELECT count(*) FROM public."Expense" WHERE amount IS NULL OR amount::text IN ('NaN','Infinity','-Infinity')),
  'pricing_snapshots',(SELECT count(*) FROM public."ReservationPriceSnapshot"),
  'invalid_snapshot_currency',(SELECT count(*) FROM public."ReservationPriceSnapshot" WHERE currency IS NULL OR currency !~ '^[A-Z]{3}$'),
  'invoice_rows',(SELECT count(*) FROM public."SubscriptionInvoice"),
  'invalid_invoice_currency',(SELECT count(*) FROM public."SubscriptionInvoice" WHERE currency IS NULL OR currency !~ '^[A-Z]{3}$'),
  'currency_columns', (SELECT json_object_agg(x.name, EXISTS(SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=x.name AND a.attname='currency' AND a.attnum>0 AND NOT a.attisdropped))
    FROM unnest(ARRAY['FolioItem','Payment','Expense','ReservationPriceSnapshot','SubscriptionInvoice']) x(name))
) AS assessment`;
const keys=['folios','folios_invalid','closed_positive_arithmetic_balance','closed_negative_arithmetic_balance','open_negative_arithmetic_balance','orphan_items','orphan_or_cross_tenant_payments','orphan_or_cross_tenant_methods','invalid_payment_amounts','invalid_item_amounts','folio_items','payments','expenses','invalid_expense_amounts','pricing_snapshots','invalid_snapshot_currency','invoice_rows','invalid_invoice_currency'];
const tables=['FolioItem','Payment','Expense','ReservationPriceSnapshot','SubscriptionInvoice'];
export function evaluateHistory(data) {
  if (!data || !keys.every(k => Number.isSafeInteger(data[k]) && data[k]>=0) || !data.currency_columns || !tables.every(t => typeof data.currency_columns[t]==='boolean')) return {verdict:'BLOCKED',checks:[{id:'observation',status:'BLOCKED',detail:'Complete, consistent historical assessment is unavailable.'}]};
  const anomalies=['folios_invalid','orphan_items','orphan_or_cross_tenant_payments','orphan_or_cross_tenant_methods','invalid_payment_amounts','invalid_item_amounts','invalid_expense_amounts','invalid_snapshot_currency','invalid_invoice_currency'];
  return {verdict:'BLOCKED',counts:data,checks:[
    {id:'selected_integrity',status:anomalies.some(k=>data[k]>0)?'FAIL':'REVIEW',detail:'No selected anomalies observed is not a clean-history verdict: row visibility, completeness and other checks are unverified.'},
    {id:'arithmetic_outliers',status:'REVIEW',detail:'Balance counts are arithmetic triage, not verified currency-compatible accounting or errors by themselves.'},
    {id:'historical_currency_provenance',status:'BLOCKED',detail:'A currency column or current hotel setting is not independent transaction-level provenance; external evidence and accounting policy are not verified.'},
    {id:'general_ledger_reconciliation',status:'BLOCKED',detail:'No independently verified opening balances, ledger, statements, or accounting close have been reconciled.'},
  ]};
}
async function main() {
  if (process.argv.length!==3 || process.argv[2]!=='--connect') throw new Error('Usage: financial-history-assessment.mjs --connect');
  loadEnvFiles();
  assertDatabaseTarget({environment:process.env.SAAS_ENVIRONMENT,identifier:process.env.SAAS_DATABASE_IDENTIFIER,databaseUrl:process.env.DATABASE_URL,directUrl:process.env.DIRECT_URL,requireDirectUrl:'remote'});
  assertNoLibpqTargetOverrides(new URL(process.env.DATABASE_URL));
  const client=new pg.Client({connectionString:sanitiseForPgTools(process.env.DATABASE_URL),connectionTimeoutMillis:10000});
  try {
    await client.connect(); await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout = '30s'");
    const state=(await client.query("SELECT current_setting('transaction_read_only') AS ro")).rows[0];
    if(state?.ro!=='on') throw new Error('Not read-only');
    const rows=(await client.query(HISTORY_SQL)).rows;
    const report=evaluateHistory(rows.length===1?rows[0].assessment:undefined);
    await client.query('ROLLBACK'); console.log(JSON.stringify(report,null,2)); process.exitCode=1;
  } finally { await client.end(); }
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) main().catch(()=>{console.error('Historical assessment could not safely inspect the target; reconciliation remains blocked.');process.exitCode=2;});
