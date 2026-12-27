/**
 * The imported template's corner treatment, as a FEATURE of the import and not of any catalogue family.
 *
 * His 4C-Straight corner is a 0.50 mm step cut at each corner with the wall line offset by it (measured 2026-12-18:
 * four 0.50 stubs at the base corners, four 40.00 wall cut lines offset by 0.50, four 40.50 corner edges). Our catalogue
 * family draws a 3.00 mm chamfer with three diagonal creases instead, and it keeps them: this module never edits a family.
 * It builds the corner his file draws, once, and the caller places it at each corner.
 *
 * Coordinates are the corner's own local frame, with the blank corner at (0,0) and the base corner at (step, step) -
 * the caller rotates and translates for the four corners.
 */
export interface CornerSegments {
  /** In the corner's local frame: cut segments, each [x1, y1, x2, y2]. */
  cuts: Array<[number, number, number, number]>;
  /** The wall line's offset, in mm, so a caller can place it without re-deriving the treatment. */
  step: number;
}

/** DECLARED: his corner step, measured from his own entities. Not a fitted number. */
export const HIS_CORNER_STEP_MM = 0.5;

export const cornerTreatment = (step = HIS_CORNER_STEP_MM, wall = 40): CornerSegments => ({
  step,
  cuts: [
    // the stub: from the base corner along the wall by the step
    [0, 0, 0, step],
    // the wall line, offset from the base corner by the step
    [0, step, wall, step],
  ],
});

/**
 * The same treatment at all four corners of a blank whose walls are `wall` deep, in blank coordinates.
 *
 * His frame, measured: the treatment sits at the BASE corner, not at the blank corner. For the bottom-left base corner at
 * (wall, wall) his two entities are a 0.50 stub along the base edge (40.00,40.00 -> 40.00,40.50) and the wall line offset
 * by that 0.50 running from the blank's outer edge to the base corner (0.00,40.50 -> 40.00,40.50). The 40.50 corner edge
 * from the blank corner is part of the blank boundary, not of the treatment.
 */
export const cornerTreatments = (
  width: number,
  height: number,
  wall: number,
  step = HIS_CORNER_STEP_MM
): Array<[number, number, number, number]> => {
  const out: Array<[number, number, number, number]> = [];
  // Each corner: the base corner, and the two OUTWARD directions (one per axis). The blank corner is the base corner
  // pushed out by the wall along both. Measured frame, bottom-left: base (40,40), blank (0,0), out = (-1, -1).
  const corners: Array<{ cx: number; cy: number; ox: number; oy: number }> = [
    { cx: wall, cy: wall, ox: -1, oy: -1 },
    { cx: width - wall, cy: wall, ox: 1, oy: -1 },
    { cx: width - wall, cy: height - wall, ox: 1, oy: 1 },
    { cx: wall, cy: height - wall, ox: -1, oy: 1 },
  ];
  for (const c of corners) {
    const bx = c.cx + c.ox * wall;          // blank corner x
    const by = c.cy + c.oy * wall;          // blank corner y
    const innerY = c.cy - c.oy * step;      // the offset line sits one step INSIDE the base
    // the stub: from the base corner one step inward, along the corner fold
    out.push([c.cx, c.cy, c.cx, innerY]);
    // the wall line, offset by the step, running out to the blank edge
    out.push([bx, innerY, c.cx, innerY]);
    // the corner block, closed the way his file closes it: down the side, along the blank edge, up the step
    out.push([bx, innerY, bx, by]);
    out.push([bx, by, c.cx, by]);
    out.push([c.cx, by, c.cx, innerY]);
  }
  return out;
};
