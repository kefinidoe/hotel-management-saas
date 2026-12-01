import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Real handler with handwritten schema and Prisma-shaped adapter. Locks, native
// Prisma and the migrated schema are NOT exercised by this disposable fixture.
const state = vi.hoisted(() => ({ db: null as any, failAudit: false }));
vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: async () => ({ hotelId: "hotel-a", userId: "manager", role: "MANAGER" }),
  requireRole: () => null, requireModule: async () => null,
  ROLE_GROUPS: { ACCOMMODATION_PAYMENTS: ["MANAGER"], MANAGEMENT: ["MANAGER"] },
}));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: async (fn: (tx: any) => Promise<unknown>) => {
  const db = state.db; await db.exec("BEGIN");
  const tx = {
    $queryRaw: async (query: TemplateStringsArray) => query.join("").includes("AS invalid") ? [{ invalid: false }] : [],
    folio: { findUnique: async ({ where }: any) => {
      const { id, hotelId } = where.id_hotelId;
      const folio = (await db.query('SELECT * FROM folio WHERE id=$1 AND "hotelId"=$2', [id, hotelId])).rows[0];
      if (!folio) return null;
      const items = (await db.query('SELECT total FROM item WHERE "folioId"=$1', [id])).rows;
      const payments = (await db.query('SELECT * FROM payment WHERE "folioId"=$1 AND "hotelId"=$2 AND status=$3', [id, hotelId, 'COMPLETED'])).rows;
      return { ...folio, items, payments };
    } },
    paymentMethod: { findUnique: async ({ where }: any) => (await db.query('SELECT * FROM method WHERE id=$1 AND "hotelId"=$2', [where.id_hotelId.id, where.id_hotelId.hotelId])).rows[0] ?? null },
    payment: {
      findUnique: async ({ where }: any) => (await db.query('SELECT * FROM payment WHERE "hotelId"=$1 AND "idempotencyKey"=$2', [where.hotelId_idempotencyKey.hotelId, where.hotelId_idempotencyKey.idempotencyKey])).rows[0] ?? null,
      create: async ({ data }: any) => (await db.query('INSERT INTO payment (id,"hotelId","folioId","paymentMethodId",amount,reference,"idempotencyKey","requestFingerprint",status,"cashierId") VALUES (md5(random()::text),$1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *', [data.hotelId, data.folioId, data.paymentMethodId, data.amount, data.reference, data.idempotencyKey, data.requestFingerprint, data.status, data.cashierId])).rows[0],
    },
    auditLog: { create: async ({ data }: any) => { if (state.failAudit) throw new Error("audit unavailable"); await db.query('INSERT INTO audit (action, metadata, "hotelId", "userId", entity, "entityId") VALUES ($1,$2,$3,$4,$5,$6)', [data.action, JSON.stringify(data.metadata), data.hotelId, data.userId, data.entity, data.entityId]); }, findMany: async ({ where }: any) => (await db.query('SELECT metadata, "userId" FROM audit WHERE "hotelId"=$1 AND action=$2 AND entity=$3 AND "entityId"=$4 LIMIT 2', [where.hotelId, where.action, where.entity, where.entityId])).rows },
  };
  try { const result = await fn(tx); await db.exec("COMMIT"); return result; } catch (error) { await db.exec("ROLLBACK"); throw error; }
} } }));
import { POST } from "@/app/api/payments/route";
const request = (key: string, amount: number) => new Request("https://hotel.test/api/payments", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ folioId: "closed", paymentMethodId: "cash", amount, closedFolioSettlement: { reason: "Late payment" } }) });
beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(`CREATE TABLE folio (id text PRIMARY KEY, "hotelId" text NOT NULL, "isClosed" boolean NOT NULL);
    CREATE TABLE item ("folioId" text NOT NULL, total numeric NOT NULL);
    CREATE TABLE method (id text PRIMARY KEY, "hotelId" text NOT NULL, "isActive" boolean NOT NULL);
    CREATE TABLE payment (id text PRIMARY KEY, "hotelId" text NOT NULL, "folioId" text NOT NULL, "paymentMethodId" text NOT NULL, amount numeric NOT NULL, reference text, "idempotencyKey" text, "requestFingerprint" text, status text NOT NULL, "cashierId" text NOT NULL, UNIQUE("hotelId", "idempotencyKey"));
    CREATE TABLE audit (action text NOT NULL, metadata jsonb NOT NULL, "hotelId" text, "userId" text, entity text, "entityId" text);`);
});
beforeEach(async () => {
  state.failAudit = false;
  await state.db.exec(`TRUNCATE folio,item,method,payment,audit;
    INSERT INTO folio VALUES ('closed','hotel-a',true); INSERT INTO item VALUES ('closed',100);
    INSERT INTO method VALUES ('cash','hotel-a',true);`);
});
afterAll(async () => { await state.db.close(); state.db = null; });
describe("closed-folio debt payment on disposable handwritten SQL storage", () => {
  it("commits partial settlement and audit once, replays, and enforces remaining debt", async () => {
    expect((await POST(request("payment-key-1", 40))).status).toBe(201);
    expect((await POST(request("payment-key-1", 40))).status).toBe(201);
    expect((await POST(request("payment-key-2", 61))).status).toBe(400);
    expect((await POST(request("payment-key-3", 60))).status).toBe(201);
    expect((await state.db.query('SELECT sum(amount)::text AS paid, count(*)::int AS count FROM payment')).rows[0]).toEqual({ paid: '100.00', count: 2 });
    expect((await state.db.query('SELECT action, metadata FROM audit ORDER BY metadata->>\'balanceBefore\' DESC')).rows).toHaveLength(2);
    expect((await state.db.query('SELECT "isClosed" FROM folio')).rows[0]).toEqual({ isClosed: true });
  });
  it("rolls the payment back when strict audit insertion fails", async () => {
    state.failAudit = true;
    expect((await POST(request("payment-key-1", 40))).status).toBe(500);
    expect((await state.db.query('SELECT * FROM payment')).rows).toHaveLength(0);
    expect((await state.db.query('SELECT * FROM audit')).rows).toHaveLength(0);
  });
});
