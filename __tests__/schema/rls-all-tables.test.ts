// @vitest-environment node
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = join(process.cwd(), "prisma/migrations");

describe("RLS and Data API lockdown across all migrated tables", () => {
  it("enables RLS and revokes PUBLIC, anon, and authenticated access on every table with no permissive migration policies", () => {
    const tables = new Set<string>();
    const rlsEnabled = new Set<string>();
    const revokedPublic = new Set<string>();
    const revokedAnon = new Set<string>();
    const revokedAuthenticated = new Set<string>();
    const policies: string[] = [];

    for (const entry of readdirSync(migrationsDir).sort()) {
      const file = join(migrationsDir, entry, "migration.sql");
      if (!existsSync(file)) continue;
      const sql = readFileSync(file, "utf8");

      for (const m of sql.matchAll(/CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:"?public"?\.)?"([^"]+)"/gi)) {
        tables.add(m[1]);
      }
      for (const m of sql.matchAll(/ALTER\s+TABLE\s+(?:"?public"?\.)?"([^"]+)"\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/gi)) {
        rlsEnabled.add(m[1]);
      }
      for (const m of sql.matchAll(/REVOKE\s+ALL\s+ON\s+TABLE\s+(?:"?public"?\.)?"([^"]+)"\s+FROM\s+PUBLIC\b/gi)) {
        revokedPublic.add(m[1]);
      }
      for (const m of sql.matchAll(/REVOKE\s+ALL\s+ON\s+TABLE\s+(?:"?public"?\.)?"([^"]+)"\s+FROM\s+anon\b/gi)) {
        revokedAnon.add(m[1]);
      }
      for (const m of sql.matchAll(/REVOKE\s+ALL\s+ON\s+TABLE\s+(?:"?public"?\.)?"([^"]+)"\s+FROM\s+authenticated\b/gi)) {
        revokedAuthenticated.add(m[1]);
      }
      for (const m of sql.matchAll(/CREATE\s+POLICY\s+[^;]+;/gi)) {
        policies.push(`${entry}: ${m[0]}`);
      }
    }

    const sorted = [...tables].sort();
    expect(sorted.length).toBeGreaterThan(0);
    expect(sorted.filter((t) => !rlsEnabled.has(t))).toEqual([]);
    expect(sorted.filter((t) => !revokedPublic.has(t))).toEqual([]);
    expect(sorted.filter((t) => !revokedAnon.has(t))).toEqual([]);
    expect(sorted.filter((t) => !revokedAuthenticated.has(t))).toEqual([]);
    expect(policies).toEqual([]);
  });
});
