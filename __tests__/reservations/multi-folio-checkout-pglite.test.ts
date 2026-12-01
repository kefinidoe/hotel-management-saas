import { folioFinancialFingerprint } from "@/lib/folio-financial-snapshot";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Disposable handwritten schema and adapter: tests real service transactions and
// SQL rollback, not native Prisma, migrated schema, advisory locks or concurrency.
const state = vi.hoisted(() => ({ db: null as any, failAudit: false }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  $transaction: async (fn: (tx: any) => Promise<unknown>) => {
    const db = state.db;
    await db.exec("BEGIN");
    const tx = {
      $queryRaw: async (query: TemplateStringsArray) => query.join("").includes("AS invalid") ? [{ invalid: false }] : [],
      // Handwritten PGlite adapter has no deferred evidence constraints;
      // native migrated-database suites cover constraint enforcement.
      $executeRaw: async (query: TemplateStringsArray) => {
        if (query.join("") !== "SET CONSTRAINTS ALL IMMEDIATE") throw new Error("Unexpected raw statement");
        return 0;
      },
      reservation: {
        findUnique: async ({ where }: any) => {
          const { id, hotelId } = where.id_hotelId;
          const r = (await db.query('SELECT * FROM reservation WHERE id=$1 AND hotel_id=$2', [id, hotelId])).rows[0];
          if (!r) return null;
          const rooms = (await db.query('SELECT room_id AS "roomId" FROM reservation_room WHERE reservation_id=$1', [id])).rows;
          const folios = (await db.query('SELECT id, is_closed AS "isClosed" FROM folio WHERE reservation_id=$1 AND hotel_id=$2 ORDER BY id', [id, hotelId])).rows;
          for (const folio of folios) {
            folio.items = (await db.query(`SELECT id::text, total, 'OTHER_SERVICE' AS type, 'fixture' AS description, 1 AS quantity, total AS "unitPrice", 0 AS "taxRate" FROM item WHERE folio_id=$1`, [folio.id])).rows;
            folio.payments = (await db.query(`SELECT id::text, amount, status, NULL::text AS "reversalOfId", NULL::text AS reference, 'fixture' AS "paymentMethodId" FROM payment WHERE folio_id=$1 AND hotel_id=$2`, [folio.id, hotelId])).rows;
          }
          return { ...r, rooms, folios };
        },
        update: async ({ where, data }: any) => db.query('UPDATE reservation SET status=$1 WHERE id=$2 AND hotel_id=$3', [data.status, where.id_hotelId.id, where.id_hotelId.hotelId]),
      },
      folio: { update: async ({ where, data }: any) => db.query('UPDATE folio SET is_closed=$1 WHERE id=$2 AND hotel_id=$3', [data.isClosed, where.id_hotelId.id, where.id_hotelId.hotelId]) },
      reservationRoom: { findFirst: async ({ where }: any) => (await db.query(`SELECT rr.room_id FROM reservation_room rr JOIN reservation r ON r.id=rr.reservation_id WHERE rr.room_id=$1 AND r.hotel_id=$2 AND r.status='CHECKED_IN' AND r.id<>$3 LIMIT 1`, [where.roomId, where.reservation.hotelId, where.reservation.id.not])).rows[0] ?? null },
      maintenanceTicket: { findFirst: async ({ where }: any) => (await db.query("SELECT id FROM ticket WHERE hotel_id=$1 AND room_id=$2 AND status<>'COMPLETED' LIMIT 1", [where.hotelId, where.roomId])).rows[0] ?? null },
      room: { findUnique: async ({ where }: any) => (await db.query('SELECT status FROM room WHERE id=$1 AND hotel_id=$2', [where.id_hotelId.id, where.id_hotelId.hotelId])).rows[0] ?? null, updateMany: async ({ where, data }: any) => ({ count: (await db.query('UPDATE room SET status=$1 WHERE id=$2 AND hotel_id=$3 AND status=$4 RETURNING id', [data.status, where.id, where.hotelId, where.status])).rows.length }) },
      housekeepingTask: { create: async ({ data }: any) => db.query('INSERT INTO task (hotel_id, room_id, status) VALUES ($1,$2,$3)', [data.hotelId, data.roomId, data.status]) },
      auditLog: { create: async ({ data }: any) => {
        if (state.failAudit) throw new Error('test audit failure');
        return db.query('INSERT INTO audit (hotel_id, actor, action, metadata) VALUES ($1,$2,$3,$4)', [data.hotelId, data.userId, data.action, JSON.stringify(data.metadata)]);
      } },
    };
    try { const result = await fn(tx); await db.exec('COMMIT'); return result; }
    catch (error) { await db.exec('ROLLBACK'); throw error; }
  },
} }));
vi.mock("@/lib/authz", async () => {
  const { ROLE_GROUPS, hasRole } = await import("@/lib/permissions");
  return { ROLE_GROUPS, requireRole: (role: any, roles: any) => hasRole(role, roles) ? null : new Response(null, { status: 403 }) };
});
import { executeCheckOut } from "@/lib/stay-service";
async function fingerprint(id: string) {
  const f = (await state.db.query('SELECT id, is_closed AS "isClosed" FROM folio WHERE id=$1', [id])).rows[0];
  f.items = (await state.db.query(`SELECT id::text, total, 'OTHER_SERVICE' AS type, 'fixture' AS description, 1 AS quantity, total AS "unitPrice", 0 AS "taxRate" FROM item WHERE folio_id=$1`, [id])).rows;
  f.payments = (await state.db.query(`SELECT id::text, amount, status, NULL::text AS "reversalOfId", NULL::text AS reference, 'fixture' AS "paymentMethodId" FROM payment WHERE folio_id=$1 AND hotel_id='hotel-a'`, [id])).rows;
  return folioFinancialFingerprint(f);
}
const tenant = { hotelId: "hotel-a", userId: "staff", role: "RECEPTIONIST" } as any;

beforeEach(async () => {
  state.failAudit = false;
  state.db = new PGlite();
  await state.db.exec(`
    CREATE TABLE reservation (id text PRIMARY KEY, hotel_id text NOT NULL, status text NOT NULL);
    CREATE TABLE room (id text PRIMARY KEY, hotel_id text NOT NULL, status text NOT NULL);
    CREATE TABLE reservation_room (reservation_id text NOT NULL, room_id text NOT NULL);
    CREATE TABLE folio (id text PRIMARY KEY, hotel_id text NOT NULL, reservation_id text NOT NULL, is_closed boolean NOT NULL);
    CREATE TABLE item (folio_id text NOT NULL, total numeric NOT NULL, id serial PRIMARY KEY);
    CREATE TABLE payment (hotel_id text NOT NULL, folio_id text NOT NULL, amount numeric NOT NULL, status text NOT NULL, id serial PRIMARY KEY);
    CREATE TABLE task (hotel_id text NOT NULL, room_id text NOT NULL, status text NOT NULL);
    CREATE TABLE ticket (id text PRIMARY KEY, hotel_id text NOT NULL, room_id text NOT NULL, status text NOT NULL);
    CREATE TABLE audit (hotel_id text NOT NULL, actor text NOT NULL, action text NOT NULL, metadata jsonb NOT NULL);
    INSERT INTO reservation VALUES ('stay','hotel-a','CHECKED_IN');
    INSERT INTO room VALUES ('r1','hotel-a','OCCUPIED'),('r2','hotel-a','OCCUPIED');
    INSERT INTO reservation_room VALUES ('stay','r1'),('stay','r2');
    INSERT INTO folio VALUES ('a','hotel-a','stay',false),('b','hotel-a','stay',false);
    INSERT INTO item (folio_id,total) VALUES ('a', 100.25),('b', 50.75);
    INSERT INTO payment (hotel_id,folio_id,amount,status) VALUES ('hotel-a','a',100.25,'COMPLETED'),('hotel-a','b',50.75,'COMPLETED');
  `);
});
afterEach(async () => { await state.db.close(); state.db = null; });

describe('multi-folio checkout using disposable SQL storage', () => {
  it('refuses checkout if exact balanced totals cannot be represented in its numeric response', async () => {
    await state.db.exec(`DELETE FROM item; DELETE FROM payment; INSERT INTO item (folio_id,total) VALUES ('a',90071992547409.91); INSERT INTO payment (hotel_id,folio_id,amount,status) VALUES ('hotel-a','a',90071992547409.91,'COMPLETED')`);
    const review = [{ folioId: 'a', balance: '0.00', fingerprint: await fingerprint('a') }, { folioId: 'b', balance: '0.00', fingerprint: await fingerprint('b') }];
    await expect(executeCheckOut(tenant, { reservationId:'stay', expectedFolioBalances:review })).rejects.toThrow(/precision/);
    expect((await state.db.query(`SELECT status FROM reservation WHERE id='stay'`)).rows).toEqual([{status:'CHECKED_IN'}]);
    expect((await state.db.query(`SELECT count(*)::int AS count FROM audit`)).rows).toEqual([{count:0}]);
  });
  it('closes both folios and persists checkout, room and audit changes together', async () => {
    const result = await executeCheckOut(tenant, { reservationId: 'stay', expectedFolioBalances: [{ folioId: 'a', balance: '0.00', fingerprint: await fingerprint('a') }, { folioId: 'b', balance: '0.00', fingerprint: await fingerprint('b') }] });
    expect(result).toMatchObject({ required: 151, paid: 151, balance: 0, folioIds: ['a', 'b'] });
    expect((await state.db.query('SELECT is_closed FROM folio ORDER BY id')).rows).toEqual([{ is_closed: true }, { is_closed: true }]);
    expect((await state.db.query('SELECT status FROM room ORDER BY id')).rows).toEqual([{ status: 'DIRTY' }, { status: 'DIRTY' }]);
    expect((await state.db.query('SELECT * FROM task')).rows).toHaveLength(2);
    const audit = (await state.db.query('SELECT actor, action, metadata FROM audit')).rows[0];
    expect(audit).toMatchObject({ actor: 'staff', action: 'CHECK_OUT', metadata: { folioBalances: [{ folioId: 'a', balance: '0.00', wasClosed: false }, { folioId: 'b', balance: '0.00', wasClosed: false }] } });
    await expect(executeCheckOut(tenant, { reservationId: 'stay' })).rejects.toThrow('Only a checked-in reservation');
    expect((await state.db.query('SELECT * FROM task')).rows).toHaveLength(2);
  });
  it('sends a checked-out room with an open repair to maintenance while retaining cleaning work', async () => {
    await state.db.exec("INSERT INTO ticket VALUES ('t1','hotel-a','r1','OPEN')");
    await executeCheckOut(tenant, { reservationId: 'stay', expectedFolioBalances: [{ folioId: 'a', balance: '0.00', fingerprint: await fingerprint('a') }, { folioId: 'b', balance: '0.00', fingerprint: await fingerprint('b') }] });
    expect((await state.db.query("SELECT status FROM room WHERE id='r1'")).rows[0].status).toBe('MAINTENANCE');
    expect((await state.db.query("SELECT status FROM task WHERE room_id='r1'")).rows).toEqual([{ status: 'NEEDS_CLEANING' }]);
  });
  it.each(['OUT_OF_ORDER', 'MAINTENANCE'])('preserves %s at checkout while creating cleaning work', async (status) => {
    await state.db.query('UPDATE room SET status=$1 WHERE id=$2', [status, 'r1']);
    await executeCheckOut(tenant, { reservationId: 'stay', expectedFolioBalances: [{ folioId: 'a', balance: '0.00', fingerprint: await fingerprint('a') }, { folioId: 'b', balance: '0.00', fingerprint: await fingerprint('b') }] });
    expect((await state.db.query('SELECT status FROM room WHERE id=$1', ['r1'])).rows[0].status).toBe(status);
    expect((await state.db.query('SELECT status FROM task WHERE room_id=$1', ['r1'])).rows).toEqual([{ status: 'NEEDS_CLEANING' }]);
  });
  it('rolls back checkout if another checked-in stay shares the room', async () => {
    await state.db.exec("INSERT INTO reservation VALUES ('other','hotel-a','CHECKED_IN'); INSERT INTO reservation_room VALUES ('other','r1')");
    await expect(executeCheckOut(tenant, { reservationId: 'stay', expectedFolioBalances: [{ folioId: 'a', balance: '0.00', fingerprint: await fingerprint('a') }, { folioId: 'b', balance: '0.00', fingerprint: await fingerprint('b') }] })).rejects.toThrow(/another checked-in stay/i);
    expect((await state.db.query("SELECT status FROM reservation WHERE id='stay'")).rows[0].status).toBe('CHECKED_IN');
    expect((await state.db.query('SELECT is_closed FROM folio ORDER BY id')).rows).toEqual([{ is_closed: false }, { is_closed: false }]);
    expect((await state.db.query('SELECT * FROM task')).rows).toHaveLength(0);
  });
  it('refuses an unpaid second folio and another hotel without changing records', async () => {
    await state.db.exec("DELETE FROM payment WHERE folio_id='b'");
    await expect(executeCheckOut(tenant, { reservationId: 'stay' })).rejects.toThrow('is still due');
    await expect(executeCheckOut({ ...tenant, hotelId: 'hotel-b' }, { reservationId: 'stay' })).rejects.toThrow('Reservation not found');
    expect((await state.db.query('SELECT is_closed FROM folio ORDER BY id')).rows).toEqual([{ is_closed: false }, { is_closed: false }]);
    expect((await state.db.query('SELECT * FROM task')).rows).toHaveLength(0);
    expect((await state.db.query('SELECT status FROM reservation')).rows[0].status).toBe('CHECKED_IN');
  });
  it('rejects a stale multi-folio override and records an approved override with the exact balances', async () => {
    await state.db.exec("DELETE FROM payment WHERE folio_id='b'");
    const manager = { ...tenant, role: 'MANAGER', userId: 'manager' };
    const options = { reservationId: 'stay', allowOutstandingBalance: true, overrideReason: 'Invoice approved', expectedFolioBalances: [{ folioId: 'a', balance: '0.00', fingerprint: await fingerprint('a') }, { folioId: 'b', balance: '50.00', fingerprint: await fingerprint('b') }] };
    await expect(executeCheckOut(manager, options)).rejects.toThrow('Folio balances changed');
    expect((await state.db.query('SELECT is_closed FROM folio ORDER BY id')).rows).toEqual([{ is_closed: false }, { is_closed: false }]);
    options.expectedFolioBalances[1].balance = '50.75';
    const result = await executeCheckOut(manager, options);
    expect(result).toMatchObject({ balance: 50.75 });
    const audit = (await state.db.query('SELECT actor, action, metadata FROM audit')).rows[0];
    expect(audit).toMatchObject({ actor: 'manager', action: 'CHECK_OUT_WITH_BALANCE', metadata: { overrideReason: 'Invoice approved', folioBalances: [{ folioId: 'a', balance: '0.00', wasClosed: false }, { folioId: 'b', balance: '50.75', wasClosed: false }] } });
  });
  it('rejects a single-folio acknowledgement after a charge, payment or reversal changes the balance', async () => {
    await state.db.exec("DELETE FROM payment WHERE folio_id='b'; DELETE FROM item WHERE folio_id='b'; DELETE FROM folio WHERE id='b'; DELETE FROM payment WHERE folio_id='a'");
    const manager = { ...tenant, role: 'MANAGER', userId: 'manager' };
    const options = { reservationId: 'stay', allowOutstandingBalance: true, overrideReason: 'Invoice approved', expectedFolioBalances: [{ folioId: 'a', balance: '100.25', fingerprint: await fingerprint('a') }] };
    await state.db.exec("INSERT INTO item (folio_id,total) VALUES ('a', 10)");
    await expect(executeCheckOut(manager, options)).rejects.toThrow('Folio balances changed');
    await state.db.exec("DELETE FROM item WHERE total=10; INSERT INTO payment (hotel_id,folio_id,amount,status) VALUES ('hotel-a','a',25,'COMPLETED')");
    await expect(executeCheckOut(manager, options)).rejects.toThrow('Folio balances changed');
    await state.db.exec("INSERT INTO payment (hotel_id,folio_id,amount,status) VALUES ('hotel-a','a',-5,'COMPLETED')");
    await expect(executeCheckOut(manager, options)).rejects.toThrow('Folio balances changed');
    await state.db.exec("INSERT INTO payment (hotel_id,folio_id,amount,status) VALUES ('hotel-a','a',80.25,'COMPLETED')");
    await expect(executeCheckOut(manager, options)).rejects.toThrow('Folio balances changed');
    expect((await state.db.query('SELECT status FROM reservation')).rows[0].status).toBe('CHECKED_IN');
    expect((await state.db.query('SELECT * FROM audit')).rows).toHaveLength(0);
  });
  it('invalidates an acknowledgement after offsetting ledger entries and accepts a newly reviewed snapshot', async () => {
    await state.db.exec("DELETE FROM payment WHERE folio_id='b'; DELETE FROM item WHERE folio_id='b'; DELETE FROM folio WHERE id='b'; DELETE FROM payment WHERE folio_id='a'");
    const manager = { ...tenant, role: 'MANAGER', userId: 'manager' };
    const options = { reservationId: 'stay', allowOutstandingBalance: true, overrideReason: 'Invoice approved', expectedFolioBalances: [{ folioId: 'a', balance: '100.25', fingerprint: await fingerprint('a') }] };
    await state.db.exec("INSERT INTO item (folio_id,total) VALUES ('a', 10); INSERT INTO payment (hotel_id,folio_id,amount,status) VALUES ('hotel-a','a',10,'COMPLETED')");
    await expect(executeCheckOut(manager, options)).rejects.toThrow('financial transactions changed');
    expect((await state.db.query('SELECT status FROM reservation')).rows[0].status).toBe('CHECKED_IN');
    expect((await state.db.query('SELECT * FROM audit')).rows).toHaveLength(0);
    options.expectedFolioBalances[0].fingerprint = await fingerprint('a');
    await executeCheckOut(manager, options);
    const audit = (await state.db.query('SELECT actor, metadata FROM audit')).rows[0];
    expect(audit).toMatchObject({ actor: 'manager', metadata: { acknowledgedBy: 'manager', acknowledgedAt: expect.any(String), acknowledgedFolioBalances: [{ folioId: 'a', balance: '100.25', fingerprint: options.expectedFolioBalances[0].fingerprint }], balance: 100.25 } });
  });
  it('requires a current snapshot even for a zero-balance checkout', async () => {
    const reviewed = [{ folioId: 'a', balance: '0.00', fingerprint: await fingerprint('a') }, { folioId: 'b', balance: '0.00', fingerprint: await fingerprint('b') }];
    await expect(executeCheckOut(tenant, { reservationId: 'stay' })).rejects.toThrow('Review all folio balances');
    await state.db.exec("INSERT INTO item (folio_id,total) VALUES ('a', 10); INSERT INTO payment (hotel_id,folio_id,amount,status) VALUES ('hotel-a','a',10,'COMPLETED')");
    await expect(executeCheckOut(tenant, { reservationId: 'stay', expectedFolioBalances: reviewed })).rejects.toThrow('financial transactions changed');
    reviewed[0].fingerprint = await fingerprint('a');
    await executeCheckOut(tenant, { reservationId: 'stay', expectedFolioBalances: reviewed });
    const audit = (await state.db.query('SELECT actor, metadata FROM audit')).rows[0];
    expect(audit).toMatchObject({ actor: 'staff', metadata: { acknowledgedBy: 'staff', acknowledgedAt: expect.any(String), acknowledgedFolioBalances: reviewed } });
  });
  it('rolls all changes back when the strict audit write fails', async () => {
    state.failAudit = true;
    await expect(executeCheckOut(tenant, { reservationId: 'stay', expectedFolioBalances: [{ folioId: 'a', balance: '0.00', fingerprint: await fingerprint('a') }, { folioId: 'b', balance: '0.00', fingerprint: await fingerprint('b') }] })).rejects.toThrow('audit record');
    expect((await state.db.query('SELECT is_closed FROM folio ORDER BY id')).rows).toEqual([{ is_closed: false }, { is_closed: false }]);
    expect((await state.db.query('SELECT status FROM room ORDER BY id')).rows).toEqual([{ status: 'OCCUPIED' }, { status: 'OCCUPIED' }]);
    expect((await state.db.query('SELECT status FROM reservation')).rows[0].status).toBe('CHECKED_IN');
    expect((await state.db.query('SELECT * FROM task')).rows).toHaveLength(0);
  });
});
