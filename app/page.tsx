import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/LandingPage";
import { PRODUCT_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: `${PRODUCT_NAME} – Hotel & Lodge Management Software`,
  description:
    "Manage hotel reservations, front desk folios, housekeeping, restaurant POS, and inventory in one platform. Start your 30-day free trial with Imarisha Lodge.",
  alternates: {
    canonical: "/",
  },
};

export default function Home() {
  // Public marketing homepage — intentionally does not import database-backed
  // auth or Prisma so both visitors and offline previews render immediately.
  return <LandingPage />;
}
