import type { Metadata } from "next";
import { PRODUCT_DESCRIPTION, PRODUCT_NAME } from "@/lib/brand";
import { pricingConfig } from "@/components/landing/config/pricing";
import { siteConfig } from "@/components/landing/config/site";

const DEFAULT_APP_URL = "http://localhost:3000";

function cleanUrlValue(raw?: string): string {
  if (!raw) return "";
  return raw
    .replace(/^(?:APP_URL|NEXTAUTH_URL)\s*=\s*/i, "")
    .replace(/^["']+|["']+$/g, "")
    .trim();
}

function normalizeOrigin(baseUrl: string): string {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return DEFAULT_APP_URL;
  }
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

export const SEO_TITLE = `${PRODUCT_NAME} — Hotel & Lodge Management Software`;
export const SEO_DESCRIPTION =
  "All-in-one hotel, lodge, and resort management system for reservations, front desk folios, housekeeping, restaurant POS, inventory, and staff roles.";

export const SEO_KEYWORDS = [
  "hotel management software",
  "hotel management system",
  "lodge management software",
  "lodge management system",
  "resort management software",
  "property management system",
  "hotel PMS",
  "boutique hotel software",
  "guest house management software",
  "safari camp management software",
  "hotel software Kenya",
  "hotel management system East Africa",
  "hospitality software Africa",
  "hotel front desk software",
  "hotel folio billing",
  "housekeeping management software",
  "restaurant POS charge to room",
  "hotel inventory and recipe software",
  "hospitality operations platform",
  "Imarisha Lodge System",
];

export const NO_INDEX_ROBOTS: NonNullable<Metadata["robots"]> = {
  index: false,
  follow: false,
  nocache: true,
};

export const PUBLIC_ROBOTS_ALLOW_PATHS = [
  "/",
  "/guide",
  "/login",
  "/register",
  "/privacy",
  "/terms",
  "/llms.txt",
  "/llms-full.txt",
];

export const PRIVATE_ROBOTS_DISALLOW_PATHS = [
  "/api/",
  "/dashboard/",
  "/platform/",
  "/access",
  "/onboarding",
  "/select-hotel",
  "/forgot-password",
  "/reset-password",
];

export const AI_SEARCH_CRAWLERS = [
  "OAI-SearchBot",
  "GPTBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-Web",
  "PerplexityBot",
  "Google-Extended",
  "Applebot-Extended",
  "meta-externalagent",
  "Bingbot",
  "DuckDuckBot",
];

export const PUBLIC_SITEMAP_PATHS = [
  { path: "/", changeFrequency: "weekly" as const, priority: 1.0 },
  { path: "/guide", changeFrequency: "monthly" as const, priority: 0.9 },
  { path: "/login", changeFrequency: "monthly" as const, priority: 0.6 },
  { path: "/register", changeFrequency: "monthly" as const, priority: 0.5 },
  { path: "/privacy", changeFrequency: "yearly" as const, priority: 0.3 },
  { path: "/terms", changeFrequency: "yearly" as const, priority: 0.3 },
];

export const FEATURE_LIST = [
  "Reservations and Front Desk Check-In/Check-Out Board",
  "Room Availability, Room Types, and Modular Meal-Plan Pricing (RO, BB, HB, FB)",
  "Open and Closed Guest Folios, Invoices, and Multi-Currency Payments",
  "4-Stage Housekeeping Kanban (Needs Cleaning, Cleaning, Inspection, Ready)",
  "Restaurant POS with Pay Now and Charge to Room Settlement",
  "5-Tab Inventory, Recipes, Purchases, and Wastage Tracking",
  "4-Stage Maintenance Ticketing and Out-of-Order Room Holds",
  "Property Expenses and Exportable Excel, PDF, and CSV Reports",
  "9 Role-Based Staff Permissions and Append-Only Audit Trail",
  "Installable Progressive Web App (PWA) for Desktop and Mobile",
];

function getPublishedUsdMonthlyPrices(): number[] {
  return pricingConfig.bands
    .map((band) => band.monthlyPriceUsd)
    .filter((price): price is number => typeof price === "number");
}

function getOrganizationNode(origin: string) {
  return {
    "@type": "Organization",
    "@id": `${origin}/#organization`,
    name: PRODUCT_NAME,
    alternateName: ["Imarisha", "Imarisha Lodge PMS"],
    url: origin,
    logo: {
      "@type": "ImageObject",
      url: new URL("/icon-512.png", origin).toString(),
      width: 512,
      height: 512,
    },
    description: SEO_DESCRIPTION,
    email: siteConfig.contactEmail,
    areaServed: ["Kenya", "East Africa", "Africa", "Worldwide"],
    contactPoint: [
      {
        "@type": "ContactPoint",
        contactType: "sales",
        email: siteConfig.contactEmail,
        telephone: `+${siteConfig.whatsappNumber}`,
        url: siteConfig.whatsappHref,
        availableLanguage: ["English"],
      },
    ],
  };
}

function getWebSiteNode(origin: string) {
  return {
    "@type": "WebSite",
    "@id": `${origin}/#website`,
    name: PRODUCT_NAME,
    alternateName: "Imarisha Lodge PMS",
    url: origin,
    description: SEO_DESCRIPTION,
    inLanguage: "en",
    publisher: { "@id": `${origin}/#organization` },
  };
}

function getSoftwareApplicationNode(origin: string) {
  const usdMonthlyPrices = getPublishedUsdMonthlyPrices();
  const lowPrice = usdMonthlyPrices.length ? Math.min(...usdMonthlyPrices) : 28;
  const highPrice = usdMonthlyPrices.length ? Math.max(...usdMonthlyPrices) : 224;

  return {
    "@type": "SoftwareApplication",
    "@id": `${origin}/#software`,
    name: PRODUCT_NAME,
    alternateName: [
      "Imarisha",
      "Imarisha PMS",
      "Imarisha Hotel Management System",
    ],
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Hotel & Lodge Property Management System (PMS)",
    operatingSystem: "Web, Android, iOS (Progressive Web App)",
    inLanguage: "en",
    description: PRODUCT_DESCRIPTION || SEO_DESCRIPTION,
    url: origin,
    image: new URL("/images/hospitality-interior.jpg", origin).toString(),
    screenshot: new URL("/og-image.jpg?v=2", origin).toString(),
    areaServed: ["Kenya", "East Africa", "Africa", "Worldwide"],
    audience: {
      "@type": "BusinessAudience",
      audienceType:
        "Independent hotels, boutique properties, resorts, lodges, guest houses, safari camps, and hospitality groups",
    },
    provider: { "@id": `${origin}/#organization` },
    publisher: { "@id": `${origin}/#organization` },
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "USD",
      lowPrice,
      highPrice,
      offerCount: usdMonthlyPrices.length || 5,
      url: `${origin}/#pricing`,
      description:
        "Monthly room-band subscriptions from 1–10 rooms ($28 / KSh 3,500) to 101–200 rooms ($224 / KSh 28,000), with 2 months free on annual billing, custom quotes for 201+ rooms, and a 30-day free trial.",
    },
    featureList: FEATURE_LIST,
  };
}

export function buildOrganizationJsonLd(baseUrl = getAppBaseUrl()) {
  const origin = normalizeOrigin(baseUrl);
  return {
    "@context": "https://schema.org",
    ...getOrganizationNode(origin),
  };
}

export function buildWebSiteJsonLd(baseUrl = getAppBaseUrl()) {
  const origin = normalizeOrigin(baseUrl);
  return {
    "@context": "https://schema.org",
    ...getWebSiteNode(origin),
  };
}

export function buildSoftwareApplicationJsonLd(baseUrl = getAppBaseUrl()) {
  const origin = normalizeOrigin(baseUrl);
  return {
    "@context": "https://schema.org",
    ...getSoftwareApplicationNode(origin),
  };
}

export function buildRootStructuredDataGraph(baseUrl = getAppBaseUrl()) {
  const origin = normalizeOrigin(baseUrl);
  return {
    "@context": "https://schema.org",
    "@graph": [
      getOrganizationNode(origin),
      getWebSiteNode(origin),
      getSoftwareApplicationNode(origin),
    ],
  };
}

export function buildFaqPageJsonLd(
  items: ReadonlyArray<{ question: string; answer: string }>
) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function buildGuideStructuredDataGraph(baseUrl = getAppBaseUrl()) {
  const origin = normalizeOrigin(baseUrl);
  const guideUrl = new URL("/guide", origin).toString();
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        "@id": `${guideUrl}#article`,
        headline: `Operations Manual & User Guide – ${PRODUCT_NAME}`,
        description:
          "Step-by-step hotel operations guide for owners, receptionists, housekeeping, restaurant POS, inventory, maintenance, and accounting teams using Imarisha Lodge System.",
        url: guideUrl,
        inLanguage: "en",
        image: new URL("/og-image.jpg?v=2", origin).toString(),
        author: { "@id": `${origin}/#organization` },
        publisher: { "@id": `${origin}/#organization` },
        about: { "@id": `${origin}/#software` },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: PRODUCT_NAME,
            item: origin,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "User Guide",
            item: guideUrl,
          },
        ],
      },
    ],
  };
}

export function serializeJsonLd(payload: unknown): string {
  return JSON.stringify(payload).replace(/</g, "\\u003c");
}
