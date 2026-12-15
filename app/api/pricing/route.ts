import { markHotelPricingWrite } from "@/lib/pricing/numeric-integrity";
import { NextResponse } from "next/server";
import { getTenantFromRoute, requireModule, requireRole, ROLE_GROUPS } from "@/lib/authz";
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { pricingUnavailableResponse } from "@/lib/pricing/http";
import {
  PricingConfigError,
  listPricingBundle,
  updatePricingSettings,
} from "@/lib/pricing/admin";

/**
 * The hotel's pricing configuration.
 *
 * Read and write are restricted to management roles and to hotels whose
 * subscription includes the reservations module. `hotelId` always comes from the
 * authenticated tenant, never from the request.
 */
async function authorize(access: "read" | "write") {
  const tenant = await getTenantFromRoute(access);
  if (tenant instanceof NextResponse) return tenant;
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS", access);
  if (blocked) return blocked;
  return tenant;
}

export async function GET() {
  const tenant = await authorize("read");
  if (tenant instanceof NextResponse) return tenant;

  try {
    return NextResponse.json(await listPricingBundle(tenant.hotelId), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const unavailable = pricingUnavailableResponse(error, "GET /api/pricing");
    if (unavailable) return unavailable;
    console.error("Failed to load pricing configuration:", error);
    return NextResponse.json({ error: "Could not load pricing configuration." }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const tenant = await authorize("write");
  if (tenant instanceof NextResponse) return tenant;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const settings = await prisma.$transaction(async (tx) => {
      await markHotelPricingWrite(tx, tenant.hotelId);
      const saved = await updatePricingSettings(tenant.hotelId, body, tx);
      await recordAudit({
        hotelId: tenant.hotelId,
        userId: tenant.userId,
        action: "PRICING_SETTINGS_UPDATED",
        entity: "HotelPricingSettings",
        entityId: saved.id,
        metadata: body,
      }, tx, { strict: true });
      return saved;
    }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 });
    return NextResponse.json({ ok: true, settings });
  } catch (error) {
    if (error instanceof PricingConfigError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const unavailable = pricingUnavailableResponse(error, "PATCH /api/pricing");
    if (unavailable) return unavailable;
    console.error("Failed to update pricing settings:", error);
    return NextResponse.json({ error: "Could not save pricing settings." }, { status: 500 });
  }
}
