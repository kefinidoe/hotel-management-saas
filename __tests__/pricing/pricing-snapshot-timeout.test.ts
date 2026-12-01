import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ transaction: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: state.transaction } }));
vi.mock("@/lib/pricing/delegates", () => ({ assertPricingDelegates: vi.fn(), requirePricingDelegate: vi.fn() }));
import { listPricingBundle } from "@/lib/pricing/admin";
import { loadPricingConfig } from "@/lib/pricing/config";

describe("pricing snapshot transaction failures", () => {
  beforeEach(() => { state.transaction.mockReset(); });

  it.each([
    ["administration", () => listPricingBundle("hotel-a")],
    ["pricing configuration", () => loadPricingConfig("hotel-a", "KES")],
  ])("%s uses a bounded repeatable-read snapshot and reports a closed transaction safely", async (_name, read) => {
    const original = Object.assign(new Error("transaction closed; private details"), { code: "P2028" });
    state.transaction.mockRejectedValue(original);
    let result: unknown;
    try { await read(); } catch (error) { result = error; }
    expect(result).toMatchObject({ code: "PRICING_CONFIG_UNREADABLE" });
    expect((result as Error).cause).toBe(original);
    expect(state.transaction.mock.calls[0][1]).toEqual({ isolationLevel: "RepeatableRead", timeout: 30_000 });
  });

  it("does not disguise an unrelated programming error", async () => {
    const original = new Error("unexpected error");
    state.transaction.mockRejectedValue(original);
    let result: unknown;
    try { await listPricingBundle("hotel-a"); } catch (error) { result = error; }
    expect(result).toBe(original);
  });
});
