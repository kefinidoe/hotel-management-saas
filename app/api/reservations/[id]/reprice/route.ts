import { assertStayFinancialInputs, InvalidStayFinancialInputError } from "@/lib/stay-financial-integrity";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireModule, requireRole, ROLE_GROUPS } from "@/lib/authz";
import { AuditPersistenceError, recordAudit } from "@/lib/audit";
import Decimal from "decimal.js";
import { roundMoneyDecimal } from "@/lib/billing";
import { loadPricingConfig } from "@/lib/pricing/config";
import { pricingUnavailableResponse } from "@/lib/pricing/http";
import { priceStay } from "@/lib/pricing/engine";
import { priceModularStay } from "@/lib/pricing/modular";
import { CustomPricingError, priceCustomReservation } from "@/lib/pricing/custom-server";
import { assertModularPricingNumbers } from "@/lib/pricing/numeric-integrity";
import { UNIVERSAL_MEAL_PLAN_LABELS, UNIVERSAL_MEAL_PLANS, type UniversalMealPlan } from "@/lib/pricing";
import type { PriceBreakdown } from "@/lib/pricing/types";
import { currentPriceVersion, nextPriceVersion } from "@/lib/pricing/versions";

/**
 * Explicit repricing of an existing reservation.
 *
 * Existing reservations never follow later configuration changes on their own:
 * the agreed price is frozen as version 1 of `ReservationPriceSnapshot`. This
 * endpoint appends a new immutable version — the original row is never updated —
 * together with a `ReservationPriceChange`, the room/discount update on the
 * reservation and the `RESERVATION_REPRICED` audit event.
 *
 * Everything happens inside one serializable transaction that first takes the
 * hotel's reservation advisory lock and then locks the reservation row. The
 * request body supplies *intent* (occupancy, meal plan, guests, discount) but
 * never the pricing inputs: dates, room assignment, guest counts and the
 * current price are all re-read from the database after the lock is held, and
 * the price is computed from those values. A schedule change, a room move, a
 * payment or a check-in either commits before the lock is granted — in which
 * case this transaction sees it — or waits until this transaction is done.
 *
 * Money that has already moved is never silently repriced: a reservation with
 * any folio charge or any payment (pending, completed or refunded) is refused
 * with `409 RESERVATION_HAS_FINANCIAL_ACTIVITY`.
 *
 * If any write fails, including the strict audit record, nothing is committed:
 * the endpoint never reports a new price that was not fully recorded.
 */

class RepriceError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly code?: string
  ) {
    super(message);
    this.name = "RepriceError";
  }
}

type LockedReservation = {
  id: string;
  status: string;
  checkInDate: Date;
  checkOutDate: Date;
  adults: number;
  children: number;
  discount: unknown;
  rooms: Array<{ id: string; roomId: string; room: { id: string; roomTypeId: string } }>;
  priceSnapshots: Array<{
    version: number;
    pricingModel?: string;
    occupancyName: string | null;
    mealPlanName: string | null;
    grandTotal: unknown;
    breakdown?: unknown;
  }>;
  folios: Array<{ id: string; items: unknown[]; payments: Array<{ id: string; status: string }> }>;
};

/**
 * PostgreSQL reports a serialization failure between two concurrent transactions
 * as SQLSTATE 40001/40P01, which Prisma surfaces either as P2034 or as a raw
 * query error (P2010) carrying the SQLSTATE. Both mean "nothing was committed,
 * the data changed underneath you": retrying re-reads the locked state.
 */
function isSerializationFailure(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2034") return true;
  if (error.code === "P2010") {
    const meta = error.meta as { code?: string; message?: string } | undefined;
    return meta?.code === "40001" || meta?.code === "40P01" || /40001|40P01/.test(meta?.message ?? "");
  }
  return false;
}

function resolveUniversalMealPlan(
  requested: string,
  mealPlanName: string | null
): UniversalMealPlan | null {
  if (requested && (UNIVERSAL_MEAL_PLANS as readonly string[]).includes(requested)) {
    return requested as UniversalMealPlan;
  }
  if (!mealPlanName) return null;
  const normalized = mealPlanName.trim().toLowerCase();
  for (const plan of UNIVERSAL_MEAL_PLANS) {
    if (UNIVERSAL_MEAL_PLAN_LABELS[plan].toLowerCase() === normalized) return plan;
  }
  return null;
}

function snapshotStringField(breakdown: unknown, key: "occupancyTypeId" | "mealPlanId"): string {
  if (!breakdown || typeof breakdown !== "object" || Array.isArray(breakdown)) return "";
  const val = (breakdown as Record<string, unknown>)[key];
  return typeof val === "string" ? val.trim() : "";
}

/** Charges or money on a folio mean the price is no longer a paper agreement. */
function financialActivity(reservation: LockedReservation) {
  const folios = reservation.folios ?? [];
  const chargeCount = folios.reduce((total, folio) => total + (folio.items?.length ?? 0), 0);
  const payments = folios.flatMap((folio) => folio.payments ?? []);
  return { chargeCount, payments, folioCount: folios.length };
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "RESERVATIONS");
  if (blocked) return blocked;

  const hotelId = tenant.hotelId;
  const { id } = await params;

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const requestedOccupancyId = text(body.occupancyTypeId);
  const requestedMealPlanId = text(body.mealPlanId);
  const requestedModularMealPlan = text(body.mealPlan);
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 200) : null;

  const runRepricing = () =>
    prisma.$transaction(
      async (tx) => {
        // Same per-hotel advisory lock that reservation create/update, check-in,
        // check-out, payments, charge-to-room and rescheduling already take.
        // Repricing therefore cannot interleave with any operation that can move
        // the reservation's dates, occupants, room or money.
        const lockKey = `hotel-${hotelId}-reservation-create`;
        await tx.$queryRaw<Array<{ locked: string }>>`
          SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked
        `;

        // Row lock as well: it keeps a direct write (script, migration, future
        // endpoint that forgets the advisory lock) from slipping in underneath.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Reservation" WHERE id = ${id} AND "hotelId" = ${hotelId} FOR UPDATE
        `;
        if (locked.length === 0) {
          throw new RepriceError("Reservation not found.", 404, "NOT_FOUND");
        }

        await assertStayFinancialInputs(tx, hotelId, id);
        // Everything the price depends on is read *after* the locks are held.
        const reservation = (await tx.reservation.findUnique({
          where: { id_hotelId: { id, hotelId } },
          include: {
            rooms: { include: { room: { select: { id: true, roomTypeId: true } } } },
            priceSnapshots: { orderBy: { version: "desc" }, take: 1 },
            folios: {
              where: { hotelId },
              select: {
                id: true,
                items: { select: { id: true } },
                payments: { select: { id: true, status: true } },
              },
            },
          },
        })) as LockedReservation | null;

        if (!reservation) {
          throw new RepriceError("Reservation not found.", 404, "NOT_FOUND");
        }
        // Re-validate the status under the lock: a concurrent check-in or
        // cancellation must not be able to reprice a stay that already started.
        if (reservation.status !== "PENDING" && reservation.status !== "CONFIRMED") {
          throw new RepriceError(
            "Only a pending or confirmed reservation can be repriced.",
            400,
            "INVALID_STATUS"
          );
        }
        if (reservation.rooms.length !== 1) {
          throw new RepriceError(
            "Repricing is supported for single-room reservations.",
            400,
            "MULTI_ROOM"
          );
        }

        const money = financialActivity(reservation);
        if (money.chargeCount > 0 || money.payments.length > 0) {
          const detail = [
            money.chargeCount > 0 ? `${money.chargeCount} folio charge${money.chargeCount === 1 ? "" : "s"}` : null,
            money.payments.length > 0
              ? `${money.payments.length} payment${money.payments.length === 1 ? "" : "s"}`
              : null,
          ]
            .filter(Boolean)
            .join(" and ");
          throw new RepriceError(
            `This reservation already has ${detail}. A price that money has already been taken against cannot be changed. ` +
              "Adjust the folio instead, or cancel this reservation and rebook it at the new price.",
            409,
            "RESERVATION_HAS_FINANCIAL_ACTIVITY"
          );
        }

        const room = reservation.rooms[0].room;
        const current = currentPriceVersion(reservation.priceSnapshots);
        // Participating pricing writers lock/touch the Hotel row before their
        // configuration changes. Hold a shared row lock while loading and
        // freezing pricing so READ COMMITTED cannot mix their generations.
        const pricingHotels = await tx.$queryRaw<Array<{ currency: string }>>`SELECT currency FROM "Hotel" WHERE id = ${hotelId} FOR SHARE`;
        if (pricingHotels.length !== 1) throw new RepriceError("Hotel not found.", 404, "NOT_FOUND");
        const lockedCurrency = pricingHotels[0].currency;

        const rawDiscount = body.discount ?? reservation.discount ?? 0;
        let discount: number | undefined;
        if (rawDiscount !== null && rawDiscount !== undefined && rawDiscount !== "") {
          try {
            const parsedDiscount = new Decimal(String(rawDiscount).trim());
            if (parsedDiscount.isFinite() && parsedDiscount.gt(0)) {
              discount = parsedDiscount.toNumber();
            }
          } catch {
            discount = undefined;
          }
        }
        const adults = body.adults === undefined ? reservation.adults : Number(body.adults);
        const children = body.children === undefined ? reservation.children : Number(body.children);

        let priced: PriceBreakdown;
        let nightlyRate: number;

        if (current?.pricingModel === "MODULAR_PRICING") {
          if (!Number.isSafeInteger(adults) || adults < 1 || !Number.isSafeInteger(children) || children < 0) {
            throw new RepriceError("Choose valid adult and child counts.", 400, "INVALID_GUESTS");
          }
          const mealPlan = resolveUniversalMealPlan(requestedModularMealPlan, current.mealPlanName);
          if (!mealPlan) {
            throw new RepriceError(
              "Could not determine the meal plan for this modular reservation.",
              409,
              "INVALID_SNAPSHOT_BREAKDOWN"
            );
          }
          await assertModularPricingNumbers(tx, hotelId, room.roomTypeId, mealPlan);
          const roomType = await tx.roomType.findUnique({
            where: { id_hotelId: { id: room.roomTypeId, hotelId } },
            select: {
              id: true,
              name: true,
              baseRate: true,
              extraAdultFee: true,
              maxAdults: true,
              maxChildren: true,
            },
          });
          if (!roomType) throw new RepriceError("Room type not found.", 404, "NOT_FOUND");
          const mealRows = await tx.hotelMealPricing.findMany({ where: { hotelId } });
          try {
            priced = priceModularStay({
              currency: lockedCurrency,
              roomType: {
                ...roomType,
                baseRate: String(roomType.baseRate),
                extraAdultFee: String(roomType.extraAdultFee),
              },
              mealPlan,
              mealRates: mealRows.map((row) => ({
                ...row,
                adultSurcharge: String(row.adultSurcharge),
                childSurcharge: String(row.childSurcharge),
              })),
              checkIn: reservation.checkInDate,
              checkOut: reservation.checkOutDate,
              adults,
              children,
              discount: discount ?? 0,
            });
          } catch (error) {
            throw new RepriceError(
              error instanceof Error ? error.message : "Could not reprice this modular reservation.",
              400
            );
          }
          nightlyRate = priced.nightlyRate;
        } else if (current?.pricingModel === "CUSTOM_RATE_RULES") {
          if (!Number.isSafeInteger(adults) || adults < 1 || !Number.isSafeInteger(children) || children < 0) {
            throw new RepriceError("Choose valid adult and child counts.", 400, "INVALID_GUESTS");
          }
          let occupancyId =
            requestedOccupancyId || snapshotStringField(current.breakdown, "occupancyTypeId");
          let mealId =
            requestedMealPlanId || snapshotStringField(current.breakdown, "mealPlanId");
          if (!occupancyId && current.occupancyName) {
            const matched = await tx.occupancyRateRule.findFirst({
              where: { hotelId, label: current.occupancyName, isActive: true },
              select: { id: true },
            });
            occupancyId = matched?.id ?? "";
          }
          if (!mealId && current.mealPlanName) {
            const matched = await tx.mealPlanRate.findFirst({
              where: { hotelId, name: current.mealPlanName, isActive: true },
              select: { id: true },
            });
            mealId = matched?.id ?? "";
          }
          if (!occupancyId || !mealId) {
            throw new RepriceError(
              "Could not determine the occupancy rule or meal plan for this reservation.",
              409,
              "INVALID_SNAPSHOT_BREAKDOWN"
            );
          }
          try {
            priced = await priceCustomReservation(tx, {
              hotelId,
              currency: lockedCurrency,
              roomTypeId: room.roomTypeId,
              mealId,
              occupancyId,
              adults,
              children,
              checkIn: reservation.checkInDate,
              checkOut: reservation.checkOutDate,
              discount: discount ?? 0,
            });
          } catch (error) {
            if (error instanceof CustomPricingError) {
              throw new RepriceError(error.message, 400);
            }
            throw error;
          }
          nightlyRate = priced.nightlyRate;
        } else {
          const config = await loadPricingConfig(hotelId, lockedCurrency, tx);

          const occupancyTypeId =
            requestedOccupancyId ||
            config.occupancies.find((option) => option.name === current?.occupancyName)?.id ||
            null;
          const mealPlanId =
            requestedMealPlanId ||
            config.mealPlans.find((plan) => plan.name === current?.mealPlanName)?.id ||
            null;

          const discountPercent =
            body.discountPercent === undefined || body.discountPercent === null || body.discountPercent === ""
              ? undefined
              : Number(body.discountPercent);

          const engineResult = priceStay(config, {
            roomTypeId: room.roomTypeId,
            occupancyTypeId,
            mealPlanId,
            checkIn: reservation.checkInDate,
            checkOut: reservation.checkOutDate,
            adults,
            children,
            childAges: Array.isArray(body.childAges)
              ? (body.childAges as unknown[]).map((age) => Number(age)).filter((age) => Number.isFinite(age))
              : undefined,
            extraBeds: Number(body.extraBeds ?? 0),
            discount,
            discountPercent,
          });

          if (!engineResult.ok) {
            throw new RepriceError(engineResult.message, 400, engineResult.code);
          }

          priced = engineResult;
          nightlyRate = roundMoneyDecimal(
            new Decimal(String(priced.totals.room))
              .plus(String(priced.totals.adjustments))
              .div(priced.nights)
          ).toNumber();
        }

        // The previous version is the one read under the lock, so two managers
        // cannot both append version 2 and the unique (reservationId, version)
        // constraint is a second line of defence for direct writers.
        const version = nextPriceVersion(current);
        const previousTotal = current ? new Decimal(String(current.grandTotal)).toNumber() : null;

        await tx.reservationRoom.update({
          where: { id: reservation.rooms[0].id },
          data: { rate: nightlyRate },
        });
        await tx.reservation.update({
          where: { id_hotelId: { id, hotelId } },
          data: { discount: priced.totals.discount || null },
        });

        // Append-only: the previous versions stay exactly as they were written.
        const snapshot = await tx.reservationPriceSnapshot.create({
          data: {
            version,
            hotelId,
            reservationId: id,
            pricingModel: priced.pricingModel,
            currency: priced.currency,
            occupancyName: priced.occupancyName,
            mealPlanName: priced.mealPlanName,
            mealPlanBasis: priced.mealPlanBasis,
            nightlyRate: priced.nightlyRate,
            nights: priced.nights,
            adults: priced.adults,
            children: priced.children,
            extraBeds: priced.extraBeds,
            roomTotal: priced.totals.room,
            mealsTotal: priced.totals.meals,
            extrasTotal: priced.totals.extras,
            adjustmentsTotal: priced.totals.adjustments,
            discountTotal: priced.totals.discount,
            taxTotal: priced.totals.tax,
            grandTotal: priced.totals.grandTotal,
            breakdown: priced as unknown as Prisma.InputJsonValue,
            createdById: tenant.userId,
          },
        });

        await tx.reservationPriceChange.create({
          data: {
            hotelId,
            reservationId: id,
            previousTotal: previousTotal ?? priced.totals.grandTotal,
            newTotal: priced.totals.grandTotal,
            previousVersion: current?.version ?? null,
            newVersion: version,
            reason,
            breakdown: priced as unknown as Prisma.InputJsonValue,
            changedById: tenant.userId,
          },
        });

        // Strict: if the audit row cannot be written in this transaction the
        // whole repricing rolls back instead of committing an unexplained change.
        await recordAudit(
          {
            hotelId,
            userId: tenant.userId,
            action: "RESERVATION_REPRICED",
            entity: "Reservation",
            entityId: id,
            metadata: {
              previousTotal,
              newTotal: priced.totals.grandTotal,
              previousVersion: current?.version ?? null,
              newVersion: version,
              reason,
            },
          },
          tx,
          { strict: true }
        );

        return { snapshot, previousTotal, version, priced };
      },
      {
        // READ COMMITTED on purpose. The critical section is already exclusive:
        // every reservation and financial writer in the hotel takes the same
        // advisory lock before touching anything, the reservation row is locked
        // with SELECT ... FOR UPDATE, and (reservationId, version) is unique.
        // Serializable would take its snapshot at the *first statement* — which
        // is the advisory lock itself, i.e. before it blocks. A payment or
        // reschedule that commits while this request waits would then be
        // invisible to the re-read below, which is exactly the stale-data hole
        // this endpoint has to close. READ COMMITTED makes every statement after
        // the lock observe what was actually committed.
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 10_000,
        timeout: 30_000,
      }
    );

  try {
    // A concurrent check-in, payment or reschedule can abort this transaction
    // with a serialization failure. Nothing was committed, so retrying re-reads
    // the locked state instead of returning a price computed from dead data.
    let result: Awaited<ReturnType<typeof runRepricing>> | null = null;
    for (let attempt = 1; attempt <= 3 && result === null; attempt += 1) {
      try {
        result = await runRepricing();
      } catch (error) {
        if (attempt === 3 || !isSerializationFailure(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * 40));
      }
    }
    if (result === null) {
      throw new RepriceError(
        "The reservation changed while it was being repriced. Please try again.",
        409,
        "WRITE_CONFLICT"
      );
    }

    return NextResponse.json({
      ok: true,
      reservationId: id,
      previousTotal: result.previousTotal,
      total: Number(result.snapshot.grandTotal),
      version: result.version,
      currency: result.snapshot.currency,
      breakdown: result.priced,
    });
  } catch (error) {
    if (error instanceof InvalidStayFinancialInputError) return NextResponse.json({ error: "Reservation financial data is inconsistent. Review it before repricing.", code: "INVALID_STAY_FINANCIAL_INPUT" }, { status: 409, headers: { "Cache-Control": "no-store" } });
    // Repricing re-reads the configuration inside the locked transaction. If that
    // read fails, nothing was written and the caller gets a 503 rather than a
    // price computed from incomplete rules.
    const unavailable = pricingUnavailableResponse(error, "POST /api/reservations/[id]/reprice");
    if (unavailable) return unavailable;
    if (error instanceof RepriceError) {
      return NextResponse.json(
        { error: error.message, ...(error.code ? { code: error.code } : {}) },
        { status: error.status }
      );
    }
    if (error instanceof AuditPersistenceError) {
      console.error("Repricing rolled back: the audit record could not be written.", error);
      return NextResponse.json(
        {
          error:
            "Repricing was not saved because it could not be recorded in the audit trail. Nothing was changed.",
          code: "AUDIT_UNAVAILABLE",
        },
        { status: 500 }
      );
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2002" || isSerializationFailure(error))
    ) {
      return NextResponse.json(
        { error: "Another change to this reservation was saved at the same time. Please try again." },
        { status: 409 }
      );
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return NextResponse.json({ error: "Reservation not found." }, { status: 404 });
    }
    console.error("Repricing failed:", error);
    return NextResponse.json({ error: "Could not reprice the reservation." }, { status: 500 });
  }
}
