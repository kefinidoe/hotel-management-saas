import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { readBoundedText, RequestBodyTooLarge } from "@/lib/bounded-request-body";
import { isDatabaseConfigured } from "@/lib/db-safety-guard";
import { isSameOriginRequest } from "@/lib/request-origin";
import {
  createPasswordResetToken,
  getAuthSecret,
  PASSWORD_RESET_TTL_MINUTES,
} from "@/lib/password-reset";
import {
  buildPasswordResetUrl,
  getCanonicalBaseUrl,
  getTransactionalEmailConfig,
  sendPasswordResetEmail,
} from "@/lib/transactional-email";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NEUTRAL_MESSAGE =
  "If an active account matches that email address, a password reset link has been sent.";

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: "CSRF_ORIGIN_INVALID", message: "Cross-origin request rejected." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(await readBoundedText(req, 16 * 1024));
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) {
      return NextResponse.json({ error: "Request body too large." }, { status: 413 });
    }
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const rawEmail =
    body && typeof body === "object" && "email" in body && typeof body.email === "string"
      ? body.email
      : "";
  const email = rawEmail.trim().toLowerCase();

  if (!email || !EMAIL_REGEX.test(email) || email.length > 150) {
    return NextResponse.json(
      { error: "A valid email address is required." },
      { status: 400 }
    );
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      {
        error: "DATABASE_UNAVAILABLE",
        message: "Password reset is unavailable while the database is not configured.",
      },
      { status: 503 }
    );
  }

  const emailConfig = getTransactionalEmailConfig();
  if (!getAuthSecret() || !emailConfig.enabled || !getCanonicalBaseUrl()) {
    return NextResponse.json(
      {
        error: "EMAIL_DELIVERY_UNAVAILABLE",
        message:
          "Self-service password reset email is not configured on this server yet. Contact your administrator for assistance.",
      },
      { status: 503 }
    );
  }

  const { limitAuthRequest } = await import("@/lib/auth-rate-limit");
  const limited = await limitAuthRequest(req, "passwordResetRequest", email);
  if (limited) return limited;

  try {
    const { prisma } = await import("@/lib/prisma");
    const user = await prisma.user.findFirst({
      where: {
        email: { equals: email, mode: "insensitive" },
      },
      select: {
        id: true,
        name: true,
        email: true,
        isActive: true,
        passwordHash: true,
      },
    });

    if (user && user.isActive) {
      const token = createPasswordResetToken({
        userId: user.id,
        passwordHash: user.passwordHash,
      });
      const resetUrl = token ? buildPasswordResetUrl(token) : null;

      if (token && resetUrl) {
        const idempotencyKey = `pwd-reset-${createHash("sha256")
          .update(token)
          .digest("hex")
          .slice(0, 32)}`;

        const result = await sendPasswordResetEmail(
          {
            to: user.email,
            recipientName: user.name,
            resetUrl,
            expiresInMinutes: PASSWORD_RESET_TTL_MINUTES,
            idempotencyKey,
          },
          emailConfig
        );

        if (result.status === "rejected" || result.status === "unknown") {
          console.error("Password reset email dispatch did not confirm acceptance:", {
            status: result.status,
            httpStatus: result.status === "rejected" ? result.httpStatus : undefined,
          });
        }
      }
    }

    return NextResponse.json({
      ok: true,
      message: NEUTRAL_MESSAGE,
    });
  } catch (error) {
    console.error("Password reset request error:", error);
    return NextResponse.json(
      { error: "Could not process password reset request. Please try again." },
      { status: 500 }
    );
  }
}
