import { MembershipStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { staffInvitationStates } from "@/lib/invitations";

/** Membership and invitation audit rows must describe one database snapshot. */
export async function loadStaffSnapshot(hotelId: string, includeInactive: boolean) {
  return prisma.$transaction(async (tx) => {
    const memberships = await tx.hotelMembership.findMany({
      where: { hotelId, ...(includeInactive ? {} : { status: MembershipStatus.ACTIVE }) },
      include: { user: { select: {
        id: true, name: true, email: true, phone: true, isActive: true,
        lastLoginAt: true, createdAt: true,
      } } },
      orderBy: { user: { name: "asc" } },
    });
    // Only suspended memberships can be pending; do not interpret an orphaned
    // creation audit as a pending invitation for an active membership.
    const invitations = await staffInvitationStates(memberships.filter(m => m.status === MembershipStatus.SUSPENDED).map(m => m.id), hotelId, tx);
    return { memberships, invitations };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
}
