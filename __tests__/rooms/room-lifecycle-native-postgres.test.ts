import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
// pg is already a runtime dependency; this fixture uses a deliberately narrow adapter.
// @ts-expect-error This repository does not install pg's optional declaration package.
import { Pool } from 'pg';

// Opt-in local disposable PostgreSQL only. Handwritten fixture and Prisma-shaped
// adapter exercise real PostgreSQL transactions/locks, NOT native Prisma or the
// deployed schema. The test never connects to configured application databases.
const state = vi.hoisted(() => ({ pool: null as any, schema: '', lockCalls: 0, firstLocked: null as (() => void) | null, secondAttempted: null as (() => void) | null, releaseFirst: null as Promise<void> | null }));
vi.mock('@/lib/authz', () => ({ getTenantFromRoute: async () => ({ hotelId: 'hotel-a', userId: 'manager', role: 'MANAGER' }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { HOUSEKEEPING: [], MAINTENANCE: [], MANAGEMENT: [] } }));
vi.mock('@/lib/notifications', () => ({ notify: async () => true }));
vi.mock('@/lib/prisma', () => {
  const clientFor = async () => { const c = await state.pool.connect(); await c.query(`SET search_path TO "${state.schema}"`); return c; };
  const findTask = async (c: any, where: any) => {
    if (typeof where.id === 'string') return (await c.query('SELECT id, hotel_id AS "hotelId", room_id AS "roomId", status FROM task WHERE id=$1 AND hotel_id=$2', [where.id, where.hotelId])).rows[0] ?? null;
    return (await c.query("SELECT id FROM task WHERE hotel_id=$1 AND room_id=$2 AND id<>$3 AND status<>'READY' LIMIT 1", [where.hotelId, where.roomId, where.id.not])).rows[0] ?? null;
  };
  const withClient = async (fn: (c: any) => Promise<any>) => { const c = await clientFor(); try { return await fn(c); } finally { c.release(); } };
  return { prisma: {
    housekeepingTask: { findFirst: ({ where }: any) => withClient(c => findTask(c, where)) },
    room: { findFirst: ({ where }: any) => withClient(async c => (await c.query('SELECT number FROM room WHERE id=$1 AND hotel_id=$2', [where.id, where.hotelId])).rows[0] ?? null) },
    $transaction: async (fn: (tx: any) => Promise<any>) => {
      const c = await clientFor();
      try {
        await c.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
        const tx = {
          $queryRaw: async (_strings: TemplateStringsArray, key: string) => {
            const order = ++state.lockCalls;
            if (order === 2) state.secondAttempted?.();
            await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
            if (order === 1) { state.firstLocked?.(); await state.releaseFirst; }
            return [];
          },
          room: {
            findUnique: async ({ where }: any) => (await c.query('SELECT status,is_active AS "isActive" FROM room WHERE id=$1 AND hotel_id=$2', [where.id_hotelId.id, where.id_hotelId.hotelId])).rows[0] ?? null,
            findFirst: async ({ where }: any) => (await c.query('SELECT id,status FROM room WHERE id=$1 AND hotel_id=$2 AND is_active=true', [where.id, where.hotelId])).rows[0] ?? null,
            update: async ({ where, data }: any) => (await c.query('UPDATE room SET status=$1 WHERE id=$2 AND hotel_id=$3 RETURNING id', [data.status, where.id_hotelId.id, where.id_hotelId.hotelId])).rows[0],
            updateMany: async ({ where, data }: any) => ({ count: (await c.query('UPDATE room SET status=$1 WHERE id=$2 AND hotel_id=$3 AND status=$4 RETURNING id', [data.status, where.id, where.hotelId, where.status])).rowCount }),
          },
          housekeepingTask: {
            findFirst: ({ where }: any) => findTask(c, where),
            updateMany: async ({ where, data }: any) => ({ count: (await c.query('UPDATE task SET status=COALESCE($1,status) WHERE id=$2 AND hotel_id=$3 RETURNING id', [data.status ?? null, where.id, where.hotelId])).rowCount }),
          },
          reservationRoom: { findFirst: async ({ where }: any) => (await c.query("SELECT id FROM stay WHERE room_id=$1 AND hotel_id=$2 AND status='CHECKED_IN' LIMIT 1", [where.roomId, where.reservation.hotelId])).rows[0] ?? null },
          maintenanceTicket: {
            findFirst: async ({ where }: any) => (await c.query("SELECT id FROM ticket WHERE room_id=$1 AND hotel_id=$2 AND status<>'COMPLETED' LIMIT 1", [where.roomId, where.hotelId])).rows[0] ?? null,
            create: async ({ data }: any) => (await c.query('INSERT INTO ticket (id,hotel_id,room_id,status,title,priority) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,title,priority', ['ticket-a', data.hotelId, data.roomId, data.status, data.title, data.priority])).rows[0],
          },
          auditLog: { create: async ({ data }: any) => c.query('INSERT INTO audit (action) VALUES ($1)', [data.action]) },
        };
        const result = await fn(tx); await c.query('COMMIT'); return result;
      } catch (error) { await c.query('ROLLBACK'); throw error; }
      finally { c.release(); }
    },
  } };
});
import { PUT as updateTask } from '@/app/api/housekeeping/[id]/route';
import { POST as createTicket } from '@/app/api/maintenance/route';

const enabled = process.env.ROOM_LIFECYCLE_PG_TEST_SOCKET === path.resolve('.cache/native-room-test-socket');
const suite = enabled ? describe : describe.skip;
suite('native PostgreSQL room lifecycle lock interleavings', () => {
  beforeAll(async () => {
    state.schema = `fixture_${randomBytes(8).toString('hex')}`;
    state.pool = new Pool({ host: path.resolve('.cache/native-room-test-socket'), port: 55439, database: 'postgres', user: 'user', max: 4 });
    await state.pool.query(`CREATE SCHEMA "${state.schema}"`);
    await state.pool.query(`CREATE TABLE "${state.schema}".room (id text PRIMARY KEY, hotel_id text NOT NULL, number text NOT NULL, status text NOT NULL, is_active boolean NOT NULL);
      CREATE TABLE "${state.schema}".task (id text PRIMARY KEY, hotel_id text NOT NULL, room_id text NOT NULL, status text NOT NULL);
      CREATE TABLE "${state.schema}".stay (id text PRIMARY KEY, hotel_id text NOT NULL, room_id text NOT NULL, status text NOT NULL);
      CREATE TABLE "${state.schema}".ticket (id text PRIMARY KEY, hotel_id text NOT NULL, room_id text NOT NULL, status text NOT NULL, title text NOT NULL, priority text NOT NULL);
      CREATE TABLE "${state.schema}".audit (action text NOT NULL);`);
  });
  beforeEach(async () => {
    await state.pool.query(`TRUNCATE "${state.schema}".room, "${state.schema}".task, "${state.schema}".stay, "${state.schema}".ticket, "${state.schema}".audit`);
    await state.pool.query(`INSERT INTO "${state.schema}".room VALUES ('room-a','hotel-a','101','CLEANING',true); INSERT INTO "${state.schema}".task VALUES ('task-a','hotel-a','room-a','READY_FOR_INSPECTION')`);
    state.lockCalls = 0;
  });
  afterAll(async () => { if (state.pool) { await state.pool.query(`DROP SCHEMA "${state.schema}" CASCADE`); await state.pool.end(); } });
  const task = () => updateTask(new Request('http://localhost/api/housekeeping/task-a', { method: 'PUT', body: JSON.stringify({ status: 'READY' }) }), { params: Promise.resolve({ id: 'task-a' }) });
  const maintenance = () => createTicket(new Request('http://localhost/api/maintenance', { method: 'POST', body: JSON.stringify({ title: 'Broken door', roomId: 'room-a', takeOutOfService: false }) }));
  it.each(['housekeeping', 'maintenance'])('does not expose an available room with an open ticket when %s acquires the lock first', async (first) => {
    let firstLocked!: () => void, secondAttempted!: () => void, release!: () => void;
    const firstHasLock = new Promise<void>(resolve => { firstLocked = resolve; });
    const secondHasAttempted = new Promise<void>(resolve => { secondAttempted = resolve; });
    state.firstLocked = firstLocked; state.secondAttempted = secondAttempted;
    state.releaseFirst = new Promise<void>(resolve => { release = resolve; });
    const firstPromise = (first === 'housekeeping' ? task : maintenance)();
    await firstHasLock;
    const secondPromise = (first === 'housekeeping' ? maintenance : task)();
    await secondHasAttempted;
    release();
    const outcomes = await Promise.allSettled([firstPromise, secondPromise]);
    expect(outcomes[0].status).toBe('fulfilled');
    const [room, tickets] = await Promise.all([state.pool.query(`SELECT status FROM "${state.schema}".room`), state.pool.query(`SELECT status FROM "${state.schema}".ticket`)]);
    if (tickets.rows.some((ticket: any) => ticket.status !== 'COMPLETED')) expect(room.rows[0].status).not.toBe('AVAILABLE');
    expect(outcomes[1].status).toBe('fulfilled');
    if (outcomes[1].status === 'fulfilled') expect(outcomes[1].value.status).toBe(409);
  }, 15000);
});
