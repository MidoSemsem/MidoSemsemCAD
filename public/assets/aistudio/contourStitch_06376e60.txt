/**
 * Contour stitching for imported nets.
 *
 * The planar walk in fold3dBuilder needs a closed graph: every vertex of the cut and crease rules must be
 * even-degree, so the walk can trace each face once and the faces tile the blank without overlapping. An
 * EngView drawing does not hand us that. Rules stop short of each other by a fraction of a millimetre (a
 * relief nick left in a straight rule, a crease that stops just short of the cut it runs into), and at every
 * one of those the walk runs out along an open rule and comes back, so the face on the far side never
 * appears and the two faces either side are traced as one polygon that overlaps its neighbours.
 *
 * This module closes those ends, in two rules and in this order:
 *
 *   1. Collinearity. Two dangling ends are joined only when each continues the other's line within a degree
 *      or two, which is what a nick in a straight rule looks like. A collinear join cannot close a corner, a
 *      slot mouth, a thumb notch or a tuck slit, because none of those continue a line: their two ends are
 *      either offset sideways or turned through an angle.
 *   2. Distance, for whatever rule 1 leaves, capped by a tolerance that the caller sets from the measured
 *      gap distribution rather than from taste.
 *
 * A stitched-shut die-line is worse than a fragmented one: a fragmented net fails loudly, a closed-up net
 * makes a box that looks right and cannot be cut. So every end this module refuses to join is left open and
 * counted, and the caller reports the counts per rule.
 */

export interface StitchSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: 'cut' | 'crease';
  virtual?: boolean;
}

export interface EndpointRef {
  /** segment index in the array handed in */
  seg: number;
  /** 0 = the (x1,y1) end, 1 = the (x2,y2) end */
  end: 0 | 1;
  x: number;
  y: number;
  /** outward direction of the segment at this end: away from the segment's own body */
  ux: number;
  uy: number;
  kind: 'cut' | 'crease';
}

export interface WeldCluster {
  x: number;
  y: number;
  /** number of segment ends welded into this vertex */
  degree: number;
  endpoints: number[];
}

export interface WeldResult {
  clusters: WeldCluster[];
  /** endpoint index (2 * seg + end) -> cluster index */
  clusterOf: number[];
  degreeHistogram: Record<number, number>;
  oddDegreeCount: number;
  /** endpoint indices sitting on a degree-1 vertex */
  dangling: number[];
  /** endpoint indices sitting on an odd-degree vertex above 1 */
  oddJunctions: number[];
}

export function endpointsOf(segs: StitchSeg[]): EndpointRef[] {
  const out: EndpointRef[] = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const len = Math.hypot(dx, dy);
    const ux = len > 1e-9 ? dx / len : 0;
    const uy = len > 1e-9 ? dy / len : 0;
    out.push({ seg: i, end: 0, x: s.x1, y: s.y1, ux: -ux, uy: -uy, kind: s.kind });
    out.push({ seg: i, end: 1, x: s.x2, y: s.y2, ux, uy, kind: s.kind });
  }
  return out;
}

/**
 * Weld segment ends that sit within `tol` of each other into one vertex and report the degree of each
 * vertex. The degree is the number of segment ends at that vertex, so an odd degree is exactly an end the
 * planar walk cannot turn at, which is what "the graph is not closed" means.
 */
export function weldEndpoints(segs: StitchSeg[], tol: number): WeldResult {
  const eps = endpointsOf(segs);
  const clusters: WeldCluster[] = [];
  const clusterOf: number[] = new Array(eps.length).fill(-1);
  const CELL = Math.max(tol * 1.5, 1e-6);
  const grid = new Map<string, number[]>();

  for (let i = 0; i < eps.length; i++) {
    const p = eps[i];
    const gx = Math.floor(p.x / CELL);
    const gy = Math.floor(p.y / CELL);
    let best = -1;
    let bestD2 = tol * tol;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = grid.get(`${gx + dx},${gy + dy}`);
        if (!list) continue;
        for (const ci of list) {
          const c = clusters[ci];
          const d2 = (c.x - p.x) * (c.x - p.x) + (c.y - p.y) * (c.y - p.y);
          if (d2 <= bestD2) {
            bestD2 = d2;
            best = ci;
          }
        }
      }
    }
    if (best === -1) {
      best = clusters.length;
      clusters.push({ x: p.x, y: p.y, degree: 0, endpoints: [] });
      const key = `${gx},${gy}`;
      const bucket = grid.get(key);
      if (bucket) bucket.push(best);
      else grid.set(key, [best]);
    }
    clusters[best].degree++;
    clusters[best].endpoints.push(i);
    clusterOf[i] = best;
  }

  const degreeHistogram: Record<number, number> = {};
  const dangling: number[] = [];
  const oddJunctions: number[] = [];
  let oddDegreeCount = 0;
  for (const c of clusters) {
    degreeHistogram[c.degree] = (degreeHistogram[c.degree] ?? 0) + 1;
    if (c.degree % 2 === 1) {
      oddDegreeCount++;
      if (c.degree === 1) dangling.push(c.endpoints[0]);
      else for (const e of c.endpoints) oddJunctions.push(e);
    }
  }
  return { clusters, clusterOf, degreeHistogram, oddDegreeCount, dangling, oddJunctions };
}

export interface GapSample {
  seg: number;
  end: 0 | 1;
  kind: 'cut' | 'crease';
  x: number;
  y: number;
  /** distance to the nearest other dangling end */
  endGap: number;
  /** kind of the segment that nearest dangling end belongs to */
  endPartnerKind: 'cut' | 'crease' | 'none';
  /** does the pair continue one line within angleTolDeg (a nick in a straight rule)? */
  endCollinear: boolean;
  /** angle in degrees between the two outward directions, 0 means they continue one line */
  endContinuationDeg: number;
  /** distance to the nearest point on any other segment (a crease stopping short of the cut it meets) */
  segGap: number;
  segPartnerKind: 'cut' | 'crease' | 'none';
}

function angleBetweenDeg(ax: number, ay: number, bx: number, by: number): number {
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (la < 1e-9 || lb < 1e-9) return 180;
  let c = (ax * bx + ay * by) / (la * lb);
  if (c > 1) c = 1;
  if (c < -1) c = -1;
  return (Math.acos(c) * 180) / Math.PI;
}

/**
 * For every dangling end, the distance and geometry of its nearest possible partner, both as another
 * dangling end (rule 1 and 2 join end to end) and as the nearest point on any other segment (a crease that
 * stops short of the rule it meets). This is the measurement the tolerances are chosen from.
 */
export function danglingGaps(segs: StitchSeg[], tol: number, angleTolDeg: number): GapSample[] {
  const weld = weldEndpoints(segs, tol);
  const eps = endpointsOf(segs);
  const out: GapSample[] = [];
  for (const i of weld.dangling) {
    const p = eps[i];
    let endGap = Infinity;
    let endPartnerKind: 'cut' | 'crease' | 'none' = 'none';
    let endCollinear = false;
    let endContinuationDeg = 180;
    for (const j of weld.dangling) {
      if (j === i) continue;
      const q = eps[j];
      if (q.seg === p.seg) continue;
      const gap = Math.hypot(q.x - p.x, q.y - p.y);
      if (gap < 1e-9) continue;
      // the partner continues my line when its own outward direction points back down it
      const cont = angleBetweenDeg(p.ux, p.uy, -q.ux, -q.uy);
      const ahead = angleBetweenDeg(p.ux, p.uy, q.x - p.x, q.y - p.y);
      const collinear = cont <= angleTolDeg && ahead <= angleTolDeg;
      const rank = gap * (collinear ? 0.5 : 1);
      if (rank < endGap) {
        endGap = rank;
        endPartnerKind = q.kind;
        endCollinear = collinear;
        endContinuationDeg = cont;
      }
    }
    let segGap = Infinity;
    let segPartnerKind: 'cut' | 'crease' | 'none' = 'none';
    for (let k = 0; k < segs.length; k++) {
      if (k === p.seg) continue;
      const s = segs[k];
      const dx = s.x2 - s.x1;
      const dy = s.y2 - s.y1;
      const l2 = dx * dx + dy * dy;
      if (l2 < 1e-12) continue;
      let t = ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / l2;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const d = Math.hypot(p.x - (s.x1 + t * dx), p.y - (s.y1 + t * dy));
      if (d < segGap) {
        segGap = d;
        segPartnerKind = s.kind;
      }
    }
    out.push({
      seg: p.seg,
      end: p.end,
      kind: p.kind,
      x: p.x,
      y: p.y,
      endGap: Number.isFinite(endGap) ? endGap : -1,
      endPartnerKind,
      endCollinear,
      endContinuationDeg,
      segGap: Number.isFinite(segGap) ? segGap : -1,
      segPartnerKind,
    });
  }
  return out;
}

export interface StitchOptions {
  /** ends closer than this are already the same vertex (keep in step with the planar splitter's SNAP) */
  weldTol: number;
  /** how far off a straight line a pair may sit and still count as one rule with a nick in it */
  angleTolDeg: number;
  /** longest nick rule 1 will close */
  collinearMaxGap: number;
  /** longest gap rule 2 will close; 0 disables rule 2 */
  distanceMaxGap: number;
}

export interface StitchStats {
  segs: number;
  danglingBefore: number;
  oddVerticesBefore: number;
  collinearJoins: number;
  collinearGapMax: number;
  collinearGapSum: number;
  distanceJoins: number;
  distanceGapMax: number;
  distanceGapSum: number;
  /** joins whose two ends are different rule kinds; bridged as cut so no hinge is invented */
  mixedKindJoins: number;
  danglingAfter: number;
  oddVerticesAfter: number;
  /** dangling ends left open, with the gap to their nearest partner, so an unclosed graph is visible */
  leftOpen: Array<{ kind: 'cut' | 'crease'; gap: number }>;
}

export const DEFAULT_STITCH: StitchOptions = {
  weldTol: 0.24,
  angleTolDeg: 2,
  collinearMaxGap: 2.5,
  distanceMaxGap: 0,
};

/**
 * Join dangling ends. Returns the bridge segments to append to the graph plus the counts per rule. A bridge
 * is only a way of making the two ends one vertex for the walk; where the gap is under the splitter's own
 * weld tolerance the splitter would have merged them anyway, and where it is larger the bridge is a real
 * edge of the face boundary, which is why its kind matters: two crease ends are bridged as crease (the
 * panel folds there), anything else as cut (it does not).
 */
export function stitchContours(
  segs: StitchSeg[],
  opts: StitchOptions = DEFAULT_STITCH
): { bridges: StitchSeg[]; stats: StitchStats } {
  const before = weldEndpoints(segs, opts.weldTol);
  const eps = endpointsOf(segs);

  interface Cand {
    i: number;
    j: number;
    gap: number;
    mixed: boolean;
    rule: 1 | 2;
  }
  const cands: Cand[] = [];
  const danglingSet = new Set(before.dangling);

  for (let a = 0; a < before.dangling.length; a++) {
    for (let b = a + 1; b < before.dangling.length; b++) {
      const i = before.dangling[a];
      const j = before.dangling[b];
      const p = eps[i];
      const q = eps[j];
      if (p.seg === q.seg) continue;
      const gap = Math.hypot(q.x - p.x, q.y - p.y);
      if (gap <= opts.weldTol) continue; // already one vertex for the walk
      const cont = angleBetweenDeg(p.ux, p.uy, -q.ux, -q.uy);
      const ahead = angleBetweenDeg(p.ux, p.uy, q.x - p.x, q.y - p.y);
      const collinear = cont <= opts.angleTolDeg && ahead <= opts.angleTolDeg;
      if (collinear && gap <= opts.collinearMaxGap) {
        cands.push({ i, j, gap, mixed: p.kind !== q.kind, rule: 1 });
      } else if (opts.distanceMaxGap > 0 && gap <= opts.distanceMaxGap) {
        cands.push({ i, j, gap, mixed: p.kind !== q.kind, rule: 2 });
      }
    }
  }
  // rule 1 before rule 2, shortest gap first inside each rule
  cands.sort((x, y) => (x.rule - y.rule) || (x.gap - y.gap));

  const used = new Set<number>();
  const bridges: StitchSeg[] = [];
  const stats: StitchStats = {
    segs: segs.length,
    danglingBefore: before.dangling.length,
    oddVerticesBefore: before.oddDegreeCount,
    collinearJoins: 0,
    collinearGapMax: 0,
    collinearGapSum: 0,
    distanceJoins: 0,
    distanceGapMax: 0,
    distanceGapSum: 0,
    mixedKindJoins: 0,
    danglingAfter: 0,
    oddVerticesAfter: 0,
    leftOpen: [],
  };

  for (const c of cands) {
    if (used.has(c.i) || used.has(c.j)) continue;
    const p = eps[c.i];
    const q = eps[c.j];
    const kind: 'cut' | 'crease' = p.kind === 'crease' && q.kind === 'crease' ? 'crease' : 'cut';
    bridges.push({ x1: p.x, y1: p.y, x2: q.x, y2: q.y, kind });
    used.add(c.i);
    used.add(c.j);
    if (c.mixed) stats.mixedKindJoins++;
    if (c.rule === 1) {
      stats.collinearJoins++;
      stats.collinearGapSum += c.gap;
      if (c.gap > stats.collinearGapMax) stats.collinearGapMax = c.gap;
    } else {
      stats.distanceJoins++;
      stats.distanceGapSum += c.gap;
      if (c.gap > stats.distanceGapMax) stats.distanceGapMax = c.gap;
    }
  }

  const after = weldEndpoints([...segs, ...bridges], opts.weldTol);
  stats.danglingAfter = after.dangling.length;
  stats.oddVerticesAfter = after.oddDegreeCount;
  for (const i of after.dangling) {
    const p = eps[i];
    if (!danglingSet.has(i)) continue;
    let best = -1;
    for (const s of segs) {
      const dx = s.x2 - s.x1;
      const dy = s.y2 - s.y1;
      const l2 = dx * dx + dy * dy;
      if (l2 < 1e-12) continue;
      let t = ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / l2;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const d = Math.hypot(p.x - (s.x1 + t * dx), p.y - (s.y1 + t * dy));
      if (best < 0 || d < best) best = d;
    }
    stats.leftOpen.push({ kind: p.kind, gap: best });
  }
  return { bridges, stats };
}
