import { describe, expect, it } from "vitest";
import { DEFAULT_PAID_GRACE_DAYS, parsePaidGraceDays } from "@/lib/subscription-policy";
import { planSubscriptionReminders } from "@/lib/subscription-reminder-plan";

describe("subscription lifecycle configuration", () => {
  it("uses the approved five-day grace unless explicitly configured", () => {
    expect(DEFAULT_PAID_GRACE_DAYS).toBe(5);
    expect(parsePaidGraceDays(undefined)).toBe(5);
    expect(parsePaidGraceDays("0")).toBe(0);
    expect(parsePaidGraceDays("14")).toBe(14);
  });
  it.each(["", "-1", "1.5", "15", "NaN", " 5", "05"])("rejects invalid grace period %s", value => {
    expect(() => parsePaidGraceDays(value)).toThrow();
  });
  it("plans trial and paid reminders relative to the exact expiry instant", () => {
    const end = new Date("2026-12-31T12:00:00.000Z");
    expect(planSubscriptionReminders("trial", end).map(r => [r.daysBeforeExpiry, r.scheduledAt.toISOString()])).toEqual([
      [7, "2026-12-24T12:00:00.000Z"], [3, "2026-12-28T12:00:00.000Z"],
      [1, "2026-12-30T12:00:00.000Z"], [0, "2026-12-31T12:00:00.000Z"],
    ]);
    expect(planSubscriptionReminders("paid", end).map(r => r.daysBeforeExpiry)).toEqual([7, 3, 1]);
    expect(() => planSubscriptionReminders("trial", new Date("invalid"))).toThrow();
  });
});
