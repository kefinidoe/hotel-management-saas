import { Prisma, type FolioItemType, type PrismaClient, type RoomStatus } from "@prisma/client";
import { Temporal } from "@js-temporal/polyfill";
import Decimal from "decimal.js";
import { isBookableToday } from "@/lib/room-status";

export type DashboardRevenueDay = {
  dateKey: string;
  weekdayLabel: string;
  dayOfMonthLabel: string;
  fullDateLabel: string;
  collected: number;
  billed: number;
  paymentCount: number;
};

export type DashboardChargeSource = {
  type: FolioItemType;
  label: string;
  amount: number;
  sharePct: number;
};

export type DashboardPaymentChannel = {
  methodId: string;
  methodName: string;
  amount: number;
  count: number;
  sharePct: number;
};

export type DashboardRevenueAnalytics =
  | {
      status: "ok";
      timeZoneLabel: string;
      collectedTotal: number;
      billedTotal: number;
      collectedDailyAverage: number;
      billedDailyAverage: number;
      totalPaymentCount: number;
      days: DashboardRevenueDay[];
      chargesBySource: DashboardChargeSource[];
      paymentChannels: DashboardPaymentChannel[];
    }
  | {
      status: "unavailable";
      timeZoneLabel: string;
    };

export type DashboardLiveRoomOccupant = {
  guestName: string;
  reservationCode: string;
  checkInDate: string;
  checkOutDate: string;
};

export type DashboardLiveRoom = {
  id: string;
  number: string;
  floor: string | null;
  status: RoomStatus;
  roomTypeName: string;
  notes: string | null;
  occupant: DashboardLiveRoomOccupant | null;
};

export type DashboardLiveOccupancy = {
  rooms: DashboardLiveRoom[];
  totalRooms: number;
  occupiedCount: number;
  readyCount: number;
  cleaningCount: number;
  outOfServiceCount: number;
  reservedCount: number;
  bookableCount: number;
};

const CHARGE_SOURCE_LABELS: Record<FolioItemType, string> = {
  ROOM_CHARGE: "Room Charges",
  RESTAURANT: "Restaurant & Bar",
  LAUNDRY: "Laundry",
  OTHER_SERVICE: "Other Services",
  TAX: "Taxes",
  DISCOUNT: "Discounts",
};

function shortTimeZoneLabel(timeZone: string, now: Date): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "short",
    })
      .formatToParts(now)
      .find((entry) => entry.type === "timeZoneName")?.value;
    return part || timeZone;
  } catch {
    return timeZone;
  }
}

export function get7DayHotelWindow(timeZone: string, now: Date = new Date()) {
  if (!timeZone || !Number.isFinite(now.getTime())) {
    throw new Error("A valid hotel time zone and clock are required.");
  }

  const today = Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate();

  const plainDays = Array.from({ length: 7 }, (_, index) =>
    today.subtract({ days: 6 - index })
  );

  const windowStart = new Date(plainDays[0].toZonedDateTime(timeZone).epochMilliseconds);
  const windowEnd = new Date(today.add({ days: 1 }).toZonedDateTime(timeZone).epochMilliseconds);

  const days = plainDays.map((day) => {
    const noon = new Date(
      day.toZonedDateTime(timeZone).add({ hours: 12 }).epochMilliseconds
    );
    return {
      dateKey: day.toString(),
      weekdayLabel: new Intl.DateTimeFormat("en-US", {
        timeZone,
        weekday: "short",
      }).format(noon),
      dayOfMonthLabel: String(day.day),
      fullDateLabel: new Intl.DateTimeFormat("en-US", {
        timeZone,
        weekday: "short",
        month: "short",
        day: "numeric",
      }).format(noon),
    };
  });

  return {
    windowStart,
    windowEnd,
    days,
    timeZoneLabel: shortTimeZoneLabel(timeZone, now),
  };
}

function dateKeyInTimeZone(date: Date, timeZone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(date.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .toString();
}

function toFiniteDecimal(value: Decimal.Value): Decimal | null {
  try {
    const d = new Decimal(value);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

function compareFloors(a: string | null, b: string | null): number {
  const normA = (a ?? "").trim();
  const normB = (b ?? "").trim();
  if (!normA && !normB) return 0;
  if (!normA) return 1;
  if (!normB) return -1;

  const numA = Number(normA);
  const numB = Number(normB);
  const isNumA = Number.isFinite(numA) && normA !== "";
  const isNumB = Number.isFinite(numB) && normB !== "";
  if (isNumA && isNumB && numA !== numB) return numA - numB;
  if (isNumA && !isNumB) return -1;
  if (!isNumA && isNumB) return 1;

  return normA.localeCompare(normB, undefined, { numeric: true, sensitivity: "base" });
}

const DASHBOARD_ANALYTICS_TX_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  maxWait: 10_000,
  timeout: 30_000,
};

function supportsFullAnalyticsClient(db: PrismaClient): boolean {
  const candidate = db as unknown as {
    $transaction?: unknown;
    $queryRaw?: unknown;
    payment?: { findMany?: unknown };
    folioItem?: { findMany?: unknown };
    room?: { findMany?: unknown };
  };
  return (
    typeof candidate.$transaction === "function" &&
    typeof candidate.$queryRaw === "function" &&
    typeof candidate.payment?.findMany === "function" &&
    typeof candidate.folioItem?.findMany === "function" &&
    typeof candidate.room?.findMany === "function"
  );
}

/**
 * Loads the 7-day Revenue Analytics snapshot inside a RepeatableRead transaction
 * with strict hotel-ownership and numeric integrity verification.
 * Returns null only when invoked with a partial unit-test mock client.
 */
export async function getDashboardRevenueAnalytics(
  db: PrismaClient,
  hotelId: string,
  timeZone: string,
  now: Date = new Date()
): Promise<DashboardRevenueAnalytics | null> {
  if (!supportsFullAnalyticsClient(db)) {
    return null;
  }

  const { windowStart, windowEnd, days, timeZoneLabel } = get7DayHotelWindow(timeZone, now);

  try {
    const snapshot = await db.$transaction(
      async (tx) => {
        const integrityRows = await tx.$queryRaw<Array<{ invalid: boolean }>>`
          SELECT EXISTS (
            SELECT 1 FROM "FolioItem" i
            JOIN "Folio" f ON f.id = i."folioId"
            LEFT JOIN "Guest" g ON g.id = f."guestId"
            LEFT JOIN "Reservation" r ON r.id = f."reservationId"
            WHERE f."hotelId" = ${hotelId}
              AND i."createdAt" >= ${windowStart} AND i."createdAt" < ${windowEnd}
              AND (
                i.total::text IN ('NaN', 'Infinity', '-Infinity')
                OR i."unitPrice"::text IN ('NaN', 'Infinity', '-Infinity')
                OR g.id IS NULL OR g."hotelId" IS DISTINCT FROM ${hotelId}
                OR (f."reservationId" IS NOT NULL AND (r.id IS NULL OR r."hotelId" IS DISTINCT FROM ${hotelId}))
              )
            UNION ALL
            SELECT 1 FROM "Payment" p
            LEFT JOIN "Folio" f ON f.id = p."folioId"
            LEFT JOIN "PaymentMethod" m ON m.id = p."paymentMethodId"
            LEFT JOIN "Guest" g ON g.id = f."guestId"
            LEFT JOIN "Reservation" r ON r.id = f."reservationId"
            WHERE p.status::text = 'COMPLETED'
              AND p."createdAt" >= ${windowStart} AND p."createdAt" < ${windowEnd}
              AND (p."hotelId" = ${hotelId} OR f."hotelId" = ${hotelId})
              AND (
                p.amount::text IN ('NaN', 'Infinity', '-Infinity')
                OR p."hotelId" IS DISTINCT FROM ${hotelId}
                OR f.id IS NULL OR f."hotelId" IS DISTINCT FROM ${hotelId}
                OR m.id IS NULL OR m."hotelId" IS DISTINCT FROM ${hotelId}
                OR g.id IS NULL OR g."hotelId" IS DISTINCT FROM ${hotelId}
                OR (f."reservationId" IS NOT NULL AND (r.id IS NULL OR r."hotelId" IS DISTINCT FROM ${hotelId}))
              )
          ) AS invalid
        `;

        if (integrityRows.length !== 1 || integrityRows[0].invalid !== false) {
          return { valid: false as const };
        }

        const [payments, folioItems] = await Promise.all([
          tx.payment.findMany({
            where: {
              hotelId,
              status: "COMPLETED",
              createdAt: { gte: windowStart, lt: windowEnd },
            },
            select: {
              amount: true,
              createdAt: true,
              paymentMethod: {
                select: { id: true, name: true },
              },
            },
          }),
          tx.folioItem.findMany({
            where: {
              createdAt: { gte: windowStart, lt: windowEnd },
              folio: { hotelId },
            },
            select: {
              type: true,
              total: true,
              createdAt: true,
            },
          }),
        ]);

        return { valid: true as const, payments, folioItems };
      },
      DASHBOARD_ANALYTICS_TX_OPTIONS
    );

    if (!snapshot.valid) {
      return { status: "unavailable", timeZoneLabel };
    }

    const dayMap = new Map<
      string,
      { collected: Decimal; billed: Decimal; paymentCount: number }
    >();
    for (const day of days) {
      dayMap.set(day.dateKey, {
        collected: new Decimal(0),
        billed: new Decimal(0),
        paymentCount: 0,
      });
    }

    const sourceMap = new Map<FolioItemType, Decimal>();
    const methodMap = new Map<string, { methodName: string; amount: Decimal; count: number }>();

    let collectedTotal = new Decimal(0);
    let billedTotal = new Decimal(0);

    for (const payment of snapshot.payments) {
      const amt = toFiniteDecimal(String(payment.amount));
      if (!amt) return { status: "unavailable", timeZoneLabel };

      collectedTotal = collectedTotal.plus(amt);
      const key = dateKeyInTimeZone(payment.createdAt, timeZone);
      const bucket = dayMap.get(key);
      if (bucket) {
        bucket.collected = bucket.collected.plus(amt);
        bucket.paymentCount += 1;
      }

      const methodKey = payment.paymentMethod.id;
      const existing = methodMap.get(methodKey) ?? {
        methodName: payment.paymentMethod.name,
        amount: new Decimal(0),
        count: 0,
      };
      existing.amount = existing.amount.plus(amt);
      existing.count += 1;
      methodMap.set(methodKey, existing);
    }

    for (const item of snapshot.folioItems) {
      const total = toFiniteDecimal(String(item.total));
      if (!total) return { status: "unavailable", timeZoneLabel };

      billedTotal = billedTotal.plus(total);
      const key = dateKeyInTimeZone(item.createdAt, timeZone);
      const bucket = dayMap.get(key);
      if (bucket) {
        bucket.billed = bucket.billed.plus(total);
      }

      sourceMap.set(item.type, (sourceMap.get(item.type) ?? new Decimal(0)).plus(total));
    }

    const hydratedDays: DashboardRevenueDay[] = days.map((day) => {
      const bucket = dayMap.get(day.dateKey)!;
      return {
        ...day,
        collected: bucket.collected.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
        billed: bucket.billed.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
        paymentCount: bucket.paymentCount,
      };
    });

    const sourceEntries = [...sourceMap.entries()].map(([type, amount]) => ({
      type,
      label: CHARGE_SOURCE_LABELS[type] ?? type,
      decimal: amount,
      amount: amount.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    }));
    const positiveSourceSum = sourceEntries
      .filter((entry) => entry.decimal.gt(0))
      .reduce((acc, entry) => acc.plus(entry.decimal), new Decimal(0));

    const chargesBySource: DashboardChargeSource[] = sourceEntries
      .sort((a, b) => b.amount - a.amount)
      .map((entry) => ({
        type: entry.type,
        label: entry.label,
        amount: entry.amount,
        sharePct:
          positiveSourceSum.gt(0) && entry.decimal.gt(0)
            ? entry.decimal.div(positiveSourceSum).mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber()
            : 0,
      }));

    const channelEntries = [...methodMap.entries()].map(([methodId, entry]) => ({
      methodId,
      methodName: entry.methodName,
      decimal: entry.amount,
      amount: entry.amount.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      count: entry.count,
    }));
    const positiveChannelSum = channelEntries
      .filter((entry) => entry.decimal.gt(0))
      .reduce((acc, entry) => acc.plus(entry.decimal), new Decimal(0));

    const paymentChannels: DashboardPaymentChannel[] = channelEntries
      .sort((a, b) => b.amount - a.amount)
      .map((entry) => ({
        methodId: entry.methodId,
        methodName: entry.methodName,
        amount: entry.amount,
        count: entry.count,
        sharePct:
          positiveChannelSum.gt(0) && entry.decimal.gt(0)
            ? entry.decimal.div(positiveChannelSum).mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber()
            : 0,
      }));

    return {
      status: "ok",
      timeZoneLabel,
      collectedTotal: collectedTotal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      billedTotal: billedTotal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      collectedDailyAverage: collectedTotal.div(7).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      billedDailyAverage: billedTotal.div(7).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      totalPaymentCount: snapshot.payments.length,
      days: hydratedDays,
      chargesBySource,
      paymentChannels,
    };
  } catch (error) {
    console.error("Dashboard revenue analytics unavailable:", error);
    return { status: "unavailable", timeZoneLabel };
  }
}

/**
 * Loads hotel-scoped active rooms and (when permitted) current CHECKED_IN guest
 * occupants for the Live Occupancy dashboard widget.
 */
export async function getDashboardLiveOccupancy(
  db: PrismaClient,
  hotelId: string,
  includeGuestDetails: boolean
): Promise<DashboardLiveOccupancy | null> {
  if (!supportsFullAnalyticsClient(db)) {
    return null;
  }

  let rooms;
  let checkedInLinks;
  try {
    [rooms, checkedInLinks] = await db.$transaction(
      async (tx) => {
        const roomRows = await tx.room.findMany({
          where: { hotelId, isActive: true },
          select: {
            id: true,
            number: true,
            floor: true,
            status: true,
            notes: true,
            roomType: { select: { name: true } },
          },
          orderBy: { number: "asc" },
        });

        const occupantLinks =
          includeGuestDetails && roomRows.length > 0
            ? await tx.reservationRoom.findMany({
                where: {
                  hotelId,
                  room: { hotelId, isActive: true },
                  reservation: {
                    hotelId,
                    status: "CHECKED_IN",
                    guest: { hotelId },
                  },
                },
                select: {
                  roomId: true,
                  reservation: {
                    select: {
                      code: true,
                      checkInDate: true,
                      checkOutDate: true,
                      guest: { select: { fullName: true } },
                    },
                  },
                },
                orderBy: { reservation: { checkInDate: "desc" } },
              })
            : [];

        return [roomRows, occupantLinks] as const;
      },
      DASHBOARD_ANALYTICS_TX_OPTIONS
    );
  } catch (error) {
    console.error("Dashboard live occupancy unavailable:", error);
    return null;
  }

  const occupantMap = new Map<string, DashboardLiveRoomOccupant>();
  for (const link of checkedInLinks) {
    if (!occupantMap.has(link.roomId)) {
      occupantMap.set(link.roomId, {
        guestName: link.reservation.guest.fullName,
        reservationCode: link.reservation.code,
        checkInDate: link.reservation.checkInDate.toISOString(),
        checkOutDate: link.reservation.checkOutDate.toISOString(),
      });
    }
  }

  const liveRooms: DashboardLiveRoom[] = rooms
    .map((room) => ({
      id: room.id,
      number: room.number,
      floor: room.floor,
      status: room.status,
      roomTypeName: room.roomType.name,
      notes: room.notes,
      occupant:
        room.status === "OCCUPIED" ? (occupantMap.get(room.id) ?? null) : null,
    }))
    .sort((a, b) => {
      const floorCmp = compareFloors(a.floor, b.floor);
      if (floorCmp !== 0) return floorCmp;
      return a.number.localeCompare(b.number, undefined, {
        numeric: true,
        sensitivity: "base",
      });
    });

  let occupiedCount = 0;
  let readyCount = 0;
  let cleaningCount = 0;
  let outOfServiceCount = 0;
  let reservedCount = 0;

  for (const room of liveRooms) {
    if (room.status === "OCCUPIED") occupiedCount += 1;
    else if (isBookableToday(room.status)) readyCount += 1;
    else if (room.status === "DIRTY" || room.status === "CLEANING") cleaningCount += 1;
    else if (room.status === "MAINTENANCE" || room.status === "OUT_OF_ORDER") outOfServiceCount += 1;
    else if (room.status === "RESERVED") reservedCount += 1;
  }

  return {
    rooms: liveRooms,
    totalRooms: liveRooms.length,
    occupiedCount,
    readyCount,
    cleaningCount,
    outOfServiceCount,
    reservedCount,
    bookableCount: readyCount,
  };
}
