import type { PropertyFields, PropertyQuality, QualityFlag } from "@/types/property";

/** Weighted completeness score. The weights add up to 100. */
export const QUALITY_WEIGHTS = {
  price: 25,
  areaM2: 25,
  district: 15,
  propertyType: 10,
  status: 10,
  listedAt: 15,
} as const;

type ScoredField = keyof typeof QUALITY_WEIGHTS;

const SCORED_FIELDS = Object.keys(QUALITY_WEIGHTS) as ScoredField[];

export const OUTLIER_FLAGS = ["LOW_PRICE_OUTLIER", "HIGH_PRICE_OUTLIER"] as const satisfies readonly QualityFlag[];

/** Groups with fewer records than this have no meaningful quartiles. */
export const MIN_OUTLIER_GROUP_SIZE = 4;

export const STAGNANT_DAYS = 90;

export function isPositive(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function hasField(fields: PropertyFields, field: ScoredField): boolean {
  switch (field) {
    case "price":
    case "areaM2":
      return isPositive(fields[field]);
    case "listedAt":
      return fields.listedAt instanceof Date && !Number.isNaN(fields.listedAt.getTime());
    default:
      return Boolean(fields[field]);
  }
}

/**
 * Completeness score plus the flags that depend on a single record. Outlier and
 * duplicate flags compare records with each other, so the audit adds those.
 */
export function computeQuality(fields: PropertyFields): PropertyQuality {
  const missingFields = SCORED_FIELDS.filter((field) => !hasField(fields, field));
  const score = SCORED_FIELDS.reduce(
    (sum, field) => (missingFields.includes(field) ? sum : sum + QUALITY_WEIGHTS[field]),
    0,
  );

  const flags: QualityFlag[] = [];
  if (missingFields.includes("areaM2")) flags.push("MISSING_AREA");
  if (missingFields.includes("price")) flags.push("MISSING_PRICE");

  return { score, missingFields, flags, isUsableForPriceM2: flags.length === 0 };
}

/** Quantile with linear interpolation (same method as Excel's QUARTILE.INC). */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const position = (sorted.length - 1) * q;
  const base = Math.floor(position);
  const current = sorted[base];
  const next = sorted[base + 1] ?? current;
  return current + (position - base) * (next - current);
}

export interface IqrBounds {
  q1: number;
  q3: number;
  iqr: number;
  lower: number;
  upper: number;
}

/** Returns null when the group is too small to judge. */
export function computeIqrBounds(values: readonly number[]): IqrBounds | null {
  if (values.length < MIN_OUTLIER_GROUP_SIZE) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  return { q1, q3, iqr, lower: q1 - 1.5 * iqr, upper: q3 + 1.5 * iqr };
}

export function classifyOutlier(value: number, bounds: IqrBounds): (typeof OUTLIER_FLAGS)[number] | null {
  if (value < bounds.lower) return "LOW_PRICE_OUTLIER";
  if (value > bounds.upper) return "HIGH_PRICE_OUTLIER";
  return null;
}
