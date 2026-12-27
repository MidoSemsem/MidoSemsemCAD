/**
 * BRIDGES — the knife is interrupted so the die holds together, and the interruptions are their own drawing.
 *
 * EngView states the rule (H1/H4): the bridge drawing is derived from the layout or the 1-up, it is a separate drawing
 * from the blades, and the blades come after it. Esko (E3) states the placement: bridges are distributed equally, or
 * offset from one end, and a bridge at the start or end of a line sits half a bridge width in from that end.
 *
 * NOT ONE LINE OF THE DRAWING MOVES. The knife and the crease are emitted exactly as they were; a bridge is a separate
 * path on its own layer that marks the stretch where the knife is bridged. That is the only form that keeps the cut
 * byte-for-byte what it was while still telling the diemaker where the bridges go.
 *
 * No default is invented: none of the three companies publishes a default bridge width, and the record says so. Both
 * numbers start at 0, which draws no bridge at all and leaves the file exactly as it was before this module existed.
 */
import type { PolyPath, GeometrySegment } from '../types/dieline';

export const DEFAULT_BRIDGE_WIDTH_MM = 0;
export const DEFAULT_BRIDGE_SPACING_MM = 0;

/** How far a bridge must stay from either end of a knife, beyond half its own width (Esko E3). */
const END_MARGIN_MM = 2;

export interface BridgeResult {
  paths: PolyPath[];
  /** Bridges placed. */
  count: number;
  /** Knives too short to carry one. */
  skipped: number;
}

/** Points along one knife path, with the distance travelled to reach each. Arcs are walked, not chorded. */
function walk(path: PolyPath): Array<{ x: number; y: number; s: number }> {
  const pts: Array<{ x: number; y: number; s: number }> = [];
  let s = 0;
  for (const seg of path.segments) {
    const steps = seg.kind === 'line' ? 1 : Math.max(8, Math.ceil((Math.PI * 2 * seg.r) / 2));
    const from = { x: seg.p1.x, y: seg.p1.y };
    pts.push({ ...from, s });
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      let x: number;
      let y: number;
      if (seg.kind === 'line') {
        x = seg.p1.x + (seg.p2.x - seg.p1.x) * t;
        y = seg.p1.y + (seg.p2.y - seg.p1.y) * t;
      } else {
        const a1 = Math.atan2(seg.p1.y - seg.cy, seg.p1.x - seg.cx);
        const a2 = Math.atan2(seg.p2.y - seg.cy, seg.p2.x - seg.cx);
        let d = a2 - a1;
        while (d <= -Math.PI) d += Math.PI * 2;
        while (d > Math.PI) d -= Math.PI * 2;
        const a = a1 + d * t;
        x = seg.cx + seg.r * Math.cos(a);
        y = seg.cy + seg.r * Math.sin(a);
      }
      s += Math.hypot(x - pts[pts.length - 1].x, y - pts[pts.length - 1].y);
      pts.push({ x, y, s });
    }
  }
  return pts;
}

/** The point at distance `s` along a walked path. */
function at(pts: Array<{ x: number; y: number; s: number }>, s: number): { x: number; y: number } {
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].s >= s) {
      const a = pts[i - 1];
      const b = pts[i];
      const t = b.s === a.s ? 0 : (s - a.s) / (b.s - a.s);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
  }
  const last = pts[pts.length - 1];
  return { x: last.x, y: last.y };
}

/**
 * Mark bridges along every knife. `widthMM` is the stretch bridged, `spacingMM` the distance between bridge centres.
 * Zero width (or zero spacing) returns no paths at all.
 */
export function bridgePaths(paths: PolyPath[], widthMM: number, spacingMM: number): BridgeResult {
  if (!(widthMM > 0) || !(spacingMM > 0)) return { paths: [], count: 0, skipped: 0 };
  const out: PolyPath[] = [];
  let count = 0;
  let skipped = 0;
  for (const p of paths) {
    if (p.type !== 'cut') continue;                       // Esko E1: bridges on the knives, never on a fold
    const pts = walk(p);
    const total = pts[pts.length - 1]?.s ?? 0;
    const usable = total - 2 * (END_MARGIN_MM + widthMM / 2);
    if (usable <= 0) { skipped++; continue; }
    const n = Math.max(1, Math.floor(usable / spacingMM) + 1);
    // Evenly spread over the usable length, so no bridge lands on a corner and the pattern is symmetric (E3).
    for (let i = 0; i < n; i++) {
      const centre = END_MARGIN_MM + widthMM / 2 + (usable * (n === 1 ? 0.5 : i / (n - 1)));
      const a = at(pts, centre - widthMM / 2);
      const b = at(pts, centre + widthMM / 2);
      out.push({
        type: 'bridge',
        closed: false,
        segments: [{ kind: 'line', p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y } } as GeometrySegment],
      });
      count++;
    }
  }
  return { paths: out, count, skipped };
}

/**
 * NICKS — a nick is an interruption INSIDE a knife, not a gap between two pieces (Marbach M5, Esko E1). Marbach's
 * marbanick stones come in 0.15 / 0.30 / 0.40 / 0.50 / 0.60 mm; Esko puts nicks on cut lines only, never on a fold.
 *
 * This is the one place where the knife itself is split, because a nick is a break in the knife by definition. It is
 * switched off at 0, and at 0 the drawing is returned untouched - same objects, same coordinates - which is the test
 * that has to pass before anything else.
 *
 * Where the nicks go is not a rule any of the three publishes (M7 says the count and place depend on the material, the
 * grain, the coating and the load), so the spacing is a number the user sets; nothing is chosen for him.
 */
export const NICK_WIDTHS_MM = [0.15, 0.3, 0.4, 0.5, 0.6] as const;
export const DEFAULT_NICK_WIDTH_MM = 0;
export const DEFAULT_NICK_SPACING_MM = 0;

export interface NickResult {
  paths: PolyPath[];
  /** Nicks cut into the knives. */
  count: number;
  /** Knives too short to carry one. */
  skipped: number;
}

/**
 * Break every knife at a nick of `widthMM` every `spacingMM`. Creases are never touched (Esko E1). Zero width or zero
 * spacing returns the very same array, so "off" cannot change a coordinate.
 *
 * ONLY STRAIGHT PIECES ARE SPLIT. An arc is left exactly as it is: rebuilding a curve out of chords moves the drawing,
 * and a nick may not move anything. A nick whose centre falls on a curved piece is skipped and counted, never guessed.
 */
export function applyNicks(paths: PolyPath[], widthMM: number, spacingMM: number): NickResult {
  if (!(widthMM > 0) || !(spacingMM > 0)) return { paths, count: 0, skipped: 0 };
  let count = 0;
  let skipped = 0;
  const out: PolyPath[] = paths.map((p) => {
    if (p.type !== 'cut') return p;                       // a fold never carries a nick (E1)
    // Cumulative length along the path, using each piece's own true length.
    const lens = p.segments.map((s) =>
      s.kind === 'line' ? Math.hypot(s.p2.x - s.p1.x, s.p2.y - s.p1.y) : Math.abs(arcSweep(s)) * s.r
    );
    const total = lens.reduce((a, b) => a + b, 0);
    const usable = total - 2 * (END_MARGIN_MM + widthMM / 2);
    if (usable <= 0) { skipped++; return p; }
    const n = Math.max(1, Math.floor(usable / spacingMM) + 1);
    const centres: number[] = [];
    for (let i = 0; i < n; i++) centres.push(END_MARGIN_MM + widthMM / 2 + usable * (n === 1 ? 0.5 : i / (n - 1)));
    const segments: GeometrySegment[] = [];
    let cursor = 0;
    let changed = false;
    p.segments.forEach((seg, i) => {
      const from = cursor;
      const to = cursor + lens[i];
      cursor = to;
      if (seg.kind !== 'line') {
        for (const c of centres) if (c > from && c < to) skipped++;
        segments.push(seg);
        return;
      }
      const inside = centres.filter((c) => c - widthMM / 2 > from + 1e-9 && c + widthMM / 2 < to - 1e-9);
      if (!inside.length) { segments.push(seg); return; }
      changed = true;
      const len = lens[i];
      const pt = (d: number) => ({
        x: seg.p1.x + ((seg.p2.x - seg.p1.x) * (d - from)) / len,
        y: seg.p1.y + ((seg.p2.y - seg.p1.y) * (d - from)) / len,
      });
      let at0 = from;
      for (const c of inside) {
        const a = pt(c - widthMM / 2);
        const b = pt(c + widthMM / 2);
        if (c - widthMM / 2 - at0 > 1e-9) segments.push({ kind: 'line', p1: pt(at0), p2: a } as GeometrySegment);
        at0 = c + widthMM / 2;
        count++;
      }
      if (to - at0 > 1e-9) segments.push({ kind: 'line', p1: pt(at0), p2: { x: seg.p2.x, y: seg.p2.y } } as GeometrySegment);
    });
    return changed ? ({ ...p, segments } as PolyPath) : p;
  });
  return { paths: out, count, skipped };
}

/** The signed sweep of an arc, in radians, the short way round (what the drawing itself uses). */
function arcSweep(s: Extract<GeometrySegment, { kind: 'arc' }>): number {
  const a1 = Math.atan2(s.p1.y - s.cy, s.p1.x - s.cx);
  const a2 = Math.atan2(s.p2.y - s.cy, s.p2.x - s.cx);
  let d = a2 - a1;
  while (d <= -Math.PI) d += Math.PI * 2;
  while (d > Math.PI) d -= Math.PI * 2;
  return d;
}
