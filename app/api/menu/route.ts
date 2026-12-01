import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { loadMenuSnapshot, InvalidMenuPriceError } from "@/lib/menu-snapshot";
import { parseMenuPrice } from "@/lib/menu-price";

export async function GET() {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.RESTAURANT_POS);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESTAURANT_POS", "read");
  if (blocked) return blocked;

  try {
    const result = await loadMenuSnapshot(tenant.hotelId);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof InvalidMenuPriceError) return NextResponse.json({ error: "Menu prices are inconsistent. Contact an administrator before taking orders." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    throw error;
  }
}

export async function POST(req: Request) {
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
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  const price = parseMenuPrice(payload.price);
  const categoryId = typeof payload.categoryId === "string" ? payload.categoryId.trim() : "";

  if (!name) return NextResponse.json({ error: "Item name is required." }, { status: 400 });
  if (!categoryId) return NextResponse.json({ error: "Choose a category." }, { status: 400 });
  if (price === null) {
    return NextResponse.json({ error: "Enter a valid price with at most two decimal places." }, { status: 400 });
  }

  // Check ownership at the application boundary as well as relying on the
  // composite foreign key. Do not use a client-supplied tenant to find it.
  const category = await prisma.menuCategory.findUnique({
    where: { id_hotelId: { id: categoryId, hotelId: tenant.hotelId } },
    select: { id: true },
  });
  if (!category) return NextResponse.json({ error: "Menu category not found." }, { status: 404 });

  const item = await prisma.menuItem.create({
    data: { hotelId: tenant.hotelId, name, price, categoryId: category.id },
  });
  return NextResponse.json({ id: item.id }, { status: 201 });
}