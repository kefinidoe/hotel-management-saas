import type { Metadata } from "next";
import { PRODUCT_DESCRIPTION, PRODUCT_NAME } from "@/lib/brand";

const DEFAULT_APP_URL = "http://localhost:3000";

function cleanUrlValue(raw?: string): string {
  if (!raw) return "";
  return raw
    .replace(/^(?:APP_URL|NEXTAUTH_URL)\s*=\s*/i, "")
    .replace(/^["']+|["']+$/g, "")
    .trim();
}

export function getAppBaseUrl(): string {
  const candidates = [process.env.APP_URL, process.env.NEXTAUTH_URL];
  for (const candidate of candidates) {
    const cleaned = cleanUrlValue(candidate);
    if (!cleaned) continue;
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {
      // Ignore invalid URL strings and fall back safely.
    }
  }
  return DEFAULT_APP_URL;
}

export function getAppMetadataBase(): URL {
  return new URL(getAppBaseUrl());
}

export const SEO_TITLE = `${PRODUCT_NAME} — Hotel Operations & Property Management`;
export const SEO_DESCRIPTION =
  "Connected hotel property management for front desk check-ins, reservations, housekeeping, guest folios, inventory, restaurant POS, and multi-role staff operations.";

export const SEO_KEYWORDS = [
  "hotel management software",
  "property management system",
  "hotel front desk software",
  "hotel folio billing",
  "housekeeping management",
  "hotel inventory software",
  "hospitality operations platform",
];

export const NO_INDEX_ROBOTS: NonNullable<Metadata["robots"]> = {
  index: false,
  follow: false,
  nocache: true,
};

export const PUBLIC_SITEMAP_PATHS = [
  { path: "/login", changeFrequency: "weekly" as const, priority: 1.0 },
  { path: "/register", changeFrequency: "monthly" as const, priority: 0.8 },
  { path: "/privacy", changeFrequency: "yearly" as const, priority: 0.4 },
  { path: "/terms", changeFrequency: "yearly" as const, priority: 0.4 },
];

export function buildSoftwareApplicationJsonLd(baseUrl = getAppBaseUrl()) {
  const origin = (() => {
    try {
      return new URL(baseUrl).origin;
    } catch {
      return DEFAULT_APP_URL;
    }
  })();

  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: PRODUCT_NAME,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description: PRODUCT_DESCRIPTION || SEO_DESCRIPTION,
    url: origin,
    image: new URL("/images/hospitality-interior.jpg", origin).toString(),
    featureList: [
      "Reservations and Front Desk Board",
      "Room Availability and Housekeeping Workflows",
      "Guest Folios, Invoices, and Multi-Currency Payments",
      "Restaurant POS and Recipe Inventory Tracking",
      "Role-Based Staff Permissions and Audit Trails",
    ],
  };
}

export function serializeJsonLd(payload: unknown): string {
  return JSON.stringify(payload).replace(/</g, "\\u003c");
}
