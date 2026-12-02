import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ session: vi.fn(), user: vi.fn(), membership: vi.fn(), redirect: vi.fn((url: string) => { throw new Error(`redirect:${url}`); }) }));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.user }, hotelMembership: { findFirst: mocks.membership } } }));
import AccessPage from "@/app/access/page";

beforeEach(() => { vi.clearAllMocks(); mocks.session.mockResolvedValue({ user: { id: "user-1" } }); });
describe("post-sign-in starting page", () => {
  it("sends a platform-only operator to the console", async () => {
    mocks.user.mockResolvedValue({ isActive: true, platformRole: "PLATFORM_SUPPORT" }); mocks.membership.mockResolvedValue(null);
    await expect(AccessPage()).rejects.toThrow("redirect:/platform");
    expect(mocks.membership).toHaveBeenCalledWith({ where: { userId: "user-1" }, select: { id: true } });
  });
  it("offers selection to operators with any hotel membership, including invitations", async () => {
    mocks.user.mockResolvedValue({ isActive: true, platformRole: "PLATFORM_SUPER_ADMIN" }); mocks.membership.mockResolvedValue({ id: "membership" });
    await expect(AccessPage()).rejects.toThrow("redirect:/select-hotel");
  });
  it("preserves the existing hotel-user dashboard journey", async () => {
    mocks.user.mockResolvedValue({ isActive: true, platformRole: null });
    await expect(AccessPage()).rejects.toThrow("redirect:/dashboard"); expect(mocks.membership).not.toHaveBeenCalled();
  });
  it("does not send inactive or anonymous accounts to either workspace", async () => {
    mocks.user.mockResolvedValue({ isActive: false, platformRole: "PLATFORM_BILLING" });
    await expect(AccessPage()).rejects.toThrow("redirect:/login");
    mocks.session.mockResolvedValue(null);
    await expect(AccessPage()).rejects.toThrow("redirect:/login");
  });
  it("shows a retry state rather than guessing on database failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); mocks.user.mockRejectedValue(new Error("unavailable"));
    const result = await AccessPage(); expect(result.props.children.props.children[0].props.children).toBe("Unable to load your access");
    expect(mocks.redirect).not.toHaveBeenCalled(); vi.restoreAllMocks();
  });
});
