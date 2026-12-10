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

const sampleRooms = [
  {
    id: "room-12",
    roomTypeId: "rt-1",
    number: "12",
    floor: "1",
    status: "OCCUPIED" as const,
    roomTypeName: "Deluxe",
    baseRate: 4500,
  },
  {
    id: "room-22",
    roomTypeId: "rt-1",
    number: "22",
    floor: "2",
    status: "AVAILABLE" as const,
    roomTypeName: "Deluxe",
    baseRate: 4500,
  },
];

const sampleArrival = {
  id: "arr-1",
  code: "RES-202",
  guestName: "Mary Arrival",
  checkInDate: "2026-12-10T00:00:00.000Z",
  checkOutDate: "2026-12-12T00:00:00.000Z",
  roomId: "room-22",
  roomNumbers: "22",
  openFolioId: null,
  hasFolio: false,
  pricingLines: [{ label: "Room", amount: 4500 }],
  requiredAmount: 4500,
  paidAmount: 0,
  balance: 4500,
  nightlyRateTotal: 4500,
};

const sampleDeparture = {
  id: "dep-1",
  code: "RES-164",
  guestName: "Dancan Angolo",
  checkInDate: "2026-12-08T00:00:00.000Z",
  checkOutDate: "2026-12-10T00:00:00.000Z",
  roomId: "room-12",
  roomNumbers: "12",
  openFolioId: "folio-12",
  hasFolio: true,
  pricingLines: [],
  requiredAmount: 9250,
  paidAmount: 5000,
  balance: 4250,
  nightlyRateTotal: 4625,
};

const sampleInHouse = {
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
};

describe("FrontDeskClient tabbed queue workspace", () => {
  beforeEach(() => {
    refresh.mockClear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json([])));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("hides the room status board, switches between Arrivals/Departures/In-house tabs, and filters stays", async () => {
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
        rooms={sampleRooms}
        arrivals={[sampleArrival]}
        departures={[sampleDeparture]}
        inHouse={[sampleInHouse]}
      />
    );

    // Room status board removed; singular grammar on availability counter
    expect(screen.queryByRole("region", { name: "Room Status" })).toBeNull();
    expect(screen.getByText("1 Room Available")).toBeTruthy();

    // Exact "Walk-in" button label launches modal
    const walkInButton = screen.getByRole("button", { name: "Walk-in" });
    expect(walkInButton.textContent?.trim()).toBe("Walk-in");
    fireEvent.click(walkInButton);
    expect(await screen.findByText("New Reservation")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // Arrivals tab is active by default when arrivals are present
    const tablist = within(screen.getByRole("tablist", { name: "Front desk queues" }));
    const arrivalsTab = tablist.getByRole("tab", { name: /Arrivals/i });
    const departuresTab = tablist.getByRole("tab", { name: /Departures/i });
    const inHouseTab = tablist.getByRole("tab", { name: /In-house/i });

    expect(arrivalsTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Mary Arrival")).toBeTruthy();
    expect(screen.queryByText("Dancan Angolo")).toBeNull();

    // Switch to Departures tab
    fireEvent.click(departuresTab);
    expect(departuresTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Dancan Angolo")).toBeTruthy();
    expect(screen.getByRole("button", { name: "View Folio / Check Out" })).toBeTruthy();
    expect(screen.queryByText("Mary Arrival")).toBeNull();

    // Switch to In-house tab
    fireEvent.click(inHouseTab);
    expect(inHouseTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("kim")).toBeTruthy();
    expect(screen.getByRole("button", { name: "View Folio" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add Days" })).toBeTruthy();

    // Filter stays by "Mary" -> tab counts update and In-house shows empty filter state
    const searchInput = screen.getByLabelText("Filter front desk stays");
    fireEvent.change(searchInput, { target: { value: "Mary" } });
    expect(screen.getByText("No matching in-house guests")).toBeTruthy();
    expect(arrivalsTab.textContent).toContain("1");
    expect(departuresTab.textContent).toContain("0");
    expect(inHouseTab.textContent).toContain("0");

    // Clear filter restores in-house guest
    fireEvent.click(screen.getByRole("button", { name: "Clear stay filter" }));
    expect(screen.getByText("kim")).toBeTruthy();
  });

  it("defaults to Departures when arrivals are empty and renders a clean empty state when no guests match", () => {
    const { rerender } = render(
      <FrontDeskClient
        activeTenantId="hotel-a"
        activeUserId="actor-a"
        currentUserRole="RECEPTIONIST"
        currency="KES"
        availableRoomsCount={0}
        roomTypes={[]}
        rooms={[]}
        arrivals={[]}
        departures={[sampleDeparture]}
        inHouse={[sampleInHouse]}
      />
    );

    expect(screen.getByText("0 Rooms Available")).toBeTruthy();
    const tablist = within(screen.getByRole("tablist", { name: "Front desk queues" }));
    expect(
      tablist.getByRole("tab", { name: /Departures/i }).getAttribute("aria-selected")
    ).toBe("true");
    expect(screen.getByText("Dancan Angolo")).toBeTruthy();

    rerender(
      <FrontDeskClient
        activeTenantId="hotel-a"
        activeUserId="actor-a"
        currentUserRole="RECEPTIONIST"
        currency="KES"
        availableRoomsCount={2}
        roomTypes={[]}
        rooms={[]}
        arrivals={[]}
        departures={[]}
        inHouse={[]}
      />
    );

    fireEvent.click(tablist.getByRole("tab", { name: /Arrivals/i }));
    expect(screen.getByText("No guests found")).toBeTruthy();
    expect(screen.getByText("There are no arrivals scheduled.")).toBeTruthy();
  });
});
