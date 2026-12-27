/**
 * THE MEANING LAYER ACROSS HIS WHOLE CORPUS (main, 2026-12-19 01:23): one aggregate row per parameter name, built from the
 * 14,766 component+name rows in /downloads/engview-meaning-all.jsonl.
 *
 * What it answers: how many files carry a name, in how many components, how many distinct MEANINGS (distinct expressions)
 * it carries, what dimension kinds it drives, which names use it, which of its uses come from a sibling component of the
 * same file (a real cross-component reference), and which are declared nowhere in the file (the program's own names).
 *
 * The live-record rule is stated in the table and is NOT universal: the definition is live where a dimension drives the
 * name (937 of 939 measured), but a derived record can read a later record of another name in the same component - the B
 * record evaluates H/sin(alpha2) against H 1.466308 and 1.900404, sin = 0.707107 exactly both times.
 */
import all from './engViewMeaningAll.json';

export interface MeaningAggregateRow {
  name: string;
  filesCarrying: number;
  components: number;
  meanings: number;
  expressions: string[];
  /** The expressions that are formulas rather than literals: what the name MEANS, as opposed to what one box set it to. */
  derivedExpressions: string[];
  drives: string[];
  uses: string[];
  usesFromSibling: string[];
  usesDeclaredNowhere: string[];
  rowsWithLaterRecords: number;
}

export interface MeaningAllTable {
  builtFrom: { filesOnDisk: number; distinctByContent: number; components: number; rows: number };
  liveRecordRule: string;
  parameters: MeaningAggregateRow[];
}

export const ENGVVIEW_MEANING_ALL = all as MeaningAllTable;

export function meaningAggregate(name: string): MeaningAggregateRow | undefined {
  const key = name.trim().toUpperCase();
  return ENGVVIEW_MEANING_ALL.parameters.find((p) => p.name.toUpperCase() === key);
}
