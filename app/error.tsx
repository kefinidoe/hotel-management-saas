"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw, ArrowLeft } from "lucide-react";
import ImarishaLodgeBrand from "@/components/ImarishaLodgeBrand";
import { PRODUCT_NAME } from "@/lib/brand";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Application route error boundary:", error);
  }, [error]);

  const isConnectionIssue = /reach database server|P1017|P1001|ETIMEDOUT|ECONNRESET/i.test(
    error?.message || ""
  );

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4 py-12 sm:px-8">
      <div
        role="alert"
        className="w-full max-w-xl rounded-[24px] border border-border bg-white p-6 shadow-card sm:p-10"
      >
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
          <ImarishaLodgeBrand />
          <span className="inline-flex items-center gap-1.5 rounded-pill border border-danger/20 bg-danger-bg px-3 py-1 text-xs font-semibold text-danger">
            {isConnectionIssue ? "Temporary Connection Issue" : "Unexpected Error"}
          </span>
        </header>

        <div className="mt-8">
          <div className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-primary-700">
            <span className="h-0.5 w-5 rounded-full bg-accent-500" aria-hidden="true" />
            <span>Workspace Recovery</span>
          </div>

          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-bg text-danger ring-8 ring-danger-bg/40">
            <AlertTriangle size={22} strokeWidth={1.9} aria-hidden="true" />
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-navy sm:text-3xl">
            {isConnectionIssue ? "Connection hiccup" : "Something went wrong"}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-text-secondary">
            {isConnectionIssue
              ? "We couldn’t reach the database for a moment. This usually clears right up—try reloading this view."
              : "This screen encountered an unexpected error while loading. Your saved hotel records remain intact."}
          </p>

          {error?.digest ? (
            <p className="mt-3 text-xs text-text-muted">
              Reference ID: <span className="font-mono text-text-secondary">{error.digest}</span>
            </p>
          ) : null}

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => reset()} className="btn-primary">
              <RefreshCw size={16} aria-hidden="true" />
              <span>Try again</span>
            </button>
            <Link href="/dashboard" className="btn-secondary">
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Back to Dashboard</span>
            </Link>
          </div>
        </div>

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5 text-xs text-text-muted">
          <span>{PRODUCT_NAME} Hospitality Workspace</span>
          <Link href="/login" className="hover:text-navy hover:underline">
            Sign in again
          </Link>
        </footer>
      </div>
    </main>
  );
}
