// @vitest-environment jsdom
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import FolioModal from "@/components/frontdesk/FolioModal";
const state = vi.hoisted(() => ({ db: null as any, hotelId: "hotel", userId: "manager", role: "MANAGER" }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/authz", async () => {
  const { NextResponse } = await import("next/server");
  return { getTenantFromRoute: async () => state, requireRole: (role: string, roles: string[]) => roles.includes(role) ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 }), requireModule: async () => null, ROLE_GROUPS: { GUEST_STAYS: ["MANAGER"], MANAGEMENT: ["MANAGER"], ACCOMMODATION_PAYMENTS: ["MANAGER"], PAYMENT_OPERATIONS: ["MANAGER"] } };
});
vi.mock("@/lib/restaurant-dashboard", () => ({ getRestaurantPaymentMethods: async () => [] }));
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `checkout_journey_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let checkout: typeof import("@/app/api/check-out/route").POST;
let review: typeof import("@/proposals/financial-engine/checkout-review-handler").GET;
let folio: typeof import("@/app/api/folios/[id]/route").GET;
let methods: typeof import("@/app/api/payment-methods/route").GET;
let mode: "lost" | "invalid" | "bad-math";
let requests: Array<{ body: string; key: string | null }>;
const storageKey = "hms:pending-mutation:v1:hotel:manager";
const props = { activeTenantId: "hotel", activeUserId: "manager", folioId: "folio", reservationId: "stay", canCheckout: true, canOverrideBalance: true, financialRevisionsEnabled: true, onClose: vi.fn(), onDone: vi.fn() };
beforeAll(async () => {
  if (!enabled) return;
  vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true");
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try { const rows = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`; if (path.resolve(rows[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database"); await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); } finally { await admin.$disconnect(); }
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
  state.db = db;
  checkout = (await import("@/app/api/check-out/route")).POST;
  review = (await import("@/proposals/financial-engine/checkout-review-handler")).GET;
  folio = (await import("@/app/api/folios/[id]/route")).GET;
  methods = (await import("@/app/api/payment-methods/route")).GET;
}, 30000);
beforeEach(async () => {
  if (!enabled) return;
  state.hotelId = "hotel"; state.userId = "manager"; state.role = "MANAGER"; mode = "lost"; requests = [];
  localStorage.clear(); sessionStorage.clear(); props.onDone.mockClear(); props.onClose.mockClear();
  await db.$executeRawUnsafe('TRUNCATE "InventoryRequest", "AuditLog", "HousekeepingTask", "MaintenanceTicket", "ReservationPriceSnapshot", "ReservationExtension", "Room", "OrderItem", "Order", "StockMovement", "RecipeIngredient", "InventoryItem", "Recipe", "MenuItem", "Guest", "FolioItem", "Payment", "PaymentMethod", "Folio", "ReservationRoom", "Reservation"');
  await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName") VALUES ('guest','hotel','Guest')`);
  await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,"createdById") VALUES ('stay','hotel','R-1','guest',now(),now(),'CHECKED_IN','WALK_IN',1,0,'manager')`);
  await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId","isClosed") VALUES ('folio','hotel','guest','stay',false)`);
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, fn: (lock: unknown) => Promise<unknown>) => fn({}) } });
  vi.stubGlobal("confirm", () => true);
  let first = true;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const req = new Request(`http://localhost${url}`, init);
    if (url === "/api/folios/folio") return await folio(req, { params: Promise.resolve({ id: "folio" }) });
    if (url === "/api/payment-methods") return await methods(req);
    if (url === "/api/reservations/stay/checkout-review") return await review(req, { params: Promise.resolve({ id: "stay" }) });
    if (url === "/api/check-out") {
      requests.push({ body: init?.body as string, key: req.headers.get("idempotency-key") });
      const response = await checkout(req);
      if (first) {
        first = false;
        if (mode === "lost") throw new TypeError("Lost committed response");
        if (mode === "bad-math") { const body = await response.json(); return new Response(JSON.stringify({ ...body, balance: 1 }), { status: 200, headers: { "content-type": "application/json" } }); }
        return new Response(JSON.stringify({ ok: true, reservationId: "wrong" }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return response;
    }
    throw new Error("Unexpected request");
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
afterAll(async () => { vi.unstubAllEnvs(); if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
function view() { return render(<DurableMutationProvider hotelId="hotel" actorId="manager"><FolioModal {...props} /></DurableMutationProvider>); }
describe.skipIf(!enabled)("checkout UI recovery through actual checkout and native fixture", () => {
  it("recovers a committed checkout after its response is lost with identical review and key", async () => {
    const first = view(); await screen.findByText(/financial revision were read together/);
    fireEvent.click(screen.getByRole("button", { name: "Complete Checkout" }));
    await waitFor(() => expect(localStorage.getItem(storageKey)).not.toBeNull());
    await waitFor(() => expect(requests).toHaveLength(1));
    await screen.findByText(/Lost committed response/);
    expect(props.onClose).not.toHaveBeenCalled(); first.unmount(); view();
    fireEvent.click(await screen.findByRole("button", { name: "Retry saved request" }));
    await waitFor(() => expect(localStorage.getItem(storageKey)).toBeNull());
    expect(requests).toHaveLength(2); expect(requests[1]).toEqual(requests[0]);
    expect(await db.$queryRawUnsafe(`SELECT status::text,"ledgerRevision"::text AS revision,(SELECT "isClosed" FROM "Folio" WHERE id='folio') AS closed,(SELECT count(*)::int FROM "InventoryRequest") AS records,(SELECT count(*)::int FROM "AuditLog" WHERE action='CHECK_OUT') AS audits FROM "Reservation" WHERE id='stay'`)).toEqual([{ status: "CHECKED_OUT", revision: "1", closed: true, records: 1, audits: 1 }]);
  });
  it("does not send checkout when cross-tab coordination or local recovery storage is unavailable", async () => {
    Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
    const first = view(); await screen.findByText(/financial revision were read together/);
    fireEvent.click(screen.getByRole("button", { name: "Complete Checkout" }));
    expect(await screen.findByText(/cannot safely coordinate recovery/)).toBeTruthy();
    expect(requests).toHaveLength(0); first.unmount();
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, fn: (lock: unknown) => Promise<unknown>) => fn({}) } });
    view(); await screen.findByText(/financial revision were read together/);
    const fail = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Recovery storage unavailable"); });
    try {
      fireEvent.click(screen.getByRole("button", { name: "Complete Checkout" }));
      expect(await screen.findByText(/Recovery storage unavailable/)).toBeTruthy();
      expect(requests).toHaveLength(0);
      expect(await db.$queryRawUnsafe(`SELECT status::text FROM "Reservation" WHERE id='stay'`)).toEqual([{ status: "CHECKED_IN" }]);
    } finally { fail.mockRestore(); }
  });
  it("retains a lost checkout while audit acknowledgement is inconsistent and recovers once evidence is restored", async () => {
    view(); await screen.findByText(/financial revision were read together/);
    fireEvent.click(screen.getByRole("button", { name: "Complete Checkout" }));
    await screen.findByText(/Lost committed response/);
    const rows = await db.$queryRawUnsafe<Array<{ metadata: unknown }>>(`SELECT metadata FROM "AuditLog" WHERE action='CHECK_OUT'`);
    await db.$executeRawUnsafe(`UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{acknowledgedFolioBalances,0,fingerprint}','"damaged"') WHERE action='CHECK_OUT'`);
    fireEvent.click(screen.getByRole("button", { name: "Retry saved request" }));
    await screen.findByText(/Recorded checkout evidence is inconsistent/);
    expect(localStorage.getItem(storageKey)).not.toBeNull(); expect(requests).toHaveLength(2);
    await db.$executeRawUnsafe(`UPDATE "AuditLog" SET metadata=$1::jsonb WHERE action='CHECK_OUT'`, JSON.stringify(rows[0].metadata));
    fireEvent.click(screen.getByRole("button", { name: "Retry saved request" }));
    await waitFor(() => expect(localStorage.getItem(storageKey)).toBeNull());
    expect(requests).toHaveLength(3); expect(requests[1]).toEqual(requests[0]); expect(requests[2]).toEqual(requests[0]);
    expect(await db.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "AuditLog") AS audits,(SELECT count(*)::int FROM "InventoryRequest") AS requests`)).toEqual([{ audits:1, requests:1 }]);
  });
  it("retains a successful response whose financial arithmetic disagrees with the review", async () => {
    mode = "bad-math"; view(); await screen.findByText(/financial revision were read together/);
    fireEvent.click(screen.getByRole("button", { name: "Complete Checkout" }));
    await screen.findByText(/Unrecognized checkout response/);
    expect(localStorage.getItem(storageKey)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry saved request" }));
    await waitFor(() => expect(localStorage.getItem(storageKey)).toBeNull());
    expect(requests).toHaveLength(2); expect(requests[1]).toEqual(requests[0]);
  });
  it("preserves an invalid success response until the exact server replay is verified", async () => {
    mode = "invalid"; view(); await screen.findByText(/financial revision were read together/);
    fireEvent.click(screen.getByRole("button", { name: "Complete Checkout" }));
    await screen.findByText(/Unrecognized checkout response/);
    expect(localStorage.getItem(storageKey)).not.toBeNull(); expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Retry saved request" }));
    await waitFor(() => expect(localStorage.getItem(storageKey)).toBeNull());
    expect(requests).toHaveLength(2); expect(requests[1]).toEqual(requests[0]);
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "AuditLog" WHERE action='CHECK_OUT'`)).toEqual([{ count: 1 }]);
  });
});
