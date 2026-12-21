#!/usr/bin/env node
/**
 * Read-only / non-destructive staging check verifying that the Supabase Data API
 * denies anonymous (anon key) access across every application table defined in
 * prisma/migrations/.
 *
 * Security rules:
 * - Reads SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_ANON_KEY only
 *   from environment variables — never accepts keys via CLI arguments.
 * - Never prints or logs keys, Authorization headers, or returned row payloads.
 * - Requires HTTPS for remote targets; plain HTTP is permitted only for explicit
 *   loopback URLs with --allow-http-loopback.
 * - Performs GET (?select=*&limit=1), non-destructive PATCH and DELETE scoped to
 *   a nonexistent probe key, and optional POST ({}) only with both --probe-insert
 *   and --confirm-staging.
 *
 * Usage:
 *   SUPABASE_URL="https://<ref>.supabase.co" \
 *   SUPABASE_ANON_KEY="<anon-key>" \
 *   node scripts/verify-supabase-anon-lockdown.mjs [--json] [--probe-insert --confirm-staging] [--allow-http-loopback] [--timeout-ms <ms>] [--help]
 *
 * Exit codes:
 *   0  all tables denied anon access (or public schema disabled via PGRST106)
 *   1  one or more checks failed, were inconclusive, or env/URL invalid
 *   2  usage error
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_MIGRATIONS_DIR = join(REPO_ROOT, "prisma", "migrations");
const PROBE_ID = "__rls_probe_nonexistent__";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

// Tables whose primary key is not named `id`, so non-destructive PATCH/DELETE
// filters target a real column.
const NON_ID_PROBE_COLUMNS = {
  AuthRateLimitBucket: "key",
  FolioCorrectionCapacity: "folioId",
  FolioFinancialMode: "folioId",
  NotificationReceipt: "notificationId",
};

const USAGE = `Usage: node scripts/verify-supabase-anon-lockdown.mjs [options]

Verifies that Supabase PostgREST denies anon-key reads and writes across all
application tables found in prisma/migrations/.

Required environment variables (never pass secrets via CLI flags):
  SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL   HTTPS Supabase project URL
  SUPABASE_ANON_KEY                          Public anon key to test

Options:
  --json                 Print machine-readable JSON output (no secrets/rows)
  --probe-insert         Also test POST {} (requires --confirm-staging)
  --confirm-staging      Explicitly confirm target is an isolated staging project
  --allow-http-loopback  Allow http:// only for 127.0.0.1, localhost, or ::1
  --timeout-ms <ms>      Per-request timeout (default: 8000, range: 500-30000)
  --help, -h             Show this help message
`;

export function parseArgs(argv) {
  const options = {
    json: false,
    probeInsert: false,
    confirmStaging: false,
    allowHttpLoopback: false,
    timeoutMs: 8000,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--probe-insert") options.probeInsert = true;
    else if (arg === "--confirm-staging") options.confirmStaging = true;
    else if (arg === "--allow-http-loopback") options.allowHttpLoopback = true;
    else if (arg === "--timeout-ms") {
      const next = argv[i + 1];
      const parsed = Number(next);
      if (!next || !Number.isInteger(parsed) || parsed < 500 || parsed > 30_000) {
        return { error: "--timeout-ms requires an integer between 500 and 30000." };
      }
      options.timeoutMs = parsed;
      i += 1;
    } else if (arg.startsWith("--anon-key") || arg.startsWith("--key") || arg.startsWith("--url")) {
      return { error: "Pass URL and anon key via environment variables, not CLI flags." };
    } else {
      return { error: `Unknown option: ${arg}` };
    }
  }
  if (options.probeInsert && !options.confirmStaging) {
    return { error: "--probe-insert requires --confirm-staging to avoid unintended writes." };
  }
  return { options };
}

export function listMigratedTables(migrationsDir = DEFAULT_MIGRATIONS_DIR) {
  const tables = new Set();
  for (const entry of readdirSync(migrationsDir).sort()) {
    const file = join(migrationsDir, entry, "migration.sql");
    if (!existsSync(file)) continue;
    const sql = readFileSync(file, "utf8");
    for (const match of sql.matchAll(/CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:(?:"?public"?\.)?"([^"]+)"|(?:public\.)?([A-Za-z_][A-Za-z0-9_]*))/gi)) {
      const name = match[1] || match[2];
      if (name) tables.add(name);
    }
  }
  return [...tables].sort();
}

export function validateSupabaseBaseUrl(rawUrl, { allowHttpLoopback = false } = {}) {
  const cleaned = String(rawUrl ?? "").trim();
  if (!cleaned) {
    return { error: "SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) is required." };
  }
  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { error: "Supabase URL is not a valid URL." };
  }
  if (parsed.username || parsed.password) {
    return { error: "Supabase URL must not contain embedded credentials." };
  }
  const isLoopback = LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  if (parsed.protocol === "https:") {
    return { origin: parsed.origin };
  }
  if (parsed.protocol === "http:" && allowHttpLoopback && isLoopback) {
    return { origin: parsed.origin };
  }
  return { error: "Supabase URL must use https:// (http:// is allowed only for loopback with --allow-http-loopback)." };
}

export function redactSecret(text, secret) {
  const str = String(text ?? "");
  if (!secret) return str;
  return str.split(secret).join("[REDACTED]");
}

async function readPostgrestErrorCode(response) {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) return null;
  try {
    const body = await response.json();
    if (body && typeof body === "object" && typeof body.code === "string" && /^[A-Z0-9_]{3,20}$/.test(body.code)) {
      return body.code;
    }
  } catch {
    // Ignore unparseable error bodies; never echo raw response text.
  }
  return null;
}

export function classifyResponse(status, errorCode) {
  if (status >= 200 && status < 300) {
    return { outcome: "FAIL", reason: "anon_request_succeeded" };
  }
  if (status === 401 || status === 403) {
    return { outcome: "PASS", reason: errorCode === "42501" ? "permission_denied_42501" : "http_denied" };
  }
  if (status === 404 && errorCode === "PGRST106") {
    return { outcome: "PASS", reason: "schema_not_exposed_PGRST106" };
  }
  if (status === 404 && errorCode === "PGRST205") {
    return { outcome: "FAIL", reason: "table_not_in_schema_cache_PGRST205" };
  }
  return { outcome: "FAIL", reason: errorCode ? `unexpected_${errorCode}` : `unexpected_http_${status}` };
}

export function buildTableProbes(origin, table, { probeInsert = false } = {}) {
  const encodedTable = encodeURIComponent(table);
  const probeColumn = encodeURIComponent(NON_ID_PROBE_COLUMNS[table] || "id");
  const filter = `${probeColumn}=eq.${PROBE_ID}`;
  const probes = [
    {
      method: "GET",
      url: `${origin}/rest/v1/${encodedTable}?select=*&limit=1`,
      headers: {},
      body: undefined,
    },
    {
      method: "PATCH",
      url: `${origin}/rest/v1/${encodedTable}?${filter}`,
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: "{}",
    },
    {
      method: "DELETE",
      url: `${origin}/rest/v1/${encodedTable}?${filter}`,
      headers: { Prefer: "return=minimal" },
      body: undefined,
    },
  ];
  if (probeInsert) {
    probes.push({
      method: "POST",
      url: `${origin}/rest/v1/${encodedTable}`,
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: "{}",
    });
  }
  return probes;
}

export async function runAnonLockdownCheck({
  env = process.env,
  tables = listMigratedTables(),
  fetchImpl = globalThis.fetch,
  probeInsert = false,
  allowHttpLoopback = false,
  timeoutMs = 8000,
} = {}) {
  const rawUrl = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || "";
  const anonKey = String(env.SUPABASE_ANON_KEY ?? "").trim();

  const urlCheck = validateSupabaseBaseUrl(rawUrl, { allowHttpLoopback });
  if (urlCheck.error) {
    return { ok: false, error: urlCheck.error, checkedTables: 0, passedTables: 0, failedTables: 0, results: [] };
  }
  if (!anonKey) {
    return { ok: false, error: "SUPABASE_ANON_KEY is required.", checkedTables: 0, passedTables: 0, failedTables: 0, results: [] };
  }
  if (typeof fetchImpl !== "function") {
    return { ok: false, error: "Fetch implementation is unavailable in this runtime.", checkedTables: 0, passedTables: 0, failedTables: 0, results: [] };
  }
  if (!tables.length) {
    return { ok: false, error: "No migrated tables found to verify.", checkedTables: 0, passedTables: 0, failedTables: 0, results: [] };
  }

  const results = [];
  for (const table of tables) {
    const probes = buildTableProbes(urlCheck.origin, table, { probeInsert });
    const checks = [];
    for (const probe of probes) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(probe.url, {
          method: probe.method,
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${anonKey}`,
            Accept: "application/json",
            ...probe.headers,
          },
          body: probe.body,
          signal: controller.signal,
        });
        const errorCode = response.status >= 400 ? await readPostgrestErrorCode(response) : null;
        const verdict = classifyResponse(response.status, errorCode);
        checks.push({
          method: probe.method,
          status: response.status,
          code: errorCode,
          outcome: verdict.outcome,
          reason: verdict.reason,
        });
      } catch (err) {
        const isAbort = err && typeof err === "object" && err.name === "AbortError";
        checks.push({
          method: probe.method,
          status: null,
          code: null,
          outcome: "FAIL",
          reason: isAbort ? "request_timeout" : "network_error",
        });
      } finally {
        clearTimeout(timer);
      }
    }
    const tablePassed = checks.every((c) => c.outcome === "PASS");
    results.push({ table, outcome: tablePassed ? "PASS" : "FAIL", checks });
  }

  const passedTables = results.filter((r) => r.outcome === "PASS").length;
  const failedTables = results.length - passedTables;
  return {
    ok: failedTables === 0,
    targetOrigin: urlCheck.origin,
    checkedTables: results.length,
    passedTables,
    failedTables,
    probeInsert,
    results,
  };
}

export async function main(argv = process.argv.slice(2)) {
  const parsed = parseArgs(argv);
  if (parsed.error) {
    console.error(`Usage error: ${parsed.error}`);
    return 2;
  }
  const { options } = parsed;
  if (options.help) {
    console.log(USAGE);
    return 0;
  }

  const report = await runAnonLockdownCheck({
    env: process.env,
    probeInsert: options.probeInsert,
    allowHttpLoopback: options.allowHttpLoopback,
    timeoutMs: options.timeoutMs,
  });

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else if (report.error) {
    console.error(`FAIL ${report.error}`);
  } else {
    console.log(`Supabase anon-key lockdown check (${report.targetOrigin})`);
    for (const row of report.results) {
      const summary = row.checks
        .map((c) => `${c.method}:${c.status ?? c.reason}${c.code ? `(${c.code})` : ""}=${c.outcome}`)
        .join(" ");
      console.log(`${row.outcome.padEnd(4)} ${row.table}  ${summary}`);
    }
    console.log(`\nSummary: ${report.passedTables}/${report.checkedTables} tables denied anon access (${report.failedTables} failed).`);
  }

  return report.ok ? 0 : 1;
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isEntrypoint) {
  main().then((code) => {
    process.exitCode = code;
  }).catch((err) => {
    const anonKey = String(process.env.SUPABASE_ANON_KEY ?? "").trim();
    console.error(`FAIL ${redactSecret(err instanceof Error ? err.message : "Unexpected error", anonKey)}`);
    process.exitCode = 1;
  });
}
