// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import HousekeepingClient from '@/components/housekeeping/HousekeepingClient';
import { DurableMutationProvider } from '@/components/recovery/DurableMutationProvider';
const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
const task = { updatedAt: '2026-01-01T00:00:00.000Z', id: 'task', status: 'NEEDS_CLEANING', priority: 'normal', roomId: 'room', roomNumber: '101', roomTypeName: 'Standard', assigneeId: null, assigneeName: null };
beforeEach(() => { refresh.mockReset(); localStorage.clear(); Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: async (_n: string, _o: unknown, fn: (lock: object) => Promise<unknown>) => fn({}) } }); });
afterEach(() => { vi.unstubAllGlobals(); });
describe('housekeeping controls', () => {
  it('offers the next cleaning stage without allowing inspection to be skipped', () => {
    render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><HousekeepingClient initialTasks={[task]} staff={[]} /></DurableMutationProvider>);
    const select = screen.getAllByRole('combobox')[1];
    expect(Array.from(select.querySelectorAll('option')).map((option) => option.value)).toEqual(['NEEDS_CLEANING', 'IN_PROGRESS']);
  });
  it('submits an inspection defect with a reason through the task mutation', async () => {
    vi.stubGlobal('prompt', vi.fn().mockReturnValue('Leaking pipe'));
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'task', status: 'NEEDS_CLEANING' }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><HousekeepingClient initialTasks={[{ ...task, status: 'READY_FOR_INSPECTION' }]} staff={[]} /></DurableMutationProvider>);
    fireEvent.click(screen.getByRole('button', { name: /fail inspection: report maintenance defect/i }));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ status: 'NEEDS_CLEANING', maintenanceIssue: 'Leaking pipe' });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
  it('recovers the control after a network error and shows feedback', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')));
    render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><HousekeepingClient initialTasks={[task]} staff={[]} /></DurableMutationProvider>);
    const select = screen.getAllByRole('combobox')[1] as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'IN_PROGRESS' } });
    await waitFor(() => expect(screen.getByText(/network/i)).toBeTruthy());
    expect(select.disabled).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });
});

it('persists an inspection defect through a lost response and remount, then retries the exact request', async () => {
  vi.stubGlobal('prompt', vi.fn().mockReturnValue('Leaking pipe'));
  const fetchMock = vi.fn().mockRejectedValueOnce(new Error('network lost'))
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'wrong', status: 'NEEDS_CLEANING' }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'task', status: 'NEEDS_CLEANING' }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  const board = () => <DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><HousekeepingClient initialTasks={[{ ...task, status: 'READY_FOR_INSPECTION' }]} staff={[]} /></DurableMutationProvider>;
  const first = render(board());
  fireEvent.click(screen.getByRole('button', { name: /fail inspection/i }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  const storageKey = 'hms:pending-mutation:v1:hotel-a:actor-a';
  const saved = localStorage.getItem(storageKey)!; expect(saved).toContain('Leaking pipe');
  first.unmount(); render(board());
  expect(await screen.findByText(/Unresolved housekeeping update/)).toBeTruthy();
  fireEvent.click(screen.getByText('Retry saved request')); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(localStorage.getItem(storageKey)).toBe(saved);
  fireEvent.click(screen.getByText('Retry saved request')); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(localStorage.getItem(storageKey)).toBeNull());
  expect(fetchMock.mock.calls[0][1]).toEqual(fetchMock.mock.calls[2][1]);
});

it('disables work on an unverified room and shows unavailable assignee safely', () => {
  render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><HousekeepingClient initialTasks={[{ ...task, roomId: null, roomNumber: 'Room unavailable', roomLinkInvalid: true, assigneeUnavailable: true }]} staff={[]} /></DurableMutationProvider>);
  expect(screen.getByText(/Room link is unavailable/)).toBeTruthy();
  expect(screen.getByText(/Previous assignee is unavailable/)).toBeTruthy();
  expect(screen.getAllByRole('combobox').every(el => (el as HTMLSelectElement).disabled)).toBe(true);
});
