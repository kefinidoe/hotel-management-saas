import { NextResponse } from "next/server";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { getRestaurantActivity, InvalidRestaurantActivityError } from "@/lib/restaurant-dashboard";

export const dynamic = "force-dynamic";

export async function GET() {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.RESTAURANT_POS);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESTAURANT_POS", "read");
  if (blocked) return blocked;

  try { return NextResponse.json(await getRestaurantActivity(tenant.hotelId, tenant.hotel.timezone), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) {
    if (error instanceof InvalidRestaurantActivityError) return NextResponse.json({ error: "Restaurant activity is inconsistent. Contact an administrator." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    throw error;
  }
}
