import { beforeEach, describe, expect, it, vi } from 'vitest';
const s = vi.hoisted(() => ({ status: 'AVAILABLE', activeReservation: false, writes: 0, audits: [] as any[] }));
vi.mock('@/lib/authz', () => ({ getTenantFromRoute: async () => ({ hotelId: 'hotel-a', userId: 'manager', role: 'MANAGER' }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ['MANAGER'] } }));
vi.mock('@/lib/prisma', () => ({ prisma: {
  room: { findUnique: async () => ({ id: 'r', number: '101', roomTypeId: 'type', status: s.status, isActive: true }) },
  $transaction: async (fn: any) => fn({
    $queryRaw: async () => [],
    room: { findUnique: async () => ({ status: s.status, isActive: true }), updateMany: async ({ where, data }: any) => { if (where.status !== s.status || where.hotelId !== 'hotel-a') return { count: 0 }; s.status = data.status; s.writes++; return { count: 1 }; } },
    reservationRoom: { findFirst: async () => s.activeReservation ? { id: 'active' } : null },
    auditLog: { create: async ({ data }: any) => { s.audits.push(data); } },
  }),
} }));
import { PUT } from '@/app/api/rooms/[id]/route';
const ctx = { params: Promise.resolve({ id: 'r' }) };
const request = () => new Request('http://localhost/api/rooms/r', { method: 'PUT', body: JSON.stringify({ status: 'OUT_OF_ORDER' }) });
beforeEach(() => { s.status = 'AVAILABLE'; s.activeReservation = false; s.writes = 0; s.audits = []; });
describe('management out-of-order hold (route doubles)', () => {
  it('holds a vacant room and audits it', async () => { expect((await PUT(request(), ctx)).status).toBe(200); expect(s.status).toBe('OUT_OF_ORDER'); expect(s.audits).toEqual([expect.objectContaining({ action: 'ROOM_OUT_OF_ORDER' })]); });
  it('rejects an active reservation', async () => { s.activeReservation = true; expect((await PUT(request(), ctx)).status).toBe(409); expect(s.writes).toBe(0); });
  it.each(['OCCUPIED', 'RESERVED', 'MAINTENANCE'])('rejects unsafe %s transition', async status => { s.status = status; expect((await PUT(request(), ctx)).status).toBe(409); expect(s.writes).toBe(0); });
});
