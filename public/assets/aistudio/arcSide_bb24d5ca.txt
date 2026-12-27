/**
 * Which side of its chord a diametral arc is drawn on.
 *
 * An arc whose two ends are exactly opposite each other (180 degrees, a semicircle) has no direction in
 * the record: the sweep is +pi or -pi, and which of the two it is comes down to the last bit of the
 * angle subtraction. Two files of the same drawing were found drawing the same semicircle on opposite
 * sides for that reason (file-3ac8979f and file-668b9b99, B.40.22.00.61.a).
 *
 * The tie-break here is geometric and provable: a blank cannot carry cut geometry outside its own
 * outline. So the semicircle is kept on the side whose far point lies inside the closed cut outline.
 * When both candidate sides are inside, or both are outside, nothing in the drawing decides it: that is
 * reported, never guessed, and the arc is left exactly as the record had it.
 *
 * Nothing else is touched: only arcs whose sweep is pi to within SWEEP_TOL are considered.
 */
export interface SideLine {
  type: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export interface SideArc {
  type: string;
  cx: number;
  cy: number;
  r: number;
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  p3: { x: number; y: number };
  ccw: boolean;
}

export interface DiametralDecision {
  /** Index in the arcs array passed in. */
  index: number;
  /** True when the drawn side had to be flipped. */
  changed: boolean;
  /** True when the drawing could not decide it; the arc is left as read. */
  ambiguous: boolean;
  drawnSide: { x: number; y: number };
  otherSide: { x: number; y: number };
  drawnInside: boolean;
  otherInside: boolean;
}

const SWEEP_TOL = 1e-9;
/** End points closer than this are the same point of the outline (mm). */
const JOIN_TOL = 0.01;
/** Chords used to flatten an arc when the outline is chained. */
const ARC_STEPS = 24;

const key = (x: number, y: number) => `${Math.round(x / JOIN_TOL)},${Math.round(y / JOIN_TOL)}`;

function flattenArc(a: SideArc): Array<{ x: number; y: number }> {
  const a1 = Math.atan2(a.p1.y - a.cy, a.p1.x - a.cx);
  const a3 = Math.atan2(a.p3.y - a.cy, a.p3.x - a.cx);
  let sweep = a3 - a1;
  while (sweep <= -Math.PI) sweep += 2 * Math.PI;
  while (sweep > Math.PI) sweep -= 2 * Math.PI;
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= ARC_STEPS; i++) {
    const t = a1 + sweep * (i / ARC_STEPS);
    pts.push({ x: a.cx + a.r * Math.cos(t), y: a.cy + a.r * Math.sin(t) });
  }
  return pts;
}

/**
 * The cut boundary as a set of segments, with exact duplicates removed (EngView stores some rules twice,
 * and a duplicated edge would be counted twice by the crossing test below).
 */
export function buildCutBoundary(lines: SideLine[], arcs: SideArc[]): Array<[{ x: number; y: number }, { x: number; y: number }]> {
  const segs: Array<[{ x: number; y: number }, { x: number; y: number }]> = [];
  const seen = new Set<string>();
  const add = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) return;
    const ka = key(a.x, a.y);
    const kb = key(b.x, b.y);
    const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    if (seen.has(k)) return;
    seen.add(k);
    segs.push([a, b]);
  };
  for (const e of lines) if (e.type === 'cut') add({ x: e.x1, y: e.y1 }, { x: e.x2, y: e.y2 });
  for (const a of arcs) {
    if (a.type !== 'cut' || !(a.r > 0.05)) continue;
    const pts = flattenArc(a);
    for (let i = 0; i + 1 < pts.length; i++) add(pts[i], pts[i + 1]);
  }
  return segs;
}

/**
 * Inside the blank, by the even-odd rule: cast a ray to +x and count the cut edges it crosses. Odd means
 * inside. This needs no closed polygon, so it does not depend on the boundary chaining into one loop -
 * which it does not, on drawings that carry relief nicks and slots.
 */
export function pointInsideBoundary(
  segs: Array<[{ x: number; y: number }, { x: number; y: number }]>,
  p: { x: number; y: number }
): boolean {
  let crossings = 0;
  for (const [a, b] of segs) {
    if (a.y > p.y !== b.y > p.y) {
      const x = a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (x > p.x) crossings++;
    }
  }
  return crossings % 2 === 1;
}

/** The two points a diametral arc could reach, one on each side of its chord. */
export function diametralSides(a: SideArc): { sideA: { x: number; y: number }; sideB: { x: number; y: number } } {
  const mx = (a.p1.x + a.p3.x) / 2;
  const my = (a.p1.y + a.p3.y) / 2;
  let nx = a.p3.y - a.p1.y;
  let ny = -(a.p3.x - a.p1.x);
  const nl = Math.hypot(nx, ny) || 1;
  nx /= nl;
  ny /= nl;
  // sideA is to the right of p1->p3, which is where a counter-clockwise sweep goes.
  return { sideA: { x: mx + nx * a.r, y: my + ny * a.r }, sideB: { x: mx - nx * a.r, y: my - ny * a.r } };
}

export function isDiametral(a: SideArc): boolean {
  const a1 = Math.atan2(a.p1.y - a.cy, a.p1.x - a.cx);
  const a3 = Math.atan2(a.p3.y - a.cy, a.p3.x - a.cx);
  const sweep = a3 - a1;
  return Math.abs(Math.abs(sweep) - Math.PI) <= SWEEP_TOL;
}

/**
 * Report every diametral arc in one drawing, and change none of them.
 *
 * The import path used to rewrite the ones the inside test could decide, which left the same file drawn two
 * different ways: the library viewer draws every arc the shorter way round, and the import drew three arcs of
 * the corpus the other way. One file cannot have two answers, so the import now uses the viewer's rule - the
 * shorter arc, exactly as the record has it - and this function only says what the inside test would have done,
 * for the warning text. Nothing here writes to the arcs.
 */
export function resolveDiametralArcs(lines: SideLine[], arcs: SideArc[]): DiametralDecision[] {
  const diametral = arcs.map((a, i) => ({ a, i })).filter(({ a }) => isDiametral(a));
  if (diametral.length === 0) return [];
  const boundary = buildCutBoundary(lines, arcs);
  const out: DiametralDecision[] = [];
  for (const { a, i } of diametral) {
    const { sideA, sideB } = diametralSides(a);
    const drawnSide = a.ccw ? sideA : sideB;
    const otherSide = a.ccw ? sideB : sideA;
    const drawnInside = boundary.length > 0 && pointInsideBoundary(boundary, drawnSide);
    const otherInside = boundary.length > 0 && pointInsideBoundary(boundary, otherSide);
    const decide = drawnInside !== otherInside;
    const decision: DiametralDecision = {
      index: i,
      // Never true any more: the arc is left as the record has it, so the viewer and the import agree.
      changed: false,
      ambiguous: !decide,
      drawnSide,
      otherSide,
      drawnInside,
      otherInside,
    };
    out.push(decision);
  }
  return out;
}
