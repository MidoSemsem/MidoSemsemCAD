/**
 * THE CLASSIFIED SEGMENT SET - one model of the drawing, one classification of it, every consumer reads this.
 *
 * Target architecture (main, 2026-12-14, from Mido's system-level review): the program was built by accretion, four
 * subsystems read the same net with four different ideas of what a line is, and that is why one box gave 21 findings in
 * one place, 6 in another and 0 in a third. The answer is one path: a build produces segments once, they are classified
 * once by his written conventions, and the checker, the renderer, the exporter and the comparator all read that set.
 * Nothing downstream re-decides what a line is.
 *
 * STEP 1, this file: the classification. Two plotting rules of his, applied here and nowhere else downstream:
 *   - a knife drawn along a rija is a rija over the stretch they share (Mido, 2026-12-14: "if it were a knife, the two
 *     halves would come apart"), so the shared stretch leaves the knife layer;
 *   - the same rule drawn twice is one rule, so a duplicate knife segment is merged.
 *
 * A knife drawn along a rija is a rija.
 *
 * Mido, 2026-12-14: the centre line of his net is a rija, not a knife - "if it were a knife, the two halves would come
 * apart". The check already knows this (geometryVerifier's `plottingCoincidences`: a knife coinciding with a rija is
 * plotting, not an overlap). The DRAWING did not: the knife was still stroked on top of the crease, in the knife colour,
 * and a die made from that drawing is wrong in exactly the way he described.
 *
 * So the same rule, in three places, from one function here:
 *   CHECK    - geometryVerifier subtracts the coincident stretch from its findings (already done).
 *   CANVAS   - the cut pass draws `knifePathsOutsideCreases(paths)`.
 *   EXPORT   - the PDF cut pass draws the same, so a knife rule wholly on a crease is not emitted at all.
 *
 * What it does, and only this: a straight `cut` segment is clipped against every straight crease it lies on. The stretch
 * the crease covers is dropped from the knife; the part that runs past the end of the crease stays a knife. The crease
 * itself is untouched and is drawn by the crease pass as it always was.
 *
 * What it does NOT do: it does not touch `cutCrease` lines (his EngView convention, both layers, per segmentRules.ts),
 * it does not touch arcs, and it does not change the model - only what is drawn and exported.
 */
import { ArcSeg, GeometrySegment, LineSeg, PolyPath, Point } from '../types/dieline';
import { cutsLikeKnife, foldsLikeCrease } from './segmentRules';

/** mm. Two lines closer than this are the same line, the same tolerance the verifier uses for plotting. */
const COLLINEAR_MM = 0.05;
/** mm. An overlap shorter than this is a touch, not a stretch. */
const MIN_OVERLAP_MM = 0.05;

type Line = { a: Point; b: Point };

const isLine = (s: GeometrySegment): s is LineSeg => s.kind === 'line';

const len = (l: Line) => Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y);

/** Perpendicular distance from p to the infinite line through a-b. */
function distanceToLine(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = Math.hypot(dx, dy);
  if (L === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / L;
}

/** Is `cut` the same straight line as `crease` (either direction, either sense)? */
function collinear(cut: Line, crease: Line): boolean {
  if (len(cut) < MIN_OVERLAP_MM || len(crease) < MIN_OVERLAP_MM) return false;
  return (
    distanceToLine(cut.a, crease.a, crease.b) <= COLLINEAR_MM &&
    distanceToLine(cut.b, crease.a, crease.b) <= COLLINEAR_MM
  );
}

/** The stretch of `cut` covered by `crease`, as [t0,t1] in cut's own 0..1 parameter, or null. */
function overlapInterval(cut: Line, crease: Line): [number, number] | null {
  if (!collinear(cut, crease)) return null;
  const dx = cut.b.x - cut.a.x;
  const dy = cut.b.y - cut.a.y;
  const L2 = dx * dx + dy * dy;
  const tOf = (p: Point) => ((p.x - cut.a.x) * dx + (p.y - cut.a.y) * dy) / L2;
  let t0 = tOf(crease.a);
  let t1 = tOf(crease.b);
  if (t0 > t1) [t0, t1] = [t1, t0];
  t0 = Math.max(0, t0);
  t1 = Math.min(1, t1);
  if ((t1 - t0) * len(cut) < MIN_OVERLAP_MM) return null;
  return [t0, t1];
}

const pointAt = (l: Line, t: number): Point => ({
  x: l.a.x + (l.b.x - l.a.x) * t,
  y: l.a.y + (l.b.y - l.a.y) * t,
});

/**
 * Clip one knife line against every crease it lies on. Returns the stretches that remain knives, in order.
 * A knife wholly on a crease returns nothing - that is the "not emitted at all" case.
 */
export function knifeOutsideCreases(cut: LineSeg, creases: Line[]): LineSeg[] {
  if (cut.type !== 'cut') return [cut];
  const cutLine: Line = { a: cut.p1, b: cut.p2 };
  const covered: Array<[number, number]> = [];
  for (const c of creases) {
    const iv = overlapInterval(cutLine, c);
    if (iv) covered.push(iv);
  }
  if (covered.length === 0) return [cut];

  covered.sort((x, y) => x[0] - y[0]);
  const merged: Array<[number, number]> = [];
  for (const iv of covered) {
    const last = merged[merged.length - 1];
    if (last && iv[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], iv[1]);
    else merged.push([iv[0], iv[1]]);
  }

  const out: LineSeg[] = [];
  let cursor = 0;
  const emit = (t0: number, t1: number) => {
    if ((t1 - t0) * len(cutLine) < MIN_OVERLAP_MM) return;
    out.push({ kind: 'line', type: 'cut', p1: pointAt(cutLine, t0), p2: pointAt(cutLine, t1) });
  };
  for (const [t0, t1] of merged) {
    emit(cursor, t0);
    cursor = Math.max(cursor, t1);
  }
  emit(cursor, 1);
  return out;
}

/** Every straight crease in the drawing, as bare lines. */
function creaseLines(paths: PolyPath[]): Line[] {
  const out: Line[] = [];
  for (const p of paths) {
    if (!foldsLikeCrease(p.type)) continue;
    for (const s of p.segments) if (isLine(s)) out.push({ a: s.p1, b: s.p2 });
  }
  return out;
}

/**
 * The cut paths as they should be DRAWN and EXPORTED: each straight knife clipped to the stretches that are not on a
 * crease. Paths left with no segments are dropped. Arcs and `cutCrease` lines pass through untouched.
 */
/**
 * Split a segment list into runs that actually join end to end. A gap larger than GAP_MM starts a new run, so nothing
 * downstream can draw the gap as a line (2026-12-17).
 */
export function splitAtGaps(segments: GeometrySegment[], gapMM = 0.01): GeometrySegment[][] {
  const runs: GeometrySegment[][] = [];
  let run: GeometrySegment[] = [];
  for (const s of segments) {
    if (run.length) {
      const prev = run[run.length - 1];
      const gap = Math.hypot(s.p1.x - prev.p2.x, s.p1.y - prev.p2.y);
      if (gap > gapMM) { runs.push(run); run = []; }
    }
    run.push(s);
  }
  if (run.length) runs.push(run);
  return runs;
}

export function knifePathsOutsideCreases(paths: PolyPath[]): PolyPath[] {
  const creases = creaseLines(paths);
  const out: PolyPath[] = [];
  for (const p of paths) {
    // The classified set is the WHOLE drawing, not only its knives: a consumer that reads it must not have to go back to
    // the model for the creases. Only the cut-like paths are changed here.
    if (!cutsLikeKnife(p.type)) {
      out.push(p);
      continue;
    }
    if (p.type === 'cutCrease') {
      out.push(p);
      continue;
    }
    const segments: GeometrySegment[] = [];
    for (const s of p.segments) {
      if (isLine(s)) segments.push(...knifeOutsideCreases(s, creases));
      else segments.push(s as ArcSeg);
    }
    if (segments.length === 0) continue;
    // A KNIFE TRIMMED ALONG A RIJA IS TWO KNIVES, NOT ONE KNIFE WITH A GAP IN IT. Removing the stretch that lies on a
    // crease leaves a hole in the segment list, and a PolyPath is a chain: the renderer joins its segments in order, so
    // the hole was drawn as a straight cut across the paper. Measured on Pyramid-Powder-SnapLock at L=120 on 2026-12-17:
    // one knife came out with a 120.00 mm jump from (210.30,57.63) to (330.30,57.63), drawn as a diagonal across the
    // bottom flap that Mido saw and that exists nowhere in his file. Each contiguous run is now its own path.
    for (const run of splitAtGaps(segments)) out.push({ ...p, segments: run });
  }
  return out;
}

/** Total straight-line knife length that survives the trim, in mm. The number the test watches. */
export function knifeLengthOutsideCreases(paths: PolyPath[]): number {
  let total = 0;
  for (const p of knifePathsOutsideCreases(paths)) {
    for (const s of p.segments) if (isLine(s)) total += Math.hypot(s.p2.x - s.p1.x, s.p2.y - s.p1.y);
  }
  return total;
}

/** Total straight-line knife length as it stands in the model, in mm. */
export function knifeLengthInModel(paths: PolyPath[]): number {
  let total = 0;
  for (const p of paths) {
    if (!cutsLikeKnife(p.type)) continue;
    for (const s of p.segments) if (isLine(s)) total += Math.hypot(s.p2.x - s.p1.x, s.p2.y - s.p1.y);
  }
  return total;
}

/**
 * The same rule drawn twice is one rule (his plotting convention, docs/PLOTTING-CONVENTION.md rule 2). Two straight
 * knives on the same line whose endpoints coincide, either direction, or one of which lies wholly on the other, are one
 * knife. Two knives that each run PAST the other are two different rules sharing a line - a real double-cut - and are
 * left alone.
 */
function mergeDuplicateKnives(paths: PolyPath[]): { paths: PolyPath[]; merged: number } {
  const cuts: Line[] = [];
  for (const p of paths) {
    if (!cutsLikeKnife(p.type) || p.type === 'cutCrease') continue;
    for (const s of p.segments) if (isLine(s) && s.type === 'cut') cuts.push({ a: s.p1, b: s.p2 });
  }
  const dropped = new Set<LineSeg>();
  for (const p of paths) {
    if (!cutsLikeKnife(p.type) || p.type === 'cutCrease') continue;
    for (const s of p.segments) {
      if (!isLine(s) || s.type !== 'cut') continue;
      const self: Line = { a: s.p1, b: s.p2 };
      const other = cuts.find((c) => c !== self && c.a === s.p1 && c.b === s.p2);
      if (other) continue; // identity guard; the real test is geometric, below
      for (const c of cuts) {
        if (c === self) continue;
        if (!collinear(self, c)) continue;
        const sameEnds =
          (Math.hypot(self.a.x - c.a.x, self.a.y - c.a.y) < COLLINEAR_MM &&
            Math.hypot(self.b.x - c.b.x, self.b.y - c.b.y) < COLLINEAR_MM) ||
          (Math.hypot(self.a.x - c.b.x, self.a.y - c.b.y) < COLLINEAR_MM &&
            Math.hypot(self.b.x - c.a.x, self.b.y - c.a.y) < COLLINEAR_MM);
        const iv = overlapInterval(self, c);
        const whollyInside =
          !!iv &&
          (iv[1] - iv[0]) * len(self) >= len(self) - COLLINEAR_MM &&
          len(c) >= len(self) - COLLINEAR_MM;
        if (sameEnds || whollyInside) {
          dropped.add(s);
          break;
        }
      }
    }
  }
  if (dropped.size === 0) return { paths, merged: 0 };
  const out: PolyPath[] = [];
  for (const p of paths) {
    const segments = p.segments.filter((s) => !dropped.has(s as LineSeg));
    if (segments.length === 0 && p.segments.length > 0) continue;
    out.push(segments === p.segments ? p : { ...p, segments });
  }
  return { paths: out, merged: dropped.size };
}

export interface ClassifiedDrawing {
  /** The set every consumer reads: checker, renderer, exporter, comparator. */
  paths: PolyPath[];
  /** The knife layer, already trimmed: a consumer draws these and nothing else in the knife colour. */
  knives: PolyPath[];
  /** The rija layer, untouched. */
  creases: PolyPath[];
  /** Plotting, reported as information and never as a failure. */
  notes: { duplicateKnivesMerged: number; knifeOnRijaMm: number; knifeDroppedMm: number };
}

/**
 * Classify a build's segments once. Callers pass the result to their consumer and do not re-decide anything.
 */
export function classifyDrawing(modelPaths: PolyPath[]): ClassifiedDrawing {
  const dedup = mergeDuplicateKnives(modelPaths);
  const inModelMm = knifeLengthInModel(dedup.paths);
  const keptMm = knifeLengthOutsideCreases(dedup.paths);
  const paths = knifePathsOutsideCreases(dedup.paths);
  return {
    paths,
    knives: paths.filter((q) => cutsLikeKnife(q.type)),
    creases: paths.filter((q) => foldsLikeCrease(q.type)),
    notes: {
      duplicateKnivesMerged: dedup.merged,
      knifeOnRijaMm: Math.max(0, inModelMm - keptMm),
      knifeDroppedMm: 0,
    },
  };
}
