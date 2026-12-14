// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import RecipesTab from "@/components/inventory/RecipesTab";
import InventoryClient from "@/components/inventory/InventoryClient";
import RestaurantClient from "@/components/restaurant/RestaurantClient";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const recipe = { id: "recipe", menuItemId: "dish", name: "Rice dish", category: "Food", sellingPrice: 5, portionsPerBatch: 1, costPerPortion: 2, profit: 3, profitMargin: 60, availablePortions: 0, limitingItem: "Rice", ingredients: [{ inventoryItemId: "item", name: "Rice", unit: "g", quantityPerBatch: 1, isActive: false }] };
const item = { id: "item", sku: "A", name: "Rice", category: "Food", unit: "g", currentStock: 10, stockVersion: 0, reorderLevel: 1, costPerUnit: 1, supplier: null, stockValue: 10, status: "IN_STOCK" as const };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function setup() { render(<RecipesTab inventoryItems={[item]} hotelId="hotel-a" actorId="manager-a" />); }
describe("recipe UI safety", () => {
  it("reports read failure and retries, showing inactive ingredients without invented currency", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Unavailable" }, 500)).mockResolvedValueOnce(json([recipe]));
    setup(); expect((await screen.findByRole("alert")).textContent).toContain("Could not load recipes");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Rice (inactive)")).toBeTruthy();
    expect(screen.getByText("Unavailable")).toBeTruthy();
    expect(screen.queryByText(/KSh/)).toBeNull();
  });
  it("warns on uncertain recipe deletion and blocks another until refresh", async () => {
    vi.stubGlobal("confirm", () => true);
    fetchMock.mockResolvedValueOnce(json([recipe])).mockRejectedValueOnce(new Error("offline"));
    setup(); await screen.findByText("Rice (inactive)");
    fireEvent.click(screen.getByTitle("Delete recipe"));
    expect((await screen.findByRole("alert")).textContent).toContain("Removal was not confirmed");
    expect((screen.getByTitle("Delete recipe") as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ headers: { "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "manager-a" } });
  });
  it("sends context on creation and blocks retry after a lost response", async () => {
    fetchMock.mockResolvedValueOnce(json([])).mockResolvedValueOnce(json([{ name: "Food", items: [{ id: "dish", name: "Dish" }] }])).mockRejectedValueOnce(new Error("offline"));
    setup(); await screen.findByText(/No recipes yet/); fireEvent.click(screen.getByRole("button", { name: "Create Recipe" }));
    await screen.findByRole("option", { name: "Food — Dish" });
    const selects = screen.getAllByRole("combobox");
    fireEvent.change(selects[0], { target: { value: "dish" } });
    fireEvent.change(selects[1], { target: { value: "item" } });
    fireEvent.change(screen.getByPlaceholderText("g"), { target: { value: "1" } });
    const submit = screen.getAllByRole("button", { name: "Create Recipe" })[1];
    fireEvent.click(submit);
    expect((await screen.findByText(/Recipe creation was not confirmed/))).toBeTruthy();
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: "POST", headers: { "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "manager-a" } });
  });
  it("links a standalone product as one portion of the selected inventory quantity", async () => {
    fetchMock.mockResolvedValueOnce(json([])).mockResolvedValueOnce(json([{ name: "Drinks", items: [{ id: "soda", name: "Soda" }] }])).mockResolvedValueOnce(json({ id: "link" })).mockResolvedValueOnce(json([]));
    setup(); await screen.findByText(/No recipes yet/); fireEvent.click(screen.getByRole("button", { name: "Link Stock Product" }));
    await screen.findByRole("option", { name: "Drinks — Soda" });
    const selects = screen.getAllByRole("combobox");
    fireEvent.change(selects[0], { target: { value: "soda" } });
    fireEvent.change(selects[1], { target: { value: "item" } });
    fireEvent.click(screen.getByRole("button", { name: "Link Product" }));
    await screen.findByRole("button", { name: "Link Stock Product" });
    const options = fetchMock.mock.calls[2][1];
    expect(JSON.parse(options.body)).toEqual({ menuItemId: "soda", portions: 1, ingredients: [{ inventoryItemId: "item", quantity: 1 }] });
  });
  it("shows menu read failure rather than a blank selectable menu", async () => {
    fetchMock.mockResolvedValueOnce(json([recipe])).mockResolvedValueOnce(json({ error: "Bad" }, 500));
    setup(); await screen.findByText("Rice (inactive)"); fireEvent.click(screen.getByRole("button", { name: "Create Recipe" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Could not load menu items");
    const buttons = screen.getAllByRole("button", { name: "Create Recipe" });
    expect((buttons[1] as HTMLButtonElement).disabled).toBe(true);
  });
  it("disables already-linked menu items, prevents duplicate ingredients, and warns on inactive ingredients", async () => {
    fetchMock
      .mockResolvedValueOnce(json([recipe]))
      .mockResolvedValueOnce(json([{ name: "Food", items: [{ id: "dish", name: "Rice dish" }, { id: "soup", name: "Soup" }] }]));
    render(
      <RecipesTab
        inventoryItems={[item, { ...item, id: "item-2", sku: "B", name: "Beans" }]}
        hotelId="hotel-a"
        actorId="manager-a"
      />
    );
    expect(await screen.findByText(/Contains inactive stock item/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create Recipe" }));
    const linkedOpt = (await screen.findByRole("option", { name: "Food — Rice dish (already linked)" })) as HTMLOptionElement;
    expect(linkedOpt.disabled).toBe(true);
    expect(screen.getByRole("option", { name: "Food — Soup" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "+ Add Ingredient" }));
    const selects = screen.getAllByRole("combobox");
    fireEvent.change(selects[1], { target: { value: "item" } });
    expect((screen.getByLabelText("Selected stock unit")).textContent).toBe("g");
    const secondRowOptions = Array.from(selects[2].querySelectorAll("option"));
    expect(secondRowOptions.find((o) => o.value === "item")?.disabled).toBe(true);
    expect(secondRowOptions.find((o) => o.value === "item-2")?.disabled).toBe(false);
  });
  it("opens the Recipes tab from URL search param and guides managers to link unlinked POS items", async () => {
    fetchMock.mockResolvedValue(json([]));
    render(
      <DurableMutationProvider hotelId="hotel-a" actorId="manager-a">
        <InventoryClient
          hotelId="hotel-a"
          actorId="manager-a"
          initialItems={[item]}
          initialTab="recipes"
          kpis={{ totalItems: 1, totalValue: 10, lowStock: 0, outOfStock: 0, todaysConsumption: 0, todaysPurchases: 0 }}
        />
      </DurableMutationProvider>
    );
    expect(await screen.findByRole("button", { name: "Link Stock Product" })).toBeTruthy();

    const posProps = {
      menu: [{ id: "cat", name: "Food", items: [{ id: "dish-1", name: "Unlinked Soup", price: 10, availablePortions: 0, stockLinkMissing: true }] }],
      activeTenantId: "hotel-a",
      activeUserId: "manager-a",
      currentUserRole: "MANAGER" as const,
      initialFolios: [],
      initialMethods: [{ id: "cash", name: "Cash" }],
      initialActivity: [],
      initialTodayTotal: 0,
    };
    const { rerender } = render(<RestaurantClient {...posProps} />);
    const link = screen.getByRole("link", { name: /Link in Inventory/ });
    expect(link.getAttribute("href")).toBe("/dashboard/inventory?tab=recipes");
    rerender(<RestaurantClient {...posProps} currentUserRole="CASHIER" />);
    expect(screen.queryByRole("link", { name: /Link in Inventory/ })).toBeNull();
  });
});
