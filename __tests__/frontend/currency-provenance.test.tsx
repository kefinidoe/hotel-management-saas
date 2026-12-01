// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import RoomsClient from "@/components/rooms/RoomsClient";
import CheckInModal from "@/components/frontdesk/CheckInModal";
import FolioModal from "@/components/frontdesk/FolioModal";
import RestaurantClient from "@/components/restaurant/RestaurantClient";
import ExpensesClient from "@/components/expenses/ExpensesClient";
import AddItemModal from "@/components/inventory/AddItemModal";
import AuditTrailClient from "@/components/audit/AuditTrailClient";

const submit = vi.hoisted(() => vi.fn());
vi.mock("@/components/recovery/DurableMutationProvider", () => ({ useDurableMutation: () => ({ submit, blocked: false }) }));
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
beforeEach(() => { submit.mockReset(); vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json([]))); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("uses the authenticated hotel setting for room rates and explains provenance", () => {
  render(<RoomsClient currency="USD" initialRooms={[]} initialRoomTypes={[{ id:"type", name:"Suite", description:null, baseRate:100, capacity:2, mealPlan:null }]} canManage />);
  expect(screen.getByText(/rate records do not independently establish historical currency/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name:"Add Room" }));
  expect(screen.getByText(/Suite — USD 100/)).toBeTruthy();
});

it("shows unlabelled historical charges and identifies the page currency for check-in input", async () => {
  render(<CheckInModal currency="USD" reservation={{ id:"stay", code:"R", guestName:"Guest", roomId:"room", roomNumbers:"101", requiredAmount:100, pricingLines:[{ label:"Room", amount:100 }] }} rooms={[{ id:"room", number:"101", status:"AVAILABLE" }]} onClose={vi.fn()} onCheckedIn={vi.fn()} />);
  expect(screen.getByLabelText(/Amount paid now \(USD, hotel setting at page load\)/)).toBeTruthy();
  expect(screen.getByText(/unverified or mixed currency/)).toBeTruthy();
  expect(screen.getByLabelText("Price breakdown").textContent).not.toContain("KSh");
  await screen.findByRole("option", { name: "No payment methods available" });
});

it("explains folio currency uncertainty without claiming a denomination", async () => {
  vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string) => Promise.resolve(json(url === "/api/payment-methods" ? [] : { id:"folio", guestName:"Guest", isClosed:false, items:[], payments:[], required:100, paid:0, balance:100 }))));
  render(<FolioModal currency="USD" activeTenantId="hotel" activeUserId="actor" folioId="folio" reservationId="stay" canCheckout={false} canOverrideBalance={false} onClose={vi.fn()} onDone={vi.fn()} />);
  expect(screen.getByText(/Historical folio and payment currency is not reliably recorded/)).toBeTruthy();
  await screen.findAllByText("100.00");
  expect(document.body.textContent).not.toContain("KSh");
});

it("uses the page currency for the restaurant menu, not historic activity", () => {
  render(<RestaurantClient currency="USD" activeTenantId="hotel" activeUserId="actor" currentUserRole="CASHIER" menu={[{ id:"cat", name:"Food", items:[{ id:"soup", name:"Soup", price:100, availablePortions:null }] }]} initialFolios={[]} initialMethods={[]} initialActivity={[]} initialTodayTotal={50} />);
  expect(screen.getByText("USD 100")).toBeTruthy();
  expect(screen.getByText(/Historical sales and payments may combine currencies/)).toBeTruthy();
  expect(screen.getByText(/50 sold today/).textContent).not.toContain("USD");
  expect(document.body.textContent).not.toContain("KSh");
});

it("labels new expense and inventory costs using page currency without changing historical records", () => {
  const expense = render(<ExpensesClient currency="USD" initialExpenses={[]} currentMonth="2026-11" currentUserRole="MANAGER" />);
  fireEvent.click(screen.getByRole("button", { name:"Add Expense" }));
  expect(screen.getByText("Amount (USD, hotel setting at page load)")).toBeTruthy();
  expect(screen.getByText(/Historical expense currency is not reliably recorded/)).toBeTruthy();
  expense.unmount();
  render(<AddItemModal currency="USD" onClose={vi.fn()} onCreated={vi.fn()} />);
  expect(screen.getByPlaceholderText("USD (hotel setting at page load)")).toBeTruthy();
  expect(screen.getByPlaceholderText("USD (hotel setting at page load)").getAttribute("step")).toBe("0.0001");
});

it("does not infer a currency for audit metadata", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ actions:[], logs:[{ id:"a", action:"PAYMENT_RECORDED", entity:"Payment", entityId:"p", actorName:"Staff", actorEmail:null, metadata:{ amount:100 }, ipAddress:null, createdAt:"2026-11-03T00:00:00Z" }] })));
  render(<AuditTrailClient hotelName="Hotel" />);
  expect(await screen.findByText(/Amount 100 \(currency unverified\)/)).toBeTruthy();
  expect(document.body.textContent).not.toContain("KSh");
});

it("preserves a four-decimal unit cost and rejects negative inventory input before submission", async () => {
  const onCreated = vi.fn();
  submit.mockResolvedValue(json({ id:"item" }));
  render(<AddItemModal currency="USD" onClose={vi.fn()} onCreated={onCreated} />);
  fireEvent.change(screen.getByPlaceholderText("e.g. Maize Flour"), { target:{ value:"Flour" } });
  fireEvent.change(screen.getByPlaceholderText("e.g. Dry Goods"), { target:{ value:"Food" } });
  const cost = screen.getByPlaceholderText("USD (hotel setting at page load)");
  fireEvent.change(cost, { target:{ value:"-1" } });
  fireEvent.submit(cost.closest("form")!);
  expect(submit).not.toHaveBeenCalled();
  expect(screen.getByText(/valid non-negative stock/)).toBeTruthy();
  fireEvent.change(cost, { target:{ value:"0.0001" } });
  fireEvent.submit(cost.closest("form")!);
  await screen.findByText("Add Inventory Item");
  expect(submit).toHaveBeenCalledWith("OPENING_BALANCE", "/api/inventory", "POST", expect.objectContaining({ costPerUnit:0.0001, currentStock:0, reorderLevel:0 }));
});
