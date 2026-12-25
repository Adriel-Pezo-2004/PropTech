import type { AnyBulkWriteOperation, Collection, Document, ObjectId } from "mongodb";
import { classifyOutlier, computeIqrBounds, isPositive, OUTLIER_FLAGS } from "@/lib/quality-rules";
import type {
  AuditRunResult,
  AuditSummary,
  DuplicateGroup,
  FieldCompleteness,
  OutlierRow,
  PropertyDoc,
  PropertyFields,
  QualityFlag,
} from "@/types/property";

const DUPLICATE_GROUPS_SHOWN = 50;
const OUTLIERS_SHOWN = 200;
const WRITE_BATCH = 1_000;

const AUDITED_FIELDS = [
  "price", "areaM2", "district", "propertyType", "operation", "status", "listedAt",
  "closedAt", "closePrice", "bedrooms", "parkingSpaces", "advisor", "externalId",
] as const satisfies readonly (keyof PropertyFields)[];

/** Without a limit this returns every group, which is what flagging needs. */
function duplicatesPipeline(limit?: number): Document[] {
  return [
    {
      $group: {
        _id: "$fingerprint",
        count: { $sum: 1 },
        ids: { $push: "$_id" },
        sampleTitles: { $push: "$title" },
        records: { $push: { externalId: "$externalId", sourceLabel: "$sourceLabel" } },
      },
    },
    { $match: { count: { $gt: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    ...(limit ? [{ $limit: limit }] : []),
  ];
}

interface DuplicateGroupDoc {
  _id: string;
  count: number;
  ids: ObjectId[];
  sampleTitles: string[];
  records: DuplicateGroup["records"];
}

type AuditedDoc = Pick<PropertyDoc, "district" | "propertyType" | "operation" | "pricePerM2"> & {
  _id: ObjectId;
  quality?: { flags?: QualityFlag[] };
};

/** Flags this audit owns; anything else on a record is left alone. */
const COMPARATIVE_FLAGS = new Set<QualityFlag>([...OUTLIER_FLAGS, "POSSIBLE_DUPLICATE"]);

/** Recomputes outlier and duplicate flags, writing only the records whose flags changed. */
export async function runAudit(properties: Collection<PropertyDoc>): Promise<AuditRunResult> {
  const [docs, duplicateGroups] = await Promise.all([
    properties
      .find<AuditedDoc>(
        {},
        { projection: { district: 1, propertyType: 1, operation: 1, pricePerM2: 1, "quality.flags": 1 } },
      )
      .toArray(),
    properties.aggregate<DuplicateGroupDoc>(duplicatesPipeline(), { allowDiskUse: true }).toArray(),
  ]);

  // Sale prices and monthly rents differ by ~200x, so operation has to be part of the group.
  const groups = new Map<string, AuditedDoc[]>();
  for (const doc of docs) {
    if (!isPositive(doc.pricePerM2) || !doc.district || !doc.propertyType) continue;
    const key = [doc.district, doc.propertyType, doc.operation ?? ""].join("|");
    const group = groups.get(key);
    if (group) group.push(doc);
    else groups.set(key, [doc]);
  }

  const computed = new Map<string, QualityFlag[]>();
  const addFlag = (id: ObjectId, flag: QualityFlag) => {
    const key = id.toHexString();
    computed.set(key, [...(computed.get(key) ?? []), flag]);
  };

  const result: AuditRunResult = {
    scanned: docs.length,
    groupsEvaluated: 0,
    groupsSkipped: 0,
    lowOutliers: 0,
    highOutliers: 0,
    duplicateGroups: duplicateGroups.length,
    duplicateRecords: 0,
    updated: 0,
  };

  for (const group of groups.values()) {
    const bounds = computeIqrBounds(group.map((doc) => doc.pricePerM2 ?? 0));
    if (!bounds) {
      result.groupsSkipped += 1;
      continue;
    }
    result.groupsEvaluated += 1;
    for (const doc of group) {
      const flag = classifyOutlier(doc.pricePerM2 ?? 0, bounds);
      if (!flag) continue;
      addFlag(doc._id, flag);
      if (flag === "LOW_PRICE_OUTLIER") result.lowOutliers += 1;
      else result.highOutliers += 1;
    }
  }

  for (const { ids } of duplicateGroups) {
    result.duplicateRecords += ids.length;
    for (const id of ids) addFlag(id, "POSSIBLE_DUPLICATE");
  }

  const operations: AnyBulkWriteOperation<PropertyDoc>[] = [];
  for (const doc of docs) {
    const before = doc.quality?.flags ?? [];
    const after = [
      ...before.filter((flag) => !COMPARATIVE_FLAGS.has(flag)),
      ...(computed.get(doc._id.toHexString()) ?? []),
    ];
    const isUnchanged = before.length === after.length && after.every((flag) => before.includes(flag));
    if (!isUnchanged) {
      operations.push({ updateOne: { filter: { _id: doc._id }, update: { $set: { "quality.flags": after } } } });
    }
  }
  for (let start = 0; start < operations.length; start += WRITE_BATCH) {
    await properties.bulkWrite(operations.slice(start, start + WRITE_BATCH), { ordered: false });
  }
  result.updated = operations.length;
  return result;
}

/** True when a field holds a value. `$ne: null` alone is also true for missing fields in aggregation. */
export function isPresent(field: string): Document {
  return { $ne: [{ $ifNull: [`$${field}`, null] }, null] };
}

interface CompletenessDoc extends Record<string, number> {
  total: number;
  avgQualityScore: number;
}

/** Completeness of the whole collection, or of the records last written by one batch. */
export async function getCompleteness(
  properties: Collection<PropertyDoc>,
  batchId?: ObjectId,
): Promise<{ total: number; avgQualityScore: number; fields: FieldCompleteness[] }> {
  const [summary] = await properties
    .aggregate<CompletenessDoc>([
      ...(batchId ? [{ $match: { batchId } }] : []),
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          avgQualityScore: { $avg: "$quality.score" },
          ...Object.fromEntries(
            AUDITED_FIELDS.map((field) => [field, { $sum: { $cond: [isPresent(field), 1, 0] } }]),
          ),
        },
      },
    ])
    .toArray();

  const total = summary?.total ?? 0;
  return {
    total,
    avgQualityScore: Math.round((summary?.avgQualityScore ?? 0) * 10) / 10,
    fields: AUDITED_FIELDS.map((field) => {
      const filled = summary?.[field] ?? 0;
      return { field, filled, pct: total ? Math.round((filled / total) * 1_000) / 10 : 0 };
    }),
  };
}

export async function getAuditSummary(properties: Collection<PropertyDoc>): Promise<AuditSummary> {
  const outlierFilter = { "quality.flags": { $in: [...OUTLIER_FLAGS] } };
  const [completeness, outlierCount, outlierDocs, duplicateRecordCount, duplicateDocs] = await Promise.all([
    getCompleteness(properties),
    properties.countDocuments(outlierFilter),
    properties.find(outlierFilter).sort({ pricePerM2: -1, _id: 1 }).limit(OUTLIERS_SHOWN).toArray(),
    properties.countDocuments({ "quality.flags": "POSSIBLE_DUPLICATE" }),
    properties
      .aggregate<DuplicateGroupDoc>(duplicatesPipeline(DUPLICATE_GROUPS_SHOWN), { allowDiskUse: true })
      .toArray(),
  ]);

  return {
    total: completeness.total,
    avgQualityScore: completeness.avgQualityScore,
    completeness: completeness.fields,
    outlierCount,
    outliers: outlierDocs.map(
      (doc): OutlierRow => ({
        id: doc._id.toHexString(),
        externalId: doc.externalId,
        sourceLabel: doc.sourceLabel,
        title: doc.title,
        district: doc.district,
        propertyType: doc.propertyType,
        operation: doc.operation,
        price: doc.price,
        areaM2: doc.areaM2,
        pricePerM2: doc.pricePerM2,
        flag: doc.quality.flags.includes("LOW_PRICE_OUTLIER") ? "LOW_PRICE_OUTLIER" : "HIGH_PRICE_OUTLIER",
      }),
    ),
    duplicateRecordCount,
    duplicates: duplicateDocs.map(
      (group): DuplicateGroup => ({
        fingerprint: group._id,
        count: group.count,
        ids: group.ids.map((id) => id.toHexString()),
        sampleTitles: [...new Set(group.sampleTitles)].slice(0, 5),
        records: group.records.slice(0, 10),
      }),
    ),
  };
}
