/**
 * THE MEANING LAYER: what a parameter name means INSIDE the component that carries it (main, 2026-12-19 01:20).
 *
 * The index answers "is this name in his files, and how widely". It cannot answer "what does it mean", because the same
 * name carries different meanings in different components of one file. In 3C-CrashLock, B is the box width where X3 = B,
 * and B is also a hypotenuse where its own record reads H/sin(alpha2) = 2.073672 - same name, same file, two rows here.
 *
 * So a meaning row is keyed by COMPONENT + NAME, never by name alone, and it carries: the value, the expression the file
 * gives, the names that expression uses (resolved inside the same component), the dimension records this name drives, and
 * the names that use it. Nothing is resolved globally, and nothing is labelled with a meaning we inferred - the row is the
 * evidence, and the meaning is what the evidence says.
 *
 * What this table does NOT claim: which line a SlopeN/AngleN/RadiusN measures. That pointer was tested and is not
 * established (id binding 33.6%), so a dimension is reported with its own value and its driver and no entity.
 */
import meaning3C from './engViewMeaning-3C-CrashLock.json';

export interface MeaningRecord {
  value: number | null;
  expression: string;
  count: number;
}

export interface MeaningRow {
  /** The name exactly as the file spells it. */
  name: string;
  /** The component this row belongs to. A name with rows in two components has two meanings, not one. */
  component: string;
  value: number | null;
  expression: string;
  /** Records for the same name after the definition, collapsed by (value, expression) with a count. */
  laterRecords: MeaningRecord[];
  /** Names this row's expression uses, resolved inside the same component. */
  uses: string[];
  /** Tokens the expression uses that this component never declares. */
  undefinedUses: string[];
  /** Dimension records this name drives, with the dimension's own value. No entity is claimed. */
  drives: { dimension: string; kind: string; value: string }[];
  /** Names whose expressions use this one. */
  usedByNames: string[];
}

export interface MeaningTable {
  file: string;
  code: string;
  components: { index: number; short: string; entities: number; arcs: number; names: number; dimensions: number }[];
  parameters: MeaningRow[];
}

export const MEANING_3C_CRASHLOCK = meaning3C as MeaningTable;

/** Every row carrying this name, across components. The B case returns more than one. */
export function meaningsOf(table: MeaningTable, name: string): MeaningRow[] {
  const key = name.trim().toUpperCase();
  return table.parameters.filter((r) => r.name.toUpperCase() === key);
}

/** The rows of one component, in file order. */
export function componentMeaning(table: MeaningTable, component: string): MeaningRow[] {
  return table.parameters.filter((r) => r.component === component);
}

/** Names whose expressions differ between components: the same name meaning different things. */
export function namesWithMoreThanOneMeaning(table: MeaningTable): string[] {
  const byName = new Map<string, Set<string>>();
  for (const r of table.parameters) {
    const k = r.name.toUpperCase();
    if (!byName.has(k)) byName.set(k, new Set());
    byName.get(k)!.add(r.expression);
  }
  return [...byName.entries()].filter(([, set]) => set.size > 1).map(([k]) => table.parameters.find((r) => r.name.toUpperCase() === k)!.name);
}
