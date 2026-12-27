import { ordinalForWord } from './wordParams';
import { FLUTE_HEIGHT_MM, GLUE_FLAP_WIDTH_BY_FLUTE, type FluteType } from '../geometry/flute';
import type { FunctionLibrary } from './paramTemplates';
/**
 * The formula language of the drawings, built from the published manual rather than from our notes.
 *
 * Documented behaviour this follows (Prinect Package Designer / EngView 21.10 online help):
 *   - operators: + - * / with = != < <= > >= and || && for logical; names are NOT case-sensitive
 *   - IF(E1, Arg, E2, R): the argument sits in the middle; returns R when E1 < Arg <= E2, otherwise 0
 *   - IFn(Arg, E1 ... En+1, R1 ... Rn+2): n+1 expressions cut n+2 intervals, the first and last endless
 *   - SWITCH(Arg, E1, R1, E2, R2 ...): bands are cut at the MIDPOINTS between the listed expressions
 *   - d() is the material thickness: the drawing's in a local parameter, the project's in a global one
 *
 * A construct this evaluator does not cover is reported by name, never guessed at.
 */
export interface FormulaEnv {
  get(name: string): number | undefined;
  thickness?: number;
  /**
   * THE FLUTE HEIGHT, for fd() (main, 2026-12-19 00:19). fd() is not a function to invent: the flute is a TYPE and its
   * height comes from the vendor's own ladder (geometry/flute.ts, FLUTE_HEIGHT_MM), measured from the ParamTemplates inside
   * the .evd files. The caller passes the height of the flute the drawing carries, or nothing - and nothing is a REFUSAL,
   * never a default, because a default flute height silently moves every derived number in the box.
   */
  fd?: number;
  /**
   * THE MAIN (GLOBAL) TABLE'S VALUE FOR A NAME, for `#` (measured 2026-12-19 02:55). Across his 70 files, of 673 `#`
   * occurrences in the simple `#NAME op constant` shape, 645 resolve to a value that exists in the MAIN table and only 28 to
   * nothing - so `#NAME` means the global record, NOT whatever the component happens to carry under that name. Without this
   * lookup, `#` has no meaning and the expression must refuse.
   */
  getGlobal?(name: string): number | undefined;
  /**
   * HIS OWN FUNCTION LIBRARY, FROM THE FILE'S ParamTemplates STREAM (C-328, 2026-12-19 12:48). GlueCorr, LSCf, C90x,
   * BCDC0x and the rest of the correction layer are not builtins of ours and were not builtins of his either: each file
   * carries the ones it calls, with the expression beside the name. A name the file does not carry stays unsupported and
   * says so, exactly as before.
   */
  library?: FunctionLibrary;
  /** The symbols his library switches on (dtID, fdX, flF ...). Absent means a symbol is an unknown parameter. */
  symbols?: Record<string, number>;
}

export type FormulaResult =
  | { ok: true; value: number }
  | { ok: false; reason: 'unsupported'; construct: string }
  /** A construct the manual defines that we decline because the file alone cannot answer it - see d(Drawing). */
  | { ok: false; reason: 'declined-other-drawing'; construct: string }
  | { ok: false; reason: 'unknown-parameter'; construct: string }
  | { ok: false; reason: 'syntax'; construct: string }
  | { ok: false; reason: 'thickness-unscoped'; construct: string };

type Tok = { kind: 'num' | 'id' | 'op'; text: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      out.push({ kind: 'num', text: src.slice(i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      out.push({ kind: 'id', text: src.slice(i, j) });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '!=' || two === '<>' || two === '&&' || two === '||') {
      out.push({ kind: 'op', text: two }); i += 2; continue;
    }
    if ('+-*/()=<>,'.includes(c)) { out.push({ kind: 'op', text: c }); i++; continue; }
    // A SEMICOLON IS NOT A COMMA (main, 2026-12-19 00:34). It used to be coerced to ',', which is a silent guess about what a
    // character means. It now refuses and names itself.
    if (c === ';') throw new Error("unexpected character ';' - not implemented");
    // C-152 (2026-12-17): a leading # marks a PARAMETER REFERENCE. Measured on toplock-crash-bottom:
    // CL=#TTW-1, CLPH=#AX2/2, CB=#AX2/10, TH=#VTO*2-GL, TG1=(#AX1-(2*#TO+#N1*#TL))/(#N1-1), and both
    // TTW and DxT exist as parameters in that same file. The marker carries no arithmetic of its own, so
    // dropping it leaves the name for the identifier rule below; an unknown name still fails loudly.
    // `#` IS NOT DROPPED ANY MORE (main, 2026-12-19 00:34). C-152 decided it was a parameter-reference marker and dropped it;
    // dropping it changes WHICH value a name resolves to (his file: SBH1 = "#AX2/2" stored 51.50 implies L2 = 103.00, while
    // AX2 resolves to 160 = L1), so the character carries meaning we have not established. It refuses, naming itself, until
    // the meaning is measured. A wrong number is worse than a refusal.
    // `#` IS A MARKER WE HAVE NOW MEASURED (see FormulaEnv.getGlobal): it makes the parser read the name that follows from the
    // MAIN table. It is kept as a token rather than dropped, so the meaning is explicit in the expression instead of implied.
    if (c === '#') { out.push({ kind: 'op', text: '#' }); i++; continue; }
    throw new Error('unexpected character ' + c);
  }
  return out;
}

/**
 * Selection entries and their values, as the library's own help page states them (EngView, Corrugated Standards
 * Library > Corrugated Specifics, read 2026-12-16). These are named constants in the parameter template, not
 * functions: the page gives the value of each entry and no formula anywhere.
 */
export const SELECTION_ENTRIES: Record<string, number> = {
  // Flutes group: the standard board widths, in mm.
  flf: 1, fle: 1.5, flb: 2, flc: 3, fla: 4, fleb: 5, flec: 7,
  // Flute Direction group.
  fdx: 0, fdy: 90,
  // Dimension Type group: inside, outside, score-to-score.
  dtid: -1, dtod: 1, dtss: 0,
};

export class Unsupported extends Error { constructor(public construct: string) { super('unsupported ' + construct); } }
export class UnknownParam extends Error { constructor(public construct: string) { super('unknown parameter ' + construct); } }
export class Unscoped extends Error { constructor(public construct: string) { super('unscoped ' + construct); } }
/**
 * d(Drawing) is a documented construct we decline. EngView's own page (Package Designer 21.10, "Using material
 * thickness in parameter formulas and dimension expressions", read 2026-12-16) states that d() with a name in the
 * brackets "extract[s] the thickness of a concrete drawing in a project", e.g. WrapW = Wss + d(Box) + d(). So it is
 * not an unknown function and not a syntax error - it needs another drawing's thickness, which a single .evd does not
 * carry. Declining it keeps it out of the unsupported count (it is not unsupported) without inventing a value.
 */
export class DeclinedOtherDrawing extends Error { constructor(public construct: string) { super('declined ' + construct); } }

class Parser {
  private p = 0;
  constructor(private toks: Tok[], private env: FormulaEnv) {}
  private peek(): Tok | undefined { return this.toks[this.p]; }
  private eat(text?: string): Tok {
    const t = this.toks[this.p];
    if (!t) throw new Error('unexpected end');
    if (text && t.text !== text) throw new Error('expected ' + text);
    this.p++;
    return t;
  }
  private isOp(text: string): boolean { const t = this.peek(); return !!t && t.kind === 'op' && t.text === text; }
  parse(): number {
    const v = this.or();
    if (this.p < this.toks.length) throw new Error('trailing ' + this.peek()!.text);
    return v;
  }
  private or(): number {
    let v = this.and();
    while (this.isOp('||')) { this.eat(); const r = this.and(); v = v !== 0 || r !== 0 ? 1 : 0; }
    return v;
  }
  private and(): number {
    let v = this.cmp();
    while (this.isOp('&&')) { this.eat(); const r = this.cmp(); v = v !== 0 && r !== 0 ? 1 : 0; }
    return v;
  }
  private cmp(): number {
    const v = this.add();
    const t = this.peek();
    if (t && t.kind === 'op' && ['=', '!=', '<>', '<', '<=', '>', '>='].includes(t.text)) {
      this.eat();
      const r = this.add();
      if (t.text === '=') return v === r ? 1 : 0;
      if (t.text === '!=' || t.text === '<>') return v !== r ? 1 : 0;
      if (t.text === '<') return v < r ? 1 : 0;
      if (t.text === '<=') return v <= r ? 1 : 0;
      if (t.text === '>') return v > r ? 1 : 0;
      return v >= r ? 1 : 0;
    }
    return v;
  }
  private add(): number {
    let v = this.mul();
    for (;;) {
      if (this.isOp('+')) { this.eat(); v += this.mul(); }
      else if (this.isOp('-')) { this.eat(); v -= this.mul(); }
      else return v;
    }
  }
  private mul(): number {
    let v = this.unary();
    for (;;) {
      if (this.isOp('*')) { this.eat(); v *= this.unary(); }
      else if (this.isOp('/')) { this.eat(); v /= this.unary(); }
      else return v;
    }
  }
  private unary(): number {
    if (this.isOp('-')) { this.eat(); return -this.unary(); }
    if (this.isOp('+')) { this.eat(); return this.unary(); }
    return this.primary();
  }
  private args(): number[] {
    this.eat('(');
    const out: number[] = [];
    if (this.isOp(')')) { this.eat(); return out; }
    out.push(this.or());
    while (this.isOp(',')) { this.eat(); out.push(this.or()); }
    this.eat(')');
    return out;
  }
  private primary(): number {
    // `#NAME` - THE GLOBAL RECORD, measured rather than assumed. If the caller cannot supply the global table the expression
    // refuses; it never falls back to the component's own value of the same name, which is how a wrong number was produced.
    if (this.isOp('#')) {
      this.eat();
      const id = this.peek();
      if (!id || id.kind !== 'id') throw new Error("'#' must be followed by a parameter name");
      this.eat();
      if (!this.env.getGlobal) throw new UnknownParam('#' + id.text);
      const g = this.env.getGlobal(id.text);
      if (g === undefined) throw new UnknownParam('#' + id.text);
      return g;
    }
    const t = this.peek();
    if (!t) throw new Error('unexpected end');
    if (t.kind === 'num') { this.eat(); return Number(t.text); }
    if (t.kind === 'id') {
      this.eat();
      const name = t.text.toLowerCase();
      if (this.isOp('(')) {
        if (name === 'fd') {
          const raw: string[] = [];
          this.eat('(');
          while (!this.isOp(')')) { raw.push(this.eat().text); if (this.isOp(',')) this.eat(); }
          this.eat(')');
          if (raw.length > 0) throw new DeclinedOtherDrawing('fd(' + raw.join(',') + ')');
          if (this.env.fd === undefined) throw new Unscoped('fd()');
          return this.env.fd;
        }
        if (name === 'd') {
          const raw: string[] = [];
          this.eat('(');
          while (!this.isOp(')')) { raw.push(this.eat().text); if (this.isOp(',')) this.eat(); }
          this.eat(')');
          if (raw.length > 0) throw new DeclinedOtherDrawing('d(' + raw.join(',') + ')');
          if (this.env.thickness === undefined) throw new Unscoped('d()');
          return this.env.thickness;
        }
        // pi() IS A CALL IN HIS FORMULAS, NOT A NAME (2026-12-19 12:20): he writes (2*pi()*ArcR)/(360/gama) and
        // (180-TFA1)*pi()*FR1/180. It takes no arguments, and it is the only constant his library ever writes in call
        // form besides d() and fd() - of 1,394 names, exactly those three.
        if (name === 'pi') {
          this.eat('(');
          this.eat(')');
          return Math.PI;
        }
        // A FUNCTION THE FILE CARRIES IS EVALUATED FROM ITS OWN EXPRESSION, with the formal parameters bound by name.
        // The library wins over a builtin of the same name: his file states what his function does.
        const libFn = this.env.library?.[name.toUpperCase()];
        if (libFn) {
          const args = this.args();
          if (args.length !== libFn.params.length) throw new Unsupported('library ' + name + '/' + args.length + ' args');
          const bound = new Map<string, number>();
          libFn.params.forEach((pn, i) => bound.set(pn.toUpperCase(), args[i]));
          const inner: FormulaEnv = {
            ...this.env,
            get: (n: string) => { const b = bound.get(n.toUpperCase()); return b !== undefined ? b : this.env.get(n); },
          };
          const r = evaluateFormula(libFn.expr, inner);
          if (!r.ok) throw new Unsupported('library ' + name + ': ' + r.reason + ' ' + r.construct);
          return r.value;
        }
        return callBuiltin(name, this.args());
      }
      let v = this.env.get(name);
      // A symbol his library switches on is a value of the drawing's own vocabulary, not a missing parameter.
      if (v === undefined) v = this.env.symbols?.[name.toUpperCase()];
      if (v === undefined) {
        // A boolean parameter's published expression is a WORD, not a number: the index carries UL as "Yes" and
        // that is its statement of the value, not a reference to a parameter called Yes. Measured 2026-12-16,
        // 3 of the 428 shared parameters are written this way and each was being reported as an unknown
        // parameter. A parameter that really is named Yes still wins, because the lookup above runs first.
        const word = name.trim();
        // EdgeType IS AN ENUM, SETTLED FROM THE CORPUS (2026-12-19 01:35). "Flat" is not a boolean spelled as a word: it is
        // a VALUE of the parameter EdgeType - 341 entries say Flat, 17 say Chamfer, and EdgeType1 says Flat 3 more. The
        // booleans are a different set entirely (UL Yes/No 1501/95, CrashLockTongue, GlueArea, UseGlueCuts, ...). So these
        // two words are members of a closed enum, and the ordinals below are OUR INTERNAL codes used only to compare inside
        // switch() - they are not a claim about any number EngView stores, and nothing may read them as one.
        // ONE MECHANISM, NOT ELEVEN SPECIAL CASES (main, 2026-12-19 00:23): the closed sets are declared in wordParams.ts and
        // this is the single place an expression's bare word is resolved against them.
        const declared = ordinalForWord(word);
        if (declared !== undefined) return declared;
        if (word === 'yes' || word === 'true') return 1;
        if (word === 'no' || word === 'false') return 0;
        // Selection entries are named constants, and the library's own help page states their values verbatim
        // (EngView, Corrugated Standards Library > Corrugated Specifics, read 2026-12-16): the Flutes group
        // "flF=1 (flute F), flE=1.5 (flute E), flB=2 (flute B), flC=3 (flute C), flA=4 (flute F), flEB=5 (flute EB),
        // flEC=7 (flute EC)"; the Flute Direction group "fdX=0 (parallel to the Ox axis) and fdY=90"; the Dimension
        // Type group "dtID=-1, dtOD=1, dtSS=0". An expression that is just one of these names is that number, and
        // the parameter lookup above still wins for anything the drawing itself defines. No function BODY is taken
        // from this page - it gives values, not formulas.
        const sel = SELECTION_ENTRIES[word];
        if (sel !== undefined) return sel;
        throw new UnknownParam(t.text);
      }
      return v;
    }
    if (t.text === '(') { this.eat(); const v = this.or(); this.eat(')'); return v; }
    throw new Error('unexpected ' + t.text);
  }
}

function callBuiltin(name: string, a: number[]): number {
  const n = name.toLowerCase();
  const m = /^if([0-9]+)$/.exec(n);
  if (m) {
    const k = Number(m[1]);
    if (a.length !== 1 + (k + 1) + (k + 2)) throw new Unsupported(name + '/' + a.length + ' args');
    const arg = a[0];
    const es = a.slice(1, 2 + k);
    const rs = a.slice(2 + k);
    if (arg <= es[0]) return rs[0];
    for (let i = 1; i < es.length; i++) if (arg <= es[i]) return rs[i];
    return rs[rs.length - 1];
  }
  // C-157 (2026-12-17): LSCf(d) is d rounded to the nearest half millimetre. Measured across the 2,721
  // library records: d 0.5 -> 0.5 (1,050 files), d 0.9 -> 1.0 (8), d 1.5 -> 1.5 (401), d 3.0 -> 3.0 (64),
  // and ONE file at d 3.0 -> 1.5, recorded here as an outlier rather than averaged away.
  if (n === 'lscf') { if (a.length !== 1) throw new Unsupported('lscf/' + a.length); return Math.round(a[0] * 2) / 2; }
  if (n === 'if') {
    if (a.length !== 4) throw new Unsupported('if/' + a.length + ' args');
    const e1 = a[0], arg = a[1], e2 = a[2], r = a[3];
    return arg > e1 && arg <= e2 ? r : 0;
  }
  if (n === 'switch') {
    // switch(Arg, E1, R1, ... En, Rn): one argument plus pairs, so the count is odd.
    if (a.length < 5 || (a.length - 1) % 2 !== 0) throw new Unsupported('switch/' + a.length + ' args');
    const arg = a[0];
    const es: number[] = [], rs: number[] = [];
    for (let i = 1; i + 1 < a.length; i += 2) { es.push(a[i]); rs.push(a[i + 1]); }
    if (arg <= (es[0] + es[1]) / 2) return rs[0];
    for (let i = 1; i + 1 < es.length; i++) if (arg <= (es[i] + es[i + 1]) / 2) return rs[i];
    return rs[rs.length - 1];
  }
  const one = (f: (x: number) => number) => { if (a.length !== 1) throw new Unsupported(n + '/' + a.length); return f(a[0]); };
  // Angles are in degrees: his files store atan(TPH/DxTB1) = 45 and atan(H/DX) = 71.565, which is degrees.
  if (n === 'sin') return one((x) => Math.sin(x * Math.PI / 180));
  if (n === 'cos') return one((x) => Math.cos(x * Math.PI / 180));
  if (n === 'tan') return one((x) => Math.tan(x * Math.PI / 180));
  if (n === 'asin') return one((x) => Math.asin(x) * 180 / Math.PI);
  if (n === 'acos') return one((x) => Math.acos(x) * 180 / Math.PI);
  if (n === 'atan') return one((x) => Math.atan(x) * 180 / Math.PI);
  if (n === 'log') return one(Math.log);
  if (n === 'log10') return one(Math.log10);
  if (n === 'ln') return one(Math.log);
  if (n === 'exp') return one(Math.exp);
  if (n === 'sqrt') return one(Math.sqrt);
  if (n === 'abs') return one(Math.abs);
  if (n === 'round') return one((x) => Math.round(x));
  if (n === 'roundup') return one(Math.ceil);
  if (n === 'rounddown') return one(Math.floor);
  if (n === 'fmod') { if (a.length !== 2) throw new Unsupported('fmod/' + a.length); return a[0] % a[1]; }
  if (n === 'argmin') { let k = 0; for (let i = 1; i < a.length; i++) if (a[i] < a[k]) k = i; return k + 1; }
  if (n === 'floor') return one(Math.floor);
  if (n === 'ceil') return one(Math.ceil);
  if (n === 'int') return one(Math.trunc);
  if (n === 'min') return Math.min.apply(null, a);
  if (n === 'max') return Math.max.apply(null, a);
  if (n === 'pow') { if (a.length !== 2) throw new Unsupported('pow/' + a.length); return Math.pow(a[0], a[1]); }
  /**
   * ENGVVIEW'S CORRECTION FUNCTIONS, FROM HIS OWN FILES (2026-12-19 01:05). Every body below is the body the material
   * extracted from his .evd files states, and each names its source. Nothing here is inferred from how one expression
   * happens to use a function.
   *
   * THE FINDING THAT MAKES THE NEXT HUNDRED FUNCTIONS CHEAP: C90x and C90y are not twelve independent functions - they are
   * four leaves plus one switch. C90x/C90y call I90x/I90y and O90x/O90y; those call PCI90/CCI90 (each d/2) and
   * PCO90/CCO90 (each d - the inside value). switch() is already syntax here, so the whole 90-degree correction family is
   * six small bodies over one construct.
   */
  const leaf = (n2: string, x: number) => (n2 === 'pci90' || n2 === 'cci90' ? x / 2 : x - x / 2);
  if (n === 'pci90' || n === 'cci90' || n === 'pco90' || n === 'cco90') {
    // PCI90 d -> d/2 and CCI90 d -> d/2; PCO90 d -> d-PCI90(d) and CCO90 d -> d-CCI90(d). The outside pair is computed as
    // written, not simplified to d/2, because the citation is the definition and a later table may change one and not the
    // other. Source: EVD-FUNCTION-TABLE-CORRUGATED-2026-12-17 (name / args / body / description).
    if (a.length !== 1) throw new Unsupported(n + '/' + a.length);
    return leaf(n, a[0]);
  }
  if (n === 'i90x' || n === 'i90y' || n === 'o90x' || n === 'o90y') {
    // I90y(d,FD) = switch(FD, fdX, CCI90(d), fdY, PCI90(d)); I90x(d,FD) = switch(FD, fdX, PCI90(d), fdY, CCI90(d));
    // O90y(d,FD) = switch(FD, fdX, CCO90(d), fdY, PCO90(d)); O90x(d,FD) = switch(FD, fdX, PCO90(d), fdY, CCO90(d)).
    // Source: EVD-FUNCTIONS-2026-12-17 (extracted from 24 of his .evd files).
    if (a.length !== 2) throw new Unsupported(n + '/' + a.length);
    const [dd, FD] = a;
    const onX = n.endsWith('x');
    const inside = n.startsWith('i');
    const whenX = inside ? (onX ? 'pci90' : 'cci90') : (onX ? 'pco90' : 'cco90');
    const whenY = inside ? (onX ? 'cci90' : 'pci90') : (onX ? 'cco90' : 'pco90');
    if (FD === SELECTION_ENTRIES.fdx) return leaf(whenX, dd);
    if (FD === SELECTION_ENTRIES.fdy) return leaf(whenY, dd);
    throw new Unsupported(n + '/FD=' + FD);
  }
  if (n === 'c90x' || n === 'c90y') {
    // C90y(d,FD,DT) = switch(DT, dtID, I90y(d,FD), dtSS, 0, dtOD, -O90y(d,FD)); C90x is the same with x.
    // Source: EVD-FUNCTIONS-2026-12-17.
    if (a.length !== 3) throw new Unsupported(n + '/' + a.length);
    const [dd, FD, DT] = a;
    const onX = n.endsWith('x');
    const iVal = FD === SELECTION_ENTRIES.fdx ? leaf(onX ? 'pci90' : 'cci90', dd)
      : FD === SELECTION_ENTRIES.fdy ? leaf(onX ? 'cci90' : 'pci90', dd) : NaN;
    const oVal = FD === SELECTION_ENTRIES.fdx ? leaf(onX ? 'pco90' : 'cco90', dd)
      : FD === SELECTION_ENTRIES.fdy ? leaf(onX ? 'cco90' : 'pco90', dd) : NaN;
    if (!Number.isFinite(iVal) || !Number.isFinite(oVal)) throw new Unsupported(n + '/FD=' + FD);
    if (DT === SELECTION_ENTRIES.dtid) return iVal;
    if (DT === SELECTION_ENTRIES.dtss) return 0;
    if (DT === SELECTION_ENTRIES.dtod) return -oVal;
    throw new Unsupported(n + '/DT=' + DT);
  }
  if (n === 'lc') {
    // LC(d,DT,ILN,OLN) = switch(DT, dtID, ILN*d, dtSS, 0, dtOD, -OLN*d) - "Layer correction".
    // Source: EVD-FUNCTION-TABLE-CORRUGATED-2026-12-17. NOTE: glwidth() and gluecorr() are deliberately NOT here - one
    // needs the flute type as an input rather than a copied ladder, and the other has two conflicting definitions in his
    // own material and is waiting on his answer.
    if (a.length !== 4) throw new Unsupported('lc/' + a.length);
    const [dd, DT, ILN, OLN] = a;
    if (DT === SELECTION_ENTRIES.dtid) return ILN * dd;
    if (DT === SELECTION_ENTRIES.dtss) return 0;
    if (DT === SELECTION_ENTRIES.dtod) return -OLN * dd;
    throw new Unsupported('lc/DT=' + DT);
  }
  if (n === 'glwidth') {
    // GLWidth(d) = switch(d, flF,25, flE,25, flB1,25, flB,30, flC,30, flEB,30, flA,35, flEC,35, flBC,40, flBCB,50, flACC,70)
    // - "Glue flap width", EVD-FUNCTION-TABLE-CORRUGATED. The switch is over the ARGUMENT, and every call site in the
    // catalogue passes d() - the board thickness - which is why the selection entries are the standard BOARD WIDTHS
    // (flE = 1.5, flB = 3, flC = 4 ...). So the type is identified by matching the argument against the height table, and
    // the ladder is READ from geometry/flute.ts rather than copied here, as main required. No match is a refusal.
    if (a.length !== 1) throw new Unsupported('glwidth/' + a.length);
    const dd = a[0];
    const type = (Object.keys(FLUTE_HEIGHT_MM) as FluteType[]).find((k) => Math.abs(FLUTE_HEIGHT_MM[k] - dd) <= 0.01);
    if (!type) throw new Unscoped('glwidth(d=' + dd + ')');
    return GLUE_FLAP_WIDTH_BY_FLUTE[type];
  }
  if (n === 'gluecorr') {
    // GlueCorr(d) = d - "Correction because of the glue flap", from EVD-FUNCTION-TABLE-FOLDING. Mido decided 2026-12-19
    // 00:22 that the folding table's body is his definition and that the corrugated table's 0 is wrong; that row has been
    // struck in the extracted table with the decision recorded beside it. It is the identity, and that is not a guess: it
    // is his answer to the conflict, quoted in the map.
    if (a.length !== 1) throw new Unsupported('gluecorr/' + a.length);
    return a[0];
  }
  if (n === 'thdc' || n === 'dxt') {
    // THDC(d) = 1.5*d, DxT(d) = d/2. Source: EVD-FUNCTIONS-2026-12-17.
    if (a.length !== 1) throw new Unsupported(n + '/' + a.length);
    return n === 'thdc' ? 1.5 * a[0] : a[0] / 2;
  }
  throw new Unsupported(name + '()');
}

export function evaluateFormula(src: string, env: FormulaEnv): FormulaResult {
  let toks: Tok[];
  // THE REFUSAL NAMES THE CHARACTER AND THE EXPRESSION (main, 2026-12-19 00:34): "syntax" alone told nobody which character
  // stopped it, so a construct we do not understand could sit in a list looking like a typo in his file.
  try { toks = tokenize(src); } catch (e) { return { ok: false, reason: 'syntax', construct: `${src} :: ${e instanceof Error ? e.message : String(e)}` }; }
  try {
    const v = new Parser(toks, env).parse();
    if (!Number.isFinite(v)) return { ok: false, reason: 'syntax', construct: src };
    return { ok: true, value: v };
  } catch (e) {
    if (e instanceof Unsupported) return { ok: false, reason: 'unsupported', construct: e.construct };
    if (e instanceof UnknownParam) return { ok: false, reason: 'unknown-parameter', construct: e.construct };
    if (e instanceof Unscoped) return { ok: false, reason: 'thickness-unscoped', construct: e.construct };
    if (e instanceof DeclinedOtherDrawing) return { ok: false, reason: 'declined-other-drawing', construct: e.construct };
    return { ok: false, reason: 'syntax', construct: e instanceof Error ? e.message : String(e) };
  }
}
