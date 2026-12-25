import Link from "next/link";
import { Button, buttonClass, Card, ErrorBanner, ProgressBar } from "@/components/ui";
import { formatInteger, plural } from "@/lib/format";
import type { ImportJob, ImportProgress } from "@/lib/import-client";

export function CommitStep({
  job,
  progress,
  error,
  onRetry,
  onReset,
}: {
  job: ImportJob;
  progress: ImportProgress;
  error: string | null;
  onRetry: () => void;
  onReset: () => void;
}) {
  const isDone = progress.doneChunks === job.chunks.length;
  const { audit } = progress;

  return (
    <Card>
      <h2 className="font-semibold">{isDone ? "Import complete" : error ? "Import paused" : "Importing…"}</h2>
      <p className="mt-1 mb-3 text-sm text-muted" role="status">
        {formatInteger(progress.doneRows)} of {plural(job.totalRows, "row")} saved
      </p>
      <ProgressBar value={(progress.doneRows / job.totalRows) * 100} label="Import progress" />

      {error && (
        <div className="mt-4">
          <ErrorBanner
            message={`${error} The rows saved so far are kept.`}
            action={
              <Button variant="secondary" onClick={onRetry}>
                Resume import
              </Button>
            }
          />
        </div>
      )}

      {isDone && (
        <>
          <ul className="mt-5 space-y-1 text-sm">
            <li>{plural(progress.inserted, "listing")} added</li>
            <li>{plural(progress.updated, "row")} merged into existing listings</li>
            {audit && (
              <li>
                Audit refreshed: {plural(audit.lowOutliers + audit.highOutliers, "outlier")} and{" "}
                {plural(audit.duplicateGroups, "duplicate group")} across all listings
              </li>
            )}
          </ul>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/" className={buttonClass()}>
              View dashboard
            </Link>
            <Link href="/audit" className={buttonClass("secondary")}>
              Review audit
            </Link>
            <Button variant="ghost" onClick={onReset}>
              Import another file
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
