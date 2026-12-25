import { createHash } from "node:crypto";
import { ObjectId, type AnyBulkWriteOperation, type Collection } from "mongodb";
import { deriveProperty, stripUndefined, toKey } from "@/lib/normalize";
import type { PropertyDoc, PropertyFields, PropertySource } from "@/types/property";

interface WriteRowsInput {
  properties: Collection<PropertyDoc>;
  rows: PropertyFields[];
  sourceLabel: string;
  batchId: ObjectId;
  chunkIndex: number;
  /** Also match rows without an externalId by fingerprint */
  dedupe: boolean;
}

/** Same batch + chunk + position always gives the same id, so a retried chunk can't insert rows twice. */
function deterministicId(batchId: ObjectId, chunkIndex: number, rowIndex: number): ObjectId {
  const hash = createHash("sha256").update(`${batchId.toHexString()}:${chunkIndex}:${rowIndex}`).digest("hex");
  return new ObjectId(hash.slice(0, 24));
}

function toFields(doc: PropertyDoc): PropertyFields {
  const fields: Partial<PropertyDoc> = { ...doc };
  delete fields._id;
  delete fields.batchId;
  delete fields.sourceLabel;
  delete fields.sourceKey;
  delete fields.fingerprint;
  delete fields.pricePerM2;
  delete fields.quality;
  delete fields.updatedAt;
  return { ...fields, rawExtra: doc.rawExtra ?? {} };
}

/** New values win; fields the new row doesn't have keep their previous value. */
function mergeFields(previous: PropertyFields, incoming: PropertyFields): PropertyFields {
  const merged = { ...previous, ...incoming, rawExtra: { ...previous.rawExtra, ...incoming.rawExtra } };
  // The currency describes the price it came with, so it must not change on its own.
  if (incoming.price === undefined && previous.price !== undefined) {
    merged.currencyOriginal = previous.currencyOriginal;
  }
  return merged;
}

/**
 * Upserts rows keyed on source + externalId when present, else on fingerprint
 * when deduplication is on, else inserts. Fingerprints match across sources. Score, fingerprint and price/m² are always
 * recomputed here from the merged record, never taken from the client.
 */
export async function writeRows({
  properties,
  rows,
  sourceLabel,
  batchId,
  chunkIndex,
  dedupe,
}: WriteRowsInput): Promise<{ inserted: number; updated: number }> {
  const source: PropertySource = { sourceLabel, sourceKey: toKey(sourceLabel) };
  const { sourceKey } = source;

  const items = rows.map((row) => {
    const fields = stripUndefined(row);
    return { fields, fingerprint: deriveProperty(fields).fingerprint };
  });

  const externalIds = items.flatMap(({ fields }) => (fields.externalId ? [fields.externalId] : []));
  const fingerprints = dedupe ? items.flatMap(({ fields, fingerprint }) => (fields.externalId ? [] : [fingerprint])) : [];

  const [byExternalId, byFingerprint] = await Promise.all([
    externalIds.length ? properties.find({ sourceKey, externalId: { $in: externalIds } }).toArray() : [],
    fingerprints.length ? properties.find({ fingerprint: { $in: fingerprints } }).sort({ _id: 1 }).toArray() : [],
  ]);
  const existing = new Map<string, PropertyDoc>();
  for (const doc of byExternalId) existing.set(`id:${doc.externalId}`, doc);
  for (const doc of byFingerprint) {
    const key = `fp:${doc.fingerprint}`;
    if (!existing.has(key)) existing.set(key, doc);
  }

  // One write per target document: repeated keys inside the chunk are merged in file order.
  const targets = new Map<
    string,
    { filter: Partial<PropertyDoc>; fields: PropertyFields; source: PropertySource; fingerprint?: string }
  >();
  items.forEach(({ fields, fingerprint }, rowIndex) => {
    if (!fields.externalId && !dedupe) {
      targets.set(`row:${rowIndex}`, {
        filter: { _id: deterministicId(batchId, chunkIndex, rowIndex) },
        fields,
        source,
      });
      return;
    }
    const key = fields.externalId ? `id:${fields.externalId}` : `fp:${fingerprint}`;
    const pending = targets.get(key);
    if (pending) {
      pending.fields = mergeFields(pending.fields, fields);
      return;
    }
    const match = existing.get(key);
    const keyFilter = fields.externalId ? { sourceKey, externalId: fields.externalId } : { fingerprint };
    targets.set(key, {
      filter: match?._id ? { _id: match._id } : keyFilter,
      fields: match ? mergeFields(toFields(match), fields) : fields,
      // A fingerprint can match another source's listing. It stays theirs, or its externalId would change owner.
      source: match && !fields.externalId ? { sourceLabel: match.sourceLabel, sourceKey: match.sourceKey } : source,
      // The key a record was matched on stays stable even if the merge adds data.
      fingerprint: fields.externalId ? undefined : fingerprint,
    });
  });

  const updatedAt = new Date();
  const operations = [...targets.values()].map(
    ({ filter, fields, source: owner, fingerprint }): AnyBulkWriteOperation<PropertyDoc> => {
      const derived = deriveProperty(fields);
      const document = { ...derived, ...owner, fingerprint: fingerprint ?? derived.fingerprint, batchId, updatedAt };
      return { updateOne: { filter, update: { $set: stripUndefined(document) }, upsert: true } };
    },
  );

  const result = await properties.bulkWrite(operations, { ordered: false });
  return { inserted: result.upsertedCount, updated: rows.length - result.upsertedCount };
}
