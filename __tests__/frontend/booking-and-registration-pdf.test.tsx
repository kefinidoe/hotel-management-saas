// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PDFDocument } from "pdf-lib";
import {
  buildBookingConfirmationPdf,
  buildRegistrationCardPdf,
} from "@/lib/receipt-pdf";
import FrontDeskClient from "@/components/frontdesk/FrontDeskClient";
import GuestsClient from "@/components/guests/GuestsClient";

const refreshMock = vi.hoisted(() => vi.fn());
const submitMock = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock("@/components/recovery/DurableMutationProvider", () => ({
  useDurableMutation: () => ({ submit: submitMock, blocked: false }),
}));

const jsonResponse = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("Booking Confirmation and Guest Registration Card PDFs", () => {
  let createObjectUrlSpy: ReturnType<typeof vi.fn>;
  let revokeObjectUrlSpy: ReturnType<typeof vi.fn>;
  let anchorClickSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    refreshMock.mockReset();
    submitMock.mockReset();
    createObjectUrlSpy = vi.fn(() => "blob:mock-doc-url");
    revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectUrlSpy,
    });
    anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("builds a valid multi-page Booking Confirmation PDF with Unicode punctuation sanitization", async () => {
    const pricingLines = Array.from({ length: 38 }, (_, index) => ({
      label: `Deluxe Oceanfront — Night ${index + 1} · Guest’s Stay`,
      amount: 12500,
    }));

    const bytes = await buildBookingConfirmationPdf({
      hotelName: "Savannah Grand — Nakuru",
      reservationCode: "RES-2026-0142",
      guestName: "Amina O’Connor",
      guestPhone: "+254 712 000 111",
      guestEmail: "amina@example.com",
      status: "CONFIRMED",
      checkInDate: "2026-12-14T00:00:00.000Z",
      checkOutDate: "2026-12-20T00:00:00.000Z",
      roomNumbers: "204, 205",
      adults: 2,
      children: 1,
      currency: "KES",
      pricingLines,
      requiredAmount: 475000,
      paidAmount: 50000,
      balance: 425000,
      notes: "Quiet wing preferred — late arrival after 21:00 · airport transfer confirmed.",
    });

    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    const parsed = await PDFDocument.load(bytes);
    expect(parsed.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(parsed.getTitle()).toBe("Savannah Grand - Nakuru Booking Confirmation RES-2026-0142");
    expect(parsed.getSubject()).toBe("Reservation RES-2026-0142");
  });

  it("builds a valid Guest Check-In Registration Card PDF with prefilled and blank fields", async () => {
    const bytes = await buildRegistrationCardPdf({
      hotelName: "Savannah Grand — Nakuru",
      reservationCode: "RES-2026-0210",
      guestName: "Daniel Kimani",
      guestPhone: "+254 700 123 456",
      guestEmail: null,
      idNumber: "ID-29481022",
      nationality: "Kenyan",
      vehicleRegistration: "KDK 420M",
      checkInDate: "2026-12-15T00:00:00.000Z",
      checkOutDate: "2026-12-18T00:00:00.000Z",
      roomNumbers: "108",
      adults: 2,
      children: 0,
      currency: "KES",
      requiredAmount: 36000,
      paidAmount: 12000,
      balance: 24000,
      notes: "High floor requested; early breakfast pack on departure morning.",
    });

    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    const parsed = await PDFDocument.load(bytes);
    expect(parsed.getPageCount()).toBe(1);
    expect(parsed.getTitle()).toBe("Savannah Grand - Nakuru Guest Registration Card RES-2026-0210");
  });

  it("downloads Confirmation PDF and Registration Card from FrontDeskClient queues", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse([])));

    render(
      <FrontDeskClient
        activeTenantId="hotel-a"
        activeUserId="actor-a"
        currentUserRole="RECEPTIONIST"
        currency="KES"
        hotelName="Savannah Grand"
        availableRoomsCount={3}
        roomTypes={[{ id: "rt-1", name: "Deluxe", baseRate: 4500, mealPlan: "BED_ONLY" }]}
        rooms={[
          {
            id: "room-22",
            roomTypeId: "rt-1",
            number: "22",
            floor: "2",
            status: "AVAILABLE",
            roomTypeName: "Deluxe",
            baseRate: 4500,
          },
        ]}
        arrivals={[
          {
            id: "arr-1",
            code: "RES-202",
            status: "CONFIRMED",
            guestName: "Mary Arrival",
            guestPhone: "+254 711 111 111",
            guestEmail: "mary@example.com",
            guestIdNumber: "ID-8821",
            guestNationality: "Kenyan",
            guestVehicleRegistration: null,
            adults: 2,
            children: 0,
            reservationNotes: "Airport pickup",
            checkInDate: "2026-12-10T00:00:00.000Z",
            checkOutDate: "2026-12-12T00:00:00.000Z",
            roomId: "room-22",
            roomNumbers: "22",
            openFolioId: null,
            hasFolio: false,
            pricingLines: [{ label: "Room 22 (2 nights)", amount: 9000 }],
            requiredAmount: 9000,
            paidAmount: 0,
            balance: 9000,
            nightlyRateTotal: 4500,
          },
        ]}
        departures={[
          {
            id: "dep-1",
            code: "RES-164",
            guestName: "Dancan Angolo",
            checkInDate: "2026-12-08T00:00:00.000Z",
            checkOutDate: "2026-12-10T00:00:00.000Z",
            roomId: "room-12",
            roomNumbers: "12",
            openFolioId: "folio-12",
            hasFolio: true,
            pricingLines: [{ label: "Room 12", amount: 9250 }],
            requiredAmount: 9250,
            paidAmount: 5000,
            balance: 4250,
            nightlyRateTotal: 4625,
          },
        ]}
        inHouse={[]}
      />
    );

    const arrivalConfirmBtn = screen.getByRole("button", {
      name: "Confirmation PDF for Mary Arrival",
    });
    const arrivalRegBtn = screen.getByRole("button", {
      name: "Registration Card for Mary Arrival",
    });

    fireEvent.click(arrivalConfirmBtn);
    await waitFor(() => {
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(arrivalRegBtn);
    await waitFor(() => {
      expect(anchorClickSpy).toHaveBeenCalledTimes(2);
    });
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(2);

    // Switch to Departures tab: Confirmation PDF is present, Registration Card is omitted
    const tablist = within(screen.getByRole("tablist", { name: "Front desk queues" }));
    fireEvent.click(tablist.getByRole("tab", { name: /Departures/i }));
    expect(
      screen.getByRole("button", { name: "Confirmation PDF for Dancan Angolo" })
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Registration Card for Dancan Angolo" })
    ).toBeNull();
  });

  it("downloads Confirmation PDF from GuestsClient Stay History", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        if (url === "/api/guests/guest-1") {
          return Promise.resolve(
            jsonResponse({
              id: "guest-1",
              fullName: "Nadia Wanjiku",
              phone: "+254 722 999 000",
              email: "nadia@example.com",
              idNumber: "ID-551100",
              nationality: "Kenyan",
              vehicleRegistration: "KDL 101A",
              notes: "Allergic to feathers",
              isArchived: false,
              reservations: [
                {
                  id: "res-1",
                  code: "RES-2026-0099",
                  status: "CONFIRMED",
                  checkInDate: "2026-12-20T00:00:00.000Z",
                  checkOutDate: "2026-12-22T00:00:00.000Z",
                  rooms: [{ roomNumber: "301", rate: 6500 }],
                },
              ],
              folios: [],
            })
          );
        }
        return Promise.resolve(jsonResponse([]));
      })
    );

    render(
      <GuestsClient
        hotelName="Savannah Grand"
        activeTenantId="hotel-a"
        activeUserId="actor-a"
        initialGuests={[
          {
            id: "guest-1",
            fullName: "Nadia Wanjiku",
            phone: "+254 722 999 000",
            email: "nadia@example.com",
            isArchived: false,
            currentRoom: "301",
            lastStatus: "CONFIRMED",
            checkInDate: "2026-12-20T00:00:00.000Z",
            checkOutDate: "2026-12-22T00:00:00.000Z",
          },
        ]}
      />
    );

    fireEvent.click(screen.getByText("Nadia Wanjiku"));
    const confirmBtn = await screen.findByRole("button", {
      name: "Confirmation PDF for RES-2026-0099",
    });

    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    });
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
  });
});
