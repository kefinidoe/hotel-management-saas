/**
 * Centralized configuration connecting the Imarisha Lodge landing page
 * directly to the live Imarisha Lodge SaaS routes (/login, /register,
 * /onboarding, /dashboard, /privacy, /terms) and optional enquiry channels.
 */

function normalizeHttpUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function normalizeUrlOrPath(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/")) {
    return trimmed === "/" ? "/" : trimmed.replace(/\/+$/, "");
  }
  return normalizeHttpUrl(trimmed);
}

function normalizeEmail(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

const demoEndpointUrl =
  normalizeUrlOrPath(process.env.NEXT_PUBLIC_DEMO_ENDPOINT_URL) ?? "/api/demo-request";
const salesUrl = normalizeUrlOrPath(process.env.NEXT_PUBLIC_SALES_URL);
const contactEmail = normalizeEmail(process.env.NEXT_PUBLIC_CONTACT_EMAIL);

const contactSalesHref =
  salesUrl ??
  (contactEmail
    ? `mailto:${contactEmail}?subject=Imarisha%20Lodge%20Enterprise%20Pricing`
    : "#demo");

export const siteConfig = {
  brandName: "Imarisha Lodge",
  trialDurationDays: 30,
  trialOfferCopy: "Book a guided walkthrough—every new workspace includes a 30-day free trial.",
  appBaseUrl: null,
  isSameOriginMode: true,
  marketingBaseUrl: null,
  demoEndpointUrl,
  salesUrl,
  contactEmail,
  contactSalesHref,
  privacyUrl: "/privacy",
  termsUrl: "/terms",
  isAppConfigured: true,
  isDemoEndpointConfigured: Boolean(demoEndpointUrl),
  isContactSalesConfigured: Boolean(contactSalesHref),
  routes: {
    signIn: "/login",
    // Demo-led onboarding: landing page funnels new properties through Request a Demo
    // while keeping /register active for direct onboarding links.
    startFreeTrial: null as string | null,
    onboarding: "/onboarding",
    dashboard: "/dashboard",
  },
} as const;
