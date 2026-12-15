import { validateRoomStayMutation, roomTypeCreateSchema } from "@/lib/room-stay-mutation-validation";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { Prisma } from "@prisma/client";
import { assertRoomTypeNumbers, markHotelPricingWrite } from "@/lib/pricing/numeric-integrity";
import { pricingUnavailableResponse } from "@/lib/pricing/http";
import { isMealPlan } from "@/lib/tariffs";

export async function GET() {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS", "read");
  if (blocked) return blocked;

  try {
    const roomTypes = await prisma.$transaction(async tx => {
      await assertRoomTypeNumbers(tx, tenant.hotelId);
      return tx.roomType.findMany({ where: { hotelId: tenant.hotelId }, orderBy: { name: "asc" } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
    return NextResponse.json(roomTypes.map((rt) => ({ ...rt, baseRate: Number(rt.baseRate) })), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const unavailable = pricingUnavailableResponse(error, "GET /api/room-types");
    if (unavailable) return unavailable;
    console.error("Could not read room types:", error);
    return NextResponse.json({ error: "Could not read room types." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(req: Request) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;

  const validation = await validateRoomStayMutation(req, roomTypeCreateSchema, {});
  if (validation.response) return validation.response;
  const body = validation.data;

  const hotelId = tenant.hotelId;


  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const baseRate = Number(body?.baseRate);

  if (!name || isNaN(baseRate) || baseRate < 0) {
    return NextResponse.json({ error: "Valid name and positive base rate are required." }, { status: 400 });
  }

  // Older clients may still create legacy meal-inclusive tariffs. The current
  // room-type form omits this field, creating a room-only base rate instead.
  const mealPlan = isMealPlan(body.mealPlan) ? body.mealPlan : null;

  try {
  const roomType = await prisma.$transaction(async tx => {
    await markHotelPricingWrite(tx, hotelId);
    return tx.roomType.create({
    data: {
      hotelId,
      name,
      description: body.description ? String(body.description).trim() : null,
      baseRate,
      capacity: typeof body.capacity === "number" && body.capacity > 0 ? body.capacity : 2,
      ...(body.maxAdults !== undefined && { maxAdults: body.maxAdults }),
      ...(body.maxChildren !== undefined && { maxChildren: body.maxChildren }),
      ...(body.extraAdultFee !== undefined && { extraAdultFee: body.extraAdultFee }),
      mealPlan,
      ...(body.amenities !== undefined && { amenities: body.amenities }),
    },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 30_000 });
  return NextResponse.json({ ...roomType, baseRate: Number(roomType.baseRate) }, { status: 201 });
  } catch (error) {
    const unavailable = pricingUnavailableResponse(error, "POST /api/room-types");
    if (unavailable) return unavailable;
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || (error.code === "P2010" && error.meta?.code === "40001"))) return NextResponse.json({ error: "Pricing changed concurrently. Refresh and try again." }, { status: 409 });
    console.error("Could not create room type:", error);
    return NextResponse.json({ error: "Could not create room type." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
