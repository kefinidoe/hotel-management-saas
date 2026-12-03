/** Owner-approved default; changing this affects access for all paid hotels. */
export const DEFAULT_PAID_GRACE_DAYS = 5;
export const PAID_LOCKED_END_DAY = 14;

/** Fail closed on invalid configuration rather than silently extending access. */
export function parsePaidGraceDays(value: string | undefined): number {
  if (value === undefined) return DEFAULT_PAID_GRACE_DAYS;
  if (!/^(0|[1-9]\d*)$/.test(value)) throw new Error("SUBSCRIPTION_PAID_GRACE_DAYS must be a whole number from 0 to 14.");
  const days = Number(value);
  if (!Number.isSafeInteger(days) || days > PAID_LOCKED_END_DAY) throw new Error("SUBSCRIPTION_PAID_GRACE_DAYS must be a whole number from 0 to 14.");
  return days;
}
