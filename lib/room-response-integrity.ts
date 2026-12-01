import type { Prisma } from "@prisma/client";
import Decimal from "decimal.js";

export class RoomResponseIntegrityError extends Error {}
export class RoomTypeMissingError extends Error {}

// Check exactly the room relations returned by the list or detail, before any
// required relation is decoded by Prisma. Run in the same repeatable snapshot.
export async function assertRoomResponseInputs(tx: Prisma.TransactionClient, hotelId: string, roomId: string | null) {
  const rows = await tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (SELECT 1 FROM "Room" r LEFT JOIN "RoomType" t ON t.id=r."roomTypeId"
      WHERE r."hotelId"=${hotelId} AND ((${roomId}::text IS NULL AND r."isActive") OR r.id=${roomId})
        AND (t.id IS NULL OR t."hotelId" IS DISTINCT FROM ${hotelId} OR t."baseRate"::text IN ('NaN','Infinity','-Infinity') OR t."baseRate" < 0)) AS invalid
  `;
  if (rows.length !== 1 || rows[0].invalid !== false) throw new RoomResponseIntegrityError("Invalid room type relation or rate.");
}

// Writes return the room's rate. Lock the selected type until commit, checking
// the original text rather than Prisma's NaN-to-zero decoding. Competing
// updates/deletes wait or trigger a serialization conflict in stricter snapshots.
export async function lockRoomResponseType(tx: Prisma.TransactionClient, hotelId: string, typeId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string; rate: string }>>`
    SELECT id, "baseRate"::text AS rate FROM "RoomType" WHERE id=${typeId} AND "hotelId"=${hotelId} FOR SHARE
  `;
  if (rows.length === 0) throw new RoomTypeMissingError("Referenced room type does not exist in this hotel.");
  if (rows.length !== 1 || !rows[0].rate || (!new Decimal(rows[0].rate).isFinite() || new Decimal(rows[0].rate).isNegative())) throw new RoomResponseIntegrityError("Invalid room type rate.");
}

/** Raw locking queries report PostgreSQL serialization failures as P2010,
 * unlike Prisma model operations which normally report P2034. */
export function isRoomWriteConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; meta?: { code?: unknown } };
  return e.code === "P2034" || (e.code === "P2010" && (e.meta?.code === "40001" || e.meta?.code === "40P01"));
}
