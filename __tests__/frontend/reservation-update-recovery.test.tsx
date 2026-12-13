// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import ReservationsClient from "@/components/reservations/ReservationsClient";
import { addDays, startOfWeek } from "@/lib/dates";

vi.mock("@/components/reservations/CreateReservationModal", () => ({ default: () => null }));

const room = { id: "room-a", number: "101", roomTypeName: "Standard", baseRate: 100, status: "AVAILABLE" as const };
const type = { id: "type-a", name: "Standard", baseRate: 100, mealPlan: "BED_ONLY" };
const week = startOfWeek(new Date());
const reservation = {
  id: "res-1",
  code: "R1",
  status: "CONFIRMED",
  checkInDate: addDays(week, 1).toISOString(),
  checkOutDate: addDays(week, 3).toISOString(),
  guestName: "Guest",
  guestPhone: null,
  rooms: [{ roomId: "room-a", roomNumber: "101", rate: 100 }],
};
const reservationDetail = {
  ...reservation,
  guest: { id: "guest-1", fullName: "Guest", phone: null, email: null, idNumber: null, nationality: null, vehicleRegistration: null },
  rooms: [{ id: "rr-1", roomId: "room-a", rate: 100, room: { id: "room-a", number: "101" } }],
  folios: [],
  priceSnapshots: [],
  priceChanges: [],
  stayExtensions: [],
};
const storageKey = "hms:pending-mutation:v1:hotel-a:user-a";

function mount() {
  return render(
    <DurableMutationProvider hotelId="hotel-a" actorId="user-a">
      <ReservationsClient
        hotelId="hotel-a"
        actorId="user-a"
        rooms={[room]}
        roomTypes={[type]}
        currency="KES"
        currentUserRole={"RECEPTIONIST" as never}
      />
    </DurableMutationProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: { request: async (_name: string, _options: unknown, fn: (lock: object) => Promise<unknown>) => fn({}) },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("calendar cancellation persists a lost attempt across remount and retries exactly once with its original key", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify([reservation])))
    .mockResolvedValueOnce(new Response(JSON.stringify(reservationDetail)))
    .mockRejectedValueOnce(new TypeError("response lost"))
    .mockResolvedValueOnce(new Response(JSON.stringify([reservation])))
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: "res-1", status: "CANCELLED" })));
  vi.stubGlobal("fetch", fetchMock);

  const first = mount();
  await screen.findByText("Guest");
  fireEvent.click(screen.getByText("Guest"));
  await screen.findByTestId("reservation-details-drawer");

  fireEvent.click(screen.getByRole("button", { name: "Cancel reservation" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm cancellation" }));

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  const saved = localStorage.getItem(storageKey);
  expect(saved).not.toBeNull();
  expect(JSON.parse(saved!).operation).toBe("RESERVATION_UPDATE");

  first.unmount();
  mount();
  expect(await screen.findByText(/Unresolved reservation update request/)).toBeTruthy();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));

  fireEvent.click(screen.getByText("Retry saved request"));
  await waitFor(() => expect(localStorage.getItem(storageKey)).toBeNull());
  expect(fetchMock.mock.calls[2][1]).toEqual(fetchMock.mock.calls[4][1]);
});
