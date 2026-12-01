// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import StaffClient, { type StaffRow } from "@/components/staff/StaffClient";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";

const member = (id: string, name: string, status = "ACTIVE"): StaffRow => ({ id, userId: `user-${id}`, name, email: `${id}@example.test`, role: "WAITER", department: null, status, isActive: status === "ACTIVE", invitationPending: false, lastLoginAt: null, createdAt: "2026-11-03T00:00:00.000Z" });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let fetchMock: ReturnType<typeof vi.fn>;
function setup() { render(<DurableMutationProvider hotelId="hotel-a" actorId="owner"><StaffClient initialStaff={[member("one", "Alice"), member("two", "Bea", "SUSPENDED")]} currentUserId="owner" currentUserRole="HOTEL_OWNER" activeHotelId="hotel-a" /></DurableMutationProvider>); }
function row(name: string) { return screen.getByText(name).closest("tr")!; }
beforeEach(() => { localStorage.clear(); Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_n: string, _o: unknown, fn: (lock: object) => Promise<unknown>) => fn({}) } }); fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("staff mutation recovery", () => {
  it("serializes actions and applies only a verified role response", async () => {
    let resolve!: (value: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>(r => { resolve = r; })); setup();
    fireEvent.change(within(row("Alice")).getByRole("combobox"), { target: { value: "CASHIER" } });
    expect((within(row("Bea")).getByRole("button", { name: "Suspended" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Add Staff Member/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers["X-Expected-Hotel-Id"]).toBe("hotel-a");
    await act(async () => resolve(json({ id: "one", userId: "user-one", role: "CASHIER", status: "ACTIVE" })));
    expect((within(row("Alice")).getByRole("combobox") as HTMLSelectElement).value).toBe("CASHIER");
    expect(screen.getByText("Staff role updated successfully.")).toBeTruthy();
  });
  it.each(["network", "server", "wrong response", "conflict"])("blocks other changes after %s", async (kind) => {
    if (kind === "network") fetchMock.mockRejectedValueOnce(new Error("offline"));
    else if (kind === "server") fetchMock.mockResolvedValueOnce(json({ error: "failed" }, 500));
    else if (kind === "conflict") fetchMock.mockResolvedValueOnce(json({ error: "stale" }, 409));
    else fetchMock.mockResolvedValueOnce(json({ id: "two", role: "CASHIER" }));
    setup(); fireEvent.change(within(row("Alice")).getByRole("combobox"), { target: { value: "CASHIER" } });
    expect(await screen.findByText(/Unresolved staff membership update request/)).toBeTruthy();
    expect((within(row("Alice")).getByRole("combobox") as HTMLSelectElement).value).toBe("WAITER");
    expect((within(row("Bea")).getByRole("button", { name: "Suspended" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Retry saved request")).toBeTruthy();
  });
  it("does not allow modal closing or another action while creating, and keeps a page-level lock after an uncertain result", async () => {
    let resolve!: (value: Response) => void; fetchMock.mockReturnValueOnce(new Promise<Response>(r => { resolve = r; })); setup();
    fireEvent.click(screen.getByRole("button", { name: /Add Staff Member/ }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Samuel Mutiso"), { target: { value: "New Person" } });
    fireEvent.change(screen.getByPlaceholderText("samuel@yourhotel.com"), { target: { value: "new@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to Hotel" }));
    expect((screen.getByRole("button", { name: "Close add staff" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => resolve(json({ error: "server error" }, 500)));
    expect(screen.getByText(/result may be uncertain/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close add staff" }));
    expect((screen.getByRole("button", { name: /Add Staff Member/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(row("Alice")).getByRole("combobox") as HTMLSelectElement).disabled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("does not report a removal from an invalid success response", async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: true, mode: "unexpected" })); setup();
    fireEvent.click(within(row("Alice")).getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Removal" }));
    expect(fetchMock.mock.calls[0][1].headers["X-Staff-Removal-Intent"]).toBe("remove-membership");
    expect(await screen.findByText(/Unresolved staff membership remove request/)).toBeTruthy();
    expect(row("Alice")).toBeTruthy();
    expect((within(row("Bea")).getByRole("combobox") as HTMLSelectElement).disabled).toBe(true);
  });
  it("preserves the saved attempt after a validation failure", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Not allowed" }, 400)); setup();
    fireEvent.change(within(row("Alice")).getByRole("combobox"), { target: { value: "CASHIER" } });
    expect(await screen.findByText(/Unresolved staff membership update request/)).toBeTruthy();
    expect((within(row("Alice")).getByRole("combobox") as HTMLSelectElement).disabled).toBe(true);
  });
  it("sends the exact confirmed reinvitation version when revoking", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: "two", status: "SUSPENDED", invitationPending: true, invitationVersion: "offer-new" }));
    fetchMock.mockResolvedValueOnce(json({ id: "two", ok: true, mode: "suspended" })); setup();
    fireEvent.click(within(row("Bea")).getByRole("button", { name: "Suspended" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][1].headers["X-Staff-Reinvite-Intent"]).toBe("no-invitation");
    expect(await within(row("Bea")).findByText("Invitation pending")).toBeTruthy();
    expect(screen.getByText(/no email delivery is confirmed/)).toBeTruthy();
    fireEvent.click(within(row("Bea")).getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Removal" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][1].headers).toMatchObject({ "X-Staff-Removal-Intent": "revoke-invitation", "X-Expected-Invitation-Id": "offer-new", "X-Expected-Hotel-Id": "hotel-a", "X-Expected-Actor-Id": "owner" });
    expect(await screen.findByText("The invitation for Bea was revoked.")).toBeTruthy();
  });
  it("distinguishes an expired invitation and revokes its observed version instead of removing membership", async () => {
    const expired = { ...member("two", "Bea", "SUSPENDED"), invitationExpired: true, invitationVersion: "old-offer" };
    fetchMock.mockResolvedValueOnce(json({ id: "two", ok: true, mode: "suspended" }));
    render(<DurableMutationProvider hotelId="hotel-a" actorId="owner"><StaffClient initialStaff={[expired]} currentUserId="owner" currentUserRole="HOTEL_OWNER" activeHotelId="hotel-a" /></DurableMutationProvider>);
    expect(screen.getByText("Invitation expired or date invalid")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Renew invitation" })).toBeTruthy();
    fireEvent.click(within(row("Bea")).getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Removal" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ "X-Staff-Removal-Intent": "revoke-invitation", "X-Expected-Invitation-Id": "old-offer" });
    expect(await screen.findByText("The invitation for Bea was revoked.")).toBeTruthy();
  });
  it("renews an expired invitation and uses the new version for a later revoke", async () => {
    const expired = { ...member("two", "Bea", "SUSPENDED"), invitationExpired: true, invitationVersion: "old-offer" };
    fetchMock.mockResolvedValueOnce(json({ id: "two", status: "SUSPENDED", invitationPending: true, invitationVersion: "new-offer" }));
    fetchMock.mockResolvedValueOnce(json({ id: "two", ok: true, mode: "suspended" }));
    render(<DurableMutationProvider hotelId="hotel-a" actorId="owner"><StaffClient initialStaff={[expired]} currentUserId="owner" currentUserRole="HOTEL_OWNER" activeHotelId="hotel-a" /></DurableMutationProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Renew invitation" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ "X-Staff-Reinvite-Intent": "renew-expired", "X-Expected-Invitation-Id": "old-offer" });
    expect(await screen.findByText("Invitation pending")).toBeTruthy();
    fireEvent.click(within(row("Bea")).getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Removal" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][1].headers["X-Expected-Invitation-Id"]).toBe("new-offer");
    expect(await screen.findByText("The invitation for Bea was revoked.")).toBeTruthy();
  });
  it("requires refresh rather than revoking an invitation with an unknown version", async () => {
    const pending = { ...member("two", "Bea", "SUSPENDED"), invitationPending: true };
    render(<DurableMutationProvider hotelId="hotel-a" actorId="owner"><StaffClient initialStaff={[pending]} currentUserId="owner" currentUserRole="HOTEL_OWNER" activeHotelId="hotel-a" /></DurableMutationProvider>);
    fireEvent.click(within(row("Bea")).getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Removal" }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await screen.findByRole("alert")).textContent).toContain("independently verify");
  });
});

it("recovers an existing-account invitation without storing a password", async () => {
  const key = "hms:pending-mutation:v1:hotel-a:owner";
  const snapshot = [member("one", "Alice")];
  const page = () => <DurableMutationProvider hotelId="hotel-a" actorId="owner"><StaffClient initialStaff={snapshot} currentUserId="owner" currentUserRole="HOTEL_OWNER" activeHotelId="hotel-a" /></DurableMutationProvider>;
  fetchMock.mockRejectedValueOnce(new Error("lost"))
    .mockResolvedValueOnce(json({ id: "bad", userId: "new-user", role: "WRONG", status: "SUSPENDED", invitationPending: true, invitationVersion: "offer" }, 202))
    .mockResolvedValueOnce(json({ id: "new-member", userId: "new-user", role: "HOTEL_OWNER", status: "SUSPENDED", invitationPending: true, invitationVersion: "offer" }, 202));
  const first = render(page());
  fireEvent.click(screen.getByRole("button", { name: /Add Staff Member/ }));
  fireEvent.change(screen.getByPlaceholderText("e.g. Samuel Mutiso"), { target: { value: "Person" } });
  fireEvent.change(screen.getByPlaceholderText("samuel@yourhotel.com"), { target: { value: "person@example.test" } });
  fireEvent.click(screen.getByLabelText(/Invite an existing account only/));
  fireEvent.click(screen.getByRole("button", { name: "Add to Hotel" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  const saved = localStorage.getItem(key)!; expect(saved).toContain("person@example.test"); expect(saved).not.toContain("password");
  expect(fetchMock.mock.calls[0][1].headers["X-Staff-Create-Intent"]).toBe("invite-existing");
  first.unmount(); render(page());
  expect(await screen.findByText(/Unresolved staff invitation create/)).toBeTruthy();
  expect((screen.getByRole("button", { name: /Add Staff Member/ }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText("Retry saved request")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2)); expect(localStorage.getItem(key)).toBe(saved);
  fireEvent.click(screen.getByText("Retry saved request")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(localStorage.getItem(key)).toBeNull()); expect(fetchMock.mock.calls[0][1]).toEqual(fetchMock.mock.calls[2][1]);
});

it("recovers an uncertain revocation using the original reviewed offer and cannot remove staff meanwhile", async () => {
  const pending = { ...member("two", "Bea", "SUSPENDED"), invitationPending: true, invitationVersion: "offer-1" };
  const page = () => <DurableMutationProvider hotelId="hotel-a" actorId="owner"><StaffClient initialStaff={[pending]} currentUserId="owner" currentUserRole="HOTEL_OWNER" activeHotelId="hotel-a" /></DurableMutationProvider>;
  fetchMock.mockRejectedValueOnce(new Error("lost"))
    .mockResolvedValueOnce(json({ id: "two", ok: true, mode: "suspended" }));
  const first = render(page()); fireEvent.click(within(row("Bea")).getByRole("button", { name: "Remove" })); fireEvent.click(screen.getByRole("button", { name: "Confirm Removal" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1)); const saved = localStorage.getItem("hms:pending-mutation:v1:hotel-a:owner"); expect(saved).toContain("offer-1");
  first.unmount(); render(page()); expect(await screen.findByText(/Unresolved staff invitation request/)).toBeTruthy();
  expect((within(row("Bea")).getByRole("button", { name: "Remove" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText("Retry saved request")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(localStorage.getItem("hms:pending-mutation:v1:hotel-a:owner")).toBeNull());
  expect(fetchMock.mock.calls[0][1]).toEqual(fetchMock.mock.calls[1][1]);
});

it.each(["role", "suspend"] as const)("recovers a lost %s response after remount and rejects malformed success", async kind => {
  const snapshot = [member("one", "Alice")];
  const page = () => <DurableMutationProvider hotelId="hotel-a" actorId="owner"><StaffClient initialStaff={snapshot} currentUserId="owner" currentUserRole="HOTEL_OWNER" activeHotelId="hotel-a" /></DurableMutationProvider>;
  const valid = { id: "one", userId: "user-one", role: kind === "role" ? "CASHIER" : "WAITER", status: kind === "role" ? "ACTIVE" : "SUSPENDED" };
  fetchMock.mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce(json({ ...valid, id: "wrong" })).mockResolvedValueOnce(json(valid));
  const first = render(page());
  if (kind === "role") fireEvent.change(within(row("Alice")).getByRole("combobox"), { target: { value: "CASHIER" } });
  else fireEvent.click(within(row("Alice")).getByRole("button", { name: "Active" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  const key = "hms:pending-mutation:v1:hotel-a:owner"; const saved = localStorage.getItem(key);
  expect(saved).toContain('expectedRole'); expect(saved).toContain('ACTIVE');
  first.unmount(); render(page()); expect(await screen.findByText(/Unresolved staff membership update request/)).toBeTruthy();
  expect((within(row("Alice")).getByRole("combobox") as HTMLSelectElement).disabled).toBe(true);
  fireEvent.click(screen.getByText("Retry saved request")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2)); expect(localStorage.getItem(key)).toBe(saved);
  fireEvent.click(screen.getByText("Retry saved request")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(localStorage.getItem(key)).toBeNull()); expect(fetchMock.mock.calls[0][1]).toEqual(fetchMock.mock.calls[2][1]);
});

it.each(["deleted", "suspended"] as const)("recovers uncertain %s membership removal after remount", async mode => {
  const page = () => <DurableMutationProvider hotelId="hotel-a" actorId="owner"><StaffClient initialStaff={[member("one", "Alice")]} currentUserId="owner" currentUserRole="HOTEL_OWNER" activeHotelId="hotel-a" /></DurableMutationProvider>;
  fetchMock.mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce(json({ id: "wrong", ok: true, mode })).mockResolvedValueOnce(json({ id: "one", ok: true, mode }));
  const first = render(page()); fireEvent.click(within(row("Alice")).getByRole("button", { name: "Remove" })); fireEvent.click(screen.getByRole("button", { name: "Confirm Removal" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  const key = "hms:pending-mutation:v1:hotel-a:owner"; const saved = localStorage.getItem(key);
  expect(saved).toContain("user-one"); expect(fetchMock.mock.calls[0][1].headers["X-Staff-Removal-Intent"]).toBe("remove-membership");
  first.unmount(); render(page()); expect(await screen.findByText(/Unresolved staff membership remove request/)).toBeTruthy();
  expect((within(row("Alice")).getByRole("button", { name: "Remove" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText("Retry saved request")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2)); expect(localStorage.getItem(key)).toBe(saved);
  fireEvent.click(screen.getByText("Retry saved request")); await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(localStorage.getItem(key)).toBeNull()); expect(fetchMock.mock.calls[0][1]).toEqual(fetchMock.mock.calls[2][1]);
});

it.each(["deleted", "suspended"] as const)("updates the staff list after a verified %s result", async mode => {
  fetchMock.mockResolvedValueOnce(json({ id: "one", ok: true, mode })); setup();
  fireEvent.click(within(row("Alice")).getByRole("button", { name: "Remove" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm Removal" }));
  if (mode === "deleted") await waitFor(() => expect(screen.queryByText("Alice")).toBeNull());
  else await waitFor(() => expect(within(row("Alice")).getByText("Suspended")).toBeTruthy());
  expect(localStorage.getItem("hms:pending-mutation:v1:hotel-a:owner")).toBeNull();
});
