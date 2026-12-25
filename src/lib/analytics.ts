import type { Collection, Document, Filter } from "mongodb";
import { isPresent } from "@/lib/audit";
import { OUTLIER_FLAGS, STAGNANT_DAYS } from "@/lib/quality-rules";
import type { OverviewQuery } from "@/lib/schemas";
import {
  OPERATIONS,
  PROPERTY_TYPES,
  type AnalyticsOverview,
  type ClosingMargin,
  type DistrictValuation,
  type Operation,
  type OperationSlice,
  type OverviewCoverage,
  type PropertyDoc,
  type PropertyStatus,
  type PropertyType,
  type PropertyTypeSlice,
  type VelocityByStatus,
} from "@/types/property";

function buildMatch(query: OverviewQuery): Filter<PropertyDoc> {
  const match: Filter<PropertyDoc> = {};
  if (query.district) match.district = query.district;
  if (query.propertyType) match.propertyType = query.propertyType;
  if (query.operation) match.operation = query.operation;
  if (query.onlyComplete) match["quality.isUsableForPriceM2"] = true;
  if (query.excludeOutliers) match["quality.flags"] = { $nin: [...OUTLIER_FLAGS] };
  return match;
}

const flags = { $ifNull: ["$quality.flags", []] };
const countIf = (condition: Document | string): Document => ({ $sum: { $cond: [condition, 1, 0] } });

function buildPipeline(match: Filter<PropertyDoc>): Document[] {
  return [
    { $match: match },
    {
      $facet: {
        // 1. Data quality & coverage summary
        coverage: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              avgQualityScore: { $avg: "$quality.score" },
              avgPricePerM2: { $avg: "$pricePerM2" },
              usablePriceM2: countIf("$quality.isUsableForPriceM2"),
              withListedDate: countIf(isPresent("listedAt")),
              withCloseData: countIf({ $and: [isPresent("closedAt"), isPresent("closePrice")] }),
              outlierCount: countIf({ $gt: [{ $size: { $setIntersection: [flags, [...OUTLIER_FLAGS]] } }, 0] }),
              duplicateCount: countIf({ $in: ["POSSIBLE_DUPLICATE", flags] }),
            },
          },
        ],

        // 2. Valuation by district (works with partial data)
        priceByDistrict: [
          { $match: { "quality.isUsableForPriceM2": true, district: { $exists: true, $nin: ["", null] } } },
          {
            $group: {
              _id: "$district",
              avgPricePerM2: { $avg: "$pricePerM2" },
              minPricePerM2: { $min: "$pricePerM2" },
              maxPricePerM2: { $max: "$pricePerM2" },
              listings: { $sum: 1 },
              totalInventoryValue: { $sum: "$price" },
            },
          },
          { $sort: { avgPricePerM2: -1, _id: 1 } },
          { $limit: 12 },
        ],

        // 3. Distribution by property type
        byPropertyType: [
          { $match: { propertyType: { $exists: true, $nin: ["", null] } } },
          { $group: { _id: "$propertyType", count: { $sum: 1 }, avgPricePerM2: { $avg: "$pricePerM2" } } },
          { $sort: { count: -1, _id: 1 } },
        ],

        // Lets the UI warn when an average mixes sale prices with monthly rents
        byOperation: [
          { $group: { _id: "$operation", count: { $sum: 1 }, avgPricePerM2: { $avg: "$pricePerM2" } } },
          { $sort: { count: -1, _id: 1 } },
        ],

        // 4. Days on market (unlocked when listedAt exists)
        marketVelocity: [
          { $match: { listedAt: { $type: "date" } } },
          {
            $project: {
              status: 1,
              dom: {
                $dateDiff: { startDate: "$listedAt", endDate: { $ifNull: ["$closedAt", "$$NOW"] }, unit: "day" },
              },
            },
          },
          // Typos such as a closing date before the listing date would drag the average down
          { $match: { dom: { $gte: 0 } } },
          {
            $group: {
              _id: "$status",
              avgDaysOnMarket: { $avg: "$dom" },
              stagnantCount: countIf({ $gte: ["$dom", STAGNANT_DAYS] }),
              count: { $sum: 1 },
            },
          },
          { $sort: { avgDaysOnMarket: -1, _id: 1 } },
        ],

        // 5. Closing margin (unlocked when price and closePrice exist)
        closingMargin: [
          { $match: { price: { $gt: 0 }, closePrice: { $gt: 0 } } },
          {
            $project: {
              discountPct: {
                $multiply: [{ $divide: [{ $subtract: ["$price", "$closePrice"] }, "$price"] }, 100],
              },
            },
          },
          { $group: { _id: null, avgDiscountPct: { $avg: "$discountPct" }, closedCount: { $sum: 1 } } },
        ],
      },
    },
  ];
}

type Grouped<T, K extends keyof T> = Omit<T, K> & { _id: T[K] };

interface FacetResult {
  coverage: OverviewCoverage[];
  priceByDistrict: Grouped<DistrictValuation, "district">[];
  byPropertyType: Grouped<PropertyTypeSlice, "propertyType">[];
  byOperation: Grouped<OperationSlice, "operation">[];
  marketVelocity: Grouped<VelocityByStatus, "status">[];
  closingMargin: ClosingMargin[];
}

const EMPTY_COVERAGE: OverviewCoverage = {
  total: 0,
  avgQualityScore: 0,
  avgPricePerM2: null,
  usablePriceM2: 0,
  withListedDate: 0,
  withCloseData: 0,
  outlierCount: 0,
  duplicateCount: 0,
};

export async function getOverview(
  properties: Collection<PropertyDoc>,
  query: OverviewQuery,
): Promise<AnalyticsOverview> {
  const [[facets], districts, propertyTypes, operations, totalRecords] = await Promise.all([
    properties.aggregate<FacetResult>(buildPipeline(buildMatch(query))).toArray(),
    properties.distinct("district"),
    properties.distinct("propertyType"),
    properties.distinct("operation"),
    properties.estimatedDocumentCount(),
  ]);

  const [coverage = EMPTY_COVERAGE] = facets?.coverage ?? [];
  const [closingMargin] = facets?.closingMargin ?? [];

  return {
    coverage: {
      total: coverage.total,
      avgQualityScore: coverage.avgQualityScore ?? 0,
      avgPricePerM2: coverage.avgPricePerM2,
      usablePriceM2: coverage.usablePriceM2,
      withListedDate: coverage.withListedDate,
      withCloseData: coverage.withCloseData,
      outlierCount: coverage.outlierCount,
      duplicateCount: coverage.duplicateCount,
    },
    priceByDistrict: (facets?.priceByDistrict ?? []).map(({ _id, ...rest }) => ({ district: _id, ...rest })),
    byPropertyType: (facets?.byPropertyType ?? []).map(({ _id, ...rest }) => ({ propertyType: _id, ...rest })),
    byOperation: (facets?.byOperation ?? []).map(({ _id, ...rest }) => ({ operation: _id, ...rest })),
    marketVelocity: (facets?.marketVelocity ?? []).map(({ _id, ...rest }): VelocityByStatus => ({
      status: _id as PropertyStatus | null,
      ...rest,
    })),
    closingMargin: closingMargin
      ? { avgDiscountPct: closingMargin.avgDiscountPct, closedCount: closingMargin.closedCount }
      : null,
    filterOptions: {
      districts: districts.filter((value): value is string => Boolean(value)).sort((a, b) => a.localeCompare(b, "es")),
      propertyTypes: PROPERTY_TYPES.filter((type: PropertyType) => propertyTypes.includes(type)),
      operations: OPERATIONS.filter((operation: Operation) => operations.includes(operation)),
    },
    totalRecords,
  };
}
