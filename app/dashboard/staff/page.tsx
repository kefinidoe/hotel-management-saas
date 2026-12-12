import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import StaffClient from "@/components/staff/StaffClient";
import { loadStaffSnapshot } from "@/lib/staff-snapshot";
import { requirePageRole } from "@/lib/page-auth";
import { ROLE_GROUPS } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function StaffPage() {
  const context = await requirePageRole(ROLE_GROUPS.STAFF_VIEW, "RESERVATIONS");

  let snapshot: Awaited<ReturnType<typeof loadStaffSnapshot>>;
  try {
    snapshot = await loadStaffSnapshot(context.hotelId, true);
  } catch {
    return (
      <div role="alert" className="space-y-3">
        <h1 className="text-xl font-bold">Staff list unavailable</h1>
        <p>Staff and invitation history could not be verified. Refresh this page to try again before managing staff.</p>
        <a className="btn-primary inline-block" href="/dashboard/staff">Refresh staff list</a>
      </div>
    );
  }
  const { memberships, invitations } = snapshot;

  const initialStaff = memberships.map((m) => ({
    id: m.id,
    userId: m.user.id,
    name: m.user.name,
    email: m.user.email,
    phone: m.user.phone,
    role: m.role,
    department: m.department,
    status: m.status,
    isActive: m.user.isActive && m.status === "ACTIVE",
    invitationPending: !!invitations.get(m.id) && !invitations.get(m.id)!.expired,
    invitationExpired: invitations.get(m.id)?.expired ?? false,
    invitationVersion: invitations.get(m.id)?.version ?? null,
    lastLoginAt: m.user.lastLoginAt?.toISOString() ?? null,
    createdAt: m.createdAt.toISOString(),
  }));

  return (
    <DurableMutationProvider hotelId={context.hotelId} actorId={context.userId}><StaffClient
      initialStaff={initialStaff}
      currentUserId={context.userId}
      currentUserRole={context.role}
      activeHotelId={context.hotelId}
      activeHotelName={context.hotel?.name}
    /></DurableMutationProvider>
  );
}