#!/usr/bin/env node
/**
 * Read-only environment, migration-manifest, and release-readiness preflight.
 *
 * Inspects effective configuration (.env + shell, using the shared loader) and
 * local release artifacts without printing credentials, database URLs, or API
 * keys. With --connect, also runs the repository's existing read-only database
 * role and startup ledger checks against the configured target.
 *
 * Usage:
 *   node scripts/release-preflight.mjs [--connect] [--json] [--help]
 *
 * Exit codes:
 *   0  no FAIL checks (WARNs may still advise production hardening)
 *   1  one or more FAIL checks detected
 *   2  usage error
 */
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadEnvFiles } from "./env-file.mjs";
import { assertDatabaseTarget, isLoopbackHost } from "./database-target-safety.mjs";
import { readMigrations, readReleaseManifest, verifyReleaseManifest } from "./migration-ledger.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const PASS = "PASS";
const WARN = "WARN";
const FAIL = "FAIL";
const INFO = "INFO";

const PLACEHOLDER_SECRETS = new Set([
  "generate-a-new-independent-saas-secret",
  "changeme",
  "secret",
  "dev-secret",
]);

const FREE_WEBMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.uk",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "aol.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
]);

function trimEnv(value) {
  return String(value ?? "")
    .replace(/^["']+|["']+$/g, "")
    .trim();
}

function extractSenderEmail(fromHeader) {
  const cleaned = trimEnv(fromHeader);
  if (!cleaned) return "";
  const angleMatch = cleaned.match(/<([^>]+)>/);
  const rawEmail = (angleMatch ? angleMatch[1] : cleaned).trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : "";
}

function configuredDbRole(databaseUrl, targetKind) {
  try {
    const parsed = new URL(databaseUrl);
    const username = decodeURIComponent(parsed.username || "");
    if (!username) return null;
    if (targetKind === "supabase-pooler") {
      const dot = username.lastIndexOf(".");
      return dot > 0 ? username.slice(0, dot) : username;
    }
    return username;
  } catch {
    return null;
  }
}

export function evaluatePreflightEnv(env = process.env, options = {}) {
  const checks = [];
  const add = (id, status, detail) => checks.push({ id, status, detail });

  const nodeEnv = trimEnv(env.NODE_ENV) || "development";
  const isProd = nodeEnv === "production";

  // 1. Migration manifest & LF line endings
  try {
    const migrations = options.migrations ?? readMigrations();
    const manifest = options.manifest ?? readReleaseManifest();
    const verification = verifyReleaseManifest(migrations, manifest);
    if (verification.problems.length || verification.warnings.length) {
      add(
        "migration_manifest",
        FAIL,
        `Migration manifest check failed (${verification.problems.length} problems, ${verification.warnings.length} line-ending warnings).`
      );
    } else {
      add("migration_manifest", PASS, `Release manifest matches all ${migrations.length} LF migration files.`);
    }
  } catch {
    add("migration_manifest", FAIL, "Unable to read migration files or release manifest.");
  }

  // 2. Auth origin & secret hygiene
  const rawAuthUrl = trimEnv(env.NEXTAUTH_URL)
    .replace(/^NEXTAUTH_URL\s*=\s*/i, "")
    .trim();

  if (!rawAuthUrl) {
    add(
      "nextauth_url",
      isProd ? FAIL : WARN,
      isProd
        ? "NEXTAUTH_URL is required in production so same-origin CSRF checks accept your canonical origin."
        : "NEXTAUTH_URL is unset; defaulting to http://localhost:3000 in non-production."
    );
  } else {
    try {
      const parsed = new URL(rawAuthUrl);
      const hasTrailingSlash = rawAuthUrl.endsWith("/") && parsed.pathname === "/";
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        add("nextauth_url", FAIL, "NEXTAUTH_URL must use http:// or https://.");
      } else if (hasTrailingSlash) {
        add("nextauth_url", WARN, "NEXTAUTH_URL should not include a trailing slash.");
      } else if (isProd && parsed.protocol !== "https:") {
        add("nextauth_url", FAIL, "NEXTAUTH_URL must use https:// when NODE_ENV=production.");
      } else if (isProd && isLoopbackHost(parsed.hostname)) {
        add("nextauth_url", FAIL, "NEXTAUTH_URL points to a loopback host in production.");
      } else {
        add("nextauth_url", PASS, `NEXTAUTH_URL is set with ${parsed.protocol} protocol.`);
      }
    } catch {
      add("nextauth_url", FAIL, "NEXTAUTH_URL is not a valid URL.");
    }
  }

  const authSecret = trimEnv(env.NEXTAUTH_SECRET)
    .replace(/^NEXTAUTH_SECRET\s*=\s*/i, "")
    .trim();
  if (!authSecret) {
    add("nextauth_secret", FAIL, "NEXTAUTH_SECRET is missing.");
  } else if (PLACEHOLDER_SECRETS.has(authSecret.toLowerCase()) || authSecret.length < 32) {
    add(
      "nextauth_secret",
      isProd ? FAIL : WARN,
      "NEXTAUTH_SECRET is using a short or placeholder value; generate at least 32 random bytes."
    );
  } else {
    add("nextauth_secret", PASS, "NEXTAUTH_SECRET length and format meet baseline requirements.");
  }

  if (trimEnv(env.SAAS_ALLOW_REQUEST_HOST_ORIGIN) === "true") {
    add(
      "host_origin_override",
      isProd ? FAIL : WARN,
      isProd
        ? "SAAS_ALLOW_REQUEST_HOST_ORIGIN must never be true in production."
        : "SAAS_ALLOW_REQUEST_HOST_ORIGIN=true is enabled for preview testing; leave unset in production."
    );
  } else {
    add("host_origin_override", PASS, "Strict canonical Origin guard is active.");
  }

  // 3. Database target identity & runtime role configuration (without printing URLs)
  const dbUrl = trimEnv(env.DATABASE_URL);
  const directUrl = trimEnv(env.DIRECT_URL);
  if (!dbUrl) {
    add("database_target", FAIL, "DATABASE_URL is not configured.");
  } else {
    try {
      const target = assertDatabaseTarget({
        environment: trimEnv(env.SAAS_ENVIRONMENT),
        identifier: trimEnv(env.SAAS_DATABASE_IDENTIFIER),
        databaseUrl: dbUrl,
        directUrl: directUrl || undefined,
        requireDirectUrl: "remote",
      });
      const role = configuredDbRole(dbUrl, target.kind);
      const parsedDb = new URL(dbUrl);
      const isRemote = !isLoopbackHost(parsedDb.hostname);

      if (isRemote && parsedDb.searchParams.get("sslmode") !== "require") {
        add(
          "database_target",
          WARN,
          `Target kind '${target.kind}' passed identity checks, but sslmode=require should be set on remote DATABASE_URL.`
        );
      } else {
        add("database_target", PASS, `Database target identity (${target.kind}) passed safety checks.`);
      }

      if (role === "postgres" || role === "supabase_admin") {
        add(
          "configured_db_role",
          isProd ? FAIL : WARN,
          `Configured DATABASE_URL connects as privileged role '${role}'. Provision and verify a dedicated least-privilege runtime role before production launch.`
        );
      } else if (role) {
        add("configured_db_role", PASS, `Configured DATABASE_URL connects as non-owner role '${role}' (verify live privileges with --connect).`);
      }
    } catch (error) {
      const rawMsg = error instanceof Error ? error.message : "Database target check failed.";
      const safeMsg = rawMsg.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "postgresql://[redacted]");
      add("database_target", FAIL, safeMsg);
    }
  }

  // 4. Resend & email delivery readiness
  const resendKey = trimEnv(env.RESEND_API_KEY);
  const authFrom = trimEnv(env.AUTH_EMAIL_FROM);
  const subFrom = trimEnv(env.SUBSCRIPTION_EMAIL_FROM);
  const activeFrom = authFrom || subFrom;

  if (!resendKey) {
    add(
      "email_delivery",
      WARN,
      "RESEND_API_KEY is unset; password reset emails and automated billing emails are currently disabled."
    );
  } else if (!activeFrom) {
    add(
      "email_delivery",
      FAIL,
      "RESEND_API_KEY is set, but neither AUTH_EMAIL_FROM nor SUBSCRIPTION_EMAIL_FROM is configured."
    );
  } else {
    const email = extractSenderEmail(activeFrom);
    if (!email) {
      add("email_delivery", FAIL, "Configured email sender address is not a valid email or Name <email> format.");
    } else {
      const domain = email.split("@")[1]?.toLowerCase() || "";
      if (FREE_WEBMAIL_DOMAINS.has(domain)) {
        add(
          "email_delivery",
          FAIL,
          `Sender domain '${domain}' cannot be verified in Resend; configure a custom business domain instead of a personal email address.`
        );
      } else if (domain === "resend.dev") {
        add(
          "email_delivery",
          WARN,
          "Using Resend sandbox sender (resend.dev); delivery is restricted to the Resend account owner until a custom domain is verified."
        );
      } else {
        add("email_delivery", PASS, `Resend sender configured with custom domain '${domain}'.`);
      }
    }
  }

  // 4b. Subscription outbox, reminder scheduler & cron checks
  const outboxEnabled = trimEnv(env.SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED) === "true";
  const subEmailEnabled = trimEnv(env.SUBSCRIPTION_EMAIL_ENABLED) === "true";
  const subAdminEmail = trimEnv(env.SUBSCRIPTION_ADMIN_EMAIL);
  const rawInterval = trimEnv(env.SUBSCRIPTION_SCHEDULER_INTERVAL_SECONDS);
  const cronSecret = trimEnv(env.CRON_SECRET);

  if (rawInterval) {
    const intervalNum = Number(rawInterval);
    if (!Number.isInteger(intervalNum) || intervalNum < 10 || intervalNum > 3600) {
      add(
        "subscription_scheduler_interval",
        FAIL,
        "SUBSCRIPTION_SCHEDULER_INTERVAL_SECONDS must be an integer between 10 and 3600."
      );
    } else {
      add(
        "subscription_scheduler_interval",
        PASS,
        `SUBSCRIPTION_SCHEDULER_INTERVAL_SECONDS is configured (${intervalNum}s).`
      );
    }
  }

  if (cronSecret) {
    if (cronSecret.length < 16) {
      add("cron_secret", FAIL, "CRON_SECRET must be at least 16 characters when configured.");
    } else {
      add("cron_secret", PASS, "CRON_SECRET length meets cron endpoint requirements.");
    }
  }

  if (!outboxEnabled && !subEmailEnabled) {
    add(
      "subscription_email_delivery",
      INFO,
      "Subscription outbox and automated reminder delivery are currently disabled."
    );
  } else if (subEmailEnabled && !outboxEnabled) {
    add(
      "subscription_email_delivery",
      FAIL,
      "SUBSCRIPTION_EMAIL_ENABLED=true requires SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED=true."
    );
  } else if (!subEmailEnabled) {
    add(
      "subscription_email_delivery",
      WARN,
      "Subscription outbox is enabled in dry-run mode (SUBSCRIPTION_EMAIL_ENABLED=false); reminders are queued only and not sent."
    );
  } else if (!resendKey || !subFrom || !subAdminEmail) {
    add(
      "subscription_email_delivery",
      FAIL,
      "SUBSCRIPTION_EMAIL_ENABLED=true requires RESEND_API_KEY, SUBSCRIPTION_EMAIL_FROM, and SUBSCRIPTION_ADMIN_EMAIL."
    );
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subAdminEmail) || /[\r\n]/.test(subAdminEmail)) {
    add("subscription_email_delivery", FAIL, "SUBSCRIPTION_ADMIN_EMAIL is not a valid email address.");
  } else {
    const subSenderEmail = extractSenderEmail(subFrom);
    if (!subSenderEmail) {
      add(
        "subscription_email_delivery",
        FAIL,
        "SUBSCRIPTION_EMAIL_FROM is not a valid email or Name <email> format."
      );
    } else {
      const subDomain = subSenderEmail.split("@")[1]?.toLowerCase() || "";
      if (FREE_WEBMAIL_DOMAINS.has(subDomain)) {
        add(
          "subscription_email_delivery",
          FAIL,
          `SUBSCRIPTION_EMAIL_FROM domain '${subDomain}' cannot be verified in Resend; configure a custom business domain.`
        );
      } else if (subDomain === "resend.dev") {
        add(
          "subscription_email_delivery",
          WARN,
          "Subscription reminders use Resend sandbox sender (resend.dev); delivery is restricted to your Resend account email."
        );
      } else {
        add(
          "subscription_email_delivery",
          PASS,
          `Subscription reminders configured with custom domain '${subDomain}' and admin recipient.`
        );
      }
    }
  }

  // 5. Feature flag hygiene
  if (trimEnv(env.NOTIFICATION_RECEIPTS_ENABLED) === "false") {
    add("notification_receipts_flag", WARN, "NOTIFICATION_RECEIPTS_ENABLED is set to false (rollback mode); per-user broadcast read receipts are disabled.");
  } else {
    add("notification_receipts_flag", PASS, "Per-user broadcast notification read receipts are enabled.");
  }

  if (trimEnv(env.SEED_ALLOW_DESTRUCTIVE_CLEANUP) === "true") {
    add(
      "seed_cleanup_flag",
      isProd ? FAIL : WARN,
      "SEED_ALLOW_DESTRUCTIVE_CLEANUP=true is enabled; remove this outside disposable local seed databases."
    );
  }

  if (trimEnv(env.FINANCIAL_REVISIONS_ENABLED) === "true") {
    add("financial_revisions_flag", WARN, "FINANCIAL_REVISIONS_ENABLED=true is active; ensure independent all-writer review has approved this cutover.");
  } else {
    add("financial_revisions_flag", INFO, "FINANCIAL_REVISIONS_ENABLED remains disabled pending independent all-writer review.");
  }

  const failed = checks.filter((c) => c.status === FAIL).length;
  const warned = checks.filter((c) => c.status === WARN).length;
  const verdict = failed > 0 ? FAIL : warned > 0 ? WARN : PASS;
  return { verdict, checks };
}

function runSubScript(scriptRelPath, args = []) {
  const result = spawnSync(process.execPath, [resolve(REPO_ROOT, scriptRelPath), ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: process.env,
  });
  return {
    status: result.status ?? 1,
    stdout: (result.stdout || "").trim(),
    stderr: (result.stderr || "").trim(),
  };
}

function main() {
  const args = process.argv.slice(2);
  if (args.some((a) => !["--connect", "--json", "--help", "-h"].includes(a))) {
    console.error("Unknown option. Run with --help for usage.");
    return 2;
  }
  if (args.includes("--help") || args.includes("-h")) {
    console.log("Usage: node scripts/release-preflight.mjs [--connect] [--json]");
    console.log("Checks .env / shell configuration, migration manifest, and optional live read-only DB role & ledger checks without printing secrets.");
    return 0;
  }

  loadEnvFiles({ quiet: args.includes("--json") });
  const report = evaluatePreflightEnv(process.env);
  const liveChecks = [];

  if (args.includes("--connect")) {
    if (trimEnv(process.env.SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED) === "true") {
      const tsxEntry = resolve(REPO_ROOT, "node_modules", "tsx", "dist", "cli.mjs");
      const outboxRes = spawnSync(
        process.execPath,
        [tsxEntry, resolve(REPO_ROOT, "scripts/subscription-scheduler.ts"), "--status"],
        { cwd: REPO_ROOT, encoding: "utf8", env: process.env }
      );
      liveChecks.push({
        id: "live_subscription_outbox",
        status: (outboxRes.status ?? 1) === 0 ? PASS : FAIL,
        detail:
          (outboxRes.status ?? 1) === 0
            ? "SubscriptionNotificationOutbox table is present and readable."
            : (
                outboxRes.stderr ||
                outboxRes.stdout ||
                outboxRes.error?.message ||
                "Subscription outbox table check failed."
              ).trim(),
      });
    }
    for (const [id, script, scriptArgs] of [
      ["live_startup_ledger", "scripts/startup-ledger-check.mjs", []],
      ["live_audit_role", "scripts/audit-runtime-role-check.mjs", ["--connect"]],
      ["live_finance_role", "scripts/finance-runtime-role-check.mjs", ["--connect"]],
    ]) {
      const res = runSubScript(script, scriptArgs);
      liveChecks.push({
        id,
        status: res.status === 0 ? PASS : FAIL,
        detail: res.stdout || res.stderr || `Exited with code ${res.status}`,
      });
    }
  }

  const allChecks = [...report.checks, ...liveChecks];
  const hasFail = allChecks.some((c) => c.status === FAIL);
  const hasWarn = allChecks.some((c) => c.status === WARN);
  const verdict = hasFail ? FAIL : hasWarn ? WARN : PASS;

  if (args.includes("--json")) {
    console.log(JSON.stringify({ verdict, checks: allChecks }, null, 2));
  } else {
    console.log("Imarisha Lodge release preflight (read-only, secrets redacted)");
    for (const check of allChecks) {
      console.log(`${check.status.padEnd(5)} ${check.id}: ${check.detail}`);
    }
    console.log(`\nOverall verdict: ${verdict}`);
  }

  return hasFail ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main();
}
