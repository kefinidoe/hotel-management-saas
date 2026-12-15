import { readMutationBody, validateMutation, staffUpdateSchema, emptySchema } from "@/lib/staff-settings-validation";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { AuditPersistenceError, recordAudit } from "@/lib/audit";
import { roomLifecycleConflict, roomTransactionTimedOut } from "@/lib/room-lifecycle-errors";
import { INVITATION_ACTIONS, isPendingInvitationFor, latestInvitationActionFor, recordInvitationCreated, recordInvitationResolved } from "@/lib/invitations";
import { HotelRole, MembershipStatus } from "@prisma/client";
import { mutationFingerprint } from "@/lib/inventory-idempotency";
import { checkStaffRequestContext } from "@/lib/staff-request-context";

export const dynamic = "force-dynamic";

class StaffMutationError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

type InvitationRecovery = { key: string; hotelId: string; fingerprint: string; memberId: string; kind: "reinvite" | "revoke" };
function prepareInvitationRecovery(req: Request, hotelId: string, actorId: string, memberId: string, kind: "reinvite" | "revoke", intent: string | null, version: string | null): InvitationRecovery | null {
  const key = (req.headers.get("idempotency-key") || "").trim();
  if (!key) return null;
  if (key.length < 4 || key.length > 128 || req.headers.get("x-expected-hotel-id") !== hotelId || req.headers.get("x-expected-actor-id") !== actorId ||
      (kind === "reinvite" && intent !== "no-invitation" && intent !== "renew-expired") ||
      (kind === "revoke" && (intent !== "revoke-invitation" || !version))) throw new StaffMutationError("Valid context and reviewed invitation intent are required for recovery.", 400);
  return { key, hotelId, memberId, kind, fingerprint: mutationFingerprint(actorId, { memberId, kind, intent, version }) };
}
async function findInvitationRecovery(client: any, recovery: InvitationRecovery) {
  const previous = await client.inventoryRequest.findUnique({ where: { hotelId_operation_requestKey: { hotelId: recovery.hotelId, operation: "STAFF_INVITATION_CHANGE", requestKey: recovery.key } } });
  if (!previous) return null;
  if (previous.fingerprint !== recovery.fingerprint) throw new StaffMutationError("Recovery key belongs to another invitation change.", 409);
  const data = previous.response;
  if (previous.statusCode !== 200 || !data || typeof data !== "object" || Array.isArray(data) || data.id !== recovery.memberId ||
      (recovery.kind === "reinvite" ? data.status !== "SUSPENDED" || data.invitationPending !== true || typeof data.invitationVersion !== "string" || !data.invitationVersion.trim() : data.ok !== true || data.mode !== "suspended")) throw new StaffMutationError("Saved invitation outcome is invalid. Independently verify it.", 409);
  return data;
}
async function storeInvitationRecovery(client: any, recovery: InvitationRecovery | null, response: object) {
  if (recovery) await client.inventoryRequest.create({ data: { hotelId: recovery.hotelId, operation: "STAFF_INVITATION_CHANGE", requestKey: recovery.key, fingerprint: recovery.fingerprint, statusCode: 200, response } });
}

function isStaffWriteConflict(error: unknown) {
  return roomLifecycleConflict(error) || (error instanceof AuditPersistenceError && roomLifecycleConflict(error.cause));
}

// Find membership by ID or userId strictly within tenant.hotelId
async function findHotelMembership(hotelId: string, idOrUserId: string) {
  return await prisma.hotelMembership.findFirst({
    where: {
      hotelId,
      OR: [{ id: idOrUserId }, { userId: idOrUserId }],
    },
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  });
}

// Edit hotel-scoped membership attributes. Global account credentials and profile are not editable here.
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.STAFF_ADMIN);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;
  const mismatch = checkStaffRequestContext(req, tenant.hotelId, tenant.userId);
  if (mismatch) return mismatch;

  const targetMembership = await findHotelMembership(tenant.hotelId, id);
  if (!targetMembership) {
    return NextResponse.json(
      { error: "Staff member not found in this hotel workspace." },
      { status: 404 }
    );
  }

  const input = await readMutationBody(req);
  const body: any = input && typeof input === "object" && !Array.isArray(input) ? input : {};

  // A hotel administrator cannot change a global user's password. Password
  // changes remain account-holder controlled through /api/profile/password.
  if (Object.prototype.hasOwnProperty.call(body, "newPassword")) {
    return NextResponse.json(
      { error: "Staff passwords cannot be changed by a hotel administrator. The account holder must change their own password." },
      { status: 403 }
    );
  }

  // Suspended memberships without an invitation event are ambiguous legacy
  // records. Never infer consent: issue a fresh invitation in place instead.
  if (body.reinvite === true) {
    const validation = validateMutation(req, staffUpdateSchema, input, { id });
    if (validation.response) return validation.response;
    const intent = req.headers.get("X-Staff-Reinvite-Intent");
    const expectedInvitationId = req.headers.get("X-Expected-Invitation-Id");
    if ((intent !== null && intent !== "no-invitation" && intent !== "renew-expired") ||
        (intent === "renew-expired" && (!expectedInvitationId || expectedInvitationId.trim() !== expectedInvitationId || expectedInvitationId.length > 128)) ||
        (intent !== "renew-expired" && expectedInvitationId !== null)) {
      return NextResponse.json({ error: "Invalid reinvitation intent or invitation version." }, { status: 400 });
    }
    let recovery: InvitationRecovery | null;
    try {
      if (targetMembership.userId === tenant.userId) return NextResponse.json({ error: "Only suspended staff can be invited." }, { status: 400 });
      if (targetMembership.role === HotelRole.HOTEL_OWNER && tenant.role !== HotelRole.HOTEL_OWNER) return NextResponse.json({ error: "Only hotel owners can invite another owner." }, { status: 403 });
      recovery = prepareInvitationRecovery(req, tenant.hotelId, tenant.userId, targetMembership.id, "reinvite", intent, expectedInvitationId);
      if (recovery) { const previous = await findInvitationRecovery(prisma, recovery); if (previous) return NextResponse.json(previous); }
    } catch (error) { if (error instanceof StaffMutationError) return NextResponse.json({ error: error.message }, { status: error.status }); return NextResponse.json({ error: "Invitation recovery is unavailable." }, { status: 503 }); }
    if (targetMembership.status !== MembershipStatus.SUSPENDED) return NextResponse.json({ error: "Only suspended staff can be invited." }, { status: 400 });
    let invited: { response: any } | null;
    try {
      invited = await prisma.$transaction(async (tx) => {
        if (recovery) { const previous = await findInvitationRecovery(tx, recovery); if (previous) return { response: previous }; }
        const updated = await tx.hotelMembership.updateMany({
          where: { id: targetMembership.id, hotelId: tenant.hotelId, userId: targetMembership.userId, role: targetMembership.role, status: MembershipStatus.SUSPENDED, user: { isActive: true } },
          data: { status: MembershipStatus.SUSPENDED },
        });
        if (updated.count !== 1) return null;
        const current = await tx.hotelMembership.findUniqueOrThrow({ where: { id: targetMembership.id } });
        if (intent === "no-invitation" && await isPendingInvitationFor(current.id, current.userId, tx, false)) throw new StaffMutationError("Invitation state changed. Refresh and verify before retrying.", 409);
        if (intent === "renew-expired") {
          const sameOffer = await isPendingInvitationFor(current.id, current.userId, tx, false, expectedInvitationId!);
          const validOffer = await isPendingInvitationFor(current.id, current.userId, tx, true, expectedInvitationId!);
          if (!sameOffer || validOffer) throw new StaffMutationError("Invitation state changed. Refresh and verify before retrying.", 409);
        }
        const invitationVersion = await recordInvitationCreated({ hotelId: tenant.hotelId, membershipId: current.id, invitedUserId: current.userId, role: current.role, invitedByUserId: tenant.userId, client: tx });
        const response = { id: current.id, invitationPending: true, invitationVersion, status: "SUSPENDED", message: "Invitation recorded. The account holder can accept it from their workspace list; no email delivery is confirmed." };
        await storeInvitationRecovery(tx, recovery, response);
        return { response };
      }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 });
    } catch (error) {
      if (error instanceof StaffMutationError) return NextResponse.json({ error: error.message }, { status: error.status });
      if (isStaffWriteConflict(error)) return NextResponse.json({ error: "Staff membership changed concurrently. Refresh and verify before retrying." }, { status: 409 });
      if (roomTransactionTimedOut(error)) return NextResponse.json({ error: "Staff invitation timed out. Refresh and try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
      throw error;
    }
    if (!invited) return NextResponse.json({ error: "Membership is no longer eligible for invitation." }, { status: 409 });
    return NextResponse.json(invited.response);
  }

  // Opt-in recovery for first-party role and suspension changes. The reviewed
  // state is deliberately part of the fingerprint; it is not a monotonic revision.
  const mutationKey = (req.headers.get("idempotency-key") || "").trim();
  const expectedRole = req.headers.get("x-expected-staff-role");
  const expectedStatus = req.headers.get("x-expected-staff-status");
  const recoverable = mutationKey ? {
    key: mutationKey,
    fingerprint: mutationFingerprint(tenant.userId, { memberId: targetMembership.id, body, expectedRole, expectedStatus }),
  } : null;
  if (recoverable && (mutationKey.length < 4 || mutationKey.length > 128 || req.headers.get("x-expected-hotel-id") !== tenant.hotelId || req.headers.get("x-expected-actor-id") !== tenant.userId ||
    !Object.values(HotelRole).includes(expectedRole as HotelRole) || !Object.values(MembershipStatus).includes(expectedStatus as MembershipStatus) ||
    !(Object.keys(body).length === 1 && (typeof body.role === "string" || body.status === "SUSPENDED")))) {
    return NextResponse.json({ error: "Valid context, reviewed staff state and a role or suspension change are required for recovery." }, { status: 400 });
  }
  const findStaffRecovery = async (client: any) => {
    if (!recoverable) return null;
    const saved = await client.inventoryRequest.findUnique({ where: { hotelId_operation_requestKey: { hotelId: tenant.hotelId, operation: "STAFF_MEMBERSHIP_UPDATE", requestKey: recoverable.key } } });
    if (!saved) return null;
    if (saved.fingerprint !== recoverable.fingerprint) throw new StaffMutationError("Recovery key belongs to another staff change.", 409);
    const value = saved.response;
    if (saved.statusCode !== 200 || !value || typeof value !== "object" || Array.isArray(value) || value.id !== targetMembership.id || value.userId !== targetMembership.userId ||
        value.role !== (body.role ?? expectedRole) || value.status !== (body.status ?? expectedStatus)) throw new StaffMutationError("Saved staff outcome is invalid. Independently verify it.", 409);
    return value;
  };
  // Always re-authorize using current role before returning a historical result.
  if (recoverable && targetMembership.userId === tenant.userId) return NextResponse.json({ error: "Self-service membership changes are not supported by staff recovery." }, { status: 400 });
  if (recoverable && targetMembership.userId !== tenant.userId && (targetMembership.role !== HotelRole.HOTEL_OWNER || tenant.role === HotelRole.HOTEL_OWNER) && (body.role !== HotelRole.HOTEL_OWNER || tenant.role === HotelRole.HOTEL_OWNER)) {
    try { const saved = await findStaffRecovery(prisma); if (saved) return NextResponse.json(saved); }
    catch (error) { if (error instanceof StaffMutationError) return NextResponse.json({ error: error.message }, { status: error.status }); return NextResponse.json({ error: "Staff recovery is unavailable." }, { status: 503 }); }
  }

  const isSelf = targetMembership.userId === tenant.userId;
  const requestedRole = body.role as HotelRole | undefined;
  const requestedActive = body.isActive as boolean | undefined;
  const requestedStatus = body.status as MembershipStatus | undefined;
  let requestedDepartment: string | null | undefined;
  if (body.department !== undefined) {
    requestedDepartment = typeof body.department === "string" ? body.department.trim() || null : null;
  }

  // 1. Guard against self-lockout: cannot demote or deactivate yourself
  if (isSelf) {
    const demotingSelf = requestedRole !== undefined && requestedRole !== targetMembership.role;
    const deactivatingSelf = requestedActive === false || (requestedStatus !== undefined && requestedStatus !== MembershipStatus.ACTIVE);

    if (demotingSelf || deactivatingSelf) {
      return NextResponse.json(
        { error: "You cannot change your own role, deactivate, or suspend your own account." },
        { status: 400 }
      );
    }
  }

  // 2. Validate role if supplied
  if (requestedRole !== undefined) {
    // Only a HOTEL_OWNER can promote someone to HOTEL_OWNER
    if (requestedRole === HotelRole.HOTEL_OWNER && tenant.role !== HotelRole.HOTEL_OWNER) {
      return NextResponse.json(
        { error: "Only hotel owners can grant the HOTEL_OWNER role." },
        { status: 403 }
      );
    }

    // Only a HOTEL_OWNER can modify an existing HOTEL_OWNER's role
    if (targetMembership.role === HotelRole.HOTEL_OWNER && tenant.role !== HotelRole.HOTEL_OWNER) {
      return NextResponse.json(
        { error: "Only hotel owners can modify another hotel owner's access." },
        { status: 403 }
      );
    }

    // Guard: Prevent demoting the last remaining active HOTEL_OWNER
    if (targetMembership.role === HotelRole.HOTEL_OWNER && requestedRole !== HotelRole.HOTEL_OWNER) {
      const remainingOwners = await prisma.hotelMembership.count({
        where: {
          hotelId: tenant.hotelId,
          role: HotelRole.HOTEL_OWNER,
          status: MembershipStatus.ACTIVE,
          id: { not: targetMembership.id },
        },
      });

      if (remainingOwners === 0) {
        return NextResponse.json(
          { error: "This is the last active hotel owner account. Promote another member to owner first." },
          { status: 400 }
        );
      }
    }
  }

  // Only an owner may change an owner's access, even when the hotel has
  // multiple owners. The last-owner check below alone is not authorization.
  if (targetMembership.role === HotelRole.HOTEL_OWNER && tenant.role !== HotelRole.HOTEL_OWNER &&
      (requestedActive !== undefined || requestedStatus !== undefined || requestedDepartment !== undefined)) {
    return NextResponse.json({ error: "Only hotel owners can change another hotel owner's membership." }, { status: 403 });
  }

  // Prevent suspending or deactivating the last active owner.
  if (requestedActive === false || (requestedStatus !== undefined && requestedStatus !== MembershipStatus.ACTIVE)) {
    if (targetMembership.role === HotelRole.HOTEL_OWNER) {
      const remainingActiveOwners = await prisma.hotelMembership.count({
        where: {
          hotelId: tenant.hotelId,
          role: HotelRole.HOTEL_OWNER,
          status: MembershipStatus.ACTIVE,
          id: { not: targetMembership.id },
        },
      });

      if (remainingActiveOwners === 0) {
        return NextResponse.json(
          { error: "Cannot suspend or deactivate the only active hotel owner." },
          { status: 400 }
        );
      }
    }
  }

  const validation = validateMutation(req, staffUpdateSchema, input, { id });
  if (validation.response) return validation.response;
  if (requestedStatus === "INVITED") return NextResponse.json({ error: "Use the invitation workflow rather than setting INVITED directly." }, { status: 400 });

  // Execute membership-only update
  const effectiveStatus =
    requestedStatus !== undefined
      ? requestedStatus
      : requestedActive !== undefined
      ? requestedActive
        ? MembershipStatus.ACTIVE
        : MembershipStatus.SUSPENDED
      : undefined;

  const updateStaff = async (tx: any) => {
    if (recoverable) {
      const saved = await findStaffRecovery(tx);
      if (saved) return { replay: saved };
    }
    const current = await tx.hotelMembership.findFirst({ where: { id: targetMembership.id, hotelId: tenant.hotelId } });
    if (!current || current.userId !== targetMembership.userId || current.role !== targetMembership.role || current.status !== targetMembership.status) {
      throw new StaffMutationError("Membership changed. Refresh and try again.", 409);
    }
    if (recoverable && (current.role !== expectedRole || current.status !== expectedStatus)) throw new StaffMutationError("Reviewed staff state changed. Refresh and verify.", 409);
    if (effectiveStatus === MembershipStatus.ACTIVE && current.status !== MembershipStatus.ACTIVE) throw new Error("PENDING_INVITATION");
    if (current.role === HotelRole.HOTEL_OWNER && current.status === MembershipStatus.ACTIVE &&
        ((requestedRole !== undefined && requestedRole !== HotelRole.HOTEL_OWNER) || (effectiveStatus !== undefined && effectiveStatus !== MembershipStatus.ACTIVE))) {
      const remainingOwners = await tx.hotelMembership.count({ where: {
        hotelId: tenant.hotelId, role: HotelRole.HOTEL_OWNER, status: MembershipStatus.ACTIVE, id: { not: current.id },
      } });
      if (remainingOwners === 0) throw new StaffMutationError("Cannot remove the only active hotel owner.", 400);
    }
    const updated = await tx.hotelMembership.update({
      where: { id: targetMembership.id },
      data: {
        role: requestedRole ?? undefined,
        status: effectiveStatus,
        department: requestedDepartment,
      },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    await recordAudit({
      hotelId: tenant.hotelId, userId: tenant.userId, action: "STAFF_MEMBERSHIP_UPDATED",
      entity: "HOTEL_MEMBERSHIP", entityId: updated.id,
      metadata: { targetUserId: updated.user.id, previousRole: current.role, role: updated.role,
        previousStatus: current.status, status: updated.status, department: updated.department },
    }, tx, { strict: true });
    if (recoverable) {
      const response = { id: updated.id, userId: updated.user.id, role: updated.role, status: updated.status, department: updated.department, isActive: updated.status === MembershipStatus.ACTIVE, message: "Staff membership updated successfully." };
      await tx.inventoryRequest.create({ data: { hotelId: tenant.hotelId, operation: "STAFF_MEMBERSHIP_UPDATE", requestKey: recoverable.key, fingerprint: recoverable.fingerprint, response, statusCode: 200 } });
      return { replay: response };
    }
    return updated;
  };

  let updatedMembership: any;
  if (targetMembership.status !== MembershipStatus.ACTIVE && effectiveStatus === MembershipStatus.ACTIVE) {
    try {
      const { withUsageLimitLock } = await import("@/lib/entitlements");
      const quotaResult = await withUsageLimitLock(tenant.hotelId, "maxStaff", 1, updateStaff);
      if (!quotaResult.allowed) {
        return NextResponse.json(
          { error: quotaResult.limit.code || "PLAN_LIMIT_EXCEEDED", message: quotaResult.limit.reason },
          { status: quotaResult.limit.code === "SUBSCRIPTION_STATUS_UNAVAILABLE" || quotaResult.limit.code === "USAGE_LIMIT_UNAVAILABLE" ? 503 : 403 }
        );
      }
      updatedMembership = quotaResult.value;
    } catch (error: any) {
      if (error instanceof StaffMutationError) return NextResponse.json({ error: error.message }, { status: error.status });
      if (isStaffWriteConflict(error)) return NextResponse.json({ error: "Staff membership changed concurrently. Refresh and try again." }, { status: 409 });
      if (error?.message === "PENDING_INVITATION") return NextResponse.json({ error: "Suspended memberships require an invitation accepted by the account holder." }, { status: 403 });
      if (error?.code === "SUBSCRIPTION_STATUS_UNAVAILABLE" || error?.code === "USAGE_LIMIT_UNAVAILABLE") {
        return NextResponse.json({ error: error.code, message: error.message }, { status: 503 });
      }
      throw error;
    }
  } else {
    try {
      updatedMembership = await prisma.$transaction((tx) => updateStaff(tx), { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 });
    } catch (error: any) {
      if (error instanceof StaffMutationError) return NextResponse.json({ error: error.message }, { status: error.status });
      if (isStaffWriteConflict(error)) return NextResponse.json({ error: "Staff membership changed concurrently. Refresh and try again." }, { status: 409 });
      if (roomTransactionTimedOut(error)) return NextResponse.json({ error: "Staff update timed out. Refresh and try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
      if (error?.message === "PENDING_INVITATION") return NextResponse.json({ error: "Suspended memberships require an invitation accepted by the account holder." }, { status: 403 });
      throw error;
    }
  }

  if (updatedMembership.replay) return NextResponse.json(updatedMembership.replay);
  return NextResponse.json({
    id: updatedMembership.id,
    userId: updatedMembership.user.id,
    role: updatedMembership.role,
    status: updatedMembership.status,
    department: updatedMembership.department,
    isActive: updatedMembership.status === MembershipStatus.ACTIVE,
    message: "Staff membership updated successfully.",
  });
}

// Remove or suspend staff membership in the active hotel
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.STAFF_ADMIN);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;
  const mismatch = checkStaffRequestContext(req, tenant.hotelId, tenant.userId);
  if (mismatch) return mismatch;

  // Removal can delete the target row, so keyed replay must be resolved before
  // looking it up. The saved request binds the reviewed identity and authority.
  const removalKey = (req.headers.get("idempotency-key") || "").trim();
  const removalIntent = req.headers.get("x-staff-removal-intent");
  const removalRole = req.headers.get("x-expected-staff-role");
  const removalStatus = req.headers.get("x-expected-staff-status");
  const removalUserId = req.headers.get("x-expected-staff-user-id");
  const keyedRemoval = removalKey && removalIntent === "remove-membership" ? {
    key: removalKey,
    fingerprint: mutationFingerprint(tenant.userId, { id, intent: removalIntent, role: removalRole, status: removalStatus, userId: removalUserId }),
  } : null;
  if (keyedRemoval) {
    const validation = validateMutation(req, emptySchema, await readMutationBody(req, true), { id });
    if (validation.response) return validation.response;
    if (removalKey.length < 4 || removalKey.length > 128 || req.headers.get("x-expected-hotel-id") !== tenant.hotelId || req.headers.get("x-expected-actor-id") !== tenant.userId ||
      !Object.values(HotelRole).includes(removalRole as HotelRole) || !Object.values(MembershipStatus).includes(removalStatus as MembershipStatus) ||
      !removalUserId || removalUserId.trim() !== removalUserId || removalUserId.length > 200 || req.headers.has("x-expected-invitation-id")) {
      return NextResponse.json({ error: "Valid context and reviewed membership are required for removal recovery." }, { status: 400 });
    }
    if (removalUserId === tenant.userId) return NextResponse.json({ error: "You cannot remove your own staff membership." }, { status: 400 });
    if (removalRole === HotelRole.HOTEL_OWNER && tenant.role !== HotelRole.HOTEL_OWNER) return NextResponse.json({ error: "Only hotel owners can remove another hotel owner." }, { status: 403 });
  }
  const findRemoval = async (client: any) => {
    if (!keyedRemoval) return null;
    const saved = await client.inventoryRequest.findUnique({ where: { hotelId_operation_requestKey: { hotelId: tenant.hotelId, operation: "STAFF_MEMBERSHIP_REMOVE", requestKey: keyedRemoval.key } } });
    if (!saved) return null;
    if (saved.fingerprint !== keyedRemoval.fingerprint) throw new StaffMutationError("Recovery key belongs to another staff removal.", 409);
    const response = saved.response;
    if (saved.statusCode !== 200 || !response || typeof response !== "object" || Array.isArray(response) || response.id !== id || response.ok !== true || !["deleted", "suspended"].includes(response.mode)) throw new StaffMutationError("Saved removal outcome is invalid. Independently verify it.", 409);
    return response;
  };
  if (keyedRemoval) {
    try { const previous = await findRemoval(prisma); if (previous) return NextResponse.json(previous); }
    catch (error) { if (error instanceof StaffMutationError) return NextResponse.json({ error: error.message }, { status: error.status }); return NextResponse.json({ error: "Staff removal recovery is unavailable." }, { status: 503 }); }
  }

  const targetMembership = await findHotelMembership(tenant.hotelId, id);
  if (!targetMembership) {
    return NextResponse.json(
      { error: "Staff member not found in this hotel workspace." },
      { status: 404 }
    );
  }

  // Guard: Cannot remove your own membership
  if (targetMembership.userId === tenant.userId) {
    return NextResponse.json(
      { error: "You cannot remove your own staff membership." },
      { status: 400 }
    );
  }

  // Guard: Non-owner cannot remove an owner
  if (targetMembership.role === HotelRole.HOTEL_OWNER && tenant.role !== HotelRole.HOTEL_OWNER) {
    return NextResponse.json(
      { error: "Only hotel owners can remove another hotel owner." },
      { status: 403 }
    );
  }

  // Guard: Cannot remove last owner
  if (targetMembership.role === HotelRole.HOTEL_OWNER) {
    const remainingOwners = await prisma.hotelMembership.count({
      where: {
        hotelId: tenant.hotelId,
        role: HotelRole.HOTEL_OWNER,
        status: MembershipStatus.ACTIVE,
        id: { not: targetMembership.id },
      },
    });

    if (remainingOwners === 0) {
      return NextResponse.json(
        { error: "Cannot remove the only remaining hotel owner." },
        { status: 400 }
      );
    }
  }

  if (!keyedRemoval) {
    const validation = validateMutation(req, emptySchema, await readMutationBody(req, true), { id });
    if (validation.response) return validation.response;
  }
  if (keyedRemoval && (targetMembership.id !== id || targetMembership.userId !== removalUserId || targetMembership.role !== removalRole || targetMembership.status !== removalStatus)) return NextResponse.json({ error: "Reviewed membership changed. Refresh and verify before removing." }, { status: 409 });

  // Bind first-party removal to the state the operator reviewed. In particular,
  // retrying a successful revocation must not silently become a deletion.
  const intent = req.headers.get("X-Staff-Removal-Intent");
  if (intent && intent !== "revoke-invitation" && intent !== "remove-membership") {
    return NextResponse.json({ error: "Invalid staff removal intent." }, { status: 400 });
  }
  const expectedInvitationId = req.headers.get("X-Expected-Invitation-Id");
  if (expectedInvitationId !== null && (!expectedInvitationId.trim() || expectedInvitationId !== expectedInvitationId.trim() || expectedInvitationId.length > 128 || intent !== "revoke-invitation")) {
    return NextResponse.json({ error: "Invalid invitation version or removal intent." }, { status: 400 });
  }
  let revokeRecovery: InvitationRecovery | null;
  try {
    revokeRecovery = keyedRemoval ? null : prepareInvitationRecovery(req, tenant.hotelId, tenant.userId, targetMembership.id, "revoke", intent, expectedInvitationId);
    if (revokeRecovery) { const previous = await findInvitationRecovery(prisma, revokeRecovery); if (previous) return NextResponse.json(previous); }
  } catch (error) { if (error instanceof StaffMutationError) return NextResponse.json({ error: error.message }, { status: error.status }); return NextResponse.json({ error: "Invitation recovery is unavailable." }, { status: 503 }); }
  const pending = targetMembership.status === MembershipStatus.SUSPENDED &&
    await isPendingInvitationFor(targetMembership.id, targetMembership.userId, prisma, false, expectedInvitationId ?? undefined);
  if ((intent === "revoke-invitation" && !pending) || (intent === "remove-membership" && pending)) {
    return NextResponse.json({ error: "Membership or invitation state changed. Refresh and verify before retrying." }, { status: 409 });
  }
  // Legacy requests do not identify their intent. Once an invitation was revoked,
  // treating a retry as a membership deletion would be destructive. Require a
  // refreshed, explicit removal request instead of guessing.
  if (!intent && targetMembership.status === MembershipStatus.SUSPENDED && !pending &&
      await latestInvitationActionFor(targetMembership.id, tenant.hotelId) === INVITATION_ACTIONS.REVOKED) {
    return NextResponse.json({ error: "Invitation was already revoked. Refresh and explicitly confirm any membership removal." }, { status: 409 });
  }

  // Revoke an unaccepted invitation atomically. A pending membership itself
  // may represent a legacy membership with history, so retain it suspended.
  if (pending) {
    let revoked: { response: any } | null;
    try {
      revoked = await prisma.$transaction(async (tx) => {
        if (revokeRecovery) { const previous = await findInvitationRecovery(tx, revokeRecovery); if (previous) return { response: previous }; }
        if (!(await isPendingInvitationFor(targetMembership.id, targetMembership.userId, tx, false, expectedInvitationId ?? undefined))) return null;
        const updated = await tx.hotelMembership.updateMany({
          where: { id: targetMembership.id, hotelId: tenant.hotelId, userId: targetMembership.userId, role: targetMembership.role, status: MembershipStatus.SUSPENDED },
          data: { status: MembershipStatus.SUSPENDED },
        });
        if (updated.count !== 1) return null;
        await recordInvitationResolved({ hotelId: tenant.hotelId, membershipId: targetMembership.id,
          userId: tenant.userId, action: INVITATION_ACTIONS.REVOKED, client: tx });
        const response = { id: targetMembership.id, ok: true, mode: "suspended", name: targetMembership.user.name, message: "Invitation revoked." };
        await storeInvitationRecovery(tx, revokeRecovery, response);
        return { response };
      }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 });
    } catch (error) {
      if (error instanceof StaffMutationError) return NextResponse.json({ error: error.message }, { status: error.status });
      if (isStaffWriteConflict(error)) return NextResponse.json({ error: "Staff membership changed concurrently. Refresh and verify before retrying." }, { status: 409 });
      if (roomTransactionTimedOut(error)) return NextResponse.json({ error: "Invitation revoke timed out. Refresh and try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
      throw error;
    }
    if (!revoked) return NextResponse.json({ error: "Invitation is no longer pending." }, { status: 409 });
    return NextResponse.json(revoked.response);
  }

  // Recheck the target, owner invariant and history inside the same serializable
  // transaction as the mutation and its audit. A concurrent change must not
  // turn an earlier authorization or history decision into a stale write.
  try {
    const result = await prisma.$transaction(async (tx) => {
      if (keyedRemoval) { const previous = await findRemoval(tx); if (previous) return { response: previous }; }
      const current = await tx.hotelMembership.findFirst({ where: { id: targetMembership.id, hotelId: tenant.hotelId } });
      if (!current || current.userId !== targetMembership.userId || current.role !== targetMembership.role || current.status !== targetMembership.status) {
        throw new StaffMutationError("Membership changed. Refresh and try again.", 409);
      }
      if (current.status === MembershipStatus.SUSPENDED && await isPendingInvitationFor(current.id, current.userId, tx, false)) {
        throw new StaffMutationError("Invitation state changed. Refresh and verify before retrying.", 409);
      }
      if (current.role === HotelRole.HOTEL_OWNER && current.status === MembershipStatus.ACTIVE) {
        const remaining = await tx.hotelMembership.count({ where: {
          hotelId: tenant.hotelId, role: HotelRole.HOTEL_OWNER, status: MembershipStatus.ACTIVE, id: { not: current.id },
        } });
        if (!remaining) throw new StaffMutationError("Cannot remove the only remaining hotel owner.", 400);
      }
      const [reservations, payments, housekeeping, maintenance] = await Promise.all([
        tx.reservation.count({ where: { hotelId: tenant.hotelId, createdById: current.userId } }),
        tx.payment.count({ where: { hotelId: tenant.hotelId, cashierId: current.userId } }),
        tx.housekeepingTask.count({ where: { hotelId: tenant.hotelId, assigneeId: current.userId } }),
        tx.maintenanceTicket.count({ where: { hotelId: tenant.hotelId, assigneeId: current.userId } }),
      ]);
      const hasHistory = reservations + payments + housekeeping + maintenance > 0;
      if (hasHistory) {
        await tx.hotelMembership.update({ where: { id: current.id }, data: { status: MembershipStatus.SUSPENDED } });
      } else {
        await tx.hotelMembership.delete({ where: { id: current.id } });
      }
      await recordAudit({
        hotelId: tenant.hotelId, userId: tenant.userId,
        action: hasHistory ? "STAFF_MEMBERSHIP_SUSPENDED" : "STAFF_MEMBERSHIP_REMOVED",
        entity: "HOTEL_MEMBERSHIP", entityId: current.id,
        metadata: { targetUserId: current.userId, role: current.role,
          ...(hasHistory ? { reason: "Existing activity in this hotel" } : {}) },
      }, tx, { strict: true });
      if (keyedRemoval) {
        const response = { id: current.id, ok: true, mode: hasHistory ? "suspended" : "deleted" };
        await tx.inventoryRequest.create({ data: { hotelId: tenant.hotelId, operation: "STAFF_MEMBERSHIP_REMOVE", requestKey: keyedRemoval.key, fingerprint: keyedRemoval.fingerprint, response, statusCode: 200 } });
        return { response };
      }
      return { hasHistory };
    }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 });

    if ("response" in result) return NextResponse.json(result.response);
    return NextResponse.json(result.hasHistory ? {
      ok: true, mode: "suspended", name: targetMembership.user.name,
      message: `${targetMembership.user.name} has existing activity on record in this hotel. Membership was suspended instead of deleted to protect historical logs.`,
    } : {
      ok: true, mode: "deleted", name: targetMembership.user.name,
      message: `${targetMembership.user.name} was removed from this hotel workspace.`,
    });
  } catch (error) {
    if (error instanceof StaffMutationError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (isStaffWriteConflict(error)) return NextResponse.json({ error: "Staff membership changed concurrently. Refresh and try again." }, { status: 409 });
    if (roomTransactionTimedOut(error)) return NextResponse.json({ error: "Staff removal timed out. Refresh and try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    throw error;
  }
}
