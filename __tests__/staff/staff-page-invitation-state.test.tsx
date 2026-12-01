import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const mocks = vi.hoisted(() => ({ findMany: vi.fn(), pending: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: async (fn: any) => fn({ hotelMembership: { findMany: mocks.findMany } }) } }));
vi.mock("@/lib/invitations", () => ({ staffInvitationStates: mocks.pending }));
vi.mock("@/lib/page-auth", () => ({ requirePageRole: mocks.auth }));
vi.mock("@/components/staff/StaffClient", () => ({ default: ({ initialStaff }: any) => <div>Staff snapshot: {initialStaff[0]?.invitationPending ? "pending" : "not pending"}</div> }));
import StaffPage from "@/app/dashboard/staff/page";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ hotelId: "hotel-a", userId: "owner", role: "HOTEL_OWNER" });
  mocks.findMany.mockResolvedValue([{ id: "membership", status: "SUSPENDED", role: "WAITER", department: null, createdAt: new Date(), user: { id: "user", name: "Guest", email: "guest@example.test", phone: null, isActive: true, lastLoginAt: null } }]);
});

describe("staff invitation snapshot", () => {
  it("withholds actions and offers refresh when invitation history cannot be read, then shows recovered state", async () => {
    mocks.pending.mockRejectedValueOnce(new Error("private audit failure")).mockResolvedValueOnce(new Map([["membership", { version: "event", expired: false }]]));
    const failed = renderToStaticMarkup(await StaffPage());
    expect(failed).toContain("Staff list unavailable");
    expect(failed).toContain('href="/dashboard/staff"');
    expect(failed).not.toContain("Staff snapshot");
    expect(failed).not.toContain("private audit failure");
    const recovered = renderToStaticMarkup(await StaffPage());
    expect(recovered).toContain("Staff snapshot: pending");
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { hotelId: "hotel-a" } }));
  });
});
