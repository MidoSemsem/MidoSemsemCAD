/**
 * THE BURGER'S STEAM VENTS, ONE DEFINITION (2026-12-15).
 *
 * The rule used to be a bare `bSpanY < 50 || rearSpan < 16` in two places - sharedContext.ts and the Illustrator
 * template body - with no source in his files, no standard and no register entry. It was invisible while the burger
 * family clamped A and B up to 50 (C-081), and became visible the moment that clamp came out.
 *
 * A vent is drawn when the two circles actually fit on the rear wall with the clearance the burger guard already uses,
 * and not because a dimension passed a minimum. The numbers below are the only copy; the Studio reads them through
 * `burgerVentPlan`, and the Illustrator template body gets them interpolated into `BURGER_VENT_ES3`, so the two cannot
 * drift. `tools/checks/burgerVents.check.ts` compares the two plans across a size sweep and fails if they ever differ.
 */
export const BURGER_VENT = {
  /** Circle radius: the rear wall's depth times a fraction, held between a floor and a ceiling. */
  radiusFrac: 0.2,
  radiusMin: 3.5,
  radiusMax: 6.5,
  /** Where the two circles sit along the rear wall's span, as fractions of it. */
  centreFracs: [0.3, 0.7] as const,
  /** Clearance from the wall's own edges and between the two circles: the 1.0 mm the burger guard uses. */
  edgeClearance: 1.0,
} as const;

export interface BurgerVentPlan {
  r: number;
  ys: number[];
}

/** The vents, or null when they do not fit. Fit is the only condition: no minimum on B, no minimum on the wall. */
export function burgerVentPlan(bSpanY: number, rearSpan: number): BurgerVentPlan | null {
  const r = Math.min(BURGER_VENT.radiusMax, Math.max(BURGER_VENT.radiusMin, rearSpan * BURGER_VENT.radiusFrac));
  const ys = BURGER_VENT.centreFracs.map((f) => bSpanY * f);
  const clr = BURGER_VENT.edgeClearance;
  for (const y of ys) {
    if (y - r < clr) return null;
    if (bSpanY - y - r < clr) return null;
  }
  // the two circles must not touch, and must keep the same clearance from each other
  if (ys[1] - ys[0] < 2 * r + clr) return null;
  // and the circle must fit across the rear wall's own width
  if (rearSpan < 2 * r + clr) return null;
  return { r, ys };
}

/**
 * The same rule in ES3 for the Illustrator template body, which runs outside this build. The numbers are interpolated
 * from BURGER_VENT above, so there is one set of numbers even though the function is written in ES3.
 */
export const BURGER_VENT_ES3 =
  'function burgerVentPlan(bSpanY, rearSpan) {\n' +
  `            var rFrac = ${BURGER_VENT.radiusFrac}, rMin = ${BURGER_VENT.radiusMin}, rMax = ${BURGER_VENT.radiusMax};\n` +
  `            var c1 = ${BURGER_VENT.centreFracs[0]}, c2 = ${BURGER_VENT.centreFracs[1]}, clr = ${BURGER_VENT.edgeClearance};\n` +
  '            var r = Math.min(rMax, Math.max(rMin, rearSpan * rFrac));\n' +
  '            var y1 = bSpanY * c1, y2 = bSpanY * c2;\n' +
  '            if (y1 - r < clr || bSpanY - y1 - r < clr) return null;\n' +
  '            if (y2 - r < clr || bSpanY - y2 - r < clr) return null;\n' +
  '            if (y2 - y1 < 2 * r + clr) return null;\n' +
  '            if (rearSpan < 2 * r + clr) return null;\n' +
  '            return { r: r, ys: [y1, y2] };\n' +
  '        }';
