import { HotelStatus } from "@prisma/client";
import { SubscriptionStatus } from "@/lib/plans";

/** An older binary must not overwrite lifecycle states introduced by a newer release. */
export function isKnownSubscriptionStatus(value: unknown): value is SubscriptionStatus {
  return typeof value === "string" && Object.values(SubscriptionStatus).includes(value as SubscriptionStatus);
}

/** PAST_DUE has no hotel enum equivalent. Its grace period is enforced by the
 * subscription entitlement, while the hotel remains ACTIVE. */
export function hotelStatusForSubscription(status: SubscriptionStatus): HotelStatus {
  return status === SubscriptionStatus.PAST_DUE ? HotelStatus.ACTIVE : status as HotelStatus;
}

/** Do not clear an overdue billing state merely because an operator enables a hotel. */
export function subscriptionStatusForHotel(status: HotelStatus, current: SubscriptionStatus): SubscriptionStatus {
  return status === HotelStatus.ACTIVE && current === SubscriptionStatus.PAST_DUE
    ? SubscriptionStatus.PAST_DUE : status as SubscriptionStatus;
}
