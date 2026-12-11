import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import { prisma } from "@/lib/prisma";
import GuestsClient from "@/components/guests/GuestsClient";
import { requirePageRole } from "@/lib/page-auth";
import { hasRole, ROLE_GROUPS } from "@/lib/permissions";

export const dynamic = 'force-dynamic';

export default async function GuestsPage() {
  const tenant = await requirePageRole(ROLE_GROUPS.GUEST_STAYS, "RESERVATIONS");

  const guests = await prisma.guest.findMany({
    where: { hotelId: tenant.hotelId, isArchived: false },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      reservations: {
        where: { hotelId: tenant.hotelId },
        orderBy: { checkInDate: "desc" },
        take: 1,
        include: {
          rooms: {
            where: { hotelId: tenant.hotelId, room: { is: { hotelId: tenant.hotelId } } },
            include: { room: { select: { number: true } } },
          },
        },
      },
    },
  });

  const initialGuests = guests.map((g) => ({
    id: g.id,
    fullName: g.fullName,
    phone: g.phone,
    email: g.email,
    isArchived: g.isArchived,
    currentRoom: g.reservations[0]?.rooms[0]?.room.number ?? null,
    lastStatus: g.reservations[0]?.status ?? null,
    checkInDate: g.reservations[0]?.checkInDate.toISOString() ?? null,
    checkOutDate: g.reservations[0]?.checkOutDate.toISOString() ?? null,
  }));

  return <DurableMutationProvider hotelId={tenant.hotelId} actorId={tenant.userId}><GuestsClient initialGuests={initialGuests} activeTenantId={tenant.hotelId} activeUserId={tenant.userId} hotelName={tenant.hotel.name} canSettleClosedFolios={hasRole(tenant.role, ROLE_GROUPS.MANAGEMENT)} /></DurableMutationProvider>;
}