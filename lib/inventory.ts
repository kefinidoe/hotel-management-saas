// Shared inventory logic used by both API routes and dashboard pages.
// Every InventoryItem is tracked internally in ONE base unit (g, ml, or pcs)
// so the recipe engine never has to guess at a conversion. These helpers
// only handle turning that base-unit number into something readable.


import Decimal from "decimal.js";

export type BaseUnit = "g" | "ml" | "pcs";

/** Human-friendly display of a base-unit quantity, e.g. 2000 "g" -> "2.0 kg". */
export function formatQty(quantity: number, unit: string): string {
  const n = Number(quantity);
  if (unit === "g") {
    return n >= 1000 ? `${(n / 1000).toFixed(2)} kg` : `${n.toFixed(0)} g`;
  }
  if (unit === "ml") {
    return n >= 1000 ? `${(n / 1000).toFixed(2)} L` : `${n.toFixed(0)} ml`;
  }
  return `${n.toFixed(n % 1 === 0 ? 0 : 2)} pcs`;
}

export type StockStatus = "OUT_OF_STOCK" | "CRITICAL" | "LOW_STOCK" | "IN_STOCK";

/** Critical = below half the reorder level; Low = at/below reorder level. */
export function getStockStatus(currentStock: number, reorderLevel: number): StockStatus {
  if (currentStock <= 0) return "OUT_OF_STOCK";
  if (reorderLevel > 0 && currentStock <= reorderLevel / 2) return "CRITICAL";
  if (reorderLevel > 0 && currentStock <= reorderLevel) return "LOW_STOCK";
  return "IN_STOCK";
}

export const STOCK_STATUS_LABEL: Record<StockStatus, string> = {
  OUT_OF_STOCK: "Out of Stock",
  CRITICAL: "Critical",
  LOW_STOCK: "Low Stock",
  IN_STOCK: "In Stock",
};

export const STOCK_STATUS_BADGE_CLASS: Record<StockStatus, string> = {
  OUT_OF_STOCK: "badge bg-text-primary/10 text-text-secondary",
  CRITICAL: "badge bg-danger/10 text-danger",
  LOW_STOCK: "badge bg-warning/10 text-warning",
  IN_STOCK: "badge bg-success/10 text-success",
};

export type IngredientLine = {
  inventoryItemId: string;
  name: string;
  unit: string;
  quantityPerBatch: number | string | { toString(): string }; // quantity required for `portions` portions
  currentStock: number | string | { toString(): string };
};

/**
 * Recipe Availability Engine: given a recipe's ingredient list and the
 * portions that quantity list makes, work out how many whole portions can
 * currently be prepared, and which ingredient is the bottleneck.
 */
export function computeAvailablePortions(
  ingredients: IngredientLine[],
  portionsPerBatch: number
): { portions: number; limitingItem: string | null } {
  if (ingredients.length === 0) return { portions: 0, limitingItem: null };

  let minPortions = Infinity;
  let limitingItem: string | null = null;

  for (const ing of ingredients) {
    // Keep decimal arithmetic from the mainline availability fix, but retain
    // this branch's fail-closed handling for malformed persisted ingredients.
    let quantity: Decimal, stock: Decimal;
    try {
      quantity = new Decimal(String(ing.quantityPerBatch));
      stock = new Decimal(String(ing.currentStock));
    } catch { return { portions: 0, limitingItem: ing.name }; }
    if (!stock.isFinite() || !quantity.isFinite() || !Number.isFinite(portionsPerBatch) || portionsPerBatch <= 0) return { portions: 0, limitingItem: ing.name };
    if (quantity.lte(0)) continue;
    const exact = stock.mul(portionsPerBatch).div(quantity).floor();
    if (!exact.isFinite() || exact.gt(Number.MAX_SAFE_INTEGER)) return { portions: 0, limitingItem: ing.name };
    const possible = exact.toNumber();
    if (possible < minPortions) {
      minPortions = possible;
      limitingItem = ing.name;
    }
  }

  if (!isFinite(minPortions)) return { portions: 0, limitingItem: null };
  return { portions: Math.max(0, minPortions), limitingItem };
}
