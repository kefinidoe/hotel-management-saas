import { BRAND_COLORS, PRODUCT_NAME } from "@/lib/brand";
import type { ResendResult } from "@/lib/subscription-email/resend-core";

function readTrimmedEnv(name: string): string {
  return (process.env[name] ?? "").replace(/^["']+|["']+$/g, "").trim();
}

export function getTransactionalEmailConfig(): {
  enabled: boolean;
  apiKey: string;
  from: string;
} {
  const apiKey = readTrimmedEnv("RESEND_API_KEY");
  const from = readTrimmedEnv("AUTH_EMAIL_FROM") || readTrimmedEnv("SUBSCRIPTION_EMAIL_FROM");
  return {
    enabled: Boolean(apiKey && from),
    apiKey,
    from,
  };
}

export function getCanonicalBaseUrl(): string | null {
  const raw = readTrimmedEnv("NEXTAUTH_URL")
    .replace(/^NEXTAUTH_URL\s*=\s*/i, "")
    .replace(/^["']+|["']+$/g, "")
    .replace(/\/+$/, "")
    .trim();
  const candidate = raw || (process.env.NODE_ENV === "production" ? "" : "http://localhost:3000");
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function buildPasswordResetUrl(token: string): string | null {
  const origin = getCanonicalBaseUrl();
  if (!origin) return null;
  const url = new URL("/reset-password", origin);
  url.searchParams.set("token", token);
  return url.toString();
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function sendPasswordResetEmail(
  input: {
    to: string;
    recipientName: string;
    resetUrl: string;
    expiresInMinutes: number;
    idempotencyKey: string;
  },
  config = getTransactionalEmailConfig(),
  send: typeof fetch = fetch
): Promise<ResendResult> {
  if (!config.enabled) return { status: "disabled" };
  if (
    !input.to.trim() ||
    /[\r\n]/.test(input.to) ||
    !/^[A-Za-z0-9/_:-]{1,256}$/.test(input.idempotencyKey)
  ) {
    throw new Error("Invalid password reset email request.");
  }

  let parsedResetUrl: URL;
  try {
    parsedResetUrl = new URL(input.resetUrl);
  } catch {
    throw new Error("Invalid reset URL.");
  }
  if (parsedResetUrl.protocol !== "http:" && parsedResetUrl.protocol !== "https:") {
    throw new Error("Invalid reset URL protocol.");
  }

  const safeName = input.recipientName.trim() || "there";
  const subject = `Reset your ${PRODUCT_NAME} password`;
  const text = [
    `Hello ${safeName},`,
    "",
    `We received a request to reset the password for your ${PRODUCT_NAME} account.`,
    `Use the link below within ${input.expiresInMinutes} minutes to set a new password:`,
    "",
    parsedResetUrl.toString(),
    "",
    "This link can only be used once. If you did not request a password reset, you can safely ignore this message.",
  ].join("\n");

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: ${BRAND_COLORS.ivory}; padding: 32px 16px; color: #1a1d1a;">
      <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border: 1px solid #e4e2dc; border-radius: 16px; overflow: hidden;">
        <div style="background: ${BRAND_COLORS.navy}; padding: 20px 24px; border-bottom: 3px solid ${BRAND_COLORS.accent};">
          <p style="margin: 0; font-size: 16px; font-weight: 700; color: #ffffff;">${escapeHtml(PRODUCT_NAME)}</p>
          <p style="margin: 4px 0 0; font-size: 12px; color: #f6e7cb;">Account Recovery</p>
        </div>
        <div style="padding: 24px;">
          <p style="margin: 0 0 12px; font-size: 15px;">Hello ${escapeHtml(safeName)},</p>
          <p style="margin: 0 0 18px; font-size: 14px; line-height: 1.6; color: #474b45;">
            We received a request to reset the password for your ${escapeHtml(PRODUCT_NAME)} account. This link expires in ${input.expiresInMinutes} minutes and works only once.
          </p>
          <p style="margin: 0 0 22px;">
            <a href="${escapeHtml(parsedResetUrl.toString())}" style="display: inline-block; background: ${BRAND_COLORS.primary}; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 20px; border-radius: 10px;">
              Reset Password
            </a>
          </p>
          <p style="margin: 0; font-size: 12px; line-height: 1.5; color: #6c7069;">
            If you did not request this change, you can safely ignore this email. Your existing password remains unchanged.
          </p>
        </div>
      </div>
    </div>
  `.trim();

  let response: Response;
  try {
    response = await send("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        from: config.from,
        to: [input.to.trim()],
        subject,
        text,
        html,
      }),
    });
  } catch {
    return { status: "unknown" };
  }

  if (response.status >= 500 || response.status === 409) return { status: "unknown" };
  if (!response.ok) return { status: "rejected", httpStatus: response.status };

  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object" && "id" in body && typeof body.id === "string" && body.id.trim()) {
      return { status: "accepted", providerId: body.id };
    }
  } catch {
    // Unknown body shape on 2xx
  }
  return { status: "unknown" };
}

const SIMPLE_EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function getDemoRequestEmailConfig(): {
  enabled: boolean;
  apiKey: string;
  from: string;
  to: string;
} {
  const base = getTransactionalEmailConfig();
  const to = readTrimmedEnv("DEMO_REQUEST_EMAIL") || readTrimmedEnv("SUBSCRIPTION_ADMIN_EMAIL");
  return {
    enabled: Boolean(base.enabled && to && !/[\r\n]/.test(to) && SIMPLE_EMAIL_RE.test(to)),
    apiKey: base.apiKey,
    from: base.from,
    to,
  };
}

export async function sendDemoRequestEmail(
  input: {
    fullName: string;
    businessEmail: string;
    hotelName: string;
    phoneNumber: string;
    country: string;
    roomCount: number;
    message: string;
    idempotencyKey: string;
  },
  config = getDemoRequestEmailConfig(),
  send: typeof fetch = fetch
): Promise<ResendResult> {
  if (!config.enabled) return { status: "disabled" };
  const cleanHeader = (value: string) => value.replace(/[\r\n]+/g, " ").trim();
  const safeRecipient = cleanHeader(config.to);
  const safeReplyTo = cleanHeader(input.businessEmail);
  const safeHotel = cleanHeader(input.hotelName);
  const safeName = cleanHeader(input.fullName);
  const safePhone = cleanHeader(input.phoneNumber);
  const safeCountry = cleanHeader(input.country);
  const safeMessage = input.message.trim();

  if (
    !safeRecipient ||
    !safeReplyTo ||
    !/^[A-Za-z0-9/_:-]{1,256}$/.test(input.idempotencyKey)
  ) {
    throw new Error("Invalid demo request email parameters.");
  }

  const subject = `New ${PRODUCT_NAME} Demo Request — ${safeHotel} (${input.roomCount} rooms)`;
  const text = [
    `New demo request received from the ${PRODUCT_NAME} website:`,
    "",
    `Name: ${safeName}`,
    `Business Email: ${safeReplyTo}`,
    `Hotel / Property: ${safeHotel}`,
    `Phone: ${safePhone}`,
    `Country: ${safeCountry}`,
    `Estimated Rooms: ${input.roomCount}`,
    ...(safeMessage ? ["", "Message:", safeMessage] : []),
    "",
    "Reply directly to this email to follow up with the prospect.",
  ].join("\n");

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: ${BRAND_COLORS.ivory}; padding: 32px 16px; color: #1a1d1a;">
      <div style="max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e4e2dc; border-radius: 16px; overflow: hidden;">
        <div style="background: ${BRAND_COLORS.navy}; padding: 20px 24px; border-bottom: 3px solid ${BRAND_COLORS.accent};">
          <p style="margin: 0; font-size: 16px; font-weight: 700; color: #ffffff;">${escapeHtml(PRODUCT_NAME)}</p>
          <p style="margin: 4px 0 0; font-size: 12px; color: #f6e7cb;">New Demo Request</p>
        </div>
        <div style="padding: 24px;">
          <p style="margin: 0 0 16px; font-size: 15px; font-weight: 600;">${escapeHtml(safeHotel)} (${input.roomCount} rooms)</p>
          <table style="width: 100%; border-collapse: collapse; font-size: 14px; color: #1a1d1a;">
            <tr><td style="padding: 6px 0; color: #5e635e; width: 140px;">Contact Name</td><td style="padding: 6px 0; font-weight: 600;">${escapeHtml(safeName)}</td></tr>
            <tr><td style="padding: 6px 0; color: #5e635e;">Business Email</td><td style="padding: 6px 0;">${escapeHtml(safeReplyTo)}</td></tr>
            <tr><td style="padding: 6px 0; color: #5e635e;">Phone Number</td><td style="padding: 6px 0;">${escapeHtml(safePhone)}</td></tr>
            <tr><td style="padding: 6px 0; color: #5e635e;">Country</td><td style="padding: 6px 0;">${escapeHtml(safeCountry)}</td></tr>
            <tr><td style="padding: 6px 0; color: #5e635e;">Estimated Rooms</td><td style="padding: 6px 0; font-weight: 600;">${input.roomCount}</td></tr>
          </table>
          ${safeMessage ? `<div style="margin-top: 16px; padding: 12px 14px; background: #faf9f6; border: 1px solid #e4e2dc; border-radius: 10px; font-size: 13px; line-height: 1.6; white-space: pre-wrap;">${escapeHtml(safeMessage)}</div>` : ""}
          <p style="margin: 18px 0 0; font-size: 12px; color: #6c7069;">
            Hit Reply to respond directly to ${escapeHtml(safeName)} (${escapeHtml(safeReplyTo)}).
          </p>
        </div>
      </div>
    </div>
  `.trim();

  let response: Response;
  try {
    response = await send("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        from: config.from,
        to: [safeRecipient],
        reply_to: safeReplyTo,
        subject,
        text,
        html,
      }),
    });
  } catch {
    return { status: "unknown" };
  }

  if (response.status >= 500 || response.status === 409) return { status: "unknown" };
  if (!response.ok) return { status: "rejected", httpStatus: response.status };

  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object" && "id" in body && typeof body.id === "string" && body.id.trim()) {
      return { status: "accepted", providerId: body.id };
    }
  } catch {
    // Unknown body shape on 2xx
  }
  return { status: "unknown" };
}

export function getNewHotelAdminEmailConfig(): {
  enabled: boolean;
  apiKey: string;
  from: string;
  to: string;
} {
  const base = getTransactionalEmailConfig();
  const to = readTrimmedEnv("SUBSCRIPTION_ADMIN_EMAIL") || readTrimmedEnv("DEMO_REQUEST_EMAIL");
  return {
    enabled: Boolean(base.enabled && to && !/[\r\n]/.test(to) && SIMPLE_EMAIL_RE.test(to)),
    apiKey: base.apiKey,
    from: base.from,
    to,
  };
}

export async function sendNewHotelOnboardedEmail(
  input: {
    hotelId: string;
    hotelName: string;
    hotelSlug: string;
    ownerName: string;
    ownerEmail: string;
    hotelEmail?: string | null;
    phone?: string | null;
    address?: string | null;
    currency: string;
    timezone: string;
    planId: string;
    trialEndsAt: string | null;
    idempotencyKey: string;
  },
  config = getNewHotelAdminEmailConfig(),
  send: typeof fetch = fetch
): Promise<ResendResult> {
  if (!config.enabled) return { status: "disabled" };

  const cleanHeader = (value: string) => value.replace(/[\r\n]+/g, " ").trim();
  const safeRecipient = cleanHeader(config.to);
  const safeHotel = cleanHeader(input.hotelName);
  const safeSlug = cleanHeader(input.hotelSlug);
  const safeOwnerName = cleanHeader(input.ownerName) || "Hotel Owner";
  const safeOwnerEmail = cleanHeader(input.ownerEmail);
  const safeHotelEmail = input.hotelEmail ? cleanHeader(input.hotelEmail) : "";
  const safePhone = input.phone ? cleanHeader(input.phone) : "";
  const safeAddress = input.address ? cleanHeader(input.address) : "";
  const safeCurrency = cleanHeader(input.currency);
  const safeTimezone = cleanHeader(input.timezone);
  const safePlan = cleanHeader(input.planId);
  const safeTrialEnds = input.trialEndsAt
    ? input.trialEndsAt.slice(0, 10)
    : "Not set";
  const safeReplyTo =
    safeOwnerEmail && SIMPLE_EMAIL_RE.test(safeOwnerEmail) ? safeOwnerEmail : undefined;

  if (!safeRecipient || !safeHotel || !/^[A-Za-z0-9/_:-]{1,256}$/.test(input.idempotencyKey)) {
    throw new Error("Invalid new hotel onboarding email parameters.");
  }

  const baseUrl = getCanonicalBaseUrl();
  const adminUrl = baseUrl ? new URL("/platform/hotels", baseUrl).toString() : null;

  const subject = `New ${PRODUCT_NAME} Client — ${safeHotel}`;
  const text = [
    `A new hotel workspace was just onboarded on ${PRODUCT_NAME}:`,
    "",
    `Hotel Name: ${safeHotel}`,
    `Workspace Slug: ${safeSlug}`,
    `Owner Name: ${safeOwnerName}`,
    ...(safeOwnerEmail ? [`Owner Email: ${safeOwnerEmail}`] : []),
    ...(safeHotelEmail ? [`Property Email: ${safeHotelEmail}`] : []),
    ...(safePhone ? [`Phone: ${safePhone}`] : []),
    ...(safeAddress ? [`Address: ${safeAddress}`] : []),
    `Currency: ${safeCurrency}`,
    `Timezone: ${safeTimezone}`,
    `Initial Plan: ${safePlan} (30-day free trial)`,
    `Trial Ends: ${safeTrialEnds}`,
    `Hotel ID: ${input.hotelId}`,
    ...(adminUrl ? ["", `Review in Platform Admin: ${adminUrl}`] : []),
    ...(safeReplyTo ? ["", "Reply directly to this email to welcome the owner."] : []),
  ].join("\n");

  const rows: Array<[string, string, boolean?]> = [
    ["Owner Name", safeOwnerName, true],
    ...(safeOwnerEmail ? ([["Owner Email", safeOwnerEmail]] as Array<[string, string]>) : []),
    ...(safeHotelEmail ? ([["Property Email", safeHotelEmail]] as Array<[string, string]>) : []),
    ...(safePhone ? ([["Phone", safePhone]] as Array<[string, string]>) : []),
    ...(safeAddress ? ([["Address", safeAddress]] as Array<[string, string]>) : []),
    ["Workspace Slug", safeSlug],
    ["Currency / Timezone", `${safeCurrency} · ${safeTimezone}`],
    ["Initial Plan", `${safePlan} (30-day trial)`, true],
    ["Trial Ends", safeTrialEnds],
  ];

  const rowsHtml = rows
    .map(
      ([label, value, bold]) =>
        `<tr><td style="padding: 6px 0; color: #5e635e; width: 150px;">${escapeHtml(label)}</td><td style="padding: 6px 0;${bold ? " font-weight: 600;" : ""}">${escapeHtml(value)}</td></tr>`
    )
    .join("");

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: ${BRAND_COLORS.ivory}; padding: 32px 16px; color: #1a1d1a;">
      <div style="max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e4e2dc; border-radius: 16px; overflow: hidden;">
        <div style="background: ${BRAND_COLORS.navy}; padding: 20px 24px; border-bottom: 3px solid ${BRAND_COLORS.accent};">
          <p style="margin: 0; font-size: 16px; font-weight: 700; color: #ffffff;">${escapeHtml(PRODUCT_NAME)}</p>
          <p style="margin: 4px 0 0; font-size: 12px; color: #f6e7cb;">New Client Onboarded</p>
        </div>
        <div style="padding: 24px;">
          <p style="margin: 0 0 16px; font-size: 16px; font-weight: 700;">${escapeHtml(safeHotel)}</p>
          <table style="width: 100%; border-collapse: collapse; font-size: 14px; color: #1a1d1a;">
            ${rowsHtml}
          </table>
          ${
            adminUrl
              ? `<p style="margin: 22px 0 0;">
            <a href="${escapeHtml(adminUrl)}" style="display: inline-block; background: ${BRAND_COLORS.primary}; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 18px; border-radius: 10px;">
              Open Platform Admin
            </a>
          </p>`
              : ""
          }
          ${
            safeReplyTo
              ? `<p style="margin: 16px 0 0; font-size: 12px; color: #6c7069;">
            Hit Reply to welcome ${escapeHtml(safeOwnerName)} (${escapeHtml(safeReplyTo)}).
          </p>`
              : ""
          }
        </div>
      </div>
    </div>
  `.trim();

  let response: Response;
  try {
    response = await send("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        from: config.from,
        to: [safeRecipient],
        ...(safeReplyTo ? { reply_to: safeReplyTo } : {}),
        subject,
        text,
        html,
      }),
    });
  } catch {
    return { status: "unknown" };
  }

  if (response.status >= 500 || response.status === 409) return { status: "unknown" };
  if (!response.ok) return { status: "rejected", httpStatus: response.status };

  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object" && "id" in body && typeof body.id === "string" && body.id.trim()) {
      return { status: "accepted", providerId: body.id };
    }
  } catch {
    // Unknown body shape on 2xx
  }

  return { status: "unknown" };
}
