// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DynamicPricingRules from "@/components/settings/DynamicPricingRules";
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
afterEach(() => vi.unstubAllGlobals());
it("creates a meal rate and shows that activation is unavailable", async () => {
  const bundle = { useCustomRateRules: false, activationAvailable: false, mealPlanRates: [], occupancyRateRules: [] };
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? response({ id: "new" }, 201) : response(bundle));
  vi.stubGlobal("fetch", fetchMock); render(<DynamicPricingRules />);
  expect((await screen.findByLabelText("Enable Dynamic Pricing Rules") as HTMLInputElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "BB" } });
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Breakfast" } });
  fireEvent.change(screen.getByLabelText("Price per night"), { target: { value: "250" } });
  fireEvent.click(screen.getByRole("button", { name: "Save meal plan" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/settings/pricing/rules", expect.objectContaining({ method: "POST", body: JSON.stringify({ kind: "meal", code: "BB", name: "Breakfast", perGuest: true, isActive: true, pricePerNight: 250 }) })));
  expect(await screen.findByRole("status")).toBeTruthy();
});
it("hides stale rules after a lost save response and reloads before editing", async () => {
  const first = { useCustomRateRules: false, activationAvailable: true, mealPlanRates: [{ id: "a", code: "BB", name: "Breakfast", pricePerNight: 100, perGuest: true, isActive: true }], occupancyRateRules: [] };
  const next = { ...first, mealPlanRates: [{ ...first.mealPlanRates[0], pricePerNight: 250 }] };
  const fetchMock = vi.fn().mockResolvedValueOnce(response(first)).mockRejectedValueOnce(new Error("lost response")).mockResolvedValueOnce(response(next));
  vi.stubGlobal("fetch", fetchMock); render(<DynamicPricingRules />);
  expect(await screen.findByText(/100\/night/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "NEW" } });
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "New" } });
  fireEvent.click(screen.getByRole("button", { name: "Save meal plan" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/save outcome/);
  expect(screen.queryByText(/100\/night/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Save meal plan" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry pricing rules" }));
  expect(await screen.findByText(/250\/night/)).toBeTruthy();
  expect((screen.getByLabelText("Code") as HTMLInputElement).value).toBe("");
});
it("distinguishes a committed save from a failed refresh", async () => {
  const bundle = { useCustomRateRules: false, activationAvailable: true, mealPlanRates: [], occupancyRateRules: [] };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response(bundle)).mockResolvedValueOnce(response({ id:"new" },201)).mockResolvedValueOnce(response({},503)).mockResolvedValueOnce(response(bundle)));
  render(<DynamicPricingRules />); await screen.findByLabelText("Code");
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "BB" } });
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Breakfast" } });
  fireEvent.click(screen.getByRole("button", { name: "Save meal plan" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/change was saved/);
  fireEvent.click(screen.getByRole("button", { name: "Retry pricing rules" }));
  expect(await screen.findByLabelText("Code")).toBeTruthy();
});
