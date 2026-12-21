/**
 * Centralized configuration connecting the Imarisha Lodge System landing page
 * directly to the live Imarisha Lodge System SaaS routes (/login, /register,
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

function normalizeWhatsappDigits(raw?: string): string {
  const fallback = "254759809502";
  if (!raw) return fallback;
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return fallback;
  if (digits.startsWith("0") && digits.length === 10) {
    return `254${digits.slice(1)}`;
  }
  return digits;
}

const demoEndpointUrl =
  normalizeUrlOrPath(process.env.NEXT_PUBLIC_DEMO_ENDPOINT_URL) ?? "/api/demo-request";
const salesUrl = normalizeUrlOrPath(process.env.NEXT_PUBLIC_SALES_URL);
const contactEmail = normalizeEmail(process.env.NEXT_PUBLIC_CONTACT_EMAIL) ?? "info@imarishalodge.com";

const contactMailtoHref = `mailto:${contactEmail}?subject=${encodeURIComponent(
  "Imarisha Lodge System Enquiry"
)}`;
const contactSalesHref = salesUrl ?? contactMailtoHref;

const whatsappNumber = normalizeWhatsappDigits(process.env.NEXT_PUBLIC_WHATSAPP_NUMBER);
const whatsappDisplayNumber =
  whatsappNumber === "254759809502" ? "0759 809 502" : `+${whatsappNumber}`;
const whatsappHref = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
  "Hello Imarisha Lodge System, I would like to learn more about the platform."
)}`;

export const siteConfig = {
  brandName: "Imarisha Lodge System",
  trialDurationDays: 30,
  trialOfferCopy: "Book a guided walkthrough—every new workspace includes a 30-day free trial.",
  appBaseUrl: null,
  isSameOriginMode: true,
  marketingBaseUrl: null,
  demoEndpointUrl,
  salesUrl,
  contactEmail,
  contactMailtoHref,
  contactSalesHref,
  whatsappNumber,
  whatsappDisplayNumber,
  whatsappHref,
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
