import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";

/** REVIEW ONLY. Internal consistency checks are not immutable records or
 * independent accounting/provider proof. Call inside the caller's snapshot. */
export async function checkedAdjustmentHistory(tx: Prisma.TransactionClient, hotelId: string, folioId: string) {
  const invalid = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "FolioAdjustment" WHERE "folioId"=${folioId} AND amount::text IN ('NaN','Infinity','-Infinity') LIMIT 1`;
  if (invalid.length) throw new Error("Adjustment contains a non-finite amount.");
  const rows = await tx.$queryRaw<Array<{
    id: string; hotelId: string; folioId: string; sourceItemId: string; postingItemId: string; amount: Prisma.Decimal;
    reason: string; actorId: string; idempotencyKey: string; requestFingerprint: string; createdAt: Date;
    sourceTotal: Prisma.Decimal | null; postingTotal: Prisma.Decimal | null; postingType: string | null;
    postingDescription: string | null; postingQuantity: number | null; postingUnitPrice: Prisma.Decimal | null; postingTaxRate: Prisma.Decimal | null;
  }>>`
    SELECT a.id,a."hotelId",a."folioId",a."sourceItemId",a."postingItemId",a.amount,a.reason,a."actorId",a."idempotencyKey",a."requestFingerprint",a."createdAt",
      source.total AS "sourceTotal",posting.total AS "postingTotal",posting.type::text AS "postingType",posting.description AS "postingDescription",posting.quantity AS "postingQuantity",posting."unitPrice" AS "postingUnitPrice",posting."taxRate" AS "postingTaxRate"
    FROM "FolioAdjustment" a
    LEFT JOIN "FolioItem" source ON source.id=a."sourceItemId" AND source."folioId"=a."folioId"
    LEFT JOIN "FolioItem" posting ON posting.id=a."postingItemId" AND posting."folioId"=a."folioId"
    WHERE a."folioId"=${folioId} ORDER BY a."createdAt" DESC,a.id DESC LIMIT 1001`;
  if (rows.length > 1000) throw new Error("Adjustment history exceeds the review limit.");
  const postingIds = new Set(rows.map(row => row.postingItemId));
  if (postingIds.size !== rows.length) throw new Error("Duplicate adjustment posting.");
  const audits = rows.length ? await tx.auditLog.findMany({
    where: { entity: "FolioAdjustment", entityId: { in: rows.map(row => row.id) }, action: "CLOSED_FOLIO_ADJUSTED" },
    select: { hotelId: true, userId: true, entityId: true, metadata: true }, take: 1001,
  }) : [];
  if (audits.length !== rows.length) throw new Error("Adjustment audit history is incomplete.");
  const bySource = new Map<string, { total: Prisma.Decimal; corrected: Prisma.Decimal }>();
  const validText = (value: string, min: number, max: number) => typeof value === "string" && value.trim() === value && value.length >= min && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
  for (const row of rows) {
    const direction = row.amount.lt(0) ? "REDUCE_DEBT" : "REDUCE_CREDIT";
    const expectedFingerprint = createHash("sha256").update(JSON.stringify(["closed-folio-adjustment-v1", hotelId, row.actorId, folioId, row.sourceItemId, direction, row.amount.abs().toFixed(2), row.reason])).digest("hex");
    if (row.hotelId !== hotelId || row.folioId !== folioId || !validText(row.id, 1, 200) || !validText(row.actorId, 1, 200) || !validText(row.sourceItemId, 1, 200) || !validText(row.postingItemId, 1, 200) || !validText(row.idempotencyKey, 4, 128) || !validText(row.reason, 5, 2000) || row.requestFingerprint !== expectedFingerprint || !row.sourceTotal || !row.postingTotal || !row.postingUnitPrice || !row.postingTaxRate || row.amount.isZero() || row.sourceTotal.isZero() || row.amount.isPositive() === row.sourceTotal.isPositive() || !row.amount.equals(row.postingTotal) || row.sourceItemId === row.postingItemId || postingIds.has(row.sourceItemId) || row.postingType !== (direction === "REDUCE_DEBT" ? "DISCOUNT" : "OTHER_SERVICE") || row.postingDescription !== `Closed folio correction: ${row.reason}` || row.postingQuantity !== 1 || !row.postingUnitPrice.equals(row.amount.abs()) || !row.postingTaxRate.isZero() || !(row.createdAt instanceof Date) || !Number.isFinite(row.createdAt.getTime())) throw new Error("Adjustment identity or posting is inconsistent.");
    const matches = audits.filter(audit => audit.entityId === row.id);
    const audit = matches[0], meta = audit?.metadata;
    if (matches.length !== 1 || audit.hotelId !== hotelId || audit.userId !== row.actorId || !meta || typeof meta !== "object" || Array.isArray(meta) || meta.folioId !== folioId || meta.sourceItemId !== row.sourceItemId || meta.postingItemId !== row.postingItemId || meta.direction !== direction || meta.amount !== row.amount.toFixed(2) || meta.reason !== row.reason || typeof meta.balanceBefore !== "string" || typeof meta.balanceAfter !== "string") throw new Error("Adjustment audit is inconsistent.");
    try {
      const before = new Prisma.Decimal(meta.balanceBefore), after = new Prisma.Decimal(meta.balanceAfter);
      if (!before.isFinite() || !after.isFinite() || !before.plus(row.amount).equals(after)) throw new Error();
    } catch { throw new Error("Adjustment audit balances are inconsistent."); }
    const current = bySource.get(row.sourceItemId) ?? { total: row.sourceTotal.abs(), corrected: new Prisma.Decimal(0) };
    if (!current.total.equals(row.sourceTotal.abs())) throw new Error("Adjustment source is inconsistent.");
    current.corrected = current.corrected.plus(row.amount.abs());
    if (current.corrected.gt(current.total)) throw new Error("Adjustments exceed the original source.");
    bySource.set(row.sourceItemId, current);
  }
  return rows;
}
