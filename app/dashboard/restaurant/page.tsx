import { loadMenuSnapshot, InvalidMenuPriceError } from "@/lib/menu-snapshot";
import RestaurantClient from "@/components/restaurant/RestaurantClient";
import { requirePageRole } from "@/lib/page-auth";
import { ROLE_GROUPS } from "@/lib/permissions";
import { getRestaurantDashboardData, InvalidRestaurantActivityError } from "@/lib/restaurant-dashboard";

export const dynamic = "force-dynamic";

export default async function RestaurantPage() {
  const session = await requirePageRole(ROLE_GROUPS.RESTAURANT_POS, "RESTAURANT_POS");

  let data: Awaited<ReturnType<typeof getRestaurantDashboardData>>;
  try { data = await getRestaurantDashboardData(session.hotelId, session.hotel.timezone); }
  catch (error) {
    if (error instanceof InvalidRestaurantActivityError) return <div role="alert"><h1>Restaurant activity unavailable</h1><p>Activity data is inconsistent. Contact an administrator before relying on totals.</p></div>;
    throw error;
  }
  let menu: Awaited<ReturnType<typeof loadMenuSnapshot>>;
  try { menu = await loadMenuSnapshot(session.hotelId); }
  catch (error) {
    if (error instanceof InvalidMenuPriceError) return <div role="alert"><h1>Restaurant menu unavailable</h1><p>Menu prices are inconsistent. Contact an administrator before taking orders.</p></div>;
    throw error;
  }
  const dashboardData = data;

  return (
    <RestaurantClient
      currency={session.hotel.currency}
      hotelName={session.hotel.name}
      menu={menu}
      activeTenantId={session.hotelId}
      activeUserId={session.userId}
      currentUserRole={session.role}
      initialFolios={dashboardData.folios}
      initialMethods={dashboardData.paymentMethods}
      initialActivity={dashboardData.activity}
      initialTodayTotal={dashboardData.todayTotal}
    />
  );
}