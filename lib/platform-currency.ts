/** Format a stored decimal without silently inventing a zero. */
export function formatPlatformPrice(amount: string | number | null | undefined, currency?: string | null, hotelCurrency?: string | null): string {
  const code = (currency?.trim() || hotelCurrency?.trim() || "KES").toUpperCase();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(amount ?? ""));
  if (!match) return `${code} —`;
  const integer = match[2].replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (match[3] || "").replace(/0+$/, "");
  return `${code} ${match[1]}${integer}${fraction ? `.${fraction}` : ""}`;
}
