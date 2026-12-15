import { assertRoomResponseInputs, lockRoomResponseType, RoomResponseIntegrityError, RoomTypeMissingError, isRoomWriteConflict } from "@/lib/room-response-integrity";
import { validateRoomStayMutation, roomUpdateSchema, emptyMutationSchema } from "@/lib/room-stay-mutation-validation";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { recordAudit } from "@/lib/audit";
import { roomTransactionTimedOut } from "@/lib/room-lifecycle-errors";

const ACTIVE_RESERVATION_STATUSES = ["PENDING", "CONFIRMED", "CHECKED_IN"] as const;

class RoomRemovalError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.ALL_STAFF);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS", "read");
  if (blocked) return blocked;

  const hotelId = tenant.hotelId;

  try {
  const room = await prisma.$transaction(async tx => {
    await assertRoomResponseInputs(tx, hotelId, id);
    return tx.room.findUnique({
    where: { id_hotelId: { id, hotelId } },
    include: {
      roomType: {
        select: {
          id: true,
          hotelId: true,
          name: true,
          description: true,
          baseRate: true,
          capacity: true,
          mealPlan: true,
          amenities: true,
        },
      },
    },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });

  if (!room) {
    return NextResponse.json({ error: "Room not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json({
    ...room,
    roomType: { ...room.roomType, baseRate: Number(room.roomType.baseRate) },
  }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Room detail unavailable:", error);
    return NextResponse.json({ error: "Room information is unavailable. Review the room type and pricing before continuing." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;

  const validation = await validateRoomStayMutation(req, roomUpdateSchema, { id });
  if (validation.response) return validation.response;
  const body = validation.data;

  const hotelId = tenant.hotelId;

  const existing = await prisma.room.findUnique({
    where: { id_hotelId: { id, hotelId } },
  });
  if (!existing) {
    return NextResponse.json({ error: "Room not found." }, { status: 404 });
  }



  // The only direct transition is a management hold. It is checked and audited
  // under the same lock as reservations, not against the stale read above.
  if (body.status !== undefined && body.status !== existing.status) {
    if (body.status !== "OUT_OF_ORDER" || Object.keys(body).some(key => key !== "status")) {
      return NextResponse.json({ error: "Room status must be changed through the stay, housekeeping or maintenance workflow." }, { status: 409 });
    }
    try {
      const held = await prisma.$transaction(async (tx) => {
        const lockKey = `hotel-${hotelId}-reservation-create`;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;
        const current = await tx.room.findUnique({ where: { id_hotelId: { id, hotelId } }, select: { status: true, isActive: true } });
        if (!current || !current.isActive) throw new RoomRemovalError("Room is no longer active.", 409);
        if (current.status === "OUT_OF_ORDER") return current;
        if (!["AVAILABLE", "READY", "DIRTY", "CLEANING"].includes(current.status)) throw new RoomRemovalError("This room cannot be taken out of order in its current state.", 409);
        const reservation = await tx.reservationRoom.findFirst({ where: { roomId: id, reservation: { hotelId, status: { in: [...ACTIVE_RESERVATION_STATUSES] } } }, select: { id: true } });
        if (reservation) throw new RoomRemovalError("The room has an active reservation. Coordinate with the front desk first.", 409);
        const changed = await tx.room.updateMany({ where: { id, hotelId, isActive: true, status: current.status }, data: { status: "OUT_OF_ORDER" } });
        if (changed.count !== 1) throw new RoomRemovalError("Room status changed. Refresh and try again.", 409);
        await recordAudit({ hotelId, userId: tenant.userId, action: "ROOM_OUT_OF_ORDER", entity: "Room", entityId: id, metadata: { from: current.status, to: "OUT_OF_ORDER" } }, tx, { strict: true });
        return { status: "OUT_OF_ORDER" };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 30_000 });
      return NextResponse.json({ id, status: held.status });
    } catch (error) {
      if (error instanceof RoomRemovalError) return NextResponse.json({ error: error.message }, { status: error.status });
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return NextResponse.json({ error: "Room changed concurrently. Refresh and try again." }, { status: 409 });
      if (roomTransactionTimedOut(error)) return NextResponse.json({ error: "Room hold timed out. Refresh and try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
      console.error("Room hold failed:", error);
      return NextResponse.json({ error: "Could not place room out of order." }, { status: 500 });
    }
  }
  if (body.isActive === false) {
    return NextResponse.json({ error: "Use room removal to deactivate a room safely." }, { status: 409 });
  }

  try {
    const updateRoom = async (db: Prisma.TransactionClient) => {
      // Coordinate type changes with reservation assignment to avoid changing the
      // meaning of an already booked or occupied room.
      if (body.roomTypeId !== undefined) {
        const lockKey = `hotel-${hotelId}-reservation-create`;
        await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;
      }
      const locked = await db.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Room" WHERE id=${id} AND "hotelId"=${hotelId} FOR UPDATE`;
      if (locked.length !== 1) throw new RoomRemovalError("Room not found.", 404);
      const current = await db.room.findUnique({ where: { id_hotelId: { id, hotelId } } });
      if (!current || current.isActive !== existing.isActive || (body.status !== undefined && current.status !== existing.status)) throw new RoomRemovalError("Room changed concurrently. Refresh and try again.", 409);
      const roomTypeId = body.roomTypeId ?? current.roomTypeId;
      if (roomTypeId !== current.roomTypeId) {
        if (!current.isActive || current.status === "OCCUPIED") throw new RoomRemovalError("Cannot change the type of an inactive or occupied room.", 409);
        const reservation = await db.reservationRoom.findFirst({ where: { roomId: id, reservation: { hotelId, status: { in: [...ACTIVE_RESERVATION_STATUSES] } } }, select: { id: true } });
        if (reservation) throw new RoomRemovalError("Cannot change the room type while it has an active reservation.", 409);
      }
      await lockRoomResponseType(db, hotelId, roomTypeId);
      return db.room.update({
      where: { id_hotelId: { id, hotelId } },
      data: {
        number: body.number,
        floor: body.floor !== undefined ? (body.floor ? body.floor.trim() : null) : undefined,
        roomTypeId,
        isActive: body.isActive === true && !current.isActive ? true : undefined,
        notes: body.notes !== undefined ? (body.notes ? body.notes.trim() : null) : undefined,
      },
      include: {
        roomType: {
          select: {
            id: true,
            hotelId: true,
            name: true,
            description: true,
            baseRate: true,
            capacity: true,
            mealPlan: true,
            amenities: true,
          },
        },
      },
      });
    };
    let room: Awaited<ReturnType<typeof updateRoom>>;
    if (body.isActive === true && existing.isActive === false) {
      const { withUsageLimitLock } = await import("@/lib/entitlements");
      const result = await withUsageLimitLock(hotelId, "maxRooms", 1, updateRoom);
      if (!result.allowed) {
        return NextResponse.json(
          { error: result.limit.code || "PLAN_LIMIT_EXCEEDED", message: result.limit.reason },
          { status: result.limit.code === "SUBSCRIPTION_STATUS_UNAVAILABLE" || result.limit.code === "USAGE_LIMIT_UNAVAILABLE" ? 503 : 403 }
        );
      }
      room = result.value;
    } else {
      room = await prisma.$transaction(updateRoom, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 30_000 });
    }
    return NextResponse.json({
      ...room,
      roomType: { ...room.roomType, baseRate: Number(room.roomType.baseRate) },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error: any) {
    if (error instanceof RoomRemovalError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof RoomTypeMissingError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof RoomResponseIntegrityError) return NextResponse.json({ error: "Room pricing is unavailable. Review the room type before continuing." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    if (isRoomWriteConflict(error)) return NextResponse.json({ error: "Room pricing changed concurrently. Refresh and try again." }, { status: 409 });
    if (error?.code === "SUBSCRIPTION_STATUS_UNAVAILABLE" || error?.code === "USAGE_LIMIT_UNAVAILABLE") {
      return NextResponse.json({ error: error.code, message: error.message }, { status: 503 });
    }
    if (roomTransactionTimedOut(error)) {
      return NextResponse.json({ error: "Room update timed out. Refresh and try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    if (error?.code === "P2002") {
      return NextResponse.json(
        { error: "A room with that number already exists in this hotel." },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: "Failed to update room." }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;

  const validation = await validateRoomStayMutation(req, emptyMutationSchema, { id, emptyBody: true });
  if (validation.response) return validation.response;

  const hotelId = tenant.hotelId;

  try {
    const room = await prisma.$transaction(
      async (tx) => {
        // Hotel-scoped advisory lock to prevent race conditions during reservation creation
        const lockKey = `hotel-${hotelId}-reservation-create`;
        await tx.$queryRaw<Array<{ locked: string }>>`
          SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked
        `;

        const existing = await tx.room.findUnique({
          where: { id_hotelId: { id, hotelId } },
          select: {
            id: true,
            hotelId: true,
            number: true,
            isActive: true,
            status: true,
            reservationRooms: {
              where: {
                reservation: {
                  hotelId,
                  status: { in: [...ACTIVE_RESERVATION_STATUSES] },
                },
              },
              select: {
                reservation: { select: { code: true, status: true } },
              },
              take: 1,
            },
          },
        });

        if (!existing) throw new RoomRemovalError("Room not found.", 404);
        if (!existing.isActive) return existing;
        if (existing.status === "OCCUPIED") throw new RoomRemovalError("An occupied room cannot be removed. Resolve its stay status first.", 409);

        const blockingReservation = existing.reservationRooms[0]?.reservation;
        if (blockingReservation) {
          throw new RoomRemovalError(
            `Room ${existing.number} cannot be removed while reservation ${blockingReservation.code} is ${blockingReservation.status.toLowerCase().replace("_", " ")}.`,
            409
          );
        }

        const removed = await tx.room.update({
          where: { id_hotelId: { id, hotelId } },
          data: { isActive: false, status: "OUT_OF_ORDER" },
          select: { id: true, number: true, isActive: true },
        });
        await recordAudit({ hotelId, userId: tenant.userId, action: "ROOM_DEACTIVATED", entity: "Room", entityId: id, metadata: { from: existing.status, to: "OUT_OF_ORDER" } }, tx, { strict: true });
        return removed;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10_000,
        timeout: 30_000,
      }
    );

    return NextResponse.json({ ok: true, room });
  } catch (error) {
    if (error instanceof RoomRemovalError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json(
        { error: "The room changed at the same time. Refresh and try again." },
        { status: 409 }
      );
    }
    if (roomTransactionTimedOut(error)) {
      return NextResponse.json({ error: "Room removal timed out. Refresh and try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    console.error("Room removal failed:", error);
    return NextResponse.json({ error: "Could not remove the room." }, { status: 500 });
  }
}
