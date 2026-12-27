/**
 * CUT STOP AT A CREASE — 2.00 mm, Mido's decision of 2026-12-24.
 *
 * His drawings stop every knife 2.0-2.2 mm short of a crease on both sides, so the knife never runs into the fold line.
 * Ours did not: measured on tray-6-glued 190x190x90, 36 of 112 cut endpoints sat 0-0.2 mm from a crease and NOT ONE sat
 * in the 1.8-2.4 mm window. A cut that reaches the crease line cuts the fold, and the box tears at the fold in the
 * diemaker's hands. He was shown the two options and chose this one for every family; the number is his 2.0 mm (his
 * files carry the range 2.0-2.2, recorded here so the range is not mistaken for the rule).
 *
 * ONLY A CUT END THAT DIES INTO A CREASE MOVES. A crease with no cut on it is untouched, and a cut crossing a crease is
 * a crossing, not a death - its ends are what stop. That is the same rule shape as the crease cutback (Esko E7, 0.05 mm)
 * and it is deliberately the OPPOSITE direction: the cutback pulls a CREASE back from a knife by 0.05, this pulls a CUT
 * back from a crease by 2.00. Two rules, two directions, two numbers; neither may be read as the other. The NICK (0.50)
 * and the merge tolerance are separate again and are not touched here.
 */
import type { PolyPath, GeometrySegment } from '../types/dieline';

/** Mido's number, 2026-12-24: every crease gets a 2 mm cut stop on both sides, in every family. */
export const DEFAULT_CUT_STOP_MM = 2.0;

/** How close a point must be to a crease to count as sitting on it. */
const TOUCH_MM = 0.01;

function distToSegment(px: number, py: number, s: GeometrySegment): number {
  if (s.kind !== 'line') {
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

function onCrease(x: number, y: number, creases: GeometrySegment[]): boolean {
  for (const c of creases) if (distToSegment(x, y, c) <= TOUCH_MM) return true;
  return false;
}

/** The point on the crease this end sits on, or null. The trim records this so the topology never re-finds it. */
function creasePointFor(x: number, y: number, creases: GeometrySegment[]): { x: number; y: number } | null {
  for (const c of creases) {
    if (distToSegment(x, y, c) > TOUCH_MM) continue;
    if (c.kind !== 'line') return { x, y };
    const dx = c.p2.x - c.p1.x;
    const dy = c.p2.y - c.p1.y;
    const L2 = dx * dx + dy * dy;
    let t = L2 ? ((x - c.p1.x) * dx + (y - c.p1.y) * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    return { x: c.p1.x + t * dx, y: c.p1.y + t * dy };
  }
  return null;
}

export interface CutStopResult {
  paths: PolyPath[];
  /** Cut ends moved back from a crease. */
  shortened: number;
  /** Cut ends that sat on a crease but were left alone: the whole cut is shorter than the stop, or it ends in an arc. */
  tooShort: number;
  /** Cut ends moved on a cutCrease path (a slit along a fold), counted apart because that is a different piece. */
  onCutCrease: number;
  /** Cut segments consumed entirely by walking the stop back along the path. */
  segmentsRemoved: number;
  /** Largest distance an end moved along its own path, mm. */
  maxMoveMM: number;
  /** The segments the walk consumed entirely, so a vanished face can be traced to the cut that went. */
  removed: Array<{ x1: number; y1: number; x2: number; y2: number; len: number }>;
  /**
   * WHERE EACH STOPPED END DIED, so the topology can close the loop through THAT crease instead of guessing by distance.
   * `at` is where the cut end now sits (the trimmed position, which is what the topology copy carries) and `to` is the
   * point on the crease it was measured against. One entry per end moved. This is the whole point: the trim knows the
   * crease, so nothing downstream has to look for the nearest one.
   */
  closures: Array<{ at: { x: number; y: number }; to: { x: number; y: number } }>;
}

const segLen = (s: GeometrySegment): number =>
  s.kind === 'line' ? Math.hypot(s.p2.x - s.p1.x, s.p2.y - s.p1.y) : Math.abs(s.sweep) * s.r;

/**
 * Walk `stopMM` back along the path from one end and cut the path there. The stop is measured along the KNIFE, not along
 * its last segment. Returns 'arc' when the walk reaches an arc (never guessed), 'gone' when the whole path is shorter than
 * the stop, 'short' when the stop would have to consume a whole segment, else 'done'.
 *
 * A WHOLE SEGMENT IS NEVER CONSUMED (measured 2026-12-24). Consuming one removed 10 segments on seal-end and the walk
 * then merged its six dust flaps into the panels they fold from - 13 faces became 7 - because the path's own shape had
 * changed. With consumption refused, every one of the 34 families keeps its face count. A stop that does not fit in the
 * last segment is left alone and counted, never forced.
 */
function trimEnd(segs: GeometrySegment[], at: 'start' | 'end', stopMM: number): 'done' | 'arc' | 'gone' | 'short' {
  let remaining = stopMM;
  if (at === 'end') {
    for (let i = segs.length - 1; i >= 0; i--) {
      const s = segs[i];
      if (s.kind !== 'line') return 'arc';
      const len = segLen(s);
      if (len < remaining) {
        return 'short';   // never consume a whole segment: a consumed segment changes the path's own shape
        remaining -= len;
        segs.splice(i, 1);
        if (!segs.length) return 'gone';
        continue;
      }
      const other = s.p1;
      const ux = (other.x - s.p2.x) / (len || 1);
      const uy = (other.y - s.p2.y) / (len || 1);
      s.p2 = { x: s.p2.x + ux * remaining, y: s.p2.y + uy * remaining };
      return 'done';
    }
    return 'gone';
  }
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s.kind !== 'line') return 'arc';
    const len = segLen(s);
    if (len < remaining) {
      return 'short';   // never consume a whole segment: a consumed segment changes the path's own shape
      remaining -= len;
      segs.splice(i, 1);
      i--;
      if (!segs.length) return 'gone';
      continue;
    }
    const other = s.p2;
    const ux = (other.x - s.p1.x) / (len || 1);
    const uy = (other.y - s.p1.y) / (len || 1);
    s.p1 = { x: s.p1.x + ux * remaining, y: s.p1.y + uy * remaining };
    return 'done';
  }
  return 'gone';
}

/**
 * Move each cut path end that sits on a crease back along its own cut by `stopMM`.
 * A zero or negative stop returns the paths untouched, which is how the rule is switched off.
 */
export function applyCutStopAtCrease(paths: PolyPath[], stopMM: number): CutStopResult {
  if (!(stopMM > 0)) return { paths, shortened: 0, tooShort: 0, onCutCrease: 0, segmentsRemoved: 0, maxMoveMM: 0, removed: [], closures: [] };
  const creases: GeometrySegment[] = [];
  for (const p of paths) if (p.type === 'crease') creases.push(...p.segments);
  if (!creases.length) return { paths, shortened: 0, tooShort: 0, onCutCrease: 0, segmentsRemoved: 0, maxMoveMM: 0, removed: [], closures: [] };

  let shortened = 0;
  let tooShort = 0;
  let onCutCrease = 0;
  let segmentsRemoved = 0;
  let maxMoveMM = 0;
  const removed: Array<{ x1: number; y1: number; x2: number; y2: number; len: number }> = [];
  const closures: Array<{ at: { x: number; y: number }; to: { x: number; y: number } }> = [];
  const out = paths.map((p) => {
    if ((p.type !== 'cut' && p.type !== 'cutCrease') || !p.segments.length) return p;
    let segs = p.segments.map((s) => ({ ...s } as GeometrySegment));
    let touched = false;
    // The end that sits on a crease, as the path currently stands.
    const endOnCrease = (at: 'start' | 'end') => {
      const seg = at === 'start' ? segs[0] : segs[segs.length - 1];
      const pt = at === 'start' ? seg.p1 : seg.p2;
      return onCrease(pt.x, pt.y, creases);
    };
    for (const at of ['start', 'end'] as const) {
      if (!segs.length) break;
      if (!endOnCrease(at)) continue;
      touched = true;
      if (p.type === 'cutCrease') { onCutCrease++; continue; }   // a slit along a fold: counted, not moved
      const before = segs.length;
      // THIS END'S OWN COPY, so a refusal here gives back only what this end changed. Restoring the whole path (what this
      // used to do) also undid a stop the OTHER end of the same knife had already taken, and `shortened` went on counting
      // it: measured 2026-12-24, 17 stops lost in 5 families - crash-lock 2, tuck-end 3, snap-lock 2, tray-6-glued 2,
      // tray-2pc-rollover 8. One knife came out with one end at 2.00 from the fold and the other still on it.
      const snapshotSegs = segs.map((s) => ({ ...s } as GeometrySegment));
      const snapshot = segs.map((s) => ({ x1: s.p1.x, y1: s.p1.y, x2: s.p2.x, y2: s.p2.y, len: segLen(s) }));
      const endSeg = at === 'start' ? segs[0] : segs[segs.length - 1];
      const endPt = at === 'start' ? endSeg.p1 : endSeg.p2;
      const creasePt = creasePointFor(endPt.x, endPt.y, creases);
      const verdict = trimEnd(segs, at, stopMM);
      if (verdict === 'done') {
        shortened++;
        {
          const after = at === 'start' ? segs[0].p1 : segs[segs.length - 1].p2;
          // THE CLOSURE RESTORES THE END WHERE IT WAS, not a projection onto the crease (measured 2026-12-24). Snapping
          // to the projected point put a vertex exactly on the crease line that the stop-0 drawing does not have, and
          // the walk then SPLIT a flap into three faces: top-b140200 21 -> 25, top-b140200d 21 -> 25,
          // raised-back-tray 25 -> 29. The original end is what the topology had before the stop, so restoring it gives
          // the topology the stop-0 drawing back, which is the whole job of a closure.
          closures.push({ at: { x: after.x, y: after.y }, to: { x: endPt.x, y: endPt.y } });
        }
        segmentsRemoved += before - segs.length;
        for (const snap of snapshot) if (!segs.some((s) => Math.abs(s.p1.x - snap.x1) < 1e-9 && Math.abs(s.p1.y - snap.y1) < 1e-9)) removed.push(snap);
        if (stopMM > maxMoveMM) maxMoveMM = stopMM;
      } else {
        tooShort++;
        if (verdict === 'gone' || verdict === 'short') {
          // GIVE BACK ONLY WHAT THIS END CHANGED. Each end of a knife takes its own decision; a refusal at one end is not
          // a reason to unstop the other. `shortened` therefore counts only stops that are still in the drawing.
          segs = snapshotSegs;
        }
      }
    }
    if (!touched) return p;
    return { ...p, segments: segs };
  });
  return { paths: out, shortened, tooShort, onCutCrease, segmentsRemoved, maxMoveMM, removed, closures };
}
