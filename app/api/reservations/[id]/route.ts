import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { assertReservationDetailNumbers } from "@/lib/reservation-detail-numeric-integrity";
import { checkInventoryContext, validateIdempotencyKey } from "@/lib/financial-mutation-validation";
import { mutationFingerprint } from "@/lib/inventory-idempotency";
import { prisma } from "@/lib/prisma";
import { AuditPersistenceError, recordAudit } from "@/lib/audit";
import { rangesOverlap } from "@/lib/dates";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { stayNights } from "@/lib/billing";
import {
  ROOM_BLOCKING_RESERVATION_STATUSES,
  canTransitionReservation,
  isReservationStatus,
} from "@/lib/reservation-status";

class ReservationUpdateError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

async function retryWriteConflict<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const canRetry =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034" &&
        attempt < 3;
      if (!canRetry) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 50));
    }
  }
  throw new Error("Reservation update retry limit reached.");
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.GUEST_STAYS);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS", "read");
  if (blocked) return blocked;
  const mismatch = checkInventoryContext(req, tenant.hotelId, tenant.userId);
  if (mismatch) return mismatch;

  const hotelId = tenant.hotelId;

  try {
    const detail = await prisma.$transaction(async tx => {
      await assertReservationDetailNumbers(tx, hotelId, id);
      const reservation = await tx.reservation.findUnique({ where: { id_hotelId: { id, hotelId } } });
      if (!reservation) return null;
      const [guest, links, folios, priceSnapshots, priceChanges, stayExtensions] = await Promise.all([
        tx.guest.findUnique({ where: { id_hotelId: { id: reservation.guestId, hotelId } } }),
        tx.reservationRoom.findMany({ where: { reservationId: id } }),
        tx.folio.findMany({ where: { reservationId: id } }),
        tx.reservationPriceSnapshot.findMany({ where: { reservationId: id }, orderBy: { version: "asc" } }),
        tx.reservationPriceChange.findMany({ where: { reservationId: id }, orderBy: { createdAt: "asc" } }),
        tx.reservationExtension.findMany({ where: { reservationId: id }, orderBy: { createdAt: "asc" } }),
      ]);
      if (!guest || links.length === 0 || links.some(link => link.hotelId !== hotelId) ||
          new Set(links.map(link => link.roomId)).size !== links.length ||
          folios.some(folio => folio.hotelId !== hotelId) ||
          [...priceSnapshots, ...priceChanges, ...stayExtensions].some(row => row.hotelId !== hotelId) ||
          stayExtensions.some(row => !folios.some(folio => folio.id === row.folioId))) {
        throw new ReservationUpdateError("Reservation links are inconsistent. Review the records before viewing details.", 409);
      }
      const folioIds = folios.map(folio => folio.id);
      const [rooms, folioGuests, items, payments] = await Promise.all([
        tx.room.findMany({ where: { hotelId, id: { in: links.map(link => link.roomId) } } }),
        tx.guest.findMany({ where: { hotelId, id: { in: folios.map(folio => folio.guestId) } }, select: { id: true } }),
        tx.folioItem.findMany({ where: { folioId: { in: folioIds } } }),
        tx.payment.findMany({ where: { folioId: { in: folioIds } } }),
      ]);
      const roomById = new Map(rooms.map(room => [room.id, room]));
      const guestIds = new Set(folioGuests.map(row => row.id));
      if (links.some(link => !roomById.has(link.roomId)) || folios.some(folio => !guestIds.has(folio.guestId)) || payments.some(payment => payment.hotelId !== hotelId)) {
        throw new ReservationUpdateError("Reservation links are inconsistent. Review the records before viewing details.", 409);
      }
      const actorIds = [reservation.createdById, ...payments.map(row => row.cashierId), ...priceSnapshots.map(row => row.createdById), ...priceChanges.map(row => row.changedById), ...stayExtensions.map(row => row.approvedById)];
      const [methods, memberships, reversals] = await Promise.all([
        tx.paymentMethod.findMany({ where: { hotelId, id: { in: payments.map(payment => payment.paymentMethodId) } }, select: { id: true } }),
        tx.hotelMembership.findMany({ where: { hotelId, userId: { in: actorIds } }, select: { userId: true } }),
        tx.payment.findMany({ where: { hotelId, id: { in: payments.flatMap(payment => payment.reversalOfId ? [payment.reversalOfId] : []) } }, select: { id: true, folioId: true } }),
      ]);
      const approvers = await tx.user.findMany({ where: { id: { in: memberships.map(member => member.userId) } }, select: { id: true, name: true } });
      const reversalById = new Map(reversals.map(payment => [payment.id, payment]));
      if (payments.some(payment => payment.reversalOfId && reversalById.get(payment.reversalOfId)?.folioId !== payment.folioId)) throw new ReservationUpdateError("Reservation links are inconsistent. Review the records before viewing details.", 409);
      const actorSet = new Set(memberships.map(member => member.userId));
      const localActor = (actorId: string) => actorSet.has(actorId) ? actorId : null;
      const methodIds = new Set(methods.map(method => method.id));
      if (payments.some(payment => !methodIds.has(payment.paymentMethodId))) throw new ReservationUpdateError("Reservation links are inconsistent. Review the records before viewing details.", 409);
      const approverById = new Map(approvers.map(user => [user.id, user]));
      return { ...reservation, createdById: localActor(reservation.createdById), guest,
        rooms: links.map(link => ({ ...link, room: roomById.get(link.roomId)! })),
        folios: folios.map(folio => ({ ...folio, items: items.filter(item => item.folioId === folio.id), payments: payments.filter(payment => payment.folioId === folio.id && payment.status === "COMPLETED").map(payment => ({ ...payment, cashierId: localActor(payment.cashierId) })) })),
        priceSnapshots: priceSnapshots.map(row => ({ ...row, createdById: localActor(row.createdById) })), priceChanges: priceChanges.map(row => ({ ...row, changedById: localActor(row.changedById) })),
        stayExtensions: stayExtensions.map(extension => ({ ...extension, approvedById: approverById.has(extension.approvedById) ? extension.approvedById : null, approvedBy: approverById.get(extension.approvedById) ?? null })),
      };
    // The detail snapshot performs several dependent reads. Allow for network
    // latency rather than letting Prisma's five-second default close it midway.
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30000 });
    if (!detail) return NextResponse.json({ error: "Reservation not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json(detail, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ReservationUpdateError) return NextResponse.json({ error: error.message }, { status: error.status, headers: { "Cache-Control": "no-store" } });
    console.error("Reservation detail read failed:", error);
    return NextResponse.json({ error: "Reservation details are unavailable. Try again later." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.GUEST_STAYS);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;
  const mismatch = checkInventoryContext(req, tenant.hotelId, tenant.userId);
  if (mismatch) return mismatch;

  const hotelId = tenant.hotelId;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const hasStatusChange = body?.status !== undefined;
  const hasScheduleChange =
    body?.checkInDate !== undefined ||
    body?.checkOutDate !== undefined ||
    body?.roomId !== undefined;

  if (hasStatusChange && hasScheduleChange) {
    return NextResponse.json(
      { error: "Change reservation status and schedule in separate actions." },
      { status: 400 }
    );
  }
  if (!hasStatusChange && !hasScheduleChange) {
    return NextResponse.json(
      { error: "No supported reservation changes were provided." },
      { status: 400 }
    );
  }
  if (hasStatusChange && !isReservationStatus(body.status)) {
    return NextResponse.json({ error: "Reservation status is invalid." }, { status: 400 });
  }

  const expected = body?.expected;
  if (expected !== undefined && (!expected || typeof expected !== "object" || Array.isArray(expected) ||
      !isReservationStatus(expected.status) || typeof expected.checkInDate !== "string" || typeof expected.checkOutDate !== "string" ||
      !Number.isFinite(Date.parse(expected.checkInDate)) || !Number.isFinite(Date.parse(expected.checkOutDate)) ||
      !Array.isArray(expected.roomIds) || expected.roomIds.length === 0 || expected.roomIds.length > 100 ||
      !expected.roomIds.every((room: unknown) => typeof room === "string" && room.length > 0 && room.length <= 200) ||
      new Set(expected.roomIds).size !== expected.roomIds.length)) {
    return NextResponse.json({ error: "The reviewed reservation state is invalid. Refresh the calendar." }, { status: 400 });
  }

  const keyed = req.headers.has("idempotency-key") || req.headers.has("x-idempotency-key");
  const requestKey = (req.headers.get("idempotency-key") || req.headers.get("x-idempotency-key") || "").trim();
  if (keyed) {
    const invalid = validateIdempotencyKey(requestKey, "inventory");
    if (invalid) return invalid;
    if (expected === undefined) return NextResponse.json({ error: "Reviewed reservation state is required for recovery." }, { status: 400 });
  }
  const fingerprint = keyed ? mutationFingerprint(tenant.userId, { id, body }) : "";
  const keyWhere = { hotelId_operation_requestKey: { hotelId, operation: "RESERVATION_UPDATE", requestKey } };
  function replay(previous: { fingerprint: string; statusCode: number; response: Prisma.JsonValue }) {
    if (previous.fingerprint !== fingerprint) throw new ReservationUpdateError("Idempotency key was already used for a different request.", 409);
    const value = previous.response;
    if (previous.statusCode !== 200 || !value || typeof value !== "object" || Array.isArray(value) || value.id !== id ||
        (hasStatusChange ? value.status !== body.status : typeof value.roomId !== "string" || typeof value.checkInDate !== "string" || typeof value.checkOutDate !== "string" ||
          (body.roomId !== undefined && value.roomId !== String(body.roomId).trim()) ||
          (body.checkInDate !== undefined && Date.parse(value.checkInDate) !== Date.parse(body.checkInDate)) ||
          (body.checkOutDate !== undefined && Date.parse(value.checkOutDate) !== Date.parse(body.checkOutDate)))) {
      throw new ReservationUpdateError("Stored reservation response is invalid. Keep the saved request and reconcile it.", 503);
    }
    return value;
  }

  try {
    const result = await retryWriteConflict(() =>
      prisma.$transaction(
        async (tx) => {
          // Serialize operations per hotel to prevent races with room deletion and bookings
          const lockKey = `hotel-${hotelId}-reservation-create`;
          await tx.$queryRaw<Array<{ locked: string }>>`
            SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked
          `;

          if (keyed) {
            const previous = await tx.inventoryRequest.findUnique({ where: keyWhere });
            if (previous) return replay(previous);
          }
          async function save(response: Prisma.InputJsonObject) {
            if (keyed) await tx.inventoryRequest.create({ data: { hotelId, operation: "RESERVATION_UPDATE", requestKey, fingerprint, response, statusCode: 200 } });
            return response;
          }

          // Read the child scalars separately: composite relation joins can hide
          // corrupt tenant links (or panic on missing required relations).
          const reservation = await tx.reservation.findUnique({ where: { id_hotelId: { id, hotelId } } });
          if (!reservation) throw new ReservationUpdateError("Reservation not found.", 404);
          const rooms = await tx.reservationRoom.findMany({ where: { reservationId: id } });
          const ownedRooms = await tx.room.findMany({ where: { hotelId, id: { in: rooms.map(room => room.roomId) } }, select: { id: true } });
          const ownedRoomIds = new Set(ownedRooms.map(room => room.id));
          if (rooms.length === 0 || rooms.some(room => room.hotelId !== hotelId || !ownedRoomIds.has(room.roomId)) || new Set(rooms.map(room => room.roomId)).size !== rooms.length) {
            throw new ReservationUpdateError("Reservation room links are inconsistent. Review the records before changing this reservation.", 409);
          }
          if (expected !== undefined) {
            const savedRooms = rooms.map(room => room.roomId).sort();
            const reviewedRooms = [...expected.roomIds].sort();
            if (reservation.status !== expected.status || reservation.checkInDate.getTime() !== Date.parse(expected.checkInDate) ||
                reservation.checkOutDate.getTime() !== Date.parse(expected.checkOutDate) ||
                savedRooms.length !== reviewedRooms.length || savedRooms.some((room, index) => room !== reviewedRooms[index])) {
              throw new ReservationUpdateError("The reservation changed since it was reviewed. Refresh the calendar and try again.", 409);
            }
          }

          if (hasStatusChange && isReservationStatus(body.status)) {
            if (!canTransitionReservation(reservation.status, body.status)) {
              throw new ReservationUpdateError(
                `Reservation cannot change from ${reservation.status} to ${body.status}. Use the dedicated check-in or checkout workflow when applicable.`
              );
            }

            const updated = await tx.reservation.update({
              where: { id_hotelId: { id: reservation.id, hotelId } },
              data: { status: body.status },
            });
            return save({ id: updated.id, status: updated.status });
          }

          if (reservation.status !== "PENDING" && reservation.status !== "CONFIRMED") {
            throw new ReservationUpdateError(
              "Only a pending or confirmed reservation can be rescheduled. Manage an active stay from Front Desk."
            );
          }
          if (rooms.length !== 1) {
            throw new ReservationUpdateError(
              "This reservation's room assignment requires manager review before rescheduling."
            );
          }

          const checkIn =
            body.checkInDate === undefined
              ? reservation.checkInDate
              : new Date(body.checkInDate);
          const checkOut =
            body.checkOutDate === undefined
              ? reservation.checkOutDate
              : new Date(body.checkOutDate);
          const roomId =
            body.roomId === undefined
              ? rooms[0].roomId
              : typeof body.roomId === "string"
              ? body.roomId.trim()
              : "";

          if (
            !Number.isFinite(checkIn.getTime()) ||
            !Number.isFinite(checkOut.getTime()) ||
            !roomId
          ) {
            throw new ReservationUpdateError("Enter valid reservation dates and room.");
          }
          try {
            stayNights(checkIn, checkOut);
          } catch (error) {
            throw new ReservationUpdateError(
              error instanceof Error ? error.message : "The reservation dates are invalid."
            );
          }

          // Validate targetRoom belongs to THIS hotel
          const targetRoom = await tx.room.findUnique({
            where: { id_hotelId: { id: roomId, hotelId } },
            select: { id: true, number: true, status: true, isActive: true },
          });
          if (!targetRoom) throw new ReservationUpdateError("Room not found in this hotel.", 404);
          if (!targetRoom.isActive) {
            throw new ReservationUpdateError("That room is no longer part of the active hotel inventory.");
          }
          if (targetRoom.status === "OUT_OF_ORDER" && roomId !== rooms[0].roomId) {
            throw new ReservationUpdateError(`Room ${targetRoom.number} is out of order. Choose another room.`, 409);
          }

          // Include all links to the room, not just relation-join matches: an
          // inconsistent assignment must not make occupied inventory look free.
          const existingLinks = await tx.reservationRoom.findMany({
            where: { roomId, reservationId: { not: reservation.id } },
            select: { reservationId: true, hotelId: true },
          });
          const existingReservations = await tx.reservation.findMany({
            where: { hotelId, id: { in: existingLinks.map(link => link.reservationId) } },
            select: { id: true, status: true, checkInDate: true, checkOutDate: true, code: true },
          });
          const existingById = new Map(existingReservations.map(item => [item.id, item]));
          if (existingLinks.some(link => link.hotelId !== hotelId || !existingById.has(link.reservationId))) {
            throw new ReservationUpdateError("Room reservation links are inconsistent. Review the records before changing this reservation.", 409);
          }
          const conflict = existingReservations.find(item =>
            (ROOM_BLOCKING_RESERVATION_STATUSES as readonly string[]).includes(item.status) &&
            rangesOverlap(checkIn, checkOut, item.checkInDate, item.checkOutDate)
          );
          if (conflict) {
            throw new ReservationUpdateError(
              `Room ${targetRoom.number} is already booked for part of those dates (${conflict.code}).`,
              409
            );
          }

          const datesChanged =
            checkIn.getTime() !== reservation.checkInDate.getTime() ||
            checkOut.getTime() !== reservation.checkOutDate.getTime();
          const roomChanged = roomId !== rooms[0].roomId;

          await tx.reservation.update({
            where: { id_hotelId: { id: reservation.id, hotelId } },
            data: { checkInDate: checkIn, checkOutDate: checkOut },
          });
          if (roomChanged) {
            await tx.reservationRoom.update({
              where: { id: rooms[0].id },
              data: { roomId },
            });
          }

          // A frozen price is an agreement about specific nights in a specific
          // room. Moving the stay does not silently recalculate it (that is what
          // an explicit, audited repricing is for), but the manager is told the
          // agreed price no longer describes this booking.
          const pricingSnapshot = await tx.reservationPriceSnapshot.findFirst({
            where: { reservationId: reservation.id, hotelId },
            orderBy: { version: "desc" },
            select: { version: true },
          });
          const pricingNeedsReview = Boolean(pricingSnapshot) && (datesChanged || roomChanged);
          if (pricingNeedsReview) {
            await recordAudit(
              {
                hotelId,
                userId: tenant.userId,
                action: "RESERVATION_RATE_REVIEW_REQUIRED",
                entity: "Reservation",
                entityId: reservation.id,
                metadata: {
                  priceVersion: pricingSnapshot?.version ?? null,
                  previousCheckInDate: reservation.checkInDate.toISOString(),
                  previousCheckOutDate: reservation.checkOutDate.toISOString(),
                  checkInDate: checkIn.toISOString(),
                  checkOutDate: checkOut.toISOString(),
                  previousRoomId: rooms[0].roomId,
                  roomId,
                },
              },
              tx,
              { strict: true }
            );
          }

          return save({
            id: reservation.id,
            status: reservation.status,
            checkInDate: checkIn.toISOString(),
            checkOutDate: checkOut.toISOString(),
            roomId,
            pricingNeedsReview,
          });
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 10_000,
          timeout: 30_000,
        }
      )
    );

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ReservationUpdateError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json(
        { error: "The reservation changed at the same time. Refresh and try again." },
        { status: 409 }
      );
    }
    console.error("Reservation update failed:", error);
    return NextResponse.json({ error: "Could not update the reservation." }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;
  const mismatch = checkInventoryContext(req, tenant.hotelId, tenant.userId);
  if (mismatch) return mismatch;

  const hotelId = tenant.hotelId;

  try {
    const outcome = await prisma.$transaction(
      async (tx) => {
        const lockKey = `hotel-${hotelId}-reservation-create`;
        await tx.$queryRaw<Array<{ locked: string }>>`
          SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked
        `;

        // Everything the decision depends on is read under the same hotel lock
        // that payments, check-in/out, rescheduling, extensions and repricing
        // take, so a charge cannot be posted between the check and the delete.
        const reservation = await tx.reservation.findUnique({
          where: { id_hotelId: { id, hotelId } },
          include: {
            rooms: { select: { id: true, roomId: true } },
            folios: {
              where: { hotelId },
              select: {
                id: true,
                isClosed: true,
                // No status filter: PENDING, COMPLETED, FAILED and REFUNDED all
                // represent money that was promised, taken or given back.
                items: { select: { id: true, type: true, total: true } },
                payments: { select: { id: true, status: true, amount: true } },
              },
            },
            priceSnapshots: { select: { version: true }, orderBy: { version: "desc" } },
            priceChanges: { select: { id: true } },
            stayExtensions: { select: { id: true } },
          },
        });

        if (!reservation) {
          throw new ReservationUpdateError("Reservation not found.", 404);
        }

        if (reservation.status === "CHECKED_IN") {
          throw new ReservationUpdateError(
            "Cannot delete an active checked-in stay. Check out the guest first.",
            409
          );
        }
        if (reservation.status === "CHECKED_OUT") {
          throw new ReservationUpdateError(
            "Cannot delete a stay that has been checked out. Its financial record must be kept.",
            409
          );
        }

        const items = reservation.folios.flatMap((folio) => folio.items);
        const payments = reservation.folios.flatMap((folio) => folio.payments);
        const repriced =
          reservation.priceChanges.length > 0 ||
          reservation.priceSnapshots.some((snapshot) => snapshot.version > 1);

        // Only genuinely unused drafts may be deleted. Every other case has a
        // record somebody may need later: what was charged, what was paid, what
        // was re-agreed, or what was extended.
        const reasons: string[] = [];
        if (items.length > 0) {
          reasons.push(`${items.length} folio charge${items.length === 1 ? "" : "s"}`);
        }
        if (payments.length > 0) {
          const byStatus = payments.reduce<Record<string, number>>((counts, payment) => {
            counts[payment.status] = (counts[payment.status] ?? 0) + 1;
            return counts;
          }, {});
          const detail = Object.entries(byStatus)
            .map(([status, count]) => `${count} ${status.toLowerCase()}`)
            .join(", ");
          reasons.push(`${payments.length} payment${payments.length === 1 ? "" : "s"} (${detail})`);
        }
        if (reservation.folios.length > 0 && items.length === 0 && payments.length === 0) {
          reasons.push(`${reservation.folios.length} folio${reservation.folios.length === 1 ? "" : "s"}`);
        }
        if (repriced) {
          reasons.push("a repricing history");
        }
        if (reservation.stayExtensions.length > 0) {
          reasons.push(
            `${reservation.stayExtensions.length} stay extension${reservation.stayExtensions.length === 1 ? "" : "s"}`
          );
        }

        if (reasons.length > 0) {
          throw new ReservationUpdateError(
            `This reservation has ${reasons.join(", ")}. Financial records cannot be deleted — ` +
              "cancel the reservation instead so its history is preserved.",
            409
          );
        }

        // What remains is an unused draft: no charges, no money, no repricing and
        // no extension. The frozen quote (version 1) and the room block belong to
        // the draft itself and are removed with it, deliberately and by name —
        // never by a cascade from another table.
        const snapshotCount = await tx.reservationPriceSnapshot.deleteMany({
          where: { reservationId: id, hotelId },
        });

        await tx.reservationRoom.deleteMany({
          where: { reservationId: id },
        });

        // Strict audit: a deletion nobody can account for must not happen.
        await recordAudit(
          {
            hotelId,
            userId: tenant.userId,
            action: "RESERVATION_DELETED",
            entity: "Reservation",
            entityId: id,
            metadata: {
              code: reservation.code,
              status: reservation.status,
              guestId: reservation.guestId,
              checkInDate: reservation.checkInDate.toISOString(),
              checkOutDate: reservation.checkOutDate.toISOString(),
              rooms: reservation.rooms.map((room) => room.roomId),
              priceSnapshotsRemoved: snapshotCount.count,
            },
          },
          tx,
          { strict: true }
        );

        await tx.reservation.delete({
          where: { id_hotelId: { id, hotelId } },
        });

        return { code: reservation.code };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10_000,
        timeout: 30_000,
      }
    );

    return NextResponse.json({
      ok: true,
      message: `Draft reservation ${outcome.code} deleted. No financial records existed.`,
    });
  } catch (error) {
    if (error instanceof ReservationUpdateError) {
      return NextResponse.json(
        { error: error.message, ...(error.status === 409 ? { code: "RESERVATION_HAS_FINANCIAL_RECORDS" } : {}) },
        { status: error.status }
      );
    }
    if (error instanceof AuditPersistenceError) {
      console.error("Reservation deletion rolled back: the audit record could not be written.", error);
      return NextResponse.json(
        {
          error:
            "The reservation was not deleted because the deletion could not be recorded in the audit trail. Nothing was changed.",
          code: "AUDIT_UNAVAILABLE",
        },
        { status: 500 }
      );
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2034" || error.code === "P2003")
    ) {
      return NextResponse.json(
        {
          error:
            "The reservation could not be deleted because a related record still references it. Nothing was changed.",
          code: "RESERVATION_HAS_FINANCIAL_RECORDS",
        },
        { status: 409 }
      );
    }
    console.error("Reservation deletion failed:", error);
    return NextResponse.json({ error: "Could not delete reservation." }, { status: 500 });
  }
}
