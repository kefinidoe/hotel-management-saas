// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import FolioModal from "@/components/frontdesk/FolioModal";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";

vi.mock("@/components/frontdesk/ClosedFolioCorrection", () => ({ default: () => null }));

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("FolioModal in-flight payment presentation", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows a calm processing status while a new payment is in flight and switches to the red recovery alert only if it fails", async () => {
    const folio = {
      id: "folio-ui-1",
      guestName: "Amina Ochieng",
      isClosed: false,
      items: [{ id: "item-1", description: "Room charge", quantity: 1, unitPrice: 4000, total: 4000 }],
      payments: [],
      required: 4000,
      paid: 0,
      balance: 4000,
    };

    let rejectPayment!: (err: unknown) => void;
    const inFlightPayment = new Promise<Response>((_, reject) => {
      rejectPayment = reject;
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(folio))
      .mockResolvedValueOnce(jsonResponse([{ id: "method-cash", name: "Cash" }]))
      .mockReturnValueOnce(inFlightPayment);
    vi.stubGlobal("fetch", fetchMock);

    render(
      <DurableMutationProvider hotelId="hotel-a" actorId="cashier-1">
        <FolioModal
          activeTenantId="hotel-a"
          activeUserId="cashier-1"
          folioId="folio-ui-1"
          reservationId="res-1"
          canCheckout={false}
          canOverrideBalance={false}
          onClose={vi.fn()}
          onDone={vi.fn()}
        />
      </DurableMutationProvider>
    );

    const amountInput = await screen.findByPlaceholderText(/Amount \(/);
    fireEvent.change(amountInput, { target: { value: "4000" } });
    fireEvent.click(screen.getByRole("button", { name: "Record Payment" }));

    // Calm processing state during normal in-flight submission
    expect(await screen.findByText("Processing payment…")).toBeTruthy();
    expect(screen.getByText("Amina Ochieng")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/outcome is not yet confirmed/i)).toBeNull();
    expect((screen.getByRole("button", { name: "Close folio" }) as HTMLButtonElement).disabled).toBe(true);
    // Recovery attempt is still durably saved before POST settles
    expect(window.sessionStorage.getItem("hotel-flow:pending-folio-payment:v1:folio-ui-1")).not.toBeNull();

    // Once the request actually fails, switch to the red recovery alert with Retry button
    rejectPayment(new TypeError("Failed to fetch"));
    expect((await screen.findByRole("alert")).textContent).toContain("outcome is not yet confirmed");
    const retryBtn = screen.getByRole("button", { name: "Retry same payment" });
    expect(retryBtn.className).toContain("btn-secondary");
    expect(screen.getByText("Amina Ochieng")).toBeTruthy();
  });
});
