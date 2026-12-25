import { ArrowDown, ArrowUp, CircleAlert, Copy, Lock } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import type { QualityFlag } from "@/types/property";

export function PageHeader({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-pretty text-muted">{description}</p>
      </div>
      {actions}
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-line bg-surface p-5 ${className}`}>{children}</section>;
}

const BUTTON_STYLES = {
  primary: "bg-accent text-on-accent hover:bg-accent-strong",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-plane",
  ghost: "text-muted hover:bg-plane hover:text-ink",
} as const;

/** Shared with links that should look like buttons. */
export function buttonClass(variant: keyof typeof BUTTON_STYLES = "primary"): string {
  return `inline-flex items-center justify-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 ${BUTTON_STYLES[variant]}`;
}

export function Button({
  variant = "primary",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON_STYLES }) {
  return <button type={type} className={`${buttonClass(variant)} ${className}`} {...props} />;
}

export const inputClass =
  "w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink disabled:opacity-50";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Select({ className = "", ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${inputClass} ${className}`} {...props} />;
}

export function Checkbox({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 accent-accent"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2 w-full overflow-hidden rounded-full bg-accent-soft"
    >
      <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-lg bg-line ${className}`} />;
}

export function ErrorBanner({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-critical-soft px-4 py-3 text-sm">
      <CircleAlert className="size-4 shrink-0 text-critical" aria-hidden />
      <p className="min-w-0 flex-1">{message}</p>
      {action}
    </div>
  );
}

export function EmptyState({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <Card className="px-6 py-14 text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted">{children}</p>
      {actions && <div className="mt-6 flex flex-wrap justify-center gap-3">{actions}</div>}
    </Card>
  );
}

export function LockedCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="flex flex-col border-dashed">
      <h2 className="font-semibold">{title}</h2>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-10 text-center text-sm text-muted">
        <Lock className="size-5" aria-hidden />
        <p className="max-w-xs">{children}</p>
      </div>
    </Card>
  );
}

const FLAG_META: Record<QualityFlag, { label: string; icon: typeof ArrowUp; className: string }> = {
  HIGH_PRICE_OUTLIER: { label: "High price", icon: ArrowUp, className: "bg-critical-soft" },
  LOW_PRICE_OUTLIER: { label: "Low price", icon: ArrowDown, className: "bg-warning-soft" },
  POSSIBLE_DUPLICATE: { label: "Possible duplicate", icon: Copy, className: "bg-accent-soft" },
  MISSING_AREA: { label: "No area", icon: CircleAlert, className: "bg-plane" },
  MISSING_PRICE: { label: "No price", icon: CircleAlert, className: "bg-plane" },
};

export function FlagBadge({ flag }: { flag: QualityFlag }) {
  const { label, icon: Icon, className } = FLAG_META[flag];
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${className}`}>
      <Icon className="size-3" aria-hidden />
      {label}
    </span>
  );
}

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  numeric?: boolean;
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
}: {
  caption: string;
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string | number;
}) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={caption}>
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line-strong text-left text-xs text-muted">
            {columns.map(({ header, numeric }) => (
              <th key={header} scope="col" className={`px-3 py-2 font-medium whitespace-nowrap ${numeric ? "text-right" : ""}`}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKey(row, index)} className="border-b border-line last:border-0">
              {columns.map(({ header, cell, numeric }) => (
                <td key={header} className={`max-w-72 px-3 py-2 align-top ${numeric ? "text-right tabular-nums" : ""}`}>
                  {cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
