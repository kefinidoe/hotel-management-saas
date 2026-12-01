import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

function run(args: string[], env: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, ["scripts/native-engine-verify.mjs", ...args], { encoding: "utf8", env });
}
describe("native-engine verifier refuses ambiguous evidence", () => {
  it("does not let the caller replace the pinned digest", () => {
    const result = run(["--expect-sha256", "0".repeat(64)], { ...process.env });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("must equal the repository's pinned");
  });
  it("does not fall back when the explicitly configured engine is missing", () => {
    const result = run(["--json"], { ...process.env, PRISMA_QUERY_ENGINE_LIBRARY: "/nonexistent/engine.node" });
    expect(result.status).toBe(2);
    const resultJson = JSON.parse(result.stdout);
    expect(resultJson.verdict).toBe("BLOCKED");
    expect(resultJson.checks[0].detail.searched).toHaveLength(1);
    expect(resultJson.checks[0].detail.searched[0].path).toBe(resolve("/nonexistent/engine.node"));
  });
});
