// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import PricingClient from "@/components/pricing/PricingClient";

vi.mock("@/components/settings/DynamicPricingRules", () => ({ default: () => <section><h2>Dynamic Pricing Rules</h2><label>Rule draft<input /></label></section> }));
const bundle = { currency: "KES", hotelName: "Example", settings: { pricingModel: "LEGACY_BASE_RATE" as const, useOccupancyRates: false, useMealPlans: false, useSeasonalPricing: false, useWeekendPricing: false, useChildPricing: false, useExtraBeds: false, useTaxes: false, pricesIncludeTax: false }, roomTypes: [], occupancies: [], mealPlans: [], adjustments: [], extraBeds: [], childRules: [], taxes: [] };
afterEach(() => vi.restoreAllMocks());
describe("pricing page layout", () => {
  it("starts with the page heading and room rates, while dynamic pricing is a separate section", () => {
    render(<PricingClient initialBundle={bundle} />);
    expect(screen.getByRole("heading", { name: "Pricing & Rates" })).toBeTruthy();
    const navigation = screen.getByRole("navigation", { name: "Pricing sections" });
    expect(within(navigation).getByRole("button", { name: "Room rates" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("heading", { name: "Dynamic Pricing Rules" })).toBeNull();
    fireEvent.click(within(navigation).getByRole("button", { name: "Dynamic pricing" }));
    expect(screen.getByRole("heading", { name: "Dynamic Pricing Rules" })).toBeTruthy();
    expect(within(navigation).getByRole("button", { name: "Dynamic pricing" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByLabelText("Rule draft"), { target: { value: "not yet saved" } });
    fireEvent.click(within(navigation).getByRole("button", { name: "Extra beds & children" }));
    expect(screen.queryByRole("heading", { name: "Dynamic Pricing Rules" })).toBeNull();
    fireEvent.click(within(navigation).getByRole("button", { name: "Dynamic pricing" }));
    expect((screen.getByLabelText("Rule draft") as HTMLInputElement).value).toBe("not yet saved");
  });
});
