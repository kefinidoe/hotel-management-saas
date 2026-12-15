import { NextResponse } from "next/server";
import { isDatabaseConfigured } from "@/lib/db-safety-guard";
import {
  readSubscriptionSchedulerConfig,
  sanitizeSchedulerError,
  verifyCronBearerToken,
} from "@/lib/subscription-email/runner-config";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

async function handleCronTick(req: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        message: "Database is not configured on this server.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const config = readSubscriptionSchedulerConfig(process.env);
  if (!config.outboxEnabled) {
    return NextResponse.json(
      {
        error: "OUTBOX_DISABLED",
        message: "Subscription notification outbox is disabled.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const auth = verifyCronBearerToken(req.headers.get("authorization"), process.env.CRON_SECRET);
  if (!auth.configured) {
    return NextResponse.json(
      {
        error: "CRON_NOT_CONFIGURED",
        message: "CRON_SECRET must be set to at least 16 characters before calling this cron endpoint.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
  if (!auth.authorized) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "Invalid or missing cron bearer token." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (config.emailEnabled && config.emailConfigError) {
    return NextResponse.json(
      {
        error: "EMAIL_CONFIG_INCOMPLETE",
        message: config.emailConfigError,
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  try {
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

    const result = await subscriptionSchedulerTick(db, {
      now: new Date(),
      deliveryEnabled: config.emailEnabled,
      adminEmail: config.adminEmail || undefined,
      scanLimit: 1000,
      deliveryLimit: 50,
      send: (message) =>
        sendSubscriptionEmail(message, {
          enabled: config.emailEnabled,
          apiKey: config.apiKey,
          from: config.from,
        }),
    });

    const outcomeCounts: Record<string, number> = {};
    for (const outcome of result.results) {
      outcomeCounts[outcome] = (outcomeCounts[outcome] ?? 0) + 1;
    }

    return NextResponse.json(
      {
        ok: true,
        deliveryEnabled: config.emailEnabled,
        scanned: result.scanned,
        queued: result.queued,
        quarantined: result.quarantined,
        processed: result.results.length,
        outcomes: outcomeCounts,
        scanContinues: Boolean(result.nextCursor),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error("Subscription cron tick failed:", sanitizeSchedulerError(error));
    return NextResponse.json(
      {
        error: "SUBSCRIPTION_SCHEDULER_FAILED",
        message: "Subscription scheduler tick failed; inspect server logs safely.",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function GET(req: Request) {
  return handleCronTick(req);
}

export async function POST(req: Request) {
  return handleCronTick(req);
}
