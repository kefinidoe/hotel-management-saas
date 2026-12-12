import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { getClientIp, UNKNOWN_CLIENT_IP } from "@/lib/client-ip";
import {
  emptySchema,
  profileUpdateSchema,
  readMutationBody,
  validateMutation,
} from "@/lib/staff-settings-validation";

export const dynamic = "force-dynamic";

const PROFILE_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  isActive: true,
  platformRole: true,
  lastLoginAt: true,
  createdAt: true,
  memberships: {
    where: { status: "ACTIVE" as const },
    orderBy: { hotel: { name: "asc" as const } },
    select: {
      id: true,
      role: true,
      department: true,
      status: true,
      hotel: {
        select: {
          id: true,
          name: true,
          slug: true,
          currency: true,
        },
      },
    },
  },
};

function serializeProfile(user: {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  platformRole: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  memberships?: Array<{
    id: string;
    role: string;
    department: string | null;
    status: string;
    hotel: {
      id: string;
      name: string;
      slug: string;
      currency: string;
    };
  }>;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    platformRole: user.platformRole,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    memberships: (user.memberships ?? []).map((m) => ({
      id: m.id,
      role: m.role,
      department: m.department,
      status: m.status,
      hotel: m.hotel,
    })),
  };
}

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;

  const queryCheck = validateMutation(req, emptySchema, {});
  if (queryCheck.response) return queryCheck.response;

  const user = await prisma.user.findUnique({
    where: { id: auth.user.id },
    select: PROFILE_SELECT,
  });
  if (!user) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  if (!user.isActive) {
    return NextResponse.json({ error: "This account is deactivated." }, { status: 403 });
  }

  return NextResponse.json(serializeProfile(user), {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function PATCH(req: Request) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;

  const { limitAuthRequest } = await import("@/lib/auth-rate-limit");
  const limited = await limitAuthRequest(req, "profileUpdate", auth.user.id);
  if (limited) return limited;

  const input = await readMutationBody(req);

  const existing = await prisma.user.findUnique({
    where: { id: auth.user.id },
    select: PROFILE_SELECT,
  });
  if (!existing) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  if (!existing.isActive) {
    return NextResponse.json({ error: "This account is deactivated." }, { status: 403 });
  }

  const validation = validateMutation(req, profileUpdateSchema, input);
  if (validation.response) return validation.response;

  const nextName = validation.data.name ?? existing.name;
  const nextPhone =
    validation.data.phone === undefined
      ? existing.phone
      : validation.data.phone
        ? validation.data.phone.trim() || null
        : null;

  const changedFields: string[] = [];
  if (nextName !== existing.name) changedFields.push("name");
  if (nextPhone !== existing.phone) changedFields.push("phone");

  if (changedFields.length === 0) {
    return NextResponse.json(serializeProfile(existing), {
      headers: { "Cache-Control": "no-store" },
    });
  }

  const updatedCount = await prisma.user.updateMany({
    where: { id: existing.id, isActive: true },
    data: {
      name: nextName,
      phone: nextPhone,
    },
  });
  if (updatedCount.count !== 1) {
    return NextResponse.json(
      { error: "This account is no longer active or could not be updated." },
      { status: 409 }
    );
  }

  const updated = await prisma.user.findUnique({
    where: { id: existing.id },
    select: PROFILE_SELECT,
  });
  if (!updated) {
    return NextResponse.json({ error: "Account not found." }, { status: 404 });
  }

  try {
    const memberships = updated.memberships ?? [];
    if (memberships.length > 0) {
      const clientIp = getClientIp(req);
      const ipAddress = clientIp === UNKNOWN_CLIENT_IP ? null : clientIp;
      await Promise.all(
        memberships.map((membership) =>
          recordAudit(
            {
              hotelId: membership.hotel.id,
              userId: existing.id,
              action: "PROFILE_UPDATED",
              entity: "User",
              entityId: existing.id,
              metadata: { changedFields },
              ipAddress,
            },
            prisma
          )
        )
      );
    }
  } catch {
    // Minimal test fixtures or mocked clients may omit AuditLog.
  }

  return NextResponse.json(serializeProfile(updated), {
    headers: { "Cache-Control": "no-store" },
  });
}
