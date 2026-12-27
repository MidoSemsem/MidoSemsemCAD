/**
 * Compact lookup client for the EngView Standards Library parameter database
 * (2,673 designs, 87,884 parameter rows with formulas, groups, min/max bounds, units & descriptions).
 *
 * Loads /data/engview-library-params.json on demand and caches it in memory.
 */

export interface LibrarySiteParamRow {
  name: string;
  expression: string;
  value: number | null;
  min: number | null;
  max: number | null;
  group: string;
  unit: string;
  description: string;
}

export interface LibrarySiteDesign {
  code: string;
  name: string;
  family: string;
  params: LibrarySiteParamRow[];
}

interface CompactDb {
  version: number;
  stats: {
    designCount: number;
    familyCount: number;
    totalRows: number;
    formulaRows: number;
    boundedRows: number;
  };
  families: string[];
  groups: string[];
  units: string[];
  descs: string[];
  designs: Record<
    string,
    {
      f: number;
      n: string;
      p: Array<[string, string, number | null, number | null, number | null, number, number, number]>;
    }
  >;
}

let cachedDb: CompactDb | null = null;
let inflight: Promise<CompactDb | null> | null = null;

export async function loadLibrarySiteParamsDb(url = '/data/engview-library-params.json'): Promise<CompactDb | null> {
  if (cachedDb) return cachedDb;
  if (inflight) return inflight;
  inflight = fetch(url)
    .then((res) => (res.ok ? (res.json() as Promise<CompactDb>) : null))
    .then((db) => {
      cachedDb = db;
      return db;
    })
    .catch(() => null);
  return inflight;
}

export function getDesignSiteParams(db: CompactDb | null, designCode: string): LibrarySiteDesign | null {
  if (!db || !designCode) return null;
  const entry = db.designs[designCode] ?? db.designs[designCode.trim()];
  if (!entry) return null;
  return {
    code: designCode,
    name: entry.n,
    family: db.families[entry.f] ?? '',
    params: entry.p.map(([name, expression, value, min, max, gIdx, uIdx, dIdx]) => ({
      name,
      expression,
      value,
      min,
      max,
      group: db.groups[gIdx] ?? '',
      unit: db.units[uIdx] ?? 'mm',
      description: db.descs[dIdx] ?? '',
    })),
  };
}
