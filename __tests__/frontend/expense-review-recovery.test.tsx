// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import ExpensesClient from "@/components/expenses/ExpensesClient";
vi.mock("@/components/recovery/DurableMutationProvider", () => ({ useDurableMutation: () => ({ submit: (operation: string, path: string, method: string, body: unknown) => fetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }) }));
const row = (id: string, description: string, status: "PENDING_APPROVAL" | "APPROVED" = "PENDING_APPROVAL") => ({ id, description, category: "Supplies", amount: 120, paymentMethod: "Cash", supplier: null, reference: null, status, requestedByName: "Guest", createdAt: "2026-11-10T10:00:00.000Z" });
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
let mockFetch: ReturnType<typeof vi.fn>;
beforeEach(() => { mockFetch = vi.fn(); vi.stubGlobal("fetch", mockFetch); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function setup(role = "MANAGER") { render(<ExpensesClient initialExpenses={[row("a", "Soap"), row("b", "Paper")]} currentMonth="2026-11" currentUserRole={role} />); }
describe("expense review recovery", () => {
  it("blocks overlapping decisions and updates listed summary only on verified success", async () => {
    let resolve!: (response: Response) => void;
    mockFetch.mockReturnValueOnce(new Promise<Response>(r => { resolve = r; })); setup();
    fireEvent.click(screen.getByRole("button", { name: "Approve Soap" }));
    expect((screen.getByRole("button", { name: "Reject Paper" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Reject Paper" })); expect(mockFetch).toHaveBeenCalledTimes(1);
    await act(async () => resolve(json({ id: "a", status: "APPROVED" })));
    expect(screen.getByText("Approved")).toBeTruthy();
    expect(screen.getByText("Listed pending approval").nextElementSibling?.textContent).toBe("1");
    expect(screen.getByText("Listed approved this month").nextElementSibling?.textContent).toBe("120");
    expect(screen.getByText(/currency is not reliably recorded/)).toBeTruthy();
  });
  it.each(["network", "invalid", "conflict"])("requires a refresh before another review after %s", async (kind) => {
    if (kind === "network") mockFetch.mockRejectedValueOnce(new TypeError("Network failure"));
    else if (kind === "invalid") mockFetch.mockResolvedValueOnce(json({ id: "wrong", status: "APPROVED" }));
    else mockFetch.mockResolvedValueOnce(json({ error: "This expense has already been reviewed." }, 400));
    setup(); fireEvent.click(screen.getByRole("button", { name: "Approve Soap" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Refresh this page/);
    expect((screen.getByRole("button", { name: "Approve Soap" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Reject Paper" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Listed pending approval").nextElementSibling?.textContent).toBe("2");
  });
  it("does not offer review actions to non-management staff", () => {
    setup("WAITER"); expect(screen.queryByRole("button", { name: "Approve Soap" })).toBeNull();
  });
});
