import { Prisma } from "@prisma/client";
import { validInventoryRecoveryResponse } from "@/lib/inventory-recovery-response";

/** A versioned saved response no longer agrees with its backing record. */
export class InvalidInventoryReplayEvidenceError extends Error {}

type Row = Record<string, unknown>;
const plain = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
const iso = (value: unknown): string | null => value instanceof Date && Number.isFinite(value.getTime()) ? value.toISOString() : null;
function sameDecimal(a: unknown, b: unknown): boolean {
  try {
    if ((typeof a !== "string" && typeof a !== "number") || (typeof b !== "string" && typeof b !== "number")) return false;
    const x = new Prisma.Decimal(a), y = new Prisma.Decimal(b);
    return x.isFinite() && y.isFinite() && x.eq(y);
  } catch { return false; }
}

/** Read and lock the original row, without trusting Prisma's numeric NaN decoding.
 * This is not an audit of stock movements or independent proof of actor identity. */
export async function assertInventoryReplayEvidence(tx: Prisma.TransactionClient, kind: "PURCHASE" | "WASTAGE", hotelId: string, actorId: string, request: unknown, saved: unknown): Promise<void> {
  const path = kind === "PURCHASE" ? "/api/purchases" : "/api/wastage";
  if (!plain(saved) || typeof saved.id !== "string" || !validInventoryRecoveryResponse(kind, path, 201, request, saved, hotelId, actorId)) throw new InvalidInventoryReplayEvidenceError();
  const rows = kind === "PURCHASE" ? await tx.$queryRaw<Row[]>`
    SELECT id,"hotelId","inventoryItemId",supplier,"invoiceNumber",quantity::text AS quantity,
      "unitCost"::text AS "unitCost","totalCost"::text AS "totalCost","purchaseDate","createdById","createdAt"
    FROM "Purchase" WHERE id=${saved.id} AND "hotelId"=${hotelId} FOR SHARE
  ` : await tx.$queryRaw<Row[]>`
    SELECT id,"hotelId","inventoryItemId",quantity::text AS quantity,reason::text AS reason,department,
      "recordedById","accountableUserId","accountableName","createdAt"
    FROM "Wastage" WHERE id=${saved.id} AND "hotelId"=${hotelId} FOR SHARE
  `;
  if (rows.length !== 1) throw new InvalidInventoryReplayEvidenceError();
  const row = rows[0];
  const normalized = { ...row, createdAt: iso(row.createdAt), ...(kind === "PURCHASE" ? { purchaseDate: iso(row.purchaseDate) } : {}) };
  const fields = kind === "PURCHASE" ? ["id","hotelId","inventoryItemId","supplier","invoiceNumber","createdById","createdAt","purchaseDate"] : ["id","hotelId","inventoryItemId","reason","department","recordedById","accountableUserId","accountableName","createdAt"];
  const numbers = kind === "PURCHASE" ? ["quantity","unitCost","totalCost"] : ["quantity"];
  if (!validInventoryRecoveryResponse(kind, path, 201, request, normalized, hotelId, actorId) ||
      fields.some(field => normalized[field as keyof typeof normalized] !== saved[field]) ||
      numbers.some(field => !sameDecimal(normalized[field as keyof typeof normalized], saved[field]))) throw new InvalidInventoryReplayEvidenceError();
}

/** Verify the original stocktake movement, not the current (possibly later) balance. */
export async function assertAdjustmentReplayEvidence(tx: Prisma.TransactionClient, hotelId: string, actorId: string, itemId: string, request: unknown, saved: unknown): Promise<void> {
  const path = `/api/inventory/${itemId}`;
  if (!plain(saved) || !plain(saved.movement) || typeof saved.movement.id !== "string" || !validInventoryRecoveryResponse("ADJUSTMENT", path, 200, request, saved, hotelId, actorId)) throw new InvalidInventoryReplayEvidenceError();
  const rows = await tx.$queryRaw<Row[]>`
    SELECT id,"hotelId","inventoryItemId",type::text AS type,quantity::text AS quantity,
      "beforeQty"::text AS "beforeQty","afterQty"::text AS "afterQty",reference,"userId","createdAt"
    FROM "StockMovement" WHERE id=${saved.movement.id} AND "hotelId"=${hotelId} FOR SHARE
  `;
  if (rows.length !== 1) throw new InvalidInventoryReplayEvidenceError();
  const row = { ...rows[0], createdAt: iso(rows[0].createdAt) };
  const savedMovement = saved.movement;
  const fields = ["id", "hotelId", "inventoryItemId", "type", "reference", "userId", "createdAt"];
  const numbers = ["quantity", "beforeQty", "afterQty"];
  if (!validInventoryRecoveryResponse("ADJUSTMENT", path, 200, request, {ok:true,movement:row}, hotelId, actorId) ||
      fields.some(field => row[field as keyof typeof row] !== savedMovement[field]) ||
      numbers.some(field => !sameDecimal(row[field as keyof typeof row], savedMovement[field]))) throw new InvalidInventoryReplayEvidenceError();
}

/** The initial movement is identified explicitly; later stock and metadata may change. */
export async function assertOpeningReplayEvidence(tx: Prisma.TransactionClient, hotelId: string, actorId: string, request: unknown, saved: unknown): Promise<void> {
  if (!plain(request) || !plain(saved) || typeof saved.id !== "string" || !validInventoryRecoveryResponse("OPENING_BALANCE", "/api/inventory", 201, request, saved, hotelId, actorId)) throw new InvalidInventoryReplayEvidenceError();
  const items = await tx.$queryRaw<Row[]>`SELECT id,"hotelId",sku FROM "InventoryItem" WHERE id=${saved.id} AND "hotelId"=${hotelId} FOR SHARE`;
  if (items.length !== 1 || items[0].sku !== saved.sku) throw new InvalidInventoryReplayEvidenceError();
  let opening: Prisma.Decimal;
  try { const raw = request.currentStock; opening = new Prisma.Decimal((raw == null || (typeof raw === "string" && !raw.trim()) ? 0 : raw) as string | number); } catch { throw new InvalidInventoryReplayEvidenceError(); }
  if (!opening.isFinite() || opening.isNegative()) throw new InvalidInventoryReplayEvidenceError();
  if (opening.isZero()) {
    if (saved.openingMovementId !== null) throw new InvalidInventoryReplayEvidenceError();
    return;
  }
  if (typeof saved.openingMovementId !== "string" || !saved.openingMovementId.trim()) throw new InvalidInventoryReplayEvidenceError();
  const movements = await tx.$queryRaw<Row[]>`
    SELECT id,"hotelId","inventoryItemId",type::text AS type,quantity::text AS quantity,
      "beforeQty"::text AS "beforeQty","afterQty"::text AS "afterQty",reference,"userId"
    FROM "StockMovement" WHERE id=${saved.openingMovementId} AND "hotelId"=${hotelId} FOR SHARE
  `;
  const m = movements[0];
  if (movements.length !== 1 || m.inventoryItemId !== saved.id || m.type !== "OPENING_BALANCE" || m.userId !== actorId || m.reference !== "Item created" ||
      !sameDecimal(m.quantity, opening.toString()) || !sameDecimal(m.beforeQty, "0") || !sameDecimal(m.afterQty, opening.toString())) throw new InvalidInventoryReplayEvidenceError();
}
