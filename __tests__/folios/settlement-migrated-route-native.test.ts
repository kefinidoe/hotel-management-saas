import { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ db: null as any, tenant: { hotelId: "", userId: "", role: "HOTEL_OWNER" } }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => state.tenant, requireRole: (role: string, allowed: string[]) => allowed.includes(role) ? null : new Response("Forbidden", { status: 403 }), requireModule: async () => null, ROLE_GROUPS: { ACCOMMODATION_PAYMENTS: ["HOTEL_OWNER", "HOTEL_ADMIN", "MANAGER"], MANAGEMENT: ["HOTEL_OWNER", "HOTEL_ADMIN", "MANAGER"] } }));
const mode = process.env.LOCAL_MIGRATED_SETTLEMENT_FIXTURE;
const enabled = mode === "chain44" || mode === "chain45";
const database = mode === "chain45" ? "hotel_saas_test_chain45" : "hotel_saas_test_chain44";
let db: PrismaClient, POST: typeof import("@/app/api/payments/route").POST;
let fixture: { hotelId: string; guestId: string; actorId: string; role: string; methodId: string };
beforeAll(async () => {
  if (!enabled) return;
  vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000"); vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false");
  db = new PrismaClient({ datasources: { db: { url: `postgresql://postgres@127.0.0.1:55444/${database}` } } });
  const identity = await db.$queryRaw<Array<{ dir: string; database: string }>>`SELECT current_setting('data_directory') AS dir,current_database() AS database`;
  if (identity.length !== 1 || path.resolve(identity[0].dir) !== path.resolve(".cache/verification/data") || identity[0].database !== database) throw new Error("Refusing non-disposable database");
  const rows = await db.$queryRaw<Array<typeof fixture>>`SELECT g."hotelId",g.id AS "guestId",m."userId" AS "actorId",m.role::text AS role, pm.id AS "methodId"
    FROM "Guest" g JOIN "HotelMembership" m ON m."hotelId"=g."hotelId" AND m.status::text='ACTIVE' AND m.role::text IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER')
    JOIN "PaymentMethod" pm ON pm."hotelId"=g."hotelId" AND pm."isActive" LIMIT 1`;
  if (rows.length !== 1) throw new Error("Missing disposable hotel fixture"); fixture = rows[0];
  state.db = db; state.tenant = { hotelId: fixture.hotelId, userId: fixture.actorId, role: fixture.role };
  ({ POST } = await import("@/app/api/payments/route"));
}, 30000);
afterAll(async () => { vi.unstubAllEnvs(); if (db) await db.$disconnect(); });
async function closedFolio() {
  const id = randomUUID();
  await db.$executeRaw`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed","createdAt","updatedAt") VALUES (${id},${fixture.hotelId},${fixture.guestId},false,now(),now())`;
  await db.$executeRaw`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total,"createdAt") VALUES (${randomUUID()},${id},'ROOM_CHARGE','Settlement fixture',1,100,0,100,now())`;
  await db.$executeRaw`UPDATE "Folio" SET "isClosed"=true WHERE id=${id}`;
  return id;
}
function request(folioId: string, key: string, amount = 40) {
  return new Request("http://localhost/api/payments", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ folioId, paymentMethodId: fixture.methodId, amount, closedFolioSettlement: { reason: "Late payment" } }) });
}
describe.skipIf(!enabled)("settlements on migrated PostgreSQL", () => {
  it("commits and replays the actual route with matching audit and no duplicate", async () => {
    const f = await closedFolio(), key = randomUUID();
    const first = await POST(request(f,key)); expect(first.status).toBe(201);
    const payment = await first.json(); const replay = await POST(request(f,key)); expect(replay.status).toBe(201);
    expect((await replay.json()).id).toBe(payment.id);
    const counts = await db.$queryRaw<Array<{ payments: number; audits: number }>>`SELECT
      (SELECT count(*)::int FROM "Payment" WHERE "folioId"=${f}) AS payments,
      (SELECT count(*)::int FROM "AuditLog" WHERE "entityId"=${payment.id} AND action='CLOSED_FOLIO_DEBT_PAYMENT_RECORDED') AS audits`;
    expect(counts[0]).toEqual({ payments: 1, audits: 1 });
  },30000);
  it("serializes competing direct-writer settlements and rolls back the losing audit", async () => {
    const folio = await closedFolio();
    const settle = async () => {
      const id = randomUUID();
      return db.$transaction(async tx => {
        const metadata = JSON.stringify({ folioId: folio, amount: "70.00", reference: null, reason: "Late payment", balanceBefore: "100.00", balanceAfter: "30.00" });
        await tx.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"createdAt") VALUES (${randomUUID()},${fixture.hotelId},${fixture.actorId},'CLOSED_FOLIO_DEBT_PAYMENT_RECORDED','Payment',${id},${metadata}::jsonb,now())`;
        await tx.$executeRaw`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","createdAt") VALUES (${id},${fixture.hotelId},${folio},${fixture.methodId},70,'COMPLETED',${fixture.actorId},now())`;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 10000 });
    };
    const results = await Promise.allSettled([settle(),settle()]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(r => r.status === "rejected")).toHaveLength(1);
    const counts = await db.$queryRaw<Array<{ payments: number; audits: number }>>`SELECT (SELECT count(*)::int FROM "Payment" WHERE "folioId"=${folio}) AS payments,
      (SELECT count(*)::int FROM "AuditLog" WHERE action='CLOSED_FOLIO_DEBT_PAYMENT_RECORDED' AND metadata->>'folioId'=${folio}) AS audits`;
    expect(counts[0]).toEqual({ payments: 1, audits: 1 });
  },30000);
  it("rejects a normal payment that races behind folio closure", async () => {
    const folio = randomUUID();
    await db.$executeRaw`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed","createdAt","updatedAt") VALUES (${folio},${fixture.hotelId},${fixture.guestId},false,now(),now())`;
    let acquired!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired=r; }), hold = new Promise<void>(r => { release=r; });
    const closing = db.$transaction(async tx => { await tx.$executeRaw`UPDATE "Folio" SET "isClosed"=true WHERE id=${folio}`; acquired(); await hold; }, { timeout: 10000 });
    await locked;
    const payment = db.$transaction(async tx => { await tx.$executeRaw`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","createdAt") VALUES (${randomUUID()},${fixture.hotelId},${folio},${fixture.methodId},10,'COMPLETED',${fixture.actorId},now())`; }, { timeout: 10000 });
    await new Promise(r => setTimeout(r,100)); release();
    const result = await Promise.allSettled([closing,payment]);
    expect(result.map(r=>r.status)).toEqual(["fulfilled","rejected"]);
    const rows = await db.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int n FROM "Payment" WHERE "folioId"=${folio}`;
    expect(rows[0].n).toBe(0);
  },30000);

  it.each([
    ["correction", Prisma.TransactionIsolationLevel.ReadCommitted], ["settlement", Prisma.TransactionIsolationLevel.ReadCommitted],
    ["correction", Prisma.TransactionIsolationLevel.RepeatableRead], ["settlement", Prisma.TransactionIsolationLevel.RepeatableRead],
    ["correction", Prisma.TransactionIsolationLevel.Serializable], ["settlement", Prisma.TransactionIsolationLevel.Serializable],
  ] as const)("serializes correction and settlement with %s first at %s", async (first, isolation) => {
    if (mode !== "chain45") return;
    const folio = await closedFolio();
    const items = await db.$queryRaw<Array<{ id: string }>>`SELECT id FROM "FolioItem" WHERE "folioId"=${folio}`;
    const source = items[0].id, adjustment = randomUUID(), posting = randomUUID(), payment = randomUUID();
    let acquired!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired=r; }), hold = new Promise<void>(r => { release=r; });
    const correction = (wait: boolean) => db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Folio" WHERE id=${folio}`;
      await tx.$executeRaw`INSERT INTO "FolioAdjustment" (id,"hotelId","folioId","sourceItemId","postingItemId",amount,reason,"actorId","idempotencyKey","requestFingerprint") VALUES (${adjustment},${fixture.hotelId},${folio},${source},${posting},-70,'Race correction',${fixture.actorId},${randomUUID()},${'a'.repeat(64)})`;
      await tx.$executeRaw`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total,"createdAt") VALUES (${posting},${folio},'DISCOUNT','Closed folio correction: Race correction',1,70,0,-70,now())`;
      await tx.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"createdAt") VALUES (${randomUUID()},${fixture.hotelId},${fixture.actorId},'CLOSED_FOLIO_ADJUSTED','FolioAdjustment',${adjustment},jsonb_build_object('folioId',${folio},'sourceItemId',${source},'postingItemId',${posting},'direction','REDUCE_DEBT','amount','-70.00','reason','Race correction','balanceBefore','100.00','balanceAfter','30.00'),now())`;
      if (wait) { acquired(); await hold; }
    }, { isolationLevel: isolation, timeout: 10000 });
    const settlement = (wait: boolean) => db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Folio" WHERE id=${folio}`;
      const metadata = JSON.stringify({ folioId: folio, amount: "70.00", reference: null, reason: "Late payment", balanceBefore: "100.00", balanceAfter: "30.00" });
      await tx.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"createdAt") VALUES (${randomUUID()},${fixture.hotelId},${fixture.actorId},'CLOSED_FOLIO_DEBT_PAYMENT_RECORDED','Payment',${payment},${metadata}::jsonb,now())`;
      await tx.$executeRaw`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","createdAt") VALUES (${payment},${fixture.hotelId},${folio},${fixture.methodId},70,'COMPLETED',${fixture.actorId},now())`;
      if (wait) { acquired(); await hold; }
    }, { isolationLevel: isolation, timeout: 10000 });
    const winner = first === "correction" ? correction(true) : settlement(true);
    await locked;
    const loser = first === "correction" ? settlement(false) : correction(false);
    await new Promise(r => setTimeout(r,100)); release();
    const results = await Promise.allSettled([winner,loser]);
    expect(results.map(r => r.status)).toEqual(["fulfilled","rejected"]);
    const rows = await db.$queryRaw<Array<{ balance: string; corrections: number; payments: number; audits: number }>>`SELECT
      ((SELECT coalesce(sum(total),0) FROM "FolioItem" WHERE "folioId"=${folio})-(SELECT coalesce(sum(amount),0) FROM "Payment" WHERE "folioId"=${folio} AND status='COMPLETED'))::text AS balance,
      (SELECT count(*)::int FROM "FolioAdjustment" WHERE "folioId"=${folio}) AS corrections,
      (SELECT count(*)::int FROM "Payment" WHERE "folioId"=${folio}) AS payments,
      (SELECT count(*)::int FROM "AuditLog" WHERE "entityId" IN (${adjustment},${payment})) AS audits`;
    expect(rows[0]).toEqual({ balance: "30.00", corrections: first === "correction" ? 1 : 0, payments: first === "settlement" ? 1 : 0, audits: 1 });
  },30000);

});
