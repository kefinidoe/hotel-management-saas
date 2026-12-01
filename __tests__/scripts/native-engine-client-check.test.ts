import { describe, expect, it } from "vitest";
import { assessNativeClient } from "@/scripts/native-engine-client-check.mjs";
const commit = "393aa359c9ad4a4bb28630fb5613f9c281cde053";
function engine() {
  return { _engineConfig: { generator: { config: { engineType: "library" } } },
    _engine: { name: "LibraryEngine", libraryStarted: true, library: { QueryEngine: () => {} }, versionInfo: { commit } } };
}
describe("native Prisma diagnostic", () => {
  it("requires a running, pinned native library engine", () => expect(assessNativeClient(engine(), commit).ok).toBe(true));
  it("fails closed on unknown, wasm, stopped and wrong-commit engines", () => {
    const e = engine();
    expect(assessNativeClient({}, commit).ok).toBe(false);
    e._engineConfig.generator.config.engineType = "wasm"; expect(assessNativeClient(e, commit).ok).toBe(false);
    e._engineConfig.generator.config.engineType = "library"; e._engine.libraryStarted = false; expect(assessNativeClient(e, commit).ok).toBe(false);
    e._engine.libraryStarted = true; e._engine.versionInfo.commit = "wrong"; expect(assessNativeClient(e, commit).ok).toBe(false);
  });
});
