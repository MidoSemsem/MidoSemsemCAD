/**
 * CUTCREASE: the written rule, in one place.
 *
 * Ruling, 2026-12-09. In his EngView library about half of the fold lines are drawn a second time in
 * the cutting layer: 148 of 292 crease lines across 16 files, and 259 cut-crease pairs in total, every
 * one of them collinear with no crossing anywhere. EngView has its own name for the construct and its
 * own layer for it, CutCrease. So a line can be a fold and a knife at once, and the model says so
 * instead of calling it a collision.
 *
 * The rule, and every consumer takes its answer from here:
 *
 *   FOLDS     it is a hinge. The fold rig accepts it exactly where it accepts a crease.
 *   CUTS      it is a knife for the outer-contour walk, so a contour running along a duplicated fold
 *             does not read as open.
 *   EXPORTS   it goes out on BOTH the CUT and the CREASE layers, which is the convention it arrived
 *             in. No invented layer name: a name EngView does not accept would turn a visible
 *             duplicate into invisible reference geometry in his tool.
 *   REPORTS   the verifier counts it and reports it as information, never as a no-overlaps failure.
 *   IMPORTS   a real EngView CutCrease layer maps to this type. A cut line and a crease line with
 *             identical endpoints in the same drawing are the same construct.
 *
 * Nothing here decides anything by itself yet - the type, the fold, the export and the report are
 * wired one at a time, and each asks this file rather than deciding again.
 */
import { SegmentType } from '../types/dieline';

/** A line that is a fold and a knife at once. */
export const CUTCREASE: SegmentType = 'cutCrease';

/** Does this line fold? Creases and cut-creases do. */
export const foldsLikeCrease = (type: SegmentType): boolean =>
  type === 'crease' || type === CUTCREASE;

/** Is this line a knife for the outer-contour walk? Cuts and cut-creases are. */
export const cutsLikeKnife = (type: SegmentType): boolean =>
  type === 'cut' || type === CUTCREASE;

/** The DXF layers a line goes out on. A cut-crease goes out on both, as his files draw it. */
export const dxfLayersFor = (type: SegmentType): Array<'cut' | 'crease' | 'perf' | 'glueMark' | 'reference' | 'bridge' | 'bleed'> => {
  if (type === CUTCREASE) return ['cut', 'crease'];
  if (type === 'cut') return ['cut'];
  if (type === 'crease') return ['crease'];
  // A perforation is written on PERF, never on CUT: the die-maker maps PERF to a perf rule, and a continuous knife is
  // a different die (main, 2026-12-20 15:51).
  if (type === 'perf') return ['perf'];
  // A bridge is its own drawing (EngView H1/H4): it never shares the knife layer, so the die-maker can turn it off.
  // The bleed is a LINE TYPE of its own in the die file (Heidelberg H8), never a knife and never a number in the drawing.
  if (type === 'bleed') return ['bleed'];
  if (type === 'bridge') return ['bridge'];
  if (type === 'glueMark') return ['glueMark'];
  return ['reference'];
};

/** How the preview draws it: the knife colour, because that is the edge that matters to the die. */
export const strokeKindFor = (type: SegmentType): 'cut' | 'crease' | 'glueMark' | 'reference' =>
  type === CUTCREASE || type === 'perf' ? 'cut' : (type as 'cut' | 'crease' | 'glueMark' | 'reference');
