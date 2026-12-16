import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  prismaLoaded: vi.fn(),
  tickMock: vi.fn(),
  sendMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => {
  state.prismaLoaded();
  return {
    prisma: {
      $queryRawUnsafe: vi.fn(),
    },
  };
});

vi.mock("@/lib/subscription-email/scheduler", () => ({
  subscriptionSchedulerTick: state.tickMock,
}));

vi.mock("@/lib/subscription-email/resend-core", () => ({
  sendSubscriptionEmail: state.sendMock,
}));

function makeCronRequest(authHeader?: string) {
  return new Request("https://app.example.com/api/cron/subscription-notifications", {
    method: "GET",
    headers: authHeader ? { authorization: authHeader } : {},
  });
}

describe("GET/POST /api/cron/subscription-notifications", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("SAAS_ENVIRONMENT", "saas");
    vi.stubEnv("SAAS_DATABASE_IDENTIFIER", "hotel_test");
    vi.stubEnv("DATABASE_URL", "postgresql://runtime:pass@127.0.0.1:5432/hotel_test");
    vi.stubEnv("SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED", "true");
    vi.stubEnv("SUBSCRIPTION_EMAIL_ENABLED", "false");
    vi.stubEnv("CRON_SECRET", "super-strong-cron-secret-123456");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails closed with 503 when database is not configured without loading Prisma", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const { GET } = await import("../../app/api/cron/subscription-notifications/route");
    const res = await GET(makeCronRequest("Bearer super-strong-cron-secret-123456"));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: "DATABASE_UNAVAILABLE" });
    expect(state.prismaLoaded).not.toHaveBeenCalled();
  });

  it("fails closed with 503 when outbox is disabled or CRON_SECRET is missing/short", async () => {
    vi.stubEnv("SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED", "false");
    const { GET } = await import("../../app/api/cron/subscription-notifications/route");
    const outboxOff = await GET(makeCronRequest("Bearer super-strong-cron-secret-123456"));
    expect(outboxOff.status).toBe(503);
    expect(await outboxOff.json()).toMatchObject({ error: "OUTBOX_DISABLED" });

    vi.stubEnv("SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED", "true");
    vi.stubEnv("CRON_SECRET", "short");
    const shortSecret = await GET(makeCronRequest("Bearer short"));
    expect(shortSecret.status).toBe(503);
    expect(await shortSecret.json()).toMatchObject({ error: "CRON_NOT_CONFIGURED" });
    expect(state.prismaLoaded).not.toHaveBeenCalled();
  });

  it("rejects missing or wrong bearer token with 401 before touching DB", async () => {
    const { GET } = await import("../../app/api/cron/subscription-notifications/route");
    expect((await GET(makeCronRequest())).status).toBe(401);
    expect((await GET(makeCronRequest("Bearer wrong-token"))).status).toBe(401);
    expect(state.prismaLoaded).not.toHaveBeenCalled();
  });

  it("returns 503 when SUBSCRIPTION_EMAIL_ENABLED=true but email env vars are incomplete", async () => {
    vi.stubEnv("SUBSCRIPTION_EMAIL_ENABLED", "true");
    vi.stubEnv("RESEND_API_KEY", "re_secret_123");
    vi.stubEnv("SUBSCRIPTION_EMAIL_FROM", "Imarisha Lodge <billing@example.com>");
    vi.stubEnv("SUBSCRIPTION_ADMIN_EMAIL", "");

    const { GET } = await import("../../app/api/cron/subscription-notifications/route");
    const res = await GET(makeCronRequest("Bearer super-strong-cron-secret-123456"));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: "EMAIL_CONFIG_INCOMPLETE" });
    expect(state.prismaLoaded).not.toHaveBeenCalled();
  });

  it("redacts secrets and connection strings in sanitized scheduler errors", async () => {
    const { sanitizeSchedulerError } = await import("@/lib/subscription-email/runner-config");
    const msg = sanitizeSchedulerError(
      Object.assign(
        new Error("connect failed postgres://user:pass123@db.example.com:5432/postgres Bearer abc.def re_live_999secret"),
        { code: "P1001" }
      )
    );
    expect(msg).toContain("[P1001]");
    expect(msg).not.toContain("pass123");
    expect(msg).not.toContain("abc.def");
    expect(msg).not.toContain("999secret");
  });

  it("executes one bounded tick on valid bearer auth and summarizes counts without PII", async () => {
    vi.stubEnv("SUBSCRIPTION_EMAIL_ENABLED", "true");
    vi.stubEnv("RESEND_API_KEY", "re_secret_123");
    vi.stubEnv("SUBSCRIPTION_EMAIL_FROM", "Imarisha Lodge <billing@example.com>");
    vi.stubEnv("SUBSCRIPTION_ADMIN_EMAIL", "admin@example.com");

    state.tickMock.mockResolvedValueOnce({
      scanned: 4,
      queued: 2,
      quarantined: 0,
      results: ["accepted", "cancelled"],
      nextCursor: null,
    });

    const { GET } = await import("../../app/api/cron/subscription-notifications/route");
    const res = await GET(makeCronRequest("Bearer super-strong-cron-secret-123456"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      deliveryEnabled: true,
      scanned: 4,
      queued: 2,
      quarantined: 0,
      processed: 2,
      outcomes: { accepted: 1, cancelled: 1 },
      scanContinues: false,
    });
    expect(JSON.stringify(body)).not.toContain("re_secret_123");
    expect(JSON.stringify(body)).not.toContain("admin@example.com");
    expect(state.tickMock).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        deliveryEnabled: true,
        adminEmail: "admin@example.com",
        scanLimit: 1000,
        deliveryLimit: 50,
      })
    );
  });
});
