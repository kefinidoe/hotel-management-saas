// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import RefundHistory from "@/components/frontdesk/RefundHistory";
import FolioModal from "@/components/frontdesk/FolioModal";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("refund history in folio workflow", () => {
  it("opens refund history from the existing guest folio without exposing a submission action", async () => {
    window.sessionStorage.clear();
    fetchMock.mockImplementation((url: string) => {
      if (url === "/api/folios/folio-a") return Promise.resolve(json({ id: "folio-a", guestName: "Guest", isClosed: true, items: [], payments: [], required: 100, paid: 100, balance: 0 }));
      if (url === "/api/payment-methods") return Promise.resolve(json([]));
      if (url === "/api/folios/folio-a/refunds") return Promise.resolve(json({ available: false, refunds: [] }));
      return Promise.reject(new Error("unexpected request"));
    });
    render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="stay-a" canCheckout={false} canOverrideBalance={false} onClose={vi.fn()} onDone={vi.fn()} /></DurableMutationProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "View refund history" }));
    expect(await screen.findByText("Refunds are not available in this application yet.")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/folios/folio-a/refunds", { cache: "no-store" });
  });
  it("shows unavailable without offering a refund submission", async () => {
    fetchMock.mockResolvedValueOnce(json({ available: false, refunds: [] }));
    render(<RefundHistory folioId="folio-a" />);
    fireEvent.click(screen.getByRole("button", { name: "View refund history" }));
    expect(await screen.findByText("Refunds are not available in this application yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /refund payment|initiate refund/i })).toBeNull();
  });
  it("labels every state without claiming money was returned", async () => {
    const states = ["PENDING", "PROCESSING", "UNKNOWN", "SUCCEEDED", "FAILED"];
    fetchMock.mockResolvedValueOnce(json({ available: true, hasMore: true, refunds: states.map((state, i) => ({ id: `r${i}`, originalPaymentId: `p${i}`, amount: "12.50", currency: "KES", state, createdAt: "2026-01-01T00:00:00Z" })) }));
    render(<RefundHistory folioId="folio-a" />);
    fireEvent.click(screen.getByRole("button", { name: "View refund history" }));
    expect(await screen.findByText(/Recorded as successful/)).toBeTruthy();
    expect(screen.getByText(/Outcome uncertain/)).toBeTruthy();
    expect(screen.getByText(/Do not initiate another refund/)).toBeTruthy();
    expect(screen.getByText(/does not verify that money was returned/)).toBeTruthy();
    expect(screen.getByText(/latest 50 entries/)).toBeTruthy();
  });
  it("fails closed on malformed success and allows an explicit refresh", async () => {
    fetchMock.mockResolvedValueOnce(json({ available: true, refunds: [{ state: "SUCCEEDED" }], hasMore: false })).mockResolvedValueOnce(json({ available: false, refunds: [] }));
    render(<RefundHistory folioId="folio-a" />);
    fireEvent.click(screen.getByRole("button", { name: "View refund history" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Do not infer");
    fireEvent.click(screen.getByRole("button", { name: "Retry refund history" }));
    expect(await screen.findByText("Refunds are not available in this application yet.")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("does not show stale history after changing folios", async () => {
    let resolveFirst!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { resolveFirst = resolve; })).mockResolvedValueOnce(json({ available: true, hasMore: false, refunds: [] }));
    const { rerender } = render(<RefundHistory folioId="folio-a" />);
    fireEvent.click(screen.getByRole("button", { name: "View refund history" }));
    rerender(<RefundHistory folioId="folio-b" />);
    expect(await screen.findByText("No recorded refund operations.")).toBeTruthy();
    resolveFirst(json({ available: true, hasMore: false, refunds: [{ id: "old", originalPaymentId: "old-payment", amount: "1.00", currency: "KES", state: "SUCCEEDED", createdAt: "2026-01-01T00:00:00Z" }] }));
    await waitFor(() => expect(screen.queryByText(/old-payment/)).toBeNull());
  });
});
