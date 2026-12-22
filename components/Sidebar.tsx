"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import PropertyLogo from "@/components/PropertyLogo";
import { PWAInstallButton } from "@/components/PWAInstallPrompt";
import { usePathname } from "next/navigation";
import type { HotelRole } from "@prisma/client";
import {
  LayoutDashboard,
  CalendarRange,
  BedDouble,
  Users,
  Contact,
  Sparkles,
  UtensilsCrossed,
  Boxes,
  Wrench,
  Receipt,
  BarChart3,
  UserCog,
  Settings,
  Tags,
  CreditCard,
  ChevronsLeft,
  ChevronsRight,
  Shield,
  ScrollText,
  Menu,
  X,
} from "lucide-react";
import clsx from "clsx";
import { hasRole, ROLE_GROUPS } from "@/lib/permissions";

type NavItem = {
  label: string;
  href: string;
  icon: React.ElementType;
  roles: readonly HotelRole[];
};
type NavGroup = { title: string; items: NavItem[] };

const NAV: NavGroup[] = [
  {
    title: "Overview",
    items: [
      {
        label: "Dashboard",
        href: "/dashboard",
        icon: LayoutDashboard,
        roles: ROLE_GROUPS.ALL_STAFF,
      },
    ],
  },
  {
    title: "Operations",
    items: [
      { label: "Front Desk", href: "/dashboard/front-desk", icon: Users, roles: ROLE_GROUPS.FRONT_DESK },
      { label: "Reservations", href: "/dashboard/reservations", icon: CalendarRange, roles: ROLE_GROUPS.GUEST_STAYS },
      { label: "Rooms", href: "/dashboard/rooms", icon: BedDouble, roles: ROLE_GROUPS.ALL_STAFF },
      { label: "Guests", href: "/dashboard/guests", icon: Contact, roles: ROLE_GROUPS.GUEST_STAYS },
      { label: "Housekeeping", href: "/dashboard/housekeeping", icon: Sparkles, roles: ROLE_GROUPS.HOUSEKEEPING },
      { label: "Maintenance", href: "/dashboard/maintenance", icon: Wrench, roles: ROLE_GROUPS.MAINTENANCE },
    ],
  },
  {
    title: "Revenue",
    items: [
      { label: "Restaurant", href: "/dashboard/restaurant", icon: UtensilsCrossed, roles: ROLE_GROUPS.RESTAURANT_POS },
      { label: "Inventory", href: "/dashboard/inventory", icon: Boxes, roles: ROLE_GROUPS.MANAGEMENT },
      { label: "Expenses", href: "/dashboard/expenses", icon: Receipt, roles: ROLE_GROUPS.ALL_STAFF },
      { label: "Reports", href: "/dashboard/reports", icon: BarChart3, roles: ROLE_GROUPS.FINANCIAL_REPORTS },
    ],
  },
  {
    title: "Administration",
    items: [
      { label: "Staff", href: "/dashboard/staff", icon: UserCog, roles: ROLE_GROUPS.STAFF_VIEW },
      { label: "Subscription", href: "/dashboard/subscription", icon: CreditCard, roles: ROLE_GROUPS.STAFF_ADMIN },
      { label: "Pricing & Rates", href: "/dashboard/settings/pricing", icon: Tags, roles: ROLE_GROUPS.MANAGEMENT },
      { label: "Meal Pricing", href: "/dashboard/settings/meals", icon: Tags, roles: ROLE_GROUPS.MANAGEMENT },
      { label: "Property Branding", href: "/dashboard/settings/branding", icon: Settings, roles: ROLE_GROUPS.MANAGEMENT },
      { label: "Settings", href: "/dashboard/settings", icon: Settings, roles: ROLE_GROUPS.STAFF_ADMIN },
      { label: "Audit Trail", href: "/dashboard/audit", icon: ScrollText, roles: ROLE_GROUPS.STAFF_ADMIN },
    ],
  },
];

export default function Sidebar({
  userRole,
  hotelName,
  logoUrl,
  isPlatformAdmin = false,
}: {
  userRole: HotelRole;
  hotelName: string;
  logoUrl?: string | null;
  isPlatformAdmin?: boolean;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!mobileOpen) return;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setMobileOpen(false); openButtonRef.current?.focus(); return; }
      if (event.key !== "Tab" || !sidebarRef.current) return;
      const items = Array.from(sidebarRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')).filter((item) => item.getClientRects().length > 0);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const visibleGroups = NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => hasRole(userRole, item.roles)),
  })).filter((group) => group.items.length > 0);

  return (
    <>
    <button ref={openButtonRef} type="button" onClick={() => setMobileOpen(true)} aria-label="Open navigation" aria-expanded={mobileOpen} aria-controls="workspace-navigation" className="no-print fixed left-4 top-4 z-20 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface text-navy shadow-sm lg:hidden">
      <Menu size={20} />
    </button>
    {mobileOpen && <button type="button" aria-label="Close navigation overlay" onClick={() => setMobileOpen(false)} className="no-print fixed inset-0 z-40 bg-navy/60 backdrop-blur-[2px] lg:hidden" />}
    <aside
      ref={sidebarRef}
      id="workspace-navigation"
      aria-label="Workspace navigation"
      className={clsx(
        "no-print fixed inset-y-0 left-0 z-50 flex h-[100dvh] w-64 flex-col border-r border-sidebar-border bg-sidebar-bg shadow-2xl transition-transform duration-200 lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:shrink-0 lg:shadow-none lg:translate-x-0",
        mobileOpen ? "visible translate-x-0" : "invisible -translate-x-full lg:visible",
        collapsed ? "lg:w-[76px]" : "lg:w-64"
      )}
    >
      <div
        className={clsx(
          "flex items-center justify-center border-b border-sidebar-border transition-all",
          collapsed ? "h-24 px-4 lg:h-20 lg:px-2" : "h-24 px-4"
        )}
      >
        <Link
          href="/dashboard"
          className={clsx(
            "flex w-full items-center justify-center",
            collapsed ? "px-2 lg:px-1" : "px-2"
          )}
          aria-label={`${hotelName} dashboard`}
        >
          <span className={clsx("flex w-full items-center gap-3", collapsed ? "justify-start lg:justify-center" : "justify-start")}>
            <PropertyLogo logoUrl={logoUrl} className={collapsed ? "h-11 w-11" : "h-10 w-10"} />
            <span className={clsx("min-w-0", collapsed && "lg:hidden")}><span className="block truncate text-base font-bold text-sidebar-text" title={hotelName}>{hotelName}</span><span className="block text-[10px] font-medium uppercase tracking-[0.18em] text-sidebar-textMuted">Hotel workspace</span></span>
          </span>
        </Link>
      </div>

      <button ref={closeButtonRef} type="button" onClick={() => { setMobileOpen(false); openButtonRef.current?.focus(); }} aria-label="Close navigation" className="absolute right-3 top-3 rounded-lg p-2 text-sidebar-textMuted hover:bg-sidebar-hover hover:text-white lg:hidden"><X size={18} /></button>
      <nav className="sidebar-scroll flex-1 overflow-y-auto py-5 px-3 space-y-6">
        {visibleGroups.map((group) => (
          <div key={group.title}>
            <p className={clsx("px-3 mb-1.5 text-xs font-medium uppercase tracking-wide text-sidebar-textMuted", collapsed && "lg:hidden")}>
              {group.title}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = pathname === item.href;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={collapsed ? item.label : undefined}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={clsx(
                      "flex items-center gap-3 rounded-control px-3 py-2.5 text-sm font-medium transition-colors",
                      active
                        ? "bg-white/12 text-white ring-1 ring-accent-400/35 shadow-sm"
                        : "text-sidebar-textMuted hover:bg-sidebar-hover hover:text-sidebar-text"
                    )}
                  >
                    <Icon size={18} strokeWidth={1.8} className={clsx("shrink-0", active && "text-accent-300")} />
                    <span className={collapsed ? "lg:hidden" : undefined}>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {isPlatformAdmin && (
        <div className="px-2 pb-2">
          <Link
            href="/platform"
            title={collapsed ? "Platform Admin" : undefined}
            className={clsx(
              "flex items-center gap-3 rounded-control px-3 py-2 text-sm font-semibold transition-colors",
              pathname.startsWith("/platform")
                ? "bg-accent-500/20 text-accent-200 ring-1 ring-accent-400/40"
                : "text-accent-200/85 hover:bg-white/10 hover:text-accent-100"
            )}
          >
            <Shield size={18} strokeWidth={2} className="shrink-0 text-accent-300" />
            <span className={collapsed ? "lg:hidden" : undefined}>Platform Admin</span>
          </Link>
        </div>
      )}

      <div className="px-2 pb-2">
        <PWAInstallButton
          variant="sidebar"
          collapsed={collapsed}
          onAction={() => setMobileOpen(false)}
        />
      </div>

      <button
        onClick={() => setCollapsed((c) => !c)}
        aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
        className="hidden lg:flex items-center gap-2 px-4 py-3 border-t border-sidebar-border text-sidebar-textMuted
                   hover:text-sidebar-text text-sm"
      >
        {collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
        {!collapsed && <span>Collapse</span>}
      </button>
    </aside>
    </>
  );
}
