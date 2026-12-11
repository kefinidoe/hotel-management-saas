#!/usr/bin/env node
/**
 * Generate a ROLLBACK-only rehearsal for the observed migration checksum mismatch.
 * This is not a repair tool and must not be run on a shared database: the SQL
 * takes an exclusive ledger lock. A schema/effects review and independently
 * reviewed production procedure are required before any real reconciliation.
 *
 * The generated statement compares all 34 completed entries with the checked-in
 * release manifest under a lock, then tests the single proposed metadata change.
 * It ends with ROLLBACK unconditionally; it does not apply the 13 migrations.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const migration = '20261008123000_multi_tenant_saas_init';
const lf = '1699ad5263e6870210b92292bfde03aa10fb173f3ca4d39a59036a00f602663a';
const crlf = '6badbe313401501aeab622f7082f4182a0313c5149a02757a7afd166f533eccc';
const hash = data => createHash('sha256').update(data).digest('hex');

export function buildRehearsal() {
  const manifest = JSON.parse(readFileSync(resolve(root, 'prisma/migration-release-manifest.json'), 'utf8'));
  if (!Array.isArray(manifest.migrations) || manifest.migrations.length !== 47) throw new Error('Unexpected release manifest');
  const names = new Set();
  for (const entry of manifest.migrations) {
    if (!/^[0-9]{14}_[a-z0-9_]+$/.test(entry.name) || !/^[a-f0-9]{64}$/.test(entry.sha256) || names.has(entry.name)) throw new Error('Invalid manifest');
    names.add(entry.name);
    const content = readFileSync(resolve(root, 'prisma/migrations', entry.name, 'migration.sql'));
    if (hash(content) !== entry.sha256) throw new Error('Migration file does not match manifest');
  }
  const original = readFileSync(resolve(root, 'prisma/migrations', migration, 'migration.sql'), 'utf8');
  if (original.includes('\r') || hash(original) !== lf || hash(original.replace(/\n/g, '\r\n')) !== crlf || manifest.migrations.find(e => e.name === migration)?.sha256 !== lf) throw new Error('Line-ending evidence differs');
  const expected = manifest.migrations.slice(0, 34);
  if (expected.at(-1)?.name !== '20261117120000_subscription_lifecycle_and_invoices') throw new Error('Unexpected applied prefix');
  const rows = expected.map(e => `('${e.name}','${e.name === migration ? crlf : e.sha256}')`).join(',\n      ');
  return `-- DISPOSABLE DATABASE ONLY. This script always rolls back.\nBEGIN;\nSET LOCAL lock_timeout = '3s';\nSET LOCAL statement_timeout = '30s';\nLOCK TABLE public."_prisma_migrations" IN ACCESS EXCLUSIVE MODE;\nDO $rehearsal$\nDECLARE affected integer;\nBEGIN\n  IF EXISTS (SELECT 1 FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL) THEN\n    RAISE EXCEPTION 'unfinished migration';\n  END IF;\n  IF (SELECT count(*) FROM public."_prisma_migrations" WHERE rolled_back_at IS NULL AND finished_at IS NOT NULL) <> 34 THEN\n    RAISE EXCEPTION 'unexpected applied count';\n  END IF;\n  IF EXISTS (\n    WITH expected(name, checksum) AS (VALUES\n      ${rows}\n    )\n    SELECT 1 FROM expected e FULL JOIN\n      (SELECT migration_name, checksum FROM public."_prisma_migrations" WHERE rolled_back_at IS NULL AND finished_at IS NOT NULL) a\n      ON a.migration_name = e.name AND a.checksum = e.checksum\n    WHERE e.name IS NULL OR a.migration_name IS NULL\n  ) THEN RAISE EXCEPTION 'unexpected applied ledger'; END IF;\n  UPDATE public."_prisma_migrations" SET checksum='${lf}'\n   WHERE migration_name='${migration}' AND checksum='${crlf}' AND finished_at IS NOT NULL AND rolled_back_at IS NULL;\n  GET DIAGNOSTICS affected = ROW_COUNT;\n  IF affected <> 1 THEN RAISE EXCEPTION 'expected exactly one changed row'; END IF;\nEND $rehearsal$;\nROLLBACK;\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { process.stdout.write(buildRehearsal()); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
