// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import PurchasesTab from "@/components/inventory/PurchasesTab";
import WastageTab from "@/components/inventory/WastageTab";
import MovementsTab from "@/components/inventory/MovementsTab";
vi.mock("@/components/recovery/DurableMutationProvider", () => ({ useDurableMutation: () => ({ submit: vi.fn() }) }));
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const purchase = { id: "p", itemName: "Rice", unit: "g", supplier: "Farm", invoiceNumber: null, quantity: 10, unitCost: 1.2345, totalCost: 12.35, purchaseDate: "2026-11-01T00:00:00Z", createdByName: "Former staff" };
const waste = { id: "w", itemName: "Egg", unit: "pcs", quantity: 1, reason: "SPOILAGE", department: null, accountableName: "Chef", recordedByName: "Manager", createdAt: "2026-11-01T00:00:00Z", value: 1.25 };
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("inventory history recovery", () => {
  it("shows errors rather than treating an error object as a list, then retries", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Not permitted" }, 403)).mockResolvedValueOnce(json([purchase]));
    render(<PurchasesTab inventoryItems={[]} onChange={() => {}} />);
    expect(await screen.findByRole("alert")).toBeTruthy(); expect(screen.queryByText("No purchases recorded yet.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Rice")).toBeTruthy(); expect(screen.getByText("1.2345")).toBeTruthy();
    expect(screen.getByText(/purchase currency is not recorded/)).toBeTruthy();
  });
  it("rejects malformed success payloads and renders the current-cost warning", async () => {
    fetchMock.mockResolvedValueOnce(json({ message: "bad" })).mockResolvedValueOnce(json([waste]));
    render(<WastageTab inventoryItems={[]} onChange={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toContain("invalid");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Egg")).toBeTruthy();
    expect(screen.getByText(/estimates using each item's current cost/)).toBeTruthy();
    expect(screen.getByText("1.25")).toBeTruthy();
  });
  it("shows movement errors and retries without claiming there is no history", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(json([{ id: "m", itemName: "Rice", unit: "g", type: "PURCHASE", quantity: 2, beforeQty: 1, afterQty: 3, reference: null, userName: "Former staff", createdAt: "2026-11-01T00:00:00Z" }]));
    render(<MovementsTab />);
    expect(await screen.findByRole("alert")).toBeTruthy(); expect(screen.queryByText("No stock movements yet.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Rice")).toBeTruthy(); expect(screen.getByText("Former staff")).toBeTruthy();
  });
  it("ignores a completed request after unmount", async () => {
    let resolve!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>(r => { resolve = r; }));
    const view = render(<PurchasesTab inventoryItems={[]} onChange={() => {}} />);
    const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;
    view.unmount(); expect(signal.aborted).toBe(true);
    await act(async () => { resolve(json([purchase])); });
    expect(screen.queryByText("Rice")).toBeNull();
  });
});
