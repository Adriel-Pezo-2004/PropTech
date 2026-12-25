import { MongoClient, type Collection, type Db } from "mongodb";
import type { ImportBatchDoc, PropertyDoc } from "@/types/property";

/** Raised for setup problems whose message is safe and useful to show in the UI. */
export class ConfigError extends Error {}

interface MongoCache {
  client?: Promise<MongoClient>;
  indexes?: Promise<void>;
}

// Cached on globalThis so warm serverless invocations and dev hot reloads share one pool.
const globalForMongo = globalThis as typeof globalThis & { __proptechMongo?: MongoCache };
const cache: MongoCache = (globalForMongo.__proptechMongo ??= {});

function getUri(): string {
  const uri = process.env.MONGODB_URI;
  if (!uri || uri.includes("<")) {
    throw new ConfigError(
      "The database is not configured. Set MONGODB_URI in .env.local (or in the Vercel project settings) and restart.",
    );
  }
  return uri;
}

function getClient(): Promise<MongoClient> {
  cache.client ??= new MongoClient(getUri(), {
    maxPoolSize: 10,
    maxIdleTimeMS: 60_000,
    serverSelectionTimeoutMS: 8_000,
    // Without this the driver stores undefined optional fields as null.
    ignoreUndefined: true,
  })
    .connect()
    .catch((error: unknown) => {
      // Don't cache a failed connection, so the next request can retry.
      cache.client = undefined;
      throw error;
    });
  return cache.client;
}

async function createIndexes(db: Db): Promise<void> {
  await Promise.all([
    db.collection("properties").createIndexes([
      { key: { district: 1, propertyType: 1, operation: 1 } },
      { key: { "quality.isUsableForPriceM2": 1, pricePerM2: 1 } },
      { key: { fingerprint: 1 } },
      { key: { listedAt: -1, status: 1 } },
      { key: { externalId: 1 }, sparse: true },
      // Partial, because listings without an externalId must not collide with each other
      {
        key: { sourceKey: 1, externalId: 1 },
        unique: true,
        partialFilterExpression: { externalId: { $exists: true } },
      },
    ]),
    db.collection("import_batches").createIndexes([{ key: { uploadedAt: -1 } }]),
  ]);
}

export interface Collections {
  properties: Collection<PropertyDoc>;
  importBatches: Collection<ImportBatchDoc>;
}

export async function getCollections(): Promise<Collections> {
  const client = await getClient();
  const db = client.db(process.env.MONGODB_DB || "proptech_analytics");
  cache.indexes ??= createIndexes(db).catch((error: unknown) => {
    cache.indexes = undefined;
    throw error;
  });
  await cache.indexes;
  return {
    properties: db.collection<PropertyDoc>("properties"),
    importBatches: db.collection<ImportBatchDoc>("import_batches"),
  };
}
