// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import RevenueAnalyticsCard from "@/components/dashboard/RevenueAnalyticsCard";
import LiveOccupancyCard from "@/components/dashboard/LiveOccupancyCard";
import type { DashboardLiveOccupancy, DashboardRevenueAnalytics } from "@/lib/dashboard-analytics";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const sampleAnalytics: DashboardRevenueAnalytics = {
  status: "ok",
  timeZoneLabel: "EAT",
  collectedTotal: 12000,
  billedTotal: 15400,
  collectedDailyAverage: 1714.29,
  billedDailyAverage: 2200,
  totalPaymentCount: 4,
  days: [
    { dateKey: "2026-12-03", weekdayLabel: "Thu", dayOfMonthLabel: "3", fullDateLabel: "Thu, Dec 3", collected: 0, billed: 0, paymentCount: 0 },
    { dateKey: "2026-12-04", weekdayLabel: "Fri", dayOfMonthLabel: "4", fullDateLabel: "Fri, Dec 4", collected: 3000, billed: 4200, paymentCount: 1 },
    { dateKey: "2026-12-05", weekdayLabel: "Sat", dayOfMonthLabel: "5", fullDateLabel: "Sat, Dec 5", collected: 0, billed: 0, paymentCount: 0 },
    { dateKey: "2026-12-06", weekdayLabel: "Sun", dayOfMonthLabel: "6", fullDateLabel: "Sun, Dec 6", collected: 0, billed: 0, paymentCount: 0 },
    { dateKey: "2026-12-07", weekdayLabel: "Mon", dayOfMonthLabel: "7", fullDateLabel: "Mon, Dec 7", collected: 2000, billed: 2200, paymentCount: 1 },
    { dateKey: "2026-12-08", weekdayLabel: "Tue", dayOfMonthLabel: "8", fullDateLabel: "Tue, Dec 8", collected: 4500, billed: 5000, paymentCount: 1 },
    { dateKey: "2026-12-09", weekdayLabel: "Wed", dayOfMonthLabel: "9", fullDateLabel: "Wed, Dec 9", collected: 2500, billed: 4000, paymentCount: 1 },
  ],
  chargesBySource: [
    { type: "ROOM_CHARGE", label: "Room Charges", amount: 12000, sharePct: 78 },
    { type: "RESTAURANT", label: "Restaurant & Bar", amount: 3400, sharePct: 22 },
  ],
  paymentChannels: [
    { methodId: "pm-1", methodName: "M-Pesa", amount: 8000, count: 3, sharePct: 67 },
    { methodId: "pm-2", methodName: "Cash", amount: 4000, count: 1, sharePct: 33 },
  ],
};

const sampleOccupancy: DashboardLiveOccupancy = {
  totalRooms: 3,
  occupiedCount: 1,
  readyCount: 1,
  cleaningCount: 1,
  outOfServiceCount: 0,
  reservedCount: 0,
  bookableCount: 1,
  rooms: [
    {
      id: "room-101",
      number: "101",
      floor: "1",
      status: "OCCUPIED",
      roomTypeName: "Deluxe King",
      notes: null,
      occupant: {
        guestName: "CYNTHIA K.",
        reservationCode: "RES-2026-009",
        checkInDate: "2026-12-08T00:00:00.000Z",
        checkOutDate: "2026-12-10T00:00:00.000Z",
      },
    },
    {
      id: "room-102",
      number: "102",
      floor: "1",
      status: "AVAILABLE",
      roomTypeName: "Deluxe King",
      notes: "Garden view",
      occupant: null,
    },
    {
      id: "room-201",
      number: "201",
      floor: "2",
      status: "DIRTY",
      roomTypeName: "Executive Suite",
      notes: null,
      occupant: null,
    },
  ],
};

describe("Dashboard Revenue Analytics & Live Occupancy cards", () => {
  beforeEach(() => {
    refresh.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("supports metric toggle, day bar selection, and breakdown tabs without claiming unverified currency codes", () => {
    const { container } = render(<RevenueAnalyticsCard analytics={sampleAnalytics} />);

    expect(container.textContent).not.toMatch(/KSh|KES/);
    expect(screen.getAllByText("12,000.00").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("15,400.00")).toBeTruthy();
    expect(screen.getByText("1,714.29")).toBeTruthy();
    expect(screen.getByText("Wed, Dec 9")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Billed" }));
    expect(screen.getByText("2,200.00")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Fri, Dec 4/i }));
    expect(screen.getByText("Fri, Dec 4")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Payment Methods \(4\)/i }));
    expect(screen.getByText("M-Pesa")).toBeTruthy();
    expect(screen.getByText("8,000.00")).toBeTruthy();
  });

  it("renders unavailable notice when revenue analytics records are inconsistent", () => {
    render(
      <RevenueAnalyticsCard
        analytics={{ status: "unavailable", timeZoneLabel: "EAT" }}
      />
    );
    expect(screen.getByRole("alert").textContent).toContain("unavailable");
  });

  it("filters rooms by status and allows inspecting and updating a room hold", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "room-102", status: "OUT_OF_ORDER" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <LiveOccupancyCard
        occupancy={sampleOccupancy}
        canManageRooms
        canAccessFrontDesk
        canAccessHousekeeping
      />
    );

    expect(screen.getByText("1 / 3 occupied")).toBeTruthy();
    expect(screen.getByText("Floor 1")).toBeTruthy();
    expect(screen.getByText("Floor 2")).toBeTruthy();
    expect(screen.getByText("CYNTHIA K.")).toBeTruthy();

    // Filter to Cleaning only -> room 201 shown, 101 hidden
    const filters = within(screen.getByRole("group", { name: "Filter rooms by status" }));
    fireEvent.click(filters.getByRole("button", { name: /Cleaning/i }));
    expect(screen.queryByRole("button", { name: /101/ })).toBeNull();
    expect(screen.getByRole("button", { name: /201/ })).toBeTruthy();

    // Empty filter -> Out of Service -> Reset button restores All
    fireEvent.click(filters.getByRole("button", { name: /Out of Service/i }));
    expect(screen.getByText("No rooms match this status filter.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show All Rooms" }));
    expect(screen.getByRole("button", { name: /102/ })).toBeTruthy();

    // Inspect room 102 and confirm Out of Order
    fireEvent.click(screen.getByRole("button", { name: /102/ }));
    expect(screen.getByRole("dialog", { name: "Room 102" })).toBeTruthy();
    expect(screen.getByText("Garden view")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Take Out of Order" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Out of Order" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(fetchMock.mock.calls[0][0]).toBe("/api/rooms/room-102");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({
      status: "OUT_OF_ORDER",
    });
    expect(refresh).toHaveBeenCalledOnce();
  });
});
