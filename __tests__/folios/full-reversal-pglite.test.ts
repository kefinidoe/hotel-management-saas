import { PGlite } from "@electric-sql/pglite";
import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Handwritten disposable SQL schema/adapter; advisory locks and Prisma engine are not tested.
const state = vi.hoisted(() => ({ db: null as any, failAudit: false, hotelId: "hotel-a" }));
vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: "manager", role: "MANAGER" }),
  requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ["MANAGER"] },
}));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: async (fn: (tx: any) => Promise<unknown>) => {
  const db = state.db;
  await db.exec("BEGIN");
  const tx = {
    $executeRaw: async (strings: TemplateStringsArray) => { if (strings.join("").trim() !== "SET CONSTRAINTS ALL IMMEDIATE") throw new Error("Unexpected raw SQL"); await db.exec("SET CONSTRAINTS ALL IMMEDIATE"); return 0; },
    $queryRaw: async (strings: TemplateStringsArray) => strings.join("").includes("to_regclass") ? [{ name: null }] : strings.join("").includes("AS invalid") ? [{ invalid: false }] : [],
    payment: {
      findUnique: async ({ where }: any) => {
        const pair = where.id_hotelId || where.hotelId_idempotencyKey;
        const field = where.id_hotelId ? "id" : '"idempotencyKey"';
        const value = where.id_hotelId ? pair.id : pair.idempotencyKey;
        const row = (await db.query(`SELECT p.*, f."isClosed" FROM payment p JOIN folio f ON f.id=p."folioId" AND f."hotelId"=p."hotelId" WHERE p.${field}=$1 AND p."hotelId"=$2`, [value, pair.hotelId])).rows[0];
        return row ? { ...row, amount: new Prisma.Decimal(row.amount), folio: { isClosed: row.isClosed } } : null;
      },
      findFirst: async ({ where }: any) => (await db.query('SELECT id FROM payment WHERE "hotelId"=$1 AND "reversalOfId"=$2', [where.hotelId, where.reversalOfId])).rows[0] ?? null,
      aggregate: async ({ where }: any) => ({ _sum: { amount: new Prisma.Decimal((await db.query('SELECT COALESCE(SUM(amount),0)::text AS total FROM payment WHERE "hotelId"=$1 AND "folioId"=$2 AND status=$3', [where.hotelId, where.folioId, where.status])).rows[0].total) } }),
      create: async ({ data }: any) => {
        const row = (await db.query('INSERT INTO payment (id,"hotelId","folioId","paymentMethodId",amount,status,"reversalOfId","idempotencyKey","requestFingerprint","cashierId","reversalReason") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *', ['reversal', data.hotelId, data.folioId, data.paymentMethodId, data.amount.toFixed(2), data.status, data.reversalOfId, data.idempotencyKey, data.requestFingerprint, data.cashierId, data.reversalReason])).rows[0];
        return { ...row, amount: new Prisma.Decimal(row.amount) };
      },
    },
    folioItem: { aggregate: async () => ({ _sum: { total: new Prisma.Decimal((await db.query('SELECT SUM(total)::text AS total FROM folio_item')).rows[0].total) } }) },
    auditLog: { create: async ({ data }: any) => { if (state.failAudit) throw new Error("audit unavailable"); await db.query('INSERT INTO audit (action,metadata,"userId") VALUES ($1,$2,$3)', [data.action, JSON.stringify(data.metadata), data.userId]); }, findMany: async () => (await db.query('SELECT metadata,"userId" FROM audit WHERE action=$1', ['PAYMENT_REVERSED'])).rows },
  };
  try { const value = await fn(tx); await db.exec("COMMIT"); return value; }
  catch (error) { await db.exec("ROLLBACK"); throw error; }
} } }));
import { POST } from "@/app/api/payments/[id]/reverse/route";
const request = (key: string, reason = "Incorrect receipt") => new Request("https://hotel.test/api/payments/original/reverse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason, idempotencyKey: key }) });
const params = { params: Promise.resolve({ id: "original" }) };
beforeEach(async () => {
  state.db = new PGlite(); state.failAudit = false; state.hotelId = "hotel-a";
  await state.db.exec(`CREATE TABLE folio (id text PRIMARY KEY, "hotelId" text NOT NULL, "isClosed" boolean NOT NULL);
    CREATE TABLE folio_item (total numeric NOT NULL);
    CREATE TABLE payment (id text PRIMARY KEY, "hotelId" text NOT NULL, "folioId" text NOT NULL, "paymentMethodId" text NOT NULL, amount numeric NOT NULL, status text NOT NULL, "reversalOfId" text UNIQUE, "reversalReason" text, reference text, "idempotencyKey" text, "requestFingerprint" text, "cashierId" text NOT NULL DEFAULT 'manager', UNIQUE ("hotelId","idempotencyKey"));
    CREATE TABLE audit (action text NOT NULL, metadata jsonb NOT NULL, "userId" text);
    INSERT INTO folio VALUES ('folio','hotel-a',true); INSERT INTO folio_item VALUES (100);
    INSERT INTO payment (id,"hotelId","folioId","paymentMethodId",amount,status) VALUES ('original','hotel-a','folio','cash',100,'COMPLETED');`);
});
afterEach(async () => { await state.db.close(); state.db = null; });
describe("existing full payment reversal against handwritten SQL storage", () => {
  it("writes one linked negative payment and audit, replays the same key, and rejects a new key", async () => {
    const response = await POST(request("refund-key-1"), params); expect(response.status).toBe(201);
    expect((await state.db.query('SELECT amount::text, "reversalOfId" FROM payment WHERE id=$1', ['reversal'])).rows[0]).toEqual({ amount: '-100.00', reversalOfId: 'original' });
    expect((await state.db.query('SELECT action,metadata FROM audit')).rows[0]).toMatchObject({ action: 'PAYMENT_REVERSED', metadata: { folioWasClosed: true, balanceAfter: '100.00' } });
    expect((await POST(request("refund-key-1"), params)).status).toBe(200);
    expect((await POST(request("refund-key-2"), params)).status).toBe(409);
    expect((await POST(request("refund-key-1", "Different reason"), params)).status).toBe(409);
    expect((await state.db.query('SELECT * FROM audit')).rows).toHaveLength(1);
  });
  it.each(["PENDING", "FAILED", "REFUNDED"])("does not report a %s reversal replay as completed", async (status) => {
    expect((await POST(request("refund-key-1"), params)).status).toBe(201);
    await state.db.query('UPDATE payment SET status=$1 WHERE id=$2', [status, 'reversal']);
    expect((await POST(request("refund-key-1"), params)).status).toBe(409);
    expect((await state.db.query('SELECT * FROM audit')).rows).toHaveLength(1);
  });
  it("rolls back the reversal if its strict audit fails", async () => {
    state.failAudit = true;
    expect((await POST(request("refund-key-1"), params)).status).toBe(500);
    expect((await state.db.query('SELECT * FROM payment')).rows).toHaveLength(1);
    expect((await state.db.query('SELECT * FROM audit')).rows).toHaveLength(0);
  });
  it("does not reverse a payment belonging to another hotel", async () => {
    state.hotelId = 'hotel-b';
    expect((await POST(request("refund-key-1"), params)).status).toBe(404);
    expect((await state.db.query('SELECT * FROM payment')).rows).toHaveLength(1);
  });
});
