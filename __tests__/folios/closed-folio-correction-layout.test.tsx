// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ClosedFolioCorrection from "@/components/frontdesk/ClosedFolioCorrection";

describe("ClosedFolioCorrection layout and form controls", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders structured bordered form controls and full-width action button", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ isClosed: true, adjustments: [], hasMore: false }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      )
    );

    render(
      <ClosedFolioCorrection
        hotelId="hotel-a"
        actorId="manager-a"
        folioId="folio-a"
        sources={[{ id: "item-1", description: "Room 102 · 2 nights" }]}
        onVerified={async () => {}}
      />
    );

    await screen.findByText("No recorded corrections.");

    const chargeSelect = screen.getByLabelText("Original charge");
    const directionSelect = screen.getByLabelText("Correction direction");
    const amountInput = screen.getByLabelText("Amount");
    const reasonTextarea = screen.getByLabelText("Reason");
    const submitButton = screen.getByRole("button", { name: "Record correction" });

    for (const control of [chargeSelect, directionSelect, amountInput, reasonTextarea]) {
      expect(control.className).toContain("w-full");
      expect(control.className).toContain("border");
      expect(control.className).toContain("rounded-control");
    }

    expect(submitButton.className).toContain("btn-secondary");
    expect(submitButton.className).toContain("w-full");
  });
});
