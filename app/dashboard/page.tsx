import { prisma } from "@/lib/prisma";
import Decimal from "decimal.js";
import { getDashboardFinancials } from "@/lib/dashboard-financials";
import { getDashboardLiveOccupancy, getDashboardRevenueAnalytics } from "@/lib/dashboard-analytics";
import RevenueAnalyticsCard from "@/components/dashboard/RevenueAnalyticsCard";
import LiveOccupancyCard from "@/components/dashboard/LiveOccupancyCard";
import { hotelBusinessDay } from "@/lib/business-day";
import { requirePageRole } from "@/lib/page-auth";
import { hasRole, ROLE_GROUPS } from "@/lib/permissions";
import Link from "next/link";

export const maxDuration = 30;
import {
  BedDouble,
  Users,
  Settings,
  UtensilsCrossed,
  ArrowRight,
  CheckCircle2,
  CalendarRange,
  Boxes,
} from "lucide-react";

function DashboardGlyph({ kind }: { kind: string }) {
  const props = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.85,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  if (kind === "Available Rooms") {
    return (
      <svg {...props}>
        <path d="M13 4h6a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-6" />
        <path d="M4 20h10V4H4z" />
        <circle cx="11" cy="12" r="0.8" fill="currentColor" />
      </svg>
    );
  }
  if (kind === "Departures") {
    return (
      <svg {...props}>
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <polyline points="16 17 21 12 16 7" />
        <line x1="21" y1="12" x2="9" y2="12" />
      </svg>
    );
  }
  if (kind === "Today's Net Payments") {
    return (
      <svg {...props}>
        <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
        <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
      </svg>
    );
  }
  if (kind === "Outstanding Balance") {
    return (
      <svg {...props}>
        <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
        <path d="M8 7h8" />
        <path d="M8 11h8" />
        <path d="M8 15h5" />
      </svg>
    );
  }
  if (kind === "Guest Credit") {
    return (
      <svg {...props}>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <line x1="2" y1="10" x2="22" y2="10" />
        <path d="M7 15h4" />
      </svg>
    );
  }
  if (kind === "Arrivals") {
    return <CalendarRange size={18} strokeWidth={1.85} />;
  }
  return <BedDouble size={18} strokeWidth={1.85} />;
}

export default async function DashboardPage() {
  const context = await requirePageRole(ROLE_GROUPS.ALL_STAFF, "RESERVATIONS");
  const canViewFinancials = hasRole(context.role, ROLE_GROUPS.FINANCIAL_REPORTS);
  const canViewGuestDetails = hasRole(context.role, ROLE_GROUPS.GUEST_STAYS ?? []);
  const canManageRooms = hasRole(context.role, ROLE_GROUPS.MANAGEMENT ?? []);
  const canAccessFrontDesk = hasRole(context.role, ROLE_GROUPS.FRONT_DESK ?? []);
  const canAccessHousekeeping = hasRole(context.role, ROLE_GROUPS.HOUSEKEEPING ?? []);
  const hotelId = context.hotelId;
  const { calendarStart, calendarEnd, instantStart, instantEnd } = hotelBusinessDay(context.hotel.timezone);

  const [
    totalRooms,
    occupiedRooms,
    availableRooms,
    arrivalsToday,
    departuresToday,
    financials,
    staffCount,
    menuItemsCount,
  ] = await Promise.all([
    prisma.room.count({ where: { hotelId, isActive: true } }),
    prisma.room.count({ where: { hotelId, isActive: true, status: "OCCUPIED" } }),
    prisma.room.count({ where: { hotelId, isActive: true, status: "AVAILABLE" } }),
    prisma.reservation.count({
      where: {
        hotelId,
        checkInDate: { gte: calendarStart, lt: calendarEnd },
        status: { in: ["CONFIRMED", "PENDING"] },
      },
    }),
    prisma.reservation.count({
      where: {
        hotelId,
        checkOutDate: { gte: calendarStart, lt: calendarEnd },
        status: "CHECKED_IN",
      },
    }),
    canViewFinancials ? getDashboardFinancials(prisma, hotelId, instantStart, instantEnd) : Promise.resolve(null),
    prisma.hotelMembership.count({
      where: { hotelId, status: "ACTIVE" },
    }),
    prisma.menuItem.count({
      where: { hotelId, isActive: true },
    }),
  ]);

  // Run heavier RepeatableRead analytics transactions after single-statement KPI queries
  // to avoid saturating the database connection pool on remote PgBouncer.
  const [revenueAnalytics, liveOccupancy] = await Promise.all([
    canViewFinancials
      ? getDashboardRevenueAnalytics(prisma, hotelId, context.hotel.timezone)
      : Promise.resolve(null),
    getDashboardLiveOccupancy(prisma, hotelId, canViewGuestDetails),
  ]);

  const todaysRevenue = financials ? new Decimal(financials.revenue).toNumber() : null;
  const outstandingBalance = financials ? new Decimal(financials.debt).toNumber() : null;
  const guestCredit = financials ? new Decimal(financials.credit).toNumber() : null;
  const financialValue = (amount: number | null) => (amount === null ? "Unavailable" : amount.toLocaleString());
  const occupancyPct = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

  const operationalKpis = [
    {
      label: "Occupancy",
      value: `${occupancyPct}%`,
      sub: `${occupiedRooms} of ${totalRooms} rooms occupied`,
      iconBg: "bg-primary-50 text-primary-700",
    },
    {
      label: "Available Rooms",
      value: String(availableRooms),
      sub: `of ${totalRooms} total`,
      iconBg: "bg-success-bg text-success",
    },
    {
      label: "Arrivals",
      value: String(arrivalsToday),
      sub: "expected today",
      iconBg: "bg-info-bg text-info",
    },
    {
      label: "Departures",
      value: String(departuresToday),
      sub: "expected today",
      iconBg: "bg-accent-50 text-accent-700",
    },
  ];

  const financialKpis = canViewFinancials
    ? [
        {
          label: "Today's Net Payments",
          value: financialValue(todaysRevenue),
          sub: "Completed entries, including reversals",
          valueTone: "text-navy",
          iconBg: "bg-success-bg text-success",
        },
        {
          label: "Outstanding Balance",
          value: financialValue(outstandingBalance),
          sub: "Debt across folios, excluding credits",
          valueTone: outstandingBalance !== null && outstandingBalance > 0 ? "text-warning" : "text-navy",
          iconBg: "bg-warning-bg text-warning",
        },
        {
          label: "Guest Credit",
          value: financialValue(guestCredit),
          sub: "Credit across folios, not netted against debt",
          valueTone: "text-navy",
          iconBg: "bg-info-bg text-info",
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="relative overflow-hidden rounded-[22px] border border-accent-400/20 bg-gradient-to-br from-navy via-navy to-[#160B68] px-6 py-5 text-white shadow-card sm:px-8 sm:py-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full border-[40px] border-accent-400/[0.08]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 right-28 h-48 w-48 rounded-full bg-primary-500/10 blur-2xl"
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-accent-200">
              <span className="h-px w-6 bg-accent-400" /> Your property at a glance
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Overview — {context.hotel.name}
            </h1>
            <p className="mt-1.5 text-sm text-white/75">
              Active workspace: <span className="font-mono font-semibold text-white">@{context.hotel.slug}</span>{" "}
              <span aria-hidden="true" className="mx-1 text-white/40">·</span>{" "}
              {context.hotel.timezone}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/dashboard/front-desk"
              className="inline-flex items-center gap-2 rounded-control bg-primary-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-500"
            >
              <BedDouble size={16} /> Front Desk
            </Link>
            <Link
              href="/dashboard/settings"
              className="inline-flex items-center gap-2 rounded-control border border-accent-400/35 bg-white/10 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/15"
            >
              <Settings size={16} /> Property Settings
            </Link>
          </div>
        </div>
      </div>

      {/* Operations Snapshot (Balanced 4-up) */}
      <section aria-label="Property overview">
        <div className="mb-3 flex items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary-700">
              Property snapshot
            </p>
            <h2 className="mt-0.5 text-xl font-bold text-navy">Today at your property</h2>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {operationalKpis.map((kpi) => (
            <div
              key={kpi.label}
              className="card relative flex flex-col justify-between p-4 sm:p-5 transition-shadow hover:shadow-popover"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                    {kpi.label}
                  </p>
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-control ${kpi.iconBg}`}
                  >
                    <DashboardGlyph kind={kpi.label} />
                  </span>
                </div>
                <p className="kpi-value mt-2.5 text-2xl font-bold text-navy tabular-nums">
                  {kpi.value}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-text-secondary">{kpi.sub}</p>
              </div>
              {kpi.label === "Occupancy" && (
                <div
                  className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-secondary"
                  role="progressbar"
                  aria-label="Room occupancy"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={occupancyPct}
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-primary-600 to-accent-500"
                    style={{ width: `${occupancyPct}%` }}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Financial Snapshot (Balanced 3-up for permitted roles) */}
      {canViewFinancials && (
        <section aria-label="Financial snapshot" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-accent-700">
                Revenue &amp; folios
              </p>
              <h2 className="mt-0.5 text-xl font-bold text-navy">Financial summary</h2>
            </div>
            {financials && (
              <p className="rounded-control border border-warning/25 bg-warning-bg/50 px-3 py-1.5 text-xs text-text-primary">
                Historical transaction currency is unverified; financial totals may combine currencies.
              </p>
            )}
          </div>

          {!financials && (
            <div
              role="alert"
              className="rounded-control border border-danger/30 bg-danger-bg/60 px-4 py-3 text-sm text-danger"
            >
              Financial totals are unavailable because the underlying records are inconsistent. Contact an administrator before relying on them.
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {financialKpis.map((kpi) => (
              <div
                key={kpi.label}
                className="card flex flex-col justify-between p-4 sm:p-5 transition-shadow hover:shadow-popover"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                    {kpi.label}
                  </p>
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-control ${kpi.iconBg}`}
                  >
                    <DashboardGlyph kind={kpi.label} />
                  </span>
                </div>
                <p className={`kpi-value mt-2.5 text-2xl font-bold tabular-nums ${kpi.valueTone}`}>
                  {kpi.value}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-text-secondary">{kpi.sub}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Revenue Analytics & Live Occupancy */}
      {((canViewFinancials && revenueAnalytics) ||
        (liveOccupancy && liveOccupancy.totalRooms > 0)) && (
        <section aria-label="Revenue analytics and live occupancy">
          <div
            className={`grid grid-cols-1 gap-6 items-start ${
              canViewFinancials &&
              revenueAnalytics &&
              liveOccupancy &&
              liveOccupancy.totalRooms > 0
                ? "xl:grid-cols-2"
                : ""
            }`}
          >
            {canViewFinancials && revenueAnalytics && (
              <RevenueAnalyticsCard analytics={revenueAnalytics} />
            )}
            {liveOccupancy && liveOccupancy.totalRooms > 0 && (
              <LiveOccupancyCard
                occupancy={liveOccupancy}
                canManageRooms={canManageRooms}
                canAccessFrontDesk={canAccessFrontDesk}
                canAccessHousekeeping={canAccessHousekeeping}
              />
            )}
          </div>
        </section>
      )}

      {/* Empty-state / Onboarding Checklist when Hotel has no rooms */}
      {totalRooms === 0 && (
        <div className="card border border-primary-200 bg-surface p-6 rounded-card shadow-card">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-primary-50 text-primary-700 mb-2">
                <CheckCircle2 size={13} /> Hotel Workspace Initialized
              </span>
              <h2 className="text-lg font-bold text-navy">
                Welcome to your new hotel workspace!
              </h2>
              <p className="text-text-secondary text-sm mt-1 max-w-2xl">
                Your hotel database and operational schema are fully set up. Follow the checklist below to complete your property setup and start checking in guests.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
            <div className="p-4 rounded-xl border border-border bg-surface-secondary/50 flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 rounded-lg bg-info-bg text-info flex items-center justify-center mb-3">
                  <BedDouble size={18} />
                </div>
                <h3 className="font-semibold text-sm text-navy">1. Rooms &amp; Tariffs</h3>
                <p className="text-xs text-text-secondary mt-1">
                  Add your room types (e.g. Standard, Deluxe) and inventory room numbers.
                </p>
              </div>
              <Link
                href="/dashboard/rooms"
                className="mt-4 text-xs font-semibold text-primary-700 hover:text-primary-800 flex items-center gap-1 group"
              >
                Configure Rooms <ArrowRight size={13} className="group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </div>

            <div className="p-4 rounded-xl border border-border bg-surface-secondary/50 flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 rounded-lg bg-success-bg text-success flex items-center justify-center mb-3">
                  <Users size={18} />
                </div>
                <h3 className="font-semibold text-sm text-navy">2. Team &amp; Staff</h3>
                <p className="text-xs text-text-secondary mt-1">
                  {staffCount === 1
                    ? "Currently 1 member (you). Add receptionists, cashiers, and managers."
                    : `${staffCount} active staff members in this hotel workspace.`}
                </p>
              </div>
              <Link
                href="/dashboard/staff"
                className="mt-4 text-xs font-semibold text-primary-700 hover:text-primary-800 flex items-center gap-1 group"
              >
                Manage Staff <ArrowRight size={13} className="group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </div>

            <div className="p-4 rounded-xl border border-border bg-surface-secondary/50 flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 rounded-lg bg-accent-50 text-accent-700 flex items-center justify-center mb-3">
                  <UtensilsCrossed size={18} />
                </div>
                <h3 className="font-semibold text-sm text-navy">3. Restaurant &amp; POS</h3>
                <p className="text-xs text-text-secondary mt-1">
                  {menuItemsCount === 0
                    ? "Set up food, beverages, and counter menus for direct or room billing."
                    : `${menuItemsCount} menu items configured in this hotel.`}
                </p>
              </div>
              <Link
                href="/dashboard/restaurant"
                className="mt-4 text-xs font-semibold text-primary-700 hover:text-primary-800 flex items-center gap-1 group"
              >
                Set Up Menu <ArrowRight size={13} className="group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </div>

            <div className="p-4 rounded-xl border border-border bg-surface-secondary/50 flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 rounded-lg bg-primary-50 text-primary-700 flex items-center justify-center mb-3">
                  <Boxes size={18} />
                </div>
                <h3 className="font-semibold text-sm text-navy">4. Property Details</h3>
                <p className="text-xs text-text-secondary mt-1">
                  Update contact phone, billing address, base currency, and timezones.
                </p>
              </div>
              <Link
                href="/dashboard/settings"
                className="mt-4 text-xs font-semibold text-primary-700 hover:text-primary-800 flex items-center gap-1 group"
              >
                Hotel Settings <ArrowRight size={13} className="group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
