/**
 * A parametric template built from a reference drawing, by anchoring its geometry to the drawing's own frame.
 *
 * The rule this follows is the one the register already carries: dimensions flex, the technical features do not. So
 * the reference's crease lines are read as a frame of cells (the panels and the bands between them), and every vertex
 * is stored as an offset in millimetres from the corner of the cell it sits in. When a parameter changes, the cell
 * boundaries move and the vertices move with their own corner, keeping their offsets - so a panel grows while the
 * clasp in it keeps its exact shape and stays attached to the corner it was drawn on.
 *
 * At the reference's own parameters every vertex is where the reference put it, so the overlay is exact by
 * construction rather than by fitting. That is the point: the drawing he sent is the shape, and the parameters only
 * move the panels.
 *
 * Arc radii are absolute and never scaled, for the same reason: a radius that grows with a panel is a different
 * radius, and his rule is that the radii stay the radii.
 */
import type { ComputedDieLine, DieLineParams, GeometrySegment, PolyPath, SegmentType } from '../../types/dieline';

export interface MasterSegment {
  type: SegmentType;
  kind: 'line' | 'arc';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx?: number;
  cy?: number;
  r?: number;
  ccw?: boolean;
}

export interface MasterTemplate {
  /** Vertical crease positions across the blank, ascending, starting at 0 and ending at the blank width. */
  xBreaks: number[];
  /** Horizontal crease positions down the blank, ascending, starting at 0 and ending at the blank height. */
  yBreaks: number[];
  segments: MasterSegment[];
  /** Which parameter drives each cell width: index i is the cell between xBreaks[i] and xBreaks[i+1]. */
  xParams: string[];
  /** Which parameter drives each band height. */
  yParams: string[];
}

/** Any named set of millimetres: the names are the template's own, so a reference brings its own frame with it. */
export type MasterParams = Record<string, number>;

const cellOf = (breaks: number[], v: number) => {
  for (let i = 0; i < breaks.length - 1; i++) if (v <= breaks[i + 1] + 1e-9) return i;
  return breaks.length - 2;
};

/** Store the master's geometry as offsets inside its frame. */
export function captureMaster(segments: MasterSegment[], xBreaks: number[], yBreaks: number[], xParams: MasterTemplate['xParams'], yParams: MasterTemplate['yParams']): MasterTemplate {
  return { xBreaks, yBreaks, segments, xParams, yParams };
}

function frameOf(master: MasterTemplate, p: MasterParams) {
  const xs = [0];
  for (let i = 0; i < master.xParams.length; i++) xs.push(xs[i] + p[master.xParams[i]]);
  const ys = [0];
  for (let i = 0; i < master.yParams.length; i++) ys.push(ys[i] + p[master.yParams[i]]);
  return { xs, ys };
}

/** Where each cell boundary lands at these parameters, so a caller can label or dim a cell. */
export function masterFrame(master: MasterTemplate, p: MasterParams): { xs: number[]; ys: number[] } {
  return frameOf(master, p);
}

/**
 * Move one point: it keeps its share of the cell it was drawn in, so a vertex on the cell's edge stays on the edge
 * and a vertex in the middle stays in the middle.
 *
 * The first version kept the millimetre offset from the cell's near corner instead, and that is wrong in a way the
 * overlay cannot show: at his own values both are the same picture, but as soon as a panel grew, every feature
 * anchored to the panel's FAR edge stayed behind. Measured on the arched front at A 150: 3 cut-cut crossings and 3
 * crease-crosses-cut that his drawing does not have, because the tuck's shoulders no longer met the face's edge.
 * Keeping the share instead of the millimetre offset means the two ends of a growing cell both stay attached, and
 * a feature drawn across a panel (the arch, a notch at the centre) stays symmetric.
 *
 * Cells that are not parameters - every lock, tuck, spine and flap cell - have the same width before and after, so
 * their contents are translated exactly and not scaled at all. That is what keeps the clasps the clasps.
 */
function place(master: MasterTemplate, p: MasterParams, x: number, y: number) {
  const { xs, ys } = frameOf(master, p);
  const i = cellOf(master.xBreaks, x);
  const j = cellOf(master.yBreaks, y);
  const sx = (xs[i + 1] - xs[i]) / (master.xBreaks[i + 1] - master.xBreaks[i]);
  const sy = (ys[j + 1] - ys[j]) / (master.yBreaks[j + 1] - master.yBreaks[j]);
  return { x: xs[i] + (x - master.xBreaks[i]) * sx, y: ys[j] + (y - master.yBreaks[j]) * sy };
}

/**
 * One placed vertex per drawn vertex, so a knife that ended on a fillet still ends on that fillet.
 *
 * The tolerance is 0.001 mm and it is not a fudge: his files store the end of an arc and the end of the line that
 * meets it up to 0.0004 mm apart (the same noise that puts a crease at 229.0004 instead of 229). Without the merge
 * those are two vertices, the arc moves one of them to keep its radius, and the line stays behind - measured as a
 * 1 mm gap in the outer cut boundary of the arched front at A 150, which the closed-loop check then stopped.
 */
const MERGE_MM = 0.001;
const gridKey = (x: number, y: number) => `${Math.round(x / MERGE_MM)},${Math.round(y / MERGE_MM)}`;

export function buildFromMaster(master: MasterTemplate, p: MasterParams, extra: Partial<DieLineParams> = {}): ComputedDieLine {
  const paths: PolyPath[] = [];
  const verts = new Map<string, { x: number; y: number; drawnX: number; drawnY: number }>();
  const vertex = (x: number, y: number) => {
    const gx = Math.round(x / MERGE_MM);
    const gy = Math.round(y / MERGE_MM);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const hit = verts.get(`${gx + dx},${gy + dy}`);
        if (hit && Math.hypot(hit.drawnX - x, hit.drawnY - y) <= MERGE_MM) return hit;
      }
    const v = { ...place(master, p, x, y), drawnX: x, drawnY: y };
    verts.set(gridKey(x, y), v);
    return v;
  };

  // Arcs keep their drawn radius: the radius is the machine's number, not the panel's. Their ends are put exactly
  // on the arc at that radius, and because the ends are the same vertices the neighbouring rules use, those rules
  // follow the arc instead of stopping short of it. Scaling the ends and keeping the radius would have opened a
  // gap at every fillet on a grown panel.
  let arcEndConflicts = 0;
  const arcOwner = new Map<string, number>();
  for (const s of master.segments) {
    if (s.kind !== 'arc') continue;
    const c0 = { x: s.cx ?? s.x1, y: s.cy ?? s.y1 };
    const c = place(master, p, c0.x, c0.y);
    const r = s.r ?? Math.hypot(s.x1 - c0.x, s.y1 - c0.y);
    for (const [ex, ey] of [[s.x1, s.y1], [s.x2, s.y2]] as const) {
      const v0 = vertex(ex, ey);
      const k = gridKey(v0.drawnX, v0.drawnY);
      const owner = arcOwner.get(k);
      if (owner !== undefined && owner !== r) arcEndConflicts++;
      arcOwner.set(k, r);
      const ang = Math.atan2(ey - c0.y, ex - c0.x);
      const v = vertex(ex, ey);
      v.x = c.x + r * Math.cos(ang);
      v.y = c.y + r * Math.sin(ang);
    }
  }
  for (const s of master.segments) {
    const a = vertex(s.x1, s.y1);
    const b = vertex(s.x2, s.y2);
    if (s.kind === 'line') {
      paths.push({ type: s.type, closed: false, segments: [{ kind: 'line', type: s.type, p1: a, p2: b } as GeometrySegment] });
    } else {
      const c = place(master, p, s.cx ?? s.x1, s.cy ?? s.y1);
      const startDeg = (Math.atan2(a.y - c.y, a.x - c.x) * 180) / Math.PI;
      const endDeg = (Math.atan2(b.y - c.y, b.x - c.x) * 180) / Math.PI;
      paths.push({
        type: s.type,
        closed: false,
        segments: [{ kind: 'arc', type: s.type, cx: c.x, cy: c.y, r: s.r ?? Math.hypot(a.x - c.x, a.y - c.y), startAngleDeg: startDeg, endAngleDeg: endDeg, ccw: s.ccw ?? true, p1: a, p2: b } as GeometrySegment],
      });
    }
  }
  // An arc reaches past its two ends: the bounding box must take the swept part, not the whole circle.
  const xs: number[] = [];
  const ys: number[] = [];
  const inSweep = (deg: number, g: any) => {
    let span = g.ccw ? g.endAngleDeg - g.startAngleDeg : g.startAngleDeg - g.endAngleDeg;
    while (span < 0) span += 360;
    if (span >= 359.99) return true;
    const raw = g.ccw ? deg - g.startAngleDeg : g.startAngleDeg - deg;
    return ((raw % 360) + 360) % 360 <= span + 1e-6;
  };
  for (const q of paths)
    for (const g of q.segments) {
      xs.push(g.p1.x, g.p2.x);
      ys.push(g.p1.y, g.p2.y);
      if (g.kind === 'arc') {
        const r = (g as any).r as number;
        const cx = (g as any).cx as number;
        const cy = (g as any).cy as number;
        if (inSweep(0, g)) xs.push(cx + r);
        if (inSweep(180, g)) xs.push(cx - r);
        if (inSweep(90, g)) ys.push(cy + r);
        if (inSweep(270, g)) ys.push(cy - r);
      }
    }
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  const out: any = {
    paths,
    width,
    height,
    bounds: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) },
    params: { ...p, ...extra },
    // Two arcs that share an end and disagree about the radius: the last one placed wins and this counts it, so a
    // caller can say so instead of drawing a knife that meets itself 0.2 mm short. Zero on both of his drawings.
    masterArcEndConflicts: arcEndConflicts,
  };
  return out as ComputedDieLine;
}
