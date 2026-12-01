// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import InventoryClient from "@/components/inventory/InventoryClient";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
vi.mock("@/components/inventory/PurchasesTab", () => ({ default: ({ onChange }: { onChange: () => void }) => <button onClick={onChange}>Refresh from purchase</button> }));
const item = { id: "item", sku: "SKU", name: "Rice", category: "Food", unit: "g", currentStock: 10, stockVersion: 1, reorderLevel: 2, costPerUnit: 2, supplier: null, stockValue: 20, status: "IN_STOCK" as const };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { localStorage.clear(); Object.defineProperty(navigator,"locks",{configurable:true,value:{request:async (_name:string,_options:unknown,fn:(lock:object)=>Promise<unknown>)=>fn({})}}); fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function setup() { render(<DurableMutationProvider hotelId="hotel-a" actorId="manager-a"><InventoryClient hotelId="hotel-a" actorId="manager-a" initialItems={[item]} kpis={{ totalItems: 1, totalValue: 20, lowStock: 0, outOfStock: 0, todaysConsumption: 5, todaysPurchases: 6 }} /></DurableMutationProvider>); fireEvent.click(screen.getByRole("button", { name: "Purchases" })); }
describe("inventory stock refresh", () => {
  it("updates displayed stock and summary after purchase", async () => {
    fetchMock.mockResolvedValueOnce(json([{ ...item, currentStock: 25, stockValue: 50 }])); setup();
    fireEvent.click(screen.getByRole("button", { name: "Refresh from purchase" }));
    expect(await screen.findByText("50")).toBeTruthy();
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ headers: { "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "manager-a" }, cache: "no-store" });
    fireEvent.click(screen.getByRole("button", { name: "Stock Overview" }));
    expect(screen.getByText("25 g")).toBeTruthy();
    expect(screen.getByText(/Consumption Estimate \(at load\)/)).toBeTruthy();
  });
  it("keeps the last valid data but flags it stale on a failed refresh", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Not permitted" }, 403)).mockResolvedValueOnce(json([item])); setup();
    fireEvent.click(screen.getByRole("button", { name: "Refresh from purchase" }));
    expect((await screen.findByRole("alert")).textContent).toContain("may be stale");
    fireEvent.click(screen.getByRole("button", { name: "Stock Overview" }));
    expect((screen.getByRole("button", { name: "Adjust" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Retry stock refresh" }));
    await screen.findByText("10 g");
    expect((screen.getByRole("button", { name: "Adjust" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("sends removal context and refreshes after a confirmed result", async () => {
    vi.stubGlobal("confirm", () => true);
    fetchMock.mockResolvedValueOnce(json({ id: "item", mode: "deactivated" })).mockResolvedValueOnce(json([]));
    setup(); fireEvent.click(screen.getByRole("button", { name: "Stock Overview" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText("No items match your search.");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "DELETE", headers: { "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "manager-a" }, body: JSON.stringify({expectedSku:"SKU",expectedStockVersion:1}) });
  });
  it("blocks further removal and asks for verification after a lost response", async () => {
    vi.stubGlobal("confirm", () => true); fetchMock.mockRejectedValueOnce(new Error("offline"));
    setup(); fireEvent.click(screen.getByRole("button", { name: "Stock Overview" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Removal was not confirmed/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Delete" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("preserves a lost removal across navigation and retries the exact key without removing again", async () => {
    vi.stubGlobal("confirm", () => true);
    fetchMock.mockRejectedValueOnce(new Error("lost response")).mockResolvedValueOnce(json({id:"item",mode:"deleted"}));
    setup(); fireEvent.click(screen.getByRole("button", {name:"Stock Overview"})); fireEvent.click(screen.getByRole("button",{name:"Delete"}));
    expect(await screen.findByText(/Unresolved inventory remove request/)).toBeTruthy();
    const saved = localStorage.getItem("hms:pending-mutation:v1:hotel-a:manager-a"); expect(saved).toBeTruthy();
    const calls=fetchMock.mock.calls[0][1];
    cleanup(); setup();
    expect(await screen.findByText(/Unresolved inventory remove request/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Retry saved request"}));
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
    expect(fetchMock).toHaveBeenCalledTimes(2); expect(fetchMock.mock.calls[1][1]).toEqual(calls);
    expect(localStorage.getItem("hms:pending-mutation:v1:hotel-a:manager-a")).toBeNull();
  });
  it("does not clear a saved removal on a mismatched success",async()=>{
    vi.stubGlobal("confirm",()=>true); fetchMock.mockResolvedValueOnce(json({id:"other",mode:"deleted"}));
    setup(); fireEvent.click(screen.getByRole("button",{name:"Stock Overview"})); fireEvent.click(screen.getByRole("button",{name:"Delete"}));
    expect(await screen.findByText(/Unresolved inventory remove request/)).toBeTruthy();
    expect(localStorage.getItem("hms:pending-mutation:v1:hotel-a:manager-a")).not.toBeNull();
  });
  it("edits inventory details and refreshes only after a matching audited response",async()=>{
    fetchMock.mockResolvedValueOnce(json({id:"item",name:"Rice flour",category:"Food",supplier:null,reorderLevel:"2",costPerUnit:"2",auditId:"audit-1"})).mockResolvedValueOnce(json([{...item,name:"Rice flour"}]));
    setup(); fireEvent.click(screen.getByRole("button",{name:"Stock Overview"})); fireEvent.click(screen.getByRole("button",{name:"Edit"}));
    fireEvent.change(screen.getByLabelText("Name"),{target:{value:"Rice flour"}}); fireEvent.click(screen.getByRole("button",{name:"Save details"}));
    expect(await screen.findByText("Rice flour")).toBeTruthy();
    const body=JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({expected:{name:"Rice",costPerUnit:2},data:{name:"Rice flour",costPerUnit:"2"}});
    expect(fetchMock.mock.calls[0][1]).toMatchObject({method:"PATCH",headers:{"X-Expected-Hotel-Id":"hotel-a","X-Expected-Actor-Id":"manager-a"}});
  });
  it("retains an unconfirmed metadata edit across remount until matching audit response",async()=>{
    fetchMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(json({id:"item",name:"Rice flour",category:"Food",supplier:null,reorderLevel:"2",costPerUnit:"2",auditId:"audit-1"}));
    setup(); fireEvent.click(screen.getByRole("button",{name:"Stock Overview"})); fireEvent.click(screen.getByRole("button",{name:"Edit"}));
    fireEvent.change(screen.getByLabelText("Name"),{target:{value:"Rice flour"}}); fireEvent.click(screen.getByRole("button",{name:"Save details"}));
    expect(await screen.findByText(/Unresolved inventory metadata request/)).toBeTruthy(); const original=fetchMock.mock.calls[0][1];
    cleanup(); setup(); expect(await screen.findByText(/Unresolved inventory metadata request/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Retry saved request"}));
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
    expect(fetchMock.mock.calls[1][1]).toEqual(original); expect(localStorage.getItem("hms:pending-mutation:v1:hotel-a:manager-a")).toBeNull();
  });
  it("ignores an older response that resolves after the latest refresh", async () => {
    let first!: (response: Response) => void, second!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>(r => { first = r; })).mockReturnValueOnce(new Promise<Response>(r => { second = r; })); setup();
    fireEvent.click(screen.getByRole("button", { name: "Refresh from purchase" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh from purchase" }));
    await act(async () => second(json([{ ...item, currentStock: 30, stockValue: 60 }])));
    await act(async () => first(json([{ ...item, currentStock: 15, stockValue: 30 }])));
    fireEvent.click(screen.getByRole("button", { name: "Stock Overview" }));
    expect(screen.getByText("30 g")).toBeTruthy(); expect(screen.queryByText("15 g")).toBeNull();
  });
});
