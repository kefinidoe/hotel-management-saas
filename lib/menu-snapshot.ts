import { prisma } from "@/lib/prisma";
import { computeAvailablePortions } from "@/lib/inventory";
import { sortMenuCategories } from "@/lib/menu-categories";

export class InvalidMenuPriceError extends Error {}

export async function loadMenuSnapshot(hotelId: string) {
  // All parts of availability come from one read snapshot. Scalar queries are
  // intentional: malformed legacy composite relations must not disappear as
  // "no recipe" or make Prisma coerce a missing required relation.
  return prisma.$transaction(async (tx) => {
    const checks = await tx.$queryRaw<Array<{ invalid: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM "MenuItem" m JOIN "MenuCategory" c ON c.id=m."categoryId" AND c."hotelId"=${hotelId}
        WHERE m."hotelId"=${hotelId} AND m."isActive" AND (m.price::text IN ('NaN','Infinity','-Infinity') OR m.price<0)) AS invalid
    `;
    if (checks.length !== 1 || checks[0].invalid !== false) throw new InvalidMenuPriceError("Menu prices are inconsistent.");
    const categories = await tx.menuCategory.findMany({
      where: { hotelId },
      relationLoadStrategy: "join",
      include: { items: { where: { isActive: true, hotelId } } },
    });
    const menuIds = categories.flatMap((category) => category.items.map((item) => item.id));
    const recipes = menuIds.length ? await tx.recipe.findMany({
      where: { menuItemId: { in: menuIds } },
      select: { id: true, menuItemId: true, hotelId: true, portions: true },
    }) : [];
    const ingredients = recipes.length ? await tx.recipeIngredient.findMany({
      where: { recipeId: { in: recipes.map((recipe) => recipe.id) } },
      select: { recipeId: true, inventoryItemId: true, hotelId: true, quantity: true },
    }) : [];
    const inventoryIds = [...new Set(ingredients.filter((ingredient) => ingredient.hotelId === hotelId).map((ingredient) => ingredient.inventoryItemId))];
    const inventory = inventoryIds.length ? await tx.inventoryItem.findMany({
      where: { hotelId, id: { in: inventoryIds } },
      select: { id: true, name: true, unit: true, currentStock: true, isActive: true },
    }) : [];
    const stockById = new Map(inventory.map((item) => [item.id, item]));
    const recipesByMenu = new Map<string, typeof recipes>();
    for (const recipe of recipes) {
      const group = recipesByMenu.get(recipe.menuItemId) ?? [];
      group.push(recipe); recipesByMenu.set(recipe.menuItemId, group);
    }
    const ingredientsByRecipe = new Map<string, typeof ingredients>();
    for (const ingredient of ingredients) {
      const group = ingredientsByRecipe.get(ingredient.recipeId) ?? [];
      group.push(ingredient); ingredientsByRecipe.set(ingredient.recipeId, group);
    }
    return sortMenuCategories(categories).map((category) => ({
      id: category.id,
      name: category.name,
      items: category.items.map((item) => {
        const matches = recipesByMenu.get(item.id) ?? [];
        const base = { id: item.id, name: item.name, price: Number(item.price) };
        if (matches.length === 0) return { ...base, availablePortions: 0, stockLinkMissing: true };
        if (matches.length !== 1 || matches[0].hotelId !== hotelId) return { ...base, availablePortions: 0 };
        const recipe = matches[0];
        const rows = ingredientsByRecipe.get(recipe.id) ?? [];
        if (!Number.isInteger(recipe.portions) || recipe.portions <= 0 || rows.length === 0 || new Set(rows.map((row) => row.inventoryItemId)).size !== rows.length || rows.some((row) =>
          row.hotelId !== hotelId || !stockById.has(row.inventoryItemId) || !Number.isFinite(Number(row.quantity)) || Number(row.quantity) <= 0
        )) return { ...base, availablePortions: 0 };
        const lines = rows.map((row) => {
          const stock = stockById.get(row.inventoryItemId)!;
          return { inventoryItemId: row.inventoryItemId, name: stock.name, unit: stock.unit, quantityPerBatch: row.quantity, currentStock: stock.isActive ? stock.currentStock : 0 };
        });
        return { ...base, availablePortions: computeAvailablePortions(lines, recipe.portions).portions };
      }),
    }));
  }, { isolationLevel: "RepeatableRead", timeout: 30_000 });
}
