import { postJson } from "@/lib/client-api";
import { deriveProperty, normalizeRow, type ColumnMapping, type NormalizeOptions, type RawRow } from "@/lib/normalize";
import { MAX_CHUNK_ROWS } from "@/lib/limits";
import type { AuditRunResult, CommitResponse, NormalizedProperty, PropertyFields } from "@/types/property";

export interface ImportSettings extends NormalizeOptions {
  sourceLabel: string;
  dedupe: boolean;
}

export interface ImportPreview {
  rows: PropertyFields[];
  sample: NormalizedProperty[];
  total: number;
  /** Price, area, district and type all present */
  valid: number;
  partial: number;
  missingPrice: number;
  missingArea: number;
  avgQualityScore: number;
  convertedFromPen: number;
  /** Rows that will be merged into an earlier row of the same file */
  repeated: number;
}

export function buildPreview(rawRows: readonly RawRow[], mapping: ColumnMapping, settings: ImportSettings): ImportPreview {
  const rows = rawRows.map((row) => normalizeRow(row, mapping, settings));
  const records = rows.map(deriveProperty);
  const count = (test: (record: NormalizedProperty) => boolean) => records.filter(test).length;

  const seen = new Set<string>();
  let repeated = 0;
  for (const { externalId, fingerprint } of records) {
    if (!externalId && !settings.dedupe) continue;
    const key = externalId ? `id:${externalId}` : `fp:${fingerprint}`;
    if (seen.has(key)) repeated += 1;
    seen.add(key);
  }

  const valid = count(({ quality, district, propertyType }) => Boolean(quality.isUsableForPriceM2 && district && propertyType));
  return {
    rows,
    sample: records.slice(0, 10),
    total: rows.length,
    valid,
    partial: rows.length - valid,
    missingPrice: count(({ quality }) => quality.flags.includes("MISSING_PRICE")),
    missingArea: count(({ quality }) => quality.flags.includes("MISSING_AREA")),
    avgQualityScore: records.reduce((sum, { quality }) => sum + quality.score, 0) / Math.max(1, records.length),
    convertedFromPen: count(({ currencyOriginal, price }) => currencyOriginal === "PEN" && price !== undefined),
    repeated,
  };
}

/** Vercel rejects request bodies over 4.5 MB, and 500 rows with long notes can get there. */
const MAX_CHUNK_CHARS = 3_000_000;

export function chunkRows(rows: readonly PropertyFields[]): PropertyFields[][] {
  const chunks: PropertyFields[][] = [];
  let current: PropertyFields[] = [];
  let size = 0;
  for (const row of rows) {
    const rowSize = JSON.stringify(row).length;
    if (current.length > 0 && (current.length === MAX_CHUNK_ROWS || size + rowSize > MAX_CHUNK_CHARS)) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(row);
    size += rowSize;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function createBatchId(): string {
  return [...crypto.getRandomValues(new Uint8Array(12))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export interface ImportJob {
  batchId: string;
  fileName: string;
  settings: ImportSettings;
  mapping: ColumnMapping;
  usesExchangeRate: boolean;
  chunks: PropertyFields[][];
  totalRows: number;
}

export interface ImportProgress {
  doneChunks: number;
  doneRows: number;
  inserted: number;
  updated: number;
  audit?: AuditRunResult;
}

export const NO_PROGRESS: ImportProgress = { doneChunks: 0, doneRows: 0, inserted: 0, updated: 0 };

export function createImportJob(
  fileName: string,
  mapping: ColumnMapping,
  settings: ImportSettings,
  preview: ImportPreview,
): ImportJob {
  return {
    batchId: createBatchId(),
    fileName,
    settings,
    mapping,
    usesExchangeRate: preview.convertedFromPen > 0,
    chunks: chunkRows(preview.rows),
    totalRows: preview.total,
  };
}

/** Sends the remaining chunks one at a time. Pass the last progress to resume after a failure. */
export async function runImportJob(
  job: ImportJob,
  start: ImportProgress,
  onProgress: (progress: ImportProgress) => void,
): Promise<void> {
  let progress = start;
  for (let chunkIndex = start.doneChunks; chunkIndex < job.chunks.length; chunkIndex++) {
    const rows = job.chunks[chunkIndex];
    const response = await postJson<CommitResponse>("/api/imports/commit", {
      batchId: job.batchId,
      chunkIndex,
      totalChunks: job.chunks.length,
      fileName: job.fileName,
      sourceLabel: job.settings.sourceLabel.trim(),
      columnMapping: job.mapping,
      exchangeRateUsed: job.usesExchangeRate ? job.settings.exchangeRate : undefined,
      dedupe: job.settings.dedupe,
      rows,
    });
    progress = {
      doneChunks: chunkIndex + 1,
      doneRows: progress.doneRows + rows.length,
      inserted: progress.inserted + response.inserted,
      updated: progress.updated + response.updated,
      audit: response.audit,
    };
    onProgress(progress);
  }
}
