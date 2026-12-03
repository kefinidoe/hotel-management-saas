import { randomUUID } from "node:crypto";
import type { SqlClient } from "./outbox-operations";

/** Review-only. The caller must run this with the payment/invoice transaction
 * and after independently verifying the payment. An invoice ID alone is not
 * proof that money was received. */
export async function queueVerifiedPaymentConfirmation(db: SqlClient, input: {
  hotelId: string; subscriptionId: string; invoiceId: string; periodEnd: Date; verifiedAt: Date;
}): Promise<boolean> {
  if (![input.hotelId, input.subscriptionId, input.invoiceId].every(value => typeof value === "string" && value.trim()) || !Number.isFinite(input.periodEnd.getTime()) || !Number.isFinite(input.verifiedAt.getTime())) throw new Error("Invalid verified payment event");
  const result = await db.query<{id: string}>(`INSERT INTO "SubscriptionNotificationOutbox" ("id","hotelId","subscriptionId","eventKey","eventType","recipientKind","periodEnd","scheduledAt") VALUES ($1,$2,$3,$4,'PAYMENT_CONFIRMED','OWNER',$5,$6) ON CONFLICT ("subscriptionId","eventKey","recipientKind") DO NOTHING RETURNING "id"`, [randomUUID(), input.hotelId, input.subscriptionId, `PAYMENT_CONFIRMED/${input.invoiceId}`, input.periodEnd, input.verifiedAt]);
  if (result.rows.length === 1) return true;
  const existing = await db.query<{ hotelId: string; periodEnd: Date; scheduledAt: Date }>(`SELECT "hotelId", "periodEnd", "scheduledAt" FROM "SubscriptionNotificationOutbox" WHERE "subscriptionId"=$1 AND "eventKey"=$2 AND "recipientKind"='OWNER'`, [input.subscriptionId, `PAYMENT_CONFIRMED/${input.invoiceId}`]);
  const row = existing.rows[0];
  if (!row || row.hotelId !== input.hotelId || new Date(row.periodEnd).getTime() !== input.periodEnd.getTime() || new Date(row.scheduledAt).getTime() !== input.verifiedAt.getTime()) throw new Error("Conflicting payment notification evidence");
  return false;
}
