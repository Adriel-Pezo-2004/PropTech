import { computeQuality, isPositive } from "@/lib/quality-rules";
import type {
  Currency,
  NormalizedProperty,
  Operation,
  PropertyFields,
  PropertyStatus,
  PropertyType,
} from "@/types/property";

/** Mapping target that keeps a column untouched. */
export const RAW_EXTRA = "rawExtra";

export type MappableField = Exclude<keyof PropertyFields, "rawExtra" | "priceOriginal">;
export type ColumnMapping = Record<string, MappableField | typeof RAW_EXTRA>;
export type RawRow = Record<string, unknown>;

export interface NormalizeOptions {
  defaultCurrency: Currency;
  /** PEN per 1 USD */
  exchangeRate: number;
}

/* ---------- Text helpers ---------- */

/** Lowercase, accent-free, single-spaced key used for every alias lookup. */
export function toKey(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function cleanText(value: unknown): string | undefined {
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  return PLACEHOLDERS.has(toKey(text)) ? undefined : text;
}

/** Things people type in a cell to say "I don't have this". */
const PLACEHOLDERS = new Set(["", "-", "--", "n/a", "na", "n.a.", "null", "undefined", "s/d", "sin dato", "#n/a", "?"]);

export function isBlankCell(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  return typeof value === "string" && value.trim() === "";
}

/* ---------- Numbers and currency ---------- */

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Resolves comma/dot ambiguity in a bare numeric token:
 * - both present: the last one is the decimal separator
 * - one kind, repeated: thousands ("1.250.000")
 * - one kind, once, followed by exactly 3 digits: thousands ("1.250", "120,000"),
 *   unless the integer part is 0 ("0.125")
 * - otherwise: decimal ("85,5")
 */
function resolveSeparators(token: string): number | undefined {
  const text = token.replace(/[' ]/g, "");
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");

  if (lastComma >= 0 && lastDot >= 0) {
    const decimal = lastComma > lastDot ? "," : ".";
    const thousands = decimal === "," ? "." : ",";
    const parts = text.split(thousands).join("").split(decimal);
    return parts.length === 2 ? Number(`${parts[0]}.${parts[1]}`) : undefined;
  }

  const separator = lastComma >= 0 ? "," : lastDot >= 0 ? "." : null;
  if (!separator) return Number(text);

  const parts = text.split(separator);
  if (parts.length > 2) {
    return parts.slice(1).every((part) => part.length === 3) ? Number(parts.join("")) : undefined;
  }
  const [whole, rest] = parts;
  const isThousands = rest.length === 3 && whole.length <= 3 && Number(whole) !== 0;
  return Number(isThousands ? whole + rest : `${whole}.${rest}`);
}

/**
 * Reads a number out of a messy cell ("US$ 1,250.50", "120 m²", "S/. 350,000").
 * Returns undefined instead of guessing when the cell holds zero or several
 * numbers ("Consultar", "100 - 120 m2").
 */
export function parseNumber(value: unknown, { magnitudes = false } = {}): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string") return undefined;

  // NFKD turns "m²" into "m2" and non-breaking spaces into plain ones.
  const text = toKey(value).replace(/(?<![a-z])m(?:ts?|etros?)?\s*\.?\s*\^?\s*2(?!\d)/g, " ");
  const tokens = [...text.matchAll(/\d+(?:[.,']\d+| \d{3}(?!\d))*/g)];
  if (tokens.length !== 1) return undefined;

  const [match] = tokens;
  let result = resolveSeparators(match[0]);
  if (result === undefined || !Number.isFinite(result)) return undefined;

  if (magnitudes) {
    const suffix = /^\s*(k|mil|mm|m|millon|millones)\b/.exec(text.slice(match.index + match[0].length))?.[1];
    if (suffix === "m") return undefined; // "250 M" means thousands to some brokers and millions to others
    if (suffix === "k" || suffix === "mil") result *= 1_000;
    else if (suffix) result *= 1_000_000;
  }

  const isNegative = /^[^\d]*-\s*$/.test(text.slice(0, match.index));
  return isNegative ? -result : result;
}

function parsePositive(value: unknown, options?: { magnitudes?: boolean }): number | undefined {
  const parsed = parseNumber(value, options);
  return isPositive(parsed) ? parsed : undefined;
}

function parseCount(value: unknown): number | undefined {
  const parsed = parseNumber(value);
  return parsed !== undefined && parsed >= 0 && parsed <= 1_000 ? parsed : undefined;
}

export function detectCurrency(value: unknown): Currency | undefined {
  if (typeof value !== "string") return undefined;
  const text = toKey(value).replace(/_/g, " ");
  const isPen = /(?<![a-z])s\s*\/|\bpen\b|\bsol(?:es)?\b/.test(text);
  const isUsd = /\$|\busd\b|\bdolar(?:es)?\b|\bdollars?\b/.test(text);
  if (isPen === isUsd) return undefined;
  return isPen ? "PEN" : "USD";
}

export function toUsd(amount: number, currency: Currency, exchangeRate: number): number {
  return currency === "PEN" ? round2(amount / exchangeRate) : round2(amount);
}

/* ---------- Dates ---------- */

const MONTHS: Record<string, number> = {
  ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7,
  ago: 8, aug: 8, set: 9, sep: 9, oct: 10, nov: 11, dic: 12, dec: 12,
};

function buildDate(year: number, month: number, day: number): Date | undefined {
  const fullYear = year < 100 ? 2000 + year : year;
  if (fullYear < 1980 || fullYear > 2100) return undefined;
  const date = new Date(Date.UTC(fullYear, month - 1, day));
  // Rejects overflow such as 31/02
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : undefined;
}

function fromExcelSerial(serial: number): Date | undefined {
  if (serial < 29_221 || serial > 73_415) return undefined; // 1980 - 2100
  const date = new Date((Math.floor(serial) - 25_569) * 86_400_000);
  return buildDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Accepts Date, Excel serials, ISO, day-first (dd/mm/yyyy) and "15 ene 2024". Day precision, UTC. */
export function parseDate(value: unknown): Date | undefined {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return undefined;
    return buildDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  }
  if (typeof value === "number") return fromExcelSerial(value);
  if (typeof value !== "string") return undefined;

  const text = toKey(value);
  if (/^\d{5}(\.\d+)?$/.test(text)) return fromExcelSerial(Number(text));

  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(text) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (iso) return buildDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const numeric = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?!\d)/.exec(text);
  if (numeric) {
    const [first, second, year] = [Number(numeric[1]), Number(numeric[2]), Number(numeric[3])];
    // Day-first is the Peruvian convention; fall back to month-first only when it cannot be day-first.
    return buildDate(year, second, first) ?? buildDate(year, first, second);
  }

  const named = /^(\d{1,2})[-/. ]+(?:de )?([a-z]{3})[a-z]*\.?[-/. ]+(?:de(?:l)? )?(\d{4}|\d{2})(?!\d)/.exec(text);
  if (named && MONTHS[named[2]]) return buildDate(Number(named[3]), MONTHS[named[2]], Number(named[1]));

  return undefined;
}

/* ---------- Categorical aliases ---------- */

const LOWERCASE_WORDS = new Set(["de", "del", "la", "las", "los", "el", "y"]);

export function titleCase(value: string): string {
  return value
    .toLocaleLowerCase("es")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((word, index) =>
      index > 0 && LOWERCASE_WORDS.has(word) ? word : word.charAt(0).toLocaleUpperCase("es") + word.slice(1),
    )
    .join(" ");
}

/** Canonical spellings, so "JESUS MARIA" and "Jesús María" land in the same group. */
const DISTRICTS = [
  "Miraflores", "San Isidro", "Surco", "Barranco", "Surquillo", "San Borja", "La Molina", "Lince", "Jesús María",
  "Magdalena del Mar", "Pueblo Libre", "San Miguel", "Chorrillos", "Breña", "La Victoria", "Cercado de Lima", "Rímac",
  "Ate", "Santa Anita", "El Agustino", "San Luis", "Los Olivos", "Independencia", "Comas", "Carabayllo",
  "Puente Piedra", "San Martín de Porres", "San Juan de Lurigancho", "San Juan de Miraflores",
  "Villa María del Triunfo", "Villa El Salvador", "Lurín", "Pachacámac", "Cieneguilla", "Chaclacayo", "Lurigancho",
  "Punta Hermosa", "Punta Negra", "San Bartolo", "Santa María del Mar", "Pucusana", "Ancón", "Santa Rosa", "Callao",
  "Bellavista", "La Perla", "La Punta", "Ventanilla", "Yanahuara", "Cayma", "Cerro Colorado", "Sachaca",
  "José Luis Bustamante y Rivero", "Paucarpata", "Mariano Melgar", "Socabaya",
];

const DISTRICT_ALIASES = new Map<string, string>([
  ...DISTRICTS.map((name): [string, string] => [toKey(name), name]),
  ["santiago de surco", "Surco"],
  ["stgo. de surco", "Surco"],
  ["magdalena", "Magdalena del Mar"],
  ["lima cercado", "Cercado de Lima"],
  ["chosica", "Lurigancho"],
  ["bustamante y rivero", "José Luis Bustamante y Rivero"],
  ["jlbyr", "José Luis Bustamante y Rivero"],
  ["smp", "San Martín de Porres"],
  ["sjl", "San Juan de Lurigancho"],
  ["sjm", "San Juan de Miraflores"],
  ["vmt", "Villa María del Triunfo"],
  ["ves", "Villa El Salvador"],
]);

export function normalizeDistrict(value: unknown): string | undefined {
  const text = cleanText(value);
  if (!text) return undefined;
  const exact = DISTRICT_ALIASES.get(toKey(text));
  if (exact) return exact;
  // "Miraflores, Lima" / "Arequipa - Yanahuara": use the part that is a known district.
  for (const segment of text.split(/[,/|()–-]/)) {
    const known = DISTRICT_ALIASES.get(toKey(segment));
    if (known) return known;
  }
  return titleCase(text);
}

type AliasRule<T> = readonly [pattern: RegExp, value: T];

function matchAlias<T>(value: unknown, rules: readonly AliasRule<T>[]): T | undefined {
  const text = cleanText(value);
  if (!text) return undefined;
  const key = toKey(text).replace(/_/g, " ");
  return rules.find(([pattern]) => pattern.test(key))?.[1];
}

const PROPERTY_TYPE_RULES: readonly AliasRule<PropertyType>[] = [
  [/\b(oficinas?|offices?|consultorio)\b/, "oficina"],
  [/\b(local(es)?|tiendas?|stores?|retail|stand)\b/, "local"],
  [/\b(terrenos?|lotes?|land|plot)\b/, "terreno"],
  [/\b(departamentos?|depas?|depto?s?|dptos?|dpto|apartamentos?|apartments?|apto|flats?|duplex|triplex|penthouse|loft|studio)\b/, "departamento"],
  [/\b(casas?|houses?|chalet|townhouse|bungalow)\b/, "casa"],
];

export function normalizePropertyType(value: unknown): PropertyType | undefined {
  if (!cleanText(value)) return undefined;
  return matchAlias(value, PROPERTY_TYPE_RULES) ?? "otro";
}

export function normalizeOperation(value: unknown): Operation | undefined {
  const text = cleanText(value);
  if (!text) return undefined;
  const key = toKey(text);
  const isRent = /\b(alquiler|alquilar|alquila|renta|rent|rental|arriendo|arrendamiento|lease)\b/.test(key);
  const isSale = /\b(venta|vender|vende|ventas|sale|sell|compra)\b/.test(key);
  if (isRent === isSale) return undefined; // unknown, or "venta / alquiler"
  return isRent ? "alquiler" : "venta";
}

const STATUS_RULES: readonly AliasRule<PropertyStatus>[] = [
  [/\b(no disponible|unavailable)\b/, "desconocido"],
  [/\b(vendid[oa]s?|sold)\b/, "vendido"],
  [/\b(alquilad[oa]s?|arrendad[oa]s?|rented|leased)\b/, "alquilado"],
  [/\b(reservad[oa]s?|separad[oa]s?|reserved|pending|en proceso)\b/, "reservado"],
  [/\b(disponibles?|dispo|activ[oa]s?|available|active|libre|en venta|en alquiler|publicad[oa]|for sale|for rent)\b/, "disponible"],
];

export function normalizeStatus(value: unknown): PropertyStatus | undefined {
  if (!cleanText(value)) return undefined;
  return matchAlias(value, STATUS_RULES) ?? "desconocido";
}

/* ---------- Derived values ---------- */

export function computePricePerM2(price?: number, areaM2?: number): number | undefined {
  return isPositive(price) && isPositive(areaM2) ? round2(price / areaM2) : undefined;
}

/** Small, synchronous, non-cryptographic hash (cyrb53) that runs in the browser and in Node. */
function hashText(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** JSON with sorted keys, so column order never changes the result. */
function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (inner === null || typeof inner !== "object" || Array.isArray(inner)) return inner;
    return Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  });
}

const SALE_PRICE_STEP = 5_000;
/** Monthly rents all round to 0 with the sale step, which would make every rental look identical. */
const RENT_PRICE_STEP = 50;

/**
 * district|propertyType|area rounded to 5 m²|price rounded to 5,000 USD
 *
 * When any of the four parts is missing, those parts alone no longer identify a
 * property (two listings without price or area would collide and be merged on
 * upsert), so a hash of the whole record is appended. Re-importing the same row
 * still produces the same fingerprint.
 */
export function generateFingerprint(fields: PropertyFields): string {
  const { district, propertyType, areaM2, price, operation } = fields;
  const step = operation === "alquiler" ? RENT_PRICE_STEP : SALE_PRICE_STEP;
  const base = [
    district ?? "",
    propertyType ?? "",
    isPositive(areaM2) ? Math.round(areaM2 / 5) * 5 : "",
    isPositive(price) ? Math.round(price / step) * step : "",
  ].join("|");
  const isComplete = district && propertyType && isPositive(areaM2) && isPositive(price);
  return isComplete ? base : `${base}|#${hashText(stableStringify(fields))}`;
}

export function deriveProperty(fields: PropertyFields): NormalizedProperty {
  const pricePerM2 = computePricePerM2(fields.price, fields.areaM2);
  return {
    ...fields,
    ...(pricePerM2 === undefined ? {} : { pricePerM2 }),
    fingerprint: generateFingerprint(fields),
    quality: computeQuality(fields),
  };
}

/* ---------- Row normalization ---------- */

/**
 * Turns one raw spreadsheet row into standardized fields. Never throws and never
 * drops data: unmapped columns, and mapped cells that could not be read
 * ("Consultar" in a price column), are kept verbatim in rawExtra.
 */
export function normalizeRow(row: RawRow, mapping: ColumnMapping, options: NormalizeOptions): PropertyFields {
  const rawExtra: Record<string, unknown> = {};
  const source: Partial<Record<MappableField, { header: string; value: unknown }>> = {};

  for (const [header, value] of Object.entries(row)) {
    if (isBlankCell(value)) continue;
    const target = mapping[header] ?? RAW_EXTRA;
    if (target === RAW_EXTRA || source[target]) rawExtra[header] = value;
    else source[target] = { header, value };
  }

  const read = <T>(
    field: MappableField,
    parse: (value: unknown) => T | undefined,
    isLossy: (parsed: T, value: unknown) => boolean = () => false,
  ): T | undefined => {
    const cell = source[field];
    if (!cell) return undefined;
    const parsed = parse(cell.value);
    if (parsed === undefined || isLossy(parsed, cell.value)) rawExtra[cell.header] = cell.value;
    return parsed;
  };

  const rowCurrency = read("currencyOriginal", detectCurrency);
  const currencyOf = (field: "price" | "closePrice") =>
    detectCurrency(source[field]?.value) ?? rowCurrency ?? detectCurrency(source[field]?.header);

  const parseMoney = (value: unknown) => parsePositive(value, { magnitudes: true });
  const priceOriginal = read("price", parseMoney);
  const priceCurrency = currencyOf("price") ?? options.defaultCurrency;
  const closeOriginal = read("closePrice", parseMoney);
  const closeCurrency = currencyOf("closePrice") ?? priceCurrency;

  const fields: PropertyFields = {
    externalId: read("externalId", cleanText),
    title: read("title", cleanText),
    propertyType: read("propertyType", normalizePropertyType, (parsed) => parsed === "otro"),
    operation: read("operation", normalizeOperation),
    district: read("district", normalizeDistrict, (_parsed, value) => /[,/|()–-]/.test(String(value))),
    zone: read("zone", cleanText),
    price: priceOriginal === undefined ? undefined : toUsd(priceOriginal, priceCurrency, options.exchangeRate),
    currencyOriginal: priceOriginal === undefined ? rowCurrency : priceCurrency,
    priceOriginal,
    areaM2: read("areaM2", parsePositive),
    bedrooms: read("bedrooms", parseCount),
    parkingSpaces: read("parkingSpaces", parseCount),
    status: read("status", normalizeStatus, (parsed) => parsed === "desconocido"),
    listedAt: read("listedAt", parseDate),
    closedAt: read("closedAt", parseDate),
    closePrice: closeOriginal === undefined ? undefined : toUsd(closeOriginal, closeCurrency, options.exchangeRate),
    advisor: read("advisor", cleanText),
    rawExtra,
  };

  return stripUndefined(fields);
}

export function stripUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, inner]) => inner !== undefined)) as T;
}
