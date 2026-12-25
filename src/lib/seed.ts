import type { RawRow } from "@/lib/normalize";

/**
 * Sample data shaped like a real manual export: Spanish headers, mixed currencies
 * and formats, gaps, typos and columns the app has never heard of. It goes through
 * the same mapping and normalization as an uploaded file.
 */

export const SEED_BATCH_ID = "5eed00000000000000000001";
export const SEED_EXCHANGE_RATE = 3.75;
export const SEED_SOURCE = "Sample dataset";

export const SEED_HEADERS = [
  "Código", "Título", "Tipo", "Operación", "Distrito", "Zona", "Precio", "m2 tot", "Dormitorios", "Cocheras",
  "Estado", "Fecha captación", "Fecha cierre", "Precio cierre", "Asesor", "Antigüedad", "Observaciones",
] as const;

type SeedRow = Partial<Record<(typeof SEED_HEADERS)[number], string | number>> & RawRow;

/** Seeded generator (mulberry32), so every run produces the same listings. */
function createRandom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    between: (min: number, max: number) => min + next() * (max - min),
    integer: (min: number, max: number) => Math.floor(min + next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
  };
}

interface Market {
  /** How the district shows up in the wild */
  spellings: readonly string[];
  zones: readonly string[];
  /** Typical USD per m² */
  sale: number;
  rent: number;
}

const MARKETS = {
  miraflores: { spellings: ["Miraflores", "MIRAFLORES", " miraflores ", "Miraflores, Lima"], zones: ["Malecón", "Parque Kennedy", "Reducto"], sale: 2300, rent: 12.5 },
  sanIsidro: { spellings: ["San Isidro", "SAN ISIDRO", "san isidro"], zones: ["El Olivar", "Orrantia", "Corpac"], sale: 2450, rent: 13.5 },
  surco: { spellings: ["Surco", "Santiago de Surco", "SURCO"], zones: ["Chacarilla", "Monterrico", "Higuereta"], sale: 1720, rent: 9 },
  barranco: { spellings: ["Barranco", "barranco"], zones: ["Malecón Pazos", "Plaza Butters"], sale: 2150, rent: 12 },
  yanahuara: { spellings: ["Yanahuara", "Arequipa - Yanahuara", "YANAHUARA"], zones: ["Umacollo", "Magnopata"], sale: 1180, rent: 6 },
} satisfies Record<string, Market>;

type MarketKey = keyof typeof MARKETS;
type Kind = "departamento" | "casa" | "terreno" | "oficina" | "local";

const KIND_SPELLINGS: Record<Kind, readonly string[]> = {
  departamento: ["Departamento", "Depa", "DPTO", "departamento", "Flat"],
  casa: ["Casa", "CASA"],
  terreno: ["Terreno", "Lote"],
  oficina: ["Oficina"],
  local: ["Local comercial"],
};

const AREA_RANGE: Record<Kind, readonly [number, number]> = {
  departamento: [55, 190],
  casa: [160, 420],
  terreno: [200, 700],
  oficina: [40, 180],
  local: [35, 150],
};

const KIND_FACTOR: Record<Kind, number> = { departamento: 1, casa: 0.86, terreno: 0.8, oficina: 0.92, local: 1.2 };

/** [market, kind, operation, how many] */
const PLAN: readonly (readonly [MarketKey, Kind, "venta" | "alquiler", number])[] = [
  ["miraflores", "departamento", "venta", 12],
  ["sanIsidro", "departamento", "venta", 10],
  ["surco", "departamento", "venta", 10],
  ["barranco", "departamento", "venta", 7],
  ["yanahuara", "departamento", "venta", 7],
  ["surco", "casa", "venta", 5],
  ["yanahuara", "casa", "venta", 3],
  ["yanahuara", "terreno", "venta", 2],
  ["sanIsidro", "oficina", "venta", 2],
  ["miraflores", "local", "venta", 1],
  ["miraflores", "departamento", "alquiler", 5],
  ["sanIsidro", "oficina", "alquiler", 2],
  ["barranco", "departamento", "alquiler", 2],
];

const ADVISORS = ["Lucía Paredes", "Jorge Quispe", "Mariana Torres", "Renzo Salas"] as const;
const NOTES = ["Papeles en regla", "Dueño viaja, llamar tarde", "Acepta crédito hipotecario", "Falta partida registral"] as const;
const DAY = 86_400_000;

function formatDate(date: Date): string {
  const [year, month, day] = date.toISOString().slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

export function generateSeedRows(now: Date): SeedRow[] {
  const random = createRandom(5);
  const daysAgo = (days: number) => formatDate(new Date(now.getTime() - days * DAY));

  const formatUsd = (amount: number) =>
    random.pick([
      () => `US$ ${amount.toLocaleString("en-US")}`,
      () => `$${amount.toLocaleString("en-US")}.00`,
      () => `USD ${amount}`,
      () => amount,
    ])();
  const formatPen = (amount: number) =>
    random.pick([() => `S/ ${amount.toLocaleString("en-US")}`, () => `S/. ${amount.toLocaleString("en-US")}.00`])();

  const rows: SeedRow[] = [];
  for (const [marketKey, kind, operation, amount] of PLAN) {
    const market: Market = MARKETS[marketKey];
    for (let i = 0; i < amount; i++) {
      const index = rows.length;
      const area = random.integer(...AREA_RANGE[kind]);
      const isRent = operation === "alquiler";
      const unitPrice = (isRent ? market.rent : market.sale * KIND_FACTOR[kind]) * random.between(0.9, 1.1);
      const step = isRent ? 10 : 500;
      const usd = Math.round((unitPrice * area) / step) * step;
      const inSoles = index % 4 === 1;
      const formatPrice = (value: number) =>
        inSoles ? formatPen(Math.round(value * SEED_EXCHANGE_RATE)) : formatUsd(Math.round(value));

      const listedDaysAgo = random.integer(8, 240);
      const isClosed = listedDaysAgo > 60 && index % 5 === 0;
      const zone = random.pick(market.zones);
      const row: SeedRow = {
        Código: `DEMO-${String(index + 1).padStart(3, "0")}`,
        Título: `${kind.charAt(0).toUpperCase()}${kind.slice(1)} ${area} m² en ${zone}`,
        Tipo: random.pick(KIND_SPELLINGS[kind]),
        Operación: isRent ? random.pick(["Alquiler", "alquiler"]) : random.pick(["Venta", "VENTA"]),
        Distrito: random.pick(market.spellings),
        Zona: zone,
        Precio: formatPrice(usd),
        "m2 tot": random.pick([`${area} m²`, `${area}.00`, `${area}m2`, area]),
        Estado: isClosed ? (isRent ? "Alquilado" : "Vendido") : random.pick(["Disponible", "disponible", "Activo", "Separado"]),
        "Fecha captación": daysAgo(listedDaysAgo),
        Asesor: random.pick(ADVISORS),
        Antigüedad: random.pick(["Estreno", "5 años", "12 años", ""]),
        Observaciones: random.pick([...NOTES, ""]),
      };
      if (kind === "departamento" || kind === "casa") {
        row.Dormitorios = random.pick([random.integer(1, 4), "3 dorm"]);
        row.Cocheras = random.integer(0, 2);
      }
      if (isClosed) {
        row["Fecha cierre"] = daysAgo(random.integer(2, listedDaysAgo - 30));
        row["Precio cierre"] = formatPrice(usd * random.between(0.91, 0.99));
      }
      rows.push(row);
    }
  }

  // Gaps a real export would have. Row indexes are 0-based.
  rows[2].Precio = "Consultar";
  rows[8].Precio = "";
  rows[27].Precio = "A tratar";
  rows[50].Precio = "";
  rows[5]["m2 tot"] = "";
  rows[18]["m2 tot"] = "por confirmar";
  rows[36]["m2 tot"] = "";
  rows[14].Distrito = "";
  rows[41].Distrito = "";
  rows[23].Tipo = "";
  rows[30].Operación = "";
  for (const index of [7, 16, 25, 33, 44, 59]) rows[index].Estado = "";
  for (const index of [3, 11, 19, 28, 38, 47, 54, 63]) rows[index]["Fecha captación"] = "";
  rows[21]["Fecha captación"] = "31/02/2025";

  // Typing mistakes that make price/m² absurd
  const setOutlier = (index: number, area: number, price: string) => {
    rows[index]["m2 tot"] = area;
    rows[index].Precio = price;
    rows[index].Título = `Departamento ${area} m² (revisar precio)`;
    delete rows[index]["Fecha cierre"];
    delete rows[index]["Precio cierre"];
    rows[index].Estado = "Disponible";
  };
  setOutlier(4, 85, "US$ 1,950,000"); // Miraflores, one zero too many
  setOutlier(13, 120, "US$ 29,000"); // San Isidro, one zero missing
  setOutlier(26, 95, "USD 890000"); // Surco
  setOutlier(42, 110, "$13,500.00"); // Yanahuara

  // The same property captured twice by different advisors
  const addDuplicate = (index: number, title: string) => {
    const source = rows[index];
    rows.push({
      ...source,
      Código: `DEMO-${String(rows.length + 1).padStart(3, "0")}`,
      Título: title,
      Asesor: ADVISORS.find((advisor) => advisor !== source.Asesor),
      Observaciones: "Captación compartida",
    });
  };
  addDuplicate(6, "Lindo depa en Miraflores - oportunidad");
  addDuplicate(17, "Flat San Isidro excelente ubicación");
  addDuplicate(35, "Depa con vista en Barranco");

  return rows;
}
