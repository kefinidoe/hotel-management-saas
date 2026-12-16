import { PRODUCT_NAME } from "@/lib/brand";
import type { ClaimedEvent } from "./outbox-operations";
import type { Message } from "./worker";

type CurrentState = {
  hotelId: string;
  subscriptionId: string;
  hotelName: string;
  hotelStatus: string;
  subscriptionStatus: string;
  trialEndsAt: Date | null;
  currentPeriodEndsAt: Date | null;
};

/** Pure candidate resolver: the caller must obtain current data and a verified
 * recipient from an authoritative tenant-scoped query immediately before use. */
export function resolveEvent(event: ClaimedEvent, current: CurrentState | null, recipient: string | null, now: Date, invoice?: { id: string; hotelId: string; subscriptionId: string; status: string; paidAt: Date | null }): Omit<Message, "idempotencyKey"> | null {
  if (!current || !recipient || !recipient.trim() || /[\r\n]/.test(recipient) || !Number.isFinite(now.getTime())) return null;
  if (current.hotelId !== event.hotelId || current.subscriptionId !== event.subscriptionId) return null;
  if (!["ACTIVE", "TRIALING"].includes(current.hotelStatus)) return null;
  if (event.eventType === "PAYMENT_CONFIRMED") {
    if (!invoice || invoice.status !== "PAID" || invoice.hotelId !== event.hotelId || invoice.subscriptionId !== event.subscriptionId || event.eventKey !== `PAYMENT_CONFIRMED/${invoice.id}` || !(invoice.paidAt instanceof Date) || !Number.isFinite(invoice.paidAt.getTime())) return null;
    return { recipient: recipient.trim(), subject: `${PRODUCT_NAME} payment recorded`, text: `A payment was recorded for ${current.hotelName}. Sign in to ${PRODUCT_NAME} to review your subscription and invoice.` };
  }
  const trial = event.eventType === "TRIAL_REMINDER" || event.eventType === "TRIAL_EXPIRED";
  const paid = event.eventType === "PAID_REMINDER" || event.eventType === "PAID_EXPIRED";
  if (!trial && !paid) return null;
  if (trial && current.subscriptionStatus !== "TRIALING") return null;
  if (paid && !["ACTIVE", "PAST_DUE"].includes(current.subscriptionStatus)) return null;
  const end = trial ? current.trialEndsAt : current.currentPeriodEndsAt;
  if (!(end instanceof Date) || !Number.isFinite(end.getTime())) return null;
  const storedEnd = new Date(event.periodEnd);
  if (!Number.isFinite(storedEnd.getTime()) || end.getTime() !== storedEnd.getTime()) return null;
  const isExpiry = event.eventType.endsWith("EXPIRED");
  if (isExpiry ? now.getTime() < end.getTime() : now.getTime() >= end.getTime()) return null;
  const heading = trial ? `${PRODUCT_NAME} trial` : `${PRODUCT_NAME} subscription`;
  return { recipient: recipient.trim(), subject: `${heading} ${isExpiry ? "has expired" : "reminder"}`, text: `${heading} for ${current.hotelName} ${isExpiry ? "has reached its expiry date" : "is approaching its expiry date"}. Sign in to ${PRODUCT_NAME} to review your subscription.` };
}
