import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Compass, LogIn } from "lucide-react";
import ImarishaLodgeBrand from "@/components/ImarishaLodgeBrand";
import { PRODUCT_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Page Not Found",
  description: `The requested page could not be found in ${PRODUCT_NAME}.`,
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4 py-12 sm:px-8">
      <div className="w-full max-w-xl rounded-[24px] border border-border bg-white p-6 shadow-card sm:p-10">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
          <ImarishaLodgeBrand />
          <span className="inline-flex items-center gap-1.5 rounded-pill border border-border bg-surface-secondary px-3 py-1 font-mono text-xs font-semibold text-navy">
            404
          </span>
        </header>

        <div className="mt-8">
          <div className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-primary-700">
            <span className="h-0.5 w-5 rounded-full bg-accent-500" aria-hidden="true" />
            <span>Navigation Recovery</span>
          </div>

          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-50 text-primary-700 border border-primary-100">
            <Compass size={22} strokeWidth={1.9} aria-hidden="true" />
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-navy sm:text-3xl">
            We couldn&rsquo;t find that page.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-text-secondary">
            The link you followed may be outdated, mistyped, or moved to a different section of your {PRODUCT_NAME} workspace.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/dashboard" className="btn-primary">
              <span>Return to Dashboard</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link href="/login" className="btn-secondary">
              <LogIn size={16} aria-hidden="true" />
              <span>Sign in</span>
            </Link>
          </div>
        </div>

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5 text-xs text-text-muted">
          <span>{PRODUCT_NAME} Hospitality Workspace</span>
          <div className="flex items-center gap-4">
            <Link href="/terms" className="hover:text-navy hover:underline">
              Terms of Service
            </Link>
            <Link href="/privacy" className="hover:text-navy hover:underline">
              Privacy Policy
            </Link>
          </div>
        </footer>
      </div>
    </main>
  );
}
