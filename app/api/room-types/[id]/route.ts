import { validateRoomStayMutation, roomTypeUpdateSchema, emptyMutationSchema } from "@/lib/room-stay-mutation-validation";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { Prisma } from "@prisma/client";
import { assertRoomTypeNumbers, markHotelPricingWrite } from "@/lib/pricing/numeric-integrity";
import { pricingUnavailableResponse } from "@/lib/pricing/http";
import { isMealPlan } from "@/lib/tariffs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS", "read");
  if (blocked) return blocked;

  const hotelId = tenant.hotelId;

  try {
    const roomType = await prisma.$transaction(async tx => {
      await assertRoomTypeNumbers(tx, hotelId, id);
      return tx.roomType.findUnique({ where: { id_hotelId: { id, hotelId } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
    if (!roomType) return NextResponse.json({ error: "Room type not found." }, { status: 404 });
    return NextResponse.json({ ...roomType, baseRate: Number(roomType.baseRate) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const unavailable = pricingUnavailableResponse(error, "GET /api/room-types/[id]");
    if (unavailable) return unavailable;
    console.error("Could not read room type:", error);
    return NextResponse.json({ error: "Could not read room type." }, { status: 503, headers: { "Cache-Control": "no-store" } });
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

  const validation = await validateRoomStayMutation(req, roomTypeUpdateSchema, { id });
  if (validation.response) return validation.response;
  const body = validation.data;

  const hotelId = tenant.hotelId;

  try {
    const roomType = await prisma.$transaction(async tx => {
      await markHotelPricingWrite(tx, hotelId);
      const existing = await tx.roomType.findUnique({ where: { id_hotelId: { id, hotelId } }, select: { id: true } });
      if (!existing) return null;
      // Do not round-trip omitted numeric fields through Prisma: PostgreSQL NaN
      // can be decoded as zero. Explicit values can repair corruption.
      await tx.roomType.update({
        where: { id_hotelId: { id, hotelId } },
        data: {
          ...(body.name !== undefined && { name: body.name.trim() }),
          ...(body.amenities !== undefined && { amenities: body.amenities }),
          ...(body.description !== undefined && { description: body.description ? body.description.trim() : null }),
          ...(body.baseRate !== undefined && { baseRate: Number(body.baseRate) }),
          ...(body.capacity !== undefined && { capacity: body.capacity }),
          ...(body.maxAdults !== undefined && { maxAdults: body.maxAdults }),
          ...(body.maxChildren !== undefined && { maxChildren: body.maxChildren }),
          ...(body.extraAdultFee !== undefined && { extraAdultFee: Number(body.extraAdultFee) }),
          ...(body.mealPlan !== undefined && { mealPlan: isMealPlan(body.mealPlan) ? body.mealPlan : null }),
        },
        select: { id: true },
      });
      await assertRoomTypeNumbers(tx, hotelId, id);
      return tx.roomType.findUnique({ where: { id_hotelId: { id, hotelId } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 30_000 });
    if (!roomType) return NextResponse.json({ error: "Room type not found." }, { status: 404 });
    return NextResponse.json({ ...roomType, baseRate: Number(roomType.baseRate) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const unavailable = pricingUnavailableResponse(error, "PUT /api/room-types/[id]");
    if (unavailable) return unavailable;
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || (error.code === "P2010" && error.meta?.code === "40001"))) return NextResponse.json({ error: "Room type changed concurrently. Refresh and try again." }, { status: 409, headers: { "Cache-Control": "no-store" } });
    console.error("Could not update room type:", error);
    return NextResponse.json({ error: "Could not update room type." }, { status: 503, headers: { "Cache-Control": "no-store" } });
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
    const result = await prisma.$transaction(async tx => {
      await markHotelPricingWrite(tx, hotelId);
      const existing = await tx.roomType.findUnique({ where: { id_hotelId: { id, hotelId } }, include: { rooms: { where: { hotelId }, take: 1 } } });
      if (!existing) return "not-found" as const;
      if (existing.rooms.length > 0) return "in-use" as const;
      await tx.roomType.delete({ where: { id_hotelId: { id, hotelId } } });
      return "deleted" as const;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 30_000 });
    if (result === "not-found") return NextResponse.json({ error: "Room type not found." }, { status: 404 });
    if (result === "in-use") return NextResponse.json({ error: "Can't delete a room type that still has rooms assigned to it." }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const unavailable = pricingUnavailableResponse(error, "DELETE /api/room-types/[id]");
    if (unavailable) return unavailable;
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || (error.code === "P2010" && error.meta?.code === "40001"))) return NextResponse.json({ error: "Pricing changed concurrently. Refresh and try again." }, { status: 409 });
    return NextResponse.json({ error: "Can't delete a room type that is in use or unavailable." }, { status: 400 });
  }
}
