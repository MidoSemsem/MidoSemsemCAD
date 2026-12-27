/**
 * The file's own parameter table, evaluated in dependency order.
 *
 * C-143, 2026-12-17. The .evd reader already parses the 0x1003 records into name / formula / value
 * (src/engine/evd/evdReader.ts), and the panel that shows provenance already exists. What was missing is the
 * step between them: the formulas are never evaluated, so every expression parameter arrives with no number.
 *
 * THIS FILE DOES NOT EVALUATE EXPRESSIONS ITSELF. src/engine/evd/formulaEval.ts already does that, with the
 * vendor's own semantics (if1/if2/switch, degrees for the trig functions, d() as the thickness). A second
 * evaluator with its own reading of the same language is exactly how two numbers start disagreeing, so this
 * module only does what that one does not: walk the table in dependency order, feed each formula the numbers
 * already resolved, and name what cannot be resolved.
 *
 * Two rules, both the user's:
 *  - Do not invent a constant. d(), the board thickness, is NOT in the parameter table; the file keeps it at
 *    materialInfo/thickness (measured on 57601 = 0.5). It is read from there or not at all.
 *  - An expression we cannot reduce is NAMED, never approximated. No silent fallback, no identity stub.
 *
 * Measured on EVF11201 / dbId 57601, 2026-12-17: 38 declared (22 literals, 16 expressions), 33 resolve,
 * 6 named gaps (GLC needs GlueCorr(), LSC needs LSCf(), CB needs if2() with 3 arguments, Yes is used as a
 * value but never declared, UL falls with Yes, DFH falls with UL and LSC).
 */

import type { EvdParam } from './evdReader';
import { evaluateFormula } from './formulaEval';

export type ParamValueSource = 'file' | 'computed' | 'literal';

export interface ParamGap {
  name: string;
  reason: string;
}

export interface ParamEvalResult {
  /** Every parameter that resolved to a finite number, by upper-case name. */
  values: Record<string, number>;
  /** Every parameter that did not, with the reason, one entry per name, in the file's own order. */
  gaps: ParamGap[];
  /** The thickness the file states, or null when it states none. Never a default. */
  thickness: number | null;
  /**
   * Where each resolved number came from. 'file' = the value the file itself carries, which WINS over any
   * formula we could evaluate (C-160, 2026-12-17); 'computed' = our evaluation of the file's expression, our
   * fallback and labelled as such; 'literal' = a number written in the formula.
   */
  sources: Record<string, ParamValueSource>;
  /** How many of the declared parameters are plain literals. */
  literalCount: number;
  /** How many state an expression. */
  expressionCount: number;
}

const LITERAL = /^-?\d+(\.\d+)?$/;

/** The reason a formula did not resolve, in words that name the construct. */
function reasonFor(
  result: Exclude<ReturnType<typeof evaluateFormula>, { ok: true }>,
  missing: string[],
  formula: string
): string {
  if (missing.length) return `needs ${Array.from(new Set(missing)).join(', ')}`;
  switch (result.reason) {
    case 'unsupported': {
      // The evaluator reports the name lower-cased; the file's own spelling is what gets named here.
      const low = result.construct.toLowerCase();
      const calls = Array.from(formula.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)).map((m) => m[1]);
      const hit = calls.find((c) => low.includes(c.toLowerCase()));
      return `needs ${hit ? `${hit}()` : result.construct}`;
    }
    case 'unknown-parameter': return `needs ${result.construct}`;
    case 'thickness-unscoped': return 'needs d(): the file states no board thickness';
    case 'declined-other-drawing': return `declined: ${result.construct} names another drawing's thickness, which one file cannot answer`;
    default: return `would not parse: ${result.construct.slice(0, 60)}`;
  }
}

/**
 * Evaluate the table. `thickness` is the file's own materialInfo/thickness; when it is null, d() does not
 * resolve and the parameters that need it are named as gaps.
 */
export function evaluateEvdParams(
  params: EvdParam[],
  thickness: number | null,
  /** The file's own function library and symbols (C-328). Absent means his functions stay unsupported, as before. */
  material?: { library?: import('./paramTemplates').FunctionLibrary; symbols?: Record<string, number> }
): ParamEvalResult {
  const byName = new Map<string, EvdParam>();
  for (const p of params) {
    const key = p.name.replace(/^\./, '').toUpperCase();
    const held = byName.get(key);
    if (!held) { byName.set(key, p); continue; }
    // A definition is the record that states an expression; a later empty record is not a definition.
    if (String(held.formula ?? '').trim() === '' && String(p.formula ?? '').trim() !== '') byName.set(key, p);
  }

  const values: Record<string, number> = {};
  const sources: Record<string, ParamValueSource> = {};
  const gaps: ParamGap[] = [];
  const gapByName = new Map<string, string>();
  const inFlight = new Set<string>();
  const assumedValues = new Set<string>();

  const addGap = (name: string, reason: string) => {
    if (!gapByName.has(name)) { gapByName.set(name, reason); gaps.push({ name, reason }); }
  };

  const resolve = (nameRaw: string): number | null => {
    const name = nameRaw.replace(/^\./, '').toUpperCase();
    if (name in values) return values[name];
    const p = byName.get(name);
    if (!p) return null;
    if (inFlight.has(name)) return null;
    inFlight.add(name);

    const formula = String(p.formula ?? '').trim();
    const stored = typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : null;
    if (formula === '') {
      inFlight.delete(name);
      // C-151 (2026-12-17): an empty formula with a stored ZERO is a gap, never the number zero. On
      // toplock-crash-bottom this made B resolve to 0, and the crash-lock built a plausible 296.0 x 223.5
      // blank from it against the file's own 405.5 x 311.5. A record with nothing in it has not said zero;
      // it has said nothing.
      if (stored === null || stored === 0) {
        addGap(name, 'the record states no formula and no value, so this parameter has not been given a number');
        return null;
      }
      values[name] = stored;
      sources[name] = 'file';
      return stored;
    }
    if (LITERAL.test(formula)) {
      const v = Number(formula);
      values[name] = v;
      sources[name] = 'literal';
      inFlight.delete(name);
      return v;
    }

    // C-160 (2026-12-17): THE FILE'S OWN NUMBER WINS. A record that states an expression usually also carries
    // the value that expression produced in EngView, and that value is his. Until now we evaluated the formula
    // and ignored the stored number, so our reading of the language outranked his result - which is how a
    // builtin can silently stand in for a per-file body we cannot see. The exports carry no function bodies at
    // all, so a stored number is the only per-file evidence there is. Fail closed the other way: compute only
    // when the file states no number, and label that number ours.
    if (stored !== null) {
      values[name] = stored;
      sources[name] = 'file';
      inFlight.delete(name);
      return stored;
    }

    // Bare names the formula uses: resolve them first, so the evaluator receives numbers and not names.
    const missing: string[] = [];
    const ids = Array.from(formula.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*(\()?/g));
    for (const m of ids) {
      const id = m[1];
      if (m[2]) continue; // a call: the evaluator owns the function
      if (id.toUpperCase() === 'PI') continue;
      // A member of an enum table the file itself states (Flat 1, Chamfer 2, LineExt 3) is a VALUE, not a missing
      // parameter: his switch(EdgeType, Flat, 0, Chamfer, d(), ...) is written with the member names.
      if (material?.symbols?.[id.toUpperCase()] !== undefined) continue;
      if (byName.has(id.toUpperCase())) {
        if (resolve(id) === null) missing.push(id);
      } else {
        // A bare name the file never declares is a value the file assumes (Yes on 57601). Recorded under its
        // own name - not turned into a number, and not dropped.
        missing.push(id);
        if (!assumedValues.has(id)) {
          assumedValues.add(id);
          addGap(id, 'used as a value but never declared in the file');
        }
      }
    }

    const result = evaluateFormula(formula, {
      get: (n) => {
        const v = values[n.replace(/^\./, '').toUpperCase()];
        return v === undefined ? undefined : v;
      },
      thickness: thickness ?? undefined,
      library: material?.library,
      symbols: material?.symbols,
    });
    inFlight.delete(name);
    if (result.ok && missing.length === 0) { values[name] = result.value; sources[name] = 'computed'; return result.value; }
    addGap(name, reasonFor(result.ok ? { ok: false, reason: 'syntax', construct: formula } : result, missing, formula));
    return null;
  };

  for (const key of byName.keys()) resolve(key);

  // C-153 (2026-12-17): THE INVARIANT. Every declared name ends in exactly one of values or gaps.
  // Measured failure that put this here: DyT = #DxT came back with neither a value nor a gap, so a
  // parameter that had not been resolved looked like one that did not exist. A resolve that returns
  // null without recording why is now impossible to leave behind, because this sweep names it.
  for (const key of byName.keys()) {
    if (!(key in values) && !gapByName.has(key)) {
      addGap(key, 'not resolved: the evaluator returned no value and no reason for it');
    }
  }

  const literalCount = params.filter((p) => LITERAL.test(String(p.formula ?? '').trim())).length;
  return {
    values,
    gaps,
    sources,
    thickness,
    literalCount,
    expressionCount: params.length - literalCount,
  };
}

/**
 * The table as the panel shows it: the file's own number where the file states one, the resolved number
 * where it states an expression, and null where the parameter is a named gap. Nothing is filled in.
 */
export function tableWithResolvedValues(params: EvdParam[], result: ParamEvalResult): EvdParam[] {
  return params.map((p) => {
    const key = p.name.replace(/^\./, '').toUpperCase();
    const resolved = result.values[key];
    if (result.gaps.some((g) => g.name === key)) return { name: p.name, formula: p.formula, value: null };
    if (resolved !== undefined) return { name: p.name, formula: p.formula, value: Math.round(resolved * 1e6) / 1e6 };
    return p;
  });
}
