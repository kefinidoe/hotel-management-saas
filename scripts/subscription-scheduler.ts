/** Explicitly started local worker; never starts as part of Next.js. */
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

import {
  readSubscriptionSchedulerConfig,
  sanitizeSchedulerError,
} from "../lib/subscription-email/runner-config";

type OutboxSummaryRow = {
  state: string;
  eventType: string;
  count: number;
};

async function printOutboxStatus() {
  const { prisma } = await import("@/lib/prisma");
  try {
    const staleCutoff = new Date(Date.now() - 30 * 60_000);
    const [summary, staleRows] = await Promise.all([
      prisma.$queryRawUnsafe<OutboxSummaryRow[]>(
        `SELECT "state", "eventType", COUNT(*)::int AS "count"
         FROM "SubscriptionNotificationOutbox"
         GROUP BY "state", "eventType"
         ORDER BY "state", "eventType"`
      ),
      prisma.$queryRawUnsafe<Array<{ count: number }>>(
        `SELECT COUNT(*)::int AS "count"
         FROM "SubscriptionNotificationOutbox"
         WHERE "state" = 'CLAIMED' AND "claimedAt" < $1`,
        staleCutoff
      ),
    ]);

    console.log(
      JSON.stringify(
        {
          event: "subscription_outbox_status",
          staleClaimsOver30m: staleRows[0]?.count ?? 0,
          buckets: summary,
        },
        null,
        2
      )
    );
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const allowed = new Set(["--once", "--status", "--help", "-h"]);
  for (const arg of args) {
    if (!allowed.has(arg)) {
      console.error(`Unknown option: ${arg}. Run with --help for usage.`);
      process.exitCode = 2;
      return;
    }
  }

  if (args.includes("--help") || args.includes("-h")) {
    console.log("Usage: npm run subscription:scheduler [-- [--once] [--status]]");
    console.log("  default   Run continuous polling loop every SUBSCRIPTION_SCHEDULER_INTERVAL_SECONDS.");
    console.log("  --once    Execute a single scan/delivery pass and exit.");
    console.log("  --status  Print read-only outbox counts by state and eventType (no PII).");
    return;
  }

  const config = readSubscriptionSchedulerConfig(process.env);
  if (!config.outboxEnabled) {
    throw new Error(
      "Outbox is disabled; set SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED=true only after its migration is installed."
    );
  }

  if (args.includes("--status")) {
    await printOutboxStatus();
    return;
  }

  const runOnce = args.includes("--once");
  if (!runOnce && config.intervalError) {
    throw new Error(config.intervalError);
  }
  if (config.emailEnabled && config.emailConfigError) {
    throw new Error(config.emailConfigError);
  }

  const [{ prisma }, { subscriptionSchedulerTick }, { sendSubscriptionEmail }] = await Promise.all([
    import("@/lib/prisma"),
    import("@/lib/subscription-email/scheduler"),
    import("@/lib/subscription-email/resend-core"),
  ]);

  const db = {
    async query<T>(sql: string, params: unknown[] = []) {
      return { rows: await prisma.$queryRawUnsafe<T[]>(sql, ...params) };
    },
  };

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
        const result = await subscriptionSchedulerTick(db, {
          now: new Date(),
          deliveryEnabled: config.emailEnabled,
          adminEmail: config.adminEmail || undefined,
          scanAfter: cursor,
          send: (message) =>
            sendSubscriptionEmail(message, {
              enabled: config.emailEnabled,
              apiKey: config.apiKey,
              from: config.from,
            }),
        });
        cursor = result.nextCursor ?? undefined;
        console.log(
          JSON.stringify({
            event: "subscription_scheduler_tick",
            deliveryEnabled: config.emailEnabled,
            scanned: result.scanned,
            queued: result.queued,
            quarantined: result.quarantined,
            processed: result.results.length,
            scanContinues: !!cursor,
          })
        );
        if (runOnce) break;
      } catch (error) {
        console.error(
          "Subscription scheduler tick failed:",
          sanitizeSchedulerError(error)
        );
        if (runOnce) {
          process.exitCode = 1;
          break;
        }
      }

      if (!stopped) {
        await new Promise<void>((resolve) => {
          wakeSleep = resolve;
          sleepTimer = setTimeout(() => {
            sleepTimer = null;
            wakeSleep = null;
            resolve();
          }, config.intervalSeconds * 1000);
        });
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(sanitizeSchedulerError(error));
  process.exitCode = 1;
});
