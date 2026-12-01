import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Both real handlers, native Prisma, disposable local handwritten tables. No migrations.
const state = vi.hoisted(() => ({ db: null as any, hotelId: "hotel-a", userId: "user-a", pricingOffline: false, useCustom: false }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.userId, role: "HOTEL_MANAGER", hotel: { currency: "KES", useCustomRateRules: state.useCustom, useModularPricing: false } }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { GUEST_STAYS: ["HOTEL_MANAGER"], FRONT_DESK: ["HOTEL_MANAGER"], MANAGEMENT: ["HOTEL_MANAGER"] } }));
// Exercise the actual room handler callback with a serializable fixture transaction;
// subscription/usage enforcement itself is mocked and tested separately.
vi.mock("@/lib/entitlements", () => ({ withUsageLimitLock: async (_hotelId: string, _limit: string, _increment: number, operation: (tx: any) => Promise<unknown>) => ({ allowed: true, value: await state.db.$transaction(operation, { isolationLevel: "Serializable" }) }) }));
vi.mock("@/lib/pricing/config", () => ({ loadPricingConfig: async () => { if (state.pricingOffline) throw new Error("fixture pricing offline"); return { currency: "KES", settings: { pricingModel: "LEGACY", useOccupancyRates: false } }; } }));
vi.mock("@/lib/page-auth", () => ({ requirePageRole: async () => ({ hotelId: state.hotelId, userId: "user-a", role: "MANAGER", hotel: { currency: "KES", timezone: "UTC" } }) }));
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `guest_fixture_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let delayNextBoardGuard = false;
let delayNextSearchRead = false;
let gate: { acquired: () => void; attempted: () => void; release: Promise<void>; calls: number } | null = null;
let readGate: { read: () => void; release: Promise<void> } | null = null;
let detailGate: { read: () => void; release: Promise<void> } | null = null;
let roomGuardGate: { read: () => void; release: Promise<void> } | null = null;
let roomTypeLockGate: { read: () => void; release: Promise<void> } | null = null;
let roomWriteGate: { read: () => void; release: Promise<void> } | null = null;
function instrument(client: PrismaClient): PrismaClient {
  return new Proxy(client, { get(target, prop) {
    if (prop !== "$transaction") { const value = Reflect.get(target, prop, target); return typeof value === "function" ? value.bind(target) : value; }
    return (fn: (tx: any) => Promise<unknown>, options: unknown) => target.$transaction(async tx => fn(new Proxy(tx, { get(t, key) {
      const value = Reflect.get(t, key, t);
      if (key === "guest") return new Proxy(value, { get(model, operation) {
        const method = Reflect.get(model, operation, model);
        if (operation === "findMany") return async (...args: unknown[]) => {
          const result = await method.apply(model, args);
          if (delayNextSearchRead) { delayNextSearchRead = false; await new Promise(resolve => setTimeout(resolve, 5500)); }
          return result;
        };
        return typeof method === "function" ? method.bind(model) : method;
      } });
      if (key === "reservation") return new Proxy(value, { get(model, operation) {
        const method = Reflect.get(model, operation, model);
        if (operation === "findUnique") return async (...args: unknown[]) => {
          const result = await method.apply(model, args);
          const current = detailGate;
          if (current) { current.read(); await current.release; }
          return result;
        };
        if (operation === "findMany") return async (...args: unknown[]) => {
          const result = await method.apply(model, args);
          const current = readGate;
          if (current) { current.read(); await current.release; }
          return result;
        };
        return typeof method === "function" ? method.bind(model) : method;
      } });
      if (key !== "$queryRaw") return typeof value === "function" ? value.bind(t) : value;
      return async (strings: TemplateStringsArray, ...args: unknown[]) => {
        const current = gate, order = strings.join("").includes("pg_advisory_xact_lock") && current ? ++current.calls : 0;
        if (order === 2 && current) current.attempted();
        const result = await (value as any).call(t, strings, ...args);
        if (delayNextBoardGuard && strings.join("").includes('WITH stays AS')) { delayNextBoardGuard = false; await new Promise(resolve => setTimeout(resolve, 5500)); }
        const writeGate = roomWriteGate;
        if (writeGate && strings.join("").includes('FROM "Room" WHERE id=') && strings.join("").includes('FOR UPDATE')) { writeGate.read(); await writeGate.release; }
        const typeGate = roomTypeLockGate;
        if (typeGate && strings.join("").includes('FROM "RoomType" WHERE id=') && strings.join("").includes('FOR SHARE')) { typeGate.read(); await typeGate.release; }
        const roomGate = roomGuardGate;
        if (roomGate && strings.join("").includes('LEFT JOIN "RoomType" t ON t.id=r."roomTypeId"')) { roomGate.read(); await roomGate.release; }
        if (order === 1 && current) { current.acquired(); await current.release; }
        return result;
      };
    } })), options as any);
  } }) as PrismaClient;
}
let roomList: typeof import("@/app/api/rooms/route").GET;
let roomCreate: typeof import("@/app/api/rooms/route").POST;
let roomDetail: typeof import("@/app/api/rooms/[id]/route").GET;
let roomUpdate: typeof import("@/app/api/rooms/[id]/route").PUT;
let create: typeof import("@/app/api/reservations/route").POST;
let listReservations: typeof import("@/app/api/reservations/route").GET;
let calendarPage: typeof import("@/app/dashboard/reservations/page").default;
let frontDeskPage: typeof import("@/app/dashboard/front-desk/page").default;
let roomsPage: typeof import("@/app/dashboard/rooms/page").default;
let updateReservation: typeof import("@/app/api/reservations/[id]/route").PUT;
let reservationDetail: typeof import("@/app/api/reservations/[id]/route").GET;
let quoteReservation: typeof import("@/app/api/reservations/quote/route").POST;
let search: typeof import("@/app/api/search/route").GET;
let archive: typeof import("@/app/api/guests/[id]/route").PATCH;
let listGuests: typeof import("@/app/api/guests/route").GET;
let guestDetail: typeof import("@/app/api/guests/[id]/route").GET;
const booking = () => new Request("http://localhost/api/reservations", { method: "POST", body: JSON.stringify({ guestName: "Guest", guestPhone: "07001", checkInDate: "2027-12-01", checkOutDate: "2027-12-03", roomId: "room", tariffId: "tariff", occupancy: "SINGLE", mealPlan: "BED_ONLY" }) });
const patch = (isArchived: boolean, id = "guest") => archive(new Request(`http://localhost/api/guests/${id}`, { method: "PATCH", body: JSON.stringify({ isArchived }) }), { params: Promise.resolve({ id }) });
beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try { const result = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`; if (path.resolve(result[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database"); await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "ReservationStatus" AS ENUM ('PENDING','CONFIRMED','CHECKED_IN','CHECKED_OUT','CANCELLED','NO_SHOW')`,
    `CREATE TYPE "BookingSource" AS ENUM ('WALK_IN','PHONE','WEBSITE','OTA','CORPORATE','OTHER')`,
    `CREATE TYPE "RoomStatus" AS ENUM ('AVAILABLE','OCCUPIED','RESERVED','DIRTY','CLEANING','MAINTENANCE','OUT_OF_ORDER')`,
    `CREATE TYPE "MealPlan" AS ENUM ('BED_ONLY','BED_AND_BREAKFAST','HALF_BOARD')`,
    `CREATE TYPE "PaymentStatus" AS ENUM ('PENDING','COMPLETED','FAILED','REFUNDED')`,
    `CREATE TABLE "Hotel" (id text PRIMARY KEY,"useModularPricing" boolean NOT NULL,"useCustomRateRules" boolean NOT NULL,currency text NOT NULL DEFAULT 'KES')`,
    `CREATE TABLE "Guest" (id text PRIMARY KEY,"hotelId" text NOT NULL,"fullName" text NOT NULL,phone text,email text,"idNumber" text,nationality text,"vehicleRegistration" text,notes text,"isArchived" boolean NOT NULL DEFAULT false,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "RoomType" (id text PRIMARY KEY,"hotelId" text NOT NULL,name text NOT NULL,description text,"baseRate" numeric NOT NULL,capacity int NOT NULL,"maxAdults" int NOT NULL,"maxChildren" int NOT NULL,"extraAdultFee" numeric NOT NULL,"mealPlan" "MealPlan",amenities text[] NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "Room" (id text PRIMARY KEY,"hotelId" text NOT NULL,number text NOT NULL,"roomTypeId" text NOT NULL,status "RoomStatus" NOT NULL DEFAULT 'AVAILABLE',"isActive" boolean NOT NULL DEFAULT true,floor text,notes text,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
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
  ]) await db.$executeRawUnsafe(sql);
  state.db = instrument(db);
  const roomCollection = await import("@/app/api/rooms/route");
  roomList = roomCollection.GET; roomCreate = roomCollection.POST;
  const roomItem = await import("@/app/api/rooms/[id]/route");
  roomDetail = roomItem.GET; roomUpdate = roomItem.PUT;
  const reservationRoute = await import("@/app/api/reservations/route");
  create = reservationRoute.POST; listReservations = reservationRoute.GET;
  calendarPage = (await import("@/app/dashboard/reservations/page")).default;
  frontDeskPage = (await import("@/app/dashboard/front-desk/page")).default;
  roomsPage = (await import("@/app/dashboard/rooms/page")).default;
  const detailRoute = await import("@/app/api/reservations/[id]/route");
  updateReservation = detailRoute.PUT; reservationDetail = detailRoute.GET;
  quoteReservation = (await import("@/app/api/reservations/quote/route")).POST;
  search = (await import("@/app/api/search/route")).GET;
  const guestRoute = await import("@/app/api/guests/[id]/route");
  archive = guestRoute.PATCH; guestDetail = guestRoute.GET;
  listGuests = (await import("@/app/api/guests/route")).GET;
}, 30000);
beforeEach(async () => {
  if (!enabled) return;
  state.hotelId = "hotel-a"; state.userId = "user-a"; state.pricingOffline = false; state.useCustom = false; gate = null; readGate = null; detailGate = null; roomGuardGate = null; roomTypeLockGate = null; roomWriteGate = null;
  await db.$executeRawUnsafe('TRUNCATE "ReservationExtension", "ReservationPriceChange", "User", "HotelMembership", "PaymentMethod", "ReservationPriceSnapshot", "InventoryRequest", "Hotel", "Guest", "RoomType", "Room", "Reservation", "ReservationRoom", "Folio", "FolioItem", "Payment", "AuditLog"');
  await db.$executeRawUnsafe(`INSERT INTO "Hotel" (id,"useModularPricing","useCustomRateRules") VALUES ('hotel-a',false,false)`);
  await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName",phone) VALUES ('guest','hotel-a','Guest','07001')`);
  await db.$executeRawUnsafe(`INSERT INTO "RoomType" (id,"hotelId",name,"baseRate",capacity,"maxAdults","maxChildren","extraAdultFee","mealPlan",amenities) VALUES ('tariff','hotel-a','Single',100,1,1,0,0,'BED_ONLY','{}')`);
  await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room','hotel-a','101','tariff','AVAILABLE',true)`);
});
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });

describe.skipIf(!enabled)("guest archive and reservation on native Prisma local fixture", () => {
  it("guards room list, detail, create, and edit rates with tenant scope and rolls back unsafe writes", async () => {
    const detail = (id = 'room') => roomDetail(new Request('http://localhost/api/rooms/' + id), { params: Promise.resolve({ id }) });
    const createRoom = () => roomCreate(new Request('http://localhost/api/rooms', { method: 'POST', body: JSON.stringify({ number:'102', roomTypeId:'tariff' }) }));
    const editRoom = () => roomUpdate(new Request('http://localhost/api/rooms/room', { method: 'PUT', body: JSON.stringify({ notes:'changed' }) }), { params: Promise.resolve({ id:'room' }) });
    expect((await roomList()).status).toBe(200); expect((await detail()).status).toBe(200);
    await db.$executeRawUnsafe(`UPDATE "RoomType" SET "baseRate"='NaN' WHERE id='tariff'`);
    for (const result of [await roomList(), await detail(), await createRoom(), await editRoom()]) {
      expect(result.status).toBe(503); expect(result.headers.get('cache-control')).toBe('no-store');
    }
    expect(await db.$queryRawUnsafe(`SELECT number,notes FROM "Room" WHERE id='room'`)).toEqual([{ number:'101', notes:null }]);
    expect(await db.$queryRawUnsafe(`SELECT id FROM "Room"`)).toHaveLength(1);
    await db.$executeRawUnsafe(`UPDATE "RoomType" SET "baseRate"=100 WHERE id='tariff'`);
    expect((await editRoom()).status).toBe(200); expect((await createRoom()).status).toBe(201);
    await db.$executeRawUnsafe(`INSERT INTO "RoomType" (id,"hotelId",name,"baseRate",capacity,"maxAdults","maxChildren","extraAdultFee",amenities) VALUES ('foreign','hotel-b','SECRET',99,1,1,0,0,'{}')`);
    await db.$executeRawUnsafe(`UPDATE "Room" SET "roomTypeId"='foreign' WHERE id='room'`);
    for (const result of [await roomList(), await detail(), await editRoom()]) {
      expect([400,503]).toContain(result.status); expect(JSON.stringify(await result.json())).not.toContain('SECRET');
    }
    expect((await detail('missing')).status).toBe(404);
    await db.$executeRawUnsafe(`UPDATE "Room" SET "roomTypeId"='tariff' WHERE id='room'`);
    expect((await detail()).status).toBe(200);
  });
  it("keeps the referenced price locked through a room edit and permits repair after commit", async () => {
    let signal!: () => void, release!: () => void;
    const seen = new Promise<void>(resolve => { signal = resolve; });
    roomTypeLockGate = { read: signal, release: new Promise<void>(resolve => { release = resolve; }) };
    const pending = roomUpdate(new Request('http://localhost/api/rooms/room', { method:'PUT', body: JSON.stringify({ notes:'locked edit' }) }), { params:Promise.resolve({ id:'room' }) });
    try {
      await seen;
      await expect(db.$transaction(async tx => { await tx.$queryRaw`SELECT id FROM "RoomType" WHERE id='tariff' FOR UPDATE NOWAIT`; })).rejects.toThrow();
    } finally { release(); roomTypeLockGate = null; }
    const result = await pending; expect(result.status).toBe(200); expect((await result.json()).roomType.baseRate).toBe(100);
    await db.$executeRawUnsafe(`UPDATE "RoomType" SET "baseRate"=120 WHERE id='tariff'`);
    const detail = await roomDetail(new Request('http://localhost/api/rooms/room'), { params:Promise.resolve({ id:'room' }) });
    expect((await detail.json()).roomType.baseRate).toBe(120);
  }, 20000);
  it("rejects a room edit if the rate changes after its serializable snapshot starts", async () => {
    let signal!: () => void, release!: () => void;
    const seen = new Promise<void>(resolve => { signal = resolve; });
    roomWriteGate = { read: signal, release: new Promise<void>(resolve => { release = resolve; }) };
    const edit = () => roomUpdate(new Request('http://localhost/api/rooms/room', { method:'PUT', body:JSON.stringify({ notes:'new note' }) }), { params:Promise.resolve({ id:'room' }) });
    const pending = edit();
    try { await seen; await db.$executeRawUnsafe(`UPDATE "RoomType" SET "baseRate"=120 WHERE id='tariff'`); }
    finally { release(); roomWriteGate = null; }
    expect((await pending).status).toBe(409);
    expect(await db.$queryRawUnsafe(`SELECT notes FROM "Room" WHERE id='room'`)).toEqual([{ notes:null }]);
    const retry = await edit(); expect(retry.status).toBe(200); expect((await retry.json()).roomType.baseRate).toBe(120);
  }, 20000);
  it("allows a targeted detail and room repair when unrelated types are corrupt", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "RoomType" (id,"hotelId",name,"baseRate",capacity,"maxAdults","maxChildren","extraAdultFee",amenities) VALUES ('broken','hotel-a','Broken','NaN',1,1,0,0,'{}')`);
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('inactive','hotel-a','102','broken','AVAILABLE',false)`);
    const detail = (id: string) => roomDetail(new Request('http://localhost/api/rooms/' + id), { params:Promise.resolve({ id }) });
    expect((await roomList()).status).toBe(200); expect((await detail('room')).status).toBe(200); expect((await detail('inactive')).status).toBe(503);
    const repair = await roomUpdate(new Request('http://localhost/api/rooms/inactive', { method:'PUT', body:JSON.stringify({ roomTypeId:'tariff', isActive:true }) }), { params:Promise.resolve({ id:'inactive' }) });
    expect(repair.status).toBe(200); expect((await detail('inactive')).status).toBe(200);
    await db.$executeRawUnsafe(`UPDATE "RoomType" SET "baseRate"=-1 WHERE id='tariff'`);
    expect((await roomList()).status).toBe(503); expect((await detail('room')).status).toBe(503);
  });
  it("room detail keeps the guarded rate in its repeatable snapshot during a concurrent corrupting write", async () => {
    let signal!: () => void, release!: () => void;
    const seen = new Promise<void>(resolve => { signal = resolve; });
    roomGuardGate = { read: signal, release: new Promise<void>(resolve => { release = resolve; }) };
    const detail = () => roomDetail(new Request('http://localhost/api/rooms/room'), { params: Promise.resolve({ id:'room' }) });
    const pending = detail();
    try { await seen; await db.$executeRawUnsafe(`UPDATE "RoomType" SET "baseRate"='NaN' WHERE id='tariff'`); }
    finally { release(); roomGuardGate = null; }
    const result = await pending; expect(result.status).toBe(200); expect((await result.json()).roomType.baseRate).toBe(100);
    expect((await detail()).status).toBe(503);
  }, 20000);
  it("withholds unsafe board balances and calendar room prices until corrupt data is repaired", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,"createdById") VALUES ('stay','hotel-a','STAY','guest','2027-12-01','2027-12-03','CHECKED_IN','WALK_IN',1,0,'user-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" VALUES ('rr','stay','hotel-a','room',100)`);
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId") VALUES ('folio','hotel-a','guest','stay')`);
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",total,"unitPrice","taxRate") VALUES ('item','folio',200,200,0)`);
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" VALUES ('cash','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId",status,amount,"paymentMethodId") VALUES ('payment','hotel-a','folio','COMPLETED',50,'cash')`);
    const board = async () => frontDeskPage();
    const original = await board() as any;
    expect(original.props.children.props.inHouse[0]).toMatchObject({ requiredAmount:200,paidAmount:50,balance:150 });
    for (const [table,column,id,restore] of [['ReservationRoom','rate','rr','100'],['FolioItem','total','item','200'],['FolioItem','unitPrice','item','200'],['FolioItem','taxRate','item','0'],['Payment','amount','payment','50'],['RoomType','baseRate','tariff','100'],['RoomType','extraAdultFee','tariff','0']]) {
      await db.$executeRawUnsafe(`UPDATE "${table}" SET "${column}"='NaN' WHERE id=$1`, id);
      expect((await board() as any).props.role).toBe('alert');
      if (table === 'ReservationRoom') {
        const response = await listReservations(new Request('http://localhost/api/reservations')); expect(response.status).toBe(503); expect(response.headers.get('cache-control')).toBe('no-store');
      }
      if (table === 'RoomType') { expect((await calendarPage() as any).props.role).toBe('alert'); expect((await roomsPage() as any).props.role).toBe('alert'); }
      await db.$executeRawUnsafe(`UPDATE "${table}" SET "${column}"=${restore} WHERE id=$1`, id);
    }
    await db.$executeRawUnsafe(`INSERT INTO "ReservationPriceSnapshot" (id,"hotelId","reservationId",version,"grandTotal") VALUES ('snapshot','hotel-a','stay',1,'NaN')`);
    expect((await board() as any).props.role).toBe('alert');
    await db.$executeRawUnsafe(`DELETE FROM "ReservationPriceSnapshot" WHERE id='snapshot'`);
    await db.$executeRawUnsafe(`UPDATE "Room" SET "roomTypeId"='foreign-type' WHERE id='room'`);
    expect((await board() as any).props.role).toBe('alert');
    expect((await calendarPage() as any).props.role).toBe('alert');
    expect((await roomsPage() as any).props.role).toBe('alert');
    await db.$executeRawUnsafe(`UPDATE "Room" SET "roomTypeId"='tariff' WHERE id='room'`);
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "hotelId"='hotel-b' WHERE id='payment'`);
    expect((await board() as any).props.role).toBe('alert');
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "hotelId"='hotel-a' WHERE id='payment'`);
    expect((await board() as any).props.children.props.inHouse[0].balance).toBe(150);
    expect((await listReservations(new Request('http://localhost/api/reservations'))).status).toBe(200);
  });
  it("does not require a reconstructed whole-night estimate for a posted folio or frozen price", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName") VALUES ('second-guest','hotel-a','Second guest')`);
    await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,"createdById") VALUES ('stay','hotel-a','STAY','guest','2027-12-01 00:00','2027-12-02 12:00','CHECKED_IN','WALK_IN',1,0,'user-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" VALUES ('rr','stay','hotel-a','room',100)`);
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId") VALUES ('folio','hotel-a','second-guest','stay')`);
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",total,"unitPrice","taxRate") VALUES ('item','folio',200,200,0)`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationPriceSnapshot" (id,"hotelId","reservationId",version,"grandTotal",breakdown) VALUES ('snapshot','hotel-a','stay',1,300,'{"lines":[{"label":false}]}')`);
    expect((await frontDeskPage() as any).props.children.props.inHouse[0].requiredAmount).toBe(200);
    await db.$executeRawUnsafe(`DELETE FROM "FolioItem"`);
    await db.$executeRawUnsafe(`DELETE FROM "Folio"`);
    expect((await frontDeskPage() as any).props.role).toBe('alert');
    await db.$executeRawUnsafe(`UPDATE "ReservationPriceSnapshot" SET breakdown='{"lines":[{"label":"Room","amount":300}]}'::jsonb WHERE id='snapshot'`);
    expect((await frontDeskPage() as any).props.children.props.inHouse[0].requiredAmount).toBe(300);
    await db.$executeRawUnsafe(`DELETE FROM "ReservationPriceSnapshot"`);
    expect((await frontDeskPage() as any).props.role).toBe('alert');
  });
  it.each(['board', 'calendar'] as const)("%s keeps its raw rate check and read in one snapshot during corruption", async (target) => {
    await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,"createdById") VALUES ('stay','hotel-a','STAY','guest','2027-12-01','2027-12-03','CHECKED_IN','WALK_IN',1,0,'user-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" VALUES ('rr','stay','hotel-a','room',100)`);
    let seen!: () => void, release!: () => void;
    const reached = new Promise<void>(resolve => { seen = resolve; });
    readGate = { read: seen, release: new Promise<void>(resolve => { release = resolve; }) };
    const pending = target === 'board' ? frontDeskPage() : listReservations(new Request('http://localhost/api/reservations'));
    try {
      await reached;
      await db.$executeRawUnsafe(`UPDATE "ReservationRoom" SET rate='NaN' WHERE id='rr'`);
    } finally { release(); readGate = null; }
    const result = await pending as any;
    if (target === 'board') {
      expect(result.props.children.props.inHouse[0].nightlyRateTotal).toBe(100);
      expect((await frontDeskPage() as any).props.role).toBe('alert');
    } else {
      expect(result.status).toBe(200); expect((await result.json())[0].rooms[0].rate).toBe(100);
      expect((await listReservations(new Request('http://localhost/api/reservations'))).status).toBe(503);
    }
  }, 20000);
  it("keeps the front desk snapshot open across a slow database read", async () => {
    delayNextBoardGuard = true;
    const page = await frontDeskPage() as any;
    expect(delayNextBoardGuard).toBe(false);
    expect(page.props.children.props.inHouse).toBeDefined();
  }, 15000);
  it("keeps search open across a slow database read", async () => {
    delayNextSearchRead = true;
    const response = await search(new Request("http://localhost/api/search?q=guest"));
    expect(delayNextSearchRead).toBe(false);
    expect(response.status).toBe(200);
    expect((await response.json()).guests).toBeInstanceOf(Array);
  }, 15000);
  it("searches a tenant snapshot and suppresses corrupt guest links without disclosing foreign names", async () => {
    const created = await (await create(booking())).json();
    await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName",phone) VALUES ('foreign','hotel-b','SECRET Foreign','999')`);
    await db.$executeRawUnsafe(`UPDATE "Reservation" SET "guestId"='foreign',code='SECRET-CODE' WHERE id=$1`, created.id);
    const result = await search(new Request("http://localhost/api/search?q=SECRET"));
    expect(result.status).toBe(200); expect(result.headers.get("cache-control")).toBe("no-store");
    const body = await result.json(); expect(JSON.stringify(body)).not.toContain("SECRET Foreign"); expect(body.reservations).toHaveLength(0); expect(body.guests).toHaveLength(0); expect(body.incomplete).toBe(true);
    expect((await search(new Request("http://localhost/api/search?q=guest", { headers: { "x-expected-hotel-id": "hotel-b" } }))).status).toBe(409);
    expect((await search(new Request("http://localhost/api/search?q=guest", { headers: { "x-expected-actor-id": "other" } }))).status).toBe(409);
    expect((await search(new Request(`http://localhost/api/search?q=${"x".repeat(101)}`))).status).toBe(400);
  });
  it("search returns a consistent snapshot after a concurrent guest rename", async () => {
    await create(booking());
    let read!: () => void, release!: () => void; const seen = new Promise<void>(r => { read = r; });
    readGate = { read, release: new Promise<void>(r => { release = r; }) };
    const pending = search(new Request("http://localhost/api/search?q=Guest")); await seen;
    await db.$executeRaw`UPDATE "Guest" SET "fullName"='Changed Name' WHERE id='guest'`;
    release(); const result = await pending; readGate = null; expect(result.status).toBe(200);
    expect((await result.json()).reservations[0].guest.fullName).toBe("Guest");
  }, 20000);
  async function keyedBooking(key: string, overrides: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
    const body = await booking().json();
    return create(new Request("http://localhost/api/reservations", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key, ...headers }, body: JSON.stringify({ ...body, ...overrides }) }));
  }
  it("rejects stale first-party calendar, quote and mutation context before reading or writing", async () => {
    const headers = { "x-expected-hotel-id": "hotel-b", "content-type": "application/json" };
    expect((await listReservations(new Request("http://localhost/api/reservations", { headers }))).status).toBe(409);
    expect((await quoteReservation(new Request("http://localhost/api/reservations/quote", { method: "POST", headers, body: "{}" }))).status).toBe(409);
    expect((await updateReservation(new Request("http://localhost/api/reservations/any", { method: "PUT", headers, body: "{}" }), { params: Promise.resolve({ id: "any" }) })).status).toBe(409);
    expect(await db.$queryRawUnsafe('SELECT id FROM "Reservation"')).toEqual([]);
  });
  it("recovers one actor-bound reservation and rejects payload, actor and context changes", async () => {
    expect((await keyedBooking("context-key", {}, { "x-expected-actor-id": "other" })).status).toBe(409);
    const first = await keyedBooking("create-key"); expect(first.status).toBe(201); const original = await first.json();
    expect(await (await keyedBooking("create-key")).json()).toEqual(original);
    expect((await keyedBooking("create-key", { guestName: "Different" })).status).toBe(409);
    state.userId = "other"; expect((await keyedBooking("create-key")).status).toBe(409);
    expect(await db.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "Reservation") reservations, (SELECT count(*)::int FROM "InventoryRequest") requests`)).toEqual([{ reservations: 1, requests: 1 }]);
  });
  it("replays a committed reservation without requiring current pricing, and fails closed on a corrupt stored result", async () => {
    const original = await (await keyedBooking("stable-replay")).json();
    state.pricingOffline = true;
    expect(await (await keyedBooking("stable-replay")).json()).toEqual(original);
    state.pricingOffline = false; state.useCustom = true;
    expect(await (await keyedBooking("stable-replay")).json()).toEqual(original);
    state.useCustom = false;
    await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET response='{"id":"invalid"}'::jsonb WHERE "requestKey"='stable-replay'`);
    const corrupt = await keyedBooking("stable-replay"); expect(corrupt.status).toBe(409);
    expect((await corrupt.json()).error).toMatch(/cannot be verified/);
    expect(await db.$queryRawUnsafe('SELECT id FROM "Reservation"')).toHaveLength(1);
  });
  it("serializes concurrent same-key reservations and allows a safe retry", async () => {
    const [a, b] = await race(() => keyedBooking("same-reservation"), () => keyedBooking("same-reservation"));
    expect([a.status, b.status].filter(status => status === 201).length).toBeGreaterThanOrEqual(1);
    expect([201, 409]).toContain(a.status); expect([201, 409]).toContain(b.status);
    expect((await keyedBooking("same-reservation")).status).toBe(201);
    expect(await db.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "Reservation") reservations, (SELECT count(*)::int FROM "InventoryRequest") requests`)).toEqual([{ reservations: 1, requests: 1 }]);
  });
  it.each(["move", "cancel"] as const)("rejects stale reviewed changes when %s gets the hotel lock first", async first => {
    const created = await (await create(booking())).json();
    const list = await (await listReservations(new Request("http://localhost/api/reservations"))).json();
    const reviewed = list[0];
    const expected = { status: reviewed.status, checkInDate: reviewed.checkInDate, checkOutDate: reviewed.checkOutDate, roomIds: reviewed.rooms.map((room: { roomId: string }) => room.roomId) };
    const send = (body: object) => updateReservation(new Request(`http://localhost/api/reservations/${created.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, expected }) }), { params: Promise.resolve({ id: created.id }) });
    const move = () => send({ checkInDate: "2027-12-03T00:00:00.000Z", checkOutDate: "2027-12-05T00:00:00.000Z", roomId: "room" });
    const cancel = () => send({ status: "CANCELLED" });
    const [winner, loser] = await race(first === "move" ? move : cancel, first === "move" ? cancel : move);
    expect(winner.status).toBe(200); expect(loser.status).toBe(409);
    expect((await (first === "move" ? cancel() : move())).status).toBe(409);
    const rows = await db.$queryRawUnsafe<Array<{ status: string; checkInDate: Date }>>('SELECT status::text, "checkInDate" FROM "Reservation"');
    expect(rows[0].status).toBe(first === "move" ? "CONFIRMED" : "CANCELLED");
    expect(rows[0].checkInDate.toISOString().slice(0, 10)).toBe(first === "move" ? "2027-12-03" : "2027-12-01");
  }, 20000);
  async function detail(id: string, headers: Record<string, string> = {}) {
    return reservationDetail(new Request(`http://localhost/api/reservations/${id}`, { headers }), { params: Promise.resolve({ id }) });
  }
  async function seedDetail() {
    const created = await (await create(booking())).json();
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId") VALUES ('detail-folio','hotel-a','guest',$1)`, created.id);
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",total) VALUES ('detail-item','detail-folio',100)`);
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" VALUES ('cash','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId",status,amount) VALUES ('payment','hotel-a','detail-folio','COMPLETED',40)`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationPriceSnapshot" (id,"hotelId","reservationId",version) VALUES ('snapshot','hotel-a',$1,1)`, created.id);
    await db.$executeRawUnsafe(`INSERT INTO "User" VALUES ('user-a','Local User'),('user-b','SECRET USER')`);
    await db.$executeRawUnsafe(`INSERT INTO "HotelMembership" VALUES ('membership','user-a','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationExtension" (id,"hotelId","reservationId","previousCheckOut","newCheckOut","additionalNights","nightlyRate","additionalCharge",currency,rooms,"folioId","folioItemIds","approvedById") VALUES ('extension','hotel-a',$1,'2027-12-03','2027-12-04',1,100,100,'KES','[]','detail-folio','[]','user-a')`, created.id);
    return created.id as string;
  }
  it("returns tenant-scoped reservation detail and extension history in one snapshot", async () => {
    const id = await seedDetail();
    const response = await detail(id); expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
    const value = await response.json();
    expect(value.guest.fullName).toBe("Guest"); expect(value.rooms[0].room.number).toBe("101");
    expect(value.folios[0].items).toHaveLength(1); expect(value.folios[0].payments).toHaveLength(1);
    expect(value.priceSnapshots[0].version).toBe(1); expect(value.stayExtensions[0].approvedBy.name).toBe("Local User");
    await db.$executeRawUnsafe(`UPDATE "ReservationExtension" SET "approvedById"='user-b'`);
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "cashierId"='user-b'`);
    await db.$executeRawUnsafe(`UPDATE "ReservationPriceSnapshot" SET "createdById"='user-b'`);
    const masked = await (await detail(id)).json(); expect(masked.stayExtensions[0].approvedBy).toBeNull(); expect(masked.stayExtensions[0].approvedById).toBeNull(); expect(masked.folios[0].payments[0].cashierId).toBeNull(); expect(masked.priceSnapshots[0].createdById).toBeNull(); expect(JSON.stringify(masked)).not.toContain("SECRET USER");
    state.hotelId = "hotel-b"; expect((await detail(id)).status).toBe(404); state.hotelId = "hotel-a";
    expect((await detail(id, { "x-expected-actor-id": "other" })).status).toBe(409);
  });
  it.each(["guest", "room", "child", "folio", "payment", "method", "reversal", "snapshot", "extension"])("fails closed on malformed %s detail links without exposing foreign data", async problem => {
    const id = await seedDetail();
    if (problem === "guest") await db.$executeRawUnsafe(`UPDATE "Guest" SET "hotelId"='hotel-b',"fullName"='SECRET GUEST' WHERE id='guest'`);
    if (problem === "room") await db.$executeRawUnsafe(`UPDATE "Room" SET "hotelId"='hotel-b',number='SECRET ROOM' WHERE id='room'`);
    if (problem === "child") await db.$executeRawUnsafe(`UPDATE "ReservationRoom" SET "hotelId"='hotel-b' WHERE "reservationId"=$1`, id);
    if (problem === "folio") await db.$executeRawUnsafe(`UPDATE "Folio" SET "hotelId"='hotel-b' WHERE id='detail-folio'`);
    if (problem === "payment") await db.$executeRawUnsafe(`UPDATE "Payment" SET "hotelId"='hotel-b',reference='SECRET PAYMENT'`);
    if (problem === "method") await db.$executeRawUnsafe(`UPDATE "PaymentMethod" SET "hotelId"='hotel-b'`);
    if (problem === "reversal") await db.$executeRawUnsafe(`UPDATE "Payment" SET "reversalOfId"='foreign-payment'`);
    if (problem === "snapshot") await db.$executeRawUnsafe(`UPDATE "ReservationPriceSnapshot" SET "hotelId"='hotel-b'`);
    if (problem === "extension") await db.$executeRawUnsafe(`UPDATE "ReservationExtension" SET "hotelId"='hotel-b'`);
    const response = await detail(id); expect(response.status).toBe(409); expect(JSON.stringify(await response.json())).not.toContain("SECRET");
  });
  it("withholds non-finite financial detail rather than returning coerced zeros and recovers after repair", async () => {
    const id = await seedDetail();
    await db.$executeRawUnsafe(`INSERT INTO "ReservationPriceChange" (id,"hotelId","reservationId","previousTotal","newTotal",breakdown,"changedById") VALUES ('change','hotel-a',$1,100,110,'{}','user-a')`, id);
    const fields = [
      ['Reservation',id,'discount',0], ['ReservationRoom',null,'rate',100],
      ['FolioItem','detail-item','total',100], ['FolioItem','detail-item','unitPrice',0], ['FolioItem','detail-item','taxRate',0],
      ['Payment','payment','amount',40],
      ['ReservationPriceSnapshot',null,'nightlyRate',0], ['ReservationPriceSnapshot',null,'roomTotal',0],
      ['ReservationPriceSnapshot',null,'mealsTotal',0], ['ReservationPriceSnapshot',null,'extrasTotal',0],
      ['ReservationPriceSnapshot',null,'adjustmentsTotal',0], ['ReservationPriceSnapshot',null,'discountTotal',0],
      ['ReservationPriceSnapshot',null,'taxTotal',0], ['ReservationPriceSnapshot',null,'grandTotal',0],
      ['ReservationPriceChange','change','previousTotal',100], ['ReservationPriceChange','change','newTotal',110],
      ['ReservationExtension','extension','nightlyRate',100], ['ReservationExtension','extension','additionalCharge',100],
    ] as const;
    for (const [table, rowId, column] of fields) {
      const where = rowId ? `id='${rowId}'` : `"reservationId"='${id}'`;
      const old = await db.$queryRawUnsafe<Array<{ value: string | null }>>(`SELECT "${column}"::text AS value FROM "${table}" WHERE ${where} LIMIT 1`);
      expect(old.length, `${table}.${column}`).toBe(1);
      await db.$executeRawUnsafe(`UPDATE "${table}" SET "${column}"='NaN' WHERE ${where}`);
      const response = await detail(id); expect(response.status, `${table}.${column}`).toBe(503); expect(response.headers.get('cache-control')).toBe('no-store');
      await db.$executeRawUnsafe(`UPDATE "${table}" SET "${column}"=$1::numeric WHERE ${where}`, old[0].value);
    }
    expect((await detail(id)).status).toBe(200);
  });
  it("keeps the reservation detail snapshot open through a slow database round trip", async () => {
    const id = await seedDetail();
    let reached!: () => void;
    const read = new Promise<void>(resolve => { reached = resolve; });
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    detailGate = { read: reached, release: wait };
    const pending = detail(id);
    try {
      await read;
      await new Promise(resolve => setTimeout(resolve, 5500));
    } finally { detailGate = null; release(); }
    const response = await pending;
    expect(response.status).toBe(200);
    expect((await response.json()).guest.fullName).toBe("Guest");
  }, 15000);
  it("detail retains one snapshot when room data changes mid-read", async () => {
    const id = await seedDetail();
    let release!: () => void, reached!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const read = new Promise<void>(resolve => { reached = resolve; });
    detailGate = { read: reached, release: wait };
    const pending = detail(id); await read;
    await db.$executeRawUnsafe(`UPDATE "Room" SET number='NEW' WHERE id='room'`);
    detailGate = null; release();
    const response = await pending; expect(response.status).toBe(200); expect((await response.json()).rooms[0].room.number).toBe("101");
    expect((await (await detail(id)).json()).rooms[0].room.number).toBe("NEW");
  });
  it.each(["foreign-child", "foreign-room", "missing-room"])("fails closed on %s assignment before cancellation or move", async problem => {
    const created = await (await create(booking())).json();
    if (problem === "foreign-child") await db.$executeRawUnsafe(`UPDATE "ReservationRoom" SET "hotelId" = 'hotel-b' WHERE "reservationId" = $1`, created.id);
    else {
      if (problem === "foreign-room") await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('foreign-room','hotel-b','SECRET','tariff','AVAILABLE',true)`);
      await db.$executeRawUnsafe(`UPDATE "ReservationRoom" SET "roomId" = $1 WHERE "reservationId" = $2`, problem === "foreign-room" ? "foreign-room" : "missing-room", created.id);
    }
    for (const body of [{ status: "CANCELLED" }, { checkInDate: "2027-12-03", checkOutDate: "2027-12-05", roomId: "room" }]) {
      const res = await updateReservation(new Request(`http://localhost/api/reservations/${created.id}`, { method: "PUT", body: JSON.stringify(body) }), { params: Promise.resolve({ id: created.id }) });
      expect(res.status).toBe(409); expect(JSON.stringify(await res.json())).not.toContain("SECRET");
    }
    expect((await db.reservation.findFirstOrThrow({ where: { id: created.id } })).status).toBe("CONFIRMED");
  });
  it.each(["orphan", "foreign-parent", "foreign-child"])("fails closed on %s competing room link instead of treating inventory as free", async problem => {
    const created = await (await create(booking())).json();
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('target','hotel-a','102','tariff','AVAILABLE',true)`);
    if (problem !== "orphan") {
      await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,"createdById") VALUES ('other',$1,'SECRET-CODE','guest','2027-12-03','2027-12-05','CONFIRMED','WALK_IN',1,0,'user-a')`, problem === "foreign-parent" ? "hotel-b" : "hotel-a");
    }
    await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" VALUES ('bad','other',$1,'target',100)`, problem === "foreign-child" ? "hotel-b" : "hotel-a");
    const res = await updateReservation(new Request(`http://localhost/api/reservations/${created.id}`, { method: "PUT", body: JSON.stringify({ checkInDate: "2027-12-03", checkOutDate: "2027-12-05", roomId: "target" }) }), { params: Promise.resolve({ id: created.id }) });
    expect(res.status).toBe(409); expect(JSON.stringify(await res.json())).not.toContain("SECRET-CODE");
    expect((await db.reservationRoom.findFirstOrThrow({ where: { reservationId: created.id } })).roomId).toBe("room");
  });
  it("serializes competing moves into the same room and preserves adjacency", async () => {
    const created = await (await create(booking())).json();
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('second','hotel-a','102','tariff','AVAILABLE',true), ('target','hotel-a','103','tariff','AVAILABLE',true)`);
    await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,"createdById") VALUES ('other','hotel-a','R2','guest','2027-12-01','2027-12-03','CONFIRMED','WALK_IN',1,0,'user-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" VALUES ('other-link','other','hotel-a','second',100)`);
    const move = (id: string, start = "2027-12-03", end = "2027-12-05") => updateReservation(new Request(`http://localhost/api/reservations/${id}`, { method: "PUT", body: JSON.stringify({ checkInDate: start, checkOutDate: end, roomId: "target" }) }), { params: Promise.resolve({ id }) });
    const [winner, loser] = await race(() => move(created.id), () => move("other"));
    expect(winner.status).toBe(200); expect(loser.status).toBe(409);
    expect((await move("other")).status).toBe(409);
    expect((await move("other", "2027-12-05", "2027-12-07")).status).toBe(200);
    expect(await db.reservationRoom.count({ where: { roomId: "target" } })).toBe(2);
  }, 20000);
  it("atomically replays keyed calendar cancellation and rejects conflicting actor or payload", async () => {
    const created = await (await create(booking())).json();
    const reviewed = (await (await listReservations(new Request("http://localhost/api/reservations"))).json())[0];
    const expected = { status: reviewed.status, checkInDate: reviewed.checkInDate, checkOutDate: reviewed.checkOutDate, roomIds: reviewed.rooms.map((r: { roomId: string }) => r.roomId) };
    const send = (status = "CANCELLED") => updateReservation(new Request(`http://localhost/api/reservations/${created.id}`, { method: "PUT", headers: { "idempotency-key": "calendar-key" }, body: JSON.stringify({ status, expected }) }), { params: Promise.resolve({ id: created.id }) });
    const [one, two] = await race(() => send(), () => send());
    expect([one.status, two.status]).toEqual([200, 200]);
    expect(await one.json()).toEqual(await two.json());
    expect((await send()).status).toBe(200);
    expect((await send("NO_SHOW")).status).toBe(409);
    state.userId = "user-b"; expect((await send()).status).toBe(409); state.userId = "user-a";
    expect(await db.inventoryRequest.count({ where: { operation: "RESERVATION_UPDATE" } })).toBe(1);
    await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET response = '{}'::jsonb WHERE operation = 'RESERVATION_UPDATE'`);
    expect((await send()).status).toBe(503);
  }, 20000);
  it("replays a committed keyed calendar move despite its now-stale reviewed state", async () => {
    const created = await (await create(booking())).json();
    const reviewed = (await (await listReservations(new Request("http://localhost/api/reservations"))).json())[0];
    const expected = { status: reviewed.status, checkInDate: reviewed.checkInDate, checkOutDate: reviewed.checkOutDate, roomIds: reviewed.rooms.map((r: { roomId: string }) => r.roomId) };
    const body = { checkInDate: "2027-12-03T00:00:00.000Z", checkOutDate: "2027-12-05T00:00:00.000Z", roomId: "room", expected };
    const send = () => updateReservation(new Request(`http://localhost/api/reservations/${created.id}`, { method: "PUT", headers: { "idempotency-key": "move-key" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: created.id }) });
    const first = await send(), retry = await send();
    expect(first.status).toBe(200); expect(retry.status).toBe(200); expect(await retry.json()).toEqual(await first.json());
    expect(await db.inventoryRequest.count({ where: { operation: "RESERVATION_UPDATE" } })).toBe(1);
  });
  it("rolls back keyed calendar cancellation if the recovery record cannot be stored", async () => {
    const created = await (await create(booking())).json();
    const reviewed = (await (await listReservations(new Request("http://localhost/api/reservations"))).json())[0];
    const expected = { status: reviewed.status, checkInDate: reviewed.checkInDate, checkOutDate: reviewed.checkOutDate, roomIds: reviewed.rooms.map((r: { roomId: string }) => r.roomId) };
    await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" ADD CONSTRAINT fail_calendar CHECK (operation <> 'RESERVATION_UPDATE')`);
    try {
      const response = await updateReservation(new Request(`http://localhost/api/reservations/${created.id}`, { method: "PUT", headers: { "idempotency-key": "calendar-key" }, body: JSON.stringify({ status: "CANCELLED", expected }) }), { params: Promise.resolve({ id: created.id }) });
      expect(response.status).toBe(500);
      expect((await db.reservation.findFirstOrThrow({ where: { id: created.id } })).status).toBe("CONFIRMED");
    } finally { await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest" DROP CONSTRAINT fail_calendar'); }
  });
  it("does not create a reservation if recovery lookup is unavailable", async () => {
    await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest" RENAME TO "InventoryRequest_hidden"');
    try { expect((await keyedBooking("lookup-failure")).status).toBe(503); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest_hidden" RENAME TO "InventoryRequest"'); }
    expect(await db.$queryRawUnsafe('SELECT id FROM "Reservation"')).toEqual([]);
    expect((await keyedBooking("lookup-failure")).status).toBe(201);
  });
  it("rolls back the reservation if its recovery record cannot be written", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" ADD CONSTRAINT fail_recovery CHECK (operation <> 'RESERVATION_CREATE')`);
    try { expect((await keyedBooking("failed-record")).status).toBe(500); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest" DROP CONSTRAINT fail_recovery'); }
    expect(await db.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "Reservation") reservations, (SELECT count(*)::int FROM "InventoryRequest") requests`)).toEqual([{ reservations: 0, requests: 0 }]);
    expect((await keyedBooking("failed-record")).status).toBe(201);
  });
  it("loads valid reservation links without sharing foreign hotels and rejects invalid ranges", async () => {
    expect((await create(booking())).status).toBe(201);
    const result = await listReservations(new Request("http://localhost/api/reservations?from=2027-12-01&to=2027-12-04"));
    expect(result.status).toBe(200); expect(result.headers.get("cache-control")).toBe("no-store");
    expect(await result.json()).toMatchObject([{ guestName: "Guest", rooms: [{ roomId: "room", roomNumber: "101", rate: 100 }] }]);
    state.hotelId = "hotel-b";
    expect(await (await listReservations(new Request("http://localhost/api/reservations"))).json()).toEqual([]);
    expect((await listReservations(new Request("http://localhost/api/reservations?from=bad&to=other"))).status).toBe(400);
    expect((await listReservations(new Request("http://localhost/api/reservations?from=2027-12-01"))).status).toBe(400);
    expect((await listReservations(new Request("http://localhost/api/reservations?from=2027-12-04&to=2027-12-01"))).status).toBe(400);
  });
  it("fails the reservation page closed for a cross-hotel room type without revealing it", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "RoomType" (id,"hotelId",name,"baseRate",capacity,"maxAdults","maxChildren","extraAdultFee","mealPlan",amenities) VALUES ('other-type','hotel-b','SECRET TYPE',500,1,1,0,0,'BED_ONLY','{}')`);
    await db.$executeRawUnsafe(`UPDATE "Room" SET "roomTypeId"='other-type' WHERE id='room'`);
    const page = await calendarPage();
    expect(page.props.role).toBe("alert"); expect(JSON.stringify(page.props)).not.toContain("SECRET");
  });
  it("resolves guest and room links from the same snapshot after a concurrent change", async () => {
    expect((await create(booking())).status).toBe(201);
    let signal!: () => void, release!: () => void;
    const firstRead = new Promise<void>(resolve => { signal = resolve; });
    readGate = { read: signal, release: new Promise<void>(resolve => { release = resolve; }) };
    const pending = listReservations(new Request("http://localhost/api/reservations?from=2027-12-01&to=2027-12-04"));
    await firstRead;
    await db.$executeRawUnsafe(`UPDATE "Room" SET number='NEW' WHERE id='room'`);
    release(); const response = await pending; readGate = null;
    expect((await response.json())[0].rooms[0].roomNumber).toBe("101");
    expect((await (await listReservations(new Request("http://localhost/api/reservations"))).json())[0].rooms[0].roomNumber).toBe("NEW");
  }, 15000);
  it.each(["foreign-guest", "foreign-room", "foreign-link", "missing-room", "missing-guest"])("fails the calendar closed for %s without exposing foreign records", async problem => {
    expect((await create(booking())).status).toBe(201);
    await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName",phone) VALUES ('foreign-guest','hotel-b','SECRET GUEST','SECRET PHONE')`);
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('foreign-room','hotel-b','SECRET ROOM','tariff','AVAILABLE',true)`);
    if (problem === "foreign-guest") await db.$executeRawUnsafe(`UPDATE "Reservation" SET "guestId"='foreign-guest'`);
    if (problem === "missing-guest") await db.$executeRawUnsafe(`UPDATE "Reservation" SET "guestId"='missing'`);
    if (problem === "foreign-room") await db.$executeRawUnsafe(`UPDATE "ReservationRoom" SET "roomId"='foreign-room'`);
    if (problem === "missing-room") await db.$executeRawUnsafe(`UPDATE "ReservationRoom" SET "roomId"='missing'`);
    if (problem === "foreign-link") await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" (id,"reservationId","hotelId","roomId",rate) SELECT 'extra',id,'hotel-b','foreign-room',100 FROM "Reservation"`);
    const result = await listReservations(new Request("http://localhost/api/reservations?from=2027-12-01&to=2027-12-04"));
    expect(result.status).toBe(409); expect(result.headers.get("cache-control")).toBe("no-store");
    expect(await result.text()).not.toContain("SECRET");
  });
  async function race(first: () => Promise<Response>, second: () => Promise<Response>) {
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; });
    const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const a = first(); await locked; const b = second(); await waiting; release();
    const result = await Promise.all([a, b]); gate = null; return result;
  }
  const keyedArchive = (key: string, isArchived = true, expectedIsArchived = false) => archive(new Request("http://localhost/api/guests/guest", { method: "PATCH", headers: { "idempotency-key": key, "x-expected-hotel-id": state.hotelId, "x-expected-actor-id": state.userId }, body: JSON.stringify({ isArchived, expectedIsArchived }) }), { params: Promise.resolve({ id: "guest" }) });
  it("durably replays an actor-bound guest change without repeating it after later restoration", async () => {
    expect((await keyedArchive("archive-key")).status).toBe(200);
    expect((await keyedArchive("archive-key")).status).toBe(200);
    expect((await keyedArchive("archive-key", false, true)).status).toBe(409);
    state.userId = "user-b"; expect((await keyedArchive("archive-key")).status).toBe(409); state.userId = "user-a";
    expect((await keyedArchive("restore-key", false, true)).status).toBe(200);
    expect((await keyedArchive("archive-key")).status).toBe(200);
    expect((await db.guest.findUniqueOrThrow({ where: { id_hotelId: { id: "guest", hotelId: "hotel-a" } } })).isArchived).toBe(false);
    expect(await db.auditLog.count()).toBe(2); expect(await db.inventoryRequest.count()).toBe(2);
    expect((await keyedArchive("stale-key", false, true)).status).toBe(409);
  });
  it("serializes same-key attempts and rejects corrupt recovery records", async () => {
    const [first, second] = await race(() => keyedArchive("same-key"), () => keyedArchive("same-key"));
    expect(first.status).toBe(200); expect([200,409]).toContain(second.status);
    expect((await keyedArchive("same-key")).status).toBe(200);
    expect(await db.auditLog.count()).toBe(1); expect(await db.inventoryRequest.count()).toBe(1);
    await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET response='{}'::jsonb WHERE "requestKey"='same-key'`);
    expect((await keyedArchive("same-key")).status).toBe(409);
  }, 20000);
  it("rolls back the guest and audit if durable recovery cannot be recorded", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" ADD CONSTRAINT reject_guest_recovery CHECK (operation <> 'GUEST_ARCHIVE')`);
    try { await expect(keyedArchive("rollback-key")).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest" DROP CONSTRAINT reject_guest_recovery'); }
    expect((await db.guest.findUniqueOrThrow({ where: { id_hotelId: { id: "guest", hotelId: "hotel-a" } } })).isArchived).toBe(false);
    expect(await db.auditLog.count()).toBe(0); expect((await keyedArchive("rollback-key")).status).toBe(200);
  });
  it("booking first: archive conflicts or refuses, and retry refuses", async () => {
    const [booked, archived] = await race(() => create(booking()), () => patch(true));
    expect(booked.status).toBe(201); expect(archived.status).toBe(409);
    expect((await patch(true)).status).toBe(409);
    expect(await db.guest.findUnique({ where: { id_hotelId: { id: "guest", hotelId: "hotel-a" } } })).toMatchObject({ isArchived: false });
    expect(await db.reservation.count()).toBe(1);
  }, 20000);
  it("archive first: booking conflicts or refuses, and retry refuses until restore", async () => {
    const [archived, booked] = await race(() => patch(true), () => create(booking()));
    expect(archived.status).toBe(200); expect(booked.status).toBe(409);
    expect((await create(booking())).status).toBe(409); expect(await db.reservation.count()).toBe(0);
    expect((await patch(false)).status).toBe(200); expect((await create(booking())).status).toBe(201);
    expect(await db.auditLog.count()).toBe(2);
  }, 20000);
  it.each(["PENDING", "CONFIRMED", "CHECKED_IN"])("refuses to archive a %s reservation guest", async status => {
    await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,"createdById") VALUES ('res','hotel-a','R','guest','2027-01-01','2027-01-02',$1::"ReservationStatus",'WALK_IN',1,0,'user-a')`, status);
    expect((await patch(true)).status).toBe(409); expect(await db.auditLog.count()).toBe(0);
  });
  it("allows archive for historical reservations and ignores another hotel's reservation", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,"createdById") VALUES ('res','hotel-a','R','guest','2027-01-01','2027-01-02','CANCELLED','WALK_IN',1,0,'user-a'),('foreign','hotel-b','F','guest','2027-01-01','2027-01-02','CONFIRMED','WALK_IN',1,0,'user-a')`);
    expect((await patch(true)).status).toBe(200); expect((await patch(true)).status).toBe(200);
    expect(await db.auditLog.count()).toBe(1);
  });
  it("rolls back the archive when strict audit fails and allows retry", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT fixture_audit_failure CHECK (action <> 'GUEST_ARCHIVED')`);
    try { await expect(patch(true)).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT fixture_audit_failure'); }
    expect((await db.guest.findUniqueOrThrow({ where: { id_hotelId: { id: "guest", hotelId: "hotel-a" } } })).isArchived).toBe(false);
    expect(await db.auditLog.count()).toBe(0);
    expect((await patch(true)).status).toBe(200);
    expect(await db.auditLog.count()).toBe(1);
  });
  it("refuses ambiguous phone matches without changing either guest or creating a reservation", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName",phone,"isArchived") VALUES ('duplicate','hotel-a','Another','07001',true)`);
    const response = await create(booking());
    expect(response.status).toBe(409); expect((await response.json()).error).toMatch(/multiple guests/i);
    expect(await db.reservation.count()).toBe(0);
    expect(await db.guest.count({ where: { hotelId: "hotel-a", phone: "07001" } })).toBe(2);
  });
  it("guest list and detail suppress cross-hotel room and folio links even in a corrupt fixture", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('foreign-room','hotel-b','SECRET-B','tariff','AVAILABLE',true)`);
    await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,"createdById") VALUES ('res','hotel-a','R','guest','2027-01-01','2027-01-02','CHECKED_OUT','WALK_IN',1,0,'user-a'),('foreign-res','hotel-b','FOREIGN','guest','2028-01-01','2028-01-02','CONFIRMED','WALK_IN',1,0,'user-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" VALUES ('bad-room','res','hotel-a','foreign-room',999),('bad-child','res','hotel-b','foreign-room',999),('good-room','res','hotel-a','room',100)`);
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed") VALUES ('folio','hotel-a','guest',true),('foreign-folio','hotel-b','guest',true)`);
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",total) VALUES ('charge','folio',100),('foreign-charge','foreign-folio',999)`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId",status,amount) VALUES ('paid','hotel-a','folio','COMPLETED',40),('wrong-tenant','hotel-b','folio','COMPLETED',500),('foreign-paid','hotel-b','foreign-folio','COMPLETED',999)`);
    const listed = await listGuests(new Request("http://localhost/api/guests"));
    expect(listed.status).toBe(200); const list = await listed.json();
    expect(list).toHaveLength(1); expect(list[0].currentRoom).toBe("101");
    const detailResponse = await guestDetail(new Request("http://localhost/api/guests/guest"), { params: Promise.resolve({ id: "guest" }) });
    expect(detailResponse.status).toBe(200); const body = await detailResponse.json();
    expect(body.reservations).toHaveLength(1); expect(body.reservations[0].rooms).toEqual([{ roomNumber: "101", rate: 100 }]);
    expect(body.folios).toEqual([{ id: "folio", isClosed: true, total: 100, paid: 40, balance: 60 }]);
    expect(JSON.stringify([list, body])).not.toMatch(/SECRET-B|FOREIGN|foreign-folio/);
  });
  it("rejects stale hotel or actor context on guest reads and archive without changing state", async () => {
    const badHotel = { "X-Expected-Hotel-Id": "hotel-b", "X-Expected-Actor-Id": "user-a" };
    const badActor = { "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "user-b" };
    expect((await listGuests(new Request("http://localhost/api/guests", { headers: badHotel }))).status).toBe(409);
    expect((await guestDetail(new Request("http://localhost/api/guests/guest", { headers: badActor }), { params: Promise.resolve({ id: "guest" }) })).status).toBe(409);
    const response = await archive(new Request("http://localhost/api/guests/guest", { method: "PATCH", headers: badActor, body: JSON.stringify({ isArchived: true }) }), { params: Promise.resolve({ id: "guest" }) });
    expect(response.status).toBe(409);
    expect((await db.guest.findUniqueOrThrow({ where: { id_hotelId: { id: "guest", hotelId: "hotel-a" } } })).isArchived).toBe(false);
    expect(await db.auditLog.count()).toBe(0);
    expect((await patch(true)).status).toBe(200); // legacy callers remain accepted
  });
  it("cannot archive another hotel's guest", async () => {
    state.hotelId = "hotel-b";
    expect((await patch(true)).status).toBe(404);
    expect((await db.guest.findUniqueOrThrow({ where: { id_hotelId: { id: "guest", hotelId: "hotel-a" } } })).isArchived).toBe(false);
  });
});
