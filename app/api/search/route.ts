import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";

const RESULT_LIMIT = 5;
const headers = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.FRONT_DESK);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS", "read");
  if (blocked) return blocked;
  const expectedHotel = req.headers.get("x-expected-hotel-id");
  const expectedActor = req.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== tenant.hotelId) || (expectedActor && expectedActor !== tenant.userId)) return NextResponse.json({ error: "Your workspace or account changed. Refresh before searching." }, { status: 409, headers });
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length > 100) return NextResponse.json({ error: "Search is limited to 100 characters." }, { status: 400, headers });
  if (q.length < 2) return NextResponse.json({ guests: [], reservations: [], rooms: [] }, { headers });

  const hotelId = tenant.hotelId;
  try {
    const result = await prisma.$transaction(async tx => {
      const guests = await tx.guest.findMany({
        where: { hotelId, isArchived: false, OR: [{ fullName: { contains: q, mode: "insensitive" } }, { phone: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] },
        select: { id: true, fullName: true, phone: true, email: true }, take: RESULT_LIMIT, orderBy: [{ fullName: "asc" }, { id: "asc" }],
      });
      const reservations = await tx.reservation.findMany({
        where: { hotelId, OR: [{ code: { contains: q, mode: "insensitive" } }, { guest: { is: { hotelId, fullName: { contains: q, mode: "insensitive" } } } }] },
        select: { id: true, code: true, status: true, checkInDate: true, guestId: true }, take: RESULT_LIMIT, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      });
      // Resolve selected scalar IDs with an explicit tenant predicate instead of
      // serializing a required nested relation that might be corrupt or foreign.
      const owners = await tx.guest.findMany({ where: { hotelId, id: { in: reservations.map(r => r.guestId) } }, select: { id: true, fullName: true } });
      const names = new Map(owners.map(g => [g.id, g.fullName]));
      const rooms = await tx.room.findMany({ where: { hotelId, isActive: true, number: { contains: q, mode: "insensitive" } }, select: { id: true, number: true, status: true }, take: RESULT_LIMIT, orderBy: [{ number: "asc" }, { id: "asc" }] });
      const safeReservations = reservations.flatMap(r => {
        const name = names.get(r.guestId);
        return name === undefined ? [] : [{ id: r.id, code: r.code, status: r.status, checkInDate: r.checkInDate, guest: { fullName: name } }];
      });
      return { guests, reservations: safeReservations, rooms, incomplete: safeReservations.length !== reservations.length };
    // Keep a single tenant-consistent snapshot while allowing remote DB latency.
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 60_000 });
    return NextResponse.json(result, { headers });
  } catch (error) {
    console.error("Search snapshot failed:", error);
    return NextResponse.json({ error: "Search is temporarily unavailable. Try again." }, { status: 503, headers });
  }
}
