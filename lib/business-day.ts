import { Temporal } from "@js-temporal/polyfill";

/** Hotel calendar date and real instant boundaries are different concepts.
 * Reservation dates are stored as UTC-midnight calendar dates, while event
 * timestamps need the hotel's actual midnight-to-midnight interval. */
export function hotelBusinessDay(timeZone: string, now: Date = new Date()) {
  if (!timeZone || !Number.isFinite(now.getTime())) throw new Error("A valid hotel time zone and clock are required.");
  const date = Temporal.Instant.fromEpochMilliseconds(now.getTime()).toZonedDateTimeISO(timeZone).toPlainDate();
  const next = date.add({ days: 1 });
  return {
    date: date.toString(),
    calendarStart: new Date(`${date.toString()}T00:00:00.000Z`),
    calendarEnd: new Date(`${next.toString()}T00:00:00.000Z`),
    instantStart: new Date(date.toZonedDateTime(timeZone).epochMilliseconds),
    instantEnd: new Date(next.toZonedDateTime(timeZone).epochMilliseconds),
  };
}
