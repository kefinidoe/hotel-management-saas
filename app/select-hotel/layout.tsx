import type { Metadata } from "next";
import type { ReactNode } from "react";
import { NO_INDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Select Workspace",
  description: "Choose the hotel property workspace to open.",
  robots: NO_INDEX_ROBOTS,
};

export default function SectionLayout({ children }: { children: ReactNode }) {
  return children;
}
