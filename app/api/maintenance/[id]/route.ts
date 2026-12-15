import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { findActiveHotelStaff } from "@/lib/hotel-staff";
import { maskMaintenanceAssignee } from "@/lib/maintenance-assignee";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { AuditPersistenceError, recordAudit } from "@/lib/audit";
import { createHash } from "node:crypto";
import { roomLifecycleConflict, roomTransactionTimedOut } from "@/lib/room-lifecycle-errors";
import { z } from "zod";

const updateTicketSchema = z.strictObject({
  status: z.enum(["OPEN", "IN_PROGRESS", "WAITING_PARTS", "COMPLETED"]).optional(),
  assigneeId: z.string().max(200).nullable().optional(),
  priority: z.enum(["low", "normal", "high"]).optional(),
  description: z.string().max(2000).nullable().optional(),
  cost: z.number().finite().min(0).max(99999999.99).nullable().optional(),
}).refine(value => Object.keys(value).length > 0);

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MAINTENANCE);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "MAINTENANCE");
  if (blocked) return blocked;

  const existing = await prisma.maintenanceTicket.findFirst({
    where: { id, hotelId: tenant.hotelId },
  });
  if (!existing) {
    return NextResponse.json({ error: "Maintenance ticket not found." }, { status: 404 });
  }

  let raw: unknown;
  try { raw = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }); }
  const parsed = updateTicketSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Invalid maintenance update.", issues: parsed.error.issues.map(({ code, path, message }) => ({ code, path, message })) }, { status: 400 });
  const body = parsed.data;
  const expectedHotel = req.headers.get("x-expected-hotel-id");
  const expectedActor = req.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== tenant.hotelId) || (expectedActor && expectedActor !== tenant.userId)) return NextResponse.json({ error: "The active hotel or user changed; recover this request in its original context." }, { status: 409 });
  const key = req.headers.get("idempotency-key")?.trim();
  if (key !== undefined && (key.length < 4 || key.length > 128)) return NextResponse.json({ error: "Idempotency key must contain 4 to 128 characters." }, { status: 400 });
  const expectedUpdatedAt = req.headers.get("x-expected-ticket-updated-at");
  if (key && (!expectedUpdatedAt || !Number.isFinite(Date.parse(expectedUpdatedAt)) || new Date(expectedUpdatedAt).toISOString() !== expectedUpdatedAt)) return NextResponse.json({ error: "A valid ticket version is required for recovery." }, { status: 400 });
  const fingerprint = createHash("sha256").update(JSON.stringify(["maintenance-update-v1", tenant.hotelId, tenant.userId, id, expectedUpdatedAt, body.status ?? null, body.assigneeId === undefined ? ["unset"] : ["set", body.assigneeId?.trim() || null], body.priority ?? null, body.description === undefined ? ["unset"] : ["set", body.description], body.cost === undefined ? ["unset"] : ["set", body.cost]])).digest("hex");

  let assigneeId: string | null | undefined;
  if (body.assigneeId !== undefined) {
    if (body.assigneeId !== null && typeof body.assigneeId !== "string") {
      return NextResponse.json({ error: "Assignee must be a staff member in this hotel." }, { status: 400 });
    }
    assigneeId = typeof body.assigneeId === "string" ? body.assigneeId.trim() || null : null;
  }

  const result = await prisma.$transaction(async (tx) => {
    const lockKey = `hotel-${tenant.hotelId}-reservation-create`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;
    if (key) {
      const matches = await tx.auditLog.findMany({ where: { hotelId: tenant.hotelId, action: "MAINTENANCE_UPDATE_REQUEST", entity: "MaintenanceTicket", metadata: { path: ["idempotencyKey"], equals: key } }, select: { entityId: true, userId: true, metadata: true }, take: 2 });
      if (matches.length > 1) return { error: "Multiple recovery records match this key. Contact a manager.", status: 409 } as const;
      if (matches.length === 1) {
        const prior = matches[0];
        const metadata = prior.metadata && typeof prior.metadata === "object" && !Array.isArray(prior.metadata) ? prior.metadata as Record<string, unknown> : {};
        if (prior.entityId !== id || prior.userId !== tenant.userId || metadata.requestFingerprint !== fingerprint) return { error: "This idempotency key belongs to another request.", status: 409 } as const;
        const ticket = await tx.maintenanceTicket.findFirst({ where: { id, hotelId: tenant.hotelId } });
        if (!ticket) return { error: "The original ticket is unavailable. Verify the update before retrying.", status: 409 } as const;
        if (ticket.roomId && !(await tx.room.findFirst({ where: { id: ticket.roomId, hotelId: tenant.hotelId }, select: { id: true } }))) return { error: "The ticket's room link cannot be verified. Contact a manager.", status: 409 } as const;
        return { ticket: await maskMaintenanceAssignee(ticket, tenant.hotelId, tx) } as const;
      }
    }
    if (assigneeId && !(await findActiveHotelStaff(tenant.hotelId, assigneeId, tx))) return { error: "Choose an active staff member from this hotel.", status: 400 } as const;
    const current = await tx.maintenanceTicket.findFirst({ where: { id, hotelId: tenant.hotelId } });
    if (!current) return { error: "Maintenance ticket not found.", status: 404 } as const;
    if (current.roomId && !(await tx.room.findFirst({ where: { id: current.roomId, hotelId: tenant.hotelId }, select: { id: true } }))) return { error: "The ticket's room link cannot be verified. Contact a manager.", status: 409 } as const;
    if (key && current.updatedAt.toISOString() !== expectedUpdatedAt) return { error: "This ticket changed since it was opened. Refresh and review it before updating.", status: 409 } as const;
    const reopening = current.status === "COMPLETED" && body.status !== undefined && body.status !== "COMPLETED";
    if (reopening) {
      const denied = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
      if (denied) return { denied } as const;
      if (body.status !== "OPEN") return { error: "Reopened tickets must return to OPEN.", status: 409 } as const;
      if (current.roomId) {
        // Keep occupied rooms occupied; a guest must not disappear from the room
        // board. Other active rooms are held out of service for the repair.
        const stay = await tx.reservationRoom.findFirst({ where: { roomId: current.roomId, reservation: { hotelId: tenant.hotelId, status: "CHECKED_IN" } }, select: { id: true } });
        if (!stay) await tx.room.updateMany({
          where: { id: current.roomId, hotelId: tenant.hotelId, isActive: true, status: { in: ["AVAILABLE", "READY", "RESERVED", "DIRTY", "CLEANING"] } },
          data: { status: "MAINTENANCE" },
        });
      }
    }
    const updated = await tx.maintenanceTicket.updateMany({
      where: { id, hotelId: tenant.hotelId },
      data: {
        status: body.status ?? undefined,
        assigneeId,
        priority: body.priority ?? undefined,
        description: body.description === undefined ? undefined : body.description,
        cost: body.cost !== undefined ? body.cost : undefined,
      },
    });
    if (updated.count !== 1) return { error: "Maintenance ticket not found.", status: 404 } as const;
    const saved = await tx.maintenanceTicket.findFirst({
      where: { id, hotelId: tenant.hotelId },
    });
    if (saved && current.status !== "COMPLETED" && body.status === "COMPLETED" && saved.roomId) {
      // Completing a ticket does not prove that a room is free or clean. Only
      // release an actual maintenance room after all other repairs are closed,
      // and send it through housekeeping rather than making it bookable.
      const [otherTicket, stay] = await Promise.all([
        tx.maintenanceTicket.findFirst({ where: { hotelId: tenant.hotelId, roomId: saved.roomId, status: { not: "COMPLETED" } }, select: { id: true } }),
        tx.reservationRoom.findFirst({ where: { roomId: saved.roomId, reservation: { hotelId: tenant.hotelId, status: "CHECKED_IN" } }, select: { id: true } }),
      ]);
      if (!otherTicket && !stay) {
        const released = await tx.room.updateMany({
          where: { id: saved.roomId, hotelId: tenant.hotelId, status: "MAINTENANCE" },
          data: { status: "DIRTY" },
        });
        if (released.count === 1) {
          const task = await tx.housekeepingTask.findFirst({
            where: { hotelId: tenant.hotelId, roomId: saved.roomId, status: { not: "READY" } },
            select: { id: true },
          });
          if (task) {
            await tx.housekeepingTask.updateMany({
              where: { hotelId: tenant.hotelId, roomId: saved.roomId, status: { not: "READY" } },
              data: { status: "NEEDS_CLEANING" },
            });
          } else {
            await tx.housekeepingTask.create({ data: { hotelId: tenant.hotelId, roomId: saved.roomId, status: "NEEDS_CLEANING", priority: "normal" } });
          }
        }
      }
    }
    if (saved && body.status && body.status !== current.status) {
      await recordAudit({ hotelId: tenant.hotelId, userId: tenant.userId, action: "MAINTENANCE_STATUS_CHANGED", entity: "MaintenanceTicket", entityId: id, metadata: { from: current.status, to: body.status, roomId: current.roomId } }, tx, { strict: true });
    }
    if (key && saved) await recordAudit({ hotelId: tenant.hotelId, userId: tenant.userId, action: "MAINTENANCE_UPDATE_REQUEST", entity: "MaintenanceTicket", entityId: id, metadata: { idempotencyKey: key, requestFingerprint: fingerprint } }, tx, { strict: true });
    return { ticket: saved ? await maskMaintenanceAssignee(saved, tenant.hotelId, tx) : saved } as const;
  }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 }).catch((error: unknown) => {
    if (roomLifecycleConflict(error) || (error instanceof AuditPersistenceError && roomLifecycleConflict(error.cause))) {
      return { error: "Room changed concurrently. Refresh and try again.", status: 409 } as const;
    }
    if (roomTransactionTimedOut(error)) {
      console.error("Maintenance update transaction expired:", error);
      return { error: "Maintenance update timed out. Refresh and try again.", status: 503 } as const;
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
  return NextResponse.json(result.ticket);
}
