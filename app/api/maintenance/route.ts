import { NextResponse } from "next/server";
import { loadMaintenanceSnapshot } from "@/lib/maintenance-snapshot";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { notify } from "@/lib/notifications";
import { AuditPersistenceError, recordAudit } from "@/lib/audit";
import { roomLifecycleConflict, roomTransactionTimedOut } from "@/lib/room-lifecycle-errors";
import { maskMaintenanceAssignee } from "@/lib/maintenance-assignee";
import { z } from "zod";
import { createHash } from "node:crypto";

const createTicketSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  priority: z.enum(["low", "normal", "high"]).optional(),
  roomId: z.string().trim().max(200).nullable().optional(),
  takeOutOfService: z.boolean().optional(),
}).refine((value) => !value.takeOutOfService || !!value.roomId, { message: "Select a room to take it out of service." });

export async function GET(req: Request) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MAINTENANCE);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "MAINTENANCE", "read");
  if (blocked) return blocked;

  const expectedHotel = req.headers.get("x-expected-hotel-id");
  const expectedActor = req.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== tenant.hotelId) || (expectedActor && expectedActor !== tenant.userId)) return NextResponse.json({ error: "The active hotel or user changed. Refresh the maintenance board." }, { status: 409, headers: { "Cache-Control": "no-store" } });
  try {
    const snapshot = await loadMaintenanceSnapshot(tenant.hotelId);
    return NextResponse.json(snapshot.tickets, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (roomTransactionTimedOut(error)) {
      console.error("Maintenance snapshot transaction expired:", error);
      return NextResponse.json({ error: "Maintenance board is temporarily unavailable. Please try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    throw error;
  }
}

export async function POST(req: Request) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MAINTENANCE);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "MAINTENANCE");
  if (blocked) return blocked;

  let raw: unknown;
  try { raw = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }); }
  const parsed = createTicketSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Invalid maintenance ticket.", issues: parsed.error.issues.map(({ code, path, message }) => ({ code, path, message })) }, { status: 400 });
  const body = parsed.data;

  const roomId = typeof body.roomId === "string" && body.roomId ? body.roomId : null;
  const expectedHotel = req.headers.get("x-expected-hotel-id");
  const expectedActor = req.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== tenant.hotelId) || (expectedActor && expectedActor !== tenant.userId)) return NextResponse.json({ error: "The active hotel or user changed; recover this request in its original context." }, { status: 409 });
  const key = req.headers.get("idempotency-key")?.trim();
  if (key !== undefined && (key.length < 4 || key.length > 128)) return NextResponse.json({ error: "Idempotency key must contain 4 to 128 characters." }, { status: 400 });
  const fingerprint = createHash("sha256").update(JSON.stringify(["maintenance-create-v1", tenant.hotelId, tenant.userId, body.title, body.description || null, body.priority || "normal", roomId, body.takeOutOfService === true])).digest("hex");
  const result = await prisma.$transaction(async (tx) => {
    const lockKey = `hotel-${tenant.hotelId}-reservation-create`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;
    if (key) {
      // Audit and ticket commit together under the same hotel lock. A missing or
      // altered audit record is an operational integrity issue; never assume
      // this protects against direct SQL, old writers or audit-log deletion.
      const matches = await tx.auditLog.findMany({ where: { hotelId: tenant.hotelId, action: "MAINTENANCE_CREATED", entity: "MaintenanceTicket", metadata: { path: ["idempotencyKey"], equals: key } }, select: { entityId: true, userId: true, metadata: true }, take: 2 });
      if (matches.length > 1) return { error: "Multiple recovery records match this key. Contact a manager.", status: 409 } as const;
      if (matches.length === 1) {
        const prior = matches[0];
        const metadata = prior.metadata && typeof prior.metadata === "object" && !Array.isArray(prior.metadata) ? prior.metadata as Record<string, unknown> : {};
        if (prior.userId !== tenant.userId || metadata.requestFingerprint !== fingerprint || !prior.entityId) return { error: "This idempotency key belongs to another request.", status: 409 } as const;
        const ticket = await tx.maintenanceTicket.findFirst({ where: { id: prior.entityId, hotelId: tenant.hotelId } });
        if (!ticket) return { error: "The original ticket is unavailable; do not create another until it is verified.", status: 409 } as const;
        if (ticket.roomId && !(await tx.room.findFirst({ where: { id: ticket.roomId, hotelId: tenant.hotelId }, select: { id: true } }))) return { error: "The ticket's room link cannot be verified. Contact a manager; do not create another ticket.", status: 409 } as const;
        return { ticket: await maskMaintenanceAssignee(ticket, tenant.hotelId, tx), roomHeld: metadata.roomHeld === true, replay: true } as const;
      }
    }
    let holdRoom = false;
    if (roomId) {
      const activeRoom = await tx.room.findFirst({
        where: { id: roomId, hotelId: tenant.hotelId, isActive: true },
        select: { id: true, status: true },
      });
      if (!activeRoom) return { error: "That room is no longer part of the active hotel inventory.", status: 400 } as const;
      const stay = await tx.reservationRoom.findFirst({ where: { roomId, reservation: { hotelId: tenant.hotelId, status: "CHECKED_IN" } }, select: { id: true } });
      const occupied = activeRoom.status === "OCCUPIED" || !!stay;
      if (body.takeOutOfService && occupied) return { error: "An occupied room cannot be taken out of service. Coordinate with the front desk first.", status: 409 } as const;
      if (body.takeOutOfService && activeRoom.status === "OUT_OF_ORDER") {
        const denied = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
        if (denied) return { denied } as const;
      }
      holdRoom = !occupied && (activeRoom.status !== "OUT_OF_ORDER" || body.takeOutOfService === true);
    }
    const created = await tx.maintenanceTicket.create({
      data: {
        hotelId: tenant.hotelId,
        title: body.title,
        description: body.description || null,
        priority: body.priority || "normal",
        roomId,
        status: "OPEN",
      },
    });
    if (roomId && holdRoom) {
      await tx.room.update({
        where: { id_hotelId: { id: roomId, hotelId: tenant.hotelId } },
        data: { status: "MAINTENANCE" },
      });
    }
    await recordAudit({ hotelId: tenant.hotelId, userId: tenant.userId, action: "MAINTENANCE_CREATED", entity: "MaintenanceTicket", entityId: created.id, metadata: { roomId, roomHeld: holdRoom, ...(key ? { idempotencyKey: key, requestFingerprint: fingerprint } : {}) } }, tx, { strict: true });
    return { ticket: created, roomHeld: holdRoom, replay: false } as const;
  }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 }).catch((error: unknown) => {
    if (roomLifecycleConflict(error) || (error instanceof AuditPersistenceError && roomLifecycleConflict(error.cause))) {
      return { error: "The ticket or room changed concurrently. Retry the same request.", status: 409 } as const;
    }
    if (roomTransactionTimedOut(error)) {
      console.error("Maintenance create transaction expired:", error);
      return { error: "Maintenance request timed out. Refresh and try again.", status: 503 } as const;
    }
    throw error;
  });
  if ("denied" in result && result.denied) return result.denied;
  if ("error" in result) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, ...(typeof result.status === "number" && result.status >= 500 ? { headers: { "Cache-Control": "no-store" } } : {}) },
    );
  }
  const ticket = result.ticket;
  if (result.replay) return NextResponse.json(ticket, { status: 200 });

  // Whoever raised the ticket knows about it; the point of the notification is
  // that the people who fix and pay for things find out without being told.
  try {
    const room = roomId
      ? await prisma.room.findFirst({ where: { id: roomId, hotelId: tenant.hotelId }, select: { number: true } })
      : null;
    await notify({
      hotelId: tenant.hotelId,
      type: "MAINTENANCE",
      title: `Maintenance: ${ticket.title}`,
      message: `${room ? `Room ${room.number} - ` : ""}${ticket.priority} priority ticket opened${
        result.roomHeld ? "; the room has been taken out of service" : ""
      }.`,
    });
  } catch (error) {
    // The ticket and audit have already committed; notification enrichment
    // must not cause an apparent failed request and a duplicate retry.
    console.error("Could not prepare maintenance notification:", error);
  }

  return NextResponse.json(ticket, { status: 201 });
}
