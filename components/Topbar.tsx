"use client";

import { useState } from "react";
import Link from "next/link";
import { HelpCircle, KeyRound, LogOut, Building2, Shield } from "lucide-react";
import { signOut } from "next-auth/react";
import type { HotelRole } from "@prisma/client";
import SearchBar from "@/components/SearchBar";
import ChangePasswordModal from "@/components/ChangePasswordModal";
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
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  return (
    <>
    {changePasswordOpen && <ChangePasswordModal onClose={() => setChangePasswordOpen(false)} />}
    <header className="sticky top-0 z-10 flex min-h-[72px] flex-wrap items-center justify-between gap-3 border-b border-border bg-surface/90 py-3 pl-[4.5rem] pr-4 backdrop-blur-xl sm:pr-6 lg:flex-nowrap lg:px-8">
      <div className="order-2 w-full min-w-0 sm:order-1 sm:max-w-md sm:flex-1">
        {canSearchGuests && <SearchBar key={JSON.stringify([hotelId, actorId])} hotelId={hotelId} actorId={actorId} />}
      </div>

      <div className="order-1 ml-auto flex items-center gap-3 sm:order-2">
        <NotificationBell />
        <button className="hidden text-text-secondary hover:text-text-primary sm:block" title="Help">
          <HelpCircle size={19} strokeWidth={1.8} />
        </button>

        <div className="flex items-center gap-3 border-l border-border pl-3">
          <div className="hidden text-right leading-tight md:block">
            <p className="text-sm font-medium text-text-primary">{userName}</p>
            <p className="text-xs text-text-secondary capitalize">
              {userRole.toLowerCase().replace("_", " ")}
            </p>
          </div>
          <PropertyLogo logoUrl={logoUrl} className="h-9 w-9 rounded-full" />
          <Link
            href="/select-hotel"
            title="Switch hotel workspace"
            className="text-text-secondary hover:text-primary-600"
          >
            <Building2 size={18} strokeWidth={1.8} />
          </Link>
          {isPlatformAdmin && (
            <Link
              href="/platform"
              title="Platform Administration Portal"
              className="text-purple-600 hover:text-purple-800 transition-colors"
            >
              <Shield size={18} strokeWidth={2} />
            </Link>
          )}
          <button
            onClick={() => setChangePasswordOpen(true)}
            title="Change my password"
            className="text-text-secondary hover:text-primary-600"
          >
            <KeyRound size={18} strokeWidth={1.8} />
          </button>
          <button
            onClick={() => signOut({ callbackUrl: "/login" })}
            title="Sign out"
            className="text-text-secondary hover:text-danger"
          >
            <LogOut size={18} strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </header>
    </>
  );
}