import type { NextRequest } from "next/server";
import { getOverview } from "@/lib/analytics";
import { respond } from "@/lib/api";
import { getCollections } from "@/lib/mongodb";
import { overviewQuerySchema } from "@/lib/schemas";

export async function GET(request: NextRequest) {
  // Read outside respond(): during prerendering this call interrupts on purpose and must not be caught.
  const params = Object.fromEntries([...request.nextUrl.searchParams].filter(([, value]) => value !== ""));
  return respond(async () => {
    const query = overviewQuerySchema.parse(params);
    const { properties } = await getCollections();
    return getOverview(properties, query);
  });
}
