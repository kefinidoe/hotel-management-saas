import { readMutationBody, validateMutation, housekeepingSchema } from "@/lib/staff-settings-validation";
import { NextResponse } from "next/server";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { findActiveHotelStaff } from "@/lib/hotel-staff";
import { HOUSEKEEPING_TRANSITIONS } from "@/lib/housekeeping-transitions";
import { AuditPersistenceError, recordAudit } from "@/lib/audit";
import { roomLifecycleConflict, roomTransactionTimedOut } from "@/lib/room-lifecycle-errors";
import { mutationFingerprint } from "@/lib/inventory-idempotency";
import { notify } from "@/lib/notifications";

const ROOM_STATUS_FOR: Record<string, string> = {
  NEEDS_CLEANING: "DIRTY",
  IN_PROGRESS: "CLEANING",
  READY_FOR_INSPECTION: "CLEANING",
  READY: "AVAILABLE",
};

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.HOUSEKEEPING);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "HOUSEKEEPING");
  if (blocked) return blocked;

  const expectedHotel = req.headers.get("x-expected-hotel-id");
  const expectedActor = req.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== tenant.hotelId) || (expectedActor && expectedActor !== tenant.userId)) return NextResponse.json({ error: "Hotel or user changed. Return to the original context." }, { status: 409 });
  const key = (req.headers.get("idempotency-key") || "").trim();
  const expectedStatus = req.headers.get("x-expected-task-status");
  const expectedUpdatedAt = req.headers.get("x-expected-task-updated-at");
  if (key && (key.length < 4 || key.length > 128 || expectedHotel !== tenant.hotelId || expectedActor !== tenant.userId || !expectedStatus || !(expectedStatus in HOUSEKEEPING_TRANSITIONS) || !expectedUpdatedAt || !Number.isFinite(Date.parse(expectedUpdatedAt)) || new Date(expectedUpdatedAt).toISOString() !== expectedUpdatedAt)) return NextResponse.json({ error: "Recovery requires a valid key, reviewed status, hotel and user." }, { status: 400 });
  const validation = validateMutation(req, housekeepingSchema, await readMutationBody(req), { id });
  if (validation.response) return validation.response;
  const body = validation.data;
  if (body.maintenanceIssue) {
    const maintenanceBlocked = await requireModule(tenant.hotelId, "MAINTENANCE");
    if (maintenanceBlocked) return maintenanceBlocked;
  }

  const existing = await prisma.housekeepingTask.findFirst({
    where: { id, hotelId: tenant.hotelId },
  });
  if (!existing) {
    return NextResponse.json({ error: "Housekeeping task not found." }, { status: 404 });
  }


  let assigneeId: string | null | undefined;
  if (body.assigneeId !== undefined) {
    if (body.assigneeId !== null && typeof body.assigneeId !== "string") {
      return NextResponse.json({ error: "Assignee must be a staff member in this hotel." }, { status: 400 });
    }
    assigneeId = typeof body.assigneeId === "string" ? body.assigneeId.trim() || null : null;
  }

  const hotelId = tenant.hotelId;
  const fingerprint = key ? mutationFingerprint(tenant.userId, { id, body, expectedStatus, expectedUpdatedAt }) : null;
  const result = await prisma.$transaction(async (tx) => {
    const lockKey = `hotel-${tenant.hotelId}-reservation-create`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;
    if (key) {
      const previous = await tx.inventoryRequest.findUnique({ where: { hotelId_operation_requestKey: { hotelId: tenant.hotelId, operation: "HOUSEKEEPING_UPDATE", requestKey: key } } });
      if (previous) {
        if (previous.fingerprint !== fingerprint) return { error: "Recovery key belongs to a different request.", status: 409 } as const;
        const saved = previous.response as { id?: unknown; status?: unknown } | null;
        if (previous.statusCode !== 200 || !saved || typeof saved !== "object" || saved.id !== id || typeof saved.status !== "string" || !(saved.status in HOUSEKEEPING_TRANSITIONS) || (body.status !== undefined && saved.status !== body.status)) return { error: "Saved outcome is invalid. Independently verify the task.", status: 409 } as const;
        return { task: saved, replay: true } as const;
      }
    }
    if (assigneeId && !(await findActiveHotelStaff(tenant.hotelId, assigneeId, tx))) return { error: "Choose an active staff member from this hotel.", status: 400 } as const;
    const current = await tx.housekeepingTask.findFirst({ where: { id, hotelId: tenant.hotelId } });
    if (!current) return { error: "Housekeeping task not found.", status: 404 } as const;
    const linkedRoom = await tx.room.findUnique({ where: { id_hotelId: { id: current.roomId, hotelId: tenant.hotelId } }, select: { status: true, isActive: true } });
    if (!linkedRoom?.isActive) return { error: "Room link is unavailable or inactive. Ask a manager to review this task.", status: 409 } as const;
    if (key && (current.status !== expectedStatus || current.updatedAt.toISOString() !== expectedUpdatedAt)) return { error: "Task changed. Refresh and review before updating.", status: 409 } as const;
    async function finish(task: { id: string; status: string } | null, inspectionTicketCreated = false) {
      if (!task) throw new Error("Updated task could not be read.");
      if (key && fingerprint) {
        const response = { id: task.id, status: task.status };
        await tx.inventoryRequest.create({ data: { hotelId, operation: "HOUSEKEEPING_UPDATE", requestKey: key, fingerprint, statusCode: 200, response } });
        return { task: response, inspectionTicketCreated } as const;
      }
      return { task, inspectionTicketCreated } as const;
    }
    if (body.maintenanceIssue) {
      if (current.status !== "READY_FOR_INSPECTION") return { error: "Only a room awaiting inspection can be failed for a maintenance defect. Refresh and try again.", status: 409 } as const;
      if (linkedRoom.status !== "CLEANING") return { error: "The room is no longer awaiting inspection. Refresh and review its status.", status: 409 } as const;
      const [stay, openTicket] = await Promise.all([
        tx.reservationRoom.findFirst({ where: { hotelId: tenant.hotelId, roomId: current.roomId, reservation: { hotelId: tenant.hotelId, status: "CHECKED_IN" } }, select: { id: true } }),
        tx.maintenanceTicket.findFirst({ where: { hotelId: tenant.hotelId, roomId: current.roomId, status: { not: "COMPLETED" } }, select: { id: true } }),
      ]);
      if (stay || openTicket) return { error: "The room has an active stay or an open maintenance ticket. Resolve it before reporting another inspection defect.", status: 409 } as const;
      const changed = await tx.room.updateMany({ where: { id: current.roomId, hotelId: tenant.hotelId, isActive: true, status: "CLEANING" }, data: { status: "MAINTENANCE" } });
      if (changed.count !== 1) throw new Error("Room changed while reporting inspection defect.");
      const updated = await tx.housekeepingTask.updateMany({ where: { id, hotelId: tenant.hotelId, status: "READY_FOR_INSPECTION" }, data: { status: "NEEDS_CLEANING" } });
      if (updated.count !== 1) throw new Error("Inspection task changed while reporting defect.");
      const ticket = await tx.maintenanceTicket.create({ data: { hotelId: tenant.hotelId, roomId: current.roomId, title: "Inspection defect", description: body.maintenanceIssue, status: "OPEN", priority: "normal" } });
      await recordAudit({ hotelId: tenant.hotelId, userId: tenant.userId, action: "HOUSEKEEPING_INSPECTION_FAILED_MAINTENANCE", entity: "HousekeepingTask", entityId: id, metadata: { roomId: current.roomId, from: current.status, to: "NEEDS_CLEANING", maintenanceTicketId: ticket.id, reason: body.maintenanceIssue } }, tx, { strict: true });
      const task = await tx.housekeepingTask.findFirst({ where: { id, hotelId: tenant.hotelId } });
      return finish(task, true);
    }
    const changesStatus = body.status !== undefined && body.status !== current.status;
    let roomStatus: string | undefined;
    if (changesStatus && body.status) {
      if (!HOUSEKEEPING_TRANSITIONS[current.status]?.includes(body.status)) return { error: "This cleaning transition is not allowed. Refresh the task and follow cleaning and inspection in order.", status: 409 } as const;
      if (!["DIRTY", "CLEANING"].includes(linkedRoom.status)) return { error: "The room is no longer available for this cleaning task. Refresh and review its status.", status: 409 } as const;
      const [stay, maintenance] = await Promise.all([
        tx.reservationRoom.findFirst({ where: { hotelId: tenant.hotelId, roomId: current.roomId, reservation: { hotelId: tenant.hotelId, status: "CHECKED_IN" } }, select: { id: true } }),
        tx.maintenanceTicket.findFirst({ where: { hotelId: tenant.hotelId, roomId: current.roomId, status: { not: "COMPLETED" } }, select: { id: true } }),
      ]);
      if (stay || maintenance) return { error: "The room has an active stay or an open maintenance ticket. Resolve it before changing cleaning status.", status: 409 } as const;
      roomStatus = linkedRoom.status;
    }
    const updated = await tx.housekeepingTask.updateMany({
      where: { id, hotelId: tenant.hotelId },
      data: { status: body.status, assigneeId, priority: body.priority ?? undefined },
    });
    if (updated.count !== 1) return { error: "Housekeeping task not found.", status: 404 } as const;
    if (changesStatus && body.status && roomStatus) {
      const otherTask = body.status === "READY" ? await tx.housekeepingTask.findFirst({
        where: { hotelId: tenant.hotelId, roomId: current.roomId, id: { not: id }, status: { not: "READY" } }, select: { id: true },
      }) : null;
      if (!otherTask) {
        const changed = await tx.room.updateMany({
          where: { id: current.roomId, hotelId: tenant.hotelId, status: roomStatus as "DIRTY" | "CLEANING" },
          data: { status: ROOM_STATUS_FOR[body.status] as "DIRTY" | "CLEANING" | "AVAILABLE" },
        });
        if (changed.count !== 1) throw new Error("Room changed while updating housekeeping task.");
      }
    }
    if ((assigneeId !== undefined && assigneeId !== current.assigneeId) || (body.priority !== undefined && body.priority !== current.priority)) {
      await recordAudit({ hotelId: tenant.hotelId, userId: tenant.userId, action: "HOUSEKEEPING_ASSIGNMENT_CHANGED", entity: "HousekeepingTask", entityId: id, metadata: { roomId: current.roomId, assigneeChanged: assigneeId !== undefined && assigneeId !== current.assigneeId, priorityChanged: body.priority !== undefined && body.priority !== current.priority } }, tx, { strict: true });
    }
    if (changesStatus && body.status) {
      await recordAudit({ hotelId: tenant.hotelId, userId: tenant.userId, action: "HOUSEKEEPING_STATUS_CHANGED", entity: "HousekeepingTask", entityId: id, metadata: { roomId: current.roomId, from: current.status, to: body.status } }, tx, { strict: true });
    }
    const task = await tx.housekeepingTask.findFirst({ where: { id, hotelId: tenant.hotelId } });
    return finish(task);
  }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 }).catch((error: unknown) => {
    if (roomLifecycleConflict(error) || (error instanceof AuditPersistenceError && roomLifecycleConflict(error.cause))) {
      return { error: "Room changed concurrently. Refresh and try again.", status: 409 } as const;
    }
    if (roomTransactionTimedOut(error)) {
      console.error("Housekeeping update transaction expired:", error);
      return { error: "Housekeeping update timed out. Refresh and try again.", status: 503 } as const;
    }
    throw error;
  });
  if ("error" in result) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, ...(typeof result.status === "number" && result.status >= 500 ? { headers: { "Cache-Control": "no-store" } } : {}) },
    );
  }
  if ("inspectionTicketCreated" in result && result.inspectionTicketCreated) {
    await notify({ hotelId: tenant.hotelId, type: "MAINTENANCE", title: "Maintenance: inspection defect", message: "Housekeeping reported a maintenance defect during inspection; the room is held for repair." });
  }
  if ("assigneeId" in result.task && result.task.assigneeId) {
    const verified = await findActiveHotelStaff(tenant.hotelId, result.task.assigneeId as string);
    if (!verified) return NextResponse.json({ ...result.task, assigneeId: null, assigneeUnavailable: true });
  }
  return NextResponse.json(result.task);
}
