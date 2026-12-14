import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PRODUCT_NAME } from "@/lib/brand";

const description = `Sign in to ${PRODUCT_NAME} to manage your hotel front desk, reservations, rooms, folios, and team operations.`;

export const metadata: Metadata = {
  title: "Sign In",
  description,
  alternates: { canonical: "/login" },
  openGraph: {
    title: "Sign In",
    description,
    url: "/login",
  },
};

export default function LoginLayout({ children }: { children: ReactNode }) {
  return children;
}
