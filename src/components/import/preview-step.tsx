import { Button, Card, DataTable, FlagBadge, ProgressBar } from "@/components/ui";
import { capitalize, formatDate, formatDecimal, formatInteger, formatPricePerM2, formatUsd, plural } from "@/lib/format";
import type { ImportPreview, ImportSettings } from "@/lib/import-client";
import type { NormalizedProperty } from "@/types/property";

const Missing = () => <span className="text-muted">–</span>;

export function PreviewStep({
  preview,
  settings,
  onBack,
  onCommit,
}: {
  preview: ImportPreview;
  settings: ImportSettings;
  onBack: () => void;
  onCommit: () => void;
}) {
  const stats = [
    { label: "Valid", value: preview.valid, hint: "Price, area, district and type" },
    { label: "Partial", value: preview.partial, hint: "Imported with gaps" },
    { label: "Missing price", value: preview.missingPrice },
    { label: "Missing area", value: preview.missingArea },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <h2 className="mb-4 font-semibold">{plural(preview.total, "row")} ready to import</h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-5">
          {stats.map(({ label, value, hint }) => (
            <div key={label}>
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="text-2xl font-semibold tracking-tight">{formatInteger(value)}</dd>
              {hint && <dd className="text-xs text-muted">{hint}</dd>}
            </div>
          ))}
          <div className="col-span-2 lg:col-span-1">
            <dt className="text-sm text-muted">Avg quality score</dt>
            <dd className="text-2xl font-semibold tracking-tight">{formatDecimal(preview.avgQualityScore)}</dd>
            <dd className="mt-1">
              <ProgressBar value={preview.avgQualityScore} label="Average quality score" />
            </dd>
          </div>
        </dl>
        {(preview.convertedFromPen > 0 || preview.repeated > 0) && (
          <ul className="mt-5 space-y-1 border-t border-line pt-4 text-sm">
            {preview.convertedFromPen > 0 && (
              <li>
                {plural(preview.convertedFromPen, "price")} converted from PEN at {settings.exchangeRate} per USD.
              </li>
            )}
            {preview.repeated > 0 && (
              <li>
                {plural(preview.repeated, "row")} will be merged into an earlier row of this file
                {settings.dedupe
                  ? ", because the external ID or the district, type, area and price match. If those are different units, go back and turn off deduplication."
                  : ", because the external ID repeats."}
              </li>
            )}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="mb-3 font-semibold">First rows after cleaning</h2>
        <DataTable<NormalizedProperty>
          caption="First rows after cleaning"
          rows={preview.sample}
          rowKey={(_row, index) => index}
          columns={[
            { header: "Title", cell: (row) => row.title ?? row.externalId ?? <Missing /> },
            { header: "District", cell: (row) => row.district ?? <Missing /> },
            { header: "Type", cell: (row) => (row.propertyType ? capitalize(row.propertyType) : <Missing />) },
            { header: "Operation", cell: (row) => (row.operation ? capitalize(row.operation) : <Missing />) },
            { header: "Price", numeric: true, cell: (row) => (row.price ? formatUsd(row.price) : <Missing />) },
            { header: "Area", numeric: true, cell: (row) => (row.areaM2 ? `${formatDecimal(row.areaM2)} m²` : <Missing />) },
            { header: "Price/m²", numeric: true, cell: (row) => (row.pricePerM2 ? formatPricePerM2(row.pricePerM2) : <Missing />) },
            { header: "Listed", cell: (row) => (row.listedAt ? formatDate(row.listedAt) : <Missing />) },
            { header: "Score", numeric: true, cell: (row) => row.quality.score },
            {
              header: "Flags",
              cell: (row) => (
                <span className="flex flex-wrap gap-1">
                  {row.quality.flags.map((flag) => (
                    <FlagBadge key={flag} flag={flag} />
                  ))}
                </span>
              ),
            },
          ]}
        />
      </Card>

      <div className="flex justify-between">
        <Button variant="secondary" onClick={onBack}>
          Back
        </Button>
        <Button onClick={onCommit}>Import {plural(preview.total, "row")}</Button>
      </div>
    </div>
  );
}
