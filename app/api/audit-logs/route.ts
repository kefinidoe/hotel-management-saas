import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS } from "@/lib/authz";
import { recordAudit } from "@/lib/audit";
import { buildAuditTrailCsv } from "@/lib/audit-export";
import { getClientIp, UNKNOWN_CLIENT_IP } from "@/lib/client-ip";

const MAX_CSV_ROWS = 2000;

function parseCalendarDate(raw: string): { year: number; month: number; day: number } | null {
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export async function GET(req: Request) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.STAFF_ADMIN);
  if (forbidden) return forbidden;

  const { searchParams } = new URL(req.url);
  const format = searchParams.get("format")?.trim().toLowerCase() === "csv" ? "csv" : "json";
  const limit =
    format === "csv"
      ? MAX_CSV_ROWS
      : Math.min(Math.max(Number(searchParams.get("limit") ?? 100) || 100, 1), 200);
  const action = searchParams.get("action")?.trim() || undefined;
  const entity = searchParams.get("entity")?.trim() || undefined;
  const q = searchParams.get("q")?.trim().slice(0, 120) || undefined;
  const fromParam = searchParams.get("from")?.trim() || undefined;
  const toParam = searchParams.get("to")?.trim() || undefined;
  const cursor = searchParams.get("cursor")?.trim() || undefined;

  let createdAtFilter: { gte?: Date; lte?: Date } | undefined;
  if (fromParam || toParam) {
    createdAtFilter = {};
    if (fromParam) {
      const parsedFrom = parseCalendarDate(fromParam);
      if (!parsedFrom) {
        return NextResponse.json({ error: "Invalid start date filter." }, { status: 400 });
      }
      createdAtFilter.gte = new Date(
        Date.UTC(parsedFrom.year, parsedFrom.month - 1, parsedFrom.day, 0, 0, 0, 0)
      );
    }
    if (toParam) {
      const parsedTo = parseCalendarDate(toParam);
      if (!parsedTo) {
        return NextResponse.json({ error: "Invalid end date filter." }, { status: 400 });
      }
      createdAtFilter.lte = new Date(
        Date.UTC(parsedTo.year, parsedTo.month - 1, parsedTo.day, 23, 59, 59, 999)
      );
    }
    if (createdAtFilter.gte && createdAtFilter.lte && createdAtFilter.gte > createdAtFilter.lte) {
      return NextResponse.json(
        { error: "Start date must be on or before end date." },
        { status: 400 }
      );
    }
  }

  const where: Record<string, unknown> = {
    hotelId: tenant.hotelId,
    ...(action ? { action } : {}),
    ...(entity ? { entity } : {}),
    ...(createdAtFilter ? { createdAt: createdAtFilter } : {}),
    ...(q
      ? {
          OR: [
            { action: { contains: q, mode: "insensitive" } },
            { entity: { contains: q, mode: "insensitive" } },
            { entityId: { contains: q, mode: "insensitive" } },
            { ipAddress: { contains: q, mode: "insensitive" } },
            { user: { name: { contains: q, mode: "insensitive" } } },
            { user: { email: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  if (format === "csv") {
    const rows = await prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MAX_CSV_ROWS,
      include: {
        user: { select: { name: true, email: true } },
      },
    });

    const clientIp = getClientIp(req);
    const ipAddress = clientIp === UNKNOWN_CLIENT_IP ? null : clientIp;
    await recordAudit(
      {
        hotelId: tenant.hotelId,
        userId: tenant.userId,
        action: "AUDIT_TRAIL_EXPORTED",
        entity: "AuditLog",
        metadata: {
          format: "csv",
          exportedCount: rows.length,
          ...(action ? { action } : {}),
          ...(fromParam ? { from: fromParam } : {}),
          ...(toParam ? { to: toParam } : {}),
        },
        ipAddress,
      },
      prisma
    );

    const csv = buildAuditTrailCsv(
      rows.map((log) => ({
        createdAt: log.createdAt,
        action: log.action,
        actorName: log.user?.name ?? "System",
        actorEmail: log.user?.email ?? null,
        entity: log.entity,
        entityId: log.entityId,
        ipAddress: log.ipAddress,
        metadata: (log.metadata ?? null) as Record<string, unknown> | null,
      }))
    );

    const stamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="audit-trail-${stamp}.csv"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  }

  const rawLogs = await prisma.auditLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      user: { select: { name: true, email: true } },
    },
  });

  const hasMore = rawLogs.length > limit;
  const pageLogs = hasMore ? rawLogs.slice(0, limit) : rawLogs;
  const nextCursor = hasMore ? pageLogs[pageLogs.length - 1]?.id ?? null : null;

  const actions = await prisma.auditLog.findMany({
    where: { hotelId: tenant.hotelId },
    distinct: ["action"],
    select: { action: true },
    orderBy: { action: "asc" },
  });

  return NextResponse.json({
    actions: actions.map((row) => row.action),
    hasMore,
    nextCursor,
    logs: pageLogs.map((log) => ({
      id: log.id,
      action: log.action,
      entity: log.entity,
      entityId: log.entityId,
      actorName: log.user?.name ?? "System",
      actorEmail: log.user?.email ?? null,
      metadata: log.metadata,
      ipAddress: log.ipAddress,
      createdAt: log.createdAt,
    })),
  });
}
