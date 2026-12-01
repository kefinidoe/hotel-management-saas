// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import SearchBar from "@/components/SearchBar";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const result = (name: string) => ({ guests: [{ id: "g&1", fullName: name, phone: null, email: null }], reservations: [], rooms: [], incomplete: false });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { push.mockClear(); fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => vi.unstubAllGlobals());

describe("tenant-bound global search", () => {
  it("shows results and navigates with an encoded identifier", async () => {
    fetchMock.mockResolvedValueOnce(json(result("Alice"))); render(<SearchBar hotelId="hotel-a" actorId="user-a" />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Ali" } });
    fireEvent.click(await screen.findByText("Alice")); expect(push).toHaveBeenCalledWith("/dashboard/guests?highlight=g%261");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: "no-store", headers: { "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "user-a" } });
  });
  it("ignores an old response even if abort is ignored, and never shows the previous query's results", async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>(r => { resolve = r; })).mockResolvedValueOnce(json(result("New Guest")));
    render(<SearchBar hotelId="hotel-a" actorId="user-a" />);
    const input = screen.getByRole("textbox"); fireEvent.change(input, { target: { value: "old" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1)); fireEvent.change(input, { target: { value: "new" } });
    expect(await screen.findByText("New Guest")).toBeTruthy(); resolve(json(result("Old Guest")));
    await waitFor(() => expect(screen.queryByText("Old Guest")).toBeNull()); expect(screen.getByText("New Guest")).toBeTruthy();
  });
  it("distinguishes failed or malformed responses from no matches and allows retry", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "failed" }, 503)).mockResolvedValueOnce(json({ guests: [], reservations: null, rooms: [] })).mockResolvedValueOnce(json({ guests: [], reservations: [], rooms: [] }));
    render(<SearchBar hotelId="hotel-a" actorId="user-a" />); fireEvent.change(screen.getByRole("textbox"), { target: { value: "Alice" } });
    expect((await screen.findByRole("alert")).textContent).toContain("unavailable"); expect(screen.queryByText(/No results/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" })); await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("invalid response"));
    fireEvent.click(screen.getByRole("button", { name: "Retry" })); expect(await screen.findByText(/No results/)).toBeTruthy();
  });
  it("warns if reservations were omitted for unverifiable guest links", async () => {
    fetchMock.mockResolvedValueOnce(json({ ...result("Alice"), incomplete: true })); render(<SearchBar hotelId="hotel-a" actorId="user-a" />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Alice" } });
    expect((await screen.findByRole("status")).textContent).toContain("omitted");
  });
  it("surfaces an active-context mismatch rather than displaying results", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "changed" }, 409)); render(<SearchBar hotelId="hotel-a" actorId="user-a" />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Alice" } });
    expect((await screen.findByRole("alert")).textContent).toContain("workspace or account changed");
    expect(screen.queryByText(/No results/)).toBeNull();
  });
});
