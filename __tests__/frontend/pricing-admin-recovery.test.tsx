// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import PricingClient from "@/components/pricing/PricingClient";

const bundle = (rate: number) => ({ currency: "KES", hotelName: "Example", settings: { pricingModel: "LEGACY_BASE_RATE" as const, useOccupancyRates: false, useMealPlans: false, useSeasonalPricing: false, useWeekendPricing: false, useChildPricing: false, useExtraBeds: false, useTaxes: false, pricesIncludeTax: false }, roomTypes: [{ id: "room", name: "Standard", baseRate: rate, capacity: 2, rates: [] }], occupancies: [{ id: "single", name: "Single", description: null, minAdults: 1, maxAdults: 1, maxChildren: 0, sortOrder: 0, isActive: true }], mealPlans: [], adjustments: [], extraBeds: [], childRules: [], taxes: [] });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function submit() { fireEvent.click(screen.getByRole("button", { name: "Save rates" })); }

describe("pricing management recovery", () => {
  it("hides stale prices after an uncertain write and restores them only after a fresh read", async () => {
    fetchMock.mockRejectedValueOnce(new Error("connection lost")).mockResolvedValueOnce(json(bundle(250)));
    render(<PricingClient initialBundle={bundle(100)} />); submit();
    expect((await screen.findByRole("alert")).textContent).toMatch(/outcome or current pricing is unavailable/);
    expect(screen.queryByRole("button", { name: /Standard/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry pricing" }));
    expect((await screen.findByRole("button", { name: /Standard/ })).textContent).toContain("250");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("distinguishes a saved change from a failed refresh, hides stale values and allows recovery", async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: true })).mockResolvedValueOnce(json({ error: "unavailable" }, 503)).mockResolvedValueOnce(json(bundle(300)));
    render(<PricingClient initialBundle={bundle(100)} />); submit();
    expect((await screen.findByRole("alert")).textContent).toMatch(/change was saved, but current pricing could not be reloaded/i);
    expect(screen.queryByRole("button", { name: /Standard/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry pricing" }));
    expect((await screen.findByRole("button", { name: /Standard/ })).textContent).toContain("300");
  });
});
