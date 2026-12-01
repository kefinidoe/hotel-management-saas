import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Handwritten disposable SQL schema and adapter. Advisory locks are stubbed:
// this is not native Prisma, production-schema, or concurrency verification.
const state = vi.hoisted(() => ({ db: null as any, failRoomUpdate: false, failAudit: false, notifications: [] as any[] }));
vi.mock('@/lib/notifications', () => ({ notify: async (event: any) => { state.notifications.push(event); return true; } }));
vi.mock('@/lib/authz', () => ({ getTenantFromRoute: async () => ({ hotelId: 'hotel-a', userId: 'staff', role: 'HOUSEKEEPER' }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { HOUSEKEEPING: ['HOUSEKEEPER'] } }));
vi.mock('@/lib/prisma', () => {
  const findTask = async ({ where }: any) => {
    if (typeof where.id === 'string') return (await state.db.query('SELECT id, hotel_id AS "hotelId", room_id AS "roomId", status FROM task WHERE id=$1 AND hotel_id=$2', [where.id, where.hotelId])).rows[0] ?? null;
    return (await state.db.query("SELECT id FROM task WHERE hotel_id=$1 AND room_id=$2 AND ($3::text IS NULL OR id<>$3) AND status<>'READY' LIMIT 1", [where.hotelId, where.roomId, where.id?.not ?? null])).rows[0] ?? null;
  };
  return { prisma: {
    housekeepingTask: { findFirst: findTask },
    maintenanceTicket: { findFirst: async ({ where }: any) => (await state.db.query('SELECT id, hotel_id AS "hotelId", room_id AS "roomId", status, description FROM ticket WHERE id=$1 AND hotel_id=$2', [where.id, where.hotelId])).rows[0] ?? null },
    $transaction: async (fn: any) => {
      const db = state.db; await db.exec('BEGIN');
      const tx = {
        $queryRaw: async () => [],
        auditLog: { create: async ({ data }: any) => { if (state.failAudit) throw new Error('simulated audit failure'); return db.query('INSERT INTO audit (action, metadata) VALUES ($1,$2)', [data.action, JSON.stringify(data.metadata)]); } },
        housekeepingTask: {
          findFirst: findTask,
          updateMany: async ({ where, data }: any) => {
            if (where.roomId) return { count: (await db.query("UPDATE task SET status=$1 WHERE room_id=$2 AND hotel_id=$3 AND status<>'READY' RETURNING id", [data.status, where.roomId, where.hotelId])).rows.length };
            return { count: (await db.query('UPDATE task SET status=COALESCE($1,status) WHERE id=$2 AND hotel_id=$3 AND ($4::text IS NULL OR status=$4) RETURNING id', [data.status ?? null, where.id, where.hotelId, where.status ?? null])).rows.length };
          },
          create: async ({ data }: any) => (await db.query('INSERT INTO task (id, hotel_id, room_id, status) VALUES ($1,$2,$3,$4) RETURNING id', ['new-task', data.hotelId, data.roomId, data.status])).rows[0],
        },
        room: {
          findFirst: async ({ where }: any) => (await db.query('SELECT id FROM room WHERE id=$1 AND hotel_id=$2', [where.id, where.hotelId])).rows[0] ?? null,
          findUnique: async ({ where }: any) => (await db.query('SELECT status, is_active AS "isActive" FROM room WHERE id=$1 AND hotel_id=$2', [where.id_hotelId.id, where.id_hotelId.hotelId])).rows[0] ?? null,
          updateMany: async ({ where, data }: any) => { if (state.failRoomUpdate) throw new Error('simulated room write failure'); return { count: (await db.query('UPDATE room SET status=$1 WHERE id=$2 AND hotel_id=$3 AND status=$4 RETURNING id', [data.status, where.id, where.hotelId, where.status])).rows.length }; },
        },
        reservationRoom: { findFirst: async ({ where }: any) => (await db.query("SELECT id FROM stay WHERE room_id=$1 AND hotel_id=$2 AND status='CHECKED_IN' LIMIT 1", [where.roomId, where.reservation.hotelId])).rows[0] ?? null },
        maintenanceTicket: {
          findFirst: async ({ where }: any) => typeof where.id === 'string'
            ? (await db.query('SELECT id, hotel_id AS "hotelId", room_id AS "roomId", status, description FROM ticket WHERE id=$1 AND hotel_id=$2', [where.id, where.hotelId])).rows[0] ?? null
            : (await db.query("SELECT id FROM ticket WHERE room_id=$1 AND hotel_id=$2 AND status<>'COMPLETED' LIMIT 1", [where.roomId, where.hotelId])).rows[0] ?? null,
          updateMany: async ({ where, data }: any) => ({ count: (await db.query('UPDATE ticket SET status=COALESCE($1,status), description=COALESCE($2,description) WHERE id=$3 AND hotel_id=$4 RETURNING id', [data.status ?? null, data.description ?? null, where.id, where.hotelId])).rows.length }),
          create: async ({ data }: any) => (await db.query('INSERT INTO ticket (id,hotel_id,room_id,status,description) VALUES ($1,$2,$3,$4,$5) RETURNING id', ['ticket-a', data.hotelId, data.roomId, data.status, data.description])).rows[0],
        },
      };
      try { const result = await fn(tx); await db.exec('COMMIT'); return result; } catch (error) { await db.exec('ROLLBACK'); throw error; }
    },
  } };
});
import { PUT } from '@/app/api/housekeeping/[id]/route';
import { PUT as updateMaintenance } from '@/app/api/maintenance/[id]/route';
const context = { params: Promise.resolve({ id: 'task-a' }) };
function req(status: string, maintenanceIssue?: string) { return new Request('http://localhost/api/housekeeping/task-a', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status, maintenanceIssue }) }); }
beforeEach(async () => {
  state.db = new PGlite(); state.failRoomUpdate = false; state.failAudit = false; state.notifications = [];
  await state.db.exec(`CREATE TABLE room (id text PRIMARY KEY, hotel_id text NOT NULL, status text NOT NULL, is_active boolean NOT NULL);
    CREATE TABLE task (id text PRIMARY KEY, hotel_id text NOT NULL, room_id text NOT NULL, status text NOT NULL);
    CREATE TABLE stay (id text PRIMARY KEY, hotel_id text NOT NULL, room_id text NOT NULL, status text NOT NULL);
    CREATE TABLE ticket (id text PRIMARY KEY, hotel_id text NOT NULL, room_id text NOT NULL, status text NOT NULL, description text);
    CREATE TABLE audit (action text NOT NULL, metadata jsonb NOT NULL);
    INSERT INTO room VALUES ('room-a','hotel-a','DIRTY',true); INSERT INTO task VALUES ('task-a','hotel-a','room-a','NEEDS_CLEANING');`);
});
afterEach(async () => { await state.db.close(); });
describe('housekeeping lifecycle using disposable SQL fixture', () => {
  it('persists cleaning then inspection and availability in order', async () => {
    expect((await PUT(req('READY'), context)).status).toBe(409);
    expect((await PUT(req('IN_PROGRESS'), context)).status).toBe(200);
    expect((await state.db.query('SELECT status FROM room')).rows[0].status).toBe('CLEANING');
    expect((await PUT(req('READY_FOR_INSPECTION'), context)).status).toBe(200);
    expect((await state.db.query('SELECT status FROM room')).rows[0].status).toBe('CLEANING');
    expect((await PUT(req('READY'), context)).status).toBe(200);
    expect((await state.db.query('SELECT status FROM room')).rows[0].status).toBe('AVAILABLE');
    expect((await state.db.query('SELECT status FROM task')).rows[0].status).toBe('READY');
  });
  it('atomically fails inspection, holds the room and creates an audited repair ticket without duplicate retry', async () => {
    await state.db.exec("UPDATE room SET status='CLEANING'; UPDATE task SET status='READY_FOR_INSPECTION'");
    expect((await PUT(req('NEEDS_CLEANING', 'Leaking pipe under sink'), context)).status).toBe(200);
    expect((await state.db.query('SELECT status FROM room')).rows[0].status).toBe('MAINTENANCE');
    expect((await state.db.query('SELECT status FROM task')).rows[0].status).toBe('NEEDS_CLEANING');
    expect((await state.db.query('SELECT status,description FROM ticket')).rows).toEqual([{ status: 'OPEN', description: 'Leaking pipe under sink' }]);
    expect((await state.db.query('SELECT action FROM audit')).rows).toEqual([{ action: 'HOUSEKEEPING_INSPECTION_FAILED_MAINTENANCE' }]);
    expect((await PUT(req('NEEDS_CLEANING', 'Leaking pipe under sink'), context)).status).toBe(409);
    expect((await state.db.query('SELECT id FROM ticket')).rows).toHaveLength(1);
    expect(state.notifications).toEqual([expect.objectContaining({ hotelId: 'hotel-a', type: 'MAINTENANCE' })]);
  });
  it('carries an inspection defect through repair, cleaning, reinspection and availability', async () => {
    expect((await PUT(req('IN_PROGRESS'), context)).status).toBe(200);
    expect((await PUT(req('READY_FOR_INSPECTION'), context)).status).toBe(200);
    expect((await PUT(req('NEEDS_CLEANING', 'Leaking pipe under sink'), context)).status).toBe(200);
    expect((await PUT(req('IN_PROGRESS'), context)).status).toBe(409);
    const repair = new Request('http://localhost/api/maintenance/ticket-a', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'COMPLETED' }) });
    expect((await updateMaintenance(repair, { params: Promise.resolve({ id: 'ticket-a' }) })).status).toBe(200);
    expect((await state.db.query('SELECT status FROM room')).rows[0].status).toBe('DIRTY');
    expect((await PUT(req('IN_PROGRESS'), context)).status).toBe(200);
    expect((await PUT(req('READY_FOR_INSPECTION'), context)).status).toBe(200);
    expect((await PUT(req('READY'), context)).status).toBe(200);
    expect((await state.db.query('SELECT status FROM room')).rows[0].status).toBe('AVAILABLE');
    expect((await state.db.query('SELECT status FROM task')).rows[0].status).toBe('READY');
    expect((await state.db.query('SELECT status FROM ticket')).rows[0].status).toBe('COMPLETED');
    const actions = (await state.db.query('SELECT action FROM audit')).rows.map((row: any) => row.action);
    expect(actions).toContain('HOUSEKEEPING_INSPECTION_FAILED_MAINTENANCE');
    expect(actions).toContain('MAINTENANCE_STATUS_CHANGED');
  });
  it('rolls back defect reporting if audit fails', async () => {
    await state.db.exec("UPDATE room SET status='CLEANING'; UPDATE task SET status='READY_FOR_INSPECTION'");
    state.failAudit = true;
    await expect(PUT(req('NEEDS_CLEANING', 'Leaking pipe under sink'), context)).rejects.toThrow(/audit record/i);
    expect((await state.db.query('SELECT status FROM room')).rows[0].status).toBe('CLEANING');
    expect((await state.db.query('SELECT status FROM task')).rows[0].status).toBe('READY_FOR_INSPECTION');
    expect((await state.db.query('SELECT * FROM ticket')).rows).toHaveLength(0);
    expect(state.notifications).toHaveLength(0);
  });
  it('rolls back the task and room when the mandatory audit write fails', async () => {
    state.failAudit = true;
    await expect(PUT(req('IN_PROGRESS'), context)).rejects.toThrow(/audit record/i);
    expect((await state.db.query('SELECT status FROM room')).rows[0].status).toBe('DIRTY');
    expect((await state.db.query('SELECT status FROM task')).rows[0].status).toBe('NEEDS_CLEANING');
    expect((await state.db.query('SELECT * FROM audit')).rows).toHaveLength(0);
  });
  it('rolls back the task when the room write fails', async () => {
    state.failRoomUpdate = true;
    await expect(PUT(req('IN_PROGRESS'), context)).rejects.toThrow('simulated room write failure');
    expect((await state.db.query('SELECT status FROM room')).rows[0].status).toBe('DIRTY');
    expect((await state.db.query('SELECT status FROM task')).rows[0].status).toBe('NEEDS_CLEANING');
  });
});
