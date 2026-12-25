"use client";

import { Check } from "lucide-react";
import { useMemo, useState } from "react";
import { CommitStep } from "@/components/import/commit-step";
import { MappingStep } from "@/components/import/mapping-step";
import { PreviewStep } from "@/components/import/preview-step";
import { UploadStep } from "@/components/import/upload-step";
import { ErrorBanner, PageHeader } from "@/components/ui";
import { errorMessage } from "@/lib/client-api";
import { autoMapColumns } from "@/lib/column-matcher";
import { parseFile, type ParsedFile } from "@/lib/file-parser";
import {
  buildPreview,
  createImportJob,
  NO_PROGRESS,
  runImportJob,
  type ImportJob,
  type ImportProgress,
  type ImportSettings,
} from "@/lib/import-client";
import type { ColumnMapping } from "@/lib/normalize";

const STEPS = ["Upload", "Map columns", "Preview", "Import"] as const;

const DEFAULT_SETTINGS: ImportSettings = {
  sourceLabel: "",
  defaultCurrency: "USD",
  exchangeRate: 3.75,
  dedupe: true,
};

function Stepper({ current }: { current: number }) {
  return (
    <ol className="mb-6 grid grid-cols-4 gap-2">
      {STEPS.map((label, index) => {
        const isDone = index < current;
        return (
          <li
            key={label}
            aria-current={index === current ? "step" : undefined}
            className={`border-t-2 pt-2 text-xs sm:text-sm ${index <= current ? "border-accent" : "border-line-strong text-muted"} ${
              index === current ? "font-medium" : ""
            }`}
          >
            <span className="flex items-center gap-1.5">
              {isDone ? <Check className="size-3.5 text-accent" aria-label="Done:" /> : <span>{index + 1}.</span>}
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function ImportWizard() {
  const [step, setStep] = useState(0);
  const [source, setSource] = useState<File | null>(null);
  const [file, setFile] = useState<ParsedFile | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [job, setJob] = useState<ImportJob | null>(null);
  const [progress, setProgress] = useState<ImportProgress>(NO_PROGRESS);
  const [commitError, setCommitError] = useState<string | null>(null);

  const preview = useMemo(
    () => (step === 2 && file ? buildPreview(file.rows, mapping, settings) : null),
    [step, file, mapping, settings],
  );

  const goTo = (next: number) => {
    setStep(next);
    window.scrollTo({ top: 0 });
  };

  const readFile = async (selected: File, sheetName?: string) => {
    setIsParsing(true);
    setParseError(null);
    try {
      const parsed = await parseFile(selected, sheetName);
      setSource(selected);
      setFile(parsed);
      setMapping(autoMapColumns(parsed.headers));
      // Another file may belong to another source, so the name has to be chosen again.
      if (!sheetName) setSettings((current) => ({ ...current, sourceLabel: "" }));
    } catch (error) {
      setParseError(`${selected.name}${sheetName ? `, sheet "${sheetName}"` : ""}: ${errorMessage(error)}`);
    } finally {
      setIsParsing(false);
    }
  };

  const run = async (target: ImportJob, start: ImportProgress) => {
    setCommitError(null);
    try {
      await runImportJob(target, start, setProgress);
    } catch (error) {
      setCommitError(errorMessage(error));
    }
  };

  const commit = () => {
    if (!file || !preview) return;
    const created = createImportJob(file.fileName, mapping, settings, preview);
    setJob(created);
    setProgress(NO_PROGRESS);
    goTo(3);
    void run(created, NO_PROGRESS);
  };

  const reset = () => {
    goTo(0);
    setSource(null);
    setFile(null);
    setMapping({});
    setJob(null);
    setProgress(NO_PROGRESS);
    setCommitError(null);
  };

  return (
    <>
      <PageHeader
        title="Import listings"
        description="Gaps are fine. Every row is imported, and anything that can't be mapped is kept with the listing."
      />
      <Stepper current={step} />

      {parseError && step === 0 && (
        <div className="mb-4">
          <ErrorBanner message={parseError} />
        </div>
      )}

      {step === 0 && (
        <UploadStep
          file={file}
          isParsing={isParsing}
          onFile={(selected) => void readFile(selected)}
          onSheet={(sheetName) => source && void readFile(source, sheetName)}
          onNext={() => goTo(1)}
        />
      )}
      {step === 1 && file && (
        <MappingStep
          file={file}
          mapping={mapping}
          settings={settings}
          onMapping={setMapping}
          onSettings={setSettings}
          onBack={() => goTo(0)}
          onNext={() => goTo(2)}
        />
      )}
      {step === 2 && preview && (
        <PreviewStep preview={preview} settings={settings} onBack={() => goTo(1)} onCommit={commit} />
      )}
      {step === 3 && job && (
        <CommitStep
          job={job}
          progress={progress}
          error={commitError}
          onRetry={() => void run(job, progress)}
          onReset={reset}
        />
      )}
    </>
  );
}
