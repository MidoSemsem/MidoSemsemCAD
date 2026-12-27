/**
 * RESOLVING WHAT THE FILE STATES (main, 2026-12-19 01:37; register C-272).
 *
 * Each parameter record in his files states an expression and carries a number beside it. Measured across 50 distinct
 * files: in 1,449 of 2,667 checkable cases the number beside the expression is NOT what the expression says - it is a
 * cache that lags (Boolean = LSC with LSC 0.5 and the stored number 0; CRM = bagCR/2 with bagCR 12.5 and the stored number
 * 12.5, which is bagCR itself). So the expression is the statement and the number is not.
 *
 * This module resolves an expression against the values declared in the same component and returns a STATE, never a
 * silent fallback:
 *   literal    - the expression is a number; that number is the value
 *   keyword    - the expression is a word his program understands (Yes, No, EdgeType, ActiveX); not a number at all
 *   resolved   - evaluated from names declared in this component
 *   unresolved - with the reason: 'unknown-name:X', 'unmodelled-function:F', or 'cycle:X'
 * A caller that needs a number must check the state first. Nothing here returns a cached number as if it were resolved.
 *
 * The formula test (tools/_readerIndependent.ts) keeps its OWN copy of this arithmetic on purpose: a test that shares the
 * implementation it is testing cannot catch that implementation being wrong.
 */

export type ResolutionState = 'literal' | 'keyword' | 'resolved' | 'stored' | 'unresolved';

/**
 * THE FILE'S OWN FUNCTION LIBRARY, AND THE BOARD IT IS DRAWN ON (main, 2026-12-19 12:43).
 *
 * His expressions call functions that live in the file's ParamTemplates stream (GlueCorr, LSCf, C90x, BCDC0x, ...) and
 * they call d() - the board thickness - and fd() - the flute. Without those the whole thickness-dependent correction
 * layer resolved to nothing and we fell back to constants. The library is read from the file, never assumed; the
 * thickness and flute come from the caller, and when the caller has none the value stays unresolved and says so.
 */
import type { MaterialEnv } from './paramTemplates';
export type { MaterialEnv };

export interface Resolution {
  state: ResolutionState;
  /** The value the expression states, or null when the state is not literal/resolved. */
  value: number | null;
  /** Why it could not be resolved; empty for literal, keyword and resolved. */
  reason: string;
}

const FUNCS: Record<string, (a: number[]) => number> = {
  sin: (a) => Math.sin((a[0] * Math.PI) / 180),
  cos: (a) => Math.cos((a[0] * Math.PI) / 180),
  tan: (a) => Math.tan((a[0] * Math.PI) / 180),
  asin: (a) => (Math.asin(a[0]) * 180) / Math.PI,
  acos: (a) => (Math.acos(a[0]) * 180) / Math.PI,
  atan: (a) => (Math.atan(a[0]) * 180) / Math.PI,
  sqrt: (a) => Math.sqrt(a[0]),
  abs: (a) => Math.abs(a[0]),
  min: (a) => Math.min(...a),
  max: (a) => Math.max(...a),
  round: (a) => Math.round(a[0]),
  // SWITCH AND IF ARE HIS, AND THE READER DID NOT HAVE THEM (C-327, 2026-12-19). The engine's evaluator has carried
  // them since C-157 but the reader's own resolver did not, so every parameter written with switch(...) - the whole
  // correction layer, and every flute table in ParamTemplates - came back unmodelled. Semantics match the engine's:
  // switch picks the pair whose threshold the argument is nearest to, and if1..ifN picks the first branch the argument
  // falls under. Kept in step with formulaEval.callBuiltin deliberately; a divergence would show as two values for one
  // parameter, which is what this reader exists to prevent.
  switch: (a) => {
    if (a.length < 5 || (a.length - 1) % 2 !== 0) throw new Error('switch-args');
    const arg = a[0];
    const es: number[] = [], rs: number[] = [];
    for (let i = 1; i + 1 < a.length; i += 2) { es.push(a[i]); rs.push(a[i + 1]); }
    if (arg <= (es[0] + es[1]) / 2) return rs[0];
    for (let i = 1; i + 1 < es.length; i++) if (arg <= (es[i] + es[i + 1]) / 2) return rs[i];
    return rs[rs.length - 1];
  },
  if: (a) => {
    if (a.length !== 4) throw new Error('if-args');
    const [e1, arg, e2, r] = a;
    return arg > e1 && arg <= e2 ? r : 0;
  },
};

export const EXPRESSION_KEYWORDS = new Set(['YES', 'NO', 'EDGETYPE', 'ACTIVEX', 'CUTTING', 'CREASING', 'NORMAL', 'AXES', 'FLAT']);

/** Tokens the expression uses that are neither numbers nor function calls: the names it depends on. */
export function expressionNames(expr: string): string[] {
  const out = new Set<string>();
  for (const m of expr.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
    const name = m[0];
    if (FUNCS[name.toLowerCase()]) continue;
    out.add(name);
  }
  return [...out];
}

/**
 * Resolve one expression against a lookup that returns the DECLARED expression of a name (not its stored number), so a
 * chain of expressions resolves through to literals. Cycles are detected and named rather than recursed into.
 */
export function resolveExpression(expr: string, lookup: (name: string) => string | undefined, material?: MaterialEnv): Resolution {
  // Names bound by a library call's formal parameters, innermost last. A formal parameter shadows a drawing parameter of
  // the same spelling (d is both his thickness and GlueCorr's argument), which is the point of binding by name.
  const bound: Array<Map<string, number>> = [];
  let libDepth = 0;
  const boundGet = (n: string): number | undefined => {
    for (let i = bound.length - 1; i >= 0; i--) { const v = bound[i].get(n.toUpperCase()); if (v !== undefined) return v; }
    return undefined;
  };
  const text = String(expr ?? '').trim();
  // No expression at all: the record states nothing but its number, so the number is the only statement there is. That is
  // not a failure and must not be counted as one.
  if (!text) return { state: 'stored', value: null, reason: 'no-expression-stated' };
  if (/^-?\d+(\.\d+)?$/.test(text)) return { state: 'literal', value: Number(text), reason: '' };
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(text) && EXPRESSION_KEYWORDS.has(text.toUpperCase())) return { state: 'keyword', value: null, reason: '' };

  let failed: string | null = null;
  const stack: string[] = [];
  // ifN(a, e1..eN, r0..rN): the first threshold a falls under picks its result.
  const funcOf = (n: string): ((a: number[]) => number) | undefined => {
    const direct = FUNCS[n];
    if (direct) return direct;
    const m = /^if([0-9]+)$/.exec(n);
    if (!m) return undefined;
    const k = Number(m[1]);
    return (a) => {
      if (a.length !== 1 + (k + 1) + (k + 2)) throw new Error('ifN-args');
      const arg = a[0];
      const es = a.slice(1, 2 + k);
      const rs = a.slice(2 + k);
      if (arg <= es[0]) return rs[0];
      for (let i = 1; i < es.length; i++) if (arg <= es[i]) return rs[i];
      return rs[rs.length - 1];
    };
  };

  const valueOf = (name: string): number => {
    const up = name.toUpperCase();
    const b = boundGet(up);
    if (b !== undefined) return b;
    // d() and fd(): the board the drawing is built on. Never a guess - absent means unresolved.
    if (up === 'D') { if (material?.thickness === undefined) { failed = 'no-thickness:d'; throw new Error('nothick'); } return material.thickness; }
    if (up === 'FD') { if (material?.flute === undefined) { failed = 'no-flute:fd'; throw new Error('noflute'); } return material.flute; }
    const sym = (material?.symbols ?? {})[up];
    if (sym !== undefined) return sym;
    if (stack.some((s) => s === up)) { failed = `cycle:${name}`; throw new Error('cycle'); }
    // A keyword used as a dependency (EdgeType, Yes, No, ActiveX) is not a missing parameter: the expression depends on
    // something the program knows and we do not model. Naming that separately stops the keyword list from looking like
    // 400 missing records.
    if (EXPRESSION_KEYWORDS.has(up)) { failed = `keyword-dependency:${name}`; throw new Error('keyword'); }
    const declared = lookup(name);
    if (declared === undefined) { failed = `unknown-name:${name}`; throw new Error('unknown'); }
    // A name that IS declared but states no expression is not an unreadable expression: it exists and says nothing, which
    // is a different fact and a different fix. Before this it fell through to 'unparsable-expression' and made a bare
    // reference to B look like broken text.
    if (String(declared).trim() === '') { failed = `declares-no-expression:${name}`; throw new Error('noexpr'); }
    stack.push(up);
    const r = resolveExpressionInner(declared);
    stack.pop();
    if (r.value === null) { failed = r.reason || `unknown-name:${name}`; throw new Error('inner'); }
    return r.value;
  };

  const resolveExpressionInner = (e: string): Resolution => {
    const t = String(e ?? '').trim();
    if (/^-?\d+(\.\d+)?$/.test(t)) return { state: 'literal', value: Number(t), reason: '' };
    return evalText(t);
  };

  const evalText = (t: string): Resolution => {
    try {
      const v = parse(t);
      return { state: 'resolved', value: v, reason: '' };
    } catch {
      return { state: 'unresolved', value: null, reason: failed ?? 'unparsable-expression' };
    }
  };

  // recursive-descent over the text; names resolve through valueOf
  const parse = (t: string): number => {
    let i = 0;
    const toks: { k: string; v: string }[] = [];
    while (i < t.length) {
      const c = t[i];
      if (c === ' ') { i++; continue; }
      if (/[0-9.]/.test(c)) {
        let j = i;
        while (j < t.length && /[0-9.]/.test(t[j])) j++;
        // A number followed immediately by letters is a NAME, not a number: his files carry names like 3DViewCreasing.
        // Before this, every such expression came back 'unparsable' and 1,801 definitions were reported as broken text
        // when the text was fine and our tokenizer was not.
        if (j < t.length && /[A-Za-z_]/.test(t[j])) {
          while (j < t.length && /[A-Za-z0-9_]/.test(t[j])) j++;
          toks.push({ k: 'name', v: t.slice(i, j) });
          i = j;
          continue;
        }
        toks.push({ k: 'num', v: t.slice(i, j) });
        i = j;
        continue;
      }
      if (/[A-Za-z_]/.test(c)) { let j = i; while (j < t.length && /[A-Za-z0-9_]/.test(t[j])) j++; toks.push({ k: 'name', v: t.slice(i, j) }); i = j; continue; }
      // '#' PREFIXES A NAME: his expressions carry #CT1, PH/2-#bagCR, #TTW-2. Before this the tokenizer rejected the
      // character and every such expression was reported 'unparsable' - 1,777 definitions labelled as broken text when the
      // text was fine. '#' states that the value is taken literally from that name, so it is dropped here and the name
      // resolves the same way; what it marks is kept in the reason when the name cannot be found.
      if (c === '#') { i++; continue; }
      if ('+-*/^'.includes(c)) { toks.push({ k: 'op', v: c }); i++; continue; }
      if (c === '(') { toks.push({ k: 'lp', v: c }); i++; continue; }
      if (c === ')') { toks.push({ k: 'rp', v: c }); i++; continue; }
      if (c === ',') { toks.push({ k: 'comma', v: c }); i++; continue; }
      throw new Error('char');
    }
    let p = 0;
    const peek = () => toks[p];
    const expr = (): number => { let v = term(); while (peek() && peek().k === 'op' && (peek().v === '+' || peek().v === '-')) { const o = toks[p++].v; const r = term(); v = o === '+' ? v + r : v - r; } return v; };
    const term = (): number => { let v = power(); while (peek() && peek().k === 'op' && (peek().v === '*' || peek().v === '/')) { const o = toks[p++].v; const r = power(); v = o === '*' ? v * r : v / r; } return v; };
    const power = (): number => { const b = unary(); if (peek() && peek().k === 'op' && peek().v === '^') { p++; return Math.pow(b, power()); } return b; };
    const unary = (): number => { if (peek() && peek().k === 'op' && peek().v === '-') { p++; return -unary(); } if (peek() && peek().k === 'op' && peek().v === '+') { p++; return unary(); } return atom(); };
    const atom = (): number => {
      const tk = toks[p++];
      if (!tk) throw new Error('end');
      if (tk.k === 'num') return Number(tk.v);
      if (tk.k === 'lp') { const v = expr(); if (!peek() || peek().k !== 'rp') throw new Error('rp'); p++; return v; }
      if (tk.k === 'name') {
        const name = tk.v;
        const isCall = peek() && peek().k === 'lp';
        if (isCall) {
          p++;
          const args: number[] = [];
          if (peek() && peek().k !== 'rp') { args.push(expr()); while (peek() && peek().k === 'comma') { p++; args.push(expr()); } }
          if (!peek() || peek().k !== 'rp') throw new Error('rp');
          p++;
          const fn = funcOf(name.toLowerCase());
          if (fn) return fn(args);
          // A function the FILE carries, evaluated with its own expression and its formal parameters bound by name.
          const lib = material?.library?.[name.toUpperCase()];
          if (lib) {
            if (args.length !== lib.params.length) { failed = `library-arity:${name}/${args.length}`; throw new Error('arity'); }
            if (libDepth > 16) { failed = `library-depth:${name}`; throw new Error('depth'); }
            const m = new Map<string, number>();
            lib.params.forEach((pn, i) => m.set(pn.toUpperCase(), args[i]));
            bound.push(m);
            libDepth++;
            try {
              const r = resolveExpressionInner(lib.expr);
              if (r.value === null) { failed = r.reason || `library-unresolved:${name}`; throw new Error('libinner'); }
              return r.value;
            } finally { bound.pop(); libDepth--; }
          }
          // Called like a function and not one we model: name it as an unmodelled function rather than pretending it is
          // an unknown parameter, because the two lead to different fixes (one needs a function implemented, the other a
          // record found).
          // A name called as a function is either one of his parameters (d() is the board thickness) or a function we
          // do not model. The distinction is in valueOf: it knows d, fd and his parameters, and throws when it does not.
          try { return valueOf(name); } catch { failed = `unmodelled-function:${name}`; throw new Error('unmodelled'); }
        }
        return valueOf(name);
      }
      throw new Error('atom');
    };
    const v = expr();
    if (p !== toks.length) throw new Error('trailing');
    return v;
  };

  const res = evalText(text);
  return res;
}
