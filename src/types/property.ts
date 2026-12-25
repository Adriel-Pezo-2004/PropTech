import type { ObjectId } from "mongodb";

export const PROPERTY_TYPES = ["departamento", "casa", "terreno", "local", "oficina", "otro"] as const;
export const OPERATIONS = ["venta", "alquiler"] as const;
export const STATUSES = ["disponible", "reservado", "vendido", "alquilado", "desconocido"] as const;
export const CURRENCIES = ["USD", "PEN"] as const;
export const QUALITY_FLAGS = [
  "LOW_PRICE_OUTLIER",
  "HIGH_PRICE_OUTLIER",
  "MISSING_AREA",
  "MISSING_PRICE",
  "POSSIBLE_DUPLICATE",
] as const;

export type PropertyType = (typeof PROPERTY_TYPES)[number];
export type Operation = (typeof OPERATIONS)[number];
export type PropertyStatus = (typeof STATUSES)[number];
export type Currency = (typeof CURRENCIES)[number];
export type QualityFlag = (typeof QUALITY_FLAGS)[number];

export interface PropertyQuality {
  /** 0 - 100 */
  score: number;
  missingFields: string[];
  flags: QualityFlag[];
  /** true when price > 0 && areaM2 > 0 */
  isUsableForPriceM2: boolean;
}

/** Standardized fields as they come out of normalization. All optional so partial rows survive. */
export interface PropertyFields {
  externalId?: string;
  title?: string;
  propertyType?: PropertyType;
  operation?: Operation;
  district?: string;
  zone?: string;
  /** Normalized to USD */
  price?: number;
  currencyOriginal?: Currency;
  priceOriginal?: number;
  areaM2?: number;
  bedrooms?: number;
  parkingSpaces?: number;
  status?: PropertyStatus;
  listedAt?: Date;
  closedAt?: Date;
  /** Normalized to USD */
  closePrice?: number;
  advisor?: string;
  /** Unmapped columns, plus mapped cells that could not be interpreted, preserved verbatim */
  rawExtra: Record<string, unknown>;
}

/** Fields computed from PropertyFields. Always recomputed on the server. */
export interface DerivedFields {
  fingerprint: string;
  /** Only present when price > 0 && areaM2 > 0 */
  pricePerM2?: number;
  quality: PropertyQuality;
}

export type NormalizedProperty = PropertyFields & DerivedFields;

/** Where a listing first came from. externalId is only unique within a source. */
export interface PropertySource {
  /** As typed by the user */
  sourceLabel: string;
  /** Case- and accent-insensitive form of the label, used for matching */
  sourceKey: string;
}

export interface PropertyDoc extends PropertyFields, DerivedFields, PropertySource {
  _id?: ObjectId;
  batchId: ObjectId;
  updatedAt: Date;
}

export interface ImportStats {
  totalRows: number;
  inserted: number;
  updated: number;
  avgQualityScore: number;
  completenessPct: Record<string, number>;
}

export interface ImportBatchDoc {
  _id?: ObjectId;
  fileName: string;
  sourceLabel: string;
  uploadedAt: Date;
  /** Source header -> target field, or "rawExtra" when kept as-is */
  columnMapping: Record<string, string>;
  /** Present only when a PEN -> USD conversion was applied */
  exchangeRateUsed?: number;
  stats: ImportStats;
}

/* ---------- API payloads (JSON-safe) ---------- */

export interface ImportBatchSummary extends Omit<ImportBatchDoc, "_id" | "uploadedAt"> {
  id: string;
  uploadedAt: string;
}

export interface CommitResponse {
  batchId: string;
  inserted: number;
  updated: number;
  /** Present on the last chunk only */
  audit?: AuditRunResult;
}

export interface AuditRunResult {
  scanned: number;
  groupsEvaluated: number;
  groupsSkipped: number;
  lowOutliers: number;
  highOutliers: number;
  duplicateGroups: number;
  duplicateRecords: number;
  updated: number;
}

export interface FieldCompleteness {
  field: string;
  filled: number;
  pct: number;
}

export interface OutlierRow {
  id: string;
  externalId?: string;
  sourceLabel?: string;
  title?: string;
  district?: string;
  propertyType?: PropertyType;
  operation?: Operation;
  price?: number;
  areaM2?: number;
  pricePerM2?: number;
  flag: "LOW_PRICE_OUTLIER" | "HIGH_PRICE_OUTLIER";
}

export interface DuplicateGroup {
  fingerprint: string;
  count: number;
  ids: string[];
  sampleTitles: string[];
  records: { externalId?: string; sourceLabel?: string }[];
}

export interface AuditSummary {
  total: number;
  avgQualityScore: number;
  completeness: FieldCompleteness[];
  outlierCount: number;
  outliers: OutlierRow[];
  duplicateRecordCount: number;
  duplicates: DuplicateGroup[];
}

export interface OverviewCoverage {
  total: number;
  avgQualityScore: number;
  avgPricePerM2: number | null;
  usablePriceM2: number;
  withListedDate: number;
  withCloseData: number;
  outlierCount: number;
  duplicateCount: number;
}

export interface DistrictValuation {
  district: string;
  avgPricePerM2: number;
  minPricePerM2: number;
  maxPricePerM2: number;
  listings: number;
  totalInventoryValue: number;
}

export interface PropertyTypeSlice {
  propertyType: PropertyType;
  count: number;
  avgPricePerM2: number | null;
}

export interface OperationSlice {
  operation: Operation | null;
  count: number;
  avgPricePerM2: number | null;
}

export interface VelocityByStatus {
  status: PropertyStatus | null;
  avgDaysOnMarket: number;
  stagnantCount: number;
  count: number;
}

export interface ClosingMargin {
  avgDiscountPct: number;
  closedCount: number;
}

export interface AnalyticsOverview {
  coverage: OverviewCoverage;
  priceByDistrict: DistrictValuation[];
  byPropertyType: PropertyTypeSlice[];
  byOperation: OperationSlice[];
  marketVelocity: VelocityByStatus[];
  closingMargin: ClosingMargin | null;
  /** Built from the whole collection so a filter never hides its own alternatives */
  filterOptions: {
    districts: string[];
    propertyTypes: PropertyType[];
    operations: Operation[];
  };
  /** Collection size before filters; 0 means nothing has been imported yet */
  totalRecords: number;
}
