import { ObjectId } from "mongodb";
import { respond } from "@/lib/api";
import { getCompleteness, runAudit } from "@/lib/audit";
import { autoMapColumns } from "@/lib/column-matcher";
import { writeRows } from "@/lib/commit";
import { getCollections } from "@/lib/mongodb";
import { normalizeRow } from "@/lib/normalize";
import { generateSeedRows, SEED_BATCH_ID, SEED_EXCHANGE_RATE, SEED_HEADERS, SEED_SOURCE } from "@/lib/seed";

export const maxDuration = 60;

/** Idempotent: every sample row has a fixed externalId and the batch has a fixed _id. */
export async function POST() {
  return respond(async () => {
    const { properties, importBatches } = await getCollections();
    const batchId = new ObjectId(SEED_BATCH_ID);
    const columnMapping = autoMapColumns(SEED_HEADERS);
    const rows = generateSeedRows(new Date()).map((row) =>
      normalizeRow(row, columnMapping, { defaultCurrency: "USD", exchangeRate: SEED_EXCHANGE_RATE }),
    );

    const { inserted, updated } = await writeRows({
      properties,
      rows,
      sourceLabel: SEED_SOURCE,
      batchId,
      chunkIndex: 0,
      dedupe: false,
    });
    const audit = await runAudit(properties);
    const { avgQualityScore, fields } = await getCompleteness(properties, batchId);

    await importBatches.updateOne(
      { _id: batchId },
      {
        $set: {
          fileName: "sample-dataset",
          sourceLabel: SEED_SOURCE,
          uploadedAt: new Date(),
          columnMapping,
          exchangeRateUsed: SEED_EXCHANGE_RATE,
          stats: {
            totalRows: rows.length,
            inserted,
            updated,
            avgQualityScore,
            completenessPct: Object.fromEntries(fields.map(({ field, pct }) => [field, pct])),
          },
        },
      },
      { upsert: true },
    );
    return { inserted, updated, audit };
  });
}
