import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import type { TenantContext } from "@/lib/tenant-context";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Opt-in only: real Prisma native query engine + isolated local PostgreSQL,
// but deliberately handwritten tables, no migrations and mocked auth.
vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ client: null as any, hotelId: "hotel-a", userId: "manager", role: "MANAGER", moduleBlocked: false }));
vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.userId, role: state.role }),
  requireRole: (role: string, allowed: string[]) => allowed.includes(role) ? null : new Response("Forbidden", { status: 403 }),
  requireModule: async () => state.moduleBlocked ? new Response("Module unavailable", { status: 403 }) : null, ROLE_GROUPS: { ACCOMMODATION_PAYMENTS: ["MANAGER", "CASHIER"], MANAGEMENT: ["MANAGER"] },
}));
vi.mock("@/lib/prisma", () => ({ prisma: state.client }));
const schema = `financial_fixture_${randomBytes(8).toString("hex")}`;
const active = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const operationContext = new AsyncLocalStorage<"adjustment" | "settlement">();
let readGate: { acquired: () => void; release: Promise<void> } | null = null;
let gate: { first: "adjustment" | "settlement"; acquired: () => void; attempted: () => void; release: Promise<void> } | null = null;
function instrument(client: PrismaClient): PrismaClient {
  return new Proxy(client, { get(target, prop) {
    if (prop !== "$transaction") { const value = Reflect.get(target, prop, target); return typeof value === "function" ? value.bind(target) : value; }
    return (fn: (tx: any) => Promise<unknown>, options: unknown) => target.$transaction(async tx => fn(new Proxy(tx, { get(t, key) {
      const value = Reflect.get(t, key, t);
      if (key === "folio" && readGate) return new Proxy(value, { get(model, action) {
        const method = Reflect.get(model, action, model);
        if (action !== "findUnique") return typeof method === "function" ? method.bind(model) : method;
        return async (...args: unknown[]) => {
          const current = readGate; readGate = null;
          const result = await method.apply(model, args);
          if (current) { current.acquired(); await current.release; }
          return result;
        };
      } });
      if (key !== "$queryRaw") return typeof value === "function" ? value.bind(t) : value;
      return async (strings: TemplateStringsArray, ...args: unknown[]) => {
        const current = gate, operation = operationContext.getStore();
        const isHotelLock = strings.join("").includes("pg_advisory_xact_lock") && args.some(arg => arg === "hotel-hotel-a-reservation-create");
        if (isHotelLock && current && operation && current.first !== operation) current.attempted();
        const result = await (value as any).call(t, strings, ...args);
        if (isHotelLock && current && operation === current.first) { current.acquired(); await current.release; }
        return result;
      };
    } })), options as any);
  } }) as PrismaClient;
}
let POST: typeof import("@/app/api/payments/route").POST;
let getFolio: typeof import("@/app/api/folios/[id]/route").GET;
let proposedPost: typeof import("@/proposals/financial-engine/closed-folio-adjustment-handler").proposedAdjustmentPost;
let proposedHistory: typeof import("@/proposals/financial-engine/closed-folio-adjustment-handler").proposedAdjustmentHistory;
let recordClosedFolioAdjustment: typeof import("@/proposals/financial-engine/closed-folio-adjustment").recordClosedFolioAdjustment;
const request = (key: string, amount: number, folioId = "closed") => new Request("http://localhost/api/payments", {
  method: "POST", headers: { "content-type": "application/json", "idempotency-key": key },
  body: JSON.stringify({ folioId, paymentMethodId: "cash", amount, closedFolioSettlement: { reason: "Late payment" } }),
});
const openPayment = (key: string, amount: number) => new Request("http://localhost/api/payments", {
  method: "POST", headers: { "content-type": "application/json", "idempotency-key": key },
  body: JSON.stringify({ folioId: "closed", paymentMethodId: "cash", amount }),
});
beforeAll(async () => {
  if (!active) return;
  vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true");
  // Do not accept a caller-provided DB URL; verify the local cluster's exact
  // data directory before issuing any DDL to its randomly named fixture schema.
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try {
    const rows = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`;
    if (path.resolve(rows[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture PostgreSQL data directory");
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  } finally { await admin.$disconnect(); }
  state.client = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  const db = state.client as PrismaClient;
  const ddl = [
    `CREATE TABLE "Guest" (id text PRIMARY KEY, "hotelId" text NOT NULL, "fullName" text NOT NULL, phone text, email text, "idNumber" text, nationality text, "vehicleRegistration" text, notes text, "isArchived" boolean NOT NULL DEFAULT false, "createdAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL DEFAULT now(), UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "Reservation" (id text PRIMARY KEY, "hotelId" text NOT NULL, "ledgerRevision" bigint NOT NULL DEFAULT 0, UNIQUE(id,"hotelId"))`,
    `CREATE TYPE "FolioItemType" AS ENUM ('ROOM_CHARGE','RESTAURANT','LAUNDRY','OTHER_SERVICE','DISCOUNT','TAX')`,
    `CREATE TYPE "PaymentStatus" AS ENUM ('PENDING','COMPLETED','FAILED','REFUNDED')`,
    `CREATE TABLE "Folio" (id text PRIMARY KEY, "hotelId" text NOT NULL, "guestId" text NOT NULL, "reservationId" text, "isClosed" boolean NOT NULL, "createdAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL DEFAULT now(), UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "FolioItem" (id text PRIMARY KEY, "folioId" text NOT NULL, type "FolioItemType" NOT NULL DEFAULT 'ROOM_CHARGE', description text NOT NULL DEFAULT 'Original', quantity int NOT NULL DEFAULT 1, "unitPrice" numeric(10,2) NOT NULL DEFAULT 0, "taxRate" numeric(5,2) NOT NULL DEFAULT 0, total numeric(10,2) NOT NULL, "createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "FolioAdjustment" (id text PRIMARY KEY, "hotelId" text NOT NULL, "folioId" text NOT NULL, "sourceItemId" text NOT NULL, "postingItemId" text NOT NULL UNIQUE, amount numeric(10,2) NOT NULL, reason text NOT NULL, "actorId" text NOT NULL, "idempotencyKey" text NOT NULL, "requestFingerprint" text NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now(), UNIQUE("hotelId","idempotencyKey"))`,
    `CREATE TABLE "RefundOperation" (id text PRIMARY KEY, "hotelId" text NOT NULL, "folioId" text NOT NULL, state text NOT NULL, "verifiedNoDisbursement" boolean NOT NULL DEFAULT false)`,
    `CREATE TABLE "PaymentMethod" (id text PRIMARY KEY, "hotelId" text NOT NULL, name text NOT NULL, "isActive" boolean NOT NULL, UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "Payment" (id text PRIMARY KEY, "hotelId" text NOT NULL, "folioId" text NOT NULL, "paymentMethodId" text NOT NULL, amount numeric(10,2) NOT NULL, reference text, "normalizedReference" text, "reversalOfId" text UNIQUE, "reversalReason" text, "idempotencyKey" text, "requestFingerprint" text, status "PaymentStatus" NOT NULL, "cashierId" text NOT NULL, "createdAt" timestamp NOT NULL DEFAULT now(), UNIQUE(id,"hotelId"), UNIQUE("hotelId","idempotencyKey"))`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY, "hotelId" text, "userId" text, action text NOT NULL, entity text NOT NULL, "entityId" text, metadata jsonb, "ipAddress" text, "createdAt" timestamp NOT NULL DEFAULT now())`,
  ];
  for (const sql of ddl) await db.$executeRawUnsafe(sql);
  state.client = instrument(db);
  POST = (await import("@/app/api/payments/route")).POST;
  getFolio = (await import("@/app/api/folios/[id]/route")).GET;
  ({ proposedAdjustmentPost: proposedPost, proposedAdjustmentHistory: proposedHistory } = await import("@/proposals/financial-engine/closed-folio-adjustment-handler"));
  recordClosedFolioAdjustment = (await import("@/proposals/financial-engine/closed-folio-adjustment")).recordClosedFolioAdjustment;
}, 30_000);
beforeEach(async () => {
  if (!active) return;
  state.hotelId = "hotel-a"; state.userId = "manager"; state.role = "MANAGER"; state.moduleBlocked = false; gate = null; readGate = null;
  await state.client.$executeRawUnsafe('TRUNCATE "AuditLog", "FolioAdjustment", "RefundOperation", "Payment", "FolioItem", "Folio", "PaymentMethod", "Reservation", "Guest"');
  await state.client.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName") VALUES ('guest','hotel-a','Guest')`);
  await state.client.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId") VALUES ('stay-a','hotel-a'), ('stay-b','hotel-b')`);
  await state.client.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId","isClosed") VALUES ('closed','hotel-a','guest','stay-a',true), ('foreign','hotel-b','guest','stay-b',true)`);
  await state.client.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",total) VALUES ('charge','closed',100), ('foreign-charge','foreign',100)`);
  await state.client.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name,"isActive") VALUES ('cash','hotel-a','Cash',true)`);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  if (!active || !state.client) return;
  await state.client.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  await state.client.$disconnect(); state.client = null;
});
describe.skipIf(!active)("closed-folio settlement with real Prisma and isolated local PostgreSQL", () => {
  const actor = { hotelId: "hotel-a", userId: "manager", role: "MANAGER" } as TenantContext;
  const correction = (key: string, amount: string, extra: Record<string, unknown> = {}) => ({ folioId: "closed", sourceItemId: "charge", direction: "REDUCE_DEBT", amount, reason: "Incorrect room charge", idempotencyKey: key, ...extra });
  it("refuses out-of-range and overprecision ledger values before Prisma can round them", async () => {
    // Deliberately widen the handwritten fixture to exercise schema drift.
    await state.client.$executeRawUnsafe('ALTER TABLE "FolioItem" ALTER COLUMN total TYPE numeric');
    try {
      for (const invalid of ["90071992547409.91", "1.001"]) {
        await state.client.$executeRawUnsafe(`UPDATE "FolioItem" SET total=$1::numeric WHERE id='charge'`, invalid);
        const view = await getFolio(new Request("http://localhost/api/folios/closed"), { params: Promise.resolve({ id: "closed" }) });
        expect(view.status).toBe(503); expect(view.headers.get("cache-control")).toBe("no-store");
        expect((await POST(request("precision-payment", 1))).status).toBe(409);
        expect(await state.client.payment.count()).toBe(0); expect(await state.client.auditLog.count()).toBe(0);
      }
      await state.client.$executeRawUnsafe(`UPDATE "FolioItem" SET total=100 WHERE id='charge'`);
      expect((await POST(request("precision-payment", 1))).status).toBe(201);
    } finally {
      await state.client.$executeRawUnsafe(`UPDATE "FolioItem" SET total=100 WHERE id='charge'`);
      await state.client.$executeRawUnsafe('ALTER TABLE "FolioItem" ALTER COLUMN total TYPE numeric(10,2)');
    }
  });
  it("does not present or settle a folio whose payment or payment method crosses tenant boundaries", async () => {
    const view = () => getFolio(new Request("http://localhost/api/folios/closed"), { params: Promise.resolve({ id: "closed" }) });
    await state.client.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name,"isActive") VALUES ('foreign-method','hotel-b','Private',true)`);
    await state.client.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId") VALUES ('bad','hotel-b','closed','foreign-method',30,'COMPLETED','manager')`);
    expect((await view()).status).toBe(503); expect((await POST(request("link-guard", 40))).status).toBe(409);
    await expect(recordClosedFolioAdjustment(state.client, actor, correction("link-guard-adjust", "20"))).rejects.toThrow();
    expect(await state.client.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "Payment") AS payments,(SELECT count(*)::int FROM "AuditLog") AS audits,(SELECT "isClosed" FROM "Folio" WHERE id='closed') AS closed`)).toEqual([{ payments: 1, audits: 0, closed: true }]);
    await state.client.$executeRawUnsafe(`UPDATE "Payment" SET "hotelId"='hotel-a' WHERE id='bad'`);
    expect((await view()).status).toBe(503); expect((await POST(request("link-guard", 40))).status).toBe(409);
    await state.client.$executeRawUnsafe(`UPDATE "Payment" SET "paymentMethodId"='missing' WHERE id='bad'`);
    expect((await view()).status).toBe(503); expect((await POST(request("link-guard", 40))).status).toBe(409);
    await state.client.$executeRawUnsafe(`UPDATE "Payment" SET "paymentMethodId"='cash' WHERE id='bad'`);
    expect((await view()).status).toBe(200); expect((await POST(request("link-guard", 40))).status).toBe(201);
    expect(await (await POST(request("link-guard", 40))).json()).toMatchObject({ isIdempotentReplay: true });
  });
  it("withholds corrupt folio views and refuses settlement without writing, then accepts exact-key retry after repair", async () => {
    const view = () => getFolio(new Request("http://localhost/api/folios/closed"), { params: Promise.resolve({ id: "closed" }) });
    for (const column of ["total", "unitPrice", "taxRate"]) {
      await state.client.$executeRawUnsafe(`UPDATE "FolioItem" SET "${column}"='NaN' WHERE id='charge'`);
      expect((await view()).status).toBe(503); expect((await POST(request("nan-payment", 40))).status).toBe(409);
      await state.client.$executeRawUnsafe(`UPDATE "FolioItem" SET "${column}"=${column === "total" ? 100 : 0} WHERE id='charge'`);
    }
    await state.client.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId") VALUES ('bad','hotel-a','closed','cash','NaN','FAILED','manager')`);
    expect((await view()).status).toBe(503); expect((await POST(request("nan-payment", 40))).status).toBe(409);
    expect(await state.client.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "Payment") AS payments, (SELECT count(*)::int FROM "AuditLog") AS audits,(SELECT "isClosed" FROM "Folio" WHERE id='closed') AS closed`)).toEqual([{ payments: 1, audits: 0, closed: true }]);
    await state.client.$executeRawUnsafe(`UPDATE "Payment" SET amount=10 WHERE id='bad'`);
    expect((await view()).status).toBe(200); expect((await POST(request("nan-payment", 40))).status).toBe(201); expect(await (await POST(request("nan-payment", 40))).json()).toMatchObject({ isIdempotentReplay: true });
  });
  it("blocks proposed corrections on non-finite ledger or existing correction amounts", async () => {
    await state.client.$executeRawUnsafe(`UPDATE "FolioItem" SET total='NaN' WHERE id='charge'`);
    await expect(recordClosedFolioAdjustment(state.client, actor, correction("invalid-ledger", "20"))).rejects.toThrow();
    expect(await state.client.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "FolioAdjustment"`)).toEqual([{ count: 0 }]);
    await state.client.$executeRawUnsafe(`UPDATE "FolioItem" SET total=100 WHERE id='charge'`);
    const first = await recordClosedFolioAdjustment(state.client, actor, correction("invalid-ledger", "20"));
    await state.client.$executeRawUnsafe(`UPDATE "FolioAdjustment" SET amount='NaN' WHERE id=$1`, first.id);
    const history = () => proposedHistory(new Request("http://localhost:3000/api/folios/closed/adjustments", { headers: { "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "manager" } }), { params: Promise.resolve({ id: "closed" }) });
    expect((await history()).status).toBe(503);
    await expect(recordClosedFolioAdjustment(state.client, actor, correction("invalid-ledger", "20"))).rejects.toThrow();
    await expect(recordClosedFolioAdjustment(state.client, actor, correction("another-key", "20"))).rejects.toThrow();
    expect(await state.client.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "FolioAdjustment"`)).toEqual([{ count: 1 }]);
    await state.client.$executeRawUnsafe(`UPDATE "FolioAdjustment" SET amount=-20 WHERE id=$1`, first.id);
    expect((await history()).status).toBe(200);
  });
  it("runs the uninstalled correction handler from authenticated request through durable history and replay", async () => {
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000");
    const params = { params: Promise.resolve({ id: "closed" }) };
    const baseHeaders = { origin: "http://localhost:3000", "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "manager", "idempotency-key": "proposed-key", "content-type": "application/json" };
    const payload = { sourceItemId: "charge", direction: "REDUCE_DEBT", amount: "40", reason: "Incorrect room charge" };
    const post = (body: unknown, headers = baseHeaders) => proposedPost(new Request("http://localhost:3000/api/folios/closed/adjustments", { method: "POST", headers, body: JSON.stringify(body) }), params);
    expect((await post(payload, { ...baseHeaders, origin: "http://evil.test" })).status).toBe(403);
    expect((await post(payload, { ...baseHeaders, "x-expected-actor-id": "other" })).status).toBe(409);
    state.role = "CASHIER"; expect((await post(payload)).status).toBe(403); state.role = "MANAGER";
    state.moduleBlocked = true; expect((await post(payload)).status).toBe(403); state.moduleBlocked = false;
    expect((await post({ ...payload, hotelId: "hotel-b" })).status).toBe(400);
    expect((await post({ ...payload, reason: "x".repeat(17000) })).status).toBe(413);
    expect((await proposedPost(new Request("http://localhost:3000/api/folios/foreign/adjustments", { method: "POST", headers: baseHeaders, body: JSON.stringify(payload) }), { params: Promise.resolve({ id: "foreign" }) })).status).toBe(404);
    expect((await state.client.$queryRawUnsafe('SELECT id FROM "FolioAdjustment"')).length).toBe(0);
    const created = await post(payload); expect(created.status).toBe(201); expect(created.headers.get("cache-control")).toBe("no-store");
    const createdBody = await created.json(); expect(createdBody).toMatchObject({ folioId: "closed", replay: false });
    expect((await (await post({ ...payload, amount: "40.00" })).json())).toMatchObject({ id: createdBody.id, replay: true });
    expect((await post({ ...payload, amount: "41" })).status).toBe(409);
    const history = () => proposedHistory(new Request("http://localhost:3000/api/folios/closed/adjustments", { headers: baseHeaders }), params);
    const read = await history(); expect(read.status).toBe(200); expect(read.headers.get("cache-control")).toBe("no-store");
    const data = await read.json(); expect(data).toMatchObject({ isClosed: true, hasMore: false, adjustments: [{ id: createdBody.id, sourceItemId: "charge", postingItemId: createdBody.postingItemId, amount: "-40.00", sourceTotal: "100.00", actorId: "manager", reason: "Incorrect room charge" }] });
    state.role = "CASHIER"; expect((await history()).status).toBe(403); state.role = "MANAGER";
    state.hotelId = "hotel-b"; expect((await history()).status).toBe(409); state.hotelId = "hotel-a";
    expect(await state.client.$queryRawUnsafe(`SELECT id,total::text FROM "FolioItem" WHERE id='charge'`)).toEqual([{ id: "charge", total: "100.00" }]);
    expect(await state.client.$queryRawUnsafe(`SELECT "isClosed" FROM "Folio" WHERE id='closed'`)).toEqual([{ isClosed: true }]);
  });
  it("returns unconfirmed and rolls back a proposed correction if strict audit storage fails, then safely retries", async () => {
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000");
    const headers = { origin: "http://localhost:3000", "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "manager", "idempotency-key": "handler-audit", "content-type": "application/json" };
    const post = () => proposedPost(new Request("http://localhost:3000/api/folios/closed/adjustments", { method: "POST", headers, body: JSON.stringify({ sourceItemId: "charge", direction: "REDUCE_DEBT", amount: "25", reason: "Incorrect room charge" }) }), { params: Promise.resolve({ id: "closed" }) });
    await state.client.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT handler_failure CHECK (action <> 'CLOSED_FOLIO_ADJUSTED')`);
    try { const result = await post(); expect(result.status).toBe(503); expect((await result.json()).error).toContain("unconfirmed"); }
    finally { await state.client.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT handler_failure'); }
    expect(await state.client.$queryRawUnsafe('SELECT id FROM "FolioAdjustment"')).toHaveLength(0);
    expect(await state.client.$queryRawUnsafe(`SELECT id FROM "FolioItem" WHERE "folioId"='closed'`)).toHaveLength(1);
    expect((await post()).status).toBe(201);
    expect((await (await post()).json()).replay).toBe(true);
  });
  it("fails the proposed historical review closed when a posting is corrupted", async () => {
    const result = await recordClosedFolioAdjustment(state.client, actor, correction("history-corrupt", "30"));
    await state.client.$executeRaw`UPDATE "FolioItem" SET total=-29 WHERE id=${result.postingItemId}`;
    const response = await proposedHistory(new Request("http://localhost:3000/api/folios/closed/adjustments", { headers: { "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "manager" } }), { params: Promise.resolve({ id: "closed" }) });
    expect(response.status).toBe(503); expect(await response.json()).toEqual({ error: "Adjustment history is unavailable. Do not assume there are no corrections." });
  });
  it.each([
    ["posting description", `UPDATE "FolioItem" SET description='changed' WHERE id=$1`, `UPDATE "FolioItem" SET description='Closed folio correction: Incorrect room charge' WHERE id=$1`, "posting"],
    ["posting price", `UPDATE "FolioItem" SET "unitPrice"=29 WHERE id=$1`, `UPDATE "FolioItem" SET "unitPrice"=30 WHERE id=$1`, "posting"],
    ["adjustment reason", `UPDATE "FolioAdjustment" SET reason='Changed reason' WHERE id=$1`, `UPDATE "FolioAdjustment" SET reason='Incorrect room charge' WHERE id=$1`, "adjustment"],
    ["audit actor", `UPDATE "AuditLog" SET "userId"='other' WHERE "entityId"=$1`, `UPDATE "AuditLog" SET "userId"='manager' WHERE "entityId"=$1`, "adjustment"],
    ["audit balance", `UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{balanceAfter}','"99.00"') WHERE "entityId"=$1`, `UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{balanceAfter}','"70.00"') WHERE "entityId"=$1`, "adjustment"],
  ])("blocks history, replay and new corrections on inconsistent %s until repaired", async (_label, damage, repair, target) => {
    const first = await recordClosedFolioAdjustment(state.client, actor, correction("evidence-key", "30"));
    const id = target === "posting" ? first.postingItemId : first.id;
    const history = () => proposedHistory(new Request("http://localhost/api/folios/closed/adjustments", { headers: { "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "manager" } }), { params: Promise.resolve({ id: "closed" }) });
    await state.client.$executeRawUnsafe(damage, id);
    expect((await history()).status).toBe(503);
    await expect(recordClosedFolioAdjustment(state.client, actor, correction("evidence-key", "30"))).rejects.toMatchObject({ status: 409 });
    await expect(recordClosedFolioAdjustment(state.client, actor, correction("next-key", "10"))).rejects.toMatchObject({ status: 409 });
    expect(await state.client.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "FolioAdjustment"`)).toEqual([{ count: 1 }]);
    await state.client.$executeRawUnsafe(repair, id);
    expect((await history()).status).toBe(200);
    expect((await recordClosedFolioAdjustment(state.client, actor, correction("evidence-key", "30"))).replay).toBe(true);
    expect((await recordClosedFolioAdjustment(state.client, actor, correction("next-key", "10"))).replay).toBe(false);
  });
  it("rejects duplicate correction audits and reopened history, and rejects control characters before writing", async () => {
    await expect(recordClosedFolioAdjustment(state.client, actor, { ...correction("bad-key", "10"), reason: "bad\u0000reason" })).rejects.toMatchObject({ status: 400 });
    const first = await recordClosedFolioAdjustment(state.client, actor, correction("duplicate-audit", "30"));
    const history = () => proposedHistory(new Request("http://localhost/api/folios/closed/adjustments", { headers: { "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "manager" } }), { params: Promise.resolve({ id: "closed" }) });
    await state.client.$executeRawUnsafe(`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata) SELECT 'duplicate',"hotelId",'other',action,entity,"entityId",metadata FROM "AuditLog" WHERE "entityId"=$1`, first.id);
    expect((await history()).status).toBe(503);
    await expect(recordClosedFolioAdjustment(state.client, actor, correction("new-key", "10"))).rejects.toMatchObject({ status: 409 });
    await state.client.$executeRawUnsafe(`DELETE FROM "AuditLog" WHERE id='duplicate'`);
    await state.client.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=false WHERE id='closed'`);
    expect((await history()).status).toBe(503);
    await expect(recordClosedFolioAdjustment(state.client, actor, correction("duplicate-audit", "30"))).rejects.toMatchObject({ status: 409 });
    await state.client.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=true WHERE id='closed'`);
    expect((await history()).status).toBe(200);
  });
  it("binds folio reads to the expected actor and hotel and does not cache them", async () => {
    const params = { params: Promise.resolve({ id: "closed" }) };
    const mismatch = await getFolio(new Request("http://localhost/api/folios/closed", { headers: { "x-expected-actor-id": "former" } }), params);
    expect(mismatch.status).toBe(409); expect(mismatch.headers.get("cache-control")).toBe("no-store");
    const valid = await getFolio(new Request("http://localhost/api/folios/closed", { headers: { "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "manager" } }), params);
    expect(valid.status).toBe(200); expect(valid.headers.get("cache-control")).toBe("no-store");
  });
  it("keeps settlement history and balance in the same read snapshot during a concurrent payment", async () => {
    let acquired!: () => void, release!: () => void;
    const ready = new Promise<void>(resolve => { acquired = resolve; });
    readGate = { acquired, release: new Promise<void>(resolve => { release = resolve; }) };
    const read = getFolio(new Request("http://localhost/api/folios/closed"), { params: Promise.resolve({ id: "closed" }) });
    await ready;
    try { expect((await POST(request("snapshot-payment", 40))).status).toBe(201); }
    finally { release(); }
    const before = await (await read).json();
    expect(before.balance).toBe(100); expect(before.payments).toHaveLength(0); expect(before.settlementAudit.events).toHaveLength(0);
    const after = await (await getFolio(new Request("http://localhost/api/folios/closed"), { params: Promise.resolve({ id: "closed" }) })).json();
    expect(after.balance).toBe(60); expect(after.payments).toHaveLength(1); expect(after.settlementAudit.events).toHaveLength(1);
  });
  it("advances an open-folio payment revision once, not on replay or conflicting retry", async () => {
    await state.client.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=false WHERE id='closed'`);
    expect((await POST(openPayment("open-payment", 40))).status).toBe(201);
    expect(await (await POST(openPayment("open-payment", 40))).json()).toMatchObject({ isIdempotentReplay: true });
    expect((await POST(openPayment("open-payment", 41))).status).toBe(409);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "1" }]);
    expect(await state.client.$queryRawUnsafe(`SELECT action FROM "AuditLog"`)).toEqual([{ action: "PAYMENT_RECORDED" }]);
    expect(await state.client.$queryRawUnsafe(`SELECT id FROM "Payment"`)).toHaveLength(1);
  });
  it("binds open-folio replay to the original cashier, including old fingerprintless payments", async () => {
    await state.client.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=false WHERE id='closed'`);
    expect((await POST(openPayment("actor-open", 20))).status).toBe(201);
    await state.client.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","idempotencyKey") VALUES ('legacy','hotel-a','closed','cash',20,'COMPLETED','manager','actor-legacy')`);
    state.userId = "other-manager";
    expect((await POST(openPayment("actor-open", 20))).status).toBe(409);
    expect((await POST(openPayment("actor-legacy", 20))).status).toBe(409);
    state.userId = "manager";
    expect(await (await POST(openPayment("actor-open", 20))).json()).toMatchObject({ isIdempotentReplay: true });
    expect(await (await POST(openPayment("actor-legacy", 20))).json()).toMatchObject({ isIdempotentReplay: true });
    expect(await state.client.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "Payment"`)).toEqual([{ count: 2 }]);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "1" }]);
  });
  it("does not replay a concurrently submitted payment key to a different cashier", async () => {
    await state.client.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=false WHERE id='closed'`);
    state.userId = "manager";
    const first = POST(openPayment("cross-actor-race", 20));
    state.userId = "other-manager";
    const second = POST(openPayment("cross-actor-race", 20));
    const results = await Promise.all([first, second]);
    expect(results.filter(response => response.status === 201)).toHaveLength(1);
    expect(results.filter(response => response.status === 409)).toHaveLength(1);
    const rows = await (state.client as PrismaClient).$queryRawUnsafe<Array<{ cashierId: string }>>(`SELECT "cashierId" FROM "Payment"`);
    expect(rows).toHaveLength(1);
    state.userId = rows[0].cashierId;
    expect(await (await POST(openPayment("cross-actor-race", 20))).json()).toMatchObject({ isIdempotentReplay: true });
    state.userId = rows[0].cashierId === "manager" ? "other-manager" : "manager";
    expect((await POST(openPayment("cross-actor-race", 20))).status).toBe(409);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "1" }]);
  });
  it("serializes competing open-folio payments and advances only the committed write", async () => {
    await state.client.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=false WHERE id='closed'`);
    const responses = await Promise.all([POST(openPayment("open-race-a", 70)), POST(openPayment("open-race-b", 70))]);
    expect(responses.filter(r => r.status === 201)).toHaveLength(1);
    expect(responses.some(r => r.status === 400 || r.status === 409)).toBe(true);
    expect(await state.client.$queryRawUnsafe(`SELECT count(*)::int AS count, sum(amount)::text AS amount FROM "Payment"`)).toEqual([{ count: 1, amount: "70.00" }]);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "1" }]);
  });
  it("rolls back open payment and revision if audit or enabled revision storage fails", async () => {
    await state.client.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=false WHERE id='closed'`);
    await state.client.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT fixture_fail_open_audit CHECK (action <> 'PAYMENT_RECORDED')`);
    try { expect((await POST(openPayment("open-audit", 40))).status).toBe(500); }
    finally { await state.client.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT fixture_fail_open_audit'); }
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "0" }]);
    await state.client.$executeRawUnsafe(`ALTER TABLE "Reservation" RENAME COLUMN "ledgerRevision" TO "missingRevision"`);
    try { expect((await POST(openPayment("open-missing-revision", 40))).status).toBe(500); }
    finally { await state.client.$executeRawUnsafe('ALTER TABLE "Reservation" RENAME COLUMN "missingRevision" TO "ledgerRevision"'); }
    expect(await state.client.$queryRawUnsafe(`SELECT id FROM "Payment"`)).toHaveLength(0);
    expect(await state.client.$queryRawUnsafe(`SELECT id FROM "AuditLog"`)).toHaveLength(0);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "0" }]);
    expect((await POST(openPayment("open-audit", 40))).status).toBe(201);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "1" }]);
  });
  it("permits the review-only correction when no obsolete refund table exists", async () => {
    await state.client.$executeRawUnsafe('ALTER TABLE "RefundOperation" RENAME TO "RetiredRefundOperation"');
    try {
      const result = await recordClosedFolioAdjustment(state.client, actor, correction("no-refund-table", "20"));
      expect(result.replay).toBe(false);
      expect(await state.client.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "FolioAdjustment"`)).toEqual([{ count: 1 }]);
    } finally {
      await state.client.$executeRawUnsafe('ALTER TABLE "RetiredRefundOperation" RENAME TO "RefundOperation"');
    }
  });
  it("review-only adjustment preserves the original, audits once, and safely replays", async () => {
    const first = await recordClosedFolioAdjustment(state.client, actor, correction("adjustment-one", "40"));
    expect(first.replay).toBe(false);
    expect((await recordClosedFolioAdjustment(state.client, actor, correction("adjustment-one", "40.00"))).replay).toBe(true);
    await expect(recordClosedFolioAdjustment(state.client, actor, correction("adjustment-one", "41"))).rejects.toMatchObject({ status: 409 });
    const rows = await state.client.$queryRawUnsafe(`SELECT id,total::text FROM "FolioItem" WHERE "folioId"='closed' ORDER BY id`);
    expect(rows).toHaveLength(2); expect(rows.find((row: any) => row.id === "charge").total).toBe("100.00");
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "1" }]);
    const audit = await state.client.$queryRawUnsafe(`SELECT "userId",action,metadata FROM "AuditLog"`);
    expect(audit[0]).toMatchObject({ userId: "manager", action: "CLOSED_FOLIO_ADJUSTED", metadata: { reason: "Incorrect room charge", balanceBefore: "100.00", balanceAfter: "60.00" } });
  });
  it.each(["posting", "audit", "folio"])("refuses a correction replay if its %s evidence is inconsistent", async damaged => {
    const first = await recordClosedFolioAdjustment(state.client, actor, correction("damaged-replay", "25"));
    if (damaged === "posting") await state.client.$executeRaw`UPDATE "FolioItem" SET total=-24 WHERE id=${first.postingItemId}`;
    if (damaged === "audit") await state.client.$executeRawUnsafe(`UPDATE "AuditLog" SET metadata='{}'::jsonb WHERE action='CLOSED_FOLIO_ADJUSTED'`);
    if (damaged === "folio") await state.client.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=false WHERE id='closed'`);
    await expect(recordClosedFolioAdjustment(state.client, actor, correction("damaged-replay", "25"))).rejects.toMatchObject({ status: 409 });
    expect(await state.client.$queryRawUnsafe('SELECT id FROM "FolioAdjustment"')).toHaveLength(1);
  });
  it("review-only adjustment prevents competing corrections from exceeding debt", async () => {
    const results = await Promise.allSettled([recordClosedFolioAdjustment(state.client, actor, correction("race-one", "70")), recordClosedFolioAdjustment(state.client, actor, correction("race-two", "70"))]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const rows = await state.client.$queryRawUnsafe(`SELECT count(*)::int AS count, sum(amount)::text AS amount FROM "FolioAdjustment"`);
    expect(rows[0]).toEqual({ count: 1, amount: "-70.00" });
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "1" }]);
  });
  it("serializes debt settlement against a competing review-only debt correction", async () => {
    const results = await Promise.allSettled([recordClosedFolioAdjustment(state.client, actor, correction("mixed-race", "70")), POST(request("mixed-payment", 70))]);
    const rows = await state.client.$queryRawUnsafe(`SELECT (SELECT COALESCE(sum(-amount),0) FROM "FolioAdjustment")::text AS corrected, (SELECT COALESCE(sum(amount),0) FROM "Payment")::text AS paid`);
    expect(Number(rows[0].corrected) + Number(rows[0].paid)).toBe(70);
    expect(results.some(result => result.status === "fulfilled")).toBe(true);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "1" }]);
  });
  it.each(["adjustment", "settlement"] as const)("coordinates the proposed correction and actual debt settlement with %s first", async first => {
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; });
    const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { first, acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }) };
    const adjust = () => operationContext.run("adjustment", () => recordClosedFolioAdjustment(state.client, actor, correction("forced-adjust", "70")));
    const settle = () => operationContext.run("settlement", () => POST(request("forced-settle", 70)));
    try {
      const winner = first === "adjustment" ? adjust() : settle();
      await locked;
      const loser = first === "adjustment" ? settle() : adjust();
      await waiting; release();
      const outcomes = await Promise.allSettled([winner, loser]); gate = null;
      expect(outcomes[0].status).toBe("fulfilled");
      if (first === "settlement" && outcomes[0].status === "fulfilled") expect((outcomes[0].value as Response).status).toBe(201);
      if (outcomes[1].status === "fulfilled") expect((outcomes[1].value as Response).status).toBe(409);
      else expect(["P2034", "P2010"]).toContain((outcomes[1].reason as { code?: string }).code);
      if (first === "adjustment") {
        expect((await settle()).status).toBe(400);
        expect((await adjust()).replay).toBe(true);
      } else {
        await expect(adjust()).rejects.toMatchObject({ status: 409 });
        expect(await (await settle()).json()).toMatchObject({ isIdempotentReplay: true });
      }
      const rows = await state.client.$queryRawUnsafe(`SELECT (SELECT COALESCE(sum(-amount),0) FROM "FolioAdjustment")::text AS corrected, (SELECT COALESCE(sum(amount),0) FROM "Payment")::text AS paid, (SELECT count(*)::int FROM "AuditLog") AS audits, (SELECT "ledgerRevision"::text FROM "Reservation" WHERE id='stay-a') AS revision, (SELECT "isClosed" FROM "Folio" WHERE id='closed') AS closed`);
      expect(rows[0]).toMatchObject(first === "adjustment" ? { corrected: "70.00", paid: "0", audits: 1, revision: "1", closed: true } : { corrected: "0", paid: "70.00", audits: 1, revision: "1", closed: true });
    } finally { gate = null; release(); }
  }, 20000);
  it("replays a duplicate concurrent correction with one posting after retry", async () => {
    const attempts = await Promise.allSettled([recordClosedFolioAdjustment(state.client, actor, correction("same-correction", "35")), recordClosedFolioAdjustment(state.client, actor, correction("same-correction", "35"))]);
    expect(attempts.some(result => result.status === "fulfilled")).toBe(true);
    expect((await recordClosedFolioAdjustment(state.client, actor, correction("same-correction", "35"))).replay).toBe(true);
    expect(await state.client.$queryRawUnsafe(`SELECT id FROM "FolioAdjustment"`)).toHaveLength(1);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "1" }]);
  });
  it("review-only adjustment rejects cross-tenant, non-manager and refund reservations", async () => {
    await expect(recordClosedFolioAdjustment(state.client, { ...actor, hotelId: "hotel-b" }, correction("other-tenant", "10"))).rejects.toMatchObject({ status: 404 });
    await expect(recordClosedFolioAdjustment(state.client, { ...actor, role: "CASHIER" }, correction("non-manager", "10"))).rejects.toMatchObject({ status: 403 });
    await state.client.$executeRawUnsafe(`INSERT INTO "RefundOperation" (id,"hotelId","folioId",state) VALUES ('pending','hotel-a','closed','UNKNOWN')`);
    await expect(recordClosedFolioAdjustment(state.client, actor, correction("pending-refund", "10"))).rejects.toMatchObject({ status: 409 });
  });
  it("review-only adjustment rolls back posting and revision on audit failure", async () => {
    await state.client.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT fixture_fail_adjustment CHECK (action <> 'CLOSED_FOLIO_ADJUSTED')`);
    try { await expect(recordClosedFolioAdjustment(state.client, actor, correction("audit-fail", "10"))).rejects.toThrow(); }
    finally { await state.client.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT fixture_fail_adjustment'); }
    expect(await state.client.$queryRawUnsafe(`SELECT id FROM "FolioAdjustment"`)).toHaveLength(0);
    expect(await state.client.$queryRawUnsafe(`SELECT id FROM "FolioItem" WHERE "folioId"='closed'`)).toHaveLength(1);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "0" }]);
  });
  it("review-only credit correction is bounded, and is not a refund", async () => {
    await state.client.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",total) VALUES ('discount','closed',-120)`);
    await expect(recordClosedFolioAdjustment(state.client, actor, correction("credit-too-large", "21", { sourceItemId: "discount", direction: "REDUCE_CREDIT" }))).rejects.toMatchObject({ status: 409 });
    const done = await recordClosedFolioAdjustment(state.client, actor, correction("credit-correction", "20", { sourceItemId: "discount", direction: "REDUCE_CREDIT" }));
    expect(done.replay).toBe(false);
    expect(await state.client.$queryRawUnsafe(`SELECT amount::text FROM "FolioAdjustment"`)).toEqual([{ amount: "20.00" }]);
    expect(await state.client.$queryRawUnsafe(`SELECT id FROM "Payment"`)).toHaveLength(0);
  });
  it("shows persisted settlement audit only to management on the real folio read handler", async () => {
    expect((await POST(request("audit-history", 40))).status).toBe(201);
    const get = () => getFolio(new Request("http://localhost/api/folios/closed"), { params: Promise.resolve({ id: "closed" }) });
    const managerResponse = await get(); expect(managerResponse.status).toBe(200);
    const data = await managerResponse.json();
    expect(data.settlementAudit.events).toHaveLength(1);
    expect(data.settlementAudit.events[0]).toMatchObject({ actorId: "manager", reason: "Late payment" });
    expect(data.settlementAudit.events[0].paymentId).toBe(data.payments[0].id);
    state.role = "CASHIER"; expect((await (await get()).json()).settlementAudit).toBeNull();
    state.hotelId = "hotel-b"; expect((await get()).status).toBe(404);
  });
  it("serializes competing partial settlements and never accepts more than the debt", async () => {
    const results = await Promise.all([POST(request("native-key-1", 70)), POST(request("native-key-2", 70))]);
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.some((status) => status === 400 || status === 409)).toBe(true);
    const totals = await state.client.$queryRawUnsafe('SELECT sum(amount)::text AS amount, count(*)::int AS count FROM "Payment"');
    expect(totals[0]).toEqual({ amount: "70.00", count: 1 });
    const audit = await state.client.$queryRawUnsafe('SELECT action FROM "AuditLog"');
    expect(audit).toEqual([{ action: "CLOSED_FOLIO_DEBT_PAYMENT_RECORDED" }]);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "1" }]);
  });
  it("replays without duplicating and rejects unauthorized and cross-tenant settlement", async () => {
    expect((await POST(request("native-key-1", 40))).status).toBe(201);
    expect(await (await POST(request("native-key-1", 40))).json()).toMatchObject({ isIdempotentReplay: true, balance: 60 });
    expect((await POST(request("native-key-1", 50))).status).toBe(409);
    expect((await POST(request("native-key-2", 1, "foreign"))).status).toBe(404);
    state.role = "CASHIER"; expect((await POST(request("native-key-3", 1))).status).toBe(403);
    const rows = await state.client.$queryRawUnsafe('SELECT id FROM "Payment"'); expect(rows).toHaveLength(1);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "1" }]);
  });
  it("refuses a settlement replay when persisted payment or audit no longer matches, then recovers after repair", async () => {
    const created = await POST(request('replay-integrity', 40)); expect(created.status).toBe(201); const { id } = await created.json();
    await state.client.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name,"isActive") VALUES ('other-cash','hotel-a','Other',true)`);
    const mutations = [
      [`UPDATE "Payment" SET amount=41 WHERE id=$1`, `UPDATE "Payment" SET amount=40 WHERE id=$1`],
      [`UPDATE "Payment" SET "paymentMethodId"='other-cash' WHERE id=$1`, `UPDATE "Payment" SET "paymentMethodId"='cash' WHERE id=$1`],
      [`UPDATE "Payment" SET reference='different' WHERE id=$1`, `UPDATE "Payment" SET reference=null WHERE id=$1`],
      [`UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{reason}','"Changed reason"') WHERE "entityId"=$1`, `UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{reason}','"Late payment"') WHERE "entityId"=$1`],
      [`UPDATE "AuditLog" SET "userId"='other' WHERE "entityId"=$1`, `UPDATE "AuditLog" SET "userId"='manager' WHERE "entityId"=$1`],
    ];
    for (const [damage, repair] of mutations) {
      await state.client.$executeRawUnsafe(damage, id); expect((await POST(request('replay-integrity', 40))).status, damage).toBe(409);
      await state.client.$executeRawUnsafe(repair, id);
    }
    expect(await (await POST(request('replay-integrity', 40))).json()).toMatchObject({ id, isIdempotentReplay: true, balance: 60 });
    expect(await state.client.$queryRawUnsafe(`SELECT (SELECT count(*)::int FROM "Payment") AS payments,(SELECT count(*)::int FROM "AuditLog") AS audits,(SELECT "ledgerRevision"::text FROM "Reservation" WHERE id='stay-a') AS revision,(SELECT "isClosed" FROM "Folio" WHERE id='closed') AS closed`)).toEqual([{ payments: 1, audits: 1, revision: '1', closed: true }]);
  });
  it("checks persisted open payment fields even when the request fingerprint matches", async () => {
    await state.client.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=false WHERE id='closed'`);
    const created = await POST(openPayment('open-replay-integrity', 20)); expect(created.status).toBe(201); const { id } = await created.json();
    await state.client.$executeRawUnsafe(`UPDATE "Payment" SET amount=19 WHERE id=$1`, id);
    expect((await POST(openPayment('open-replay-integrity', 20))).status).toBe(409);
    await state.client.$executeRawUnsafe(`UPDATE "Payment" SET amount=20 WHERE id=$1`, id);
    expect(await (await POST(openPayment('open-replay-integrity', 20))).json()).toMatchObject({ id, isIdempotentReplay: true });
  });
  it("binds settlement replay to the original cashier and rejects changed actor context", async () => {
    const guarded = (actor: string) => new Request("http://localhost/api/payments", {
      method: "POST", headers: { "content-type": "application/json", "idempotency-key": "actor-key", "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": actor },
      body: JSON.stringify({ folioId: "closed", paymentMethodId: "cash", amount: 40, closedFolioSettlement: { reason: "Late payment" } }),
    });
    expect((await POST(guarded("other"))).status).toBe(409);
    expect((await POST(guarded("manager"))).status).toBe(201);
    state.userId = "other";
    expect((await POST(guarded("manager"))).status).toBe(409);
    expect((await POST(guarded("other"))).status).toBe(409);
    // Headerless older clients cannot replay the settlement under another actor either.
    expect((await POST(request("actor-key", 40))).status).toBe(409);
    state.userId = "manager";
    expect(await (await POST(guarded("manager"))).json()).toMatchObject({ isIdempotentReplay: true });
    expect(await state.client.$queryRawUnsafe(`SELECT "cashierId" FROM "Payment"`)).toEqual([{ cashierId: "manager" }]);
    expect(await state.client.$queryRawUnsafe(`SELECT "userId" FROM "AuditLog"`)).toEqual([{ userId: "manager" }]);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "1" }]);
  });
  it("rolls back a financial write if its strict audit fails", async () => {
    await state.client.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT fixture_fail_audit CHECK (action <> 'CLOSED_FOLIO_DEBT_PAYMENT_RECORDED')`);
    try { expect((await POST(request("native-key-1", 40))).status).toBe(500); }
    finally { await state.client.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT fixture_fail_audit'); }
    expect(await state.client.$queryRawUnsafe('SELECT id FROM "Payment"')).toHaveLength(0);
    expect(await state.client.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS rev FROM "Reservation" WHERE id='stay-a'`)).toEqual([{ rev: "0" }]);
  });
});
