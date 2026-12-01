import type { Prisma } from "@prisma/client";

/** Check active room links before loading required relations. */
export async function assertActiveRoomLinks(tx: Prisma.TransactionClient, hotelId: string) {
  const rows = await tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (SELECT 1 FROM "Room" r LEFT JOIN "RoomType" t ON t.id=r."roomTypeId"
      WHERE r."hotelId"=${hotelId} AND r."isActive" AND (t.id IS NULL OR t."hotelId" IS DISTINCT FROM ${hotelId})) AS invalid
  `;
  if (rows.length !== 1 || rows[0].invalid !== false) throw new Error("Invalid active room type links.");
}
