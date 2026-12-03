import { describe, expect, it } from "vitest";
import { DEFAULT_PAID_GRACE_DAYS, parsePaidGraceDays } from "@/lib/subscription-policy";
describe("paid grace configuration", () => {
  it("defaults to five days and accepts explicit bounded integers", () => {
    expect(DEFAULT_PAID_GRACE_DAYS).toBe(5);
    expect(parsePaidGraceDays(undefined)).toBe(5);
    expect(parsePaidGraceDays("0")).toBe(0);
    expect(parsePaidGraceDays("14")).toBe(14);
  });
  it.each(["", "-1", "1.5", "15", "NaN", " 5", "05"])("rejects invalid configuration %s", value => {
    expect(() => parsePaidGraceDays(value)).toThrow();
  });
});
