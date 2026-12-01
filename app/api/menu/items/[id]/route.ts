import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireModule, requireRole, ROLE_GROUPS } from "@/lib/authz";
import { parseMenuPrice } from "@/lib/menu-price";

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "RESTAURANT_POS");
  if (blocked) return blocked;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const payload = body as Record<string, unknown>;
  const name = payload.name === undefined ? undefined : typeof payload.name === "string" ? payload.name.trim() : "";
  const price = payload.price === undefined ? undefined : parseMenuPrice(payload.price);
  if (payload.name !== undefined && !name) {
    return NextResponse.json({ error: "Item name is required." }, { status: 400 });
  }
  if (price === null) {
    return NextResponse.json({ error: "Enter a valid non-negative price with at most two decimal places." }, { status: 400 });
  }

  const updated = await prisma.menuItem.updateMany({
    where: { id, hotelId: tenant.hotelId },
    data: { name, price },
  });
  if (updated.count === 0) return NextResponse.json({ error: "Menu item not found." }, { status: 404 });
  return NextResponse.json({ id });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "RESTAURANT_POS");
  if (blocked) return blocked;

  const updated = await prisma.menuItem.updateMany({
    where: { id, hotelId: tenant.hotelId },
    data: { isActive: false },
  });
  if (updated.count === 0) return NextResponse.json({ error: "Menu item not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
