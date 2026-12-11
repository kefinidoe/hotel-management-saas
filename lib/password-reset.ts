import { createHmac, timingSafeEqual } from "node:crypto";

export const PASSWORD_RESET_TTL_SECONDS = 15 * 60;
export const PASSWORD_RESET_TTL_MINUTES = 15;

export function getAuthSecret(): string | null {
  const raw = process.env.NEXTAUTH_SECRET;
  if (!raw) return null;
  const cleaned = raw
    .replace(/^NEXTAUTH_SECRET\s*=\s*/i, "")
    .replace(/^["']+|["']+$/g, "")
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

function safeEqualUtf8(left: string, right: string): boolean {
  const leftBuf = Buffer.from(left, "utf8");
  const rightBuf = Buffer.from(right, "utf8");
  if (leftBuf.length !== rightBuf.length) return false;
  return timingSafeEqual(leftBuf, rightBuf);
}

export function passwordFingerprint(passwordHash: string, secret: string): string {
  return createHmac("sha256", secret)
    .update("pwd-reset-fp\0")
    .update(passwordHash)
    .digest("hex")
    .slice(0, 32);
}

function signPayload(payloadB64: string, secret: string): string {
  return createHmac("sha256", secret)
    .update("pwd-reset-v1\0")
    .update(payloadB64)
    .digest("base64url");
}

export function createPasswordResetToken(input: {
  userId: string;
  passwordHash: string;
  nowMs?: number;
}): string | null {
  const secret = getAuthSecret();
  if (!secret) return null;
  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);
  const payload = {
    v: 1,
    sub: input.userId,
    exp: nowSec + PASSWORD_RESET_TTL_SECONDS,
    fp: passwordFingerprint(input.passwordHash, secret),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signPayload(payloadB64, secret);
  return `${payloadB64}.${signature}`;
}

export type ParsedPasswordResetToken = {
  userId: string;
  expiresAt: number;
  fingerprint: string;
};

export function parsePasswordResetToken(
  token: string,
  nowMs?: number
): ParsedPasswordResetToken | null {
  if (typeof token !== "string" || token.length < 20 || token.length > 512) {
    return null;
  }
  const secret = getAuthSecret();
  if (!secret) return null;

  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0 || dotIndex !== token.lastIndexOf(".")) {
    return null;
  }

  const payloadB64 = token.slice(0, dotIndex);
  const providedSig = token.slice(dotIndex + 1);
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = signPayload(payloadB64, secret);
  if (!safeEqualUtf8(providedSig, expectedSig)) {
    return null;
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
    return null;
  }
  const record = decoded as Record<string, unknown>;
  const nowSec = Math.floor((nowMs ?? Date.now()) / 1000);

  if (
    record.v !== 1 ||
    typeof record.sub !== "string" ||
    !record.sub.trim() ||
    typeof record.exp !== "number" ||
    !Number.isInteger(record.exp) ||
    record.exp <= nowSec ||
    typeof record.fp !== "string" ||
    !/^[a-f0-9]{32}$/.test(record.fp)
  ) {
    return null;
  }

  return {
    userId: record.sub,
    expiresAt: record.exp,
    fingerprint: record.fp,
  };
}

export function matchesPasswordFingerprint(
  passwordHash: string,
  expectedFingerprint: string
): boolean {
  const secret = getAuthSecret();
  if (!secret) return false;
  const actual = passwordFingerprint(passwordHash, secret);
  return safeEqualUtf8(actual, expectedFingerprint);
}
