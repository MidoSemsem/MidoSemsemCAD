/**
 * THE CREASE CUTBACK, APPLIED TO THE OUTPUT AND NOWHERE ELSE (main, 2026-12-24, from Esko ArtiosCAD).
 *
 * The rule: where a crease would die into a knife, the CREASE is shortened - not the knife - by half the width of the
 * cutting rule that meets it. It is a production detail of what gets cut, not a fact about the box.
 *
 * WHY IT IS NOT IN THE MODEL: measured 2026-12-24 (tools/_cutbackAb.ts, register Addendum 91). Applying it to the
 * drawing's own paths pulled the crease network off the knife, and the face walk - which closes a panel where a crease
 * reaches the cut outline - collapsed in 27 of 29 families: crash-lock 15 faces -> 1, tuck-end 13 -> 1, basic 5 -> 1,
 * paper-bag 42 -> 17, and the verifier went silent (warn 7 -> none) rather than clean. So the model keeps every crease
 * whole, and this module produces the shortened COPY that the screen, the DXF and the PDF draw.
 *
 * THE RULE WIDTH IS COMPUTED FROM THE POINT SIZE, not typed: 1 pt = 0.3528 mm, so 2 pt = 0.7056 mm and 3 pt = 1.0584 mm.
 * The board picks the rule (2 pt up to 2.5 mm, 3 pt above), and the cutback is half of it: 0.3528 mm and 0.5292 mm.
 */
import type { ComputedDieLine } from '../types/dieline';
import { applyCreaseCutback } from './creaseCutback';

/** Points per millimetre, exact by definition of the point. */
export const MM_PER_POINT = 0.3528;

/** The cutting rule the board calls for: 2 pt up to 2.5 mm, 3 pt above it. */
export const cutRulePoints = (d: number): 2 | 3 => (Number(d) >= 2.5 ? 3 : 2);

/** That rule's width in millimetres, computed from the points. */
export const CUT_RULE_WIDTH_MM = (d: number): number => Math.round(cutRulePoints(d) * MM_PER_POINT * 10000) / 10000;

/** Half the rule's width: how far a crease stops short of the knife that meets it. */
export const creaseCutbackMM = (d: number): number => Math.round(0.5 * CUT_RULE_WIDTH_MM(d) * 10000) / 10000;

/**
 * The drawing as it is written out: the same paths, with every crease shortened by the cutback. The input is not
 * touched - the model keeps its own geometry - and a drawing whose cutback is already stated keeps its stated value.
 */
export function withOutputCutback<T extends ComputedDieLine>(computed: T): T {
  const mm = (computed as any).creaseCutbackMM ?? creaseCutbackMM(Number((computed as any).resolved?.d ?? 0.5));
  if (!(mm > 0)) return computed;
  const cut = applyCreaseCutback((computed.paths ?? []) as any, mm);
  if (!cut.shortened && !cut.tooShort) return computed;
  return { ...computed, paths: cut.paths } as T;
}
