// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import GuestsClient from "@/components/guests/GuestsClient";

vi.mock("@/components/recovery/DurableMutationProvider", () => ({
  useDurableMutation: () => ({ submit: vi.fn(), blocked: false }),
}));

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("GuestsClient profile editing and notes", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("opens guest profile edit form, saves changes via PUT, and updates displayed profile and notes", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          id: "g1",
          fullName: "Amina Njeri",
          phone: "+254700000001",
          email: "amina@hotel.test",
          idNumber: null,
          nationality: "Kenyan",
          vehicleRegistration: null,
          notes: "Early arrival",
          isArchived: false,
          reservations: [],
          folios: [],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          id: "g1",
          fullName: "Amina Wanjiku",
          phone: "+254711223344",
          email: "amina@hotel.test",
          idNumber: "ID-1020",
          nationality: "Kenyan",
          vehicleRegistration: "KDB 200Z",
          notes: "Extra pillows",
          isArchived: false,
        })
      );

    vi.stubGlobal("fetch", fetchMock);

    render(
      <GuestsClient
        activeTenantId="hotel-a"
        activeUserId="user-a"
        initialGuests={[
          {
            id: "g1",
            fullName: "Amina Njeri",
            phone: "+254700000001",
            email: "amina@hotel.test",
            isArchived: false,
            currentRoom: "101",
            lastStatus: "CHECKED_IN",
            checkInDate: "2026-12-10T12:00:00.000Z",
            checkOutDate: "2026-12-12T10:00:00.000Z",
          },
        ]}
      />
    );

    expect(screen.getByRole("button", { name: /Export CSV/i })).toBeTruthy();

    fireEvent.click(screen.getByText("Amina Njeri"));
    expect(await screen.findByText("Notes: Early arrival")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Edit profile/i }));

    fireEvent.change(screen.getByLabelText("Full Name"), {
      target: { value: "Amina Wanjiku" },
    });
    fireEvent.change(screen.getByLabelText("Phone"), {
      target: { value: "+254711223344" },
    });
    fireEvent.change(screen.getByLabelText("Vehicle Registration"), {
      target: { value: "KDB 200Z" },
    });
    fireEvent.change(screen.getByLabelText("Notes & Preferences"), {
      target: { value: "Extra pillows" },
    });

    fireEvent.submit(screen.getByRole("button", { name: "Save changes" }).closest("form")!);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][0]).toBe("/api/guests/g1");
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "PUT" });

    expect(await screen.findByText("Notes: Extra pillows")).toBeTruthy();
    expect(screen.getByText("Vehicle Reg: KDB 200Z")).toBeTruthy();
    expect(screen.getAllByText("Amina Wanjiku").length).toBeGreaterThanOrEqual(2);
  });
});
