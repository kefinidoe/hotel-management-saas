import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  get7DayHotelWindow,
  getDashboardLiveOccupancy,
  getDashboardRevenueAnalytics,
} from "@/lib/dashboard-analytics";

let db: PGlite;

function makeClient() {
  const tx = {
    $queryRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => {
      const sql = parts.reduce(
        (acc, part, idx) => acc + part + (idx < values.length ? `$${idx + 1}` : ""),
        ""
      );
      return (await db.query(sql, values)).rows;
    },
    payment: {
      findMany: async ({
        where,
      }: {
        where: {
          hotelId: string;
          status: string;
          createdAt: { gte: Date; lt: Date };
        };
      }) => {
        const res = await db.query<{
          amount: string;
          createdAt: Date;
          methodId: string;
          methodName: string;
        }>(
          `SELECT p.amount::text AS amount, p."createdAt", m.id AS "methodId", m.name AS "methodName"
           FROM "Payment" p
           JOIN "PaymentMethod" m ON m.id = p."paymentMethodId"
           WHERE p."hotelId" = $1
             AND p.status::text = $2
             AND p."createdAt" >= $3
             AND p."createdAt" < $4`,
          [where.hotelId, where.status, where.createdAt.gte, where.createdAt.lt]
        );
        return res.rows.map((row) => ({
          amount: row.amount,
          createdAt: new Date(row.createdAt),
          paymentMethod: { id: row.methodId, name: row.methodName },
        }));
      },
    },
    folioItem: {
      findMany: async ({
        where,
      }: {
        where: {
          createdAt: { gte: Date; lt: Date };
          folio: { hotelId: string };
        };
      }) => {
        const res = await db.query<{
          type: string;
          total: string;
          createdAt: Date;
        }>(
          `SELECT i.type::text AS type, i.total::text AS total, i."createdAt"
           FROM "FolioItem" i
           JOIN "Folio" f ON f.id = i."folioId"
           WHERE f."hotelId" = $1
             AND i."createdAt" >= $2
             AND i."createdAt" < $3`,
          [where.folio.hotelId, where.createdAt.gte, where.createdAt.lt]
        );
        return res.rows.map((row) => ({
          type: row.type,
          total: row.total,
          createdAt: new Date(row.createdAt),
        }));
      },
    },
    room: {
      findMany: async ({ where }: { where: { hotelId: string; isActive: boolean } }) => {
        const res = await db.query<{
          id: string;
          number: string;
          floor: string | null;
          status: string;
          notes: string | null;
          roomTypeName: string;
        }>(
          `SELECT r.id, r.number, r.floor, r.status, r.notes, rt.name AS "roomTypeName"
           FROM "Room" r
           JOIN "RoomType" rt ON rt.id = r."roomTypeId"
           WHERE r."hotelId" = $1 AND r."isActive" = $2
           ORDER BY r.number ASC`,
          [where.hotelId, where.isActive]
        );
        return res.rows.map((row) => ({
          id: row.id,
          number: row.number,
          floor: row.floor,
          status: row.status,
          notes: row.notes,
          roomType: { name: row.roomTypeName },
        }));
      },
    },
    reservationRoom: {
      findMany: async ({ where }: { where: { hotelId: string } }) => {
        const res = await db.query<{
          roomId: string;
          code: string;
          checkInDate: Date;
          checkOutDate: Date;
          fullName: string;
        }>(
          `SELECT rr."roomId", res.code, res."checkInDate", res."checkOutDate", g."fullName"
           FROM "ReservationRoom" rr
           JOIN "Reservation" res ON res.id = rr."reservationId"
           JOIN "Guest" g ON g.id = res."guestId"
           WHERE rr."hotelId" = $1 AND res."hotelId" = $1 AND res.status = 'CHECKED_IN'
           ORDER BY res."checkInDate" DESC`,
          [where.hotelId]
        );
        return res.rows.map((row) => ({
          roomId: row.roomId,
          reservation: {
            code: row.code,
            checkInDate: new Date(row.checkInDate),
            checkOutDate: new Date(row.checkOutDate),
            guest: { fullName: row.fullName },
          },
        }));
      },
    },
  };

  return {
    ...tx,
    $transaction: async <T,>(fn: (inner: typeof tx) => Promise<T>) => fn(tx),
  } as unknown as Parameters<typeof getDashboardRevenueAnalytics>[0];
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE TABLE "Guest" (id text PRIMARY KEY, "hotelId" text NOT NULL, "fullName" text NOT NULL);
    CREATE TABLE "Reservation" (id text PRIMARY KEY, "hotelId" text NOT NULL, code text NOT NULL, "guestId" text NOT NULL, status text NOT NULL, "checkInDate" timestamptz NOT NULL, "checkOutDate" timestamptz NOT NULL);
    CREATE TABLE "RoomType" (id text PRIMARY KEY, "hotelId" text NOT NULL, name text NOT NULL);
    CREATE TABLE "Room" (id text PRIMARY KEY, "hotelId" text NOT NULL, number text NOT NULL, floor text, status text NOT NULL, notes text, "isActive" boolean NOT NULL, "roomTypeId" text NOT NULL);
    CREATE TABLE "ReservationRoom" (id text PRIMARY KEY, "hotelId" text NOT NULL, "reservationId" text NOT NULL, "roomId" text NOT NULL);
    CREATE TABLE "Folio" (id text PRIMARY KEY, "hotelId" text NOT NULL, "guestId" text NOT NULL, "reservationId" text);
    CREATE TABLE "FolioItem" (id text PRIMARY KEY, "folioId" text NOT NULL, type text NOT NULL, "unitPrice" numeric NOT NULL DEFAULT 0, total numeric NOT NULL, "createdAt" timestamptz NOT NULL);
    CREATE TABLE "PaymentMethod" (id text PRIMARY KEY, "hotelId" text NOT NULL, name text NOT NULL);
    CREATE TABLE "Payment" (id text PRIMARY KEY, "hotelId" text NOT NULL, "folioId" text NOT NULL, "paymentMethodId" text NOT NULL, amount numeric NOT NULL, status text NOT NULL, "createdAt" timestamptz NOT NULL);
  `);
});

beforeEach(async () => {
  await db.exec(`TRUNCATE "Payment", "PaymentMethod", "FolioItem", "Folio", "ReservationRoom", "Room", "RoomType", "Reservation", "Guest"`);
  await db.exec(`
    INSERT INTO "Guest" VALUES ('g-a', 'hotel-a', 'Alice Guest'), ('g-b', 'hotel-b', 'Foreign Guest');
    INSERT INTO "Reservation" VALUES
      ('res-a', 'hotel-a', 'RES-101', 'g-a', 'CHECKED_IN', '2026-12-08T00:00:00Z', '2026-12-11T00:00:00Z'),
      ('res-b', 'hotel-b', 'RES-999', 'g-b', 'CHECKED_IN', '2026-12-08T00:00:00Z', '2026-12-11T00:00:00Z');
    INSERT INTO "RoomType" VALUES ('rt-a', 'hotel-a', 'Deluxe'), ('rt-b', 'hotel-b', 'Suite');
    INSERT INTO "Room" VALUES
      ('r-10', 'hotel-a', '10', '2', 'AVAILABLE', null, true, 'rt-a'),
      ('r-2', 'hotel-a', '2', '1', 'OCCUPIED', 'Quiet room', true, 'rt-a'),
      ('r-1', 'hotel-a', '1', '1', 'DIRTY', null, true, 'rt-a'),
      ('r-retired', 'hotel-a', '99', '1', 'OUT_OF_ORDER', null, false, 'rt-a'),
      ('r-foreign', 'hotel-b', '501', '5', 'OCCUPIED', null, true, 'rt-b');
    INSERT INTO "ReservationRoom" VALUES
      ('rr-a', 'hotel-a', 'res-a', 'r-2'),
      ('rr-b', 'hotel-b', 'res-b', 'r-foreign');
    INSERT INTO "Folio" VALUES ('f-a', 'hotel-a', 'g-a', 'res-a'), ('f-b', 'hotel-b', 'g-b', 'res-b');
    INSERT INTO "PaymentMethod" VALUES ('pm-cash', 'hotel-a', 'Cash'), ('pm-mpesa', 'hotel-a', 'M-Pesa'), ('pm-foreign', 'hotel-b', 'Foreign');
    INSERT INTO "FolioItem" VALUES
      ('fi-1', 'f-a', 'ROOM_CHARGE', 5000, 5000, '2026-12-08T22:00:00Z'),
      ('fi-2', 'f-a', 'RESTAURANT', 1000, 1000, '2026-12-09T10:00:00Z'),
      ('fi-old', 'f-a', 'ROOM_CHARGE', 9999, 9999, '2026-11-01T10:00:00Z'),
      ('fi-foreign', 'f-b', 'ROOM_CHARGE', 8888, 8888, '2026-12-09T10:00:00Z');
    INSERT INTO "Payment" VALUES
      ('p-1', 'hotel-a', 'f-a', 'pm-cash', 3000, 'COMPLETED', '2026-12-08T22:00:00Z'),
      ('p-2', 'hotel-a', 'f-a', 'pm-mpesa', 1500, 'COMPLETED', '2026-12-09T10:00:00Z'),
      ('p-rev', 'hotel-a', 'f-a', 'pm-cash', -500, 'COMPLETED', '2026-12-09T11:00:00Z'),
      ('p-pend', 'hotel-a', 'f-a', 'pm-cash', 9000, 'PENDING', '2026-12-09T12:00:00Z'),
      ('p-foreign', 'hotel-b', 'f-b', 'pm-foreign', 7777, 'COMPLETED', '2026-12-09T12:00:00Z');
  `);
});

afterAll(async () => {
  await db.close();
});

describe("dashboard 7-day revenue analytics and live occupancy", () => {
  it("computes the 7-day window in hotel timezone across UTC midnight", () => {
    const now = new Date("2026-12-09T21:30:00Z"); // 2026-12-10 00:30 EAT (Africa/Nairobi)
    const window = get7DayHotelWindow("Africa/Nairobi", now);
    expect(window.days).toHaveLength(7);
    expect(window.days[0].dateKey).toBe("2026-12-04");
    expect(window.days[6].dateKey).toBe("2026-12-10");
  });

  it("aggregates 7-day collections, folio charges, channels, and timezone buckets while isolating tenants", async () => {
    const now = new Date("2026-12-09T18:00:00Z"); // 2026-12-09 21:00 EAT
    const result = await getDashboardRevenueAnalytics(makeClient(), "hotel-a", "Africa/Nairobi", now);
    expect(result).not.toBeNull();
    expect(result?.status).toBe("ok");
    if (!result || result.status !== "ok") return;

    // 2026-12-08T22:00:00Z is 2026-12-09T01:00:00 EAT, so both payments and items fall on 2026-12-09 in EAT.
    expect(result.collectedTotal).toBe(4000); // 3000 + 1500 - 500
    expect(result.billedTotal).toBe(6000); // 5000 + 1000
    expect(result.totalPaymentCount).toBe(3);
    expect(result.collectedDailyAverage).toBe(571.43);
    expect(result.billedDailyAverage).toBe(857.14);

    const dec9 = result.days.find((d) => d.dateKey === "2026-12-09");
    expect(dec9).toMatchObject({ collected: 4000, billed: 6000, paymentCount: 3 });

    expect(result.chargesBySource).toEqual([
      { type: "ROOM_CHARGE", label: "Room Charges", amount: 5000, sharePct: 83 },
      { type: "RESTAURANT", label: "Restaurant & Bar", amount: 1000, sharePct: 17 },
    ]);
    expect(result.paymentChannels).toEqual([
      { methodId: "pm-cash", methodName: "Cash", amount: 2500, count: 2, sharePct: 63 },
      { methodId: "pm-mpesa", methodName: "M-Pesa", amount: 1500, count: 1, sharePct: 38 },
    ]);
  });

  it("fails closed to unavailable when NaN or cross-hotel links exist in the 7-day window", async () => {
    const now = new Date("2026-12-09T18:00:00Z");
    await db.exec(`UPDATE "Payment" SET "paymentMethodId" = 'pm-foreign' WHERE id = 'p-1'`);
    const badMethod = await getDashboardRevenueAnalytics(makeClient(), "hotel-a", "Africa/Nairobi", now);
    expect(badMethod?.status).toBe("unavailable");

    await db.exec(`UPDATE "Payment" SET "paymentMethodId" = 'pm-cash' WHERE id = 'p-1'`);
    await db.exec(`UPDATE "FolioItem" SET total = 'NaN' WHERE id = 'fi-1'`);
    const nanItem = await getDashboardRevenueAnalytics(makeClient(), "hotel-a", "Africa/Nairobi", now);
    expect(nanItem?.status).toBe("unavailable");
  });

  it("loads live occupancy sorted naturally by floor and room, hiding guest PII when disallowed", async () => {
    const withGuests = await getDashboardLiveOccupancy(makeClient(), "hotel-a", true);
    expect(withGuests).not.toBeNull();
    expect(withGuests?.totalRooms).toBe(3); // excludes retired and hotel-b
    expect(withGuests?.occupiedCount).toBe(1);
    expect(withGuests?.readyCount).toBe(1);
    expect(withGuests?.cleaningCount).toBe(1);
    expect(withGuests?.rooms.map((r) => r.number)).toEqual(["1", "2", "10"]);
    expect(withGuests?.rooms[1].occupant?.guestName).toBe("Alice Guest");

    const withoutGuests = await getDashboardLiveOccupancy(makeClient(), "hotel-a", false);
    expect(withoutGuests?.rooms[1].occupant).toBeNull();
  });
});
