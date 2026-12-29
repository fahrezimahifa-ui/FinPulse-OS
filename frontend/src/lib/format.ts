export function isIndexSymbol(symbol?: string | null): boolean {
  return Boolean(symbol && symbol.startsWith("^"));
}

export function formatPrice(
  value: number | null | undefined,
  currency = "USD",
  symbol?: string | null
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  if (isIndexSymbol(symbol)) {
    const abs = Math.abs(value);
    const digits = abs >= 1000 ? 0 : 2;
    return `${value.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })} pts`;
  }
  if (currency === "IDR") {
    return `Rp ${Math.round(value).toLocaleString("en-US")}`;
  }
  const abs = Math.abs(value);
  const digits = abs === 0 ? 0 : abs >= 1000 ? 0 : abs >= 10 ? 2 : 3;
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function formatEquity(value: number | null | undefined, currency = "USD"): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const prefix = currency === "IDR" ? "Rp " : "$";
  return `${prefix}${Math.round(value).toLocaleString("en-US")}`;
}

export function formatCompactCurrency(value: number, currency = "USD"): string {
  const prefix = currency === "IDR" ? "Rp " : "$";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${prefix}${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${prefix}${(value / 1_000).toFixed(0)}k`;
  return `${prefix}${value.toFixed(0)}`;
}

export function formatSignedPct(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const normalized = Math.abs(value) < 0.5 * 10 ** -decimals ? 0 : value;
  const sign = normalized > 0 ? "+" : "";
  return `${sign}${normalized.toFixed(decimals)}%`;
}

export function formatRatio(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toFixed(2);
}

export function computePresetStartDate(
  latestDate: string | null,
  preset: "1Y" | "3Y" | "5Y" | "MAX"
): string | null {
  if (preset === "MAX" || !latestDate) return null;
  const end = new Date(`${latestDate}T00:00:00Z`);
  if (Number.isNaN(end.getTime())) return null;
  const years = preset === "1Y" ? 1 : preset === "3Y" ? 3 : 5;
  end.setUTCFullYear(end.getUTCFullYear() - years);
  return end.toISOString().slice(0, 10);
}
