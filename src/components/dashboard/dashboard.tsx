"use client";

import Link from "next/link";
import { useState } from "react";
import { BarChartCard, type BarRow } from "@/components/chart-card";
import { KpiStrip } from "@/components/dashboard/kpi-strip";
import {
  Button,
  buttonClass,
  Card,
  Checkbox,
  EmptyState,
  ErrorBanner,
  LockedCard,
  PageHeader,
  Select,
  Skeleton,
} from "@/components/ui";
import { errorMessage, postJson, useApi } from "@/lib/client-api";
import { capitalize, formatDecimal, formatInteger, formatPercent, formatPricePerM2, formatUsdCompact, plural } from "@/lib/format";
import type { AnalyticsOverview, Operation, PropertyType } from "@/types/property";

interface Filters {
  district: string;
  propertyType: PropertyType | "";
  operation: Operation | "";
}

const NO_FILTERS: Filters = { district: "", propertyType: "", operation: "" };
const MAX_DISTRICTS = 12;

function overviewUrl(filters: Filters, isClean: boolean): string {
  const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== ""));
  if (isClean) {
    params.set("excludeOutliers", "true");
    params.set("onlyComplete", "true");
  }
  return `/api/analytics/overview?${params}`;
}

function FilterBar({
  filters,
  onChange,
  options,
  isClean,
  onCleanChange,
}: {
  filters: Filters;
  onChange: (filters: Filters) => void;
  options: AnalyticsOverview["filterOptions"];
  isClean: boolean;
  onCleanChange: (isClean: boolean) => void;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3">
      <Select
        aria-label="District"
        className="sm:w-48"
        value={filters.district}
        onChange={(event) => onChange({ ...filters, district: event.target.value })}
      >
        <option value="">All districts</option>
        {options.districts.map((district) => (
          <option key={district}>{district}</option>
        ))}
      </Select>
      <Select
        aria-label="Property type"
        className="sm:w-44"
        value={filters.propertyType}
        onChange={(event) => onChange({ ...filters, propertyType: event.target.value as Filters["propertyType"] })}
      >
        <option value="">All types</option>
        {options.propertyTypes.map((type) => (
          <option key={type} value={type}>
            {capitalize(type)}
          </option>
        ))}
      </Select>
      <Select
        aria-label="Operation"
        className="sm:w-44"
        value={filters.operation}
        onChange={(event) => onChange({ ...filters, operation: event.target.value as Filters["operation"] })}
      >
        <option value="">All operations</option>
        {options.operations.map((operation) => (
          <option key={operation} value={operation}>
            {capitalize(operation)}
          </option>
        ))}
      </Select>
      <Checkbox checked={isClean} onChange={onCleanChange}>
        Exclude outliers &amp; incomplete data
      </Checkbox>
    </div>
  );
}

function Charts({ overview }: { overview: AnalyticsOverview }) {
  const { coverage, priceByDistrict, byPropertyType, marketVelocity, closingMargin } = overview;

  const districtRows = priceByDistrict.map(
    (row): BarRow => ({
      label: row.district,
      value: row.avgPricePerM2,
      display: formatPricePerM2(row.avgPricePerM2),
      details: [
        { label: "Min", value: formatPricePerM2(row.minPricePerM2) },
        { label: "Max", value: formatPricePerM2(row.maxPricePerM2) },
        { label: "Listings", value: formatInteger(row.listings) },
        { label: "Total value", value: formatUsdCompact(row.totalInventoryValue) },
      ],
    }),
  );
  const typeRows = byPropertyType.map(
    (row): BarRow => ({
      label: capitalize(row.propertyType),
      value: row.count,
      display: formatInteger(row.count),
      details: [
        { label: "Avg price/m²", value: row.avgPricePerM2 === null ? "–" : formatPricePerM2(row.avgPricePerM2) },
      ],
    }),
  );
  const velocityRows = marketVelocity.map(
    (row): BarRow => ({
      label: row.status ? capitalize(row.status) : "No status",
      value: row.avgDaysOnMarket,
      display: formatDecimal(row.avgDaysOnMarket),
      details: [
        { label: "Listings", value: formatInteger(row.count) },
        { label: "90 days or more", value: formatInteger(row.stagnantCount) },
      ],
    }),
  );

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <BarChartCard
        className="lg:col-span-2"
        title="Average price per m² by district"
        description={
          districtRows.length === MAX_DISTRICTS ? `USD, top ${MAX_DISTRICTS} districts` : "USD, listings with price and area"
        }
        categoryLabel="District"
        valueLabel="Avg price/m²"
        rows={districtRows}
      />
      <BarChartCard
        title="Inventory by property type"
        description="Number of listings"
        categoryLabel="Type"
        valueLabel="Listings"
        rows={typeRows}
      />
      {coverage.withListedDate === 0 ? (
        <LockedCard title="Days on market">
          Import a <code className="text-ink">listedAt</code> column to see how long listings take to move.
        </LockedCard>
      ) : (
        <BarChartCard
          title="Days on market by status"
          description={`Average days, ${plural(coverage.withListedDate, "listing")} with a listing date`}
          categoryLabel="Status"
          valueLabel="Avg days"
          rows={velocityRows}
        />
      )}
      {coverage.withCloseData > 0 && closingMargin ? (
        <Card className="lg:col-span-2">
          <h2 className="font-semibold">Closing margin</h2>
          <p className="mt-2 text-3xl font-semibold tracking-tight">
            {formatPercent(Math.abs(closingMargin.avgDiscountPct))}
          </p>
          <p className="mt-1 text-sm text-muted">
            Average {closingMargin.avgDiscountPct >= 0 ? "discount from" : "premium over"} asking price to close price,
            across {plural(closingMargin.closedCount, "closed listing")}
          </p>
        </Card>
      ) : (
        <div className="lg:col-span-2">
          <LockedCard title="Closing margin">
            Import <code className="text-ink">closedAt</code> and <code className="text-ink">closePrice</code> columns to
            compare asking and closing prices.
          </LockedCard>
        </div>
      )}
    </div>
  );
}

export function Dashboard() {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [isClean, setIsClean] = useState(false);
  const [seed, setSeed] = useState<{ isRunning: boolean; error: string | null }>({ isRunning: false, error: null });

  // The unfiltered-by-quality view always loads, so cleaning can be shown as a before/after.
  const all = useApi<AnalyticsOverview>(overviewUrl(filters, false));
  const cleaned = useApi<AnalyticsOverview>(isClean ? overviewUrl(filters, true) : null);
  const current = isClean ? cleaned : all;
  const overview = current.data ?? all.data;
  const isStale = current.isLoading || all.isLoading;

  const reload = () => {
    all.reload();
    cleaned.reload();
  };

  const loadSample = async () => {
    setSeed({ isRunning: true, error: null });
    try {
      await postJson("/api/seed");
      setSeed({ isRunning: false, error: null });
      reload();
    } catch (error) {
      setSeed({ isRunning: false, error: errorMessage(error) });
    }
  };

  const error = seed.error ?? current.error ?? all.error;
  const hasBothOperations =
    overview?.byOperation.filter(({ operation, avgPricePerM2 }) => operation && avgPricePerM2 !== null).length === 2;

  return (
    <>
      <PageHeader
        title="Market overview"
        description="Figures adapt to the fields your data has. Prices are in USD."
      />

      {error && (
        <div className="mb-6">
          <ErrorBanner
            message={error}
            action={
              <Button variant="secondary" onClick={seed.error ? loadSample : reload}>
                Try again
              </Button>
            }
          />
        </div>
      )}

      {!overview && !error && (
        <div role="status" aria-label="Loading dashboard">
          <Skeleton className="mb-6 h-10 max-w-2xl" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} className="h-32" />
            ))}
          </div>
          <Skeleton className="mt-4 h-72" />
        </div>
      )}

      {overview?.totalRecords === 0 && (
        <EmptyState
          title="No listings yet"
          actions={
            <>
              <Button onClick={loadSample} disabled={seed.isRunning}>
                {seed.isRunning ? "Loading sample…" : "Load Sample Dataset"}
              </Button>
              <Link href="/import" className={buttonClass("secondary")}>
                Import a file
              </Link>
            </>
          }
        >
          Import a CSV or Excel file, or load a sample of Peruvian listings with the gaps and mistakes real exports have.
        </EmptyState>
      )}

      {overview && overview.totalRecords > 0 && (
        <>
          <FilterBar
            filters={filters}
            onChange={setFilters}
            options={overview.filterOptions}
            isClean={isClean}
            onCleanChange={setIsClean}
          />
          <div aria-busy={isStale} className={`transition-opacity ${isStale ? "opacity-60" : ""}`}>
            {overview.coverage.total === 0 ? (
              <EmptyState
                title="No listings match"
                actions={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setFilters(NO_FILTERS);
                      setIsClean(false);
                    }}
                  >
                    Clear filters
                  </Button>
                }
              >
                Try a different district, type or operation.
              </EmptyState>
            ) : (
              <>
                <KpiStrip overview={overview} baseline={isClean && cleaned.data ? all.data : null} />
                {hasBothOperations && (
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-warning-soft px-4 py-3 text-sm">
                    <p className="min-w-0 flex-1 basis-72">
                      Prices per m² below average sales and monthly rents together. Pick one for a fair comparison.
                    </p>
                    <div className="flex gap-2">
                      <Button variant="secondary" onClick={() => setFilters({ ...filters, operation: "venta" })}>
                        Sales only
                      </Button>
                      <Button variant="secondary" onClick={() => setFilters({ ...filters, operation: "alquiler" })}>
                        Rentals only
                      </Button>
                    </div>
                  </div>
                )}
                <Charts overview={overview} />
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
