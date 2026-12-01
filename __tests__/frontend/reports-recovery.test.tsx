// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ReportsClient from "@/components/reports/ReportsClient";

function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
function data(url: string, total: number) {
  const query = new URL(url, "http://localhost").searchParams;
  const start = query.get("start")!, end = query.get("end")!;
  return { range: { start: `${start}T00:00:00Z`, end: `${end}T00:00:00Z`, startDate: start, endDate: end, timeZone: "Africa/Nairobi", bookingBasis: "STAY_OVERLAP" }, billed: [], billedTotal: total, collected: [], collectedTotal: 0, expensesBreakdown: [], expensesTotal: 0, netCashFlow: 0, bookingSummary: { totalBookings: 0, statusCounts: {}, bookedAccommodation: 0, cancelledAccommodation: 0, totalBilled: 0, amountPaid: 0, balanceDue: 0, creditBalance: 0 }, bookingHistory: [], restaurant: { summary: { revenue: 0, itemsSold: 0, saleLines: 0, payNowRevenue: 0, roomChargeRevenue: 0 }, revenueByDay: [], topItems: [], sales: [] }, inventory: { summary: { activeItems: 0, lowStockItems: 0, outOfStockItems: 0, currentStockValue: 0, usageCost: 0, wastageCost: 0 }, items: [] } };
}
function json(value: unknown, status = 200) { return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } }); }
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("report request freshness", () => {
  it("keeps the newest selected report when older responses resolve last", async () => {
    const first = deferred<Response>(), second = deferred<Response>();
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<ReportsClient />);
    fireEvent.click(screen.getByRole("button", { name: "This Year" }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => { second.resolve(json(data(fetchMock.mock.calls[1][0], 2222))); });
    expect(await screen.findByText("2,222")).toBeTruthy();
    await act(async () => { first.resolve(json(data(fetchMock.mock.calls[0][0], 1111))); });
    expect(screen.queryByText("1,111")).toBeNull();
    expect(screen.getByText("2,222")).toBeTruthy();
  });
  it("hides the prior report and export on a precision refusal, then permits export after a successful reload", async () => {
    fetchMock.mockImplementationOnce((url: string) => Promise.resolve(json(data(url, 1111))));
    fetchMock.mockResolvedValueOnce(json({ error: "Report values exceed the precision supported by this report and export. Review the records before continuing." }, 503));
    fetchMock.mockImplementationOnce((url: string) => Promise.resolve(json(data(url, 2222))));
    render(<ReportsClient />);
    expect(await screen.findByText("1,111")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "This Year" }));
    expect(await screen.findByText(/Report values exceed the precision/)).toBeTruthy();
    expect(screen.queryByText("1,111")).toBeNull();
    expect(screen.queryByRole("button", { name: "Download Excel" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Download PDF" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Last 7 Days" }));
    expect(await screen.findByText("2,222")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download Excel" })).toBeTruthy();
  });
  it("hides stale data and exports when the new report fails or has a different range", async () => {
    fetchMock.mockImplementationOnce((url: string) => Promise.resolve(json(data(url, 1111))));
    fetchMock.mockResolvedValueOnce(json({ error: "Database unavailable" }, 503));
    fetchMock.mockImplementationOnce((url: string) => Promise.resolve(json({ ...data(url, 9999), range: { startDate: "2000-01-01", endDate: "2000-01-02" } })));
    render(<ReportsClient />);
    expect(await screen.findByText("1,111")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "This Year" }));
    expect(await screen.findByText("Database unavailable")).toBeTruthy();
    expect(screen.queryByText("1,111")).toBeNull();
    expect(screen.queryByRole("button", { name: "Download Excel" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Last 7 Days" }));
    await waitFor(() => expect(screen.getByText("The report response does not match the selected date range.")).toBeTruthy());
    expect(screen.queryByText("9,999")).toBeNull();
  });
});
