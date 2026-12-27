/**
 * THE RECEIVING SIDE'S DEPTH IS A DECISION MADE FROM THE BOARD (2026-12-16, C-128).
 *
 * His numbers, from his own voice note: on ordinary folding board the lock height is about 3 mm, on corrugated or
 * high-grammage carton about 5 mm, "so he is sure it went down and held and will not slip back out". Checked against the
 * vendor before adopting them, and their model carries the same rule as a function of the board:
 *
 *   Tiefe Seitenverschlussloch (side lock hole depth)   = 2*d()      -> 3.00 mm at board 1.5, 5.00 mm at board 2.5
 *   Hoehe Verschlusszunge (lock tongue height)          = THDC(d())  -> 2.25 mm at board 1.5
 *
 * So 3 and 5 are not his private convention: they are their 2 x board at the two board thicknesses he names, and they
 * agree. His numbers are taken as FLOORS, not as defaults - the depth never falls below them, and the board may push it
 * higher (board 3.0 gives 6.00 mm). When the geometry cannot reach the floor the drawing refuses with the numbers rather
 * than shrinking the opening.
 */
export const RECEIVING_DEPTH_FLOOR_FOLDING = 3.0; // mm, HIS floor on folding board
export const RECEIVING_DEPTH_FLOOR_CORRUGATED = 5.0; // mm, HIS floor on corrugated / high-grammage carton

export function receivingLockDepth(board: number, isCorrugatedBoard: boolean): {
  depth: number; fromBoard: number; floor: number; isCorrugated: boolean;
} {
  const fromBoard = 2 * board; // their own expression, Tiefe Seitenverschlussloch = 2*d()
  const floor = isCorrugatedBoard ? RECEIVING_DEPTH_FLOOR_CORRUGATED : RECEIVING_DEPTH_FLOOR_FOLDING;
  return { depth: Math.max(fromBoard, floor), fromBoard, floor, isCorrugated: isCorrugatedBoard };
}

/**
 * THE RECEIVING OPENING HAS A HEIGHT ON CORRUGATED, AND ON FOLDING BOARD IT IS STILL A SLIT (2026-12-16, C-134, his rule).
 *
 * His rule, as it reached us: on corrugated the receiving side is a CLOSED OPENING sized from the board with a 3 mm minimum; on
 * folding board it stays a single-knife slit, and a slit in folding board is legitimate. Asked which of the two readings of the
 * height was right, because "minimum 3 mm" read literally gives max(board, 3.00) - an opening exactly as thick as the ear at board
 * 3.00, no clearance, which contradicts his own rule that the opening is always a little wider than the lock that goes into it. He
 * answered: board + 2.00 floored at 3.00, the 2.00 being the same clearance their length already carries (TL+2, C-131) and the
 * 3.00 his makeable floor.
 *
 * So the height is max(board + 2.00, 3.00): 3.00 / 3.50 / 5.00 at boards 0.50 / 1.50 / 3.00 - the same three numbers as the tongue,
 * because it is the same rule read across the other axis. The flute is deliberately NOT consulted: we model board thickness and a
 * corrugated flag and nothing else, and a flute table invented inside a lock fix is how a number nobody can source gets into a
 * drawing.
 */
export const RECEIVING_OPENING_FLOOR = 3.0; // mm, his makeable floor for the closed opening

export function receivingOpeningHeight(board: number, isCorrugatedBoard: boolean): {
  height: number; isSlit: boolean; fromBoard: number; floor: number; clearance: number;
} {
  if (!isCorrugatedBoard) {
    // Folding board keeps the single-knife slit: height 0 is the slit, not a small opening.
    return { height: 0, isSlit: true, fromBoard: 0, floor: 0, clearance: 0 };
  }
  const clearance = RECEIVING_WIDTH_CLEARANCE; // their TL+2, the same 2.00 the length carries
  const fromBoard = board + clearance;
  return { height: Math.max(fromBoard, RECEIVING_OPENING_FLOOR), isSlit: false, fromBoard, floor: RECEIVING_OPENING_FLOOR, clearance };
}

/**
 * THE OPENING IS WIDER THAN THE TONGUE BY THEIR OWN CLEARANCE (2026-12-16, C-131).
 *
 * His rule: the opening of any lock is always a little wider than the lock that goes into it - enough that it enters freely,
 * small enough that it still holds and grips it. It must not be the same size, because then it will not go in.
 *
 * Their expressions, read on the same family (dbId 42408): the tongue's length is `Lss/8` = 56.63 mm and the hole's length is
 * `TL+2` = 58.63 mm, so their hole is the tongue plus 2.00 mm. Across the wall their two are the same number - tongue depth
 * `THDC(d())` = 4.50 and hole width `HWDC0x(d(), fd())` = 4.50 - so their clearance lives on the length only, and it is 2.00 mm.
 * Ours were 1.50 mm at board 1.50 and 0.50 mm at board 0.50, both from `tabW + d`; this replaces them with their 2.00 mm.
 */
export const RECEIVING_WIDTH_CLEARANCE = 2.0; // mm, their `TL+2` on the tongue length

export function receivingLockWidth(tongueWidth: number): { width: number; clearance: number } {
  if (!(tongueWidth > 0)) {
    // Refused with the numbers rather than drawing an opening with no clearance.
    throw new Error(
      `The receiving opening cannot be sized: the tongue has no width (${tongueWidth.toFixed(2)} mm), so the ` +
      `${RECEIVING_WIDTH_CLEARANCE.toFixed(2)} mm clearance would leave nothing to cut.`
    );
  }
  return { width: tongueWidth + RECEIVING_WIDTH_CLEARANCE, clearance: RECEIVING_WIDTH_CLEARANCE };
}

/**
 * THE TONGUE IS THE BOARD PLUS 2.00 mm, FLOORED AT HIS 3.00 mm (2026-12-16, C-132, his rule).
 *
 * His words: "if the paper is 3 mm thick, the tongue cannot be 3 mm, because then it will not hold. It must pass the paper
 * thickness by at least 2 mm, so the tongue is 5 mm." So the tongue passes the board by 2.00 mm and never goes under his 3.00 mm
 * makeable minimum.
 *
 * It reproduces both numbers he gave earlier, which is why it is the rule and not a number: board 3.00 -> 5.00 (his corrugated
 * number) and board 0.50 -> 2.50, floored to 3.00 (his duplex number).
 *
 * THEIR EXPRESSION IS 1.5 x BOARD (THDC(d())), which gives 4.50 at board 3.00 against his 5.00. His rule wins here: he gave an
 * explicit rule of his own, so nobody should "correct" this back to theirs.
 */
export const TONGUE_PAST_BOARD = 2.0; // mm, how far the tongue passes the board
export const TONGUE_FLOOR = 3.0; // mm, his makeable minimum for the tongue

export function tongueHeight(board: number): { height: number; pastBoard: number; floor: number; floored: boolean } {
  const raw = board + TONGUE_PAST_BOARD;
  return { height: Math.max(raw, TONGUE_FLOOR), pastBoard: TONGUE_PAST_BOARD, floor: TONGUE_FLOOR, floored: raw < TONGUE_FLOOR };
}
