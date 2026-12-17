// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import FrontDeskClient from "@/components/frontdesk/FrontDeskClient";
import ReservationsClient from "@/components/reservations/ReservationsClient";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import {
  addCalendarDays,
  addUtcDays,
  calendarDayInTimeZone,
  calendarDayToUtcDate,
  startOfWeekCalendarDay,
} from "@/lib/dates";
import { hotelBusinessDay } from "@/lib/business-day";

const routerRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: routerRefresh, push: vi.fn() }),
}));

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Walk-in and calendar business-day alignment", () => {
  beforeEach(() => {
    routerRefresh.mockReset();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("calendar helpers resolve timezone dates and shift UTC days without DST drift", () => {
    // 22:30 UTC is already 01:30 the next morning in Nairobi (UTC+3).
    const nairobiNight = new Date("2026-11-03T22:30:00.000Z");
    expect(calendarDayInTimeZone("Africa/Nairobi", nairobiNight)).toBe("2026-11-04");
    expect(calendarDayInTimeZone("Africa/Nairobi", nairobiNight)).toBe(
      hotelBusinessDay("Africa/Nairobi", nairobiNight).date
    );

    // 02:30 UTC is still the previous evening in New York (UTC-5).
    const nyEvening = new Date("2026-11-04T02:30:00.000Z");
    expect(calendarDayInTimeZone("America/New_York", nyEvening)).toBe("2026-11-03");
    expect(calendarDayInTimeZone("America/New_York", nyEvening)).toBe(
      hotelBusinessDay("America/New_York", nyEvening).date
    );

    // Pure calendar arithmetic never shifts away from UTC midnight across DST dates.
    expect(addCalendarDays("2026-03-07", 2)).toBe("2026-03-09");
    expect(addCalendarDays("2026-10-31", 2)).toBe("2026-11-02");
    expect(addUtcDays(calendarDayToUtcDate("2026-03-07"), 2).toISOString()).toBe(
      "2026-03-09T00:00:00.000Z"
    );
    expect(addUtcDays(calendarDayToUtcDate("2026-10-31"), 2).toISOString()).toBe(
      "2026-11-02T00:00:00.000Z"
    );

    expect(startOfWeekCalendarDay("2026-11-08")).toBe("2026-11-02");
    expect(startOfWeekCalendarDay("2026-11-02")).toBe("2026-11-02");
    expect(startOfWeekCalendarDay("2026-12-17")).toBe("2026-12-14");
  });

  it("opens Front Desk Walk-in on the hotel business date even when UTC is still yesterday", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // 2026-11-03T22:30:00Z == 2026-11-04 01:30 EAT (Africa/Nairobi)
    vi.setSystemTime(new Date("2026-11-03T22:30:00.000Z"));

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/settings/hotel") {
        return jsonResponse({ useModularPricing: false, useCustomRateRules: false });
      }
      if (url.startsWith("/api/pricing/quote")) {
        return jsonResponse({
          roomId: "room-34",
          roomNumber: "34",
          currency: "KES",
          pricingModel: "ROOM_BASED",
          effectiveNightlyRate: 5000,
          nightlyRate: 5000,
          nights: 1,
          availableOccupancies: [],
          availableMealPlans: [],
          lines: [{ kind: "ROOM", label: "Room 34", amount: 5000 }],
          totals: {
            roomTotal: 5000,
            mealsTotal: 0,
            extrasTotal: 0,
            adjustmentsTotal: 0,
            discountTotal: 0,
            taxTotal: 0,
            grandTotal: 5000,
          },
        });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <DurableMutationProvider hotelId="hotel-a" actorId="user-a">
        <FrontDeskClient
          activeTenantId="hotel-a"
          activeUserId="user-a"
          currentUserRole="RECEPTIONIST"
          currency="KES"
          hotelName="Imarisha Lodge"
          hotelTimezone="Africa/Nairobi"
          businessDate="2026-11-04"
          arrivals={[]}
          departures={[]}
          inHouse={[]}
          availableRoomsCount={1}
          roomTypes={[{ id: "rt-1", name: "Twin", baseRate: 5000, mealPlan: null }]}
          rooms={[
            {
              id: "room-34",
              number: "34",
              roomTypeId: "rt-1",
              floor: "1",
              status: "AVAILABLE",
              roomTypeName: "Twin",
              baseRate: 5000,
            },
          ]}
        />
      </DurableMutationProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: /Walk-in/i }));

    await waitFor(() => {
      const dateInputs = Array.from(
        document.querySelectorAll<HTMLInputElement>('input[type="date"]')
      );
      expect(dateInputs).toHaveLength(2);
      // Must match Front Desk business date (2026-11-04), not UTC yesterday (2026-11-03).
      expect(dateInputs[0].value).toBe("2026-11-04");
      expect(dateInputs[1].value).toBe("2026-11-05");
    });

    // Today-specific room status banner must also recognize hotel business day.
    expect(screen.getByText("Status is as of now")).not.toBeNull();
  });

  it("opens Reservations calendar cell on the exact clicked business date without UTC-shift", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // 2026-11-03T22:30:00Z == 2026-11-04 01:30 EAT (Wednesday in Nairobi)
    vi.setSystemTime(new Date("2026-11-03T22:30:00.000Z"));

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/reservations?")) {
        return jsonResponse([
          {
            id: "res-prev-checkout",
            code: "RES-2026-0001",
            status: "CHECKED_OUT",
            checkInDate: "2026-11-01T00:00:00.000Z",
            checkOutDate: "2026-11-02T00:00:00.000Z",
            guestName: "Previous Checkout",
            guestPhone: null,
            rooms: [{ roomId: "room-34", roomNumber: "34", rate: 5000 }],
          },
          {
            id: "res-today",
            code: "RES-2026-0002",
            status: "CONFIRMED",
            checkInDate: "2026-11-04T00:00:00.000Z",
            checkOutDate: "2026-11-05T00:00:00.000Z",
            guestName: "Babu Today",
            guestPhone: null,
            rooms: [{ roomId: "room-34", roomNumber: "34", rate: 5000 }],
          },
        ]);
      }
      if (url === "/api/settings/hotel") {
        return jsonResponse({ useModularPricing: false, useCustomRateRules: false });
      }
      if (url.startsWith("/api/pricing/quote")) {
        return jsonResponse({
          roomId: "room-34",
          roomNumber: "34",
          currency: "KES",
          pricingModel: "ROOM_BASED",
          effectiveNightlyRate: 5000,
          nightlyRate: 5000,
          nights: 1,
          availableOccupancies: [],
          availableMealPlans: [],
          lines: [{ kind: "ROOM", label: "Room 34", amount: 5000 }],
          totals: {
            roomTotal: 5000,
            mealsTotal: 0,
            extrasTotal: 0,
            adjustmentsTotal: 0,
            discountTotal: 0,
            taxTotal: 0,
            grandTotal: 5000,
          },
        });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <DurableMutationProvider hotelId="hotel-a" actorId="user-a">
        <ReservationsClient
          rooms={[
            {
              id: "room-34",
              number: "34",
              roomTypeId: "rt-1",
              roomTypeName: "Twin",
              baseRate: 5000,
              status: "AVAILABLE",
            },
          ]}
          roomTypes={[{ id: "rt-1", name: "Twin", baseRate: 5000, mealPlan: null }]}
          currency="KES"
          hotelName="Imarisha Lodge"
          hotelTimezone="Africa/Nairobi"
          businessDate="2026-11-04"
          currentUserRole="RECEPTIONIST"
          hotelId="hotel-a"
          actorId="user-a"
        />
      </DurableMutationProvider>
    );

    await waitFor(() => {
      expect(screen.getByText("Babu Today")).not.toBeNull();
    });

    // Fetched Monday 2026-11-02 to next Monday 2026-11-09 (never shifted back to Sunday).
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/reservations?from=2026-11-02&to=2026-11-09",
      expect.any(Object)
    );

    // Stay checking out on Monday 2026-11-02 does not bleed into this week.
    expect(screen.queryByText("Previous Checkout")).toBeNull();

    // Clicking Wednesday 2026-11-04 opens the create modal with Check-in = 2026-11-04.
    fireEvent.click(screen.getByRole("gridcell", { name: "Room 34, 2026-11-04" }));

    await waitFor(() => {
      const dateInputs = Array.from(
        document.querySelectorAll<HTMLInputElement>('input[type="date"]')
      );
      expect(dateInputs).toHaveLength(2);
      expect(dateInputs[0].value).toBe("2026-11-04");
      expect(dateInputs[1].value).toBe("2026-11-05");
    });
  });
});
