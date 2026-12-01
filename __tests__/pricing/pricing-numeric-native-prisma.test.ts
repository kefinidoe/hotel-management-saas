import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Real Prisma and local disposable handwritten tables; no migrations.
const state = vi.hoisted(() => ({ db: null as any, mode: "modular" as "modular" | "custom" | "legacy", role: "MANAGER", afterGuard: null as null | (() => Promise<void>), afterPricingGuard: null as null | (() => Promise<void>), onLockSent: null as null | (() => void), afterLock: null as null | (() => Promise<void>) }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: "hotel-a", userId: "user-a", role: state.role, hotel: { currency: "KES", useCustomRateRules: state.mode === "custom", useModularPricing: state.mode === "modular" } }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { GUEST_STAYS: ["MANAGER", "RECEPTIONIST"], MANAGEMENT: ["MANAGER"] } }));
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `pricing_fixture_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let create: typeof import("@/app/api/reservations/route").POST;
let quote: typeof import("@/app/api/reservations/quote/route").POST;
let load: typeof import("@/lib/pricing/config").loadPricingConfig;
let pricingGet: typeof import("@/app/api/pricing/route").GET;
let ratesPost: typeof import("@/app/api/pricing/room-rates/route").POST;
let typesGet: typeof import("@/app/api/room-types/route").GET;
let typeGet: typeof import("@/app/api/room-types/[id]/route").GET;
let typePut: typeof import("@/app/api/room-types/[id]/route").PUT;
let entityPatch: typeof import("@/app/api/pricing/[entity]/route").PATCH;
let dynamicGet: typeof import("@/app/api/settings/pricing/rules/route").GET;
let dynamicPatch: typeof import("@/app/api/settings/pricing/rules/route").PATCH;
let mealGet: typeof import("@/app/api/settings/meals/route").GET;
let mealPut: typeof import("@/app/api/settings/meals/route").PUT;
let modePatch: typeof import("@/app/api/settings/hotel/route").PATCH;
beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try { const rows = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`; if (path.resolve(rows[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database"); await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "ReservationStatus" AS ENUM ('PENDING','CONFIRMED','CHECKED_IN','CHECKED_OUT','CANCELLED','NO_SHOW')`,
    `CREATE TYPE "BookingSource" AS ENUM ('WALK_IN','PHONE','WEBSITE','OTA','CORPORATE','OTHER')`,
    `CREATE TYPE "RoomStatus" AS ENUM ('AVAILABLE','OCCUPIED','RESERVED','DIRTY','CLEANING','MAINTENANCE','OUT_OF_ORDER')`,
    `CREATE TYPE "MealPlan" AS ENUM ('BED_ONLY','BED_AND_BREAKFAST','HALF_BOARD')`,
    `CREATE TYPE "MealPlanCode" AS ENUM ('ROOM_ONLY','BED_BREAKFAST','HALF_BOARD','FULL_BOARD','ALL_INCLUSIVE')`,
    `CREATE TYPE "PricingModel" AS ENUM ('ROOM_TYPE_OCCUPANCY','LEGACY_BASE_RATE','MODULAR_PRICING','CUSTOM_RATE_RULES')`,
    `CREATE TYPE "PaymentStatus" AS ENUM ('PENDING','COMPLETED','FAILED','REFUNDED')`,
    `CREATE TABLE "Hotel" (id text PRIMARY KEY,"useModularPricing" boolean NOT NULL,"useCustomRateRules" boolean NOT NULL,currency text NOT NULL,name text NOT NULL,"updatedAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "Guest" (id text PRIMARY KEY,"hotelId" text NOT NULL,"fullName" text NOT NULL,phone text,email text,"idNumber" text,nationality text,"vehicleRegistration" text,notes text,"isArchived" boolean NOT NULL DEFAULT false,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "RoomType" (id text PRIMARY KEY,"hotelId" text NOT NULL,name text NOT NULL,description text,"baseRate" numeric NOT NULL,capacity int NOT NULL,"maxAdults" int NOT NULL,"maxChildren" int NOT NULL,"extraAdultFee" numeric NOT NULL,"mealPlan" "MealPlan",amenities text[] NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "Room" (id text PRIMARY KEY,"hotelId" text NOT NULL,number text NOT NULL,"roomTypeId" text NOT NULL,status "RoomStatus" NOT NULL,"isActive" boolean NOT NULL,floor text,notes text,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "Reservation" (id text PRIMARY KEY,"hotelId" text NOT NULL,code text NOT NULL,"guestId" text NOT NULL,"checkInDate" timestamp NOT NULL,"checkOutDate" timestamp NOT NULL,status "ReservationStatus" NOT NULL,source "BookingSource" NOT NULL,adults int NOT NULL,children int NOT NULL,"paymentMode" text,discount numeric,notes text,"createdById" text NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"),UNIQUE("hotelId",code))`,
    `CREATE TABLE "ReservationPriceSnapshot" (id text PRIMARY KEY,"hotelId" text NOT NULL,"reservationId" text NOT NULL,version int NOT NULL,"pricingModel" text NOT NULL DEFAULT 'LEGACY_BASE_RATE',currency text NOT NULL DEFAULT 'KES',"occupancyName" text,"mealPlanName" text,"mealPlanBasis" text,"nightlyRate" numeric NOT NULL DEFAULT 0,nights int NOT NULL DEFAULT 1,adults int NOT NULL DEFAULT 1,children int NOT NULL DEFAULT 0,"extraBeds" int NOT NULL DEFAULT 0,"roomTotal" numeric NOT NULL DEFAULT 0,"mealsTotal" numeric NOT NULL DEFAULT 0,"extrasTotal" numeric NOT NULL DEFAULT 0,"adjustmentsTotal" numeric NOT NULL DEFAULT 0,"discountTotal" numeric NOT NULL DEFAULT 0,"taxTotal" numeric NOT NULL DEFAULT 0,"grandTotal" numeric NOT NULL DEFAULT 0,breakdown jsonb NOT NULL DEFAULT '{}',"createdById" text NOT NULL DEFAULT 'user-a',"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "ReservationPriceChange" (id text PRIMARY KEY,"hotelId" text NOT NULL,"reservationId" text NOT NULL,"previousTotal" numeric NOT NULL,"newTotal" numeric NOT NULL,"previousVersion" int,"newVersion" int,reason text,breakdown jsonb NOT NULL,"changedById" text NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "ReservationExtension" (id text PRIMARY KEY,"hotelId" text NOT NULL,"reservationId" text NOT NULL,"previousCheckOut" timestamp NOT NULL,"newCheckOut" timestamp NOT NULL,"additionalNights" int NOT NULL,"nightlyRate" numeric NOT NULL,"additionalCharge" numeric NOT NULL,currency text NOT NULL,rooms jsonb NOT NULL,"folioId" text NOT NULL,"folioItemIds" jsonb NOT NULL,"priceVersion" int,note text,"approvedById" text NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "User" (id text PRIMARY KEY,name text NOT NULL)`,
    `CREATE TABLE "HotelMembership" (id text PRIMARY KEY,"userId" text NOT NULL,"hotelId" text NOT NULL)`,
    `CREATE TABLE "PaymentMethod" (id text PRIMARY KEY,"hotelId" text NOT NULL)`,
    `CREATE TABLE "ReservationRoom" (id text PRIMARY KEY,"reservationId" text NOT NULL,"hotelId" text NOT NULL,"roomId" text NOT NULL,rate numeric NOT NULL)`,
    `CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text NOT NULL,"guestId" text NOT NULL,"reservationId" text,"isClosed" boolean NOT NULL DEFAULT false,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "FolioItem" (id text PRIMARY KEY,"folioId" text NOT NULL,total numeric NOT NULL,type text NOT NULL DEFAULT 'ROOM_CHARGE',description text NOT NULL DEFAULT 'charge',quantity int NOT NULL DEFAULT 1,"unitPrice" numeric NOT NULL DEFAULT 0,"taxRate" numeric NOT NULL DEFAULT 0,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "Payment" (id text PRIMARY KEY,"hotelId" text NOT NULL,"folioId" text NOT NULL,status "PaymentStatus" NOT NULL,amount numeric NOT NULL,"paymentMethodId" text NOT NULL DEFAULT 'cash',reference text,"normalizedReference" text,"reversalOfId" text,"reversalReason" text,"idempotencyKey" text,"requestFingerprint" text,"cashierId" text NOT NULL DEFAULT 'user-a',"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "InventoryRequest" (id text PRIMARY KEY,"hotelId" text NOT NULL,operation text NOT NULL,"requestKey" text NOT NULL,fingerprint text NOT NULL,response jsonb NOT NULL,"statusCode" integer NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(), UNIQUE("hotelId",operation,"requestKey"))`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY,"hotelId" text,"userId" text,action text NOT NULL,entity text NOT NULL,"entityId" text,metadata jsonb,"ipAddress" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "HotelMealPricing" (id text PRIMARY KEY,"hotelId" text,"mealPlan" "MealPlanCode", "adultSurcharge" numeric,"childSurcharge" numeric,"isActive" boolean, UNIQUE("hotelId","mealPlan"))`,
    `CREATE TABLE "MealPlanRate" (id text PRIMARY KEY,"hotelId" text,code text,name text,"pricePerNight" double precision,"perGuest" boolean,"isActive" boolean,"createdAt" timestamp DEFAULT now(),"updatedAt" timestamp DEFAULT now())`,
    `CREATE TABLE "OccupancyRateRule" (id text PRIMARY KEY,"hotelId" text,"occupancyType" text,label text,"includedAdults" int,"surchargeAmount" double precision,"extraAdultRate" double precision,"isActive" boolean,"createdAt" timestamp DEFAULT now(),"updatedAt" timestamp DEFAULT now())`,
    `CREATE TABLE "HotelPricingSettings" (id text PRIMARY KEY,"hotelId" text,"pricingModel" text,"useOccupancyRates" boolean,"useMealPlans" boolean,"useSeasonalPricing" boolean,"useWeekendPricing" boolean,"useChildPricing" boolean,"useExtraBeds" boolean,"useTaxes" boolean,"pricesIncludeTax" boolean,"createdAt" timestamp,"updatedAt" timestamp)`,
    `CREATE TABLE "OccupancyType" (id text PRIMARY KEY,"hotelId" text,name text,description text,"minAdults" int,"maxAdults" int,"maxChildren" int,"sortOrder" int,"isActive" boolean,"createdAt" timestamp,"updatedAt" timestamp)`,
    `CREATE TABLE "RoomTypeOccupancy" (id text PRIMARY KEY,"hotelId" text,"roomTypeId" text,"occupancyTypeId" text,"nightlyRate" numeric,"isActive" boolean,"createdAt" timestamp,"updatedAt" timestamp, UNIQUE("roomTypeId","occupancyTypeId"))`,
    `CREATE TABLE "MealPlanConfig" (id text PRIMARY KEY,"hotelId" text,name text,description text,"includedItems" text[],"pricingBasis" text,charge numeric,"effectiveFrom" timestamp,"effectiveTo" timestamp,"sortOrder" int,"isActive" boolean,"createdAt" timestamp,"updatedAt" timestamp)`,
    `CREATE TABLE "MealPlanRoomType" (id text PRIMARY KEY,"hotelId" text,"mealPlanId" text,"roomTypeId" text)`,
    `CREATE TABLE "RateAdjustment" (id text PRIMARY KEY,"hotelId" text,"roomTypeId" text,name text,kind text,"adjustmentType" text,amount numeric,"daysOfWeek" int[],"startDate" timestamp,"endDate" timestamp,priority int,"isActive" boolean,"createdAt" timestamp,"updatedAt" timestamp)`,
    `CREATE TABLE "ExtraBedRule" (id text PRIMARY KEY,"hotelId" text,"roomTypeId" text,name text,"nightlyRate" numeric,"childRate" numeric,"maxPerRoom" int,"isActive" boolean,"createdAt" timestamp,"updatedAt" timestamp, UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "ChildPricingRule" (id text PRIMARY KEY,"hotelId" text,name text,"minAge" int,"maxAge" int,"chargeType" text,amount numeric,"isActive" boolean,"createdAt" timestamp,"updatedAt" timestamp)`,
    `CREATE TABLE "TaxRule" (id text PRIMARY KEY,"hotelId" text,name text,basis text,amount numeric,"appliesTo" text,"chargeBasis" text,"isInclusive" boolean,"sortOrder" int,"isActive" boolean,"createdAt" timestamp,"updatedAt" timestamp)`,
  ]) await db.$executeRawUnsafe(sql);
  // Pause after a real guard query to force an external pricing write between
  // the guard and model read; other fixture operations remain native Prisma.
  state.db = new Proxy(db, { get(target, prop) {
    if (prop === "$transaction") return (fn: (tx: unknown) => unknown, options?: unknown) => target.$transaction((tx) => fn(new Proxy(tx, { get(inner, key) {
      if (key === "$queryRaw") return async (parts: TemplateStringsArray, ...values: unknown[]) => {
        const query = (inner.$queryRaw as any)(parts, ...values);
        if (state.onLockSent && parts.join("").includes('pg_advisory_xact_lock')) state.onLockSent();
        const result = await query;
        if (state.afterLock && parts.join("").includes('pg_advisory_xact_lock')) { const pause = state.afterLock; state.afterLock = null; await pause(); }
        if (state.afterPricingGuard && parts.join("").includes('"RoomTypeOccupancy"') && parts.join("").includes('AS invalid')) { const pause = state.afterPricingGuard; state.afterPricingGuard = null; await pause(); }
        if (state.afterGuard && parts.join("").includes('"HotelMealPricing"') && parts.join("").includes('AS invalid')) await state.afterGuard();
        return result;
      };
      const value = Reflect.get(inner, key); return typeof value === "function" ? value.bind(inner) : value;
    } })) as any, options as any);
    const value = Reflect.get(target, prop); return typeof value === "function" ? value.bind(target) : value;
  } });
  create = (await import("@/app/api/reservations/route")).POST;
  quote = (await import("@/app/api/reservations/quote/route")).POST;
  load = (await import("@/lib/pricing/config")).loadPricingConfig;
  pricingGet = (await import("@/app/api/pricing/route")).GET;
  ratesPost = (await import("@/app/api/pricing/room-rates/route")).POST;
  typesGet = (await import("@/app/api/room-types/route")).GET;
  const types = await import("@/app/api/room-types/[id]/route"); typeGet = types.GET; typePut = types.PUT;
  entityPatch = (await import("@/app/api/pricing/[entity]/route")).PATCH;
  const dynamic = await import("@/app/api/settings/pricing/rules/route"); dynamicGet = dynamic.GET; dynamicPatch = dynamic.PATCH;
  const meals = await import("@/app/api/settings/meals/route"); mealGet = meals.GET; mealPut = meals.PUT;
  modePatch = (await import("@/app/api/settings/hotel/route")).PATCH;
}, 30000);
beforeEach(async () => {
  if (!enabled) return;
  state.mode = "modular"; state.role = "MANAGER";
  await db.$executeRawUnsafe('TRUNCATE "ReservationPriceSnapshot", "ReservationRoom", "Reservation", "Guest", "Room", "RoomType", "Hotel", "HotelMealPricing", "MealPlanRate", "OccupancyRateRule", "HotelPricingSettings", "OccupancyType", "RoomTypeOccupancy", "MealPlanConfig", "MealPlanRoomType", "RateAdjustment", "ExtraBedRule", "ChildPricingRule", "TaxRule"');
  await db.$executeRawUnsafe(`INSERT INTO "Hotel" (id,"useModularPricing","useCustomRateRules",currency,name) VALUES ('hotel-a',true,false,'KES','A'),('hotel-b',false,false,'USD','B')`);
  await db.$executeRawUnsafe(`INSERT INTO "RoomType" (id,"hotelId",name,"baseRate",capacity,"maxAdults","maxChildren","extraAdultFee","mealPlan",amenities) VALUES ('type','hotel-a','Standard',100,2,2,2,10,'BED_ONLY','{}'),('foreign-type','hotel-b','Foreign','NaN',2,2,2,0,'BED_ONLY','{}')`);
  await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room','hotel-a','101','type','AVAILABLE',true)`);
  await db.$executeRawUnsafe(`INSERT INTO "HotelMealPricing" VALUES ('meal','hotel-a','BED_BREAKFAST',20,5,true)`);
  await db.$executeRawUnsafe(`INSERT INTO "MealPlanRate" (id,"hotelId",code,name,"pricePerNight","perGuest","isActive") VALUES ('meal-rule','hotel-a','MEAL','Meal',20,true,true)`);
  await db.$executeRawUnsafe(`INSERT INTO "OccupancyRateRule" (id,"hotelId","occupancyType",label,"includedAdults","surchargeAmount","extraAdultRate","isActive") VALUES ('occupancy','hotel-a','SINGLE','Single',1,5,10,true)`);
});
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
const base = { roomId: "room", guestName: "Guest", checkInDate: "2027-12-01T00:00:00.000Z", checkOutDate: "2027-12-03T00:00:00.000Z", adults: 1, children: 0 };
const request = (url: string, data: unknown) => new Request(`http://localhost${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
const noWrites = async () => expect(await db.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "Reservation") AS reservations,(SELECT count(*)::int FROM "ReservationPriceSnapshot") AS snapshots,(SELECT count(*)::int FROM "ReservationRoom") AS rooms,(SELECT count(*)::int FROM "Guest") AS guests`)).toEqual([{ reservations: 0, snapshots: 0, rooms: 0, guests: 0 }]);
describe.skipIf(!enabled)("pricing integrity with native Prisma and handwritten local PostgreSQL tables", () => {
  it("keeps the pricing administration snapshot open for slow database reads", async () => {
    state.afterPricingGuard = () => new Promise(resolve => setTimeout(resolve, 5500));
    try {
      const response = await pricingGet();
      expect(response.status).toBe(200);
      expect((await response.json()).currency).toBe("KES");
    } finally { state.afterPricingGuard = null; }
  }, 20000);
  it("keeps the standalone pricing configuration snapshot open for slow database reads", async () => {
    state.afterPricingGuard = () => new Promise(resolve => setTimeout(resolve, 5500));
    try { expect((await load("hotel-a", "KES")).roomTypes[0].baseRate).toBe(100); }
    finally { state.afterPricingGuard = null; }
  }, 20000);

  it.each([["RoomType", "baseRate", "type", "100"], ["RoomType", "extraAdultFee", "type", "10"], ["HotelMealPricing", "adultSurcharge", "meal", "20"], ["HotelMealPricing", "childSurcharge", "meal", "5"]])("blocks modular quote and booking for corrupt %s.%s then freezes a repaired price", async (table, column, id, repair) => {
    const payload = { ...base, mealPlanCode: "BED_BREAKFAST" };
    await db.$executeRawUnsafe(`UPDATE "${table}" SET "${column}"='NaN' WHERE id=$1`, id);
    expect((await quote(request('/api/reservations/quote', payload))).status).toBe(503);
    expect((await create(request('/api/reservations', payload))).status).toBe(503);
    await noWrites();
    await db.$executeRawUnsafe(`UPDATE "${table}" SET "${column}"=${repair} WHERE id=$1`, id);
    const priced = await quote(request('/api/reservations/quote', payload)); expect(priced.status).toBe(200);
    const pricedBody = await priced.json(); expect(pricedBody.totals.grandTotal).toBe(240);
    const booked = await create(request('/api/reservations', payload)); expect(booked.status).toBe(201); expect((await booked.json()).total).toBe(240);
    expect(await db.$queryRawUnsafe(`SELECT "grandTotal"::text AS total FROM "ReservationPriceSnapshot"`)).toEqual([{ total: '240' }]);
  });
  it.each([["RoomType", "baseRate", "type", "100"], ["MealPlanRate", "pricePerNight", "meal-rule", "20"], ["OccupancyRateRule", "surchargeAmount", "occupancy", "5"], ["OccupancyRateRule", "extraAdultRate", "occupancy", "10"]])("blocks custom quote and booking for corrupt %s.%s and permits recovery", async (table, column, id, repair) => {
    state.mode = 'custom'; await db.$executeRawUnsafe(`UPDATE "Hotel" SET "useModularPricing"=false,"useCustomRateRules"=true WHERE id='hotel-a'`);
    const payload = { ...base, mealPlanId: 'meal-rule', occupancyTypeId: 'occupancy', approvedRate: 125 };
    await db.$executeRawUnsafe(`UPDATE "${table}" SET "${column}"='NaN' WHERE id=$1`, id);
    expect((await quote(request('/api/reservations/quote', payload))).status).toBe(503);
    expect((await create(request('/api/reservations', payload))).status).toBe(503); await noWrites();
    await db.$executeRawUnsafe(`UPDATE "${table}" SET "${column}"=${repair} WHERE id=$1`, id);
    const priced = await quote(request('/api/reservations/quote', payload)); expect(priced.status).toBe(200); expect((await priced.json()).totals.grandTotal).toBe(250);
    const booked = await create(request('/api/reservations', payload)); expect(booked.status).toBe(201); expect((await booked.json()).total).toBe(250);
  });
  it("blocks legacy quote and booking on corrupt tariff and permits a fresh booking after repair", async () => {
    state.mode = 'legacy'; await db.$executeRawUnsafe(`UPDATE "Hotel" SET "useModularPricing"=false WHERE id='hotel-a'`);
    const payload = { ...base, tariffId: 'type', occupancy: 'SINGLE', mealPlan: 'BED_ONLY' };
    await db.$executeRawUnsafe(`UPDATE "RoomType" SET "baseRate"='NaN' WHERE id='type'`);
    await expect(load('hotel-a','KES')).rejects.toMatchObject({ code: 'PRICING_CONFIG_INVALID' });
    expect((await quote(request('/api/reservations/quote', payload))).status).toBe(503);
    expect((await create(request('/api/reservations', payload))).status).toBe(503); await noWrites();
    await db.$executeRawUnsafe(`UPDATE "RoomType" SET "baseRate"=100 WHERE id='type'`);
    expect((await load('hotel-a','KES')).roomTypes[0].baseRate).toBe(100);
    const quoted = await quote(request('/api/reservations/quote', payload)); expect(quoted.status).toBe(200); expect((await quoted.json()).totals.grandTotal).toBe(200);
    const booked = await create(request('/api/reservations', payload)); expect(booked.status).toBe(201); expect((await booked.json()).total).toBe(200);
  });
  it("does not book using the previous mode when a mode change commits while creation waits for the advisory lock", async () => {
    let held!: () => void, change!: () => void, sent!: () => void;
    const locked = new Promise<void>(resolve => { held=resolve; });
    const proceed = new Promise<void>(resolve => { change=resolve; });
    const lockSent = new Promise<void>(resolve => { sent=resolve; });
    const writer = db.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'hotel-hotel-a-reservation-create'}))::text`;
      held(); await proceed;
      await tx.hotel.update({where:{id:'hotel-a'},data:{useModularPricing:false},select:{id:true}});
    });
    await locked; state.onLockSent = sent;
    const booking = create(request('/api/reservations', {...base,mealPlanCode:'BED_BREAKFAST'}));
    await lockSent;
    await db.$queryRaw`SELECT pg_sleep(0.1)::text`;
    state.onLockSent = null; change(); await writer;
    const response = await booking;
    expect(response.status).toBe(409); await noWrites();
  });
  it("rejects a booking that waited while a participating meal-price writer committed", async () => {
    let held!: () => void, release!: () => void, sent!: () => void;
    const locked = new Promise<void>(resolve => { held=resolve; });
    const proceed = new Promise<void>(resolve => { release=resolve; });
    const lockSent = new Promise<void>(resolve => { sent=resolve; });
    state.afterLock = async () => { held(); await proceed; };
    const writer = mealPut(new Request('http://localhost/api/settings/meals',{method:'PUT',body:JSON.stringify({mealPlan:'BED_BREAKFAST',adultSurcharge:30,childSurcharge:5,isActive:true})}));
    await locked; state.onLockSent = sent;
    const booking = create(request('/api/reservations', {...base,mealPlanCode:'BED_BREAKFAST'}));
    await lockSent; await db.$queryRaw`SELECT pg_sleep(0.1)::text`;
    state.onLockSent = null; release(); expect((await writer).status).toBe(200);
    expect((await booking).status).toBe(409); await noWrites();
    const retried = await create(request('/api/reservations', {...base,mealPlanCode:'BED_BREAKFAST'}));
    expect(retried.status).toBe(201); expect((await retried.json()).total).toBe(260);
  });
  it("rejects a modular quote whose snapshot predates a participating price change", async () => {
    let held!: () => void, release!: () => void, sent!: () => void;
    const locked = new Promise<void>(resolve => { held=resolve; });
    const proceed = new Promise<void>(resolve => { release=resolve; });
    const lockSent = new Promise<void>(resolve => { sent=resolve; });
    state.afterLock = async () => { held(); await proceed; };
    const writer = mealPut(new Request('http://localhost/api/settings/meals',{method:'PUT',body:JSON.stringify({mealPlan:'BED_BREAKFAST',adultSurcharge:30,childSurcharge:5,isActive:true})}));
    await locked; state.onLockSent = sent;
    const pending = quote(request('/api/reservations/quote', {...base,mealPlanCode:'BED_BREAKFAST'}));
    await lockSent; await db.$queryRaw`SELECT pg_sleep(0.1)::text`;
    state.onLockSent = null; release(); expect((await writer).status).toBe(200);
    expect((await pending).status).toBe(409);
    const refreshed = await quote(request('/api/reservations/quote', {...base,mealPlanCode:'BED_BREAKFAST'}));
    expect(refreshed.status).toBe(200); expect((await refreshed.json()).totals.grandTotal).toBe(260);
  });
  it("keeps modular quote guard and model reads in one snapshot during an external corruption", async () => {
    let signal!: () => void, release!: () => void;
    const reached = new Promise<void>(resolve => { signal=resolve; });
    const proceed = new Promise<void>(resolve => { release=resolve; });
    state.afterGuard = async () => { signal(); await proceed; };
    const pending = quote(request('/api/reservations/quote', {...base,mealPlanCode:'BED_BREAKFAST'}));
    try {
      await reached;
      await db.$executeRawUnsafe(`UPDATE "HotelMealPricing" SET "adultSurcharge"='NaN' WHERE id='meal'`);
    } finally { state.afterGuard = null; release(); }
    const oldSnapshot = await pending; expect(oldSnapshot.status).toBe(200); expect((await oldSnapshot.json()).totals.grandTotal).toBe(240);
    expect((await quote(request('/api/reservations/quote', {...base,mealPlanCode:'BED_BREAKFAST'}))).status).toBe(503);
  });
  it("guards modular settings and restores quote/booking after an explicit meal repair", async () => {
    const get = () => mealGet(new Request('http://localhost/api/settings/meals'));
    await db.$executeRawUnsafe(`UPDATE "HotelMealPricing" SET "adultSurcharge"='NaN' WHERE id='meal'`);
    const unavailable = await get(); expect(unavailable.status).toBe(503); expect(unavailable.headers.get('cache-control')).toBe('no-store');
    const payload = { ...base, mealPlanCode:'BED_BREAKFAST' };
    expect((await quote(request('/api/reservations/quote',payload))).status).toBe(503);
    const put = new Request('http://localhost/api/settings/meals', { method:'PUT', body:JSON.stringify({ mealPlan:'BED_BREAKFAST',adultSurcharge:20,childSurcharge:5,isActive:true }) });
    expect((await mealPut(put)).status).toBe(200);
    expect((await get()).status).toBe(200); expect((await quote(request('/api/reservations/quote',payload))).status).toBe(200);
    expect((await create(request('/api/reservations',payload))).status).toBe(201);
  });
  it("guards dynamic rule reads and activation, permits repair, and then books with the repaired selection", async () => {
    const get = () => dynamicGet(new Request('http://localhost/api/settings/pricing/rules'));
    const patch = (data:unknown) => dynamicPatch(new Request('http://localhost/api/settings/pricing/rules',{ method:'PATCH',body:JSON.stringify(data) }));
    await db.$executeRawUnsafe(`UPDATE "MealPlanRate" SET "pricePerNight"='NaN' WHERE id='meal-rule'`);
    expect((await get()).status).toBe(503);
    const activation = await patch({ kind:'mode',enabled:true }); expect(activation.status).toBe(503);
    expect((await db.hotel.findUnique({where:{id:'hotel-a'},select:{useCustomRateRules:true}}))?.useCustomRateRules).toBe(false);
    const repair = { kind:'meal', id:'meal-rule',code:'MEAL',name:'Meal',pricePerNight:20,perGuest:true,isActive:true };
    expect((await patch(repair)).status).toBe(200);
    expect((await get()).status).toBe(200);
    expect((await patch({kind:'mode',enabled:true})).status).toBe(200); state.mode='custom';
    const payload = {...base,mealPlanId:'meal-rule',occupancyTypeId:'occupancy',approvedRate:125};
    const quoted = await quote(request('/api/reservations/quote',payload)); expect(quoted.status).toBe(200); expect((await quoted.json()).totals.grandTotal).toBe(250);
    expect((await create(request('/api/reservations',payload))).status).toBe(201);
  });
  it("limits rule corruption checks to rows visible to the requesting role and tenant", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "MealPlanRate" (id,"hotelId",code,name,"pricePerNight","perGuest","isActive") VALUES ('inactive','hotel-a','OLD','Old','NaN',true,false),('foreign','hotel-b','OTHER','Other','NaN',true,true)`);
    const get = () => dynamicGet(new Request('http://localhost/api/settings/pricing/rules'));
    expect((await get()).status).toBe(503); state.role='RECEPTIONIST';
    const response = await get(); expect(response.status).toBe(200); expect((await response.json()).mealPlanRates.map((r:{id:string}) => r.id)).toEqual(['meal-rule']);
    state.role='MANAGER'; const patch = new Request('http://localhost/api/settings/hotel', { method:'PATCH',body:JSON.stringify({useModularPricing:false}) });
    expect((await modePatch(patch)).status).toBe(200);
  });
  it("withholds corrupt management pricing and rolls back partial room type edits until explicit repair", async () => {
    const ctx = { params: Promise.resolve({ id: 'type' }) };
    const getRequest = new Request('http://localhost/api/room-types/type');
    expect((await pricingGet()).status).toBe(200);
    expect((await typesGet()).status).toBe(200); // foreign NaN is isolated
    await db.$executeRawUnsafe(`UPDATE "RoomType" SET "baseRate"='NaN', "extraAdultFee"='NaN' WHERE id='type'`);
    for (const response of [await pricingGet(), await typesGet(), await typeGet(getRequest,ctx)]) {
      expect(response.status).toBe(503); expect(response.headers.get('cache-control')).toBe('no-store');
    }
    const edit = (data: unknown) => typePut(new Request('http://localhost/api/room-types/type', { method:'PUT', body:JSON.stringify(data) }),ctx);
    expect((await edit({name:'Changed'})).status).toBe(503);
    expect(await db.$queryRawUnsafe(`SELECT name,"baseRate"::text AS rate FROM "RoomType" WHERE id='type'`)).toEqual([{ name:'Standard',rate:'NaN' }]);
    expect((await edit({baseRate:120})).status).toBe(503);
    expect(await db.$queryRawUnsafe(`SELECT "baseRate"::text AS rate FROM "RoomType" WHERE id='type'`)).toEqual([{ rate:'NaN' }]);
    const repaired = await edit({baseRate:120,extraAdultFee:15}); expect(repaired.status).toBe(200);
    expect((await typeGet(getRequest,ctx)).status).toBe(200);
    const refreshed = await pricingGet(); expect(refreshed.status).toBe(200); expect((await refreshed.json()).roomTypes[0].baseRate).toBe(120);
  });
  it("rolls back a partial rule change and audit until all corrupt fields are explicitly repaired", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "ExtraBedRule" VALUES ('bed','hotel-a',NULL,'Bed','NaN','NaN',1,true,now(),now())`);
    const before = await db.auditLog.count();
    const patch = (data: unknown) => entityPatch(new Request('http://localhost/api/pricing/extra-beds', { method:'PATCH', body:JSON.stringify({ id:'bed', ...data as object }) }), { params:Promise.resolve({ entity:'extra-beds' }) });
    expect((await patch({name:'Changed'})).status).toBe(503);
    expect((await patch({nightlyRate:30})).status).toBe(503);
    expect(await db.$queryRawUnsafe(`SELECT name,"nightlyRate"::text AS rate FROM "ExtraBedRule" WHERE id='bed'`)).toEqual([{ name:'Bed',rate:'NaN' }]);
    expect(await db.auditLog.count()).toBe(before);
    expect((await patch({nightlyRate:30,childRate:15})).status).toBe(200);
    expect(await db.auditLog.count()).toBe(before+1);
    const refreshed = await pricingGet(); expect(refreshed.status).toBe(200); expect((await refreshed.json()).extraBeds[0]).toMatchObject({nightlyRate:30,childRate:15});
  });
  it("does not copy a corrupt untouched occupancy price into a headline and permits explicit repair", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "OccupancyType" (id,"hotelId",name,"minAdults","maxAdults","maxChildren","sortOrder","isActive","createdAt","updatedAt") VALUES ('o1','hotel-a','Single',1,1,0,0,true,now(),now()),('o2','hotel-a','Double',1,2,0,1,true,now(),now())`);
    await db.$executeRawUnsafe(`INSERT INTO "RoomTypeOccupancy" VALUES ('r1','hotel-a','type','o1','NaN',true,now(),now()),('r2','hotel-a','type','o2',200,true,now(),now())`);
    const save = (rates: unknown[]) => ratesPost(request('/api/pricing/room-rates',{ roomTypeId:'type', rates }));
    expect((await pricingGet()).status).toBe(503);
    const blocked = await save([{ occupancyTypeId:'o2',nightlyRate:250 }]); expect(blocked.status).toBe(503);
    expect(await db.$queryRawUnsafe(`SELECT "baseRate"::text AS rate FROM "RoomType" WHERE id='type'`)).toEqual([{rate:'100'}]);
    expect(await db.$queryRawUnsafe(`SELECT "nightlyRate"::text AS rate FROM "RoomTypeOccupancy" WHERE id='r2'`)).toEqual([{rate:'200'}]);
    const repaired = await save([{ occupancyTypeId:'o1',nightlyRate:110 },{ occupancyTypeId:'o2',nightlyRate:250 }]); expect(repaired.status).toBe(200);
    expect(await db.$queryRawUnsafe(`SELECT "baseRate"::text AS rate FROM "RoomType" WHERE id='type'`)).toEqual([{rate:'110'}]);
    const refreshed = await pricingGet(); expect(refreshed.status).toBe(200); expect((await refreshed.json()).roomTypes[0].baseRate).toBe(110);
  });
  it("checks every configured pricing table before Prisma can coerce NaN and isolates foreign hotels", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "RoomTypeOccupancy" (id,"hotelId","nightlyRate") VALUES ('o','hotel-a',5)`);
    await db.$executeRawUnsafe(`INSERT INTO "MealPlanConfig" (id,"hotelId",charge) VALUES ('m','hotel-a',5)`);
    await db.$executeRawUnsafe(`INSERT INTO "RateAdjustment" (id,"hotelId",amount) VALUES ('a','hotel-a',5)`);
    await db.$executeRawUnsafe(`INSERT INTO "ExtraBedRule" (id,"hotelId","nightlyRate","childRate") VALUES ('b','hotel-a',5,5)`);
    await db.$executeRawUnsafe(`INSERT INTO "ChildPricingRule" (id,"hotelId",amount) VALUES ('c','hotel-a',5)`);
    await db.$executeRawUnsafe(`INSERT INTO "TaxRule" (id,"hotelId",amount) VALUES ('t','hotel-a',5)`);
    const { assertConfiguredPricingNumbers } = await import('@/lib/pricing/numeric-integrity');
    await db.$transaction(tx => assertConfiguredPricingNumbers(tx,'hotel-a'));
    for (const [table,column,id] of [['RoomType','baseRate','type'],['RoomTypeOccupancy','nightlyRate','o'],['MealPlanConfig','charge','m'],['RateAdjustment','amount','a'],['ExtraBedRule','nightlyRate','b'],['ExtraBedRule','childRate','b'],['ChildPricingRule','amount','c'],['TaxRule','amount','t']]) {
      await db.$executeRawUnsafe(`UPDATE "${table}" SET "${column}"='NaN' WHERE id=$1`, id);
      await expect(db.$transaction(tx => assertConfiguredPricingNumbers(tx,'hotel-a'))).rejects.toMatchObject({ code:'PRICING_CONFIG_INVALID' });
      await expect(load('hotel-a','KES')).rejects.toMatchObject({ code:'PRICING_CONFIG_INVALID' });
      await db.$executeRawUnsafe(`UPDATE "${table}" SET "${column}"=5 WHERE id=$1`, id);
    }
  });
});
