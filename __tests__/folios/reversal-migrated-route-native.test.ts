import { Prisma, PrismaClient } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ db: null as any, tenant: { hotelId: "", userId: "", role: "HOTEL_OWNER" } }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/authz", async () => {
  const { NextResponse } = await import("next/server");
  return { getTenantFromRoute: async () => state.tenant, requireRole: (role: string, allowed: string[]) => allowed.includes(role) ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 }), requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ["HOTEL_OWNER", "HOTEL_ADMIN", "MANAGER"] } };
});
const fixtureMode = process.env.LOCAL_MIGRATED_REVERSAL_FIXTURE;
const enabled = fixtureMode === "1" || fixtureMode === "chain" || fixtureMode === "chain41" || fixtureMode === "chain42" || fixtureMode === "chain44" || fixtureMode === "chain45" || fixtureMode === "final46";
const databaseName = fixtureMode === "final46" ? "hotel_saas_test_final46" : fixtureMode === "chain45" ? "hotel_saas_test_chain45" : fixtureMode === "chain44" ? "hotel_saas_test_chain44" : fixtureMode === "chain42" ? "hotel_saas_test_chain42" : fixtureMode === "chain41" ? "hotel_saas_test_chain41" : fixtureMode === "chain" ? "hotel_saas_test_chain39" : "hotel_saas_test_corrections";
let db: PrismaClient;
let POST: typeof import("@/app/api/payments/[id]/reverse/route").POST;
beforeAll(async () => {
  if (!enabled) return;
  vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000"); vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false");
  db = new PrismaClient({ datasources: { db: { url: `postgresql://postgres@127.0.0.1:55444/${databaseName}` } } });
  const identity = await db.$queryRaw<Array<{ dir: string; database: string }>>`SELECT current_setting('data_directory') AS dir,current_database() AS database`;
  if (identity.length !== 1 || path.resolve(identity[0].dir) !== path.resolve(".cache/verification/data") || identity[0].database !== databaseName) throw new Error("Refusing non-disposable verification database");
  state.db = db; ({ POST } = await import("@/app/api/payments/[id]/reverse/route"));
}, 30000);
afterAll(async () => { vi.unstubAllEnvs(); if (db) await db.$disconnect(); });

describe.skipIf(!enabled)("reversal route on migrated PostgreSQL", () => {
  it("commits a matching audited reversal and replays it without duplicates", async () => {
    const candidates = await db.$queryRaw<Array<{ id: string; hotelId: string; actorId: string; role: string }>>`
      SELECT p.id,p."hotelId",m."userId" AS "actorId",m.role::text AS role FROM "Payment" p
      JOIN "HotelMembership" m ON m."hotelId"=p."hotelId" AND m.status::text='ACTIVE' AND m.role::text IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER')
      WHERE p.status::text='COMPLETED' AND p.amount>0 AND p."reversalOfId" IS NULL
      AND NOT EXISTS (SELECT 1 FROM "Payment" r WHERE r."reversalOfId"=p.id)
      AND NOT EXISTS (SELECT 1 FROM "FolioAdjustment" a WHERE a."folioId"=p."folioId")
      AND (SELECT coalesce(sum(q.amount),0) FROM "Payment" q WHERE q."folioId"=p."folioId" AND q."hotelId"=p."hotelId" AND q.status::text='COMPLETED') >= p.amount
      LIMIT 1`;
    expect(candidates).toHaveLength(1);
    const item = candidates[0]; state.tenant = { hotelId: item.hotelId, userId: item.actorId, role: item.role };
    const body = JSON.stringify({ reason: "Migrated database verification", idempotencyKey: randomUUID() });
    const request = () => new Request(`http://localhost:3000/api/payments/${item.id}/reverse`, { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json", "x-expected-hotel-id": item.hotelId, "x-expected-actor-id": item.actorId }, body });
    const first = await POST(request(), { params: Promise.resolve({ id: item.id }) });
    expect(first.status, JSON.stringify(await first.clone().json())).toBe(201);
    const created = await first.json();
    const replay = await POST(request(), { params: Promise.resolve({ id: item.id }) });
    expect(replay.status, JSON.stringify(await replay.clone().json())).toBe(200);
    expect((await replay.json()).id).toBe(created.id);
    const evidence = await db.$queryRaw<Array<{ payments: number; audits: number }>>`SELECT (SELECT count(*)::int FROM "Payment" WHERE "reversalOfId"=${item.id}) AS payments, (SELECT count(*)::int FROM "AuditLog" WHERE action='PAYMENT_REVERSED' AND "entityId"=${created.id}) AS audits`;
    expect(evidence[0]).toEqual({ payments: 1, audits: 1 });
  }, 30000);
  it("serializes competing database reversals and retains exactly one audit", async () => {
    const rows = await db.$queryRaw<Array<{ id: string; hotelId: string; folioId: string; methodId: string; actorId: string; amount: string }>>`
      SELECT p.id,p."hotelId",p."folioId",p."paymentMethodId" AS "methodId",m."userId" AS "actorId",p.amount::text AS amount
      FROM "Payment" p JOIN "HotelMembership" m ON m."hotelId"=p."hotelId" AND m.status::text='ACTIVE' AND m.role::text IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER')
      WHERE p.status::text='COMPLETED' AND p.amount>0 AND p."reversalOfId" IS NULL
      AND NOT EXISTS (SELECT 1 FROM "Payment" r WHERE r."reversalOfId"=p.id)
      AND NOT EXISTS (SELECT 1 FROM "FolioAdjustment" a WHERE a."folioId"=p."folioId") LIMIT 1`;
    expect(rows).toHaveLength(1); const original = rows[0];
    let arrived = 0; let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const run = () => db.$transaction(async tx => {
      arrived++; if (arrived === 2) release(); await barrier;
      const id = randomUUID();
      await tx.$executeRaw`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,"reversalOfId","reversalReason",status,"cashierId","createdAt") VALUES (${id},${original.hotelId},${original.folioId},${original.methodId},-CAST(${original.amount} AS numeric),${original.id},'Concurrent verification','COMPLETED',${original.actorId},now())`;
      await tx.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"createdAt") VALUES (${randomUUID()},${original.hotelId},${original.actorId},'PAYMENT_REVERSED','Payment',${id},jsonb_build_object('originalPaymentId',${original.id},'folioId',${original.folioId},'reason','Concurrent verification','amount',(-CAST(${original.amount} AS numeric))::text),now())`;
    }, { timeout: 10000 });
    const outcomes = await Promise.allSettled([run(), run()]);
    expect(outcomes.filter(x => x.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter(x => x.status === "rejected")).toHaveLength(1);
    const evidence = await db.$queryRaw<Array<{ payments: number; audits: number }>>`SELECT (SELECT count(*)::int FROM "Payment" WHERE "reversalOfId"=${original.id}) AS payments, (SELECT count(*)::int FROM "AuditLog" a JOIN "Payment" p ON p.id=a."entityId" WHERE p."reversalOfId"=${original.id} AND a.action='PAYMENT_REVERSED') AS audits`;
    expect(evidence[0]).toEqual({ payments: 1, audits: 1 });
  }, 30000);

  it("arbitrates concurrent correction and reversal on the same folio", async () => {
    const rows = await db.$queryRaw<Array<{ id: string; hotelId: string; folioId: string; methodId: string; actorId: string; sourceId: string; amount: string }>>`
      SELECT p.id,p."hotelId",p."folioId",p."paymentMethodId" AS "methodId",m."userId" AS "actorId",i.id AS "sourceId",p.amount::text AS amount
      FROM "Payment" p JOIN "HotelMembership" m ON m."hotelId"=p."hotelId" AND m.status::text='ACTIVE' AND m.role::text IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER')
      JOIN "FolioItem" i ON i."folioId"=p."folioId" AND i.total>1
      WHERE p.status::text='COMPLETED' AND p.amount>0 AND p."reversalOfId" IS NULL
      AND NOT EXISTS (SELECT 1 FROM "FolioFinancialMode" fm WHERE fm."folioId"=p."folioId" AND fm."hotelId"=p."hotelId") LIMIT 1`;
    expect(rows).toHaveLength(1); const original = rows[0];
    let arrived = 0; let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const wait = async () => { arrived++; if (arrived === 2) release(); await barrier; };
    const reverse = db.$transaction(async tx => {
      await wait(); const id = randomUUID();
      await tx.$executeRaw`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,"reversalOfId","reversalReason",status,"cashierId","createdAt") VALUES (${id},${original.hotelId},${original.folioId},${original.methodId},-CAST(${original.amount} AS numeric),${original.id},'Concurrent verification','COMPLETED',${original.actorId},now())`;
      await tx.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"createdAt") VALUES (${randomUUID()},${original.hotelId},${original.actorId},'PAYMENT_REVERSED','Payment',${id},jsonb_build_object('originalPaymentId',${original.id},'folioId',${original.folioId},'reason','Concurrent verification','amount',(-CAST(${original.amount} AS numeric))::text),now())`;
    }, { timeout: 10000 });
    const adjust = db.$transaction(async tx => {
      await wait(); const posting = randomUUID(), id = randomUUID(), reason = 'Concurrent correction', key = randomUUID();
      const fingerprint = createHash("sha256").update(JSON.stringify(["closed-folio-adjustment-v1", original.hotelId, original.actorId, original.folioId, original.sourceId, "REDUCE_DEBT", "1.00", reason])).digest("hex");
      await tx.$executeRaw`INSERT INTO "FolioAdjustment" (id,"hotelId","folioId","sourceItemId","postingItemId",amount,reason,"actorId","idempotencyKey","requestFingerprint") VALUES (${id},${original.hotelId},${original.folioId},${original.sourceId},${posting},-1,${reason},${original.actorId},${key},${fingerprint})`;
      await tx.$executeRaw`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total,"createdAt") VALUES (${posting},${original.folioId},'DISCOUNT',${`Closed folio correction: ${reason}`},1,1,0,-1,now())`;
      await tx.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"createdAt") VALUES (${randomUUID()},${original.hotelId},${original.actorId},'CLOSED_FOLIO_ADJUSTED','FolioAdjustment',${id},jsonb_build_object('folioId',${original.folioId},'sourceItemId',${original.sourceId},'postingItemId',${posting},'direction','REDUCE_DEBT','amount','-1.00','reason',${reason},'balanceBefore','1.00','balanceAfter','0.00'),now())`;
    }, { timeout: 10000 });
    const outcomes = await Promise.allSettled([reverse, adjust]);
    expect(outcomes.filter(x => x.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter(x => x.status === "rejected")).toHaveLength(1);
    const result = await db.$queryRaw<Array<{ corrections: number; reversals: number }>>`SELECT (SELECT count(*)::int FROM "FolioAdjustment" WHERE "folioId"=${original.folioId}) AS corrections, (SELECT count(*)::int FROM "Payment" WHERE "folioId"=${original.folioId} AND "reversalOfId" IS NOT NULL) AS reversals`;
    expect(result[0].corrections + result[0].reversals).toBe(1);
  }, 30000);

  it("serializes concurrent corrections so their combined total cannot exceed the original charge", async () => {
    const rows = await db.$queryRaw<Array<{ hotelId: string; folioId: string; actorId: string; sourceId: string; remaining: string }>>`
      SELECT a."hotelId",a."folioId",m."userId" AS "actorId",a."sourceItemId" AS "sourceId",(i.total-sum(abs(a.amount)))::text AS remaining
      FROM "FolioAdjustment" a JOIN "FolioItem" i ON i.id=a."sourceItemId" JOIN "Folio" f ON f.id=a."folioId" AND f."isClosed"
      JOIN "HotelMembership" m ON m."hotelId"=a."hotelId" AND m.status::text='ACTIVE' AND m.role::text IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER')
      WHERE i.total>0 GROUP BY a."hotelId",a."folioId",m."userId",a."sourceItemId",i.total HAVING i.total-sum(abs(a.amount))>10 AND
      (SELECT coalesce(sum(total),0) FROM "FolioItem" WHERE "folioId"=a."folioId") -
      (SELECT coalesce(sum(amount),0) FROM "Payment" WHERE "folioId"=a."folioId" AND "hotelId"=a."hotelId" AND status::text='COMPLETED') >= (i.total-sum(abs(a.amount)))*0.60 LIMIT 1`;
    expect(rows).toHaveLength(1); const source = rows[0];
    const amount = new Prisma.Decimal(source.remaining).mul('0.60').toDecimalPlaces(2).toFixed(2);
    const raceReason = `Concurrent overcorrection ${randomUUID()}`;
    let arrived = 0; let release!: () => void; const barrier = new Promise<void>(resolve => { release = resolve; });
    const run = () => db.$transaction(async tx => {
      arrived++; if (arrived === 2) release(); await barrier;
      const posting = randomUUID(), id = randomUUID(), reason = raceReason, key = randomUUID();
      const fingerprint = createHash("sha256").update(JSON.stringify(["closed-folio-adjustment-v1", source.hotelId, source.actorId, source.folioId, source.sourceId, "REDUCE_DEBT", amount, reason])).digest("hex");
      await tx.$executeRaw`INSERT INTO "FolioAdjustment" (id,"hotelId","folioId","sourceItemId","postingItemId",amount,reason,"actorId","idempotencyKey","requestFingerprint") VALUES (${id},${source.hotelId},${source.folioId},${source.sourceId},${posting},-CAST(${amount} AS numeric),${reason},${source.actorId},${key},${fingerprint})`;
      await tx.$executeRaw`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total,"createdAt") VALUES (${posting},${source.folioId},'DISCOUNT',${`Closed folio correction: ${reason}`},1,CAST(${amount} AS numeric),0,-CAST(${amount} AS numeric),now())`;
      await tx.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"createdAt") VALUES (${randomUUID()},${source.hotelId},${source.actorId},'CLOSED_FOLIO_ADJUSTED','FolioAdjustment',${id},jsonb_build_object('folioId',${source.folioId},'sourceItemId',${source.sourceId},'postingItemId',${posting},'direction','REDUCE_DEBT','amount',(-CAST(${amount} AS numeric))::text,'reason',${reason},'balanceBefore',${amount},'balanceAfter','0.00'),now())`;
    }, { timeout: 10000 });
    const results = await Promise.allSettled([run(), run()]);
    expect(results.filter(x => x.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(x => x.status === "rejected")).toHaveLength(1);
    const data = await db.$queryRaw<Array<{ count: number }>>`SELECT count(*)::int AS count FROM "FolioAdjustment" WHERE "folioId"=${source.folioId} AND reason=${raceReason}`;
    expect(data[0].count).toBe(1);
  }, 30000);

  it("prevents an item change that races with folio closure", async () => {
    const rows = await db.$queryRaw<Array<{ hotelId: string; guestId: string }>>`SELECT "hotelId","guestId" FROM "Folio" LIMIT 1`;
    expect(rows).toHaveLength(1); const folio = randomUUID(), item = randomUUID();
    await db.$executeRaw`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed","createdAt","updatedAt") VALUES (${folio},${rows[0].hotelId},${rows[0].guestId},false,now(),now())`;
    await db.$executeRaw`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total,"createdAt") VALUES (${item},${folio},'ROOM_CHARGE','Fixture charge',1,100,0,100,now())`;
    let locked!: () => void, release!: () => void;
    const acquired = new Promise<void>(resolve => { locked = resolve; });
    const hold = new Promise<void>(resolve => { release = resolve; });
    const closing = db.$transaction(async tx => { await tx.$executeRaw`UPDATE "Folio" SET "isClosed"=true WHERE id=${folio}`; locked(); await hold; }, { timeout: 10000 });
    await acquired;
    const changing = db.$transaction(async tx => { await tx.$executeRaw`UPDATE "FolioItem" SET total=0 WHERE id=${item}`; }, { timeout: 10000 });
    await new Promise(resolve => setTimeout(resolve, 100)); release();
    const outcomes = await Promise.allSettled([closing, changing]);
    expect(outcomes.map(x => x.status)).toEqual(["fulfilled", "rejected"]);
    const result = await db.$queryRaw<Array<{ total: string; closed: boolean }>>`SELECT i.total::text AS total,f."isClosed" AS closed FROM "FolioItem" i JOIN "Folio" f ON f.id=i."folioId" WHERE i.id=${item}`;
    expect(result[0]).toEqual({ total: "100.00", closed: true });
  }, 30000);

  it("rejects an ordinary item inserted concurrently after folio closure", async () => {
    const rows = await db.$queryRaw<Array<{ hotelId: string; guestId: string }>>`SELECT "hotelId","guestId" FROM "Folio" LIMIT 1`;
    expect(rows).toHaveLength(1); const folio = randomUUID(), item = randomUUID();
    await db.$executeRaw`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed","createdAt","updatedAt") VALUES (${folio},${rows[0].hotelId},${rows[0].guestId},false,now(),now())`;
    let locked!: () => void, release!: () => void;
    const acquired = new Promise<void>(resolve => { locked = resolve; }); const hold = new Promise<void>(resolve => { release = resolve; });
    const closing = db.$transaction(async tx => { await tx.$executeRaw`UPDATE "Folio" SET "isClosed"=true WHERE id=${folio}`; locked(); await hold; }, { timeout: 10000 });
    await acquired;
    const inserting = db.$transaction(async tx => { await tx.$executeRaw`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total,"createdAt") VALUES (${item},${folio},'ROOM_CHARGE','Late item',1,100,0,100,now())`; }, { timeout: 10000 });
    await new Promise(resolve => setTimeout(resolve, 100)); release();
    const results = await Promise.allSettled([closing, inserting]);
    expect(results.map(x => x.status)).toEqual(["fulfilled", "rejected"]);
    const data = await db.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM "FolioItem" WHERE id=${item}`;
    expect(data[0].n).toBe(0);
  }, 30000);

});
