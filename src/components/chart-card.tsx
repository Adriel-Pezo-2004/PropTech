"use client";

import { ChartBar, Table } from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button, Card, DataTable, type Column } from "@/components/ui";

export interface BarRow {
  label: string;
  value: number;
  /** Printed at the end of the bar */
  display: string;
  /** Extra figures for the tooltip and the table view */
  details: readonly { label: string; value: string }[];
}

const ROW_HEIGHT = 38;

function BarTooltip({ row, valueLabel }: { row: BarRow; valueLabel: string }) {
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2 text-sm shadow-md">
      <p className="font-medium">{row.label}</p>
      <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5">
        {[{ label: valueLabel, value: row.display }, ...row.details].map(({ label, value }) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="text-right font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Ranked horizontal bars in one hue, with a table twin so no value depends on hovering. */
export function BarChartCard({
  title,
  description,
  categoryLabel,
  valueLabel,
  rows,
  className = "",
}: {
  title: string;
  description: string;
  categoryLabel: string;
  valueLabel: string;
  rows: readonly BarRow[];
  className?: string;
}) {
  const [showTable, setShowTable] = useState(false);
  const longestLabel = Math.max(0, ...rows.map((row) => row.label.length));
  const detailColumns = (rows[0]?.details ?? []).map(
    ({ label }, index): Column<BarRow> => ({
      header: label,
      numeric: true,
      cell: (row) => row.details[index]?.value,
    }),
  );

  return (
    <Card className={className}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="mt-0.5 text-sm text-muted">{description}</p>
        </div>
        {rows.length > 0 && (
          <Button variant="ghost" className="-mt-1 -mr-2 shrink-0 px-2" onClick={() => setShowTable(!showTable)}>
            {showTable ? <ChartBar className="size-4" aria-hidden /> : <Table className="size-4" aria-hidden />}
            {showTable ? "Chart" : "Table"}
          </Button>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted">Nothing to plot for this selection.</p>
      ) : showTable ? (
        <DataTable
          caption={title}
          rows={rows}
          rowKey={(row) => row.label}
          columns={[
            { header: categoryLabel, cell: (row) => row.label },
            { header: valueLabel, numeric: true, cell: (row) => row.display },
            ...detailColumns,
          ]}
        />
      ) : (
        <ResponsiveContainer width="100%" height={rows.length * ROW_HEIGHT}>
          <BarChart
            data={[...rows]}
            layout="vertical"
            margin={{ top: 0, right: 64, bottom: 0, left: 0 }}
            title={title}
          >
            <XAxis type="number" hide domain={[0, "dataMax"]} />
            <YAxis
              type="category"
              dataKey="label"
              width={Math.min(150, longestLabel * 7.5 + 12)}
              axisLine={{ stroke: "var(--line-strong)" }}
              tickLine={false}
              tick={{ fill: "var(--ink-muted)", fontSize: 13 }}
              interval={0}
            />
            <Tooltip
              cursor={{ fill: "var(--accent-soft)", opacity: 0.5 }}
              isAnimationActive={false}
              content={({ active, payload }) => {
                const row = payload[0]?.payload as BarRow | undefined;
                return active && row ? <BarTooltip row={row} valueLabel={valueLabel} /> : null;
              }}
            />
            <Bar dataKey="value" fill="var(--accent)" barSize={18} radius={[0, 4, 4, 0]} isAnimationActive={false}>
              <LabelList dataKey="display" position="right" fill="var(--ink)" fontSize={13} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </Card>
  );
}
