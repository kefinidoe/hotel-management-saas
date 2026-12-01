import { prisma } from "@/lib/prisma";
import Decimal from "decimal.js";
import { getDashboardFinancials } from "@/lib/dashboard-financials";
import { hotelBusinessDay } from "@/lib/business-day";
import { requirePageRole } from "@/lib/page-auth";
import { hasRole, ROLE_GROUPS } from "@/lib/permissions";
import Link from "next/link";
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

export default async function DashboardPage() {
  const context = await requirePageRole(ROLE_GROUPS.ALL_STAFF, "RESERVATIONS");
  const canViewFinancials = hasRole(context.role, ROLE_GROUPS.FINANCIAL_REPORTS);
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

  const todaysRevenue = financials ? new Decimal(financials.revenue).toNumber() : null;
  const outstandingBalance = financials ? new Decimal(financials.debt).toNumber() : null;
  const guestCredit = financials ? new Decimal(financials.credit).toNumber() : null;
  const financialValue = (amount: number | null) => amount === null ? "Unavailable" : amount.toLocaleString();
  const occupancyPct = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

  const kpis = [
    { label: "Occupancy", value: `${occupancyPct}%`, sub: `${occupiedRooms} of ${totalRooms} rooms occupied` },
    ...(canViewFinancials
      ? [
          { label: "Today's Net Payments", value: financialValue(todaysRevenue), sub: "Completed entries, including reversals" },
        ]
      : []),
    { label: "Available Rooms", value: String(availableRooms), sub: `of ${totalRooms} total` },
    { label: "Arrivals", value: String(arrivalsToday), sub: "expected today" },
    { label: "Departures", value: String(departuresToday), sub: "expected today" },
    ...(canViewFinancials
      ? [
          { label: "Outstanding Balance", value: financialValue(outstandingBalance), sub: "Debt across folios, excluding credits" },
          { label: "Guest Credit", value: financialValue(guestCredit), sub: "Credit across folios, not netted against debt" },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-[24px] bg-[#14263D] px-6 py-7 text-white shadow-card sm:px-8 sm:py-9">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-32 h-72 w-72 rounded-full border-[40px] border-white/[0.035]" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            <p className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#D7BA83]"><span className="h-px w-6 bg-[#C49A55]" /> Your property at a glance</p>
            <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">Overview — {context.hotel.name}</h1>
            <p className="mt-2 text-sm text-white/70">Active workspace: <span className="font-semibold text-white/90">@{context.hotel.slug}</span> · {context.hotel.timezone}</p>
          </div>
          <Link href="/dashboard/settings" className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/20"><Settings size={16} /> Property Settings</Link>
        </div>
      </div>

      {canViewFinancials && !financials && <div role="alert" className="text-sm text-red-700">Financial totals are unavailable because the underlying records are inconsistent. Contact an administrator before relying on them.</div>}
      {canViewFinancials && financials && <p className="text-xs text-text-secondary">Historical transaction currency is unverified; financial totals may combine currencies.</p>}
      {/* The existing property metrics remain the source for these cards. */}
      <section aria-label="Property overview">
        <div className="mb-4 flex items-end justify-between gap-4"><div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary-600">Property snapshot</p><h2 className="mt-1 text-xl">Today at your property</h2></div></div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpis.map((kpi, index) => {
            const Icon = [BedDouble, Boxes, CalendarRange, Users][index % 4];
            return <div key={kpi.label} className="card relative overflow-hidden p-5 transition-shadow hover:shadow-popover">
              <div className="flex items-start justify-between gap-3"><p className="text-sm font-medium text-text-secondary">{kpi.label}</p><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600"><Icon size={18} strokeWidth={1.8} /></span></div>
              <p className="kpi-value mt-3 text-2xl font-bold text-text-primary">{kpi.value}</p>
              <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">{kpi.sub}</p>
              {kpi.label === "Occupancy" && <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-primary-50" role="progressbar" aria-label="Room occupancy" aria-valuemin={0} aria-valuemax={100} aria-valuenow={occupancyPct}><div className="h-full rounded-full bg-primary-500" style={{ width: `${occupancyPct}%` }} /></div>}
            </div>;
          })}
        </div>
      </section>

      {/* Empty-state / Onboarding Checklist when Hotel has no rooms */}
      {totalRooms === 0 && (
        <div className="card border-2 border-primary-200 bg-primary-50/20 p-6 rounded-2xl shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-primary-100 text-primary-800 mb-2">
                <CheckCircle2 size={13} /> Hotel Workspace Initialized
              </span>
              <h2 className="text-lg font-bold text-text-primary">
                Welcome to your new hotel workspace!
              </h2>
              <p className="text-text-secondary text-sm mt-1 max-w-2xl">
                Your hotel database and operational schema are fully set up. Follow the checklist below to complete your property setup and start checking in guests.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
            {/* Step 1: Rooms */}
            <div className="p-4 rounded-xl border border-border bg-surface flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center mb-3">
                  <BedDouble size={18} />
                </div>
                <h3 className="font-semibold text-sm text-text-primary">1. Rooms & Tariffs</h3>
                <p className="text-xs text-text-secondary mt-1">
                  Add your room types (e.g. Standard, Deluxe) and inventory room numbers.
                </p>
              </div>
              <Link
                href="/dashboard/rooms"
                className="mt-4 text-xs font-semibold text-primary-600 hover:text-primary-700 flex items-center gap-1 group"
              >
                Configure Rooms <ArrowRight size={13} className="group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </div>

            {/* Step 2: Staff */}
            <div className="p-4 rounded-xl border border-border bg-surface flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center mb-3">
                  <Users size={18} />
                </div>
                <h3 className="font-semibold text-sm text-text-primary">2. Team & Staff</h3>
                <p className="text-xs text-text-secondary mt-1">
                  {staffCount === 1
                    ? "Currently 1 member (you). Add receptionists, cashiers, and managers."
                    : `${staffCount} active staff members in this hotel workspace.`}
                </p>
              </div>
              <Link
                href="/dashboard/staff"
                className="mt-4 text-xs font-semibold text-primary-600 hover:text-primary-700 flex items-center gap-1 group"
              >
                Manage Staff <ArrowRight size={13} className="group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </div>

            {/* Step 3: Restaurant / POS */}
            <div className="p-4 rounded-xl border border-border bg-surface flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center mb-3">
                  <UtensilsCrossed size={18} />
                </div>
                <h3 className="font-semibold text-sm text-text-primary">3. Restaurant & POS</h3>
                <p className="text-xs text-text-secondary mt-1">
                  {menuItemsCount === 0
                    ? "Set up food, beverages, and counter menus for direct or room billing."
                    : `${menuItemsCount} menu items configured in this hotel.`}
                </p>
              </div>
              <Link
                href="/dashboard/restaurant"
                className="mt-4 text-xs font-semibold text-primary-600 hover:text-primary-700 flex items-center gap-1 group"
              >
                Set Up Menu <ArrowRight size={13} className="group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </div>

            {/* Step 4: Settings */}
            <div className="p-4 rounded-xl border border-border bg-surface flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center mb-3">
                  <Settings size={18} />
                </div>
                <h3 className="font-semibold text-sm text-text-primary">4. Property Details</h3>
                <p className="text-xs text-text-secondary mt-1">
                  Update contact phone, billing address, base currency, and timezones.
                </p>
              </div>
              <Link
                href="/dashboard/settings"
                className="mt-4 text-xs font-semibold text-primary-600 hover:text-primary-700 flex items-center gap-1 group"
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
