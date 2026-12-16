import type { Metadata } from "next";
import Link from "next/link";
import ImarishaLodgeBrand from "@/components/ImarishaLodgeBrand";
import { PRODUCT_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: `Terms governing hospitality property workspaces, financial ledgers, and subscriptions on ${PRODUCT_NAME}.`,
  alternates: { canonical: "/terms" },
  openGraph: {
    title: "Terms of Service",
    description: `Terms governing hospitality property workspaces, financial ledgers, and subscriptions on ${PRODUCT_NAME}.`,
    url: "/terms",
  },
};
export default function TermsOfServicePage() {
  return (
    <main className="min-h-screen bg-bg px-4 py-10 sm:px-8">
      <div className="mx-auto max-w-3xl space-y-8 rounded-[24px] border border-border bg-white p-6 shadow-sm sm:p-10">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
          <ImarishaLodgeBrand />
          <div className="flex items-center gap-4 text-sm font-medium text-text-secondary">
            <Link href="/privacy" className="hover:text-navy hover:underline">
              Privacy Policy
            </Link>
            <Link href="/login" className="text-primary-700 hover:underline">
              Sign in
            </Link>
          </div>
        </header>

        <article className="space-y-6 text-sm leading-relaxed text-text-secondary">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary-700">
              Legal &amp; Compliance
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-navy">
              Terms of Service
            </h1>
            <p className="mt-2 text-xs text-text-muted">
              Effective for hospitality properties and staff accounts operating on {PRODUCT_NAME}.
            </p>
          </div>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-navy">1. Workspace Accounts &amp; Roles</h2>
            <p>
              Each hotel workspace is isolated to authorized owners, administrators, and staff invited by that property. Account holders are responsible for keeping their credentials confidential and ensuring role assignments match operational duties.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-navy">2. Operational Records &amp; Financial Integrity</h2>
            <p>
              {PRODUCT_NAME} maintains itemized reservation folios, payment ledgers, POS charges, stock movements, and audit logs. Authorized property managers are responsible for verifying currency settings, rate schedules, and settlement overrides before guest check-out.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-navy">3. Subscriptions &amp; Data Portability</h2>
            <p>
              Subscription capacity scales by active billable room band. Properties retain ownership of their guest, reservation, and accounting records and may export their data in JSON, Excel, or PDF formats from the Subscription workspace at any time.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-navy">4. Acceptable Use &amp; Security</h2>
            <p>
              Users may not attempt to bypass tenant boundaries, automate unauthorized access, or probe platform infrastructure. Password resets and sensitive actions are rate-limited and recorded in hotel audit trails to protect guest and business records.
            </p>
          </section>
        </article>
      </div>
    </main>
  );
}

