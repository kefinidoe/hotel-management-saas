// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AuditTrailClient from "@/components/audit/AuditTrailClient";
import ChangePasswordModal from "@/components/ChangePasswordModal";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("AuditTrailClient & ChangePasswordModal", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders search, date filters, IP column, CSV export, and pagination", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          actions: ["PASSWORD_CHANGED", "PAYMENT_RECORDED"],
          hasMore: true,
          nextCursor: "a1",
          logs: [
            {
              id: "a1",
              action: "PASSWORD_CHANGED",
              entity: "User",
              entityId: "user-12345678",
              actorName: "Grace Owner",
              actorEmail: "grace@hotel.test",
              metadata: { method: "SELF_SERVICE" },
              ipAddress: "198.51.100.12",
              createdAt: "2026-12-11T09:00:00.000Z",
            },
          ],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          actions: ["PASSWORD_CHANGED", "PAYMENT_RECORDED"],
          hasMore: false,
          nextCursor: null,
          logs: [
            {
              id: "a2",
              action: "PAYMENT_RECORDED",
              entity: "Payment",
              entityId: "pay-87654321",
              actorName: "Cashier One",
              actorEmail: null,
              metadata: { amount: 1500 },
              ipAddress: null,
              createdAt: "2026-12-10T09:00:00.000Z",
            },
          ],
        })
      );

    vi.stubGlobal("fetch", fetchMock);

    render(<AuditTrailClient hotelName="Grand View Hotel" />);

    expect(await screen.findByText("198.51.100.12")).toBeTruthy();
    expect(screen.getAllByText("Password changed").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Export CSV/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Load older entries/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][0]).toContain("cursor=a1");
    expect(await screen.findByText("Cashier One")).toBeTruthy();
  });

  it("shows accurate active-session revocation message after changing password", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(jsonResponse({ ok: true }))
    );

    render(<ChangePasswordModal onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Current Password"), {
      target: { value: "CurrentPass123!" },
    });
    fireEvent.change(screen.getByLabelText("New Password"), {
      target: { value: "NewStrongPass456!" },
    });
    fireEvent.change(screen.getByLabelText("Confirm New Password"), {
      target: { value: "NewStrongPass456!" },
    });

    fireEvent.submit(screen.getByRole("button", { name: "Change Password" }).closest("form")!);

    expect(
      await screen.findByText(/any other active browser sessions signed in with your old password are now automatically signed out/i)
    ).toBeTruthy();
  });
});
