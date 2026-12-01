import { describe, expect, it } from "vitest";
import { hotelBusinessDay } from "@/lib/business-day";

describe("hotel business day", () => {
  it("uses Nairobi's calendar day even while the server is still on the previous UTC day", () => {
    const day = hotelBusinessDay("Africa/Nairobi", new Date("2026-11-03T22:30:00.000Z"));
    expect(day.date).toBe("2026-11-04");
    expect(day.calendarStart.toISOString()).toBe("2026-11-04T00:00:00.000Z");
    expect(day.calendarEnd.toISOString()).toBe("2026-11-05T00:00:00.000Z");
    expect(day.instantStart.toISOString()).toBe("2026-11-03T21:00:00.000Z");
    expect(day.instantEnd.toISOString()).toBe("2026-11-04T21:00:00.000Z");
  });
  it.each([
    ["2026-03-08T17:00:00Z", 23], ["2026-11-01T17:00:00Z", 25],
  ])("handles daylight-saving day length for %s", (now, hours) => {
    const day = hotelBusinessDay("America/New_York", new Date(now));
    expect((day.instantEnd.getTime() - day.instantStart.getTime()) / 3_600_000).toBe(hours);
    expect((day.calendarEnd.getTime() - day.calendarStart.getTime()) / 3_600_000).toBe(24);
  });
  it("handles a timezone where midnight was skipped", () => {
    const day = hotelBusinessDay("America/Sao_Paulo", new Date("2018-11-04T12:00:00Z"));
    expect(day.instantStart.toISOString()).toBe("2018-11-04T03:00:00.000Z");
    expect((day.instantEnd.getTime() - day.instantStart.getTime()) / 3_600_000).toBe(23);
  });
  it("rejects invalid time zones and clocks instead of guessing", () => {
    expect(() => hotelBusinessDay("invalid/zone", new Date())).toThrow();
    expect(() => hotelBusinessDay("", new Date())).toThrow();
    expect(() => hotelBusinessDay("UTC", new Date("invalid"))).toThrow();
  });
});
