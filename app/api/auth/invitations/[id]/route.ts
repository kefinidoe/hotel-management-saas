import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { isDatabaseConfigured } from "@/lib/db-safety-guard";
import { isSameOriginRequest } from "@/lib/request-origin";

export const dynamic = "force-dynamic";

/**
 * Accept or decline a membership invitation.
 *
 * Only the invitee can do this: the membership must belong to the signed-in
 * user and must still be an unaccepted invitation. Accepting is the only path
 * that turns an invitation into access, and it enforces the plan's staff limit
 * at that moment (an invitation does not reserve a seat).
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // Offline preview: refuse before the Prisma-backed auth config is evaluated,
  // matching the other database-backed auth routes.
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Invitations are unavailable while the database is not configured." },
      { status: 503 }
    );
  }

  if (!isSameOriginRequest(req)) return NextResponse.json({ error: "CSRF_ORIGIN_INVALID" }, { status: 403 });

  const { authOptions } = await import("@/lib/auth");
  const { prisma } = await import("@/lib/prisma");
  const { withUsageLimitLock } = await import("@/lib/entitlements");
  const { isPendingInvitationFor, recordInvitationResolved, INVITATION_ACTIONS } = await import("@/lib/invitations");

  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  }

  const { limitAuthRequest } = await import("@/lib/auth-rate-limit");
  const limited = await limitAuthRequest(req, "invitation", session.user.id);
  if (limited) return limited;

  let body: any;
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "INVALID_REQUEST_BODY" }, { status: 400 });
  }
  if (!body || (body.action !== "accept" && body.action !== "decline")) {
    return NextResponse.json({ error: "An explicit invitation decision is required." }, { status: 400 });
  }
  const decision = body.action;
  const expectedEventId = req.headers.get("X-Expected-Invitation-Id");
  if (expectedEventId !== null && (!expectedEventId.trim() || expectedEventId.length > 128)) {
    return NextResponse.json({ error: "Invalid invitation version." }, { status: 400 });
  }

  const key = (req.headers.get("Idempotency-Key") || "").trim();
  const expectedActor = req.headers.get("X-Expected-Actor-Id");
  const expectedHotel = req.headers.get("X-Expected-Hotel-Id");
  if (expectedActor && expectedActor !== session.user.id) return NextResponse.json({ error: "ACCOUNT_CONTEXT_MISMATCH" }, { status: 409 });
  if (key && (key.length < 4 || key.length > 128 || expectedActor !== session.user.id || !expectedHotel || !expectedEventId)) return NextResponse.json({ error: "A valid recovery key, account, hotel and invitation version are required." }, { status: 400 });
  // Look up only the signed-in user's membership before checking a recovery key.
  const membership = await prisma.hotelMembership.findFirst({
    where: { id, userId: session.user.id },
    include: { hotel: { select: { id: true, name: true, slug: true, status: true } } },
  });
  if (!membership) return NextResponse.json({ error: "Invitation not found." }, { status: 404 });
  const membershipHotelId = membership.hotelId;
  if (expectedHotel && expectedHotel !== membershipHotelId) return NextResponse.json({ error: "ACCOUNT_CONTEXT_MISMATCH" }, { status: 409 });
  const { mutationFingerprint } = await import("@/lib/inventory-idempotency");
  const fingerprint = key ? mutationFingerprint(session.user.id, { id, decision, expectedEventId }) : null;
  const replayWhere = { hotelId_operation_requestKey: { hotelId: membership.hotelId, operation: "INVITATION_DECISION", requestKey: key } };
  async function replay(client: typeof prisma | any) {
    const previous = await client.inventoryRequest.findUnique({ where: replayWhere });
    if (!previous) return null;
    if (previous.fingerprint !== fingerprint) throw new Error("INVITATION_KEY_CONFLICT");
    const response = previous.response;
    if (previous.statusCode !== 200 || !response || typeof response !== "object" || Array.isArray(response) || response.ok !== true || response.decision !== (decision === "accept" ? "accepted" : "declined") || response.invitationId !== id || (decision === "accept" && (response.membership?.id !== id || response.membership?.hotelId !== membershipHotelId || response.membership?.status !== "ACTIVE"))) throw new Error("INVITATION_REPLAY_INVALID");
    return response;
  }
  if (key) {
    try {
      const active = await prisma.user.findUnique({ where: { id: session.user.id }, select: { isActive: true } });
      if (!active?.isActive) return NextResponse.json({ error: "Invitation not found." }, { status: 404 });
      const previous = await replay(prisma);
      if (previous) return NextResponse.json(previous, { headers: { "Cache-Control": "no-store" } });
    } catch (error: any) {
      if (error?.message === "INVITATION_KEY_CONFLICT" || error?.message === "INVITATION_REPLAY_INVALID") return NextResponse.json({ error: "Saved invitation outcome conflicts or is invalid. Verify it independently." }, { status: 409 });
      return NextResponse.json({ error: "Invitation recovery unavailable." }, { status: 503 });
    }
  }
  // No arbitrary membership IDs are exposed to another account.
  const pending = await isPendingInvitationFor(id, session.user.id, prisma, true, expectedEventId ?? undefined);
  if (!pending) return NextResponse.json({ error: "Invitation not found." }, { status: 404 });

  if (!["ACTIVE", "TRIALING"].includes(membership.hotel.status)) {
    return NextResponse.json(
      { error: "HOTEL_UNAVAILABLE", message: "This hotel is not accepting members right now." },
      { status: 409 }
    );
  }

  // Recheck ownership, state, expiry, and hotel status inside the transaction.
  // Conditional writes ensure that a replay or concurrent resolution cannot
  // transition a membership which is no longer suspended.
  const resolve = async (tx: any) => {
    const activeUser = await tx.user.findUnique({ where: { id: session.user.id }, select: { isActive: true } });
    if (!activeUser?.isActive) throw new Error("INVITATION_NOT_AVAILABLE");
    if (key) {
      const previous = await replay(tx);
      if (previous) return { replay: previous };
    }
    const pendingNow = await isPendingInvitationFor(id, session.user.id, tx, true, expectedEventId ?? undefined);
    const current = await tx.hotelMembership.findUnique({
      where: { id },
      include: { hotel: { select: { id: true, name: true, slug: true, status: true } } },
    });
    if (!pendingNow || !current || current.userId !== session.user.id || current.hotelId !== membership.hotelId ||
        !["ACTIVE", "TRIALING"].includes(current.hotel.status)) throw new Error("INVITATION_NOT_AVAILABLE");
    const where = { id, userId: session.user.id, hotelId: membership.hotelId, status: "SUSPENDED" as const };
    const changed = await tx.hotelMembership.updateMany({ where, data: { status: decision === "decline" ? "SUSPENDED" : "ACTIVE" } });
    if (changed.count !== 1) throw new Error("INVITATION_NOT_AVAILABLE");
    await recordInvitationResolved({
      hotelId: membership.hotelId, membershipId: id, userId: session.user.id,
      action: decision === "decline" ? INVITATION_ACTIONS.DECLINED : INVITATION_ACTIONS.ACCEPTED,
      client: tx,
    });
    const response = { ok: true, decision: decision === "accept" ? "accepted" : "declined", invitationId: id,
      ...(decision === "accept" ? { membership: { id: current.id, hotelId: current.hotelId, hotelName: current.hotel.name, role: current.role, status: "ACTIVE" } } : {}) };
    if (key) await tx.inventoryRequest.create({ data: { hotelId: membership.hotelId, operation: "INVITATION_DECISION", requestKey: key, fingerprint: fingerprint!, statusCode: 200, response } });
    return { response };
  };

  try {
    if (decision === "decline") {
      const result = await prisma.$transaction(resolve, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 });
      return NextResponse.json(result.replay ?? result.response);
    }
    const result = await withUsageLimitLock(membership.hotelId, "maxStaff", 1, resolve);
    if (!result.allowed) {
      return NextResponse.json(
        { error: result.limit.code || "PLAN_LIMIT_EXCEEDED", message: result.limit.reason },
        { status: result.limit.code === "SUBSCRIPTION_STATUS_UNAVAILABLE" || result.limit.code === "USAGE_LIMIT_UNAVAILABLE" ? 503 : 403 }
      );
    }
    return NextResponse.json(result.value.replay ?? result.value.response);
  } catch (error: any) {
    if (error?.message === "INVITATION_KEY_CONFLICT" || error?.message === "INVITATION_REPLAY_INVALID") return NextResponse.json({ error: "Saved invitation outcome conflicts or is invalid. Verify it independently." }, { status: 409 });
    if (error?.message === "INVITATION_NOT_AVAILABLE") return NextResponse.json({ error: "Invitation not found." }, { status: 404 });
    if (error?.code === "P2034" || error?.code === "40001") return NextResponse.json({ error: "Invitation changed concurrently. Refresh and verify before retrying." }, { status: 409 });
    if (error?.code === "P2028" || error?.code === "P2024") return NextResponse.json({ error: "Invitation request timed out. Refresh and try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    if (error?.code === "SUBSCRIPTION_STATUS_UNAVAILABLE" || error?.code === "USAGE_LIMIT_UNAVAILABLE") {
      return NextResponse.json({ error: error.code, message: error.message }, { status: 503 });
    }
    console.error("Failed to resolve invitation:", error);
    return NextResponse.json({ error: "Could not resolve the invitation." }, { status: 500 });
  }
}
