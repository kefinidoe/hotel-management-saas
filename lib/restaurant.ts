import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { roundMoney } from "@/lib/billing";
import Decimal from "decimal.js";

export type CartLine = {
  menuItemId: string;
  name: string;
  unitPrice: number;
  quantity: number;
};

type CartRequestLine = {
  menuItemId: string;
  quantity: number;
};

type TxClient = Prisma.TransactionClient;

const MAX_LINE_QUANTITY = 1000;

/**
 * Money rounding.
 *
 * This delegates to `roundMoney` in lib/billing.ts so the whole codebase rounds
 * money one way. It used to be a second, subtly different implementation
 * (`Math.round(value * 100) / 100`), which disagreed with `roundMoney` at exact
 * half-cent boundaries -- e.g. 1.005 came out as 1.00 here and 1.01 there.
 * Both write to the same `FolioItem.total` column, so a restaurant line and an
 * accommodation line on the same folio must not be rounded by different rules.
 *
 * Kept as a named export because the POS routes import it by this name.
 */
export const round2 = roundMoney;

// The browser is allowed to choose item IDs and quantities only. Item names
// and prices are deliberately ignored because client data can be modified.
export function readCartRequest(raw: unknown): CartRequestLine[] {
  if (!Array.isArray(raw)) return [];

  const quantities = new Map<string, number>();

  for (const entry of raw) {
    if (!entry || typeof entry !== "object") {
      throw new Error("Every order line must contain a valid menu item and quantity.");
    }

    const value = entry as Record<string, unknown>;
    const menuItemId = typeof value.menuItemId === "string" ? value.menuItemId.trim() : "";
    const quantity = Number(value.quantity);

    if (!menuItemId) {
      throw new Error("Every order line must reference a menu item.");
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
      throw new Error(`Item quantity must be a whole number between 1 and ${MAX_LINE_QUANTITY}.`);
    }

    const combinedQuantity = (quantities.get(menuItemId) ?? 0) + quantity;
    if (combinedQuantity > MAX_LINE_QUANTITY) {
      throw new Error(`The combined quantity for one item cannot exceed ${MAX_LINE_QUANTITY}.`);
    }
    quantities.set(menuItemId, combinedQuantity);
  }

  return [...quantities.entries()].map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
}

// Resolve the request to authoritative database names and prices inside the
// checkout transaction. This prevents forged requests from changing prices,
// billing a removed item, or deducting a different recipe from inventory.
export async function resolveCartLines(
  tx: TxClient,
  raw: unknown,
  hotelId: string
): Promise<CartLine[]> {
  if (!hotelId || typeof hotelId !== "string" || !hotelId.trim()) {
    throw new Error("Active hotel tenant is required to resolve restaurant order.");
  }
  const cleanHotelId = hotelId.trim();

  const requested = readCartRequest(raw);
  if (requested.length === 0) return [];

  // Native Prisma can decode PostgreSQL numeric NaN as Decimal zero. Inspect
  // the persisted text in the same transaction before resolving any prices.
  // The serializable POS transaction and existing menu locks coordinate first-
  // party writers; this is not a constraint on direct or older writers.
  const invalid = await tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (SELECT 1 FROM "MenuItem" WHERE "hotelId"=${cleanHotelId} AND id IN (${Prisma.join(requested.map(line => line.menuItemId))}) AND price::text IN ('NaN','Infinity','-Infinity')) AS invalid
  `;
  if (invalid.length !== 1 || invalid[0].invalid !== false) throw new Error("The configured menu price is invalid. Investigate before selling this item.");

  const items = await tx.menuItem.findMany({
    where: {
      id: { in: requested.map((line) => line.menuItemId) },
      hotelId: cleanHotelId,
      isActive: true,
    },
    select: { id: true, name: true, price: true },
  });
  const itemById = new Map(items.map((item) => [item.id, item]));

  return requested.map((line) => {
    const item = itemById.get(line.menuItemId);
    if (!item) {
      throw new Error("One or more menu items are unavailable. Refresh the menu and try again.");
    }

    let unitPrice: Decimal;
    try { unitPrice = new Decimal(item.price === null ? 0 : String(item.price)); }
    catch { throw new Error(`The configured price for "${item.name}" is invalid.`); }
    if (!unitPrice.isFinite() || unitPrice.isNegative()) {
      throw new Error(`The configured price for "${item.name}" is invalid.`);
    }

    return {
      menuItemId: item.id,
      name: item.name,
      unitPrice: unitPrice.toDecimalPlaces(2).toNumber(),
      quantity: line.quantity,
    };
  });
}

export function cartTotalExact(lines: CartLine[]): Decimal {
  return lines.reduce((sum, line) => sum.plus(new Decimal(String(line.unitPrice)).mul(line.quantity)), new Decimal(0)).toDecimalPlaces(2);
}

export function cartSubtotal(lines: CartLine[]): number {
  return cartTotalExact(lines).toNumber();
}

export function cartTotal(lines: CartLine[]): number {
  // Restaurant orders currently have no tax component. If tax configuration
  // is introduced, the approved rate must come from server-controlled settings.
  return cartSubtotal(lines);
}

export function compareCanonicalIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function computeChargeToRoomFingerprint(params: {
  hotelId: string;
  folioId: string;
  items: Array<{ menuItemId: string; quantity: number }>;
  tableNumber?: string;
}): string {
  const quantities = new Map<string, number>();
  for (const item of params.items) {
    const menuItemId = item.menuItemId.trim();
    quantities.set(menuItemId, (quantities.get(menuItemId) ?? 0) + item.quantity);
  }
  const payload = {
    scope: "restaurant-charge-to-room-v1",
    hotelId: params.hotelId.trim(),
    folioId: params.folioId.trim(),
    items: [...quantities.entries()]
      .sort(([a], [b]) => compareCanonicalIds(a, b))
      .map(([menuItemId, quantity]) => ({ menuItemId, quantity })),
    tableNumber: (params.tableNumber ?? "").trim(),
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

/** Versioned server-side identity stored on new room-charge orders. The public
 * cart fingerprint stays stable for existing clients. Historical orders contain
 * the unbound fingerprint and cannot safely be retroactively attributed. */
export function bindRoomChargeActor(actorId: string, requestFingerprint: string): string {
  return `actor-v1:${createHash("sha256").update(JSON.stringify(["restaurant-room-charge-actor-v1", actorId, requestFingerprint])).digest("hex")}`;
}
export function matchesRoomChargeIdentity(stored: string | null, actorId: string, requestFingerprint: string): boolean {
  return stored === bindRoomChargeActor(actorId, requestFingerprint) || stored === requestFingerprint;
}

export function computePosFingerprint(params: {
  hotelId: string;
  items: Array<{ menuItemId: string; quantity: number }>;
  paymentMethodId: string;
  customerName?: string;
  customerPhone?: string;
  tableNumber?: string;
  reference?: string;
}): string {
  const sortedItems = [...params.items]
    .sort((a, b) => compareCanonicalIds(a.menuItemId, b.menuItemId))
    .map((item) => ({
      menuItemId: item.menuItemId,
      quantity: item.quantity,
    }));

  const payload = {
    hotelId: params.hotelId.trim(),
    items: sortedItems,
    paymentMethodId: params.paymentMethodId.trim(),
    customerName: (params.customerName ?? "").trim(),
    customerPhone: (params.customerPhone ?? "").trim(),
    tableNumber: (params.tableNumber ?? "").trim(),
    reference: (params.reference ?? "").trim(),
  };

  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}
