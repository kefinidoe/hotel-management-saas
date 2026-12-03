/** Review-only prototype. Do not connect to a shared database or real recipients. */
import { createHash, randomUUID } from "node:crypto";
import { planSubscriptionReminders } from "@/lib/subscription-reminder-plan";
import { claimDueEvent, finishClaim, type ClaimedEvent, type SqlClient } from "./outbox-operations";

export type Snapshot = { hotelId: string; subscriptionId: string; status: string; periodEnd: Date };
export type Message = { recipient: string; subject: string; text: string; idempotencyKey: string };
export type DeliveryResult = { status: "accepted"; providerId: string } | { status: "disabled" | "rejected" | "unknown" };

/** Insert idempotent, expiry-bound events. Source must be authoritative; a
 * caller must not treat a stale snapshot as authorization to send. */
export async function queueSnapshot(db: SqlClient, snapshot: Snapshot): Promise<number> {
  if (!snapshot.hotelId.trim() || !snapshot.subscriptionId.trim() || !Number.isFinite(snapshot.periodEnd.getTime())) throw new Error("Invalid subscription snapshot");
  const trial = snapshot.status === "TRIALING";
  if (!trial && snapshot.status !== "ACTIVE" && snapshot.status !== "PAST_DUE") return 0;
  const kind = trial ? "trial" : "paid";
  const schedule = planSubscriptionReminders(kind, snapshot.periodEnd);
  const entries = schedule.flatMap(item => {
    const expired = item.daysBeforeExpiry === 0;
    const type = expired ? "TRIAL_EXPIRED" : trial ? "TRIAL_REMINDER" : "PAID_REMINDER";
    return (expired ? ["OWNER", "ADMIN"] : ["OWNER"]).map(recipientKind => ({ type, recipientKind, item }));
  });
  if (!trial) entries.push(...["OWNER", "ADMIN"].map(recipientKind => ({ type: "PAID_EXPIRED", recipientKind, item: { kind: "paid" as const, daysBeforeExpiry: 0, scheduledAt: snapshot.periodEnd } })));
  let count = 0;
  for (const entry of entries) {
    const key = `${entry.type}/${snapshot.periodEnd.toISOString()}/${entry.item.daysBeforeExpiry}`;
    const result = await db.query<{id: string}>(`INSERT INTO "SubscriptionNotificationOutbox" ("id","hotelId","subscriptionId","eventKey","eventType","recipientKind","periodEnd","scheduledAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT ("subscriptionId","eventKey","recipientKind") DO NOTHING RETURNING "id"`, [randomUUID(), snapshot.hotelId, snapshot.subscriptionId, key, entry.type, entry.recipientKind, snapshot.periodEnd, entry.item.scheduledAt]);
    count += result.rows.length;
  }
  return count;
}

/** Injected resolver must re-read current authorized data. Invalid, missing or
 * changed state must return null, never an invented recipient. This check is
 * not atomic with the external provider, so a renewal can race delivery. */
export async function runOne(db: SqlClient, now: Date, resolve: (event: ClaimedEvent) => Promise<Omit<Message, "idempotencyKey"> | null>, send: (message: Message) => Promise<DeliveryResult>): Promise<"idle" | "cancelled" | "accepted" | "unknown"> {
  const token = randomUUID();
  const event = await claimDueEvent(db, token, now);
  if (!event) return "idle";
  let message: Omit<Message, "idempotencyKey"> | null;
  try { message = await resolve(event); } catch { await finishClaim(db, event.id, token, "UNKNOWN"); return "unknown"; }
  if (!message) { return await finishClaim(db, event.id, token, "CANCELLED") ? "cancelled" : "unknown"; }
  const key = createHash("sha256").update(event.id).digest("hex");
  let result: DeliveryResult;
  try { result = await send({ ...message, idempotencyKey: `subscription/${key}` }); } catch { result = { status: "unknown" }; }
  if (result.status === "accepted") return await finishClaim(db, event.id, token, "ACCEPTED", result.providerId) ? "accepted" : "unknown";
  // Including disabled and rejected outcomes: quarantine until an operator can
  // inspect them; never pretend delivery or retry a possibly uncertain send.
  await finishClaim(db, event.id, token, "UNKNOWN");
  return "unknown";
}
