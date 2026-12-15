import { assertActiveRoomLinks } from "@/lib/room-board-integrity";
import { Prisma } from "@prisma/client";
import { assertRoomTypeNumbers } from "@/lib/pricing/numeric-integrity";
import { prisma } from "@/lib/prisma";
import RoomsClient from "@/components/rooms/RoomsClient";
import { requirePageRole } from "@/lib/page-auth";
import { hasRole, ROLE_GROUPS } from "@/lib/permissions";

export const dynamic = 'force-dynamic';

export default async function RoomsPage() {
  const tenant = await requirePageRole(ROLE_GROUPS.ALL_STAFF, "RESERVATIONS");
  try {
  const [rooms, roomTypes] = await prisma.$transaction(async tx => {
    await assertRoomTypeNumbers(tx, tenant.hotelId);
    await assertActiveRoomLinks(tx, tenant.hotelId);
    return Promise.all([
    tx.room.findMany({
      relationLoadStrategy: "join",
      where: { hotelId: tenant.hotelId, isActive: true },
      include: { roomType: true },
      orderBy: { number: "asc" },
    }),
    tx.roomType.findMany({
      where: { hotelId: tenant.hotelId },
      orderBy: { name: "asc" },
    }),
    ]);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });

  const initialRooms = rooms.map((r) => ({
    id: r.id,
    number: r.number,
    floor: r.floor,
    status: r.status,
    notes: r.notes,
    roomTypeId: r.roomTypeId,
    roomTypeName: r.roomType.name,
  }));

  const initialRoomTypes = roomTypes.map((rt) => ({
    id: rt.id,
    name: rt.name,
    description: rt.description,
    baseRate: Number(rt.baseRate),
    capacity: rt.capacity,
    amenities: rt.amenities,
    maxAdults: rt.maxAdults,
    maxChildren: rt.maxChildren,
    extraAdultFee: Number(rt.extraAdultFee),
    mealPlan: rt.mealPlan,
  }));

  return (
    <RoomsClient
      currency={tenant.hotel.currency}
      initialRooms={initialRooms}
      initialRoomTypes={initialRoomTypes}
      canManage={hasRole(tenant.role, ROLE_GROUPS.MANAGEMENT)}
      useModularPricing={tenant.hotel.useModularPricing}
    />
  );
  } catch (error) {
    console.error("Room pricing snapshot unavailable:", error);
    return <div role="alert">Room pricing is unavailable. Review the room pricing and records before continuing.</div>;
  }
}
