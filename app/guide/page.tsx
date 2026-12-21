import type { Metadata } from "next";
import { UserGuideView } from "@/components/landing/components/UserGuideView";
import { PRODUCT_NAME } from "@/lib/brand";

const GUIDE_TITLE = `User Guide – ${PRODUCT_NAME}`;
const GUIDE_DESCRIPTION =
  "Step-by-step operations manual for hotel owners, receptionists, housekeeping, restaurant POS, accountants, and technicians using Imarisha Lodge System.";

export const metadata: Metadata = {
  title: GUIDE_TITLE,
  description: GUIDE_DESCRIPTION,
  alternates: {
    canonical: "/guide",
  },
  openGraph: {
    type: "website",
    siteName: PRODUCT_NAME,
    title: GUIDE_TITLE,
    description: GUIDE_DESCRIPTION,
    url: "/guide",
  },
};

export default function GuidePage() {
  // Public operations manual — intentionally database-free so it renders immediately.
  return <UserGuideView />;
}
