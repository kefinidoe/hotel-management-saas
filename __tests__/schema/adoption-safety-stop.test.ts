// @vitest-environment node
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";

const script = path.resolve("scripts/migrate-adopt.mjs");

describe("adoption safety stop", () => {
  for (const args of [[], ["--execute", "--approved-by", "test", "--confirm-database", "disposable"], ["--apply-pending-with-psql"], ["--execute", "--apply-pending-with-psql", "--approved-by", "test", "--confirm-database", "disposable"]]) {
    it(`refuses ${args.join(" ") || "dry-run"} before invoking a database client`, () => {
      const result = spawnSync(process.execPath, [script, ...args], {
        encoding: "utf8",
        env: { NODE_ENV: "test", PATH: "/nonexistent", PSQL_BIN: "/nonexistent/client", SAAS_ENVIRONMENT: "rehearsal" },
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Migration adoption disabled");
      expect(result.stderr).toContain("No database was contacted");
      expect(result.stdout).not.toContain("prisma migrate resolve");
    });
  }
  it("still offers help without contacting a database", () => {
    const result = spawnSync(process.execPath, [script, "--help"], { encoding: "utf8", env: { NODE_ENV: "test", PATH: "/nonexistent" } });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("temporarily disabled");
  });
});
