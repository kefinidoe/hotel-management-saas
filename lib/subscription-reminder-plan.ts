/**
 * Planning only: this does not schedule, send or record any notification.
 * Times are exact 24-hour offsets from the stored expiry instant (UTC).
 */
export type ReminderKind = "trial" | "paid";
export type PlannedSubscriptionReminder = {
  kind: ReminderKind;
  daysBeforeExpiry: number;
  scheduledAt: Date;
};

export function planSubscriptionReminders(kind: ReminderKind, expiry: Date): PlannedSubscriptionReminder[] {
  const time = expiry.getTime();
  if (!Number.isFinite(time)) throw new Error("Subscription expiry is invalid.");
  if (kind !== "trial" && kind !== "paid") throw new Error("Subscription reminder type is invalid.");
  return (kind === "trial" ? [7, 3, 1, 0] : [7, 3, 1]).map((daysBeforeExpiry) => {
    const scheduledAt = new Date(time - daysBeforeExpiry * 86_400_000);
    if (!Number.isFinite(scheduledAt.getTime())) throw new Error("Subscription reminder date is invalid.");
    return { kind, daysBeforeExpiry, scheduledAt };
  });
}
