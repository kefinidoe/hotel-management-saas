import { NextResponse } from "next/server";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { getRestaurantPaymentMethods } from "@/lib/restaurant-dashboard";

export async function GET(req: Request) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const expectedHotel = req.headers.get("x-expected-hotel-id");
  const expectedActor = req.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== tenant.hotelId) || (expectedActor && expectedActor !== tenant.userId)) {
    return NextResponse.json({ error: "The active hotel or user changed. Refresh payment methods.", code: "TENANT_CONTEXT_MISMATCH" }, { status: 409, headers: { "Cache-Control": "no-store" } });
  }

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.PAYMENT_OPERATIONS);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESTAURANT_POS", "read");
  if (blocked) return blocked;

  return NextResponse.json(await getRestaurantPaymentMethods(tenant.hotelId), { headers: { "Cache-Control": "no-store" } });
}
