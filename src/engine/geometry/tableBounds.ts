/**
 * His parameter table, used as the app's bounds rather than kept beside them.
 *
 * `paramTable.ts` holds his published rows with their expressions and reasons. Until now nothing in the app read
 * it, so a bound that could not fire was documentation, and documentation is not what he asked for: he asked for a
 * program that refuses a wrong number and says why. This module is the join - it resolves his table for a family at
 * the current parameters and answers, for one code, what the two ends are and what they mean in his own terms.
 *
 * Where a row's end is his stated number the source is 'G' and the message quotes his expression. Where we derived
 * it, the source says so. Nothing here invents a limit: a row with no bound returns no bound.
 */
import { PARAM_TABLES, resolveTable, tableSymbols, isOutside, type ResolvedCell, type TableRow } from './paramTable';

export interface TableBound {
  code: string;
  min?: number;
  max?: number;
  /** His expression for each end, so the field can print the rule rather than only the number. */
  minExpr?: string;
  maxExpr?: string;
  why?: string;
  source?: string;
  /**
   * C-168 (2026-12-17): THE TWO ENDS CAN CONTRADICT EACH OTHER, and that is a fact about the size, not a bug in
   * the row. Measured on raised-back-tray at A 300 / B 200: FH must be at least H+UL*LSC+1 = 121.5 and at most
   * W/2 = 100.0, so every value is refused and the field looks simply broken. It is not: the box is too tall for
   * a raised back at that depth, and the honest answer names the limit (H down to 98.5 or less) instead of
   * silently refusing. Set only when min > max.
   */
  contradiction?: string;
}

export function tableBoundsFor(boxType: string, p: any): Map<string, TableBound> {
  const out = new Map<string, TableBound>();
  const rows: TableRow[] | undefined = PARAM_TABLES[boxType];
  if (!rows) return out;
  const resolved = resolveTable(rows, p);
  const syms = tableSymbols(resolved);
  for (const row of resolved) {
    const min = row.min ? Number(row.min.value) : undefined;
    const max = row.max ? Number(row.max.value) : undefined;
    if (min === undefined && max === undefined) continue;
    const contradiction =
      Number.isFinite(min as number) && Number.isFinite(max as number) && (min as number) > (max as number)
        ? `these two bounds cannot both hold at this size: the minimum is ${(min as number).toFixed(2)} (${row.min?.text ?? 'stated'}) and the maximum is ${(max as number).toFixed(2)} (${row.max?.text ?? 'stated'}), so no value satisfies both and H would have to come down to ${(Number(p.H ?? 0) - ((min as number) - (max as number))).toFixed(2)} or less`
        : undefined;
    out.set(row.code, {
      code: row.code,
      min: Number.isFinite(min as number) ? min : undefined,
      max: Number.isFinite(max as number) ? max : undefined,
      contradiction,
      // The row's own expression text is the rule the field prints: "H+UL*LSC+1", "W/2".
      minExpr: row.min?.text,
      maxExpr: row.max?.text,
      why: row.why,
      source: row.source,
    });
  }
  void syms;
  return out;
}

export interface BoundVerdict {
  ok: boolean;
  which?: 'min' | 'max';
  limit?: number;
  /** One line in his terms: the field, the number, and the rule it breaks. */
  message?: string;
}

export function tableBoundVerdict(boxType: string, code: string, value: number, p: any, label?: string): BoundVerdict {
  const b = tableBoundsFor(boxType, p).get(code);
  if (!b || !Number.isFinite(value)) return { ok: true };
  const name = label ?? code;
  if (b.min !== undefined && value < b.min) {
    return {
      ok: false,
      which: 'min',
      limit: b.min,
      message: `${name} ${value} mm is below the least his table allows, ${b.min.toFixed(2)} mm (${b.minExpr ?? 'his table'}).`,
    };
  }
  if (b.max !== undefined && value > b.max) {
    return {
      ok: false,
      which: 'max',
      limit: b.max,
      message: `${name} ${value} mm is above the most his table allows, ${b.max.toFixed(2)} mm (${b.maxExpr ?? 'his table'}).`,
    };
  }
  return { ok: true };
}

export { isOutside, type ResolvedCell };
