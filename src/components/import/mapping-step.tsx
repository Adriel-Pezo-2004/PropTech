"use client";

import { useState } from "react";
import { Button, Card, Checkbox, Field, inputClass, Select } from "@/components/ui";
import { useApi } from "@/lib/client-api";
import { applySavedMapping, countMapped, MAPPABLE_FIELDS } from "@/lib/column-matcher";
import type { ParsedFile } from "@/lib/file-parser";
import { formatCell, formatDate, plural } from "@/lib/format";
import type { ImportSettings } from "@/lib/import-client";
import { isBlankCell, RAW_EXTRA, toKey, type ColumnMapping } from "@/lib/normalize";
import type { Currency, ImportBatchSummary } from "@/types/property";

const SAMPLE_VALUES = 3;
const SAMPLE_SCAN_ROWS = 200;

function sampleValues(file: ParsedFile, header: string): string {
  const values = file.rows
    .slice(0, SAMPLE_SCAN_ROWS)
    .map((row) => row[header])
    .filter((value) => !isBlankCell(value))
    .map(formatCell);
  return [...new Set(values)].slice(0, SAMPLE_VALUES).join(" · ");
}

function SavedMappings({
  batches: data,
  hasError,
  mapping,
  onApply,
}: {
  batches: ImportBatchSummary[] | null;
  hasError: boolean;
  mapping: ColumnMapping;
  onApply: (mapping: ColumnMapping) => void;
}) {
  const [message, setMessage] = useState<string | null>(null);

  const apply = (batchId: string) => {
    const batch = data?.find(({ id }) => id === batchId);
    if (!batch) return;
    const result = applySavedMapping(mapping, batch.columnMapping);
    onApply(result.mapping);
    setMessage(`${plural(result.matched, "column")} of ${Object.keys(mapping).length} matched "${batch.sourceLabel}".`);
  };

  const hint = hasError ? "Previous imports could not be loaded." : (message ?? undefined);
  return (
    <Field label="Load a previous mapping" hint={hint}>
      <Select value="" disabled={!data?.length} onChange={(event) => apply(event.target.value)}>
        <option value="">{data && data.length === 0 ? "No previous imports" : "Choose an import"}</option>
        {data?.map((batch) => (
          <option key={batch.id} value={batch.id}>
            {batch.sourceLabel} ({formatDate(batch.uploadedAt)})
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function MappingStep({
  file,
  mapping,
  settings,
  onMapping,
  onSettings,
  onBack,
  onNext,
}: {
  file: ParsedFile;
  mapping: ColumnMapping;
  settings: ImportSettings;
  onMapping: (mapping: ColumnMapping) => void;
  onSettings: (settings: ImportSettings) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [rateText, setRateText] = useState(String(settings.exchangeRate));
  const isRateValid = Number(rateText) > 0;

  const batches = useApi<ImportBatchSummary[]>("/api/imports/batches");
  const sourceKey = toKey(settings.sourceLabel);
  const knownSources = new Map(batches.data?.map(({ sourceLabel }) => [toKey(sourceLabel), sourceLabel]));

  const setTarget = (header: string, target: ColumnMapping[string]) => {
    // A field can come from one column only, so choosing it here releases the column that had it.
    const released = Object.entries(mapping).map(([other, current]) => [
      other,
      target !== RAW_EXTRA && current === target ? RAW_EXTRA : current,
    ]);
    onMapping({ ...Object.fromEntries(released), [header]: target });
  };

  return (
    <div className="space-y-4">
      <Card>
        <h2 className="mb-4 font-semibold">Import settings</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            label="Source name"
            hint={
              knownSources.has(sourceKey)
                ? "Used before. Listings with the same ID will be updated."
                : "Required. IDs only match within a source, so use the same name every time."
            }
          >
            <input
              className={inputClass}
              list="known-sources"
              required
              maxLength={200}
              placeholder="Agency or CRM"
              value={settings.sourceLabel}
              onChange={(event) => onSettings({ ...settings, sourceLabel: event.target.value })}
            />
            <datalist id="known-sources">
              {[...knownSources].map(([key, label]) => (
                <option key={key} value={label} />
              ))}
            </datalist>
          </Field>
          <Field label="Default currency" hint="For prices without a symbol">
            <Select
              value={settings.defaultCurrency}
              onChange={(event) => onSettings({ ...settings, defaultCurrency: event.target.value as Currency })}
            >
              <option value="USD">USD</option>
              <option value="PEN">PEN</option>
            </Select>
          </Field>
          <Field
            label="Exchange rate"
            hint={isRateValid ? "PEN per 1 USD" : "Enter a number above 0, for example 3.75"}
          >
            <input
              className={inputClass}
              type="number"
              min="0"
              step="0.01"
              value={rateText}
              aria-invalid={!isRateValid}
              onChange={(event) => {
                setRateText(event.target.value);
                const rate = Number(event.target.value);
                if (rate > 0) onSettings({ ...settings, exchangeRate: rate });
              }}
            />
          </Field>
          <SavedMappings
            batches={batches.data}
            hasError={batches.error !== null}
            mapping={mapping}
            onApply={onMapping}
          />
        </div>
        <div className="mt-4">
          <Checkbox checked={settings.dedupe} onChange={(dedupe) => onSettings({ ...settings, dedupe })}>
            Deduplicate on upsert
            <span className="block text-xs text-muted">
              Rows without an external ID update a matching listing from any source (same district, type, area and price) instead of
              adding a new one.
            </span>
          </Checkbox>
        </div>
      </Card>

      <Card>
        <h2 className="font-semibold">Columns</h2>
        <p className="mb-4 text-sm text-muted">
          {countMapped(mapping)} of {plural(file.headers.length, "column")} mapped. The rest are stored as they are.
        </p>
        <ul className="divide-y divide-line">
          {file.headers.map((header) => (
            <li key={header} className="grid items-center gap-2 py-2.5 sm:grid-cols-[1fr_14rem] sm:gap-6">
              <div className="min-w-0">
                <p className="text-sm font-medium break-words">{header}</p>
                <p className="truncate text-xs text-muted">{sampleValues(file, header) || "No values"}</p>
              </div>
              <Select
                aria-label={`Field for ${header}`}
                value={mapping[header]}
                className={mapping[header] === RAW_EXTRA ? "text-muted" : ""}
                onChange={(event) => setTarget(header, event.target.value as ColumnMapping[string])}
              >
                <option value={RAW_EXTRA}>Keep in rawExtra</option>
                {MAPPABLE_FIELDS.map(({ field, label }) => (
                  <option key={field} value={field}>
                    {label}
                  </option>
                ))}
              </Select>
            </li>
          ))}
        </ul>
      </Card>

      <div className="flex justify-between">
        <Button variant="secondary" onClick={onBack}>
          Back
        </Button>
        <Button onClick={onNext} disabled={!isRateValid || !sourceKey}>
          Preview import
        </Button>
      </div>
    </div>
  );
}
