import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
let mutationFingerprint: typeof import("@/lib/inventory-idempotency").mutationFingerprint;
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Disposable handwritten tables, not a migration or a deployed-schema test.
const state = vi.hoisted(() => ({ db: null as any, hotel: "hotel-a", actor: "actor-a" }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: state.hotel, userId: state.actor, role: "MANAGER" }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ["MANAGER"], ALL_STAFF: ["MANAGER"] } }));
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `expense_fixture_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let create: typeof import("@/app/api/expenses/route").POST;
let review: typeof import("@/app/api/expenses/[id]/route").PATCH;
const createBody = { category: "Supplies", description: "New soap", amount: 12.5, paymentMethod: "Cash" };
const createRequest = (key: string) => create(new Request("http://localhost/api/expenses", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify(createBody) }));
const request = (key: string, status = "APPROVED", id = "e1", headers: Record<string, string> = {}) => review(new Request(`http://localhost/api/expenses/${id}`, { method: "PATCH", headers: { "content-type": "application/json", "idempotency-key": key, ...headers }, body: JSON.stringify({ status }) }), { params: Promise.resolve({ id }) });
beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try {
    const rows = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`;
    if (path.resolve(rows[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database");
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "ExpenseStatus" AS ENUM ('PENDING_APPROVAL','APPROVED','REJECTED')`,
    `CREATE TABLE "Expense" (id text PRIMARY KEY,"hotelId" text NOT NULL,category text NOT NULL,description text NOT NULL,amount numeric(10,2) NOT NULL,"paymentMethod" text NOT NULL,supplier text,reference text,status "ExpenseStatus" NOT NULL,"requestedById" text NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY,"hotelId" text,"userId" text,action text NOT NULL,entity text NOT NULL,"entityId" text,metadata jsonb,"ipAddress" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "InventoryRequest" (id text PRIMARY KEY,"hotelId" text NOT NULL,operation text NOT NULL,"requestKey" text NOT NULL,fingerprint text NOT NULL,response jsonb NOT NULL,"statusCode" integer NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(), UNIQUE ("hotelId",operation,"requestKey"))`,
  ]) await db.$executeRawUnsafe(sql);
  state.db = db; mutationFingerprint = (await import("@/lib/inventory-idempotency")).mutationFingerprint; create = (await import("@/app/api/expenses/route")).POST; review = (await import("@/app/api/expenses/[id]/route")).PATCH;
}, 30000);
beforeEach(async () => {
  if (!enabled) return; state.hotel = "hotel-a"; state.actor = "actor-a";
  await db.$executeRawUnsafe('TRUNCATE "Expense", "AuditLog", "InventoryRequest"');
  await db.$executeRawUnsafe(`INSERT INTO "Expense" (id,"hotelId",category,description,amount,"paymentMethod",status,"requestedById") VALUES ('e1','hotel-a','Supplies','Soap',5,'Cash','PENDING_APPROVAL','actor-a'),('e2','hotel-a','Supplies','Paper',5,'Cash','PENDING_APPROVAL','actor-a'),('foreign','hotel-b','Supplies','Foreign',5,'Cash','PENDING_APPROVAL','actor-b')`);
});
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
describe.skipIf(!enabled)("expense review keyed recovery against native Prisma", () => {
  it("rolls back a corrupt expense review and permits the exact key after repair", async () => {
    await db.$executeRawUnsafe(`UPDATE "Expense" SET amount='NaN' WHERE id='e1'`);
    const result = await request('invalid-amount'); expect(result.status).toBe(409);
    expect(await db.$queryRawUnsafe(`SELECT status::text, amount::text FROM "Expense" WHERE id='e1'`)).toEqual([{ status: 'PENDING_APPROVAL', amount: 'NaN' }]);
    expect(await db.auditLog.count()).toBe(0); expect(await db.inventoryRequest.count()).toBe(0);
    await db.$executeRawUnsafe(`UPDATE "Expense" SET amount=5 WHERE id='e1'`);
    expect((await request('invalid-amount')).status).toBe(200);
    await db.$executeRawUnsafe(`UPDATE "Expense" SET amount='NaN' WHERE id='e1'`);
    expect((await request('invalid-amount')).status).toBe(409);
    await db.$executeRawUnsafe(`UPDATE "Expense" SET amount=5 WHERE id='e1'`);
    expect((await request('invalid-amount')).status).toBe(200);
  });
  it("refuses creation replay while its persisted amount is non-finite and recovers after repair", async () => {
    const first = await createRequest('bad-create-amount'); expect(first.status).toBe(201);
    const created = await first.json();
    await db.$executeRawUnsafe(`UPDATE "Expense" SET amount='NaN' WHERE id=$1`, created.id);
    expect((await createRequest('bad-create-amount')).status).toBe(409);
    expect(await db.expense.count({ where: { id: created.id } })).toBe(1);
    await db.$executeRawUnsafe(`UPDATE "Expense" SET amount=12.5 WHERE id=$1`, created.id);
    expect(await (await createRequest('bad-create-amount')).json()).toEqual(created);
  });
  it("creates and replays an audit-linked expense without duplicates, including after review", async () => {
    const [a, b] = await Promise.all([createRequest("create-key"), createRequest("create-key")]);
    expect(a.status).toBe(201); expect(b.status).toBe(201);
    const original = await a.json(); expect(await b.json()).toEqual(original);
    expect(original).toMatchObject({ hotelId: "hotel-a", requestedById: "actor-a", status: "PENDING_APPROVAL", recoveryAuditId: expect.any(String) });
    expect(await db.auditLog.count({ where: { action: "EXPENSE_CREATED" } })).toBe(1);
    expect((await request("review-new", "APPROVED", original.id)).status).toBe(200);
    expect(await (await createRequest("create-key")).json()).toEqual(original);
    expect(await db.expense.count({ where: { description: "New soap" } })).toBe(1);
    state.actor = "actor-b"; expect((await createRequest("create-key")).status).toBe(409);
  });
  it.each(["audit", "response", "status", "expense"])("fails closed on corrupted new creation replay: %s", async corruption => {
    const initial = await createRequest("corrupt-create"); const value = await initial.json(); expect(initial.status).toBe(201);
    if (corruption === "audit") await db.$executeRawUnsafe(`DELETE FROM "AuditLog" WHERE id=$1`, value.recoveryAuditId);
    if (corruption === "response") await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET response=jsonb_set(response,'{amount}','99'::jsonb) WHERE "requestKey"='corrupt-create'`);
    if (corruption === "status") await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET "statusCode"=200 WHERE "requestKey"='corrupt-create'`);
    if (corruption === "expense") await db.$executeRawUnsafe(`UPDATE "Expense" SET description='changed' WHERE id=$1`, value.id);
    await expect(createRequest("corrupt-create")).rejects.toThrow(/result|verified/i);
    expect(await db.expense.count({ where: { id: value.id } })).toBe(1);
  });
  it.each(["audit", "response", "expense"])("fails closed on corrupted new review replay: %s", async corruption => {
    const initial = await request("corrupt-review"); const value = await initial.json(); expect(initial.status).toBe(200);
    if (corruption === "audit") await db.$executeRawUnsafe(`UPDATE "AuditLog" SET metadata='{}'::jsonb WHERE id=$1`, value.recoveryAuditId);
    if (corruption === "response") await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET response=jsonb_set(response,'{status}','"REJECTED"'::jsonb) WHERE "requestKey"='corrupt-review'`);
    if (corruption === "expense") await db.$executeRawUnsafe(`DELETE FROM "Expense" WHERE id='e1'`);
    await expect(request("corrupt-review")).rejects.toThrow(/verified/);
    expect(await db.auditLog.count({ where: { action: "EXPENSE_REVIEWED" } })).toBe(1);
  });
  it("retains historical unlinked replay compatibility without attributing it to the new audit mechanism", async () => {
    const initial = await request("legacy-key"); const result = await initial.json();
    await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET fingerprint=$1,response=$2::jsonb WHERE "requestKey"='legacy-key'`, mutationFingerprint("actor-a", { id: "e1", status: "APPROVED" }), JSON.stringify({ id: "e1", status: "APPROVED" }));
    await db.$executeRawUnsafe(`DELETE FROM "AuditLog" WHERE id=$1`, result.recoveryAuditId);
    const legacy = await request("legacy-key"); expect(legacy.status).toBe(200); expect(await legacy.json()).toEqual({ id: "e1", status: "APPROVED" });
  });
  it.each(["create", "review"])("rolls back %s and audit if recovery storage fails", async operation => {
    await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" ADD CONSTRAINT reject_recovery CHECK (operation <> '${operation === "create" ? "EXPENSE_CREATE" : "EXPENSE_REVIEW"}')`);
    try { await expect(operation === "create" ? createRequest("storage-fail") : request("storage-fail")).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest" DROP CONSTRAINT reject_recovery'); }
    expect(await db.expense.count({ where: { description: "New soap" } })).toBe(0);
    expect((await db.expense.findFirstOrThrow({ where: { id: "e1" } })).status).toBe("PENDING_APPROVAL");
    expect(await db.auditLog.count()).toBe(0); expect(await db.inventoryRequest.count()).toBe(0);
    expect((await (operation === "create" ? createRequest("storage-fail") : request("storage-fail"))).status).toBe(operation === "create" ? 201 : 200);
  });
  it("rolls back expense creation and recovery key when strict audit fails", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT reject_create CHECK (action <> 'EXPENSE_CREATED')`);
    try { await expect(createRequest("create-audit-fail")).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT reject_create'); }
    expect(await db.expense.count({ where: { description: "New soap" } })).toBe(0);
    expect(await db.inventoryRequest.count({ where: { requestKey: "create-audit-fail" } })).toBe(0);
    expect((await createRequest("create-audit-fail")).status).toBe(201);
  });
  it("replays the same actor and decision, rejects actor, payload and expense changes, and scopes tenants", async () => {
    expect(await (await request("review-key")).json()).toMatchObject({ id: "e1", status: "APPROVED", recoveryAuditId: expect.any(String) });
    expect((await request("review-key")).status).toBe(200);
    expect((await request("review-key", "REJECTED")).status).toBe(409);
    expect((await request("review-key", "APPROVED", "e2")).status).toBe(409);
    state.actor = "actor-b"; expect((await request("review-key")).status).toBe(409);
    expect((await request("other-key", "APPROVED", "foreign")).status).toBe(404);
    const rows = await db.$queryRawUnsafe<Array<{ audit: number; requests: number }>>('SELECT (SELECT count(*)::int FROM "AuditLog") AS audit, (SELECT count(*)::int FROM "InventoryRequest") AS requests');
    expect(rows[0]).toEqual({ audit: 1, requests: 1 });
  });
  it("serializes identical and conflicting concurrent decisions without duplicate audit", async () => {
    const same = await Promise.all([request("same-key"), request("same-key")]); expect(same.map(r => r.status)).toEqual([200, 200]);
    const competing = await Promise.all([request("other-a", "APPROVED", "e2"), request("other-b", "REJECTED", "e2")]);
    expect(competing.map(r => r.status).sort()).toEqual([200, 400]);
    const rows = await db.$queryRawUnsafe<Array<{ audit: number; requests: number }>>('SELECT (SELECT count(*)::int FROM "AuditLog") AS audit, (SELECT count(*)::int FROM "InventoryRequest") AS requests');
    expect(rows[0]).toEqual({ audit: 2, requests: 2 });
  });
  it("rolls back review and key on strict audit failure, then permits retry", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT reject_review CHECK (action <> 'EXPENSE_REVIEWED')`);
    try { await expect(request("failure-key")).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT reject_review'); }
    const before = await db.$queryRawUnsafe<Array<{ status: string; requests: number }>>(`SELECT status::text, (SELECT count(*)::int FROM "InventoryRequest") AS requests FROM "Expense" WHERE id='e1'`);
    expect(before[0]).toEqual({ status: "PENDING_APPROVAL", requests: 0 });
    expect((await request("failure-key")).status).toBe(200);
  });
});
