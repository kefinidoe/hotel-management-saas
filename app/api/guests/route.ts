import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { checkGuestRequestContext } from "@/lib/guest-request-context";
import { recordAudit } from "@/lib/audit";
import { csvCell } from "@/lib/audit-export";
import { getClientIp, UNKNOWN_CLIENT_IP } from "@/lib/client-ip";

const MAX_GUEST_CSV_ROWS = 2000;

export async function GET(req: Request) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.GUEST_STAYS);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS", "read");
  if (blocked) return blocked;
  const mismatch = checkGuestRequestContext(req, tenant.hotelId, tenant.userId);
  if (mismatch) return mismatch;

  const hotelId = tenant.hotelId;
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim();
  const includeArchived = searchParams.get("includeArchived") === "true";
  const format = searchParams.get("format")?.trim().toLowerCase() === "csv" ? "csv" : "json";

  const guests = await prisma.guest.findMany({
    where: {
      hotelId,
      isArchived: includeArchived ? undefined : false,
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: format === "csv" ? MAX_GUEST_CSV_ROWS : 100,
    include: {
      reservations: {
        where: { hotelId },
        orderBy: { checkInDate: "desc" },
        take: 1,
        include: {
          rooms: {
            where: { hotelId, room: { is: { hotelId } } },
            include: { room: { select: { number: true } } },
          },
        },
      },
    },
  });

  if (format === "csv") {
    const clientIp = getClientIp(req);
    const ipAddress = clientIp === UNKNOWN_CLIENT_IP ? null : clientIp;
    await recordAudit(
      {
        hotelId,
        userId: tenant.userId,
        action: "GUEST_DIRECTORY_EXPORTED",
        entity: "Guest",
        metadata: {
          format: "csv",
          exportedCount: guests.length,
          includeArchived,
        },
        ipAddress,
      },
      prisma
    );

    const header = [
      "Full Name",
      "Phone",
      "Email",
      "National ID / Passport",
      "Nationality",
      "Vehicle Reg",
      "Status",
      "Last Room",
      "Last Stay Status",
      "Notes",
    ].join(",");

    const lines = guests.map((g) =>
      [
        csvCell(g.fullName),
        csvCell(g.phone ?? ""),
        csvCell(g.email ?? ""),
        csvCell(g.idNumber ?? ""),
        csvCell(g.nationality ?? ""),
        csvCell(g.vehicleRegistration ?? ""),
        csvCell(g.isArchived ? "Archived" : "Active"),
        csvCell(g.reservations[0]?.rooms[0]?.room.number ?? ""),
        csvCell(g.reservations[0]?.status ?? ""),
        csvCell(g.notes ?? ""),
      ].join(",")
    );

    const csv = [header, ...lines].join("\r\n");
    const stamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="guests-${stamp}.csv"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json(
    guests.map((g) => ({
      id: g.id,
      fullName: g.fullName,
      phone: g.phone,
      email: g.email,
      isArchived: g.isArchived,
      currentRoom: g.reservations[0]?.rooms[0]?.room.number ?? null,
      lastStatus: g.reservations[0]?.status ?? null,
      checkInDate: g.reservations[0]?.checkInDate.toISOString() ?? null,
      checkOutDate: g.reservations[0]?.checkOutDate.toISOString() ?? null,
    }))
  );
}
