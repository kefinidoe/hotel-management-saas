// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import RestaurantClient from "@/components/restaurant/RestaurantClient";
import { tenantPOSStorageKey } from "@/lib/pos-checkout-ownership";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
const key = tenantPOSStorageKey("hotel-a");
const snapshot = (actorId?: string) => ({ hotelId: "hotel-a", ...(actorId ? { actorId } : {}), operation: "CHARGE_TO_ROOM", idempotencyKey: "room-attempt-123", items: [{ menuItemId: "item-a", name: "Soup", unitPrice: 100, quantity: 1 }], folioId: "folio-a", tableNumber: "1", timestamp: Date.now(), status: "UNCERTAIN" });
const props = { menu: [{ id: "cat", name: "Food", items: [{ id: "item-a", name: "Soup", price: 100, availablePortions: null }] }], activeTenantId: "hotel-a", activeUserId: "cashier-a", currentUserRole: "CASHIER" as const, initialFolios: [{ id: "folio-a", label: "Room 1" }], initialMethods: [{ id: "cash", name: "Cash" }], initialActivity: [], initialTodayTotal: 0 };
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, callback: (lock: object) => Promise<unknown>) => callback({}) } });
  fetchMock = vi.fn(async (url: string) => url === "/api/restaurant/open-folios"
    ? new Response("[]", { status: 200, headers: { "X-Active-Hotel-Id": "hotel-a" } })
    : new Response(JSON.stringify({ error: "uncertain" }), { status: 503, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { localStorage.clear(); sessionStorage.clear(); vi.unstubAllGlobals(); });

describe("restaurant actor recovery", () => {
  it.each([undefined, "cashier-b"])("preserves an unknown or different actor's saved attempt (%s)", async (actor) => {
    const raw = JSON.stringify(snapshot(actor)); localStorage.setItem(key, raw);
    render(<RestaurantClient {...props} />);
    expect(await screen.findByText("Recovery Requires Attention")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Check Server Status" }) as HTMLButtonElement).disabled).toBe(true);
    expect(localStorage.getItem(key)).toBe(raw);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("keeps a confirmed charge separate from unavailable activity and recovers the display on retry", async () => {
    localStorage.setItem(key, JSON.stringify(snapshot("cashier-a")));
    let activityRequests = 0;
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/restaurant/charge-to-room') return new Response(JSON.stringify({ ok: true, operation: 'CHARGE_TO_ROOM', idempotencyKey: 'room-attempt-123', requestFingerprint: 'a'.repeat(64), orderId: 'order', folioId: 'folio-a', guestName: 'Guest', total: 100 }), { status: 200 });
      if (url === '/api/restaurant/activity') return ++activityRequests === 1 ? new Response(JSON.stringify({ error: 'Unavailable' }), { status: 503 }) : new Response(JSON.stringify({ items: [], todayTotal: 70 }), { status: 200 });
      return new Response('[]', { status: 200, headers: { 'X-Active-Hotel-Id': 'hotel-a' } });
    });
    render(<RestaurantClient {...props} initialTodayTotal={55} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry Exact Room Charge' }));
    expect(await screen.findByText(/charged to Guest/)).toBeTruthy();
    expect(await screen.findByText(/Restaurant activity is unavailable/)).toBeTruthy();
    expect(screen.getByText(/Today's total unavailable/)).toBeTruthy();
    expect(localStorage.getItem(key)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry activity' }));
    await waitFor(() => expect(screen.getByText(/70 sold today/)).toBeTruthy());
    expect(screen.queryByText(/Restaurant activity is unavailable/)).toBeNull();
  });
  it("retries the original actor's saved room charge with the exact key and expected context, retaining uncertain outcomes", async () => {
    const raw = JSON.stringify(snapshot("cashier-a")); localStorage.setItem(key, raw);
    render(<RestaurantClient {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: "Retry Exact Room Charge" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/restaurant/charge-to-room", expect.anything()));
    const request = fetchMock.mock.calls.find(([url]) => url === "/api/restaurant/charge-to-room")?.[1] as RequestInit;
    expect(request.headers).toMatchObject({ "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "cashier-a", "X-Idempotency-Key": "room-attempt-123" });
    expect(JSON.parse(String(request.body))).toMatchObject({ folioId: "folio-a", tableNumber: "1", items: snapshot().items });
    await waitFor(() => expect(JSON.parse(localStorage.getItem(key)!).status).toBe("UNCERTAIN"));
    expect(JSON.parse(localStorage.getItem(key)!).actorId).toBe("cashier-a");
  });
});
