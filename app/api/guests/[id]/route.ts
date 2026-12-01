import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { folioTotals } from "@/lib/billing";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { roomLifecycleConflict } from "@/lib/room-lifecycle-errors";
import { ROOM_BLOCKING_RESERVATION_STATUSES } from "@/lib/reservation-status";
import { mutationFingerprint } from "@/lib/inventory-idempotency";
import { checkGuestRequestContext } from "@/lib/guest-request-context";

const archiveSchema = z.strictObject({ isArchived: z.boolean(), expectedIsArchived: z.boolean().optional() });

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.GUEST_STAYS);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS", "read");
  if (blocked) return blocked;
  const mismatch = checkGuestRequestContext(req, tenant.hotelId, tenant.userId);
  if (mismatch) return mismatch;

  const hotelId = tenant.hotelId;

  const guest = await prisma.guest.findUnique({
    where: { id_hotelId: { id, hotelId } },
    include: {
      reservations: {
        where: { hotelId },
        orderBy: { checkInDate: "desc" },
        include: { rooms: { where: { hotelId, room: { is: { hotelId } } }, include: { room: { select: { number: true } } } } },
      },
      folios: {
        where: { hotelId },
        orderBy: { createdAt: "desc" },
        select: {
          id: true, isClosed: true,
          items: { select: { total: true } },
          payments: { where: { status: "COMPLETED", hotelId }, select: { amount: true } },
        },
      },
    },
  });

  if (!guest) return NextResponse.json({ error: "Guest not found." }, { status: 404 });

  return NextResponse.json({
    id: guest.id,
    fullName: guest.fullName,
    phone: guest.phone,
    email: guest.email,
    idNumber: guest.idNumber,
    nationality: guest.nationality,
    vehicleRegistration: guest.vehicleRegistration,
    notes: guest.notes,
    isArchived: guest.isArchived,
    reservations: guest.reservations.map((r) => ({
      id: r.id,
      code: r.code,
      status: r.status,
      checkInDate: r.checkInDate.toISOString(),
      checkOutDate: r.checkOutDate.toISOString(),
      rooms: r.rooms.map((rr) => ({ roomNumber: rr.room.number, rate: Number(rr.rate) })),
    })),
    folios: guest.folios.map((folio) => {
      const totals = folioTotals(
        folio.items.map((item) => String(item.total)),
        folio.payments.map((payment) => String(payment.amount))
      );
      return {
        id: folio.id,
        isClosed: folio.isClosed,
        total: totals.required,
        paid: totals.paid,
        balance: totals.balance,
      };
    }),
  });
}

// Archive or restore a guest. This NEVER deletes anything — it only flips a
// flag that hides the guest from the default list. Their reservations,
// folios, and payments are untouched either way, forever.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.GUEST_STAYS);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;
  const mismatch = checkGuestRequestContext(req, tenant.hotelId, tenant.userId);
  if (mismatch) return mismatch;

  const hotelId = tenant.hotelId;

  let raw: unknown;
  try { raw = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }); }
  const parsed = archiveSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "isArchived (true or false) is required." }, { status: 400 });

  const key = (req.headers.get("idempotency-key") || "").trim();
  if (key && (key.length < 4 || key.length > 128 || parsed.data.expectedIsArchived === undefined ||
      req.headers.get("x-expected-hotel-id") !== hotelId || req.headers.get("x-expected-actor-id") !== tenant.userId)) {
    return NextResponse.json({ error: "A valid key, reviewed guest state, hotel and actor are required for recovery." }, { status: 400 });
  }
  const fingerprint = key ? mutationFingerprint(tenant.userId, { id, ...parsed.data }) : null;
  const result = await prisma.$transaction(async (tx) => {
    const lockKey = `hotel-${hotelId}-reservation-create`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;
    const where = { hotelId_operation_requestKey: { hotelId, operation: "GUEST_ARCHIVE", requestKey: key } };
    if (key) {
      const previous = await tx.inventoryRequest.findUnique({ where });
      if (previous) {
        if (previous.fingerprint !== fingerprint) return { error: "This recovery key belongs to a different request.", status: 409 } as const;
        const saved = previous.response as { id?: unknown; isArchived?: unknown } | null;
        if (previous.statusCode !== 200 || !saved || typeof saved !== "object" || saved.id !== id || saved.isArchived !== parsed.data.isArchived) {
          return { error: "The saved outcome is invalid; independently verify the guest before continuing.", status: 409 } as const;
        }
        return { guest: { id, isArchived: saved.isArchived } } as const;
      }
    }
    const existingGuest = await tx.guest.findUnique({ where: { id_hotelId: { id, hotelId } } });
    if (!existingGuest) return { error: "Guest not found.", status: 404 } as const;
    if (key && existingGuest.isArchived !== parsed.data.expectedIsArchived) return { error: "Guest state changed. Refresh and review before trying again.", status: 409 } as const;
    async function saveOutcome(guest: { id: string; isArchived: boolean }) {
      if (key && fingerprint) await tx.inventoryRequest.create({ data: { hotelId, operation: "GUEST_ARCHIVE", requestKey: key, fingerprint, statusCode: 200, response: { id: guest.id, isArchived: guest.isArchived } } });
      return { guest } as const;
    }
    // A repeated request does not change the guest, even if legacy data has an
    // archived guest with a live booking. Restoring it must remain possible.
    if (existingGuest.isArchived === parsed.data.isArchived) return saveOutcome(existingGuest);
    if (parsed.data.isArchived) {
      const activeReservation = await tx.reservation.findFirst({
        where: { hotelId, guestId: id, status: { in: [...ROOM_BLOCKING_RESERVATION_STATUSES] } },
        select: { id: true },
      });
      if (activeReservation) return { error: "This guest has a pending, confirmed, or checked-in reservation and can't be archived.", status: 409 } as const;
    }
    const guest = await tx.guest.update({ where: { id_hotelId: { id, hotelId } }, data: { isArchived: parsed.data.isArchived } });
    await recordAudit({ hotelId, userId: tenant.userId, action: parsed.data.isArchived ? "GUEST_ARCHIVED" : "GUEST_RESTORED", entity: "Guest", entityId: id, metadata: { from: existingGuest.isArchived, to: parsed.data.isArchived } }, tx, { strict: true });
    return saveOutcome(guest);
  }, { isolationLevel: "Serializable" }).catch((error: unknown) => {
    if (roomLifecycleConflict(error)) return { error: "Guest or stay changed concurrently. Refresh and try again.", status: 409 } as const;
    throw error;
  });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ id: result.guest.id, isArchived: result.guest.isArchived });
}