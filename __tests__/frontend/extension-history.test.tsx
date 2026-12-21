// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ExtendStayModal from "@/components/frontdesk/ExtendStayModal";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it("requires verified extension history, retries failures, and labels historical and current currencies separately", async () => {
  const pending = new Promise<Response>(() => {});
  const history = { id: "res-1", stayExtensions: [{ id: "ext", previousCheckOut: "2027-01-01T00:00:00.000Z", newCheckOut: "2027-01-03T00:00:00.000Z", additionalNights: 2, nightlyRate: "15", additionalCharge: "30", currency: "USD", createdAt: "2027-01-01", approvedBy: { name: "Manager" } }] };
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 503 })).mockResolvedValueOnce(new Response('{"id":"res-1","stayExtensions":[null]}')).mockResolvedValueOnce(new Response(JSON.stringify(history))).mockReturnValue(pending);
  vi.stubGlobal("fetch", fetchMock);
  render(<ExtendStayModal hotelId="hotel-a" actorId="user-a" currency="EUR" reservation={{ id: "res-1", code: "R1", guestName: "Guest", roomNumbers: "101", checkOutDate: "2027-02-01T00:00:00.000Z", requiredAmount: 100, paidAmount: 20, nightlyRateTotal: 50 }} onClose={() => {}} onExtended={() => {}} />);
  const save = screen.getByRole("button", { name: /Add 1 Night/ }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: "no-store", headers: { "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "user-a" } });
  fireEvent.click(screen.getByText("Retry history"));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole("alert")).toBeTruthy(); expect(save.disabled).toBe(true);
  fireEvent.click(screen.getByText("Retry history"));
  await screen.findByText(/USD 30\.00/); expect(screen.getAllByText(/EUR/).length).toBeGreaterThan(0);
  expect(save.disabled).toBe(false); expect(screen.getByText(/Manager/)).toBeTruthy();
});

it("shows room, meal plan, and true extension totals for modular or dynamic stays", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ id: "res-2", stayExtensions: [] })))
  );
  render(
    <ExtendStayModal
      hotelId="hotel-a"
      actorId="user-a"
      currency="USD"
      reservation={{
        id: "res-2",
        code: "R2",
        guestName: "James Guest",
        roomNumbers: "101",
        checkOutDate: "2026-12-22T00:00:00.000Z",
        requiredAmount: 2400,
        paidAmount: 2000,
        nightlyRateTotal: 2000,
        extensionPricing: {
          roomNightlyRate: 2000,
          mealNightlyRate: 400,
          mealLabel: "Half Board",
          totalNightlyRate: 2400,
        },
      }}
      onClose={() => {}}
      onExtended={() => {}}
    />
  );

  await screen.findByText("No previous extensions recorded.");
  expect(screen.getByText("Original agreed room rate")).toBeTruthy();
  expect(screen.getByText("Half Board")).toBeTruthy();
  expect(screen.getByText("Total agreed nightly rate")).toBeTruthy();
  expect(screen.getByText(/USD 4,800\.00/)).toBeTruthy();
  expect(screen.getByText(/USD 2,800\.00/)).toBeTruthy();
  const save = screen.getByRole("button", { name: /Add 1 Night/ }) as HTMLButtonElement;
  expect(save.disabled).toBe(false);
});

it("disables submission and shows the error when snapshot extension pricing is unavailable", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ id: "res-3", stayExtensions: [] })))
  );
  render(
    <ExtendStayModal
      hotelId="hotel-a"
      actorId="user-a"
      currency="USD"
      reservation={{
        id: "res-3",
        code: "R3",
        guestName: "Multi Guest",
        roomNumbers: "101, 102",
        checkOutDate: "2026-12-22T00:00:00.000Z",
        requiredAmount: 4800,
        paidAmount: 2000,
        nightlyRateTotal: 4000,
        extensionPricing: {
          error: "Multi-room modular or dynamic-rule stays cannot be extended automatically; please contact a manager.",
        },
      }}
      onClose={() => {}}
      onExtended={() => {}}
    />
  );

  await screen.findByText("No previous extensions recorded.");
  expect(screen.getByRole("alert").textContent).toContain("Multi-room modular or dynamic-rule stays");
  const save = screen.getByRole("button", { name: /Add 1 Night/ }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
});
