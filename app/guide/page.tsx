import type { Metadata } from "next";
import { UserGuideView } from "@/components/landing/components/UserGuideView";
import { PRODUCT_NAME } from "@/lib/brand";
import { buildGuideStructuredDataGraph, serializeJsonLd } from "@/lib/seo";

const GUIDE_SHORT_TITLE = "User Guide & Operations Manual";
const GUIDE_TITLE = `${GUIDE_SHORT_TITLE} | ${PRODUCT_NAME}`;
const GUIDE_DESCRIPTION =
  "Step-by-step guide for hotel owners, front desk, housekeeping, POS, inventory, accounting, and maintenance teams using Imarisha Lodge System.";

export const metadata: Metadata = {
  title: GUIDE_SHORT_TITLE,
  description: GUIDE_DESCRIPTION,
  alternates: {
    canonical: "/guide",
  },
  openGraph: {
    type: "article",
    siteName: PRODUCT_NAME,
    title: GUIDE_TITLE,
    description: GUIDE_DESCRIPTION,
    url: "/guide",
    locale: "en_US",
    images: [
      {
        url: "/og-image.jpg?v=2",
        width: 1200,
        height: 630,
        type: "image/jpeg",
        alt: `${PRODUCT_NAME} operations manual and user guide`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: GUIDE_TITLE,
    description: GUIDE_DESCRIPTION,
    images: ["/og-image.jpg?v=2"],
  },
};

export default function GuidePage() {
  // Public operations manual — intentionally database-free so it renders immediately.
  const guideJsonLd = serializeJsonLd(buildGuideStructuredDataGraph());

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: guideJsonLd }}
      />
      <UserGuideView />
    </>
  );
}
