import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Native Prisma against isolated, handwritten PostgreSQL tables; no migrations.
const state = vi.hoisted(() => ({ db: null as any, hotel: "hotel-a", actor: "actor-a", role: "MANAGER" }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: state.hotel, userId: state.actor, role: state.role, hotel: { timezone: "UTC" } }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { ALL_STAFF: ["MANAGER", "WAITER"], FINANCIAL_REPORTS: ["MANAGER"], RESTAURANT_POS: ["MANAGER", "WAITER"] } }));
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `financial_reads_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let activity: typeof import("@/app/api/restaurant/activity/route").GET;
let expenses: typeof import("@/app/api/expenses/route").GET;
let dashboard: typeof import("@/lib/dashboard-financials").getDashboardFinancials;
let gate: { seen: () => void; release: Promise<void> } | null = null;
function instrument(client: PrismaClient): PrismaClient {
  return new Proxy(client, { get(target, key) {
    if (key !== "$transaction") { const value = Reflect.get(target, key, target); return typeof value === "function" ? value.bind(target) : value; }
    return (fn: (tx: any) => Promise<unknown>, opts: unknown) => target.$transaction(async tx => fn(new Proxy(tx, { get(t, prop) {
      const value = Reflect.get(t, prop, t);
      if (prop === "$queryRaw") return async (...args: unknown[]) => { const current = gate; const result = await value.apply(t, args); if (current) { current.seen(); await current.release; } return result; };
      return typeof value === "function" ? value.bind(t) : value;
    } })), opts as any);
  } }) as PrismaClient;
}
beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try { const rows = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`; if (path.resolve(rows[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database"); await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "FolioItemType" AS ENUM ('ROOM_CHARGE','RESTAURANT','LAUNDRY','OTHER_SERVICE','DISCOUNT','TAX')`,
    `CREATE TYPE "PaymentStatus" AS ENUM ('PENDING','COMPLETED','FAILED','REFUNDED')`,
    `CREATE TYPE "ExpenseStatus" AS ENUM ('PENDING_APPROVAL','APPROVED','REJECTED')`,
    `CREATE TABLE "Guest" (id text PRIMARY KEY,"hotelId" text NOT NULL,"fullName" text NOT NULL)`,
    `CREATE TABLE "Reservation" (id text PRIMARY KEY,"hotelId" text NOT NULL)`,
    `CREATE TABLE "Room" (id text PRIMARY KEY,"hotelId" text NOT NULL,number text NOT NULL)`,
    `CREATE TABLE "ReservationRoom" (id text PRIMARY KEY,"hotelId" text NOT NULL,"reservationId" text NOT NULL,"roomId" text NOT NULL)`,
    `CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text NOT NULL,"guestId" text NOT NULL,"reservationId" text,"isClosed" boolean NOT NULL)`,
    `CREATE TABLE "FolioItem" (id text PRIMARY KEY,"folioId" text NOT NULL,type "FolioItemType" NOT NULL,description text NOT NULL,total numeric NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "PaymentMethod" (id text PRIMARY KEY,"hotelId" text NOT NULL)`,
    `CREATE TABLE "Payment" (id text PRIMARY KEY,"hotelId" text NOT NULL,"folioId" text NOT NULL,"paymentMethodId" text NOT NULL,amount numeric NOT NULL,status "PaymentStatus" NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "User" (id text PRIMARY KEY,name text NOT NULL)`,
    `CREATE TABLE "HotelMembership" (id text PRIMARY KEY,"hotelId" text NOT NULL,"userId" text NOT NULL)`,
    `CREATE TABLE "Expense" (id text PRIMARY KEY,"hotelId" text NOT NULL,category text NOT NULL,description text NOT NULL,amount numeric NOT NULL,"paymentMethod" text NOT NULL,supplier text,reference text,status "ExpenseStatus" NOT NULL,"requestedById" text NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
  ]) await db.$executeRawUnsafe(sql);
  state.db = instrument(db);
  dashboard = (await import("@/lib/dashboard-financials")).getDashboardFinancials;
  activity = (await import("@/app/api/restaurant/activity/route")).GET;
  expenses = (await import("@/app/api/expenses/route")).GET;
}, 30000);
beforeEach(async () => {
  if (!enabled) return; state.hotel = "hotel-a"; state.actor = "actor-a"; state.role = "MANAGER"; gate = null;
  await db.$executeRawUnsafe('TRUNCATE "Guest", "Reservation", "Room", "ReservationRoom", "Folio", "FolioItem", "PaymentMethod", "Payment", "User", "HotelMembership", "Expense"');
  await db.$executeRawUnsafe(`INSERT INTO "Guest" VALUES ('guest','hotel-a','Guest'),('foreign','hotel-b','Secret')`);
  await db.$executeRawUnsafe(`INSERT INTO "Folio" VALUES ('folio','hotel-a','guest',null,false),('other','hotel-b','foreign',null,false)`);
  await db.$executeRawUnsafe(`INSERT INTO "FolioItem" VALUES ('item','folio','RESTAURANT','Meal',100,now()),('foreign-item','other','RESTAURANT','Foreign','NaN',now())`);
  await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" VALUES ('cash','hotel-a'),('foreign-method','hotel-b')`);
  await db.$executeRawUnsafe(`INSERT INTO "Payment" VALUES ('payment','hotel-a','folio','cash',40,'COMPLETED',now())`);
  await db.$executeRawUnsafe(`INSERT INTO "User" VALUES ('actor-a','Staff'),('actor-b','Other')`);
  await db.$executeRawUnsafe(`INSERT INTO "HotelMembership" VALUES ('member','hotel-a','actor-a'),('member-b','hotel-a','actor-b')`);
  await db.$executeRawUnsafe(`INSERT INTO "Expense" (id,"hotelId",category,description,amount,"paymentMethod",status,"requestedById") VALUES ('own','hotel-a','Food','Lunch',5,'Cash','APPROVED','actor-a'),('other-expense','hotel-a','Food','Other',7,'Cash','APPROVED','actor-b'),('foreign-expense','hotel-b','Food','Foreign','NaN','Cash','APPROVED','actor-b')`);
});
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
const start = new Date("2020-01-01T00:00:00Z"), end = new Date("2100-01-01T00:00:00Z");
describe.skipIf(!enabled)("financial reads on native Prisma handwritten fixture", () => {
  it("calculates daily net payments, debt and credit in one statement and rejects corrupt tenant links or NaN", async () => {
    expect(await dashboard(db, 'hotel-a', start, end)).toMatchObject({ revenue: '40', debt: '60', credit: '0' });
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total='NaN' WHERE id='item'`);
    expect(await dashboard(db, 'hotel-a', start, end)).toBeNull();
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=100 WHERE id='item'`);
    await db.$executeRawUnsafe(`UPDATE "Payment" SET amount='NaN' WHERE id='payment'`);
    expect(await dashboard(db, 'hotel-a', start, end)).toBeNull();
    await db.$executeRawUnsafe(`UPDATE "Payment" SET amount=40,"paymentMethodId"='foreign-method' WHERE id='payment'`);
    expect(await dashboard(db, 'hotel-a', start, end)).toBeNull();
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "paymentMethodId"='cash' WHERE id='payment'`);
    expect(await dashboard(db, 'hotel-a', start, end)).toMatchObject({ debt: '60' });
  });
  it("checks restaurant totals and related tenant data, then recovers after repair", async () => {
    expect((await activity()).status).toBe(200);
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total='NaN' WHERE id='item'`);
    const invalid = await activity(); expect(invalid.status).toBe(503); expect(invalid.headers.get('cache-control')).toBe('no-store');
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=100 WHERE id='item'`);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "guestId"='foreign' WHERE id='folio'`);
    expect((await activity()).status).toBe(503);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "guestId"='guest' WHERE id='folio'`);
    const result = await activity(); expect(result.status).toBe(200); expect(await result.json()).toMatchObject({ todayTotal: 100, items: [{ total: 100, guestName: 'Guest' }] });
  });
  it("withholds corrupt expense lists without exposing another staff member's data", async () => {
    await db.$executeRawUnsafe(`UPDATE "Expense" SET amount='NaN' WHERE id='other-expense'`);
    expect((await expenses()).status).toBe(503);
    state.role = 'WAITER'; const own = await expenses(); expect(own.status).toBe(200); expect(await own.json()).toMatchObject([{ id: 'own', amount: 5 }]);
    await db.$executeRawUnsafe(`UPDATE "Expense" SET amount='NaN' WHERE id='own'`);
    expect((await expenses()).status).toBe(503);
    await db.$executeRawUnsafe(`UPDATE "Expense" SET amount=5 WHERE id='own'`); expect((await expenses()).status).toBe(200);
  });
  it("checks the exact bounded expense list, not an older hidden row", async () => {
    await db.$executeRawUnsafe(`UPDATE "Expense" SET amount='NaN',"createdAt"='2020-01-01' WHERE id='own'`);
    await db.$executeRawUnsafe(`INSERT INTO "Expense" (id,"hotelId",category,description,amount,"paymentMethod",status,"requestedById","createdAt") SELECT 'row-'||n,'hotel-a','Food','Bulk',1,'Cash','APPROVED','actor-a','2025-01-01'::timestamp FROM generate_series(1,200) AS n`);
    const result = await expenses(); expect(result.status).toBe(200); expect((await result.json())).toHaveLength(200);
    await db.$executeRawUnsafe(`UPDATE "Expense" SET "createdAt"='2099-01-01' WHERE id='own'`);
    expect((await expenses()).status).toBe(503);
  });
  it("checks restaurant daily totals even when the bad sale is outside the recent twelve", async () => {
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total='NaN',"createdAt"=date_trunc('day', now()) WHERE id='item'`);
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",type,description,total,"createdAt") SELECT 'sale-'||n,'folio','RESTAURANT','Meal',1,now() FROM generate_series(1,12) AS n`);
    expect((await activity()).status).toBe(503);
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=100 WHERE id='item'`);
    expect((await activity()).status).toBe(200);
  });
  it("keeps restaurant activity and integrity check in one snapshot", async () => {
    let seen!: () => void, release!: () => void; const reached = new Promise<void>(r => { seen = r; });
    gate = { seen, release: new Promise<void>(r => { release = r; }) };
    const request = activity(); await reached;
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total='NaN' WHERE id='item'`);
    release(); const response = await request; gate = null;
    expect(response.status).toBe(200); expect((await response.json()).items[0].total).toBe(100);
    expect((await activity()).status).toBe(503);
  }, 15000);
  it("uses the same snapshot for the expense precheck and selected rows", async () => {
    let seen!: () => void, release!: () => void; const reached = new Promise<void>(r => { seen = r; });
    gate = { seen, release: new Promise<void>(r => { release = r; }) };
    const request = expenses(); await reached;
    await db.$executeRawUnsafe(`UPDATE "Expense" SET amount='NaN' WHERE id='own'`);
    release(); const response = await request; gate = null;
    expect(response.status).toBe(200); expect((await response.json()).find((x: any) => x.id === 'own').amount).toBe(5);
    expect((await expenses()).status).toBe(503);
  }, 15000);
});
