import { describe, it, expect, vi } from 'vitest';
import { createHmac } from 'node:crypto';

process.env.NEXTAUTH_SECRET = 'session-test-secret';
const stamp = (hash: string) => createHmac('sha256', process.env.NEXTAUTH_SECRET!).update('credential-stamp\0').update(hash).digest('hex');

/**
 * Session revocation tests.
 *
 * A JWT session carries whatever it was issued with, so these tests lock in the
 * rule that every session read re-checks the account in the database. Without
 * this, deactivating a staff member does not take effect until their token
 * expires -- which used to be 30 days.
 *
 * Note: implementations are set per test with ...Once. Using beforeEach +
 * mockReset() here makes Vitest 5 misfile a caught error from the mock as a
 * test failure, even though the callback handles it correctly.
 */

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique } } }));
vi.mock('next-auth/providers/credentials', () => ({
  default: vi.fn(),
}));
vi.mock('bcryptjs', () => ({
  default: {
    compare: vi.fn(),
    hash: vi.fn(),
  },
}));

import { authOptions } from '@/lib/auth';

const session = () => ({
  user: { name: 'A Staffer', email: 'staff@test.local', id: '' },
  expires: new Date(Date.now() + 3600_000).toISOString(),
});

const token = () => ({ credentialStamp: stamp('hash'), id: 'user_1', name: 'A Staffer', email: 'staff@test.local' });

const readSession = () =>
  (authOptions.callbacks!.session as any)({ session: session(), token: token() });

describe('session revocation', () => {
  it('returns a session for an active account', async () => {
    findUnique.mockResolvedValueOnce({ id: 'user_1', name: 'A Staffer', email: 'staff@test.local', isActive: true, passwordHash: 'hash' });
    await expect(readSession()).resolves.toMatchObject({ user: { id: 'user_1' } });
  });

  it('blocks a deactivated account on its next request', async () => {
    findUnique.mockResolvedValueOnce({ id: 'user_1', name: 'A Staffer', email: 'staff@test.local', isActive: false });
    await expect(readSession()).resolves.toBeNull();
  });

  it('blocks an account that no longer exists', async () => {
    findUnique.mockResolvedValueOnce(null);
    await expect(readSession()).resolves.toBeNull();
  });

  it('blocks a token that carries no user id', async () => {
    const s = await (authOptions.callbacks!.session as any)({ session: session(), token: {} });
    expect(s).toBeNull();
  });

  it('authoritatively syncs user details from the database on every session check', async () => {
    findUnique.mockResolvedValueOnce({ id: 'user_1', name: 'Updated Staffer', email: 'staff@test.local', isActive: true, passwordHash: 'hash' });
    const s = await readSession();
    expect(s.user.name).toBe('Updated Staffer');
  });

  it('blocks the session when account status cannot be verified', async () => {
    findUnique.mockImplementationOnce(() => {
      throw new Error('connection lost');
    });
    const s = await readSession();
    expect(s).toBeNull();
  });

  it('rejects a session after a password change and old unbound sessions', async () => {
    findUnique.mockResolvedValueOnce({ id: 'user_1', isActive: true, passwordHash: 'changed' });
    await expect(readSession()).resolves.toBeNull();
    await expect((authOptions.callbacks!.session as any)({ session: session(), token: { id: 'user_1' } })).resolves.toBeNull();
  });

  it('caps the session lifetime below the 30-day default', () => {
    expect(authOptions.session?.maxAge).toBeLessThanOrEqual(24 * 60 * 60);
  });
});
