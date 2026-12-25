import { Lock } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Card, ProgressBar } from "@/components/ui";
import { formatDecimal, formatInteger, formatPricePerM2, plural } from "@/lib/format";
import type { AnalyticsOverview, Operation } from "@/types/property";

function Kpi({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <Card>
      <h2 className="text-sm text-muted">{label}</h2>
      <p className="mt-1 text-3xl font-semibold tracking-tight">{value}</p>
      <div className="mt-2 text-sm text-muted">{children}</div>
    </Card>
  );
}

interface HeadlinePrice {
  value: number | null;
  operation?: Operation;
  /** Average rent, when sales and rentals are both in view */
  rent?: number;
}

/** Never blends sale prices with monthly rents: when both are present, sales lead and rent is shown apart. */
export function getHeadlinePrice({ byOperation, coverage }: AnalyticsOverview): HeadlinePrice {
  const averageOf = (operation: Operation) =>
    byOperation.find((slice) => slice.operation === operation)?.avgPricePerM2 ?? undefined;
  const sale = averageOf("venta");
  const rent = averageOf("alquiler");
  if (sale !== undefined) return { value: sale, operation: "venta", rent };
  if (rent !== undefined) return { value: rent, operation: "alquiler" };
  return { value: coverage.avgPricePerM2 };
}

/** Sold and rented listings are off the market, so a long time on it no longer makes them stagnant. */
function countStagnant({ marketVelocity }: AnalyticsOverview): number {
  return marketVelocity
    .filter(({ status }) => status !== "vendido" && status !== "alquilado")
    .reduce((sum, { stagnantCount }) => sum + stagnantCount, 0);
}

export function KpiStrip({ overview, baseline }: { overview: AnalyticsOverview; baseline: AnalyticsOverview | null }) {
  const { coverage } = overview;
  const price = getHeadlinePrice(overview);
  const before = baseline ? getHeadlinePrice(baseline).value : null;
  const shift = price.value !== null && before !== null ? price.value - before : null;
  const removed = baseline ? baseline.coverage.total - coverage.total : 0;

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Kpi label="Total listings" value={formatInteger(coverage.total)}>
        {baseline ? (
          <p>{plural(removed, "listing")} left out by cleaning</p>
        ) : (
          <p>
            {formatInteger(coverage.usablePriceM2)} with price and area ·{" "}
            <Link href="/audit" className="underline underline-offset-2 hover:text-ink">
              {plural(coverage.outlierCount, "outlier")}
            </Link>
          </p>
        )}
      </Kpi>

      <Kpi
        label="Avg quality score"
        value={
          <>
            {formatDecimal(coverage.avgQualityScore)}
            <span className="text-base font-normal text-muted"> / 100</span>
          </>
        }
      >
        <ProgressBar value={coverage.avgQualityScore} label="Average quality score" />
      </Kpi>

      <Kpi
        label={price.operation === "alquiler" ? "Avg rent/m² per month" : "Avg price/m²"}
        value={price.value === null ? "–" : formatPricePerM2(price.value)}
      >
        {price.value === null && <p>Needs listings with both price and area.</p>}
        {shift !== null && before !== null && (
          <p>
            {Math.abs(shift) < 0.005
              ? "Same as with all data"
              : `${shift > 0 ? "+" : "−"}${formatPricePerM2(Math.abs(shift))} vs ${formatPricePerM2(before)} with all data`}
          </p>
        )}
        {price.rent !== undefined && <p>Sales only. Rentals: {formatPricePerM2(price.rent)}/m² per month</p>}
      </Kpi>

      {coverage.withListedDate === 0 ? (
        <Card className="border-dashed">
          <h2 className="text-sm text-muted">Stagnant listings</h2>
          <p className="mt-3 flex items-start gap-2 text-sm text-muted">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Import <code className="text-ink">listedAt</code> column to unlock DOM metrics
            </span>
          </p>
        </Card>
      ) : (
        <Kpi label="Stagnant listings" value={formatInteger(countStagnant(overview))}>
          <p>Unsold after 90 days or more</p>
        </Kpi>
      )}
    </div>
  );
}
