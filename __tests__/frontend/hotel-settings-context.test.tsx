// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import HotelSettingsClient from "@/components/settings/HotelSettingsClient";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("binds settings edits to the displayed hotel and actor and reports unapproved billing changes", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "This change would alter subscription billing using an unapproved price schedule." }), { status: 409 }));
  vi.stubGlobal("fetch", fetchMock);
  render(<HotelSettingsClient actorId="user-a" userRole="HOTEL_OWNER" initialHotel={{ id: "hotel-a", name: "Alpha", slug: "alpha", email: null, phone: null, address: null, currency: "KES", timezone: "UTC", status: "ACTIVE", updatedAt: "2026-01-01T00:00:00.000Z" }} />);
  fireEvent.change(screen.getByDisplayValue("KES — Kenyan Shilling"), { target: { value: "USD" } });
  fireEvent.click(screen.getByRole("button", { name: /Save Settings/i }));
  expect(await screen.findByText(/unapproved price schedule/)).toBeTruthy();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "user-a" });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).currency).toBe("USD");
  expect(screen.queryByText("Hotel settings updated successfully.")).toBeNull();
  expect(screen.getByText(/does not convert past transactions/i)).toBeTruthy();
});

it("links to dedicated branding and meal pages without duplicating forms", () => {
  const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
  render(<HotelSettingsClient actorId="user-a" userRole="HOTEL_OWNER" initialHotel={{ id: "hotel-a", name: "Alpha", slug: "alpha", email: null, phone: null, address: null, currency: "KES", timezone: "UTC", status: "ACTIVE", updatedAt: "2026-01-01T00:00:00.000Z" }} />);
  expect(screen.getByRole("link", { name: /Property Branding/ }).getAttribute("href")).toBe("/dashboard/settings/branding");
  expect(screen.getByRole("link", { name: /Meal Pricing/ }).getAttribute("href")).toBe("/dashboard/settings/meals");
  expect(screen.getByText(/saved separately/)).toBeTruthy();
  expect(screen.queryByText("Meal Plans & Modular Pricing")).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});
