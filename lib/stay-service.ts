import { prepareCheckoutCapability } from "@/lib/financial-settlement-capability";
import { assertStayFinancialInputs, InvalidStayFinancialInputError } from "@/lib/stay-financial-integrity";
import { assertFolioFinancialNumbers, assertFolioFinancialLinks, InvalidFinancialNumericError, InvalidFinancialLinkError } from "@/lib/financial-numeric-integrity";
import Decimal from "decimal.js";
import { Prisma, type RoomStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { currentPriceVersion } from "@/lib/pricing/versions";
import { recordAudit } from "@/lib/audit";
import { ROOM_BLOCKING_RESERVATION_STATUSES } from "@/lib/reservation-status";
import { rangesOverlap } from "@/lib/dates";
import { blocksGuestPlacement, isBookableToday, ROOM_STATUS_LABELS } from "@/lib/room-status";
import { accommodationRequired, accommodationRequiredExact, folioTotalsExact, parseMoney, parseMoneyDecimal, roundMoney, roundMoneyDecimal, stayNights } from "@/lib/billing";
import { financialChargeSelect, financialPaymentSelect, folioFinancialFingerprint } from "@/lib/folio-financial-snapshot";
import { advanceFinancialRevision, financialRevisionsEnabled, isFinancialRevision, readFinancialRevision } from "@/lib/financial-revision";
import { hasRole } from "@/lib/permissions";
import { mutationFingerprint } from "@/lib/inventory-idempotency";
import { requireRole, ROLE_GROUPS } from "@/lib/authz";
import type { TenantContext } from "@/lib/tenant-context";

export class CheckInError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "CheckInError";
  }
}

export class CheckOutError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "CheckOutError";
  }
}

export interface CheckInOptions {
  reservationId: string;
  amountPaid?: number;
  paymentMethodId?: string;
  reference?: string;
  newRoomId?: string;
}

export async function executeCheckIn(tenant: TenantContext, options: CheckInOptions) {
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.GUEST_STAYS);
  if (forbidden) return forbidden;

  const hotelId = tenant.hotelId;
  const reservationId = options.reservationId ? String(options.reservationId).trim() : "";
  if (!reservationId) {
    throw new CheckInError("Reservation is required.", 400);
  }

  let amountPaid: Decimal;
  try {
    amountPaid = parseMoneyDecimal(options.amountPaid ?? 0, "Amount paid", { allowZero: true });
  } catch (error) {
    throw new CheckInError(error instanceof Error ? error.message : "Amount paid is invalid.", 400);
  }

  const paymentMethodId = options.paymentMethodId ? String(options.paymentMethodId).trim() : "";
  const reference = options.reference ? String(options.reference).trim() : "";
  const newRoomId = options.newRoomId ? String(options.newRoomId).trim() : "";

  return await prisma.$transaction(
    async (tx) => {
      // Per-hotel lock compatible with reservation creation and room management
      const lockKey = `hotel-${hotelId}-reservation-create`;
      await tx.$queryRaw<Array<{ locked: string }>>`
        SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked
      `;

      try { await assertStayFinancialInputs(tx, hotelId, reservationId); }
      catch (error) {
        if (error instanceof InvalidStayFinancialInputError) throw new CheckInError("Reservation financial data is inconsistent. Review it before check-in.", 409);
        throw error;
      }

      const reservation = await tx.reservation.findUnique({
        where: { id_hotelId: { id: reservationId, hotelId } },
        include: {
          rooms: { include: { room: true } },
          guest: { select: { isArchived: true } },
          folios: { where: { hotelId }, select: { id: true } },
          // The newest frozen price (version 1 at creation, higher after an
          // explicit repricing). It — not a recomputation — decides what the
          // guest owes.
          priceSnapshots: { orderBy: { version: "desc" }, take: 1 },
        },
      });

      if (!reservation) throw new CheckInError("Reservation not found.", 404);
      if (!reservation.guest || reservation.guest.isArchived !== false) {
        throw new CheckInError("Restore the archived guest before checking in.", 409);
      }
      if (reservation.status !== "PENDING" && reservation.status !== "CONFIRMED") {
        throw new CheckInError("Only a pending or confirmed reservation can be checked in.", 400);
      }
      if (reservation.folios.length > 0) {
        throw new CheckInError("This reservation already has a folio and cannot be checked in again.", 400);
      }
      if (reservation.rooms.length === 0) {
        throw new CheckInError("Assign a room to this reservation before checking in.", 400);
      }

      if (newRoomId && reservation.rooms.length > 1) {
        throw new CheckInError(
          "This reservation holds more than one room. Change rooms from the reservation instead.",
          400
        );
      }

      let assignedRoom: { id: string; number: string } | null =
        reservation.rooms[0]?.room ?? null;

      const changingRoom = Boolean(newRoomId && newRoomId !== assignedRoom?.id);
      if (changingRoom) {
        const target = await tx.room.findUnique({
          where: { id_hotelId: { id: newRoomId, hotelId } },
          select: { id: true, number: true, status: true, isActive: true },
        });
        if (!target) throw new CheckInError("The room you selected was not found in this hotel.", 404);
        if (!target.isActive) {
          throw new CheckInError(
            `Room ${target.number} is no longer part of the hotel's active rooms. Choose another.`,
            400
          );
        }
        if (!isBookableToday(target.status)) {
          throw new CheckInError(
            `Room ${target.number} is ${ROOM_STATUS_LABELS[target.status]}. Choose an available room.`,
            400
          );
        }

        const otherStays = await tx.reservationRoom.findMany({
          where: {
            roomId: target.id,
            reservation: {
              hotelId,
              status: { in: [...ROOM_BLOCKING_RESERVATION_STATUSES] },
              id: { not: reservation.id },
            },
          },
          include: { reservation: true },
        });

        const clash = otherStays.find((stay) =>
          rangesOverlap(
            reservation.checkInDate,
            reservation.checkOutDate,
            stay.reservation.checkInDate,
            stay.reservation.checkOutDate
          )
        );
        if (clash) {
          throw new CheckInError(
            `Room ${target.number} is already booked for these dates. Choose another room.`,
            409
          );
        }

        await tx.reservationRoom.update({
          where: { id: reservation.rooms[0].id },
          data: { roomId: target.id },
        });
        assignedRoom = { id: target.id, number: target.number };
      }

      // Check every assigned room, not only the first: a multi-room booking
      // must never turn an occupied, dirty, inactive or foreign room occupied.
      for (const [index, reservationRoom] of reservation.rooms.entries()) {
        const roomId = changingRoom && index === 0 ? assignedRoom!.id : reservationRoom.roomId;
        const current = await tx.room.findUnique({
          where: { id_hotelId: { id: roomId, hotelId } },
          select: { status: true, number: true, isActive: true },
        });
        if (!current) throw new CheckInError("An assigned room was not found in this hotel.", 404);
        if (!current.isActive) {
          throw new CheckInError(`Room ${current.number} is no longer part of the hotel's active rooms. Choose another.`, 400);
        }
        if (blocksGuestPlacement(current.status)) {
          throw new CheckInError(
            `Room ${current.number} is ${ROOM_STATUS_LABELS[current.status]}. Choose an available room, or ask housekeeping to finish it first.`,
            400
          );
        }
        const [openRepair, otherStay] = await Promise.all([
          tx.maintenanceTicket.findFirst({ where: { hotelId, roomId, status: { not: "COMPLETED" } }, select: { id: true } }),
          tx.reservationRoom.findFirst({ where: { roomId, reservation: { hotelId, id: { not: reservation.id }, status: "CHECKED_IN" } }, select: { id: true } }),
        ]);
        if (openRepair) throw new CheckInError(`Room ${current.number} has an unresolved maintenance ticket. Choose another room.`, 409);
        if (otherStay) throw new CheckInError(`Room ${current.number} is assigned to another checked-in stay. Resolve the conflicting assignment.`, 409);
      }

      let nights: number;
      let required: Decimal;
      let discount: Decimal;
      const snapshot = currentPriceVersion(reservation.priceSnapshots);
      try {
        discount = new Decimal(String(reservation.discount ?? 0));
        if (!discount.isFinite() || discount.isNegative()) {
          throw new Error("The reservation discount is invalid.");
        }
        nights = stayNights(reservation.checkInDate, reservation.checkOutDate);
        required = snapshot
          ? new Decimal(String(snapshot.grandTotal))
          : accommodationRequiredExact(
              reservation.rooms.map((room) => String(room.rate)),
              nights,
              discount
            );
        if (!required.isFinite() || required.isNegative()) {
          throw new Error("The reservation charges are invalid.");
        }
      } catch (error) {
        throw new CheckInError(
          error instanceof Error ? error.message : "The accommodation charges are invalid.",
          400
        );
      }

      if (amountPaid.gt(required)) {
        throw new CheckInError(
          `Amount paid cannot exceed the required amount of KSh ${required.toNumber().toLocaleString()}.`,
          400
        );
      }

      const method =
        amountPaid.gt(0)
          ? await tx.paymentMethod.findFirst({
              where: { id: paymentMethodId, hotelId, isActive: true },
            })
          : null;
      if (amountPaid.gt(0) && !method) {
        throw new CheckInError("Choose an active payment method for the check-in payment.", 400);
      }

      const folio = await tx.folio.create({
        data: {
          hotelId,
          guestId: reservation.guestId,
          reservationId: reservation.id,
        },
      });

      let postedTotal = new Decimal(0);
      for (const reservationRoom of reservation.rooms) {
        const unitPriceDecimal = new Decimal(String(reservationRoom.rate));
        const unitPrice = unitPriceDecimal.toNumber();
        const roomNumber =
          assignedRoom && reservationRoom.roomId === reservation.rooms[0]?.roomId
            ? assignedRoom.number
            : reservationRoom.room.number;
        // The stored nightly rate is rounded to cents, which can lose pennies
        // over a multi-night stay. The frozen total is authoritative.
        const roomTotal =
          snapshot && reservation.rooms.length === 1
            ? roundMoneyDecimal(
                new Decimal(String(snapshot.roomTotal)).plus(String(snapshot.adjustmentsTotal))
              )
            : roundMoneyDecimal(unitPriceDecimal.mul(nights));
        postedTotal = roundMoneyDecimal(postedTotal.plus(roomTotal));
        await tx.folioItem.create({
          data: {
            folioId: folio.id,
            type: "ROOM_CHARGE",
            description: `Room ${roomNumber} — ${nights} night(s)`,
            quantity: nights,
            unitPrice,
            taxRate: 0,
            total: roomTotal.toNumber(),
          },
        });
      }

      // Meals, extras and taxes were priced into the snapshot, so they are billed
      // as their own folio lines. Without this the folio would only contain the
      // room charge and the guest would appear to owe less than they were quoted.
      if (snapshot) {
        const breakdown = snapshot.breakdown as { lines?: Array<{ kind: string; label: string; amount: number; quantity: number; unitPrice: number }> } | null;
        if (!Array.isArray(breakdown?.lines)) throw new CheckInError("The frozen price breakdown is invalid. Check-in was not completed.", 409);
        const pricedLines = breakdown.lines;
        for (const line of pricedLines) {
          if (!line || typeof line.label !== "string" || typeof line.kind !== "string" || !Number.isFinite(line.amount)) {
            throw new CheckInError("The frozen price breakdown is invalid. Check-in was not completed.", 409);
          }
          if (line.kind === "ROOM" || line.kind === "ADJUSTMENT" || line.kind === "DISCOUNT") continue;
          // Inclusive tax lines are informational; the amount is already in the
          // room/meal charge. Exclusive tax lines still become folio charges.
          if (line.kind === "TAX" && line.label.endsWith(" (included)")) continue;
          const lineAmount = roundMoneyDecimal(new Decimal(String(line.amount)));
          if (lineAmount.isZero()) continue;
          if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 2147483647 || typeof line.unitPrice !== "number" || !Number.isFinite(line.unitPrice)) {
            throw new CheckInError("The frozen price breakdown is invalid. Check-in was not completed.", 409);
          }
          postedTotal = roundMoneyDecimal(postedTotal.plus(lineAmount));
          await tx.folioItem.create({
            data: {
              folioId: folio.id,
              type: line.kind === "TAX" ? "TAX" : "OTHER_SERVICE",
              description: line.label,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              // taxTotal is a monetary amount, not a percentage.
              taxRate: 0,
              total: lineAmount.toNumber(),
            },
          });
        }
      }

      const billingDiscount = snapshot
        ? roundMoneyDecimal(String(snapshot.discountTotal))
        : roundMoneyDecimal(discount);
      if (billingDiscount.gt(0)) {
        postedTotal = roundMoneyDecimal(postedTotal.minus(billingDiscount));
        await tx.folioItem.create({
          data: {
            folioId: folio.id,
            type: "DISCOUNT",
            description: "Discount",
            quantity: 1,
            unitPrice: billingDiscount.toNumber(),
            taxRate: 0,
            total: billingDiscount.neg().toNumber(),
          },
        });
      }

      if (!postedTotal.isFinite() || postedTotal.minus(required).abs().gt("0.001")) {
        throw new CheckInError("The frozen price does not match the folio charges. Check-in was not completed.", 409);
      }

      if (amountPaid.gt(0) && method) {
        await tx.payment.create({
          data: {
            hotelId,
            folioId: folio.id,
            paymentMethodId: method.id,
            amount: amountPaid.toNumber(),
            reference: reference || null,
            status: "COMPLETED",
            cashierId: tenant.userId,
          },
        });
      }

      await advanceFinancialRevision(tx, hotelId, reservation.id);
      await tx.reservation.update({
        where: { id_hotelId: { id: reservation.id, hotelId } },
        data: {
          status: "CHECKED_IN",
          paymentMode: method?.name ?? reservation.paymentMode,
        },
      });

      for (const reservationRoom of reservation.rooms) {
        const roomId =
          assignedRoom && reservationRoom.roomId === reservation.rooms[0]?.roomId
            ? assignedRoom.id
            : reservationRoom.roomId;
        await tx.room.update({
          where: { id_hotelId: { id: roomId, hotelId } },
          data: { status: "OCCUPIED" },
        });
      }

      await recordAudit({
        hotelId, userId: tenant.userId, action: "CHECK_IN", entity: "Reservation", entityId: reservation.id,
        metadata: {
          roomIds: reservation.rooms.map((room, index) => changingRoom && index === 0 ? assignedRoom!.id : room.roomId),
          folioId: folio.id, required, paid: amountPaid,
          ...(changingRoom ? { previousRoomId: reservation.rooms[0].roomId } : {}),
        },
      }, tx, { strict: true });

      return {
        folioId: folio.id,
        required: required.toNumber(),
        paid: amountPaid.toNumber(),
        balance: roundMoneyDecimal(required.minus(amountPaid)).toNumber(),
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10_000,
      timeout: 30_000,
    }
  );
}

/** Verify the original acknowledgement, not today's balance: a later approved
 * debt settlement may legitimately change a closed folio after checkout. */
function checkoutAuditMatches(metadata: Prisma.JsonValue, action: string, userId: string, saved: Record<string, unknown>, options: CheckOutOptions, fingerprint: string, key: string): boolean {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
  const result = metadata.checkoutResult;
  if (metadata.checkoutRequestKey !== key || metadata.checkoutRequestFingerprint !== fingerprint || metadata.acknowledgedBy !== userId || !result || typeof result !== "object" || Array.isArray(result)) return false;
  if (result.reservationId !== saved.reservationId || result.folioId !== saved.folioId || JSON.stringify(result.folioIds) !== JSON.stringify(saved.folioIds) || result.required !== saved.required || result.paid !== saved.paid || result.balance !== saved.balance) return false;
  if (metadata.acknowledgedFinancialRevision !== undefined && metadata.acknowledgedFinancialRevision !== options.expectedFinancialRevision) return false;
  if (!Array.isArray(options.expectedFolioBalances) || !Array.isArray(metadata.acknowledgedFolioBalances) || !Array.isArray(metadata.folioBalances) || !Array.isArray(saved.folioIds)) return false;
  const expected = options.expectedFolioBalances as Array<{ folioId: string; balance: string; fingerprint: string }>;
  const ack = metadata.acknowledgedFolioBalances;
  const balances = metadata.folioBalances;
  if (expected.length !== ack.length || expected.length !== balances.length || new Set(expected.map(e => e.folioId)).size !== expected.length) return false;
  try {
    let total = new Decimal(0);
    const closedNow = new Set(saved.folioIds);
    const seen = new Set<string>();
    for (const entry of expected) {
      if (!entry || typeof entry.folioId !== "string" || typeof entry.balance !== "string" || typeof entry.fingerprint !== "string") return false;
      const acknowledged = ack.filter(row => row && typeof row === "object" && !Array.isArray(row) && row.folioId === entry.folioId);
      const recorded = balances.filter(row => row && typeof row === "object" && !Array.isArray(row) && row.folioId === entry.folioId);
      if (acknowledged.length !== 1 || recorded.length !== 1) return false;
      const a = acknowledged[0] as Record<string, Prisma.JsonValue>, b = recorded[0] as Record<string, Prisma.JsonValue>;
      if (a.fingerprint !== entry.fingerprint || typeof a.balance !== "string" || typeof b.balance !== "string" || typeof b.wasClosed !== "boolean" || !new Decimal(a.balance).eq(entry.balance) || !new Decimal(b.balance).eq(entry.balance) || closedNow.has(entry.folioId) === b.wasClosed) return false;
      seen.add(entry.folioId); total = total.plus(entry.balance);
    }
    if ([...closedNow].some(id => typeof id !== "string" || !seen.has(id)) || !total.eq(String(saved.balance)) || !new Decimal(String(saved.required)).minus(String(saved.paid)).eq(String(saved.balance))) return false;
    const debt = total.gt(0);
    return action === (debt ? "CHECK_OUT_WITH_BALANCE" : "CHECK_OUT") && (!debt || (options.allowOutstandingBalance === true && typeof options.overrideReason === "string" && metadata.overrideReason === options.overrideReason.trim()));
  } catch { return false; }
}

export interface CheckOutOptions {
  reservationId: string;
  allowOutstandingBalance?: boolean;
  overrideReason?: unknown;
  expectedFolioBalances?: unknown;
  expectedFinancialRevision?: unknown;
  requestKey?: string;
}

export async function executeCheckOut(tenant: TenantContext, options: CheckOutOptions) {
  const forbidden = requireRole(tenant.role, ROLE_GROUPS.GUEST_STAYS);
  if (forbidden) return forbidden;

  const hotelId = tenant.hotelId;
  const reservationId = options.reservationId ? String(options.reservationId).trim() : "";
  if (!reservationId) {
    throw new CheckOutError("Reservation is required.", 400);
  }

  const allowOutstandingBalance = options.allowOutstandingBalance === true;
  const enforceRevision = financialRevisionsEnabled();
  const requestKey = options.requestKey;
  const fingerprint = requestKey ? mutationFingerprint(tenant.userId, { reservationId, allowOutstandingBalance, overrideReason: options.overrideReason ?? null, expectedFolioBalances: options.expectedFolioBalances, expectedFinancialRevision: options.expectedFinancialRevision ?? null }) : "";

  return await prisma.$transaction(
    async (tx) => {
      const lockKey = `hotel-${hotelId}-reservation-create`;
      await tx.$queryRaw<Array<{ locked: string }>>`
        SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked
      `;

      const keyWhere = requestKey ? { hotelId_operation_requestKey: { hotelId, operation: "RESERVATION_CHECK_OUT", requestKey } } : null;
      if (keyWhere) {
        const previous = await tx.inventoryRequest.findUnique({ where: keyWhere });
        if (previous) {
          if (previous.fingerprint !== fingerprint) throw new CheckOutError("This checkout key belongs to a different request.", 409);
          const record = previous.response;
          if (previous.statusCode !== 200 || !record || typeof record !== "object" || Array.isArray(record)) throw new CheckOutError("The recorded checkout is inconsistent. Investigate before retrying.", 409);
          const saved = record as Record<string, unknown>;
          if (saved.reservationId !== reservationId || typeof saved.folioId !== "string" || !Array.isArray(saved.folioIds) || !saved.folioIds.length || saved.folioIds.some(id => typeof id !== "string" || !id) || new Set(saved.folioIds).size !== saved.folioIds.length || !saved.folioIds.includes(saved.folioId) || [saved.required, saved.paid, saved.balance].some(value => typeof value !== "number" || !Number.isFinite(value))) throw new CheckOutError("The recorded checkout is inconsistent. Investigate before retrying.", 409);
          const stay = await tx.reservation.findUnique({ where: { id_hotelId: { id: reservationId, hotelId } }, select: { status: true } });
          const closed = await tx.folio.findMany({ where: { hotelId, reservationId, id: { in: saved.folioIds as string[] }, isClosed: true }, select: { id: true } });
          const audits = await tx.$queryRaw<Array<{ userId: string | null; action: string; metadata: Prisma.JsonValue }>>`
            SELECT "userId",action,metadata FROM "AuditLog" WHERE "hotelId"=${hotelId}
              AND entity='Reservation' AND "entityId"=${reservationId}
              AND action IN ('CHECK_OUT','CHECK_OUT_WITH_BALANCE')
              AND metadata->>'checkoutRequestKey'=${requestKey} LIMIT 2`;
          if (!stay || stay.status !== "CHECKED_OUT" || closed.length !== saved.folioIds.length || audits.length !== 1 || audits[0].userId !== tenant.userId || !checkoutAuditMatches(audits[0].metadata, audits[0].action, tenant.userId, saved, options, fingerprint, requestKey!)) throw new CheckOutError("Recorded checkout evidence is inconsistent. Investigate before retrying.", 409);
          return { reservationId, folioId: saved.folioId, folioIds: saved.folioIds as string[], required: saved.required as number, paid: saved.paid as number, balance: saved.balance as number, replay: true };
        }
      }
      let acknowledgedRevision: string | undefined;
      if (enforceRevision) {
        if (!isFinancialRevision(options.expectedFinancialRevision)) throw new CheckOutError("Review the current financial revision before checkout.", 409);
        const currentRevision = await readFinancialRevision(tx, hotelId, reservationId, true);
        if (currentRevision === null) throw new CheckOutError("Reservation not found.", 404);
        if (currentRevision !== options.expectedFinancialRevision) throw new CheckOutError("The financial revision changed. Refresh and review all folios before checkout.", 409);
        acknowledgedRevision = currentRevision;
      }
      try { await assertStayFinancialInputs(tx, hotelId, reservationId); await assertFolioFinancialNumbers(tx, hotelId, { reservationId }); await assertFolioFinancialLinks(tx, hotelId, { reservationId }); }
      catch (error) {
        if ((error instanceof InvalidStayFinancialInputError || error instanceof InvalidFinancialNumericError || error instanceof InvalidFinancialLinkError)) throw new CheckOutError("Financial records contain invalid amounts or links. Investigate before checkout.", 409);
        throw error;
      }
      const reservation = await tx.reservation.findUnique({
        where: { id_hotelId: { id: reservationId, hotelId } },
        include: {
          rooms: true,
          folios: {
            where: { hotelId },
            include: {
              items: { select: financialChargeSelect },
              payments: {
                where: { hotelId },
                select: financialPaymentSelect,
              },
            },
          },
        },
      });

      if (!reservation) throw new CheckOutError("Reservation not found.", 404);
      if (reservation.status !== "CHECKED_IN") {
        throw new CheckOutError("Only a checked-in reservation can be checked out.", 400);
      }
      // Relations are selected with tenant filters. A malformed link must not
      // silently disappear from the financial review and permit checkout.
      // Use raw joins by globally unique IDs: Prisma's composite tenant join
      // would itself hide a mismatched Payment before it could be detected.
      const inconsistent = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT f.id FROM "Folio" f WHERE f."reservationId"=${reservationId} AND f."hotelId" IS DISTINCT FROM ${hotelId}
        UNION ALL
        SELECT p.id FROM "Payment" p JOIN "Folio" f ON f.id=p."folioId"
          WHERE f."reservationId"=${reservationId} AND f."hotelId"=${hotelId} AND p."hotelId" IS DISTINCT FROM ${hotelId}
        LIMIT 1`;
      if (inconsistent.length) throw new CheckOutError("Financial records have inconsistent hotel links. Investigate before checkout.", 409);

      // Reversals or legacy data can leave a closed folio with a balance. Do
      // not let the open folio hide that debt or credit during checkout.
      for (const folio of reservation.folios.filter((candidate) => candidate.isClosed)) {
        const totals = folioTotalsExact(
          folio.items.map((item) => String(item.total)),
          folio.payments.filter((payment) => payment.status === "COMPLETED").map((payment) => String(payment.amount))
        );
        if (!totals.balance.isZero()) {
          throw new CheckOutError("A closed folio has an unsettled balance; reconciliation is required before checkout.", 409);
        }
      }
      const openFolios = reservation.folios.filter((folio) => !folio.isClosed);
      if (openFolios.length === 0) {
        throw new CheckOutError("No open folio was found for this reservation.", 400);
      }
      const perFolio = reservation.folios.map((folio) => ({
        folio,
        totals: folioTotalsExact(
          folio.items.map((item) => String(item.total)),
          folio.payments.filter((payment) => payment.status === "COMPLETED").map((payment) => String(payment.amount))
        ),
      }));
      // A credit in one folio cannot silently cancel a debt in another.
      if (perFolio.some(({ totals }) => totals.balance.lt(0))) {
        throw new CheckOutError("A folio has a guest credit; reconcile it before checkout.", 409);
      }
      const exactTotals = folioTotalsExact(
        reservation.folios.flatMap((folio) => folio.items.map((item) => String(item.total))),
        reservation.folios.flatMap((folio) => folio.payments.filter((payment) => payment.status === "COMPLETED").map((payment) => String(payment.amount)))
      );
      // The existing response and audit contract uses JSON numbers. Refuse a
      // checkout if converting an exact amount would change its decimal value.
      const totals = { required: exactTotals.required.toNumber(), paid: exactTotals.paid.toNumber(), balance: exactTotals.balance.toNumber() };
      if (Object.entries(totals).some(([key, value]) => !Number.isFinite(value) || !new Decimal(String(value)).eq(exactTotals[key as keyof typeof exactTotals]))) {
        throw new CheckOutError("Financial totals exceed the supported checkout precision. Investigate before checkout.", 409);
      }
      if (totals.balance > 0) {
        if (!allowOutstandingBalance) {
          throw new CheckOutError(
            `${totals.balance.toLocaleString()} is still due before checkout. Historical transaction currency must be verified separately.`,
            409
          );
        }
        if (!hasRole(tenant.role, ROLE_GROUPS.MANAGEMENT)) {
          throw new CheckOutError(
            "Only an Admin or Manager can check out a guest with an unpaid balance.",
            403
          );
        }
        const reason = typeof options.overrideReason === "string" ? options.overrideReason.trim() : "";
        if (reason.length < 5 || reason.length > 2000) {
          throw new CheckOutError("An override reason between 5 and 2000 characters is required.", 400);
        }
      }
      // Every checkout requires a reviewed snapshot, including zero balances.
      {
        const expected = options.expectedFolioBalances;
        if (!Array.isArray(expected) || expected.length !== perFolio.length ||
            expected.some((entry) => !entry || typeof entry !== "object" || typeof entry.folioId !== "string" || typeof entry.balance !== "string" || !/^-?\d+(?:\.\d{1,2})?$/.test(entry.balance) || typeof entry.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(entry.fingerprint))) {
          throw new CheckOutError("Review all folio balances before authorizing checkout.", 409);
        }
        const byId = new Map(expected.map((entry) => [entry.folioId, entry]));
        if (byId.size !== perFolio.length || perFolio.some(({ folio, totals: folioTotal }) => {
          const value = byId.get(folio.id);
          return !value || !folioTotal.balance.eq(value.balance) || folioFinancialFingerprint(folio) !== value.fingerprint;
        })) {
          throw new CheckOutError("Folio balances changed or financial transactions changed. Refresh and review them before authorizing checkout.", 409);
        }
      }

      // Do not release a room still occupied by another stay, or erase an
      // independently imposed out-of-service restriction at checkout.
      const roomsToClean: Array<{ roomId: string; status: RoomStatus; hasOpenRepair: boolean }> = [];
      for (const roomId of new Set(reservation.rooms.map((room) => room.roomId))) {
        const room = await tx.room.findUnique({ where: { id_hotelId: { id: roomId, hotelId } }, select: { status: true } });
        if (!room) throw new CheckOutError("An assigned room was not found in this hotel.", 409);
        const otherStay = await tx.reservationRoom.findFirst({
          where: { roomId, reservation: { hotelId, id: { not: reservation.id }, status: "CHECKED_IN" } }, select: { id: true },
        });
        if (otherStay) throw new CheckOutError("An assigned room has another checked-in stay. Resolve the conflicting assignment before checkout.", 409);
        const openRepair = await tx.maintenanceTicket.findFirst({ where: { hotelId, roomId, status: { not: "COMPLETED" } }, select: { id: true } });
        roomsToClean.push({ roomId, status: room.status, hasOpenRepair: !!openRepair });
      }

      for (const folio of openFolios) {
        await tx.folio.update({
          where: { id_hotelId: { id: folio.id, hotelId } },
          data: { isClosed: true },
        });
      }

      if (openFolios.length > 0) await advanceFinancialRevision(tx, hotelId, reservation.id);
      await prepareCheckoutCapability(tx, {
        reservationId:reservation.id, hotelId, actorId:tenant.userId, action:totals.balance > 0 ? "CHECK_OUT_WITH_BALANCE" : "CHECK_OUT",
        balances:perFolio.map(({folio,totals:folioTotal}) => ({folioId:folio.id, balance:folioTotal.balance.toFixed(2), wasClosed:folio.isClosed})),
        reason:totals.balance > 0 ? (options.overrideReason as string).trim() : null,
        idempotencyKey:requestKey || null, requestFingerprint:requestKey ? fingerprint : null,
      });
      await tx.reservation.update({
        where: { id_hotelId: { id: reservation.id, hotelId } },
        data: { status: "CHECKED_OUT" },
      });

      for (const room of roomsToClean) {
        if (room.status !== "OUT_OF_ORDER" && room.status !== "MAINTENANCE") {
          const updated = await tx.room.updateMany({
            where: { id: room.roomId, hotelId, status: room.status },
            data: { status: room.hasOpenRepair ? "MAINTENANCE" : "DIRTY" },
          });
          if (updated.count !== 1) throw new CheckOutError("Room status changed during checkout. Refresh and try again.", 409);
        }

        await tx.housekeepingTask.create({
          data: {
            hotelId,
            roomId: room.roomId,
            status: "NEEDS_CLEANING",
            priority: "normal",
          },
        });
      }

      const result = { reservationId, folioId: openFolios[0].id, folioIds: openFolios.map((folio) => folio.id), ...totals };
      await recordAudit(
        {
          hotelId,
          userId: tenant.userId,
          action: totals.balance > 0 ? "CHECK_OUT_WITH_BALANCE" : "CHECK_OUT",
          entity: "Reservation",
          entityId: reservation.id,
          metadata: {
            folioId: openFolios[0].id,
            folioBalances: perFolio.map(({ folio, totals: folioTotal }) => ({
              folioId: folio.id, balance: folioTotal.balance.toFixed(2), wasClosed: folio.isClosed,
            })),
            balance: totals.balance,
            acknowledgedAt: new Date().toISOString(),
            acknowledgedBy: tenant.userId,
            ...(requestKey ? { checkoutRequestKey: requestKey, checkoutRequestFingerprint: fingerprint, checkoutResult: result } : {}),
            ...(acknowledgedRevision !== undefined ? { acknowledgedFinancialRevision: acknowledgedRevision } : {}),
            acknowledgedFolioBalances: perFolio.map(({ folio, totals: folioTotal }) => ({
              folioId: folio.id, balance: folioTotal.balance.toFixed(2), fingerprint: folioFinancialFingerprint(folio),
            })),
            ...(totals.balance > 0 ? { overrideReason: (options.overrideReason as string).trim() } : {}),
          },
        },
        tx,
        { strict: true }
      );

      // Surface deferred database evidence failures inside the callback. Some
      // Prisma/native-engine combinations do not reliably propagate errors raised
      // by a deferred constraint during COMMIT, even though PostgreSQL rolls back.
      // The checkout and audit are now both present, so validate before return.
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
      if (requestKey) {
        await tx.inventoryRequest.create({ data: { hotelId, operation: "RESERVATION_CHECK_OUT", requestKey, fingerprint, statusCode: 200, response: result } });
        return { ...result, replay: false };
      }
      return result;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10_000,
      timeout: 30_000,
    }
  );
}
