/**
 * THE ENGVVIEW PARAMETER INDEX, AS A TABLE IN OUR SYSTEM (main, 2026-12-19 01:16, from his own instruction).
 *
 * His words, assembled from the 01:15 voice note: we take EngView's whole parameter index, first to last, and add it into
 * our library, so that when he hands us a box and its parameters are present we can talk in one language - because the
 * reference for each abbreviation exists, and it says where each thing goes and how he changes it.
 *
 * What this table is: every parameter name his EVD files carry, with the coverage it actually has. A name in one file out
 * of 130 and a name in all of them are different claims, and the table keeps them apart instead of printing one list.
 *
 * What this table is NOT: it is not a claim about what a name MEANS inside a box. The same name means different things in
 * different components of one file (B is the box width at X3 and a hypotenuse in its own record), so every row carries the
 * components it was seen in and the expressions it was seen with, and no row asserts a single meaning.
 *
 * Built by tools/_paramIndex.ts from the files on disk; regenerate that way rather than editing this JSON by hand.
 */
import index from './engViewParameterIndex.json';

export interface EngViewParameterRow {
  /** The name as his files spell it, most common spelling first. */
  name: string;
  /** Every spelling seen, with how many records carried it (case matters in his files: H and h are different records). */
  spellings: string[];
  /** How many of the distinct files on disk carry this name at all. */
  filesCarrying: number;
  /** filesCarrying as a percentage of the distinct files. */
  coveragePct: number;
  /** The components the name was seen in, with the file count for each, commonest first. */
  components: string[];
  /** Every record carrying this name across the corpus. */
  records: number;
  /** The expressions the name was seen with, with counts. Empty when the name never states one. */
  formulas: string[];
  /** The values the name was seen with, with counts. */
  values: string[];
  /** The dimension kinds this name drives as their driver (Slope / Angle / Radius). */
  drivesDimensions: string[];
  /** The parameter names whose expressions use this one. */
  usedBy: string[];
  /** Drawing codes the name was seen in, capped. */
  codes: string[];
}

export interface EngViewParameterIndex {
  builtFrom: { filesOnDisk: number; distinctByContent: number; duplicates: number };
  parameters: EngViewParameterRow[];
}

export const ENGVVIEW_INDEX = index as EngViewParameterIndex;

/** Look a name up the way his files spell it - case-insensitively, because the reader keys on the upper case form. */
export function engViewParameter(name: string): EngViewParameterRow | undefined {
  const key = name.trim().toUpperCase();
  return ENGVVIEW_INDEX.parameters.find((r) => r.name.toUpperCase() === key);
}

/** The names carried by at least this share of the distinct files: his universal core, as a set he can rely on. */
export function engViewCore(minCoveragePct = 90): EngViewParameterRow[] {
  return ENGVVIEW_INDEX.parameters.filter((r) => r.coveragePct >= minCoveragePct);
}
