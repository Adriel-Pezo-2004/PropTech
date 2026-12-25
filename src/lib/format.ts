const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usdCents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
const usdCompact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});
const day = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export const formatInteger = (value: number) => integer.format(value);
export const formatDecimal = (value: number) => oneDecimal.format(value);
export const formatPercent = (value: number) => `${oneDecimal.format(value)}%`;
export const formatUsd = (value: number) => usd.format(value);
export const formatUsdCompact = (value: number) => usdCompact.format(value);
/** Rents are a few dollars per m², so they need cents; sale prices don't. */
export const formatPricePerM2 = (value: number) => (Math.abs(value) < 100 ? usdCents : usd).format(value);
export const formatDate = (value: Date | string) => day.format(new Date(value));

export const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export const plural = (count: number, singular: string, pluralForm = `${singular}s`) =>
  `${formatInteger(count)} ${count === 1 ? singular : pluralForm}`;

/** Shows any spreadsheet cell as text. */
export function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : formatDate(value);
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
