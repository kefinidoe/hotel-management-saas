import type { Metadata } from "next";
import { NO_INDEX_ROBOTS } from "@/lib/seo";
import { redirect } from "next/navigation";
import { getBillingTenantContext, TenantAuthError } from "@/lib/tenant-context";
import Sidebar from "@/components/Sidebar";
import Topbar from "@/components/Topbar";

export const metadata: Metadata = {
  title: "Dashboard",
  robots: NO_INDEX_ROBOTS,
};
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let context;
  try {
    // Keep the dashboard shell available for subscription recovery. Every
    // operational page performs its own strict membership and entitlement check.
    context = await getBillingTenantContext();
  } catch (error) {
    if (error instanceof TenantAuthError) {
      if (error.code === "UNAUTHENTICATED") redirect("/login");
      if (error.code === "NO_ACTIVE_MEMBERSHIP") redirect("/onboarding");
      if (error.code === "HOTEL_SELECTION_REQUIRED" || error.code === "INVALID_HOTEL_SELECTION") {
        redirect("/select-hotel");
      }
      if (error.code === "MEMBERSHIP_SUSPENDED") redirect("/login?error=MembershipSuspended");
      if (error.code === "HOTEL_SUSPENDED") redirect("/dashboard/subscription?error=HOTEL_SUSPENDED");
    }
    redirect("/login");
  }

  return (
    <div className="workspace flex min-h-screen bg-bg">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">Skip to content</a>
      <Sidebar userRole={context.role} hotelName={context.hotel.name} logoUrl={context.hotel.logoUrl} isPlatformAdmin={context.isPlatformAdmin} />
      <div className="flex-1 flex flex-col min-w-0">
        <Topbar
          userName={context.hotel.name}
          hotelId={context.hotelId}
          actorId={context.userId}
          logoUrl={context.hotel.logoUrl}
          userRole={context.role}
          isPlatformAdmin={context.isPlatformAdmin}
        />
        <main id="main-content" className="flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-6"><div className="mx-auto w-full max-w-[1600px]">{children}</div></main>
      </div>
    </div>
  );
}

