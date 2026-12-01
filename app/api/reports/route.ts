import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { assertReportNumbers, InvalidReportNumericError } from "@/lib/report-numeric-integrity";
import { prisma } from "@/lib/prisma";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";
import { stayNights } from "@/lib/billing";
import { getStockStatus } from "@/lib/inventory";
import {
  getReportRange,
  reportDateKey,
  ReportRangeError,
} from "@/lib/reporting";

const ReportDecimal = Decimal.clone({ precision: 50 });

const RESERVATION_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "CHECKED_IN",
  "CHECKED_OUT",
  "CANCELLED",
  "NO_SHOW",
] as const;

function restaurantItemName(description: string) {
  const separator = " — ";
  const separatorIndex = description.indexOf(separator);
  return separatorIndex >= 0 ? description.slice(separatorIndex + separator.length) : description;
}

export async function GET(req: Request) {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.FINANCIAL_REPORTS);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "REPORTS", "read");
  if (blocked) return blocked;

  const { searchParams } = new URL(req.url);
  let range: ReturnType<typeof getReportRange>;
  try {
    range = getReportRange(searchParams.get("start"), searchParams.get("end"));
  } catch (error) {
    if (error instanceof ReportRangeError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: "The report date range is invalid." }, { status: 400 });
  }

  const period = { gte: range.start, lt: range.endExclusive };

  // All sections of one report must describe the same database snapshot.
  // Separate concurrent reads can otherwise include a payment in one section
  // while the reservation/folio balance still reflects the preceding state.
  const reportData = await prisma.$transaction(async tx => {
    await assertReportNumbers(tx, tenant.hotelId, range.start, range.endExclusive);
    return Promise.all([
      tx.folioItem.groupBy({
        by: ["type"],
        where: { createdAt: period, folio: { hotelId: tenant.hotelId } },
        _sum: { total: true },
      }),
      tx.payment.findMany({
        where: { hotelId: tenant.hotelId, createdAt: period, status: "COMPLETED" },
        select: {
          amount: true,
          paymentMethodId: true,
        },
      }),
      tx.expense.findMany({
        where: { hotelId: tenant.hotelId, createdAt: period, status: "APPROVED" },
        select: { category: true, amount: true },
      }),
      tx.reservation.findMany({
        // Hotel stays use a half-open interval: check-in is included and
        // check-out is the first instant after the final occupied night.
        where: {
          hotelId: tenant.hotelId,
          guest: { hotelId: tenant.hotelId },
          checkInDate: { lt: range.endExclusive },
          checkOutDate: { gt: range.start },
        },
        orderBy: [{ checkInDate: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          code: true,
          checkInDate: true,
          checkOutDate: true,
          status: true,
          source: true,
          adults: true,
          children: true,
          discount: true,
          createdAt: true,
          guest: {
            select: { id: true, fullName: true, phone: true, email: true },
          },
          rooms: {
            where: { hotelId: tenant.hotelId, room: { hotelId: tenant.hotelId, roomType: { hotelId: tenant.hotelId } } },
            select: {
              rate: true,
              room: {
                select: {
                  number: true,
                  roomType: { select: { name: true } },
                },
              },
            },
          },
          folios: {
            where: { hotelId: tenant.hotelId },
            select: {
              id: true,
              isClosed: true,
              items: { select: { type: true, total: true } },
              payments: {
                where: { hotelId: tenant.hotelId, status: "COMPLETED" },
                select: { amount: true },
              },
            },
          },
        },
      }),
      tx.folioItem.findMany({
        where: {
          folio: { hotelId: tenant.hotelId, guest: { hotelId: tenant.hotelId } },
          type: "RESTAURANT",
          createdAt: period,
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          description: true,
          quantity: true,
          unitPrice: true,
          total: true,
          createdAt: true,
          folio: {
            select: {
              isClosed: true,
              reservationId: true,
              guest: { select: { fullName: true } },
              reservation: {
                select: {
                  code: true,
                  rooms: { where: { hotelId: tenant.hotelId, room: { hotelId: tenant.hotelId } }, select: { room: { select: { number: true } } } },
                },
              },
            },
          },
        },
      }),
      tx.inventoryItem.findMany({
        where: {
          hotelId: tenant.hotelId,
          OR: [
            { isActive: true },
            { stockMovements: { some: { hotelId: tenant.hotelId, createdAt: period } } },
          ],
        },
        orderBy: { name: "asc" },
        select: {
          id: true,
          sku: true,
          name: true,
          category: true,
          unit: true,
          currentStock: true,
          reorderLevel: true,
          costPerUnit: true,
          isActive: true,
          stockMovements: {
            where: {
              hotelId: tenant.hotelId,
              createdAt: period,
              type: { in: ["MEAL_SALE", "WASTAGE", "ADJUSTMENT"] },
            },
            select: { type: true, quantity: true },
          },
        },
      }),
      tx.paymentMethod.findMany({ where: { hotelId: tenant.hotelId }, select: { id: true, name: true } }),
    ]);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 }).catch(error => {
    if (error instanceof InvalidReportNumericError) return null;
    throw error;
  });
  if (!reportData) return NextResponse.json({ error: "Report inputs are inconsistent. Review the records before running this report." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const [folioItems, payments, expenses, reservations, restaurantItems, inventoryItems, paymentMethods] = reportData;
  try {
    // Excel stores only 15 significant decimal digits. Reject values which the
    // JSON/Excel number boundary cannot faithfully represent rather than export
    // a plausible but different amount. This is a compatibility boundary, not a
    // change to the underlying ledger or an arbitrary-precision export format.
    const reportNumber = (value: Decimal.Value) => {
      const exact = new ReportDecimal(value);
      const numeric = exact.toNumber();
      if (!exact.isFinite() || !Number.isFinite(numeric) || exact.abs().gte("1000000000000000") || exact.sd() > 15 || !new ReportDecimal(String(numeric)).equals(exact)) throw new InvalidReportNumericError("Report value cannot be represented faithfully.");
      return numeric;
    };
    const cents = (value: Decimal) => value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    // Accumulate persisted decimal amounts before converting the final API
    // values to numbers. Binary floating-point summation can lose cents when
    // large positive and negative entries offset one another.
    const sumMoney = (values: readonly (string | number)[]) => values.reduce<Decimal>((sum, value) => { reportNumber(String(value)); return sum.plus(String(value)); }, new ReportDecimal(0));
    const billedExact = folioItems.map(item => ({ type: item.type, total: new ReportDecimal(String(item._sum.total ?? 0)) }));
    const billed = billedExact.map(item => ({ type: item.type, total: reportNumber(item.total) }));
    const billedTotal = reportNumber(billedExact.reduce((sum, item) => sum.plus(item.total), new ReportDecimal(0)));

    const methodsById = new Map(paymentMethods.map(method => [method.id, method.name]));
    const collectedByMethod = new Map<string, Decimal>();
    for (const payment of payments) {
      reportNumber(String(payment.amount));
      const method = methodsById.get(payment.paymentMethodId) ?? "Unavailable payment method";
      collectedByMethod.set(method, (collectedByMethod.get(method) ?? new ReportDecimal(0)).plus(String(payment.amount)));
    }
    const collected = [...collectedByMethod.entries()]
      .map(([method, total]) => ({ method, total: reportNumber(total) }))
      .sort((a, b) => b.total - a.total);
    const collectedExact = sumMoney(payments.map(payment => String(payment.amount)));
    const collectedTotal = reportNumber(collectedExact);

    const expensesByCategory = new Map<string, Decimal>();
    for (const expense of expenses) {
      reportNumber(String(expense.amount));
      expensesByCategory.set(expense.category, (expensesByCategory.get(expense.category) ?? new ReportDecimal(0)).plus(String(expense.amount)));
    }
    const expensesBreakdown = [...expensesByCategory.entries()]
      .map(([category, total]) => ({ category, total: reportNumber(total) }))
      .sort((a, b) => b.total - a.total);
    const expensesExact = sumMoney(expenses.map(expense => String(expense.amount)));
    const expensesTotal = reportNumber(expensesExact);

    // An invalid or incomplete historical stay must not be reported as zero
    // booked accommodation. Compute against the same captured snapshot and
    // withhold the whole report if its selected booking inputs are unusable.
    const accommodationByStay = new Map<string, Decimal>();
    try {
      for (const reservation of reservations) {
        const nights = stayNights(reservation.checkInDate, reservation.checkOutDate);
        if (!reservation.rooms.length) throw new Error("Missing rooms");
        let charges = new ReportDecimal(0);
        for (const room of reservation.rooms) {
          const rate = new ReportDecimal(String(room.rate));
          reportNumber(rate);
          if (!rate.isFinite() || rate.lt(0)) throw new Error("Invalid rate");
          charges = charges.plus(rate.mul(nights));
        }
        const discount = new ReportDecimal(String(reservation.discount ?? 0));
        reportNumber(discount);
        if (!discount.isFinite() || discount.lt(0) || discount.gt(charges)) throw new Error("Invalid discount");
        accommodationByStay.set(reservation.id, charges.minus(discount));
      }
    } catch {
      return NextResponse.json({ error: "Report inputs are inconsistent. Review the records before running this report." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }

    // Booking history is selected by stay overlap, but each row shows the
    // complete financial history of that booking, not just charges posted in
    // the selected date range.
    const bookingHistory = reservations.map((reservation) => {
      const chargeTotals = new Map<string, Decimal>();
      let amountPaid = new ReportDecimal(0);

      for (const folio of reservation.folios) {
        for (const item of folio.items) {
          reportNumber(String(item.total));
          chargeTotals.set(
            item.type,
            (chargeTotals.get(item.type) ?? new ReportDecimal(0)).plus(String(item.total))
          );
        }
        amountPaid = amountPaid.plus(sumMoney(folio.payments.map(payment => String(payment.amount))));
      }

      const amountFor = (type: string) => chargeTotals.get(type) ?? new ReportDecimal(0);
      const accommodationSpent = amountFor("ROOM_CHARGE").plus(amountFor("DISCOUNT"));
      const restaurantSpent = amountFor("RESTAURANT");
      const otherSpent = amountFor("LAUNDRY").plus(amountFor("OTHER_SERVICE")).plus(amountFor("TAX"));
      const totalBilled = [...chargeTotals.values()].reduce((sum, total) => sum.plus(total), new ReportDecimal(0));

      const rawAccommodation = accommodationByStay.get(reservation.id)!;

      const balances = reservation.folios.map((folio) =>
        sumMoney(folio.items.map(item => String(item.total))).minus(sumMoney(folio.payments.map(payment => String(payment.amount))))
      );
      const balanceDue = balances.reduce((sum, balance) => sum.plus(ReportDecimal.max(0, balance)), new ReportDecimal(0));
      const creditBalance = balances.reduce((sum, balance) => sum.plus(ReportDecimal.max(0, balance.negated())), new ReportDecimal(0));

      const isCancelled = reservation.status === "CANCELLED";
      const bookedAccommodation = isCancelled ? new ReportDecimal(0) : rawAccommodation;
      const cancelledAccommodation = isCancelled ? rawAccommodation : new ReportDecimal(0);

      return {
        id: reservation.id,
        code: reservation.code,
        guest: reservation.guest,
        checkInDate: reservation.checkInDate.toISOString(),
        checkOutDate: reservation.checkOutDate.toISOString(),
        createdAt: reservation.createdAt.toISOString(),
        status: reservation.status,
        source: reservation.source,
        adults: reservation.adults,
        children: reservation.children,
        rooms: reservation.rooms.map((room) => {
          return {
            number: room.room.number,
            roomType: room.room.roomType.name,
            nightlyRate: reportNumber(String(room.rate)),
          };
        }),
        bookedAccommodation: reportNumber(bookedAccommodation),
        cancelledAccommodation: reportNumber(cancelledAccommodation),
        accommodationSpent: reportNumber(accommodationSpent),
        restaurantSpent: reportNumber(restaurantSpent),
        otherSpent: reportNumber(otherSpent),
        totalBilled: reportNumber(totalBilled),
        amountPaid: reportNumber(amountPaid),
        // Retain the legacy net figure, but never use it to calculate gross debt or credit.
        balance: reportNumber(balanceDue.minus(creditBalance)),
        balanceDue: reportNumber(balanceDue),
        creditBalance: reportNumber(creditBalance),
        folioCount: reservation.folios.length,
        foliosClosed:
          reservation.folios.length > 0 &&
          reservation.folios.every((folio) => folio.isClosed),
      };
    });

    const bookingStatusCounts = Object.fromEntries(
      RESERVATION_STATUSES.map((status) => [
        status,
        bookingHistory.filter((booking) => booking.status === status).length,
      ])
    );
    const bookingSummary = {
      totalBookings: bookingHistory.length,
      statusCounts: bookingStatusCounts,
      bookedAccommodation: reportNumber(sumMoney(bookingHistory.map(booking => booking.bookedAccommodation))),
      cancelledAccommodation: reportNumber(sumMoney(bookingHistory.map(booking => booking.cancelledAccommodation))),
      totalBilled: reportNumber(sumMoney(bookingHistory.map(booking => booking.totalBilled))),
      amountPaid: reportNumber(sumMoney(bookingHistory.map(booking => booking.amountPaid))),
      balanceDue: reportNumber(bookingHistory.reduce((sum, booking) => sum.plus(String(booking.balanceDue)), new ReportDecimal(0))),
      creditBalance: reportNumber(bookingHistory.reduce((sum, booking) => sum.plus(String(booking.creditBalance)), new ReportDecimal(0))),
    };

    // A restaurant folio item is created only after a POS transaction succeeds.
    // This is the reliable sales record used by the current application for both
    // pay-now and charge-to-room sales.
    const restaurantSales = restaurantItems.map((item) => ({
      id: item.id,
      itemName: restaurantItemName(item.description),
      description: item.description,
      quantity: item.quantity,
      unitPrice: reportNumber(String(item.unitPrice)),
      total: reportNumber(String(item.total)),
      createdAt: item.createdAt.toISOString(),
      channel: item.folio.reservationId ? "ROOM_CHARGE" : "PAY_NOW",
      guestName: item.folio.guest.fullName,
      reservationCode: item.folio.reservation?.code ?? null,
      roomNumbers:
        item.folio.reservation?.rooms.map((room) => room.room.number) ?? [],
      folioClosed: item.folio.isClosed,
    }));

    const restaurantByDay = new Map<string, Decimal>();
    const restaurantByItem = new Map<
      string,
      { itemName: string; quantity: number; revenue: Decimal }
    >();
    let payNowRevenue = new ReportDecimal(0);
    let roomChargeRevenue = new ReportDecimal(0);

    for (const sale of restaurantSales) {
      const day = reportDateKey(new Date(sale.createdAt));
      restaurantByDay.set(day, (restaurantByDay.get(day) ?? new ReportDecimal(0)).plus(String(sale.total)));

      const current = restaurantByItem.get(sale.itemName) ?? {
        itemName: sale.itemName,
        quantity: 0,
        revenue: new ReportDecimal(0),
      };
      current.quantity += sale.quantity;
      current.revenue = current.revenue.plus(String(sale.total));
      restaurantByItem.set(sale.itemName, current);

      if (sale.channel === "PAY_NOW") payNowRevenue = payNowRevenue.plus(String(sale.total));
      else roomChargeRevenue = roomChargeRevenue.plus(String(sale.total));
    }

    const restaurantRevenue = reportNumber(sumMoney(restaurantItems.map(item => String(item.total))));
    const restaurant = {
      summary: {
        revenue: restaurantRevenue,
        itemsSold: restaurantSales.reduce((sum, sale) => sum + sale.quantity, 0),
        saleLines: restaurantSales.length,
        payNowRevenue: reportNumber(payNowRevenue),
        roomChargeRevenue: reportNumber(roomChargeRevenue),
      },
      revenueByDay: [...restaurantByDay.entries()]
        .map(([date, revenue]) => ({ date, revenue: reportNumber(revenue) }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      topItems: [...restaurantByItem.values()]
        .map((item) => ({ ...item, revenue: reportNumber(item.revenue) }))
        .sort((a, b) => b.revenue - a.revenue),
      sales: restaurantSales,
    };

    const stock = inventoryItems.map((item) => {
      let usedInSales = new ReportDecimal(0), wastage = new ReportDecimal(0), adjustmentAdded = new ReportDecimal(0), adjustmentRemoved = new ReportDecimal(0);
      for (const movement of item.stockMovements) {
        const quantity = new ReportDecimal(String(movement.quantity));
        // Validate individual inputs as well as totals before they are used.
        reportNumber(quantity);
        if (movement.type === "MEAL_SALE" && quantity.lt(0)) usedInSales = usedInSales.plus(quantity.abs());
        else if (movement.type === "WASTAGE" && quantity.lt(0)) wastage = wastage.plus(quantity.abs());
        else if (movement.type === "ADJUSTMENT" && quantity.gte(0)) adjustmentAdded = adjustmentAdded.plus(quantity);
        else if (movement.type === "ADJUSTMENT") adjustmentRemoved = adjustmentRemoved.plus(quantity.abs());
      }
      const current = new ReportDecimal(String(item.currentStock)), reorder = new ReportDecimal(String(item.reorderLevel)), cost = new ReportDecimal(String(item.costPerUnit));
      const currentStock = reportNumber(current), reorderLevel = reportNumber(reorder), costPerUnit = reportNumber(cost);
      return {
        id: item.id, sku: item.sku, name: item.name, category: item.category, unit: item.unit, isActive: item.isActive,
        currentStock, reorderLevel, status: getStockStatus(currentStock, reorderLevel),
        usedInSales: reportNumber(cents(usedInSales)), wastage: reportNumber(cents(wastage)),
        adjustmentAdded: reportNumber(cents(adjustmentAdded)), adjustmentRemoved: reportNumber(cents(adjustmentRemoved)), costPerUnit,
        currentValue: reportNumber(cents(current.mul(cost))), usageCost: reportNumber(cents(usedInSales.mul(cost))), wastageCost: reportNumber(cents(wastage.mul(cost))),
      };
    });
    const inventory = {
      summary: {
        activeItems: stock.filter(item => item.isActive).length,
        lowStockItems: stock.filter(item => item.isActive && item.status !== "IN_STOCK").length,
        outOfStockItems: stock.filter(item => item.isActive && item.status === "OUT_OF_STOCK").length,
        currentStockValue: reportNumber(sumMoney(stock.filter(item => item.isActive).map(item => item.currentValue))),
        usageCost: reportNumber(sumMoney(stock.map(item => item.usageCost))),
        wastageCost: reportNumber(sumMoney(stock.map(item => item.wastageCost))),
      },
      items: stock,
    };

    return NextResponse.json({
      range: {
        start: range.start.toISOString(),
        end: range.endInclusive.toISOString(),
        startDate: range.startDate,
        endDate: range.endDate,
        timeZone: range.timeZone,
        bookingBasis: "STAY_OVERLAP",
      },
      billed,
      billedTotal,
      collected,
      collectedTotal,
      expensesBreakdown,
      expensesTotal,
      netCashFlow: reportNumber(collectedExact.minus(expensesExact)),
      bookingSummary,
      bookingHistory,
      restaurant,
      inventory,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof InvalidReportNumericError) return NextResponse.json({ error: "Report values exceed the precision supported by this report and export. Review the records before continuing." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    throw error;
  }
}
