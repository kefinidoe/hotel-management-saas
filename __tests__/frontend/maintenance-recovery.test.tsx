// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import MaintenanceClient from "@/components/maintenance/MaintenanceClient";
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const ticket = { id: "ticket-a", title: "Leaking tap", description: null, priority: "normal", status: "OPEN", cost: null, roomId: "room-a", roomNumber: "101", assigneeId: null, assigneeName: null, updatedAt: "2026-11-01T00:00:00.000Z" };
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { sessionStorage.clear(); fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); refresh.mockClear(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("maintenance client result handling", () => {
  it("preserves an unavailable assignee on unrelated updates and exact recovery retry", async () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue("unavailable-assignee-key");
    fetchMock.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(json({ id: ticket.id }));
    const props = { activeTenantId: "hotel-a", activeUserId: "user-a", initialTickets: [{ ...ticket, assigneeId: null, assigneeUnavailable: true }], rooms: [], staff: [] };
    const view = render(<MaintenanceClient {...props} />);
    fireEvent.click(screen.getByText("Leaking tap"));
    expect(screen.getByText("Unavailable assignee — keep unchanged")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect((await screen.findByRole("alert")).textContent).toContain("may have been saved");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty("assigneeId");
    const body = fetchMock.mock.calls[0][1].body;
    view.unmount(); render(<MaintenanceClient {...props} />); fireEvent.click(screen.getByText("Leaking tap"));
    expect(await screen.findByText(/assignee: unchanged/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry same update" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][1].body).toBe(body);
  });
  it("does not label a malformed room link as a general ticket or permit editing", () => {
    render(<MaintenanceClient activeTenantId="hotel-a" activeUserId="user-a" initialTickets={[{ ...ticket, roomId: null, roomNumber: null, roomLinkInvalid: true }]} rooms={[]} staff={[]} />);
    expect(screen.getByText("Room link unavailable")).toBeTruthy();
    expect(screen.getByText(/Room link cannot be verified/)).toBeTruthy();
    const card = screen.getByText("Leaking tap").closest("button") as HTMLButtonElement;
    expect(card.disabled).toBe(true);
    fireEvent.click(card);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("recovers an uncertain creation after reopening with the exact key and payload", async () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue("maintenance-recovery-key");
    fetchMock.mockRejectedValueOnce(new TypeError("network down")).mockResolvedValueOnce(json({ id: "ticket-a" }, 200));
    const props = { activeTenantId: "hotel-a", activeUserId: "user-a", initialTickets: [], rooms: [{ id: "room-a", number: "101" }], staff: [] };
    const view = render(<MaintenanceClient {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "New Ticket" }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Shower leaking"), { target: { value: "Leaking tap" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Ticket" }));
    expect((await screen.findByRole("alert")).textContent).toContain("outcome is uncertain");
    const request = fetchMock.mock.calls[0][1];
    view.unmount(); render(<MaintenanceClient {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "New Ticket" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry same ticket" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][1].body).toBe(request.body);
    expect(fetchMock.mock.calls[1][1].headers).toEqual(request.headers);
    await waitFor(() => expect(sessionStorage.getItem("hotel-flow:maintenance-create:v1")).toBeNull());
  });
  it("does not submit when the creation recovery record cannot be verified", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {});
    render(<MaintenanceClient activeTenantId="hotel-a" activeUserId="user-a" initialTickets={[]} rooms={[]} staff={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "New Ticket" }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Shower leaking"), { target: { value: "Leaking tap" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Ticket" }));
    expect((await screen.findByRole("alert")).textContent).toContain("No ticket was submitted");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("retains the confirmed creation recovery when storage silently fails to clear", async () => {
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(json({ id: "ticket-a" }, 201));
    render(<MaintenanceClient activeTenantId="hotel-a" activeUserId="user-a" initialTickets={[]} rooms={[]} staff={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "New Ticket" }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Shower leaking"), { target: { value: "Leaking tap" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Ticket" }));
    expect((await screen.findByRole("alert")).textContent).toContain("could not be cleared");
    expect(sessionStorage.getItem("hotel-flow:maintenance-create:v1")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Retry same ticket" })).toBeTruthy();
  });
  it("blocks a saved request under another tenant or actor", async () => {
    sessionStorage.setItem("hotel-flow:maintenance-create:v1", JSON.stringify({ hotelId: "hotel-b", userId: "user-b", key: "saved-key", payload: { title: "Tap", description: "", roomId: null, priority: "normal", takeOutOfService: false } }));
    render(<MaintenanceClient activeTenantId="hotel-a" activeUserId="user-a" initialTickets={[]} rooms={[]} staff={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "New Ticket" }));
    expect((await screen.findByRole("alert")).textContent).toContain("another hotel or user");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("fails closed on an unreadable recovery record", async () => {
    sessionStorage.setItem("hotel-flow:maintenance-create:v1", "{broken");
    render(<MaintenanceClient activeTenantId="hotel-a" activeUserId="user-a" initialTickets={[]} rooms={[]} staff={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "New Ticket" }));
    expect((await screen.findByRole("alert")).textContent).toContain("recovery record is invalid or unavailable");
    expect((screen.getByRole("button", { name: "Create Ticket" }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("displays definite validation errors inside the dialog and allows correction", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Room unavailable." }, 400));
    render(<MaintenanceClient activeTenantId="hotel-a" activeUserId="user-a" initialTickets={[]} rooms={[]} staff={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "New Ticket" }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Shower leaking"), { target: { value: "Leaking tap" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Ticket" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Room unavailable.");
    expect((screen.getByRole("button", { name: "Create Ticket" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("refreshes after a valid create response", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: "ticket-a" }, 201));
    render(<MaintenanceClient activeTenantId="hotel-a" activeUserId="user-a" initialTickets={[]} rooms={[]} staff={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "New Ticket" }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Shower leaking"), { target: { value: "Leaking tap" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Ticket" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(screen.queryByRole("button", { name: "Create Ticket" })).toBeNull();
  });
  it("recovers an uncertain update after reopening with the same key, context, version and payload", async () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue("maintenance-update-key");
    fetchMock.mockResolvedValueOnce(new Response("service unavailable", { status: 503 })).mockResolvedValueOnce(json({ id: ticket.id }));
    const props = { activeTenantId: "hotel-a", activeUserId: "user-a", initialTickets: [ticket], rooms: [], staff: [] };
    const view = render(<MaintenanceClient {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /Leaking tap/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect((await screen.findByRole("alert")).textContent).toContain("may have been saved");
    const request = fetchMock.mock.calls[0][1];
    view.unmount(); render(<MaintenanceClient {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /Leaking tap/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry same update" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][1]).toEqual(request);
    await waitFor(() => expect(sessionStorage.getItem("hotel-flow:maintenance-update:v1")).toBeNull());
  });
  it("retains a confirmed update if its saved recovery cannot be cleared", async () => {
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(json({ id: ticket.id }));
    render(<MaintenanceClient activeTenantId="hotel-a" activeUserId="user-a" initialTickets={[ticket]} rooms={[]} staff={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Leaking tap/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect((await screen.findByRole("alert")).textContent).toContain("could not be cleared");
    expect(sessionStorage.getItem("hotel-flow:maintenance-update:v1")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Retry same update" })).toBeTruthy();
  });
  it("retains a conflicted update for verification and never silently sends a new key", async () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue("maintenance-update-key");
    fetchMock.mockResolvedValueOnce(json({ error: "Ticket changed." }, 409));
    render(<MaintenanceClient activeTenantId="hotel-a" activeUserId="user-a" initialTickets={[ticket]} rooms={[]} staff={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Leaking tap/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect((await screen.findByRole("alert")).textContent).toContain("ask a manager");
    expect(sessionStorage.getItem("hotel-flow:maintenance-update:v1")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Retry same update" })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("fails closed on invalid saved update data", async () => {
    sessionStorage.setItem("hotel-flow:maintenance-update:v1", "broken");
    render(<MaintenanceClient activeTenantId="hotel-a" activeUserId="user-a" initialTickets={[ticket]} rooms={[]} staff={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Leaking tap/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("invalid or unavailable");
    expect((screen.getByRole("button", { name: "Save Changes" }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("does not send a saved update under another user or for another ticket", async () => {
    sessionStorage.setItem("hotel-flow:maintenance-update:v1", JSON.stringify({ hotelId: "hotel-a", userId: "user-b", ticketId: "ticket-a", key: "update-key", updatedAt: ticket.updatedAt, payload: { status: "OPEN", assigneeId: null, cost: null, description: "" } }));
    render(<MaintenanceClient activeTenantId="hotel-a" activeUserId="user-a" initialTickets={[ticket]} rooms={[]} staff={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Leaking tap/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("another ticket, hotel or user");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
