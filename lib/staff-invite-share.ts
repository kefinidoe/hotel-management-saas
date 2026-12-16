import { PRODUCT_NAME } from "./brand";

const ROLE_LABELS: Record<string, string> = {
  HOTEL_OWNER: "Hotel Owner",
  HOTEL_ADMIN: "Hotel Admin",
  MANAGER: "Manager",
  RECEPTIONIST: "Receptionist",
  ACCOUNTANT: "Accountant",
  CASHIER: "Cashier",
  WAITER: "Waiter / Server",
  HOUSEKEEPER: "Housekeeper",
  TECHNICIAN: "Technician",
};

const SIMPLE_EMAIL_REGEX = /^[^\s@\r\n]+@[^\s@\r\n]+\.[^\s@\r\n]+$/;

export function formatStaffRoleLabel(role: string): string {
  const trimmed = role.trim();
  if (!trimmed) return "Staff Member";
  if (ROLE_LABELS[trimmed]) return ROLE_LABELS[trimmed];
  return trimmed
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function normalizeSafeOrigin(origin?: string | null): string | null {
  if (typeof origin !== "string") return null;
  const trimmed = origin.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function buildWorkspaceSelectUrl(origin?: string | null): string {
  const safeOrigin = normalizeSafeOrigin(origin);
  return safeOrigin ? `${safeOrigin}/select-hotel` : "/select-hotel";
}

export function buildLoginUrl(origin?: string | null): string {
  const safeOrigin = normalizeSafeOrigin(origin);
  return safeOrigin ? `${safeOrigin}/login` : "/login";
}

export function buildMailtoHref(email: string, subject: string, body: string): string | null {
  const trimmedEmail = email.trim();
  if (!SIMPLE_EMAIL_REGEX.test(trimmedEmail)) return null;
  return `mailto:${encodeURIComponent(trimmedEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export interface StaffInvitationSharePack {
  recipientName: string;
  recipientEmail: string;
  roleLabel: string;
  departmentLabel: string | null;
  hotelLabel: string;
  loginUrl: string;
  acceptUrl: string;
  subject: string;
  message: string;
  mailtoHref: string | null;
}

export function buildStaffInvitationSharePack(params: {
  staffName: string;
  staffEmail: string;
  role: string;
  department?: string | null;
  hotelName?: string | null;
  origin?: string | null;
}): StaffInvitationSharePack {
  const recipientName = params.staffName.trim() || "there";
  const recipientEmail = params.staffEmail.trim();
  const roleLabel = formatStaffRoleLabel(params.role);
  const departmentLabel = params.department?.trim() || null;
  const hotelLabel = params.hotelName?.trim() || `this ${PRODUCT_NAME} workspace`;
  const loginUrl = buildLoginUrl(params.origin);
  const acceptUrl = buildWorkspaceSelectUrl(params.origin);
  const deptPhrase = departmentLabel ? ` (${departmentLabel})` : "";
  const accountHint = recipientEmail ? ` (${recipientEmail})` : "";

  const subject = `Invitation to join ${hotelLabel} on ${PRODUCT_NAME}`;
  const message = [
    `Hi ${recipientName},`,
    "",
    `You have been invited to join ${hotelLabel} as ${roleLabel}${deptPhrase} on ${PRODUCT_NAME}.`,
    "",
    "How to accept (valid for 7 days):",
    `1. Sign in with your existing account${accountHint} at ${loginUrl}`,
    `2. Open ${acceptUrl} (or click Switch hotel workspace in the top bar)`,
    `3. Under "Pending invitations", select Accept for ${hotelLabel}`,
  ].join("\n");

  return {
    recipientName,
    recipientEmail,
    roleLabel,
    departmentLabel,
    hotelLabel,
    loginUrl,
    acceptUrl,
    subject,
    message,
    mailtoHref: buildMailtoHref(recipientEmail, subject, message),
  };
}
