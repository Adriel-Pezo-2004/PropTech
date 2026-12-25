"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, buttonClass, Card, DataTable, EmptyState, ErrorBanner, FlagBadge, PageHeader, ProgressBar, Skeleton } from "@/components/ui";
import { errorMessage, postJson, useApi } from "@/lib/client-api";
import { MAPPABLE_FIELDS } from "@/lib/column-matcher";
import { capitalize, formatDecimal, formatInteger, formatPercent, formatPricePerM2, formatUsd, plural } from "@/lib/format";
import type { AuditRunResult, AuditSummary, DuplicateGroup, OutlierRow } from "@/types/property";

const FIELD_LABELS = new Map<string, string>(MAPPABLE_FIELDS.map(({ field, label }) => [field, label]));

function describeOrigin({ externalId, sourceLabel }: { externalId?: string; sourceLabel?: string }): string {
  return [externalId ?? "No ID", sourceLabel].filter(Boolean).join(" · ");
}

function OutliersTable({ summary }: { summary: AuditSummary }) {
  if (summary.outliers.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-muted">
        No price outliers. Groups need at least 4 listings of the same district, type and operation to be checked.
      </p>
    );
  }
  return (
    <>
      <DataTable<OutlierRow>
        caption="Price per m² outliers"
        rows={summary.outliers}
        rowKey={(row) => row.id}
        columns={[
          {
            header: "Listing",
            cell: (row) => (
              <>
                <span className="font-medium">{row.title ?? "Untitled"}</span>
                <span className="block text-xs text-muted">{describeOrigin(row)}</span>
              </>
            ),
          },
          { header: "District", cell: (row) => row.district ?? "–" },
          { header: "Type", cell: (row) => (row.propertyType ? capitalize(row.propertyType) : "–") },
          { header: "Operation", cell: (row) => (row.operation ? capitalize(row.operation) : "–") },
          { header: "Price", numeric: true, cell: (row) => (row.price ? formatUsd(row.price) : "–") },
          { header: "Area", numeric: true, cell: (row) => (row.areaM2 ? `${formatDecimal(row.areaM2)} m²` : "–") },
          {
            header: "Price/m²",
            numeric: true,
            cell: (row) => <span className="font-medium">{row.pricePerM2 ? formatPricePerM2(row.pricePerM2) : "–"}</span>,
          },
          { header: "Flag", cell: (row) => <FlagBadge flag={row.flag} /> },
        ]}
      />
      {summary.outlierCount > summary.outliers.length && (
        <p className="mt-3 text-sm text-muted">
          Showing {formatInteger(summary.outliers.length)} of {formatInteger(summary.outlierCount)}.
        </p>
      )}
    </>
  );
}

function describeFingerprint(fingerprint: string): string {
  const [district, type, area, price] = fingerprint.split("|");
  const parts = [
    district,
    type && capitalize(type),
    area && `~${area} m²`,
    price && `~${formatUsd(Number(price))}`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Identical incomplete rows";
}

function DuplicatesTable({ summary }: { summary: AuditSummary }) {
  if (summary.duplicates.length === 0) {
    return <p className="py-10 text-center text-sm text-muted">No possible duplicates found.</p>;
  }
  return (
    <DataTable<DuplicateGroup>
      caption="Possible duplicates"
      rows={summary.duplicates}
      rowKey={(row) => row.fingerprint}
      columns={[
        {
          header: "Shared characteristics",
          cell: (row) => (
            <>
              <span className="font-medium">{describeFingerprint(row.fingerprint)}</span>
              <span className="block text-xs break-all text-muted">{row.fingerprint}</span>
            </>
          ),
        },
        {
          header: "Titles",
          cell: (row) =>
            row.sampleTitles.length === 0 ? (
              "Untitled"
            ) : (
              <ul>
                {row.sampleTitles.map((title) => (
                  <li key={title}>{title}</li>
                ))}
              </ul>
            ),
        },
        {
          header: "ID and source",
          cell: (row) => (
            <ul>
              {row.records.map((record, index) => (
                <li key={index}>{describeOrigin(record)}</li>
              ))}
            </ul>
          ),
        },
        { header: "Records", numeric: true, cell: (row) => formatInteger(row.count) },
      ]}
    />
  );
}

type Tab = "outliers" | "duplicates";

export function AuditCenter() {
  const { data, error, reload } = useApi<AuditSummary>("/api/audit");
  const [tab, setTab] = useState<Tab>("outliers");
  const [run, setRun] = useState<{ isRunning: boolean; error: string | null; result: AuditRunResult | null }>({
    isRunning: false,
    error: null,
    result: null,
  });

  const rerun = async () => {
    setRun({ isRunning: true, error: null, result: null });
    try {
      const result = await postJson<AuditRunResult>("/api/audit/run");
      setRun({ isRunning: false, error: null, result });
      reload();
    } catch (failure) {
      setRun({ isRunning: false, error: errorMessage(failure), result: null });
    }
  };

  const message = run.error ?? error;
  const tabs = data
    ? ([
        ["outliers", `Outliers (${formatInteger(data.outlierCount)})`],
        ["duplicates", `Possible duplicates (${formatInteger(data.duplicateRecordCount)})`],
      ] as const)
    : [];

  return (
    <>
      <PageHeader
        title="Data quality audit"
        description="How complete your listings are, and which ones deserve a second look."
        actions={
          <Button onClick={rerun} disabled={run.isRunning || !data || data.total === 0}>
            <RefreshCw className={`size-4 ${run.isRunning ? "animate-spin" : ""}`} aria-hidden />
            {run.isRunning ? "Auditing…" : "Re-run Quality Audit"}
          </Button>
        }
      />

      {message && (
        <div className="mb-6">
          <ErrorBanner
            message={message}
            action={
              <Button variant="secondary" onClick={run.error ? rerun : reload}>
                Try again
              </Button>
            }
          />
        </div>
      )}
      <p role="status" className={run.result ? "mb-6 rounded-lg bg-accent-soft px-4 py-3 text-sm" : "sr-only"}>
        {run.result &&
          `Checked ${plural(run.result.scanned, "listing")}: ${plural(
            run.result.lowOutliers + run.result.highOutliers,
            "outlier",
          )} and ${plural(run.result.duplicateGroups, "duplicate group")}. ${plural(run.result.updated, "listing")} changed flags.`}
      </p>

      {!data && !message && (
        <div role="status" aria-label="Loading audit" className="space-y-4">
          <Skeleton className="h-64" />
          <Skeleton className="h-72" />
        </div>
      )}

      {data?.total === 0 && (
        <EmptyState
          title="Nothing to audit yet"
          actions={
            <Link href="/import" className={buttonClass()}>
              Import a file
            </Link>
          }
        >
          Import listings, or load the sample dataset from the dashboard.
        </EmptyState>
      )}

      {data && data.total > 0 && (
        <div className="space-y-4">
          <Card>
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">Field completeness</h2>
              <p className="text-sm text-muted">
                {plural(data.total, "listing")}, average quality score {formatDecimal(data.avgQualityScore)} / 100
              </p>
            </div>
            <ul className="grid gap-x-10 gap-y-3 md:grid-cols-2">
              {data.completeness.map(({ field, filled, pct }) => {
                const label = FIELD_LABELS.get(field) ?? field;
                return (
                  <li key={field} className="grid grid-cols-[8.5rem_1fr_3.5rem] items-center gap-3 text-sm">
                    <span>{label}</span>
                    <ProgressBar value={pct} label={`${label}: ${filled} of ${data.total} filled`} />
                    <span className="text-right text-muted tabular-nums">{formatPercent(pct)}</span>
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card>
            <div role="tablist" aria-label="Findings" className="mb-4 flex gap-1 border-b border-line">
              {tabs.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`tab-${id}`}
                  aria-selected={tab === id}
                  aria-controls="audit-panel"
                  onClick={() => setTab(id)}
                  className={`-mb-px border-b-2 px-3 py-2 text-sm ${
                    tab === id ? "border-accent font-medium" : "border-transparent text-muted hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div role="tabpanel" id="audit-panel" aria-labelledby={`tab-${tab}`}>
              {tab === "outliers" ? <OutliersTable summary={data} /> : <DuplicatesTable summary={data} />}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
