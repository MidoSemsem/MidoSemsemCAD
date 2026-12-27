/**
 * The clasp standard.
 *
 * Mido's rule, in his words on 12 December 2026: size does not matter, the clasp is the difference; length, width and
 * height he can change and it is flexible, but the clasp and the technical features like it he cannot change - they
 * must keep closing and hooking together like the standard default, they stay as they are at their proportion through
 * every change in box dimensions, and he cannot lengthen or shorten them because that is what makes the hook close.
 *
 * Two things follow, and both are enforced here rather than asked for at a field:
 *
 *  1. A clasp dimension is never a typed number. It is derived from the box every time the drawing is built.
 *  2. The derivation is proportional where the standard is proportional (the ear hook is H/4 in its own template) and
 *     fixed where the standard is fixed (the EVF31379 clasp holds its ten, twelve, fifteen and four millimetres at
 *     every box size). Which one applies is the template's own expression, never our preference.
 *
 * A stored value that disagrees with the derivation is not used, and the disagreement is reported instead of silently
 * overridden.
 */

import type { DieLineParams } from '../../types/dieline';

export type ClaspField = 'tuckLockWidth' | 'TTH' | 'TCR2';

/** The three fields that describe the clasp. None of them may be typed by a person. */
export const CLASP_FIELDS: readonly ClaspField[] = ['tuckLockWidth', 'TTH', 'TCR2'];

export const CLASP_RULE =
  'The clasp is a standard feature: it is derived from the box on every build and cannot be typed, because its hook only closes at its own proportion. Dimensions flex, the clasp does not.';

export function isClaspField(key: string): key is ClaspField {
  return (CLASP_FIELDS as readonly string[]).includes(key);
}

/** Every clasp field is locked. Kept as a function so a caller cannot lock one and forget another. */
export function claspIsLocked(key: string): boolean {
  return isClaspField(key);
}

export interface StandardClasp {
  width: number;
  height: number;
  notchRadius: number;
  /** How each number was derived, one short line each, for the field note and the report. */
  basis: { width: string; height: string; notchRadius: string };
}

/**
 * The clasp dimensions for a lid of this width, in this style.
 *
 * The proportions are the engine's own published ones, unchanged: the tab is 72 per cent of the lid panel (never under
 * 10 mm, never over 80 mm), the height follows the style (width minus 5 for a standard tuck lock, 44 per cent of the
 * width for the others), and the notch is 22 per cent of the width between 3.5 and 10 mm. What changed is only where
 * the numbers come from: the box, not the form.
 */
export function standardClasp(input: { lidPanelWidth: number; style: string; tabWidth?: number }): StandardClasp {
  const lid = Number.isFinite(input.lidPanelWidth) && input.lidPanelWidth > 0 ? input.lidPanelWidth : 80;
  // THE CAUSE OF THE CLASP NOT FLEXING (measured 2026-12-15): this read
  //     max(10, min(max(80, lid * 0.72), lid))
  // which for any lid under 111 mm returns the LID ITSELF (max(80, ...) wins, then min(..., lid) clamps to lid), so the
  // tab was 100 per cent of the lid panel at small sizes and 72 per cent at large ones - the share was not constant, and
  // the emitter's own span cap then pushed it past 100 per cent on a skewed box. The doc comment above has always said
  // what was intended: 72 per cent of the lid panel, never under 10 mm, never over 80 mm. This is that expression.
  const width = Math.min(80, Math.max(10, lid * 0.72));
  const height =
    input.style === 'standard-tuck-lock'
      ? Math.max(4, roundHalf(width - 5))
      : roundHalf(Math.min(20, Math.max(8, width * 0.44)));
  // THE NOTCH FOLLOWS THE TAB THAT IS DRAWN, NOT THE LID PANEL (measured 2026-12-20). 1.1.97.9 drew the pull notch at
  // r 4.50 on a 20 mm tab - 22 per cent of 20, rounded to the half millimetre. After the 98 line this radius was taken
  // from the 50.4 mm lid panel instead, so the same 20 mm tab carried r 7.20 (1.1.98.154 vs 1.1.97.9, 100x70x150,
  // read from the SVG). When his width is the number the tab is drawn from, that number is what the notch follows.
  const notchBasis = Number.isFinite(input.tabWidth) && (input.tabWidth as number) > 0 ? (input.tabWidth as number) : width;
  const notchRadius = notchRadiusFor(notchBasis);
  return {
    width: roundHalf(width),
    height,
    notchRadius,
    basis: {
      width: `${roundHalf(width)} mm = 72 per cent of the ${roundHalf(lid)} mm lid panel, held between 10 and 80 mm`,
      height:
        input.style === 'standard-tuck-lock'
          ? `${height} mm = the tab width less 5 mm, the standard tuck lock proportion`
          : `${height} mm = 44 per cent of the tab width, held between 8 and 20 mm`,
      notchRadius: `${notchRadius} mm = 22 per cent of the ${roundHalf(notchBasis)} mm tab width, held between 3.5 and 10 mm`,
    },
  };
}

/** The pull notch's radius for a tab of this width: 22 per cent of it, held between 3.5 and 10 mm, to the half mm. */
export function notchRadiusFor(tabWidth: number): number {
  return roundHalf(Math.min(10, Math.max(3.5, tabWidth * 0.22)));
}

function roundHalf(x: number): number {
  return Math.round(x * 2) / 2;
}

export interface ClaspDisagreement {
  field: ClaspField;
  stored: number;
  standard: number;
}

/**
 * A stored clasp value that the drawing will not use. Reported so the field can say so, instead of the number being
 * quietly replaced.
 */
export function claspDisagreements(params: Partial<DieLineParams>, standard: StandardClasp): ClaspDisagreement[] {
  const out: ClaspDisagreement[] = [];
  const check = (field: ClaspField, stored: unknown, std: number) => {
    if (typeof stored !== 'number' || !Number.isFinite(stored)) return;
    if (Math.abs(stored - std) > 0.001) out.push({ field, stored, standard: std });
  };
  check('tuckLockWidth', params.tuckLockWidth, standard.width);
  if (params.tuckLockHeightAuto === false) check('TTH', params.TTH, standard.height);
  if (params.tuckLockNotchAuto === false) check('TCR2', params.TCR2, standard.notchRadius);
  return out;
}

/**
 * The lock as ONE pair of numbers, so the tab and the slot cannot be clamped by different rules.
 *
 * The fault this replaces (measured 2026-12-15): the tab was clamped by the standard's clasp width (up to 80 mm) while
 * the slot was clamped by the available span on its own panel, so at a small box the two parted company - a 24.50 mm
 * tab against a 9.02 mm slot, a tab that cannot hook a slot a third of its width, in a drawing the verifier passed.
 *
 * The relation the lock holds at every size, from the emitter's own comment ("slotW = neck + 1.5*d, strictly narrower
 * than barbed ears"): the neck that enters the slot is NARROWER than the slot by nothing and the ears stand proud; the
 * slot is as wide as the neck less nothing, and the interference is what the ears make. Concretely:
 *   usable span  what the panel can carry, 82 per cent of the edge between its end margins
 *   slot width   the standard's clasp width, capped by that usable span
 *   neck width   the slot width less the interference (1.5 calipers, never under 0.8 mm)
 * so the neck always enters the slot and the ears always stand proud by the same amount, at every size.
 */
export function tuckLockPair(input: {
  span: number;
  caliper: number;
  style: string;
  lidPanelWidth: number;
  /** The wall the tab hangs on. It limits the height, and the height and the width keep their relation THROUGH it. */
  wallDepth?: number;
  /**
   * What the LOCK can carry, shared by both halves. The tab and the slot sit on edges of different lengths, so each
   * edge's own span gives a different capacity and the two halves part company again at small sizes (measured: a 22.98
   * tab against a 9.02 slot on a 35 x 25 box). The box's short side is the quantity both halves know, so it is what
   * the lock is sized from.
   */
  capacity?: number;
  /**
   * HIS WIDTH (Mido, 2026-12-20): when the lock's width is a number he set, that number IS the tab's width. The height
   * keeps its own relation to it (width less 5 for the standard tuck lock), so a 20 mm width gives a 15 mm height
   * without anyone deriving the height separately.
   */
  tabWidthOverride?: number;
}): { tabW: number; tabH: number; slotW: number; interference: number } {
  const clasp = standardClasp({ lidPanelWidth: input.lidPanelWidth, style: input.style });
  const interference = Math.max(0.8, 1.5 * input.caliper);
  // THE SLOT KEEPS THE STRIPPING MINIMUM FROM THE EDGE (3.0 mm, the rule the verifier itself states at
  // geometryVerifier.ts 1146: a waste sliver under it cannot be stripped). Without this the slot grew to 82 per cent of
  // the capacity and its end sat 2.25 mm from the flap's side cut on a 35 x 25 box - under the minimum, and the verifier
  // reported a 0.60 mm gap there. The two caps together: 82 per cent of what the lock can carry, and 3 mm clear at each end.
  const cap = input.capacity ?? input.span;
  const usable = Math.max(8, Math.min(cap * 0.82, cap - 6));
  // The tab's height follows its width (width less 5 for the standard tuck lock). A shallow wall caps the height, so
  // the WIDTH is capped by the same relation rather than the height being cut on its own: cut the height alone and the
  // clasp stops being the standard's shape, which is the complaint that started this.
  const heightCap = input.wallDepth && input.wallDepth > 0 ? input.wallDepth * 0.42 : Infinity;
  const maxTabW = Math.min(clasp.width - interference, usable - interference, heightCap + 5);
  const tabW = input.tabWidthOverride !== undefined && Number.isFinite(input.tabWidthOverride)
    ? Math.max(4, Number(input.tabWidthOverride))
    : Math.max(4, maxTabW);
  const slotW = tabW + interference;
  const tabH = Math.max(4, input.style === 'standard-tuck-lock' ? tabW - 5 : Math.min(20, Math.max(8, tabW * 0.44)));
  return { tabW, tabH, slotW, interference };
}
