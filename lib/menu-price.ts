import Decimal from "decimal.js";

/** Validate the Decimal(10,2) menu price without coercing null, booleans or arrays. */
export function parseMenuPrice(raw: unknown): number | null {
  if (typeof raw !== "number" && typeof raw !== "string") return null;
  if (typeof raw === "string" && (raw.trim().length === 0 || raw.length > 100)) return null;
  try {
    const value = new Decimal(typeof raw === "string" ? raw.trim() : raw);
    if (!value.isFinite() || value.isNegative() || value.decimalPlaces() > 2 || value.greaterThan("99999999.99")) return null;
    return value.toNumber();
  } catch {
    return null;
  }
}
