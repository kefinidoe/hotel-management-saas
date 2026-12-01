import { beforeEach, describe, expect, it, vi } from 'vitest';

// Route-level test doubles, not native PostgreSQL or concurrency tests.
const state = vi.hoisted(() => ({ role: 'MANAGER', roomStatus: 'OCCUPIED', created: 0, updates: 0, locks: 0, notificationLookupFails: false, audits: [] as any[] }));
vi.mock('@/lib/authz', async () => { const { NextResponse } = await import('next/server'); return { getTenantFromRoute: async () => ({ hotelId: 'hotel-a', userId: 'manager', role: state.role }), requireRole: (role: string, roles: string[]) => roles.includes(role) ? null : NextResponse.json({ error: 'Forbidden' }, { status: 403 }), requireModule: async () => null, ROLE_GROUPS: { MAINTENANCE: ['MANAGER', 'TECHNICIAN'], MANAGEMENT: ['MANAGER'] } }; });
vi.mock('@/lib/notifications', () => ({ notify: async () => {} }));
vi.mock('@/lib/prisma', () => ({ prisma: {
  room: { findFirst: async () => { if (state.notificationLookupFails) throw new Error('lookup unavailable'); return { number: '101' }; } },
  $transaction: async (fn: any) => fn({
    $queryRaw: async () => { state.locks++; },
    auditLog: { create: async ({ data }: any) => { state.audits.push(data); } },
    room: {
      findFirst: async ({ where }: any) => where.hotelId === 'hotel-a' ? { id: 'room-a', status: state.roomStatus } : null,
      update: async ({ data }: any) => { state.updates++; state.roomStatus = data.status; },
    },
    reservationRoom: { findFirst: async () => null },
    maintenanceTicket: { create: async ({ data }: any) => { state.created++; return { id: 'ticket', ...data }; } },
  }),
} }));
import { POST } from '@/app/api/maintenance/route';
const req = (takeOutOfService: boolean) => new Request('http://localhost/api/maintenance', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Repair', roomId: 'room-a', takeOutOfService }) });
beforeEach(() => { state.role = 'MANAGER'; state.roomStatus = 'OCCUPIED'; state.created = 0; state.updates = 0; state.locks = 0; state.notificationLookupFails = false; state.audits = []; });
describe('maintenance creation and occupancy', () => {
  it('does not overwrite an occupied room when taking it out of service', async () => {
    expect((await POST(req(true))).status).toBe(409);
    expect(state.created).toBe(0); expect(state.updates).toBe(0); expect(state.roomStatus).toBe('OCCUPIED');
  });
  it('holds a vacant room for an unresolved ticket even if the optional flag is false', async () => {
    state.roomStatus = 'AVAILABLE';
    expect((await POST(req(false))).status).toBe(201);
    expect(state.roomStatus).toBe('MAINTENANCE');
  });
  it('requires management to move an out-of-order room into maintenance', async () => {
    state.roomStatus = 'OUT_OF_ORDER'; state.role = 'TECHNICIAN';
    expect((await POST(req(true))).status).toBe(403);
    expect(state.created).toBe(0); expect(state.roomStatus).toBe('OUT_OF_ORDER');
    state.role = 'MANAGER';
    expect((await POST(req(true))).status).toBe(201);
    expect(state.roomStatus).toBe('MAINTENANCE');
    expect(state.audits).toEqual([expect.objectContaining({ action: 'MAINTENANCE_CREATED', metadata: expect.objectContaining({ roomHeld: true }) })]);
  });
  it('rejects malformed input and a non-boolean out-of-service flag before writing', async () => {
    const bad = new Request('http://localhost/api/maintenance', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
    expect((await POST(bad)).status).toBe(400);
    const coercion = new Request('http://localhost/api/maintenance', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Repair', roomId: 'room-a', takeOutOfService: 'false' }) });
    expect((await POST(coercion)).status).toBe(400);
    expect(state.created).toBe(0); expect(state.updates).toBe(0);
  });
  it('returns the committed ticket even if the post-commit notification lookup fails', async () => {
    state.roomStatus = 'AVAILABLE'; state.notificationLookupFails = true;
    const response = await POST(req(false));
    expect(response.status).toBe(201);
    expect(state.created).toBe(1); expect(state.roomStatus).toBe('MAINTENANCE');
    expect(state.audits).toHaveLength(1);
  });
  it('allows an informational ticket for an occupied room without changing its status', async () => {
    expect((await POST(req(false))).status).toBe(201);
    expect(state.created).toBe(1); expect(state.updates).toBe(0); expect(state.roomStatus).toBe('OCCUPIED'); expect(state.locks).toBe(1);
  });
});
