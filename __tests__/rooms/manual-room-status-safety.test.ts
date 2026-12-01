import { beforeEach, describe, expect, it, vi } from 'vitest';
const s = vi.hoisted(() => ({ status: 'DIRTY', writes: [] as any[] }));
vi.mock('@/lib/authz', () => ({ getTenantFromRoute: async () => ({ hotelId: 'hotel-a', userId: 'manager', role: 'MANAGER' }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: [] } }));
vi.mock('@/lib/prisma', () => {
  const room = {
    findUnique: async () => ({ id: 'room-a', hotelId: 'hotel-a', number: '101', roomTypeId: 'type-a', status: s.status, isActive: true, notes: null, floor: null }),
    update: async (args: any) => { s.writes.push(args); return { id: 'room-a', ...args.data, roomType: { baseRate: 100 } }; },
  };
  return { prisma: { room, $transaction: async (fn: any) => fn({ room, $queryRaw: async (parts: TemplateStringsArray) => parts.join('').includes('FROM "RoomType"') ? [{ id: 'type-a', rate: '100' }] : [{ id: 'room-a' }] }) } };
});
import { PUT } from '@/app/api/rooms/[id]/route';
const ctx = { params: Promise.resolve({ id: 'room-a' }) };
const req = (body: any) => new Request('http://localhost/api/rooms/room-a', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
beforeEach(() => { s.status = 'DIRTY'; s.writes = []; });
describe('room metadata edits cannot bypass room lifecycle', () => {
  it('rejects manually marking an unclean room available', async () => {
    expect((await PUT(req({ status: 'AVAILABLE' }), ctx)).status).toBe(409);
    expect(s.writes).toHaveLength(0);
  });
  it('does not rewrite a stale room status during metadata edits, even if a client sends the current status', async () => {
    expect((await PUT(req({ status: 'DIRTY', notes: 'note' }), ctx)).status).toBe(200);
    expect(s.writes[0].data).not.toHaveProperty('status');
  });
  it('does not deactivate rooms through the metadata route', async () => {
    expect((await PUT(req({ isActive: false }), ctx)).status).toBe(409);
    expect(s.writes).toHaveLength(0);
  });
});
