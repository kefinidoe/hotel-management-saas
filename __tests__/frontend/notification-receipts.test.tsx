// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import NotificationBell from "@/components/NotificationBell";
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const items = [
  { id: "broadcast", type: "SYSTEM", title: "Hotel notice", message: "For all", isRead: false, isBroadcast: true, createdAt: "2026-11-01T00:00:00Z" },
  { id: "personal", type: "SYSTEM", title: "My notice", message: "For me", isRead: false, isBroadcast: false, createdAt: "2026-11-01T00:00:00Z" },
];
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("notification bell receipt integration", () => {
  it("explains unavailable broadcast receipts but permits personal reads", async () => {
    fetchMock.mockImplementation(async (_url, init) => init?.method === "PATCH" ? response({ updated: 1 }) : response({ unread: 2, broadcastReadState: "unavailable", notifications: items }));
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole("button", { name: /Notifications, 2 unread/ }));
    expect(await screen.findByText(/Individual broadcast read state is unavailable/)).toBeTruthy();
    const broadcast = screen.getByText("Hotel notice").closest("div.border-b") as HTMLElement;
    const personal = screen.getByText("My notice").closest("div.border-b") as HTMLElement;
    expect((within(broadcast).getByRole("button", { name: "Mark read" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Mark all read" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(personal).getByRole("button", { name: "Mark read" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true));
    expect(JSON.parse(fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH")![1].body)).toEqual({ id: "personal" });
  });
  it("reloads authoritative counts after a successful broadcast read", async () => {
    let marked = false;
    fetchMock.mockImplementation(async (_url, init) => {
      if (init?.method === "PATCH") { marked = true; return response({ updated: 1 }); }
      return response({ unread: marked ? 1 : 2, broadcastReadState: "available", notifications: items.map((item) => item.id === "broadcast" ? { ...item, isRead: marked } : item) });
    });
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole("button", { name: /Notifications, 2 unread/ }));
    const broadcast = (await screen.findByText("Hotel notice")).closest("div.border-b") as HTMLElement;
    fireEvent.click(within(broadcast).getByRole("button", { name: "Mark read" }));
    expect(await screen.findByRole("button", { name: /Notifications, 1 unread/ })).toBeTruthy();
    const refreshed = (await screen.findByText("Hotel notice")).closest("div.border-b") as HTMLElement;
    expect(within(refreshed).queryByRole("button", { name: "Mark read" })).toBeNull();
  });
  it("does not replace a newer read state with a stale earlier response", async () => {
    let resolveFirst!: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce(response({ unread: 0, broadcastReadState: "available", notifications: [] }));
    render(<NotificationBell />);
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    expect(await screen.findByText("Nothing needs your attention.")).toBeTruthy();
    await act(async () => { resolveFirst(response({ unread: 2, broadcastReadState: "available", notifications: items })); });
    expect(screen.getByRole("button", { name: "Notifications" })).toBeTruthy();
    expect(screen.getByText("Nothing needs your attention.")).toBeTruthy();
  });
  it("shows an error instead of pretending a failed mark-read succeeded", async () => {
    fetchMock.mockImplementation(async (_url, init) => init?.method === "PATCH" ? Promise.reject(new TypeError("offline")) : response({ unread: 2, broadcastReadState: "available", notifications: items }));
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole("button", { name: /Notifications, 2 unread/ }));
    const broadcast = (await screen.findByText("Hotel notice")).closest("div.border-b") as HTMLElement;
    fireEvent.click(within(broadcast).getByRole("button", { name: "Mark read" }));
    expect(await screen.findByText(/Could not confirm notification read state/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Notifications, 2 unread/ })).toBeTruthy();
  });
  it("portals the notification panel to document.body with a close button on phone screens", async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(max-width: 639px)",
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    try {
      fetchMock.mockImplementation(async () => response({ unread: 2, broadcastReadState: "available", notifications: items }));
      const { container } = render(<NotificationBell />);
      fireEvent.click(await screen.findByRole("button", { name: /Notifications, 2 unread/ }));
      const dialog = await screen.findByRole("dialog", { name: "Notifications" });
      expect(container.contains(dialog)).toBe(false);
      expect(document.body.contains(dialog)).toBe(true);
      expect(await within(dialog).findByText("Hotel notice")).toBeTruthy();
      fireEvent.click(within(dialog).getByRole("button", { name: "Close notifications" }));
      expect(screen.queryByRole("dialog", { name: "Notifications" })).toBeNull();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});
