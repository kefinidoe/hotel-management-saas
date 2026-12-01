import { HotelStatus } from "@prisma/client";
import { SubscriptionStatus } from "@/lib/plans";

/** Do not overwrite subscription states this release cannot interpret. */
export function isKnownSubscriptionStatus(value: unknown): value is SubscriptionStatus {
  return typeof value === "string" && Object.values(SubscriptionStatus).includes(value as SubscriptionStatus);
}

/** Restricted billing states do not imply a hotel enum status. */
export function hotelStatusForSubscription(status: SubscriptionStatus): HotelStatus {
  return status === SubscriptionStatus.PAST_DUE || status === SubscriptionStatus.RESTRICTED || status === SubscriptionStatus.READ_ONLY ? HotelStatus.ACTIVE : status as HotelStatus;
}
export function subscriptionStatusForHotel(status: HotelStatus, current: SubscriptionStatus): SubscriptionStatus {
  return status === HotelStatus.ACTIVE && (current === SubscriptionStatus.PAST_DUE || current === SubscriptionStatus.RESTRICTED || current === SubscriptionStatus.READ_ONLY) ? current : status as SubscriptionStatus;
}
