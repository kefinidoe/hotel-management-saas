// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PDFDocument } from "pdf-lib";
import { buildFolioStatementPdf, buildPosReceiptPdf } from "@/lib/receipt-pdf";
import FolioModal from "@/components/frontdesk/FolioModal";
import RestaurantClient from "@/components/restaurant/RestaurantClient";

const submitMock = vi.hoisted(() => vi.fn());
vi.mock("@/components/recovery/DurableMutationProvider", () => ({
  useDurableMutation: () => ({ submit: submitMock, blocked: false }),
}));

const jsonResponse = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("Guest Folio PDF statements and Restaurant POS receipts", () => {
  let createObjectUrlSpy: ReturnType<typeof vi.fn>;
  let revokeObjectUrlSpy: ReturnType<typeof vi.fn>;
  let anchorClickSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    submitMock.mockReset();

    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: {
        request: async (
          _name: string,
          _options: unknown,
          callback: (lock: object) => Promise<unknown>
        ) => callback({}),
      },
    });

    createObjectUrlSpy = vi.fn(() => "blob:mock-pdf-url");
    revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectUrlSpy,
    });
    anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("builds a valid multi-page Guest Folio PDF statement with Unicode punctuation sanitization", async () => {
    const items = Array.from({ length: 35 }, (_, idx) => ({
      id: `item-${idx}`,
      description: `Deluxe Suite — Night ${idx + 1} · Guest’s Stay`,
      type: "ROOM_CHARGE",
      createdAt: "2026-12-01T10:00:00Z",
      quantity: 1,
      unitPrice: 2500,
      total: 2500,
    }));

    const bytes = await buildFolioStatementPdf({
      hotelName: "Savannah Grand — Nakuru",
      folioId: "folio_multi_01",
      guestName: "Amina O’Connor",
      isClosed: false,
      reservationCode: "RES-2026-0091",
      roomNumbers: "204, 205",
      items,
      payments: [
        {
          id: "pay-1",
          amount: 15000,
          status: "COMPLETED",
          method: "M-Pesa",
          reference: "QWERTY123",
          createdAt: "2026-12-02T09:15:00Z",
        },
      ],
      required: 87500,
      paid: 15000,
      balance: 72500,
    });

    const header = new TextDecoder().decode(bytes.slice(0, 5));
    expect(header).toBe("%PDF-");

    const parsed = await PDFDocument.load(bytes);
    expect(parsed.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(parsed.getTitle()).toBe("Savannah Grand - Nakuru Guest Folio Statement");
  });

  it("builds valid POS Receipt PDFs for live orders and historical activity rows", async () => {
    const liveBytes = await buildPosReceiptPdf({
      hotelName: "Axis Hotel",
      receiptRef: "pay_live_001",
      mode: "PAY_NOW",
      guestName: "Walk-in Guest",
      tableNumber: "T-4",
      method: "Card",
      reference: "VISA-9981",
      currencyLabel: "USD",
      items: [
        { name: "Grilled Tilapia", quantity: 2, unitPrice: 18, total: 36 },
        { name: "Fresh Mango Juice", quantity: 2, unitPrice: 5, total: 10 },
      ],
      total: 46,
      createdAt: "2026-12-03T12:30:00Z",
    });

    const liveHeader = new TextDecoder().decode(liveBytes.slice(0, 5));
    expect(liveHeader).toBe("%PDF-");
    const parsedLive = await PDFDocument.load(liveBytes);
    expect(parsedLive.getPageCount()).toBe(1);

    const historicalBytes = await buildPosReceiptPdf({
      hotelName: "Axis Hotel",
      receiptRef: "hist_item_1",
      mode: "CHARGE_TO_ROOM",
      guestName: "Daniel Kimani",
      roomNumber: "102",
      items: [{ name: "Club Sandwich × 1", quantity: 1, unitPrice: 950, total: 950 }],
      total: 950,
      createdAt: "2026-12-01T19:00:00Z",
      isHistoricalActivity: true,
    });
    expect(new TextDecoder().decode(historicalBytes.slice(0, 5))).toBe("%PDF-");
  });

  it("renders Download PDF alongside Print Statement in FolioModal and triggers download", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          jsonResponse(
            url === "/api/payment-methods"
              ? []
              : {
                  id: "folio_1",
                  guestName: "Lydia Njeri",
                  isClosed: false,
                  items: [
                    {
                      id: "item_1",
                      description: "Room Night 1",
                      type: "ROOM_CHARGE",
                      quantity: 1,
                      unitPrice: 4500,
                      total: 4500,
                      createdAt: "2026-12-01T10:00:00Z",
                    },
                  ],
                  payments: [],
                  required: 4500,
                  paid: 0,
                  balance: 4500,
                }
          )
        )
      )
    );

    render(
      <FolioModal
        currency="USD"
        hotelName="Axis Hotel"
        reservationCode="RES-2026-0112"
        roomNumbers="305"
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

    const downloadBtn = await screen.findByRole("button", { name: /Download PDF/i });
    const printBtn = screen.getByRole("button", { name: /Print Statement/i });

    fireEvent.click(downloadBtn);
    await waitFor(() => expect(createObjectUrlSpy).toHaveBeenCalledTimes(1));
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(printBtn);
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it("surfaces receipt download/print actions after POS checkout and for recent activity", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === "/api/restaurant/charge-to-room") {
          const idempotencyKey =
            (init?.headers as Record<string, string>)?.["X-Idempotency-Key"] ?? "key-1";
          return jsonResponse({
            ok: true,
            operation: "CHARGE_TO_ROOM",
            idempotencyKey,
            requestFingerprint: "b".repeat(64),
            orderId: "order_901",
            folioId: "folio_1",
            guestName: "Grace Wanjiku",
            total: 25,
          });
        }
        if (url === "/api/restaurant/activity") {
          return jsonResponse({
            items: [
              {
                id: "act_1",
                description: "Latte × 1",
                total: 25,
                guestName: "Grace Wanjiku",
                roomNumber: "104",
                settled: false,
                createdAt: "2026-12-03T10:00:00Z",
              },
            ],
            todayTotal: 25,
          });
        }
        if (url === "/api/restaurant/open-folios") {
          return new Response(JSON.stringify([{ id: "folio_1", label: "Room 104 · Grace Wanjiku" }]), {
            status: 200,
            headers: { "content-type": "application/json", "X-Active-Hotel-Id": "hotel_1" },
          });
        }
        return jsonResponse([], 200);
      })
    );

    render(
      <RestaurantClient
        currency="USD"
        hotelName="Axis Hotel"
        activeTenantId="hotel_1"
        activeUserId="actor_1"
        currentUserRole="CASHIER"
        menu={[
          {
            id: "cat_1",
            name: "Drinks",
            items: [{ id: "item_1", name: "Latte", price: 25, availablePortions: null }],
          },
        ]}
        initialFolios={[{ id: "folio_1", label: "Room 104 · Grace Wanjiku" }]}
        initialMethods={[{ id: "m_cash", name: "Cash" }]}
        initialActivity={[
          {
            id: "act_prev",
            description: "Espresso × 1",
            total: 12,
            guestName: "John Doe",
            roomNumber: "101",
            settled: true,
            createdAt: "2026-12-03T08:00:00Z",
          },
        ]}
        initialTodayTotal={12}
      />
    );

    const rowReceiptBtn = screen.getByRole("button", { name: "Receipt for Espresso × 1" });
    fireEvent.click(rowReceiptBtn);
    await waitFor(() => expect(createObjectUrlSpy).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByText("Latte"));
    fireEvent.click(screen.getByRole("button", { name: /Post to Room/i }));

    expect(await screen.findByText(/Last Receipt Ready/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Download Receipt/i }));
    await waitFor(() => expect(createObjectUrlSpy).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole("button", { name: /Print Receipt/i }));
    expect(await screen.findByRole("dialog")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Print$/ }));
    expect(printSpy).toHaveBeenCalledTimes(1);
  });
});
