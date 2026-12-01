import { beforeEach, describe, expect, it, vi } from 'vitest';

// Route-level test doubles, not native database or concurrency tests.
const state = vi.hoisted(() => ({ tenant: { hotelId: 'hotel-a', userId: 'manager', role: 'MANAGER' }, roomStatus: 'OCCUPIED', otherTickets: 0, pendingTask: false, activeStay: false, roomUpdates: [] as any[], createdTasks: [] as any[], audits: [] as any[], ticket: { id: 'ticket-a', hotelId: 'hotel-a', roomId: 'room-a', status: 'OPEN' } }));
vi.mock('@/lib/authz', async () => { const { NextResponse } = await import('next/server'); return { getTenantFromRoute: async () => state.tenant, requireRole: (role: string, roles: string[]) => roles.includes(role) ? null : NextResponse.json({ error: 'Forbidden' }, { status: 403 }), requireModule: async () => null, ROLE_GROUPS: { MAINTENANCE: ['MANAGER', 'TECHNICIAN'], MANAGEMENT: ['MANAGER'] } }; });
vi.mock('@/lib/prisma', () => ({ prisma: {
  maintenanceTicket: { findFirst: async ({ where }: any) => where.hotelId === state.ticket.hotelId && where.id === state.ticket.id ? { ...state.ticket } : null },
  $transaction: async (fn: any) => fn({
    $queryRaw: async () => [],
    auditLog: { create: async ({ data }: any) => { state.audits.push(data); } },
    reservationRoom: { findFirst: async () => state.activeStay ? { id: 'stay' } : null },
    maintenanceTicket: {
      updateMany: async ({ data }: any) => { state.ticket.status = data.status ?? state.ticket.status; return { count: 1 }; },
      findFirst: async ({ where }: any) => where.id ? { ...state.ticket } : (state.otherTickets ? { id: 'other-ticket' } : null),
    },
    room: {
      findFirst: async ({ where }: any) => where.hotelId === 'hotel-a' && where.id === 'room-a' ? { id: 'room-a' } : null,
      findUnique: async ({ where }: any) => where.id_hotelId.hotelId === 'hotel-a' ? { id: 'room-a', status: state.roomStatus } : null,
      update: async (args: any) => { state.roomUpdates.push(args); state.roomStatus = args.data.status; },
      updateMany: async (args: any) => { const statusMatches = typeof args.where.status === 'string' ? state.roomStatus === args.where.status : args.where.status.in.includes(state.roomStatus); if (args.where.hotelId !== 'hotel-a' || !statusMatches) return { count: 0 }; state.roomUpdates.push(args); state.roomStatus = args.data.status; return { count: 1 }; },
    },
    housekeepingTask: {
      findFirst: async () => state.pendingTask ? { id: 'existing-task' } : null,
      updateMany: async () => ({ count: 1 }),
      create: async ({ data }: any) => { state.createdTasks.push(data); return { id: 'new-task', ...data }; },
    },
  }),
} }));
import { PUT } from '@/app/api/maintenance/[id]/route';
const request = () => new Request('http://localhost/api/maintenance/ticket-a', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'COMPLETED' }) });
const context = { params: Promise.resolve({ id: 'ticket-a' }) };
beforeEach(() => { state.tenant.role = 'MANAGER'; state.roomStatus = 'OCCUPIED'; state.otherTickets = 0; state.pendingTask = false; state.activeStay = false; state.roomUpdates = []; state.createdTasks = []; state.audits = []; state.ticket = { id: 'ticket-a', hotelId: 'hotel-a', roomId: 'room-a', status: 'OPEN' }; });

describe('maintenance completion and room readiness', () => {
  it.each(['OCCUPIED', 'DIRTY', 'CLEANING', 'OUT_OF_ORDER', 'RESERVED'])('does not mark a %s room available after maintenance', async (status) => {
    state.roomStatus = status;
    const result = await PUT(request(), context);
    expect(result.status).toBe(200);
    expect(state.roomStatus).toBe(status);
    expect(state.roomUpdates).toHaveLength(0);
  });
  it('does not release a maintenance-status room while a checked-in stay exists', async () => {
    state.roomStatus = 'MAINTENANCE'; state.activeStay = true;
    expect((await PUT(request(), context)).status).toBe(200);
    expect(state.roomStatus).toBe('MAINTENANCE'); expect(state.createdTasks).toHaveLength(0);
  });
  it('keeps a maintenance room out of service while other repairs remain open', async () => {
    state.roomStatus = 'MAINTENANCE'; state.otherTickets = 1;
    expect((await PUT(request(), context)).status).toBe(200);
    expect(state.roomStatus).toBe('MAINTENANCE');
    expect(state.createdTasks).toHaveLength(0);
  });
  it('sends a released maintenance room to cleaning and creates a task', async () => {
    state.roomStatus = 'MAINTENANCE';
    expect((await PUT(request(), context)).status).toBe(200);
    expect(state.roomStatus).toBe('DIRTY');
    expect(state.createdTasks).toEqual([expect.objectContaining({ hotelId: 'hotel-a', roomId: 'room-a', status: 'NEEDS_CLEANING' })]);
  });
  it('treats repeated completion as a no-op for room and audit', async () => {
    state.ticket.status = 'COMPLETED'; state.roomStatus = 'MAINTENANCE';
    expect((await PUT(request(), context)).status).toBe(200);
    expect(state.roomStatus).toBe('MAINTENANCE'); expect(state.createdTasks).toHaveLength(0); expect(state.audits).toHaveLength(0);
  });
  it('allows only management to reopen, holds a vacant room for repair and audits the transition', async () => {
    state.ticket.status = 'COMPLETED'; state.roomStatus = 'AVAILABLE'; state.tenant.role = 'TECHNICIAN';
    const reopen = () => new Request('http://localhost/api/maintenance/ticket-a', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'OPEN' }) });
    expect((await PUT(reopen(), context)).status).toBe(403);
    expect(state.ticket.status).toBe('COMPLETED');
    state.tenant.role = 'MANAGER';
    expect((await PUT(reopen(), context)).status).toBe(200);
    expect(state.roomStatus).toBe('MAINTENANCE');
    expect(state.audits).toEqual([expect.objectContaining({ action: 'MAINTENANCE_STATUS_CHANGED', metadata: expect.objectContaining({ from: 'COMPLETED', to: 'OPEN' }) })]);
    expect((await PUT(reopen(), context)).status).toBe(200);
    expect(state.audits).toHaveLength(1);
  });
  it('keeps the room occupied when reopening during a stay', async () => {
    state.ticket.status = 'COMPLETED'; state.roomStatus = 'OCCUPIED'; state.activeStay = true;
    const reopen = new Request('http://localhost/api/maintenance/ticket-a', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'OPEN' }) });
    expect((await PUT(reopen, context)).status).toBe(200);
    expect(state.roomStatus).toBe('OCCUPIED');
  });
  it('does not duplicate an existing incomplete cleaning task', async () => {
    state.roomStatus = 'MAINTENANCE'; state.pendingTask = true;
    expect((await PUT(request(), context)).status).toBe(200);
    expect(state.roomStatus).toBe('DIRTY');
    expect(state.createdTasks).toHaveLength(0);
  });
});
