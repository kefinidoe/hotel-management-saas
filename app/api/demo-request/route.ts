import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { limitAuthRequest } from "@/lib/auth-rate-limit";
import { readBoundedText, RequestBodyTooLarge } from "@/lib/bounded-request-body";
import { isDatabaseConfigured } from "@/lib/db-safety-guard";
import { getDemoRequestEmailConfig, sendDemoRequestEmail } from "@/lib/transactional-email";

const demoRequestSchema = z.strictObject({
  fullName: z.string().trim().min(2, "Please enter your full name.").max(120),
  businessEmail: z
    .string()
    .trim()
    .email("Please enter a valid business email address.")
    .max(180),
  hotelName: z.string().trim().min(2, "Please enter your hotel or business name.").max(160),
  phoneNumber: z.string().trim().min(7, "Please enter a valid phone number.").max(40),
  country: z.string().trim().min(2, "Please enter your country.").max(80),
  roomCount: z.number().int().min(1, "Please enter an estimated number of rooms.").max(10_000),
  message: z.string().trim().max(2000).optional().default(""),
  honeypot: z.string().max(200).optional().default(""),
});

export async function POST(req: Request) {
  let rawBody: unknown;
  try {
    rawBody = JSON.parse(await readBoundedText(req, 16 * 1024));
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) {
      return NextResponse.json(
        { error: "Request body is too large." },
        { status: 413, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Invalid request payload. Please check the form and try again." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = demoRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Please complete all required demo fields.";
    return NextResponse.json(
      { error: firstIssue },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Silently accept honeypot submissions without sending email or consuming rate budget.
  if (parsed.data.honeypot.trim() !== "") {
    return NextResponse.json({ ok: true }, { status: 200, headers: { "Cache-Control": "no-store" } });
  }

  // Fail closed when the shared PostgreSQL rate-limit store is unconfigured or unavailable.
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "Demo requests are temporarily unavailable. Please try again shortly." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const limited = await limitAuthRequest(req, "demoRequest", parsed.data.businessEmail);
  if (limited) {
    const retryAfter = limited.headers.get("Retry-After");
    const headers: Record<string, string> = { "Cache-Control": "no-store" };
    if (retryAfter) headers["Retry-After"] = retryAfter;
    if (limited.status === 429) {
      return NextResponse.json(
        { error: "Too many demo requests. Please wait a few minutes and try again." },
        { status: 429, headers }
      );
    }
    return NextResponse.json(
      { error: "Demo requests are temporarily unavailable. Please try again shortly." },
      { status: 503, headers }
    );
  }

  const emailConfig = getDemoRequestEmailConfig();
  if (!emailConfig.enabled) {
    return NextResponse.json(
      { error: "Demo email delivery is not configured yet. Please reach out directly or try again shortly." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await sendDemoRequestEmail(
    {
      fullName: parsed.data.fullName,
      businessEmail: parsed.data.businessEmail,
      hotelName: parsed.data.hotelName,
      phoneNumber: parsed.data.phoneNumber,
      country: parsed.data.country,
      roomCount: parsed.data.roomCount,
      message: parsed.data.message,
      idempotencyKey: `demo-request:${randomUUID()}`,
    },
    emailConfig
  );

  if (result.status !== "accepted") {
    console.error("Demo request email delivery failed", {
      status: result.status,
      httpStatus: result.status === "rejected" ? result.httpStatus : undefined,
    });
    return NextResponse.json(
      { error: "We could not deliver your demo request right now. Please try again in a moment." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json({ ok: true }, { status: 200, headers: { "Cache-Control": "no-store" } });
}
