/**
 * THE FLUTE IS A TYPE, NOT A THICKNESS (2026-12-17, C-139).
 *
 * Measured from the vendor's own ParamTemplates stream inside the .evd files (plain uncompressed text, so these are their
 * values, not an inference): eleven flute designations, each carrying its height in mm. The corrugated corrections are all
 * switch() over these names - SlotWidth and GLWidth included - so a corrugated drawing cannot be right unless the flute is
 * known. We had no flute type at all before this: one thickness and a flag, which is why the glue flap and the slot were
 * single values that happened to be correct only on flE.
 *
 * CORRECTED 2026-12-19 01:25. This comment used to say "fd(), the flute dimension, is derived from the chosen type". The
 * corpus says otherwise and the correction is kept here rather than quietly overwritten: across 1,416 distinct catalogue
 * expressions that call fd(), it appears 766 times as the second argument of a correction function whose cited signature
 * names that parameter FD - the DIRECTION - and ZERO times in arithmetic and ZERO times as a switch selector. So fd() is
 * the flute DIRECTION (fdX = 0 along X, fdY = 90 along Y), and NOTHING in his vocabulary returns the flute height as a
 * function: the height is a VALUE attached to the type, and FLUTE_HEIGHT_MM below is a TABLE, not a derivation. Code that
 * needs the height reads the type and looks it up here; no flute-height function may be invented.
 *
 * The ladders below are theirs, verbatim, in the order of FLUTE_TYPES.
 */
export const FLUTE_TYPES = ['flF', 'flE', 'flB1', 'flB', 'flC', 'flEB', 'flA', 'flEC', 'flBC', 'flBCB', 'flACC'] as const;
export type FluteType = (typeof FLUTE_TYPES)[number];

/** Their flute heights in mm, in the same order as FLUTE_TYPES. */
export const FLUTE_HEIGHT_MM: Record<FluteType, number> = {
  flF: 0.9, flE: 1.5, flB1: 2.0, flB: 3.0, flC: 4.0, flEB: 4.4, flA: 4.8, flEC: 5.3, flBC: 6.9, flBCB: 9.0, flACC: 12.0,
};

/** Their GLWidth ladder: glue flap width by flute type, 25 to 70 mm. */
export const GLUE_FLAP_WIDTH_BY_FLUTE: Record<FluteType, number> = {
  flF: 25, flE: 25, flB1: 25, flB: 30, flC: 30, flEB: 30, flA: 35, flEC: 35, flBC: 40, flBCB: 50, flACC: 70,
};

/** Their SlotWidth ladder: slot width by flute type, 3 to 15 mm. */
export const SLOT_WIDTH_BY_FLUTE: Record<FluteType, number> = {
  flF: 3, flE: 3, flB1: 3, flB: 6, flC: 6, flEB: 6, flA: 8, flEC: 8, flBC: 10, flBCB: 12, flACC: 15,
};

export const FLUTE_DIRECTION: Record<'fdX' | 'fdY', number> = { fdX: 0, fdY: 90 };

export function isFluteType(v: unknown): v is FluteType {
  return typeof v === 'string' && (FLUTE_TYPES as readonly string[]).includes(v);
}

/**
 * The refusal, not a default. A corrugated drawing with no flute chosen used to fall through to a single value that is only
 * correct on flE; that is a silent decision, and it produces a plausible wrong drawing. It refuses with the numbers instead.
 * Folding board does not need a flute and never reaches this.
 */
export function requireFlute(flute: string | undefined, board: number, isCorrugated: boolean): FluteType | null {
  if (!isCorrugated) return null;
  if (flute === undefined || flute === '') {
    throw new Error(
      `This is a corrugated drawing at board ${board.toFixed(2)} mm and no flute type is chosen. The glue flap and the slot ` +
      `are sized by the flute (${FLUTE_TYPES.join(', ')}), so the drawing cannot be made until one is picked - the value is ` +
      `not assumed.`
    );
  }
  if (!isFluteType(flute)) {
    throw new Error(`"${flute}" is not one of the flute types: ${FLUTE_TYPES.join(', ')}.`);
  }
  return flute;
}

/** Glue flap width for a corrugated drawing, from their ladder. */
export function glueFlapWidthForFlute(flute: FluteType): number {
  return GLUE_FLAP_WIDTH_BY_FLUTE[flute];
}

/** Slot width for a corrugated drawing, from their ladder. */
export function slotWidthForFlute(flute: FluteType): number {
  return SLOT_WIDTH_BY_FLUTE[flute];
}

/** fd(): the flute dimension, derived from the chosen type. */
export function fluteDimension(flute: FluteType): number {
  return FLUTE_HEIGHT_MM[flute];
}

/**
 * MIGRATION, STATED RATHER THAN SILENT (2026-12-17, approved by Mido).
 *
 * A corrugated project saved before the flute existed carries no fluteType. Drawing it needs one, and there is no option where
 * nothing moves: their SlotWidth becomes ladder-driven for the first time, so corrugated drawings move. He approved the stated
 * assumption over a refusal, knowing that.
 *
 * The assumption is not "always flE". In their model the board thickness IS the flute (d is bound to flE at 1.5), so the flute is
 * the type whose height equals the board: 1.5 -> flE, 3.0 -> flB, 0.9 -> flF, and so on. Where the board matches no flute height
 * exactly, it falls back to flE and the drawing must say so - an assumption printed on the drawing is checkable, a silent one is not.
 */
export function fluteForBoard(board: number): { flute: FluteType; exact: boolean } {
  for (const f of FLUTE_TYPES) {
    if (Math.abs(FLUTE_HEIGHT_MM[f] - board) < 0.01) return { flute: f, exact: true };
  }
  return { flute: 'flE', exact: false };
}

/**
 * The sentence a drawing carries when the flute was assumed rather than chosen.
 *
 * The inexact case must not read as if the flute was derived (main, 2026-12-17): a board that matches no flute height is most
 * likely a multiwall, and the flute list is single-wall heights, so the fallback is ARBITRARY on exactly the boards where it is
 * most likely to be the wrong construction. The note says that in those words instead of dressing it up as a derivation.
 */
export function fluteAssumptionNote(board: number, flute: FluteType, exact: boolean): string {
  return exact
    ? `Flute ${flute} (${FLUTE_HEIGHT_MM[flute].toFixed(1)} mm), taken from the board thickness ${board.toFixed(2)} mm because this project carries no flute of its own. The glue flap and the slot follow ${flute}.`
    : `Flute ${flute} ASSUMED, and the assumption is arbitrary, not derived: the board is ${board.toFixed(2)} mm, which matches no flute height (${FLUTE_TYPES.map((f) => `${f} ${FLUTE_HEIGHT_MM[f]}`).join(', ')}). A board that matches no single-wall height is most likely a multiwall, which this list does not carry. The glue flap and the slot follow ${flute} until a flute is chosen.`;
}
