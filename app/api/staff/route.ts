import { readMutationBody, validateMutation, staffCreateSchema, initialPasswordSchema } from "@/lib/staff-settings-validation";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { recordAudit } from "@/lib/audit";
import { recordInvitationCreated } from "@/lib/invitations";
import { loadStaffSnapshot } from "@/lib/staff-snapshot";
import { HotelRole, MembershipStatus } from "@prisma/client";
import { mutationFingerprint } from "@/lib/inventory-idempotency";
import { checkStaffRequestContext } from "@/lib/staff-request-context";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PERMITTED_HOTEL_ROLES = Object.values(HotelRole);

export const dynamic = "force-dynamic";

// List staff members belonging to the active hotel only
export async function GET() {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.STAFF_VIEW);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS", "read");
  if (blocked) return blocked;

  const isManagement =
    tenant.role === HotelRole.HOTEL_OWNER ||
    tenant.role === HotelRole.HOTEL_ADMIN ||
    tenant.role === HotelRole.MANAGER;

  try {
    const { memberships, invitations } = await loadStaffSnapshot(tenant.hotelId, isManagement);

    const result = memberships.map((m) => ({
      id: m.id,
      userId: m.user.id,
      name: m.user.name,
      email: isManagement ? m.user.email : undefined,
      phone: isManagement ? m.user.phone : undefined,
      role: m.role,
      department: isManagement ? m.department : undefined,
      status: m.status,
      invitationPending: !!invitations.get(m.id) && !invitations.get(m.id)!.expired,
      invitationExpired: invitations.get(m.id)?.expired ?? false,
      invitationVersion: invitations.get(m.id)?.version ?? null,
      isActive: m.user.isActive && m.status === MembershipStatus.ACTIVE,
      lastLoginAt: isManagement && m.user.lastLoginAt ? m.user.lastLoginAt.toISOString() : null,
      createdAt: m.createdAt.toISOString(),
    }));

    return NextResponse.json(result);
  } catch (error) {
    console.error("Failed to query hotel staff members:", error);
    return NextResponse.json(
      { error: "Could not retrieve staff members." },
      { status: 500 }
    );
  }
}

// Add a staff member to the active hotel
export async function POST(req: Request) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.STAFF_ADMIN);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;
  const mismatch = checkStaffRequestContext(req, tenant.hotelId, tenant.userId);
  if (mismatch) return mismatch;

  // Parse only to identify the rate-limit bucket; invalid attempts are still counted.
  const body: any = await readMutationBody(req);

  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const requestedRole = typeof body?.role === "string" ? body.role.trim() : "";
  const department = typeof body?.department === "string" ? body.department.trim() : null;
  const phone = typeof body?.phone === "string" ? body.phone.trim() : null;

  // This endpoint creates invitations for existing accounts. Bound both the
  // target email and the inviting actor before looking up the target account.
  const { limitAuthRequest } = await import("@/lib/auth-rate-limit");
  const limited = await limitAuthRequest(req, "invitationCreate", email, tenant.userId);
  if (limited) return limited;

  // Authorization for owner grants must precede request validation.
  if (requestedRole === HotelRole.HOTEL_OWNER && tenant.role !== HotelRole.HOTEL_OWNER) {
    return NextResponse.json({ error: "Only hotel owners can grant the HOTEL_OWNER role." }, { status: 403 });
  }
  const validation = validateMutation(req, staffCreateSchema, body);
  if (validation.response) return validation.response;

  if (!name || name.length < 2 || name.length > 100) {
    return NextResponse.json(
      { error: "Staff name is required (2-100 characters)." },
      { status: 400 }
    );
  }

  if (!email || !EMAIL_REGEX.test(email)) {
    return NextResponse.json({ error: "A valid email address is required." }, { status: 400 });
  }

  if (department && department.length > 100) {
    return NextResponse.json({ error: "Department name must be 100 characters or fewer." }, { status: 400 });
  }

  // Role validation: Must be a legitimate HotelRole (never a platform role)
  if (!PERMITTED_HOTEL_ROLES.includes(requestedRole as HotelRole)) {
    return NextResponse.json(
      { error: `Invalid role. Permitted hotel roles: ${PERMITTED_HOTEL_ROLES.join(", ")}` },
      { status: 400 }
    );
  }

  // Security guard: Only HOTEL_OWNER can assign the HOTEL_OWNER role
  if (
    requestedRole === HotelRole.HOTEL_OWNER &&
    tenant.role !== HotelRole.HOTEL_OWNER
  ) {
    return NextResponse.json(
      { error: "Only hotel owners can grant the HOTEL_OWNER role." },
      { status: 403 }
    );
  }

  const key = (req.headers.get("idempotency-key") || "").trim();
  const inviteOnly = req.headers.get("x-staff-create-intent") === "invite-existing";
  if (key && (key.length < 4 || key.length > 128 || !inviteOnly || password !== "" || req.headers.get("x-expected-hotel-id") !== tenant.hotelId || req.headers.get("x-expected-actor-id") !== tenant.userId)) return NextResponse.json({ error: "Existing-account recovery requires valid context and no password." }, { status: 400 });
  if (inviteOnly && !key) return NextResponse.json({ error: "Existing-account invitation recovery requires a key." }, { status: 400 });
  const fingerprint = key ? mutationFingerprint(tenant.userId, { name, email, phone, role: requestedRole, department }) : null;
  const where = { hotelId_operation_requestKey: { hotelId: tenant.hotelId, operation: "STAFF_INVITATION_CREATE", requestKey: key } };
  const findReplay = async (client: any) => {
    const previous = await client.inventoryRequest.findUnique({ where });
    if (!previous) return null;
    const result = previous.response;
    if (previous.fingerprint !== fingerprint || previous.statusCode !== 202 || !result || typeof result !== "object" || Array.isArray(result) || typeof result.id !== "string" || !result.id || typeof result.userId !== "string" || !result.userId || result.status !== "SUSPENDED" || result.invitationPending !== true || typeof result.invitationVersion !== "string" || !result.invitationVersion || result.role !== requestedRole) throw new Error("INVITATION_CREATE_REPLAY_CONFLICT");
    return result;
  };
  try {
    if (key) { const replay = await findReplay(prisma); if (replay) return NextResponse.json(replay, { status: 202 }); }
    // Check if user account already exists globally
    const existingUser = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true, name: true, email: true, phone: true, isActive: true },
    });

    if (existingUser) {
      if (!existingUser.isActive) {
        return NextResponse.json(
          { error: "This account is inactive and cannot be added to the hotel." },
          { status: 403 }
        );
      }

      // Existing account credentials and global profile are never changed by
      // adding a hotel membership. Only the new membership receives hotel data.
      // Check if user is already a member of this hotel
      const existingMembership = await prisma.hotelMembership.findUnique({
        where: {
          userId_hotelId: {
            userId: existingUser.id,
            hotelId: tenant.hotelId,
          },
        },
      });

      if (existingMembership) {
        return NextResponse.json(
          { error: "This user is already a member of this hotel workspace." },
          { status: 409 }
        );
      }

      // The account belongs to somebody who already works somewhere else, so an
      // administrator may only *invite* it. The membership is created SUSPENDED
      // (no access) and becomes ACTIVE when the invitee accepts — see
      // lib/invitations.ts. Seat limits are enforced at acceptance, because an
      // invitation does not occupy a seat.
      const newMembership = await prisma.$transaction(async (tx) => {
        if (key) {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${JSON.stringify([tenant.hotelId, "STAFF_INVITATION_CREATE", key])}))::text AS locked`;
          const replay = await findReplay(tx); if (replay) return replay;
          const active = await tx.user.findUnique({ where: { id: existingUser.id }, select: { isActive: true } });
          if (!active?.isActive) throw new Error("INVITATION_ACCOUNT_CHANGED");
        }
        const membership = await tx.hotelMembership.create({
          data: {
            userId: existingUser.id, hotelId: tenant.hotelId,
            role: requestedRole as HotelRole, department: department || null,
            status: MembershipStatus.SUSPENDED,
          },
          include: { user: { select: { id: true, name: true, email: true, phone: true } } },
        });
        const invitationVersion = await recordInvitationCreated({
          hotelId: tenant.hotelId, membershipId: membership.id,
          invitedUserId: existingUser.id, role: membership.role,
          invitedByUserId: tenant.userId, client: tx,
        });
        const response = { id: membership.id, userId: membership.user.id, name: membership.user.name, email: membership.user.email, phone: membership.user.phone,
          role: membership.role, department: membership.department, status: membership.status, invitationPending: true, invitationVersion,
          message: "Invitation recorded. The account holder can accept it from their workspace list; no email delivery is confirmed." };
        if (key && fingerprint) await tx.inventoryRequest.create({ data: { hotelId: tenant.hotelId, operation: "STAFF_INVITATION_CREATE", requestKey: key, fingerprint, statusCode: 202, response } });
        return response;
      }, { maxWait: 10_000, timeout: 30_000 });
      return NextResponse.json(newMembership, { status: 202 });
    }

    if (inviteOnly) return NextResponse.json({ error: "No existing active account matched. Verify the address before inviting." }, { status: 404 });
    // A brand-new account needs an initial password. An existing account is only
    // invited, so this field is ignored for it — requiring it would push one
    // administrator into choosing a password for somebody else's account.
    const passwordValidation = validateMutation(req, initialPasswordSchema, { password });
    if (passwordValidation.response) return passwordValidation.response;

    // Create new User and HotelMembership atomically
    const passwordHash = await bcrypt.hash(password, 10);

    const { withUsageLimitLock } = await import("@/lib/entitlements");
    const quotaResult = await withUsageLimitLock(tenant.hotelId, "maxStaff", 1, async (tx) => {
      const newUser = await tx.user.create({
        data: { name, email, phone, passwordHash, isActive: true },
      });
      const newMembership = await tx.hotelMembership.create({
        data: {
          userId: newUser.id,
          hotelId: tenant.hotelId,
          role: requestedRole as HotelRole,
          department: department || null,
          status: MembershipStatus.ACTIVE,
        },
      });
      await recordAudit({
        hotelId: tenant.hotelId,
        userId: tenant.userId,
        action: "STAFF_MEMBER_ADDED",
        entity: "HOTEL_MEMBERSHIP",
        entityId: newMembership.id,
        metadata: {
          targetUserId: newUser.id,
          role: newMembership.role,
          existingAccount: false,
        },
      }, tx, { strict: true });
      return { user: newUser, membership: newMembership };
    });
    if (!quotaResult.allowed) {
      return NextResponse.json(
        { error: quotaResult.limit.code || "PLAN_LIMIT_EXCEEDED", message: quotaResult.limit.reason },
        { status: quotaResult.limit.code === "SUBSCRIPTION_STATUS_UNAVAILABLE" || quotaResult.limit.code === "USAGE_LIMIT_UNAVAILABLE" ? 503 : 403 }
      );
    }
    const result = quotaResult.value;

    return NextResponse.json(
      {
        id: result.membership.id,
        userId: result.user.id,
        name: result.user.name,
        email: result.user.email,
        phone: result.user.phone,
        role: result.membership.role,
        department: result.membership.department,
        status: result.membership.status,
        message: "Staff member created and assigned to hotel.",
      },
      { status: 201 }
    );
  } catch (error: any) {
    if (error?.message === "INVITATION_CREATE_REPLAY_CONFLICT" || error?.message === "INVITATION_ACCOUNT_CHANGED" || error?.code === "P2002" || error?.code === "P2034") return NextResponse.json({ error: "Invitation state or recovery key changed. Refresh and verify before retrying." }, { status: 409 });
    if (error?.code === "SUBSCRIPTION_STATUS_UNAVAILABLE" || error?.code === "USAGE_LIMIT_UNAVAILABLE") {
      return NextResponse.json({ error: error.code, message: error.message }, { status: 503 });
    }
    console.error("Failed to add staff member:", error);
    return NextResponse.json(
      { error: "Could not add staff member. Please try again." },
      { status: 500 }
    );
  }
}