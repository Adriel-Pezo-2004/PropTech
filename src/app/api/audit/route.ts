import { connection } from "next/server";
import { respond } from "@/lib/api";
import { getAuditSummary } from "@/lib/audit";
import { getCollections } from "@/lib/mongodb";

export async function GET() {
  await connection();
  return respond(async () => {
    const { properties } = await getCollections();
    return getAuditSummary(properties);
  });
}
