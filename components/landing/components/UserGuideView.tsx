"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  Lightbulb,
  Printer,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import {
  guideFaqs,
  guideQuickStartSteps,
  guideRolePlaybooks,
  guideSections,
  pricingOrderSteps,
  type GuideCallout,
  type GuideRoleId,
} from "../data/userGuideData";
import { siteConfig } from "../config/site";

function CalloutBox({ callout }: { callout: GuideCallout }) {
  const styles =
    callout.kind === "safety"
      ? {
          wrap: "border-[#14263D]/20 bg-[#14263D] text-[#FAF8F4]",
          label: "text-[#D7BA83]",
          body: "text-[#E2E8F0]",
          Icon: ShieldCheck,
        }
      : callout.kind === "important"
        ? {
            wrap: "border-[#D7BA83] bg-[#FDF8EC] text-[#14263D]",
            label: "text-[#8A6417]",
            body: "text-[#3B4A5E]",
            Icon: AlertTriangle,
          }
        : {
            wrap: "border-[#BFE1DC] bg-[#E7F2EF] text-[#14263D]",
            label: "text-[#116E68]",
            body: "text-[#334155]",
            Icon: Lightbulb,
          };

  const { Icon } = styles;
  return (
    <div className={`mt-6 rounded-xl border p-4 sm:p-5 ${styles.wrap}`}>
      <div className={`flex items-center gap-2 text-xs font-semibold tracking-wide ${styles.label}`}>
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{callout.title}</span>
      </div>
      <p className={`mt-2 text-sm leading-relaxed ${styles.body}`}>{callout.body}</p>
    </div>
  );
}

export function UserGuideView() {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeRole, setActiveRole] = useState<GuideRoleId>("receptionist");
  const [openFaqId, setOpenFaqId] = useState<string | null>(guideFaqs[0]?.id ?? null);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    if (!normalizedQuery) return guideSections;
    return guideSections.filter((section) => {
      const haystack = [
        section.title,
        section.summary,
        section.audience,
        section.whereToGo,
        ...section.steps.flatMap((s) => [s.title, s.detail]),
        ...(section.subItems?.flatMap((i) => [i.label, i.description]) ?? []),
        section.callout?.title ?? "",
        section.callout?.body ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [normalizedQuery]);

  const filteredFaqs = useMemo(() => {
    if (!normalizedQuery) return guideFaqs;
    return guideFaqs.filter((faq) =>
      `${faq.question} ${faq.answer}`.toLowerCase().includes(normalizedQuery)
    );
  }, [normalizedQuery]);

  const selectedPlaybook =
    guideRolePlaybooks.find((role) => role.id === activeRole) ?? guideRolePlaybooks[0];

  const handlePrint = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  return (
    <div id="top" className="min-h-screen bg-[#FAF8F4] text-[#1E293B]">
      {/* Sticky Guide Header */}
      <header className="sticky top-0 z-40 border-b border-[#DCD7CC] bg-[#FAF8F4]/95 backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-3 px-4 sm:h-20 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 sm:gap-5">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-lg text-sm font-medium text-[#14263D] transition-colors hover:text-[#116E68] whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#168C83]"
            >
              <img
                src="/images/landing/imarisha-logo.png"
                alt={siteConfig.brandName}
                width={1535}
                height={1024}
                className="h-10 w-auto object-contain sm:h-12"
              />
            </Link>
            <span className="hidden h-5 w-px bg-[#DCD7CC] sm:inline-block" aria-hidden="true" />
            <Link
              href="/"
              className="hidden items-center gap-1.5 text-xs font-medium text-[#556375] transition-colors hover:text-[#116E68] sm:inline-flex"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Home
            </Link>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-[#DCD7CC] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#14263D] transition-colors hover:border-[#168C83] hover:text-[#116E68]"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Print / Save PDF</span>
              <span className="sm:hidden">Print</span>
            </button>
            <Link
              href="/login"
              className="inline-flex min-h-[40px] items-center justify-center rounded-full border border-[#14263D]/20 bg-transparent px-4 py-1.5 text-xs font-semibold text-[#14263D] transition-colors hover:border-[#14263D] whitespace-nowrap"
            >
              Sign In
            </Link>
            <Link
              href="/#demo"
              className="hidden min-h-[40px] items-center gap-1.5 rounded-full bg-[#168C83] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#116E68] whitespace-nowrap sm:inline-flex"
            >
              Request a Demo
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      {/* Editorial Navy Hero */}
      <section className="border-b border-[#0E1E31] bg-[#14263D] text-[#FAF8F4]">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
          <div className="grid grid-cols-1 items-end gap-8 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#D7BA83]/35 bg-[#D7BA83]/10 px-3.5 py-1 text-xs font-semibold text-[#D7BA83]">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Operations Manual &amp; Quick Start
              </div>
              <h1 className="mt-5 font-sans text-3xl font-bold tracking-tight text-white [text-wrap:balance] sm:text-4xl lg:text-5xl">
                How {siteConfig.brandName}{" "}
                <em className="font-display font-medium italic text-[#8DDED2]">works in practice.</em>
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#CBD5E1]">
                A clear, searchable guide for hotel owners, receptionists, housekeepers, waiters,
                accountants, and technicians. No jargon — just exact steps for every shift.
              </p>

              {/* Search Bar */}
              <div className="mt-7 max-w-xl print:hidden">
                <label htmlFor="guide-search" className="sr-only">
                  Search the user guide
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#556375]"
                    aria-hidden="true"
                  />
                  <input
                    id="guide-search"
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search topics (e.g. walk-in, meal plan, folio, VAT, housekeeping)..."
                    className="w-full rounded-xl border border-[#DCD7CC] bg-[#FAF8F4] py-3.5 pl-11 pr-10 text-sm text-[#14263D] placeholder:text-[#64748B] shadow-lg focus:border-[#168C83] focus:outline-none focus:ring-2 focus:ring-[#168C83]/30"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear search"
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer rounded-md p-1 text-[#556375] hover:bg-[#ECE7DC] hover:text-[#14263D]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                {normalizedQuery ? (
                  <p className="mt-2.5 text-xs text-[#8DDED2]">
                    Showing {filteredSections.length} section{filteredSections.length === 1 ? "" : "s"} and{" "}
                    {filteredFaqs.length} FAQ answer{filteredFaqs.length === 1 ? "" : "s"} for &ldquo;{searchQuery}&rdquo;
                  </p>
                ) : null}
              </div>
            </div>

            <div className="lg:col-span-4 print:hidden">
              <div className="rounded-2xl border border-white/15 bg-white/5 p-5 backdrop-blur-sm">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#D7BA83]">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Prefer a live walkthrough?
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[#CBD5E1]">
                  Walk through your hotel&apos;s exact rooms, meal plans, and staff roles with our team in
                  a short guided session.
                </p>
                <Link
                  href="/#demo"
                  className="mt-4 inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-[#168C83] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#116E68]"
                >
                  Request a Guided Demo
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Start 5 Steps */}
      {!normalizedQuery ? (
        <section
          aria-labelledby="quick-start-heading"
          className="border-b border-[#CDE9E5] bg-[#E7F2EF] py-12 sm:py-16"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold tracking-wide text-[#116E68]">Quick start</p>
              <h2
                id="quick-start-heading"
                className="mt-1.5 text-2xl font-bold tracking-tight text-[#14263D] sm:text-3xl"
              >
                Go live in 5 clear steps
              </h2>
            </div>

            <ol className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {guideQuickStartSteps.map((item) => (
                <li
                  key={item.step}
                  className="flex flex-col justify-between rounded-2xl border border-[#C6DCD7] bg-[#FAF8F4] p-5 shadow-[0_10px_24px_-18px_rgba(20,38,61,0.22)]"
                >
                  <div>
                    <span className="font-mono text-xs font-semibold text-[#116E68] tabular-nums">
                      Step {item.step}
                    </span>
                    <h3 className="mt-2 text-base font-semibold text-[#14263D]">{item.title}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-[#556375]">{item.summary}</p>
                  </div>
                  <p className="mt-4 border-t border-[#DCD7CC] pt-3 font-mono text-[11px] font-medium text-[#14263D]">
                    {item.whereToGo}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>
      ) : null}

      {/* Role-by-Role Playbooks */}
      {!normalizedQuery ? (
        <section
          aria-labelledby="role-guide-heading"
          className="border-b border-[#DCD7CC] bg-[#FAF8F4] py-12 sm:py-16"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[#116E68]">
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  By department
                </p>
                <h2
                  id="role-guide-heading"
                  className="mt-1.5 text-2xl font-bold tracking-tight text-[#14263D] sm:text-3xl"
                >
                  Choose your role to see your shift playbook
                </h2>
              </div>
              <p className="max-w-md text-xs leading-relaxed text-[#556375] sm:text-sm">
                Tap a role below to view daily duties, screens used, and practical tips.
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Staff role playbooks"
              className="mt-7 flex flex-wrap gap-2 print:hidden"
            >
              {guideRolePlaybooks.map((role) => {
                const isSelected = role.id === activeRole;
                return (
                  <button
                    key={role.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveRole(role.id)}
                    className={`min-h-[40px] cursor-pointer rounded-full border px-4 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                      isSelected
                        ? "border-[#116E68] bg-[#116E68] text-white shadow-sm"
                        : "border-[#DCD7CC] bg-white text-[#14263D] hover:border-[#168C83] hover:text-[#116E68]"
                    }`}
                  >
                    {role.label}
                  </button>
                );
              })}
            </div>

            <div
              role="tabpanel"
              aria-label={`${selectedPlaybook.label} playbook`}
              className="mt-6 rounded-2xl border border-[#DCD7CC] bg-white p-6 shadow-[0_14px_32px_-22px_rgba(20,38,61,0.2)] sm:p-8"
            >
              <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <span className="inline-block rounded-full bg-[#E7F2EF] px-3 py-1 text-xs font-semibold text-[#116E68]">
                    {selectedPlaybook.label}
                  </span>
                  <h3 className="mt-3 text-xl font-bold text-[#14263D]">
                    {selectedPlaybook.tagline}
                  </h3>
                  <div className="mt-5">
                    <p className="text-xs font-semibold tracking-wide text-[#556375]">Main screens</p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {selectedPlaybook.focusAreas.map((area) => (
                        <span
                          key={area}
                          className="rounded-lg border border-[#DCD7CC] bg-[#FAF8F4] px-2.5 py-1 text-xs font-medium text-[#14263D]"
                        >
                          {area}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7">
                  <p className="text-xs font-semibold tracking-wide text-[#556375]">Daily checklist</p>
                  <ul className="mt-3 space-y-3">
                    {selectedPlaybook.dailyChecklist.map((line) => (
                      <li key={line} className="flex items-start gap-2.5 text-sm text-[#1E293B]">
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#116E68]"
                          aria-hidden="true"
                        />
                        <span className="leading-relaxed">{line}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-5 rounded-xl border border-[#BFE1DC] bg-[#E7F2EF] px-4 py-3 text-xs leading-relaxed text-[#14263D]">
                    <strong className="font-semibold text-[#116E68]">Tip: </strong>
                    {selectedPlaybook.tip}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* Main Manual Content with Sticky Sidebar */}
      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          {/* Desktop Contents Sidebar */}
          <aside className="lg:col-span-3 print:hidden">
            <nav
              aria-label="Manual sections"
              className="rounded-2xl border border-[#DCD7CC] bg-white p-5 lg:sticky lg:top-24"
            >
              <p className="text-xs font-semibold tracking-wide text-[#116E68]">Contents</p>
              <ul className="mt-3 space-y-1">
                {guideSections.map((section) => (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#475569] transition-colors hover:bg-[#E7F2EF] hover:text-[#116E68] sm:text-sm"
                    >
                      {section.title}
                    </a>
                  </li>
                ))}
                <li>
                  <a
                    href="#troubleshooting-faq"
                    className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#475569] transition-colors hover:bg-[#E7F2EF] hover:text-[#116E68] sm:text-sm"
                  >
                    Troubleshooting &amp; FAQ
                  </a>
                </li>
              </ul>
            </nav>
          </aside>

          {/* Sections Column */}
          <div className="space-y-8 lg:col-span-9">
            {filteredSections.length === 0 && filteredFaqs.length === 0 ? (
              <div className="rounded-2xl border border-[#DCD7CC] bg-white p-8 text-center">
                <Search className="mx-auto h-7 w-7 text-[#94A3B8]" aria-hidden="true" />
                <h3 className="mt-3 text-lg font-semibold text-[#14263D]">No matching topics found</h3>
                <p className="mt-1.5 text-sm text-[#556375]">
                  Try simpler words like <strong className="text-[#14263D]">walk-in</strong>,{" "}
                  <strong className="text-[#14263D]">meal plan</strong>,{" "}
                  <strong className="text-[#14263D]">folio</strong>, or{" "}
                  <strong className="text-[#14263D]">housekeeping</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="mt-4 inline-flex min-h-[40px] cursor-pointer items-center rounded-full bg-[#116E68] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0E5954]"
                >
                  Show full guide
                </button>
              </div>
            ) : null}

            {filteredSections.map((section) => (
              <article
                key={section.id}
                id={section.id}
                className="scroll-mt-24 rounded-2xl border border-[#DCD7CC] bg-white p-6 shadow-[0_12px_28px_-22px_rgba(20,38,61,0.18)] sm:p-8"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE7DC] pb-4">
                  <span className="font-mono text-xs font-semibold text-[#116E68]">
                    {section.eyebrow}
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-[#556375]">
                    <span className="rounded-md bg-[#FAF8F4] px-2.5 py-1 border border-[#DCD7CC]">
                      {section.whereToGo}
                    </span>
                    <span className="rounded-md bg-[#E7F2EF] px-2.5 py-1 text-[#116E68]">
                      {section.audience}
                    </span>
                  </div>
                </div>

                <h2 className="mt-5 text-xl font-bold tracking-tight text-[#14263D] sm:text-2xl">
                  {section.title}
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-[#556375] sm:text-base">
                  {section.summary}
                </p>

                {section.subItems ? (
                  <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {section.subItems.map((sub) => (
                      <div
                        key={sub.label}
                        className="rounded-xl border border-[#ECE7DC] bg-[#FAF8F4] p-3.5"
                      >
                        <p className="text-sm font-semibold text-[#14263D]">{sub.label}</p>
                        <p className="mt-1 text-xs leading-relaxed text-[#556375]">
                          {sub.description}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}

                <ol className="mt-6 space-y-4">
                  {section.steps.map((step, index) => (
                    <li key={step.title} className="flex items-start gap-3.5">
                      <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#14263D] font-mono text-xs font-semibold text-[#D7BA83] tabular-nums">
                        {index + 1}
                      </span>
                      <div>
                        <h3 className="text-sm font-semibold text-[#14263D] sm:text-base">
                          {step.title}
                        </h3>
                        <p className="mt-1 text-sm leading-relaxed text-[#556375]">{step.detail}</p>
                      </div>
                    </li>
                  ))}
                </ol>

                {/* Pricing Calculation Order Visual Strip */}
                {section.id === "pricing" ? (
                  <div className="mt-7 rounded-xl border border-[#DCD7CC] bg-[#FAF8F4] p-5">
                    <p className="text-xs font-semibold tracking-wide text-[#14263D]">
                      Order the server calculates every stay
                    </p>
                    <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {pricingOrderSteps.map((row) => (
                        <div
                          key={row.step}
                          className="flex items-start gap-2.5 rounded-lg border border-[#ECE7DC] bg-white p-3"
                        >
                          <span className="font-mono text-xs font-bold text-[#116E68] tabular-nums">
                            {row.step}.
                          </span>
                          <div>
                            <p className="text-xs font-semibold text-[#14263D]">{row.label}</p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-[#556375]">
                              {row.note}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {section.callout ? <CalloutBox callout={section.callout} /> : null}
              </article>
            ))}

            {/* Troubleshooting & FAQ */}
            {filteredFaqs.length > 0 ? (
              <section
                id="troubleshooting-faq"
                className="scroll-mt-24 rounded-2xl border border-[#DCD7CC] bg-white p-6 shadow-[0_12px_28px_-22px_rgba(20,38,61,0.18)] sm:p-8"
              >
                <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-[#116E68]">
                  <HelpCircle className="h-4 w-4" aria-hidden="true" />
                  Troubleshooting &amp; quick answers
                </div>
                <h2 className="mt-2 text-xl font-bold tracking-tight text-[#14263D] sm:text-2xl">
                  Common questions from real hotel shifts
                </h2>

                <div className="mt-6 divide-y divide-[#ECE7DC] border-t border-[#ECE7DC]">
                  {filteredFaqs.map((faq) => {
                    const isOpen = Boolean(normalizedQuery) || openFaqId === faq.id;
                    return (
                      <div key={faq.id} className="py-4">
                        <button
                          type="button"
                          onClick={() => setOpenFaqId(isOpen && !normalizedQuery ? null : faq.id)}
                          aria-expanded={isOpen}
                          className="flex w-full cursor-pointer items-center justify-between gap-4 text-left text-sm font-semibold text-[#14263D] hover:text-[#116E68] sm:text-base"
                        >
                          <span>{faq.question}</span>
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 text-[#556375] transition-transform duration-150 ${
                              isOpen ? "rotate-180 text-[#116E68]" : ""
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                        {isOpen ? (
                          <div className="mt-2.5 space-y-2 pr-6 text-sm leading-relaxed text-[#556375]">
                            <p>{faq.answer}</p>
                            <a
                              href={`#${faq.sectionId}`}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#116E68] hover:underline print:hidden"
                            >
                              Jump to section
                              <ArrowRight className="h-3 w-3" aria-hidden="true" />
                            </a>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Bottom Support Card */}
            <section className="rounded-2xl border border-[#14263D] bg-[#14263D] p-6 text-[#FAF8F4] sm:p-8 print:hidden">
              <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-xl font-bold text-white">Still stuck on a step?</h2>
                  <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-[#CBD5E1]">
                    Book a quick guided walkthrough or email{" "}
                    <a
                      href={siteConfig.contactMailtoHref}
                      className="font-medium text-[#8DDED2] underline underline-offset-4 hover:text-white"
                    >
                      {siteConfig.contactEmail}
                    </a>{" "}
                    and our team will help you set up your hotel cleanly.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Link
                    href="/#demo"
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#168C83] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#116E68]"
                  >
                    Request a Demo
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/"
                    className="inline-flex min-h-[42px] items-center rounded-full border border-white/25 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/10"
                  >
                    Back to Homepage
                  </Link>
                </div>
              </div>
            </section>
          </div>
        </div>
      </main>

      <footer className="border-t border-[#DCD7CC] bg-[#FAF8F4] py-8 text-center text-xs text-[#556375] print:hidden">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 sm:flex-row sm:px-6 lg:px-8">
          <p>&copy; {new Date().getFullYear()} {siteConfig.brandName}. Operations User Guide.</p>
          <div className="flex items-center gap-4">
            <Link href="/" className="hover:text-[#116E68]">Home</Link>
            <Link href="/privacy" className="hover:text-[#116E68]">Privacy Policy</Link>
            <Link href="/terms" className="hover:text-[#116E68]">Terms of Service</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
