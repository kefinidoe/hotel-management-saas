import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";

/** Disabled until the reviewed outbox migration and worker are installed.
 * Must run within the payment transaction; operator evidence is not itself
 * independent bank verification. Failure rolls the payment back. */
export async function queueManualPaymentNotice(tx: Pick<Prisma.TransactionClient, "$executeRaw">, input: {
  hotelId: string; subscriptionId: string; invoiceId: string; periodEnd: Date; recordedAt: Date;
}, enabled = process.env.SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED === "true"): Promise<void> {
  if (!enabled) return;
  if (![input.hotelId, input.subscriptionId, input.invoiceId].every(x => typeof x === "string" && x.trim()) || !Number.isFinite(input.periodEnd.getTime()) || !Number.isFinite(input.recordedAt.getTime())) throw new Error("Invalid subscription payment notification data");
  const id = randomUUID();
  const eventKey = `PAYMENT_CONFIRMED/${input.invoiceId}`;
  const inserted = await tx.$executeRaw`
    INSERT INTO "SubscriptionNotificationOutbox"
      ("id", "hotelId", "subscriptionId", "eventKey", "eventType", "recipientKind", "periodEnd", "scheduledAt")
    VALUES (${id}, ${input.hotelId}, ${input.subscriptionId}, ${eventKey}, 'PAYMENT_CONFIRMED', 'OWNER', ${input.periodEnd}, ${input.recordedAt})
  `;
  if (inserted !== 1) throw new Error("Subscription payment notification could not be recorded");
}
