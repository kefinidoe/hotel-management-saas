#!/usr/bin/env node
/** Read-only startup compatibility gate for `npm start`.
 *
 * A matching ledger is necessary, not sufficient, for release safety: it does
 * not prove migration effects, all-writer invariants, accounting correctness,
 * or provider integration. Direct `next start` and other entrypoints bypass this
 * npm lifecycle hook, so deployments must enforce the same gate independently.
 */
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { assertDatabaseTarget } from "./database-target-safety.mjs";
import { readMigrations, readReleaseManifest, verifyReleaseManifest } from "./migration-ledger.mjs";

export function compareStartupLedger(manifest, rows) {
  if (!manifest || !Array.isArray(manifest.migrations) || !manifest.migrations.length || !Array.isArray(rows)) {
    throw new Error("Release manifest or migration ledger is unavailable.");
  }
  const expected = new Map();
  for (const entry of manifest.migrations) {
    if (typeof entry.name !== "string" || !entry.name || !/^[a-f0-9]{64}$/.test(entry.sha256 || "") || expected.has(entry.name)) {
      throw new Error("Release manifest contains invalid or duplicate entries.");
    }
    expected.set(entry.name, entry.sha256);
  }
  const applied = new Map();
  for (const row of rows) {
    if (row.rolled_back_at != null) continue;
    if (row.finished_at == null) throw new Error("Migration ledger contains an unfinished migration.");
    if (!expected.has(row.migration_name)) throw new Error("Migration ledger contains a migration unknown to this release.");
    if (row.checksum !== expected.get(row.migration_name)) throw new Error("Migration ledger checksum does not match this release.");
    if (applied.has(row.migration_name)) throw new Error("Migration ledger contains duplicate applied migrations.");
    applied.set(row.migration_name, true);
  }
  if (applied.size !== expected.size) throw new Error("Migration ledger is missing one or more release migrations.");
}

export async function checkStartupLedger() {
  const databaseUrl = process.env.DATABASE_URL;
  assertDatabaseTarget({ environment: process.env.SAAS_ENVIRONMENT, identifier: process.env.SAAS_DATABASE_IDENTIFIER, databaseUrl, directUrl: process.env.DIRECT_URL });
  const migrations = readMigrations();
  const manifest = readReleaseManifest();
  const verification = verifyReleaseManifest(migrations, manifest);
  if (verification.problems.length || verification.warnings.length) throw new Error("Migration files do not match the release manifest or have unsafe line endings.");
  const { PrismaClient } = await import("@prisma/client");
  const client = new PrismaClient();
  try {
    // This is a metadata-only SELECT; it cannot change the migration ledger.
    const rows = await client.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations"`;
    compareStartupLedger(manifest, rows);
  } finally {
    await client.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  checkStartupLedger().then(() => {
    console.log("Startup migration ledger matches this release (schema effects are not verified).");
  }).catch(() => {
    // Do not print database URL or driver errors that can contain credentials.
    console.error("Startup refused: database identity, migration files or ledger could not be verified against this release. See docs/finance-release-readiness.md.");
    process.exitCode = 1;
  });
}
