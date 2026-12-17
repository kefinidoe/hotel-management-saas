export function startOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay(); // 0 = Sun ... 6 = Sat
  const diff = (day === 0 ? -6 : 1) - day; // shift back to Monday
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Local calendar date ("YYYY-MM-DD") without converting to UTC. */
export function localIsoDay(date: Date = new Date()): string {
  const y = String(date.getFullYear()).padStart(4, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Calendar date ("YYYY-MM-DD") in the given IANA timezone. */
export function calendarDayInTimeZone(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  if (!year || !month || !day) {
    throw new Error(`Unable to resolve calendar date for timezone "${timeZone}".`);
  }
  return `${year}-${month}-${day}`;
}

/** Converts a "YYYY-MM-DD" calendar day to a UTC-midnight Date (matches DB storage). */
export function calendarDayToUtcDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

/** Adds whole calendar days to a "YYYY-MM-DD" string without local timezone or DST drift. */
export function addCalendarDays(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Shifts a UTC-anchored Date by whole calendar days without local DST drift. */
export function addUtcDays(date: Date, days: number): Date {
  return new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() + days,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds()
    )
  );
}

/** Returns the Monday ("YYYY-MM-DD") of the week containing the given calendar day. */
export function startOfWeekCalendarDay(day: string): string {
  const utc = calendarDayToUtcDate(day);
  const weekday = utc.getUTCDay(); // 0 = Sun ... 6 = Sat
  const diff = (weekday === 0 ? -6 : 1) - weekday;
  return addCalendarDays(day, diff);
}

/** True if [aStart, aEnd) overlaps [bStart, bEnd) — used to prevent double-booking. */
export function rangesOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * The hotel's timezone. Every date shown to staff is a *business* date in
 * Nakuru, not whatever zone the process or the device happens to be in.
 *
 * Why this is pinned rather than left to the runtime: a restaurant charge or an
 * expense posted at 01:00 EAT is stored as 22:00 UTC the previous day, so a
 * bare `toLocaleDateString()` on a UTC machine (a server, or a device set to
 * UTC) files it under the wrong day. That is exactly the slip a night-shift
 * entry would produce.
 */
export const HOTEL_TIMEZONE = "Africa/Nairobi";

/**
 * Formats a date/time for display, pinned to the hotel's timezone.
 *
 * `locale` is deliberately left undefined by default so the rendered format is
 * whatever the browser already produced -- this fixes the *day*, not the look.
 * Pass a locale to get a stable format (used by the tests).
 */
export function formatDisplayDate(value: Date | string, locale?: string): string {
  return new Date(value).toLocaleDateString(locale, { timeZone: HOTEL_TIMEZONE });
}
