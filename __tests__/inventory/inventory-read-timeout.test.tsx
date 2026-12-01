import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ transaction: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: state.transaction } }));
vi.mock("@/lib/page-auth", () => ({ requirePageRole: async () => ({ hotelId: "hotel-a", userId: "u", hotel: { timezone: "UTC", currency: "KES" } }) }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: "hotel-a", userId: "u", role: "MANAGER" }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ["MANAGER"] } }));
import InventoryPage from "@/app/dashboard/inventory/page";
import { GET as list } from "@/app/api/inventory/route";
import { GET as detail } from "@/app/api/inventory/[id]/route";

beforeEach(() => { state.transaction.mockReset(); vi.spyOn(console, "error").mockImplementation(() => {}); });
describe("inventory snapshot timeouts", () => {
  it("sets a bounded repeatable-read timeout and provides a useful page error", async () => {
    state.transaction.mockRejectedValue({ code: "P2028" });
    const page = await InventoryPage();
    expect(page.props.role).toBe("alert");
    expect(JSON.stringify(page.props.children)).toContain("took too long");
    expect(state.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "RepeatableRead", timeout: 30000 });
  });
  it.each(["list", "detail"])("returns a no-store 503 for %s timeout", async kind => {
    state.transaction.mockRejectedValue({ code: "P2028" });
    const response = kind === "list" ? await list(new Request("http://localhost/api/inventory")) : await detail(new Request("http://localhost/api/inventory/a"), { params: Promise.resolve({ id: "a" }) });
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(state.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "RepeatableRead", timeout: 30000 });
  });
  it("does not hide unrelated page errors", async () => {
    state.transaction.mockRejectedValue(new Error("unexpected"));
    await expect(InventoryPage()).rejects.toThrow("unexpected");
  });
});
