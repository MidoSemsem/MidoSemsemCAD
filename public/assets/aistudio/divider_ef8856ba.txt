/**
 * DIVIDER COMPONENT (C-122, 2026-12-16).
 *
 * The divider is not a family. It attaches to the box the user is drawing and takes its numbers from that box, so
 * that changing the box moves the divider with it. That is the whole point of it: a divider drawn as its own
 * project can carry a wrong distance and then not fit in production.
 *
 * THE ARITHMETIC IS THE VENDOR'S, REDUCED. EngView writes, in EVC11301 (dbId 58721) and EVC11302 (EVC113 > the
 * tuck-and-tongue and overlap boxes with dividers):
 *     CellW  = (Lss - 2*I90Y - 2*SW1)/3          CellW1 = CellW - SW/2 + I90Y
 *     SW1    = 1.5*d()                            SW     = SlotWidth(d())
 *     CellH  = (H + Hlc)/5
 * Its Lss = L + Llc + 2*C90Y and its I90Y = I90y(d(), fd()), with C90Y = I90Y = d/2 on that board, so
 * Lss - 2*I90Y reduces exactly to the nominal inside length L: at L 280, d 1.5 the file's own CellW of 91.83 is
 * (280 - 4.5)/3 to the last digit. We therefore use the box's inside length directly and the vendor's slot
 * allowance, and we do not have to invent a corner correction we do not model.
 *
 * THE INTERLOCK IS THE VENDOR'S TOO, and it was checked against their divider templates (2026-12-16) rather than
 * assumed. Their slot is "Divider Hole Segment Height" DHSH, and it is half the DIVIDER's height, not half the box's:
 *     DHSH = CellPH/2   (0201_1, EVC70001)      DHSH = CellH/2  (EVF70001, EVF70002)
 *     DHSH = HDivider/2 + 1  (0933)             DHSH = HCell/2 + 1  (0935)
 * One parameter governs both strip families, so the interlock is a symmetric half-lap; two of their templates add 1 mm
 * so the crossing seats. Their slot WIDTH is "Divider Hole Segment Width" DHSW, and it is the board thickness -
 * DHSW = d() in 0933, 0935 and EVC70001 - except in the folding-board pair EVF70001/02, which type 3.0 mm at d 0.5.
 * We therefore default the slot width to d and keep the override for the folding convention.
 *
 * THE DIVISION IS HIS, NOT A PRESET: cells along the length x cells along the width, chosen per box.
 * WHERE THE BOX CANNOT TAKE ONE, THIS REFUSES WITH THE REASON RATHER THAN DRAWING SOMETHING THAT WILL NOT FIT.
 */
import { DieLineParams, Point, PolyPath } from '../../types/dieline';

export type DividerRefusal = { refusal: string };

export interface DividerStrip {
  /** 'L' runs along the box's length and is slotted from the top; 'W' runs along the width and is slotted from the bottom. */
  axis: 'L' | 'W';
  length: number;
  height: number;
  /** Slot centres measured from the strip's left edge, and the slot's width and depth. */
  slots: number[];
  slotWidth: number;
  slotDepth: number;
}

export interface DividerPlan {
  tooling: { slotWidth: number; minBridge: number; toolable: boolean };
  fit: { stripHeight: number; insideHeight: number; clearance: number };
  cellsL: number;
  cellsW: number;
  cellL: number;
  cellW: number;
  height: number;
  slotWidth: number;
  slotDepth: number;
  strips: DividerStrip[];
  paths: PolyPath[];
  summary: string;
}

const MIN_CELL = 4.0; // mm: below this a cell cannot be cut or reached. Ours, stated as ours.
/**
 * The smallest bridge between two steel rules we will call toolable (mm).
 * MEASURED 2026-12-16 on the grid insert (state addendum at 18:29-18:34): the engine's own floor is 1.8 mm, the
 * industry floor about 1.5 mm, and a steel rule is 0.71 mm thick - a 0.70 mm slot leaves a bridge that will not hold
 * and a 0.35 mm notch cannot be cut at all. That ruling was about a different geometry, so it does not decide this
 * one, but it is the only floor we have and it is his: below it the answer is a stated bound, never a smaller number.
 */
const STEEL_RULE_MIN_BRIDGE = 1.8;
// 3.0 mm, NOT 6. His own example is a 30 x 30 x 5 box divided into six, so any floor above 5 refuses the case he
// asked for. A 5 mm divider with a 2.5 mm half-lap slot is a low tray divider and cuts cleanly; 3 mm is the point
// below which the slot depth and the strip are the same number.
const MIN_HEIGHT = 3.0;

/** Families whose cavity is not a rectangle we can divide. A whitelist, because a wrong yes is a box that will not close. */
const DIVIDABLE = (boxType: string): boolean =>
  boxType === 'basic' ||
  boxType === 'simple-carton' ||
  boxType.startsWith('tray-') ||
  boxType.startsWith('top-') ||
  boxType.startsWith('burger-');

const pt = (x: number, y: number): Point => ({ x, y });

/** Slot centres and width as merged [from, to] intervals along the strip, in the strip's own coordinates. */
const mergedOpenings = (centres: number[], width: number): Array<[number, number]> => {
  const half = width / 2;
  const spans = [...centres].sort((a, b) => a - b).map((c) => [c - half, c + half] as [number, number]);
  const out: Array<[number, number]> = [];
  for (const [from, to] of spans) {
    const last = out[out.length - 1];
    if (last && from <= last[1] + 1e-9) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
};

/** One strip as a closed cut outline: a rectangle with open-bottomed slots on one edge. */
const stripOutline = (s: DividerStrip, x0: number, y0: number): Point[] => {
  const out: Point[] = [];
  const top = y0 + s.height;
  const slotTop = s.axis === 'L' ? top : y0 + s.slotDepth; // 'L' slotted from the top, 'W' from the bottom
  const half = s.slotWidth / 2;
  out.push(pt(x0, y0));
  // TOUCHING SLOTS ARE ONE OPENING (main, 2026-12-21 09:55): two slots whose walls meet have no material between them, so
  // drawing each one leaves a retrace up and down the same line. The intervals are merged first, and one opening is cut
  // for each merged interval - square walls, one bottom.
  const openings = mergedOpenings(s.slots, s.slotWidth);
  if (s.axis === 'L') {
    out.push(pt(x0, top));
    for (const [from, to] of openings) {
      out.push(pt(x0 + from, top));
      out.push(pt(x0 + from, top - s.slotDepth));
      out.push(pt(x0 + to, top - s.slotDepth));
      out.push(pt(x0 + to, top));
    }
    out.push(pt(x0 + s.length, top));
    out.push(pt(x0 + s.length, y0));
  } else {
    out.push(pt(x0, slotTop - (slotTop - y0)));
    out.push(pt(x0, top));
    out.push(pt(x0 + s.length, top));
    out.push(pt(x0 + s.length, y0));
    for (const [from, to] of [...openings].sort((a, b) => b[0] - a[0])) {
      out.push(pt(x0 + to, y0));
      out.push(pt(x0 + to, y0 + s.slotDepth));
      out.push(pt(x0 + from, y0 + s.slotDepth));
      out.push(pt(x0 + from, y0));
    }
  }
  // NO DUPLICATED VERTEX (main, 2026-12-21 09:55): when the slot width equals the spacing between two slot centres, two
  // neighbouring slots touch, and the loop above pushes the same point twice - a zero-length segment. A knife plotter
  // draws a zero-length segment as a jog, and on screen it reads as a stepped or jagged edge, which is what he saw. The
  // outline is returned with every coincident vertex collapsed, including the closing one.
  const dedup: Point[] = [];
  for (const q of out) {
    const last = dedup[dedup.length - 1];
    if (last && Math.abs(last.x - q.x) < 1e-9 && Math.abs(last.y - q.y) < 1e-9) continue;
    dedup.push(q);
  }
  const first = dedup[0];
  const end = dedup[dedup.length - 1];
  if (dedup.length > 1 && first && end && Math.abs(first.x - end.x) < 1e-9 && Math.abs(first.y - end.y) < 1e-9) {
    dedup.pop();
  }
  return dedup;
};

/**
 * Plan the divider for a box. `box` carries the box's inside length, width and height as the engine computed them,
 * plus the board thickness. Everything the divider needs comes from there and from its own division.
 */
export function planDivider(
  params: DieLineParams,
  box: { insideL: number; insideW: number; height: number; d: number },
  origin: { x: number; y: number },
  gap: number
): DividerPlan | DividerRefusal {
  if (!DIVIDABLE(params.boxType)) {
    return {
      refusal:
        `A divider cannot be attached to this box: ${params.boxType} has no rectangular cavity to divide. ` +
        `The divider is offered on boxes with an inside floor - basic, simple carton, trays, tops and clamshells.`,
    };
  }
  const cellsL = Math.max(1, Math.round(params.dividerCellsL ?? 3));
  const cellsW = Math.max(1, Math.round(params.dividerCellsW ?? 2));
  if (cellsL < 2 && cellsW < 2) {
    return { refusal: `A ${cellsL} x ${cellsW} division makes one cell, which is the box: nothing to draw.` };
  }
  const d = Math.max(0.2, box.d);
  const slotWidth = params.dividerSlotWidth && params.dividerSlotWidth > 0 ? params.dividerSlotWidth : Math.round(d * 100) / 100;
  const endMargin = 1.5 * d; // the vendor's SW1: 1.5*d at each end of the divided span
  const cellL = (box.insideL - 2 * endMargin) / cellsL;
  const cellW = (box.insideW - 2 * endMargin) / cellsW;
  // The divider's own height: the box's inside height unless he makes it lower. Their slot depth follows THIS, not
  // the box's height - a 70 mm divider in a 150 mm box has 35 mm slots, not 75.
  const height = Math.min(box.height, params.DH && params.DH > 0 ? params.DH : box.height);
  if (cellL < MIN_CELL || cellW < MIN_CELL) {
    return {
      refusal:
        `A ${cellsL} x ${cellsW} division does not fit this box: the cells come out ${cellL.toFixed(2)} x ` +
        `${cellW.toFixed(2)} mm on an inside floor of ${box.insideL.toFixed(2)} x ${box.insideW.toFixed(2)} mm, ` +
        `and a cell below ${MIN_CELL} mm cannot be cut. Reduce the division or enlarge the box.`,
    };
  }
  if (height < MIN_HEIGHT) {
    return { refusal: `A divider needs an inside height of at least ${MIN_HEIGHT} mm; this box is ${height.toFixed(2)} mm.` };
  }
  // Half-lap at the divider's own mid height (their DHSH); the two strip families take the same depth, so the cells
  // sit square. Their +1 mm lock-hole allowance in two templates is not reproduced: it is theirs per template, not a
  // rule, and it is recorded in C-122 rather than copied.
  const slotDepth = Math.round((height / 2) * 100) / 100;
  const strips: DividerStrip[] = [];
  // Strips along the length receive the strips along the width: NCL-1 slots from the top.
  const alongL = cellsW - 1;
  const alongW = cellsL - 1;
  const slotsL: number[] = [];
  for (let i = 1; i <= cellsL - 1; i++) slotsL.push(endMargin + cellL * i);
  const slotsW: number[] = [];
  for (let i = 1; i <= cellsW - 1; i++) slotsW.push(endMargin + cellW * i);
  for (let i = 0; i < alongL; i++) strips.push({ axis: 'L', length: box.insideL, height, slots: slotsL, slotWidth, slotDepth });
  for (let i = 0; i < alongW; i++) strips.push({ axis: 'W', length: box.insideW, height, slots: slotsW, slotWidth, slotDepth });

  // Placed as separate parts beside the box, the way the two-piece lid already is.
  const paths: PolyPath[] = [];
  let cursor = origin.x + gap;
  const baseY = origin.y;
  for (const s of strips) {
    const pts = stripOutline(s, cursor, baseY);
    paths.push({
      type: 'cut',
      closed: true,
      // Every segment says what it is (2026-12-16, C-126). These were built with no kind at all, and the DXF writer
      // reads a segment without kind as an arc - so a drawing carrying a divider crashed the DXF export, and the PDF
      // drew them only by falling through a default. Measured: 30 divider segments, kind undefined.
      segments: pts.map((p, i) => ({ kind: 'line' as const, p1: p, p2: pts[(i + 1) % pts.length] })),
    } as PolyPath);
    cursor += s.length + gap;
  }
  // TOOLING AND FIT, STATED NOT HIDDEN (2026-12-16). The slot is the board's thickness by their DHSW, which is
  // under the steel-rule bridge floor on every board we support - so the drawing says which route it needs, and the
  // number is not bent to pass. The strip is drawn to the box's inside height with no clearance, which is also said.
  const tooling = slotWidth < STEEL_RULE_MIN_BRIDGE
    ? `slot ${slotWidth.toFixed(2)} mm is under the ${STEEL_RULE_MIN_BRIDGE.toFixed(2)} mm steel-rule bridge floor - this insert needs laser or rotary cutting, not a steel-rule die`
    : `slot ${slotWidth.toFixed(2)} mm is toolable on a steel-rule die`;
  const fit = `strip height ${height.toFixed(2)} mm against an inside height of ${box.height.toFixed(2)} mm (clearance ${(box.height - height).toFixed(2)} mm)`;
  const summary =
    `${cellsL} x ${cellsW} division, cells ${cellL.toFixed(2)} x ${cellW.toFixed(2)} mm, strip height ` +
    `${height.toFixed(2)} mm, slots ${slotWidth.toFixed(2)} wide by ${slotDepth.toFixed(2)} deep, ` +
    `${strips.length} strip(s) | ${tooling} | ${fit}`;
  return {
    cellsL, cellsW, cellL, cellW, height, slotWidth, slotDepth, strips, paths, summary,
    tooling: { slotWidth, minBridge: STEEL_RULE_MIN_BRIDGE, toolable: slotWidth >= STEEL_RULE_MIN_BRIDGE },
    fit: { stripHeight: height, insideHeight: box.height, clearance: box.height - height },
  };
}
