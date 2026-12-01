import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createHash, createHmac, randomBytes } from "node:crypto";
import path from "node:path";
vi.mock("server-only", () => ({}));
const routeState = vi.hoisted(() => ({ db: null as any, hotelId: "hotel", userId: "manager", role: "MANAGER", moduleBlocked: false }));
vi.mock("@/lib/prisma", () => ({ prisma: routeState.db }));
vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: async () => ({ hotelId: routeState.hotelId, userId: routeState.userId, role: routeState.role }),
  requireRole: (role: string, roles: string[]) => roles.includes(role) ? null : new Response("Forbidden", { status: 403 }),
  requireModule: async () => routeState.moduleBlocked ? new Response("Forbidden", { status: 403 }) : null, ROLE_GROUPS: { MANAGEMENT: ["MANAGER"], ACCOMMODATION_PAYMENTS: ["MANAGER", "RECEPTIONIST"] },
}));
import { reserveRefund, claimRefundForDispatch, reconcileRefund, type ProviderDecision } from "@/lib/refunds/service";
import { proposedPostgresRefundStore } from "@/proposals/financial-engine/postgres-store";
import { ingestStripeTestWebhook } from "@/proposals/financial-engine/stripe-test-webhook-inbox";
import { proposedStripeWebhookInboxStore } from "@/proposals/financial-engine/stripe-webhook-inbox-store";
import { createStripeTestRefundProvider } from "@/proposals/financial-engine/stripe-test-provider";
import { proposedStripeCaptureResolver } from "@/proposals/financial-engine/stripe-capture-binding-store";
import { initiateProposedRefund, recoverProposedRefund } from "@/proposals/financial-engine/refund-workflow";
import { createRefundSandbox } from "@/proposals/financial-engine/sandbox-provider";
import { createProposedRefundHandlers } from "@/proposals/financial-engine/refund-mutation-handler";

// Opt-in loopback PostgreSQL and handmade tables only. NEVER executes proposal or migration.
// Evidence is a simulated verifier, not an external disbursement.
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `refund_fixture_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
const input = (amount: string, key: string) => ({ hotelId: "hotel", originalPaymentId: "payment", amount, currency: "KES", actorId: "manager", reason: "Guest credit", idempotencyKey: key, provider: "test-only" });
const sandbox = createRefundSandbox("test-only-key-not-a-real-provider-secret");
const decision = (kind: "SUCCEEDED" | "FAILED" | "UNKNOWN", eventId: string): ProviderDecision => kind === "UNKNOWN" ? { kind, providerEventId: eventId } : { kind, providerEventId: eventId, providerReference: `ref-${eventId}` };
let store: ReturnType<typeof proposedPostgresRefundStore>;
type Gate = { first: "refund" | "reversal" | "adjustment"; firstAcquired: () => void; secondAttempted: () => void; release: Promise<void> };
let gate: Gate | null = null;
function instrumentClient(client: PrismaClient, kind: "refund" | "reversal" | "adjustment"): PrismaClient {
  return new Proxy(client, { get(target, prop) {
    if (prop !== "$transaction") { const value = Reflect.get(target, prop, target); return typeof value === "function" ? value.bind(target) : value; }
    return (fn: (tx: any) => Promise<unknown>, options: unknown) => target.$transaction(async (actual) => fn(new Proxy(actual, { get(tx, key) {
      const value = Reflect.get(tx, key, tx);
      if (key !== "$queryRaw") return typeof value === "function" ? value.bind(tx) : value;
      return async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const isLock = strings.join("").includes("pg_advisory_xact_lock");
        const current = gate;
        if (isLock && current && current.first !== kind) current.secondAttempted();
        const result = await (value as any).call(tx, strings, ...values);
        if (isLock && current && current.first === kind) { current.firstAcquired(); await current.release; }
        return result;
      };
    } })), options as any);
  } }) as PrismaClient;
}
let reverse: typeof import("@/app/api/payments/[id]/reverse/route").POST;
let refundHistory: typeof import("@/app/api/folios/[id]/refunds/route").GET;
const reverseRequest = (key: string) => new Request("http://localhost/api/payments/payment/reverse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "Incorrect receipt", idempotencyKey: key }) });
const reverseParams = { params: Promise.resolve({ id: "payment" }) };
beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try {
    const rows = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`;
    if (path.resolve(rows[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture PostgreSQL data directory");
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TABLE "Reservation" (id text PRIMARY KEY, "hotelId" text NOT NULL, "ledgerRevision" bigint NOT NULL DEFAULT 0, UNIQUE(id,"hotelId"))`,
    `CREATE TYPE "FolioItemType" AS ENUM ('ROOM_CHARGE','RESTAURANT','LAUNDRY','OTHER_SERVICE','DISCOUNT','TAX')`,
    `CREATE TYPE "PaymentStatus" AS ENUM ('PENDING','COMPLETED','FAILED','REFUNDED')`,
    `CREATE TABLE "Folio" (id text PRIMARY KEY, "hotelId" text NOT NULL, "guestId" text NOT NULL, "reservationId" text, "isClosed" boolean NOT NULL DEFAULT true, "createdAt" timestamp DEFAULT now(), "updatedAt" timestamp DEFAULT now(), UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "FolioItem" (id text PRIMARY KEY, "folioId" text NOT NULL, type "FolioItemType" NOT NULL DEFAULT 'ROOM_CHARGE',description text NOT NULL DEFAULT 'Original',quantity int NOT NULL DEFAULT 1,"unitPrice" numeric(10,2) NOT NULL DEFAULT 0,"taxRate" numeric(5,2) NOT NULL DEFAULT 0,total numeric(10,2) NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "FolioAdjustment" (id text PRIMARY KEY,"hotelId" text NOT NULL,"folioId" text NOT NULL,"sourceItemId" text NOT NULL,"postingItemId" text NOT NULL UNIQUE,amount numeric(10,2) NOT NULL,reason text NOT NULL,"actorId" text NOT NULL,"idempotencyKey" text NOT NULL,"requestFingerprint" text NOT NULL,"createdAt" timestamptz NOT NULL DEFAULT now(),UNIQUE("hotelId","idempotencyKey"))`,
    `CREATE TABLE "PaymentMethod" (id text PRIMARY KEY,"hotelId" text NOT NULL)`,
    `INSERT INTO "PaymentMethod" VALUES ('cash','hotel')`,
    `CREATE TABLE "Payment" (id text PRIMARY KEY, "hotelId" text NOT NULL, "folioId" text NOT NULL, "paymentMethodId" text NOT NULL, amount numeric(10,2) NOT NULL, reference text, "normalizedReference" text, "reversalReason" text, "idempotencyKey" text, "requestFingerprint" text, status "PaymentStatus" NOT NULL, "cashierId" text NOT NULL, "createdAt" timestamp DEFAULT now(), "reversalOfId" text UNIQUE, "refundOperationId" text UNIQUE, "refundCurrency" text, UNIQUE(id,"hotelId"), UNIQUE("hotelId","idempotencyKey"))`,
    `CREATE TABLE "StripeCapturedPayment" ("hotelId" text NOT NULL,"folioId" text NOT NULL,"paymentId" text NOT NULL,"stripeAccountId" text NOT NULL,"chargeId" text NOT NULL,currency text NOT NULL,"minorUnitExponent" smallint NOT NULL,"capturedMinor" bigint NOT NULL,"sourceEvidenceDigest" text NOT NULL,"sourceEvidenceReference" text NOT NULL, PRIMARY KEY ("hotelId","paymentId"))`,
    `CREATE TABLE "RefundOperation" (id text PRIMARY KEY, "hotelId" text NOT NULL, "folioId" text NOT NULL, "originalPaymentId" text NOT NULL, amount numeric(10,2) NOT NULL, currency text NOT NULL, "actorId" text NOT NULL, reason text NOT NULL, "idempotencyKey" text NOT NULL, "requestFingerprint" text NOT NULL, provider text NOT NULL, "providerKey" text NOT NULL, state text NOT NULL, "verifiedNoDisbursement" boolean NOT NULL DEFAULT false, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(), UNIQUE("hotelId","idempotencyKey"))`,
    `CREATE TABLE "StripeWebhookInbox" (kind text NOT NULL,"eventId" text NOT NULL,"eventType" text NOT NULL,"accountId" text NOT NULL,"operationId" text NOT NULL,"providerKey" text NOT NULL,"refundId" text NOT NULL,"chargeId" text NOT NULL,"amountMinor" int NOT NULL,currency text NOT NULL,"providerStatus" text NOT NULL,"bodyDigest" text NOT NULL,"hotelId" text NOT NULL,"folioId" text NOT NULL, PRIMARY KEY ("accountId","eventId"))`,
    `CREATE TABLE "RefundEvent" (id text PRIMARY KEY, "refundOperationId" text NOT NULL, "hotelId" text NOT NULL, "folioId" text NOT NULL, "actorId" text NOT NULL, "fromState" text, "toState" text NOT NULL, "eventKey" text NOT NULL, "providerReference" text, "evidenceDigest" text, "evidenceReference" text, UNIQUE("hotelId","eventKey"))`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY, "hotelId" text, "userId" text, action text NOT NULL, entity text NOT NULL, "entityId" text, metadata jsonb, "ipAddress" text, "createdAt" timestamp NOT NULL DEFAULT now())`,
  ]) await db.$executeRawUnsafe(sql);
  store = proposedPostgresRefundStore(instrumentClient(db, "refund"), sandbox.verify);
  routeState.db = instrumentClient(db, "reversal"); reverse = (await import("@/app/api/payments/[id]/reverse/route")).POST;
  refundHistory = (await import("@/app/api/folios/[id]/refunds/route")).GET;
}, 30_000);
beforeEach(async () => {
  if (!enabled) return;
  routeState.hotelId = "hotel"; routeState.userId = "manager"; routeState.role = "MANAGER"; routeState.moduleBlocked = false; gate = null;
  await db.$executeRawUnsafe('TRUNCATE "StripeWebhookInbox", "StripeCapturedPayment", "FolioAdjustment", "AuditLog", "RefundEvent", "RefundOperation", "Payment", "Folio", "FolioItem", "Reservation"');
  await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId") VALUES ('stay','hotel')`);
  await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId") VALUES ('folio','hotel','guest','stay')`);
  await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",total) VALUES ('charge','folio',0)`);
  await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","refundCurrency") VALUES ('payment','hotel','folio','cash',100,'COMPLETED','manager','KES')`);
});
afterAll(async () => { vi.unstubAllEnvs(); if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
describe.skipIf(!enabled)("proposed PostgreSQL refund adapter on handwritten fixture", () => {
  it("refuses proposed refund reservation and dispatch for inconsistent payment links", async () => {
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "paymentMethodId"='missing' WHERE id='payment'`);
    await expect(reserveRefund(store, input("10", "link-refund"))).rejects.toThrow();
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "RefundOperation"`)).toEqual([{ count: 0 }]);
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "paymentMethodId"='cash' WHERE id='payment'`);
    const { operation } = await reserveRefund(store, input("10", "link-refund"));
    await db.$executeRawUnsafe(`UPDATE "PaymentMethod" SET "hotelId"='other' WHERE id='cash'`);
    try {
      await expect(claimRefundForDispatch(store, "hotel", operation.id, "manager")).rejects.toThrow();
      expect(await db.$queryRawUnsafe(`SELECT state FROM "RefundOperation" WHERE id=$1`, operation.id)).toEqual([{ state: "PENDING" }]);
    } finally { await db.$executeRawUnsafe(`UPDATE "PaymentMethod" SET "hotelId"='hotel' WHERE id='cash'`); }
    expect((await claimRefundForDispatch(store, "hotel", operation.id, "manager")).state).toBe("PROCESSING");
  });
  it("refuses NaN ledger and refund operation amounts before reservation or claim", async () => {
    await db.$executeRawUnsafe(`UPDATE "Payment" SET amount='NaN' WHERE id='payment'`);
    await expect(reserveRefund(store, input("10", "numeric-guard"))).rejects.toThrow();
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "RefundOperation"`)).toEqual([{ count: 0 }]);
    await db.$executeRawUnsafe(`UPDATE "Payment" SET amount=100 WHERE id='payment'`);
    const { operation } = await reserveRefund(store, input("10", "numeric-guard"));
    await db.$executeRawUnsafe(`UPDATE "RefundOperation" SET amount='NaN' WHERE id=$1`, operation.id);
    await expect(reserveRefund(store, input("10", "numeric-guard"))).rejects.toThrow();
    await expect(claimRefundForDispatch(store, "hotel", operation.id, "manager")).rejects.toThrow();
    expect(await db.$queryRawUnsafe(`SELECT state FROM "RefundOperation" WHERE id=$1`, operation.id)).toEqual([{ state: "PENDING" }]);
    await db.$executeRawUnsafe(`UPDATE "RefundOperation" SET amount=10 WHERE id=$1`, operation.id);
    expect((await claimRefundForDispatch(store, "hotel", operation.id, "manager")).state).toBe("PROCESSING");
  });
  it("records signed test webhook observations once across native concurrent deliveries without posting or changing refund state", async () => {
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "refundCurrency"='USD' WHERE id='payment'`);
    await db.$executeRawUnsafe(`INSERT INTO "StripeCapturedPayment" VALUES ('hotel','folio','payment','acct_12345','ch_12345','USD',2,10000,$1,'fake-reference')`, "a".repeat(64));
    const operation = await reserveRefund(store, { ...input("10.25", "webhook-key"), currency: "USD", provider: "stripe-test" });
    await claimRefundForDispatch(store, "hotel", operation.operation.id, "manager");
    const id = operation.operation.id;
    const event = { id: "evt_12345", object: "event", type: "refund.updated", account: "acct_12345", api_version: "2026-09-30.endive", livemode: false, data: { object: { id: "re_12345", object: "refund", charge: "ch_12345", amount: 1025, currency: "usd", status: "succeeded", metadata: { hms_refund_operation: id, hms_provider_key: id } } } };
    const raw = Buffer.from(JSON.stringify(event)); const secret = "whsec_abcdefghijklmnopqrstuvwxyz123456"; const now = 1700000000000;
    const signature = `t=1700000000,v1=${createHmac("sha256", secret).update("1700000000.").update(raw).digest("hex")}`;
    const inbox = proposedStripeWebhookInboxStore(db), run = () => ingestStripeTestWebhook(inbox, raw, signature, [secret], async () => "hotel", now);
    await db.$executeRawUnsafe(`UPDATE "Payment" SET amount='NaN' WHERE id='payment'`);
    await expect(run()).rejects.toThrow();
    await db.$executeRawUnsafe(`UPDATE "Payment" SET amount=100 WHERE id='payment'`);
    await db.$executeRawUnsafe(`UPDATE "RefundOperation" SET amount='NaN' WHERE id=$1`, id);
    await expect(run()).rejects.toThrow();
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "StripeWebhookInbox"`)).toEqual([{ count: 0 }]);
    await db.$executeRawUnsafe(`UPDATE "RefundOperation" SET amount=10.25 WHERE id=$1`, id);
    const parallel = await Promise.allSettled([run(), run()]);
    expect(parallel.some(r => r.status === "fulfilled" && !r.value.duplicate)).toBe(true);
    expect(await run()).toEqual({ accepted: true, duplicate: true });
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "StripeWebhookInbox"`)).toEqual([{ count: 1 }]);
    expect(await db.$queryRawUnsafe(`SELECT state FROM "RefundOperation" WHERE id=$1`, id)).toEqual([{ state: "PROCESSING" }]);
    expect(await db.$queryRawUnsafe(`SELECT id FROM "Payment" WHERE "refundOperationId"=$1`, id)).toEqual([]);
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "refundCurrency"='KES' WHERE id='payment'`);
    await expect(run()).rejects.toThrow();
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "refundCurrency"='USD' WHERE id='payment'`);
    const changed = Buffer.from(JSON.stringify({ ...event, data: { object: { ...event.data.object, status: "failed" } } }));
    const sig2 = `t=1700000000,v1=${createHmac("sha256", secret).update("1700000000.").update(changed).digest("hex")}`;
    await expect(ingestStripeTestWebhook(inbox, changed, sig2, [secret], async () => "hotel", now)).rejects.toThrow();
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "StripeWebhookInbox"`)).toEqual([{ count: 1 }]);
    const nextRaw = Buffer.from(JSON.stringify({ ...event, id: "evt_67890" }));
    const nextSig = `t=1700000000,v1=${createHmac("sha256", secret).update("1700000000.").update(nextRaw).digest("hex")}`;
    const failing: typeof inbox = { transaction: fn => inbox.transaction(tx => fn({ ...tx, insert: async entry => { await tx.insert(entry); throw new Error("simulated inbox failure"); } })) };
    await expect(ingestStripeTestWebhook(failing, nextRaw, nextSig, [secret], async () => "hotel", now)).rejects.toThrow("simulated inbox failure");
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "StripeWebhookInbox"`)).toEqual([{ count: 1 }]);
    expect(await ingestStripeTestWebhook(inbox, nextRaw, nextSig, [secret], async () => "hotel", now)).toEqual({ accepted: true, duplicate: false });
    await expect(ingestStripeTestWebhook(inbox, nextRaw, nextSig, [secret], async () => "other-hotel", now)).rejects.toThrow();
  });

  it("connects review-only manager handler to reservation, dispatch, lookup recovery and atomic posting", async () => {
    let proof: unknown;
    const provider = { dispatch: vi.fn(async (op: any) => { proof = sandbox.simulate(op, decision("SUCCEEDED", "handler-success")); throw new Error("response lost"); }), lookup: vi.fn(async () => proof) };
    const binding = { providerName: "test-only", currency: "KES", provider };
    const resolveForPayment = vi.fn(async () => binding), resolveForOperation = vi.fn(async () => binding);
    const handlers = createProposedRefundHandlers({ store, resolveForPayment, resolveForOperation });
    const params = { params: Promise.resolve({ id: "folio" }) };
    const request = (data: unknown, key = "handler-key") => new Request("http://localhost:3000/api/folios/folio/refunds", { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json", "idempotency-key": key, "x-expected-hotel-id": "hotel", "x-expected-actor-id": "manager" }, body: JSON.stringify(data) });
    const inputBody = { paymentId: "payment", amount: "40", reason: "Guest credit" };
    const initial = await handlers.initiate(request(inputBody), params);
    expect(initial.status).toBe(202); expect(initial.headers.get("cache-control")).toBe("no-store");
    const result = await initial.json(); expect(result.status).toBe("UNCONFIRMED");
    const replay = await handlers.initiate(request(inputBody), params);
    expect(await replay.json()).toMatchObject({ operationId: result.operationId, status: "PROCESSING", replay: true });
    expect(provider.dispatch).toHaveBeenCalledTimes(1);
    expect((await handlers.recover(request({ operationId: result.operationId }), { params: Promise.resolve({ id: "wrong-folio" }) })).status).toBe(404);
    expect(provider.lookup).not.toHaveBeenCalled();
    const recovered = await handlers.recover(request({ operationId: result.operationId }), params);
    expect(await recovered.json()).toMatchObject({ operationId: result.operationId, status: "SUCCEEDED" });
    expect(provider.lookup).toHaveBeenCalledTimes(1);
    expect((await handlers.recover(request({ operationId: result.operationId }), params)).status).toBe(200);
    expect(provider.lookup).toHaveBeenCalledTimes(1);
    expect(await db.$queryRawUnsafe(`SELECT amount::text FROM "Payment" WHERE "refundOperationId"=$1`, result.operationId)).toEqual([{ amount: "-40.00" }]);
    expect(await db.$queryRawUnsafe(`SELECT "isClosed" FROM "Folio" WHERE id='folio'`)).toEqual([{ isClosed: true }]);
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "RefundOperation"`)).toEqual([{ count: 1 }]);
  });
  it("fails before provider resolution or dispatch on unauthorized, malformed and mismatched contexts", async () => {
    const provider = { dispatch: vi.fn(), lookup: vi.fn() }, binding = { providerName: "test-only", currency: "KES", provider };
    const resolveForPayment = vi.fn(async () => binding), resolveForOperation = vi.fn(async () => binding);
    const handlers = createProposedRefundHandlers({ store, resolveForPayment, resolveForOperation });
    const params = { params: Promise.resolve({ id: "folio" }) };
    const req = (overrides: Record<string, string> = {}, data: unknown = { paymentId: "payment", amount: "40", reason: "Guest credit" }, url = "http://localhost:3000/api/folios/folio/refunds") => new Request(url, { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json", "idempotency-key": "security-key", "x-expected-hotel-id": "hotel", "x-expected-actor-id": "manager", ...overrides }, body: JSON.stringify(data) });
    expect((await handlers.initiate(req({ origin: "https://attacker.test" }), params)).status).toBe(403);
    expect((await handlers.initiate(req({ "sec-fetch-site": "cross-site" }), params)).status).toBe(403);
    expect((await handlers.initiate(req({ "x-expected-actor-id": "other" }), params)).status).toBe(409);
    routeState.role = "RECEPTIONIST"; expect((await handlers.initiate(req(), params)).status).toBe(403); routeState.role = "MANAGER";
    routeState.moduleBlocked = true; expect((await handlers.initiate(req(), params)).status).toBe(403); routeState.moduleBlocked = false;
    expect((await handlers.initiate(req({}, { paymentId: "payment", amount: "40", reason: "Guest credit", provider: "attacker" }), params)).status).toBe(400);
    expect((await handlers.initiate(req({ "content-type": "text/plain" }), params)).status).toBe(400);
    expect((await handlers.initiate(req({}, { paymentId: "payment", amount: "40", reason: "x".repeat(17000) }), params)).status).toBe(413);
    expect((await handlers.initiate(req({}, undefined, "http://localhost:3000/api/folios/folio/refunds?other=1"), params)).status).toBe(400);
    expect((await handlers.initiate(req(), { params: Promise.resolve({ id: "foreign" }) })).status).toBe(404);
    routeState.hotelId = "other"; expect((await handlers.initiate(req({ "x-expected-hotel-id": "other" }), params)).status).toBe(404); routeState.hotelId = "hotel";
    expect(resolveForPayment).not.toHaveBeenCalled(); expect(resolveForOperation).not.toHaveBeenCalled();
    expect(provider.dispatch).not.toHaveBeenCalled(); expect(provider.lookup).not.toHaveBeenCalled();
    expect(await db.$queryRawUnsafe(`SELECT id FROM "RefundOperation"`)).toHaveLength(0);
  });
  it("accepts browser same-origin metadata when Origin is omitted, but rejects missing or hostile signals", async () => {
    const provider = { dispatch: vi.fn(async () => { throw new Error("offline"); }), lookup: vi.fn() };
    const binding = { providerName: "test-only", currency: "KES", provider };
    const handlers = createProposedRefundHandlers({ store, resolveForPayment: async () => binding, resolveForOperation: async () => binding });
    const params = { params: Promise.resolve({ id: "folio" }) };
    const req = (site?: string) => new Request("http://localhost:3000/api/folios/folio/refunds", { method: "POST", headers: { ...(site ? { "sec-fetch-site": site } : {}), "content-type": "application/json", "idempotency-key": "browser-origin", "x-expected-hotel-id": "hotel", "x-expected-actor-id": "manager" }, body: JSON.stringify({ paymentId: "payment", amount: "20", reason: "Guest credit" }) });
    expect((await handlers.initiate(req(), params)).status).toBe(403);
    expect((await handlers.initiate(req("same-site"), params)).status).toBe(403);
    expect((await handlers.initiate(req("same-origin"), params)).status).toBe(202);
    expect(provider.dispatch).toHaveBeenCalledTimes(1);
  });
  it("never presents an unverified failed state as terminal or trusts a damaged terminal replay", async () => {
    const requestInput = input("20", "terminal-record");
    const { operation } = await reserveRefund(store, requestInput);
    await db.$executeRawUnsafe(`UPDATE "RefundOperation" SET state='FAILED',"verifiedNoDisbursement"=false WHERE id=$1`, operation.id);
    const provider = { dispatch: vi.fn(), lookup: vi.fn() }, binding = { providerName: "test-only", currency: "KES", provider };
    const handlers = createProposedRefundHandlers({ store, resolveForPayment: async () => binding, resolveForOperation: async () => binding });
    const params = { params: Promise.resolve({ id: "folio" }) };
    const req = (body: unknown) => new Request("http://localhost:3000/api/folios/folio/refunds", { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json", "idempotency-key": "terminal-record", "x-expected-hotel-id": "hotel", "x-expected-actor-id": "manager" }, body: JSON.stringify(body) });
    expect(await (await handlers.initiate(req({ paymentId: "payment", amount: "20", reason: "Guest credit" }), params)).json()).toMatchObject({ status: "UNCONFIRMED" });
    expect(await (await handlers.recover(req({ operationId: operation.id }), params)).json()).toMatchObject({ status: "UNCONFIRMED" });
    await db.$executeRawUnsafe(`UPDATE "RefundOperation" SET "verifiedNoDisbursement"=true WHERE id=$1`, operation.id);
    expect((await handlers.recover(req({ operationId: operation.id }), params)).status).toBe(503);
    expect((await handlers.initiate(req({ paymentId: "payment", amount: "20", reason: "Guest credit" }), params)).status).toBe(503);
    expect(provider.dispatch).not.toHaveBeenCalled(); expect(provider.lookup).not.toHaveBeenCalled();
  });
  it("binds a route folio to the source and to replay under the reservation lock", async () => {
    await expect(reserveRefund(store, { ...input("20", "folio-binding"), expectedFolioId: "foreign" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const first = await reserveRefund(store, { ...input("20", "folio-binding"), expectedFolioId: "folio" });
    await expect(reserveRefund(store, { ...input("20", "folio-binding"), expectedFolioId: "foreign" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await reserveRefund(store, { ...input("20", "folio-binding"), expectedFolioId: "folio" })).operation.id).toBe(first.operation.id);
  });
  it("does not post a provider response if operation identity changes in flight even with a recomputed fingerprint", async () => {
    const req = input("40", "inflight-identity");
    const provider = { dispatch: vi.fn(async (op: any) => {
      const proof = sandbox.simulate(op, decision("SUCCEEDED", "inflight-proof"));
      const fingerprint = createHash("sha256").update(JSON.stringify(["refund-v1", op.hotelId, op.originalPaymentId, op.amount, op.currency, "other-manager", op.reason, op.provider])).digest("hex");
      await db.$executeRawUnsafe(`UPDATE "RefundOperation" SET "actorId"='other-manager',"requestFingerprint"=$1 WHERE id=$2`, fingerprint, op.id);
      return proof;
    }), lookup: vi.fn() };
    const result = await initiateProposedRefund(store, provider, req);
    expect(result.status).toBe("UNCONFIRMED"); expect(provider.dispatch).toHaveBeenCalledTimes(1);
    expect(await db.$queryRawUnsafe(`SELECT id FROM "Payment" WHERE "refundOperationId" IS NOT NULL`)).toHaveLength(0);
    expect(await db.$queryRawUnsafe(`SELECT state FROM "RefundOperation"`)).toEqual([{ state: "PROCESSING" }]);
    expect(await db.$queryRawUnsafe(`SELECT id FROM "RefundEvent" WHERE "toState"='SUCCEEDED'`)).toHaveLength(0);
  });
  it("does not dispatch when a server-side provider binding is inconsistent", async () => {
    const provider = { dispatch: vi.fn(), lookup: vi.fn() };
    const binding = { providerName: "test-only", currency: "USD", provider };
    const handlers = createProposedRefundHandlers({ store, resolveForPayment: async () => binding, resolveForOperation: async () => binding });
    const request = new Request("http://localhost:3000/api/folios/folio/refunds", { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json", "idempotency-key": "bad-binding", "x-expected-hotel-id": "hotel", "x-expected-actor-id": "manager" }, body: JSON.stringify({ paymentId: "payment", amount: "20", reason: "Guest credit" }) });
    expect((await handlers.initiate(request, { params: Promise.resolve({ id: "folio" }) })).status).toBe(503);
    expect(provider.dispatch).not.toHaveBeenCalled();
    expect(await db.$queryRawUnsafe(`SELECT id FROM "RefundOperation"`)).toHaveLength(0);
  });
  it("connects Stripe test protocol to the proposed durable workflow without accepting an unverified outcome as payment", async () => {
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "refundCurrency"='USD' WHERE id='payment'`);
    await db.$executeRawUnsafe(`INSERT INTO "StripeCapturedPayment" VALUES ('hotel','folio','payment','acct_12345','ch_12345','USD',2,10000,'${"a".repeat(64)}','test-vault:fixture')`);
    let capturedRefund: Record<string, unknown> | undefined;
    const transport = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
      if (target.includes("/v1/charges/")) return json({ object: "charge", id: "ch_12345", livemode: false, currency: "usd", status: "succeeded", paid: true, captured: true, amount_captured: 10000, amount_refunded: 0, payment_method_details: { type: "card" } });
      if (init?.method === "POST") {
        const form = new URLSearchParams(String(init.body));
        capturedRefund = { object: "refund", id: "re_12345", charge: form.get("charge"), amount: Number(form.get("amount")), currency: "usd", status: "succeeded", metadata: { hms_refund_operation: form.get("metadata[hms_refund_operation]"), hms_provider_key: form.get("metadata[hms_provider_key]") } };
        return json(capturedRefund);
      }
      return json({ object: "list", data: [capturedRefund], has_more: false });
    });
    const provider = createStripeTestRefundProvider({ testSecretKey: "sk_test_NOTAREALKEY123456", stripeAccountId: "acct_12345", resolveCapture: proposedStripeCaptureResolver(db), transport: transport as typeof fetch });
    const request = { ...input("40", "stripe-attempt"), currency: "USD", provider: "stripe-test" };
    const result = await initiateProposedRefund(store, provider, request);
    expect(result.status).toBe("UNCONFIRMED");
    expect((await initiateProposedRefund(store, provider, request)).status).toBe("PROCESSING");
    expect((await recoverProposedRefund(store, provider, "hotel", result.operationId, "manager")).status).toBe("UNCONFIRMED");
    expect(transport.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(await db.$queryRawUnsafe(`SELECT state FROM "RefundOperation"`)).toEqual([{ state: "PROCESSING" }]);
    expect(await db.$queryRawUnsafe(`SELECT id FROM "Payment" WHERE "refundOperationId" IS NOT NULL`)).toHaveLength(0);
    await expect(reserveRefund(store, { ...request, amount: "61", idempotencyKey: "stripe-capacity" })).rejects.toMatchObject({ code: "INSUFFICIENT_CAPACITY" });
    expect((await db.folio.findUniqueOrThrow({ where: { id_hotelId: { id: "folio", hotelId: "hotel" } }, select: { isClosed: true } })).isClosed).toBe(true);
  });
  it("fails closed on missing or inconsistent Stripe capture provenance", async () => {
    const { operation } = await reserveRefund(store, input("10", "missing-provenance"));
    const resolve = proposedStripeCaptureResolver(db);
    await expect(resolve(operation)).rejects.toThrow("unavailable");
    await db.$executeRawUnsafe(`INSERT INTO "StripeCapturedPayment" VALUES ('hotel','folio','payment','acct_12345','ch_12345','KES',2,9900,'${"a".repeat(64)}','test-vault:fixture')`);
    await expect(resolve(operation)).rejects.toThrow("does not match");
    await db.$executeRawUnsafe(`UPDATE "StripeCapturedPayment" SET "capturedMinor"=10000`);
    expect(await resolve(operation)).toMatchObject({ chargeId: "ch_12345", capturedMinor: 10000, currency: "KES" });
    await db.$executeRawUnsafe(`UPDATE "Payment" SET amount='NaN' WHERE id='payment'`);
    await expect(resolve(operation)).rejects.toThrow("does not match");
    await db.$executeRawUnsafe(`UPDATE "Payment" SET amount=100 WHERE id='payment'`);
    expect(await resolve(operation)).toMatchObject({ capturedMinor: 10000 });
    await expect(resolve({ ...operation, hotelId: "another-hotel" })).rejects.toThrow("unavailable");
  });
  it("recovers a lost dispatch response by lookup without resending or releasing capacity", async () => {
    let evidence: unknown;
    const provider = {
      dispatch: vi.fn(async (op: any) => { evidence = sandbox.simulate(op, decision("SUCCEEDED", "workflow-success")); throw new Error("response lost"); }),
      lookup: vi.fn(async () => evidence),
    };
    const initial = await initiateProposedRefund(store, provider, input("100", "workflow-key"));
    expect(initial.status).toBe("UNCONFIRMED");
    expect((await initiateProposedRefund(store, provider, input("100", "workflow-key"))).status).toBe("PROCESSING");
    await expect(reserveRefund(store, input("1", "other-key"))).rejects.toMatchObject({ code: "INSUFFICIENT_CAPACITY" });
    const recovered = await recoverProposedRefund(store, provider, "hotel", initial.operationId, "manager");
    expect(recovered.status).toBe("SUCCEEDED");
    expect(provider.dispatch).toHaveBeenCalledTimes(1);
    expect(provider.lookup).toHaveBeenCalledTimes(1);
    expect((await recoverProposedRefund(store, provider, "hotel", initial.operationId, "manager")).status).toBe("SUCCEEDED");
    const postings = await db.$queryRawUnsafe<Array<{ count: bigint }>>('SELECT count(*) FROM "Payment" WHERE "refundOperationId" IS NOT NULL');
    expect(Number(postings[0].count)).toBe(1);
    expect((await db.folio.findUniqueOrThrow({ where: { id_hotelId: { id: "folio", hotelId: "hotel" } }, select: { isClosed: true } })).isClosed).toBe(true);
  });
  it("keeps reversal and duplicate initiation from dispatching while provider response is outstanding", async () => {
    let started!: () => void, release!: () => void;
    const dispatchStarted = new Promise<void>(resolve => { started = resolve; });
    const released = new Promise<void>(resolve => { release = resolve; });
    const provider = { dispatch: vi.fn(async (op: any) => { started(); await released; return sandbox.simulate(op, decision("SUCCEEDED", "outstanding-event")); }), lookup: vi.fn() };
    const first = initiateProposedRefund(store, provider, input("40", "outstanding-key"));
    try {
      await dispatchStarted;
      expect((await initiateProposedRefund(store, provider, input("40", "outstanding-key"))).status).toBe("PROCESSING");
      expect((await reverse(reverseRequest("blocked-reversal"), reverseParams)).status).toBe(409);
      expect(provider.dispatch).toHaveBeenCalledTimes(1);
    } finally { release(); }
    expect((await first).status).toBe("SUCCEEDED");
    expect(provider.lookup).not.toHaveBeenCalled();
  });
  it("releases capacity only after a verified definitive failure, never for an unavailable lookup", async () => {
    let operation: any;
    const provider = { dispatch: vi.fn(async (op: any) => { operation = op; throw new Error("timeout"); }), lookup: vi.fn(async () => { throw new Error("offline"); }) };
    const result = await initiateProposedRefund(store, provider, input("100", "failure-key"));
    expect((await recoverProposedRefund(store, provider, "hotel", result.operationId, "manager")).status).toBe("UNCONFIRMED");
    await expect(reserveRefund(store, input("1", "blocked-key"))).rejects.toMatchObject({ code: "INSUFFICIENT_CAPACITY" });
    const verifiedProvider = { ...provider, lookup: vi.fn(async () => sandbox.simulate(operation, decision("FAILED", "definitive-failure"))) };
    expect((await recoverProposedRefund(store, verifiedProvider, "hotel", result.operationId, "manager")).status).toBe("FAILED");
    expect((await reserveRefund(store, input("100", "later-key"))).replay).toBe(false);
  });
  it("blocks damaged reservation evidence before dispatch, preserves capacity, and recovers after repair", async () => {
    const request = input("40", "reservation-evidence");
    const { operation } = await reserveRefund(store, request);
    const provider = { dispatch: vi.fn(async () => { throw new Error("lost response"); }), lookup: vi.fn() };
    const damage = [
      [`UPDATE "RefundEvent" SET "actorId"='other' WHERE "refundOperationId"=$1 AND "toState"='PENDING'`, `UPDATE "RefundEvent" SET "actorId"='manager' WHERE "refundOperationId"=$1 AND "toState"='PENDING'`],
      [`UPDATE "RefundEvent" SET "folioId"='other' WHERE "refundOperationId"=$1 AND "toState"='PENDING'`, `UPDATE "RefundEvent" SET "folioId"='folio' WHERE "refundOperationId"=$1 AND "toState"='PENDING'`],
      [`UPDATE "RefundEvent" SET "eventKey"='wrong' WHERE "refundOperationId"=$1 AND "toState"='PENDING'`, `UPDATE "RefundEvent" SET "eventKey"='created:'||$1 WHERE "refundOperationId"=$1 AND "toState"='PENDING'`],
      [`UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{amount}','"41.00"') WHERE "entityId"=$1 AND action='REFUND_RESERVED'`, `UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{amount}','"40.00"') WHERE "entityId"=$1 AND action='REFUND_RESERVED'`],
      [`UPDATE "AuditLog" SET "userId"='other' WHERE "entityId"=$1 AND action='REFUND_RESERVED'`, `UPDATE "AuditLog" SET "userId"='manager' WHERE "entityId"=$1 AND action='REFUND_RESERVED'`],
    ];
    for (const [breakIt, repair] of damage) {
      await db.$executeRawUnsafe(breakIt, operation.id);
      await expect(initiateProposedRefund(store, provider, request), breakIt).rejects.toThrow();
      await expect(reserveRefund(store, input("1", "other-reservation")), breakIt).rejects.toThrow();
      expect(provider.dispatch).not.toHaveBeenCalled();
      await db.$executeRawUnsafe(repair, operation.id);
    }
    expect((await initiateProposedRefund(store, provider, request)).status).toBe("UNCONFIRMED");
    expect(provider.dispatch).toHaveBeenCalledTimes(1);
    expect(await db.$queryRawUnsafe(`SELECT state FROM "RefundOperation" WHERE id=$1`, operation.id)).toEqual([{ state: "PROCESSING" }]);
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "RefundEvent" WHERE "refundOperationId"=$1`, operation.id)).toEqual([{ count: 2 }]);
  });
  it("prevents redispatch after a rolled-back state and requires intact claim evidence before lookup or posting", async () => {
    const request = input("40", "claim-evidence"); let proof: unknown;
    const provider = { dispatch: vi.fn(async (op: any) => { proof = sandbox.simulate(op, decision("SUCCEEDED", "evidence-success")); throw new Error("lost response"); }), lookup: vi.fn(async () => proof) };
    const result = await initiateProposedRefund(store, provider, request);
    expect(result.status).toBe("UNCONFIRMED");
    await db.$executeRawUnsafe(`UPDATE "RefundOperation" SET state='PENDING' WHERE id=$1`, result.operationId);
    await expect(initiateProposedRefund(store, provider, request)).rejects.toThrow(/dispatch evidence/);
    expect(provider.dispatch).toHaveBeenCalledTimes(1);
    await db.$executeRawUnsafe(`UPDATE "RefundOperation" SET state='PROCESSING' WHERE id=$1`, result.operationId);
    const changes = [
      [`UPDATE "RefundEvent" SET "fromState"='UNKNOWN' WHERE "refundOperationId"=$1 AND "toState"='PROCESSING'`,`UPDATE "RefundEvent" SET "fromState"='PENDING' WHERE "refundOperationId"=$1 AND "toState"='PROCESSING'`],
      [`UPDATE "RefundEvent" SET "actorId"='other' WHERE "refundOperationId"=$1 AND "toState"='PROCESSING'`,`UPDATE "RefundEvent" SET "actorId"='manager' WHERE "refundOperationId"=$1 AND "toState"='PROCESSING'`],
      [`UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{reason}','"changed"') WHERE "entityId"=$1 AND action='REFUND_DISPATCH_CLAIMED'`,`UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{reason}','"Guest credit"') WHERE "entityId"=$1 AND action='REFUND_DISPATCH_CLAIMED'`],
    ];
    for (const [breakIt, repair] of changes) {
      await db.$executeRawUnsafe(breakIt, result.operationId);
      await expect(recoverProposedRefund(store, provider, "hotel", result.operationId, "manager"), breakIt).rejects.toThrow();
      await expect(reconcileRefund(store, "hotel", result.operationId, "manager", proof), breakIt).rejects.toThrow();
      expect(provider.lookup).not.toHaveBeenCalled();
      expect(await db.$queryRawUnsafe(`SELECT id FROM "Payment" WHERE "refundOperationId"=$1`, result.operationId)).toHaveLength(0);
      await db.$executeRawUnsafe(repair, result.operationId);
    }
    expect((await recoverProposedRefund(store, provider, "hotel", result.operationId, "manager")).status).toBe("SUCCEEDED");
    expect(provider.lookup).toHaveBeenCalledTimes(1); expect(provider.dispatch).toHaveBeenCalledTimes(1);
    expect(await db.$queryRawUnsafe(`SELECT amount::text FROM "Payment" WHERE "refundOperationId"=$1`, result.operationId)).toEqual([{ amount: "-40.00" }]);
    expect((await recoverProposedRefund(store, provider, "hotel", result.operationId, "manager")).status).toBe("SUCCEEDED");
    expect(provider.lookup).toHaveBeenCalledTimes(1);
  });
  it("does not dispatch a pending reservation if folio credit changes after it was reserved", async () => {
    const request = input("80", "stale-credit");
    const { operation } = await reserveRefund(store, request);
    // Represents an uncoordinated/direct writer: this must block claim, not
    // pretend that an external refund was sent or release the reservation.
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=50 WHERE id='charge'`);
    const provider = { dispatch: vi.fn(), lookup: vi.fn() };
    await expect(initiateProposedRefund(store, provider, request)).rejects.toThrow(/exceed ledger credit/);
    expect(provider.dispatch).not.toHaveBeenCalled();
    expect(await db.$queryRawUnsafe(`SELECT state FROM "RefundOperation" WHERE id=$1`, operation.id)).toEqual([{ state: "PENDING" }]);
    expect(await db.$queryRawUnsafe(`SELECT id FROM "RefundEvent" WHERE "toState"='PROCESSING'`)).toHaveLength(0);
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=0 WHERE id='charge'`);
    const result = await initiateProposedRefund(store, { ...provider, dispatch: vi.fn(async () => { throw new Error("offline"); }) }, request);
    expect(result.status).toBe("UNCONFIRMED");
  });
  it("blocks replay, dispatch and lookup of a tampered reservation identity", async () => {
    const request = input("40", "tamper-identity");
    const { operation } = await reserveRefund(store, request);
    const provider = { dispatch: vi.fn(), lookup: vi.fn() };
    await db.$executeRawUnsafe(`UPDATE "RefundOperation" SET amount=45 WHERE id=$1`, operation.id);
    await expect(initiateProposedRefund(store, provider, request)).rejects.toMatchObject({ code: "INVALID_LEDGER" });
    await expect(claimRefundForDispatch(store, "hotel", operation.id, "manager")).rejects.toMatchObject({ code: "INVALID_LEDGER" });
    await expect(recoverProposedRefund(store, provider, "hotel", operation.id, "manager")).rejects.toMatchObject({ code: "INVALID_LEDGER" });
    expect(provider.dispatch).not.toHaveBeenCalled(); expect(provider.lookup).not.toHaveBeenCalled();
    expect(await db.$queryRawUnsafe(`SELECT state FROM "RefundOperation" WHERE id=$1`, operation.id)).toEqual([{ state: "PENDING" }]);
  });
  it("retains the claim on bad evidence and a failed success commit, then recovers via verified lookup", async () => {
    let evidence: unknown;
    const provider = { dispatch: vi.fn(async (op: any) => { evidence = sandbox.simulate(op, decision("SUCCEEDED", "workflow-event")); return { bad: true }; }), lookup: vi.fn(async () => evidence) };
    const initial = await initiateProposedRefund(store, provider, input("40", "workflow-bad"));
    expect(initial.status).toBe("UNCONFIRMED");
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT reject_workflow CHECK (action <> 'REFUND_SUCCEEDED')`);
    try { expect((await recoverProposedRefund(store, provider, "hotel", initial.operationId, "manager")).status).toBe("UNCONFIRMED"); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT reject_workflow'); }
    const rows = await db.$queryRawUnsafe<Array<{ state: string }>>('SELECT state FROM "RefundOperation"');
    expect(rows[0].state).toBe("PROCESSING");
    expect(Number((await db.$queryRawUnsafe<Array<{ count: bigint }>>('SELECT count(*) FROM "Payment" WHERE "refundOperationId" IS NOT NULL'))[0].count)).toBe(0);
    expect((await recoverProposedRefund(store, provider, "hotel", initial.operationId, "manager")).status).toBe("SUCCEEDED");
    expect(provider.dispatch).toHaveBeenCalledTimes(1);
  });
  it("does not dispatch or look up pending or another tenant's operation during recovery", async () => {
    const { operation } = await reserveRefund(store, input("10", "pending-key"));
    const provider = { dispatch: vi.fn(), lookup: vi.fn() };
    expect((await recoverProposedRefund(store, provider, "hotel", operation.id, "manager")).status).toBe("PENDING");
    await expect(recoverProposedRefund(store, provider, "other", operation.id, "manager")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(provider.dispatch).not.toHaveBeenCalled(); expect(provider.lookup).not.toHaveBeenCalled();
  });
  it("advances one revision per refund transaction, not per operation/event/posting or replay", async () => {
    vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true");
    try {
      const { operation } = await reserveRefund(store, input("40", "revision-refund"));
      await reserveRefund(store, input("40", "revision-refund"));
      let rows = await db.$queryRawUnsafe<Array<{ revision: string }>>(`SELECT "ledgerRevision"::text AS revision FROM "Reservation" WHERE id='stay'`);
      expect(rows[0].revision).toBe("1");
      await claimRefundForDispatch(store, "hotel", operation.id, "manager");
      await reconcileRefund(store, "hotel", operation.id, "manager", sandbox.simulate(operation, decision("SUCCEEDED", "revision-event")));
      rows = await db.$queryRawUnsafe<Array<{ revision: string }>>(`SELECT "ledgerRevision"::text AS revision FROM "Reservation" WHERE id='stay'`);
      expect(rows[0].revision).toBe("3");
    } finally { vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false"); }
  });
  it("advances each touched reservation once across multiple folios, and rolls back on a missing folio", async () => {
    vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true");
    try {
      const { operation } = await reserveRefund(store, input("40", "multi-folio"));
      await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId") VALUES ('stay-2','hotel')`);
      await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId") VALUES ('folio-2','hotel','guest','stay'), ('folio-3','hotel','guest','stay-2'), ('walk-in','hotel','guest',NULL)`);
      await store.transaction(async tx => {
        for (const folioId of ["folio", "folio-2", "folio-3", "walk-in"]) {
          await tx.appendEvent({ ...operation, folioId }, "PENDING", "PROCESSING", `multi-${folioId}`, "manager");
        }
      });
      const revisions = await db.$queryRawUnsafe<Array<{ id: string; revision: string }>>(`SELECT id,"ledgerRevision"::text AS revision FROM "Reservation" ORDER BY id`);
      expect(revisions).toEqual([{ id: "stay", revision: "2" }, { id: "stay-2", revision: "1" }]);
      await expect(store.transaction(async tx => {
        await tx.appendEvent({ ...operation, folioId: "folio" }, "PENDING", "PROCESSING", "rollback-valid", "manager");
        await tx.appendEvent({ ...operation, folioId: "missing" }, "PENDING", "PROCESSING", "rollback-missing", "manager");
      })).rejects.toThrow("Financial revision folio not found");
      const after = await db.$queryRawUnsafe<Array<{ id: string; revision: string }>>(`SELECT id,"ledgerRevision"::text AS revision FROM "Reservation" ORDER BY id`);
      expect(after).toEqual(revisions);
      const events = await db.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "RefundEvent" WHERE "eventKey" IN ('rollback-valid','rollback-missing')`);
      expect(events).toHaveLength(0);
    } finally { vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false"); }
  });
  it("advances reversal once, with no extra advancement on replay", async () => {
    vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true");
    try {
      expect((await reverse(reverseRequest("revision-reverse"), reverseParams)).status).toBe(201);
      expect((await reverse(reverseRequest("revision-reverse"), reverseParams)).status).toBe(200);
      const rows = await db.$queryRawUnsafe<Array<{ revision: string }>>(`SELECT "ledgerRevision"::text AS revision FROM "Reservation" WHERE id='stay'`);
      expect(rows[0].revision).toBe("1");
    } finally { vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false"); }
  });
  it("binds reversal replay to its recorded cashier and rejects stale actor or hotel headers", async () => {
    const guarded = (actor: string, hotel = "hotel") => new Request("http://localhost/api/payments/payment/reverse", { method: "POST", headers: { "content-type": "application/json", "x-expected-hotel-id": hotel, "x-expected-actor-id": actor }, body: JSON.stringify({ reason: "Incorrect receipt", idempotencyKey: "actor-reversal" }) });
    expect((await reverse(guarded("manager", "other"), reverseParams)).status).toBe(409);
    expect((await reverse(guarded("other"), reverseParams)).status).toBe(409);
    expect((await reverse(guarded("manager"), reverseParams)).status).toBe(201);
    routeState.userId = "other";
    expect((await reverse(guarded("manager"), reverseParams)).status).toBe(409);
    expect((await reverse(guarded("other"), reverseParams)).status).toBe(409);
    expect((await reverse(reverseRequest("actor-reversal"), reverseParams)).status).toBe(409);
    routeState.userId = "manager";
    expect(await (await reverse(guarded("manager"), reverseParams)).json()).toMatchObject({ replay: true });
    const reversed = await db.$queryRawUnsafe<Array<{ cashierId: string; amount: string }>>(`SELECT "cashierId",amount::text FROM "Payment" WHERE "reversalOfId"='payment'`);
    expect(reversed).toEqual([{ cashierId: "manager", amount: "-100.00" }]);
    expect(await db.$queryRawUnsafe<Array<unknown>>(`SELECT id FROM "AuditLog" WHERE action='PAYMENT_REVERSED'`)).toHaveLength(1);
  });
  it("returns tenant-scoped simulated refund history through the real read-only handler", async () => {
    vi.stubEnv("REFUND_HISTORY_ENABLED", "true");
    const { operation } = await reserveRefund(store, input("40", "history-key"));
    await claimRefundForDispatch(store, "hotel", operation.id, "manager");
    await reconcileRefund(store, "hotel", operation.id, "manager", sandbox.simulate(operation, decision("UNKNOWN", "history-event")));
    const call = () => refundHistory(new Request("http://localhost/api/folios/folio/refunds"), { params: Promise.resolve({ id: "folio" }) });
    const response = await call();
    expect(await response.json()).toMatchObject({ available: true, refunds: [{ id: operation.id, originalPaymentId: "payment", amount: "40.00", state: "UNKNOWN" }], hasMore: false });
    routeState.hotelId = "other-hotel"; expect((await call()).status).toBe(404);
    vi.stubEnv("REFUND_HISTORY_ENABLED", "false");
  });
  it("rejects reversal and refund attempts across tenants or without the management role", async () => {
    routeState.hotelId = "another-hotel";
    expect((await reverse(reverseRequest("reverse-key"), reverseParams)).status).toBe(404);
    await expect(reserveRefund(store, { ...input("1", "refund-key"), hotelId: "another-hotel" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    routeState.hotelId = "hotel"; routeState.role = "CASHIER";
    expect((await reverse(reverseRequest("reverse-key"), reverseParams)).status).toBe(403);
    expect(await db.$queryRawUnsafe<Array<unknown>>('SELECT id FROM "RefundOperation"')).toHaveLength(0);
    expect(await db.$queryRawUnsafe<Array<unknown>>('SELECT id FROM "Payment" WHERE "reversalOfId" IS NOT NULL')).toHaveLength(0);
  });
  it("continues to reverse safely when the refund schema is absent", async () => {
    await db.$executeRawUnsafe('ALTER TABLE "RefundOperation" RENAME TO "RefundOperation_hidden"');
    try { expect((await reverse(reverseRequest("reverse-key"), reverseParams)).status).toBe(201); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "RefundOperation_hidden" RENAME TO "RefundOperation"'); }
  });
  it("fails closed if refund storage exists but its required column is unavailable", async () => {
    await db.$executeRawUnsafe('ALTER TABLE "RefundOperation" RENAME COLUMN "verifiedNoDisbursement" TO "missingColumn"');
    try { expect((await reverse(reverseRequest("reverse-key"), reverseParams)).status).toBe(500); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "RefundOperation" RENAME COLUMN "missingColumn" TO "verifiedNoDisbursement"'); }
    expect(await db.$queryRawUnsafe<Array<unknown>>('SELECT id FROM "Payment" WHERE "reversalOfId" IS NOT NULL')).toHaveLength(0);
  });
  it.each(["PENDING", "PROCESSING", "UNKNOWN", "SUCCEEDED", "FAILED_UNVERIFIED"])("prevents a reversal against a %s refund reservation", async (state) => {
    const { operation } = await reserveRefund(store, input("40", "refund-key"));
    if (state !== "PENDING") {
      await claimRefundForDispatch(store, "hotel", operation.id, "manager");
      if (state === "UNKNOWN" || state === "SUCCEEDED") await reconcileRefund(store, "hotel", operation.id, "manager", sandbox.simulate(operation, decision(state, `event-${state}`)));
      if (state === "FAILED_UNVERIFIED") await db.$executeRawUnsafe(`UPDATE "RefundOperation" SET state='FAILED', "verifiedNoDisbursement"=false WHERE id=$1`, operation.id);
    }
    expect((await reverse(reverseRequest("reverse-key"), reverseParams)).status).toBe(409);
    expect(await db.$queryRawUnsafe<Array<unknown>>('SELECT id FROM "Payment" WHERE "reversalOfId" IS NOT NULL')).toHaveLength(0);
  });
  it("fails closed on a malformed null refund state in partially configured storage", async () => {
    const { recordClosedFolioAdjustment } = await import("@/proposals/financial-engine/closed-folio-adjustment");
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=150 WHERE id='charge'`);
    await db.$executeRawUnsafe('ALTER TABLE "RefundOperation" ALTER COLUMN state DROP NOT NULL');
    try {
      await db.$executeRawUnsafe(`INSERT INTO "RefundOperation" (id,"hotelId","folioId","originalPaymentId",amount,currency,"actorId",reason,"idempotencyKey","requestFingerprint",provider,"providerKey",state,"verifiedNoDisbursement") VALUES ('broken','hotel','folio','payment',1,'KES','manager','Fixture reason','broken-key','fingerprint','test','test-key',NULL,true)`);
      expect((await reverse(reverseRequest("malformed-state"), reverseParams)).status).toBe(409);
      await expect(recordClosedFolioAdjustment(db, { hotelId: "hotel", userId: "manager", role: "MANAGER" } as any, { folioId: "folio", sourceItemId: "charge", direction: "REDUCE_DEBT", amount: "10", reason: "Incorrect room charge", idempotencyKey: "malformed-correction" })).rejects.toMatchObject({ status: 409 });
      expect(await db.$queryRawUnsafe('SELECT id FROM "Payment" WHERE "reversalOfId" IS NOT NULL')).toHaveLength(0);
      expect(await db.$queryRawUnsafe('SELECT id FROM "FolioAdjustment"')).toHaveLength(0);
    } finally {
      await db.$executeRawUnsafe(`DELETE FROM "RefundOperation" WHERE id='broken'`);
      await db.$executeRawUnsafe('ALTER TABLE "RefundOperation" ALTER COLUMN state SET NOT NULL');
    }
  });
  it("permits reversal after a verified failed reservation and rejects refund after reversal", async () => {
    const { operation } = await reserveRefund(store, input("40", "refund-key"));
    await claimRefundForDispatch(store, "hotel", operation.id, "manager");
    await reconcileRefund(store, "hotel", operation.id, "manager", sandbox.simulate(operation, decision("FAILED", "event-failed")));
    expect((await reverse(reverseRequest("reverse-key"), reverseParams)).status).toBe(201);
    expect((await reverse(reverseRequest("reverse-key"), reverseParams)).status).toBe(200);
    await expect(reserveRefund(store, input("1", "refund-2"))).rejects.toMatchObject({ code: "REVERSAL_CONFLICT" });
  });
  it.each(["refund", "reversal"] as const)("guards the invariant when %s obtains the advisory lock first", async (first) => {
    let firstAcquired!: () => void, secondAttempted!: () => void, release!: () => void;
    const acquired = new Promise<void>(resolve => { firstAcquired = resolve; });
    const attempted = new Promise<void>(resolve => { secondAttempted = resolve; });
    gate = { first, firstAcquired, secondAttempted, release: new Promise<void>(resolve => { release = resolve; }) };
    const doRefund = () => reserveRefund(store, input("40", "race-refund"));
    const doReversal = () => reverse(reverseRequest("race-reverse"), reverseParams);
    const winner = first === "refund" ? doRefund() : doReversal();
    await acquired;
    const loser = first === "refund" ? doReversal() : doRefund();
    await attempted;
    release();
    const [a, b] = await Promise.allSettled([winner, loser]);
    expect(a.status).toBe("fulfilled");
    if (first === "refund") {
      expect(b.status).toBe("fulfilled");
      if (b.status === "fulfilled") expect((b.value as Response).status).toBe(409);
    } else {
      if (a.status === "fulfilled") expect((a.value as Response).status).toBe(201);
      expect(b.status).toBe("rejected");
    }
    const rows = await db.$queryRawUnsafe<Array<{ refunds: number; reversals: number }>>('SELECT (SELECT count(*)::int FROM "RefundOperation") refunds, (SELECT count(*)::int FROM "Payment" WHERE "reversalOfId" IS NOT NULL) reversals');
    expect(rows[0]).toEqual(first === "refund" ? { refunds: 1, reversals: 0 } : { refunds: 0, reversals: 1 });
    gate = null;
  }, 15000);
  it.each(["refund", "adjustment"] as const)("conservatively excludes refund and correction when %s locks first", async first => {
    const { recordClosedFolioAdjustment } = await import("@/proposals/financial-engine/closed-folio-adjustment");
    await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",total) VALUES ('discount','folio',-40)`);
    const adjustDb = instrumentClient(db, "adjustment");
    const adjust = () => recordClosedFolioAdjustment(adjustDb, { hotelId: "hotel", userId: "manager", role: "MANAGER" } as any, { folioId: "folio", sourceItemId: "discount", direction: "REDUCE_CREDIT", amount: "30", reason: "Incorrect discount", idempotencyKey: "correction-race" });
    const refund = () => reserveRefund(store, input("30", "refund-adjustment-race"));
    let firstAcquired!: () => void, secondAttempted!: () => void, release!: () => void;
    const acquired = new Promise<void>(resolve => { firstAcquired = resolve; });
    const attempted = new Promise<void>(resolve => { secondAttempted = resolve; });
    gate = { first, firstAcquired, secondAttempted, release: new Promise<void>(resolve => { release = resolve; }) };
    try {
      const winner = first === "refund" ? refund() : adjust(); await acquired;
      const loser = first === "refund" ? adjust() : refund(); await attempted; release();
      const [a, b] = await Promise.allSettled([winner, loser]); gate = null;
      expect(a.status).toBe("fulfilled"); expect(b.status).toBe("rejected");
      if (b.status === "rejected") {
        const error = b.reason as { code?: string; status?: number };
        expect(error.status === 409 || ["P2034", "P2010", "ADJUSTED_FOLIO"].includes(error.code ?? "")).toBe(true);
      }
      if (first === "refund") {
        await expect(adjust()).rejects.toMatchObject({ status: 409 });
        expect((await refund()).replay).toBe(true);
      } else {
        await expect(refund()).rejects.toMatchObject({ code: "ADJUSTED_FOLIO" });
        expect((await adjust()).replay).toBe(true);
      }
      const counts = await db.$queryRawUnsafe<Array<{ refunds: number; adjustments: number }>>('SELECT (SELECT count(*)::int FROM "RefundOperation") refunds, (SELECT count(*)::int FROM "FolioAdjustment") adjustments');
      expect(counts[0]).toEqual(first === "refund" ? { refunds: 1, adjustments: 0 } : { refunds: 0, adjustments: 1 });
    } finally { gate = null; release(); }
  }, 15000);
  it.each(["refund", "reversal"] as const)("excludes refund and reversal of different payments on the same folio when %s locks first", async first => {
    vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true");
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","refundCurrency") VALUES ('second','hotel','folio','cash',50,'COMPLETED','manager','KES')`);
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=60 WHERE id='charge'`);
    const refund = () => reserveRefund(store, { ...input("30", "second-refund"), originalPaymentId: "second" });
    const reversal = () => reverse(reverseRequest("first-reversal"), reverseParams);
    let firstAcquired!: () => void, secondAttempted!: () => void, release!: () => void;
    const acquired = new Promise<void>(resolve => { firstAcquired = resolve; });
    const attempted = new Promise<void>(resolve => { secondAttempted = resolve; });
    gate = { first, firstAcquired, secondAttempted, release: new Promise<void>(resolve => { release = resolve; }) };
    try {
      const winner = first === "refund" ? refund() : reversal(); await acquired;
      const loser = first === "refund" ? reversal() : refund(); await attempted; release();
      const [a, b] = await Promise.allSettled([winner, loser]); gate = null;
      expect(a.status).toBe("fulfilled");
      if (first === "refund") {
        expect(b.status).toBe("fulfilled"); if (b.status === "fulfilled") expect((b.value as Response).status).toBe(409);
        expect((await reversal()).status).toBe(409); expect((await refund()).replay).toBe(true);
      } else {
        if (a.status === "fulfilled") expect((a.value as Response).status).toBe(201);
        expect(b.status).toBe("rejected"); await expect(refund()).rejects.toMatchObject({ code: "REVERSAL_CONFLICT" });
        expect((await (await reversal()).json()).replay).toBe(true);
      }
      const counts = await db.$queryRawUnsafe<Array<{ refunds: number; reversals: number }>>('SELECT (SELECT count(*)::int FROM "RefundOperation") refunds, (SELECT count(*)::int FROM "Payment" WHERE "reversalOfId" IS NOT NULL) reversals');
      expect(counts[0]).toEqual(first === "refund" ? { refunds: 1, reversals: 0 } : { refunds: 0, reversals: 1 });
      expect(await db.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS revision FROM "Reservation" WHERE id='stay'`)).toEqual([{ revision: "1" }]);
    } finally { gate = null; release(); vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false"); }
  }, 15000);
  it.each(["reversal", "adjustment"] as const)("conservatively excludes correction and actual reversal when %s locks first", async first => {
    vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "true");
    const { recordClosedFolioAdjustment } = await import("@/proposals/financial-engine/closed-folio-adjustment");
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=150 WHERE id='charge'`);
    const adjustDb = instrumentClient(db, "adjustment");
    const adjust = () => recordClosedFolioAdjustment(adjustDb, { hotelId: "hotel", userId: "manager", role: "MANAGER" } as any, { folioId: "folio", sourceItemId: "charge", direction: "REDUCE_DEBT", amount: "30", reason: "Incorrect room charge", idempotencyKey: "reverse-correction" });
    const reversal = () => reverse(reverseRequest("correction-reverse"), reverseParams);
    let firstAcquired!: () => void, secondAttempted!: () => void, release!: () => void;
    const acquired = new Promise<void>(resolve => { firstAcquired = resolve; });
    const attempted = new Promise<void>(resolve => { secondAttempted = resolve; });
    gate = { first, firstAcquired, secondAttempted, release: new Promise<void>(resolve => { release = resolve; }) };
    try {
      const winner = first === "reversal" ? reversal() : adjust(); await acquired;
      const loser = first === "reversal" ? adjust() : reversal(); await attempted; release();
      const [a, b] = await Promise.allSettled([winner, loser]); gate = null;
      expect(a.status).toBe("fulfilled");
      if (first === "reversal") {
        if (a.status === "fulfilled") expect((a.value as Response).status).toBe(201);
        expect(b.status).toBe("rejected");
        await expect(adjust()).rejects.toMatchObject({ status: 409 });
        expect((await (await reversal()).json()).replay).toBe(true);
      } else {
        expect(b.status).toBe("fulfilled");
        if (b.status === "fulfilled") expect((b.value as Response).status).toBe(409);
        expect((await reversal()).status).toBe(409);
        expect((await adjust()).replay).toBe(true);
      }
      const rows = await db.$queryRawUnsafe<Array<{ reversals: number; adjustments: number; original: string; closed: boolean; audits: number }>>(`SELECT (SELECT count(*)::int FROM "Payment" WHERE "reversalOfId" IS NOT NULL) AS reversals,(SELECT count(*)::int FROM "FolioAdjustment") AS adjustments,(SELECT amount::text FROM "Payment" WHERE id='payment') AS original,(SELECT "isClosed" FROM "Folio" WHERE id='folio') AS closed,(SELECT count(*)::int FROM "AuditLog") AS audits`);
      expect(rows[0]).toEqual({ reversals: first === "reversal" ? 1 : 0, adjustments: first === "adjustment" ? 1 : 0, original: "100.00", closed: true, audits: 1 });
      expect(await db.$queryRawUnsafe(`SELECT "ledgerRevision"::text AS revision FROM "Reservation" WHERE id='stay'`)).toEqual([{ revision: "1" }]);
    } finally { gate = null; release(); vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false"); }
  }, 15000);
  it("allows reversal on an installation without the proposed adjustment table and fails closed on incompatible storage", async () => {
    await db.$executeRawUnsafe('ALTER TABLE "FolioAdjustment" RENAME TO "FolioAdjustment_hidden"');
    try { expect((await reverse(reverseRequest("no-adjustments"), reverseParams)).status).toBe(201); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "FolioAdjustment_hidden" RENAME TO "FolioAdjustment"'); }
    await db.$executeRawUnsafe(`DELETE FROM "Payment" WHERE "reversalOfId" IS NOT NULL`);
    await db.$executeRawUnsafe('ALTER TABLE "FolioAdjustment" RENAME COLUMN "folioId" TO "missingFolio"');
    try { expect((await reverse(reverseRequest("broken-adjustments"), reverseParams)).status).toBe(500); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "FolioAdjustment" RENAME COLUMN "missingFolio" TO "folioId"'); }
    expect(await db.$queryRawUnsafe('SELECT id FROM "Payment" WHERE "reversalOfId" IS NOT NULL')).toHaveLength(0);
    expect((await reverse(reverseRequest("broken-adjustments"), reverseParams)).status).toBe(201);
  });
  it("fails closed if adjustment storage is absent", async () => {
    await db.$executeRawUnsafe('ALTER TABLE "FolioAdjustment" RENAME TO "FolioAdjustment_hidden"');
    try { await expect(reserveRefund(store, input("30", "missing-adjustments"))).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "FolioAdjustment_hidden" RENAME TO "FolioAdjustment"'); }
    expect(await db.$queryRawUnsafe('SELECT id FROM "RefundOperation"')).toEqual([]);
    expect((await reserveRefund(store, input("30", "missing-adjustments"))).replay).toBe(false);
  });
  it("does not allow a refund and reversal both to win a parallel race", async () => {
    const results = await Promise.allSettled([reserveRefund(store, input("40", "race-refund")), reverse(reverseRequest("race-reverse"), reverseParams)]);
    const [refund, reversal] = results;
    expect(reversal.status).toBe("fulfilled");
    const reverseWon = reversal.status === "fulfilled" && reversal.value.status === 201;
    const refundWon = refund.status === "fulfilled";
    expect(Number(reverseWon) + Number(refundWon)).toBe(1);
    const counts = await db.$queryRawUnsafe<Array<{ refunds: number; reversals: number }>>('SELECT (SELECT count(*)::int FROM "RefundOperation") refunds, (SELECT count(*)::int FROM "Payment" WHERE "reversalOfId" IS NOT NULL) reversals');
    expect(counts[0].refunds + counts[0].reversals).toBe(1);
  });
  it("persists partial refund, uncertain and verified success with one linked ledger posting and replay", async () => {
    const { operation } = await reserveRefund(store, input("40", "key-1"));
    expect((await reserveRefund(store, input("40.00", "key-1"))).replay).toBe(true);
    await claimRefundForDispatch(store, "hotel", operation.id, "manager");
    await reconcileRefund(store, "hotel", operation.id, "manager", sandbox.simulate(operation, decision("UNKNOWN", "event-1")));
    await expect(reserveRefund(store, input("61", "key-2"))).rejects.toMatchObject({ code: "INSUFFICIENT_CAPACITY" });
    const result = sandbox.simulate(operation, decision("SUCCEEDED", "event-2"));
    await reconcileRefund(store, "hotel", operation.id, "manager", result);
    expect((await reconcileRefund(store, "hotel", operation.id, "manager", result)).replay).toBe(true);
    const event = await db.$queryRawUnsafe<Array<{ evidenceDigest: string; evidenceReference: string }>>('SELECT "evidenceDigest", "evidenceReference" FROM "RefundEvent" WHERE "eventKey"=$1', "event-2");
    expect(event[0].evidenceDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(event[0].evidenceReference).toBe(`sandbox-only:${event[0].evidenceDigest}`);
    const conflicting = sandbox.simulate(operation, { ...decision("SUCCEEDED", "event-2"), extra: "changed evidence" } as unknown as ProviderDecision);
    await expect(reconcileRefund(store, "hotel", operation.id, "manager", conflicting)).rejects.toMatchObject({ code: "EVENT_CONFLICT" });
    const rows = await db.$queryRawUnsafe<Array<{ amount: string; count: number }>>('SELECT sum(amount)::text AS amount, count(*)::int AS count FROM "Payment"');
    expect(rows[0]).toEqual({ amount: "60.00", count: 2 });
    expect(await db.$queryRawUnsafe<Array<unknown>>('SELECT id FROM "AuditLog"')).toHaveLength(4);
  });
  it("serializes competing reservations so at most one 70/100 refund is reserved", async () => {
    const results = await Promise.allSettled([reserveRefund(store, input("70", "race-1")), reserveRefund(store, input("70", "race-2"))]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const rows = await db.$queryRawUnsafe<Array<{ total: string; count: number }>>('SELECT SUM(amount)::text AS total, count(*)::int AS count FROM "RefundOperation"');
    expect(rows[0]).toEqual({ total: "70.00", count: 1 });
  });
  it.each(["refund", "adjustment"] as const)("reserves shared folio credit across different original payments when %s contender locks first", async first => {
    // Two $100 payments but only $100 of credit: source limits alone allow
    // both 70-unit requests even though the folio cannot fund both.
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","refundCurrency") VALUES ('second','hotel','folio','cash',100,'COMPLETED','manager','KES')`);
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=100 WHERE id='charge'`);
    const otherStore = proposedPostgresRefundStore(instrumentClient(db, "adjustment"), sandbox.verify);
    const a = () => reserveRefund(store, input("70", "folio-first"));
    const b = () => reserveRefund(otherStore, { ...input("70", "folio-second"), originalPaymentId: "second" });
    let firstAcquired!: () => void, secondAttempted!: () => void, release!: () => void;
    const acquired = new Promise<void>(resolve => { firstAcquired = resolve; });
    const attempted = new Promise<void>(resolve => { secondAttempted = resolve; });
    gate = { first, firstAcquired, secondAttempted, release: new Promise<void>(resolve => { release = resolve; }) };
    try {
      const winner = first === "refund" ? a() : b(); await acquired;
      const loser = first === "refund" ? b() : a(); await attempted; release();
      const [won, lost] = await Promise.allSettled([winner, loser]); gate = null;
      expect(won.status).toBe("fulfilled"); expect(lost.status).toBe("rejected");
      await expect(first === "refund" ? b() : a()).rejects.toMatchObject({ code: "INSUFFICIENT_FOLIO_CREDIT" });
      expect((await (first === "refund" ? a() : b())).replay).toBe(true);
      expect(await db.$queryRawUnsafe(`SELECT amount::text FROM "RefundOperation"`)).toEqual([{ amount: "70.00" }]);
      expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "AuditLog"`)).toEqual([{ count: 1 }]);
    } finally { gate = null; release(); }
  }, 15000);
  it("uses the negative success posting exactly once, holds uncertainty and releases only simulated verified failure", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","refundCurrency") VALUES ('second','hotel','folio','cash',100,'COMPLETED','manager','KES')`);
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=100 WHERE id='charge'`);
    const first = await reserveRefund(store, input("40", "credit-success"));
    await claimRefundForDispatch(store, "hotel", first.operation.id, "manager");
    await reconcileRefund(store, "hotel", first.operation.id, "manager", sandbox.simulate(first.operation, decision("SUCCEEDED", "credit-success-event")));
    const secondInput = { ...input("60", "credit-second"), originalPaymentId: "second" };
    const second = await reserveRefund(store, secondInput);
    await claimRefundForDispatch(store, "hotel", second.operation.id, "manager");
    await reconcileRefund(store, "hotel", second.operation.id, "manager", sandbox.simulate(second.operation, decision("UNKNOWN", "credit-unknown")));
    await expect(reserveRefund(store, input("1", "credit-blocked"))).rejects.toMatchObject({ code: "INSUFFICIENT_FOLIO_CREDIT" });
    await reconcileRefund(store, "hotel", second.operation.id, "manager", sandbox.simulate(second.operation, decision("FAILED", "credit-failed")));
    expect((await reserveRefund(store, { ...secondInput, idempotencyKey: "credit-released" })).replay).toBe(false);
    expect(await db.$queryRawUnsafe(`SELECT amount::text FROM "Payment" WHERE "refundOperationId" IS NOT NULL`)).toEqual([{ amount: "-40.00" }]);
  });
  it("rejects zero-credit, open, mixed or unknown currency and cross-tenant ledger contamination", async () => {
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=100 WHERE id='charge'`);
    await expect(reserveRefund(store, input("1", "no-credit"))).rejects.toMatchObject({ code: "INSUFFICIENT_FOLIO_CREDIT" });
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=0 WHERE id='charge'`);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=false WHERE id='folio'`);
    await expect(reserveRefund(store, input("1", "open"))).rejects.toThrow(/Closed folio/);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=true WHERE id='folio'`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","refundCurrency") VALUES ('second','hotel','folio','cash',1,'COMPLETED','manager','USD')`);
    await expect(reserveRefund(store, input("1", "mixed"))).rejects.toThrow(/currency/);
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "refundCurrency"=NULL WHERE id='second'`);
    await expect(reserveRefund(store, input("1", "missing-currency"))).rejects.toThrow(/currency/);
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "hotelId"='other' WHERE id='second'`);
    await expect(reserveRefund(store, input("1", "cross-tenant"))).rejects.toThrow(/tenant/);
    expect(await db.$queryRawUnsafe(`SELECT id FROM "RefundOperation"`)).toHaveLength(0);
  });
  it("does not free capacity from a terminal refund with missing evidence linkage or audit", async () => {
    const { operation } = await reserveRefund(store, input("30", "lost-proof"));
    await claimRefundForDispatch(store, "hotel", operation.id, "manager");
    await reconcileRefund(store, "hotel", operation.id, "manager", sandbox.simulate(operation, decision("FAILED", "verified-failure")));
    await db.$executeRawUnsafe(`UPDATE "RefundEvent" SET "evidenceReference"=NULL WHERE "eventKey"='verified-failure'`);
    await expect(reserveRefund(store, input("1", "missing-proof"))).rejects.toThrow(/evidence linkage/);
    await db.$executeRawUnsafe(`UPDATE "RefundEvent" SET "evidenceReference"='sandbox-only:restored-fixture' WHERE "eventKey"='verified-failure'`);
    await db.$executeRawUnsafe(`DELETE FROM "AuditLog" WHERE action='REFUND_FAILED'`);
    await expect(reserveRefund(store, input("1", "missing-audit"))).rejects.toThrow(/audit/);
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "RefundOperation"`)).toEqual([{ count: 1 }]);
  });
  it("withholds lookup and capacity when a refund event history exceeds the bounded review limit", async () => {
    const first = await reserveRefund(store, input("40", "event-limit"));
    await claimRefundForDispatch(store, "hotel", first.operation.id, "manager");
    await db.$executeRawUnsafe(`INSERT INTO "RefundEvent" (id,"refundOperationId","hotelId","folioId","actorId","fromState","toState","eventKey") SELECT 'extra-'||n,$1,'hotel','folio','manager','UNKNOWN','UNKNOWN','extra-'||n FROM generate_series(1,999) n`, first.operation.id);
    const provider = { dispatch: vi.fn(), lookup: vi.fn() };
    await expect(recoverProposedRefund(store, provider, "hotel", first.operation.id, "manager")).rejects.toThrow(/review limit/);
    await expect(reserveRefund(store, input("1", "limit-next"))).rejects.toThrow(/review limit/);
    expect(provider.lookup).not.toHaveBeenCalled();
    await db.$executeRawUnsafe(`DELETE FROM "RefundEvent" WHERE id LIKE 'extra-%'`);
    expect((await recoverProposedRefund(store, provider, "hotel", first.operation.id, "manager")).status).toBe("UNCONFIRMED");
    expect(provider.lookup).toHaveBeenCalledTimes(1);
  });
  it("never releases failed capacity when terminal event and audit actors or tenant linkage differ", async () => {
    const first = await reserveRefund(store, input("100", "terminal-actor"));
    await claimRefundForDispatch(store, "hotel", first.operation.id, "manager");
    await reconcileRefund(store, "hotel", first.operation.id, "manager", sandbox.simulate(first.operation, decision("FAILED", "terminal-actor-failure")));
    const changes = [
      [`UPDATE "RefundEvent" SET "actorId"='other' WHERE "eventKey"='terminal-actor-failure'`,`UPDATE "RefundEvent" SET "actorId"='manager' WHERE "eventKey"='terminal-actor-failure'`],
      [`UPDATE "AuditLog" SET "userId"='other' WHERE "entityId"=$1 AND action='REFUND_FAILED'`,`UPDATE "AuditLog" SET "userId"='manager' WHERE "entityId"=$1 AND action='REFUND_FAILED'`],
      [`UPDATE "RefundEvent" SET "hotelId"='other' WHERE "eventKey"='terminal-actor-failure'`,`UPDATE "RefundEvent" SET "hotelId"='hotel' WHERE "eventKey"='terminal-actor-failure'`],
    ];
    for (const [damage, repair] of changes) {
      // Use a harmless parameter in all statements so the same execution path is used.
      await db.$executeRawUnsafe(damage.includes('$1') ? damage : `${damage} AND $1::text IS NOT NULL`, first.operation.id);
      await expect(reserveRefund(store, input("100", "terminal-second")), damage).rejects.toThrow(/evidence linkage or audit/);
      await db.$executeRawUnsafe(repair.includes('$1') ? repair : `${repair} AND $1::text IS NOT NULL`, first.operation.id);
    }
    await db.$executeRawUnsafe(`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata) SELECT 'duplicate','other','other',action,entity,"entityId",metadata FROM "AuditLog" WHERE "entityId"=$1 AND action='REFUND_FAILED'`, first.operation.id);
    await expect(reserveRefund(store, input("100", "terminal-second"))).rejects.toThrow(/evidence linkage or audit/);
    await db.$executeRawUnsafe(`DELETE FROM "AuditLog" WHERE id='duplicate'`);
    expect((await reserveRefund(store, input("100", "terminal-second"))).operation.state).toBe("PENDING");
  });
  it("fails closed on corrupt success posting, unexpected pending posting and orphan posting", async () => {
    const { operation } = await reserveRefund(store, input("40", "corrupt-credit"));
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","refundOperationId") VALUES ('bad','hotel','folio','cash',-40,'PENDING','manager',$1)`, operation.id);
    await expect(reserveRefund(store, input("1", "pending-posting"))).rejects.toThrow(/Unexpected refund posting/);
    await db.$executeRawUnsafe(`UPDATE "RefundOperation" SET state='SUCCEEDED' WHERE id=$1`, operation.id);
    await expect(reserveRefund(store, input("1", "bad-success"))).rejects.toThrow(/Refund dispatch evidence is inconsistent|Terminal refund lacks/);
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "refundOperationId"='orphan',status='COMPLETED' WHERE id='bad'`);
    await db.$executeRawUnsafe(`DELETE FROM "RefundOperation" WHERE id=$1`, operation.id);
    await expect(reserveRefund(store, input("1", "orphan"))).rejects.toThrow(/Orphan refund posting/);
    expect(await db.$queryRawUnsafe(`SELECT id FROM "RefundOperation"`)).toHaveLength(0);
  });
  it("only releases failure capacity after simulated proof, never on unknown", async () => {
    const { operation } = await reserveRefund(store, input("100", "key-1"));
    await claimRefundForDispatch(store, "hotel", operation.id, "manager");
    await reconcileRefund(store, "hotel", operation.id, "manager", sandbox.simulate(operation, decision("UNKNOWN", "unknown")));
    await expect(reserveRefund(store, input("1", "key-2"))).rejects.toMatchObject({ code: "INSUFFICIENT_CAPACITY" });
    await reconcileRefund(store, "hotel", operation.id, "manager", sandbox.simulate(operation, decision("FAILED", "failed")));
    await reserveRefund(store, input("100", "key-2"));
  });
  it("rejects forged evidence and evidence for a different operation", async () => {
    const first = await reserveRefund(store, input("40", "key-1"));
    const second = await reserveRefund(store, input("30", "key-2"));
    await claimRefundForDispatch(store, "hotel", first.operation.id, "manager");
    await claimRefundForDispatch(store, "hotel", second.operation.id, "manager");
    const proof = sandbox.simulate(first.operation, decision("SUCCEEDED", "event-1"));
    await expect(reconcileRefund(store, "hotel", first.operation.id, "manager", { ...proof, signature: "0".repeat(64) })).rejects.toThrow(/signature/);
    await expect(reconcileRefund(store, "hotel", second.operation.id, "manager", proof)).rejects.toThrow(/does not match/);
    expect(await db.$queryRawUnsafe<Array<unknown>>('SELECT id FROM "Payment" WHERE "refundOperationId" IS NOT NULL')).toHaveLength(0);
  });
  it("rolls back a success posting if its audit cannot be written", async () => {
    const { operation } = await reserveRefund(store, input("100", "key-1"));
    await claimRefundForDispatch(store, "hotel", operation.id, "manager");
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT fixture_audit_fail CHECK (action <> 'REFUND_SUCCEEDED')`);
    try { await expect(reconcileRefund(store, "hotel", operation.id, "manager", sandbox.simulate(operation, decision("SUCCEEDED", "event-1")))).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT fixture_audit_fail'); }
    expect(await db.$queryRawUnsafe<Array<unknown>>('SELECT id FROM "Payment" WHERE "refundOperationId" IS NOT NULL')).toHaveLength(0);
    const rows = await db.$queryRawUnsafe<Array<{ state: string }>>('SELECT state FROM "RefundOperation"');
    expect(rows[0].state).toBe("PROCESSING");
  });
  it("rolls back reservation when audit persistence fails", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT fixture_audit_fail CHECK (action <> 'REFUND_RESERVED')`);
    try { await expect(reserveRefund(store, input("50", "key-1"))).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT fixture_audit_fail'); }
    expect(await db.$queryRawUnsafe<Array<unknown>>('SELECT id FROM "RefundOperation"')).toHaveLength(0);
    expect(await db.$queryRawUnsafe<Array<unknown>>('SELECT id FROM "RefundEvent"')).toHaveLength(0);
  });
  it("rejects missing source currency and a legacy full reversal", async () => {
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "refundCurrency"=NULL WHERE id='payment'`);
    await expect(reserveRefund(store, input("1", "key-1"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await db.$executeRawUnsafe(`UPDATE "Payment" SET "refundCurrency"='KES' WHERE id='payment'`);
    await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","reversalOfId") VALUES ('reverse','hotel','folio','cash',-100,'COMPLETED','manager','payment')`);
    await expect(reserveRefund(store, input("1", "key-1"))).rejects.toMatchObject({ code: "REVERSAL_CONFLICT" });
  });
});
