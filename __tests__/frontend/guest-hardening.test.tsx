// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import GuestsClient from "@/components/guests/GuestsClient";

vi.mock("@/components/recovery/DurableMutationProvider", () => ({ useDurableMutation: () => ({ submit: (_operation: string, path: string, method: string, body: unknown) => fetch(path, { method, headers: { "Content-Type": "application/json", "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "actor-a" }, body: JSON.stringify(body) }) }) }));

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function guestRow(id: string, fullName: string, isArchived = false) {
  return {
    id,
    fullName,
    phone: null,
    email: `${id}@example.test`,
    isArchived,
    currentRoom: null,
    lastStatus: null,
    checkInDate: null,
    checkOutDate: null,
  };
}

function guestDetail(id: string, fullName: string, isArchived = false) {
  return {
    id,
    fullName,
    phone: null,
    email: `${id}@example.test`,
    idNumber: null,
    nationality: null,
    vehicleRegistration: null,
    notes: null,
    isArchived,
    reservations: [],
    folios: [],
  };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("GuestsClient stale request handling", () => {
  it("labels historical folio currency as unverified rather than assuming shillings", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ...guestDetail("guest-a", "Guest A"), folios: [{ id: "folio-a", isClosed: true, total: 100, paid: 40, balance: 60 }] }));
    render(<GuestsClient initialGuests={[guestRow("guest-a", "Guest A")]} />);
    fireEvent.click(screen.getByText("Guest A"));
    expect(await screen.findByText(/Historical currency is not reliably recorded/)).toBeTruthy();
    expect(screen.getByText("Balance due: 60")).toBeTruthy();
    expect(screen.queryByText(/KSh/)).toBeNull();
  });
  it.each(["PENDING", "CONFIRMED", "CHECKED_IN"])("explains and disables archive for a %s reservation", async (status) => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ...guestDetail("guest-a", "Guest A"), reservations: [{ id: "reservation", code: "R1", status, checkInDate: "2027-01-01", checkOutDate: "2027-01-02", rooms: [] }] }));
    render(<GuestsClient initialGuests={[guestRow("guest-a", "Guest A")]} />);
    fireEvent.click(screen.getByText("Guest A"));
    const button = await screen.findByRole("button", { name: "Archive guest" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Guests with pending, confirmed, or checked-in reservations cannot be archived.")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("withholds stale guest rows when a new search fails, then restores verified retry results", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(jsonResponse([guestRow("new", "New Guest")]));
    render(<GuestsClient initialGuests={[guestRow("seed", "Seed Guest")]} />);
    fireEvent.change(screen.getByPlaceholderText("Search guests..."), { target: { value: "new" } });
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Seed Guest")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("New Guest")).toBeTruthy();
  });
  it("keeps the newest search results when the older query resolves last", async () => {
    const olderRequest = deferred<Response>();
    const newerRequest = deferred<Response>();
    fetchMock.mockReturnValueOnce(olderRequest.promise).mockReturnValueOnce(newerRequest.promise);
    render(<GuestsClient initialGuests={[guestRow("seed", "Seed Guest")]} />);
    const input = screen.getByPlaceholderText("Search guests...");

    fireEvent.change(input, { target: { value: "old query" } });
    fireEvent.change(input, { target: { value: "new query" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      newerRequest.resolve(jsonResponse([guestRow("new", "New Query Guest")]));
      await newerRequest.promise;
    });
    expect(screen.getByText("New Query Guest")).not.toBeNull();
    expect(screen.queryByRole("status")).toBeNull();

    await act(async () => {
      olderRequest.resolve(jsonResponse([guestRow("old", "Old Query Guest")]));
      await olderRequest.promise;
    });
    expect(screen.getByText("New Query Guest")).not.toBeNull();
    expect(screen.queryByText("Old Query Guest")).toBeNull();
    expect(screen.getByDisplayValue("new query")).not.toBeNull();
  });

  it("does not show an error from an outdated search after the active query succeeds", async () => {
    const olderRequest = deferred<Response>();
    const newerRequest = deferred<Response>();
    fetchMock.mockReturnValueOnce(olderRequest.promise).mockReturnValueOnce(newerRequest.promise);
    render(<GuestsClient initialGuests={[]} />);
    const input = screen.getByPlaceholderText("Search guests...");

    fireEvent.change(input, { target: { value: "slow" } });
    fireEvent.change(input, { target: { value: "fast" } });
    await act(async () => {
      newerRequest.resolve(jsonResponse([guestRow("fast", "Fast Guest")]));
      await newerRequest.promise;
    });
    await act(async () => {
      olderRequest.reject(new TypeError("outdated network failure"));
      await olderRequest.promise.catch(() => undefined);
    });

    expect(screen.getByText("Fast Guest")).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each(["network", "server", "stale", "invalid"])("blocks updates across modal close after an uncertain %s result", async (kind) => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fetchMock.mockResolvedValueOnce(jsonResponse(guestDetail("guest-a", "Guest A")));
    if (kind === "network") fetchMock.mockRejectedValueOnce(new Error("offline"));
    else if (kind === "server") fetchMock.mockResolvedValueOnce(jsonResponse({ error: "failure" }, 500));
    else if (kind === "stale") fetchMock.mockResolvedValueOnce(jsonResponse({ error: "changed" }, 409));
    else fetchMock.mockResolvedValueOnce(jsonResponse({ id: "wrong", isArchived: true }));
    fetchMock.mockResolvedValueOnce(jsonResponse(guestDetail("guest-b", "Guest B")));
    render(<GuestsClient initialGuests={[guestRow("guest-a", "Guest A"), guestRow("guest-b", "Guest B")]} activeTenantId="hotel-a" activeUserId="actor-a" />);
    fireEvent.click(screen.getByText("Guest A"));
    fireEvent.click(await screen.findByRole("button", { name: "Archive guest" }));
    await waitFor(() => expect(screen.getByRole("link", { name: "Refresh guest page" })).toBeTruthy());
    expect(fetchMock.mock.calls[1][1].headers).toMatchObject({ "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "actor-a" });
    fireEvent.click(screen.getByRole("button", { name: "Close guest details" }));
    fireEvent.click(screen.getByText("Guest B"));
    expect((await screen.findByRole("button", { name: "Archive guest" }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("prevents overlapping archive operations even if the detail modal is closed", async () => {
    const pending = deferred<Response>(); vi.spyOn(window, "confirm").mockReturnValue(true);
    fetchMock.mockResolvedValueOnce(jsonResponse(guestDetail("guest-a", "Guest A"))).mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(jsonResponse(guestDetail("guest-b", "Guest B"))).mockResolvedValueOnce(jsonResponse([]));
    render(<GuestsClient initialGuests={[guestRow("guest-a", "Guest A"), guestRow("guest-b", "Guest B")]} />);
    fireEvent.click(screen.getByText("Guest A")); fireEvent.click(await screen.findByRole("button", { name: "Archive guest" }));
    fireEvent.click(screen.getByRole("button", { name: "Close guest details" })); fireEvent.click(screen.getByText("Guest B"));
    expect((await screen.findByRole("button", { name: "Archive guest" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { pending.resolve(jsonResponse({ id: "guest-a", isArchived: true })); await pending.promise; });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect((screen.getByRole("button", { name: "Archive guest" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("keeps guest B selected when guest A's detail response arrives late and archives B only", async () => {
    const guestARequest = deferred<Response>();
    const guestBRequest = deferred<Response>();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fetchMock
      .mockReturnValueOnce(guestARequest.promise)
      .mockReturnValueOnce(guestBRequest.promise)
      .mockResolvedValueOnce(jsonResponse({ id: "guest-b", isArchived: true }))
      .mockResolvedValueOnce(jsonResponse([]));

    render(<GuestsClient initialGuests={[guestRow("guest-a", "Guest A"), guestRow("guest-b", "Guest B")]} />);
    fireEvent.click(screen.getByText("Guest A"));
    fireEvent.click(screen.getByText("Guest B"));

    await act(async () => {
      guestBRequest.resolve(jsonResponse(guestDetail("guest-b", "Guest B")));
      await guestBRequest.promise;
    });
    expect(screen.getByRole("heading", { name: "Guest B" })).not.toBeNull();
    expect(screen.getByText(/guest-b@example\.test/)).not.toBeNull();

    await act(async () => {
      guestARequest.resolve(jsonResponse(guestDetail("guest-a", "Guest A")));
      await guestARequest.promise;
    });
    expect(screen.getByRole("heading", { name: "Guest B" })).not.toBeNull();
    expect(screen.queryByText(/guest-a@example\.test/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Archive guest" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(fetchMock.mock.calls[2][0]).toBe("/api/guests/guest-b");
    expect(fetchMock.mock.calls[2][1]).toMatchObject({
      method: "PATCH",
      body: JSON.stringify({ isArchived: true, expectedIsArchived: false }),
    });
    expect(fetchMock.mock.calls[3][0]).toBe("/api/guests?q=");
  });

  it("treats a missing guest as a return-to-list and refresh path, not an endless retry", async () => {
    const refreshed = guestRow("guest-new", "Freshly Loaded Guest");
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: "Guest not found." }, 404))
      .mockResolvedValueOnce(jsonResponse([refreshed]));
    render(<GuestsClient initialGuests={[guestRow("guest-missing", "Missing Guest")]} />);

    fireEvent.click(screen.getByText("Missing Guest"));
    expect((await screen.findByRole("alert")).textContent).toContain("Guest not found.");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Back to guest list" }));
    expect(await screen.findByText("Freshly Loaded Guest")).not.toBeNull();
    expect(screen.queryByRole("heading", { name: "Guest details" })).toBeNull();
    expect(fetchMock.mock.calls[1][0]).toBe("/api/guests?q=");
  });

  it.each([
    [401, "session has expired", "/login"],
    [403, "permission", null],
  ])("provides the appropriate recovery for guest detail status %i", async (status, message, link) => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: status === 401 ? "UNAUTHENTICATED" : "FORBIDDEN" }, status));
    render(<GuestsClient initialGuests={[guestRow("guest-a", "Guest A")]} />);

    fireEvent.click(screen.getByText("Guest A"));
    expect((await screen.findByRole("alert")).textContent).toContain(message);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    if (link) expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe(link);
    expect(screen.getByRole("button", { name: "Back to guest list" })).not.toBeNull();
  });

  it("offers retry after a network failure while loading guest details", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(jsonResponse(guestDetail("guest-a", "Guest A")));
    render(<GuestsClient initialGuests={[guestRow("guest-a", "Guest A")]} />);

    fireEvent.click(screen.getByText("Guest A"));
    expect((await screen.findByRole("alert")).textContent).toContain("Unable to reach the server");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText(/guest-a@example\.test/)).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
