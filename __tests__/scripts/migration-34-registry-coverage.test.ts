import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = "20261117120000_subscription_lifecycle_and_invoices";
const sql = readFileSync(`prisma/migrations/${migration}/migration.sql`, "utf8");
const digest = createHash("sha256").update(sql).digest("hex");
const registry = JSON.parse(readFileSync("prisma/migration-effect-registry.json", "utf8"));
const candidates = registry.effects.filter((entry: any) => entry.migration_name === migration);

describe("migration 34 candidate registry source coverage", () => {
  it("maps all nine statements, 25 columns and five inline constraints without claiming review", () => {
    const migrationEntry = registry.migrations.find((entry: any) => entry.name === migration);
    expect(migrationEntry.sha256).toBe(digest);
    expect(migrationEntry.coverage_status).toContain("INCOMPLETE");
    expect(migrationEntry.candidate_entry_count).toBe(39);
    expect(candidates).toHaveLength(39);
    expect(new Set(candidates.map((entry: any) => entry.id)).size).toBe(39);
    expect([...new Set(candidates.map((entry: any) => entry.statement_number))].sort()).toEqual([1,2,3,4,5,6,7,8,9]);
    expect(candidates.filter((entry: any) => entry.object_type === "column")).toHaveLength(25);
    expect(candidates.filter((entry: any) => entry.object_type === "constraint")).toHaveLength(5);
    for (const candidate of candidates) {
      expect(candidate.raw_sql_sha256).toBe(digest);
      expect(candidate.reviewer_status).toBe("NOT INDEPENDENTLY REVIEWED");
      expect(candidate.verification_status).toBe("UNRESOLVED");
      expect(sql.split("\n").slice(candidate.source_line_range.start - 1, candidate.source_line_range.end).join("\n")).toBe(candidate.source_statement);
      expect(candidate.catalog_properties_to_check.length).toBeGreaterThan(0);
    }
  });
});
