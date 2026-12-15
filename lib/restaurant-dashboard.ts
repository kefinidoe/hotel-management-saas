import "server-only";
import { prisma } from "@/lib/prisma";
import { hotelBusinessDay } from "@/lib/business-day";

export type RestaurantOpenFolio = { id: string; label: string };
export type RestaurantPaymentMethod = { id: string; name: string };
export type RestaurantActivityItem = {
  id: string;
  description: string;
  total: number;
  guestName: string;
  roomNumber: string | null;
  settled: boolean;
  createdAt: string;
};

export async function getRestaurantOpenFolios(hotelId: string): Promise<RestaurantOpenFolio[]> {
  const folios = await prisma.folio.findMany({
    relationLoadStrategy: "join",
    where: {
      isClosed: false,
      hotelId,
      guest: { hotelId },
      reservation: { status: "CHECKED_IN", hotelId },
    },
    select: {
      id: true,
      guest: { select: { fullName: true } },
      reservation: {
        select: {
          rooms: { where: { hotelId, room: { hotelId } }, select: { room: { select: { number: true } } } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return folios.map((folio) => {
    const rooms =
      folio.reservation?.rooms
        .map((reservationRoom) => reservationRoom.room.number)
        .join(", ") ?? "";
    return {
      id: folio.id,
      label: rooms
        ? `Room ${rooms} · ${folio.guest.fullName}`
        : folio.guest.fullName,
    };
  });
}

export async function getRestaurantPaymentMethods(
  hotelId?: string
): Promise<RestaurantPaymentMethod[]> {
  return prisma.paymentMethod.findMany({
    where: {
      isActive: true,
      ...(hotelId ? { hotelId } : {}),
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

export class InvalidRestaurantActivityError extends Error {}

export async function getRestaurantActivity(hotelId: string, timeZone: string): Promise<{
  items: RestaurantActivityItem[];
  todayTotal: number;
}> {
  const { instantStart: since, instantEnd: until } = hotelBusinessDay(timeZone);
  const [items, todaySales] = await prisma.$transaction(async tx => {
    const checks = await tx.$queryRaw<Array<{ invalid: boolean }>>`
      WITH recent AS (
        SELECT i.id,i."folioId",i.total FROM "FolioItem" i JOIN "Folio" f ON f.id=i."folioId"
        WHERE f."hotelId"=${hotelId} AND i.type::text='RESTAURANT' ORDER BY i."createdAt" DESC, i.id DESC LIMIT 12
      ) SELECT EXISTS (
        SELECT 1 FROM recent WHERE total::text IN ('NaN','Infinity','-Infinity')
        UNION ALL SELECT 1 FROM "FolioItem" i JOIN "Folio" f ON f.id=i."folioId" WHERE f."hotelId"=${hotelId} AND i.type::text='RESTAURANT' AND i."createdAt">=${since} AND i."createdAt"<${until} AND i.total::text IN ('NaN','Infinity','-Infinity')
        UNION ALL SELECT 1 FROM recent i JOIN "Folio" f ON f.id=i."folioId" LEFT JOIN "Guest" g ON g.id=f."guestId" LEFT JOIN "Reservation" r ON r.id=f."reservationId"
          WHERE g.id IS NULL OR g."hotelId" IS DISTINCT FROM ${hotelId} OR (f."reservationId" IS NOT NULL AND (r.id IS NULL OR r."hotelId" IS DISTINCT FROM ${hotelId}))
        UNION ALL SELECT 1 FROM recent i JOIN "Folio" f ON f.id=i."folioId" JOIN "ReservationRoom" rr ON rr."reservationId"=f."reservationId" LEFT JOIN "Room" r ON r.id=rr."roomId"
          WHERE rr."hotelId" IS DISTINCT FROM ${hotelId} OR r.id IS NULL OR r."hotelId" IS DISTINCT FROM ${hotelId}
      ) AS invalid
    `;
    if (checks.length !== 1 || checks[0].invalid !== false) throw new InvalidRestaurantActivityError();
    return Promise.all([
    tx.folioItem.findMany({
      relationLoadStrategy: "join",
      where: {
        type: "RESTAURANT",
        ...(hotelId ? { folio: { hotelId } } : {}),
      },
      select: {
        id: true,
        description: true,
        total: true,
        createdAt: true,
        folio: {
          select: {
            isClosed: true,
            guest: { select: { fullName: true } },
            reservation: {
              select: {
                rooms: { select: { room: { select: { number: true } } } },
              },
            },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 12,
    }),
    tx.folioItem.aggregate({
      _sum: { total: true },
      where: {
        type: "RESTAURANT",
        createdAt: { gte: since, lt: until },
        ...(hotelId ? { folio: { hotelId } } : {}),
      },
    }),
    ]);
  }, { isolationLevel: "RepeatableRead", timeout: 30_000 });

  return {
    todayTotal: Number(todaySales._sum.total ?? 0),
    items: items.map((item) => {
      const rooms =
        item.folio.reservation?.rooms
          .map((reservationRoom) => reservationRoom.room.number)
          .join(", ") ?? null;
      return {
        id: item.id,
        description: item.description,
        total: Number(item.total),
        guestName: item.folio.guest.fullName,
        roomNumber: rooms,
        settled: item.folio.isClosed,
        createdAt: item.createdAt.toISOString(),
      };
    }),
  };
}

export async function getRestaurantDashboardData(hotelId: string, timeZone: string) {
  const [folios, paymentMethods, activity] = await Promise.all([
    getRestaurantOpenFolios(hotelId),
    getRestaurantPaymentMethods(hotelId),
    getRestaurantActivity(hotelId, timeZone),
  ]);

  return {
    folios,
    paymentMethods,
    activity: activity.items,
    todayTotal: activity.todayTotal,
  };
}
