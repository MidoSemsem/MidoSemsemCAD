/**
 * The B14.02.00.00 buffer-wall tray profiles, in one place.
 *
 * ECMA B14.02.00.00 (EngView #608) and B14.02.00.00.d (#612): "Unglued Self-Locking with Four Buffer Walls -
 * Locking Flaps with Fold-Over Expansion Piece". Proportions are fractions of the wall height H, measured from
 * the library flat, +-0.7 mm.
 *
 * They live in their own module because two readers need the same numbers: the drawing in
 * `handlers/trayHandlers.ts` and the height bound in `featureRules.ts`. Importing the handler from the rule
 * file would close a cycle (handler -> sharedContext -> machineLimits -> featureRules), so the numbers sit
 * below both of them instead, and the bound cannot drift from the drawing it describes.
 */
export interface BufferWallProfile {
  P: number; F: number; L: number; // fold-over panel, expansion flap, lip
  sideIn: number; sideLipIn: number; sideNub: number; // #612 side flap inset, lip inset, nub
  endStrip: number; // #612 end strip beside the flap
  earTaper: number; // ear / wing taper
}

export const B1402_608: BufferWallProfile = { P: 0.49, F: 0.98, L: 0.33, sideIn: 0.49, sideLipIn: 0.49, sideNub: 0, endStrip: 0.49, earTaper: 0.29 };
export const B1402_612: BufferWallProfile = { P: 0.49, F: 0.97, L: 0.46, sideIn: 0.41, sideLipIn: 0.52, sideNub: 0.09, endStrip: 0.46, earTaper: 0.29 };

/**
 * Width of the lip strip left on a #612 wall of length `n` at wall height `h` (mm).
 *
 * The lip runs along the wall between two identical insets, one from each end, so its width is
 * n - 2 * inset * h. At zero the two ends of its outer cut edge meet on the same line; past zero the outline
 * crosses itself. This is the quantity the height bound is built from.
 */
export const b1402dLipWidth = (n: number, h: number, inset: number): number => n - 2 * inset * h;
