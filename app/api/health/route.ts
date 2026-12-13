import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const HEALTH_TIMEOUT_MS = 3000;

async function probeDatabase(): Promise<void> {
  const { prisma } = await import("@/lib/prisma");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("DB_HEALTH_TIMEOUT")), HEALTH_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export async function GET() {
  const timestamp = new Date().toISOString();

  if (!process.env.DATABASE_URL?.trim()) {
    return NextResponse.json(
      {
        status: "degraded",
        database: "unavailable",
        timestamp,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    await probeDatabase();
    return NextResponse.json(
      {
        status: "ok",
        database: "ok",
        timestamp,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    console.error("Health check database probe failed.");
    return NextResponse.json(
      {
        status: "degraded",
        database: "unavailable",
        timestamp,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
