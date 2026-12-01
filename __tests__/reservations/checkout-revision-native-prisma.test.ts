import { PrismaClient } from "@prisma/client";
import { advanceFinancialRevision, advanceFinancialRevisionForFolio } from "@/lib/financial-revision";
import { randomBytes } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Opt-in loopback PostgreSQL with manually authored fixture tables/triggers.
// This does not execute, validate or authorize any migration proposal.
const state = vi.hoisted(() => ({ db: null as any, hotelId: "hotel", userId: "manager", role: "MANAGER" }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/notifications", () => ({ syncLowStockAlerts: async () => undefined, notify: async () => undefined }));
vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.userId, role: state.role, hotel: { currency: "KES" } }),
  requireRole: (role: string, roles: string[]) => roles.includes(role) ? null : new Response("Forbidden", { status: 403 }),
  requireModule: async () => null, ROLE_GROUPS: { GUEST_STAYS: ["MANAGER"], MANAGEMENT: ["MANAGER"], MAINTENANCE: ["MANAGER"], ACCOMMODATION_PAYMENTS: ["MANAGER"], RESTAURANT_POS: ["MANAGER"] },
}));
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `checkout_fixture_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let writerDb: PrismaClient;
type Gate = { first: "checkout" | "writer"; acquired: () => void; attempted: () => void; release: Promise<void> };
let gate: Gate | null = null;
const operationContext = new AsyncLocalStorage<"checkout" | "writer">();
function instrument(client: PrismaClient, kind: "checkout" | "writer"): PrismaClient {
  return new Proxy(client, { get(target, prop) {
    if (prop !== "$transaction") { const value = Reflect.get(target, prop, target); return typeof value === "function" ? value.bind(target) : value; }
    return (fn: (tx: any) => Promise<unknown>, options: unknown) => target.$transaction(async tx => fn(new Proxy(tx, { get(t, key) {
      const value = Reflect.get(t, key, t);
      if (key !== "$queryRaw") return typeof value === "function" ? value.bind(t) : value;
      return async (strings: TemplateStringsArray, ...args: unknown[]) => {
        const isLock = strings.join("").includes("pg_advisory_xact_lock"), current = gate;
        const operation = operationContext.getStore() ?? kind;
        if (isLock && current && current.first !== operation) current.attempted();
        const result = await (value as any).call(t, strings, ...args);
        if (isLock && current && current.first === operation) { current.acquired(); await current.release; }
        return result;
      };
    } })), options as any);
  } }) as PrismaClient;
}
let getReview: typeof import("@/proposals/financial-engine/checkout-review-handler").GET;
let checkout: typeof import("@/app/api/check-out/route").POST;
let payment: typeof import("@/app/api/payments/route").POST;
let reverse: typeof import("@/app/api/payments/[id]/reverse/route").POST;
let roomCharge: typeof import("@/app/api/restaurant/charge-to-room/route").POST;
let extend: typeof import("@/app/api/reservations/[id]/extend/route").POST;
let checkIn: typeof import("@/app/api/check-in/route").POST;
let reprice: typeof import("@/app/api/reservations/[id]/reprice/route").POST;
let archiveGuest: typeof import("@/app/api/guests/[id]/route").PATCH;
let createMaintenance: typeof import("@/app/api/maintenance/route").POST;
const get = () => getReview(new Request("http://localhost/api/reservations/stay/checkout-review", { headers: { "x-expected-hotel-id": state.hotelId, "x-expected-actor-id": state.userId } }), { params: Promise.resolve({ id: "stay" }) });
const post = (review: { revision: string; folios: Array<{ id: string; balance: string; fingerprint: string }> }) => checkout(new Request("http://localhost/api/check-out", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reservationId: "stay", expectedFinancialRevision: review.revision, expectedFolioBalances: review.folios.map(f => ({ folioId: f.id, balance: f.balance, fingerprint: f.fingerprint })) }) }));
beforeAll(async () => {
  if (!enabled) return;
  vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true");
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try {
    const rows = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`;
    if (path.resolve(rows[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture PostgreSQL data directory");
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "ReservationStatus" AS ENUM ('PENDING','CONFIRMED','CHECKED_IN','CHECKED_OUT','CANCELLED','NO_SHOW')`,
    `CREATE TYPE "BookingSource" AS ENUM ('WALK_IN','PHONE','WEBSITE','OTA','CORPORATE','OTHER')`,
    `CREATE TYPE "PaymentStatus" AS ENUM ('PENDING','COMPLETED','FAILED','REFUNDED')`,
    `CREATE TYPE "FolioItemType" AS ENUM ('ROOM_CHARGE','RESTAURANT','LAUNDRY','OTHER_SERVICE','DISCOUNT','TAX')`,
    `CREATE TYPE "OrderStatus" AS ENUM ('OPEN','PAID','CANCELLED')`,
    `CREATE TYPE "RoomStatus" AS ENUM ('AVAILABLE','RESERVED','OCCUPIED','DIRTY','CLEANING','READY','MAINTENANCE','OUT_OF_ORDER')`,
    `CREATE TYPE "HousekeepingStatus" AS ENUM ('NEEDS_CLEANING','IN_PROGRESS','READY_FOR_INSPECTION','READY')`,
    `CREATE TYPE "MaintenanceStatus" AS ENUM ('OPEN','IN_PROGRESS','WAITING_PARTS','COMPLETED')`,
    `CREATE TYPE "PricingModel" AS ENUM ('ROOM_TYPE_OCCUPANCY','LEGACY_BASE_RATE','MODULAR_PRICING','CUSTOM_RATE_RULES')`,
    `CREATE TABLE "Room" (id text PRIMARY KEY,"hotelId" text NOT NULL,number text NOT NULL,floor text,"roomTypeId" text NOT NULL,status "RoomStatus" NOT NULL,"isActive" boolean NOT NULL,notes text,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "HousekeepingTask" (id text PRIMARY KEY,"hotelId" text NOT NULL,"roomId" text NOT NULL,status "HousekeepingStatus" NOT NULL,"assigneeId" text,priority text NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "MaintenanceTicket" (id text PRIMARY KEY,"hotelId" text NOT NULL,"roomId" text,title text NOT NULL,description text,priority text NOT NULL,status "MaintenanceStatus" NOT NULL,"assigneeId" text,cost numeric(10,2),"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "ReservationPriceSnapshot" (id text PRIMARY KEY,"hotelId" text NOT NULL,"reservationId" text NOT NULL,version int NOT NULL,currency text NOT NULL,nights int NOT NULL,"grandTotal" numeric(10,2) NOT NULL,"pricingModel" "PricingModel" NOT NULL,"occupancyName" text,"mealPlanName" text,"mealPlanBasis" text,"nightlyRate" numeric(10,2),adults int,children int,"extraBeds" int,"roomTotal" numeric(10,2),"mealsTotal" numeric(10,2),"extrasTotal" numeric(10,2),"adjustmentsTotal" numeric(10,2),"discountTotal" numeric(10,2),"taxTotal" numeric(10,2),breakdown jsonb,"createdById" text,"createdAt" timestamp DEFAULT now())`,
    `CREATE TABLE "ReservationExtension" (id text PRIMARY KEY,"hotelId" text NOT NULL,"reservationId" text NOT NULL,"previousCheckOut" timestamp NOT NULL,"newCheckOut" timestamp NOT NULL,"additionalNights" int NOT NULL,"nightlyRate" numeric(10,2) NOT NULL,"additionalCharge" numeric(10,2) NOT NULL,currency text NOT NULL,rooms jsonb NOT NULL,"folioId" text NOT NULL,"folioItemIds" jsonb NOT NULL,"priceVersion" int,note text,"approvedById" text NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),UNIQUE("reservationId","previousCheckOut"))`,
    `CREATE TYPE "StockMovementType" AS ENUM ('PURCHASE','MEAL_SALE','WASTAGE','ADJUSTMENT','OPENING_BALANCE')`,
    `CREATE TABLE "InventoryItem" (id text PRIMARY KEY,"hotelId" text NOT NULL,sku text NOT NULL,name text NOT NULL,category text NOT NULL,unit text NOT NULL,"currentStock" numeric(12,2) NOT NULL,"stockVersion" int NOT NULL,"reorderLevel" numeric(12,2) NOT NULL,"costPerUnit" numeric(10,4) NOT NULL,supplier text,"isActive" boolean NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "RecipeIngredient" (id text PRIMARY KEY,"hotelId" text NOT NULL,"recipeId" text NOT NULL,"inventoryItemId" text NOT NULL,quantity numeric(10,2) NOT NULL)`,
    `CREATE TABLE "StockMovement" (id text PRIMARY KEY,"hotelId" text NOT NULL,"inventoryItemId" text NOT NULL,type "StockMovementType" NOT NULL,quantity numeric(12,2) NOT NULL,"beforeQty" numeric(12,2) NOT NULL,"afterQty" numeric(12,2) NOT NULL,reference text,"userId" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "Guest" (id text PRIMARY KEY, "hotelId" text NOT NULL, "fullName" text NOT NULL, phone text, email text, "idNumber" text, nationality text, "vehicleRegistration" text, notes text, "isArchived" boolean NOT NULL DEFAULT false, "createdAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL DEFAULT now(), UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "MenuItem" (id text PRIMARY KEY, "hotelId" text NOT NULL, "categoryId" text NOT NULL, name text NOT NULL, price numeric(10,2) NOT NULL, "isActive" boolean NOT NULL, UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "Recipe" (id text PRIMARY KEY, "hotelId" text NOT NULL, "menuItemId" text NOT NULL, portions int NOT NULL)`,
    `CREATE TABLE "Order" (id text PRIMARY KEY, "hotelId" text NOT NULL, status "OrderStatus" NOT NULL, "paymentMethodId" text, "folioId" text, total numeric(10,2) NOT NULL, "idempotencyOperation" text, "idempotencyKey" text, "requestFingerprint" text, "createdAt" timestamp NOT NULL DEFAULT now(), UNIQUE(id,"hotelId"), UNIQUE("hotelId","idempotencyOperation","idempotencyKey"))`,
    `CREATE TABLE "OrderItem" (id text PRIMARY KEY, "orderId" text NOT NULL, "hotelId" text NOT NULL, "menuItemId" text, name text NOT NULL, "unitPrice" numeric(10,2) NOT NULL, quantity int NOT NULL, total numeric(10,2) NOT NULL)`,
    `CREATE TABLE "InventoryRequest" (id text PRIMARY KEY,"hotelId" text NOT NULL,operation text NOT NULL,"requestKey" text NOT NULL,fingerprint text NOT NULL,response jsonb NOT NULL,"statusCode" int NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),UNIQUE("hotelId",operation,"requestKey"))`,
    `CREATE TABLE "Reservation" (id text PRIMARY KEY, "hotelId" text NOT NULL, code text NOT NULL, "guestId" text NOT NULL, "checkInDate" timestamp NOT NULL, "checkOutDate" timestamp NOT NULL, status "ReservationStatus" NOT NULL, source "BookingSource" NOT NULL, adults int NOT NULL, children int NOT NULL, "paymentMode" text, discount numeric(10,2), notes text, "createdById" text NOT NULL, "createdAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL DEFAULT now(), "ledgerRevision" bigint NOT NULL DEFAULT 0, UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "ReservationRoom" (id text PRIMARY KEY, "reservationId" text NOT NULL, "hotelId" text NOT NULL, "roomId" text NOT NULL, rate numeric(10,2) NOT NULL)`,
    `CREATE TABLE "Folio" (id text PRIMARY KEY, "hotelId" text NOT NULL, "guestId" text NOT NULL, "reservationId" text, "isClosed" boolean NOT NULL DEFAULT false, "createdAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL DEFAULT now(), UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "FolioItem" (id text PRIMARY KEY, "folioId" text NOT NULL, type "FolioItemType" NOT NULL, description text NOT NULL, quantity int NOT NULL, "unitPrice" numeric(10,2) NOT NULL, "taxRate" numeric(5,2) NOT NULL, total numeric(10,2) NOT NULL, "createdAt" timestamp DEFAULT now())`,
    `CREATE TABLE "PaymentMethod" (id text PRIMARY KEY, "hotelId" text NOT NULL, name text NOT NULL, "isActive" boolean NOT NULL, UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "Payment" (id text PRIMARY KEY, "hotelId" text NOT NULL, "folioId" text NOT NULL, "paymentMethodId" text NOT NULL, amount numeric(10,2) NOT NULL, reference text, "normalizedReference" text, "reversalOfId" text UNIQUE, "reversalReason" text, "idempotencyKey" text, "requestFingerprint" text, status "PaymentStatus" NOT NULL, "cashierId" text NOT NULL, "createdAt" timestamp NOT NULL DEFAULT now(), UNIQUE(id,"hotelId"), UNIQUE("hotelId","idempotencyKey"))`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY, "hotelId" text, "userId" text, action text NOT NULL, entity text NOT NULL, "entityId" text, metadata jsonb, "ipAddress" text, "createdAt" timestamp NOT NULL DEFAULT now())`,
    // Illustrative trigger only for this fixture's Payment/FolioItem mutations;
    // NOT the proposed all-writer trigger or evidence of its completeness.
    `CREATE FUNCTION fixture_bump() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE f text; BEGIN f := CASE WHEN TG_OP='DELETE' THEN OLD."folioId" ELSE NEW."folioId" END; UPDATE "Reservation" r SET "ledgerRevision"=r."ledgerRevision"+1 FROM "Folio" x WHERE x.id=f AND r.id=x."reservationId" AND r."hotelId"=x."hotelId"; RETURN NULL; END $$`,
    `CREATE TRIGGER fixture_payment_revision AFTER INSERT OR UPDATE OR DELETE ON "Payment" FOR EACH ROW EXECUTE FUNCTION fixture_bump()`,
    `CREATE TRIGGER fixture_item_revision AFTER INSERT OR UPDATE OR DELETE ON "FolioItem" FOR EACH ROW EXECUTE FUNCTION fixture_bump()`,
  ]) await db.$executeRawUnsafe(sql);
  state.db = instrument(db, "checkout"); writerDb = instrument(db, "writer");
  getReview = (await import("@/proposals/financial-engine/checkout-review-handler")).GET;
  checkout = (await import("@/app/api/check-out/route")).POST;
  payment = (await import("@/app/api/payments/route")).POST;
  reverse = (await import("@/app/api/payments/[id]/reverse/route")).POST;
  roomCharge = (await import("@/app/api/restaurant/charge-to-room/route")).POST;
  extend = (await import("@/app/api/reservations/[id]/extend/route")).POST;
  checkIn = (await import("@/app/api/check-in/route")).POST;
  reprice = (await import("@/app/api/reservations/[id]/reprice/route")).POST;
  archiveGuest = (await import("@/app/api/guests/[id]/route")).PATCH;
  createMaintenance = (await import("@/app/api/maintenance/route")).POST;
}, 30_000);
beforeEach(async () => {
  if (!enabled) return;
  state.hotelId = "hotel"; state.userId = "manager"; state.role = "MANAGER"; gate = null;
  await db.$executeRawUnsafe('TRUNCATE "InventoryRequest", "AuditLog", "HousekeepingTask", "MaintenanceTicket", "ReservationPriceSnapshot", "ReservationExtension", "Room", "OrderItem", "Order", "StockMovement", "RecipeIngredient", "InventoryItem", "Recipe", "MenuItem", "Guest", "FolioItem", "Payment", "PaymentMethod", "Folio", "ReservationRoom", "Reservation"');
  await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName") VALUES ('guest','hotel','Guest')`);
  await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId","categoryId",name,price,"isActive") VALUES ('meal','hotel','category','Meal',10,true)`);
  await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name,"isActive") VALUES ('cash','hotel','Cash',true)`);
  await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,"createdById") VALUES ('stay','hotel','R-1','guest',now(),now(),'CHECKED_IN','WALK_IN',1,0,'manager')`);
  await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId","isClosed") VALUES ('folio','hotel','guest','stay',false)`);
});
afterAll(async () => { vi.unstubAllEnvs(); if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
describe.skipIf(!enabled)("checkout revision against native Prisma and handwritten fixture", () => {
  const keyedCheckout = (review: { revision: string; folios: Array<{ id: string; balance: string; fingerprint: string }> }, key = "checkout-recovery", overrides: Record<string, unknown> = {}, headers: Record<string, string> = {}) => checkout(new Request("http://localhost/api/check-out", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key, "x-expected-hotel-id": "hotel", "x-expected-actor-id": "manager", ...headers }, body: JSON.stringify({ reservationId: "stay", allowOutstandingBalance: false, expectedFinancialRevision: review.revision, expectedFolioBalances: review.folios.map(f => ({ folioId: f.id, balance: f.balance, fingerprint: f.fingerprint })), ...overrides }) }));
  it("blocks checkout, review and reversal when a payment method link is foreign or missing", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total) VALUES ('charge','folio','ROOM_CHARGE','Room',1,10,0,10)`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId") VALUES ('original','hotel','folio','cash',10,'COMPLETED','manager')`);
    const review = await (await get()).json();
    const reversal = () => reverse(new Request("http://localhost/api/payments/original/reverse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "Incorrect receipt", idempotencyKey: "bad-method" }) }), { params: Promise.resolve({ id: "original" }) });
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name,"isActive") VALUES ('foreign-method','other','Foreign',true)`);
    for (const method of ["foreign-method", "missing"]) {
      await db.$executeRawUnsafe(`UPDATE "Payment" SET "paymentMethodId"=$1 WHERE id='original'`, method);
      expect((await get()).status).toBe(503);
      vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false"); expect((await keyedCheckout(review, "bad-method-checkout")).status).toBe(409); vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true");
      expect((await reversal()).status).toBe(409);
    }
    expect(await db.$queryRawUnsafe(`SELECT (SELECT status::text FROM "Reservation" WHERE id='stay') AS status,(SELECT "isClosed" FROM "Folio" WHERE id='folio') AS closed,(SELECT count(*)::int FROM "Payment") AS payments,(SELECT count(*)::int FROM "AuditLog") AS audits`)).toEqual([{ status: "CHECKED_IN", closed: false, payments: 1, audits: 0 }]);
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "paymentMethodId"='cash' WHERE id='original'`);
    expect((await reversal()).status).toBe(201);
  });
  it("refuses reversal replay when its payment or linked audit no longer matches", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total) VALUES ('charge','folio','ROOM_CHARGE','Room',1,10,0,10)`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId") VALUES ('original','hotel','folio','cash',10,'COMPLETED','manager')`);
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name,"isActive") VALUES ('other-cash','hotel','Other',true)`);
    const call = () => reverse(new Request("http://localhost/api/payments/original/reverse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "Incorrect receipt", idempotencyKey: "reversal-integrity" }) }), { params: Promise.resolve({ id: "original" }) });
    const created = await call(); expect(created.status).toBe(201); const { id } = await created.json();
    const changes = [
      [`UPDATE "Payment" SET amount=-9 WHERE id=$1`, `UPDATE "Payment" SET amount=-10 WHERE id=$1`],
      [`UPDATE "Payment" SET "paymentMethodId"='other-cash' WHERE id=$1`, `UPDATE "Payment" SET "paymentMethodId"='cash' WHERE id=$1`],
      [`UPDATE "Payment" SET "reversalReason"='Changed reason' WHERE id=$1`, `UPDATE "Payment" SET "reversalReason"='Incorrect receipt' WHERE id=$1`],
      [`UPDATE "Payment" SET reference='different' WHERE id=$1`, `UPDATE "Payment" SET reference=null WHERE id=$1`],
      [`UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{amount}','"-9.00"') WHERE "entityId"=$1`, `UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{amount}','"-10.00"') WHERE "entityId"=$1`],
      [`UPDATE "AuditLog" SET "userId"='other' WHERE "entityId"=$1`, `UPDATE "AuditLog" SET "userId"='manager' WHERE "entityId"=$1`],
    ];
    for (const [damage, repair] of changes) { await db.$executeRawUnsafe(damage, id); expect((await call()).status, damage).toBe(409); await db.$executeRawUnsafe(repair, id); }
    expect(await (await call()).json()).toMatchObject({ id, replay: true });
    expect(await db.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "Payment") AS payments,(SELECT count(*)::int FROM "AuditLog" WHERE action='PAYMENT_REVERSED') AS audits`)).toEqual([{ payments: 2, audits: 1 }]);
  });
  it("blocks checkout, review and reversal for corrupted folio numbers even when revision enforcement is disabled", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total) VALUES ('charge','folio','ROOM_CHARGE','Room',1,10,0,10)`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId") VALUES ('original','hotel','folio','cash',10,'COMPLETED','manager')`);
    const review = await (await get()).json();
    const reversal = () => reverse(new Request("http://localhost/api/payments/original/reverse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "Incorrect receipt", idempotencyKey: "nan-reversal" }) }), { params: Promise.resolve({ id: "original" }) });
    for (const column of ["total", "unitPrice", "taxRate"]) {
      await db.$executeRawUnsafe(`UPDATE "FolioItem" SET "${column}"='NaN' WHERE id='charge'`);
      expect((await get()).status).toBe(503);
      vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false"); expect((await keyedCheckout(review, "nan-checkout")).status).toBe(409); vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true");
      expect((await reversal()).status).toBe(409);
      await db.$executeRawUnsafe(`UPDATE "FolioItem" SET "${column}"=${column === "taxRate" ? 0 : 10} WHERE id='charge'`);
    }
    await db.$executeRawUnsafe(`UPDATE "Payment" SET amount='NaN' WHERE id='original'`);
    expect((await get()).status).toBe(503);
    vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false"); expect((await keyedCheckout(review, "nan-checkout")).status).toBe(409); vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true");
    expect((await reversal()).status).toBe(409);
    expect(await db.$queryRawUnsafe(`SELECT (SELECT status::text FROM "Reservation" WHERE id='stay') AS status, (SELECT "isClosed" FROM "Folio" WHERE id='folio') AS closed, (SELECT count(*)::int FROM "Payment") AS payments, (SELECT count(*)::int FROM "AuditLog") AS audits, (SELECT count(*)::int FROM "InventoryRequest") AS requests`)).toEqual([{ status: "CHECKED_IN", closed: false, payments: 1, audits: 0, requests: 0 }]);
    await db.$executeRawUnsafe(`UPDATE "Payment" SET amount=10 WHERE id='original'`);
    const fresh = await (await get()).json(); expect((await keyedCheckout(fresh, "nan-checkout")).status).toBe(200);
  });
  it("blocks checkout and revision review when a stay's guest, room or frozen price links are corrupt", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName") VALUES ('other-guest','other','Foreign')`);
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room','hotel','101','type','OCCUPIED',true),('other-room','other','102','type','OCCUPIED',true)`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" VALUES ('rr','stay','hotel','room',10)`);
    await db.$executeRawUnsafe(`INSERT INTO "ReservationPriceSnapshot" (id,"hotelId","reservationId",version,currency,nights,"grandTotal","pricingModel","nightlyRate","roomTotal","mealsTotal","extrasTotal","adjustmentsTotal","discountTotal","taxTotal") VALUES ('snapshot','hotel','stay',1,'KES',1,10,'LEGACY_BASE_RATE',10,10,0,0,0,0,0)`);
    const review = await (await get()).json();
    const cases = [
      [`UPDATE "Reservation" SET "guestId"='other-guest' WHERE id='stay'`,`UPDATE "Reservation" SET "guestId"='guest' WHERE id='stay'`],
      [`UPDATE "Folio" SET "guestId"='other-guest' WHERE id='folio'`,`UPDATE "Folio" SET "guestId"='guest' WHERE id='folio'`],
      [`UPDATE "ReservationRoom" SET "hotelId"='other' WHERE id='rr'`,`UPDATE "ReservationRoom" SET "hotelId"='hotel' WHERE id='rr'`],
      [`UPDATE "ReservationRoom" SET "roomId"='other-room' WHERE id='rr'`,`UPDATE "ReservationRoom" SET "roomId"='room' WHERE id='rr'`],
      [`UPDATE "ReservationRoom" SET rate='NaN' WHERE id='rr'`,`UPDATE "ReservationRoom" SET rate=10 WHERE id='rr'`],
      [`UPDATE "ReservationPriceSnapshot" SET "grandTotal"='NaN' WHERE id='snapshot'`,`UPDATE "ReservationPriceSnapshot" SET "grandTotal"=10 WHERE id='snapshot'`],
      [`UPDATE "ReservationPriceSnapshot" SET "hotelId"='other' WHERE id='snapshot'`,`UPDATE "ReservationPriceSnapshot" SET "hotelId"='hotel' WHERE id='snapshot'`],
      [`INSERT INTO "ReservationRoom" VALUES ('duplicate','stay','hotel','room',10)`,`DELETE FROM "ReservationRoom" WHERE id='duplicate'`],
    ];
    for (const [damage, repair] of cases) {
      await db.$executeRawUnsafe(damage);
      expect((await get()).status, damage).toBe(503);
      vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false");
      expect((await keyedCheckout(review, "stay-integrity")).status, damage).toBe(409);
      vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true");
      expect(await db.$queryRawUnsafe(`SELECT (SELECT status::text FROM "Reservation" WHERE id='stay') AS status,(SELECT "isClosed" FROM "Folio" WHERE id='folio') AS closed,(SELECT status::text FROM "Room" WHERE id='room') AS room,(SELECT count(*)::int FROM "HousekeepingTask") AS tasks,(SELECT count(*)::int FROM "AuditLog") AS audits,(SELECT count(*)::int FROM "InventoryRequest") AS requests`)).toEqual([{ status:'CHECKED_IN', closed:false, room:'OCCUPIED', tasks:0, audits:0, requests:0 }]);
      await db.$executeRawUnsafe(repair);
    }
    const repaired = await (await get()).json();
    expect((await keyedCheckout(repaired, "stay-integrity")).status).toBe(200);
    expect(await db.$queryRawUnsafe(`SELECT status::text FROM "Room" WHERE id='room'`)).toEqual([{ status:'DIRTY' }]);
    expect(await (await keyedCheckout(repaired, "stay-integrity")).json()).toMatchObject({ replay:true });
  });
  it("checks saved checkout and acknowledgement evidence without substituting current financial state", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total) VALUES ('charge','folio','ROOM_CHARGE','Room',1,100,0,100)`);
    const review = await (await get()).json(), options = { allowOutstandingBalance: true, overrideReason: 'Manager approved debt' };
    const first = await keyedCheckout(review, 'debt-checkout', options); expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ balance: 100, replay: false });
    const rows = await db.$queryRawUnsafe<Array<{ metadata: unknown; response: unknown }>>(`SELECT a.metadata,r.response FROM "AuditLog" a CROSS JOIN "InventoryRequest" r WHERE a.action='CHECK_OUT_WITH_BALANCE'`);
    const restore = async () => { await db.$executeRawUnsafe(`UPDATE "AuditLog" SET metadata=$1::jsonb,"userId"='manager',action='CHECK_OUT_WITH_BALANCE' WHERE id<>'duplicate'`, JSON.stringify(rows[0].metadata)); await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET response=$1::jsonb`, JSON.stringify(rows[0].response)); };
    const changes = [
      `UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{acknowledgedFolioBalances,0,fingerprint}','"bad"')`,
      `UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{folioBalances,0,wasClosed}','true')`,
      `UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{overrideReason}','"Changed reason"')`,
      `UPDATE "AuditLog" SET "userId"='other'`,
      `UPDATE "AuditLog" SET action='CHECK_OUT'`,
      `UPDATE "InventoryRequest" SET response=jsonb_set(response,'{balance}','99')`,
    ];
    for (const damage of changes) { await db.$executeRawUnsafe(damage); expect((await keyedCheckout(review,'debt-checkout',options)).status, damage).toBe(409); await restore(); }
    await db.$executeRawUnsafe(`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata) SELECT 'duplicate',"hotelId",'other',action,entity,"entityId",metadata FROM "AuditLog"`);
    expect((await keyedCheckout(review,'debt-checkout',options)).status).toBe(409);
    await db.$executeRawUnsafe(`DELETE FROM "AuditLog" WHERE id='duplicate'`);
    const settle = await payment(new Request("http://localhost/api/payments", { method:'POST', headers:{'content-type':'application/json','idempotency-key':'late-payment'}, body:JSON.stringify({ folioId:'folio', paymentMethodId:'cash', amount:40, closedFolioSettlement:{reason:'Late payment'} }) }));
    expect(settle.status).toBe(201);
    expect(await (await keyedCheckout(review,'debt-checkout',options)).json()).toMatchObject({ balance:100, replay:true });
    expect(await db.$queryRawUnsafe(`SELECT "isClosed",(SELECT sum(amount)::text FROM "Payment" WHERE "folioId"='folio') AS paid FROM "Folio" WHERE id='folio'`)).toEqual([{ isClosed:true, paid:'40.00' }]);
  });
  it("recovers a multi-folio checkout with an already-closed folio without claiming it was closed by this request", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId","isClosed") VALUES ('prior','hotel','guest','stay',true)`);
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total) VALUES ('old-charge','prior','ROOM_CHARGE','Old',1,10,0,10),('charge','folio','ROOM_CHARGE','Room',1,20,0,20)`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId") VALUES ('old-pay','hotel','prior','cash',10,'COMPLETED','manager'),('pay','hotel','folio','cash',20,'COMPLETED','manager')`);
    const review = await (await get()).json(); expect(review.folios).toHaveLength(2);
    const result = await keyedCheckout(review,'multi-recovery'); expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ folioId:'folio', folioIds:['folio'], required:30, paid:30, balance:0, replay:false });
    expect(await (await keyedCheckout(review,'multi-recovery')).json()).toMatchObject({ folioIds:['folio'], replay:true });
    const audits = await db.$queryRawUnsafe<Array<{ metadata: any }>>(`SELECT metadata FROM "AuditLog" WHERE action='CHECK_OUT'`);
    expect(audits[0].metadata.folioBalances).toEqual(expect.arrayContaining([{folioId:'prior',balance:'0.00',wasClosed:true},{folioId:'folio',balance:'0.00',wasClosed:false}]));
  });
  it("commits checkout, audit and keyed recovery together and replays without a second checkout", async () => {
    const review = await (await get()).json();
    const first = await keyedCheckout(review); expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ ok: true, reservationId: "stay", folioId: "folio", replay: false });
    const replay = await keyedCheckout(review); expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ ok: true, reservationId: "stay", folioId: "folio", replay: true });
    expect((await keyedCheckout(review, "checkout-recovery", { allowOutstandingBalance: true })).status).toBe(409);
    expect(await db.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "InventoryRequest") AS records,(SELECT count(*)::int FROM "AuditLog" WHERE action='CHECK_OUT') AS audits,(SELECT "ledgerRevision"::text FROM "Reservation" WHERE id='stay') AS revision`)).toEqual([{ records: 1, audits: 1, revision: "1" }]);
    state.userId = "other"; expect((await keyedCheckout(review, "checkout-recovery", {}, { "x-expected-actor-id": "other" })).status).toBe(409);
  });
  it("fails closed for corrupted checkout replay evidence and actor or hotel context", async () => {
    const review = await (await get()).json();
    expect((await keyedCheckout(review, "wrong-context", {}, { "x-expected-hotel-id": "other" })).status).toBe(409);
    expect((await keyedCheckout(review, "checkout-recovery")).status).toBe(200);
    await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET response=jsonb_set(response,'{balance}','99'::jsonb)`);
    expect((await keyedCheckout(review, "checkout-recovery")).status).toBe(409);
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "AuditLog" WHERE action='CHECK_OUT'`)).toEqual([{ count: 1 }]);
  });
  it("refuses replay when audit or resulting closed-folio evidence is missing", async () => {
    const review = await (await get()).json();
    expect((await keyedCheckout(review, "missing-evidence")).status).toBe(200);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=false WHERE id='folio'`);
    expect((await keyedCheckout(review, "missing-evidence")).status).toBe(409);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=true WHERE id='folio'`);
    expect((await keyedCheckout(review, "missing-evidence")).status).toBe(200);
    await db.$executeRawUnsafe(`DELETE FROM "AuditLog" WHERE action='CHECK_OUT'`);
    expect((await keyedCheckout(review, "missing-evidence")).status).toBe(409);
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "InventoryRequest"`)).toEqual([{ count: 1 }]);
  });
  it("fails closed when recovery storage is unavailable and permits the same key after repair", async () => {
    const review = await (await get()).json();
    await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest" RENAME TO "InventoryRequest_hidden"');
    try { expect((await keyedCheckout(review, "missing-record")).status).toBe(500); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest_hidden" RENAME TO "InventoryRequest"'); }
    expect(await db.$queryRawUnsafe(`SELECT status::text,"ledgerRevision"::text AS revision,(SELECT "isClosed" FROM "Folio" WHERE id='folio') AS closed,(SELECT count(*)::int FROM "AuditLog") AS audits FROM "Reservation" WHERE id='stay'`)).toEqual([{ status: "CHECKED_IN", revision: "0", closed: false, audits: 0 }]);
    expect((await keyedCheckout(review, "missing-record")).status).toBe(200);
    expect(await (await keyedCheckout(review, "missing-record")).json()).toMatchObject({ replay: true });
  });
  it("supports exact recovery with revision disabled without representing fingerprints as monotonic revisions", async () => {
    const review = await (await get()).json();
    vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false");
    try {
      expect((await keyedCheckout(review, "legacy-recovery")).status).toBe(200);
      expect(await (await keyedCheckout(review, "legacy-recovery")).json()).toMatchObject({ reservationId: "stay", replay: true });
      const rows = await db.$queryRawUnsafe<Array<{ revision: string; metadata: any }>>(`SELECT r."ledgerRevision"::text AS revision,a.metadata FROM "Reservation" r JOIN "AuditLog" a ON a."entityId"=r.id AND a.action='CHECK_OUT' WHERE r.id='stay'`);
      expect(rows[0].revision).toBe("0"); expect(rows[0].metadata.acknowledgedFinancialRevision).toBeUndefined();
    } finally { vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true"); }
  });
  it("rolls back checkout and recovery record if audit or recovery storage fails", async () => {
    const review = await (await get()).json();
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT reject_checkout CHECK (action <> 'CHECK_OUT')`);
    try { expect((await keyedCheckout(review, "rollback-checkout")).status).toBe(500); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT reject_checkout'); }
    await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" ADD CONSTRAINT reject_checkout_record CHECK (operation <> 'RESERVATION_CHECK_OUT')`);
    try { expect((await keyedCheckout(review, "rollback-checkout")).status).toBe(500); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest" DROP CONSTRAINT reject_checkout_record'); }
    expect(await db.$queryRawUnsafe(`SELECT status::text,"ledgerRevision"::text AS revision,(SELECT "isClosed" FROM "Folio" WHERE id='folio') AS closed,(SELECT count(*)::int FROM "InventoryRequest") AS records,(SELECT count(*)::int FROM "AuditLog") AS audits FROM "Reservation" WHERE id='stay'`)).toEqual([{ status: "CHECKED_IN", revision: "0", closed: false, records: 0, audits: 0 }]);
    expect((await keyedCheckout(review, "rollback-checkout")).status).toBe(200);
  });
  it.each(["checkout", "writer"] as const)("permits exactly one checkout when %s keyed contender gets the lock first", async first => {
    const review = await (await get()).json();
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; });
    const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { first, acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }) };
    const invoke = (which: "checkout" | "writer") => operationContext.run(which, () => keyedCheckout(review, `race-${which}`));
    try {
      const winner = invoke(first); await locked;
      const loser = invoke(first === "checkout" ? "writer" : "checkout"); await waiting; release();
      const [a, b] = await Promise.all([winner, loser]); gate = null;
      expect(a.status).toBe(200); expect([400, 409]).toContain(b.status);
      expect(await (await invoke(first)).json()).toMatchObject({ reservationId: "stay", replay: true });
      expect([400, 409]).toContain((await invoke(first === "checkout" ? "writer" : "checkout")).status);
      expect(await db.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "InventoryRequest") AS records,(SELECT count(*)::int FROM "AuditLog" WHERE action='CHECK_OUT') AS audits`)).toEqual([{ records: 1, audits: 1 }]);
    } finally { gate = null; release(); }
  }, 15000);
  it("rejects malformed keyed input and enforces authorization on replay", async () => {
    const review = await (await get()).json();
    const body = JSON.stringify({ reservationId: "stay", allowOutstandingBalance: false, expectedFolioBalances: [{ folioId: "folio", balance: "0.00", fingerprint: review.folios[0].fingerprint }], expectedFinancialRevision: review.revision });
    const request = (headers: Record<string, string>, text = body) => checkout(new Request("http://localhost/api/check-out", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "checkout-valid", "x-expected-hotel-id": "hotel", "x-expected-actor-id": "manager", ...headers }, body: text }));
    expect((await request({ "x-idempotency-key": "different" })).status).toBe(400);
    expect((await request({ "content-type": "text/plain" })).status).toBe(400);
    expect((await request({}, "x".repeat(17000))).status).toBe(413);
    expect((await request({}, JSON.stringify({ ...JSON.parse(body), provider: "bad" }))).status).toBe(400);
    expect((await request({})).status).toBe(200);
    state.role = "OTHER"; expect((await request({})).status).toBe(403); state.role = "MANAGER";
    expect(await (await request({})).json()).toMatchObject({ replay: true });
  });
  it("serializes duplicate keyed checkout requests and supports exact replay after any conflict", async () => {
    const review = await (await get()).json();
    const results = await Promise.all([keyedCheckout(review, "same-checkout"), keyedCheckout(review, "same-checkout")]);
    expect(results.filter(r => r.status === 200).length).toBeGreaterThanOrEqual(1);
    expect(results.every(r => [200, 409].includes(r.status))).toBe(true);
    expect(await (await keyedCheckout(review, "same-checkout")).json()).toMatchObject({ replay: true, reservationId: "stay" });
    expect(await db.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "InventoryRequest") AS records,(SELECT count(*)::int FROM "AuditLog" WHERE action='CHECK_OUT') AS audits`)).toEqual([{ records: 1, audits: 1 }]);
  });
  it("binds candidate review to actor and rejects malformed cross-tenant financial links", async () => {
    const params = { params: Promise.resolve({ id: "stay" }) };
    expect((await getReview(new Request("http://localhost/api/reservations/stay/checkout-review"), params)).status).toBe(409);
    expect((await getReview(new Request("http://localhost/api/reservations/stay/checkout-review", { headers: { "x-expected-hotel-id": "hotel", "x-expected-actor-id": "other" } }), params)).status).toBe(409);
    const validReview = await (await get()).json();
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId","isClosed") VALUES ('foreign','other','guest','stay',false)`);
    expect((await get()).status).toBe(503);
    expect((await keyedCheckout(validReview, "cross-folio")).status).toBe(409);
    await db.$executeRawUnsafe(`DELETE FROM "Folio" WHERE id='foreign'`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId") VALUES ('foreign-payment','other','folio','cash',1,'COMPLETED','manager')`);
    expect((await get()).status).toBe(503);
    expect((await keyedCheckout(validReview, "cross-payment")).status).toBe(409);
    await db.$executeRawUnsafe(`DELETE FROM "Payment" WHERE id='foreign-payment'`);
    expect((await get()).status).toBe(200);
  });
  it("returns a consistent review and checks out only with its exact revision", async () => {
    const response = await get(); expect(response.status).toBe(200); const review = await response.json();
    expect(review.revision).toBe("0");
    expect((await post({ ...review, revision: "1" })).status).toBe(409);
    expect((await post(review)).status).toBe(200);
    const rows = await db.$queryRawUnsafe<Array<{ metadata: any }>>('SELECT metadata FROM "AuditLog"');
    expect(rows[0].metadata.acknowledgedFinancialRevision).toBe("0");
  });
  it("rejects a stale review after a mutation and restoration leaves identical fingerprint and balance", async () => {
    const review = await (await get()).json();
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId") VALUES ('temp','hotel','folio','cash',10,'COMPLETED','manager')`);
    await db.$executeRawUnsafe(`DELETE FROM "Payment" WHERE id='temp'`);
    const after = await (await get()).json();
    expect(after.folios).toEqual(review.folios); expect(after.revision).toBe("2");
    expect((await post(review)).status).toBe(409);
    expect((await post(after)).status).toBe(200);
  });
  it.each(["writer", "checkout"] as const)("rejects a stale competing operation when %s obtains the lock first", async first => {
    const review = await (await get()).json();
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; });
    const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { first, acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }) };
    const write = () => writerDb.$transaction(async tx => {
      const lock = "hotel-hotel-reservation-create";
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lock}))::text AS locked`;
      const folio = await tx.folio.findUnique({ where: { id_hotelId: { id: "folio", hotelId: "hotel" } }, select: { isClosed: true } });
      if (!folio || folio.isClosed) throw new Error("Folio closed");
      await tx.payment.create({ data: { id: "competing", hotelId: "hotel", folioId: "folio", paymentMethodId: "cash", amount: 10, status: "COMPLETED", cashierId: "manager" } });
    }, { isolationLevel: "Serializable" });
    const winner = first === "writer" ? write() : post(review);
    await locked;
    const loser = first === "writer" ? post(review) : write();
    await waiting; release();
    const [a, b] = await Promise.allSettled([winner, loser]); gate = null;
    expect(a.status).toBe("fulfilled");
    if (first === "writer") { expect(b.status).toBe("fulfilled"); if (b.status === "fulfilled") expect((b.value as Response).status).toBe(409); }
    else { if (a.status === "fulfilled") expect((a.value as Response).status).toBe(200); expect(b.status).toBe("rejected"); }
    const status = await db.$queryRawUnsafe<Array<{ status: string; payments: number }>>(`SELECT status::text, (SELECT count(*)::int FROM "Payment") AS payments FROM "Reservation" WHERE id='stay'`);
    expect(status[0]).toEqual(first === "writer" ? { status: "CHECKED_IN", payments: 1 } : { status: "CHECKED_OUT", payments: 0 });
  }, 15000);
  it.each(["writer", "checkout"] as const)("coordinates actual payment and checkout handlers when %s holds the lock first", async first => {
    // Exercise app-side advancement only; this illustrative payment trigger is
    // incompatible with the candidate helper and would double-increment it.
    await db.$executeRawUnsafe('ALTER TABLE "Payment" DISABLE TRIGGER fixture_payment_revision');
    try {
      if (first === "writer") {
        await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total) VALUES ('charge','folio','ROOM_CHARGE','Room',1,10,0,10)`);
      }
      const review = await (await get()).json();
      let acquired!: () => void, attempted!: () => void, release!: () => void;
      const locked = new Promise<void>(resolve => { acquired = resolve; });
      const waiting = new Promise<void>(resolve => { attempted = resolve; });
      gate = { first, acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }) };
      const pay = () => operationContext.run("writer", () => payment(new Request("http://localhost/api/payments", {
        method: "POST", headers: { "content-type": "application/json", "idempotency-key": "checkout-race-payment" },
        body: JSON.stringify({ folioId: "folio", paymentMethodId: "cash", amount: 10 }),
      })));
      const checkOut = () => operationContext.run("checkout", () => post(review));
      const winner = first === "writer" ? pay() : checkOut();
      await locked;
      const loser = first === "writer" ? checkOut() : pay();
      await waiting; release();
      const [firstResponse, secondResponse] = await Promise.all([winner, loser]);
      gate = null;
      expect(firstResponse.status).toBe(first === "writer" ? 201 : 200);
      expect([400, 409]).toContain(secondResponse.status);
      const rows = await db.$queryRawUnsafe<Array<{ status: string; payments: number; revision: string; closed: boolean }>>(`SELECT status::text, "ledgerRevision"::text AS revision, (SELECT count(*)::int FROM "Payment") AS payments, (SELECT "isClosed" FROM "Folio" WHERE id='folio') AS closed FROM "Reservation" WHERE id='stay'`);
      expect(rows[0]).toEqual(first === "writer" ? { status: "CHECKED_IN", payments: 1, revision: "2", closed: false } : { status: "CHECKED_OUT", payments: 0, revision: "1", closed: true });
      if (first === "writer") {
        expect(await (await pay()).json()).toMatchObject({ isIdempotentReplay: true });
        const fresh = await (await get()).json();
        expect(fresh.revision).toBe("2");
        expect((await post(fresh)).status).toBe(200);
      } else {
        expect([400, 409]).toContain((await pay()).status);
        const remaining = await db.$queryRawUnsafe<Array<{ count: number }>>(`SELECT count(*)::int AS count FROM "Payment"`);
        expect(remaining[0].count).toBe(0);
      }
    } finally {
      gate = null;
      await db.$executeRawUnsafe('ALTER TABLE "Payment" ENABLE TRIGGER fixture_payment_revision');
    }
  }, 15000);
  it.each(["writer", "checkout"] as const)("coordinates actual reversal and checkout handlers when %s holds the lock first", async first => {
    await db.$executeRawUnsafe('ALTER TABLE "Payment" DISABLE TRIGGER fixture_payment_revision');
    try {
      await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total) VALUES ('charge','folio','ROOM_CHARGE','Room',1,10,0,10)`);
      await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId") VALUES ('original','hotel','folio','cash',10,'COMPLETED','manager')`);
      const review = await (await get()).json();
      let acquired!: () => void, attempted!: () => void, release!: () => void;
      const locked = new Promise<void>(resolve => { acquired = resolve; });
      const waiting = new Promise<void>(resolve => { attempted = resolve; });
      gate = { first, acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }) };
      const reversal = () => operationContext.run("writer", () => reverse(new Request("http://localhost/api/payments/original/reverse", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Incorrect receipt", idempotencyKey: "checkout-reversal-race" }),
      }), { params: Promise.resolve({ id: "original" }) }));
      const checkOut = () => operationContext.run("checkout", () => post(review));
      const winner = first === "writer" ? reversal() : checkOut();
      await locked;
      const loser = first === "writer" ? checkOut() : reversal();
      await waiting; release();
      const [firstResponse, secondResponse] = await Promise.all([winner, loser]);
      gate = null;
      expect(firstResponse.status).toBe(first === "writer" ? 201 : 200);
      if (first === "writer") {
        expect(secondResponse.status).toBe(409);
        expect(await (await reversal()).json()).toMatchObject({ replay: true });
        const fresh = await (await get()).json();
        expect(fresh.revision).toBe("2");
        expect(fresh.folios[0].balance).toBe("10.00");
        expect((await post(fresh)).status).not.toBe(200);
      } else {
        // A stale serializable transaction may abort; retry is allowed on a
        // closed folio and creates debt, not an external refund.
        expect([201, 409]).toContain(secondResponse.status);
        if (secondResponse.status === 409) expect((await reversal()).status).toBe(201);
        expect(await (await reversal()).json()).toMatchObject({ replay: true, closed: true });
      }
      const rows = await db.$queryRawUnsafe<Array<{ status: string; revision: string; closed: boolean; payments: number; total: string }>>(`SELECT status::text, "ledgerRevision"::text AS revision, (SELECT "isClosed" FROM "Folio" WHERE id='folio') AS closed, (SELECT count(*)::int FROM "Payment") AS payments, (SELECT sum(amount)::text FROM "Payment") AS total FROM "Reservation" WHERE id='stay'`);
      expect(rows[0]).toEqual(first === "writer" ? { status: "CHECKED_IN", revision: "2", closed: false, payments: 2, total: "0.00" } : { status: "CHECKED_OUT", revision: "3", closed: true, payments: 2, total: "0.00" });
      const settle = () => payment(new Request("http://localhost/api/payments", {
        method: "POST", headers: { "content-type": "application/json", "idempotency-key": "race-debt-settlement" },
        body: JSON.stringify({ folioId: "folio", paymentMethodId: "cash", amount: 10, ...(first === "checkout" ? { closedFolioSettlement: { reason: "Resolve reversal debt" } } : {}) }),
      }));
      expect((await settle()).status).toBe(201);
      expect(await (await settle()).json()).toMatchObject({ isIdempotentReplay: true });
      const resolved = await db.$queryRawUnsafe<Array<{ revision: string; total: string; closed: boolean }>>(`SELECT "ledgerRevision"::text AS revision, (SELECT sum(amount)::text FROM "Payment") AS total, (SELECT "isClosed" FROM "Folio" WHERE id='folio') AS closed FROM "Reservation" WHERE id='stay'`);
      expect(resolved[0]).toEqual({ revision: first === "writer" ? "3" : "4", total: "10.00", closed: first === "checkout" });
      if (first === "writer") expect((await post(await (await get()).json())).status).toBe(200);
    } finally {
      gate = null;
      await db.$executeRawUnsafe('ALTER TABLE "Payment" ENABLE TRIGGER fixture_payment_revision');
    }
  }, 15000);
  it.each([
    ["writer", false], ["checkout", false], ["writer", true], ["checkout", true],
  ] as const)("coordinates actual room charge and checkout: first=%s, tracked=%s", async (first, tracked) => {
    await db.$executeRawUnsafe('ALTER TABLE "FolioItem" DISABLE TRIGGER fixture_item_revision');
    await db.$executeRawUnsafe('ALTER TABLE "Payment" DISABLE TRIGGER fixture_payment_revision');
    try {
      if (tracked) {
        await db.$executeRawUnsafe(`INSERT INTO "InventoryItem" (id,"hotelId",sku,name,category,unit,"currentStock","stockVersion","reorderLevel","costPerUnit","isActive") VALUES ('ingredient','hotel','sku','Ingredient','Food','pcs',10,0,0,1,true)`);
        await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel','meal',1)`);
        await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" (id,"hotelId","recipeId","inventoryItemId",quantity) VALUES ('ingredient-link','hotel','recipe','ingredient',2)`);
      }
      const review = await (await get()).json();
      let acquired!: () => void, attempted!: () => void, release!: () => void;
      const locked = new Promise<void>(resolve => { acquired = resolve; });
      const waiting = new Promise<void>(resolve => { attempted = resolve; });
      gate = { first, acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }) };
      const charge = () => operationContext.run("writer", () => roomCharge(new Request("http://localhost/api/restaurant/charge-to-room", {
        method: "POST", headers: { "content-type": "application/json", "idempotency-key": "checkout-room-charge" },
        body: JSON.stringify({ folioId: "folio", items: [{ menuItemId: "meal", quantity: 1 }] }),
      })));
      const checkOut = () => operationContext.run("checkout", () => post(review));
      const winner = first === "writer" ? charge() : checkOut();
      await locked;
      const loser = first === "writer" ? checkOut() : charge();
      await waiting; release();
      const [firstResponse, secondResponse] = await Promise.all([winner, loser]);
      gate = null;
      expect(firstResponse.status).toBe(first === "writer" ? 201 : 200);
      if (first === "writer") {
        expect(secondResponse.status).toBe(409);
        expect(await (await charge()).json()).toMatchObject({ isIdempotentReplay: true });
        const fresh = await (await get()).json();
        expect(fresh.revision).toBe("1");
        expect(fresh.folios[0].balance).toBe("10.00");
        expect((await post(fresh)).status).not.toBe(200);
      } else {
        expect([400, 409, 500]).toContain(secondResponse.status);
        if (secondResponse.status === 500) expect(await secondResponse.json()).toMatchObject({ outcome: "UNKNOWN" });
        expect((await charge()).status).toBe(400);
      }
      const rows = await db.$queryRawUnsafe<Array<{ status: string; revision: string; orders: number; lines: number }>>(`SELECT status::text, "ledgerRevision"::text AS revision, (SELECT count(*)::int FROM "Order") AS orders, (SELECT count(*)::int FROM "FolioItem") AS lines FROM "Reservation" WHERE id='stay'`);
      expect(rows[0]).toEqual(first === "writer" ? { status: "CHECKED_IN", revision: "1", orders: 1, lines: 1 } : { status: "CHECKED_OUT", revision: "1", orders: 0, lines: 0 });
      if (tracked) {
        const stock = await db.$queryRawUnsafe<Array<{ stock: string; version: number; movements: number }>>(`SELECT "currentStock"::text AS stock, "stockVersion" AS version, (SELECT count(*)::int FROM "StockMovement") AS movements FROM "InventoryItem" WHERE id='ingredient'`);
        expect(stock[0]).toEqual(first === "writer" ? { stock: "8.00", version: 1, movements: 1 } : { stock: "10.00", version: 0, movements: 0 });
      }
      if (first === "writer") {
        const paid = await payment(new Request("http://localhost/api/payments", {
          method: "POST", headers: { "content-type": "application/json", "idempotency-key": "room-charge-payment" },
          body: JSON.stringify({ folioId: "folio", paymentMethodId: "cash", amount: 10 }),
        }));
        expect(paid.status).toBe(201);
        const fresh = await (await get()).json();
        expect(fresh.revision).toBe("2");
        expect((await post(fresh)).status).toBe(200);
      }
    } finally {
      gate = null;
      await db.$executeRawUnsafe('ALTER TABLE "FolioItem" ENABLE TRIGGER fixture_item_revision');
      await db.$executeRawUnsafe('ALTER TABLE "Payment" ENABLE TRIGGER fixture_payment_revision');
    }
  }, 15000);
  it.each(["writer", "checkout"] as const)("coordinates actual extension and checkout when %s holds the lock first", async first => {
    await db.$executeRawUnsafe('ALTER TABLE "FolioItem" DISABLE TRIGGER fixture_item_revision');
    await db.$executeRawUnsafe('ALTER TABLE "Payment" DISABLE TRIGGER fixture_payment_revision');
    try {
      await db.$executeRawUnsafe(`UPDATE "Reservation" SET "checkInDate"='2030-01-01',"checkOutDate"='2030-01-02' WHERE id='stay'`);
      await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room','hotel','101','type','OCCUPIED',true)`);
      await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" (id,"reservationId","hotelId","roomId",rate) VALUES ('assignment','stay','hotel','room',10)`);
      const review = await (await get()).json();
      let acquired!: () => void, attempted!: () => void, release!: () => void;
      const locked = new Promise<void>(resolve => { acquired = resolve; });
      const waiting = new Promise<void>(resolve => { attempted = resolve; });
      gate = { first, acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }) };
      const extension = () => operationContext.run("writer", () => extend(new Request("http://localhost/api/reservations/stay/extend", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ checkOutDate: "2030-01-03T00:00:00.000Z" }),
      }), { params: Promise.resolve({ id: "stay" }) }));
      const checkOut = () => operationContext.run("checkout", () => post(review));
      const winner = first === "writer" ? extension() : checkOut();
      await locked;
      const loser = first === "writer" ? checkOut() : extension();
      await waiting; release();
      const [firstResponse, secondResponse] = await Promise.all([winner, loser]);
      gate = null;
      expect(firstResponse.status).toBe(200);
      if (first === "writer") {
        expect(secondResponse.status).toBe(409);
        expect((await extension()).status).toBe(409);
        const fresh = await (await get()).json();
        expect(fresh.revision).toBe("1"); expect(fresh.folios[0].balance).toBe("10.00");
        expect((await post(fresh)).status).not.toBe(200);
        expect((await payment(new Request("http://localhost/api/payments", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "extension-payment" }, body: JSON.stringify({ folioId: "folio", paymentMethodId: "cash", amount: 10 }) }))).status).toBe(201);
        expect((await post(await (await get()).json())).status).toBe(200);
      } else {
        expect([400, 409]).toContain(secondResponse.status);
        expect((await extension()).status).toBe(400);
      }
      const rows = await db.$queryRawUnsafe<Array<{ status: string; revision: string; extensions: number; lines: number; room: string; tasks: number }>>(`SELECT status::text, "ledgerRevision"::text AS revision, (SELECT count(*)::int FROM "ReservationExtension") AS extensions, (SELECT count(*)::int FROM "FolioItem") AS lines, (SELECT status::text FROM "Room" WHERE id='room') AS room, (SELECT count(*)::int FROM "HousekeepingTask") AS tasks FROM "Reservation" WHERE id='stay'`);
      expect(rows[0]).toEqual(first === "writer" ? { status: "CHECKED_OUT", revision: "3", extensions: 1, lines: 1, room: "DIRTY", tasks: 1 } : { status: "CHECKED_OUT", revision: "1", extensions: 0, lines: 0, room: "DIRTY", tasks: 1 });
    } finally {
      gate = null;
      await db.$executeRawUnsafe('ALTER TABLE "FolioItem" ENABLE TRIGGER fixture_item_revision');
      await db.$executeRawUnsafe('ALTER TABLE "Payment" ENABLE TRIGGER fixture_payment_revision');
    }
  }, 15000);
  it("protects a multi-room frozen-price stay through check-in, extension, settlement and checkout", async () => {
    await db.$executeRawUnsafe('ALTER TABLE "FolioItem" DISABLE TRIGGER fixture_item_revision');
    await db.$executeRawUnsafe('ALTER TABLE "Payment" DISABLE TRIGGER fixture_payment_revision');
    try {
      await db.$executeRawUnsafe(`DELETE FROM "Folio" WHERE id='folio'`);
      await db.$executeRawUnsafe(`UPDATE "Reservation" SET status='CONFIRMED',"checkInDate"='2030-01-01',"checkOutDate"='2030-01-02',discount=0 WHERE id='stay'`);
      await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName") VALUES ('foreign-guest','other','Foreign')`);
      await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room-1','hotel','101','type','AVAILABLE',true),('room-2','hotel','102','type','AVAILABLE',true),('foreign-room','other','Secret','type','AVAILABLE',true)`);
      await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" (id,"reservationId","hotelId","roomId",rate) VALUES ('rr-1','stay','hotel','room-1',10),('rr-2','stay','hotel','room-2',20)`);
      await db.$executeRawUnsafe(`INSERT INTO "ReservationPriceSnapshot" (id,"hotelId","reservationId",version,currency,nights,"pricingModel","nightlyRate","roomTotal","mealsTotal","extrasTotal","adjustmentsTotal","discountTotal","taxTotal","grandTotal",adults,children,"extraBeds","createdById",breakdown) VALUES ('snapshot','hotel','stay',1,'KES',1,'LEGACY_BASE_RATE',30,30,5,0,0,0,0,35,2,0,0,'manager',$1::jsonb)`, JSON.stringify({ lines: [{ kind: 'MEAL', label: 'Meal', amount: 5, quantity: 1, unitPrice: 5 }] }));
      const arrive = () => checkIn(new Request("http://localhost/api/check-in", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reservationId: "stay", amountPaid: 20, paymentMethodId: "cash" }) }));
      const repriceStay = () => reprice(new Request("http://localhost/api/reservations/stay/reprice", { method: "POST", headers: { "content-type": "application/json" }, body: '{}' }), { params: Promise.resolve({ id: "stay" }) });
      const changes = [
        [`UPDATE "ReservationRoom" SET rate='NaN' WHERE id='rr-1'`, `UPDATE "ReservationRoom" SET rate=10 WHERE id='rr-1'`],
        [`UPDATE "ReservationPriceSnapshot" SET "grandTotal"='NaN' WHERE id='snapshot'`, `UPDATE "ReservationPriceSnapshot" SET "grandTotal"=35 WHERE id='snapshot'`],
        [`UPDATE "ReservationPriceSnapshot" SET "hotelId"='other' WHERE id='snapshot'`, `UPDATE "ReservationPriceSnapshot" SET "hotelId"='hotel' WHERE id='snapshot'`],
        [`UPDATE "Reservation" SET "guestId"='foreign-guest' WHERE id='stay'`, `UPDATE "Reservation" SET "guestId"='guest' WHERE id='stay'`],
        [`UPDATE "ReservationRoom" SET "hotelId"='other' WHERE id='rr-1'`, `UPDATE "ReservationRoom" SET "hotelId"='hotel' WHERE id='rr-1'`],
        [`UPDATE "ReservationRoom" SET "roomId"='foreign-room' WHERE id='rr-1'`, `UPDATE "ReservationRoom" SET "roomId"='room-1' WHERE id='rr-1'`],
        [`UPDATE "ReservationRoom" SET "roomId"='room-2' WHERE id='rr-1'`, `UPDATE "ReservationRoom" SET "roomId"='room-1' WHERE id='rr-1'`],
        [`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId") VALUES ('foreign-folio','other','foreign-guest','stay')`, `DELETE FROM "Folio" WHERE id='foreign-folio'`],
      ];
      for (const [corrupt, repair] of changes) {
        await db.$executeRawUnsafe(corrupt); expect((await arrive()).status, corrupt).toBe(409);
        const repriced = await repriceStay(); expect(repriced.status, corrupt).toBe(409); expect(await repriced.json()).toMatchObject({ code: 'INVALID_STAY_FINANCIAL_INPUT' });
        expect(await db.$queryRawUnsafe(`SELECT status::text,"ledgerRevision"::text AS revision,(SELECT count(*)::int FROM "FolioItem") AS lines,(SELECT count(*)::int FROM "Payment") AS payments,(SELECT count(*)::int FROM "AuditLog") AS audits FROM "Reservation" WHERE id='stay'`)).toEqual([{ status: 'CONFIRMED', revision: '0', lines: 0, payments: 0, audits: 0 }]);
        await db.$executeRawUnsafe(repair);
      }
      for (const line of [{ kind: 'MEAL', label: 'Meal', amount: 5, quantity: 1, unitPrice: null }, { kind: 'MEAL', label: 'Meal', amount: 5, quantity: 1.5, unitPrice: 5 }]) {
        await db.$executeRawUnsafe(`UPDATE "ReservationPriceSnapshot" SET breakdown=$1::jsonb WHERE id='snapshot'`, JSON.stringify({ lines: [line] }));
        expect((await arrive()).status).toBe(409);
        expect(await db.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "Folio") AS folios,(SELECT count(*)::int FROM "FolioItem") AS lines,(SELECT "ledgerRevision"::text FROM "Reservation" WHERE id='stay') AS revision`)).toEqual([{ folios: 0, lines: 0, revision: '0' }]);
      }
      await db.$executeRawUnsafe(`UPDATE "ReservationPriceSnapshot" SET breakdown=$1::jsonb WHERE id='snapshot'`, JSON.stringify({ lines: [{ kind: 'MEAL', label: 'Meal', amount: 5, quantity: 1, unitPrice: 5 }] }));
      const checked = await arrive(); expect(checked.status).toBe(201); const checkedBody = await checked.json();
      expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS lines,sum(total)::text AS total FROM "FolioItem"`)).toEqual([{ lines: 3, total: '35.00' }]);
      expect(await db.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS revision FROM "Reservation" WHERE id='stay'`)).toEqual([{ revision: '1' }]);
      const extension = () => extend(new Request("http://localhost/api/reservations/stay/extend", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ checkOutDate: "2030-01-03T00:00:00.000Z" }) }), { params: Promise.resolve({ id: "stay" }) });
      await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total='NaN' WHERE "folioId"=$1 AND type='ROOM_CHARGE'`, checkedBody.folioId);
      vi.stubEnv('FINANCIAL_REVISIONS_ENABLED', 'false'); expect((await extension()).status).toBe(409); vi.stubEnv('FINANCIAL_REVISIONS_ENABLED', 'true');
      await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total="unitPrice" WHERE "folioId"=$1 AND type='ROOM_CHARGE'`, checkedBody.folioId);
      await db.$executeRawUnsafe(`UPDATE "Payment" SET "paymentMethodId"='missing' WHERE "folioId"=$1`, checkedBody.folioId);
      expect((await extension()).status).toBe(409);
      await db.$executeRawUnsafe(`UPDATE "Payment" SET "paymentMethodId"='cash' WHERE "folioId"=$1`, checkedBody.folioId);
      await db.$executeRawUnsafe(`UPDATE "Payment" SET amount='NaN' WHERE "folioId"=$1`, checkedBody.folioId);
      expect((await extension()).status).toBe(409);
      await db.$executeRawUnsafe(`UPDATE "Payment" SET amount=20 WHERE "folioId"=$1`, checkedBody.folioId);
      await db.$executeRawUnsafe(`UPDATE "ReservationRoom" SET rate='NaN' WHERE id='rr-2'`);
      expect((await extension()).status).toBe(409);
      await db.$executeRawUnsafe(`UPDATE "ReservationRoom" SET rate=20 WHERE id='rr-2'`);
      expect(await db.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS revision,(SELECT count(*)::int FROM "ReservationExtension") AS extensions,(SELECT count(*)::int FROM "FolioItem") AS lines FROM "Reservation" WHERE id='stay'`)).toEqual([{ revision: '1', extensions: 0, lines: 3 }]);
      const extended = await extension(); expect(extended.status).toBe(200); expect(await extended.json()).toMatchObject({ additionalCharge: 30, balance: 45 });
      const paid = await payment(new Request("http://localhost/api/payments", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "full-stay-payment" }, body: JSON.stringify({ folioId: checkedBody.folioId, paymentMethodId: "cash", amount: 45 }) })); expect(paid.status).toBe(201);
      const review = await (await get()).json(); expect(review.revision).toBe('3'); expect(review.folios[0].balance).toBe('0.00');
      expect((await keyedCheckout(review, 'full-stay-checkout')).status).toBe(200);
      expect(await db.$queryRawUnsafe(`SELECT status::text,"ledgerRevision"::text AS revision,(SELECT "isClosed" FROM "Folio" WHERE id=$1) AS closed,(SELECT count(*)::int FROM "HousekeepingTask") AS tasks FROM "Reservation" WHERE id='stay'`, checkedBody.folioId)).toEqual([{ status: 'CHECKED_OUT', revision: '4', closed: true, tasks: 2 }]);
    } finally {
      await db.$executeRawUnsafe('ALTER TABLE "FolioItem" ENABLE TRIGGER fixture_item_revision');
      await db.$executeRawUnsafe('ALTER TABLE "Payment" ENABLE TRIGGER fixture_payment_revision');
    }
  });
  it("checks in once with one revision for charges and payment, and rolls back a failed audit", async () => {
    await db.$executeRawUnsafe('ALTER TABLE "FolioItem" DISABLE TRIGGER fixture_item_revision');
    await db.$executeRawUnsafe('ALTER TABLE "Payment" DISABLE TRIGGER fixture_payment_revision');
    try {
      await db.$executeRawUnsafe(`DELETE FROM "Folio" WHERE id='folio'`);
      await db.$executeRawUnsafe(`UPDATE "Reservation" SET status='CONFIRMED',"checkInDate"='2030-01-01',"checkOutDate"='2030-01-02' WHERE id='stay'`);
      await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room','hotel','101','type','AVAILABLE',true)`);
      await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" (id,"reservationId","hotelId","roomId",rate) VALUES ('assignment','stay','hotel','room',10)`);
      const arrive = () => checkIn(new Request("http://localhost/api/check-in", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reservationId: "stay", amountPaid: 10, paymentMethodId: "cash" }) }));
      await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT reject_checkin CHECK (action <> 'CHECK_IN')`);
      try { expect((await arrive()).status).toBe(500); }
      finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT reject_checkin'); }
      const state = () => db.$queryRawUnsafe<Array<{ status: string; revision: string; room: string; folios: number; lines: number; payments: number }>>(`SELECT status::text, "ledgerRevision"::text AS revision, (SELECT status::text FROM "Room" WHERE id='room') AS room, (SELECT count(*)::int FROM "Folio") AS folios, (SELECT count(*)::int FROM "FolioItem") AS lines, (SELECT count(*)::int FROM "Payment") AS payments FROM "Reservation" WHERE id='stay'`);
      expect((await state())[0]).toEqual({ status: "CONFIRMED", revision: "0", room: "AVAILABLE", folios: 0, lines: 0, payments: 0 });
      const attempts = await Promise.all([arrive(), arrive()]);
      expect(attempts.filter(response => response.status === 201)).toHaveLength(1);
      expect(attempts.some(response => response.status === 400 || response.status === 409)).toBe(true);
      expect((await arrive()).status).toBe(400);
      expect((await state())[0]).toEqual({ status: "CHECKED_IN", revision: "1", room: "OCCUPIED", folios: 1, lines: 1, payments: 1 });
    } finally {
      await db.$executeRawUnsafe('ALTER TABLE "FolioItem" ENABLE TRIGGER fixture_item_revision');
      await db.$executeRawUnsafe('ALTER TABLE "Payment" ENABLE TRIGGER fixture_payment_revision');
    }
  });
  it.each(["checkout", "writer"] as const)("coordinates real check-in and archive with %s acquiring the hotel lock first", async first => {
    await db.$executeRawUnsafe('ALTER TABLE "FolioItem" DISABLE TRIGGER fixture_item_revision');
    await db.$executeRawUnsafe('ALTER TABLE "Payment" DISABLE TRIGGER fixture_payment_revision');
    try {
      await db.$executeRawUnsafe(`DELETE FROM "Folio" WHERE id='folio'`);
      await db.$executeRawUnsafe(`UPDATE "Reservation" SET status='CONFIRMED',"checkInDate"='2030-01-01',"checkOutDate"='2030-01-02' WHERE id='stay'`);
      await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room','hotel','101','type','AVAILABLE',true)`);
      await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" (id,"reservationId","hotelId","roomId",rate) VALUES ('assignment','stay','hotel','room',10)`);
      const arrive = () => operationContext.run("checkout", () => checkIn(new Request("http://localhost/api/check-in", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reservationId: "stay" }) })));
      const archive = () => operationContext.run("writer", () => archiveGuest(new Request("http://localhost/api/guests/guest", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ isArchived: true }) }), { params: Promise.resolve({ id: "guest" }) }));
      let acquired!: () => void, attempted!: () => void, release!: () => void;
      const locked = new Promise<void>(resolve => { acquired = resolve; });
      const waiting = new Promise<void>(resolve => { attempted = resolve; });
      gate = { first, acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }) };
      const winner = first === "checkout" ? arrive() : archive();
      await locked;
      const loser = first === "checkout" ? archive() : arrive();
      await waiting; release();
      const [a, b] = await Promise.all([winner, loser]); gate = null;
      expect(first === "checkout" ? a.status : b.status).toBe(201);
      expect(first === "writer" ? a.status : b.status).toBe(409);
      expect((await archive()).status).toBe(409);
      const rows = await db.$queryRawUnsafe<Array<{ archived: boolean; status: string; room: string; folios: number; audits: number }>>(`SELECT (SELECT "isArchived" FROM "Guest" WHERE id='guest') AS archived, status::text, (SELECT status::text FROM "Room" WHERE id='room') AS room, (SELECT count(*)::int FROM "Folio") AS folios, (SELECT count(*)::int FROM "AuditLog" WHERE action='GUEST_ARCHIVED') AS audits FROM "Reservation" WHERE id='stay'`);
      expect(rows[0]).toEqual({ archived: false, status: "CHECKED_IN", room: "OCCUPIED", folios: 1, audits: 0 });
    } finally {
      gate = null;
      await db.$executeRawUnsafe('ALTER TABLE "FolioItem" ENABLE TRIGGER fixture_item_revision');
      await db.$executeRawUnsafe('ALTER TABLE "Payment" ENABLE TRIGGER fixture_payment_revision');
    }
  }, 20000);
  it.each(["checkout", "writer"] as const)("coordinates check-in and a keyed maintenance room hold when %s gets the hotel lock first", async first => {
    await db.$executeRawUnsafe('ALTER TABLE "FolioItem" DISABLE TRIGGER fixture_item_revision');
    try {
      await db.$executeRawUnsafe(`DELETE FROM "Folio" WHERE id='folio'`);
      await db.$executeRawUnsafe(`UPDATE "Reservation" SET status='CONFIRMED',"checkInDate"='2030-01-01',"checkOutDate"='2030-01-02' WHERE id='stay'`);
      await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room','hotel','101','type','AVAILABLE',true)`);
      await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" (id,"reservationId","hotelId","roomId",rate) VALUES ('assignment','stay','hotel','room',10)`);
      const arrive = () => operationContext.run("checkout", () => checkIn(new Request("http://localhost/api/check-in", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reservationId: "stay" }) })));
      const hold = () => operationContext.run("writer", () => createMaintenance(new Request("http://localhost/api/maintenance", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "hold-room-checkin" }, body: JSON.stringify({ title: "Leak", roomId: "room", takeOutOfService: true }) })));
      let acquired!: () => void, attempted!: () => void, release!: () => void;
      const locked = new Promise<void>(resolve => { acquired = resolve; });
      const waiting = new Promise<void>(resolve => { attempted = resolve; });
      gate = { first, acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }) };
      const winner = first === "checkout" ? arrive() : hold(); await locked;
      const loser = first === "checkout" ? hold() : arrive(); await waiting; release();
      const [a, b] = await Promise.all([winner, loser]); gate = null;
      expect(a.status).toBe(201); expect([400, 409]).toContain(b.status);
      if (first === "checkout") expect((await hold()).status).toBe(409);
      else { expect([400, 409]).toContain((await arrive()).status); expect((await hold()).status).toBe(200); }
      const rows = await db.$queryRawUnsafe<Array<{ status: string; room: string; folios: number; tickets: number; audits: number }>>(`SELECT status::text, (SELECT status::text FROM "Room" WHERE id='room') AS room, (SELECT count(*)::int FROM "Folio") AS folios, (SELECT count(*)::int FROM "MaintenanceTicket") AS tickets, (SELECT count(*)::int FROM "AuditLog" WHERE action='MAINTENANCE_CREATED') AS audits FROM "Reservation" WHERE id='stay'`);
      expect(rows[0]).toEqual(first === "checkout" ? { status: "CHECKED_IN", room: "OCCUPIED", folios: 1, tickets: 0, audits: 0 } : { status: "CONFIRMED", room: "MAINTENANCE", folios: 0, tickets: 1, audits: 1 });
    } finally { gate = null; await db.$executeRawUnsafe('ALTER TABLE "FolioItem" ENABLE TRIGGER fixture_item_revision'); }
  }, 20000);
  it("rejects check-in of a legacy archived guest without changing the stay", async () => {
    await db.$executeRawUnsafe(`DELETE FROM "Folio" WHERE id='folio'`);
    await db.$executeRawUnsafe(`UPDATE "Reservation" SET status='CONFIRMED' WHERE id='stay'`);
    await db.$executeRawUnsafe(`UPDATE "Guest" SET "isArchived"=true WHERE id='guest'`);
    const response = await checkIn(new Request("http://localhost/api/check-in", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reservationId: "stay" }) }));
    expect(response.status).toBe(409);
    expect(await db.folio.count()).toBe(0);
    expect((await db.$queryRawUnsafe<Array<{ status: string; revision: string }>>(`SELECT status::text, "ledgerRevision"::text AS revision FROM "Reservation" WHERE id='stay'`))[0]).toEqual({ status: "CONFIRMED", revision: "0" });
  });

  it("rolls back extension, revision and dates on audit failure and permits a clean retry", async () => {
    await db.$executeRawUnsafe('ALTER TABLE "FolioItem" DISABLE TRIGGER fixture_item_revision');
    try {
      await db.$executeRawUnsafe(`UPDATE "Reservation" SET "checkInDate"='2030-01-01',"checkOutDate"='2030-01-02' WHERE id='stay'`);
      await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room','hotel','101','type','OCCUPIED',true)`);
      await db.$executeRawUnsafe(`INSERT INTO "ReservationRoom" (id,"reservationId","hotelId","roomId",rate) VALUES ('assignment','stay','hotel','room',10)`);
      const extension = () => extend(new Request("http://localhost/api/reservations/stay/extend", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ checkOutDate: "2030-01-03T00:00:00.000Z" }) }), { params: Promise.resolve({ id: "stay" }) });
      await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT reject_extension CHECK (action <> 'RESERVATION_EXTENDED')`);
      try { expect((await extension()).status).toBe(500); }
      finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT reject_extension'); }
      const state = () => db.$queryRawUnsafe<Array<{ revision: string; date: Date; extensions: number; lines: number }>>(`SELECT "ledgerRevision"::text AS revision, "checkOutDate" AS date, (SELECT count(*)::int FROM "ReservationExtension") AS extensions, (SELECT count(*)::int FROM "FolioItem") AS lines FROM "Reservation" WHERE id='stay'`);
      expect((await state())[0]).toEqual({ revision: "0", date: new Date("2030-01-02T00:00:00.000Z"), extensions: 0, lines: 0 });
      expect((await extension()).status).toBe(200);
      expect((await extension()).status).toBe(409);
      expect((await state())[0]).toEqual({ revision: "1", date: new Date("2030-01-03T00:00:00.000Z"), extensions: 1, lines: 1 });
    } finally { await db.$executeRawUnsafe('ALTER TABLE "FolioItem" ENABLE TRIGGER fixture_item_revision'); }
  });
  it("rolls back room charge, stock and revision when ingredients are insufficient, then retries safely", async () => {
    await db.$executeRawUnsafe('ALTER TABLE "FolioItem" DISABLE TRIGGER fixture_item_revision');
    try {
      await db.$executeRawUnsafe(`INSERT INTO "InventoryItem" (id,"hotelId",sku,name,category,unit,"currentStock","stockVersion","reorderLevel","costPerUnit","isActive") VALUES ('ingredient','hotel','sku','Ingredient','Food','pcs',1,0,0,1,true)`);
      await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel','meal',1)`);
      await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" (id,"hotelId","recipeId","inventoryItemId",quantity) VALUES ('ingredient-link','hotel','recipe','ingredient',2)`);
      await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId","categoryId",name,price,"isActive") VALUES ('drink','hotel','category','Drink',5,true)`);
      const charge = () => roomCharge(new Request("http://localhost/api/restaurant/charge-to-room", {
        method: "POST", headers: { "content-type": "application/json", "idempotency-key": "room-stock-retry" },
        body: JSON.stringify({ folioId: "folio", items: [{ menuItemId: "meal", quantity: 1 }, { menuItemId: "drink", quantity: 1 }] }),
      }));
      expect((await charge()).status).toBe(400);
      const state = () => db.$queryRawUnsafe<Array<{ revision: string; stock: string; orders: number; lines: number; movements: number }>>(`SELECT "ledgerRevision"::text AS revision, (SELECT "currentStock"::text FROM "InventoryItem" WHERE id='ingredient') AS stock, (SELECT count(*)::int FROM "Order") AS orders, (SELECT count(*)::int FROM "FolioItem") AS lines, (SELECT count(*)::int FROM "StockMovement") AS movements FROM "Reservation" WHERE id='stay'`);
      expect((await state())[0]).toEqual({ revision: "0", stock: "1.00", orders: 0, lines: 0, movements: 0 });
      await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"=3 WHERE id='ingredient'`);
      expect((await charge()).status).toBe(201);
      expect(await (await charge()).json()).toMatchObject({ isIdempotentReplay: true });
      expect((await state())[0]).toEqual({ revision: "1", stock: "1.00", orders: 1, lines: 2, movements: 1 });
    } finally { await db.$executeRawUnsafe('ALTER TABLE "FolioItem" ENABLE TRIGGER fixture_item_revision'); }
  });
  it("advances once per committed transaction under concurrent writers, without lost revisions", async () => {
    await Promise.all(Array.from({ length: 12 }, () => db.$transaction(async tx => {
      await advanceFinancialRevisionForFolio(tx, "hotel", "folio");
    }, { isolationLevel: "ReadCommitted", timeout: 15_000 })));
    const rows = await db.$queryRawUnsafe<Array<{ rev: string }>>(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay'`);
    expect(rows[0].rev).toBe("12");
  });
  it("rolls revision back on failure, rejects cross-tenant updates, and skips reservationless folios", async () => {
    await expect(db.$transaction(async tx => { await advanceFinancialRevision(tx, "hotel", "stay"); throw new Error("audit failure"); })).rejects.toThrow("audit failure");
    await expect(db.$transaction(tx => advanceFinancialRevisionForFolio(tx, "other", "folio"))).rejects.toThrow("folio not found");
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId","isClosed") VALUES ('walkin','hotel','guest',NULL,true)`);
    await db.$transaction(tx => advanceFinancialRevisionForFolio(tx, "hotel", "walkin"));
    const rows = await db.$queryRawUnsafe<Array<{ rev: string }>>(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay'`);
    expect(rows[0].rev).toBe("0");
  });
  it("returns 404 across hotels and fails closed if schema is missing", async () => {
    state.hotelId = "other"; expect((await get()).status).toBe(404); state.hotelId = "hotel";
    await db.$executeRawUnsafe('ALTER TABLE "Reservation" RENAME COLUMN "ledgerRevision" TO "missingRevision"');
    try { expect((await get()).status).toBe(503); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "Reservation" RENAME COLUMN "missingRevision" TO "ledgerRevision"'); }
  });
});
