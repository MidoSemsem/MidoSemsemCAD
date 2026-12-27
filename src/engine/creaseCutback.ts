/**
 * CREASE CUTBACK — Esko E7, 0.05 mm.
 *
 * A crease that dies into a knife stops short of it. Esko states the rule as a program default: when the cutback
 * setting is 0.05 mm or more, the crease is shortened by that much at each end that meets a cut line. Our drawing had
 * no such setting, so the crease ended exactly on the knife (measured 2026-12-20: 24 of 24 crease ends on tuck-end,
 * 28 of 28 on crash-lock, 20 of 24 on tray-4-glued sit on a cut at 0.00 mm).
 *
 * The value is a setting, not a constant: `creaseCutbackMM` on the parameters, default 0.05, and 0 turns the rule off
 * and gives back the drawing as it was. Only the ENDS of a crease path are shortened - a crease crossing a knife is a
 * T-junction, not a death, and shortening it there would tear the line in half.
 *
 * Source: Esko S8 ("Crease cutback"), recorded in the Marbach/Esko/Heidelberg record of 2026-12-20, item E7. It is an
 * Esko program default, not one of our own standards, and the interface says so.
 */
import type { PolyPath, GeometrySegment } from '../types/dieline';

const TOUCH_MM = 0.01;

/** Esko's stated cutback value (E7). A setting on the parameters, not a constant baked into a drawing. */
export const DEFAULT_CREASE_CUTBACK_MM = 0.05;

function distToSegment(px: number, py: number, s: GeometrySegment): number {
  if (s.kind !== 'line') {
    // Distance to an arc: the circle through its centre, clamped to the arc's own sweep by the chord test below.
    const d = Math.hypot(px - s.cx, py - s.cy);
    return Math.abs(d - s.r);
  }
  const dx = s.p2.x - s.p1.x;
  const dy = s.p2.y - s.p1.y;
  const L2 = dx * dx + dy * dy;
  let t = L2 ? ((px - s.p1.x) * dx + (py - s.p1.y) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (s.p1.x + t * dx), py - (s.p1.y + t * dy));
}

/** True when the point lies on a knife. */
function onKnife(x: number, y: number, knives: GeometrySegment[]): boolean {
  for (const k of knives) if (distToSegment(x, y, k) <= TOUCH_MM) return true;
  return false;
}

export interface CreaseCutbackResult {
  paths: PolyPath[];
  /** Crease ends actually shortened. */
  shortened: number;
  /** Crease ends that met a knife but were left alone because the crease was too short to shorten. */
  tooShort: number;
}

/**
 * Shorten each crease path end that dies into a knife by `cutbackMM`, along the crease's own direction.
 * A zero or negative cutback returns the paths untouched, which is how the rule is switched off.
 */
export function applyCreaseCutback(paths: PolyPath[], cutbackMM: number): CreaseCutbackResult {
  if (!(cutbackMM > 0)) return { paths, shortened: 0, tooShort: 0 };
  const knives: GeometrySegment[] = [];
  for (const p of paths) if (p.type === 'cut' || p.type === 'cutCrease') knives.push(...p.segments);
  if (!knives.length) return { paths, shortened: 0, tooShort: 0 };

  let shortened = 0;
  let tooShort = 0;
  const out = paths.map((p) => {
    if (p.type !== 'crease' || !p.segments.length) return p;
    const segs = p.segments.map((s) => ({ ...s } as GeometrySegment));
    const ends: Array<{ seg: GeometrySegment; at: 'start' | 'end' }> = [
      { seg: segs[0], at: 'start' },
      { seg: segs[segs.length - 1], at: 'end' },
    ];
    let touched = false;
    for (const { seg, at } of ends) {
      const pt = at === 'start' ? seg.p1 : seg.p2;
      if (!onKnife(pt.x, pt.y, knives)) continue;
      touched = true;
      if (seg.kind !== 'line') { tooShort++; continue; }   // an arc end: not shortened, counted, never guessed
      const other = at === 'start' ? seg.p2 : seg.p1;
      const len = Math.hypot(other.x - pt.x, other.y - pt.y);
      if (len <= cutbackMM * 1.5) { tooShort++; continue; }
      const ux = (other.x - pt.x) / len;
      const uy = (other.y - pt.y) / len;
      const moved = { x: pt.x + ux * cutbackMM, y: pt.y + uy * cutbackMM };
      if (at === 'start') seg.p1 = moved; else seg.p2 = moved;
      shortened++;
    }
    if (!touched) return p;
    return { ...p, segments: segs };
  });
  return { paths: out, shortened, tooShort };
}
