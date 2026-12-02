// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import PlatformClient from "@/components/platform/PlatformClient";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("platform administration presentation", () => {
  it("distinguishes failed requests from empty data and offers a retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal("fetch", fetchMock);
    render(<PlatformClient />);
    expect(await screen.findByText(/Unable to refresh platform overview/)).toBeTruthy();
    expect(screen.getByText("Recent hotels could not be loaded.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hotel Directory" }));
    expect(await screen.findByText(/Unable to load the hotel directory/)).toBeTruthy();
    expect(screen.getByText("Hotel directory could not be loaded.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Subscriptions & Plans" }));
    expect(await screen.findByText(/Unable to load subscriptions/)).toBeTruthy();
    expect(screen.getByText("Subscriptions could not be loaded.")).toBeTruthy();
    const calls = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(calls));
  });

  it("labels filters and describes the limited audit view", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string) => Promise.resolve({ ok: true, json: async () => url.includes("overview") ? { metrics: {}, recentHotels: [], recentAuditLogs: [] } : { hotels: [], subscriptions: [], totalPages: 1 } })));
    render(<PlatformClient />);
    fireEvent.click(screen.getByRole("button", { name: "Hotel Directory" }));
    expect(screen.getByRole("textbox", { name: "Search hotel directory by name or slug" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Filter hotels by lifecycle status" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Audit Trail" }));
    expect(screen.getByText(/not the complete audit history/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refresh audit activity" })).toBeTruthy();
    await waitFor(() => expect(screen.getByText("No recent audit activity found.")).toBeTruthy());
  });
});
