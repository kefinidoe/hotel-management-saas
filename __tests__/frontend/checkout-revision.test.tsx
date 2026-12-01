// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import FolioModal from "@/components/frontdesk/FolioModal";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
let fetchMock: ReturnType<typeof vi.fn>;
const folio = { id: "folio", guestName: "Guest", isClosed: false, items: [], payments: [], required: 0, paid: 0, balance: 0, financialFingerprint: "a".repeat(64) };
const review = { revision: "9007199254740993", folios: [{ id: "folio", isClosed: false, balance: "0.00", fingerprint: "a".repeat(64) }] };
beforeEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, fn: (lock: unknown) => Promise<unknown>) => fn({}) } }); fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); vi.stubGlobal("confirm", () => true); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function renderFolio() { return render(<DurableMutationProvider hotelId="hotel" actorId="actor-a"><FolioModal activeUserId="actor-a" activeTenantId="hotel" folioId="folio" reservationId="stay" canCheckout canOverrideBalance financialRevisionsEnabled onClose={vi.fn()} onDone={vi.fn()} /></DurableMutationProvider>); }
describe("checkout revision UI when enabled", () => {
  it("shows the authoritative review and submits the exact bigint revision as a string", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url === "/api/folios/folio") return Promise.resolve(json(folio));
      if (url === "/api/payment-methods") return Promise.resolve(json([]));
      if (url === "/api/reservations/stay/checkout-review") return Promise.resolve(json(review));
      if (url === "/api/check-out") return Promise.resolve(json({ ok: true, reservationId: "stay", folioId: "folio", folioIds: ["folio"], required: 0, paid: 0, balance: 0, replay: false }));
      return Promise.reject(new Error("unexpected"));
    });
    renderFolio();
    await screen.findByText(/financial revision were read together/);
    fireEvent.click(screen.getByRole("button", { name: "Complete Checkout" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url === "/api/check-out")).toBe(true));
    const request = fetchMock.mock.calls.find(([url]) => url === "/api/check-out")![1];
    expect(JSON.parse(request.body)).toMatchObject({ expectedFinancialRevision: "9007199254740993", expectedFolioBalances: [{ folioId: "folio", balance: "0.00", fingerprint: "a".repeat(64) }] });
  });
  it("fails closed for unavailable or malformed review", async () => {
    fetchMock.mockImplementation((url: string) => url === "/api/folios/folio" ? Promise.resolve(json(folio)) : url === "/api/payment-methods" ? Promise.resolve(json([])) : Promise.resolve(json({ revision: "01", folios: [] })));
    renderFolio();
    expect(await screen.findByText(/Financial review is unavailable/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Complete Checkout" }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/check-out")).toBe(false);
  });
});
