"use client";

import { useRef, useState } from "react";
import { useInventoryHistory } from "./useInventoryHistory";
import { requestJson } from "@/lib/client-api";
import { Plus, Trash2 } from "lucide-react";
import { formatQty } from "@/lib/inventory";
import type { InventoryItemRow } from "./InventoryClient";
import CreateRecipeModal from "./CreateRecipeModal";

type Recipe = {
  id: string;
  menuItemId: string;
  name: string;
  category: string;
  sellingPrice: number;
  portionsPerBatch: number;
  costPerPortion: number;
  profit: number;
  profitMargin: number;
  availablePortions: number;
  limitingItem: string | null;
  ingredients: { inventoryItemId: string; name: string; unit: string; quantityPerBatch: number; isActive?: boolean }[];
};

function isRecipe(value: unknown): value is Recipe {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  return [r.id, r.menuItemId, r.name, r.category].every(v => typeof v === "string") &&
    [r.sellingPrice, r.portionsPerBatch, r.costPerPortion, r.profit, r.profitMargin, r.availablePortions].every(v => typeof v === "number" && Number.isFinite(v)) &&
    (r.limitingItem === null || typeof r.limitingItem === "string") && Array.isArray(r.ingredients) && r.ingredients.every((i: unknown) => {
      if (!i || typeof i !== "object" || Array.isArray(i)) return false;
      const a = i as Record<string, unknown>;
      return [a.inventoryItemId, a.name, a.unit].every(v => typeof v === "string") && typeof a.quantityPerBatch === "number" && Number.isFinite(a.quantityPerBatch) && (a.isActive === undefined || typeof a.isActive === "boolean");
    });
}

export default function RecipesTab({ inventoryItems, hotelId, actorId }: { inventoryItems: InventoryItemRow[]; hotelId: string; actorId: string }) {
  const { rows: recipes, loading, error, load } = useInventoryHistory<Recipe>("/api/recipes", isRecipe);
  const [createOpen, setCreateOpen] = useState<"recipe" | "product" | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const removalInFlight = useRef(false);

  async function deleteRecipe(id: string, name: string) {
    if (removalInFlight.current || removing || removeError) return;
    if (!confirm(`Delete the recipe for "${name}"? This removes the stock link. The menu item cannot be sold until it is linked again. Past sales and stock history are untouched.`)) return;
    removalInFlight.current = true;
    setRemoving(true);
    try {
      const result = await requestJson<{ ok?: unknown }>(`/api/recipes/${id}`, { method: "DELETE", headers: { "x-expected-hotel-id": hotelId, "x-expected-actor-id": actorId } });
      if (result.ok !== true) throw new Error("Invalid response");
      await load();
    } catch {
      setRemoveError("Removal was not confirmed. Refresh recipes and verify before retrying.");
    } finally { removalInFlight.current = false; setRemoving(false); }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <p className="text-sm text-text-secondary">
          Link drinks and other standalone products to stock, or create a recipe for prepared items. Unlinked menu items cannot be sold. Available portions reflect the latest loaded snapshot, not live stock. Costs use current inventory prices; currency provenance is not verified.
        </p>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setCreateOpen("product")} className="btn-secondary shrink-0"><Plus size={16} /> Link Stock Product</button>
          <button onClick={() => setCreateOpen("recipe")} className="btn-primary shrink-0"><Plus size={16} /> Create Recipe</button>
        </div>
      </div>

      {loading && <p role="status" className="text-sm text-text-secondary">Loading recipes...</p>}
      {error && <p role="alert" className="text-sm text-danger">Could not load recipes. <button className="underline" onClick={() => void load()}>Retry</button></p>}
      {removeError && <p role="alert" className="text-sm text-danger">{removeError} <button className="underline" onClick={() => { setRemoveError(null); void load(); }}>Refresh recipes</button></p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {recipes?.map((r) => {
          const status =
            r.availablePortions === 0 ? "Unavailable" : r.availablePortions <= 3 ? "Limited Availability" : "Available";
          const dotClass =
            r.availablePortions === 0 ? "bg-danger" : r.availablePortions <= 3 ? "bg-warning" : "bg-success";

          return (
            <div key={r.id} className="card">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-semibold">{r.name}</p>
                  <p className="text-xs text-text-muted">{r.category}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1.5 text-xs font-medium">
                    <span className={`w-2 h-2 rounded-full ${dotClass}`} />
                    {status}
                  </span>
                  <button
                    onClick={() => deleteRecipe(r.id, r.name)}
                    disabled={removing || !!removeError}
                    className="text-text-muted hover:text-danger"
                    title="Delete recipe"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 mt-4 text-center">
                <div>
                  <p className="text-xs text-text-muted">Sell Price</p>
                  <p className="text-sm font-semibold mt-0.5">{r.sellingPrice.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-xs text-text-muted">Cost</p>
                  <p className="text-sm font-semibold mt-0.5">{r.costPerPortion.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-xs text-text-muted">Profit</p>
                  <p className="text-sm font-semibold mt-0.5 text-success">{r.profit.toLocaleString()}</p>
                </div>
              </div>

              <div className="mt-4">
                <p className="text-sm font-medium">{r.availablePortions} portions available</p>
                <div className="w-full h-1.5 bg-border rounded-full mt-1.5 overflow-hidden">
                  <div
                    className={`h-full ${dotClass}`}
                    style={{ width: `${r.availablePortions === 0 ? 0 : 100}%` }}
                  />
                </div>
                {r.limitingItem && r.availablePortions > 0 && (
                  <p className="text-xs text-text-muted mt-1">Limited by: {r.limitingItem}</p>
                )}
              </div>

              <div className="mt-4 pt-4 border-t border-border space-y-1">
                {r.ingredients.some((ing) => ing.isActive === false) && (
                  <p className="text-xs text-danger mb-2">
                    Contains inactive stock item — update or remove this recipe to resume POS sales.
                  </p>
                )}
                {r.ingredients.map((ing) => (
                  <div key={ing.inventoryItemId} className="flex justify-between text-xs text-text-secondary">
                    <span>{ing.name}{ing.isActive === false ? " (inactive)" : ""}</span>
                    <span>
                      {formatQty(ing.quantityPerBatch, ing.unit)} / {r.portionsPerBatch} portion
                      {r.portionsPerBatch > 1 ? "s" : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
        {recipes && recipes.length === 0 && (
          <p className="text-sm text-text-secondary col-span-full">
            No recipes yet — create one to link a menu item to its ingredients.
          </p>
        )}
      </div>

      {createOpen && (
        <CreateRecipeModal
          inventoryItems={inventoryItems}
          mode={createOpen}
          hotelId={hotelId}
          actorId={actorId}
          linkedMenuItemIds={recipes?.map((r) => r.menuItemId) ?? []}
          onClose={() => setCreateOpen(null)}
          onCreated={() => {
            setCreateOpen(null);
            void load();
          }}
        />
      )}
    </div>
  );
}