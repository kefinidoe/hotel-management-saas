// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import GuestsClient from "@/components/guests/GuestsClient";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";

const row = { id: "guest-a", fullName: "Guest A", phone: null, email: null, isArchived: false, currentRoom: null, lastStatus: null, checkInDate: null, checkOutDate: null };
const detail = { ...row, idNumber: null, nationality: null, vehicleRegistration: null, notes: null, reservations: [], folios: [] };
const key = "hms:pending-mutation:v1:hotel-a:actor-a";
function mount() { return render(<DurableMutationProvider hotelId="hotel-a" actorId="actor-a"><GuestsClient initialGuests={[row]} activeTenantId="hotel-a" activeUserId="actor-a" /></DurableMutationProvider>); }
beforeEach(() => { localStorage.clear(); Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_n: string, _o: unknown, fn: (lock: object) => Promise<unknown>) => fn({}) } }); vi.spyOn(window, "confirm").mockReturnValue(true); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it("retains a guest archive after a lost response and retries the exact reviewed action after remount", async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(detail)))
    .mockRejectedValueOnce(new Error("connection lost"))
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: "wrong", isArchived: true })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: "guest-a", isArchived: true })));
  vi.stubGlobal("fetch", fetchMock);
  const first = mount(); fireEvent.click(screen.getByText("Guest A")); fireEvent.click(await screen.findByRole("button", { name: "Archive guest" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  const saved = localStorage.getItem(key)!; expect(JSON.parse(saved).body).toBe('{"isArchived":true,"expectedIsArchived":false}');
  first.unmount(); mount(); expect(await screen.findByText(/Unresolved guest archive/)).toBeTruthy();
  fireEvent.click(screen.getByText("Retry saved request")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3)); expect(localStorage.getItem(key)).toBe(saved);
  fireEvent.click(screen.getByText("Retry saved request")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4)); await waitFor(() => expect(localStorage.getItem(key)).toBeNull());
  expect(fetchMock.mock.calls[1][1]).toEqual(fetchMock.mock.calls[3][1]);
});
