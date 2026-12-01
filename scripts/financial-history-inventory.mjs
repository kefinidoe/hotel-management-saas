#!/usr/bin/env node
// Sensitive, scoped raw inventory for investigation. Not currency provenance,
// evidence of completeness under RLS, or a ledger reconciliation.
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { loadEnvFiles } from './env-file.mjs';
import { assertDatabaseTarget } from './database-target-safety.mjs';
import { assertNoLibpqTargetOverrides } from './rehearsal-target-safety.mjs';
import { sanitiseForPgTools } from './pg-url.mjs';

export const MAX_ROWS = 10000;
// One statement and a single read-only repeatable-read transaction ensure that
// the truncation indicator and selected records describe the same snapshot.
export const INVENTORY_SQL = `SELECT kind, id, "createdAt", amount, status, link_ok
FROM (
  SELECT 'FOLIO_ITEM'::text kind, i.id, i."createdAt", i.total::text amount,
    i.type::text status, true link_ok
  FROM public."FolioItem" i JOIN public."Folio" f ON f.id=i."folioId"
  WHERE f."hotelId"=$1 AND i."createdAt">=$2::timestamptz AND i."createdAt"<$3::timestamptz
  UNION ALL
  SELECT 'PAYMENT'::text, p.id, p."createdAt", p.amount::text, p.status::text,
    (f.id IS NOT NULL AND f."hotelId" IS NOT DISTINCT FROM p."hotelId" AND m.id IS NOT NULL AND m."hotelId" IS NOT DISTINCT FROM p."hotelId")
  FROM public."Payment" p LEFT JOIN public."Folio" f ON f.id=p."folioId"
    LEFT JOIN public."PaymentMethod" m ON m.id=p."paymentMethodId"
  WHERE p."hotelId"=$1 AND p."createdAt">=$2::timestamptz AND p."createdAt"<$3::timestamptz
  UNION ALL
  SELECT 'EXPENSE'::text, e.id, e."createdAt", e.amount::text, e.status::text, true
  FROM public."Expense" e
  WHERE e."hotelId"=$1 AND e."createdAt">=$2::timestamptz AND e."createdAt"<$3::timestamptz
) records ORDER BY "createdAt",kind,id LIMIT $4`;

function date(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Invalid date');
  const time=Date.parse(`${s}T00:00:00.000Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10)!==s) throw new Error('Invalid date');
  return time;
}
export function validateScope(hotelId, from, until) {
  if (typeof hotelId!=='string' || !hotelId || hotelId.length>200 || hotelId.trim()!==hotelId || /[\x00-\x1f\x7f]/.test(hotelId)) throw new Error('Invalid hotel');
  const start=date(from), end=date(until);
  if(end<=start || end-start>366*86400000) throw new Error('Invalid interval');
  return {hotelId,from,until};
}
export function inventoryReport(scope, rows) {
  validateScope(scope.hotelId,scope.from,scope.until);
  if (!Array.isArray(rows) || rows.length>MAX_ROWS+1) throw new Error('Invalid result');
  const truncated=rows.length>MAX_ROWS;
  const records=rows.slice(0,MAX_ROWS).map(row=>({kind:row.kind,recordId:row.id,createdAt:new Date(row.createdAt).toISOString(),amountDecimal:row.amount,status:row.status,linkIntegrity:row.link_ok?'SELECTED_LINKS_VALID':'INVALID_SELECTED_LINK'}));
  return {verdict:'BLOCKED',scope,records,truncated,limitations:['Raw amounts have no verified historical currency or scale.','Records reflect only rows visible to the database role; orphan folio items cannot be assigned to a hotel.','This inventory is not independent evidence, accounting reconciliation, or a release approval.']};
}
async function main() {
  if(process.argv.length!==5) throw new Error('Invalid arguments');
  const scope=validateScope(process.argv[2],process.argv[3],process.argv[4]);
  loadEnvFiles();
  assertDatabaseTarget({environment:process.env.SAAS_ENVIRONMENT,identifier:process.env.SAAS_DATABASE_IDENTIFIER,databaseUrl:process.env.DATABASE_URL,directUrl:process.env.DIRECT_URL,requireDirectUrl:'remote'});
  assertNoLibpqTargetOverrides(new URL(process.env.DATABASE_URL));
  const client=new pg.Client({connectionString:sanitiseForPgTools(process.env.DATABASE_URL),connectionTimeoutMillis:10000});
  try {
    await client.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout = '30s'");
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    const state=(await client.query("SELECT current_setting('transaction_read_only') AS ro")).rows[0];
    if(state?.ro!=='on') throw new Error('Not read-only');
    const result=await client.query(INVENTORY_SQL,[scope.hotelId,`${scope.from}T00:00:00Z`,`${scope.until}T00:00:00Z`,MAX_ROWS+1]);
    const report=inventoryReport(scope,result.rows);
    await client.query('ROLLBACK');
    console.log(JSON.stringify(report,null,2)); process.exitCode=1;
  } finally { await client.end(); }
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) main().catch(()=>{console.error('Historical inventory could not safely inspect the target; reconciliation remains blocked.');process.exitCode=2;});
