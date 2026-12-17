import { assertActiveRoomLinks } from "@/lib/room-board-integrity";
import { Prisma } from "@prisma/client";
import { assertRoomTypeNumbers } from "@/lib/pricing/numeric-integrity";
import { hotelBusinessDay } from "@/lib/business-day";
import { HOTEL_TIMEZONE } from "@/lib/dates";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import { prisma } from "@/lib/prisma";
import ReservationsClient from "@/components/reservations/ReservationsClient";
import { requirePageRole } from "@/lib/page-auth";
import { ROLE_GROUPS } from "@/lib/permissions";

export const dynamic = 'force-dynamic';

export default async function ReservationsPage() {
  const tenant = await requirePageRole(ROLE_GROUPS.GUEST_STAYS, "RESERVATIONS");

  try {
  const [rooms, roomTypes] = await prisma.$transaction(async tx => {
    await assertRoomTypeNumbers(tx, tenant.hotelId);
    await assertActiveRoomLinks(tx, tenant.hotelId);
    return Promise.all([
    tx.room.findMany({
      // Retired rooms keep their history but cannot be booked.
      where: { hotelId: tenant.hotelId, isActive: true },
      select: { id: true, number: true, roomTypeId: true, status: true },
      orderBy: { number: "asc" },
    }),
    tx.roomType.findMany({
      where: { hotelId: tenant.hotelId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, baseRate: true, mealPlan: true, maxAdults: true, maxChildren: true, extraAdultFee: true },
    }),
    ]);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });

  const typesById = new Map(roomTypes.map(type => [type.id, type]));
  if (rooms.some(room => !typesById.has(room.roomTypeId))) {
    return <div role="alert">The reservation calendar is unavailable because a room has an inconsistent room type. Review the room records before booking.</div>;
  }
  const initialRooms = rooms.map((r) => {
    const type = typesById.get(r.roomTypeId)!;
    return { id: r.id, number: r.number, roomTypeId: r.roomTypeId, roomTypeName: type.name, baseRate: Number(type.baseRate), status: r.status };
  });

  return (
    <DurableMutationProvider key={`${tenant.hotelId}:${tenant.userId}`} hotelId={tenant.hotelId} actorId={tenant.userId}>
    <ReservationsClient
      rooms={initialRooms}
      roomTypes={roomTypes.map((type) => ({ ...type, baseRate: Number(type.baseRate), extraAdultFee: Number(type.extraAdultFee) }))}
      currency={tenant.hotel.currency}
      hotelName={tenant.hotel.name}
      hotelTimezone={tenant.hotel.timezone || HOTEL_TIMEZONE}
      businessDate={hotelBusinessDay(tenant.hotel.timezone || HOTEL_TIMEZONE).date}
      currentUserRole={tenant.role}
      hotelId={tenant.hotelId}
      actorId={tenant.userId}
    />
    </DurableMutationProvider>
  );
  } catch (error) {
    console.error("Reservation calendar snapshot unavailable:", error);
    return <div role="alert">Reservation calendar is unavailable. Review the room pricing and records before continuing.</div>;
  }
}
