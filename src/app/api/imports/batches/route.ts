import { connection } from "next/server";
import { respond } from "@/lib/api";
import { getCollections } from "@/lib/mongodb";
import type { ImportBatchSummary } from "@/types/property";

export async function GET() {
  await connection();
  return respond(async (): Promise<ImportBatchSummary[]> => {
    const { importBatches } = await getCollections();
    const batches = await importBatches.find().sort({ uploadedAt: -1 }).limit(50).toArray();
    return batches.map(({ _id, uploadedAt, ...batch }) => ({
      ...batch,
      id: _id.toHexString(),
      uploadedAt: uploadedAt.toISOString(),
    }));
  });
}
