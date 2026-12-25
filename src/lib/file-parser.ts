import { autoMapColumns, countMapped } from "@/lib/column-matcher";
import { isBlankCell, type RawRow } from "@/lib/normalize";

/** Browser-side parsing: the original file never leaves the user's machine. */

export interface ParsedFile {
  fileName: string;
  sheetNames: string[];
  sheetName: string | null;
  headers: string[];
  rows: RawRow[];
}

const HEADER_SCAN_ROWS = 15;

/** Excel on Windows often saves CSV as Windows-1252, which would turn "Área" into "�rea" if read as UTF-8. */
function decodeText(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
}

/** Manual sheets often start with a title or notes, so pick the early row that looks most like headers. */
function findHeaderRow(matrix: readonly unknown[][]): number {
  let best = { index: 0, matches: 1 };
  matrix.slice(0, HEADER_SCAN_ROWS).forEach((row, index) => {
    const labels = row.filter((cell) => !isBlankCell(cell)).map(String);
    const matches = countMapped(autoMapColumns([...new Set(labels)]));
    if (matches > best.matches) best = { index, matches };
  });
  return best.index;
}

/** Column names must be unique and non-empty because rows are keyed by them. */
function buildHeaders(row: readonly unknown[], width: number): string[] {
  const seen = new Map<string, number>();
  return Array.from({ length: width }, (_, index) => {
    const cell = row[index];
    const name = isBlankCell(cell) ? `Column ${index + 1}` : String(cell).replace(/\s+/g, " ").trim();
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} (${count})`;
  });
}

function toTable(matrix: unknown[][]): Pick<ParsedFile, "headers" | "rows"> {
  const filled = matrix.filter((row) => row.some((cell) => !isBlankCell(cell)));
  if (filled.length === 0) throw new Error("This file is empty.");

  const headerIndex = findHeaderRow(filled);
  const dataRows = filled.slice(headerIndex + 1);
  if (dataRows.length === 0) throw new Error("This file has headers but no rows.");

  const width = dataRows.reduce((max, row) => Math.max(max, row.length), filled[headerIndex].length);
  const allHeaders = buildHeaders(filled[headerIndex], width);
  // Drop columns with neither a header nor a value
  const columns = allHeaders
    .map((header, index) => ({ header, index }))
    .filter(
      ({ index }) => !isBlankCell(filled[headerIndex][index]) || dataRows.some((row) => !isBlankCell(row[index])),
    );

  return {
    headers: columns.map(({ header }) => header),
    rows: dataRows.map((row) => Object.fromEntries(columns.map(({ header, index }) => [header, row[index] ?? null]))),
  };
}

async function parseCsv(file: File): Promise<ParsedFile> {
  const { default: Papa } = await import("papaparse");
  const { data } = Papa.parse<string[]>(decodeText(await file.arrayBuffer()), { skipEmptyLines: "greedy" });
  return { fileName: file.name, sheetNames: [], sheetName: null, ...toTable(data) };
}

async function parseWorkbook(file: File, requestedSheet?: string): Promise<ParsedFile> {
  const XLSX = await import("xlsx");
  let workbook;
  try {
    // UTC keeps calendar dates from shifting a day in negative-offset time zones such as Lima
    workbook = XLSX.read(await file.arrayBuffer(), { cellDates: true, UTC: true });
  } catch {
    throw new Error("This workbook could not be read. It may be damaged or password-protected.");
  }

  const toMatrix = (name: string) =>
    XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, blankrows: false, defval: null, UTC: true });
  const sheetNames = workbook.SheetNames;
  const sheetName = requestedSheet ?? sheetNames.find((name) => toMatrix(name).length > 1) ?? sheetNames[0];
  return { fileName: file.name, sheetNames, sheetName, ...toTable(toMatrix(sheetName)) };
}

export async function parseFile(file: File, sheetName?: string): Promise<ParsedFile> {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "csv") return parseCsv(file);
  if (extension === "xlsx" || extension === "xls") return parseWorkbook(file, sheetName);
  throw new Error("Unsupported file type. Use a .csv, .xlsx or .xls file.");
}
