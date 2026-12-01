import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ transaction: vi.fn(), update: vi.fn(), find: vi.fn(), audit: vi.fn() }));
vi.mock("next/server", () => ({ NextResponse: class extends Response { static json(body: unknown, init?: ResponseInit) { return new Response(JSON.stringify(body), { ...init, headers: { "content-type": "application/json" } }); } } }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: "hotel-a", userId: "user-a", role: "MANAGER" }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ["MANAGER"] } }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: m.transaction } }));
vi.mock("@/lib/audit", () => ({ recordAudit: m.audit }));
import { PATCH } from "@/app/api/expenses/[id]/route";

const run = (headers: Record<string, string> = {}) => PATCH(new Request("https://hotel.test/api/expenses/e1", { method: "PATCH", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ status: "APPROVED" }) }), { params: Promise.resolve({ id: "e1" }) });
beforeEach(() => {
  vi.clearAllMocks();
  m.transaction.mockImplementation(async (fn) => fn({ $queryRaw: async () => [{ amount: "10.00" }], expense: { updateMany: m.update, findFirst: m.find } }));
  m.update.mockResolvedValue({ count: 1 }); m.find.mockResolvedValue({ id: "e1", status: "APPROVED" }); m.audit.mockResolvedValue(undefined);
});
describe("expense review context", () => {
  it.each<Record<string, string>>([{ "x-expected-hotel-id": "hotel-b" }, { "x-expected-actor-id": "user-b" }])("rejects changed context before writing: %o", async headers => {
    expect((await run(headers)).status).toBe(409); expect(m.transaction).not.toHaveBeenCalled();
  });
  it("reviews in the expected context with tenant-scoped conditional update and strict audit", async () => {
    expect((await run({ "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "user-a" })).status).toBe(200);
    expect(m.update).toHaveBeenCalledWith({ where: { id: "e1", hotelId: "hotel-a", status: "PENDING_APPROVAL" }, data: { status: "APPROVED" } });
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ hotelId: "hotel-a", userId: "user-a", action: "EXPENSE_REVIEWED" }), expect.anything(), { strict: true });
  });
  it("does not audit a competing review that already changed the expense", async () => {
    m.update.mockResolvedValue({ count: 0 }); m.find.mockResolvedValue({ id: "e1", status: "REJECTED" });
    expect((await run()).status).toBe(400); expect(m.audit).not.toHaveBeenCalled();
  });
});
