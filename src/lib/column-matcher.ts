import { RAW_EXTRA, toKey, type ColumnMapping, type MappableField } from "@/lib/normalize";

export const MAPPABLE_FIELDS: readonly { field: MappableField; label: string }[] = [
  { field: "price", label: "Price" },
  { field: "areaM2", label: "Area (m²)" },
  { field: "district", label: "District" },
  { field: "propertyType", label: "Property type" },
  { field: "operation", label: "Operation" },
  { field: "status", label: "Status" },
  { field: "listedAt", label: "Listed date" },
  { field: "closedAt", label: "Closed date" },
  { field: "closePrice", label: "Close price" },
  { field: "externalId", label: "External ID" },
  { field: "title", label: "Title" },
  { field: "zone", label: "Zone / neighborhood" },
  { field: "bedrooms", label: "Bedrooms" },
  { field: "parkingSpaces", label: "Parking spaces" },
  { field: "currencyOriginal", label: "Currency" },
  { field: "advisor", label: "Advisor" },
];

interface MatchRule {
  field: MappableField;
  keywords: readonly string[];
  /** Below 1 for generic words that should lose to a more specific match in the same header. */
  weight?: number;
}

const RULES: readonly MatchRule[] = [
  { field: "closePrice", keywords: ["precio cierre", "valor cierre", "monto cierre", "precio final", "close price", "closing price", "sold price"] },
  { field: "price", keywords: ["precio", "valor", "price", "usd", "monto", "importe"] },
  { field: "areaM2", keywords: ["area", "m2", "mt2", "mts2", "metraje", "superficie", "metros cuadrados", "sqm"] },
  { field: "district", keywords: ["distrito", "district"] },
  { field: "district", keywords: ["ubicacion", "zona", "location"], weight: 0.6 },
  { field: "zone", keywords: ["zona", "zone", "urbanizacion", "barrio", "neighborhood", "sector"], weight: 0.5 },
  { field: "operation", keywords: ["operacion", "operation", "modalidad", "transaccion"] },
  { field: "propertyType", keywords: ["tipo", "inmueble", "property type", "tipo inmueble", "tipo propiedad", "type"], weight: 0.9 },
  { field: "status", keywords: ["estado", "status", "situacion"] },
  { field: "closedAt", keywords: ["fecha cierre", "fecha venta", "closed at", "close date", "closing date", "sold at"] },
  { field: "listedAt", keywords: ["fecha captacion", "listed at", "fecha ingreso", "fecha publicacion", "fecha alta", "listing date", "list date"] },
  { field: "advisor", keywords: ["asesor", "asesora", "advisor", "agente", "agent", "corredor", "broker", "vendedor"] },
  { field: "bedrooms", keywords: ["dormitorios", "dormitorio", "dorm", "dorms", "habitaciones", "hab", "cuartos", "bedrooms", "beds"] },
  { field: "parkingSpaces", keywords: ["cocheras", "cochera", "estacionamientos", "estacionamiento", "parking", "garage", "garaje"] },
  { field: "currencyOriginal", keywords: ["moneda", "currency", "divisa"] },
  { field: "externalId", keywords: ["codigo", "id", "external id", "cod", "code", "ref", "referencia"], weight: 0.5 },
  { field: "title", keywords: ["titulo", "title", "nombre", "descripcion", "name"], weight: 0.4 },
];

const STOP_WORDS = new Set(["de", "del", "la", "el", "en", "of", "the"]);
const DATE_FIELDS = new Set<MappableField>(["listedAt", "closedAt"]);

function tokenize(header: string): string[] {
  const spaced = header.replace(/([a-z0-9])([A-Z][a-z])/g, "$1 $2");
  return toKey(spaced)
    .split(/[^a-z0-9]+/)
    .filter((token) => token && !STOP_WORDS.has(token));
}

/** Headers that contain a mapping keyword but mean something else. */
function isMisleading(tokens: ReadonlySet<string>): boolean {
  const has = (...words: string[]) => words.some((word) => tokens.has(word));
  const isUnitPrice = has("precio", "price", "valor", "usd", "monto") && has("m2", "mt2", "mts2", "metro", "sqm");
  const isExchangeRate = has("cambio", "exchange");
  const isPostalCode = has("postal", "zip");
  const isCondition = has("conservacion", "civil");
  return isUnitPrice || isExchangeRate || isPostalCode || isCondition;
}

function scoreHeader(header: string): { field: MappableField; score: number }[] {
  const tokens = tokenize(header);
  const tokenSet = new Set(tokens);
  if (tokens.length === 0 || isMisleading(tokenSet)) return [];
  const isDate = tokenSet.has("fecha") || tokenSet.has("date");

  return RULES.flatMap(({ field, keywords, weight = 1 }) => {
    if (isDate && !DATE_FIELDS.has(field)) return [];
    const best = Math.max(
      0,
      ...keywords.map((keyword) => {
        const words = keyword.split(" ");
        if (!words.every((word) => tokenSet.has(word))) return 0;
        const exactBonus = words.length === tokens.length ? 100 : 0;
        return (exactBonus + words.length * 100 + keyword.length) * weight;
      }),
    );
    return best > 0 ? [{ field, score: best }] : [];
  });
}

/** Suggests a target for every header. Each field is used at most once; the strongest match wins. */
export function autoMapColumns(headers: readonly string[]): ColumnMapping {
  const candidates = headers
    .flatMap((header) => scoreHeader(header).map((match) => ({ header, ...match })))
    .sort((a, b) => b.score - a.score);

  const mapping: ColumnMapping = Object.fromEntries(headers.map((header) => [header, RAW_EXTRA]));
  const usedFields = new Set<MappableField>();
  const usedHeaders = new Set<string>();
  for (const { header, field } of candidates) {
    if (usedFields.has(field) || usedHeaders.has(header)) continue;
    mapping[header] = field;
    usedFields.add(field);
    usedHeaders.add(header);
  }
  return mapping;
}

export function countMapped(mapping: ColumnMapping): number {
  return Object.values(mapping).filter((target) => target !== RAW_EXTRA).length;
}

const FIELD_NAMES = new Set<string>(MAPPABLE_FIELDS.map(({ field }) => field));

/** Applies a saved mapping to the current headers; columns it doesn't know keep their current target. */
export function applySavedMapping(
  current: ColumnMapping,
  saved: Record<string, string>,
): { mapping: ColumnMapping; matched: number } {
  const matchedHeaders = Object.keys(current).filter((header) => header in saved);
  const mapping: ColumnMapping = {};
  const used = new Set<string>();

  for (const header of matchedHeaders) {
    const target = saved[header];
    const isField = FIELD_NAMES.has(target) && !used.has(target);
    mapping[header] = isField ? (target as MappableField) : RAW_EXTRA;
    if (isField) used.add(target);
  }
  for (const [header, target] of Object.entries(current)) {
    if (header in mapping) continue;
    mapping[header] = used.has(target) ? RAW_EXTRA : target;
  }
  // Keep the file's column order
  return {
    mapping: Object.fromEntries(Object.keys(current).map((header) => [header, mapping[header]])),
    matched: matchedHeaders.length,
  };
}
