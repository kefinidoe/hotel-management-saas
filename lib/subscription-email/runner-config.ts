import { createHash, timingSafeEqual } from "node:crypto";

export function trimEnvValue(value: string | undefined): string {
  return (value ?? "").replace(/^["']+|["']+$/g, "").trim();
}

export function isValidEmailAddress(value: string): boolean {
  if (!value || /[\r\n]/.test(value)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export type SubscriptionSchedulerConfig = {
  outboxEnabled: boolean;
  emailEnabled: boolean;
  apiKey: string;
  from: string;
  adminEmail: string;
  intervalSeconds: number;
  intervalError: string | null;
  emailConfigError: string | null;
};

export function readSubscriptionSchedulerConfig(
  env: Record<string, string | undefined> = process.env
): SubscriptionSchedulerConfig {
  const outboxEnabled = trimEnvValue(env.SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED) === "true";
  const emailEnabled = trimEnvValue(env.SUBSCRIPTION_EMAIL_ENABLED) === "true";
  const apiKey = trimEnvValue(env.RESEND_API_KEY);
  const from = trimEnvValue(env.SUBSCRIPTION_EMAIL_FROM);
  const adminEmail = trimEnvValue(env.SUBSCRIPTION_ADMIN_EMAIL);

  const rawInterval = trimEnvValue(env.SUBSCRIPTION_SCHEDULER_INTERVAL_SECONDS);
  const intervalSeconds = rawInterval ? Number(rawInterval) : 60;
  const intervalError =
    !Number.isInteger(intervalSeconds) || intervalSeconds < 10 || intervalSeconds > 3600
      ? "Scheduler interval must be 10–3600 seconds"
      : null;

  let emailConfigError: string | null = null;
  if (emailEnabled) {
    if (!apiKey || !from || !adminEmail) {
      emailConfigError =
        "Email configuration is incomplete (RESEND_API_KEY, SUBSCRIPTION_EMAIL_FROM, and SUBSCRIPTION_ADMIN_EMAIL are required).";
    } else if (!isValidEmailAddress(adminEmail)) {
      emailConfigError = "SUBSCRIPTION_ADMIN_EMAIL must be a valid email address.";
    }
  }

  return {
    outboxEnabled,
    emailEnabled,
    apiKey,
    from,
    adminEmail,
    intervalSeconds,
    intervalError,
    emailConfigError,
  };
}

export function verifyCronBearerToken(
  authorizationHeader: string | null,
  expectedSecret: string | undefined
): { configured: boolean; authorized: boolean } {
  const secret = trimEnvValue(expectedSecret);
  if (secret.length < 16) {
    return { configured: false, authorized: false };
  }
  if (!authorizationHeader) {
    return { configured: true, authorized: false };
  }
  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : "";
  if (!token) {
    return { configured: true, authorized: false };
  }

  const expectedDigest = createHash("sha256").update(secret).digest();
  const providedDigest = createHash("sha256").update(token).digest();
  return {
    configured: true,
    authorized: timingSafeEqual(expectedDigest, providedDigest),
  };
}

export function sanitizeSchedulerError(error: unknown): string {
  const code =
    error && typeof error === "object" && "code" in error && typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : "";
  const raw = error instanceof Error ? error.message : String(error ?? "Unknown error");
  const redacted = raw
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "postgresql://[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/\bre_[A-Za-z0-9_]+\b/g, "re_[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);

  return code ? `[${code}] ${redacted || "Scheduler error"}` : redacted || "Scheduler error";
}
