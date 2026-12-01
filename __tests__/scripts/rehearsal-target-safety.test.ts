import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertNoLibpqTargetOverrides } from "@/scripts/rehearsal-target-safety.mjs";

describe("libpq rehearsal target guard", () => {
  it.each(["host=remote", "hostaddr=192.0.2.10", "port=9999", "dbname=production", "service=x", "options=x", "HOST=remote"])("refuses URL override %s", query => {
    expect(() => assertNoLibpqTargetOverrides(new URL(`postgresql://postgres@127.0.0.1/test?${query}`), {})).toThrow();
  });
  it.each(["PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE", "PGOPTIONS"])("refuses ambient %s", name => {
    expect(() => assertNoLibpqTargetOverrides(new URL("postgresql://postgres@127.0.0.1/test"), { [name]: "unsafe" })).toThrow(name);
  });
  it("accepts explicit connection metadata without target overrides", () => {
    expect(() => assertNoLibpqTargetOverrides(new URL("postgresql://postgres@127.0.0.1:55444/test?sslmode=disable"), {})).not.toThrow();
  });
  it.each(["migration-rehearsal.mjs", "restore-rehearsal.mjs"])("%s refuses overrides before any database client is executed", script => {
    const dir = mkdtempSync(join(tmpdir(), "target-safety-"));
    try {
      const dump = join(dir, "fixture.sql");
      writeFileSync(dump, "SELECT 1;");
      const args = script.startsWith("restore") ? ["--dump", dump, "--allow-unverified"] : [];
      const env = { ...process.env };
      for (const key of ["PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE", "PGOPTIONS"]) delete env[key];
      const result = spawnSync(process.execPath, [join("scripts", script), ...args, "--base-url", "postgresql://postgres@127.0.0.1:55444/postgres?hostaddr=192.0.2.10", "--psql", join(dir, "must-not-execute")], { encoding: "utf8", env });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("refuses libpq target");
      expect(result.stderr).not.toContain("Could not run");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
