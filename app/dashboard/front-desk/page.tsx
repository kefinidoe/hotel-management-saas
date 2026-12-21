import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import { prisma } from "@/lib/prisma";
import FrontDeskClient from "@/components/frontdesk/FrontDeskClient";
import { requirePageRole } from "@/lib/page-auth";
import { ROLE_GROUPS } from "@/lib/permissions";
import { isBookableToday } from "@/lib/room-status";
import { financialChargeSelect, financialPaymentSelect, folioFinancialFingerprint } from "@/lib/folio-financial-snapshot";
import { assertFrontDeskInputs } from "@/lib/frontdesk-financial-integrity";
import { hotelBusinessDay } from "@/lib/business-day";
import { assertRoomTypeNumbers } from "@/lib/pricing/numeric-integrity";
import { isModularOrDynamicModel, resolveSnapshotExtensionRates } from "@/lib/pricing/extension";
import { financialRevisionsEnabled } from "@/lib/financial-revision";
import {
  stayNights,
} from "@/lib/billing";

export const dynamic = "force-dynamic";

function frontDeskInclude(hotelId: string) {
  return {
    guest: true,
    priceSnapshots: { where: { hotelId }, orderBy: { version: "desc" }, take: 1 },
    // Constrain related rooms as a second layer after the raw link check.
    rooms: {
      where: { room: { is: { hotelId } } },
      include: { room: true },
    },
    folios: {
      where: { hotelId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: {
        items: { select: financialChargeSelect },
        payments: {
          where: { hotelId },
          select: financialPaymentSelect,
        },
      },
    },
  } satisfies Prisma.ReservationInclude;
}

type FrontDeskReservation = Prisma.ReservationGetPayload<{
  include: ReturnType<typeof frontDeskInclude>;
}>;

const BoardDecimal = Decimal.clone({ precision: 50 });
function boardNumber(value: Decimal.Value) {
  const exact = new BoardDecimal(value);
  const number = exact.toNumber();
  if (!exact.isFinite() || !Number.isFinite(number) || exact.abs().gte("1000000000000000") || exact.sd() > 15 || !new BoardDecimal(String(number)).equals(exact)) throw new Error("Front desk value exceeds display precision.");
  return number;
}
function boardTotals(items: readonly { total: unknown }[], payments: readonly { status: string; amount: unknown }[]) {
  const required = items.reduce((sum, item) => { boardNumber(String(item.total)); return sum.plus(String(item.total)); }, new BoardDecimal(0));
  const paid = payments.filter(p => p.status === "COMPLETED").reduce((sum, payment) => { boardNumber(String(payment.amount)); return sum.plus(String(payment.amount)); }, new BoardDecimal(0));
  return { required: boardNumber(required), paid: boardNumber(paid), balance: boardNumber(required.minus(paid)) };
}

function serializeReservation(reservation: FrontDeskReservation) {
  const openFolio = reservation.folios.find((folio) => !folio.isClosed);
  const snapshot = reservation.priceSnapshots?.[0];
  // A posted folio or frozen price is authoritative for this display and does
  // not require reconstructing a whole-night legacy accommodation estimate.
  const nights = !openFolio && !snapshot
    ? stayNights(reservation.checkInDate, reservation.checkOutDate)
    : null;
  const rates = reservation.rooms.map(room => new BoardDecimal(String(room.rate)));
  for (const rate of rates) if (boardNumber(rate) < 0) throw new Error("Invalid room rate.");
  const nightly = rates.reduce((sum, rate) => sum.plus(rate), new BoardDecimal(0));
  const totals = openFolio
    ? boardTotals(openFolio.items, openFolio.payments)
    : (() => {
        const discount = new BoardDecimal(String(reservation.discount ?? 0));
        if (discount.lt(0) || rates.length === 0) throw new Error("Invalid accommodation amount.");
        const charge = nights === null ? null : nightly.times(nights);
        if (charge !== null && discount.gt(charge)) throw new Error("Invalid accommodation amount.");
        const required = snapshot ? boardNumber(String(snapshot.grandTotal)) : boardNumber(charge!.minus(discount));
        return { required, paid: 0, balance: required };
      })();

  const rawLines = snapshot?.breakdown && typeof snapshot.breakdown === "object" && !Array.isArray(snapshot.breakdown)
    ? snapshot.breakdown.lines : null;
  if (!openFolio && Array.isArray(rawLines) && rawLines.some(line => !line || typeof line !== "object" || Array.isArray(line) || typeof line.label !== "string" || typeof line.amount !== "number" || !Number.isFinite(line.amount))) throw new Error("Invalid frozen pricing lines.");
  const pricingLines = openFolio
    ? openFolio.items.map((item) => ({ label: item.description, amount: boardNumber(String(item.total)) }))
    : Array.isArray(rawLines)
      ? [
          ...rawLines.flatMap((line) => {
            if (!line || typeof line !== "object" || Array.isArray(line) || typeof line.label !== "string" || typeof line.amount !== "number" || !Number.isFinite(line.amount)) return [];
            return [{ label: line.label, amount: boardNumber(line.amount) }];
          }),
          // Older custom/modular snapshots stored discountTotal but omitted its line.
          ...(new BoardDecimal(String(snapshot?.discountTotal ?? 0)).gt(0) && !rawLines.some((line) =>
            line && typeof line === "object" && !Array.isArray(line) && line.kind === "DISCOUNT"
          ) ? [{ label: "Discount", amount: -boardNumber(String(snapshot!.discountTotal)) }] : []),
        ]
      : !snapshot
        ? [
            ...reservation.rooms.map((room) => ({
              label: `Room ${room.room.number} — ${nights} night(s)`,
              amount: boardNumber(new BoardDecimal(String(room.rate)).times(nights!)),
            })),
            ...(Number(reservation.discount ?? 0) > 0 ? [{ label: "Discount", amount: -boardNumber(String(reservation.discount)) }] : []),
          ]
        : [];

  return {
    id: reservation.id,
    code: reservation.code,
    status: reservation.status ?? null,
    guestName: reservation.guest.fullName,
    guestPhone: reservation.guest.phone ?? null,
    guestEmail: reservation.guest.email ?? null,
    guestIdNumber: reservation.guest.idNumber ?? null,
    guestNationality: reservation.guest.nationality ?? null,
    guestVehicleRegistration: reservation.guest.vehicleRegistration ?? null,
    adults: typeof reservation.adults === "number" ? reservation.adults : null,
    children: typeof reservation.children === "number" ? reservation.children : null,
    reservationNotes: reservation.notes ?? reservation.guest.notes ?? null,
    checkInDate: reservation.checkInDate.toISOString(),
    checkOutDate: reservation.checkOutDate.toISOString(),
    roomId: reservation.rooms[0]?.room.id ?? "",
    roomNumbers: reservation.rooms.map((room) => room.room.number).join(", "),
    openFolioId: openFolio?.id ?? null,
    folioSummaries: reservation.folios.map((folio) => ({
      id: folio.id,
      isClosed: folio.isClosed,
      financialFingerprint: folioFinancialFingerprint(folio),
      ...boardTotals(folio.items, folio.payments),
    })),
    hasFolio: reservation.folios.length > 0,
    pricingLines,
    requiredAmount: totals.required,
    paidAmount: totals.paid,
    balance: totals.balance,
    nightlyRateTotal: boardNumber(nightly),
    ...(snapshot && isModularOrDynamicModel(snapshot.pricingModel)
      ? {
          extensionPricing: (() => {
            const resolved = resolveSnapshotExtensionRates(snapshot, reservation.rooms.length);
            if (!resolved.ok) return { error: resolved.message };
            return {
              roomNightlyRate: boardNumber(resolved.roomNightlyRate),
              mealNightlyRate: boardNumber(resolved.mealNightlyRate),
              mealLabel: resolved.mealLabel,
              totalNightlyRate: boardNumber(resolved.totalNightlyRate),
            };
          })(),
        }
      : {}),
  };
}

export default async function FrontDeskPage() {
  const session = await requirePageRole(ROLE_GROUPS.FRONT_DESK, "RESERVATIONS");
  const { date: businessDate, calendarStart: todayStart, calendarEnd: todayEnd } = hotelBusinessDay(session.hotel.timezone);

  try {
  const [reservations, rooms, roomTypes] = await prisma.$transaction(async (tx) => {
    await assertFrontDeskInputs(tx, session.hotelId, todayStart, todayEnd);
    await assertRoomTypeNumbers(tx, session.hotelId);
    return Promise.all([
    tx.reservation.findMany({
      relationLoadStrategy: "join",
      where: {
        hotelId: session.hotelId,
        OR: [
          {
            checkInDate: { gte: todayStart, lt: todayEnd },
            status: { in: ["CONFIRMED", "PENDING"] },
          },
          { status: "CHECKED_IN" },
        ],
      },
      include: frontDeskInclude(session.hotelId),
      orderBy: { checkInDate: "asc" },
    }),
    tx.room.findMany({
      relationLoadStrategy: "join",
      // Retired rooms keep their history but are not part of the rooms a guest
      // can be given, so they never appear on the board.
      where: { hotelId: session.hotelId, isActive: true },
      include: { roomType: true },
      orderBy: { number: "asc" },
    }),
    tx.roomType.findMany({
      where: { hotelId: session.hotelId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, baseRate: true, mealPlan: true, maxAdults: true, maxChildren: true, extraAdultFee: true },
    }),
    ]);
  // A remote database can take longer than Prisma's five-second default for
  // these integrity checks and board queries; keep them in one snapshot.
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 60_000 });

  const arrivals = reservations.filter(
    (reservation) =>
      (reservation.status === "CONFIRMED" || reservation.status === "PENDING") &&
      reservation.checkInDate >= todayStart &&
      reservation.checkInDate < todayEnd
  );
  const inHouse = reservations.filter(
    (reservation) => reservation.status === "CHECKED_IN"
  );
  const departures = inHouse
    .filter(
      (reservation) =>
        reservation.checkOutDate >= todayStart &&
        reservation.checkOutDate < todayEnd
    )
    .sort(
      (left, right) =>
        left.checkOutDate.getTime() - right.checkOutDate.getTime()
    );

  return (
    <DurableMutationProvider key={`${session.hotelId}:${session.userId}`} hotelId={session.hotelId} actorId={session.userId}>
    <FrontDeskClient
      activeTenantId={session.hotelId}
      activeUserId={session.userId}
      currentUserRole={session.role}
      currency={session.hotel.currency}
      hotelName={session.hotel.name}
      hotelTimezone={session.hotel.timezone}
      businessDate={businessDate}
      financialRevisionsEnabled={financialRevisionsEnabled()}
      arrivals={arrivals.map(serializeReservation)}
      departures={departures.map(serializeReservation)}
      inHouse={inHouse.map(serializeReservation)}
      availableRoomsCount={rooms.filter((room) => isBookableToday(room.status)).length}
      roomTypes={roomTypes.map((type) => ({ ...type, baseRate: Number(type.baseRate), extraAdultFee: Number(type.extraAdultFee) }))}
      rooms={rooms.map((room) => ({
        id: room.id,
        number: room.number,
        roomTypeId: room.roomTypeId,
        floor: room.floor,
        status: room.status,
        roomTypeName: room.roomType.name,
        baseRate: Number(room.roomType.baseRate),
      }))}
    />
    </DurableMutationProvider>
  );
  } catch (error) {
    console.error("Front desk snapshot unavailable:", error);
    if ((error as { code?: unknown } | null)?.code === "P2028") return <div role="alert">Front desk is temporarily unavailable because the database read took too long. Refresh to try again; if this continues, check the database connection.</div>;
    return <div role="alert">Front desk financial information is unavailable. Review the reservation, folio and pricing records before continuing.</div>;
  }
}
