import type { Metadata } from "next";
import Link from "next/link";
import ImarishaLodgeBrand from "@/components/ImarishaLodgeBrand";
import { PRODUCT_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How ${PRODUCT_NAME} collects, protects, and manages hotel property, guest, and staff workspace records.`,
  alternates: { canonical: "/privacy" },
  openGraph: {
    title: "Privacy Policy",
    description: `How ${PRODUCT_NAME} collects, protects, and manages hotel property, guest, and staff workspace records.`,
    url: "/privacy",
  },
};
export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-bg px-4 py-10 sm:px-8">
      <div className="mx-auto max-w-3xl space-y-8 rounded-[24px] border border-border bg-white p-6 shadow-sm sm:p-10">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
          <ImarishaLodgeBrand />
          <div className="flex items-center gap-4 text-sm font-medium text-text-secondary">
            <Link href="/terms" className="hover:text-navy hover:underline">
              Terms of Service
            </Link>
            <Link href="/login" className="text-primary-700 hover:underline">
              Sign in
            </Link>
          </div>
        </header>

        <article className="space-y-6 text-sm leading-relaxed text-text-secondary">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary-700">
              Data Protection
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-navy">
              Privacy Policy
            </h1>
            <p className="mt-2 text-xs text-text-muted">
              How {PRODUCT_NAME} collects, isolates, and safeguards hotel and guest records.
            </p>
          </div>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-navy">1. Property &amp; Guest Data Ownership</h2>
            <p>
              Each hotel acts as the data controller for its guest profiles, reservation histories, folios, and staff records. {PRODUCT_NAME} enforces strict per-hotel tenant isolation so records from one property are never visible to another.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-navy">2. Security Safeguards</h2>
            <p>
              Account passwords are stored using salted bcrypt hashes and are never readable in plaintext. Browser sessions use HttpOnly, SameSite-protected cookies bound to current credentials, and password-recovery links expire within 15 minutes and become invalid immediately after use.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-navy">3. Audit Trails &amp; Retention</h2>
            <p>
              Sensitive operational events—including payments, check-outs, staff role changes, subscription exports, and password resets—are logged per hotel so property owners and administrators can verify accountability.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-navy">4. Data Export &amp; Access</h2>
            <p>
              Hotel owners and administrators can export property records (reservations, guests, rooms, folios, and payments) directly from the Subscription page, and staff can update their credentials from their workspace profile at any time.
            </p>
          </section>
        </article>
      </div>
    </main>
  );
}

