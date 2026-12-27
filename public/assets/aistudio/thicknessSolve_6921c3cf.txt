/**
 * Solve a library record's board thickness from its own published values.
 *
 * The index record carries no d parameter, so a record's expressions can only be evaluated once a thickness is
 * chosen, and the catalogue's published values were computed at one. EngView's own page (Corrugated Standards
 * Library > Corrugated Specifics, read 2026-12-16) states that "The board thickness parameter (d) should be equal
 * to one of these flute parameters": flF 1, flE 1.5, flB 2, flC 3, flA 4, flEB 5, flEC 7 mm. Those seven are the
 * candidates, and a candidate counts ONLY if it reproduces every published value we can evaluate.
 *
 * THE SOLVE IS ALLOWED TO FAIL, on purpose. A record that fits none of the seven, or more than one, is reported as
 * unsolved with its candidates and is never assigned the nearest width: a guessed thickness would make the
 * catalogue reproduce itself while the number meant nothing, which is the same fault as reading an unknown
 * function as zero. Measured on the 2,721 records on 2026-12-16: 913 solve to exactly one width, 1,117 to none,
 * 645 to more than one, and 46 have nothing evaluable.
 */
import { evaluateFormula } from './formulaEval';

/** The seven standard flute widths, from the library's own page. */
export const FLUTE_WIDTHS_MM = [1, 1.5, 2, 3, 4, 5, 7] as const;

export interface ThicknessSolve {
  state: 'solved' | 'ambiguous' | 'none' | 'no-evidence';
  /** Only set when state is 'solved'. */
  widthMM?: number;
  /** Every width that reproduced all evaluable published values; empty when none did. */
  candidates: number[];
  /** How many published expressions we could evaluate at all - the evidence behind the answer. */
  evaluated: number;
  /** The published parameters that no width reproduced, so an unsolved record says why. */
  failures: Array<{ name: string; expression: string; published: number; atWidthMM: number; got: number }>;
}

type RecParam = { n: string; e?: string; v?: number };

export function solveThickness(params: RecParam[], toleranceMM = 0.51): ThicknessSolve {
  const byName = new Map<string, RecParam>(params.map((p) => [String(p.n).toUpperCase(), p]));
  const numeric = params.filter((p) => {
    const e = String(p.e ?? '').trim();
    return e.length > 0 && !/^-?\d+(\.\d+)?$/.test(e);
  });
  if (!numeric.length) return { state: 'no-evidence', candidates: [], evaluated: 0, failures: [] };
  const fits: number[] = [];
  let evaluated = 0;
  const failures: ThicknessSolve['failures'] = [];
  for (const d of FLUTE_WIDTHS_MM) {
    const env = {
      thickness: d,
      get: (name: string) => {
        const q = byName.get(name.toUpperCase());
        return q && Number.isFinite(Number(q.v)) ? Number(q.v) : undefined;
      },
    };
    let ran = 0;
    let ok = 0;
    for (const p of numeric) {
      const ev = evaluateFormula(String(p.e), env);
      // An expression we cannot evaluate is not evidence either way - unsupported functions and parameters the
      // record does not define are counted by their own instruments, never as agreement.
      if (!ev.ok) continue;
      ran++;
      if (Math.abs(ev.value - Number(p.v)) <= toleranceMM) ok++;
      else if (d === FLUTE_WIDTHS_MM[0]) failures.push({ name: p.n, expression: String(p.e), published: Number(p.v), atWidthMM: d, got: ev.value });
    }
    evaluated = Math.max(evaluated, ran);
    if (ran > 0 && ok === ran) fits.push(d);
  }
  if (fits.length === 1) return { state: 'solved', widthMM: fits[0], candidates: fits, evaluated, failures: [] };
  if (fits.length === 0) return { state: 'none', candidates: [], evaluated, failures };
  return { state: 'ambiguous', candidates: fits, evaluated, failures: [] };
}
