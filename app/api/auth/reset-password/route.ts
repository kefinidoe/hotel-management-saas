import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { readBoundedText, RequestBodyTooLarge } from "@/lib/bounded-request-body";
import { getClientIp, UNKNOWN_CLIENT_IP } from "@/lib/client-ip";
import { isDatabaseConfigured } from "@/lib/db-safety-guard";
import { passwordProblem } from "@/lib/password";
import {
  matchesPasswordFingerprint,
  parsePasswordResetToken,
} from "@/lib/password-reset";
import { isSameOriginRequest } from "@/lib/request-origin";

export async function GET(req: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      {
        valid: false,
        error: "DATABASE_UNAVAILABLE",
        message: "Password reset is unavailable while the database is not configured.",
      },
      { status: 503 }
    );
  }

  const token = new URL(req.url).searchParams.get("token")?.trim() ?? "";
  const parsed = parsePasswordResetToken(token);
  if (!parsed) {
    return NextResponse.json({ valid: false });
  }

  try {
    const { prisma } = await import("@/lib/prisma");
    const user = await prisma.user.findUnique({
      where: { id: parsed.userId },
      select: { id: true, isActive: true, passwordHash: true },
    });

    const valid = Boolean(
      user &&
        user.isActive &&
        matchesPasswordFingerprint(user.passwordHash, parsed.fingerprint)
    );
    return NextResponse.json({ valid });
  } catch (error) {
    console.error("Error verifying reset token:", error);
    return NextResponse.json({ valid: false }, { status: 500 });
  }
}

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

  const token =
    body && typeof body === "object" && "token" in body && typeof body.token === "string"
      ? body.token.trim()
      : "";
  const newPassword =
    body &&
    typeof body === "object" &&
    "newPassword" in body &&
    typeof body.newPassword === "string"
      ? body.newPassword
      : "";

  if (!token || token.length > 512) {
    return NextResponse.json(
      { error: "A valid password reset token is required." },
      { status: 400 }
    );
  }

  const problem = passwordProblem(newPassword);
  if (problem) {
    return NextResponse.json({ error: problem }, { status: 400 });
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

  const parsed = parsePasswordResetToken(token);
  const { limitAuthRequest } = await import("@/lib/auth-rate-limit");
  const limited = await limitAuthRequest(
    req,
    "passwordResetConfirm",
    parsed?.userId ?? "<invalid-reset-token>"
  );
  if (limited) return limited;

  if (!parsed) {
    return NextResponse.json(
      { error: "This password reset link is invalid or has expired." },
      { status: 400 }
    );
  }

  try {
    const { prisma } = await import("@/lib/prisma");
    const { recordAudit } = await import("@/lib/audit");

    const user = await prisma.user.findUnique({
      where: { id: parsed.userId },
      select: {
        id: true,
        isActive: true,
        passwordHash: true,
        memberships: {
          where: { status: "ACTIVE" },
          select: { hotelId: true },
        },
      },
    });

    if (
      !user ||
      !user.isActive ||
      !matchesPasswordFingerprint(user.passwordHash, parsed.fingerprint)
    ) {
      return NextResponse.json(
        { error: "This password reset link is invalid or has already been used." },
        { status: 400 }
      );
    }

    const sameAsCurrent = await bcrypt.compare(newPassword, user.passwordHash);
    if (sameAsCurrent) {
      return NextResponse.json(
        { error: "The new password must be different from the current one." },
        { status: 400 }
      );
    }

    const nextHash = await bcrypt.hash(newPassword, 10);
    const updated = await prisma.user.updateMany({
      where: {
        id: user.id,
        isActive: true,
        passwordHash: user.passwordHash,
      },
      data: { passwordHash: nextHash },
    });

    if (updated.count !== 1) {
      return NextResponse.json(
        { error: "This password reset link is no longer valid. Please request a new one." },
        { status: 409 }
      );
    }

    const clientIp = getClientIp(req);
    const ipAddress = clientIp === UNKNOWN_CLIENT_IP ? null : clientIp;

    await Promise.all(
      user.memberships.map((membership) =>
        recordAudit(
          {
            hotelId: membership.hotelId,
            userId: user.id,
            action: "PASSWORD_RESET_COMPLETED",
            entity: "User",
            entityId: user.id,
            metadata: { method: "EMAIL_TOKEN" },
            ipAddress,
          },
          prisma
        )
      )
    );

    return NextResponse.json({
      ok: true,
      message: "Your password has been updated. You can now sign in with your new password.",
    });
  } catch (error) {
    console.error("Password reset completion error:", error);
    return NextResponse.json(
      { error: "Could not reset password. Please try again." },
      { status: 500 }
    );
  }
}
