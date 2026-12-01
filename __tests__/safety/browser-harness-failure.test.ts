import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
describe("browser harness failures", () => {
  it("never labels a failed browser launch PASS or creates a passing report", () => {
    const dir = mkdtempSync(join(tmpdir(), "browser-harness-fail-"));
    try {
      const json = join(dir, "report.json");
      const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: "postgresql://postgres@127.0.0.1:55444/hotel_verify_fresh", CHROME_PATH: "/nonexistent/chromium" };
      delete env.PGHOSTADDR; delete env.PGSERVICE; delete env.PGSERVICEFILE; delete env.PGOPTIONS;
      const result = spawnSync(process.execPath, ["scripts/browser-e2e.mjs", "--base", "http://127.0.0.1:3100", "--json", json, "--out", dir], { env, encoding: "utf8", timeout: 30000 });
      expect(result.status).toBe(1);
      expect(result.stdout).toContain("Result: FAIL"); expect(result.stdout).not.toContain("Result: PASS");
      const report = JSON.parse(readFileSync(json, "utf8"));
      expect(report.verdict).toBe("FAIL"); expect(report.totals.steps).toBe(0); expect(report.harnessError).toBeTruthy();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
