import { beforeEach, describe, expect, it, vi } from 'vitest';

// Isolated route doubles only: no native database or lock/concurrency evidence.
const state = vi.hoisted(() => ({ roomStatus: 'OCCUPIED', taskStatus: 'READY_FOR_INSPECTION', updates: 0, roomUpdates: 0, activeStay: false, maintenance: false, otherTasks: false }));
vi.mock('@/lib/authz', () => ({ getTenantFromRoute: async () => ({ hotelId: 'hotel-a', userId: 'h', role: 'HOUSEKEEPER' }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { HOUSEKEEPING: ['HOUSEKEEPER'] } }));
vi.mock('@/lib/prisma', () => ({ prisma: {
  housekeepingTask: { findFirst: async () => ({ id: 'task-a', hotelId: 'hotel-a', roomId: 'room-a', status: state.taskStatus }) },
  room: { update: async ({ data }: any) => { state.roomUpdates++; state.roomStatus = data.status; } },
  $transaction: async (fn: any) => fn({
    $queryRaw: async () => [],
    auditLog: { create: async () => ({}) },
    housekeepingTask: {
      findFirst: async ({ where }: any) => typeof where.id === 'string' ? { id: 'task-a', hotelId: 'hotel-a', roomId: 'room-a', status: state.taskStatus } : state.otherTasks ? { id: 'task-b' } : null,
      updateMany: async ({ data }: any) => { state.updates++; state.taskStatus = data.status ?? state.taskStatus; return { count: 1 }; },
    },
    room: { findUnique: async () => ({ id: 'room-a', status: state.roomStatus, isActive: true }), update: async ({ data }: any) => { state.roomUpdates++; state.roomStatus = data.status; }, updateMany: async ({ where, data }: any) => { if (where.status !== state.roomStatus) return { count: 0 }; state.roomUpdates++; state.roomStatus = data.status; return { count: 1 }; } },
    reservationRoom: { findFirst: async () => state.activeStay ? { id: 'reservation-room' } : null },
    maintenanceTicket: { findFirst: async () => state.maintenance ? { id: 'maintenance' } : null },
  }),
} }));
import { PUT } from '@/app/api/housekeeping/[id]/route';
const request = (status: string) => new Request('http://localhost/api/housekeeping/task-a', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status }) });
const ctx = { params: Promise.resolve({ id: 'task-a' }) };
beforeEach(() => { state.roomStatus = 'OCCUPIED'; state.taskStatus = 'READY_FOR_INSPECTION'; state.updates = 0; state.roomUpdates = 0; state.activeStay = false; state.maintenance = false; state.otherTasks = false; });

describe('housekeeping readiness', () => {
  it.each(['OCCUPIED', 'MAINTENANCE', 'OUT_OF_ORDER', 'RESERVED'])('does not mark a %s room available from an old task', async (status) => {
    state.roomStatus = status;
    expect((await PUT(request('READY'), ctx)).status).toBe(409);
    expect(state.updates).toBe(0);
    expect(state.roomStatus).toBe(status);
  });
  it('requires an inspection stage before readiness', async () => {
    state.roomStatus = 'DIRTY'; state.taskStatus = 'NEEDS_CLEANING';
    expect((await PUT(request('READY'), ctx)).status).toBe(409);
    expect(state.updates).toBe(0);
  });
  it('rejects a room with a checked-in stay or an outstanding maintenance ticket', async () => {
    state.roomStatus = 'CLEANING'; state.activeStay = true;
    expect((await PUT(request('READY'), ctx)).status).toBe(409);
    state.activeStay = false; state.maintenance = true;
    expect((await PUT(request('READY'), ctx)).status).toBe(409);
    expect(state.updates).toBe(0);
  });
  it('completes inspection and makes a clean room available only when no other tasks remain', async () => {
    state.roomStatus = 'CLEANING';
    expect((await PUT(request('READY'), ctx)).status).toBe(200);
    expect(state.roomStatus).toBe('AVAILABLE');
  });
  it('does not declare the room ready while another cleaning task remains', async () => {
    state.roomStatus = 'CLEANING'; state.otherTasks = true;
    expect((await PUT(request('READY'), ctx)).status).toBe(200);
    expect(state.taskStatus).toBe('READY');
    expect(state.roomStatus).toBe('CLEANING');
  });
});
