// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import FrontDeskClient from "@/components/frontdesk/FrontDeskClient";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/components/recovery/DurableMutationProvider", () => ({
  useDurableMutation: () => ({ submit: vi.fn(), blocked: false }),
}));

const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

describe("FrontDeskClient upgraded Room Status board and stay queues", () => {
  beforeEach(() => {
    refresh.mockClear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json([])));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("uses singular grammar, filters room statuses, and supports quick actions from tiles and stay search", async () => {
    render(
      <FrontDeskClient
        activeTenantId="hotel-a"
        activeUserId="actor-a"
        currentUserRole="HOTEL_OWNER"
        currency="KES"
        availableRoomsCount={1}
        roomTypes={[
          { id: "rt-1", name: "Deluxe", baseRate: 4500, mealPlan: "BED_AND_BREAKFAST" },
        ]}
        rooms={[
          {
            id: "room-12",
            roomTypeId: "rt-1",
            number: "12",
            floor: "1",
            status: "OCCUPIED",
            roomTypeName: "Deluxe",
            baseRate: 4500,
          },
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
            guestName: "Mary Arrival",
            checkInDate: "2026-12-10T00:00:00.000Z",
            checkOutDate: "2026-12-12T00:00:00.000Z",
            roomId: "room-99",
            roomNumbers: "99",
            openFolioId: null,
            hasFolio: false,
            pricingLines: [{ label: "Room", amount: 4500 }],
            requiredAmount: 4500,
            paidAmount: 0,
            balance: 4500,
            nightlyRateTotal: 4500,
          },
        ]}
        departures={[]}
        inHouse={[
          {
            id: "stay-1",
            code: "RES-101",
            guestName: "kim",
            checkInDate: "2026-12-09T00:00:00.000Z",
            checkOutDate: "2026-12-12T00:00:00.000Z",
            roomId: "room-12",
            roomNumbers: "12",
            openFolioId: "folio-12",
            hasFolio: true,
            pricingLines: [],
            requiredAmount: 4900,
            paidAmount: 2000,
            balance: 2900,
            nightlyRateTotal: 2450,
          },
        ]}
      />
    );

    expect(screen.getByText("1 room available today")).toBeTruthy();
    expect(screen.getByText("1 / 2 occupied")).toBeTruthy();

    // Filter Room Status board to Ready only -> Room 22 shown, Room 12 hidden
    const board = within(screen.getByRole("region", { name: "Room Status" }));
    const boardFilters = within(
      board.getByRole("group", { name: "Filter room board by status" })
    );
    fireEvent.click(boardFilters.getByRole("button", { name: /Ready/i }));
    expect(board.queryByRole("button", { name: /12/ })).toBeNull();
    expect(board.getByRole("button", { name: /22/ })).toBeTruthy();

    // Click ready Room 22 -> opens New Reservation modal preselected to Room 22
    fireEvent.click(board.getByRole("button", { name: /22/ }));
    expect(await screen.findByText("New Reservation")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // Filter stay queues by "Mary" -> hides in-house "kim", keeps arrival "Mary Arrival"
    const searchInput = screen.getByLabelText("Filter front desk stays");
    fireEvent.change(searchInput, { target: { value: "Mary" } });
    const arrivalsSection = within(screen.getByRole("region", { name: "Arrivals" }));
    const inHouseSection = within(
      screen.getByRole("region", { name: "In-house Guests" })
    );
    expect(arrivalsSection.getByText("Mary Arrival")).toBeTruthy();
    expect(inHouseSection.getByText("No matching in-house guests")).toBeTruthy();

    // Clear filter restores in-house guest
    fireEvent.click(screen.getByRole("button", { name: "Clear stay filter" }));
    expect(inHouseSection.getByText("kim")).toBeTruthy();
  });
});
