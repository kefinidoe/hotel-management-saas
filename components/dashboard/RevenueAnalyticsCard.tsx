"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, BarChart3, CreditCard } from "lucide-react";
import type { DashboardRevenueAnalytics } from "@/lib/dashboard-analytics";

function formatMoney(value: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function RevenueAnalyticsCard({
  analytics,
}: {
  analytics: DashboardRevenueAnalytics;
}) {
  const [metric, setMetric] = useState<"collected" | "billed">("collected");
  const [breakdownTab, setBreakdownTab] = useState<"sources" | "methods">("sources");
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() =>
    analytics.status === "ok" && analytics.days.length > 0
      ? analytics.days[analytics.days.length - 1].dateKey
      : ""
  );

  if (analytics.status === "unavailable") {
    return (
      <section
        aria-label="Revenue Analytics"
        className="card flex flex-col justify-between p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h2 className="text-lg font-bold text-navy">Revenue Analytics</h2>
              <span className="text-xs font-medium text-text-secondary">
                Last 7 days · {analytics.timeZoneLabel}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-text-secondary">
              Daily collections, folio charges, and payment channels
            </p>
          </div>
          <Link
            href="/dashboard/reports"
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:text-primary-800 whitespace-nowrap"
          >
            Full Reports <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>

        <div
          role="alert"
          className="mt-4 rounded-control border border-danger/30 bg-danger-bg/60 px-4 py-3 text-sm text-danger"
        >
          Revenue analytics are unavailable because the underlying records are inconsistent. Contact an administrator before relying on them.
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              7-Day Collected
            </p>
            <p className="mt-1 text-lg font-bold text-navy tabular-nums">Unavailable</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              7-Day Billed
            </p>
            <p className="mt-1 text-lg font-bold text-navy tabular-nums">Unavailable</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              Daily Average
            </p>
            <p className="mt-1 text-lg font-bold text-primary-700 tabular-nums">Unavailable</p>
          </div>
        </div>
      </section>
    );
  }

  const days = analytics.days;
  const selectedDay =
    days.find((day) => day.dateKey === selectedDateKey) ?? days[days.length - 1];

  const activeValues = days.map((day) =>
    metric === "collected" ? day.collected : day.billed
  );
  const maxBarValue = Math.max(0, ...activeValues);
  const dailyAverage =
    metric === "collected"
      ? analytics.collectedDailyAverage
      : analytics.billedDailyAverage;

  return (
    <section
      aria-label="Revenue Analytics"
      className="card flex flex-col justify-between p-5 sm:p-6"
    >
      {/* Header & Controls */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h2 className="text-lg font-bold text-navy">Revenue Analytics</h2>
              <span className="text-xs font-medium text-text-secondary">
                Last 7 days ({analytics.timeZoneLabel})
              </span>
            </div>
            <p className="mt-0.5 text-xs text-text-secondary">
              Daily collections, folio charges, and payment channels
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Revenue metric"
              className="inline-flex items-center rounded-control border border-border bg-surface-secondary p-0.5"
            >
              <button
                type="button"
                onClick={() => setMetric("collected")}
                aria-pressed={metric === "collected"}
                className={`rounded-[8px] px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  metric === "collected"
                    ? "bg-surface text-navy shadow-sm"
                    : "text-text-secondary hover:text-navy"
                }`}
              >
                Collected
              </button>
              <button
                type="button"
                onClick={() => setMetric("billed")}
                aria-pressed={metric === "billed"}
                className={`rounded-[8px] px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  metric === "billed"
                    ? "bg-surface text-navy shadow-sm"
                    : "text-text-secondary hover:text-navy"
                }`}
              >
                Billed
              </button>
            </div>

            <Link
              href="/dashboard/reports"
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:text-primary-800 whitespace-nowrap"
            >
              Full Reports <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* 3-Column 7-Day Summary */}
        <div className="grid grid-cols-1 gap-3 border-b border-border pb-4 sm:grid-cols-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              7-Day Collected
            </p>
            <p className="mt-1 text-xl font-bold tracking-tight text-navy tabular-nums">
              {formatMoney(analytics.collectedTotal)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              7-Day Billed
            </p>
            <p className="mt-1 text-xl font-bold tracking-tight text-navy tabular-nums">
              {formatMoney(analytics.billedTotal)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              Daily Average
            </p>
            <p className="mt-1 text-xl font-bold tracking-tight text-primary-700 tabular-nums">
              {formatMoney(dailyAverage)}
            </p>
          </div>
        </div>

        {/* Selected-Day Detail Banner */}
        {selectedDay && (
          <div className="rounded-control border border-border bg-surface-secondary/60 px-3.5 py-2.5">
            <p className="text-xs font-bold text-navy">{selectedDay.fullDateLabel}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary tabular-nums">
              <span>
                Collected:{" "}
                <strong className="font-semibold text-navy">
                  {formatMoney(selectedDay.collected)}
                </strong>
              </span>
              <span aria-hidden="true" className="text-text-muted">
                ·
              </span>
              <span>
                Billed:{" "}
                <strong className="font-semibold text-navy">
                  {formatMoney(selectedDay.billed)}
                </strong>
              </span>
              <span aria-hidden="true" className="text-text-muted">
                ·
              </span>
              <span>
                {selectedDay.paymentCount}{" "}
                {selectedDay.paymentCount === 1 ? "payment" : "payments"}
              </span>
            </div>
          </div>
        )}

        {/* 7-Day Interactive Vertical Bar Chart */}
        <div
          role="group"
          aria-label="Daily revenue bars"
          className="grid grid-cols-7 gap-1 sm:gap-2 pt-1"
        >
          {days.map((day) => {
            const rawValue = metric === "collected" ? day.collected : day.billed;
            const isSelected = selectedDay?.dateKey === day.dateKey;
            const heightPct =
              maxBarValue > 0 && rawValue > 0
                ? Math.max(8, Math.round((rawValue / maxBarValue) * 100))
                : 0;

            return (
              <button
                key={day.dateKey}
                type="button"
                onClick={() => setSelectedDateKey(day.dateKey)}
                aria-pressed={isSelected}
                aria-label={`${day.fullDateLabel}: ${metric === "collected" ? "Collected" : "Billed"} ${formatMoney(rawValue)}`}
                className={`group flex flex-col items-center rounded-control px-1 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600/40 ${
                  isSelected
                    ? "bg-surface-secondary ring-1 ring-border"
                    : "hover:bg-surface-secondary/60"
                }`}
              >
                <div className="flex h-24 w-full items-end justify-center px-0.5">
                  <div
                    className={`w-full max-w-[28px] rounded-t-md transition-all duration-200 ${
                      heightPct > 0
                        ? isSelected
                          ? "bg-navy"
                          : "bg-navy/85 group-hover:bg-navy"
                        : "bg-border"
                    }`}
                    style={{ height: heightPct > 0 ? `${heightPct}%` : "3px" }}
                  />
                </div>
                <span
                  className={`mt-2 text-[11px] font-medium leading-none ${
                    isSelected ? "font-semibold text-navy" : "text-text-secondary"
                  }`}
                >
                  {day.weekdayLabel}
                </span>
                <span
                  className={`mt-1 text-[10px] leading-none tabular-nums ${
                    isSelected ? "font-semibold text-navy" : "text-text-muted"
                  }`}
                >
                  {day.dayOfMonthLabel}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Breakdown Tabs: Charges by Source | Payment Methods */}
      <div className="mt-5 border-t border-border pt-3">
        <div role="tablist" aria-label="Revenue breakdown" className="flex items-center gap-5 border-b border-border">
          <button
            type="button"
            role="tab"
            aria-selected={breakdownTab === "sources"}
            onClick={() => setBreakdownTab("sources")}
            className={`inline-flex items-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              breakdownTab === "sources"
                ? "border-navy text-navy"
                : "border-transparent text-text-secondary hover:text-navy"
            }`}
          >
            <BarChart3 size={14} aria-hidden="true" />
            Charges by Source
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={breakdownTab === "methods"}
            onClick={() => setBreakdownTab("methods")}
            className={`inline-flex items-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              breakdownTab === "methods"
                ? "border-navy text-navy"
                : "border-transparent text-text-secondary hover:text-navy"
            }`}
          >
            <CreditCard size={14} aria-hidden="true" />
            Payment Methods ({analytics.totalPaymentCount})
          </button>
        </div>

        <div role="tabpanel" className="mt-3.5 space-y-3">
          {breakdownTab === "sources" ? (
            analytics.chargesBySource.length === 0 ? (
              <p className="py-2 text-xs text-text-secondary">
                No folio charges recorded in the last 7 days.
              </p>
            ) : (
              analytics.chargesBySource.map((source) => (
                <div key={source.type} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-text-primary truncate">
                      {source.label}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      <strong className="font-semibold text-navy">
                        {formatMoney(source.amount)}
                      </strong>{" "}
                      <span className="text-text-muted">({source.sharePct}%)</span>
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-surface-secondary">
                    <div
                      className="h-full rounded-full bg-primary-500 transition-all duration-200"
                      style={{ width: `${Math.max(0, Math.min(100, source.sharePct))}%` }}
                    />
                  </div>
                </div>
              ))
            )
          ) : analytics.paymentChannels.length === 0 ? (
            <p className="py-2 text-xs text-text-secondary">
              No completed payments recorded in the last 7 days.
            </p>
          ) : (
            analytics.paymentChannels.map((channel) => (
              <div key={channel.methodId} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-text-primary truncate">
                    {channel.methodName}{" "}
                    <span className="text-text-muted font-normal tabular-nums">
                      ({channel.count})
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    <strong className="font-semibold text-navy">
                      {formatMoney(channel.amount)}
                    </strong>{" "}
                    <span className="text-text-muted">({channel.sharePct}%)</span>
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-surface-secondary">
                  <div
                    className="h-full rounded-full bg-navy transition-all duration-200"
                    style={{ width: `${Math.max(0, Math.min(100, channel.sharePct))}%` }}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
