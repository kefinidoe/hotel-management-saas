/** Explicitly started local worker; never starts as part of Next.js. */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

async function main() {
  if (process.env.SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED !== "true") throw new Error("Outbox is disabled; do not start the scheduler until its migration is approved and installed.");
  const interval = Number(process.env.SUBSCRIPTION_SCHEDULER_INTERVAL_SECONDS ?? 60);
  if (!Number.isInteger(interval) || interval < 10 || interval > 3600) throw new Error("Scheduler interval must be 10–3600 seconds");
  const enabled = process.env.SUBSCRIPTION_EMAIL_ENABLED === "true";
  if (enabled && (!process.env.RESEND_API_KEY?.trim() || !process.env.SUBSCRIPTION_EMAIL_FROM?.trim() || !process.env.SUBSCRIPTION_ADMIN_EMAIL?.trim())) throw new Error("Email configuration is incomplete");

  const [{ prisma }, { subscriptionSchedulerTick }, { sendSubscriptionEmail }] = await Promise.all([
    import("@/lib/prisma"), import("@/lib/subscription-email/scheduler"), import("@/lib/subscription-email/resend-core"),
  ]);
  const db = { async query<T>(sql: string, params: unknown[] = []) { return { rows: await prisma.$queryRawUnsafe<T[]>(sql, ...params) }; } };
  let stopped = false;
  let sleepTimer: ReturnType<typeof setTimeout> | null = null;
  let wakeSleep: (() => void) | null = null;
  const stop = () => {
    stopped = true;
    if (sleepTimer) {
      clearTimeout(sleepTimer);
      sleepTimer = null;
    }
    if (wakeSleep) {
      const resolve = wakeSleep;
      wakeSleep = null;
      resolve();
    }
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  let cursor: string | undefined;
  try {
    while (!stopped) {
      try {
        const result = await subscriptionSchedulerTick(db, { now: new Date(), deliveryEnabled: enabled, adminEmail: process.env.SUBSCRIPTION_ADMIN_EMAIL, scanAfter: cursor, send: message => sendSubscriptionEmail(message, { enabled, apiKey: process.env.RESEND_API_KEY, from: process.env.SUBSCRIPTION_EMAIL_FROM }) });
        cursor = result.nextCursor ?? undefined;
        console.log(JSON.stringify({ event: "subscription_scheduler_tick", scanned: result.scanned, queued: result.queued, quarantined: result.quarantined, processed: result.results.length, scanContinues: !!cursor }));
      } catch { console.error("Subscription scheduler tick failed; inspect database and configuration safely before retrying."); }
      if (!stopped) {
        await new Promise<void>(resolve => {
          wakeSleep = resolve;
          sleepTimer = setTimeout(() => {
            sleepTimer = null;
            wakeSleep = null;
            resolve();
          }, interval * 1000);
        });
      }
    }
  } finally { await prisma.$disconnect(); }
}
main().catch(error => { console.error(error instanceof Error ? error.message : "Scheduler startup failed"); process.exitCode = 1; });
