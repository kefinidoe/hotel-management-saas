import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ROOM_BLOCKING_RESERVATION_STATUSES } from "@/lib/reservation-status";
import { HOTEL_TIMEZONE, rangesOverlap } from "@/lib/dates";
import { hotelBusinessDay } from "@/lib/business-day";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import Decimal from "decimal.js";
import { accommodationRequiredExact, parseMoney, parseMoneyDecimal, roundMoneyDecimal, stayNights } from "@/lib/billing";
import { hasRole } from "@/lib/permissions";
import { nextReservationCode } from "@/lib/reservation-code";
import { isMealPlan, isOccupancy, tariffPricesStay } from "@/lib/tariffs";
import { blocksGuestPlacement, ROOM_STATUS_LABELS } from "@/lib/room-status";
import { loadPricingConfig } from "@/lib/pricing/config";
import { priceStay } from "@/lib/pricing/engine";
import { pricingUnavailableResponse } from "@/lib/pricing/http";
import type { PriceBreakdown } from "@/lib/pricing/types";
import { z } from "zod";
import { mutationFingerprint } from "@/lib/inventory-idempotency";
import { checkInventoryContext, validateIdempotencyKey } from "@/lib/financial-mutation-validation";
import { priceCustomReservation, CustomPricingError } from "@/lib/pricing/custom-server";
import { assertModularPricingNumbers } from "@/lib/pricing/numeric-integrity";
import { priceModularStay } from "@/lib/pricing/modular";
import { UNIVERSAL_MEAL_PLANS, type UniversalMealPlan } from "@/lib/pricing";

const BOOKING_SOURCES = ["WALK_IN", "PHONE", "WEBSITE", "OTA", "CORPORATE", "OTHER"] as const;

class ReservationError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function checkedReservationReplay(previous: { fingerprint: string; statusCode: number; response: Prisma.JsonValue }, fingerprint: string) {
  if (previous.fingerprint !== fingerprint) throw new ReservationError("This request key belongs to a different reservation or user.", 409);
  const response = previous.response;
  if (previous.statusCode !== 201 || !response || typeof response !== "object" || Array.isArray(response) ||
      typeof response.id !== "string" || !response.id.trim() || typeof response.code !== "string" || !response.code.trim()) {
    throw new ReservationError("The saved reservation result cannot be verified. Reconcile it before trying again.", 409);
  }
  return response;
}

export async function GET(req: Request) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.GUEST_STAYS);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS", "read");
  if (blocked) return blocked;

  const contextMismatch = checkInventoryContext(req, tenant.hotelId, tenant.userId);
  if (contextMismatch) return contextMismatch;
  const hotelId = tenant.hotelId;
  const { searchParams } = new URL(req.url);
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  if ((from === null) !== (to === null)) return NextResponse.json({ error: "Both calendar dates are required." }, { status: 400 });
  const fromDate = from === null ? null : new Date(from);
  const toDate = to === null ? null : new Date(to);
  if ((fromDate && !Number.isFinite(fromDate.getTime())) || (toDate && !Number.isFinite(toDate.getTime())) || (fromDate && toDate && fromDate >= toDate)) {
    return NextResponse.json({ error: "Enter a valid calendar date range." }, { status: 400 });
  }

  // Resolve scalar links inside one snapshot. A malformed link must not expose
  // a foreign tenant or make the calendar look safely unoccupied.
  let snapshot;
  try {
  snapshot = await prisma.$transaction(async tx => {
    const reservations = await tx.reservation.findMany({
      where: { hotelId, ...(fromDate && toDate ? { checkInDate: { lt: toDate }, checkOutDate: { gt: fromDate } } : {}) },
      select: { id: true, code: true, status: true, checkInDate: true, checkOutDate: true, guestId: true },
      orderBy: { checkInDate: "asc" },
    });
    const ids = reservations.map(r => r.id);
    if (ids.length > 0) {
      const check = await tx.$queryRaw<Array<{ invalid: boolean }>>`
        SELECT EXISTS (SELECT 1 FROM "ReservationRoom" rr WHERE rr."reservationId" IN (${Prisma.join(ids)}) AND rr.rate::text IN ('NaN','Infinity','-Infinity')) AS invalid
      `;
      if (check.length !== 1 || check[0].invalid !== false) throw new Error("Invalid calendar rate.");
    }
    const [guests, links] = await Promise.all([
      tx.guest.findMany({ where: { hotelId, id: { in: reservations.map(r => r.guestId) } }, select: { id: true, fullName: true, phone: true } }),
      // Include malformed child hotel IDs for selected parents, so a partial
      // assignment cannot be silently presented as a complete calendar.
      tx.reservationRoom.findMany({ where: { reservationId: { in: ids } }, select: { reservationId: true, hotelId: true, roomId: true, rate: true } }),
    ]);
    const rooms = await tx.room.findMany({ where: { hotelId, id: { in: links.map(l => l.roomId) } }, select: { id: true, number: true } });
    const guestById = new Map(guests.map(g => [g.id, g]));
    const roomById = new Map(rooms.map(r => [r.id, r]));
    const grouped = new Map<string, typeof links>();
    for (const link of links) { const group = grouped.get(link.reservationId) ?? []; group.push(link); grouped.set(link.reservationId, group); }
    const result = [];
    for (const reservation of reservations) {
      const guest = guestById.get(reservation.guestId), assignments = grouped.get(reservation.id) ?? [];
      if (!guest || !guest.fullName.trim() || assignments.length === 0 || assignments.some(link => link.hotelId !== hotelId || !roomById.has(link.roomId)) || new Set(assignments.map(link => link.roomId)).size !== assignments.length) return null;
      result.push({
        id: reservation.id, code: reservation.code, status: reservation.status,
        checkInDate: reservation.checkInDate.toISOString(), checkOutDate: reservation.checkOutDate.toISOString(),
        guestName: guest.fullName, guestPhone: guest.phone,
        rooms: assignments.map(link => ({ roomId: link.roomId, roomNumber: roomById.get(link.roomId)!.number, rate: Number(link.rate) })),
      });
    }
    return result;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
  } catch (error) {
    console.error("Reservation calendar snapshot unavailable:", error);
    return NextResponse.json({ error: "Reservation calendar financial information is unavailable. Review the records before continuing." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (!snapshot) return NextResponse.json({ error: "Reservation links are inconsistent. The calendar is unavailable until the records are reviewed." }, { status: 409, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(snapshot, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.GUEST_STAYS);
  if (forbidden) return forbidden;

  const hotelId = tenant.hotelId;

  // Enforce SaaS Subscription Plan Module Entitlement
  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const mismatch = checkInventoryContext(req, tenant.hotelId, tenant.userId);
  if (mismatch) return mismatch;
  const requestKey = (req.headers.get("idempotency-key") || req.headers.get("x-idempotency-key") || "").trim();
  const keyed = req.headers.has("idempotency-key") || req.headers.has("x-idempotency-key");
  if (keyed) { const invalidKey = validateIdempotencyKey(requestKey, "inventory"); if (invalidKey) return invalidKey; }
  const fingerprint = keyed ? mutationFingerprint(tenant.userId, body) : "";
  const keyWhere = { hotelId_operation_requestKey: { hotelId, operation: "RESERVATION_CREATE", requestKey } };
  if (keyed) {
    try {
      // A committed attempt must remain recoverable even if today's pricing
      // configuration is unavailable or the hotel has changed pricing modes.
      // A miss is checked again inside the locked write transaction below.
      const previous = await prisma.inventoryRequest.findUnique({ where: keyWhere });
      if (previous) return NextResponse.json(checkedReservationReplay(previous, fingerprint), { status: 201, headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof ReservationError) return NextResponse.json({ error: error.message }, { status: error.status });
      console.error("Reservation recovery lookup failed:", error);
      return NextResponse.json({ error: "Reservation recovery is unavailable. Keep the saved request and try again later." }, { status: 503 });
    }
  }

  const guestName = text(body?.guestName);
  const guestPhone = text(body?.guestPhone);
  const guestEmail = text(body?.guestEmail);
  const idNumber = text(body?.idNumber);
  const nationality = text(body?.nationality);
  const vehicleRegistration = text(body?.vehicleRegistration);
  const roomId = text(body?.roomId);
  const tariffId = text(body?.tariffId);
  const occupancy = isOccupancy(body?.occupancy) ? body.occupancy : undefined;
  const mealPlan = isMealPlan(body?.mealPlan) ? body.mealPlan : undefined;
  const occupancyTypeId = text(body?.occupancyTypeId) || null;
  const mealPlanId = text(body?.mealPlanId) || null;
  const roomBasedPricing = body?.roomBasedPricing === true;
  const notes = text(body?.notes);

  // Which pricing model this hotel uses decides which fields are required. A
  // hotel that has configured occupancy rates sends occupancyTypeId; a hotel that
  // still sells at its room type's rate sends the legacy tariff fields.
  // The initial read validates request shape; the write transaction reloads
  // configuration before computing a price so it cannot use this stale copy.
  const custom = tenant.hotel.useCustomRateRules === true;
  const modular = !custom && tenant.hotel.useModularPricing === true;
  if (custom) {
    const query = z.strictObject({}).safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!query.success) return NextResponse.json({ error: "Invalid request.", issues: query.error.issues }, { status: 400 });
    const validated = z.object({ occupancyTypeId: z.string().trim().min(1).max(200), mealPlanId: z.string().trim().min(1).max(200), approvedRate: z.number().finite().positive().max(99999999.99), adults: z.number().int().min(1).max(100), children: z.number().int().min(0).max(100) }).safeParse(body);
    if (!validated.success) return NextResponse.json({ error: "Invalid pricing selection.", issues: validated.error.issues }, { status: 400 });
  }
  let pricingConfig: Awaited<ReturnType<typeof loadPricingConfig>> | null = null;
  try {
    if (!modular && !custom) pricingConfig = await loadPricingConfig(hotelId, tenant.hotel.currency);
  } catch (error) {
    const unavailable = pricingUnavailableResponse(error, "POST /api/reservations (pricing configuration)");
    if (unavailable) return unavailable;
    throw error;
  }
  const usesConfiguredPricing =
    pricingConfig?.settings.pricingModel === "ROOM_TYPE_OCCUPANCY" &&
    pricingConfig.settings.useOccupancyRates;

  if (roomBasedPricing && (custom || modular || usesConfiguredPricing || typeof body.quotedTotal !== "number" || !Number.isFinite(body.quotedTotal) || body.quotedTotal <= 0 || typeof body.quotedCurrency !== "string")) {
    return NextResponse.json({ error: "Refresh the room price before booking." }, { status: 400 });
  }
  const missingPricingFields = custom || modular || usesConfiguredPricing || roomBasedPricing
    ? []
    : !tariffId || !occupancy || !mealPlan
      ? ["tariffId", "occupancy", "mealPlan"]
      : [];
  if (
    !guestName ||
    !body?.checkInDate ||
    !body?.checkOutDate ||
    !roomId ||
    missingPricingFields.length > 0
  ) {
    return NextResponse.json({ error: "Missing required reservation fields." }, { status: 400 });
  }

  const checkIn = new Date(body.checkInDate);
  const checkOut = new Date(body.checkOutDate);
  if (!Number.isFinite(checkIn.getTime()) || !Number.isFinite(checkOut.getTime())) {
    return NextResponse.json({ error: "Enter valid check-in and check-out dates." }, { status: 400 });
  }

  let discount: number;
  let nights: number;
  try {
    discount = parseMoney(body.discount ?? 0, "Discount", { allowZero: true });
    nights = stayNights(checkIn, checkOut);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "The reservation charges are invalid." },
      { status: 400 }
    );
  }

  const discountPercent =
    body?.discountPercent === undefined || body?.discountPercent === null || body?.discountPercent === ""
      ? undefined
      : Number(body.discountPercent);
  if (discountPercent !== undefined && (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100)) {
    return NextResponse.json({ error: "A percentage discount must be between 0 and 100." }, { status: 400 });
  }

  if ((discount > 0 || (discountPercent ?? 0) > 0) && !hasRole(tenant.role, ROLE_GROUPS.MANAGEMENT)) {
    return NextResponse.json(
      { error: "Only an Admin or Manager can apply an accommodation discount." },
      { status: 403 }
    );
  }

  const adults = Number(body.adults ?? 1);
  const children = Number(body.children ?? 0);
  if (!Number.isInteger(adults) || adults < 1 || !Number.isInteger(children) || children < 0) {
    return NextResponse.json(
      { error: "Adults and children must be valid whole numbers." },
      { status: 400 }
    );
  }

  const modularMealPlan = typeof body.mealPlanCode === "string" ? body.mealPlanCode : "";
  if (modular && !UNIVERSAL_MEAL_PLANS.includes(modularMealPlan as UniversalMealPlan)) {
    return NextResponse.json({ error: "Invalid meal plan." }, { status: 400 });
  }
  if ((modular || custom) && (discountPercent !== undefined || Number(body.extraBeds ?? 0) !== 0)) {
    return NextResponse.json({ error: "Percentage discounts and extra beds are not supported by modular pricing." }, { status: 400 });
  }

  const source = BOOKING_SOURCES.find((value) => value === body.source) ?? "WALK_IN";

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        // Serialize reservation creation per hotel. Matches room deletion lock.
        const lockKey = `hotel-${hotelId}-reservation-create`;
        await tx.$queryRaw<Array<{ locked: string }>>`
          SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked
        `;

        if (keyed) {
          const previous = await tx.inventoryRequest.findUnique({ where: keyWhere });
          if (previous) return checkedReservationReplay(previous, fingerprint);
        }

        // The serializable snapshot can be established while waiting for the
        // advisory lock. A row lock detects a mode/currency update committed
        // during that wait instead of reading the older snapshot as current.
        await tx.$queryRaw`SELECT id FROM "Hotel" WHERE id = ${hotelId} FOR UPDATE`;
        const currentHotel = await tx.hotel.findUnique({ where: { id: hotelId }, select: { useModularPricing: true, useCustomRateRules: true, currency: true } });
        if (!currentHotel) throw new ReservationError("Hotel not found.", 404);
        if ((currentHotel.useCustomRateRules === true) !== custom || (!custom && currentHotel.useModularPricing !== modular)) {
          throw new ReservationError("Pricing mode changed. Please retry the reservation.", 409);
        }

        // Re-read configured pricing inside the write snapshot; the earlier
        // read only validates request shape and must never approve a stale rate.
        const currentConfig = !modular && !custom ? await loadPricingConfig(hotelId, currentHotel.currency, tx) : null;
        const currentUsesConfigured = currentConfig?.settings.pricingModel === "ROOM_TYPE_OCCUPANCY" && currentConfig.settings.useOccupancyRates;
        if (currentUsesConfigured !== usesConfiguredPricing) throw new ReservationError("Pricing mode changed. Refresh the quote and try again.", 409);

        // Validate that the room belongs to THIS tenant hotel.
        const room = await tx.room.findUnique({
          where: { id_hotelId: { id: roomId, hotelId } },
          // roomTypeId is what the pricing engine prices from.
          select: { id: true, number: true, status: true, isActive: true, roomTypeId: true },
        });
        if (!room) throw new ReservationError("Room not found in this hotel.", 404);
        if (!room.isActive) {
          throw new ReservationError("That room is no longer part of the active hotel inventory.");
        }

        // Out-of-order rooms are not assignable, including for future stays.
        if (room.status === "OUT_OF_ORDER") {
          throw new ReservationError(`Room ${room.number} is out of order. Choose another room.`, 409);
        }
        // A stay starting today needs a room that is fit to receive a guest.
        const { calendarStart: todayStart, calendarEnd: todayEnd } = hotelBusinessDay(
          tenant.hotel.timezone || HOTEL_TIMEZONE
        );
        if (checkIn >= todayStart && checkIn < todayEnd && blocksGuestPlacement(room.status)) {
          throw new ReservationError(
            `Room ${room.number} is ${ROOM_STATUS_LABELS[room.status]}. Choose an available room.`
          );
        }

        // ---- Price the stay on the server, from the hotel's own configuration.
        //      A client-supplied amount is never used: the engine recomputes
        //      everything from rows already scoped to this hotel.
        let rate: number; // nightly room rate, stored on ReservationRoom
        let priceSnapshot: PriceBreakdown | null = null;

        if (custom) {
          try {
            priceSnapshot = await priceCustomReservation(tx, { hotelId, currency: currentHotel.currency, roomTypeId: room.roomTypeId, mealId: mealPlanId!, occupancyId: occupancyTypeId!, adults, children, checkIn, checkOut, discount });
          } catch (error) {
            if (error instanceof CustomPricingError) throw new ReservationError(error.message);
            throw error;
          }
          if (
            new Decimal(String(priceSnapshot.effectiveNightlyRate))
              .minus(String(body.approvedRate))
              .abs()
              .gt("0.000001")
          ) {
            throw new ReservationError("The approved price changed. Refresh the quote and try again.", 409);
          }
          rate = priceSnapshot.nightlyRate;
        } else if (modular) {
          await assertModularPricingNumbers(tx, hotelId, room.roomTypeId, modularMealPlan);
          const roomType = await tx.roomType.findUnique({
            where: { id_hotelId: { id: room.roomTypeId, hotelId } },
            select: { id: true, name: true, baseRate: true, extraAdultFee: true, maxAdults: true, maxChildren: true },
          });
          if (!roomType) throw new ReservationError("Room type not found.", 404);
          const mealRows = await tx.hotelMealPricing.findMany({ where: { hotelId } });
          try {
            priceSnapshot = priceModularStay({
              currency: currentHotel.currency,
              roomType: { ...roomType, baseRate: String(roomType.baseRate), extraAdultFee: String(roomType.extraAdultFee) },
              mealPlan: modularMealPlan as UniversalMealPlan,
              mealRates: mealRows.map((row) => ({ ...row, adultSurcharge: String(row.adultSurcharge), childSurcharge: String(row.childSurcharge) })),
              checkIn, checkOut, adults, children, discount,
            });
          } catch (error) {
            throw new ReservationError(error instanceof Error ? error.message : "Could not price this reservation.");
          }
          rate = priceSnapshot.nightlyRate;
        } else if ((currentUsesConfigured || roomBasedPricing) && currentConfig) {
          if (roomBasedPricing) {
            const selectedType = await tx.roomType.findUnique({ where: { id_hotelId: { id: room.roomTypeId, hotelId } }, select: { mealPlan: true } });
            if (!selectedType || selectedType.mealPlan !== null) throw new ReservationError("Room pricing changed. Refresh the quote and try again.", 409);
          }
          const priced = priceStay(currentConfig, {
            roomTypeId: room.roomTypeId,
            occupancyTypeId,
            mealPlanId,
            checkIn,
            checkOut,
            adults,
            children,
            childAges: Array.isArray(body.childAges)
              ? body.childAges.map((age: unknown) => Number(age)).filter((age: number) => Number.isFinite(age))
              : undefined,
            extraBeds: Number.isInteger(Number(body.extraBeds ?? 0)) ? Number(body.extraBeds ?? 0) : 0,
            discount: discount > 0 ? discount : undefined,
            discountPercent,
          });
          if (!priced.ok) throw new ReservationError(priced.message);
          if (roomBasedPricing && (priced.currency !== body.quotedCurrency || !new Decimal(String(priced.totals.grandTotal)).equals(String(body.quotedTotal)))) {
            throw new ReservationError("The approved price changed. Refresh the quote and try again.", 409);
          }
          priceSnapshot = priced;
          // ReservationRoom.rate stays the per-night room cost (room + seasonal
          // adjustments); meals, extras and taxes live in the snapshot and are
          // written to the folio at check-in.
          rate = roundMoneyDecimal(
            new Decimal(String(priced.totals.room))
              .plus(String(priced.totals.adjustments))
              .div(priced.nights)
          ).toNumber();
          if (rate <= 0) {
            throw new ReservationError(
              "This room has no nightly rate configured. Set a rate on the Pricing page before selling it."
            );
          }
        } else {
          const tariff = await tx.roomType.findUnique({
            where: { id_hotelId: { id: tariffId, hotelId } },
          });
          if (!tariff) throw new ReservationError("The selected tariff is unavailable in this hotel.", 404);
          const selectedType = await tx.roomType.findUnique({ where: { id_hotelId: { id: room.roomTypeId, hotelId } }, select: { mealPlan: true } });
          if (!selectedType || selectedType.mealPlan === null) throw new ReservationError("Refresh the room price before booking.", 409);

          // The price must come from either the tariff for this occupancy and meal
          // plan, or the selected room's own room type. Anything else is refused so
          // a client cannot price a room at another type's rate.
          if (!tariffPricesStay(tariff, room.roomTypeId, occupancy!, mealPlan!)) {
            throw new ReservationError(
              "The selected tariff does not match the occupancy and meal plan."
            );
          }

          try {
            const rateDecimal = parseMoneyDecimal(String(tariff.baseRate), "Configured nightly rate", {
              allowZero: true,
            });
            if (rateDecimal.lte(0)) {
              // A hotel that never set a rate must not be able to give rooms away
              // silently: say what is wrong and where to fix it.
              throw new ReservationError(
                "This room has no nightly rate configured. Set a rate on the Rooms page before selling it."
              );
            }
            rate = rateDecimal.toNumber();
            accommodationRequiredExact([rateDecimal], nights, discount);
          } catch (error) {
            if (error instanceof ReservationError) throw error;
            throw new ReservationError(
              error instanceof Error ? error.message : "The configured tariff is invalid."
            );
          }
        }

        // Tenant-scoped room overlap check
        const existing = await tx.reservationRoom.findMany({
          where: {
            roomId,
            reservation: {
              hotelId,
              status: { in: [...ROOM_BLOCKING_RESERVATION_STATUSES] },
            },
          },
          include: { reservation: true },
        });
        const conflict = existing.find((reservationRoom) =>
          rangesOverlap(
            checkIn,
            checkOut,
            reservationRoom.reservation.checkInDate,
            reservationRoom.reservation.checkOutDate
          )
        );
        if (conflict) {
          throw new ReservationError(
            `Room is already booked for part of that date range (${conflict.reservation.code}).`,
            409
          );
        }

        // Guest lookup or creation scoped strictly to this hotel
        const matches = guestPhone
          ? await tx.guest.findMany({ where: { hotelId, phone: guestPhone }, take: 2 })
          : [];
        // Phone is not unique in the schema. Never attach a reservation or
        // overwrite details on an arbitrary guest when historic duplicates exist.
        if (matches.length > 1) {
          throw new ReservationError("Multiple guests have this phone number. Ask a manager to review the guest records before booking.", 409);
        }
        const existingGuest = matches[0];
        if (existingGuest?.isArchived) {
          throw new ReservationError("This phone number belongs to an archived guest. Restore the guest before creating a reservation.", 409);
        }
        const guest = existingGuest
          ? await tx.guest.update({
              where: { id_hotelId: { id: existingGuest.id, hotelId } },
              data: {
                idNumber: idNumber || existingGuest.idNumber,
                nationality: nationality || existingGuest.nationality,
                vehicleRegistration: vehicleRegistration || existingGuest.vehicleRegistration,
                email: guestEmail || existingGuest.email,
              },
            })
          : await tx.guest.create({
              data: {
                hotelId,
                fullName: guestName,
                phone: guestPhone || null,
                email: guestEmail || null,
                idNumber: idNumber || null,
                nationality: nationality || null,
                vehicleRegistration: vehicleRegistration || null,
              },
            });

        // Reservation code generated per hotel
        const year = checkIn.getUTCFullYear();
        const prefix = `RES-${year}-`;
        const existingCodes = await tx.reservation.findMany({
          where: { hotelId, code: { startsWith: prefix } },
          select: { code: true },
        });
        const code = nextReservationCode(
          year,
          existingCodes.map((reservation) => reservation.code)
        );

        const effectiveDiscount = priceSnapshot ? priceSnapshot.totals.discount : discount;

        const reservation = await tx.reservation.create({
          data: {
            hotelId,
            code,
            guestId: guest.id,
            checkInDate: checkIn,
            checkOutDate: checkOut,
            status: "CONFIRMED",
            source,
            adults,
            children,
            discount: effectiveDiscount || null,
            notes: notes || null,
            createdById: tenant.userId,
            rooms: { create: [{ roomId: room.id, rate }] },
          },
        });

        // Freeze the agreed price as version 1 of this reservation's pricing
        // history. Editing pricing configuration later must not change what this
        // guest was quoted. When the hotel prices from configuration this write
        // is mandatory: without the frozen record the charge cannot be defended,
        // so a failure rolls the whole reservation back.
        if (priceSnapshot) {
          await persistPriceSnapshot(tx, {
            hotelId,
            reservationId: reservation.id,
            breakdown: priceSnapshot,
            createdById: tenant.userId,
            required: custom || modular || usesConfiguredPricing || roomBasedPricing,
          });
        }

        const response = {
          id: reservation.id,
          code: reservation.code,
          currency: currentConfig?.currency ?? currentHotel.currency,
          total: priceSnapshot ? priceSnapshot.totals.grandTotal : accommodationRequiredExact([rate], nights, discount).toNumber(),
          nightlyRate: rate,
          nights,
        };
        if (keyed) await tx.inventoryRequest.create({ data: { hotelId, operation: "RESERVATION_CREATE", requestKey, fingerprint, statusCode: 201, response } });
        return response;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        // Booking reloads the entire price configuration under this lock.
        // Keep a bounded window for remote database round trips.
        timeout: 30_000,
      }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const unavailable = pricingUnavailableResponse(error, "POST /api/reservations (transaction pricing)");
    if (unavailable) return unavailable;
    if (error instanceof ReservationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2002" || error.code === "P2034" || (error.code === "P2010" && error.meta?.code === "40001"))
    ) {
      return NextResponse.json(
        { error: "Another reservation was saved at the same time. Please try again." },
        { status: 409 }
      );
    }
    console.error("Reservation creation failed:", error);
    return NextResponse.json({ error: "Could not create the reservation." }, { status: 500 });
  }
}

/** Raised when a configured-price reservation cannot freeze its price. */
class PriceSnapshotError extends ReservationError {}

/**
 * Persist version 1 of the frozen price breakdown.
 *
 * `required` is true whenever the hotel prices from configuration. Then a missing
 * delegate or a failed write throws, which aborts the surrounding transaction:
 * a reservation whose agreed price could not be recorded is never sold. Legacy
 * hotels (no configured pricing) keep the old behaviour - there the snapshot is
 * an extra guarantee rather than the source of the charge, so a missing table is
 * reported instead of blocking the booking.
 */
async function persistPriceSnapshot(
  tx: unknown,
  input: {
    hotelId: string;
    reservationId: string;
    breakdown: PriceBreakdown;
    createdById: string;
    required: boolean;
  }
) {
  const delegate = (tx as { reservationPriceSnapshot?: { create?: (args: unknown) => Promise<unknown> } })
    .reservationPriceSnapshot;
  if (!delegate?.create) {
    if (input.required) {
      throw new PriceSnapshotError(
        "The reservation price could not be recorded, so the reservation was not created.",
        500
      );
    }
    console.warn(
      "Pricing snapshot storage is unavailable; the legacy reservation was created without a frozen price."
    );
    return null;
  }
  const { breakdown } = input;
  try {
    return await delegate.create({
      data: {
        version: 1,
        hotelId: input.hotelId,
        reservationId: input.reservationId,
        pricingModel: breakdown.pricingModel,
        currency: breakdown.currency,
        occupancyName: breakdown.occupancyName,
        mealPlanName: breakdown.mealPlanName,
        mealPlanBasis: breakdown.mealPlanBasis,
        nightlyRate: breakdown.nightlyRate,
        nights: breakdown.nights,
        adults: breakdown.adults,
        children: breakdown.children,
        extraBeds: breakdown.extraBeds,
        roomTotal: breakdown.totals.room,
        mealsTotal: breakdown.totals.meals,
        extrasTotal: breakdown.totals.extras,
        adjustmentsTotal: breakdown.totals.adjustments,
        discountTotal: breakdown.totals.discount,
        taxTotal: breakdown.totals.tax,
        grandTotal: breakdown.totals.grandTotal,
        breakdown: breakdown as unknown as Prisma.InputJsonValue,
        createdById: input.createdById,
      },
    });
  } catch (error) {
    console.error("Failed to persist the reservation price snapshot:", error);
    throw new PriceSnapshotError(
      "The reservation price could not be recorded, so the reservation was not created.",
      500
    );
  }
}
