/**
 * HIS CONSTRUCTION AS DATA (2026-12-19, main's requirement 2): the panel graph and fold sequence read out of his own
 * entity list, in a structure a machine can compare against his file. It is deliberately not code that draws: a graph
 * that lives only inside a handler is a builder agreeing with itself, and "98 of 98" has to be measured by a
 * comparator rather than asserted by the thing under test.
 *
 * Every number here was read from a file and says which one. A value whose derivation from the box's parameters is
 * not yet known says so - a coefficient fitted to a few observations breaks on the next box, and he will find that box.
 */
export interface GraphColumn {
  /** Panel this column is, in his terms. */
  role: 'glue' | 'side-wall' | 'end-wall' | 'outer-panel' | 'flap';
  /** Width in mm, or the parameter that sizes it. */
  width: number | string;
  /** Where the derivation comes from; 'measured' means read off the drawing and not yet derived from a parameter. */
  derivation: string;
}

export interface GraphRow {
  role: 'bottom-flap' | 'body' | 'lid' | 'dust-flap';
  height: number | string;
  derivation: string;
}

export interface GraphFold {
  axis: 'x' | 'y';
  /** Position in the file's own frame, mm. */
  at: number;
  /** The span the fold covers, in the file's own frame. */
  from: number;
  to: number;
  kind: 'fold' | 'offset-fold' | 'relief-split';
  note?: string;
}

/**
 * A FOLD LINE, as a rule rather than as a transcription. The spans are NOT stored: the builder derives them from the
 * panels and the relief, so the graph cannot agree with his file by having copied it.
 *
 * Measured on 3C-CrashLock-bc5161e2: along a fold the cut runs across every panel it crosses; the crease runs on the
 * same line but stops short of each crossing with a perpendicular fold by a relief, and that relief is 1.00 at the
 * body fold and 0.75 at the lid fold in this one box. Two panels at the lid fold carry no crease at all - they are cut
 * free - and which panels those are is recorded per fold, not derived.
 */
export interface FoldLine {
  axis: 'x' | 'y';
  /** The fold line, in the file's own frame. */
  at: number;
  /** How far the crease stops short of a crossing with a perpendicular fold. */
  reliefMM: number;
  /** The relief at the glue hinge, where his file runs the crease flush into the fold. */
  reliefAtGlueMM: number;
  /**
   * Which panels carry a crease, by column index, and how far the crease is pulled in from each end. The SPAN is
   * derived by the builder (panel edge plus relief); only the relief is data. WHICH ends carry a relief is not derived
   * - it is measured, and it is on the underived list.
   */
  creases: Array<{ panel: number; reliefFrom: number; reliefTo: number }>;
  /** The cut runs across the panels from this column to the last; his file does not cut across the glue flap. */
  cutFromPanel: number;
  /**
   * For a vertical fold, whether his file cuts along the body as well as creasing it. Measured: only the glue hinge
   * does (L60 at x 75.26); the other three carry a crease and no cut along the body.
   */
  cutAlongBody?: boolean;
  /**
   * At which crossings with a perpendicular fold his file cuts a relief piece of the relief's own length on each side.
   * Measured: the body fold has one at 165.26, 225.26 and 315.26; the lid fold at 225.26 and 315.26 only. Placement is
   * data, not derived.
   */
  reliefCutAt?: Array<{ at: number; side: 'left' | 'right' | 'both' }>;
  note?: string;
}

export interface PanelGraph {
  family: string;
  /** The file the numbers were read from, and its code. */
  source: { file: string; code: string; entities: number; geometric: number; cut: number; crease: number };
  /** The blank's own extent in the file's frame - the frame a rebuild must land in with no translation. */
  frame: { x0: number; x1: number; y0: number; y1: number; width: number; height: number };
  columns: GraphColumn[];
  rows: GraphRow[];
  folds: GraphFold[];
  /** The folds as rules: the builder derives the spans from the panels and the relief. */
  foldLines: FoldLine[];
  /** What is measured but not yet derived, stated so nothing here looks finished when it is not. */
  underived: string[];
}

/**
 * 3C-CrashLock-bc5161e2.evd (EVF11201), A 90, B 60, H 150, read 2026-12-19.
 * Four vertical folds, each exactly 150.00 long, at x 75.26 / 165.26 / 225.26 / 315.26; two full horizontal folds at
 * y 69.76 and 219.76, 150.00 apart; the second horizontal line at y 220.26 is 0.50 above the fold at 219.76 and spans
 * only A - the base crease he named at 01:03.
 */
export const CRASH_LOCK_GRAPH: PanelGraph = {
  family: 'crash-lock',
  source: { file: '3C-CrashLock-bc5161e2.evd', code: 'EVF11201', entities: 114, geometric: 98, cut: 80, crease: 18 },
  frame: { x0: 65.26, x1: 374.76, y0: 29.76, y1: 290.76, width: 309.5, height: 261.0 },
  columns: [
    { role: 'glue', width: 10.0, derivation: 'GL, his file states 10' },
    { role: 'side-wall', width: 'A', derivation: 'A, his file states 90' },
    { role: 'end-wall', width: 'B', derivation: 'B, his file states 60' },
    { role: 'side-wall', width: 'A', derivation: 'A, his file states 90' },
    { role: 'outer-panel', width: 59.5, derivation: 'measured; his PH is 58.5 and CLFH 30, so 59.50 is not yet derived' },
  ],
  rows: [
    // CORRECTED 2026-12-19 10:15: these were 30.00 and 59.00, read from the creases. His drawing's own extent is
    // y 29.76 to 290.76, so the rows are 40.00 / 150.00 / 71.00 and they sum to the frame's 261.00 exactly. The 59.00
    // was the distance to the dust-flap crease at 278.76, not the row height.
    { role: 'bottom-flap', height: 40.0, derivation: 'measured: frame y0 29.76 to the fold at 69.76' },
    { role: 'body', height: 'H', derivation: 'H, his file states 150 - the four vertical folds are each exactly 150.00' },
    { role: 'lid', height: 71.0, derivation: 'measured: the fold at 219.76 to frame y1 290.76' },
  ],
  folds: [
    { axis: 'x', at: 75.26, from: 69.76, to: 219.76, kind: 'fold', note: 'glue to A' },
    { axis: 'x', at: 165.26, from: 69.76, to: 219.76, kind: 'fold', note: 'A to B' },
    { axis: 'x', at: 225.26, from: 69.76, to: 219.76, kind: 'fold', note: 'B to A' },
    { axis: 'x', at: 315.26, from: 69.76, to: 219.76, kind: 'fold', note: 'A to outer panel' },
    { axis: 'y', at: 69.76, from: 75.26, to: 374.76, kind: 'fold', note: 'body to bottom, split at the corners by 1.87 and 1.84 reliefs' },
    { axis: 'y', at: 219.76, from: 75.26, to: 374.76, kind: 'fold', note: 'body to lid' },
    { axis: 'y', at: 220.26, from: 75.26, to: 165.26, kind: 'offset-fold', note: 'the base crease, 0.50 above the fold at 219.76, across A only' },
    { axis: 'y', at: 278.76, from: 84.26, to: 156.26, kind: 'fold', note: 'dust-flap crease inside the lid row, 72.00 long' },
  ],
  foldLines: [
    // The body fold: every panel from the glue hinge outward, creased on all four, relief 1.00 at each crossing and
    // flush into the glue hinge. His file has no relief cut at 75.26, which is why the glue hinge is its own value.
    { axis: 'y', at: 69.76, reliefMM: 1.0, reliefAtGlueMM: 0.0, cutFromPanel: 1, note: 'body fold', reliefCutAt: [{ at: 165.26, side: 'both' }, { at: 225.26, side: 'both' }, { at: 315.26, side: 'both' }],
      creases: [{ panel: 1, reliefFrom: 0, reliefTo: 1 }, { panel: 2, reliefFrom: 1, reliefTo: 1 }, { panel: 3, reliefFrom: 1, reliefTo: 1 }, { panel: 4, reliefFrom: 1, reliefTo: 0 }] },
    // The lid fold: relief 0.75, and panels 1 and 3 are cut free - they carry a cut and no crease.
    { axis: 'y', at: 219.76, reliefMM: 0.75, reliefAtGlueMM: 0.0, cutFromPanel: 1, note: 'lid fold', reliefCutAt: [{ at: 225.26, side: 'left' }, { at: 315.26, side: 'right' }],
      creases: [{ panel: 2, reliefFrom: 0, reliefTo: 0.75 }, { panel: 4, reliefFrom: 0.75, reliefTo: 0 }] },
    // The vertical folds: cut and crease over the same span, no relief at either end.
    { axis: 'x', at: 75.26, reliefMM: 0.0, reliefAtGlueMM: 0.0, creases: [{ panel: -1, reliefFrom: 0, reliefTo: 0 }], cutFromPanel: 0, cutAlongBody: true, note: 'glue hinge - the only vertical fold his file cuts along the body' },
    { axis: 'x', at: 165.26, reliefMM: 0.0, reliefAtGlueMM: 0.0, creases: [{ panel: -1, reliefFrom: 0, reliefTo: 0 }], cutFromPanel: 0, cutAlongBody: false, note: 'A to B' },
    { axis: 'x', at: 225.26, reliefMM: 0.0, reliefAtGlueMM: 0.0, creases: [{ panel: -1, reliefFrom: 0, reliefTo: 0 }], cutFromPanel: 0, cutAlongBody: false, note: 'B to A' },
    { axis: 'x', at: 315.26, reliefMM: 0.0, reliefAtGlueMM: 0.0, creases: [{ panel: -1, reliefFrom: 0, reliefTo: 0 }], cutFromPanel: 0, cutAlongBody: false, note: 'A to outer' },
  ],
  underived: [
    // The inset is 0.75 in 3 Corners-907ee06a and 1.00 in 3C-CrashLock-bc5161e2 on the same rule. It is not DFC (0.75
    // in both) and not SLD. QUESTION FOR HIS 130 FILES, not for him: do the two files differ in material or in another
    // parameter? If the inset tracks the board it is derivable and we simply do not know it from two files.
    'the crease inset at a fold corner: 0.75 in 3 Corners-907ee06a, 1.00 in 3C-CrashLock-bc5161e2 - not DFC, not SLD, derivation unknown',
    'WHICH ends of a crease carry a relief: measured per fold (at the lid fold panel 2 has relief only at its right end and panel 4 only at its left), and the placement rule is not derived',
    'the two panels cut free at the lid fold - a cut and no crease - are recorded, not derived',
    'why only the glue hinge is cut along the body while the other vertical folds are creased only - measured, not derived',
    'which crossings carry a relief cut, and on which side - the body fold has both sides at three crossings, the lid fold has one side at two - measured, not derived',
    'whether the cut sits exactly on the fold line in every family: here cutOffsetMM is 0.00 in all nine measured pairs',
    'the outer panel width 59.50 - PH is 58.5 and CLFH 30, and neither is 59.50',
    'the bottom flap height 40.00 and the lid row height 71.00 - measured from his frame, not yet derived from a parameter',
    'the dust-flap crease sits 12.00 above the lid row\'s outer edge (278.76 against 290.76)',
    'the 0.50 offset of the base crease: measured, not yet explained',
    'the 1.87 and 1.84 corner reliefs',
  ],
};
