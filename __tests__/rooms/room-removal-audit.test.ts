import { beforeEach, describe, expect, it, vi } from 'vitest';
const s = vi.hoisted(() => ({ status: 'AVAILABLE', active: true, reservations: [] as any[], changes: 0, audits: [] as any[] }));
vi.mock('@/lib/authz', () => ({ getTenantFromRoute: async () => ({ hotelId: 'hotel-a', userId: 'manager', role: 'MANAGER' }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ['MANAGER'] } }));
vi.mock('@/lib/prisma', () => ({ prisma: { $transaction: async (fn: any) => fn({
  $queryRaw: async () => [],
  room: {
    findUnique: async () => ({ id: 'room-a', hotelId: 'hotel-a', number: '101', isActive: s.active, status: s.status, reservationRooms: s.reservations }),
    update: async ({ data }: any) => { s.changes++; s.active = data.isActive; s.status = data.status; return { id: 'room-a', number: '101', isActive: s.active }; },
  },
  auditLog: { create: async ({ data }: any) => { s.audits.push(data); } },
}) } }));
import { DELETE } from '@/app/api/rooms/[id]/route';
const ctx = { params: Promise.resolve({ id: 'room-a' }) };
const request = () => new Request('http://localhost/api/rooms/room-a', { method: 'DELETE' });
beforeEach(() => { s.status = 'AVAILABLE'; s.active = true; s.reservations = []; s.changes = 0; s.audits = []; });
describe('safe room removal with route doubles', () => {
  it('rejects an occupied room even when its reservation record is inconsistent', async () => {
    s.status = 'OCCUPIED';
    expect((await DELETE(request(), ctx)).status).toBe(409); expect(s.changes).toBe(0);
  });
  it('audits room removal within the transaction and does not audit an idempotent replay', async () => {
    expect((await DELETE(request(), ctx)).status).toBe(200);
    expect(s.audits).toEqual([expect.objectContaining({ action: 'ROOM_DEACTIVATED', entityId: 'room-a' })]);
    expect((await DELETE(request(), ctx)).status).toBe(200); expect(s.audits).toHaveLength(1);
  });
});
