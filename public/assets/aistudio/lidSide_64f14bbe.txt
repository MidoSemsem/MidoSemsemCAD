/**
 * WHICH SIDE THE LID IS ON, AS ONE PREDICATE (Mido, 2026-12-21, through main).
 *
 * His rule, for the stepped shelf: "STEPs is available whenever the lid sits on the short side of the box - Lid on B
 * alone, Lid on B with Centered, Lid on B with Mirror, or any other option that is available together with Lid B. It
 * is disabled when the lid is on A." And the instruction that came with it: read the resolved position, not the radio.
 *
 * The model already carries the resolved position in one field, lidPosition, whose four values are the four
 * combinations of the strip's two ideas (Centered, Lid on B):
 *   left          Lid on A
 *   center-right  Centered, lid on A
 *   center-left   Centered, lid on B
 *   right         Lid on B
 * so "the lid is on B" is exactly 'right' or 'center-left' - the same test the strip already uses for its Lid on B
 * checkbox (isSideB), which is why this lives here rather than being written a third time.
 *
 * THIS CHANGED A DRAWING GATE. The crash-lock bottom used to draw the step at 'right' and 'center-right' - that is,
 * Lid on B and Centered-on-A. The second of those is the lid on A, which his rule excludes, and it omitted
 * 'center-left', which his rule includes. The gate now follows the rule; the step's own geometry is unchanged.
 */
export function lidIsOnBSide(lidPosition: unknown): boolean {
  return lidPosition === 'right' || lidPosition === 'center-left';
}

/**
 * WHERE THE LID GOES WHEN A AND B SWAP (Mido, 2026-12-21, through main: "swap A-B changes the position of the lid, like
 * Lid on A/B, or according to what is correct for each box"). Swapping the two numbers alone left the lid on the side
 * it was on, which after a swap is the narrow side - the box was drawn with its closure on the wrong panel.
 *
 * Each box keeps its own rule; this function only knows the one rule the program already states for the crash lock:
 * the lid sits on the WIDER side, and centred when the two sides are equal. Other families keep the side they were on,
 * because for them the side is his choice, not a consequence of the numbers - the swap must not silently move it.
 */
export function lidPositionAfterSwap(
  next: { A?: number; B?: number; boxType?: string; basicBottomClosure?: string; lidPosition?: unknown }
): unknown {
  const isCrashLock = next.boxType === 'crash-lock' || (next.boxType === 'basic' && next.basicBottomClosure === 'crash-lock');
  if (!isCrashLock) return next.lidPosition;
  const A = Number(next.A ?? 0);
  const B = Number(next.B ?? 0);
  if (!Number.isFinite(A) || !Number.isFinite(B)) return next.lidPosition;
  if (Math.abs(A - B) < 1e-9) return 'center-right'; // equal sides: centred, which is the strip's Centered
  return A > B ? 'left' : 'right';                  // the wider side carries the lid
}
