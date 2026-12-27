/**
 * Build a drawing from the file's OWN parameter table, instead of emitting the file's baked paths.
 *
 * C-148, 2026-12-17. The user's rule is that his file outranks any reading of it, and the .evd carries the
 * template's parameter table (38 names on EVF11201 / dbId 57601). Reading that table and building from it is
 * the difference between an import he can edit and a picture of a box: the baked paths cannot be resized,
 * a parameter table can.
 *
 * Measured, not assumed: at A 90 / B 60 / H 150, d 0.5, SLO 0.75, the engine reproduces his file's nine
 * horizontal lines exactly (0, 7, 37, 187, 187.5, 222.5, 246, 246.75, 258) and the blank at 311.5 x 258.0.
 *
 * THREE RULES, all his:
 *  1. A name is mapped only when it means the same thing. His table uses the same letters as ours for
 *     different quantities - his TER is a tuck-end lip depth (TEH + 2), ours is a corner radius - so a name
 *     that matches but means something else is REFUSED with the reason, not mapped.
 *  2. Nothing is invented. d() is not in the table; it comes from materialInfo/thickness or the build is
 *     refused. A parameter we cannot resolve is named.
 *  3. No silent fallback. When the build cannot run, the caller keeps the file's paths and must show why;
 *     this module never returns a drawing it did not build.
 */

import type { EvdParam } from './evdReader';
import { applyOutlinePolygon } from './applyOutline';
import { evaluateEvdParams } from './paramEval';
import { computeDieLine, DEFAULT_PARAMS } from '../dielineGeometry';

/** How a name earned its place. `proved` means the geometry was reproduced against his own file. */
export type MappingBasis = 'proved' | 'same-name';

export interface MappedParam {
  /** The name in his table, upper case. */
  evd: string;
  /** The name in our parameter set. */
  ours: string;
  value: number;
  basis: MappingBasis;
  /**
   * Where this number came from, shown with the number rather than kept internal (C-160):
   * 'file' = the value his file carries and that we used as-is; 'computed' = our evaluation of his
   * expression, which is our fallback and is labelled as ours; 'literal' = a number written in his formula.
   */
  source: 'file' | 'computed' | 'literal';
}

export interface RefusedParam {
  evd: string;
  value: number | null;
  reason: string;
}

export interface EvdBuildResult {
  /** True only when the engine actually produced a drawing from his values. */
  built: boolean;
  /** Why it did not build. Empty when built. */
  reason: string;
  /** Our parameter set, ready for computeDieLine. Empty when not built. */
  params: Record<string, number>;
  mapped: MappedParam[];
  refused: RefusedParam[];
  /** Names his table carries that we have no parameter for at all. */
  unmapped: string[];
  boxType: string | null;
  paths: unknown[] | null;
  warnings: string[];
  /** His derived corner terms (CLPH, CLFH from B/2; CLFR 0.5), computed, not hardcoded. */
  derivedCorner?: Record<string, number>;
  /**
   * C-160 (2026-12-17): how many of the numbers we used are his own and how many are ours. Visible, because the
   * difference between his number and ours is the point - a computed number is our fallback, never "from the
   * file". `computedNames` lists them by name so a mismatch is traceable without reading the table.
   */
  provenance?: { fromFile: number; computed: number; literals: number; computedNames: string[] };
  /**
   * C-328: PER NAME, WHERE THE NUMBER CAME FROM. 'file' is his own number, 'literal' is a number his formula states,
   * 'computed' is one our evaluator produced from his expression. He has a right to know which of the numbers on screen
   * are his, and this is the list the panel can show.
   */
  evaluatedSources?: Record<string, 'file' | 'computed' | 'literal'>;
}

/**
 * Names whose meaning is the same in his table and ours. `proved` entries are the ones the line-for-line
 * comparison rests on; `same-name` entries are the same quantity under the same name and are carried across,
 * but the drawing comparison has not been run against each of them in isolation.
 */
export const SAME_MEANING: Array<{ evd: string; ours: string; basis: MappingBasis }> = [
  { evd: 'A', ours: 'A', basis: 'proved' },
  { evd: 'B', ours: 'B', basis: 'proved' },
  { evd: 'H', ours: 'H', basis: 'proved' },
  { evd: 'SLO', ours: 'SLO', basis: 'proved' },
  { evd: 'SLD', ours: 'SLD', basis: 'proved' },
  { evd: 'Ext', ours: 'Ext', basis: 'proved' },
  { evd: 'PH', ours: 'PH', basis: 'same-name' },
  { evd: 'GL', ours: 'GL', basis: 'same-name' },
  { evd: 'TEC', ours: 'TEC', basis: 'same-name' },
  // C-198 (2026-12-17): TEH WAS NEVER MAPPED, so his tuck-end height fell back to our default 12.00 on every
  // record. Measured on 57605 (EVF11203 Friction Tuck - Crash Lock): his TEH is 15.00, the panel it sizes is the
  // bottom-edge flap of his height chain, and our build drew 12.00 there - the whole 3.00 mm difference between
  // our 259.00 and his 262.00. One record proves the name and the position; it does not make the flap a rule.
  { evd: 'TEH', ours: 'TEH', basis: 'same-name' },
  // C-204 (2026-12-17): LSC WAS THE LARGEST SILENT SUBSTITUTION IN THE LIBRARY. 1,782 records state an LSC and our
  // build used our own default 0.5 on every one of them, because the name was neither mapped nor refused - it was
  // simply absent, and an absent name falls back to our default without a word. Measured: LSC/d is 1.000 on 1,734 of
  // the 1,782 (97.3%), so his LSC is the board thickness itself, and the 48 exceptions are his own numbers which we
  // now carry rather than round. On duplex (d 0.50) our 0.5 happened to equal his, which is why this never showed.
  { evd: 'LSC', ours: 'LSC', basis: 'same-name' },
  // C-206 (2026-12-17): GLA1 IS A REAL SUBSTITUTION AND GLA IS MOSTLY A MAPPING GAP. Measured across the library:
  // GLA1 is stated on 681 records and only 159 of them equal our default 45; 395 are 75 and there are 44 distinct
  // values, so our default is not his quantity on most records. GLA is stated on 1,341 and 1,076 of them are exactly
  // our default 75, so on four records in five the mapping gap changes nothing. Both are carried now; the entry says
  // which one moves geometry.
  { evd: 'GLA', ours: 'GLA', basis: 'same-name' },
  { evd: 'GLA1', ours: 'GLA1', basis: 'same-name' },
  // C-156 (2026-12-17): HIS CORNER TERMS, mapped onto ours per file. Four of his names already equal ours by
  // value under a different name - measured on 57601 and PopCorn: CLPA 87/80 = our CLPA 87,
  // CLFA 70 = our CLFA 70, CLPC 2 = our crashRightGap 2, ZX 5 = our ZX 5. Two disagree and his
  // file wins: ZZ (his 2, our default 3.5) and Z (his 7, our default 9). Carried per file only - our own
  // templates keep their defaults, because this module only ever feeds a build from HIS table.
  { evd: 'CLPA', ours: 'CLPA', basis: 'same-name' },
  { evd: 'CLFA', ours: 'CLFA', basis: 'same-name' },
  { evd: 'CLPC', ours: 'crashRightGap', basis: 'same-name' },
  { evd: 'ZX', ours: 'ZX', basis: 'same-name' },
  // C-333 (2026-12-19 14:25): the six names EVF11003 carries that we did not. His name, his value from the file, no
  // default of ours - see the note in types/dieline. SLA and BAng are angles in degrees, the other four are lengths in mm.
  { evd: 'PH1', ours: 'PH1', basis: 'same-name' },
  { evd: 'DxZY1', ours: 'DxZY1', basis: 'same-name' },
  { evd: 'DyZY1', ours: 'DyZY1', basis: 'same-name' },
  { evd: 'ZX1', ours: 'ZX1', basis: 'same-name' },
  { evd: 'SLA', ours: 'SLA', basis: 'same-name' },
  { evd: 'BAng', ours: 'BAng', basis: 'same-name' },
  { evd: 'ZZ', ours: 'ZZ', basis: 'same-name' },
  { evd: 'Z', ours: 'Z', basis: 'same-name' },
  { evd: 'DFC', ours: 'DFC', basis: 'same-name' },
];

/**
 * Names that exist in both but mean different quantities. Listed rather than mapped, because a silent
 * mismatch here moves a real dimension and the drawing still looks plausible.
 */
export const DIFFERENT_MEANING: Record<string, string> = {
  TER: 'his TER is a tuck-end lip depth (TEH + 2); ours is a tuck-end corner radius - the same letters for a different quantity',

  GLC: 'his GLC comes from GlueCorr(d()), which our evaluator does not implement',
  UL: 'his UL is the constant Yes used as a value, not a dimension',
  DFH: 'his DFH depends on UL, which his files use as a value but never declare, so it is not his number until that resolves',
  CB: 'his CB is a riser height in the crash-lock hook; ours is used by a different construction',
};

/** Names that describe the closure. Their presence is how the family is read - from geometry terms, not a filename. */
function detectBoxType(values: Record<string, number>): { boxType: string | null; why: string } {
  const has = (n: string) => Object.prototype.hasOwnProperty.call(values, n);
  // C-160 (2026-12-17): A MULTI-CORNER BOX IS NOT A CRASH-LOCK. Once his own numbers resolve, four hexagonal
  // boxes (EVF16201-16204) passed the closure test below and built one identical 391.5 x 275.5 blank - four
  // different products, one blank, which is a crash-lock drawn for a hexagonal box. The tell is the corner
  // angles: a blank with more than four corners declares three or more of them (ALPHA, ALPHA1-3, BETA, BETA1).
  // Measured across the 2,721 records, exactly 7 declare three or more ALPHA plus a BETA, and all 7 are
  // multi-corner: 4 hexagonal, 2 octagonal, 1 polygonal. A single ALPHA or BETA is generic (796 records carry
  // one), so the count is what matters, not the name. Refused by name of the construct, never guessed.
  const alphaNames = Object.keys(values).filter((n) => /^ALPHA[0-9]*$/.test(n));
  const betaNames = Object.keys(values).filter((n) => /^BETA[0-9]*$/.test(n));
  if (alphaNames.length >= 3 && betaNames.length >= 1) {
    return {
      boxType: null,
      why: `his table declares ${alphaNames.length} corner angles (${alphaNames.join(', ')}) and ${betaNames.length} (${betaNames.join(', ')}), so this blank has more than four corners; nothing is drawn rather than a crash-lock blank for a multi-corner box`,
    };
  }
  if (has('CLPH') || has('CLFA') || has('CLPA')) {
    return { boxType: 'crash-lock', why: "his table carries the crash-lock closure terms (CLPH/CLFA/CLPA), so the closure is his, not a guess from the file name" };
  }
  return { boxType: null, why: 'his table carries no closure terms this module recognises, so the family is not guessed' };
}

/**
 * Evaluate his table, map the names that mean the same thing, and build with the engine.
 *
 * Returns built: false with a reason rather than a drawing when anything needed is missing. The caller keeps
 * the file's own paths in that case and must surface the reason.
 */
export function buildFromEvdTable(
  table: EvdParam[],
  thickness: number | null,
  /**
   * C-174 (2026-12-17): THE FILE'S OWN BLANK, WHEN THE CALLER HAS IT (drawings[0].objRectWidth/Height). A build
   * that is more than 1 mm off it on either dimension is refused and the gap is stated, because a box that builds
   * wrong is worse than one that refuses. Measured example that put this here: 42406 (0801, L 280 / W 200) came
   * out 760.00 wide against the file's 999.00 - our blank had three panels (280 + 200 + 280) where the drawing
   * needs four plus a glue flap, which is a family mismatch and not a measurement error.
   */
  fileBlank?: { widthMM: number; heightMM: number },
  /**
   * C-191 (2026-12-17): THE DRAWING ITSELF, WHEN THE CALLER HAS READ IT. The interlock's vertical leg is a 4.000 mm
   * constant of the duplex crash-lock (measured on 157 records: 117 have every corner at 4.000). A record whose own
   * drawing yields a different leg uses that value, and the value is stated in the warnings. Two corners on one
   * record that disagree by more than 0.01 mm are a defect in the file, not something to average: 60723 draws 1.250
   * at one corner and 0.750 at the other, and it is refused by name.
   */
  drawing?: {
    verticalLegsMM?: number[];
    /**
     * C-218 (2026-12-17): the record's material, from its own materialInfo.types. Corrugated records draw their three
     * body panels board-inclusive and their glue flap and outer panel nominal - 24 records with the exact pattern, the
     * file's width ours + 3d in every one to 0.00 mm; 68 duplex records with every panel equal, so the rule is off
     * for them. Set here, from the file's own material, never inferred from thickness.
     */
    corrugated?: boolean;
    /** C-328: the file's own function library, so his derived parameters compute instead of falling to a constant. */
    library?: import('./paramTemplates').FunctionLibrary;
    symbols?: Record<string, number>;
  }
): EvdBuildResult {
  const mapped: MappedParam[] = [];
  const refused: RefusedParam[] = [];
  const unmapped: string[] = [];
  const warnings: string[] = [];
  // Filled by the alias resolution below; kept here so the note lands in the result the panel shows.

  const evaluated = evaluateEvdParams(table, thickness, { library: drawing?.library, symbols: drawing?.symbols });
  const values = evaluated.values;

  // C-173 (2026-12-17): HIS DIMENSIONS ARE NOT ALWAYS CALLED A, B AND H. Measured across the 2,721 records:
  // 1,175 carry A and B, 591 carry L/W with the board-inclusive LSS/WSS/HSS beside them, and 261 carry L/W alone.
  // Every record carries drawings[0].objRectWidth/objRectHeight, the blank the file itself draws, so the mapping
  // can be checked against the file rather than assumed. The nominal symbol wins over the board-inclusive one
  // (L over LSS), and whichever was used is named in the warnings - a wrong resolution is visible, not silent.
  const DIM_ALIASES: Record<'A' | 'B' | 'H', string[]> = {
    A: ['L', 'LSS', 'LENGTH'],
    B: ['W', 'WSS', 'WIDTH'],
    H: ['H', 'HSS', 'HEIGHT'],
  };
  const dimSources: string[] = [];
  for (const dim of ['A', 'B', 'H'] as const) {
    if (typeof values[dim] === 'number') continue;
    const hits = DIM_ALIASES[dim].filter((n) => typeof values[n] === 'number' && values[n] > 0);
    if (hits.length === 0) continue;
    const chosen = hits[0];
    values[dim] = values[chosen];
    dimSources.push(`${dim} = ${chosen} (${values[chosen]})`);
  }
  if (dimSources.length) {
    warnings.push(`Dimensions read from his own names: ${dimSources.join(', ')}. The file states no A/B/H under those letters.`);
  }
  // C-160: his numbers and ours, counted and named separately. A computed number is our fallback.
  const allNames = Object.keys(values);
  const computedNames = allNames.filter((n) => evaluated.sources[n] === 'computed').sort();
  const provenance = {
    fromFile: allNames.filter((n) => evaluated.sources[n] === 'file').length,
    computed: computedNames.length,
    literals: allNames.filter((n) => evaluated.sources[n] === 'literal').length,
    computedNames,
  };

  for (const g of evaluated.gaps) {
    const reason = DIFFERENT_MEANING[g.name] ?? `not resolved from his table: ${g.reason}`;
    refused.push({ evd: g.name, value: null, reason });
  }

  const claimed = new Set<string>();
  const params: Record<string, number> = {};
  for (const m of SAME_MEANING) {
    const key = m.evd.toUpperCase();
    claimed.add(key);
    const v = values[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      const already = refused.find((r) => r.evd === key);
      if (!already) {
        refused.push({ evd: key, value: null, reason: `his table declares ${key} but it did not resolve to a number` });
      }
      continue;
    }
    params[m.ours] = v;
    mapped.push({ evd: key, ours: m.ours, value: v, basis: m.basis, source: evaluated.sources[key] ?? 'computed' });
  }

  for (const name of Object.keys(values)) {
    const key = name.toUpperCase();
    if (claimed.has(key)) continue;
    if (Object.prototype.hasOwnProperty.call(DIFFERENT_MEANING, key)) {
      if (!refused.some((r) => r.evd === key)) {
        refused.push({ evd: key, value: values[name], reason: DIFFERENT_MEANING[key] });
      }
      continue;
    }
    unmapped.push(key);
  }

  const d = thickness ?? evaluated.thickness;
  if (d === null || !Number.isFinite(d)) {
    return {
      built: false,
      reason: 'the file states no board thickness and none was supplied, so d() cannot be evaluated; the file\'s own paths are shown instead',
      params: {},
      mapped,
      refused,
      unmapped,
      boxType: null,
      paths: null,
      warnings,
    };
  }
  params.d = d;
  // C-170 (2026-12-17): a table that carries no A or B has nothing to build from. 41 records in his library are
  // "Auto Closure" drawings (A.61/A.10.61 and similar) whose tables map no A, B, SNT, CB or Ext at all; they used
  // to pass the crash-lock guard on our default SNT 10 and build a plausible blank out of nothing. Refused here
  // with the true reason rather than a chamfer message that would send someone looking at the wrong thing.
  if (typeof params.A !== 'number' || typeof params.B !== 'number') {
    return {
      built: false,
      reason: 'his table carries no A or B for this drawing, so there is no size to build from; nothing is drawn rather than a blank from our defaults',
      params: {},
      mapped,
      refused,
      unmapped,
      boxType: null,
      paths: null,
      warnings,
      provenance,
      evaluatedSources: evaluated.sources,
    };
  }
  // C-163 (2026-12-17): his crash-lock has ONE extension below the shelf and no SNT parameter at all - EVF11201
  // declares EXT = 0.1*B+1 = 7.0 and nothing for the left tongue. Our bottom now drives the left side from SNT
  // (his two independent controls, restored), so on a build from his table SNT is set to his own EXT rather than
  // left at our 10 mm default: his file states one extension, and both sides of his construction hang it.
  // Recorded in warnings, not applied silently.
  // C-164: his EXT is his. ExtAuto would otherwise replace it with our auto value before the geometry is built.
  if (typeof params.Ext === 'number') (params as Record<string, unknown>).ExtAuto = false;
  // C-191 (2026-12-17): CB IS RETIRED AS THE SOURCE OF THE SPLIT, and the block it fed was dead. Measured across
  // the 2,721 records: 246 carry a CB, NONE carries an SNT, and not one carries both - so the rule "vertical =
  // SNT - CB" that C-170 wrote here never fired on a single record. CB is not the chamfer either: 57601 states
  // CB 8 and draws a 3.000 chamfer. The leg is the lock's 4.000 mm constant, and the file's own drawing overrides
  // it when the caller has read one.
  if (drawing && Array.isArray(drawing.verticalLegsMM) && drawing.verticalLegsMM.length > 0) {
    const legs = drawing.verticalLegsMM.filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
    if (legs.length >= 2) {
      const lo = Math.min(...legs), hi = Math.max(...legs);
      if (hi - lo > 0.01) {
        return {
          built: false,
          reason: `this drawing's interlock corners disagree on the vertical leg (${legs.map((v) => v.toFixed(3)).join(', ')} mm, ${(hi - lo).toFixed(3)} mm apart); a leg is one number per record, so the file is refused rather than averaged`,
          params: {},
          mapped,
          refused,
          unmapped,
          boxType: null,
          paths: null,
          warnings,
        };
      }
    }
    if (legs.length > 0) {
      (params as Record<string, unknown>).crashVerticalLegMM = legs[0];
      warnings.push(
        `Vertical leg measured from this file's drawing: ${legs[0].toFixed(3)} mm at ${legs.length} corner${legs.length === 1 ? '' : 's'}${legs.length > 1 ? ' (they agree within 0.01 mm)' : ''}; the lock's constant is 4.000 mm and the drawing wins.`
      );
    }
  }
  if (typeof params.Ext === 'number' && typeof params.SNT !== 'number') {
    params.SNT = params.Ext;
    warnings.push(
      `SNT set to his own Ext (${params.Ext} mm): his table declares no SNT, and his construction hangs one extension below the shelf on both sides.`
    );
  }
  // C-218 (2026-12-17): THE BOARD-INCLUSIVE RULE IS PROVEN AND NOT IMPLEMENTED. Measured: 24 corrugated records draw
  // their three body panels exactly d wider than ours with the glue flap and outer panel nominal, and the file's width
  // is ours + 3d in all 24 to 0.00 mm (42406 999.00 against 990.00 at d 3.00). Wiring a flag through to the shared
  // panel widths changed nothing, because the crash-lock bottom builds its panel chain from its own A and B locals
  // rather than the shared widths - so the change belongs in that handler, and a flag that looks implemented but moves
  // nothing is worse than no flag. Reverted rather than left in place.
  if (typeof params.DFC === 'number') (params as Record<string, unknown>).dfcFromFile = true;

  // His derived corner terms, computed from values we already hold rather than hardcoded. They have no field in
  // our parameter set yet, so they are reported rather than assigned: CLPH and CLFH are half the depth (his
  // formulas are #AX2/2 and B/2, and AX2 is his B), and CLFR is a 0.5 mm clearance his files state.
  const derivedCorner: Record<string, number> = {};
  if (typeof params.B === 'number' && params.B > 0) {
    derivedCorner.CLPH = params.B / 2;
    derivedCorner.CLFH = params.B / 2;
  }
  derivedCorner.CLFR = 0.5;

  const fam = detectBoxType(values);
  if (!fam.boxType) {
    return {
      built: false,
      reason: fam.why,
      params: {},
      mapped,
      refused,
      unmapped,
      boxType: null,
      paths: null,
      warnings,
    };
  }

  const required = ['A', 'B', 'H'];
  // A dimension of zero is not a small box, it is a parameter that did not resolve (measured 2026-12-17 on
  // toplock-crash-bottom: B resolved to 0 and the build produced a plausible-looking 296.0 x 223.5 blank
  // against the file's own 405.5 x 311.5). Non-positive is refused, not built.
  const missing = required.filter((n) => typeof params[n] !== 'number' || !(params[n] > 0));
  if (missing.length > 0) {
    return {
      built: false,
      reason: `his table does not give ${missing.join(', ')}, so the box cannot be rebuilt; the file's own paths are shown instead`,
      params: {},
      mapped,
      refused,
      unmapped,
      boxType: fam.boxType,
      paths: null,
      warnings,
    };
  }

  let out: { paths: unknown[] };
  try {
    out = computeDieLine({
      ...(DEFAULT_PARAMS as unknown as Record<string, unknown>),
      ...params,
      boxType: fam.boxType as never,
      PH: params.PH ?? DEFAULT_PARAMS.PH,
      PHAuto: params.PH !== undefined ? false : DEFAULT_PARAMS.PHAuto,
      // HIS GLUE FLAP IS HIS (measured 2026-12-23). The resolver reads a stored 12 as the old default and replaces it
      // with the material's number, which is right for a drawing we saved and wrong for a table he wrote: 57601 states
      // GL 12 and its own SVG draws a 12.00 mm glue panel (first panel width in his vertical lines: 12), so his blank is
      // 311.50 against our 310.00 - 1.50 mm of sheet we were not cutting. When his table states GL, the number is his and
      // auto is off, exactly as PH above.
      glAuto: params.GL !== undefined ? false : (DEFAULT_PARAMS as any).glAuto,
    } as never) as unknown as { paths: unknown[] };
  } catch (err) {
    return {
      built: false,
      reason: `the engine refused his values: ${err instanceof Error ? err.message : String(err)}`,
      params: {},
      mapped,
      refused,
      unmapped,
      boxType: fam.boxType,
      paths: null,
      warnings,
    };
  }

  if (!out || !Array.isArray(out.paths) || out.paths.length === 0) {
    return {
      built: false,
      reason: 'the engine returned no paths for his values',
      params: {},
      mapped,
      refused,
      unmapped,
      boxType: fam.boxType,
      paths: null,
      warnings,
    };
  }

  // C-303 (2026-12-19): THE OUTLINE COMES FROM HIS OWN CUTS.
  // The builder's own outline is a rectangle where his file has the crash lock's step, the tapered bottom and the glue
  // flap's chamfered ends; measured against his cutting layer that rectangle is what leaves the net uncovered. So when the
  // outline polygon can be built for this family, it REPLACES the built outline: every cut path that is not strictly
  // inside the polygon is dropped and the polygon is added as one closed cut path. Interior cuts - the lock's own tongue,
  // the relief cuts - are strictly inside and stay. Fold edges are never touched: only paths of type 'cut' are considered.
  // The polygon is placed at the built drawing's own corner, so nothing is re-centred or scaled; if its corner does not
  // land there the guard throws and the build is refused rather than shipped.
  // C-324: ONE FUNCTION APPLIES THE OUTLINE, at import and at every edit. The rule and the placement live in
  // applyOutline.ts so the two call sites cannot drift apart.
  const outlineApplied = applyOutlinePolygon(
    out.paths as any[],
    { ...(values as unknown as Record<string, number>), ...params },
    fam.boxType,
    fileBlank ? { widthMM: fileBlank.widthMM, heightMM: fileBlank.heightMM } : undefined
  );
  if (outlineApplied.used) {
    out.paths = outlineApplied.paths;
    warnings.push(outlineApplied.note);
  } else if (outlineApplied.note) {
    warnings.push(outlineApplied.note);
  }

  warnings.push(
    `Built from his table: ${mapped.length} parameter(s) carried across, ${refused.length} named as different or unresolved, ${unmapped.length} with no counterpart here.`
  );
  warnings.push(
    `Provenance: ${provenance.fromFile} number(s) are the file's own, ${provenance.literals} are literals his formula states, and ${provenance.computed} are computed by us (our fallback, not his)` +
      (computedNames.length ? `: ${computedNames.join(', ')}.` : '.')
  );

  // The gate: our blank against the file's own, 1 mm either way.
  if (fileBlank) {
    // C-192 (2026-12-17): THE GATE MEASURES THE DRAWING IT IS ABOUT TO RETURN, not a second build of its own.
    // It used to re-call computeDieLine here, and that call was missing the PH overrides the return path applies
    // (PH, PHAuto), so on 42406 the gate measured 990.00 x 487.38 while the drawing it returned measured
    // 990.00 x 338.88 - 148.50 mm of a blank that was never drawn. Every refusal this gate produced was computed
    // against that phantom. One call, one drawing, one measurement.
    const c: any = { paths: out.paths };
    // Measured from the segments, not from c.bounds: bounds is not populated on every path, and reading an
    // undefined there turned the gate into a blanket refusal (0.00 x 275.38 against 999.00 - caught by the sweep).
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const pth of ((c?.paths ?? []) as any[])) {
      for (const sg of (pth?.segments ?? [])) {
        for (const q of [sg?.p1, sg?.p2]) {
          // Number.isFinite, not typeof: NaN is a number, and a single NaN vertex made every comparison false,
          // which turned this gate into one that passes everything (found on 42406, 2026-12-17).
          if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
          x1 = Math.min(x1, q.x); x2 = Math.max(x2, q.x);
          y1 = Math.min(y1, q.y); y2 = Math.max(y2, q.y);
        }
      }
    }
    const w = x1 === Infinity ? undefined : x2 - x1;
    const h = y1 === Infinity ? undefined : y2 - y1;
    // A NON-FINITE VERTEX IS NOT A DRAWING. Measured 2026-12-17: every one of the 164 builds in the sweep carries
    // at least one NaN x coordinate (serialised as null), so the "blank" I was comparing was computed from the
    // vertices that survived, not from the geometry. A blank that is 760 wide because 239 mm of it is NaN is worse
    // than no blank: it would export, and a knife would cut it.
    let nonFinite = 0;
    for (const pth of ((c?.paths ?? []) as any[])) {
      for (const sg of (pth?.segments ?? [])) {
        for (const q of [sg?.p1, sg?.p2]) {
          if (q && (!Number.isFinite(q.x) || !Number.isFinite(q.y))) nonFinite++;
        }
      }
    }
    if (nonFinite > 0) {
      return {
        built: false,
        reason: `the geometry this builds contains ${nonFinite} vertex/vertices with no finite coordinate, so the blank is not a shape; nothing is drawn rather than a blank with a hole in it`,
        params: {},
        mapped,
        refused,
        unmapped,
        boxType: null,
        paths: null,
        warnings,
        provenance,
      };
    }
    if (w === undefined || h === undefined) {
      return {
        built: false,
        reason: "the build produced no usable geometry to compare against the file's blank, so nothing is drawn",
        params: {},
        mapped,
        refused,
        unmapped,
        boxType: null,
        paths: null,
        warnings,
        provenance,
      };
    }
    if (typeof w === 'number' && typeof h === 'number') {
      const dw = Math.abs(w - fileBlank.widthMM), dh = Math.abs(h - fileBlank.heightMM);
      if (dw > 1 || dh > 1) {
        return {
          built: false,
          reason: `the blank this builds does not match the file's own: ours ${w.toFixed(2)} x ${h.toFixed(2)}, the file ${fileBlank.widthMM.toFixed(2)} x ${fileBlank.heightMM.toFixed(2)} (off by ${dw.toFixed(2)} and ${dh.toFixed(2)} mm). Nothing is drawn rather than a box ${dw.toFixed(0)} mm out`,
          params: {},
          mapped,
          refused,
          unmapped,
          boxType: null,
          paths: null,
          warnings,
          provenance,
        };
      }
    }
  }

  return {
    built: true,
    reason: '',
    params,
    mapped,
    refused,
    unmapped,
    boxType: fam.boxType,
    paths: out.paths,
    warnings,
    derivedCorner,
    provenance,
  };
}
