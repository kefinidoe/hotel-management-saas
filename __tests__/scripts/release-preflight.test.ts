import { describe, expect, it } from "vitest";
import { evaluatePreflightEnv } from "../../scripts/release-preflight.mjs";

const approvedRemoteRef = "jhablmqphfcjwealyxxr";

describe("release-preflight environment & readiness evaluator", () => {
  it("flags missing production config, personal sender domain, and host override without leaking secrets", () => {
    const secret = "super-secret-value-that-must-never-appear-anywhere";
    const dbSecret = "DbPasswordMustNeverLeak999";
    const resendSecret = "re_live_secret_token_never_echo";

    const report = evaluatePreflightEnv({
      NODE_ENV: "production",
      NEXTAUTH_URL: "http://localhost:3000",
      NEXTAUTH_SECRET: secret.slice(0, 12),
      SAAS_ALLOW_REQUEST_HOST_ORIGIN: "true",
      SAAS_ENVIRONMENT: "saas",
      SAAS_DATABASE_IDENTIFIER: approvedRemoteRef,
      DATABASE_URL: `postgresql://postgres.${approvedRemoteRef}:${dbSecret}@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require`,
      DIRECT_URL: `postgresql://postgres.${approvedRemoteRef}:${dbSecret}@db.${approvedRemoteRef}.supabase.co:5432/postgres?sslmode=require`,
      RESEND_API_KEY: resendSecret,
      AUTH_EMAIL_FROM: "Owner <kelvin@gmail.com>",
      SEED_ALLOW_DESTRUCTIVE_CLEANUP: "true",
    });

    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain(dbSecret);
    expect(serialized).not.toContain(resendSecret);

    expect(report.verdict).toBe("FAIL");
    expect(report.checks.find((c) => c.id === "nextauth_url")?.status).toBe("FAIL");
    expect(report.checks.find((c) => c.id === "nextauth_secret")?.status).toBe("FAIL");
    expect(report.checks.find((c) => c.id === "host_origin_override")?.status).toBe("FAIL");
    expect(report.checks.find((c) => c.id === "configured_db_role")?.status).toBe("FAIL");
    expect(report.checks.find((c) => c.id === "email_delivery")?.status).toBe("FAIL");
    expect(report.checks.find((c) => c.id === "seed_cleanup_flag")?.status).toBe("FAIL");
  });

  it("passes cleanly when production URL, secret, least-privilege role, and custom domain sender are configured", () => {
    const report = evaluatePreflightEnv({
      NODE_ENV: "production",
      NEXTAUTH_URL: "https://pms.examplehotel.com",
      NEXTAUTH_SECRET: "a".repeat(48),
      SAAS_ENVIRONMENT: "saas",
      SAAS_DATABASE_IDENTIFIER: approvedRemoteRef,
      DATABASE_URL: `postgresql://hotel_saas_runtime.${approvedRemoteRef}:StrongRuntimePass@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require`,
      DIRECT_URL: `postgresql://postgres.${approvedRemoteRef}:StrongDirectPass@db.${approvedRemoteRef}.supabase.co:5432/postgres?sslmode=require`,
      RESEND_API_KEY: "re_test_key_redacted",
      AUTH_EMAIL_FROM: "Imarisha Lodge Security <no-reply@mail.examplehotel.com>",
      NOTIFICATION_RECEIPTS_ENABLED: "true",
      FINANCIAL_REVISIONS_ENABLED: "false",
    });

    expect(report.verdict).toBe("PASS");
    expect(report.checks.find((c) => c.id === "configured_db_role")?.status).toBe("PASS");
    expect(report.checks.find((c) => c.id === "email_delivery")?.status).toBe("PASS");
    expect(report.checks.find((c) => c.id === "migration_manifest")?.status).toBe("PASS");
  });

  it("warns on Resend sandbox onboarding domain without failing", () => {
    const report = evaluatePreflightEnv({
      NODE_ENV: "development",
      NEXTAUTH_URL: "http://localhost:3000",
      NEXTAUTH_SECRET: "b".repeat(40),
      SAAS_ENVIRONMENT: "saas",
      SAAS_DATABASE_IDENTIFIER: "hotel_dev",
      DATABASE_URL: "postgresql://hotel_saas_runtime:local@127.0.0.1:5432/hotel_dev",
      RESEND_API_KEY: "re_test_key",
      AUTH_EMAIL_FROM: "Imarisha Lodge <onboarding@resend.dev>",
    });

    expect(report.verdict).toBe("WARN");
    expect(report.checks.find((c) => c.id === "email_delivery")?.status).toBe("WARN");
  });

  it("flags incomplete subscription scheduler config and validates full custom-domain subscription setup", () => {
    const incomplete = evaluatePreflightEnv({
      NODE_ENV: "production",
      NEXTAUTH_URL: "https://pms.examplehotel.com",
      NEXTAUTH_SECRET: "a".repeat(48),
      SAAS_ENVIRONMENT: "saas",
      SAAS_DATABASE_IDENTIFIER: approvedRemoteRef,
      DATABASE_URL: `postgresql://hotel_saas_runtime.${approvedRemoteRef}:StrongRuntimePass@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require`,
      DIRECT_URL: `postgresql://postgres.${approvedRemoteRef}:StrongDirectPass@db.${approvedRemoteRef}.supabase.co:5432/postgres?sslmode=require`,
      RESEND_API_KEY: "re_test_key_redacted",
      AUTH_EMAIL_FROM: "Imarisha Lodge Security <no-reply@mail.examplehotel.com>",
      SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED: "true",
      SUBSCRIPTION_EMAIL_ENABLED: "true",
      SUBSCRIPTION_SCHEDULER_INTERVAL_SECONDS: "5",
      CRON_SECRET: "too-short",
    });

    expect(incomplete.verdict).toBe("FAIL");
    expect(incomplete.checks.find((c) => c.id === "subscription_email_delivery")?.status).toBe("FAIL");
    expect(incomplete.checks.find((c) => c.id === "subscription_scheduler_interval")?.status).toBe("FAIL");
    expect(incomplete.checks.find((c) => c.id === "cron_secret")?.status).toBe("FAIL");

    const ready = evaluatePreflightEnv({
      NODE_ENV: "production",
      NEXTAUTH_URL: "https://pms.examplehotel.com",
      NEXTAUTH_SECRET: "a".repeat(48),
      SAAS_ENVIRONMENT: "saas",
      SAAS_DATABASE_IDENTIFIER: approvedRemoteRef,
      DATABASE_URL: `postgresql://hotel_saas_runtime.${approvedRemoteRef}:StrongRuntimePass@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require`,
      DIRECT_URL: `postgresql://postgres.${approvedRemoteRef}:StrongDirectPass@db.${approvedRemoteRef}.supabase.co:5432/postgres?sslmode=require`,
      RESEND_API_KEY: "re_test_key_redacted",
      AUTH_EMAIL_FROM: "Imarisha Lodge Security <no-reply@mail.examplehotel.com>",
      SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED: "true",
      SUBSCRIPTION_EMAIL_ENABLED: "true",
      SUBSCRIPTION_EMAIL_FROM: "Imarisha Lodge Billing <billing@mail.examplehotel.com>",
      SUBSCRIPTION_ADMIN_EMAIL: "billing-ops@examplehotel.com",
      SUBSCRIPTION_SCHEDULER_INTERVAL_SECONDS: "60",
      CRON_SECRET: "strong-cron-secret-value-1234",
    });

    expect(ready.verdict).toBe("PASS");
    expect(ready.checks.find((c) => c.id === "subscription_email_delivery")?.status).toBe("PASS");
    expect(ready.checks.find((c) => c.id === "cron_secret")?.status).toBe("PASS");
    expect(JSON.stringify(ready)).not.toContain("billing-ops@examplehotel.com");
    expect(JSON.stringify(ready)).not.toContain("strong-cron-secret-value-1234");
  });
});
