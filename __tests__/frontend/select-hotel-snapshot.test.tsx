// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import SelectHotelPage from "@/app/select-hotel/page";
const mocks = vi.hoisted(() => ({ router: { push: vi.fn(), refresh: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));
const invitation = { id: "inv-a", hotelId: "hotel-a", hotelName: "Alpha", hotelSlug: "alpha", role: "WAITER", invitedAt: "2026-11-03T10:00:00Z", invitationVersion: "event-1" };
const membership = { id: "inv-a", hotelId: "hotel-a", hotelName: "Alpha", hotelSlug: "alpha", role: "WAITER", status: "ACTIVE" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { localStorage.clear(); Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_n: string, _o: unknown, fn: (lock: object) => Promise<unknown>) => fn({}) } }); fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe("workspace invitation snapshot", () => {
  it.each(["server failure", "invalid payload"])("withholds empty-state claims on %s and retries", async (kind) => {
    fetchMock.mockResolvedValueOnce(kind === "server failure" ? json({ error: "failed" }, 500) : json({})).mockResolvedValueOnce(json({ actorId: "user-a", memberships: [], pendingInvitations: [invitation] }));
    render(<SelectHotelPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Could not load");
    expect(screen.queryByText("No Active Workspaces Found")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry workspace list" }));
    expect(await screen.findByText("Pending invitations")).toBeTruthy();
  });
  it("refreshes both lists after a verified acceptance", async () => {
    fetchMock.mockResolvedValueOnce(json({ actorId: "user-a", memberships: [], pendingInvitations: [invitation] }))
      .mockResolvedValueOnce(json({ ok: true, decision: "accepted", invitationId: "inv-a", membership: { id: "inv-a", hotelId: "hotel-a", status: "ACTIVE" } }))
      .mockResolvedValueOnce(json({ actorId: "user-a", memberships: [membership], pendingInvitations: [] }));
    render(<SelectHotelPage />); fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(await screen.findByRole("button", { name: "Enter" })).toBeTruthy();
    expect(fetchMock.mock.calls[1][1].headers["X-Expected-Invitation-Id"]).toBe("event-1");
    expect(screen.queryByText("Pending invitations")).toBeNull();
  });
  it("blocks further decisions during the request and withholds stale lists on uncertainty", async () => {
    let resolve!: (value: Response) => void;
    fetchMock.mockResolvedValueOnce(json({ actorId: "user-a", memberships: [], pendingInvitations: [invitation] }))
      .mockReturnValueOnce(new Promise<Response>(r => { resolve = r; }));
    render(<SelectHotelPage />); fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect((screen.getByRole("button", { name: "Decline" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => resolve(json({ error: "failure" }, 500)));
    expect(await screen.findByText(/saved attempt is preserved/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.getByRole("button", { name: "Retry workspace list" })).toBeTruthy();
  });
});

it("recovers the exact invitation decision after a lost response and a page remount", async () => {
  const initial = { actorId: "user-a", memberships: [], pendingInvitations: [invitation] };
  fetchMock.mockResolvedValueOnce(json(initial)).mockRejectedValueOnce(new Error("lost response"))
    .mockResolvedValueOnce(json({ actorId: "user-a", memberships: [membership], pendingInvitations: [] }))
    .mockResolvedValueOnce(json({ ok: true, decision: "accepted", invitationId: "wrong", membership: { id: "wrong", hotelId: "hotel-a", status: "ACTIVE" } }))
    .mockResolvedValueOnce(json({ ok: true, decision: "accepted", invitationId: "inv-a", membership: { id: "inv-a", hotelId: "hotel-a", status: "ACTIVE" } }))
    .mockResolvedValueOnce(json({ actorId: "user-a", memberships: [membership], pendingInvitations: [] }));
  const first = render(<SelectHotelPage />); fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  const saved = localStorage.getItem("hms:invitation-decision:v1:user-a"); expect(saved).not.toBeNull();
  first.unmount(); render(<SelectHotelPage />); expect(await screen.findByText(/Unresolved invitation decision/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Retry saved decision" })); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
  expect(localStorage.getItem("hms:invitation-decision:v1:user-a")).toBe(saved);
  fireEvent.click(screen.getByRole("button", { name: "Retry saved decision" })); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(6));
  expect(localStorage.getItem("hms:invitation-decision:v1:user-a")).toBeNull();
  expect(fetchMock.mock.calls[1][1]).toEqual(fetchMock.mock.calls[4][1]);
  expect(await screen.findByRole("button", { name: "Enter" })).toBeTruthy();
});

it("does not send a decision when cross-tab coordination is unavailable", async () => {
  Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
  fetchMock.mockResolvedValueOnce(json({ actorId: "user-a", memberships: [], pendingInvitations: [invitation] }));
  render(<SelectHotelPage />); fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
  expect(await screen.findByText(/cannot coordinate invitation recovery/)).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledTimes(1); expect(localStorage.length).toBe(0);
});


it("binds workspace selection to the reviewed account and rejects a malformed success", async () => {
  fetchMock.mockResolvedValueOnce(json({ actorId: "user-a", memberships: [membership], pendingInvitations: [] }))
    .mockResolvedValueOnce(json({ ok: true, activeHotel: { id: "wrong-hotel" } }));
  render(<SelectHotelPage />); fireEvent.click(await screen.findByRole("button", { name: "Enter" }));
  expect(await screen.findByText(/selection could not be confirmed/i)).toBeTruthy();
  expect(fetchMock.mock.calls[1][1].headers["X-Expected-Actor-Id"]).toBe("user-a");
  expect(mocks.router.push).not.toHaveBeenCalledWith("/dashboard");
});

it("offers platform access independently of hotel membership only to verified platform roles", async () => {
  fetchMock.mockResolvedValueOnce(json({ actorId: "user-a", platformRole: "PLATFORM_SUPPORT", memberships: [], pendingInvitations: [] }));
  render(<SelectHotelPage />);
  const link = await screen.findByRole("link", { name: /Platform Administration/ });
  expect(link.getAttribute("href")).toBe("/platform");
  expect(screen.getByText("No Active Workspaces Found")).toBeTruthy();
});

it("does not show platform access to a standard hotel user", async () => {
  fetchMock.mockResolvedValueOnce(json({ actorId: "user-a", platformRole: null, memberships: [membership], pendingInvitations: [] }));
  render(<SelectHotelPage />); await screen.findByRole("button", { name: "Enter" });
  expect(screen.queryByRole("link", { name: /Platform Administration/ })).toBeNull();
});
