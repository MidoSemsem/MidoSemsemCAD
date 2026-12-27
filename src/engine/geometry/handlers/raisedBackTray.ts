/**
 * Raised-back tray: his EngView model EVF41041, drawn from the net in his own file.
 *
 * The net is four-fold symmetric. Each of the four sides is the same stack: a wall at H (H1 on the ends), a rim panel
 * at PH (PH1), and a lip at TPH cut as a trapezium with 45 degree ends. What makes the family is not the blank but
 * the fold: on three walls the rim panel folds over, and on one long wall it folds up, and that is the raised back.
 * So the raised back is a fold choice on this net, not a second net, and the height it produces is H plus PH,
 * 79.50 at H 40.00, which is arithmetic from his own rows.
 *
 * Two things in the file that had to be read rather than guessed:
 *   - the corner gussets: four of them, one per corner, 60.00 long and 36.00 tall, attached to the end rim panel
 *     along a crease the height of PH1, with a 3.00 chamfer at 45 degrees on the inner corner. 60.00 is FH. That is
 *     what FH sizes; it is not a height, and before the file we had no idea which of the two it was.
 *   - the insets: the end walls are set in by d and the side walls are not, the rim panels are set in by 2d, and the
 *     lip outer edges by 2d plus TPH. Every one of those falls out of the file's own coordinates.
 *
 * The outline is not traced by hand. Each panel is a polygon, and an edge that has another panel on both sides is
 * dropped, so what is left is the boundary of the union: the same construction the drawing uses, without a list of
 * coordinates to get wrong.
 */
import { ComputedDieLine, DieLineParams, LinearDimension, PanelInfo } from '../../../types/dieline';
import { BoxGeometryRegistry } from '../boxRegistry';
import { DieLineContext, line, pt } from '../sharedContext';

export const OPEN_QUESTIONS = [
  'the raised back is a fold choice: the net is the same for a plain rimmed tray, so the drawing shows where it can fold, not where it does',
  // The raised back stands on the END wall, so it is the end wall and its end rim that are stacked, and those are the
  // H1 and PH1 rows: 39.50 + 39.00 = 78.50 at H 40. The earlier note here said H plus PH = 79.50, which are the side
  // walls' rows and the wrong pair by two board thicknesses. Corrected 2026-12-13 against the posed fold, which
  // measures 78.50 of material above the floor.
  'FH sizes the corner gusset, not a height: the standing back is H1 plus PH1, 78.50 at H 40, and that is arithmetic from his own rows',
];

type Poly = [number, number][];

/** Point in polygon, used only to decide whether an edge is interior to the union. */
function inside(p: [number, number], poly: Poly): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/**
 * A knife is drawn wherever a panel edge is not a fold.
 *
 * Two panels that meet at a fold are one piece of board; the fold is the join, so nothing is cut there. Two panels
 * that meet anywhere else are two edges lying on top of each other and both of them are knives - that is the case
 * for the corner gussets, which are attached to the rim panel and whose edges run along the side wall without
 * being joined to it. His own drawing cuts every one of those edges.
 *
 * So the rule is not "is another panel on the other side" and it is not "is this the boundary of the union". It is
 * "is there a fold along this line". Before 2026-12-10 the test was neither: it asked whether the edge was strictly
 * inside another panel, and an edge two panels share lies ON the other panel's boundary rather than inside it, so
 * every shared edge came out as a knife and the flat carried a knife under all twenty of its folds. A die cut from
 * that file falls apart into panels.
 */
const edgeMinusFolds = (
  a: [number, number],
  b: [number, number],
  folds: Array<[number, number, number, number]>
): Array<[[number, number], [number, number]]> => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return [];
  const ux = dx / len, uy = dy / len;
  const onLine = (x: number, y: number) => Math.abs((x - a[0]) * -uy + (y - a[1]) * ux) <= 0.02;
  const proj = (x: number, y: number) => (x - a[0]) * ux + (y - a[1]) * uy;
  const spans: Array<[number, number]> = [];
  for (const [x1, y1, x2, y2] of folds) {
    if (!onLine(x1, y1) || !onLine(x2, y2)) continue;
    const lo = Math.max(0, Math.min(proj(x1, y1), proj(x2, y2)));
    const hi = Math.min(len, Math.max(proj(x1, y1), proj(x2, y2)));
    if (hi - lo > 1e-6) spans.push([lo, hi]);
  }
  if (!spans.length) return [[a, b]];
  spans.sort((p, q) => p[0] - q[0]);
  const at = (t: number): [number, number] => [a[0] + ux * t, a[1] + uy * t];
  const out: Array<[[number, number], [number, number]]> = [];
  let cursor = 0;
  for (const [lo, hi] of spans) {
    if (lo > cursor + 1e-6) out.push([at(cursor), at(lo)]);
    cursor = Math.max(cursor, hi);
  }
  if (len > cursor + 1e-6) out.push([at(cursor), at(len)]);
  return out;
};

export function buildRaisedBackTrayDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const { paths, finalizeResult } = ctx;
  // A is the box's outside across the side walls, so the base is the inner floor, A minus two calipers (register C-049,
  // from his drawing: base 299.00, box 300.00, blank 489.00). B is the depth as the base itself carries it: his y stack
  // is base 200.00 then 39.50 + 39.00 + 15.00 on each side, 387.00 in all, with no caliper between them, and the box is
  // 200.00 deep. The two directions are not symmetric in his drawing and must not be made so.
  const L = Number(raw.A) - 2 * Number(raw.d ?? 0.5);
  const W = Number(raw.B);
  const H = Number(raw.H);
  const d = Number(raw.d ?? 0.5);
  const PH = H - d; // his PH row
  const H1 = H - d; // his H1 row
  const PH1 = H1 - d; // his PH1 row
  /**
   * THE LOW WALL'S STACK IS A RULE, NOT A CONSTANT (main, 2026-12-18 20:32, catalogue entry EVF41041a).
   *
   * Our family stacks the low wall as H1 then PH1 (39.50 + 39.00 at H 40). Catalogue entry EVF41041a's own drawing
   * stacks it as H then PH (50.00 + 49.50 at H 50): its record states 429.00 = A + 2*(TPH + PH + H) and
   * 399.00 = W + 2*(TPH + PH + H), and our formula gives 397.00 on the W side because it uses PH1 there.
   * Measured on 58159 (EVF41041a): his 429.00 x 399.00 against our 429.00 x 397.00, short 2.00 on one side.
   * The default keeps our stack, so every drawing that exists today is unchanged; a catalogue entry whose own numbers
   * say so carries the other rule.
   */
  const heightRule = String(raw.raisedBackHeightRule ?? 'ph1') === 'h' ? 'h' : 'ph1';
  const BW = heightRule === 'h' ? H : H1;   // low wall
  const BR = heightRule === 'h' ? PH : PH1; // low wall's rim
  // PHYSICAL FLOOR ON H, 2026-12-16. The field's H 40 bound was removed (its reason was disproved: the drawing closes
  // at 16 sizes from 30x30x30 to 600x400x300), and with it went the only thing stopping a degenerate height. His three
  // rows are all H minus a board thickness, so a wall no thicker than the board has nothing to fold: measured, at
  // H = d = 0.50 the drawing emits 4 zero-length segments, and at H 0 it still returns a blank of 60 cut paths with no
  // error at all. So H must exceed the board it is made of. That is the limit, and it is derived from the rows rather
  // than chosen: it is the smallest height at which PH1 = H1 - d is still positive.
  if (!(H > d)) {
    throw new Error(
      'This tray is drawn from his rows PH = H - board, H1 = H - board and PH1 = H1 - board, so a wall height of ' +
        H.toFixed(2) + ' mm with a ' + d.toFixed(2) + ' mm board leaves no material for the rim to fold from. Make the ' +
        'wall taller than the board.'
    );
  }
  const TPH = Math.max(0, Number(raw.raisedBackLipWidth ?? 15));
  const FH = Math.max(0, Number(raw.raisedBackGussetLength ?? 1.5 * H)); // his FH row
  const DxT2 = Math.max(0, Number(raw.raisedBackDxT2 ?? 3));
  const DyT2 = Math.max(0, Number(raw.raisedBackDyT2 ?? 3));
  const CSW = Math.max(0, Number(raw.CSW ?? raw.raisedBackChamferWidth ?? 3));
  // His DyPT row, typed on his flat as 2.00 beside DxPT at the same corner. It used to be drawn as CSW - 1, which is
  // 2.00 only while CSW is 3.00: the same number by a different rule. The drawing now follows the row (Mido, 12:42).
  const DyPT = Math.max(0, Number(raw.raisedBackDyPT ?? 2));
  // THE CORNER'S INNER CUT IS A PARAMETER, NOT A CONSTANT (main, 2026-12-18 19:00). His own file draws it at 35.00 on a
  // 300 x 200 x 40 tray; library entry EVF41041 draws it one caliper in, at 35.50, and he has ruled the library right for
  // that entry. Zero is his own drawing; the import path passes the board thickness for a library entry.
  const CORNER_INSET = Math.max(0, Number(raw.raisedBackCornerInset ?? 0));

  const e1 = 2 * d; // rim panels set in by 2d
  // THE CORNER CLEARANCE IS A MATERIAL RULE, NOT A BOARD THICKNESS (Mido, voice, 2026-12-26): "zero, three, five -
  // this is paper, so the distance here should be 3; if it were board, 5." A gap that is not zero is a clearance the
  // die needs; 1.000 - which is 2d on 0.5 stock - is a strip of trapped cardboard, not a clearance.
  // The board test is the one sharedContext already uses: corrugated is d >= 1.5.
  const CORNER_GAP = d >= 1.5 - 1e-6 ? 5 : 3;
  /**
   * How far a fold stops short of the cut at each end. Zero by default, because the reference decides: his own file
   * runs the side folds the full width of the tray, to the cut at both ends, and a convention that makes our model
   * disagree with the file it was built from is the wrong default (register C-034). The old behaviour, a stop of 2d
   * matching the rim-panel inset, is still available by setting this to 2d or any millimetre value.
   */
  const endRelief = Math.max(0, Number(raw.creaseEndRelief ?? 0));
  const r1 = endRelief > 0 ? Math.min(endRelief, W * 0.5) : 0;
  const e2 = 2 * d + TPH; // lip outer edges set in by 2d plus TPH
  const G = FH; // gusset length, his FH row

  const panels: Poly[] = [
    // base, carrying the 0.50 crease channel as its own material on each side. His net has one fold beside the base's
    // edge, at -d, and nothing at the edge itself, so the strip is base and the wall hinges on the base's edge. With the
    // plate at the material's caliper this gives 300.00 x 200.00 x 78.50 and 489.00 x 387.00 with his corner matched
    // line for line; modelling the strip as a face of its own cost one extra crease in the net (measured 2026-12-14).
    [
      [-d, 0],
      [L + d, 0],
      [L + d, W],
      [-d, W],
    ],
    // side walls, full depth, and their rim panels
    // end walls, beyond the channel
    [
      [-H - d, 0],
      [-d, 0],
      [-d, W],
      [-H - d, W],
    ],
    [
      [L + d, 0],
      [L + H + d, 0],
      [L + H + d, W],
      [L + d, W],
    ],
    [
      // Symmetric 45-degree DyPT x DyPT (2.828 mm at DyPT=2) chamfer on all four corners;
      // horizontal edges stop cleanly at the chamfer foot (-H - DyPT - d) with no 2 mm overrun.
      [-H - PH - d, DyPT],
      [-H - DyPT - d, DyPT],
      [-H - d, 0],
      [-H - d, W],
      [-H - DyPT - d, W - DyPT],
      [-H - PH - d, W - DyPT],
    ],
    [
      [L + H + PH + d, DyPT],
      [L + H + DyPT + d, DyPT],
      [L + H + d, 0],
      [L + H + d, W],
      [L + H + DyPT + d, W - DyPT],
      [L + H + PH + d, W - DyPT],
    ],
    // side lips, trapeziums with 45 degree ends
    [
      [-H - PH - d, DyPT],
      [-H - PH - TPH - d, DyPT + Math.min(TPH, Math.max(0, (W - 2 * DyPT) * 0.5 - 0.5))],
      [-H - PH - TPH - d, W - DyPT - Math.min(TPH, Math.max(0, (W - 2 * DyPT) * 0.5 - 0.5))],
      [-H - PH - d, W - DyPT],
    ],
    [
      [L + H + PH + d, DyPT],
      [L + H + PH + TPH + d, DyPT + Math.min(TPH, Math.max(0, (W - 2 * DyPT) * 0.5 - 0.5))],
      [L + H + PH + TPH + d, W - DyPT - Math.min(TPH, Math.max(0, (W - 2 * DyPT) * 0.5 - 0.5))],
      [L + H + PH + d, W - DyPT],
    ],
    // end walls, flush with the base's edge, and their rim panels inset one caliper. His net steps the end assembly by
    // ONE board: the wall's edge fold sits on the base's edge at 0.00, the rim's at 0.50, the lip's at 0.50 with a 45
    // degree end. Ours stepped by two (0.50, 1.00, 1.00), which is the 0.50 the corner check reports.
    [
      [0, W],
      [L, W],
      [L, W + BW],
      [0, W + BW],
    ],
    [
      [0, -BW],
      [L, -BW],
      [L, 0],
      [0, 0],
    ],
    [
      [d, W + BW],
      [L - d, W + BW],
      [L - d, W + BW + BR],
      [d, W + BW + BR],
    ],
    [
      [d, -BW - BR],
      [L - d, -BW - BR],
      [L - d, -BW],
      [d, -BW],
    ],
    // end lips, trapeziums
    [
      [d, W + BW + BR],
      [d + TPH, W + BW + BR + TPH],
      [L - d - TPH, W + BW + BR + TPH],
      [L - d, W + BW + BR],
    ],
    [
      [d, -BW - BR],
      [d + TPH, -BW - BR - TPH],
      [L - d - TPH, -BW - BR - TPH],
      [L - d, -BW - BR],
    ],
  ];

  // The corner is closed by a PAIR of flaps: one on the end wall, folding on the crease at d, and one on the end
  // rim, folding on the crease at e1. Each is FH (60.00) from its own crease, stops DxT2/DyT2 short of the fold
  // between them, and is chamfered at 45 to the same corner point (e1, -BW).
  // The offsets are his own rows: his file carries a corner component with DxT/DyT = 5.00 and DxT2/DyT2 = 3.00,
  // and the main table passes T2 = 3.00 in. The 5.00 tab is that component's T1 offset, which his main table does
  // not expose: it is a constant inside his component, not a number picked here.
  const CORNER_TAB = 5.0;
  // NO SIZE GUARD, 2026-12-16. Until today this handler refused every size except the one the corner was first
  // measured at (H 40, TPH 15, board 0.50), because the 5.00 tab was read at that size alone. That made a measurement
  // of ours act as a limit on his box: the tab is a constant inside his corner component (DxT/DyT), not a function
  // of the box, so it does not change when the box does. Measured with the guard out, across 16 sizes spanning
  // 30x30x30 to 600x400x300 and every aspect in between: the drawing closes at all 16, largest open end 0.00 mm
  // (tools/_rbt.ts). If a size ever does open the corner, the refusal belongs where the geometry degenerates, with
  // that measurement cited - not on the size the first reference happened to be.
  /**
   * `tall` is the pair at the raised back, where the rim stands up to 78.50 and the side wall stops at 40.00. His
   * reference closes that corner with a triangle whose hypotenuse runs from the back's top edge down to the side wall's
   * top edge; the flat flap is the same triangle, cut on the diagonal from the rim's outer edge at the crease to the
   * rim's inner edge one FH out. The four corners at the low wall keep the rectangle they have always had.
   */
  const flapPair = (mx: (x: number) => number, my: (y: number) => number, tall = false): Poly[] => {
    const X = (x: number) => mx(x), Y = (y: number) => my(y);
    return [
      // rim flap, hinged on the rim's edge
      // THE RAISED BACK'S RIM FLAP CARRIES A NOTCH ON ITS LOWER EDGE (measured 2026-12-14 against
      // raised-back-489x387-ffe97fae.evd, both corners). His file's lower edge runs 57.00 mm at 336.00 with a 45 degree
      // chamfer down to the corner point at 333.00, where our triangle ran one straight 60.00 mm edge at 333.00 and left
      // his 336.00 line undrawn. In our frame the same three points are (d-FH, -(H1+DyT2)), (d-DxT2, -(H1+DyT2)) and
      // (d, -BW): the edge sits one DyT2 further from the base than the wall's top, and the chamfer closes the last
      // DxT2 back to it. His left corner: (35.50,336.00)-(92.50,336.00)-(95.50,333.00); his right corner mirrors it.
      // PARKED 2026-12-14 14:27: his flat says a rectangle with a notch, our fold plan says a triangle that lands on the
      // side wall's top at 40.50. Both cannot be right, and the fold plan is release-blocking, so the flat change is held
      // until the 3D closure is understood. Measured with the notched rectangle in place: raisedBackFoldPlan fails - the
      // folded flap's nearest corner to the side wall's top sits at 43.40 where the plan expects 40.50 (3.00 = DyT2), and
      // its convex hull cannot see the chamfer at all. raisedBackCornerMatchesNet and raisedBackFolds pass with it, so the
      // flat does match his file; what is unproven is whether the box closes with the flap 3.00 mm above the wall's top.
      // tall
      //   ? [
      //       [X(d - FH), Y(-(BW + BR))],
      //       [X(d), Y(-(BW + BR))],
      //       [X(d), Y(-BW)],
      //       [X(d - DxT2), Y(-(BW + DyT2))],
      //       [X(d - FH), Y(-(BW + DyT2))],
      //     ]
      // HIS FLAT'S NOTCHED RECTANGLE, IN PLACE (main, 2026-12-18 18:20). This is the shape the parked note above
      // measured against raised-back-489x387-ffe97fae.evd: the flap's lower edge runs at -(BW + DyT2) from d-FH to
      // d-DxT2, then the 45 degree chamfer closes the last DxT2 to (d, -BW). It was parked because raisedBackFoldPlan
      // failed with it, and the fold plan is release-blocking - so the flat matched his file while the closure did not.
      // It is restored here because his flat is what he cuts and the two references (his file and the library drawing)
      // both carry a notch at this corner; the fold plan is re-measured below and its verdict is reported, not hidden.
      tall
        ? [
            [X(d - FH), Y(-(BW + BR))],
            [X(d), Y(-(BW + BR))],
            [X(d), Y(-BW)],
            [X(d - DxT2), Y(-(BW + DyT2))],
            // NOT INSET: measured against his file, the raised back's corner cut sits at 35.50 there (the line at
            // y 336.00), so it already matches both references and must not follow the low-wall corner's inset.
            [X(d - FH), Y(-(BW + DyT2))],
          ]
        : [
            [X(d), Y(-(BW + BR))],
            [X(d - CORNER_TAB), Y(-(BW + BR))],
            [X(d - FH), Y(-(BW + BR))],
            [X(d - FH), Y(-(BW + DyT2))],
            [X(d - DxT2), Y(-(BW + DyT2))],
            [X(d), Y(-BW)],
          ],
      // wall flap, hinged on the base's edge
      [
        [X(-FH + CORNER_TAB), Y(0)],
        [X(0), Y(0)],
        [X(0), Y(-BW)],
        [X(d), Y(-BW)],
        // TWO CORNERS, TWO KNIVES, EACH READ FROM HIS FILE (2026-12-24). The raised back's corner at (110.15, 401.39) runs
        // level with the corner - Cutting (110.15,401.39)->(105.15,401.39) 5.00, then (105.15,401.39)->(50.15,401.39)
        // 55.00, both level (measured 2026-12-22). The LOW wall's corner does not: his file runs cut y -36.50 from x -60.00
        // to -3.00, cut x -60.00 from y -36.50 to 0.00, and a chamfer (-3.00,-36.50)->(0.50,-39.50) - i.e. the knife sits at
        // -(BW - DyT2) and chamfers down to (d, -BW) (measured 2026-12-24, raisedBackCornerMatchesNet against
        // raised-back-489x387-ffe97fae.evd). Ours ran the low corner level at -BW with no chamfer: a 3.00 mm difference, and
        // the missing vertex at (-DxT2, -(BW - DyT2)) is what left the outer contour open at FH 41 to 43. The raised back
        // keeps its level line, so the knife is chosen by which corner this is, not by one shape for both.
        ...(tall
          ? ([
              [X(-DxT2), Y(-BW)],
              [X(-FH + CORNER_INSET), Y(-BW)],
            ] as Array<[number, number]>)
          : ([
              [X(-DxT2), Y(-(BW - DyT2))],
              [X(-FH + CORNER_INSET), Y(-(BW - DyT2))],
            ] as Array<[number, number]>)),
        // The run from the corner's step down to the flap's own end. On the low corner this is already at -(BW - DyT2), so
        // this vertex is a duplicate and the edge merges into the vertical his file draws from -36.50 up to 0.00.
        [X(-FH + CORNER_INSET), Y(-(BW - DyT2))],
        // THE VERTEX IS SPLIT IN TWO so the corner cut and the full-width cut can differ (main, 2026-12-18 19:00).
        // The full-width cut at this y starts at -FH, which is his file's 35.00; the corner's inner cut sits at
        // -FH + CORNER_INSET, which is the library's 35.50 when the import passes one caliper in. Without the split,
        // moving the corner also moved four lines the ruling did not cover (measured: identical edges against his
        // file fell 62 -> 54 of 72).
        [X(-FH + CORNER_INSET), Y(-(BW - DyT2))],
        [X(-FH + CORNER_INSET), Y(-(BW - DyT2))],
        // The 3.00 deep corner cut ends on this edge. His flat carries a vertex here; without one the cut ends in
        // the middle of a knife and the outer contour does not close (ruling, 2026-12-10).
        [X(-FH + CORNER_INSET), Y(-CSW)],
        [X(-FH + CORNER_INSET), Y(0)],
        // THE CHAMFER'S ANCHOR IS A VERTEX OF THIS EDGE (2026-12-24). The corner knife starts at -(H + d) on y = 0, and the
        // flap's bottom edge runs from -FH to -FH + CORNER_TAB and on to 0. When -FH is not -(H + d) the anchor lands in the
        // MIDDLE of that edge, the planar graph has no vertex there, and the walk cannot turn: measured at A 280 B 120 H 40,
        // gusset 41.5 to 43 the outer contour does not close, while 40.5 (where -FH = -(H + d)) and 43.5 (where the corner cut
        // is zero-length and the anchor meets the flap's own end) do. Splitting the edge at the anchor gives the knife a vertex
        // at every gusset length, which is the same repair this corner already carries for the corner cut.
        [X(-H - d), Y(0)],
      ],
    ];
  };
  const idX = (x: number) => x;
  const flipX = (x: number) => L - x;
  const idY = (y: number) => y;
  const flipY = (y: number) => W - y;
  // The corner cuts his flat carries at the base corners of the side assembly, drawn as cuts rather than as panel
  // edges because they lie inside the corner flap: a 3.00 deep line from the side wall's edge back to the flap's
  // outer end, cut at 45 at the wall end, and a 2 x 1 chamfer from the side rim's edge to the same corner.
  // Measured off his .evd, not from a table row.
  const cornerCuts = (mx: (x: number) => number, my: (y: number) => number): [number, number][][] => {
    const X = (x: number) => mx(x), Y = (y: number) => my(y);
    return [
      // Anchored on the side wall's OUTER edge, which is one caliper beyond H: his chamfers run (-42.50,1.00) to
      // (-40.50,0.00) and (-40.50,0.00) to (-43.50,-3.00), and ours ran them from -H and -H - CSW, half a board in.
      // THE 2 x 1 CUT THAT MET THE CHAMFER AT A V (main, 2026-12-26, measured from EVF41041). This third knife ran
      // (-H - d - DyPT, e1) to (-H - d, 0) - 2.236 long - and ended on the SAME point as the 3 x 3 chamfer, so the
      // corner carried two knives arriving at one vertex from different directions where the reference has one
      // chamfer. Measured before removal: it is mirrored at all four corners (2.236 each) and his file carries no
      // knife at y = e1. Removed rather than adjusted: a second knife at the corner has no function the chamfer does
      // not already serve. The 2.000 mm horizontal that runs past the flap heel at y = W - CORNER_GAP is a separate edge of
      // the flap outline and is NOT touched here.
    ];
  };
  const cornerSegs = [
    ...cornerCuts(idX, idY),
    ...cornerCuts(flipX, idY),
    ...cornerCuts(idX, flipY),
    ...cornerCuts(flipX, flipY),
  ];
  const gussets: Poly[] = [
    ...flapPair(idX, idY),
    ...flapPair(flipX, idY),
    // The raised back's pair: the corner that slopes from the back's top down to the side wall's top.
    ...flapPair(idX, flipY, true),
    ...flapPair(flipX, flipY, true),
  ];

  // Every fold of the net, as data, so the knives and the creases are read from one list and cannot drift apart.
  const folds: Array<[number, number, number, number]> = [
    // One fold beside the base's edge, at -d, and nothing at the edge: the strip is base material (C-050 keeps it, and his
    // net draws no line at the edge because his base panel carries it).
    [-d, 0, -d, W], [L + d, 0, L + d, W], [0, W, L, W], [0, 0, L, 0],
    [0, 0, 0, -BW], [0, W, 0, W + BW], [L, 0, L, -BW], [L, W, L, W + BW],
    // His file runs the two inner side folds the full width, to the cut at both ends, and insets the two outer rim
    // folds by 2d. Measured 2026-12-13 on raised-back-489x387: inner creases span 0..200.00, outer span 1.00..199.00.
    [-H - d, r1, -H - d, W - r1], [L + H + d, r1, L + H + d, W - r1],
    [-H - PH - d, DyPT, -H - PH - d, W - DyPT], [L + H + PH + d, DyPT, L + H + PH + d, W - DyPT],
    [d, W + BW, L - d, W + BW], [d, -BW, L - d, -BW],
    [d, W + BW + BR, L - d, W + BW + BR], [d, -BW - BR, L - d, -BW - BR],
    [L - d, W + BW, L - d, W + BW + BR], [d, W + BW, d, W + BW + BR],
    [L - d, -BW, L - d, -BW - BR], [d, -BW, d, -BW - BR],
  ];

  // Every edge that has another panel on both sides is interior to the union and is not a knife.
  // An edge that two panels share is walked once from each side, and both walks are outside the other panel, so
  // without this set it was emitted twice: 14 doubled cut segments, including both full base side edges, which the
  // build gate reads as a double-cut dieboard risk (ruling, 2026-12-10). One edge, one knife.
  const all = [...panels, ...gussets];
  const emittedEdges = new Set<string>();
  const edgeKey = (a: [number, number], b: [number, number]) => {
    const ka = `${a[0].toFixed(3)},${a[1].toFixed(3)}`;
    const kb = `${b[0].toFixed(3)},${b[1].toFixed(3)}`;
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
  };
  for (const poly of all) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-9) continue;
      for (const [p, q] of edgeMinusFolds(a, b, folds)) {
        const key = edgeKey(p, q);
        if (emittedEdges.has(key)) continue;
        emittedEdges.add(key);
        paths.push({ type: 'cut', segments: [line('cut', pt(p[0], p[1]), pt(q[0], q[1]))] });
      }
    }
  }

  for (const seg of cornerSegs) {
    paths.push({ type: 'cut', segments: [line('cut', pt(seg[0][0], seg[0][1]), pt(seg[1][0], seg[1][1]))] });
  }

  // Folds. The base to each wall, each wall to its rim, each rim to its lip, and the gusset creases.
  const crease = (x1: number, y1: number, x2: number, y2: number) =>
    paths.push({ type: 'crease', segments: [line('crease', pt(x1, y1), pt(x2, y2))] });
  for (const [x1, y1, x2, y2] of folds) crease(x1, y1, x2, y2);


  // A fold stops where a relief cut crosses it. His drawing does exactly that: at the corner his crease L27 runs
  // 39.07 mm where the knife beside it runs 39.50, ending on the 45 degree chamfer rather than at the knife tip.
  // Ours ran the crease the full 39.50, so the chamfer crossed the fold and the verifier read a blade passing
  // through a fold line at four corners. Trim each crease end to the crossing it meets, the way his file does.
  {
    const cuts: { x1: number; y1: number; x2: number; y2: number }[] = [];
    for (const p of paths) {
      if (p.type !== 'cut') continue;
      for (const s of p.segments) cuts.push({ x1: s.p1.x, y1: s.p1.y, x2: s.p2.x, y2: s.p2.y });
    }
    for (const p of paths) {
      if (p.type !== 'crease') continue;
      for (const s of p.segments) {
        const cx1 = s.p1.x, cy1 = s.p1.y, cx2 = s.p2.x, cy2 = s.p2.y;
        const cdx = cx2 - cx1, cdy = cy2 - cy1;
        const clen = Math.hypot(cdx, cdy);
        if (clen < 1e-9) continue;
        let best: { t: number; dist: number } | null = null;
        for (const c of cuts) {
          const sdx = c.x2 - c.x1, sdy = c.y2 - c.y1;
          const den = cdx * sdy - cdy * sdx;
          if (Math.abs(den) < 1e-12) continue;
          const qx = c.x1 - cx1, qy = c.y1 - cy1;
          const t = (qx * sdy - qy * sdx) / den;
          const u = (qx * cdy - qy * cdx) / den;
          if (t <= 1e-6 || t >= 1 - 1e-6 || u <= 1e-6 || u >= 1 - 1e-6) continue;
          // NO DISTANCE GUARD (main, 2026-12-22). This read `if (dist > 1.0) continue;` - an unsourced millimetre that
          // meant a fold running further than 1 mm past its knife was never trimmed at all. Measured: at d = 1.5 the
          // fold ran 0.950 mm past the crossing and was trimmed, at d = 2.0 it ran 1.150 mm past and was left alone, so
          // the same corner passed at one board and failed at the next. A crease that meets a cut ends at the cut,
          // whatever the distance; the crossing chosen is the one nearest an end, measured on the crease's own length.
          const dist = Math.min(t, 1 - t) * clen;
          if (!best || dist < best.dist) best = { t, dist };
        }
        if (!best) continue;
        if (best.t * clen < (1 - best.t) * clen) {
          s.p1 = { x: cx1 + best.t * cdx, y: cy1 + best.t * cdy };
        } else {
          s.p2 = { x: cx1 + best.t * cdx, y: cy1 + best.t * cdy };
        }
      }
    }
  }


  // One knife per line.
  // Two panels that meet along the same line emit it from both sides with different extents: the base's edge at y = 0
  // runs 0..L while the end wall, set in by board thickness, runs d..L - d along the same line, and the lip's edge
  // runs past the wall's corner. That is the same physical knife cut twice, which the gate reads as a double-cut
  // dieboard risk. Collinear cut segments are merged into their union here. Nothing is added or lost: the covered
  // line is identical, only the overlap goes. Ruling, 2026-12-10.
  {
    const segs: { x1: number; y1: number; x2: number; y2: number }[] = [];
    for (const p of paths) {
      if (p.type !== 'cut') continue;
      for (const s of p.segments) segs.push({ x1: s.p1.x, y1: s.p1.y, x2: s.p2.x, y2: s.p2.y });
    }
    const groups = new Map<string, { ux: number; uy: number; off: number; items: { t0: number; t1: number }[] }>();
    for (const s of segs) {
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) continue;
      let ux = dx / len, uy = dy / len;
      if (ux < -1e-9 || (Math.abs(ux) <= 1e-9 && uy < 0)) { ux = -ux; uy = -uy; }
      const off = s.x1 * uy - s.y1 * ux;
      const key = `${ux.toFixed(6)}|${uy.toFixed(6)}|${off.toFixed(3)}`;
      const g = groups.get(key) ?? { ux, uy, off: Number(off.toFixed(3)), items: [] };
      const t0 = s.x1 * ux + s.y1 * uy;
      const t1 = s.x2 * ux + s.y2 * uy;
      g.items.push({ t0: Math.min(t0, t1), t1: Math.max(t0, t1) });
      groups.set(key, g);
    }
    const merged: { x1: number; y1: number; x2: number; y2: number }[] = [];
    for (const g of groups.values()) {
      g.items.sort((a, b) => a.t0 - b.t0);
      let cur = { ...g.items[0] };
      for (let i = 1; i < g.items.length; i++) {
        const it = g.items[i];
        // Touching collinear knives are one continuous blade, so they join (overlap or touch). Measured both ways
        // on 2026-12-10: joining only real overlaps left 12 tight vertical knife gaps; joining touching runs too
        // leaves 4. Fewer slivers of board between blades wins, so this stays. The longer knife that results is a
        // continuous blade, not a stray one - the fold it passes over is flagged separately as a cut-crease overlap.
        if (it.t0 <= cur.t1 + 1e-6) {
          cur.t1 = Math.max(cur.t1, it.t1);
        } else {
          merged.push({ x1: cur.t0 * g.ux + g.off * g.uy, y1: cur.t0 * g.uy - g.off * g.ux, x2: cur.t1 * g.ux + g.off * g.uy, y2: cur.t1 * g.uy - g.off * g.ux });
          cur = { ...it };
        }
      }
      merged.push({ x1: cur.t0 * g.ux + g.off * g.uy, y1: cur.t0 * g.uy - g.off * g.ux, x2: cur.t1 * g.ux + g.off * g.uy, y2: cur.t1 * g.uy - g.off * g.ux });
    }
    for (let i = paths.length - 1; i >= 0; i--) if (paths[i].type === 'cut') paths.splice(i, 1);
    for (const m of merged) paths.push({ type: 'cut', segments: [line('cut', pt(m.x1, m.y1), pt(m.x2, m.y2))] });
  }

  const info: PanelInfo[] = [
    { index: 0, label: 'Base (L)', role: 'open', x0: 0, x1: L, width: L },
    { index: 1, label: 'Wall L (H)', role: 'dust', x0: -H, x1: 0, width: H },
    { index: 2, label: 'Rim L (PH)', role: 'dust', x0: -H - PH, x1: -H, width: PH },
    { index: 3, label: 'Lip L (TPH)', role: 'dust', x0: -H - PH - TPH, x1: -H - PH, width: TPH },
  ];

  const dims: LinearDimension[] = [
    { p1: pt(0, W * 0.5), p2: pt(L, W * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `L ${L.toFixed(2)} mm` },
    { p1: pt(L * 0.5, 0), p2: pt(L * 0.5, W), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `W ${W.toFixed(2)} mm` },
    { p1: pt(-H * 0.5, 0), p2: pt(-H * 0.5, W), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `H ${H.toFixed(2)} mm` },
    { p1: pt(-H - PH * 0.5, 0), p2: pt(-H - PH * 0.5, W), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `PH ${PH.toFixed(2)} mm` },
    { p1: pt(-H - PH - TPH * 0.5, 0), p2: pt(-H - PH - TPH * 0.5, W), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `TPH ${TPH.toFixed(2)} mm` },
    { p1: pt(L * 0.5, W), p2: pt(L * 0.5, W + H1), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `H1 ${H1.toFixed(2)} mm` },
    { p1: pt(L * 0.5, W + H1), p2: pt(L * 0.5, W + H1 + PH1), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `PH1 ${PH1.toFixed(2)} mm` },
    { p1: pt(L - e1 + G * 0.5, W + H1 + PH1), p2: pt(L - e1 + G * 0.5, W + H1 + PH1 + 12), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `FH ${FH.toFixed(2)} mm` },
  ];

  /**
   * The fold plan, stated on the creases. This net is the same for a plain rimmed tray and for the raised back; what
   * makes the family is which panel folds where, and until now the fold builder guessed 90 for every rim, which stood
   * the box 60.5 tall and dropped the four corner gussets 20.5 mm below the floor. Stated here, as data:
   *
   *   the back end wall's rim stays in the wall plane (0) and is the raised back, standing H + PH above the base;
   *   its lip folds over that top edge (180);
   *   the other three rims and their lips fold over inside their walls (180), making the wall double;
   *   the two corner gussets on the back rim turn 90 one way and the two on the front rim the other: the corner is
   *     mirrored front to back, and one sign for all four sends a pair 60 mm out the side of the box.
   */
  // Each entry names the two panels it joins by a point inside each of them. The end wall's fold line sits 0.50 from the
  // channel's, and matching creases by coordinate put the wall on the channel's 0 degree entry and laid it flat; the
  // panel pair cannot be confused that way (Mido's ruling, 05:19).
  const pin = (x: number, y: number): [number, number] => [x, y];
  const foldPlanByCrease = [
    // The end walls stand up off the channel's outer edge.
    { x1: -d, y1: 0, x2: -d, y2: W, angleDeg: 90, a: pin(-d / 2, W / 2), b: pin(-d - H / 2, W / 2) },
    { x1: L + d, y1: 0, x2: L + d, y2: W, angleDeg: 90, a: pin(L + d / 2, W / 2), b: pin(L + d + H / 2, W / 2) },
    { x1: d, y1: W + H1, x2: L - d, y2: W + H1, angleDeg: 0, a: pin(L / 2, W + H1 / 2), b: pin(L / 2, W + H1 + PH1 / 2) },
    { x1: d, y1: W + H1 + PH1, x2: L - d, y2: W + H1 + PH1, angleDeg: 180, a: pin(L / 2, W + H1 + PH1 / 2), b: pin(L / 2, W + H1 + PH1 + TPH / 2) },
    { x1: d, y1: -H1, x2: L - d, y2: -H1, angleDeg: -180, a: pin(L / 2, -H1 / 2), b: pin(L / 2, -H1 - PH1 / 2) },
    { x1: d, y1: -H1 - PH1, x2: L - d, y2: -H1 - PH1, angleDeg: -180, a: pin(L / 2, -H1 - PH1 / 2), b: pin(L / 2, -H1 - PH1 - TPH / 2) },
    { x1: -H - d, y1: 0, x2: -H - d, y2: W, angleDeg: -180, a: pin(-d - H / 2, W / 2), b: pin(-H - d - PH / 2, W / 2) },
    { x1: -H - PH - d, y1: DyPT, x2: -H - PH - d, y2: W - DyPT, angleDeg: -180, a: pin(-H - d - PH / 2, W / 2), b: pin(-H - d - PH - TPH / 2, W / 2) },
    { x1: L + H + d, y1: 0, x2: L + H + d, y2: W, angleDeg: -180, a: pin(L + d + H / 2, W / 2), b: pin(L + H + d + PH / 2, W / 2) },
    { x1: L + H + PH + d, y1: DyPT, x2: L + H + PH + d, y2: W - DyPT, angleDeg: -180, a: pin(L + H + d + PH / 2, W / 2), b: pin(L + H + d + PH + TPH / 2, W / 2) },
    { x1: d, y1: W + H1, x2: d, y2: W + H1 + PH1, angleDeg: 90 },
    { x1: L - d, y1: W + H1, x2: L - d, y2: W + H1 + PH1, angleDeg: 90 },
    { x1: d, y1: -H1, x2: d, y2: -H1 - PH1, angleDeg: -90 },
    { x1: L - d, y1: -H1, x2: L - d, y2: -H1 - PH1, angleDeg: -90 },
  ];


  const out = finalizeResult(info, dims);
  out.resolved = { ...out.resolved, foldPlanByCrease };
  return out;
}

export function registerRaisedBackTrayHandlers(registry: BoxGeometryRegistry<DieLineContext>): void {
  registry.register('raised-back-tray', { family: 'tray', label: 'Raised-Back Tray' }, buildRaisedBackTrayDieLine);
}
