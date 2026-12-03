import { scanSubscriptions } from "@/proposals/subscription-automation/scan-subscriptions";
import { quarantineStaleClaims, type ClaimedEvent, type SqlClient } from "@/proposals/subscription-automation/outbox-operations";
import { runOne, type DeliveryResult, type Message } from "@/proposals/subscription-automation/worker";
import { resolveEvent } from "@/proposals/subscription-automation/resolve-event";

type State = { hotelId: string; subscriptionId: string; hotelName: string; hotelStatus: string; subscriptionStatus: string; trialEndsAt: Date | null; currentPeriodEndsAt: Date | null };
type Invoice = { id: string; hotelId: string; subscriptionId: string; status: string; paidAt: Date | null };

/** One explicit scheduler pass. Queueing never sends; when delivery is off,
 * pending work remains pending. Stale claims are quarantined, not retried. */
export async function subscriptionSchedulerTick(db: SqlClient, options: {
  now: Date; deliveryEnabled: boolean; adminEmail?: string; send: (message: Message) => Promise<DeliveryResult>;
  scanAfter?: string; scanLimit?: number; deliveryLimit?: number; staleAfterMs?: number;
}) {
  const { now } = options;
  const deliveryLimit = options.deliveryLimit ?? 100;
  const staleAfterMs = options.staleAfterMs ?? 30 * 60_000;
  if (!Number.isFinite(now.getTime()) || !Number.isInteger(deliveryLimit) || deliveryLimit < 1 || deliveryLimit > 1000 || !Number.isInteger(staleAfterMs) || staleAfterMs < 60_000) throw new Error("Invalid scheduler configuration");
  const scanLimit = options.scanLimit ?? 10_000;
  const scan = await scanSubscriptions(db, { batchSize: Math.min(100, scanLimit), maxRows: scanLimit, after: options.scanAfter });
  if (!options.deliveryEnabled) return { ...scan, quarantined: 0, results: [] as string[] };
  if (!options.adminEmail?.trim() || /[\r\n]/.test(options.adminEmail)) throw new Error("Platform notification email is required");
  const quarantined = await quarantineStaleClaims(db, new Date(now.getTime() - staleAfterMs));
  const results: string[] = [];
  for (let i = 0; i < deliveryLimit; i++) {
    const result = await runOne(db, now, async (event: ClaimedEvent) => {
      const states = await db.query<State>(`SELECT s."hotelId", s."id" AS "subscriptionId", h."name" AS "hotelName", h."status"::text AS "hotelStatus", s."status"::text AS "subscriptionStatus", s."trialEndsAt", s."currentPeriodEndsAt" FROM "Subscription" s JOIN "Hotel" h ON h."id" = s."hotelId" WHERE s."id"=$1 AND s."hotelId"=$2`, [event.subscriptionId, event.hotelId]);
      const state = states.rows[0] ?? null;
      if (!state) return null;
      let recipient = options.adminEmail!;
      if (event.recipientKind === "OWNER") {
        const owners = await db.query<{ email: string }>(`SELECT u."email" FROM "HotelMembership" m JOIN "User" u ON u."id"=m."userId" WHERE m."hotelId"=$1 AND m."role"::text='HOTEL_OWNER' AND m."status"::text='ACTIVE' AND u."isActive"=true ORDER BY m."id" LIMIT 2`, [event.hotelId]);
        // Do not guess which owner should receive billing notices.
        if (owners.rows.length !== 1 || !owners.rows[0].email?.trim()) throw new Error("Owner recipient requires review");
        recipient = owners.rows[0].email;
      } else if (event.recipientKind !== "ADMIN") throw new Error("Invalid recipient kind");
      let invoice: Invoice | undefined;
      if (event.eventType === "PAYMENT_CONFIRMED") {
        const invoiceId = event.eventKey.startsWith("PAYMENT_CONFIRMED/") ? event.eventKey.slice("PAYMENT_CONFIRMED/".length) : "";
        const rows = await db.query<Invoice>(`SELECT "id", "hotelId", "subscriptionId", "status"::text AS "status", "paidAt" FROM "SubscriptionInvoice" WHERE "id"=$1 AND "hotelId"=$2 AND "subscriptionId"=$3`, [invoiceId, event.hotelId, event.subscriptionId]);
        invoice = rows.rows[0];
      }
      return resolveEvent(event, state, recipient, now, invoice);
    }, options.send);
    if (result === "idle") break;
    results.push(result);
  }
  return { ...scan, quarantined, results };
}
