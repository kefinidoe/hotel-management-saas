import { NextResponse } from "next/server";
import { getTenantFromRoute, requireRole, requireModule, ROLE_GROUPS } from "@/lib/authz";
import { reconcileLowStockAlerts } from "@/lib/notifications";

const noStore = { headers: { "Cache-Control": "no-store" } };
export const dynamic = "force-dynamic";

// Explicit, safe-to-repeat recovery for best-effort stock alerts. It does not
// roll back or repeat the stock transaction which triggered an earlier attempt.
export async function POST(req: Request) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "INVENTORY");
  if (blocked) return blocked;
  if (req.headers.get("x-expected-hotel-id") !== tenant.hotelId || req.headers.get("x-expected-actor-id") !== tenant.userId) {
    return NextResponse.json({ error: "The active hotel or user changed. Refresh before checking alerts.", code: "TENANT_CONTEXT_MISMATCH" }, { status: 409, ...noStore });
  }
  try {
    const created = await reconcileLowStockAlerts(tenant.hotelId);
    return NextResponse.json({ ok: true, created }, noStore);
  } catch (error) {
    console.error("Could not refresh stock alerts:", error);
    return NextResponse.json({ error: "Stock alerts could not be refreshed. Check inventory data and retry.", code: "STOCK_ALERT_SYNC_FAILED" }, { status: 503, ...noStore });
  }
}
