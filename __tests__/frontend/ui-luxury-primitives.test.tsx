// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import ChartCard from "@/components/ui/ChartCard";
import ModalDialog from "@/components/ui/ModalDialog";
import Topbar from "@/components/Topbar";
import FolioModal from "@/components/frontdesk/FolioModal";

const submitMock = vi.hoisted(() => vi.fn());

vi.mock("@/components/recovery/DurableMutationProvider", () => ({
  useDurableMutation: () => ({ submit: submitMock, blocked: false }),
}));

vi.mock("next-auth/react", () => ({
  signOut: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string; [k: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock("@/components/SearchBar", () => ({
  default: () => <div data-testid="mock-search" />,
}));

vi.mock("@/components/NotificationBell", () => ({
  default: () => <div data-testid="mock-bell" />,
}));

vi.mock("@/components/ChangePasswordModal", () => ({
  default: () => null,
}));

const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

describe("Luxury UI shared primitives & accessibility", () => {
  beforeEach(() => {
    submitMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("toggles ChartCard between chart view and accessible data table preserving negative values", () => {
    render(
      <ChartCard
        title="Net Margin by Category"
        note="Includes negative margins"
        table={{
          columns: ["Category", "Net"],
          rows: [
            ["Rooms", 12500],
            ["Restaurant", -450],
          ],
        }}
      >
        <div data-testid="chart-body">Chart SVG</div>
      </ChartCard>
    );

    expect(screen.getByTestId("chart-body")).toBeTruthy();
    const toggle = screen.getByRole("button", { name: /Data table/i });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);

    const viewChart = screen.getByRole("button", { name: /View chart/i });
    expect(viewChart.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.getByText("Rooms")).toBeTruthy();
    expect(screen.getByText("-450")).toBeTruthy();
  });

  it("closes ModalDialog on Escape only when not busy", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <ModalDialog title="Edit Tariff" onClose={onClose} busy={true}>
        <p>Form body</p>
      </ModalDialog>
    );

    const dialog = screen.getByRole("dialog", { name: "Edit Tariff" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();

    rerender(
      <ModalDialog title="Edit Tariff" onClose={onClose} busy={false}>
        <p>Form body</p>
      </ModalDialog>
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("opens and closes Topbar workspace guide popover cleanly", () => {
    render(
      <Topbar
        userName="Ada Lovelace"
        hotelId="hotel_1"
        actorId="user_1"
        userRole="MANAGER"
      />
    );

    const trigger = screen.getByRole("button", { name: "Workspace guide" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("dialog", { name: "Workspace guide" })).toBeTruthy();
    expect(screen.getByText("Active Property")).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Workspace guide" })).toBeNull();
  });

  it("renders single FolioModal print statement and invokes window.print()", async () => {
    const printSpy = vi.fn();
    vi.stubGlobal("print", printSpy);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          json(
            url === "/api/payment-methods"
              ? []
              : {
                  id: "folio_1",
                  guestName: "Jane Guest",
                  isClosed: false,
                  items: [
                    {
                      id: "item_1",
                      description: "Deluxe Suite Night 1",
                      type: "ROOM_CHARGE",
                      quantity: 1,
                      unitPrice: 240,
                      total: 240,
                      createdAt: "2026-12-01T10:00:00Z",
                    },
                  ],
                  payments: [],
                  required: 240,
                  paid: 0,
                  balance: 240,
                }
          )
        )
      )
    );

    render(
      <FolioModal
        currency="USD"
        activeTenantId="hotel_1"
        activeUserId="actor_1"
        folioId="folio_1"
        reservationId="res_1"
        canCheckout={false}
        canOverrideBalance={false}
        onClose={vi.fn()}
        onDone={vi.fn()}
      />
    );

    const printBtn = await screen.findByRole("button", { name: /Print Statement/i });
    expect(screen.getAllByText("Deluxe Suite Night 1")).toHaveLength(1);
    expect(screen.getByText(/Historical folio and payment currency is not reliably recorded/)).toBeTruthy();

    fireEvent.click(printBtn);
    expect(printSpy).toHaveBeenCalledTimes(1);
  });
});
