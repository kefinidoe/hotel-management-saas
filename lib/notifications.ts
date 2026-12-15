import { prisma } from "@/lib/prisma";
import { Prisma, type NotificationType } from "@prisma/client";

/**
 * Hotel-scoped in-app notifications.
 *
 * The `Notification` model has been in the schema since the first migration but
 * nothing ever wrote to it, so the bell in the topbar was decoration. These
 * helpers give it something real to show: stock that has fallen to its reorder
 * level, maintenance tickets raised by staff, and billing changes an operator
 * needs to know about.
 *
 * Two rules, both learned from `recordAudit`:
 *
 *  - a notification must never be the reason a legitimate operation fails, so
 *    every write here is best-effort and caught;
 *  - but it must not be silent either, so a failure is logged with its type.
 *
 * Notifications are addressed either to the whole hotel (userId null) or to one
 * user. The read API resolves the broadcast-plus-mine union; nothing here has to
 * know who is going to read it.
 */

export interface HotelNotification {
  hotelId: string;
  type: NotificationType;
  title: string;
  message: string;
  userId?: string | null;
}

export async function notify(notification: HotelNotification): Promise<boolean> {
  try {
    await prisma.notification.create({
      data: {
        hotelId: notification.hotelId,
        userId: notification.userId ?? null,
        type: notification.type,
        title: notification.title,
        message: notification.message,
      },
    });
    return true;
  } catch (error) {
    console.error(`Failed to write notification (${notification.type}):`, error);
    return false;
  }
}

/**
 * Raise (or keep) an unread stock alert for each low-stock item name.
 * This legacy title-based identity can conflate different items with the same name.
 *
 * Called after anything that changes stock - a purchase, a wastage record, a
 * manual adjustment or a restaurant sale - because a low-stock alert is only
 * useful if it appears while the operator can still order more. Existing unread
 * alerts for the same item are left alone so a busy service does not fill the
 * bell with duplicates; once someone marks it read, the next drop re-raises it.
 */
export async function reconcileLowStockAlerts(hotelId: string): Promise<number> {
  return prisma.$transaction(async tx => {
      // Participating synchronizations for one hotel must not both observe the
      // same absence of an unread alert. Stock writers still commit separately.
      const lockKey = JSON.stringify(["stock-alert-sync-v1", hotelId]);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;
      // Read raw numeric text in a single statement: Prisma can decode the
      // PostgreSQL numeric NaN as zero, resulting in a false out-of-stock alert.
      const rows = await tx.$queryRaw<Array<{id: string; name: string; unit: string; stock: string; reorder: string}>>`
        SELECT id,name,unit,"currentStock"::text AS stock,"reorderLevel"::text AS reorder
        FROM "InventoryItem" WHERE "hotelId"=${hotelId} AND "isActive"=true ORDER BY id
      `;
      const below: Array<{name: string; unit: string; stock: Prisma.Decimal; reorder: Prisma.Decimal}> = [];
      for (const row of rows) {
        const stock = new Prisma.Decimal(row.stock), reorder = new Prisma.Decimal(row.reorder);
        if (!stock.isFinite() || !reorder.isFinite()) throw new Error("Non-finite inventory alert input");
        if (reorder.gt(0) && stock.lte(reorder)) below.push({name:row.name,unit:row.unit,stock,reorder});
      }
      const belowTitles = [...new Set(below.map((item) => `Low stock: ${item.name}`))];
      const staleTitleFilter =
        belowTitles.length > 0
          ? { startsWith: "Low stock: ", notIn: belowTitles }
          : { startsWith: "Low stock: " };

      // Resolve any stale low-stock alerts whose item was restocked above
      // reorderLevel, had reorderLevel lowered/zeroed, was deactivated/deleted,
      // or was renamed.
      await tx.notification.updateMany({
        where: {
          hotelId,
          type: "STOCK_ALERT",
          isRead: false,
          title: staleTitleFilter,
        },
        data: { isRead: true },
      });

      const staleBroadcasts = await tx.notification.findMany({
        where: {
          hotelId,
          userId: null,
          type: "STOCK_ALERT",
          title: staleTitleFilter,
        },
        select: { id: true },
      });

      if (staleBroadcasts.length > 0) {
        const tables = await tx.$queryRaw<Array<{ count: number }>>`
          SELECT COUNT(*)::int AS count
          FROM information_schema.tables
          WHERE table_schema = current_schema()
            AND table_name IN ('NotificationReceipt', 'HotelMembership')
        `;
        if (Number(tables[0]?.count ?? 0) === 2) {
          const staleIds = staleBroadcasts.map((row) => row.id);
          await tx.$executeRaw`
            INSERT INTO "NotificationReceipt" ("notificationId", "hotelId", "userId", "readAt")
            SELECT n.id, n."hotelId", m."userId", CURRENT_TIMESTAMP
            FROM "Notification" n
            JOIN "HotelMembership" m ON m."hotelId" = n."hotelId"
            WHERE n."hotelId" = ${hotelId}
              AND n.id = ANY(${staleIds}::text[])
              AND n."userId" IS NULL
              AND n.type = 'STOCK_ALERT'
              AND NOT EXISTS (
                SELECT 1
                FROM "NotificationReceipt" r
                WHERE r."notificationId" = n.id
                  AND r."hotelId" = n."hotelId"
                  AND r."userId" = m."userId"
              )
            ON CONFLICT ("notificationId", "userId") DO NOTHING
          `;
        }
      }

      if (below.length === 0) return 0;
      const existing = await tx.notification.findMany({
        where: {hotelId,type:"STOCK_ALERT",isRead:false,title:{in:below.map(item=>`Low stock: ${item.name}`)}},
        select: {title:true},
      });
      const seen = new Set(existing.map(n=>n.title));
      const created: Array<{hotelId:string;type:"STOCK_ALERT";title:string;message:string}> = [];
      for (const item of below) {
        const title = `Low stock: ${item.name}`;
        if (seen.has(title)) continue;
        seen.add(title); // also deduplicate items with the same name in this batch
        const message = item.stock.lte(0)
          ? `${item.name} is out of stock (reorder level ${item.reorder.toString()} ${item.unit}).`
          : `${item.name} is down to ${item.stock.toString()} ${item.unit}, at or below the reorder level of ${item.reorder.toString()} ${item.unit}.`;
        created.push({hotelId,type:"STOCK_ALERT",title,message});
      }
      if (created.length) await tx.notification.createMany({data:created});
      return created.length;
    }, { isolationLevel: "ReadCommitted", maxWait: 10_000, timeout: 30_000 });
}

export async function syncLowStockAlerts(hotelId: string): Promise<number> {
  try { return await reconcileLowStockAlerts(hotelId); }
  catch (error) { console.error("Failed to sync low-stock notifications:", error); return 0; }
}
