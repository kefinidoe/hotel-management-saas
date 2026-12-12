// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import StaffClient, { type StaffRow } from "@/components/staff/StaffClient";
import {
  buildLoginUrl,
  buildMailtoHref,
  buildStaffInvitationSharePack,
  buildWorkspaceSelectUrl,
  formatStaffRoleLabel,
} from "@/lib/staff-invite-share";

function makeMember(overrides: Partial<StaffRow> = {}): StaffRow {
  return {
    id: "mem-1",
    userId: "user-1",
    name: "Grace Wanjiku",
    email: "grace@example.test",
    phone: "+254700000000",
    role: "RECEPTIONIST",
    department: "Front Desk",
    status: "SUSPENDED",
    isActive: false,
    invitationPending: true,
    invitationExpired: false,
    invitationVersion: "offer-1",
    lastLoginAt: null,
    createdAt: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;
let writeTextMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: { request: async (_n: string, _o: unknown, fn: (lock: object) => Promise<unknown>) => fn({}) },
  });
  writeTextMock = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: writeTextMock },
  });
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("staff invitation share helpers", () => {
  it("formats roles, validates origins safely, and builds mailto + share text", () => {
    expect(formatStaffRoleLabel("RECEPTIONIST")).toBe("Receptionist");
    expect(formatStaffRoleLabel("WAITER")).toBe("Waiter / Server");
    expect(buildWorkspaceSelectUrl("https://app.example.test/dashboard/staff")).toBe("https://app.example.test/select-hotel");
    expect(buildLoginUrl("javascript:alert(1)")).toBe("/login");
    expect(buildWorkspaceSelectUrl("not-a-url")).toBe("/select-hotel");
    expect(buildMailtoHref("bad\nemail@example.test", "Subj", "Body")).toBeNull();

    const pack = buildStaffInvitationSharePack({
      staffName: "Grace Wanjiku",
      staffEmail: "grace@example.test",
      role: "RECEPTIONIST",
      department: "Front Desk",
      hotelName: "Serena Bay Hotel",
      origin: "https://app.example.test",
    });

    expect(pack.hotelLabel).toBe("Serena Bay Hotel");
    expect(pack.acceptUrl).toBe("https://app.example.test/select-hotel");
    expect(pack.message).toContain("Serena Bay Hotel");
    expect(pack.message).toContain("Receptionist (Front Desk)");
    expect(pack.message).toContain("grace@example.test");
    expect(pack.message).toContain("https://app.example.test/select-hotel");
    expect(pack.mailtoHref).toMatch(/^mailto:grace%40example\.test\?/);
  });
});

describe("StaffClient invitation share modal", () => {
  it("renders Share invite only on pending invitations for admins/owners and copies link and message", async () => {
    const pending = makeMember();
    const active = makeMember({
      id: "mem-2",
      userId: "user-2",
      name: "Daniel Ochieng",
      email: "daniel@example.test",
      status: "ACTIVE",
      isActive: true,
      invitationPending: false,
      invitationVersion: null,
    });
    const expired = makeMember({
      id: "mem-3",
      userId: "user-3",
      name: "Lucy Njeri",
      email: "lucy@example.test",
      invitationPending: false,
      invitationExpired: true,
      invitationVersion: "offer-old",
    });

    render(
      <DurableMutationProvider hotelId="hotel-a" actorId="owner">
        <StaffClient
          initialStaff={[pending, active, expired]}
          currentUserId="owner"
          currentUserRole="HOTEL_OWNER"
          activeHotelId="hotel-a"
          activeHotelName="Serena Bay Hotel"
        />
      </DurableMutationProvider>
    );

    const pendingRow = screen.getByText("Grace Wanjiku").closest("tr")!;
    const activeRow = screen.getByText("Daniel Ochieng").closest("tr")!;
    const expiredRow = screen.getByText("Lucy Njeri").closest("tr")!;

    expect(within(pendingRow).getByRole("button", { name: "Share invite" })).toBeTruthy();
    expect(within(activeRow).queryByRole("button", { name: "Share invite" })).toBeNull();
    expect(within(expiredRow).queryByRole("button", { name: "Share invite" })).toBeNull();

    fireEvent.click(within(pendingRow).getByRole("button", { name: "Share invite" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Share Staff Invitation")).toBeTruthy();
    expect(within(dialog).getByText(/Grace Wanjiku · Receptionist · Front Desk · Serena Bay Hotel/)).toBeTruthy();

    const linkInput = within(dialog).getByLabelText("Workspace Acceptance Link") as HTMLInputElement;
    expect(linkInput.value).toMatch(/\/select-hotel$/);

    const emailLink = within(dialog).getByRole("link", { name: /Open email app/i }) as HTMLAnchorElement;
    expect(emailLink.getAttribute("href")).toMatch(/^mailto:grace%40example\.test\?/);

    fireEvent.click(within(dialog).getByRole("button", { name: /Copy link/i }));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalledWith(linkInput.value));
    expect((await within(dialog).findByRole("status")).textContent).toContain("Workspace link copied");

    fireEvent.click(within(dialog).getByRole("button", { name: /Copy invite message/i }));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalledTimes(2));
    expect((await within(dialog).findByRole("status")).textContent).toContain("Invitation message copied");

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("opens Share Staff Invitation automatically after inviting an existing account and reports clipboard blocks safely", async () => {
    writeTextMock.mockRejectedValueOnce(new Error("Clipboard blocked"));
    fetchMock.mockResolvedValueOnce(
      json(
        {
          id: "mem-new",
          userId: "user-new",
          name: "Samuel Mutiso",
          email: "samuel@example.test",
          phone: null,
          role: "CASHIER",
          department: "Restaurant",
          status: "SUSPENDED",
          invitationPending: true,
          invitationVersion: "offer-new",
        },
        202
      )
    );

    render(
      <DurableMutationProvider hotelId="hotel-a" actorId="owner">
        <StaffClient
          initialStaff={[]}
          currentUserId="owner"
          currentUserRole="HOTEL_OWNER"
          activeHotelId="hotel-a"
          activeHotelName="Ocean Breeze Resort"
        />
      </DurableMutationProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: /Add Staff Member/i }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Samuel Mutiso"), { target: { value: "Samuel Mutiso" } });
    fireEvent.change(screen.getByPlaceholderText("samuel@yourhotel.com"), { target: { value: "samuel@example.test" } });

    const modal = screen.getByRole("dialog");
    fireEvent.change(within(modal).getByRole("combobox"), { target: { value: "CASHIER" } });
    fireEvent.change(within(modal).getByPlaceholderText("Front Desk / Accounts"), { target: { value: "Restaurant" } });
    fireEvent.click(within(modal).getByLabelText(/Invite an existing account only/i));
    fireEvent.click(within(modal).getByRole("button", { name: "Add to Hotel" }));

    await waitFor(() => expect(screen.getByText("Share Staff Invitation")).toBeTruthy());
    const shareDialog = screen.getByRole("dialog");
    const textarea = within(shareDialog).getByLabelText("Ready-to-Send Message") as HTMLTextAreaElement;
    expect(textarea.value).toContain("Ocean Breeze Resort");
    expect(textarea.value).toContain("Cashier (Restaurant)");
    expect(textarea.value).toContain("samuel@example.test");

    fireEvent.click(within(shareDialog).getByRole("button", { name: /Copy invite message/i }));
    expect((await within(shareDialog).findByRole("alert")).textContent).toContain("Clipboard access is restricted");
  });
});
