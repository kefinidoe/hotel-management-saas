/**
 * Formats platform subscription decimal amounts without IEEE-754 float precision loss,
 * resolving billing currency with hotel-currency and KES fallbacks.
 */
export function formatPlatformPrice(
  amount: string | number | null | undefined,
  currency?: string | null,
  fallbackCurrency?: string | null
): string {
  const code = (currency || fallbackCurrency || "KES").trim().toUpperCase() || "KES";
  if (amount === null || amount === undefined || amount === "") {
    return `${code} 0`;
  }

  const raw = String(amount).trim();
  const match = raw.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!match) {
    return `${code} ${raw}`;
  }

  const [, sign, intPartRaw, fracPartRaw = ""] = match;
  const intNormalized = intPartRaw.replace(/^0+(?=\d)/, "");
  const intFormatted = intNormalized.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fracTrimmed = fracPartRaw.replace(/0+$/, "");
  const formatted = fracTrimmed
    ? `${sign}${intFormatted}.${fracTrimmed}`
    : `${sign}${intFormatted}`;

  return `${code} ${formatted}`;
}
