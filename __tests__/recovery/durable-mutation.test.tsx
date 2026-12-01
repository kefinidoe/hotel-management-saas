// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DurableMutationProvider, readDurableAttempt, useDurableMutation } from "@/components/recovery/DurableMutationProvider";

const key = "hms:pending-mutation:v1:hotel-a:actor-a";
function Form() {
  const { submit } = useDurableMutation();
  return <button onClick={() => { void submit("PURCHASE", "/api/purchases", "POST", { inventoryItemId: "item", supplier: "Vendor", quantity: 2, unitCost: 1 }).catch(() => {}); }}>Submit</button>;
}
function mount(hotelId = "hotel-a", actorId = "actor-a") {
  return render(<DurableMutationProvider hotelId={hotelId} actorId={actorId}><Form /></DurableMutationProvider>);
}
beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, fn: (lock: object | null) => Promise<unknown>) => fn({}) } });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe("durable mutation recovery", () => {
  it("persists the exact request before sending and recovers it after navigation", async () => {
    const fetchMock = vi.fn(async (_url: string, _options: RequestInit) => { expect(localStorage.getItem(key)).not.toBeNull(); throw new Error("network lost"); });
    vi.stubGlobal("fetch", fetchMock);
    const first = mount(); fireEvent.click(screen.getByText("Submit"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const saved = JSON.parse(localStorage.getItem(key)!);
    expect(JSON.parse(saved.body)).toEqual({ inventoryItemId: 'item', supplier: 'Vendor', quantity: 2, unitCost: 1 });
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ "Idempotency-Key": saved.key, "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "actor-a" });
    first.unmount(); mount();
    expect(await screen.findByText(/Unresolved purchase request/)).toBeTruthy();
    fireEvent.click(screen.getByText("Submit"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(localStorage.getItem(key)!).key).toBe(saved.key);
  });
  it("preserves attempts on HTTP rejection and hides them from other contexts", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "no" }), { status: 403 })));
    const first = mount(); fireEvent.click(screen.getByText("Submit"));
    await waitFor(() => expect(localStorage.getItem(key)).not.toBeNull()); first.unmount();
    mount("hotel-b", "actor-a"); expect(screen.queryByText(/Unresolved purchase/)).toBeNull();
    expect(localStorage.getItem(key)).not.toBeNull();
  });
  it("fails closed without cross-tab locks or storage and rejects malformed saved data", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
    mount(); fireEvent.click(screen.getByText("Submit"));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(fetchMock).not.toHaveBeenCalled(); cleanup();
    localStorage.setItem(key, '{');
    expect(() => readDurableAttempt(localStorage, key, "hotel-a", "actor-a")).toThrow(/unreadable/);
    mount(); expect(await screen.findByText(/unreadable/)).toBeTruthy();
  });
  it("blocks a different payload and fails closed when another tab holds the lock", async () => {
    const fetchMock = vi.fn(async () => { throw new Error("offline"); }); vi.stubGlobal("fetch", fetchMock);
    mount(); fireEvent.click(screen.getByText("Submit"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const saved = JSON.parse(localStorage.getItem(key)!); saved.body = '{"quantity":3}';
    localStorage.setItem(key, JSON.stringify(saved));
    fireEvent.click(screen.getByText("Submit")); await new Promise(resolve => setTimeout(resolve, 0));
    expect(fetchMock).toHaveBeenCalledOnce();
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_n: string, _o: unknown, fn: (lock: null) => Promise<unknown>) => fn(null) } });
    fireEvent.click(screen.getByText("Submit")); await new Promise(resolve => setTimeout(resolve, 0));
    expect(fetchMock).toHaveBeenCalledOnce(); expect(localStorage.getItem(key)).not.toBeNull();
  });
  it("clears a saved request only after a valid successful response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: 'ok', hotelId: 'hotel-a', inventoryItemId: 'item', supplier: 'Vendor', invoiceNumber: null, quantity: '2', unitCost: '1', totalCost: '2', createdById: 'actor-a', purchaseDate: '2026-01-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z' }), { status: 201, headers: { "content-type": "application/json" } })));
    mount(); fireEvent.click(screen.getByText("Submit"));
    await waitFor(() => expect(screen.queryByText(/Unresolved purchase request/)).toBeNull());
    expect(localStorage.getItem(key)).toBeNull();
  });
  it.each([
    { operation: "OPENING_BALANCE", path: "/api/inventory", method: "POST", body: {sku:"sku",name:"Rice",category:"Food",unit:"g",currentStock:2,reorderLevel:1,costPerUnit:1,supplier:null}, outcome: {id:"i",hotelId:"hotel-a",sku:"sku",name:"Rice",category:"Food",unit:"g",currentStock:"2",reorderLevel:"1",costPerUnit:"1",supplier:null,createdAt:"2026-01-01T00:00:00Z"}, status:201 },
    { operation: "PURCHASE", path: "/api/purchases", method: "POST", body: {inventoryItemId:"i",supplier:"Vendor",quantity:2,unitCost:1}, outcome: {id:"p",hotelId:"hotel-a",inventoryItemId:"i",supplier:"Vendor",invoiceNumber:null,quantity:"2",unitCost:"1",totalCost:"2",createdById:"actor-a",purchaseDate:"2026-01-01T00:00:00Z",createdAt:"2026-01-01T00:00:00Z"}, status:201 },
    { operation: "WASTAGE", path: "/api/wastage", method: "POST", body: {inventoryItemId:"i",quantity:2,reason:"OTHER",accountableName:"Cook"}, outcome: {id:"w",hotelId:"hotel-a",inventoryItemId:"i",quantity:"2",reason:"OTHER",recordedById:"actor-a",accountableName:"Cook",accountableUserId:null,department:null,createdAt:"2026-01-01T00:00:00Z"}, status:201 },
    { operation: "ADJUSTMENT", path: "/api/inventory/i", method: "PATCH", body: {newQuantity:2,expectedQuantity:3,expectedVersion:0,reason:"count"}, outcome: {ok:true,movement:{id:"m",hotelId:"hotel-a",inventoryItemId:"i",userId:"actor-a",type:"ADJUSTMENT",quantity:"-1",beforeQty:"3",afterQty:"2",createdAt:"2026-01-01T00:00:00Z"}}, status:200 },
  ] as const)("keeps the $operation key after a malformed success and retries exactly", async c => {
    const fetchMock=vi.fn().mockResolvedValueOnce(new Response('{}',{status:c.status})).mockResolvedValueOnce(new Response(JSON.stringify(c.outcome),{status:c.status}));
    vi.stubGlobal("fetch",fetchMock);
    function Mutation() { const {submit}=useDurableMutation(); return <button onClick={()=>{void submit(c.operation,c.path,c.method,c.body).catch(()=>{});}}>Change stock</button>; }
    render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><Mutation /></DurableMutationProvider>);
    fireEvent.click(screen.getByText("Change stock"));
    await waitFor(()=>expect(fetchMock).toHaveBeenCalledTimes(1));
    const saved=localStorage.getItem(key); expect(saved).not.toBeNull();
    fireEvent.click(await screen.findByText("Retry saved request"));
    await waitFor(()=>expect(localStorage.getItem(key)).toBeNull());
    expect(fetchMock.mock.calls[1][1]).toEqual(fetchMock.mock.calls[0][1]);
  });
  it("does not send a request too large for the recovery record", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    function Oversized() { const { submit } = useDurableMutation(); return <button onClick={() => { void submit("RESERVATION_CREATE", "/api/reservations", "POST", { guestName: "x".repeat(17000) }).catch(() => {}); }}>Oversized</button>; }
    render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><Oversized /></DurableMutationProvider>);
    fireEvent.click(screen.getByText("Oversized")); await new Promise(resolve => setTimeout(resolve, 0));
    expect(fetchMock).not.toHaveBeenCalled(); expect(localStorage.getItem(key)).toBeNull();
  });
  it("retains a reservation payload and key after a lost or malformed response and recovers the exact attempt", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError("network lost")).mockResolvedValueOnce(new Response('{"id":"res-1"}', { status: 201 })).mockResolvedValueOnce(new Response('{"id":"res-1","code":"R1"}', { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    function Booking() { const { submit } = useDurableMutation(); return <button onClick={() => { void submit("RESERVATION_CREATE", "/api/reservations", "POST", { guestName: "Guest", roomId: "room" }).catch(() => {}); }}>Book</button>; }
    const first = render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><Booking /></DurableMutationProvider>);
    fireEvent.click(screen.getByText("Book")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const saved = localStorage.getItem(key); expect(saved).not.toBeNull(); first.unmount();
    render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><Booking /></DurableMutationProvider>);
    expect(await screen.findByText(/Unresolved reservation create/)).toBeTruthy();
    fireEvent.click(screen.getByText("Retry saved request")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(localStorage.getItem(key)).toBe(saved);
    fireEvent.click(screen.getByText("Retry saved request")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(localStorage.getItem(key)).toBeNull());
    expect(fetchMock.mock.calls[0][1]).toEqual(fetchMock.mock.calls[2][1]);
  });
  it("recovers a calendar update using the same stored key and rejects an incorrect success", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError("lost response"))
      .mockResolvedValueOnce(new Response('{"id":"res-1","status":"CONFIRMED"}', { status: 200 }))
      .mockResolvedValueOnce(new Response('{"id":"res-1","status":"CANCELLED"}', { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    function Cancel() { const { submit } = useDurableMutation(); return <button onClick={() => { void submit("RESERVATION_UPDATE", "/api/reservations/res-1", "PUT", { status: "CANCELLED", expected: { status: "CONFIRMED" } }).catch(() => {}); }}>Cancel booking</button>; }
    const first = render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><Cancel /></DurableMutationProvider>);
    fireEvent.click(screen.getByText("Cancel booking")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const saved = localStorage.getItem(key); expect(saved).not.toBeNull(); first.unmount();
    render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><Cancel /></DurableMutationProvider>);
    fireEvent.click(await screen.findByText("Retry saved request")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(localStorage.getItem(key)).toBe(saved);
    fireEvent.click(screen.getByText("Retry saved request")); await waitFor(() => expect(localStorage.getItem(key)).toBeNull());
    expect(fetchMock.mock.calls[0][1]).toEqual(fetchMock.mock.calls[2][1]);
  });
  it.each([
    { hotelId: "other" }, { requestedById: "other" }, { status: "APPROVED" }, { amount: "99.00" },
    { description: "wrong" }, { id: "" }, { createdAt: "not-a-date" }, { supplier: "unexpected" },
  ])("preserves an expense creation on a mismatched response: %o", async change => {
    const valid = { id: "expense", hotelId: "hotel-a", requestedById: "actor-a", status: "PENDING_APPROVAL", category: "Supplies", description: "Soap", amount: "12.50", paymentMethod: "Cash", supplier: null, reference: null, createdAt: "2026-11-03T10:00:00.000Z" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...valid, ...change }), { status: 201, headers: { "content-type": "application/json" } })));
    function Create() { const { submit } = useDurableMutation(); return <button onClick={() => { void submit("EXPENSE_CREATE", "/api/expenses", "POST", { category: "Supplies", description: "Soap", amount: 12.5, paymentMethod: "Cash" }).catch(() => {}); }}>Create</button>; }
    render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><Create /></DurableMutationProvider>);
    fireEvent.click(screen.getByText("Create"));
    expect(await screen.findByText(/Unresolved expense create/)).toBeTruthy();
    await waitFor(() => expect(localStorage.getItem(key)).not.toBeNull());
  });
  it("preserves an expense review until the response matches the saved decision and expense", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response('{"id":"other","status":"APPROVED"}', { status: 200 })).mockResolvedValueOnce(new Response('{"id":"e1","status":"APPROVED"}', { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    function Review() { const { submit } = useDurableMutation(); return <button onClick={() => { void submit("EXPENSE_REVIEW", "/api/expenses/e1", "PATCH", { status: "APPROVED" }).catch(() => {}); }}>Review</button>; }
    render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><Review /></DurableMutationProvider>);
    fireEvent.click(screen.getByText("Review"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem(key)).not.toBeNull();
    expect(await screen.findByText(/Unresolved expense review/)).toBeTruthy();
    fireEvent.click(screen.getByText("Retry saved request"));
    await waitFor(() => expect(localStorage.getItem(key)).toBeNull());
    expect(fetchMock.mock.calls[0][1].headers).toEqual(fetchMock.mock.calls[1][1].headers);
  });
  it("retains recovery until explicit reconciliation even when a request is rejected", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{}', { status: 400, headers: { "content-type": "application/json" } })));
    mount(); fireEvent.click(screen.getByText("Submit"));
    await waitFor(() => expect(localStorage.getItem(key)).not.toBeNull());
    expect(await screen.findByText(/Unresolved purchase request/)).toBeTruthy();
  });
});
