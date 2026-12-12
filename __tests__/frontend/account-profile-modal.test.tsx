// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Topbar from "@/components/Topbar";

const jsonResponse = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });

const sampleProfile = {
  id: "user-1",
  name: "Ada Lovelace",
  email: "ada@savannah.test",
  phone: "+254 700 111 222",
  platformRole: null,
  lastLoginAt: "2026-12-12T04:00:00.000Z",
  createdAt: "2026-10-01T08:00:00.000Z",
  memberships: [
    {
      id: "mem-1",
      role: "HOTEL_OWNER",
      department: "Executive",
      status: "ACTIVE",
      hotel: {
        id: "hotel-a",
        name: "Savannah Grand",
        slug: "savannah-grand",
        currency: "KES",
      },
    },
  ],
};

describe("My Account self-service profile modal", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("opens from Topbar, loads account details, and saves updated name and phone", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url === "/api/profile" && (!init?.method || init.method === "GET")) {
        return Promise.resolve(jsonResponse(sampleProfile));
      }
      if (url === "/api/profile" && init?.method === "PATCH") {
        return Promise.resolve(
          jsonResponse({
            ...sampleProfile,
            name: "Ada King",
            phone: "+254 711 999 000",
          })
        );
      }
      return Promise.resolve(jsonResponse([]));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <Topbar
        userName="Savannah Grand"
        hotelId="hotel-a"
        actorId="user-1"
        userRole="HOTEL_OWNER"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "My account" }));

    const dialog = await screen.findByRole("dialog", { name: "My Account" });
    expect(dialog).toBeTruthy();

    const nameInput = (await screen.findByLabelText("Full Name")) as HTMLInputElement;
    const phoneInput = screen.getByLabelText("Phone Number") as HTMLInputElement;
    const emailInput = screen.getByLabelText("Email Address") as HTMLInputElement;

    expect(nameInput.value).toBe("Ada Lovelace");
    expect(phoneInput.value).toBe("+254 700 111 222");
    expect(emailInput.value).toBe("ada@savannah.test");
    expect(emailInput.disabled).toBe(true);
    expect(screen.getByText(/Savannah Grand · Current/)).toBeTruthy();

    fireEvent.change(nameInput, { target: { value: "Ada King" } });
    fireEvent.change(phoneInput, { target: { value: "+254 711 999 000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(await screen.findByText("Your profile details have been updated.")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/profile",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ name: "Ada King", phone: "+254 711 999 000" }),
      })
    );
  });

  it("retries load failures, validates short names client-side, and transitions to Change Password", async () => {
    let calls = 0;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === "/api/profile") {
        calls += 1;
        if (calls === 1) {
          return Promise.resolve(jsonResponse({ error: "Temporary outage" }, 503));
        }
        return Promise.resolve(jsonResponse(sampleProfile));
      }
      return Promise.resolve(jsonResponse([]));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <Topbar
        userName="Savannah Grand"
        hotelId="hotel-a"
        actorId="user-1"
        userRole="HOTEL_OWNER"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "My account" }));
    expect(await screen.findByRole("alert")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    const nameInput = (await screen.findByLabelText("Full Name")) as HTMLInputElement;
    expect(nameInput.value).toBe("Ada Lovelace");

    fireEvent.change(nameInput, { target: { value: "A" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "Full name must be at least 2 characters."
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Change Password" }));
    expect(await screen.findByRole("dialog", { name: "Change Password" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "My Account" })).toBeNull();
  });
});
