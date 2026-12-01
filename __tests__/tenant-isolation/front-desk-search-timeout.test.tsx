import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ transaction: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: state.transaction } }));
vi.mock("@/lib/page-auth", () => ({ requirePageRole: async () => ({ hotelId: "hotel-a", userId: "u", hotel: { timezone: "UTC", currency: "KES" } }) }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: "hotel-a", userId: "u", role: "MANAGER" }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { FRONT_DESK: ["MANAGER"] } }));
import FrontDeskPage from "@/app/dashboard/front-desk/page";
import { GET as search } from "@/app/api/search/route";

beforeEach(() => { state.transaction.mockReset(); vi.spyOn(console, "error").mockImplementation(() => {}); });
describe("slow front desk and search snapshots", () => {
  it("sets a bounded snapshot and reports a front desk timeout without showing partial data", async () => {
    state.transaction.mockRejectedValue({ code: "P2028" });
    const page = await FrontDeskPage();
    expect(page.props.role).toBe("alert");
    expect(page.props.children).toContain("database read took too long");
    expect(state.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "RepeatableRead", timeout: 60000 });
  });
  it("retains the integrity warning for other front desk failures", async () => {
    state.transaction.mockRejectedValue(new Error("corrupt input"));
    const page = await FrontDeskPage();
    expect(page.props.children).toContain("financial information is unavailable");
  });
  it("sets the search snapshot timeout and fails without partial results", async () => {
    state.transaction.mockRejectedValue({ code: "P2028" });
    const result = await search(new Request("http://localhost/api/search?q=guest"));
    expect(result.status).toBe(503);
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(await result.json()).toEqual({ error: "Search is temporarily unavailable. Try again." });
    expect(state.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "RepeatableRead", timeout: 60000 });
  });
});
