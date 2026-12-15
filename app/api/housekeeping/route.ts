import { NextResponse } from "next/server";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { loadHousekeepingSnapshot } from "@/lib/housekeeping-snapshot";
import { roomTransactionTimedOut } from "@/lib/room-lifecycle-errors";

export async function GET(req: Request) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.HOUSEKEEPING);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "HOUSEKEEPING", "read");
  if (blocked) return blocked;
  const expectedHotel = req?.headers.get("x-expected-hotel-id");
  const expectedActor = req?.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== tenant.hotelId) || (expectedActor && expectedActor !== tenant.userId)) return NextResponse.json({ error: "Hotel or user changed." }, { status: 409 });
  try {
    const snapshot = await loadHousekeepingSnapshot(tenant.hotelId);
    return NextResponse.json(snapshot.tasks, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (roomTransactionTimedOut(error)) {
      console.error("Housekeeping snapshot transaction expired:", error);
      return NextResponse.json({ error: "Housekeeping board is temporarily unavailable. Please try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    throw error;
  }
}
