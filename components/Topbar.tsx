"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { HelpCircle, KeyRound, LogOut, Building2, Shield, UserCircle2, X } from "lucide-react";
import { signOut } from "next-auth/react";
import type { HotelRole } from "@prisma/client";
import SearchBar from "@/components/SearchBar";
import ChangePasswordModal from "@/components/ChangePasswordModal";
import AccountProfileModal from "@/components/AccountProfileModal";
import NotificationBell from "@/components/NotificationBell";
import PropertyLogo from "@/components/PropertyLogo";
import { hasRole, ROLE_GROUPS } from "@/lib/permissions";

export default function Topbar({
  userName,
  hotelId,
  actorId,
  logoUrl,
  userRole,
  isPlatformAdmin = false,
}: {
  userName: string;
  hotelId: string;
  actorId: string;
  logoUrl?: string | null;
  userRole: HotelRole;
  isPlatformAdmin?: boolean;
}) {
  const canSearchGuests = hasRole(userRole, ROLE_GROUPS.FRONT_DESK);
  const [accountOpen, setAccountOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!helpOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (helpRef.current && !helpRef.current.contains(e.target as Node)) {
        setHelpOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setHelpOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [helpOpen]);

  const roleLabel = userRole.toLowerCase().replace(/_/g, " ");

  return (
    <>
      {accountOpen && (
        <AccountProfileModal
          activeHotelId={hotelId}
          onClose={() => setAccountOpen(false)}
          onOpenChangePassword={() => {
            setAccountOpen(false);
            setChangePasswordOpen(true);
          }}
        />
      )}
      {changePasswordOpen && <ChangePasswordModal onClose={() => setChangePasswordOpen(false)} />}
      <header className="no-print sticky top-0 z-10 flex min-h-[64px] flex-wrap items-center justify-between gap-3 border-b border-border bg-surface/95 py-3 pl-[4.5rem] pr-4 backdrop-blur-xl sm:pr-6 lg:flex-nowrap lg:px-8">
        <div className="order-2 w-full min-w-0 sm:order-1 sm:max-w-md sm:flex-1">
          {canSearchGuests && (
            <SearchBar
              key={JSON.stringify([hotelId, actorId])}
              hotelId={hotelId}
              actorId={actorId}
            />
          )}
        </div>
        <div className="order-1 ml-auto flex items-center gap-2 sm:order-2 sm:gap-3">
          <NotificationBell />
          <div className="relative hidden sm:block" ref={helpRef}>
            <button
              type="button"
              onClick={() => setHelpOpen((prev) => !prev)}
              aria-expanded={helpOpen}
              aria-label="Workspace guide"
              title="Workspace guide"
              className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-secondary hover:text-navy transition-colors"
            >
              <HelpCircle size={19} strokeWidth={1.8} />
            </button>
            {helpOpen && (
              <div
                role="dialog"
                aria-label="Workspace guide"
                className="absolute right-0 mt-2.5 w-72 rounded-card border border-border bg-surface p-4 shadow-popover z-30"
              >
                <div className="flex items-center justify-between border-b border-border pb-2 mb-2.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-navy">
                    Workspace Guide
                  </p>
                  <button
                    type="button"
                    onClick={() => setHelpOpen(false)}
                    aria-label="Close guide"
                    className="text-text-secondary hover:text-text-primary"
                  >
                    <X size={14} />
                  </button>
                </div>
                <dl className="space-y-2 text-xs text-text-secondary">
                  <div>
                    <dt className="font-semibold text-text-primary">Active Property</dt>
                    <dd>{userName}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-text-primary">Signed-in Role</dt>
                    <dd className="capitalize">{roleLabel}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-text-primary">Navigation</dt>
                    <dd>Use Tab and Enter across sections, or Escape to close dialogs and menus.</dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2.5 border-l border-border pl-3">
            <div className="hidden text-right leading-tight md:block">
              <p className="text-sm font-semibold text-navy">{userName}</p>
              <p className="text-xs text-text-secondary capitalize">{roleLabel}</p>
            </div>
            <PropertyLogo logoUrl={logoUrl} className="h-9 w-9 rounded-full ring-1 ring-border" />
            <Link
              href="/select-hotel"
              title="Switch hotel workspace"
              aria-label="Switch hotel workspace"
              className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-secondary hover:text-primary-700 transition-colors"
            >
              <Building2 size={18} strokeWidth={1.8} />
            </Link>
            {isPlatformAdmin && (
              <Link
                href="/platform"
                title="Platform Administration Portal"
                aria-label="Platform Administration Portal"
                className="rounded-lg p-1.5 text-navy hover:bg-accent-50 hover:text-accent-600 transition-colors"
              >
                <Shield size={18} strokeWidth={2} />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              title="My account"
              aria-label="My account"
              className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-secondary hover:text-primary-700 transition-colors"
            >
              <UserCircle2 size={18} strokeWidth={1.8} />
            </button>
            <button
              type="button"
              onClick={() => setChangePasswordOpen(true)}
              title="Change my password"
              aria-label="Change my password"
              className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-secondary hover:text-primary-700 transition-colors"
            >
              <KeyRound size={18} strokeWidth={1.8} />
            </button>
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/login" })}
              title="Sign out"
              aria-label="Sign out"
              className="rounded-lg p-1.5 text-text-secondary hover:bg-danger-bg/60 hover:text-danger transition-colors"
            >
              <LogOut size={18} strokeWidth={1.8} />
            </button>
          </div>
        </div>
      </header>
    </>
  );
}
