import Decimal from "decimal.js";

const ExactDecimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

type Operation = "OPENING_BALANCE" | "PURCHASE" | "WASTAGE" | "ADJUSTMENT";
type RecordValue = Record<string, unknown>;
const object = (v: unknown): v is RecordValue => !!v && typeof v === "object" && !Array.isArray(v);
const nonempty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const validDate = (v: unknown) => typeof v === "string" && Number.isFinite(Date.parse(v));
function decimal(v: unknown): Decimal | null {
  if ((typeof v !== "string" && typeof v !== "number") || (typeof v === "string" && !v.trim())) return null;
  try { const d = new ExactDecimal(v); return d.isFinite() ? d : null; } catch { return null; }
}
const openingValue = (v: unknown) => v == null || (typeof v === "string" && !v.trim()) ? 0 : v;
function sameAmount(a: unknown, b: unknown): boolean {
  const left = decimal(a), right = decimal(b);
  return left !== null && right !== null && left.eq(right);
}

/** Checks response consistency before forgetting a browser-side recovery key.
 * This does not authenticate the response or verify persisted DB evidence. */
export function validInventoryRecoveryResponse(operation: Operation, path: string, status: number, request: unknown, response: unknown, hotelId: string, actorId: string): boolean {
  if (!object(request) || !object(response)) return false;
  if (operation === "ADJUSTMENT") {
    const movement = response.movement;
    if (status !== 200 || response.ok !== true || !object(movement) || !nonempty(movement.id) || movement.hotelId !== hotelId || movement.userId !== actorId || movement.inventoryItemId !== path.slice("/api/inventory/".length) || movement.type !== "ADJUSTMENT" || !validDate(movement.createdAt)) return false;
    const before=decimal(request.expectedQuantity), after=decimal(request.newQuantity), quantity=decimal(movement.quantity);
    return before !== null && after !== null && quantity !== null && sameAmount(movement.beforeQty,before.toString()) && sameAmount(movement.afterQty,after.toString()) && quantity.eq(after.minus(before));
  }
  if (status !== 201 || !nonempty(response.id) || response.hotelId !== hotelId || !validDate(response.createdAt)) return false;
  if (operation === "OPENING_BALANCE") {
    return nonempty(request.sku) && response.sku === request.sku && nonempty(request.name) && response.name === request.name && nonempty(request.category) && response.category === request.category && response.unit === request.unit && ["g","ml","pcs"].includes(String(request.unit)) && response.supplier === (request.supplier || null) && sameAmount(response.currentStock,openingValue(request.currentStock)) && sameAmount(response.reorderLevel,openingValue(request.reorderLevel)) && sameAmount(response.costPerUnit,openingValue(request.costPerUnit));
  }
  if (!nonempty(request.inventoryItemId) || response.inventoryItemId !== request.inventoryItemId.trim() || !sameAmount(response.quantity,request.quantity)) return false;
  if (operation === "PURCHASE") {
    const qty=decimal(request.quantity), cost=decimal(request.unitCost), total=decimal(response.totalCost);
    return response.createdById === actorId && nonempty(request.supplier) && response.supplier === request.supplier.trim() && response.invoiceNumber === (typeof request.invoiceNumber === "string" ? request.invoiceNumber.trim() || null : null) && sameAmount(response.unitCost,request.unitCost) && qty !== null && cost !== null && total !== null && total.eq(qty.mul(cost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)) && validDate(response.purchaseDate) && (request.purchaseDate === undefined || (validDate(request.purchaseDate) && Date.parse(response.purchaseDate as string) === Date.parse(request.purchaseDate as string)));
  }
  const user=typeof request.accountableUserId === "string" ? request.accountableUserId.trim() : "";
  const name=typeof request.accountableName === "string" ? request.accountableName.trim() : "";
  const department=typeof request.department === "string" ? request.department.trim() : "";
  return response.recordedById === actorId && response.reason === request.reason && nonempty(response.accountableName) && (user ? response.accountableUserId === user : !!name && response.accountableUserId === null && response.accountableName === name) && (!department || response.department === department);
}
