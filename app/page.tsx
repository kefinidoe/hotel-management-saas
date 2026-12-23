import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/LandingPage";
import { faqItems } from "@/components/landing/data/imarishaContent";
import { PRODUCT_NAME } from "@/lib/brand";
import { buildFaqPageJsonLd, SEO_KEYWORDS, serializeJsonLd } from "@/lib/seo";

const HOME_TITLE = `${PRODUCT_NAME} – Hotel & Lodge Management Software`;
const HOME_DESCRIPTION =
  "Manage hotel reservations, front desk folios, housekeeping, restaurant POS, and inventory in one platform. Request a live demo with Imarisha Lodge System.";

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  keywords: SEO_KEYWORDS,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    siteName: PRODUCT_NAME,
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    url: "/",
    locale: "en_US",
    images: [
      {
        url: "/og-image.jpg?v=2",
        width: 1200,
        height: 630,
        type: "image/jpeg",
        alt: `${PRODUCT_NAME} hospitality operations workspace`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    images: ["/og-image.jpg?v=2"],
  },
};

export default function Home() {
  // Public marketing homepage — intentionally does not import database-backed
  // auth or Prisma so both visitors and offline previews render immediately.
  const faqJsonLd = serializeJsonLd(buildFaqPageJsonLd(faqItems));

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: faqJsonLd }}
      />
      <LandingPage />
    </>
  );
}
