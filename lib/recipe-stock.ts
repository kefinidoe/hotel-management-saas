import { hasFiniteStock } from "@/lib/stock-integrity";
import type { Prisma } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import type { CartLine } from "@/lib/restaurant";
import { lockRecipeMenus } from "@/lib/recipe-menu-lock";

type TxClient = Prisma.TransactionClient;

export class MissingStockLinkError extends Error {}
export class InsufficientStockError extends Error {}

/**
 * Deducts recipe ingredients for every cart line whose menu item has a
 * stock link (represented by a recipe). Every item must be linked before sale.
 *
 * Must be called INSIDE the same transaction as the folio/payment writes:
 * if stock is insufficient, this throws and the whole order rolls back
 * together -- never a paid order with no stock deducted, or a deduction
 * with no matching sale.
 */
export async function deductRecipeStock(
  tx: TxClient,
  lines: CartLine[],
  reference: string,
  userId: string,
  hotelId: string
): Promise<void> {
  if (!hotelId || typeof hotelId !== "string" || !hotelId.trim()) {
    throw new Error("Active hotel tenant is required to deduct recipe stock.");
  }
  const cleanHotelId = hotelId.trim();

  const needed = new Map<string, Decimal>(); // inventoryItemId -> base-unit quantity needed

  const menuItemIds = [...new Set(lines.map((l) => l.menuItemId).filter((id): id is string => !!id))];
  if (!(await lockRecipeMenus(tx, cleanHotelId, menuItemIds, false))) throw new Error("One or more menu items are unavailable. Refresh the menu and try again.");
  // Fetch scalar ownership fields without relation joins: a malformed legacy
  // composite relation can otherwise be hidden or panic the Prisma engine.
  const recipes = menuItemIds.length ? await tx.recipe.findMany({
    where: { menuItemId: { in: menuItemIds } },
    select: { id: true, menuItemId: true, hotelId: true, portions: true },
  }) : [];
  const children = recipes.length ? await tx.recipeIngredient.findMany({
    where: { recipeId: { in: recipes.map((recipe) => recipe.id) } },
    select: { recipeId: true, inventoryItemId: true, hotelId: true, quantity: true },
  }) : [];
  const recipeByMenuItemId = new Map(recipes.map((r) => [r.menuItemId, r]));
  if (recipeByMenuItemId.size !== recipes.length) throw new Error("An order has conflicting recipes; review the menu before selling.");

  for (const line of lines) {
    if (!line.menuItemId) throw new Error("Every sold item must be linked to stock.");
    const recipe = recipeByMenuItemId.get(line.menuItemId);
    if (!recipe) throw new MissingStockLinkError(`Stock is not linked for "${line.name}". Ask a manager to link this item before selling.`);

    if (recipe.hotelId !== cleanHotelId) {
      throw new Error("Cannot deduct recipe stock for a menu item from another hotel.");
    }
    const ingredients = children.filter((child) => child.recipeId === recipe.id);
    if (ingredients.length === 0) throw new Error(`Recipe for "${line.name}" has no ingredients and is unavailable.`);
    if (new Set(ingredients.map((ingredient) => ingredient.inventoryItemId)).size !== ingredients.length) {
      throw new Error("An order recipe has duplicate ingredient links; review the recipe before selling.");
    }
    for (const ing of ingredients) {
      if (ing.hotelId !== cleanHotelId) {
        throw new Error("An order recipe contains invalid ingredient links; review the recipe before selling.");
      }
      const amount = new Decimal(ing.quantity);
      if (!Number.isInteger(recipe.portions) || recipe.portions <= 0 || !Number.isInteger(line.quantity) || line.quantity <= 0 || !amount.isFinite() || amount.lte(0)) {
        throw new Error("Invalid recipe quantity or portions.");
      }
      const total = amount.mul(line.quantity).div(recipe.portions);
      needed.set(ing.inventoryItemId, (needed.get(ing.inventoryItemId) ?? new Decimal(0)).add(total));
    }
  }

  if (needed.size === 0) return;

  const items = await tx.inventoryItem.findMany({
    where: {
      id: { in: [...needed.keys()] },
      hotelId: cleanHotelId,
    },
  });
  const itemById = new Map(items.map((i) => [i.id, i]));

  // Check everything first, before writing anything.
  for (const [itemId, qty] of needed) {
    if (!qty.mul(100).isInteger()) throw new Error("Recipe consumption exceeds inventory precision; adjust the recipe or quantity.");
    const item = itemById.get(itemId);
    if (!item) {
      throw new Error("An ingredient used by this order is unavailable or belongs to another hotel.");
    }
    if (item.hotelId !== cleanHotelId) {
      throw new Error("Cross-tenant inventory deduction rejected.");
    }
    if (!item.isActive) throw new Error(`Ingredient "${item.name}" is inactive and unavailable for this order.`);
    if (!new Decimal(item.currentStock).isFinite()) throw new Error(`Ingredient "${item.name}" has invalid stock and is unavailable for this order.`);
    if (new Decimal(item.currentStock).lt(qty)) {
      throw new InsufficientStockError(
        `Not enough "${item.name}" in stock to complete this order (need ${qty.toString()} ${item.unit}, have ${new Decimal(item.currentStock).toString()} ${item.unit}).`
      );
    }
  }

  // Deterministic lock order reduces deadlocks when orders share ingredients.
  for (const [itemId, qty] of [...needed.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const item = itemById.get(itemId)!;
    const updated = await tx.inventoryItem.updateMany({
      where: { id: itemId, hotelId: cleanHotelId, isActive: true, currentStock: { gte: qty } },
      data: { currentStock: { decrement: qty }, stockVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw new InsufficientStockError(`Ingredient "${item.name}" is inactive or has insufficient stock to complete this order.`);
    const locked = await tx.inventoryItem.findUniqueOrThrow({
      where: { id_hotelId: { id: itemId, hotelId: cleanHotelId } },
    });
    const after = locked.currentStock;
    // An uncoordinated writer might replace stock after our initial read.
    // Refuse to commit even if the conditional update accepted numeric NaN.
    if (!(await hasFiniteStock(tx, cleanHotelId, itemId))) throw new Error(`Ingredient "${item.name}" has invalid stock and is unavailable for this order.`);
    await tx.stockMovement.create({
      data: {
        hotelId: cleanHotelId, inventoryItemId: itemId, type: "MEAL_SALE",
        quantity: qty.negated(), beforeQty: after.add(qty), afterQty: after,
        reference, userId,
      },
    });
  }
}
