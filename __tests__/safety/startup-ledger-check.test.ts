import { describe, expect, it } from "vitest";
import { compareStartupLedger } from "../../scripts/startup-ledger-check.mjs";

const hash = "a".repeat(64);
const manifest = { migrations: [{ name: "one", sha256: hash }, { name: "two", sha256: hash }] };
const row = (name: string) => ({ migration_name: name, checksum: hash, finished_at: new Date(), rolled_back_at: null });

describe("production startup migration ledger gate", () => {
  it("accepts exactly the reviewed release and an old rolled-back attempt", () => {
    expect(() => compareStartupLedger(manifest, [row("one"), row("two"), { ...row("one"), finished_at: null, rolled_back_at: new Date() }])).not.toThrow();
  });
  it("refuses newer databases, missing migrations, altered hashes, unfinished or duplicate migrations", () => {
    for (const ledger of [
      [row("one"), row("two"), row("newer")],
      [row("one")],
      [row("one"), { ...row("two"), checksum: "b".repeat(64) }],
      [row("one"), row("two"), { ...row("one"), finished_at: null }],
      [row("one"), row("two"), row("one")],
    ]) expect(() => compareStartupLedger(manifest, ledger)).toThrow();
  });
  it("rejects missing, empty or duplicated manifests", () => {
    for (const bad of [null, { migrations: [] }, { migrations: [manifest.migrations[0], manifest.migrations[0]] }]) {
      expect(() => compareStartupLedger(bad, [row("one"), row("two")])).toThrow();
    }
  });
});
