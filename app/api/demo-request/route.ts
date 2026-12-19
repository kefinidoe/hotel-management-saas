import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isDemoRequestRateLimited } from "@/lib/demo-request-rate-limit";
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

function clientKey(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  return forwarded || realIp || "unknown";
}

export async function POST(req: Request) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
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

  // Silently accept honeypot submissions without sending email.
  if (parsed.data.honeypot.trim() !== "") {
    return NextResponse.json({ ok: true }, { status: 200, headers: { "Cache-Control": "no-store" } });
  }

  if (isDemoRequestRateLimited(clientKey(req))) {
    return NextResponse.json(
      { error: "Too many demo requests from this device. Please wait a few minutes and try again." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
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
