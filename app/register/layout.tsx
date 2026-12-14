import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PRODUCT_NAME } from "@/lib/brand";

const description = `Create your ${PRODUCT_NAME} hospitality workspace for reservations, housekeeping, folios, inventory, and staff operations.`;

export const metadata: Metadata = {
  title: "Create Account",
  description,
  alternates: { canonical: "/register" },
  openGraph: {
    title: "Create Account",
    description,
    url: "/register",
  },
};

export default function RegisterLayout({ children }: { children: ReactNode }) {
  return children;
}
