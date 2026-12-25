"use client";

import { FileSpreadsheet } from "lucide-react";
import { useState, type DragEvent } from "react";
import { Button, Card, DataTable, Field, Select } from "@/components/ui";
import type { ParsedFile } from "@/lib/file-parser";
import { formatCell, plural } from "@/lib/format";
import type { RawRow } from "@/lib/normalize";

const PREVIEW_ROWS = 10;

export function UploadStep({
  file,
  isParsing,
  onFile,
  onSheet,
  onNext,
}: {
  file: ParsedFile | null;
  isParsing: boolean;
  onFile: (file: File) => void;
  onSheet: (sheetName: string) => void;
  onNext: () => void;
}) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
    const [dropped] = event.dataTransfer.files;
    if (dropped) onFile(dropped);
  };

  return (
    <div className="space-y-4">
      <label
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed px-6 py-12 text-center transition-colors focus-within:border-accent ${
          isDragging ? "border-accent bg-accent-soft" : "border-line-strong bg-surface hover:border-accent"
        }`}
      >
        <FileSpreadsheet className="size-7 text-accent" aria-hidden />
        <span className="font-medium">{isParsing ? "Reading file…" : "Drop a file here, or click to choose one"}</span>
        <span className="text-sm text-muted">CSV, XLSX or XLS. It is read in your browser.</span>
        <input
          type="file"
          accept=".csv,.xlsx,.xls"
          className="sr-only"
          disabled={isParsing}
          onChange={(event) => {
            const [chosen] = event.target.files ?? [];
            if (chosen) onFile(chosen);
            event.target.value = ""; // lets the same file be chosen again
          }}
        />
      </label>

      {file && (
        <Card>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-semibold break-all">{file.fileName}</h2>
              <p className="text-sm text-muted">
                {plural(file.rows.length, "row")}, {plural(file.headers.length, "column")}
              </p>
            </div>
            {file.sheetNames.length > 1 && (
              <div className="w-56">
                <Field label="Sheet">
                  <Select value={file.sheetName ?? ""} disabled={isParsing} onChange={(event) => onSheet(event.target.value)}>
                    {file.sheetNames.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}
          </div>
          <DataTable<RawRow>
            caption={`First ${Math.min(PREVIEW_ROWS, file.rows.length)} rows of ${file.fileName}`}
            rows={file.rows.slice(0, PREVIEW_ROWS)}
            rowKey={(_row, index) => index}
            columns={file.headers.map((header) => ({
              header,
              cell: (row) => <span className="block max-w-56 truncate">{formatCell(row[header])}</span>,
            }))}
          />
        </Card>
      )}

      <div className="flex justify-end">
        <Button onClick={onNext} disabled={!file || isParsing}>
          Map columns
        </Button>
      </div>
    </div>
  );
}
