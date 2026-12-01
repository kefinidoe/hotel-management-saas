// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/components/recovery/DurableMutationProvider", () => ({ useDurableMutation: () => ({ submit: (_operation: string, path: string, method: string, body: unknown) => fetch(path, { method, headers: { "Content-Type": "application/json", "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "user-a" }, body: JSON.stringify(body) }) }) }));
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ReservationsClient from "@/components/reservations/ReservationsClient";
import GuestsClient from "@/components/guests/GuestsClient";

vi.mock("@/components/recovery/DurableMutationProvider", () => ({ useDurableMutation: () => ({ submit: (_operation: string, path: string, method: string, body: unknown) => fetch(path, { method, headers: { "Content-Type": "application/json", "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "actor-a" }, body: JSON.stringify(body) }) }) }));
import RoomsClient from "@/components/rooms/RoomsClient";
import CheckInModal from "@/components/frontdesk/CheckInModal";
import FolioModal from "@/components/frontdesk/FolioModal";
import FrontDeskClient from "@/components/frontdesk/FrontDeskClient";
import { addDays, isoDay, startOfWeek } from "@/lib/dates";

// Correction history has its own integration tests; keep settlement fetches isolated.
vi.mock("@/components/frontdesk/ClosedFolioCorrection", () => ({ default: () => null }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

vi.mock("@/components/reservations/CreateReservationModal", () => ({
  default: () => null,
}));

vi.mock("@prisma/client", () => ({
  HotelRole: {
    HOTEL_OWNER: "HOTEL_OWNER",
    HOTEL_ADMIN: "HOTEL_ADMIN",
    MANAGER: "MANAGER",
    RECEPTIONIST: "RECEPTIONIST",
    ACCOUNTANT: "ACCOUNTANT",
    HOUSEKEEPER: "HOUSEKEEPER",
    WAITER: "WAITER",
    CASHIER: "CASHIER",
    TECHNICIAN: "TECHNICIAN",
  },
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const room = {
  id: "room-a",
  number: "101",
  roomTypeName: "Standard",
  baseRate: 5000,
  status: "AVAILABLE" as const,
};
const roomType = { id: "type-a", name: "Standard", baseRate: 5000, capacity: 2, description: null, mealPlan: "BED_ONLY" };

const guest = {
  id: "guest-a",
  fullName: "Amina Guest",
  phone: "+254700000001",
  email: "amina@example.test",
  isArchived: false,
  currentRoom: null,
  lastStatus: null,
  checkInDate: null,
  checkOutDate: null,
};
const guestDetail = {
  id: guest.id,
  fullName: guest.fullName,
  phone: guest.phone,
  email: guest.email,
  idNumber: null,
  nationality: null,
  vehicleRegistration: null,
  notes: null,
  isArchived: false,
  reservations: [],
  folios: [],
};

let fetchMock: ReturnType<typeof vi.fn>;
let confirmSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  window.sessionStorage.clear();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("core frontend API integrations", () => {
  it("renders the reservations API's empty-list contract", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([]));

    render(
      <ReservationsClient hotelId="hotel-a" actorId="user-a"
        rooms={[room]}
        roomTypes={[roomType]}
        currency="KES"
        currentUserRole={"RECEPTIONIST" as never}
      />,
    );

    expect(await screen.findByText("No reservations overlap this week.")).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/^\/api\/reservations\?from=/), expect.objectContaining({ headers: { "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "user-a" }, cache: "no-store" }));
  });

  it("shows an actionable sign-in message for an unauthorized reservations response", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "UNAUTHENTICATED" }, 401));

    render(
      <ReservationsClient hotelId="hotel-a" actorId="user-a"
        rooms={[room]}
        roomTypes={[roomType]}
        currency="KES"
        currentUserRole={"RECEPTIONIST" as never}
      />,
    );

    expect((await screen.findByRole("alert")).textContent).toContain("session has expired");
  });

  it("shows a network error instead of treating a rejected reservations fetch as data", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    render(
      <ReservationsClient hotelId="hotel-a" actorId="user-a"
        rooms={[room]}
        roomTypes={[roomType]}
        currency="KES"
        currentUserRole={"RECEPTIONIST" as never}
      />,
    );

    expect((await screen.findByRole("alert")).textContent).toContain("Unable to reach the server");
  });

  it("surfaces reservation drag-and-drop conflict responses and keeps the existing data", async () => {
    const weekStart = startOfWeek(new Date());
    const reservation = {
      id: "reservation-a",
      code: "RES-2026-1",
      status: "CONFIRMED",
      checkInDate: addDays(weekStart, 1).toISOString(),
      checkOutDate: addDays(weekStart, 2).toISOString(),
      guestName: "Mara Guest",
      guestPhone: null,
      rooms: [{ roomId: room.id, roomNumber: room.number, rate: 5000 }],
    };
    fetchMock
      .mockResolvedValueOnce(jsonResponse([reservation]))
      .mockResolvedValueOnce(jsonResponse({ error: "Room is already booked for those dates." }, 409));

    render(
      <ReservationsClient hotelId="hotel-a" actorId="user-a"
        rooms={[room]}
        roomTypes={[roomType]}
        currency="KES"
        currentUserRole={"RECEPTIONIST" as never}
      />,
    );

    const reservationBar = await screen.findByText("Mara Guest");
    const transfer = {
      values: new Map<string, string>(),
      setData(key: string, value: string) { this.values.set(key, value); },
      getData(key: string) { return this.values.get(key) ?? ""; },
    };
    fireEvent.dragStart(reservationBar, { dataTransfer: transfer });
    fireEvent.drop(
      screen.getByRole("gridcell", { name: `Room ${room.number}, ${isoDay(addDays(weekStart, 3))}` }),
      { dataTransfer: transfer },
    );

    expect((await screen.findByRole("alert")).textContent).toContain("Room is already booked for those dates.");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(`/api/reservations/${reservation.id}`);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "PUT" });
    expect(screen.getByText("Mara Guest")).not.toBeNull();
  });

  it("shows guest archive mutation failures without a browser alert", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(guestDetail))
      .mockResolvedValueOnce(jsonResponse({ error: "Guest is currently checked in." }, 400));

    render(<GuestsClient initialGuests={[guest]} />);
    fireEvent.click(screen.getByText(guest.fullName));
    fireEvent.click(await screen.findByRole("button", { name: /Archive guest/i }));

    expect((await screen.findByRole("alert")).textContent).toContain("Guest is currently checked in.");
    expect(confirmSpy).toHaveBeenCalledOnce();
  });

  it("shows guest search network errors without presenting stale server-rendered results", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    render(<GuestsClient initialGuests={[guest]} />);
    fireEvent.change(screen.getByPlaceholderText("Search guests..."), { target: { value: "Amina" } });

    expect((await screen.findByRole("alert")).textContent).toContain("Unable to reach the server");
    expect(screen.queryByText(guest.fullName)).toBeNull();
  });

  it("uses the existing room-type PUT contract and reports an HTTP failure", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Room type not found." }, 404));

    render(<RoomsClient initialRooms={[]} initialRoomTypes={[roomType]} canManage />);
    fireEvent.click(screen.getByRole("button", { name: /Room Types/i }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByPlaceholderText("Name (e.g. Deluxe)"), { target: { value: "Standard Plus" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Room type not found.");
    expect(fetchMock).toHaveBeenCalledWith("/api/room-types/type-a", expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ name: "Standard Plus", baseRate: 5000, capacity: 2, mealPlan: "BED_ONLY" }),
    }));
  });

  it("saves physical room categories and guest fees in modular mode", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: "type-a" }));
    render(<RoomsClient initialRooms={[]} initialRoomTypes={[{ ...roomType, maxAdults: 2, maxChildren: 1, extraAdultFee: 400 }]} canManage useModularPricing />);
    fireEvent.click(screen.getByRole("button", { name: /Room Types/i }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Max adults"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Max children"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Extra adult fee per night"), { target: { value: "750" } });
    expect(screen.queryByText("Meal Plan")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/room-types/type-a", expect.objectContaining({
      method: "PUT", body: JSON.stringify({ name: "Standard", baseRate: 5000, capacity: 5, maxAdults: 3, maxChildren: 2, extraAdultFee: 750 }),
    })));
  });

  it("passes arrival snapshot pricing through the front desk to check-in", async () => {
    fetchMock.mockResolvedValue(jsonResponse([{ id: "method-a", name: "Cash" }]));
    render(<FrontDeskClient activeUserId="actor-a" activeTenantId="hotel-a" currentUserRole="RECEPTIONIST" currency="KES"
      arrivals={[{ id: "r", code: "RES-3", guestName: "Guest", checkInDate: new Date().toISOString(),
        checkOutDate: new Date(Date.now() + 86400000).toISOString(), roomId: room.id, roomNumbers: "101",
        openFolioId: null, hasFolio: false, requiredAmount: 5500, paidAmount: 0, balance: 5500, nightlyRateTotal: 3500,
        pricingLines: [{ label: "Room", amount: 3500 }, { label: "Bed & Breakfast", amount: 1500 }, { label: "Child", amount: 500 }] }]}
      departures={[]} inHouse={[]} availableRoomsCount={1} roomTypes={[]} rooms={[{ ...room, floor: "1" }]} />);
    fireEvent.click(screen.getByRole("button", { name: "Check In" }));
    expect(screen.getByLabelText("Price breakdown").textContent).toContain("Bed & Breakfast");
    expect((screen.getByLabelText(/Amount paid now/) as HTMLInputElement).value).toBe("5500");
    await screen.findByRole("option", { name: "Cash" });
  });

  it("shows individual folios and opens the selected folio for payment", async () => {
    const folio = { id: "folio-b", guestName: "Guest", isClosed: false, items: [], payments: [], required: 200, total: 200, paid: 0, balance: 200 };
    fetchMock.mockResolvedValueOnce(jsonResponse(folio)).mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]));
    render(<FrontDeskClient activeUserId="actor-a" activeTenantId="hotel-a" currentUserRole="RECEPTIONIST" currency="KES"
      arrivals={[]} departures={[{ id: "r", code: "RES-3", guestName: "Guest", checkInDate: new Date().toISOString(),
        checkOutDate: new Date().toISOString(), roomId: room.id, roomNumbers: "101", openFolioId: "folio-a", hasFolio: true,
        requiredAmount: 100, paidAmount: 100, balance: 0, nightlyRateTotal: 100, pricingLines: [],
        folioSummaries: [{ id: "folio-a", isClosed: false, required: 100, paid: 100, balance: 0 }, { id: "folio-b", isClosed: false, required: 200, paid: 0, balance: 200 }] }]}
      inHouse={[]} availableRoomsCount={0} roomTypes={[]} rooms={[]} />);
    expect(screen.getByLabelText("Reservation folios").textContent).toContain("Balance 200.00");
    fireEvent.click(screen.getByRole("button", { name: "View folio 2" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/folios/folio-b", expect.objectContaining({ cache: "no-store", headers: expect.objectContaining({ "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "actor-a" }) })));
    expect(await screen.findByRole("button", { name: "Record Payment" })).toBeTruthy();
  });

  it("shows frozen itemized charges and prefills the full check-in payment", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]))
      .mockResolvedValueOnce(jsonResponse({ ok: true, folioId: "folio-a" }));
    const onCheckedIn = vi.fn();
    render(<CheckInModal reservation={{ id: "reservation-a", code: "RES-3", guestName: "Guest", roomId: room.id,
      roomNumbers: "192", requiredAmount: 5500, paidAmount: 0, pricingLines: [
        { label: "Room 192", amount: 3500 }, { label: "Bed & Breakfast", amount: 1500 },
        { label: "Child (3–12 yrs) (age 3) × 1 night", amount: 500 },
      ] }} rooms={[{ id: room.id, number: room.number, status: "AVAILABLE" }]} onClose={vi.fn()} onCheckedIn={onCheckedIn} />);
    const card = screen.getByLabelText("Price breakdown");
    expect(card.textContent).toContain("Bed & Breakfast");
    expect(card.textContent).toContain("Child (3–12 yrs) (age 3) × 1 night");
    expect(card.textContent).toContain("3,500.00");
    expect((screen.getByLabelText(/Amount paid now/) as HTMLInputElement).value).toBe("5500");
    expect(screen.getByText("Amount required").parentElement?.textContent).toContain("5,500.00");
    expect(screen.getByText("Balance after check-in").parentElement?.textContent).toContain("0.00");
    fireEvent.change(screen.getByLabelText(/Amount paid now/), { target: { value: "3500" } });
    expect(screen.getByText("Balance after check-in").parentElement?.textContent).toContain("2,000.00");
    fireEvent.change(screen.getByLabelText(/Amount paid now/), { target: { value: "5500" } });
    fireEvent.click(await screen.findByRole("button", { name: "Confirm Check-in" }));
    await waitFor(() => expect(onCheckedIn).toHaveBeenCalledWith("folio-a"));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string).amountPaid).toBe(5500);
  });

  it("accounts for prior folio payments but blocks check-in when a folio already exists", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]));
    render(<CheckInModal reservation={{ id: "r", code: "R", guestName: "Guest", roomId: room.id,
      roomNumbers: "101", requiredAmount: 5500, paidAmount: 1000, hasFolio: true }}
      rooms={[{ id: room.id, number: room.number, status: "AVAILABLE" }]} onClose={vi.fn()} onCheckedIn={vi.fn()} />);
    expect((screen.getByLabelText(/Amount paid now/) as HTMLInputElement).value).toBe("4500");
    expect(screen.getByText("Previously paid").parentElement?.textContent).toContain("1,000.00");
    expect((screen.getByRole("button", { name: "Confirm Check-in" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("already has a folio");
    await screen.findByRole("option", { name: "Cash" });
  });

  it("surfaces a failed check-in mutation without bypassing its API contract", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]))
      .mockResolvedValueOnce(jsonResponse({ error: "Reservation changed; refresh and retry." }, 409));

    render(
      <CheckInModal
        reservation={{ id: "reservation-a", code: "RES-1", guestName: "Mara Guest", roomId: room.id, roomNumbers: room.number, requiredAmount: 5000 }}
        rooms={[{ id: room.id, number: room.number, status: "AVAILABLE" as never }]}
        onClose={vi.fn()}
        onCheckedIn={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Confirm Check-in" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Reservation changed; refresh and retry.");
    expect(fetchMock.mock.calls[1][0]).toBe("/api/check-in");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string)).toMatchObject({
      reservationId: "reservation-a",
      amountPaid: 5000,
      paymentMethodId: "method-a",
    });
  });

  it("labels reversed payments as reversals rather than money received", async () => {
    const folio = { id: "folio-a", guestName: "Guest", isClosed: true, items: [], required: 100, total: 100, paid: 0, balance: 100, payments: [
      { id: "original", amount: 100, method: "Cash", reference: null, createdAt: "2026-11-01T10:00:00Z", reversalOfId: null },
      { id: "reversal", amount: -100, method: "Cash", reference: null, createdAt: "2026-11-01T11:00:00Z", reversalOfId: "original" },
    ] };
    fetchMock.mockResolvedValueOnce(jsonResponse(folio)).mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]));
    render(<FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="reservation-a" canCheckout={false} canOverrideBalance={false} onClose={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByText("Payment reversal")).toBeTruthy();
    expect(screen.getByText("Payment received")).toBeTruthy();
    expect(screen.getByText(/Reverses payment: original/)).toBeTruthy();
  });

  it("displays manager-scoped settlement audit and warns when history is truncated", async () => {
    const folio = { id: "folio-a", guestName: "Guest", isClosed: true, items: [], payments: [], required: 100, paid: 40, balance: 60, settlementAudit: { events: [{ id: "audit", paymentId: "payment-1", actorId: "manager-1", reason: "Late payment", createdAt: "2026-11-01T10:00:00Z" }], truncated: true } };
    fetchMock.mockResolvedValueOnce(jsonResponse(folio)).mockResolvedValueOnce(jsonResponse([]));
    render(<FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="" canCheckout={false} canOverrideBalance onClose={vi.fn()} onDone={vi.fn()} />);
    const audit = await screen.findByLabelText("Closed-folio settlement audit");
    expect(audit.textContent).toContain("Payment payment-1");
    expect(audit.textContent).toContain("Actor: manager-1 · Reason: Late payment");
    expect(audit.textContent).toContain("Only the latest 200");
  });

  it("opens a historical guest folio for manager settlement without checkout", async () => {
    const detail = { ...guestDetail, folios: [{ id: "folio-a", isClosed: true, total: 100, paid: 0, balance: 100 }] };
    const folio = { id: "folio-a", guestName: guest.fullName, isClosed: true, items: [], payments: [], required: 100, paid: 0, balance: 100 };
    fetchMock.mockResolvedValueOnce(jsonResponse(detail)).mockResolvedValueOnce(jsonResponse(folio)).mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]));
    render(<GuestsClient initialGuests={[guest]} activeTenantId="hotel-a" activeUserId="actor-a" canSettleClosedFolios />);
    fireEvent.click(screen.getByText(guest.fullName));
    fireEvent.click(await screen.findByRole("button", { name: "View folio folio-a" }));
    expect(await screen.findByText("Record closed-folio debt settlement")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Complete Checkout" })).toBeNull();
  });

  it("recovers an uncertain closed-folio settlement with the same reason and idempotency key", async () => {
    const folio = { id: "folio-a", guestName: "Guest", isClosed: true, items: [], payments: [], required: 100, total: 100, paid: 0, balance: 100 };
    vi.spyOn(crypto, "randomUUID").mockReturnValue("settlement-recovery-key");
    fetchMock.mockResolvedValueOnce(jsonResponse(folio)).mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]))
      .mockRejectedValueOnce(new TypeError("Network failed"))
      .mockResolvedValueOnce(jsonResponse({ id: "payment", required: 100, paid: 40, balance: 60 }, 201))
      .mockResolvedValueOnce(jsonResponse({ ...folio, paid: 40, balance: 60, payments: [{ id: "payment", amount: 40, status: "COMPLETED", recordedById: "actor-a", method: "Cash", reference: null, createdAt: "2026-10-29T10:00:00.000Z" }] }));
    const props = { activeUserId: "actor-a", activeTenantId: "hotel-a", folioId: "folio-a", reservationId: "", canCheckout: false, canOverrideBalance: true, onClose: vi.fn(), onDone: vi.fn() };
    const first = render(<FolioModal {...props} />);
    fireEvent.change(await screen.findByPlaceholderText(/Amount \(/), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText("Reason for settlement"), { target: { value: "Late payment" } });
    fireEvent.click(screen.getByRole("button", { name: "Record Payment" }));
    expect((await screen.findByRole("alert")).textContent).toContain("outcome is not yet confirmed");
    const originalBody = fetchMock.mock.calls[2][1].body;
    expect(JSON.parse(originalBody)).toMatchObject({ amount: 40, closedFolioSettlement: { reason: "Late payment" } });
    first.unmount(); render(<FolioModal {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: "Retry same payment" }));
    await waitFor(() => expect(fetchMock.mock.calls[3][1].body).toBe(originalBody));
    expect(fetchMock.mock.calls[3][1].headers).toMatchObject({ "Idempotency-Key": "settlement-recovery-key", "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "actor-a" });
    expect(await screen.findByText("Payment recorded. The folio has been refreshed.")).toBeTruthy();
  });

  it("blocks a second payment if a confirmed recovery record cannot be cleared", async () => {
    const folio = { id: "folio-a", guestName: "Guest", isClosed: true, items: [], payments: [], required: 100, paid: 0, balance: 100 };
    vi.spyOn(crypto, "randomUUID").mockReturnValue("storage-failure-key");
    fetchMock.mockResolvedValueOnce(jsonResponse(folio)).mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]))
      .mockResolvedValueOnce(jsonResponse({ id: "payment", required: 100, paid: 40, balance: 60 }, 201))
      .mockResolvedValueOnce(jsonResponse({ ...folio, paid: 40, balance: 60 }));
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("storage unavailable"); });
    render(<FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="" canCheckout={false} canOverrideBalance onClose={vi.fn()} onDone={vi.fn()} />);
    fireEvent.change(await screen.findByPlaceholderText(/Amount \(/), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText("Reason for settlement"), { target: { value: "Late payment" } });
    fireEvent.click(screen.getByRole("button", { name: "Record Payment" }));
    expect(await screen.findByRole("button", { name: "Retry folio refresh" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Record Payment" })).toBeNull();
    expect(JSON.parse(sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")!).outcome).toBe("confirmed");
  });

  it("fails closed when a saved closed-folio payment recovery record is malformed", async () => {
    sessionStorage.setItem("hotel-flow:pending-folio-payment:v1:folio-a", "{broken");
    render(<FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="" canCheckout={false} canOverrideBalance onClose={vi.fn()} onDone={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toContain("recovery record is invalid or unavailable");
    expect(screen.queryByRole("button", { name: "Record Payment" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")).toBe("{broken");
  });

  it("requires and submits an unpaid checkout override reason", async () => {
    const folio = { id: "folio-a", guestName: "Guest", isClosed: false, financialFingerprint: "a".repeat(64), items: [], payments: [], required: 100, total: 100, paid: 0, balance: 100 };
    fetchMock.mockResolvedValueOnce(jsonResponse(folio)).mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }])).mockResolvedValueOnce(jsonResponse({ ok: true, folioId: "folio-a" }));
    render(<FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="reservation-a" canCheckout canOverrideBalance onClose={vi.fn()} onDone={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Manager Override & Check Out" }));
    expect(screen.getByRole("alert").textContent).toContain("override reason");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fireEvent.change(screen.getByLabelText("Reason for outstanding balance override"), { target: { value: "  Invoice approved  " } });
    fireEvent.click(screen.getByRole("button", { name: "Manager Override & Check Out" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(JSON.parse(fetchMock.mock.calls[2][1].body as string)).toEqual({ reservationId: "reservation-a", allowOutstandingBalance: true, overrideReason: "Invoice approved", expectedFolioBalances: [{ folioId: "folio-a", balance: "100.00", fingerprint: "a".repeat(64) }] });
  });

  it("reviews every folio and sends its acknowledged balances for a multi-folio override", async () => {
    const folio = { id: "folio-a", guestName: "Guest", isClosed: false, financialFingerprint: "a".repeat(64), items: [], payments: [], required: 0, total: 0, paid: 0, balance: 0 };
    fetchMock.mockResolvedValueOnce(jsonResponse(folio)).mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }])).mockResolvedValueOnce(jsonResponse({ ok: true, folioId: "folio-a" }));
    render(<FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="reservation-a" canCheckout canOverrideBalance
      folioSummaries={[{ id: "folio-a", isClosed: false, balance: 0, financialFingerprint: "a".repeat(64) }, { id: "folio-b", isClosed: false, balance: 100, financialFingerprint: "b".repeat(64) }]}
      onClose={vi.fn()} onDone={vi.fn()} />);
    expect((await screen.findByLabelText("Checkout folio balances")).textContent).toContain("100.00");
    fireEvent.change(screen.getByLabelText("Reason for outstanding balance override"), { target: { value: "Invoice approved" } });
    fireEvent.click(screen.getByRole("button", { name: "Manager Override & Check Out" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(JSON.parse(fetchMock.mock.calls[2][1].body as string)).toEqual({ reservationId: "reservation-a", allowOutstandingBalance: true, overrideReason: "Invoice approved", expectedFolioBalances: [{ folioId: "folio-a", balance: "0.00", fingerprint: "a".repeat(64) }, { folioId: "folio-b", balance: "100.00", fingerprint: "b".repeat(64) }] });
  });

  it("surfaces checkout authorization/conflict errors from the existing folio workflow", async () => {
    const folio = {
      id: "folio-a",
      guestName: "Mara Guest",
      isClosed: false,
      financialFingerprint: "a".repeat(64),
      items: [{ id: "item-a", description: "Room charge", quantity: 1, unitPrice: 5000, total: 5000 }],
      payments: [],
      required: 5000,
      total: 5000,
      paid: 5000,
      balance: 0,
    };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(folio))
      .mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]))
      .mockResolvedValueOnce(jsonResponse({ error: "Checkout is not allowed." }, 403));

    render(
      <FolioModal
        activeUserId="actor-a"
        activeTenantId="hotel-a"
        folioId="folio-a"
        reservationId="reservation-a"
        canCheckout
        canOverrideBalance={false}
        onClose={vi.fn()}
        onDone={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Complete Checkout" }));
    expect((await screen.findByRole("alert")).textContent).toContain("You do not have permission to perform this action.");
    expect(fetchMock.mock.calls[2][0]).toBe("/api/check-out");
    expect(JSON.parse(fetchMock.mock.calls[2][1].body as string)).toEqual({
      reservationId: "reservation-a",
      allowOutstandingBalance: false,
      expectedFolioBalances: [{ folioId: "folio-a", balance: "0.00", fingerprint: "a".repeat(64) }],
    });
  });

  it("preserves a payment recovery record when its saved hotel differs from the active hotel", async () => {
    const savedAttempt = {
      hotelId: "hotel-a",
      key: "folio-payment-tenant-switch",
      payload: { folioId: "folio-a", paymentMethodId: "method-a", amount: 1000, reference: "A-REF" },
      outcome: "uncertain",
    };
    const rawAttempt = JSON.stringify(savedAttempt);
    window.sessionStorage.setItem("hotel-flow:pending-folio-payment:v1:folio-a", rawAttempt);
    const onClose = vi.fn();

    render(
      <FolioModal
        activeUserId="actor-a"
        activeTenantId="hotel-b"
        folioId="folio-a"
        reservationId="reservation-a"
        canCheckout={false}
        canOverrideBalance={false}
        onClose={onClose}
        onDone={vi.fn()}
      />,
    );

    expect((await screen.findByRole("alert")).textContent).toContain("another or unknown hotel");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")).toBe(rawAttempt);
    fireEvent.click(screen.getByRole("button", { name: "Close folio" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(window.sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")).toBe(rawAttempt);
  });

  it("preserves a saved payment when the active user changes, including unknown legacy users", async () => {
    for (const actorId of ["actor-b", undefined]) {
      const raw = JSON.stringify({ hotelId: "hotel-a", ...(actorId ? { actorId } : {}), key: "saved-actor-key", payload: { folioId: "folio-a", paymentMethodId: "method-a", amount: 10, reference: "" }, outcome: "uncertain" });
      window.sessionStorage.setItem("hotel-flow:pending-folio-payment:v1:folio-a", raw);
      const view = render(<FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="" canCheckout={false} canOverrideBalance onClose={vi.fn()} onDone={vi.fn()} />);
      expect((await screen.findByRole("alert")).textContent).toContain("hotel or user");
      expect(fetchMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")).toBe(raw);
      view.unmount();
    }
  });

  it("fails closed on legacy recovery attempts without a tenant binding", async () => {
    const legacyAttempt = {
      key: "folio-payment-legacy-key",
      payload: { folioId: "folio-a", paymentMethodId: "method-a", amount: 1000, reference: "OLD-REF" },
      outcome: "uncertain",
    };
    const rawAttempt = JSON.stringify(legacyAttempt);
    window.sessionStorage.setItem("hotel-flow:pending-folio-payment:v1:folio-a", rawAttempt);

    render(
      <FolioModal
        activeUserId="actor-a"
        activeTenantId="hotel-a"
        folioId="folio-a"
        reservationId="reservation-a"
        canCheckout={false}
        canOverrideBalance={false}
        onClose={vi.fn()}
        onDone={vi.fn()}
      />,
    );

    expect((await screen.findByRole("alert")).textContent).toContain("another or unknown hotel");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")).toBe(rawAttempt);
  });

  it("keeps a confirmed payment distinct from a failed folio refresh and retries GET only", async () => {
    const folio = {
      id: "folio-a", guestName: "Mara Guest", isClosed: false,
      items: [{ id: "item-a", description: "Room charge", quantity: 1, unitPrice: 5000, total: 5000 }],
      payments: [], required: 5000, paid: 1000, balance: 4000,
    };
    const updatedFolio = { ...folio, paid: 2000, balance: 3000, payments: [{
      id: "payment-a", amount: 1000, status: "COMPLETED", recordedById: "actor-a", method: "Cash", reference: null, createdAt: "2026-10-29T10:00:00.000Z",
    }] };
    const onDone = vi.fn();
    const uuid = vi.spyOn(crypto, "randomUUID").mockReturnValue("folio-payment-key-001");
    fetchMock
      .mockResolvedValueOnce(jsonResponse(folio))
      .mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]))
      .mockResolvedValueOnce(jsonResponse({ id: "payment-a", required: 5000, paid: 2000, balance: 3000 }, 201))
      .mockResolvedValueOnce(jsonResponse({ error: "Temporary folio read failure" }, 500))
      .mockResolvedValueOnce(jsonResponse(updatedFolio));

    render(
      <FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="reservation-a" canCheckout={false} canOverrideBalance={false} onClose={vi.fn()} onDone={onDone} />,
    );
    fireEvent.change(await screen.findByPlaceholderText(/Amount \(/), { target: { value: "1000" } });
    fireEvent.click(screen.getByRole("button", { name: "Record Payment" }));

    expect(await screen.findByText("Payment recorded successfully.")).not.toBeNull();
    expect(screen.queryByText("Balance due")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("payment was recorded, but the folio could not be refreshed");
    expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/payments" && init?.method === "POST")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Retry folio refresh" }));
    expect(await screen.findByText("Balance due")).not.toBeNull();
    expect(onDone).toHaveBeenCalledOnce();
    expect(uuid).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/payments" && init?.method === "POST")).toHaveLength(1);
    expect(fetchMock.mock.calls[2][1]).toMatchObject({
      headers: expect.objectContaining({
        "Idempotency-Key": "folio-payment-key-001",
        "X-Expected-Hotel-Id": "hotel-a",
      }),
    });
  });

  it("retains a confirmed settlement until a matching payment is visible in the correct folio", async () => {
    const folio = { id: "folio-a", guestName: "Guest", isClosed: true, items: [], payments: [], required: 100, paid: 0, balance: 100 };
    const match = { id: "payment", amount: 40, status: "COMPLETED", recordedById: "actor-a", method: "Cash", reference: null, createdAt: "2026-10-29T10:00:00.000Z" };
    fetchMock.mockResolvedValueOnce(jsonResponse(folio)).mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]))
      .mockResolvedValueOnce(jsonResponse({ id: "payment", required: 100, paid: 40, balance: 60 }, 201))
      .mockResolvedValueOnce(jsonResponse({ ...folio, paid: 40, balance: 60 }))
      .mockResolvedValueOnce(jsonResponse({ ...folio, id: "wrong-folio", payments: [match], paid: 40, balance: 60 }))
      .mockResolvedValueOnce(jsonResponse({ ...folio, payments: [match], paid: 40, balance: 60 }));
    render(<FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="" canCheckout={false} canOverrideBalance onClose={vi.fn()} onDone={vi.fn()} />);
    fireEvent.change(await screen.findByPlaceholderText(/Amount \(/), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText("Reason for settlement"), { target: { value: "Late payment" } });
    fireEvent.click(screen.getByRole("button", { name: "Record Payment" }));
    expect(await screen.findByRole("button", { name: "Retry folio refresh" })).toBeTruthy();
    expect(JSON.parse(window.sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")!).confirmedPaymentId).toBe("payment");
    fireEvent.click(screen.getByRole("button", { name: "Retry folio refresh" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
    expect(screen.queryByRole("button", { name: "Record Payment" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Retry folio refresh" }));
    expect(await screen.findByText("Payment recorded. The folio has been refreshed.")).toBeTruthy();
    expect(window.sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")).toBeNull();
    expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/payments" && init?.method === "POST")).toHaveLength(1);
  });

  it("preserves an in-flight settlement if the active actor changes before the response", async () => {
    const folio = { id: "folio-a", guestName: "Guest", isClosed: true, items: [], payments: [], required: 100, paid: 0, balance: 100 };
    let resolvePayment!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { resolvePayment = resolve; });
    fetchMock.mockResolvedValueOnce(jsonResponse(folio)).mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }])).mockReturnValueOnce(pending);
    const props = { activeUserId: "actor-a", activeTenantId: "hotel-a", folioId: "folio-a", reservationId: "", canCheckout: false, canOverrideBalance: true, onClose: vi.fn(), onDone: vi.fn() };
    const view = render(<FolioModal {...props} />);
    fireEvent.change(await screen.findByPlaceholderText(/Amount \(/), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText("Reason for settlement"), { target: { value: "Late payment" } });
    fireEvent.click(screen.getByRole("button", { name: "Record Payment" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    view.rerender(<FolioModal {...props} activeUserId="actor-b" />);
    expect((await screen.findByRole("alert")).textContent).toContain("another or unknown hotel or user");
    resolvePayment(jsonResponse({ id: "payment", required: 100, paid: 40, balance: 60 }, 201));
    await waitFor(() => expect((screen.getByRole("button", { name: "Close folio" }) as HTMLButtonElement).disabled).toBe(false));
    expect(JSON.parse(window.sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")!)).toMatchObject({ actorId: "actor-a", outcome: "uncertain" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(props.onDone).not.toHaveBeenCalled();
  });

  it("requires exact replay for an older confirmed recovery record without a payment ID", async () => {
    window.sessionStorage.setItem("hotel-flow:pending-folio-payment:v1:folio-a", JSON.stringify({ hotelId: "hotel-a", actorId: "actor-a", key: "legacy-confirmed", outcome: "confirmed", payload: { folioId: "folio-a", paymentMethodId: "method-a", amount: 40, reference: "", closedFolioSettlement: { reason: "Late payment" } } }));
    render(<FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="" canCheckout={false} canOverrideBalance onClose={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Retry same payment" })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")).not.toBeNull();
  });

  it("retries an ambiguous payment with the exact same payload and key, and blocks a repeated in-flight submit", async () => {
    const folio = {
      id: "folio-a", guestName: "Mara Guest", isClosed: false,
      items: [{ id: "item-a", description: "Room charge", quantity: 1, unitPrice: 5000, total: 5000 }],
      payments: [], required: 5000, paid: 1000, balance: 4000,
    };
    const updatedFolio = { ...folio, paid: 2234.5, balance: 2765.5, payments: [{ id: "payment-retry", amount: 1234.5, status: "COMPLETED", recordedById: "actor-a", method: "Cash", reference: null, createdAt: "2026-10-29T10:00:00.000Z" }] };
    const uuid = vi.spyOn(crypto, "randomUUID").mockReturnValue("folio-payment-key-ambiguous");
    let resolveRetry!: (response: Response) => void;
    const retryResponse = new Promise<Response>((resolve) => { resolveRetry = resolve; });
    fetchMock
      .mockResolvedValueOnce(jsonResponse(folio))
      .mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockReturnValueOnce(retryResponse)
      .mockResolvedValueOnce(jsonResponse(updatedFolio));

    render(
      <FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="reservation-a" canCheckout={false} canOverrideBalance={false} onClose={vi.fn()} onDone={vi.fn()} />,
    );
    fireEvent.change(await screen.findByPlaceholderText(/Amount \(/), { target: { value: "1234.5" } });
    fireEvent.change(screen.getByPlaceholderText("Reference (for example, M-Pesa code) — optional"), { target: { value: "MPESA-EXACT-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Record Payment" }));

    expect((await screen.findByRole("alert")).textContent).toContain("outcome is not yet confirmed");
    expect((screen.getByRole("button", { name: "Close folio" }) as HTMLButtonElement).disabled).toBe(true);
    const retryButton = screen.getByRole("button", { name: "Retry same payment" });
    fireEvent.click(retryButton);
    fireEvent.click(retryButton);

    await waitFor(() => expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/payments" && init?.method === "POST")).toHaveLength(2));
    expect((screen.getByRole("button", { name: "Verifying payment…" }) as HTMLButtonElement).disabled).toBe(true);
    const firstPost = fetchMock.mock.calls[2][1];
    const retryPost = fetchMock.mock.calls[3][1];
    expect(firstPost.headers).toMatchObject({ "Idempotency-Key": "folio-payment-key-ambiguous" });
    expect(retryPost.headers).toMatchObject({ "Idempotency-Key": "folio-payment-key-ambiguous" });
    expect(retryPost.body).toBe(firstPost.body);
    expect(JSON.parse(firstPost.body as string)).toEqual({
      folioId: "folio-a",
      paymentMethodId: "method-a",
      amount: 1234.5,
      reference: "MPESA-EXACT-123",
      idempotencyKey: "folio-payment-key-ambiguous",
    });
    expect(uuid).toHaveBeenCalledOnce();

    resolveRetry(jsonResponse({ id: "payment-retry", required: 5000, paid: 2234.5, balance: 2765.5 }, 201));
    expect(await screen.findByText("Balance due")).not.toBeNull();
    expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/payments" && init?.method === "POST")).toHaveLength(2);
  });

  it("restores an uncertain payment attempt from the current browser session after remount", async () => {
    const folio = {
      id: "folio-a", guestName: "Mara Guest", isClosed: false,
      items: [{ id: "item-a", description: "Room charge", quantity: 1, unitPrice: 5000, total: 5000 }],
      payments: [], required: 5000, paid: 1000, balance: 4000,
    };
    const uuid = vi.spyOn(crypto, "randomUUID").mockReturnValue("folio-payment-key-restored");
    fetchMock
      .mockResolvedValueOnce(jsonResponse(folio))
      .mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(jsonResponse({ id: "payment-restored", required: 5000, paid: 2000, balance: 3000 }, 201))
      .mockResolvedValueOnce(jsonResponse({ ...folio, paid: 2000, balance: 3000, payments: [{ id: "payment-restored", amount: 1000, status: "COMPLETED", recordedById: "actor-a", method: "Cash", reference: null, createdAt: "2026-10-29T10:00:00.000Z" }] }))
      .mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]));

    const props = { activeUserId: "actor-a", activeTenantId: "hotel-a", folioId: "folio-a", reservationId: "reservation-a", canCheckout: false, canOverrideBalance: false, onClose: vi.fn(), onDone: vi.fn() };
    const firstRender = render(<FolioModal {...props} />);
    fireEvent.change(await screen.findByPlaceholderText(/Amount \(/), { target: { value: "1000" } });
    fireEvent.change(screen.getByPlaceholderText("Reference (for example, M-Pesa code) — optional"), { target: { value: "SESSION-REF" } });
    fireEvent.click(screen.getByRole("button", { name: "Record Payment" }));
    expect((await screen.findByRole("alert")).textContent).toContain("outcome is not yet confirmed");
    const originalBody = fetchMock.mock.calls[2][1].body;
    firstRender.unmount();

    render(<FolioModal {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: "Retry same payment" }));
    expect(await screen.findByText("Balance due")).not.toBeNull();
    expect(fetchMock.mock.calls[3][1].body).toBe(originalBody);
    expect(fetchMock.mock.calls[3][1].headers).toMatchObject({ "Idempotency-Key": "folio-payment-key-restored" });
    expect(uuid).toHaveBeenCalledOnce();
  });

  it("retains the exact payment attempt after an HTTP 500 and retries with the same key and payload", async () => {
    const folio = {
      id: "folio-a", guestName: "Mara Guest", isClosed: false,
      items: [{ id: "item-a", description: "Room charge", quantity: 1, unitPrice: 5000, total: 5000 }],
      payments: [], required: 5000, paid: 1000, balance: 4000,
    };
    const updatedFolio = { ...folio, paid: 2000, balance: 3000, payments: [{ id: "payment-500-retry", amount: 1000, status: "COMPLETED", recordedById: "actor-a", method: "Cash", reference: null, createdAt: "2026-10-29T10:00:00.000Z" }] };
    const uuid = vi.spyOn(crypto, "randomUUID").mockReturnValue("folio-payment-key-http-500");
    fetchMock
      .mockResolvedValueOnce(jsonResponse(folio))
      .mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]))
      .mockResolvedValueOnce(jsonResponse({ error: "Temporary payment service error" }, 500))
      .mockResolvedValueOnce(jsonResponse({ id: "payment-500-retry", required: 5000, paid: 2000, balance: 3000 }, 201))
      .mockResolvedValueOnce(jsonResponse(updatedFolio));

    render(
      <FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="reservation-a" canCheckout={false} canOverrideBalance={false} onClose={vi.fn()} onDone={vi.fn()} />,
    );
    fireEvent.change(await screen.findByPlaceholderText(/Amount \(/), { target: { value: "1000" } });
    fireEvent.change(screen.getByPlaceholderText("Reference (for example, M-Pesa code) — optional"), { target: { value: "HTTP-500-REF" } });
    fireEvent.click(screen.getByRole("button", { name: "Record Payment" }));

    expect((await screen.findByRole("alert")).textContent).toContain("outcome is not yet confirmed");
    const storedAttempt = JSON.parse(window.sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")!);
    expect(storedAttempt).toMatchObject({
      hotelId: "hotel-a",
      key: "folio-payment-key-http-500",
      payload: { folioId: "folio-a", paymentMethodId: "method-a", amount: 1000, reference: "HTTP-500-REF" },
      outcome: "uncertain",
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry same payment" }));
    expect(await screen.findByText("Balance due")).not.toBeNull();
    expect(fetchMock.mock.calls[2][1].body).toBe(fetchMock.mock.calls[3][1].body);
    expect(fetchMock.mock.calls[2][1].headers).toMatchObject({ "Idempotency-Key": "folio-payment-key-http-500" });
    expect(fetchMock.mock.calls[3][1].headers).toMatchObject({ "Idempotency-Key": "folio-payment-key-http-500" });
    expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/payments" && init?.method === "POST")).toHaveLength(2);
    expect(uuid).toHaveBeenCalledOnce();
  });

  it("restores a confirmed attempt after remount and performs a folio GET without another payment POST", async () => {
    const folio = {
      id: "folio-a", guestName: "Mara Guest", isClosed: false,
      items: [{ id: "item-a", description: "Room charge", quantity: 1, unitPrice: 5000, total: 5000 }],
      payments: [], required: 5000, paid: 1000, balance: 4000,
    };
    const updatedFolio = { ...folio, paid: 2000, balance: 3000, payments: [{ id: "payment-confirmed", amount: 1000, status: "COMPLETED", recordedById: "actor-a", method: "Cash", reference: null, createdAt: "2026-10-29T10:00:00.000Z" }] };
    const uuid = vi.spyOn(crypto, "randomUUID").mockReturnValue("folio-payment-key-confirmed");
    fetchMock
      .mockResolvedValueOnce(jsonResponse(folio))
      .mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]))
      .mockResolvedValueOnce(jsonResponse({ id: "payment-confirmed", required: 5000, paid: 2000, balance: 3000 }, 201))
      .mockResolvedValueOnce(jsonResponse({ error: "Temporary folio read failure" }, 500))
      .mockResolvedValueOnce(jsonResponse(updatedFolio))
      .mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]));

    const props = { activeUserId: "actor-a", activeTenantId: "hotel-a", folioId: "folio-a", reservationId: "reservation-a", canCheckout: false, canOverrideBalance: false, onClose: vi.fn(), onDone: vi.fn() };
    const firstRender = render(<FolioModal {...props} />);
    fireEvent.change(await screen.findByPlaceholderText(/Amount \(/), { target: { value: "1000" } });
    fireEvent.click(screen.getByRole("button", { name: "Record Payment" }));
    expect(await screen.findByRole("button", { name: "Retry folio refresh" })).not.toBeNull();
    expect(JSON.parse(window.sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")!).outcome).toBe("confirmed");
    firstRender.unmount();

    render(<FolioModal {...props} />);
    expect(await screen.findByText("Balance due")).not.toBeNull();
    expect(fetchMock.mock.calls[4][0]).toBe("/api/folios/folio-a");
    expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/payments" && init?.method === "POST")).toHaveLength(1);
    expect(uuid).toHaveBeenCalledOnce();
  });

  it("does not submit payment if session storage cannot save the pending attempt", async () => {
    const folio = {
      id: "folio-a", guestName: "Mara Guest", isClosed: false,
      items: [{ id: "item-a", description: "Room charge", quantity: 1, unitPrice: 5000, total: 5000 }],
      payments: [], required: 5000, paid: 1000, balance: 4000,
    };
    vi.spyOn(crypto, "randomUUID").mockReturnValue("folio-payment-key-storage-fail");
    vi.spyOn(window.Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });
    fetchMock
      .mockResolvedValueOnce(jsonResponse(folio))
      .mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]));

    render(
      <FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="reservation-a" canCheckout={false} canOverrideBalance={false} onClose={vi.fn()} onDone={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Record Payment" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Payment was not submitted because this browser could not save the pending payment attempt"));
    expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/payments" && init?.method === "POST")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Record Payment" })).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Retry same payment" })).toBeNull();
  });

  it.each([
    { status: 401, kind: "expired session" },
    { status: 403, kind: "permission denial" },
  ])("treats a pre-transaction $kind response as a recoverable no-payment rejection", async ({ status }) => {
    const folio = {
      id: "folio-a", guestName: "Mara Guest", isClosed: false,
      items: [{ id: "item-a", description: "Room charge", quantity: 1, unitPrice: 5000, total: 5000 }],
      payments: [], required: 5000, paid: 1000, balance: 4000,
    };
    const uuid = vi.spyOn(crypto, "randomUUID").mockReturnValue("folio-payment-key-auth-reject");
    fetchMock
      .mockResolvedValueOnce(jsonResponse(folio))
      .mockResolvedValueOnce(jsonResponse([{ id: "method-a", name: "Cash" }]))
      .mockResolvedValueOnce(jsonResponse({ error: status === 401 ? "UNAUTHENTICATED" : "FORBIDDEN" }, status))
      .mockResolvedValueOnce(jsonResponse(folio));

    render(
      <FolioModal activeUserId="actor-a" activeTenantId="hotel-a" folioId="folio-a" reservationId="reservation-a" canCheckout={false} canOverrideBalance={false} onClose={vi.fn()} onDone={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Record Payment" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Payment was not submitted."));
    expect(window.sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-a")).toBeNull();
    expect(await screen.findByRole("button", { name: "Record Payment" })).not.toBeNull();
    expect((screen.getByRole("button", { name: "Close folio" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Retry same payment" })).toBeNull();
    expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/payments" && init?.method === "POST")).toHaveLength(1);
    expect(uuid).toHaveBeenCalledOnce();
  });
});
