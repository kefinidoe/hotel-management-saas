import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import { buildReportsWorkbook } from "@/lib/report-export";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Real Prisma, loopback PostgreSQL, manually authored disposable tables only.
const state = vi.hoisted(() => ({ client: null as any, hotelId: "hotel-a" }));
vi.mock("@/lib/prisma", () => ({ prisma: state.client }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: state.hotelId, role: "MANAGER" }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { FINANCIAL_REPORTS: ["MANAGER"] } }));
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `report_fixture_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let read: typeof import("@/app/api/reports/route").GET;
let gate: { read: () => void; release: Promise<void> } | null = null;
function instrument(client: PrismaClient): PrismaClient {
  return new Proxy(client, { get(target, prop) {
    if (prop !== "$transaction") { const value = Reflect.get(target, prop, target); return typeof value === "function" ? value.bind(target) : value; }
    return (fn: (tx: any) => Promise<unknown>, options: unknown) => target.$transaction(async tx => fn(new Proxy(tx, { get(t, key) {
      const model = Reflect.get(t, key, t);
      if (key !== "folioItem" && key !== "payment") return typeof model === "function" ? model.bind(t) : model;
      return new Proxy(model, { get(m, operation) {
        const value = Reflect.get(m, operation, m);
        if (key === "folioItem" && operation === "groupBy") return async (...args: unknown[]) => { const result = await value.apply(m, args); gate?.read(); return result; };
        if (key === "payment" && operation === "findMany") return async (...args: unknown[]) => { const current = gate; if (current) await current.release; return value.apply(m, args); };
        return typeof value === "function" ? value.bind(m) : value;
      } });
    } })), options as any);
  } }) as PrismaClient;
}
beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try { const result = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`; if (path.resolve(result[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database"); await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "FolioItemType" AS ENUM ('ROOM_CHARGE','RESTAURANT','LAUNDRY','OTHER_SERVICE','DISCOUNT','TAX')`,
    `CREATE TYPE "PaymentStatus" AS ENUM ('PENDING','COMPLETED','FAILED','REFUNDED')`,
    `CREATE TYPE "ReservationStatus" AS ENUM ('PENDING','CONFIRMED','CHECKED_IN','CHECKED_OUT','CANCELLED','NO_SHOW')`,
    `CREATE TYPE "BookingSource" AS ENUM ('WALK_IN','PHONE','WEBSITE','OTA','CORPORATE','OTHER')`,
    `CREATE TYPE "MealPlan" AS ENUM ('BED_ONLY','BED_AND_BREAKFAST','HALF_BOARD')`,
    `CREATE TYPE "ExpenseStatus" AS ENUM ('PENDING','APPROVED','REJECTED')`,
    `CREATE TYPE "StockMovementType" AS ENUM ('MEAL_SALE','WASTAGE','ADJUSTMENT')`,
    `CREATE TABLE "Guest" (id text PRIMARY KEY,"hotelId" text NOT NULL,"fullName" text,phone text,email text)`,
    `CREATE TABLE "Reservation" (id text PRIMARY KEY,"hotelId" text,code text,"guestId" text,"checkInDate" timestamp,"checkOutDate" timestamp,status "ReservationStatus",source "BookingSource",adults int,children int,discount numeric,"createdAt" timestamp)`,
    `CREATE TABLE "RoomType" (id text PRIMARY KEY,"hotelId" text,name text,description text,"baseRate" numeric,capacity int,"maxAdults" int,"maxChildren" int,"extraAdultFee" numeric,"mealPlan" "MealPlan",amenities text[],"createdAt" timestamp,"updatedAt" timestamp)`,
    `CREATE TABLE "Room" (id text PRIMARY KEY,"hotelId" text,number text,"roomTypeId" text)`,
    `CREATE TABLE "ReservationRoom" (id text PRIMARY KEY,"reservationId" text,"hotelId" text,"roomId" text,rate numeric)`,
    `CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text,"guestId" text,"reservationId" text,"isClosed" boolean)`,
    `CREATE TABLE "FolioItem" (id text PRIMARY KEY,"folioId" text,type "FolioItemType",description text,quantity int,"unitPrice" numeric,total numeric,"createdAt" timestamp)`,
    `CREATE TABLE "PaymentMethod" (id text PRIMARY KEY,"hotelId" text,name text)`,
    `CREATE TABLE "Payment" (id text PRIMARY KEY,"hotelId" text,"folioId" text,"paymentMethodId" text,amount numeric,status "PaymentStatus","createdAt" timestamp)`,
    `CREATE TABLE "Expense" (id text PRIMARY KEY,"hotelId" text,category text,amount numeric,status "ExpenseStatus","createdAt" timestamp)`,
    `CREATE TABLE "InventoryItem" (id text PRIMARY KEY,"hotelId" text,sku text,name text,category text,unit text,"currentStock" numeric,"reorderLevel" numeric,"costPerUnit" numeric,"isActive" boolean)`,
    `CREATE TABLE "StockMovement" (id text PRIMARY KEY,"hotelId" text,"inventoryItemId" text,type "StockMovementType",quantity numeric,"createdAt" timestamp)`,
  ]) await db.$executeRawUnsafe(sql);
  state.client = instrument(db); read = (await import("@/app/api/reports/route")).GET;
}, 30000);
beforeEach(async () => {
  if (!enabled) return;
  state.hotelId = "hotel-a"; gate = null;
  await db.$executeRawUnsafe('TRUNCATE "Guest", "Reservation", "RoomType", "Room", "ReservationRoom", "Folio", "FolioItem", "PaymentMethod", "Payment", "Expense", "InventoryItem", "StockMovement"');
  await db.$executeRawUnsafe(`INSERT INTO "Guest" VALUES ('guest','hotel-a','Guest',null,null)`);
  await db.$executeRawUnsafe(`INSERT INTO "Folio" VALUES ('folio','hotel-a','guest',null,false)`);
  await db.$executeRawUnsafe(`INSERT INTO "FolioItem" VALUES ('item','folio','OTHER_SERVICE','charge',1,100,100,'2026-11-10')`);
  await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" VALUES ('cash','hotel-a','Cash')`);
});
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
describe.skipIf(!enabled)("report snapshot with native Prisma and local handcrafted tables", () => {
  it("does not mix in a concurrent committed payment after its first snapshot read", async () => {
    let readFirst!: () => void, release!: () => void;
    const firstRead = new Promise<void>(resolve => { readFirst = resolve; });
    gate = { read: readFirst, release: new Promise<void>(resolve => { release = resolve; }) };
    const report = read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"));
    await firstRead;
    await db.$executeRawUnsafe(`INSERT INTO "Payment" VALUES ('payment','hotel-a','folio','cash',100,'COMPLETED','2026-11-10')`);
    release();
    const result = await report; gate = null;
    expect(result.status).toBe(200); const snapshot = await result.json();
    expect(snapshot.billedTotal).toBe(100); expect(snapshot.collectedTotal).toBe(0);
    const after = await read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"));
    expect((await after.json()).collectedTotal).toBe(100);
  }, 15000);
  it("withholds the complete report on corrupt selected financial and stock inputs and recovers after repair", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Reservation" VALUES ('stay','hotel-a','RSV','guest','2026-11-10','2026-11-12','CONFIRMED','WALK_IN',1,0,0,'2026-11-01')`);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "reservationId"='stay' WHERE id='folio'`);
    await db.$executeRawUnsafe(`INSERT INTO "RoomType" VALUES ('type','hotel-a','Room',null,10,2,2,0,0,'BED_ONLY',ARRAY[]::text[],now(),now())`);
    await db.$executeRawUnsafe(`INSERT INTO "Room" VALUES ('room','hotel-a','101','type')`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" VALUES ('rr','stay','hotel-a','room',10)`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" VALUES ('payment','hotel-a','folio','cash',20,'COMPLETED','2026-11-10')`);
    await db.$executeRawUnsafe(`INSERT INTO "Expense" VALUES ('expense','hotel-a','Food',5,'APPROVED','2026-11-10')`);
    await db.$executeRawUnsafe(`INSERT INTO "InventoryItem" VALUES ('stock','hotel-a','SKU','Food','Food','unit',10,1,2,true)`);
    await db.$executeRawUnsafe(`INSERT INTO "StockMovement" VALUES ('movement','hotel-a','stock','MEAL_SALE',-2,'2026-11-10')`);
    const request = () => read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"));
    const fields = [
      ['FolioItem','item','total',100], ['FolioItem','item','unitPrice',100], ['Payment','payment','amount',20],
      ['Expense','expense','amount',5], ['Reservation','stay','discount',0], ['ReservationRoom','rr','rate',10],
      ['InventoryItem','stock','currentStock',10], ['InventoryItem','stock','reorderLevel',1], ['InventoryItem','stock','costPerUnit',2],
      ['StockMovement','movement','quantity',-2],
    ] as const;
    for (const [table, id, column, value] of fields) {
      await db.$executeRawUnsafe(`UPDATE "${table}" SET "${column}"='NaN' WHERE id=$1`, id);
      const response = await request(); expect(response.status, `${table}.${column}`).toBe(503);
      expect(response.headers.get('cache-control')).toBe('no-store');
      await db.$executeRawUnsafe(`UPDATE "${table}" SET "${column}"=$1 WHERE id=$2`, value, id);
    }
    expect((await request()).status).toBe(200);
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET "createdAt"='2026-01-01', total='NaN' WHERE id='item'`);
    expect((await request()).status).toBe(503); // historical charge still contributes to the stay balance
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=100 WHERE id='item'`);
    expect((await request()).status).toBe(200);
  });
  it("ignores non-finite inputs outside the report's tenant and date scope", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Expense" VALUES ('foreign','hotel-b','Other','NaN','APPROVED','2026-11-10'),('old','hotel-a','Other','NaN','APPROVED','2026-01-01')`);
    const response = await read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"));
    expect(response.status).toBe(200);
  });
  it("keeps another hotel's financial totals out of the report", async () => {
    state.hotelId = "hotel-b";
    try {
      const result = await read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"));
      const body = await result.json();
      expect(body.billedTotal).toBe(0); expect(body.collectedTotal).toBe(0);
    } finally { state.hotelId = "hotel-a"; }
  });
  it("refuses financial cross-hotel links and suppresses unrelated foreign details", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Guest" VALUES ('foreign-guest','hotel-b','SECRET GUEST',null,null)`);
    await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,discount,"createdAt") VALUES ('stay','hotel-a','LOCAL','guest','2026-11-10','2026-11-12','CONFIRMED','WALK_IN',1,0,0,'2026-11-01'),('bad-stay','hotel-a','BAD','foreign-guest','2026-11-10','2026-11-12','CONFIRMED','WALK_IN',1,0,0,'2026-11-01')`);
    await db.$executeRawUnsafe(`INSERT INTO "RoomType" (id,"hotelId",name,"baseRate",capacity,"maxAdults","maxChildren","extraAdultFee","mealPlan",amenities,"createdAt","updatedAt") VALUES ('type-a','hotel-a','Local type',10,2,2,0,0,'BED_ONLY',ARRAY[]::text[],now(),now()),('type-b','hotel-b','SECRET TYPE',10,2,2,0,0,'BED_ONLY',ARRAY[]::text[],now(),now())`);
    await db.$executeRawUnsafe(`INSERT INTO "Room" VALUES ('room-a','hotel-a','101','type-a'),('room-b','hotel-b','SECRET ROOM','type-b'),('bad-type','hotel-a','102','type-b')`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" VALUES ('r1','stay','hotel-a','room-a',10),('r2','stay','hotel-a','room-b',10),('r3','stay','hotel-a','bad-type',10)`);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "reservationId"='stay' WHERE id='folio'`);
    await db.$executeRawUnsafe(`INSERT INTO "Folio" VALUES ('bad-folio','hotel-a','foreign-guest',null,false),('foreign-folio','hotel-b','foreign-guest','stay',false)`);
    await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,discount,"createdAt") VALUES ('foreign-stay','hotel-b','SECRET CODE','foreign-guest','2026-11-10','2026-11-12','CONFIRMED','WALK_IN',1,0,0,'2026-11-01')`);
    await db.$executeRawUnsafe(`INSERT INTO "Folio" VALUES ('bad-stay-folio','hotel-a','guest','foreign-stay',false)`);
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" VALUES ('bad-restaurant','bad-folio','RESTAURANT','SECRET FOOD',1,99,99,'2026-11-10'),('foreign-item','foreign-folio','OTHER_SERVICE','SECRET CHARGE',1,500,500,'2026-11-10'),('valid-sale','bad-stay-folio','RESTAURANT','Meal',1,5,5,'2026-11-10')`);
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" VALUES ('foreign-method','hotel-b','SECRET METHOD')`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" VALUES ('good-pay','hotel-a','folio','cash',20,'COMPLETED','2026-11-10'),('bad-pay','hotel-a','folio','foreign-method',30,'COMPLETED','2026-11-10'),('foreign-pay','hotel-b','folio','foreign-method',500,'COMPLETED','2026-11-10')`);
    await db.$executeRawUnsafe(`INSERT INTO "InventoryItem" VALUES ('stock','hotel-a','SKU','Local stock','Food','unit',10,1,2,true),('inactive','hotel-a','OLD','Inactive','Food','unit',10,1,2,false)`);
    await db.$executeRawUnsafe(`INSERT INTO "StockMovement" VALUES ('movement','hotel-b','stock','MEAL_SALE',-9,'2026-11-10'),('inactive-movement','hotel-b','inactive','WASTAGE',-7,'2026-11-10')`);
    const response = await read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"));
    expect(response.status).toBe(503); expect(JSON.stringify(await response.json())).not.toContain('SECRET');
    await db.$executeRawUnsafe(`DELETE FROM "Payment" WHERE id IN ('bad-pay','foreign-pay')`);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "reservationId"=null WHERE id='foreign-folio'`);
    // Each malformed selected relationship must fail the whole report rather
    // than silently hide a stay, room, restaurant sale or stock movement.
    expect((await read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"))).status).toBe(503);
    await db.$executeRawUnsafe(`DELETE FROM "Reservation" WHERE id='bad-stay'`);
    await db.$executeRawUnsafe(`DELETE FROM "ReservationRoom" WHERE id IN ('r2','r3')`);
    await db.$executeRawUnsafe(`DELETE FROM "FolioItem" WHERE id='bad-restaurant'`);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "reservationId"=null WHERE id='bad-stay-folio'`);
    await db.$executeRawUnsafe(`DELETE FROM "StockMovement" WHERE id IN ('movement','inactive-movement')`);
    const repaired = await read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"));
    expect(repaired.status).toBe(200); const result = await repaired.json();
    expect(JSON.stringify(result)).not.toContain('SECRET');
    expect(result.bookingHistory).toHaveLength(1);
    expect(result.bookingHistory[0].rooms).toHaveLength(1);
    expect(result.bookingHistory[0].amountPaid).toBe(20);
    expect(result.collectedTotal).toBe(20);
    expect(result.restaurant.sales).toHaveLength(1);
    expect(result.restaurant.sales[0].reservationCode).toBeNull();
    expect(result.inventory.items.map((i: { id: string }) => i.id)).toEqual(['stock']);
  });
  it("fails closed for each selected broken link and invalid booking calculation, then recovers after repair", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Guest" VALUES ('other-guest','hotel-b','Foreign',null,null)`);
    await db.$executeRawUnsafe(`INSERT INTO "Reservation" VALUES ('stay','hotel-a','RSV','guest','2026-11-10','2026-11-11','CONFIRMED','WALK_IN',1,0,0,'2026-11-01'),('other-stay','hotel-b','FOREIGN','other-guest','2026-11-10','2026-11-11','CONFIRMED','WALK_IN',1,0,0,'2026-11-01')`);
    await db.$executeRawUnsafe(`INSERT INTO "RoomType" VALUES ('type','hotel-a','Room',null,10,2,2,0,0,'BED_ONLY',ARRAY[]::text[],now(),now()),('other-type','hotel-b','Foreign',null,10,2,2,0,0,'BED_ONLY',ARRAY[]::text[],now(),now())`);
    await db.$executeRawUnsafe(`INSERT INTO "Room" VALUES ('room','hotel-a','101','type'),('other-room','hotel-b','SECRET','other-type')`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" VALUES ('rr','stay','hotel-a','room',10)`);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "reservationId"='stay' WHERE id='folio'`);
    await db.$executeRawUnsafe(`INSERT INTO "InventoryItem" VALUES ('stock','hotel-a','SKU','Local','Food','unit',10,1,2,true)`);
    await db.$executeRawUnsafe(`INSERT INTO "StockMovement" VALUES ('movement','hotel-a','stock','MEAL_SALE',-1,'2026-11-10')`);
    const request = () => read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"));
    const cases = [
      [`UPDATE "Reservation" SET "guestId"='other-guest' WHERE id='stay'`,`UPDATE "Reservation" SET "guestId"='guest' WHERE id='stay'`],
      [`UPDATE "ReservationRoom" SET "hotelId"='hotel-b' WHERE id='rr'`,`UPDATE "ReservationRoom" SET "hotelId"='hotel-a' WHERE id='rr'`],
      [`UPDATE "ReservationRoom" SET "roomId"='other-room' WHERE id='rr'`,`UPDATE "ReservationRoom" SET "roomId"='room' WHERE id='rr'`],
      [`UPDATE "Room" SET "roomTypeId"='other-type' WHERE id='room'`,`UPDATE "Room" SET "roomTypeId"='type' WHERE id='room'`],
      [`UPDATE "Folio" SET "guestId"='other-guest' WHERE id='folio'`,`UPDATE "Folio" SET "guestId"='guest' WHERE id='folio'`],
      [`UPDATE "Folio" SET "reservationId"='other-stay' WHERE id='folio'`,`UPDATE "Folio" SET "reservationId"='stay' WHERE id='folio'`],
      [`UPDATE "StockMovement" SET "hotelId"='hotel-b' WHERE id='movement'`,`UPDATE "StockMovement" SET "hotelId"='hotel-a' WHERE id='movement'`],
      [`UPDATE "Reservation" SET discount=11 WHERE id='stay'`,`UPDATE "Reservation" SET discount=0 WHERE id='stay'`],
      [`UPDATE "ReservationRoom" SET rate=-1 WHERE id='rr'`,`UPDATE "ReservationRoom" SET rate=10 WHERE id='rr'`],
      [`UPDATE "Reservation" SET "checkOutDate"='2026-11-10 12:00:00' WHERE id='stay'`,`UPDATE "Reservation" SET "checkOutDate"='2026-11-11' WHERE id='stay'`],
    ];
    for (const [damage, repair] of cases) {
      await db.$executeRawUnsafe(damage); const response = await request(); expect(response.status, damage).toBe(503); expect(response.headers.get('cache-control')).toBe('no-store');
      await db.$executeRawUnsafe(repair); expect((await request()).status, repair).toBe(200);
    }
    await db.$executeRawUnsafe(`DELETE FROM "ReservationRoom" WHERE id='rr'`);
    expect((await request()).status).toBe(503);
  });
  it("uses the assigned room type, not another tariff with the same price, and sums financial decimals consistently", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Reservation" VALUES ('stay','hotel-a','RSV','guest','2026-11-10','2026-11-11','CONFIRMED','WALK_IN',1,0,0,'2026-11-01')`);
    await db.$executeRawUnsafe(`INSERT INTO "RoomType" VALUES ('other','hotel-a','Different tariff',null,10,2,2,0,0,'BED_ONLY',ARRAY[]::text[],now(),now()), ('type','hotel-a','Assigned type',null,10,2,2,0,0,'BED_ONLY',ARRAY[]::text[],now(),now())`);
    await db.$executeRawUnsafe(`INSERT INTO "Room" VALUES ('room','hotel-a','101','type')`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" VALUES ('rr','stay','hotel-a','room',10)`);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "reservationId"='stay' WHERE id='folio'`);
    await db.$executeRawUnsafe(`DELETE FROM "FolioItem"`);
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" SELECT 'i'||n,'folio','RESTAURANT','Meal',1,99999999.99,99999999.99,'2026-11-10' FROM generate_series(1,2000) n`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" SELECT 'p'||n,'hotel-a','folio','cash',99999999.99,'COMPLETED','2026-11-10' FROM generate_series(1,2000) n`);
    await db.$executeRawUnsafe(`INSERT INTO "Expense" SELECT 'e'||n,'hotel-a','Food',0.01,'APPROVED','2026-11-10' FROM generate_series(1,1000) n`);
    const response = await read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"));
    expect(response.status).toBe(200); const report = await response.json();
    expect(report.bookingHistory[0].rooms[0].roomType).toBe('Assigned type');
    expect(report.billedTotal).toBe(199999999980); expect(report.collectedTotal).toBe(199999999980);
    expect(report.bookingHistory[0]).toMatchObject({ totalBilled: 199999999980, amountPaid: 199999999980, balance: 0 });
    expect(report.restaurant.summary.revenue).toBe(199999999980); expect(report.restaurant.topItems[0].revenue).toBe(199999999980);
    expect(report.expensesTotal).toBe(10); expect(report.netCashFlow).toBe(199999999970);
    const workbook = unzipSync(buildReportsWorkbook(report));
    const overview = strFromU8(workbook['xl/worksheets/sheet1.xml']);
    const booking = strFromU8(workbook['xl/worksheets/sheet2.xml']);
    expect(overview).toContain('199999999980'); expect(overview).toContain('not frozen prices, meals, taxes');
    expect(booking).toContain('Assigned type'); expect(booking).not.toContain('Different tariff');
  });
  it("calculates stock cost with decimal rounding and carries the result into the workbook", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "InventoryItem" VALUES ('stock','hotel-a','SKU','Flour','Food','kg',0.3,0.1,0.05,true)`);
    await db.$executeRawUnsafe(`INSERT INTO "StockMovement" VALUES ('m1','hotel-a','stock','MEAL_SALE',-0.1,'2026-11-10'),('m2','hotel-a','stock','MEAL_SALE',-0.2,'2026-11-10'),('m3','hotel-a','stock','WASTAGE',-0.1,'2026-11-10')`);
    const response = await read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"));
    expect(response.status).toBe(200); const report = await response.json();
    expect(report.inventory.items[0]).toMatchObject({ currentStock: 0.3, usedInSales: 0.3, wastage: 0.1, currentValue: 0.02, usageCost: 0.02, wastageCost: 0.01 });
    expect(report.inventory.summary).toMatchObject({ currentStockValue: 0.02, usageCost: 0.02, wastageCost: 0.01 });
    const workbook = unzipSync(buildReportsWorkbook(report));
    const sheets = Object.entries(workbook).filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).map(([, data]) => strFromU8(data)).join('');
    expect(sheets).toContain('Flour'); expect(sheets).toContain('0.02');
  });
  it("withholds values beyond JSON and spreadsheet precision and recovers after repair", async () => {
    const request = () => read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"));
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=10000000000000.01 WHERE id='item'`);
    let response = await request(); expect(response.status).toBe(503); expect(response.headers.get('cache-control')).toBe('no-store'); expect((await response.json()).error).toContain('precision');
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=100 WHERE id='item'`);
    await db.$executeRawUnsafe(`INSERT INTO "InventoryItem" VALUES ('stock','hotel-a','SKU','Stock','Food','kg',9999999999.99,1,999999.1234,true)`);
    response = await request(); expect(response.status).toBe(503);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "costPerUnit"=0.05 WHERE id='stock'`);
    expect((await request()).status).toBe(200);
  });
  it("fails the entire report rather than returning partial data if a section cannot be read", async () => {
    await db.$executeRawUnsafe('ALTER TABLE "Expense" RENAME TO "Expense_hidden"');
    try { await expect(read(new Request("http://localhost/api/reports?start=2026-11-01&end=2026-11-30"))).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "Expense_hidden" RENAME TO "Expense"'); }
  });
});
