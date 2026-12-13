// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import ReservationsClient from "@/components/reservations/ReservationsClient";
import { addDays, startOfWeek } from "@/lib/dates";

const downloadPdfMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock("@/components/reservations/CreateReservationModal", () => ({ default: () => null }));
vi.mock("@/lib/receipt-pdf", () => ({
  downloadBookingConfirmationPdf: downloadPdfMock,
}));

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const room = {
  id: "room-a",
  number: "101",
  roomTypeName: "Deluxe Suite",
  baseRate: 12000,
  status: "AVAILABLE" as const,
};
const roomType = { id: "type-a", name: "Deluxe Suite", baseRate: 12000, mealPlan: "HALF_BOARD" };
const weekStart = startOfWeek(new Date());
const confirmedReservation = {
  id: "res-101",
  code: "RES-2026-101",
  status: "CONFIRMED",
  checkInDate: addDays(weekStart, 1).toISOString(),
  checkOutDate: addDays(weekStart, 3).toISOString(),
  guestName: "Wanjiku Njoroge",
  guestPhone: "+254712345678",
  rooms: [{ roomId: "room-a", roomNumber: "101", rate: 12000 }],
};

const fullDetail = {
  ...confirmedReservation,
  source: "WEBSITE",
  adults: 2,
  children: 1,
  discount: 1000,
  notes: "Late arrival around 9 PM.",
  guest: {
    id: "guest-1",
    fullName: "Wanjiku Njoroge",
    phone: "+254712345678",
    email: "wanjiku@example.test",
    idNumber: "ID-998877",
    nationality: "Kenyan",
    vehicleRegistration: "KDA 123A",
  },
  rooms: [{ id: "rr-1", roomId: "room-a", rate: "12000.00", room: { id: "room-a", number: "101" } }],
  folios: [
    {
      id: "folio-1",
      isClosed: false,
      items: [
        { id: "fi-1", description: "Room 101 · 2 nights", type: "ROOM_CHARGE", quantity: 2, unitPrice: "12000.00", total: "24000.00", createdAt: new Date().toISOString() },
        { id: "fi-2", description: "Half Board Package", type: "MEAL", quantity: 2, unitPrice: "2500.00", total: "5000.00", createdAt: new Date().toISOString() },
      ],
      payments: [
        { id: "pay-1", amount: "10000.00", status: "COMPLETED", reference: "MPESA123", createdAt: new Date().toISOString() },
      ],
    },
  ],
  priceSnapshots: [
    {
      id: "snap-1",
      version: 1,
      pricingModel: "MODULAR",
      currency: "KES",
      occupancyName: "Double",
      mealPlanName: "Half Board",
      mealPlanBasis: "PER_PERSON",
      nightlyRate: "14500.00",
      nights: 2,
      roomTotal: "24000.00",
      mealsTotal: "5000.00",
      extrasTotal: "0.00",
      adjustmentsTotal: "0.00",
      discountTotal: "1000.00",
      taxTotal: "0.00",
      grandTotal: "28000.00",
      breakdown: {
        lines: [
          { kind: "ROOM", label: "Room 101 · 2 nights", amount: 24000 },
          { kind: "MEAL", label: "Half Board", amount: 5000 },
        ],
      },
    },
  ],
  priceChanges: [],
  stayExtensions: [],
};

let fetchMock: ReturnType<typeof vi.fn>;

function renderReservations(role = "RECEPTIONIST") {
  return render(
    <DurableMutationProvider hotelId="hotel-a" actorId="user-a">
      <ReservationsClient
        hotelId="hotel-a"
        actorId="user-a"
        hotelName="Savanna Crest Hotel"
        rooms={[room]}
        roomTypes={[roomType]}
        currency="KES"
        currentUserRole={role as never}
      />
    </DurableMutationProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  downloadPdfMock.mockClear();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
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

describe("ReservationDetailsDrawer", () => {
  it("opens full reservation details on click instead of immediately cancelling", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockImplementation(() => true);
    fetchMock
      .mockResolvedValueOnce(jsonResponse([confirmedReservation]))
      .mockResolvedValueOnce(jsonResponse(fullDetail));

    renderReservations();
    const bar = await screen.findByText("Wanjiku Njoroge");
    fireEvent.click(bar);

    const drawer = await screen.findByTestId("reservation-details-drawer");
    expect(drawer).toBeTruthy();
    expect(confirmSpy).not.toHaveBeenCalled();

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/reservations/res-101",
        expect.objectContaining({
          headers: { "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "user-a" },
          cache: "no-store",
        })
      )
    );

    expect(await screen.findByText("wanjiku@example.test")).toBeTruthy();
    expect(screen.getByText("ID-998877")).toBeTruthy();
    expect(screen.getByText("Kenyan")).toBeTruthy();
    expect(screen.getByText("KDA 123A")).toBeTruthy();
    expect(screen.getByText("Late arrival around 9 PM.")).toBeTruthy();
    expect(screen.getByTestId("drawer-required-amount").textContent).toContain("29,000");
    expect(screen.getByTestId("drawer-balance-amount").textContent).toContain("19,000");
    // Only the initial list read and detail read ran — no PUT cancellation fired
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("downloads booking confirmation PDF with loaded hotel and folio figures", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse([confirmedReservation]))
      .mockResolvedValueOnce(jsonResponse(fullDetail));

    renderReservations();
    fireEvent.click(await screen.findByText("Wanjiku Njoroge"));
    await screen.findByText("wanjiku@example.test");

    fireEvent.click(screen.getByRole("button", { name: "Confirmation PDF" }));
    await waitFor(() => expect(downloadPdfMock).toHaveBeenCalledTimes(1));
    expect(downloadPdfMock).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelName: "Savanna Crest Hotel",
        reservationCode: "RES-2026-101",
        guestName: "Wanjiku Njoroge",
        guestEmail: "wanjiku@example.test",
        currency: "KES",
        requiredAmount: 29000,
        paidAmount: 10000,
        balance: 19000,
      })
    );
  });

  it("requires explicit two-step confirmation before cancelling a reservation", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse([confirmedReservation]))
      .mockResolvedValueOnce(jsonResponse(fullDetail))
      .mockResolvedValueOnce(jsonResponse({ id: "res-101", status: "CANCELLED" }))
      .mockResolvedValueOnce(jsonResponse([]));

    renderReservations();
    fireEvent.click(await screen.findByText("Wanjiku Njoroge"));
    await screen.findByTestId("reservation-details-drawer");

    fireEvent.click(screen.getByRole("button", { name: "Cancel reservation" }));
    expect(screen.getByText("Cancel reservation RES-2026-101?")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Backing out does not mutate
    fireEvent.click(screen.getByRole("button", { name: "Keep reservation" }));
    expect(screen.queryByText("Cancel reservation RES-2026-101?")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Confirming triggers the durable PUT cancellation and refreshes calendar
    fireEvent.click(screen.getByRole("button", { name: "Cancel reservation" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm cancellation" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(fetchMock.mock.calls[2][0]).toBe("/api/reservations/res-101");
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: "PUT" });
    await waitFor(() => expect(screen.queryByTestId("reservation-details-drawer")).toBeNull());
  });

  it("inspects checked-in stays without showing cancel or reprice controls and supports Escape dismissal", async () => {
    const checkedIn = { ...confirmedReservation, status: "CHECKED_IN" };
    fetchMock
      .mockResolvedValueOnce(jsonResponse([checkedIn]))
      .mockResolvedValueOnce(jsonResponse({ ...fullDetail, status: "CHECKED_IN" }));

    renderReservations("HOTEL_ADMIN");
    fireEvent.click(await screen.findByText("Wanjiku Njoroge"));
    await screen.findByTestId("reservation-details-drawer");

    expect(screen.getByRole("link", { name: "Front Desk" }).getAttribute("href")).toBe("/dashboard/front-desk");
    expect(screen.queryByRole("button", { name: "Cancel reservation" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reprice" })).toBeNull();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("reservation-details-drawer")).toBeNull());
  });

  it("allows management to open RepriceDialog for editable stays and handles detail load retries", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse([confirmedReservation]))
      .mockResolvedValueOnce(jsonResponse({ error: "Temporary detail failure" }, 503))
      .mockResolvedValueOnce(jsonResponse(fullDetail));

    renderReservations("HOTEL_ADMIN");
    fireEvent.click(await screen.findByText("Wanjiku Njoroge"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The server encountered an error.");

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("wanjiku@example.test");

    fireEvent.click(screen.getByRole("button", { name: "Reprice" }));
    expect(await screen.findByTestId("reprice-dialog")).toBeTruthy();
  });
});
