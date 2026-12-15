import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, requireModule, ROLE_GROUPS } from "@/lib/authz";

// Per-user broadcast receipts are enabled by default now that the NotificationReceipt
// migration is in the active schema chain. Can be disabled explicitly with "false";
// there is no automatic fallback to shared broadcast read state on SQL failure.
function receiptsEnabled() { return process.env.NOTIFICATION_RECEIPTS_ENABLED !== "false"; }

const noStore = { headers: { "Cache-Control": "no-store" } };

type ReceiptListRow = { id: string; type: string; title: string; message: string; isRead: boolean; isBroadcast: boolean; createdAt: Date; unread: bigint };

export async function GET() {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;
  const { hotelId, userId } = tenant;

  if (receiptsEnabled()) {
    try {
      // Window count covers all visible rows, not merely the first 30 displayed.
      const rows = await prisma.$queryRaw<ReceiptListRow[]>`
        SELECT n.id, n.type::text AS type, n.title, n.message, n."createdAt", n."userId" IS NULL AS "isBroadcast",
               CASE WHEN n."userId" IS NULL THEN r."notificationId" IS NOT NULL ELSE n."isRead" END AS "isRead",
               COUNT(*) FILTER (WHERE CASE WHEN n."userId" IS NULL THEN r."notificationId" IS NULL ELSE NOT n."isRead" END) OVER () AS unread
        FROM "Notification" n
        LEFT JOIN "NotificationReceipt" r ON r."notificationId" = n.id AND r."hotelId" = n."hotelId" AND r."userId" = ${userId}
        WHERE n."hotelId" = ${hotelId} AND (n."userId" IS NULL OR n."userId" = ${userId})
        ORDER BY n."createdAt" DESC, n.id DESC LIMIT 30
      `;
      return NextResponse.json({ unread: Number(rows[0]?.unread ?? 0), broadcastReadState: "available", notifications: rows.map(({ unread: _unread, ...item }) => item) }, noStore);
    } catch (error) {
      console.error("Could not load individual notification receipts:", error);
      return NextResponse.json({ error: "Individual notification read state is unavailable." }, { status: 503, ...noStore });
    }
  }

  // A historical global flag cannot identify which staff read a broadcast.
  // Display broadcasts as unread rather than attribute another user's action.
  const where = { hotelId, OR: [{ userId: null }, { userId }] };
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: 30,
      select: { id: true, userId: true, type: true, title: true, message: true, isRead: true, createdAt: true } }),
    prisma.notification.count({ where: { hotelId, OR: [{ userId: null }, { userId, isRead: false }] } }),
  ]);
  return NextResponse.json({ unread, broadcastReadState: "unavailable", notifications: items.map(({ userId: owner, ...item }) => ({ ...item, isBroadcast: owner === null, isRead: owner === null ? false : item.isRead })) }, noStore);
}

export async function PATCH(req: Request) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.ALL_STAFF);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;

  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Provide a notification id or { all: true }." }, { status: 400 });
  const payload = body as { id?: unknown; all?: unknown };
  const wantsAll = payload.all === true;
  const singleId = typeof payload.id === "string" ? payload.id.trim() : "";
  if (!wantsAll && !singleId) return NextResponse.json({ error: "Provide a notification id or { all: true }." }, { status: 400 });
  const { hotelId, userId } = tenant;

  if (!receiptsEnabled()) {
    // Do not mutate a broadcast's global flag. Mark-all is refused atomically
    // if any broadcast exists; individually addressed notifications still work.
    const broadcast = await prisma.notification.findFirst({ where: { hotelId, userId: null, ...(wantsAll ? {} : { id: singleId }) }, select: { id: true } });
    if (broadcast) return NextResponse.json({ error: "Individual broadcast read state is unavailable until the database upgrade is authorized." }, { status: 503 });
    const result = await prisma.notification.updateMany({ where: { hotelId, userId, ...(wantsAll ? { isRead: false } : { id: singleId }) }, data: { isRead: true } });
    return NextResponse.json({ updated: result.count });
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const personal = await tx.notification.updateMany({ where: { hotelId, userId, isRead: false, ...(wantsAll ? {} : { id: singleId }) }, data: { isRead: true } });
      const broadcasts = await tx.$executeRaw`
        INSERT INTO "NotificationReceipt" ("notificationId", "hotelId", "userId", "readAt")
        SELECT n.id, n."hotelId", ${userId}, CURRENT_TIMESTAMP FROM "Notification" n
        WHERE n."hotelId" = ${hotelId} AND n."userId" IS NULL AND (${wantsAll} OR n.id = ${singleId})
        ON CONFLICT ("notificationId", "userId") DO NOTHING
      `;
      // Preserve existing stock-alert re-raise behavior: the global flag is an
      // alert acknowledgement only, never used as staff broadcast read state.
      await tx.$executeRaw`
        UPDATE "Notification" n SET "isRead" = true
        FROM "NotificationReceipt" r
        WHERE n.id = r."notificationId" AND n."hotelId" = r."hotelId"
          AND n."hotelId" = ${hotelId} AND r."userId" = ${userId}
          AND n."userId" IS NULL AND n.type = 'STOCK_ALERT' AND n."isRead" = false AND (${wantsAll} OR n.id = ${singleId})
      `;
      return personal.count + broadcasts;
    }, { maxWait: 10_000, timeout: 30_000 });
    return NextResponse.json({ updated });
  } catch (error) {
    console.error("Could not record individual notification read state:", error);
    return NextResponse.json({ error: "Individual notification read state is unavailable." }, { status: 503, ...noStore });
  }
}
