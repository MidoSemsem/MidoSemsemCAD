/**
 * Octagonal tray, ECMA F60.81 family - built from HIS drawing 0459 (EngView library id 45848), not from the standard.
 *
 * The standard's numbers (corner line 1.8478*H, across-flats a*(1+sqrt2), 135 degree inner corner) describe the FOLDED
 * box. His flat is a plain RECTANGLE with a 45 degree cut at each corner, and the octagon is what the folded rim makes.
 * Where the two disagree on the flat, his drawing wins - which is the rule for every family.
 *
 * What his file says, segment by segment (addendum 445 of the dev state file):
 *  - the base is A x B with creases on THREE sides and a CUT on the fourth; the two parts butt on that cut edge;
 *  - two walls of depth H, each with its outer edge cut, its end VERTICAL at A - 2.83, and an 11.69 relief closing onto
 *    the base corner;
 *  - a 45 degree corner cut of length H from each base corner, closed by an 8.02 short cut onto the neighbouring corner;
 *  - a lock tab at one corner: a crease A deep, a diagonal, a 134.66 run, a 45 degree step of 8.02 and a 37.79 close.
 * The three constants 2.83, 11.69 and 8.02 and the tab's ratios are cited to 0459 and nowhere else; nothing here is
 * derived from the standard.
 *
 * The tray is two identical parts, one mirrored, which is how his drawing lays it out.
 */
import { ComputedDieLine, DieLineParams, PanelInfo } from '../../../types/dieline';
import { BoxGeometryRegistry } from '../boxRegistry';
import { DieLineContext, line, pt } from '../sharedContext';

const WALL_END_INSET = 2.83; // his 0459: the wall's end sits this far in from the base corner
const CORNER_RELIEF = 11.69; // his 0459: the relief that closes the wall end onto the base corner
const CORNER_SHORTFALL = 8.02; // his 0459: the 45 degree cut stops this far short of the neighbouring corner
// Tab proportions, measured on 0459 at A 191.81 (one reference only): depth = A, diagonal 0.887*A in x and 0.970*A in y,
// run 0.702*A, then the same 8.02 step. Stated as a ratio so the family scales, and flagged in the state file as a
// single-reference derivation.
const TAB_DIAG_X = 0.887;
const TAB_DIAG_Y = 0.97;
const TAB_RUN = 0.702;

export function buildOctagonTrayDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const { paths, finalizeResult, warnings } = ctx;
  const A = Number(raw.A);
  const B = Number(raw.B);
  const H = Number(raw.H);
  const d = Math.max(0.1, Number(raw.d ?? 0.5));
  // The two parts are mirrored, so their lock tabs face each other: the gap has to clear the tab, not just the knives.
  const gap = Math.max(25, Math.round(H * 0.15));

  // A part is A wide, B + 2H tall, plus the corner cuts reaching out H/sqrt2 and the tab hanging A below.
  const reach = H / Math.SQRT2 + CORNER_SHORTFALL;
  if (!(A > 2 * WALL_END_INSET) || !(B > 2 * CORNER_RELIEF) || !(H > 0)) {
    throw new Error(
      'The octagonal tray is drawn from his 0459: a base A by B, walls of depth H, and a 45 degree corner cut of length ' +
        'H that reaches ' + reach.toFixed(2) + ' mm beyond the corner. At A ' + A.toFixed(2) + ', B ' + B.toFixed(2) +
        ', H ' + H.toFixed(2) + ' the walls or the corner relief would not fit inside the base, so nothing is drawn.'
    );
  }

  const partW = A + 2 * reach;
  const partH = B + 2 * H + A; // the tab hangs A below the lower corner cut
  const emitPart = (ox: number, oy: number, mirror: boolean) => {
    const mx = (x: number) => (mirror ? ox + partW - x : ox + x);
    const my = (y: number) => oy + y;
    const P = (x: number, y: number) => pt(mx(x), my(y));
    const push = (type: 'cut' | 'crease', a: [number, number], b: [number, number]) =>
      paths.push({ type, segments: [line(type, P(a[0], a[1]), P(b[0], b[1]))] });

    // Base: creases on three sides, a cut on the fourth where the two parts butt.
    const bx = reach; // the base's left edge, leaving room for the corner cuts
    const by = H + A; // the base's bottom edge, leaving room for the wall and the tab
    push('crease', [bx, by], [bx + A, by]);
    push('crease', [bx, by + B], [bx + A, by + B]);
    push('crease', [bx + A, by], [bx + A, by + B]);
    push('cut', [bx, by], [bx, by + B]);

    const corner = H / Math.SQRT2;
    for (const s of [1, -1] as const) {
      const y0 = s === 1 ? by : by + B; // the base edge the wall hangs from
      const y1 = y0 - s * H; // the wall's outer edge
      const yRel = y0 - s * CORNER_RELIEF;
      push('cut', [bx, y0], [bx, y1]);
      push('cut', [bx, y1], [bx + A - WALL_END_INSET, y1]);
      push('cut', [bx + A - WALL_END_INSET, y1], [bx + A - WALL_END_INSET, yRel]);
      push('cut', [bx + A - WALL_END_INSET, yRel], [bx + A, y0]);
      // the 45 degree corner cut, length H, closed by the 8.02 short cut onto the neighbouring corner
      push('cut', [bx + A, y0], [bx + A + corner, y0 - s * corner]);
      push('cut', [bx + A + corner + CORNER_SHORTFALL, y0 - s * corner], [bx + A + corner, y0 - s * corner]);
    }

    // The lock tab, from the cited table, at BOTH corners: his 0459 part carries one tab per corner, mirrored, and
    // dumping his piece 1 whole (tools/_octMatch.ts) is what showed the second one - 26 non-zero segments in his part,
    // of which the four cuts and the hinge crease of the lower tab were missing from ours. Constants cited to 0459.
    for (const s of [1, -1] as const) {
      const cornerX = bx + A + corner + CORNER_SHORTFALL;
      const cornerY = s === 1 ? by - corner : by + B + corner;
      const tabY = cornerY - s * A;
      const diagX = bx + A + corner - TAB_DIAG_X * A;
      const diagY = cornerY - s * TAB_DIAG_Y * A;
      push('crease', [cornerX, cornerY], [cornerX, tabY]);
      push('cut', [bx + A + corner, cornerY], [diagX, diagY]);
      push('cut', [diagX, diagY], [diagX + TAB_RUN * A, diagY]);
      push('cut', [diagX + TAB_RUN * A, diagY], [diagX + TAB_RUN * A + CORNER_SHORTFALL / Math.SQRT2, tabY]);
      push('cut', [diagX + TAB_RUN * A + CORNER_SHORTFALL / Math.SQRT2, tabY], [cornerX, tabY]);
    }
  };

  emitPart(0, 0, false);
  emitPart(partW + gap, 0, true);

  const panels: PanelInfo[] = [
    { index: 0, label: `Base (${A.toFixed(0)}×${B.toFixed(0)})`, role: 'open', x0: reach, x1: reach + A, width: A },
    { index: 1, label: `Walls (depth ${H.toFixed(0)})`, role: 'dust', x0: reach, x1: reach + A, width: A },
  ];
  if (warnings.length === 0) {
    // Nothing to warn about on a drawing that is his own construction; the guard above refuses what it cannot draw.
  }
  return finalizeResult(panels, []);
}

export function registerOctagonTray(registry: BoxGeometryRegistry<DieLineContext>): void {
  registry.register('octagon-tray', { family: 'tray', label: 'Octagonal Tray (ECMA F60.81)' }, buildOctagonTrayDieLine);
}
