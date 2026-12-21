import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/LandingPage";
import { PRODUCT_NAME } from "@/lib/brand";

const HOME_TITLE = `${PRODUCT_NAME} – Hotel & Lodge Management Software`;
const HOME_DESCRIPTION =
  "Manage hotel reservations, front desk folios, housekeeping, restaurant POS, and inventory in one platform. Request a live demo with Imarisha Lodge System.";

export const metadata: Metadata = {
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    siteName: PRODUCT_NAME,
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    url: "/",
    images: [
      {
        url: "/og-image.jpg",
        width: 1200,
        height: 630,
        alt: `${PRODUCT_NAME} hospitality operations workspace`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    images: ["/og-image.jpg"],
  },
};

export default function Home() {
  // Public marketing homepage — intentionally does not import database-backed
  // auth or Prisma so both visitors and offline previews render immediately.
  return <LandingPage />;
}
