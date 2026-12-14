import type { Metadata } from "next";
import type { ReactNode } from "react";
import { NO_INDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Reset Password",
  description: "Set a new password for your workspace account.",
  robots: NO_INDEX_ROBOTS,
};

export default function SectionLayout({ children }: { children: ReactNode }) {
  return children;
}
