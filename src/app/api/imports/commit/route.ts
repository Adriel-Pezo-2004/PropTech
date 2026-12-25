import { ObjectId } from "mongodb";
import { respond } from "@/lib/api";
import { getCompleteness, runAudit } from "@/lib/audit";
import { writeRows } from "@/lib/commit";
import { getCollections } from "@/lib/mongodb";
import { commitRequestSchema } from "@/lib/schemas";
import type { CommitResponse } from "@/types/property";

export const maxDuration = 60;

export async function POST(request: Request) {
  return respond(async (): Promise<CommitResponse> => {
    const body = commitRequestSchema.parse(await request.json());
    const { properties, importBatches } = await getCollections();
    const batchId = new ObjectId(body.batchId);

    const { inserted, updated } = await writeRows({
      properties,
      rows: body.rows,
      sourceLabel: body.sourceLabel,
      batchId,
      chunkIndex: body.chunkIndex,
      dedupe: body.dedupe,
    });

    await importBatches.updateOne(
      { _id: batchId },
      {
        $setOnInsert: {
          fileName: body.fileName,
          sourceLabel: body.sourceLabel,
          uploadedAt: new Date(),
          columnMapping: body.columnMapping,
          ...(body.exchangeRateUsed ? { exchangeRateUsed: body.exchangeRateUsed } : {}),
          "stats.avgQualityScore": 0,
          "stats.completenessPct": {},
        },
        $inc: { "stats.totalRows": body.rows.length, "stats.inserted": inserted, "stats.updated": updated },
      },
      { upsert: true },
    );

    const response: CommitResponse = { batchId: body.batchId, inserted, updated };
    if (body.chunkIndex < body.totalChunks - 1) return response;

    const audit = await runAudit(properties);
    const { avgQualityScore, fields } = await getCompleteness(properties, batchId);
    await importBatches.updateOne(
      { _id: batchId },
      {
        $set: {
          "stats.avgQualityScore": avgQualityScore,
          "stats.completenessPct": Object.fromEntries(fields.map(({ field, pct }) => [field, pct])),
        },
      },
    );
    return { ...response, audit };
  });
}
