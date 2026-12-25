import { MongoNetworkError, MongoServerError, MongoServerSelectionError } from "mongodb";
import { ZodError } from "zod";
import { ConfigError } from "@/lib/mongodb";

export interface ApiError {
  error: string;
}

function describe(error: unknown): { status: number; message: string } {
  if (error instanceof ConfigError) return { status: 503, message: error.message };
  if (error instanceof ZodError) {
    const [issue] = error.issues;
    const path = issue?.path.join(".");
    return { status: 400, message: `Invalid request${path ? ` (${path})` : ""}: ${issue?.message ?? "unknown error"}` };
  }
  if (error instanceof SyntaxError) return { status: 400, message: "The request body is not valid JSON." };
  if (error instanceof MongoServerSelectionError || error instanceof MongoNetworkError) {
    return {
      status: 503,
      message: "Could not reach MongoDB. Check the connection string and that this IP is allowed in Atlas Network Access.",
    };
  }
  if (error instanceof MongoServerError && (error.code === 18 || error.code === 8000)) {
    return { status: 503, message: "MongoDB rejected the credentials in MONGODB_URI." };
  }
  return { status: 500, message: "Something went wrong on the server. Check the server logs for details." };
}

/** Runs a route body and turns any failure into a JSON error that never leaks internals. */
export async function respond<T>(run: () => Promise<T>): Promise<Response> {
  try {
    return Response.json(await run());
  } catch (error) {
    const { status, message } = describe(error);
    if (status >= 500) console.error(error);
    return Response.json({ error: message } satisfies ApiError, { status });
  }
}
