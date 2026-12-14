"use client";

import { useEffect, useRef, useState } from "react";
import { X, Plus, Trash2 } from "lucide-react";
import { ApiRequestError, apiErrorMessage, requestJson } from "@/lib/client-api";
import type { InventoryItemRow } from "./InventoryClient";

type MenuItemOption = { id: string; name: string; categoryName: string };
type IngredientRow = { inventoryItemId: string; quantity: string };

export default function CreateRecipeModal({
  inventoryItems,
  hotelId,
  actorId,
  onClose,
  onCreated,
  mode = "recipe",
  linkedMenuItemIds = [],
  initialMenuItemId = "",
}: {
  inventoryItems: InventoryItemRow[];
  hotelId: string;
  actorId: string;
  onClose: () => void;
  onCreated: () => void;
  mode?: "recipe" | "product";
  linkedMenuItemIds?: string[];
  initialMenuItemId?: string;
}) {
  const [menuItems, setMenuItems] = useState<MenuItemOption[]>([]);
  const [menuItemId, setMenuItemId] = useState(initialMenuItemId);
  const [portions, setPortions] = useState("1");
  const [rows, setRows] = useState<IngredientRow[]>([{ inventoryItemId: "", quantity: mode === "product" ? "1" : "" }]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const value = await requestJson<unknown>("/api/menu", { signal: controller.signal, cache: "no-store" });
        if (!Array.isArray(value) || !value.every(c => c && typeof c.name === "string" && Array.isArray(c.items) && c.items.every((i: unknown) => i && typeof i === "object" && typeof (i as MenuItemOption).id === "string" && typeof (i as MenuItemOption).name === "string"))) throw new Error("Invalid menu response");
        setMenuItems(value.flatMap(c => c.items.map((i: { id: string; name: string }) => ({ id: i.id, name: i.name, categoryName: c.name }))));
      } catch {
        if (!controller.signal.aborted) setMenuError("Could not load menu items. Close and reopen to retry.");
      }
    })();
    return () => controller.abort();
  }, []);

  function updateRow(idx: number, patch: Partial<IngredientRow>) {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  function addRow() {
    setRows((prev) => [...prev, { inventoryItemId: "", quantity: "" }]);
  }

  function removeRow(idx: number) {
    setRows((prev) => prev.filter((_, i) => i !== idx));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current || loading || uncertain || menuError) return;
    setError(null);
    const ingredients = rows
      .filter((r) => r.inventoryItemId && r.quantity)
      .map((r) => ({ inventoryItemId: r.inventoryItemId, quantity: Number(r.quantity) }));
    if (!menuItemId || ingredients.length === 0) {
      setError(mode === "product" ? "Select a menu item and a stock item with a quantity per sale." : "Pick a menu item and at least one ingredient.");
      return;
    }
    if (new Set(ingredients.map((item) => item.inventoryItemId)).size !== ingredients.length) {
      setError("Select each stock item once per recipe — combine duplicate rows into a single quantity.");
      return;
    }
    inFlight.current = true;
    setLoading(true);
    try {
      const data = await requestJson<{ id?: unknown }>("/api/recipes", {
        method: "POST", headers: { "Content-Type": "application/json", "x-expected-hotel-id": hotelId, "x-expected-actor-id": actorId },
        body: JSON.stringify({ menuItemId, portions: Number(portions) || 1, ingredients }),
      });
      if (typeof data.id !== "string") throw new Error("Invalid recipe response");
      onCreated();
    } catch (failure) {
      if (failure instanceof ApiRequestError && failure.status && failure.status >= 400 && failure.status < 500) {
        setError(apiErrorMessage(failure, "Could not create the recipe."));
      } else {
        setUncertain(true);
        setError("Recipe creation was not confirmed. Close, refresh the recipe list and verify before retrying.");
      }
    } finally { inFlight.current = false; setLoading(false); }
  }

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-navy/45 backdrop-blur-[2px] p-4">
      <div role="dialog" aria-modal="true" className="card w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2>{mode === "product" ? "Link Stock Product" : "Create Recipe"}</h2>
          <button onClick={onClose} className="text-text-secondary hover:text-text-primary">
            <X size={18} />
          </button>
        </div>

        {menuError && <p role="alert" className="text-sm text-danger mb-3">{menuError}</p>}
        {error && <p className="text-sm text-danger bg-danger/5 border border-danger/20 rounded-control px-3 py-2 mb-3">{error}</p>}

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="text-xs text-text-secondary">Menu Item</label>
            {(() => {
              const linkedSet = new Set(linkedMenuItemIds);
              const available = menuItems.filter((m) => !linkedSet.has(m.id));
              const alreadyLinked = menuItems.filter((m) => linkedSet.has(m.id));
              return (
                <>
                  <select
                    value={menuItemId}
                    onChange={(e) => setMenuItemId(e.target.value)}
                    required
                    className="w-full rounded-control border border-border px-3 py-2 text-sm"
                  >
                    <option value="">Select a menu item...</option>
                    {available.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.categoryName} — {m.name}
                      </option>
                    ))}
                    {alreadyLinked.length > 0 && (
                      <optgroup label="Already linked (delete existing link to relink)">
                        {alreadyLinked.map((m) => (
                          <option key={m.id} value={m.id} disabled>
                            {m.categoryName} — {m.name} (already linked)
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  {menuItems.length > 0 && available.length === 0 && (
                    <p className="text-xs text-text-secondary mt-1">
                      Every current menu item already has a stock link or recipe.
                    </p>
                  )}
                </>
              );
            })()}
          </div>

          {mode === "recipe" && <div>
            <label className="text-xs text-text-secondary">This ingredient list makes how many portions?</label>
            <input
              type="number"
              min="1"
              value={portions}
              onChange={(e) => setPortions(e.target.value)}
              className="w-full rounded-control border border-border px-3 py-2 text-sm"
            />
          </div>}

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs text-text-secondary">{mode === "product" ? "Stock item and quantity per sale" : "Ingredients"}</label>
              {mode === "recipe" && <button type="button" onClick={addRow} className="text-primary-700 text-xs font-medium hover:underline">
                + Add Ingredient
              </button>}
            </div>
            <div className="space-y-2">
              {rows.map((row, idx) => {
                const inv = inventoryItems.find((i) => i.id === row.inventoryItemId);
                const chosenElsewhere = new Set(rows.filter((_, i) => i !== idx).map((r) => r.inventoryItemId).filter(Boolean));
                return (
                  <div key={idx} className="flex items-center gap-2">
                    <select
                      value={row.inventoryItemId}
                      onChange={(e) => updateRow(idx, { inventoryItemId: e.target.value })}
                      className="flex-1 rounded-control border border-border px-2 py-2 text-sm"
                    >
                      <option value="">{mode === "product" ? "Select stock item..." : "Ingredient..."}</option>
                      {inventoryItems.map((i) => (
                        <option key={i.id} value={i.id} disabled={chosenElsewhere.has(i.id)}>
                          {i.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={row.quantity}
                      onChange={(e) => updateRow(idx, { quantity: e.target.value })}
                      placeholder={inv ? inv.unit : "qty"}
                      className="w-24 rounded-control border border-border px-2 py-2 text-sm"
                    />
                    {inv && (
                      <span className="text-xs text-text-secondary shrink-0 min-w-[2rem]" aria-label="Selected stock unit">
                        {inv.unit}
                      </span>
                    )}
                    {mode === "recipe" && <button type="button" onClick={() => removeRow(idx)} className="text-danger" aria-label="Remove ingredient">
                      <Trash2 size={15} />
                    </button>}
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-text-muted mt-2">
              {mode === "product" ? "Quantity is deducted for each sale, in the item’s base unit (g, ml, or pcs). For one bottle tracked in pcs, enter 1." : "Enter quantities in each ingredient’s base unit (g, ml, or pcs)."}
            </p>
          </div>

          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary flex-1">
              Cancel
            </button>
            <button type="submit" disabled={loading || uncertain || !!menuError} className="btn-primary flex-1">
              {loading ? "Saving..." : mode === "product" ? "Link Product" : "Create Recipe"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}