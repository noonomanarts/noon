export function formatPlainNumber(
  value: number | string | null | undefined,
  options?: { empty?: string; maxFractionDigits?: number }
): string {
  const empty = options?.empty ?? "-";
  if (value === null || value === undefined || value === "") return empty;

  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return empty;

  const normalized = Object.is(numeric, -0) ? 0 : numeric;
  if (Number.isInteger(normalized)) return String(normalized);

  const fixed = normalized
    .toFixed(options?.maxFractionDigits ?? 6)
    .replace(/\.?0+$/, "");

  return fixed || "0";
}

/** Currency name for the reader: "ريال" in Arabic, the code otherwise. */
export function currencyLabel(currency: string, locale?: string): string {
  return locale === "ar" && currency.toUpperCase() === "OMR" ? "ريال" : currency;
}

export function formatAmountWithCurrency(
  value: number | string | null | undefined,
  currency: string,
  options?: { empty?: string; maxFractionDigits?: number; locale?: string }
): string {
  const formatted = formatPlainNumber(value, options);
  const localizedCurrency = currencyLabel(currency, options?.locale);

  if (formatted === (options?.empty ?? "-")) return `${formatted} ${localizedCurrency}`;
  // Keeps the minus sign in front of the number inside Arabic text.
  const sign = options?.locale === "ar" && formatted.startsWith("-") ? "\u200E" : "";
  return `${sign}${formatted} ${localizedCurrency}`;
}
