import { respond } from "@/lib/api";
import { runAudit } from "@/lib/audit";
import { getCollections } from "@/lib/mongodb";

export const maxDuration = 60;

export async function POST() {
  return respond(async () => {
    const { properties } = await getCollections();
    return runAudit(properties);
  });
}
