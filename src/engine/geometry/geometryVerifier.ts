import {
  ComputedDieLine,
  GeometrySegment,
  GeometryVerificationCheck,
  GeometryVerificationIssue,
  GeometryVerificationLocation,
  GeometryVerificationReport,
  Point,
} from '../../types/dieline';

import { checkPartContact, CONTACT_CLEARANCE } from './contactRules';
import { CUTCREASE, cutsLikeKnife, foldsLikeCrease } from '../segmentRules';
import { classifyDrawing } from '../classifiedSegments';
interface FlatEdge {
  id: number;
  pathIndex: number;
  type: 'cut' | 'crease';
  /** Source layer of the path this edge came from; undefined means the layer was not stated. */
  layer?: string;
  /** The named feature the source path declared, when it declared one. Metadata: it never moves a point. */
  feature?: string;
  /** The part the source path is cut from; undefined means the box's own blank. */
  part?: string;
  p1: Point;
  p2: Point;
  isArc: boolean;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  len: number;
}

// WHAT EACH NUMBER HERE MEANS, AND WHAT IT DOES NOT (main, 2026-12-22, after Mido's ruling 216318392 that no number
// enters the code without a source). The numbers below are ARITHMETIC TOLERANCES, not manufacturing rules: they say how
// close two coordinates have to be before the code treats them as the same point, the same line or the same direction.
// None of them decides that a drawing is wrong; they decide whether the measurement is stable. A manufacturing rule in
// this file carries its source in the comment above it, and only those may fail a drawing.
// THE SLIT ISLAND'S RING TOLERANCE, MEASURED (main, 2026-12-26). Was 0.45 in place. See isInteriorSlitIsland.
const SLIT_RING_TOL = 0.45; // mm - how far a slit island's vertex may sit from the piece ring and still be interior.
let SLIT_RING_MAX_DIST = 0; // mm - the largest such distance seen in the last run, for the probe. Diagnostic only.
// COVERAGE: how much of an island's bounding box its ring spans. The two ratios decide whether an island is read as
// a piece at all, and the threshold 0.8 is fixed while the geometry around it scales. Recorded so the number can be
// justified by a measurement.
let COVERAGE_MIN_X = 1;
let COVERAGE_MIN_Y = 1;
export const coverageRatios = (): { x: number; y: number } => ({ x: COVERAGE_MIN_X, y: COVERAGE_MIN_Y });
// Every crease-endpoint-to-nearest-free-end distance seen in the last run. Diagnostic only.
const HINGE_DISTANCES: number[] = [];
export const hingeDistances = (): number[] => HINGE_DISTANCES;
// Why each island's ring came back null: vertex count, ring length, error and the walk's own stop notes.
const RING_DIAG: any[] = [];
export const ringDiag = (): any[] => RING_DIAG;
export const slitRingMaxDistance = (): number => SLIT_RING_MAX_DIST;
const SNAP_TOL = 0.30; // mm - two vertices closer than this are ONE vertex. Tolerance, not a rule.
const INTERIOR_TOL = 0.28; // mm - a point closer than this to a segment counts as lying ON it. Tolerance.
// A READING TOLERANCE, NOT A MANUFACTURING RULE (main, 2026-12-22; no source exists for 3.2 mm). Used at exactly two
// places, both in the crease-association pass: geometryVerifier.ts:1149 `touchesAnyEdge(ep, cutEdges, CREASE_RELIEF_TOL)`
// and :1154 the same call against the other creases. It answers one question - is this crease END within 3.2 mm of the
// rule it is meant to meet - so that a creasing rule that stops a millimetre or two short is read as a relief rather
// than as a crease floating in the middle of a panel. It can only relax a reading; it never creates a failure, and no
// coordinate is ever moved by it.
const CREASE_RELIEF_TOL = 3.2; // mm - how far short of the rule it meets a crease end may stop and still be read as meeting it.
const END_MARGIN = 0.25; // mm - how far from a segment's endpoint a T-junction is still counted as interior. Tolerance.
export const OVERLAP_PERP_TOL = 0.20; // mm - largest perpendicular offset still read as the same line. Tolerance.
const OVERLAP_MIN_LEN = 0.50; // mm - shortest overlap along a line worth reporting at all. Tolerance.
const PARALLEL_SIN_TOL = 0.015; // ~0.86 deg - how parallel two rules must be to count as parallel. Tolerance.

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointToSegmentDist(p: Point, a: Point, b: Point): { dist: number; t: number; proj: Point } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    return { dist: Math.hypot(p.x - a.x, p.y - a.y), t: 0, proj: a };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const proj = { x: a.x + t * dx, y: a.y + t * dy };
  return { dist: Math.hypot(p.x - proj.x, p.y - proj.y), t, proj };
}

function signedAreaRing(ring: Point[]): number {
  let sum = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

function pointInPolygonOrNearEdge(p: Point, ring: Point[], edgeTol: number): boolean {
  const n = ring.length;
  if (n < 3) return false;
  // First check proximity to ring boundary
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    if (pointToSegmentDist(p, a, b).dist <= edgeTol) return true;
  }
  // Ray-casting inclusion test
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function flattenDieLineEdges(computed: ComputedDieLine): FlatEdge[] {
  const edges: FlatEdge[] = [];
  let seq = 0;

  const pushSeg = (
    seg: GeometrySegment,
    type: 'cut' | 'crease',
    pathIndex: number,
    layer?: string,
    feature?: string,
    part?: string
  ) => {
    if (seg.kind === 'line') {
      const len = dist(seg.p1, seg.p2);
      if (!Number.isFinite(len) || len < 0.05) return;
      edges.push({
        id: seq++,
        pathIndex,
        type,
        layer,
        feature,
        part,
        p1: seg.p1,
        p2: seg.p2,
        isArc: false,
        minX: Math.min(seg.p1.x, seg.p2.x),
        maxX: Math.max(seg.p1.x, seg.p2.x),
        minY: Math.min(seg.p1.y, seg.p2.y),
        maxY: Math.max(seg.p1.y, seg.p2.y),
        len,
      });
      return;
    }

    // Subdivide arc into chord segments for exact loop, association, and overlap verification
    if (!Number.isFinite(seg.cx) || !Number.isFinite(seg.cy) || !Number.isFinite(seg.r) || seg.r <= 0) {
      return;
    }
    // THE ARC IS SAMPLED FROM ITS OWN ENDPOINTS, NOT FROM ITS STORED ANGLES (main, 2026-12-22). The two must agree,
    // and on the tuck flap's corner they did not: the arcs at r 77.00 carry startAngleDeg 180.000 / endAngleDeg
    // 106.046 while their endpoints sit at 180.000 / 111.063 about the same centre - 5.017 degrees apart, 6.74 mm of
    // arc. Sampling from the stored angles put chords where the arc does not run, two of them crossed, and the
    // verifier reported "Crossing/intersecting cut knives at (50.0, 291.9)" on a drawing whose two arcs end 2.00 mm
    // apart on the same flat. An endpoint is geometry; the angle pair is a description of it, and when they disagree
    // the geometry wins. The span is taken from the endpoints with the stored direction kept.
    const a1Deg = (Math.atan2(seg.p1.y - seg.cy, seg.p1.x - seg.cx) * 180) / Math.PI;
    const a2Deg = (Math.atan2(seg.p2.y - seg.cy, seg.p2.x - seg.cx) * 180) / Math.PI;
    const endsAgree =
      Math.abs(((a1Deg - seg.startAngleDeg + 540) % 360) - 180) < 1e-6 &&
      Math.abs(((a2Deg - seg.endAngleDeg + 540) % 360) - 180) < 1e-6;
    const startDeg = endsAgree ? seg.startAngleDeg : a1Deg;
    const endDeg = endsAgree ? seg.endAngleDeg : a2Deg;
    let delta = seg.ccw
      ? endDeg - startDeg
      : startDeg - endDeg;
    while (delta <= 0) delta += 360;
    if (delta > 360) delta %= 360;
    const maxSagitta = 0.06;
    const deltaRad = (delta * Math.PI) / 180;
    const sagittaStepRad =
      seg.r > maxSagitta ? 2 * Math.acos(Math.max(-1, Math.min(1, 1 - maxSagitta / seg.r))) : deltaRad;
    const sagittaSteps = sagittaStepRad > 1e-4 ? Math.ceil(deltaRad / sagittaStepRad) : 4;
    const steps = Math.max(4, Math.min(96, Math.max(Math.ceil(delta / 15), sagittaSteps)));
    let prev = seg.p1;
    for (let i = 1; i <= steps; i++) {
      const frac = i / steps;
      const curr: Point =
        i === steps
          ? seg.p2
          : {
              x:
                seg.cx +
                seg.r *
                  Math.cos(
                    ((seg.ccw
                      ? startDeg + delta * frac
                      : startDeg - delta * frac) *
                      Math.PI) /
                      180
                  ),
              y:
                seg.cy +
                seg.r *
                  Math.sin(
                    ((seg.ccw
                      ? startDeg + delta * frac
                      : startDeg - delta * frac) *
                      Math.PI) /
                      180
                  ),
            };
      const len = dist(prev, curr);
      if (Number.isFinite(len) && len >= 0.05) {
        edges.push({
          id: seq++,
          pathIndex,
          type,
          layer,
          feature,
          part,
          p1: prev,
          p2: curr,
          isArc: true,
          minX: Math.min(prev.x, curr.x),
          maxX: Math.max(prev.x, curr.x),
          minY: Math.min(prev.y, curr.y),
          maxY: Math.max(prev.y, curr.y),
          len,
        });
      }
      prev = curr;
    }
  };

  for (let pIdx = 0; pIdx < computed.paths.length; pIdx++) {
    const poly = computed.paths[pIdx];
    // a cut-crease is a knife and a fold at once. The verifier takes the knife view: that is the edge
    // that cuts the board, and it is what lets a crossing against a duplicated fold be reported at all.
    // Before this, a cut-crease was invisible here: neither a cut nor a crease by the strict test.
    if (!cutsLikeKnife(poly.type) && !foldsLikeCrease(poly.type)) continue;
    const edgeType: 'cut' | 'crease' = poly.type === CUTCREASE ? 'cut' : (poly.type as 'cut' | 'crease');
    for (const seg of poly.segments) {
      pushSeg(seg, edgeType, pIdx, poly.layer, (poly as { feature?: string }).feature, (poly as { part?: string }).part);
    }
  }
  return edges;
}

interface CutIsland {
  edges: FlatEdge[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Splits cut edges into horizontally disjoint piece islands (e.g., 2-Piece Base+Lid or Sleeve+Tray).
 */
function splitCutIslands(cutEdges: FlatEdge[], gapThresh = 3.0): CutIsland[] {
  if (cutEdges.length === 0) return [];
  // Connectivity-based islands (union-find): two cut edges belong to the same piece when an
  // endpoint of one lands within gapThresh of the other edge (endpoint or interior T-junction).
  // The old X-projection split merged pieces stacked vertically at the same X range (e.g. the
  // paper-bag two stacked half blanks), which broke the per-piece closed-loop coverage check.
  const n = cutEdges.length;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  const edgesTouch = (a: FlatEdge, b: FlatEdge): boolean => {
    if (
      a.minX > b.maxX + gapThresh ||
      b.minX > a.maxX + gapThresh ||
      a.minY > b.maxY + gapThresh ||
      b.minY > a.maxY + gapThresh
    ) {
      return false;
    }
    if (pointToSegmentDist(a.p1, b.p1, b.p2).dist <= gapThresh) return true;
    if (pointToSegmentDist(a.p2, b.p1, b.p2).dist <= gapThresh) return true;
    if (pointToSegmentDist(b.p1, a.p1, a.p2).dist <= gapThresh) return true;
    if (pointToSegmentDist(b.p2, a.p1, a.p2).dist <= gapThresh) return true;
    return false;
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (find(i) !== find(j) && edgesTouch(cutEdges[i], cutEdges[j])) union(i, j);
    }
  }
  const byRoot = new Map<number, CutIsland>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const e = cutEdges[i];
    let isl = byRoot.get(r);
    if (!isl) {
      isl = { edges: [], minX: e.minX, maxX: e.maxX, minY: e.minY, maxY: e.maxY };
      byRoot.set(r, isl);
    }
    isl.edges.push(e);
    if (e.minX < isl.minX) isl.minX = e.minX;
    if (e.maxX > isl.maxX) isl.maxX = e.maxX;
    if (e.minY < isl.minY) isl.minY = e.minY;
    if (e.maxY > isl.maxY) isl.maxY = e.maxY;
  }
  return [...byRoot.values()].sort((a, b) => a.minX - b.minX || a.minY - b.minY);
}

/**
 * Where a loop actually breaks, and by how much.
 *
 * A finding that says "does not form a closed loop" without saying how far apart the ends are is a finding he cannot act
 * on, and it cannot be told apart from a relief slit or a bleed edge (main, 2026-12-14). Every open-outer-loop finding
 * now carries the nearest break in millimetres and the point it happens at, the same way the tight-gap finding does.
 */
function freeEndGap(
  verts: PlanarVertex[],
  only?: PlanarVertex[]
): { mm: number; x: number; y: number; ends: number } | null {
  const free = only ?? verts.filter((v) => v.adj.length === 1);
  if (free.length < 2) return null;
  let best = Infinity;
  let at = { x: 0, y: 0 };
  for (let i = 0; i < free.length; i++) {
    for (let j = i + 1; j < free.length; j++) {
      const d = Math.hypot(free[i].x - free[j].x, free[i].y - free[j].y);
      if (d < best) {
        best = d;
        at = { x: (free[i].x + free[j].x) / 2, y: (free[i].y + free[j].y) / 2 };
      }
    }
  }
  return { mm: best, x: at.x, y: at.y, ends: free.length };
}

interface PlanarVertex {
  x: number;
  y: number;
  adj: number[];
}

function buildPlanarCutGraph(edges: FlatEdge[]): PlanarVertex[] {
  const verts: PlanarVertex[] = [];
  const snapTol2 = SNAP_TOL * SNAP_TOL;

  const findOrAdd = (p: Point): number => {
    for (let i = 0; i < verts.length; i++) {
      const dx = verts[i].x - p.x;
      const dy = verts[i].y - p.y;
      if (dx * dx + dy * dy <= snapTol2) return i;
    }
    verts.push({ x: p.x, y: p.y, adj: [] });
    return verts.length - 1;
  };

  const addUndirected = (u: number, v: number) => {
    if (u === v) return;
    if (!verts[u].adj.includes(v)) verts[u].adj.push(v);
    if (!verts[v].adj.includes(u)) verts[v].adj.push(u);
  };

  const rawPairs: Array<[number, number]> = [];
  for (const e of edges) {
    const u = findOrAdd(e.p1);
    const v = findOrAdd(e.p2);
    if (u !== v) rawPairs.push([u, v]);
  }

  // Split edges at any vertex landing on their interior (T-junctions)
  const splitTol = SNAP_TOL;
  for (const [aIdx, bIdx] of rawPairs) {
    const a = verts[aIdx];
    const b = verts[bIdx];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abLen2 = abx * abx + aby * aby;
    if (abLen2 < 1e-6) continue;
    const minX = Math.min(a.x, b.x) - splitTol;
    const maxX = Math.max(a.x, b.x) + splitTol;
    const minY = Math.min(a.y, b.y) - splitTol;
    const maxY = Math.max(a.y, b.y) + splitTol;

    const mids: Array<{ idx: number; t: number }> = [];
    for (let j = 0; j < verts.length; j++) {
      if (j === aIdx || j === bIdx) continue;
      const vp = verts[j];
      if (vp.x < minX || vp.x > maxX || vp.y < minY || vp.y > maxY) continue;
      const t = ((vp.x - a.x) * abx + (vp.y - a.y) * aby) / abLen2;
      // A PARAMETER IS NOT A DISTANCE (main, 2026-12-26). This guard was `t <= 0.01 || t >= 0.99`, a fraction of the
      // edge, so the same 2 mm T-junction was split on a 37.5 mm edge (t = 0.053) and skipped on a 299.5 mm edge
      // (t = 0.007). The graph then kept a long rule running through a vertex instead of splitting at it, the outline
      // walk dead-ended, and raised-back-tray read open at 600x400x300 and closed at 300x200x40 on one topology.
      // The guard now measures the distance to the edge's own ends against the same SNAP_TOL used everywhere here.
      if (Math.hypot(vp.x - a.x, vp.y - a.y) <= splitTol || Math.hypot(vp.x - b.x, vp.y - b.y) <= splitTol) continue;
      const px = a.x + t * abx;
      const py = a.y + t * aby;
      if ((vp.x - px) * (vp.x - px) + (vp.y - py) * (vp.y - py) <= splitTol * splitTol) {
        mids.push({ idx: j, t });
      }
    }

    if (mids.length === 0) {
      addUndirected(aIdx, bIdx);
    } else {
      mids.sort((m1, m2) => m1.t - m2.t);
      let cur = aIdx;
      for (const m of mids) {
        addUndirected(cur, m.idx);
        cur = m.idx;
      }
      addUndirected(cur, bIdx);
    }
  }

  return verts;
}

/**
 * Traverses the outer perimeter cycle of a planar cut graph using the rightmost-turn rule
 * and computes exact vector segment-sum closure error ||sum(delta_v)||.
 */
/**
 * One walk around the cut graph from one start, keeping to one hand at every vertex.
 *
 * A wall-following walk keeps to the face on one side of the edge it is on, so on a graph that carries a small closed spur
 * joined to the outer contour it can enter the spur and come back: the ring it returns is the spur. That is why the caller
 * below does not trust a single walk.
 */
function walkFrom(
  verts: PlanarVertex[],
  startIdx: number,
  preferLargestTurn: boolean
): { ring: Point[] | null; closureErrorMM: number; stopNote: string } {
  let cur = startIdx;
  let prevDir = Math.PI * 0.5; // entering from above so right-most outward edge is picked first
  const ring: Point[] = [];
  const visitedDir = new Set<string>();
  const maxSteps = Math.max(64, verts.length * 4);
  let sumDx = 0;
  let sumDy = 0;

  for (let step = 0; step < maxSteps; step++) {
    ring.push({ x: verts[cur].x, y: verts[cur].y });
    const adj = verts[cur].adj;
    if (adj.length === 0) return { ring: null, closureErrorMM: Infinity, stopNote: 'a vertex with no edge' };

    const backAngle = prevDir + Math.PI;
    let bestNb = -1;
    let bestTurn = preferLargestTurn ? -Infinity : Infinity;

    for (const nb of adj) {
      const ang = Math.atan2(verts[nb].y - verts[cur].y, verts[nb].x - verts[cur].x);
      let turn = ang - backAngle;
      while (turn <= 1e-6) turn += Math.PI * 2;
      while (turn > Math.PI * 2 + 1e-6) turn -= Math.PI * 2;
      if (preferLargestTurn ? turn > bestTurn : turn < bestTurn) {
        bestTurn = turn;
        bestNb = nb;
      }
    }

    if (bestNb < 0) return { ring: null, closureErrorMM: Infinity, stopNote: 'no next edge' };
    const dirKey = `${cur}_${bestNb}`;
    if (visitedDir.has(dirKey)) break;
    visitedDir.add(dirKey);

    sumDx += verts[bestNb].x - verts[cur].x;
    sumDy += verts[bestNb].y - verts[cur].y;
    prevDir = Math.atan2(verts[bestNb].y - verts[cur].y, verts[bestNb].x - verts[cur].x);
    cur = bestNb;
    if (cur === startIdx) break;
  }

  if (cur !== startIdx || ring.length < 3) {
    return { ring: null, closureErrorMM: Infinity, stopNote: `stopped at vertex ${cur} after ${ring.length}` };
  }
  return { ring, closureErrorMM: Math.hypot(sumDx, sumDy), stopNote: 'closed' };
}

/**
 * THE OUTER CONTOUR OF A CUT ISLAND, CHOSEN BY AREA, NOT BY THE FIRST WALK THAT HAPPENS TO CLOSE (2026-12-24).
 *
 * Measured on raised-back-tray at A 280 B 70 H 40, FH 41.5: the walk from the island's leftmost vertex enters a small closed
 * spur and returns 14 vertices with an area of 1.50 mm2, while the island's own outer contour is 58 vertices and 95812.47 mm2;
 * at FH 40.5 and 43.5 the same walk finds the outer contour. Two narrower repairs were measured and rejected: walking the other
 * hand from that start dead-ends after two vertices, and restarting from each of twelve starts with one hand still ends in the
 * spur. So every start is walked with both hands and the largest ring that closes to within 0.35 mm and encloses at least
 * 5 mm2 is the contour. The 5 mm2 floor is not relaxed - a small-area exception would hide a real 1.5 mm2 island - and an island
 * where no walk closes is still reported open. The first start is walked first and its result is taken when it is already a
 * ring, so the ordinary drawing does not pay for the enumeration.
 */
function traceOuterClosedLoop(
  verts: PlanarVertex[],
  diag?: { reason?: string; ringLen?: number; area?: number; stoppedAt?: { x: number; y: number }; start?: { x: number; y: number } }
): {
  ring: Point[] | null;
  closureErrorMM: number;
} {
  if (verts.length < 3) {
    if (diag) diag.reason = `only ${verts.length} vertices`;
    return { ring: null, closureErrorMM: Infinity };
  }
  const starts = verts
    .map((v, i) => ({ v, i }))
    .filter(({ v }) => v.adj.length >= 2)
    .sort((a, b) => (Math.abs(a.v.x - b.v.x) > 1e-4 ? a.v.x - b.v.x : a.v.y - b.v.y))
    .map(({ i }) => i);
  if (!starts.length) {
    if (diag) diag.reason = 'no vertex has two edges';
    return { ring: null, closureErrorMM: Infinity };
  }

  // A FIXED AREA FLOOR IS NOT A THRESHOLD (main, 2026-12-24). The 5 mm2 floor let a 6.0 mm2 sliver pass as the outer contour
  // of a 96,682 mm2 blank and the check declared a broken drawing whole. The floor is now a fraction of the island's own
  // bounding box, and the fraction is measured rather than chosen: across the 90 drawings the catalogue makes at three sizes,
  // ringArea / bboxArea runs from 0.0974 (grid-insert at 60x40x20) to 1.0000, median 0.7024 (tools/_arearatio.ts). Half the
  // smallest real ratio is 0.05, so no drawing the catalogue draws can be refused by this floor and a 6 mm2 sliver in a
  // 54,000 mm2 island (0.0001) cannot pass it.
  const MIN_RING_FRACTION_OF_BBOX = 0.05;
  const minX = Math.min(...verts.map((v) => v.x));
  const maxX = Math.max(...verts.map((v) => v.x));
  const minY = Math.min(...verts.map((v) => v.y));
  const maxY = Math.max(...verts.map((v) => v.y));
  const bboxArea = Math.max(1e-6, (maxX - minX) * (maxY - minY));
  const areaFloor = MIN_RING_FRACTION_OF_BBOX * bboxArea;

  let bestRing: Point[] | null = null;
  let bestArea = -1;
  let bestError = Infinity;
  let bestFrom = '';
  const consider = (r: { ring: Point[] | null; closureErrorMM: number }, label: string) => {
    if (!r.ring) return;
    const area = Math.abs(signedAreaRing(r.ring));
    if (!Number.isFinite(area) || area < areaFloor) return;
    if (!(r.closureErrorMM <= 0.35)) return;
    if (area > bestArea) {
      bestArea = area;
      bestRing = r.ring;
      bestError = r.closureErrorMM;
      bestFrom = label;
    }
  };

  const stops: string[] = [];
  consider(walkFrom(verts, starts[0], false), `start ${starts[0]} clockwise`);
  if (!bestRing) {
    for (const s of starts.slice(0, 64)) {
      for (const hand of [false, true]) {
        const r = walkFrom(verts, s, hand);
        if (!r.ring && stops.length < 40 && !hand) {
          const v = verts[s];
          stops.push(`start ${s} (${v.x.toFixed(2)},${v.y.toFixed(2)}) ${hand ? 'anticlockwise' : 'clockwise'}: ${r.stopNote}`);
        }
        consider(r, `start ${s} ${hand ? 'anticlockwise' : 'clockwise'}`);
      }
    }
  }
  if (diag) (diag as any).stops = stops;
  // THE BACKTRACKING WALK RUNS ONLY WHEN THE GREEDY ONE FOUND NOTHING (2026-12-24). The ordinary drawing pays nothing for
  // it, and a spur costs a step back instead of the whole contour.
  if (!bestRing) {
    let nodesUsed = 0;
    for (const s of starts.slice(0, 8)) {
      const r = walkWithBacktrack(verts, s);
      nodesUsed += r.nodes;
      if (r.ring) { consider({ ring: r.ring, closureErrorMM: r.closureErrorMM }, `start ${s} backtracking`); }
    }
    if (diag) (diag as any).backtrackNodes = nodesUsed;
  }
  if (!bestRing) {
    if (diag) {
      diag.reason = `no walk closed a ring of at least ${areaFloor.toFixed(2)} mm2 (0.05 of the island's ${bboxArea.toFixed(1)} mm2 bounding box)`;
      diag.start = verts[starts[0]] ? { x: verts[starts[0]].x, y: verts[starts[0]].y } : undefined;
    }
    return { ring: null, closureErrorMM: Infinity };
  }
  if (diag) {
    diag.reason = `closed from ${bestFrom}`;
    diag.ringLen = bestRing.length;
    diag.area = bestArea;
  }
  return { ring: bestRing, closureErrorMM: bestError };
}

/**
 * A WALK THAT BACKTRACKS OUT OF A DEAD END (main, 2026-12-24).
 *
 * A wall-following walk that enters a spur has to come back out, and the greedy rule cannot: it returns along the edge it
 * came in on and stops. The standard answer is not a smarter turn rule but backtracking - mark the edge as not part of the
 * contour, step back, take the next-best turn - which finds the outer ring whenever one exists and does not require the spur
 * to be removed from the drawing. That matters here: at gusset 40.5 the same spur is present and the drawing closes.
 *
 * Turns are tried most-clockwise-first, so the first ring found is the one the greedy rule would have found; the search then
 * keeps going, within a node budget, and the largest ring wins. A dead end costs one step back instead of the whole walk.
 */
function walkWithBacktrack(
  verts: PlanarVertex[],
  startIdx: number,
  budget = 60000
): { ring: Point[] | null; closureErrorMM: number; stopNote: string; nodes: number } {
  const used = new Set<string>();
  const path: number[] = [startIdx];
  const maxDepth = Math.max(64, verts.length * 3);
  let best: { ring: Point[] | null; area: number; err: number } = { ring: null, area: -1, err: Infinity };
  let nodes = 0;
  const dfs = (cur: number, prevDir: number): void => {
    if (nodes++ > budget) return;
    if (cur === startIdx && path.length > 3) {
      const ring = path.map((i) => ({ x: verts[i].x, y: verts[i].y }));
      const area = Math.abs(signedAreaRing(ring));
      let sumDx = 0;
      let sumDy = 0;
      for (let i = 0; i + 1 < path.length; i++) {
        sumDx += verts[path[i + 1]].x - verts[path[i]].x;
        sumDy += verts[path[i + 1]].y - verts[path[i]].y;
      }
      if (area > best.area) best = { ring, area, err: Math.hypot(sumDx, sumDy) };
      return;
    }
    if (path.length > maxDepth) return;
    const cands = verts[cur].adj
      .map((nb) => {
        const ang = Math.atan2(verts[nb].y - verts[cur].y, verts[nb].x - verts[cur].x);
        let turn = ang - (prevDir + Math.PI);
        while (turn <= 1e-6) turn += Math.PI * 2;
        while (turn > Math.PI * 2 + 1e-6) turn -= Math.PI * 2;
        return { nb, turn, ang };
      })
      .sort((a, b) => a.turn - b.turn);
    for (const c of cands) {
      const key = `${cur}_${c.nb}`;
      if (used.has(key)) continue;
      used.add(key);
      path.push(c.nb);
      dfs(c.nb, c.ang);
      path.pop();
      used.delete(key);
      if (nodes > budget) return;
    }
  };
  dfs(startIdx, Math.PI * 0.5);
  return { ring: best.ring, closureErrorMM: best.err, stopNote: best.ring ? 'closed (backtracking walk)' : 'no ring', nodes };
}

function testSegmentPairRelation(
  a: FlatEdge,
  b: FlatEdge
):
  | { kind: 'none' }
  | { kind: 'overlap'; mid: Point; overlapLen: number }
  | { kind: 'crossing'; pt: Point } {
  if (
    a.maxX < b.minX - INTERIOR_TOL ||
    a.minX > b.maxX + INTERIOR_TOL ||
    a.maxY < b.minY - INTERIOR_TOL ||
    a.minY > b.maxY + INTERIOR_TOL
  ) {
    return { kind: 'none' };
  }

  const dax = a.p2.x - a.p1.x;
  const day = a.p2.y - a.p1.y;
  const dbx = b.p2.x - b.p1.x;
  const dby = b.p2.y - b.p1.y;
  const lenA = a.len;
  const lenB = b.len;
  if (lenA < 1e-4 || lenB < 1e-4) return { kind: 'none' };

  const denom = dax * dby - day * dbx;
  const sinAngle = Math.abs(denom) / (lenA * lenB);

  // TWO RULES ARE THE SAME LINE WHEN BOTH ENDS OF EACH SIT ON THE OTHER (main, 2026-12-26, from Miro's EngView
  // reference: perpendicular distance <= 0.05 mm measured from both sides). An angle threshold says how parallel two
  // directions are; this says whether the lines actually coincide, which is the question an overlap asks. The angle
  // check was 0.015 in sine - about 0.86 degrees - so two rules 10 mm apart with a 0.5 degree drift read as
  // parallel and their distance then decided the outcome. The distance exclusion downstream is unchanged.
  const uxA = dax / lenA;
  const uyA = day / lenA;
  const uxB = dbx / lenB;
  const uyB = dby / lenB;
  const perpB1 = Math.abs((b.p1.x - a.p1.x) * -uyA + (b.p1.y - a.p1.y) * uxA);
  const perpB2 = Math.abs((b.p2.x - a.p1.x) * -uyA + (b.p2.y - a.p1.y) * uxA);
  const perpA1 = Math.abs((a.p1.x - b.p1.x) * -uyB + (a.p1.y - b.p1.y) * uxB);
  const perpA2 = Math.abs((a.p2.x - b.p1.x) * -uyB + (a.p2.y - b.p1.y) * uxB);
  const COLLINEAR_PERP_TOL = 0.05; // mm - from both sides, as their reference measures it.
  if (Math.max(perpB1, perpB2, perpA1, perpA2) <= COLLINEAR_PERP_TOL) {
    const ux = uxA;
    const uy = uyA;
    const perp = perpB1;
    if (perp > OVERLAP_PERP_TOL) return { kind: 'none' };

    const tB1 = (b.p1.x - a.p1.x) * ux + (b.p1.y - a.p1.y) * uy;
    const tB2 = (b.p2.x - a.p1.x) * ux + (b.p2.y - a.p1.y) * uy;
    const lo = Math.max(0, Math.min(tB1, tB2));
    const hi = Math.min(lenA, Math.max(tB1, tB2));
    const overlapLen = hi - lo;
    if (overlapLen > OVERLAP_MIN_LEN) {
      const midT = (lo + hi) * 0.5;
      return {
        kind: 'overlap',
        mid: { x: a.p1.x + ux * midT, y: a.p1.y + uy * midT },
        overlapLen,
      };
    }
    return { kind: 'none' };
  }

  const qpx = b.p1.x - a.p1.x;
  const qpy = b.p1.y - a.p1.y;
  const ta = (qpx * dby - qpy * dbx) / denom;
  const tb = (qpx * day - qpy * dax) / denom;
  const epsA = END_MARGIN / lenA;
  const epsB = END_MARGIN / lenB;
  if (ta > epsA && ta < 1 - epsA && tb > epsB && tb < 1 - epsB) {
    return {
      kind: 'crossing',
      pt: { x: a.p1.x + ta * dax, y: a.p1.y + ta * day },
    };
  }
  return { kind: 'none' };
}

/**
 * Post-Computation Die-Line Geometry Verification Suite.
 *
 * Runs automatically after computeDieLine() to verify die-cutting integrity:
 * 1. Closed Outer Loop Continuity: verifies outer cut segments form closed loop(s)
 *    with vector segment-sum closure ||sum(delta_v)|| <= 0.25 mm and zero open outer boundary gaps.
 * 2. Crease-to-Cut Association: verifies crease networks are anchored to cut boundaries
 *    and checks for floating/unassociated crease ends or crease-through-cut overhangs.
 * 3. No Overlapping Paths: detects collinear cut-on-cut, cut-on-crease, and duplicate
 *    crease-on-crease rule conflicts that compromise die-board integrity.
 * 4. Dieboard Knife Angles & Bridges: measures every cut point's angle and reports it, and flags parallel knife
 *    bridges narrower than 1.8 mm. NO ANGLE LIMIT IS APPLIED (2026-12-24, item 27): no published figure we hold sets
 *    a minimum cut-corner angle, so the angle is a measurement and never a pass or fail. The 1.8 mm bridge figure is
 *    still ours and is still applied; the Marbach / Esko / Heidelberg register of 2026-12-20 carries 34 rules and no
 *    angle or bridge figure, and says so in its own summary.
 */
/**
 * MEASUREMENT ONLY (2026-12-24). Nothing on a drawing path calls this. It repeats the closed-loop scan and reports what
 * it saw, per island: the bounds, whether a ring was traced, the closure error, and every free end with the edges that
 * own it (path index, named feature, both endpoints). It exists to answer one question - which two edges fail to join,
 * and which polygon each belongs to - by reading the scan instead of inferring it from the shape of the drawing.
 */
export interface CutIslandDiagnostic {
  island: number;
  edges: number;
  minX: number; maxX: number; minY: number; maxY: number;
  ringFound: boolean;
  closureErrorMM: number;
  junctions: number;
  trace: { reason?: string; ringLen?: number; area?: number; stoppedAt?: { x: number; y: number }; start?: { x: number; y: number } };
  junctionPoints: Array<{ x: number; y: number; degree: number; edges: number[] }>;
  freeEnds: Array<{
    x: number; y: number;
    edges: Array<{ id: number; pathIndex: number; feature?: string; part?: string; p1: { x: number; y: number }; p2: { x: number; y: number } }>;
  }>;
}

export function scanCutIslands(computed: ComputedDieLine): CutIslandDiagnostic[] {
  const classified = classifyDrawing(computed.paths);
  const allEdges = flattenDieLineEdges({ ...computed, paths: classified.paths });
  const cutEdges = allEdges.filter((e) => e.type === 'cut');
  const islands = splitCutIslands(cutEdges, 3.0);
  const near = (p: { x: number; y: number }, v: { x: number; y: number }) => Math.hypot(p.x - v.x, p.y - v.y) <= SNAP_TOL;
  return islands.map((isl, i) => {
    const verts = buildPlanarCutGraph(isl.edges);
    const trace: { reason?: string; ringLen?: number; area?: number; stoppedAt?: { x: number; y: number }; start?: { x: number; y: number } } = {};
    const { ring, closureErrorMM } = traceOuterClosedLoop(verts, trace);
    const freeEnds = verts
      .filter((v) => v.adj.length === 1)
      .map((v) => ({
        x: v.x,
        y: v.y,
        edges: isl.edges
          .filter((e) => near(e.p1, v) || near(e.p2, v))
          .map((e) => ({
            id: e.id, pathIndex: e.pathIndex, feature: e.feature, part: e.part,
            p1: { x: e.p1.x, y: e.p1.y }, p2: { x: e.p2.x, y: e.p2.y },
          })),
      }));
    return {
      island: i, edges: isl.edges.length,
      minX: isl.minX, maxX: isl.maxX, minY: isl.minY, maxY: isl.maxY,
      ringFound: ring !== null, closureErrorMM,
      trace,
      junctions: verts.filter((v) => v.adj.length > 2).length,
      junctionPoints: verts
        .filter((v) => v.adj.length > 2)
        .map((v) => ({
          x: v.x, y: v.y, degree: v.adj.length,
          edges: isl.edges.filter((e) => near(e.p1, v) || near(e.p2, v)).map((e) => e.id),
        })),
      freeEnds,
    };
  });
}

export function verifyDieLineGeometry(
  computed: ComputedDieLine,
  opts?: {
    noCrease?: boolean;
    /**
     * Named crossings that are in the source drawing rather than defects of ours: a crease that runs a hair past the
     * cut it meets. Each entry is one exact place with the file it comes from. A crossing matches only if it lands
     * within 1.000 mm of a listed point, so this licenses those points and nothing else - the same shape of rule as
     * the reference calibration, which keys a finding class to the drawing that produces it.
     */
    expectedCreaseEndsOnCut?: Array<{ x: number; y: number; source: string }>;
    /** Crease ends his drawing leaves open on purpose, each with the file it comes from. Same rule as above: named
     *  points only, and every other open end stays a finding. */
    expectedOpenCreaseEnds?: Array<{ x: number; y: number; source: string }>;
  }
): GeometryVerificationReport {
  // STEP 2 OF THE ONE PATH (main, 2026-12-14): the checker reads the same classified set the renderer and the exporter
  // read. His two plotting rules - a knife along a rija is a rija, the same rule drawn twice is one rule - are applied
  // once, in classifyDrawing, and not again here. What this buys is that one net gives one number from every consumer:
  // before this, the checker, the canvas and the PDF each decided what a line was, and on the burger net they reported
  // 21, 6 and 0 findings for the same drawing.
  const classified = classifyDrawing(computed.paths);
  const allEdges = flattenDieLineEdges({ ...computed, paths: classified.paths });
  const cutEdges = allEdges.filter((e) => e.type === 'cut');
  const creaseEdges = allEdges.filter((e) => e.type === 'crease');

  // Every check records how many comparisons it actually ran. A check that ran none has not been shown to
  // pass - it has been shown to be blind - so it fails loudly instead of reporting clean. On 2026-12-10 a
  // hand-written check of mine read p.x off an object that only carried x1; every comparison came out
  // NaN-false and it reported "none found" without having compared anything at all.
  const evaluated: Record<GeometryVerificationIssue['checkId'], number> = {
    'closed-loop': 0,
    'outline-connectivity': 0,
    'crease-association': 0,
    'no-overlaps': 0,
    'dieboard-safety': 0,
    'part-contact': 0,
  };
  const allIssues: GeometryVerificationIssue[] = [];
  // EVERY ROW SAYS WHAT IT RESTS ON (main, 2026-12-26). A row that is information rests on a reading; every other
  // row rests on a rule with a written source. Taken from the row's own severity so there is no second list to keep
  // in step, and nothing here changes a verdict - the badge already counts only proven defects.
  const stampBasis = () => { for (const iss of allIssues) iss.basis = iss.severity === 'info' ? 'reading' : 'sourced'; };
  const hasIssueNear = (
    kind: GeometryVerificationIssue['kind'],
    x: number,
    y: number,
    radius = 1.0
  ) =>
    allIssues.some(
      (iss) =>
        iss.kind === kind &&
        Math.abs(iss.x - x) <= radius &&
        Math.abs(iss.y - y) <= radius &&
        Math.hypot(iss.x - x, iss.y - y) <= radius
    );

  // Helper: does point p touch any edge in list (either endpoint or interior)?
  const touchesAnyEdge = (p: Point, list: FlatEdge[], tol: number, skipId = -1): boolean => {
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.id === skipId) continue;
      if (
        p.x < e.minX - tol ||
        p.x > e.maxX + tol ||
        p.y < e.minY - tol ||
        p.y > e.maxY + tol
      ) {
        continue;
      }
      if (pointToSegmentDist(p, e.p1, e.p2).dist <= tol) return true;
    }
    return false;
  };

  // =========================================================================
  // CHECK 1: CLOSED OUTER LOOP & SEGMENT-SUM CLOSURE
  // =========================================================================
  const islands = splitCutIslands(cutEdges, 3.0);
  evaluated['closed-loop'] = islands.length;
  const loopIssues: GeometryVerificationLocation[] = [];
  let closedLoopCount = 0;
  let maxClosureErrorMM = 0;
  let openOuterEndpoints = 0;
  let intentionalSlitEndpoints = 0;

  interface IslandScan {
    isl: (typeof islands)[number];
    verts: PlanarVertex[];
    ring: Point[] | null;
    closureErrorMM: number;
    coverageOK: boolean;
  }
  const scans: IslandScan[] = islands.map((isl) => {
    const verts = buildPlanarCutGraph(isl.edges);
    const diag: any = {};
    const { ring, closureErrorMM } = traceOuterClosedLoop(verts, diag);
    const freeEnds = verts.filter((v) => v.adj.length === 1).map((v) => ({ x: v.x, y: v.y }));
    const adjDump = verts.map((v) => ({ x: v.x, y: v.y, n: v.adj.length, nb: v.adj.map((i) => [verts[i].x, verts[i].y]) }));
    RING_DIAG.push({ verts: verts.length, ring: ring ? ring.length : 0, err: closureErrorMM, diag, freeEnds, adjDump });
    let coverageOK = false;
    if (ring && closureErrorMM <= 0.35) {
      let rMinX = Infinity;
      let rMaxX = -Infinity;
      let rMinY = Infinity;
      let rMaxY = -Infinity;
      for (const p of ring) {
        if (p.x < rMinX) rMinX = p.x;
        if (p.x > rMaxX) rMaxX = p.x;
        if (p.y < rMinY) rMinY = p.y;
        if (p.y > rMaxY) rMaxY = p.y;
      }
      const islW = Math.max(1, isl.maxX - isl.minX);
      const islH = Math.max(1, isl.maxY - isl.minY);
      const covX = (rMaxX - rMinX) / islW;
      const covY = (rMaxY - rMinY) / islH;
      if (covX < COVERAGE_MIN_X) COVERAGE_MIN_X = covX;
      if (covY < COVERAGE_MIN_Y) COVERAGE_MIN_Y = covY;
      coverageOK = covX >= 0.8 && covY >= 0.8;
    }
    return { isl, verts, ring, closureErrorMM, coverageOK };
  });

  const pieceScans = scans.filter((s) => s.ring !== null && s.closureErrorMM <= 0.35 && s.coverageOK);

  // DECLARED CUT ENDS (Mido, 2026-12-24, through main; Addendum 74). A handler that declares a feature on a path is
  // saying "this cut is part of the design" - crash-lock's diagonal is a run of 0.83 mm slots declared exactly that way.
  // Those cuts are single segments with two free ends by construction, so a rule that demands a closed ring calls a
  // correct die-line broken. The tolerance is the same 0.35 mm the crease rule already uses; nothing new was invented.
  const declaredCutEnds: Point[] = [];
  for (const pp of computed.paths as any[]) {
    if (!pp.feature) continue;
    for (const s of (pp.segments ?? []) as any[]) {
      if (s.p1) declaredCutEnds.push(s.p1);
      if (s.p2) declaredCutEnds.push(s.p2);
    }
  }
  const nearDeclaredCut = (q: Point): boolean =>
    declaredCutEnds.some((d) => Math.hypot(d.x - q.x, d.y - q.y) <= 0.35);
  // An open island whose vertices all lie inside a closed piece's ring is a set of interior slits
  // (e.g. roll-over corner slit-locks), not a broken piece. This mirrors the pre-connectivity
  // behavior where such slits merged into the containing piece's island.
  // THE 0.45 IS MEASURED, NOT CHOSEN (main, 2026-12-26). A slit island is read as interior when every vertex is
  // inside a piece's ring or within SLIT_RING_TOL of it. At 0.45 a fixed millimetre, raised-back-tray's slits were
  // read as interior at 300x200x40 and NOT at 600x400x300 - same topology, different verdict - which is our defect,
  // not the drawing's. The distance is recorded here so the number in SLIT_RING_TOL can be justified by a
  // measurement instead of guessed.
  const isInteriorSlitIsland = (s: IslandScan): boolean => {
    if (pieceScans.length === 0 || s.verts.length === 0) return false;
    return pieceScans.some((ps) => {
      if (ps === s || !ps.ring) return false;
      return s.verts.every((v) => pointInPolygonOrNearEdge({ x: v.x, y: v.y }, ps.ring!, SLIT_RING_TOL));
    });
  };

  let pieceIndex = 0;
  for (let i = 0; i < scans.length; i++) {
    const { isl, verts, ring, closureErrorMM, coverageOK } = scans[i];
    const isPiece = ring !== null && closureErrorMM <= 0.35 && coverageOK;

    if (!isPiece && isInteriorSlitIsland(scans[i])) {
      for (const v of verts) {
        if (v.adj.length !== 1) continue;
        intentionalSlitEndpoints++;
      }
      continue;
    }

    // A boundary counts as closed when it is closed by CUTS, or by a CREASE running the full length between two of its
    // free ends. The second case is his construction: a lock tab cut on three sides and hinged on the fourth is a valid
    // die-line (his 0459 octagonal tray, reproduced segment for segment in octagon-tray), and calling it open was the
    // check being wrong about die-lines. The rule is deliberately narrow (ruling, 2026-12-16): a crease must join two
    // free ends that are its own two endpoints - not "near a crease", not "a crease touches the contour". Ends left over
    // after the pairing are still open, and they are the ones the finding reports, so the gap named is the real one.
    const hingePairing = (() => {
      const freeEnds = verts.filter((v) => v.adj.length === 1);
      if (ring && closureErrorMM <= 0.35) return { closed: false, leftover: freeEnds, hinged: 0 };
      const tol = 0.35;
      // THE REAL DISTANCES, RECORDED (main, 2026-12-26). tol is a fixed 0.35 mm compared against a shape that
      // scales, so it is suspect by construction. These are the actual crease-end-to-nearest-free-end distances;
      // they decide whether 0.35 is right, and the probe prints them.
      for (const e of creaseEdges) {
        for (const ep of [e.p1, e.p2]) {
          let near = Infinity;
          for (const v of freeEnds) near = Math.min(near, Math.hypot(ep.x - v.x, ep.y - v.y));
          if (Number.isFinite(near)) HINGE_DISTANCES.push(near);
        }
      }
      const same = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;
      const paired = new Set<PlanarVertex>();
      for (const e of creaseEdges) {
        const a = freeEnds.find((v) => same(e.p1, v));
        const b = freeEnds.find((v) => same(e.p2, v));
        if (a && b && a !== b) {
          paired.add(a);
          paired.add(b);
        }
      }
      const leftover = freeEnds.filter((v) => !paired.has(v));
      return { closed: freeEnds.length > 0 && leftover.length === 0, leftover, hinged: paired.size };
    })();
    const hingeClosed = hingePairing.closed;

    pieceIndex++;
    if (!ring || closureErrorMM > 0.35) {
      if (hingeClosed) {
        closedLoopCount++;
        continue;
      }
      // A boundary that is open only because of DECLARED cuts is not a defect (Addendum 74): every free end must carry
      // a declared reason - it stops on a crease, it lies on another piece of the same blank, or it belongs to a cut the
      // handler declared. A free end with no declared reason is still a failure, and that is the negative test.
      const freeEndsForRule = verts.filter((v) => v.adj.length === 1);
      const declaredOpen =
        freeEndsForRule.length > 0 &&
        freeEndsForRule.every((v) => {
          const vp0 = { x: v.x, y: v.y };
          if (touchesAnyEdge(vp0, creaseEdges, 0.35)) return true;
          if (nearDeclaredCut(vp0)) return true;
          return pieceScans.some((ps) => ps !== scans[i] && ps.ring && pointInPolygonOrNearEdge(vp0, ps.ring, 0.45));
        });
      if (declaredOpen) {
        intentionalSlitEndpoints += freeEndsForRule.length;
        continue;
      }
      const cx = (isl.minX + isl.maxX) * 0.5;
      const cy = (isl.minY + isl.maxY) * 0.5;
      // The gap and where it is, not only that the loop is open.
      const gap = freeEndGap(verts, hingePairing.leftover.length >= 2 ? hingePairing.leftover : undefined);
      const gx = gap ? gap.x : cx;
      const gy = gap ? gap.y : cy;
      const gapText = gap
        ? ` The nearest break is ${gap.mm.toFixed(2)} mm across at (${gap.x.toFixed(1)}, ${gap.y.toFixed(1)}) mm, with ${gap.ends} free end${gap.ends === 1 ? '' : 's'}.`
        : ' No free ends were found, so the boundary closes onto itself but not as a single loop.';
      const hingeText =
        hingePairing.hinged > 0
          ? ` ${hingePairing.hinged} of these ends are joined by a full-length hinge crease (a tab cut on three sides and hinged on the fourth), which counts as closed.`
          : '';
      const detail = `Piece #${pieceIndex} outer cut boundary does not form a closed loop (${isl.edges.length} cut segments).${gapText}${hingeText}`;
      loopIssues.push({ x: gx, y: gy, detail });
      allIssues.push({
        checkId: 'closed-loop',
        severity: 'warn',
        kind: 'open-outer-loop',
        x: gx,
        y: gy,
        detail,
      });
      continue;
    }

    if (!coverageOK) {
      let rMinX = Infinity;
      let rMaxX = -Infinity;
      let rMinY = Infinity;
      let rMaxY = -Infinity;
      for (const p of ring) {
        if (p.x < rMinX) rMinX = p.x;
        if (p.x > rMaxX) rMaxX = p.x;
        if (p.y < rMinY) rMinY = p.y;
        if (p.y > rMaxY) rMaxY = p.y;
      }
      const islW = Math.max(1, isl.maxX - isl.minX);
      const islH = Math.max(1, isl.maxY - isl.minY);
      const covW = (rMaxX - rMinX) / islW;
      const covH = (rMaxY - rMinY) / islH;
      const cx = (isl.minX + isl.maxX) * 0.5;
      const cy = (isl.minY + isl.maxY) * 0.5;
      const detail = `Piece #${pieceIndex} closed loop covers only ${Math.round(Math.min(covW, covH) * 100)}% of outer blank envelope (open outer perimeter gap).`;
      loopIssues.push({ x: cx, y: cy, detail });
      allIssues.push({
        checkId: 'closed-loop',
        severity: 'warn',
        kind: 'open-outer-loop',
        x: cx,
        y: cy,
        detail,
      });
    } else {
      closedLoopCount++;
      if (closureErrorMM > maxClosureErrorMM) maxClosureErrorMM = closureErrorMM;
    }

    // Inspect degree-1 cut vertices: interior slits vs stray outer open gaps
    for (const v of verts) {
      if (v.adj.length !== 1) continue;
      const vp: Point = { x: v.x, y: v.y };
      const insideOrOnBoundary = pointInPolygonOrNearEdge(vp, ring, 0.45);
      const stopsAtCrease = touchesAnyEdge(vp, creaseEdges, 0.35);

      if (insideOrOnBoundary || stopsAtCrease) {
        intentionalSlitEndpoints++;
      } else {
        openOuterEndpoints++;
        const detail = `Open cut endpoint outside closed perimeter at (${v.x.toFixed(1)}, ${v.y.toFixed(1)}) mm.`;
        loopIssues.push({ x: v.x, y: v.y, detail });
        allIssues.push({
          checkId: 'closed-loop',
          severity: 'fail',
          kind: 'open-outer-endpoint',
          x: v.x,
          y: v.y,
          detail,
        });
      }
    }
  }


  // The status has to agree with the issues this check emits, not with a count of the pieces that
  // happened to close. On 2026-12-09 the old expression compared closedLoopCount with pieceScans,
  // which only ever holds pieces that closed, so an unclosed piece could be reported as a fail
  // issue under a check whose status said pass. Every loopIssues entry is a fail.
  // NOT VERIFIED, NOT RED (main, 2026-12-24, applying Mido's 10 December rule: a badge never says something we are not
  // sure of). This check demands a closed ring per piece, and a real die drawing is full of declared dashes, slots and
  // separate pieces, so it cannot yet tell a broken outline from a designed one. Until the generators declare their cuts
  // and the tool can read them, an unclosed loop is UNVERIFIED - yellow, with the reason on screen - and never red.
  // Red stays for defects that are proven: overlapping cuts, a crease in space, a knife on a crease, a lock with no slot.
  const closedLoopStatus: 'pass' | 'warn' | 'fail' =
    loopIssues.length > 0 || openOuterEndpoints > 0 ? 'warn' : 'pass';

  // =========================================================================
  // CHECK 1B: THE CUT OUTLINE IS ONE CONNECTED LOOP, AND EVERY OTHER PIECE IS DECLARED
  // (main, 2026-12-19 01:04; register C-266)
  //
  // The check above asks, piece by piece, whether each piece closes. It answered "yes" to a drawing whose blank was in
  // SIX pieces - two large ones plus four loose ones - and reported PASS, score 100, one closed loop and three islands.
  // Closing is not the property a die has: a blank is cut from ONE outline, and any other cut piece must be a feature
  // that was DECLARED (a window, a slot, a vent, a thumb cut) and that sits INSIDE that outline. So this check asks the
  // question the previous one could not: how many pieces is this blank cut from, and is every piece accounted for.
  //
  // Three refusals, each stated with the pieces and their extents rather than a score:
  //   - a single unattached segment is never legitimate, whatever it lies on;
  //   - a closed cut piece inside the outline that nothing declares is the lock-panel-drawn-as-a-box defect;
  //   - two large pieces that would be one outline if they met are refused as a split outline.
  // The rule is applied per PART: a drawing that carries a divider or a concertina legitimately carries more than one
  // blank, and each of those must itself be one outline.
  const outlineIssues: GeometryVerificationLocation[] = [];
  interface PieceInfo {
    index: number;
    part: string;
    segments: number;
    /** For a one-segment piece: its two ends, so a slit can be told from a stray without guessing. */
    ends?: [Point, Point];
    lengthMM: number;
    w: number;
    h: number;
    closed: boolean;
    ring: Point[] | null;
    features: string[];
    centre: Point;
  }
  // A piece is closed when its cuts close it OR when a full-length crease joins its two free ends - his own
  // construction (a tab cut on three sides and hinged on the fourth). The closed-loop check above applies exactly this
  // rule, so this check applies it too; without it a legitimate hinged piece would read as an open piece and be refused
  // as a split outline, which is a misclassification and not a defect.
  const hingeClosedPiece = (verts: PlanarVertex[]): boolean => {
    const freeEnds = verts.filter((v) => v.adj.length === 1);
    if (freeEnds.length === 0) return false;
    const tol = 0.35;
    const same = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;
    const paired = new Set<PlanarVertex>();
    for (const e of creaseEdges) {
      const a = freeEnds.find((v) => same(e.p1, v));
      const b = freeEnds.find((v) => same(e.p2, v));
      if (a && b && a !== b) {
        paired.add(a);
        paired.add(b);
      }
    }
    return paired.size > 0 && freeEnds.every((v) => paired.has(v));
  };
  const pieceInfos: PieceInfo[] = islands.map((isl, i) => {
    const scan = scans[i];
    const parts = new Set<string>();
    const features = new Set<string>();
    let lengthMM = 0;
    for (const e of isl.edges) {
      lengthMM += e.len;
      if (e.part) parts.add(e.part);
      if (e.feature) features.add(e.feature);
    }
    return {
      index: i,
      part: parts.size === 1 ? [...parts][0] : parts.size === 0 ? 'box' : [...parts].sort().join('+'),
      segments: isl.edges.length,
      ends: isl.edges.length === 1 ? ([{ x: isl.edges[0].p1.x, y: isl.edges[0].p1.y }, { x: isl.edges[0].p2.x, y: isl.edges[0].p2.y }] as [Point, Point]) : undefined,
      lengthMM,
      w: isl.maxX - isl.minX,
      h: isl.maxY - isl.minY,
      closed: (scan.ring !== null && scan.closureErrorMM <= 0.35) || hingeClosedPiece(scan.verts),
      ring: scan.ring,
      features: [...features],
      centre: { x: (isl.minX + isl.maxX) * 0.5, y: (isl.minY + isl.maxY) * 0.5 },
    };
  });
  // WHICH PIECE A CUT EDGE BELONGS TO (2026-12-22). A crease that crosses a cut means one thing when the cut is a
  // closed opening inside a panel (a window, a handle hole, a vent - the fold runs behind a hole), another when it is a
  // single open cut that separates nothing (a slit or a nick at the fold), and a real die defect when it is a knife line
  // between two panels: the board breaks on the crease and the knife cuts nothing. Classified by topology alone, with no
  // length threshold, so the answer cannot be tuned.
  const islandOfCutEdge = new Map<unknown, number>();
  islands.forEach((isl, i) => { for (const e of isl.edges) islandOfCutEdge.set(e, i); });
  const outerIslandIndex = pieceInfos.reduce((best, pi, i) => (pi.w * pi.h > pieceInfos[best].w * pieceInfos[best].h ? i : best), 0);
  const cutRoleOf = (edge: unknown): 'opening' | 'slit' | 'knife-line' => {
    const idx = islandOfCutEdge.get(edge);
    if (idx === undefined) return 'knife-line';
    const pi = pieceInfos[idx];
    if (pi.closed && idx !== outerIslandIndex) return 'opening';
    if (!pi.closed && pi.segments === 1) return 'slit';
    return 'knife-line';
  };
  const pieceText = (pi: PieceInfo) =>
    `piece #${pi.index + 1} ${pi.segments} segment${pi.segments === 1 ? '' : 's'} ${pi.w.toFixed(1)} x ${pi.h.toFixed(1)} mm` +
    ` at (${pi.centre.x.toFixed(1)}, ${pi.centre.y.toFixed(1)})${pi.features.length ? ` declared ${pi.features.join('/')}` : ' nothing declares it'}`;

  let declaredFeatureCount = 0;
  const piecesByPart = new Map<string, PieceInfo[]>();
  for (const pi of pieceInfos) {
    const list = piecesByPart.get(pi.part) ?? [];
    list.push(pi);
    piecesByPart.set(pi.part, list);
  }
  let outlineFailCount = 0;
  /** Pieces that are accounted for as members of a multi-piece part (a divider's strips), so they are not undeclared. */
  let multiPiecePieces = 0;
  /** Thin pieces outside the outline: lock slots and relief cuts, named as such rather than refused. */
  let slotOutsideCount = 0;
  for (const [part, list] of piecesByPart) {
    if (list.length === 0) continue;
    const partLabel = part === 'box' ? 'the blank' : `part "${part}"`;
    const partCutEdges = cutEdges.filter((e) => (e.part ?? 'box') === part);
    // The outline is the piece that carries the most cut length. When a piece that long is not closed, the closed-loop
    // check above already reports the gap; here it is reported as what it is: the outline is not one piece.
    const sorted = [...list].sort((a, b) => b.lengthMM - a.lengthMM);
    const outline = sorted[0];
    const totalLen = list.reduce((n, pi) => n + pi.lengthMM, 0);
    const others = sorted.slice(1);
    // "Large" is measured, not guessed. Across the 31 families the pieces that are a stray or a sliver measured 0.2% of
    // the total cut length (the 3.2 mm segments on crash-lock against a 1,478 mm outline), while every genuine second
    // blank measured between 14% and 50% (sleeve-tray 457.5 x 101 against 400 x 370; tray-4-with-lid 403 x 373 against
    // 400 x 370; the seven grid-insert pieces 14.3% each). The bound sits in the gap between those two measured groups.
    const LARGE_SHARE = 0.05;
    const large = others.filter((pi) => pi.segments >= 2 && pi.lengthMM >= totalLen * LARGE_SHARE);
    const strays = others.filter((pi) => pi.segments === 1);
    const straysWithSegments = others.filter((pi) => pi.segments > 1 && !pi.closed);

    // A MULTI-PIECE PART IS NOT A BROKEN OUTLINE (main, 2026-12-21 09:59). A divider is deliberately several separate
    // strips, and this check refused them because it looked for one outline: 360x190 with four strips along B came back
    // "1 refusal across 7 pieces, 7 undeclared" and turned the suite red on an ordinary divider. His rule is the fix:
    // every piece closed, and each piece accounted for as its own part. When every piece of this part is closed, the part
    // is a multi-piece part and it passes - nothing is refused for being a second piece.
    // The pieces have to be DECLARED as parts, not merely be several pieces: a divider's strips carry part 'divider',
    // while a lid drawn beside a blank with no tag of its own is still the blank's second piece, and that is the defect
    // this check exists for. So the multi-piece pass applies only where the pieces carry a part tag that is not the
    // default 'box'.
    const partIsMultiPiece = part !== 'box' && list.length > 1 && list.every((pi) => pi.closed);
    if (partIsMultiPiece) {
      declaredFeatureCount += list.length;
      multiPiecePieces += list.length;
    }

    if (!outline.closed && !partIsMultiPiece) {
      outlineFailCount++;
      const detail = `The cut outline of ${partLabel} is not one closed piece: the longest piece carries ${outline.lengthMM.toFixed(1)} mm of ${totalLen.toFixed(1)} mm in ${outline.segments} segments and does not close.`;
      outlineIssues.push({ x: outline.centre.x, y: outline.centre.y, detail });
      allIssues.push({ checkId: 'outline-connectivity', severity: 'warn', kind: 'outline-split', x: outline.centre.x, y: outline.centre.y, detail });
    }

    const isInsideOutline = (pi: PieceInfo): boolean =>
      outline.ring !== null && pi.ring !== null && pi.ring.every((pt) => pointInPolygonOrNearEdge(pt, outline.ring!, 0.45));

    // A piece inside the outline is a FEATURE candidate, never a second blank: a 40 x 30 window inside a 200 x 150 panel
    // carries 20% of the cut length and would otherwise be read as a second part. A piece outside the outline is either
    // a second part on the same sheet or a piece of this blank that does not meet it.
    const outside = others.filter((pi) => !isInsideOutline(pi));
    // A SLOT IS NOT A SECOND BLANK (2026-12-20). The share test alone refused 46 of 104 default builds, and every one of
    // them was a lock slot or a relief cut sitting just outside the outline: measured on the corner trays, 3.0 x 32.0 mm,
    // 0.9 x 15.0 mm and 3.0 x 58.0 mm pieces, against real second blanks on the same families at 366.0 x 241.0 mm and
    // 152.0 x 153.9 mm. The bound sits in the empty space between those two measured groups: a piece has to be at least
    // 20 mm across in BOTH directions before it can be read as a blank of its own.
    const MIN_BLANK_SIDE_MM = 20;
    const largeOutside = outside.filter(
      (pi) => pi.segments >= 2 && pi.lengthMM >= totalLen * LARGE_SHARE && Math.min(pi.w, pi.h) >= MIN_BLANK_SIDE_MM
    );

    if (largeOutside.length > 0 && !partIsMultiPiece) {
      outlineFailCount++;
      const allClosed = [outline, ...largeOutside].every((pi) => pi.closed);
      const detail = allClosed
        ? `The drawing carries ${1 + largeOutside.length} closed blanks on one sheet and declares no parts: ${[outline, ...largeOutside].map(pieceText).join('; ')}. If they are separate parts, each must carry its part tag; if they are one blank, the outline is split.`
        : `The outline of ${partLabel} is cut in ${1 + largeOutside.length} large pieces that would be one outline if they met: ${[outline, ...largeOutside].map(pieceText).join('; ')}.`;
      const at = largeOutside[0].centre;
      outlineIssues.push({ x: at.x, y: at.y, detail });
      allIssues.push({
        checkId: 'outline-connectivity',
        // UNVERIFIED, NOT RED (main, 2026-12-24): this check cannot yet tell a declared split from a broken one, so its
        // findings are not shown as a proven defect. Red stays for overlapping cuts, a crease in space, a knife on a
        // crease and a lock with no slot.
        severity: 'warn',
        kind: allClosed ? 'undeclared-part' : 'outline-split',
        x: at.x,
        y: at.y,
        detail,
      });
    }

    // A cut segment lying ALONG another cut edge - both of its ends on that edge, neither at the edge's own ends - is a
    // doubled knife on the outline, not a piece of it: "a single unattached segment lying on a panel edge is never
    // legitimate". The island analysis cannot see it, because a segment lying on the outline is within snap distance of
    // it and merges into the same island - which is how the original six-piece outline passed.
    const absorbedStrays: FlatEdge[] = [];
    for (const e of partCutEdges) {
      const onOther = (pt: Point, self: FlatEdge): boolean =>
        partCutEdges.some((o) => {
          if (o.id === self.id) return false;
          if (pt.x < o.minX - SNAP_TOL || pt.x > o.maxX + SNAP_TOL || pt.y < o.minY - SNAP_TOL || pt.y > o.maxY + SNAP_TOL) return false;
          if (Math.hypot(pt.x - o.p1.x, pt.y - o.p1.y) <= SNAP_TOL) return false; // shares the other edge's own end: a join
          if (Math.hypot(pt.x - o.p2.x, pt.y - o.p2.y) <= SNAP_TOL) return false;
          return pointToSegmentDist(pt, o.p1, o.p2).dist <= SNAP_TOL;
        });
      // A DOUBLED KNIFE LIES ALONG ONE EDGE (2026-12-20). Both ends landing on some cut edge is not enough: a corner
      // chamfer has one end on each of two edges that meet at the corner, and raised-back-tray draws exactly that from
      // his own file ((-42.50,1.00) to (-40.50,0.00), a 2.24 mm 45 degree cut). Requiring ONE host edge to carry both
      // ends is the shape that is actually a knife drawn twice.
      const onOneHost = partCutEdges.some((o) => {
        if (o.id === e.id) return false;
        const onThis = (pt: Point) => {
          if (pt.x < o.minX - SNAP_TOL || pt.x > o.maxX + SNAP_TOL || pt.y < o.minY - SNAP_TOL || pt.y > o.maxY + SNAP_TOL) return false;
          if (Math.hypot(pt.x - o.p1.x, pt.y - o.p1.y) <= SNAP_TOL) return false;
          if (Math.hypot(pt.x - o.p2.x, pt.y - o.p2.y) <= SNAP_TOL) return false;
          return pointToSegmentDist(pt, o.p1, o.p2).dist <= SNAP_TOL;
        };
        return onThis(e.p1) && onThis(e.p2);
      });
      if (onOneHost) absorbedStrays.push(e);
    }
    if (absorbedStrays.length > 0) {
      outlineFailCount++;
      const detail = `A cut segment lies along another cut edge with both its ends on it, so it is a doubled knife and not part of the outline: ${absorbedStrays
        .slice(0, 6)
        .map((e) => `${e.len.toFixed(1)} mm at (${((e.p1.x + e.p2.x) / 2).toFixed(1)}, ${((e.p1.y + e.p2.y) / 2).toFixed(1)})`)
        .join('; ')}${absorbedStrays.length > 6 ? ` and ${absorbedStrays.length - 6} more` : ''} on ${partLabel}.`;
      const at = absorbedStrays[0].p1;
      outlineIssues.push({ x: at.x, y: at.y, detail });
      allIssues.push({ checkId: 'outline-connectivity', severity: 'warn', kind: 'stray-segment', x: at.x, y: at.y, detail });
    }

    for (const pi of others) {
      if (partIsMultiPiece) continue; // a closed sibling piece of a multi-piece part is accounted for above
      const inside = isInsideOutline(pi);
      if (inside) {
        if (!pi.closed) continue; // an open piece inside the outline is a set of interior slits; the closed-loop check owns it
        if (pi.features.length > 0) {
          declaredFeatureCount++;
          continue;
        }
        // A SLIT FROM THE EDGE INWARD IS A KNIFE, NOT A STRAY (Mido, 2026-12-24, through main: "the slit stays one line
        // from the edge inward, like a real knife, and the checker learns to accept it"). With Corner Slit Only on, the
        // four corner slits start ON the blank outline and stop inside it, which leaves the outline open at those four
        // places BY DESIGN. The test is geometric and narrow: one end within SNAP_TOL of the outline ring, the other
        // end strictly inside it. A segment floating anywhere else is still refused.
        if (pi.ends && outline.ring) {
          const [e0, e1] = pi.ends;
          const onRing = (pt: Point) => pointInPolygonOrNearEdge(pt, outline.ring!, 0.45);
          const insideStrict = (pt: Point) => pointInPolygonOrNearEdge(pt, outline.ring!, -0.45);
          const oneEndOnEdge = onRing(e0) !== onRing(e1);
          const otherInside = insideStrict(e0) || insideStrict(e1);
          if (oneEndOnEdge && otherInside) {
            declaredFeatureCount++;
            continue;
          }
        }
        outlineFailCount++;
        const detail = `A closed cut piece sits inside the outline of ${partLabel} and nothing declares it as a feature: ${pieceText(pi)}. A window, slot or vent must carry its feature tag; a lock panel drawn as its own closed shape is exactly this and is not a feature.`;
        outlineIssues.push({ x: pi.centre.x, y: pi.centre.y, detail });
        allIssues.push({ checkId: 'outline-connectivity', severity: 'fail', kind: 'undeclared-piece', x: pi.centre.x, y: pi.centre.y, detail });
        continue;
      }
      if (pi.segments === 1) {
        // A KNIFE THAT STARTS AND ENDS ON A FOLD IS A SLIT, NOT A STRAY (2026-12-20). tri-tray-lid carries four of them:
        // 8.8 x 15.2 mm cuts whose two ends land exactly on crease ends (measured: (92.1,-100.2)-(83.4,-115.4) between two
        // creases of the same panel). A slit in a fold is a real knife and refusing it turned a correct family red.
        const creaseEnds = creaseEdges.flatMap((c) => [c.p1, c.p2]);
        const onFold = (pt: Point) => creaseEnds.some((q) => Math.hypot(pt.x - q.x, pt.y - q.y) <= SNAP_TOL);
        if (pi.ends && onFold(pi.ends[0]) && onFold(pi.ends[1])) {
          declaredFeatureCount++;
          continue;
        }
        // A SLIT THE DRAWING ITSELF DECLARED IS NOT AN UNDECLARED STRAY (Mido, through main, 2026-12-24). With Corner
        // Slit Only on, tray-1-rollover cuts four 25.5 mm slits that deliberately touch nothing: they are the corner
        // slits the option exists to draw. The handler tags those paths with a feature, and the declaration has to be
        // honoured HERE - the alternative, inferring from "a single segment near the outline", would hide a genuinely
        // stray cut in another family. No feature, still refused.
        if (pi.features.length > 0) {
          declaredFeatureCount++;
          continue;
        }
        outlineFailCount++;
        const detail = `A single unattached cut segment is never part of an outline: ${pieceText(pi)} on ${partLabel}.`;
        outlineIssues.push({ x: pi.centre.x, y: pi.centre.y, detail });
        allIssues.push({ checkId: 'outline-connectivity', severity: 'warn', kind: 'stray-segment', x: pi.centre.x, y: pi.centre.y, detail });
        continue;
      }
      if (largeOutside.includes(pi)) continue; // already named in the split/parts refusal above
      // A THIN PIECE OUTSIDE THE OUTLINE IS A SLOT, NOT A SECOND BLANK (2026-12-20). On the corner trays the lock slots
      // are cut through a wall that folds up beyond the base outline, so they sit "outside" it: measured 3.0 x 32.0 mm,
      // 0.9 x 15.0 mm and 3.0 x 58.0 mm, against real second blanks on the same families at 366.0 x 241.0 mm. Refusing
      // them turned 46 of 104 default builds red on drawings that are correct, which is the one thing a red may not do.
      if (Math.min(pi.w, pi.h) < 20) {
        slotOutsideCount++;
        continue;
      }
      outlineFailCount++;
      const detail = `A cut piece lies outside the outline of ${partLabel} and is not a feature inside it: ${pieceText(pi)}.`;
      outlineIssues.push({ x: pi.centre.x, y: pi.centre.y, detail });
      allIssues.push({ checkId: 'outline-connectivity', severity: 'warn', kind: 'outline-split', x: pi.centre.x, y: pi.centre.y, detail });
    }
  }
  // A check that compared nothing has verified nothing. Counting the pieces classified is the honest tally.
  evaluated['outline-connectivity'] = pieceInfos.length;

  // =========================================================================
  // CHECK 2: CREASE-TO-CUT ASSOCIATION & STRUCTURAL ANCHORING
  // =========================================================================
  const creaseIssues: GeometryVerificationLocation[] = [];
  let associatedCreaseEnds = 0;
  let unassociatedCreaseEnds = 0;
  let floatingCreaseComponents = 0;
  let creaseCutCrossings = 0;
  // A fold that ENDS on a knife line is not a blade passing through a fold: the fold stops there. His own crash-lock
  // diagonal does exactly this - L20 runs (248.26, 27.26) -> (286.52, 65.52) and meets L32, the second step leg, at
  // (286.27, 65.27), finishing 0.354 mm past it. Mido, 2026-12-20: "القطر بيعدّي خط الضلع التاني ومبيقفش عنده... ده
  // مش عيب في رسمتنا، ده اللي في الملف." So a crossing at a crease's own endpoint is recorded as a note with its
  // coordinates and never as a failure. Any crossing away from the crease's ends stays a fail.
  let creaseEndsOnCut = 0;
  const creaseEndsOnCutNotes: GeometryVerificationLocation[] = [];

  // Build crease adjacency & connected components
  const cCount = creaseEdges.length;
  const parent = new Int32Array(cCount);
  for (let i = 0; i < cCount; i++) parent[i] = i;
  const findRoot = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r];
    let cur = i;
    while (parent[cur] !== r) {
      const nxt = parent[cur];
      parent[cur] = r;
      cur = nxt;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = findRoot(a);
    const rb = findRoot(b);
    if (ra !== rb) parent[ra] = rb;
  };

  for (let i = 0; i < cCount; i++) {
    const a = creaseEdges[i];
    for (let j = i + 1; j < cCount; j++) {
      const b = creaseEdges[j];
      if (
        a.maxX < b.minX - 0.35 ||
        a.minX > b.maxX + 0.35 ||
        a.maxY < b.minY - 0.35 ||
        a.minY > b.maxY + 0.35
      ) {
        continue;
      }
      if (
        pointToSegmentDist(a.p1, b.p1, b.p2).dist <= 0.35 ||
        pointToSegmentDist(a.p2, b.p1, b.p2).dist <= 0.35 ||
        pointToSegmentDist(b.p1, a.p1, a.p2).dist <= 0.35 ||
        pointToSegmentDist(b.p2, a.p1, a.p2).dist <= 0.35
      ) {
        union(i, j);
      }
    }
  }

  // Track cut anchor counts per crease component
  const compCutAnchors = new Map<number, number>();
  const compSamplePt = new Map<number, Point>();
  const compEdgeCount = new Map<number, number>();

  for (let i = 0; i < cCount; i++) {
    const e = creaseEdges[i];
    const root = findRoot(i);
    compEdgeCount.set(root, (compEdgeCount.get(root) ?? 0) + 1);
    if (!compSamplePt.has(root)) {
      compSamplePt.set(root, { x: (e.p1.x + e.p2.x) * 0.5, y: (e.p1.y + e.p2.y) * 0.5 });
    }

    const endpoints = [e.p1, e.p2];
    for (const ep of endpoints) {
      const touchesCut = touchesAnyEdge(ep, cutEdges, CREASE_RELIEF_TOL);
      if (touchesCut) {
        compCutAnchors.set(root, (compCutAnchors.get(root) ?? 0) + 1);
        associatedCreaseEnds++;
      } else {
        const touchesOtherCrease = touchesAnyEdge(ep, creaseEdges, CREASE_RELIEF_TOL, e.id);
        if (touchesOtherCrease) {
          associatedCreaseEnds++;
        } else {
          // Short perforation / partial score segments (< 8 mm inside blank) are tolerated,
          // while longer unanchored crease ends are flagged for inspection.
          // A fold end his own drawing leaves open on purpose is declared with its source by the handler that draws
          // it, exactly like a declared crossing: the point is named, so it is recorded and not counted as a defect.
          const declaredOpen = (opts?.expectedOpenCreaseEnds ?? []).find(
            (k) => Math.hypot(ep.x - k.x, ep.y - k.y) <= 1.0
          );
          if (declaredOpen) {
            if (!hasIssueNear('crease-end-open-in-source', ep.x, ep.y, 1.0)) {
              const detail = `Crease end at (${ep.x.toFixed(1)}, ${ep.y.toFixed(1)}) mm stands open — the step stays open by design, recorded in ${declaredOpen.source}.`;
              creaseIssues.push({ x: ep.x, y: ep.y, detail });
              allIssues.push({
                checkId: 'crease-association',
                severity: 'warn',
                kind: 'crease-end-open-in-source',
                x: ep.x,
                y: ep.y,
                detail,
              });
            }
          } else {
            // NO 8 MM GATE (2026-12-22). This read `else if (e.len > 8.0)`, an unsourced millimetre that hid every
            // unanchored crease end on a crease shorter than 8 mm. Measured: the shortest crease in our own families is
            // 2.233 mm (fries-packet path 4 segment 7), so the gate was suppressing real ends rather than noise. An end
            // that is anchored to nothing is reported whatever the crease's length; the length is in the text.
            unassociatedCreaseEnds++;
            if (!hasIssueNear('unassociated-crease-end', ep.x, ep.y, 1.0)) {
              const detail = `Crease end at (${ep.x.toFixed(1)}, ${ep.y.toFixed(1)}) mm is not anchored to any cut or crease line.`;
              creaseIssues.push({ x: ep.x, y: ep.y, detail });
              allIssues.push({
                checkId: 'crease-association',
                severity: 'warn',
                kind: 'unassociated-crease-end',
                x: ep.x,
                y: ep.y,
                detail,
              });
            }
          }
        }
      }
    }
  }

  // Check if any entire crease component has 0 cut associations
  for (const [root, count] of compEdgeCount.entries()) {
    const anchors = compCutAnchors.get(root) ?? 0;
    if (anchors === 0) {
      // Allow short isolated perf dashes (< 8mm single segment) without failing
      const sampleE = creaseEdges[root];
      if (count === 1 && sampleE && sampleE.len <= 8.0) continue;
      floatingCreaseComponents++;
      const sp = compSamplePt.get(root) ?? { x: 0, y: 0 };
      const detail = `Disconnected crease group (${count} segment${count > 1 ? 's' : ''}) near (${sp.x.toFixed(1)}, ${sp.y.toFixed(1)}) mm has no contact with any cut line.`;
      creaseIssues.push({ x: sp.x, y: sp.y, detail });
      allIssues.push({
        checkId: 'crease-association',
        severity: 'fail',
        kind: 'floating-crease-component',
        x: sp.x,
        y: sp.y,
        detail,
      });
    }
  }

  // =========================================================================
  // CHECK 3: NO OVERLAPPING PATHS (CUT-CUT, CUT-CREASE, CREASE-CREASE)
  // + CREASE-CROSSES-CUT CHECK
  // =========================================================================
  const overlapIssues: GeometryVerificationLocation[] = [];
  let cutCutOverlaps = 0;
  let cutCutCrossings = 0;
  let cutCreaseOverlaps = 0;
  let plottingCoincidences = 0;
  let duplicateSegments = 0;
  let cutCreaseCrossings = 0;
  let creaseCreaseOverlaps = 0;

  // 3A. Cut × Cut collinear overlaps & non-collinear blade crossings
  for (let i = 0; i < cutEdges.length; i++) {
    const a = cutEdges[i];
    for (let j = i + 1; j < cutEdges.length; j++) {
      const b = cutEdges[j];
      // Skip adjacent chords from the exact same arc
      if (a.isArc && b.isArc && a.pathIndex === b.pathIndex && Math.abs(a.id - b.id) <= 1) {
        continue;
      }
      evaluated['no-overlaps']++;
      const rel = testSegmentPairRelation(a, b);
      if (rel.kind === 'overlap') {
        // The same rule drawn twice is one rule. On a steel die the die maker draws it once, so two segments with the
        // same two endpoints, in either direction, are duplicate geometry in the file - not a double-cut and not
        // something he should ever see on a screen. Merge silently.
        const sameEnds = (p1: number, q1: number, p2: number, q2: number) =>
          Math.hypot(p1 - p2, q1 - q2) < 0.05;
        const a1x = (a as any).x1 ?? (a as any).p1?.x, a1y = (a as any).y1 ?? (a as any).p1?.y;
        const a2x = (a as any).x2 ?? (a as any).p2?.x, a2y = (a as any).y2 ?? (a as any).p2?.y;
        const b1x = (b as any).x1 ?? (b as any).p1?.x, b1y = (b as any).y1 ?? (b as any).p1?.y;
        const b2x = (b as any).x2 ?? (b as any).p2?.x, b2y = (b as any).y2 ?? (b as any).p2?.y;
        const sameForward = sameEnds(a1x, a1y, b1x, b1y) && sameEnds(a2x, a2y, b2x, b2y);
        const sameReverse = sameEnds(a1x, a1y, b2x, b2y) && sameEnds(a2x, a2y, b1x, b1y);
        if (sameForward || sameReverse) {
          duplicateSegments++;
          continue;
        }
        // A cut rule lying on another cut rule from the SAME layer is a coincidence, not a double-cut: one knife
        // inside a longer one, or two sharing a stretch, is how his EngView files are emitted (Mido, 2026-12-17
        // 13:51 - "the things you do not understand in the EVD files are exactly as intended... change no,
        // correction yes"). Measured on his own files that day: Pyramid-Powder L41 lies inside L3 over 90.00 mm,
        // and toplock carries 13 coincident 5.66 mm notch segments. Both are legitimate emissions. The rule that
        // keeps this check able to fire is layer and crossing: two coincident knives on DIFFERENT layers are two
        // rules on one line - a real double-cut - and a crossing is still reported below.
        const sameLayer = (a.layer ?? '') === (b.layer ?? '');
        if (sameLayer) {
          plottingCoincidences++;
          continue;
        }
        if (!hasIssueNear('cut-cut-overlap', rel.mid.x, rel.mid.y, 1.2)) {
          cutCutOverlaps++;
          const detail = `Overlapping cut knives (${rel.overlapLen.toFixed(1)} mm) at (${rel.mid.x.toFixed(1)}, ${rel.mid.y.toFixed(1)}) mm — two rules on one line from different layers (${a.layer ?? 'unstated'} / ${b.layer ?? 'unstated'}) — double-cut dieboard risk.`;
          overlapIssues.push({ x: rel.mid.x, y: rel.mid.y, detail });
          allIssues.push({
            checkId: 'no-overlaps',
            severity: 'fail',
            kind: 'cut-cut-overlap',
            x: rel.mid.x,
            y: rel.mid.y,
            detail,
          });
        }
      } else if (rel.kind === 'crossing') {
        if (!hasIssueNear('cut-cut-crossing', rel.pt.x, rel.pt.y, 1.2)) {
          cutCutCrossings++;
          const detail = `Crossing/intersecting cut knives at (${rel.pt.x.toFixed(1)}, ${rel.pt.y.toFixed(1)}) mm — die-cutting blade collision!`;
          overlapIssues.push({ x: rel.pt.x, y: rel.pt.y, detail });
          allIssues.push({
            checkId: 'no-overlaps',
            severity: 'fail',
            kind: 'cut-cut-crossing',
            x: rel.pt.x,
            y: rel.pt.y,
            detail,
          });
        }
      }
    }
  }

  // 3B. Cut × Crease collinear overlaps & crossings
  for (let i = 0; i < cutEdges.length; i++) {
    const cSeg = cutEdges[i];
    for (let j = 0; j < creaseEdges.length; j++) {
      const rSeg = creaseEdges[j];
      evaluated['no-overlaps']++;
      const rel = testSegmentPairRelation(cSeg, rSeg);
      if (rel.kind === 'overlap') {
        // A knife drawn along a rija is the plotting convention, not a defect: his files draw a knife along every fold
        // as well as the crease, and the program's own rule is the same - you do not cut what you fold, so where the two
        // coincide over the same stretch the stretch is plotting. Counting these as failures is what put twenty-three
        // findings on a sound box of his (Mido, 2026-12-14) and taught him to ignore the badge. A knife that PASSES
        // THROUGH a crease is still a fail, below: that one is real.
        plottingCoincidences++;
      } else if (rel.kind === 'crossing') {
        // A cut knife passing through a crease is the same defect as a cut knife passing through
        // another cut knife: the blade crosses a fold line. It used to be reported as a warning only
        // when the cut was longer than 40 mm, which is why the crash-lock relief reported a crossing
        // at one relief gap and nothing at the next: the crossing landed on a cut segment in the 45
        // degree chain at one value and on a crease segment 39 mm long at the other. Same geometry,
        // two answers. It is one answer now, and it is a fail.
        const dEnd1 = Math.hypot(rel.pt.x - rSeg.p1.x, rel.pt.y - rSeg.p1.y);
        const dEnd2 = Math.hypot(rel.pt.x - rSeg.p2.x, rel.pt.y - rSeg.p2.y);
        // The bound is the 1.000 mm proximity radius this verifier already dedupes with (hasIssueNear below), not a
        // new number: inside it the fold is treated as ending at the crossing rather than passing through it. His own
        // case measures 0.354 mm, well inside.
        const known = (opts?.expectedCreaseEndsOnCut ?? []).find(
          (k) => Math.hypot(rel.pt.x - k.x, rel.pt.y - k.y) <= 1.0
        );
        // THE TOLERANCE IS THE RULE, THE LIST IS ONLY THE WORDING (fixed 2026-12-22). This read `!!known && ...`, so the
        // 1.000 mm junction radius was applied ONLY to points someone had pre-listed in expectedCreaseEndsOnCut. On a
        // file that is not on that list every crease that terminates exactly on a knife line counted as a knife passing
        // through a fold: 87 of 113 "conflicts" on Mido's Carrying Lock MealBox, a drawing whose folds all end on cuts.
        // A fold that stops within the same 1.000 mm radius the verifier already dedupes with ends at the crossing,
        // whatever the file is called. A crease that runs through the middle of a cut is still a crossing and still
        // fails, which is the finding this check exists for.
        // GEOMETRY DECIDES, NOT A MAGNITUDE (main, 2026-12-22). This was `<= 1.0`, an unsourced millimetre that flipped the
        // verdict from note to fail, and raised-back-tray crossed it purely by getting thicker: at d = 1.5 its fold ran
        // 0.950 mm past the knife and passed, at d = 2.0 it ran 1.150 mm past and failed. A fold that runs past a knife
        // line is a fold that runs past a knife line at any amount; the amount says how bad, not whether. The only
        // number left here is the arithmetic tolerance for "the same point" (0.001 mm, TOUCH_TOL), so the state comes
        // from the geometry and the measured amount is reported as a quantity.
        const creaseEndsHere = Math.min(dEnd1, dEnd2) <= 1e-3;
        if (creaseEndsHere && !hasIssueNear('crease-ends-on-cut', rel.pt.x, rel.pt.y, 1.0)) {
          // The fold terminates at the knife line rather than being crossed by it. Recorded, not failed.
          creaseEndsOnCut++;
          const beyond = Math.min(dEnd1, dEnd2); // how far the fold runs past the crossing
          const detail = `Crease ends on a cut at (${rel.pt.x.toFixed(2)}, ${rel.pt.y.toFixed(2)}) mm — the fold runs ${beyond.toFixed(3)} mm past the knife line. Note, not a defect${known ? `: recorded in ${known.source}` : ''}.`;
          creaseEndsOnCutNotes.push({ x: rel.pt.x, y: rel.pt.y, detail });
          overlapIssues.push({ x: rel.pt.x, y: rel.pt.y, detail });
          allIssues.push({
            checkId: 'no-overlaps',
            severity: 'warn',
            kind: 'crease-ends-on-cut',
            x: rel.pt.x,
            y: rel.pt.y,
            detail,
          });
        } else if (!creaseEndsHere && !hasIssueNear('crease-crosses-cut', rel.pt.x, rel.pt.y, 1.0)) {
          cutCreaseCrossings++;
          creaseCutCrossings++;
          const role = cutRoleOf(cSeg);
          const beyond = Math.min(dEnd1, dEnd2);
          const detail = `Cut knife crosses a crease at (${rel.pt.x.toFixed(1)}, ${rel.pt.y.toFixed(1)}) mm — the blade passes through a fold line. The cut here is a ${role === 'opening' ? 'closed opening inside a panel' : role === 'slit' ? 'slit that separates nothing' : 'knife line between two panels'}; the fold runs ${beyond.toFixed(2)} mm past it. [role:${role}]`;
          overlapIssues.push({ x: rel.pt.x, y: rel.pt.y, detail });
          allIssues.push({
            checkId: 'no-overlaps',
            // THE SEVERITY IS DATA (main, 2026-12-26). A cut crossing a crease is ordinary practice and the die maker
            // breaks the path at the crossing; it must not read as a failure to any report or export either.
            severity: 'info',
            kind: 'crease-crosses-cut',
            x: rel.pt.x,
            y: rel.pt.y,
            detail,
          });
        }
      }
    }
  }

  // 3C. Crease × Crease collinear duplicate overlaps
  for (let i = 0; i < creaseEdges.length; i++) {
    const a = creaseEdges[i];
    for (let j = i + 1; j < creaseEdges.length; j++) {
      const b = creaseEdges[j];
      if (a.isArc && b.isArc && a.pathIndex === b.pathIndex && Math.abs(a.id - b.id) <= 1) {
        continue;
      }
      evaluated['no-overlaps']++;
      const rel = testSegmentPairRelation(a, b);
      if (rel.kind === 'overlap') {
        if (!hasIssueNear('crease-crease-overlap', rel.mid.x, rel.mid.y, 1.2)) {
          creaseCreaseOverlaps++;
          const detail = `Duplicate overlapping crease rules (${rel.overlapLen.toFixed(1)} mm) at (${rel.mid.x.toFixed(1)}, ${rel.mid.y.toFixed(1)}) mm.`;
          overlapIssues.push({ x: rel.mid.x, y: rel.mid.y, detail });
          allIssues.push({
            checkId: 'no-overlaps',
            severity: 'warn',
            kind: 'crease-crease-overlap',
            x: rel.mid.x,
            y: rel.mid.y,
            detail,
          });
        }
      }
    }
  }

  // =========================================================================
  // CHECK 4: DIEBOARD KNIFE ANGLES & BRIDGES (our numbers, not a published standard - see the register)
  // Restored in 1.1.80.0 from the hosted Studio's dieboard check, which was
  // lost in the Studio -> panel conversion. Same thresholds as the hosted
  // build: a cut corner under 26 deg is a warning, under 16 deg a fail; two
  // parallel cut rules 0.75-1.8 mm apart over 8 mm or more is a tight bridge.
  // =========================================================================
  const dieboardIssues: GeometryVerificationLocation[] = [];
  let acuteAngleCount = 0;
  let tightBridgeCount = 0;
  let tightVgapCount = 0;
  let tightVgapBelowBridgeFloor = 0;
  let minVgapMM = 999;
  let minAcuteDeg = 180;
  const straightCuts = cutEdges.filter((e) => !e.isArc && e.len >= 1.2);
  // A step in the outline is a shape, not a hole: two parallel rules joined by a short drawn segment are
  // one continuous cut with a jog, so the "gap" between them is a riser the knife already travels.
  // Two rules that look 1 mm apart are often one continuous outline drawn in pieces: a short segment, or a
  // chain of them, fills the span between the near ends. If cut geometry passes through the middle of that
  // span, the knife travels it and there is no open web. Only a span with nothing in it is a real gap.
  const pointOnRule = (px: number, py: number, s: any): number => {
    if (s.isArc || s.kind === 'arc') {
      const rr = Math.hypot(px - s.cx, py - s.cy);
      return Math.abs(rr - s.r);
    }
    const dx = s.p2.x - s.p1.x;
    const dy = s.p2.y - s.p1.y;
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-9) return Math.hypot(px - s.p1.x, py - s.p1.y);
    const t = Math.max(0, Math.min(1, ((px - s.p1.x) * dx + (py - s.p1.y) * dy) / l2));
    return Math.hypot(px - (s.p1.x + t * dx), py - (s.p1.y + t * dy));
  };
  // Any rule through the middle of the span counts, crease as well as cut. The crash-lock 45 deg diagonal
  // is perforated by buildPerforatedLinePaths into alternating crease/cut pieces of equal length, so two
  // cut ends are bridged by a crease of the same pitch (2.55 mm at B30). That diagonal is one continuous
  // rule: the material is held by the crease, nothing falls out, and the pitch is not a gap. Only a span
  // with no rule of any kind through it is open.
  const spanIsDrawn = (u: Point, v: Point): boolean => {
    const mx = (u.x + v.x) * 0.5;
    const my = (u.y + v.y) * 0.5;
    return cutEdges.some((s) => pointOnRule(mx, my, s) <= 0.08) ||
      creaseEdges.some((s) => pointOnRule(mx, my, s) <= 0.08);
  };
  for (let i = 0; i < straightCuts.length; i++) {
    const a = straightCuts[i];
    for (let j = i + 1; j < straightCuts.length; j++) {
      const b = straightCuts[j];
      evaluated['dieboard-safety']++;
      if (
        a.minX > b.maxX + 2.2 ||
        a.maxX < b.minX - 2.2 ||
        a.minY > b.maxY + 2.2 ||
        a.maxY < b.minY - 2.2
      ) {
        continue;
      }

      // 4a. Sharp cut corner between two straight rules meeting at one vertex
      const vertexPairs: [Point, Point, Point, Point][] = [
        [a.p1, a.p2, b.p1, b.p2],
        [a.p1, a.p2, b.p2, b.p1],
        [a.p2, a.p1, b.p1, b.p2],
        [a.p2, a.p1, b.p2, b.p1],
      ];
      let sharedVertex = false;
      for (const [a1, a2, b1, b2] of vertexPairs) {
        if (dist(a1, b1) <= 0.12) {
          sharedVertex = true;
          const ux1 = (a2.x - a1.x) / a.len;
          const uy1 = (a2.y - a1.y) / a.len;
          const ux2 = (b2.x - b1.x) / b.len;
          const uy2 = (b2.y - b1.y) / b.len;
          const dot = Math.max(-1, Math.min(1, ux1 * ux2 + uy1 * uy2));
          const deg = (Math.acos(dot) * 180) / Math.PI;
          // A relief tick at the end of a slit is a short lead-in that turns back on itself: the sliver is
          // the tick, not the panel. Only a point where both rules are structural is a knife point.
          // Short rules are relief ticks, not structural knife points. The 1.2 mm floor on straightCuts is
          // there so rule 4c can see narrow gaps; it must not turn every tick into an acute-angle warning.
          const shortLeg = Math.min(a.len, b.len);
          if (deg > 8 && deg < 26 && shortLeg >= 3.0) {
            if (deg < minAcuteDeg) minAcuteDeg = deg;
            if (!hasIssueNear('dieboard-acute-angle', a1.x, a1.y, 1.5)) {
              acuteAngleCount++;
              const detail =
                `Sharp cut point of ${deg.toFixed(1)}° at (${a1.x.toFixed(1)}, ${a1.y.toFixed(1)}) mm: ` +
                `two knife rules meet at a sharp point. This is a measurement, not a rule: no published figure we hold sets a minimum ` +
                `angle here, so nothing fails for it. If the point looks too tight to you, open the angle or round it.`;
              dieboardIssues.push({ x: a1.x, y: a1.y, detail });
              allIssues.push({
                checkId: 'dieboard-safety',
                // INFORMATION, NOT A FAILURE (2026-12-22). The 26 and 16 degree thresholds are OUR numbers: the
                // Marbach / Esko / Heidelberg rule register of 20 December carries 34 rules and not one angle figure,
                // and no document we hold states either number. Mido's rule is that a constant nobody can cite does not
                // decide a red line, so the sharp cut point is reported with its measurement and never fails a drawing.
                // The documented rules that do decide this check stay exactly as they were: the knife bridge and the
                // distance between two cut rules.
                severity: 'info',
                kind: 'dieboard-acute-angle',
                x: a1.x,
                y: a1.y,
                detail,
                angleDeg: Number(deg.toFixed(1)),
              });
            }
          }
          break;
        }
      }

      // 4b. Tight parallel knife bridge between two separate long cut rules
      if (!sharedVertex && a.len >= 10 && b.len >= 10 && a.pathIndex !== b.pathIndex) {
        const ux1 = (a.p2.x - a.p1.x) / a.len;
        const uy1 = (a.p2.y - a.p1.y) / a.len;
        const ux2 = (b.p2.x - b.p1.x) / b.len;
        const uy2 = (b.p2.y - b.p1.y) / b.len;
        if (Math.abs(ux1 * uy2 - uy1 * ux2) < 0.035) {
          const perp = Math.abs((b.p1.x - a.p1.x) * -uy1 + (b.p1.y - a.p1.y) * ux1);
          if (perp >= 0.75 && perp < 1.8) {
            const pA = (b.p1.x - a.p1.x) * ux1 + (b.p1.y - a.p1.y) * uy1;
            const pB = (b.p2.x - a.p1.x) * ux1 + (b.p2.y - a.p1.y) * uy1;
            const lo = Math.max(0, Math.min(pA, pB));
            const hi = Math.min(a.len, Math.max(pA, pB));
            const ov = hi - lo;
            if (ov >= 8) {
              const midT = (lo + hi) * 0.5;
              const mx = a.p1.x + ux1 * midT;
              const my = a.p1.y + uy1 * midT;
              if (!hasIssueNear('dieboard-tight-bridge', mx, my, 2.5)) {
                tightBridgeCount++;
                const detail =
                  `Knife bridge of ${perp.toFixed(2)} mm over ${ov.toFixed(1)} mm at (${mx.toFixed(1)}, ${my.toFixed(1)}) mm: ` +
                  `two parallel cut rules run close together. This is a measurement, not a rule: no published bridge width is held ` +
                  `here, so nothing fails for it. If the bridge looks too thin to you, widen the gap or join the rules.`;
                dieboardIssues.push({ x: mx, y: my, detail });
                allIssues.push({
                  checkId: 'dieboard-safety',
                  severity: 'info',
                  kind: 'dieboard-tight-bridge',
                  x: mx,
                  y: my,
                  detail,
                  gapMM: Number(perp.toFixed(2)),
                });
              }
            }
          }
        }
      }
      // 4c. Sub-3 mm convergence between two separate cut rules: a flap edge running up against a wall
      // edge. The knife pinches at the tip and the waste sliver between the two rules cannot be stripped.
      // 3.0 mm is the stripping rule; anything tighter than 1.8 mm is a knife bridge that can snap.
      if (!sharedVertex && a.len >= 1.2 && b.len >= 1.2 && a.pathIndex !== b.pathIndex) {
        const ux1 = (a.p2.x - a.p1.x) / a.len;
        const uy1 = (a.p2.y - a.p1.y) / a.len;
        const ux2 = (b.p2.x - b.p1.x) / b.len;
        const uy2 = (b.p2.y - b.p1.y) / b.len;
        const crossAB = Math.abs(ux1 * uy2 - uy1 * ux2);
        const dotAB = Math.abs(ux1 * ux2 + uy1 * uy2);
        const devDeg = (Math.atan2(crossAB, dotAB) * 180) / Math.PI;
        if (devDeg <= 25) {
          const ptSegDist = (px: number, py: number, q1: Point, q2: Point): number => {
            const dx = q2.x - q1.x;
            const dy = q2.y - q1.y;
            const l2 = dx * dx + dy * dy;
            if (l2 < 1e-9) return Math.hypot(px - q1.x, py - q1.y);
            const t = Math.max(0, Math.min(1, ((px - q1.x) * dx + (py - q1.y) * dy) / l2));
            return Math.hypot(px - (q1.x + t * dx), py - (q1.y + t * dy));
          };
          const gap = Math.min(
            ptSegDist(a.p1.x, a.p1.y, b.p1, b.p2),
            ptSegDist(a.p2.x, a.p2.y, b.p1, b.p2),
            ptSegDist(b.p1.x, b.p1.y, a.p1, a.p2),
            ptSegDist(b.p2.x, b.p2.y, a.p1, a.p2)
          );
          const minEnd = Math.min(dist(a.p1, b.p1), dist(a.p1, b.p2), dist(a.p2, b.p1), dist(a.p2, b.p2));
          const pA = (b.p1.x - a.p1.x) * ux1 + (b.p1.y - a.p1.y) * uy1;
          const pB = (b.p2.x - a.p1.x) * ux1 + (b.p2.y - a.p1.y) * uy1;
          const ov = Math.min(a.len, Math.max(pA, pB)) - Math.max(0, Math.min(pA, pB));
          const convergesAtVertex = minEnd < 3.0;
          const runsAlongside = ov >= 2.0 && gap < 3.0;
          const endPairs: [Point, Point, number][] = [
            [a.p1, b.p1, dist(a.p1, b.p1)],
            [a.p1, b.p2, dist(a.p1, b.p2)],
            [a.p2, b.p1, dist(a.p2, b.p1)],
            [a.p2, b.p2, dist(a.p2, b.p2)],
          ];
          endPairs.sort((x, y) => x[2] - y[2]);
          const joinedByRule = spanIsDrawn(endPairs[0][0], endPairs[0][1]);
          if (!joinedByRule && gap > 0.15 && gap < 3.0 && (convergesAtVertex || runsAlongside)) {
            const mx = (a.p1.x + a.p2.x + b.p1.x + b.p2.x) * 0.25;
            const my = (a.p1.y + a.p2.y + b.p1.y + b.p2.y) * 0.25;
            if (!hasIssueNear('dieboard-tight-vgap', mx, my, 3.0)) {
              tightVgapCount++;
              if (gap < minVgapMM) minVgapMM = gap;
              if (gap < 1.8) tightVgapBelowBridgeFloor++;
              const detail =
                'Gap of ' + gap.toFixed(2) + ' mm between two cut rules at ' + devDeg.toFixed(1) + '° at (' +
                mx.toFixed(1) + ', ' + my.toFixed(1) + ') mm: the waste sliver between them. This is a measurement, ' +
                'not a rule: no published stripping width is held here, so nothing fails for it. If the sliver looks ' +
                'too thin to strip, widen the gap or join the two rules.';
              dieboardIssues.push({ x: mx, y: my, detail });
              allIssues.push({
                checkId: 'dieboard-safety',
                // INFORMATION, NOT A FAILURE (Mido, 2026-12-22, through main). The 3 mm is ours: the 20 December rule
                // register states in its own summary that none of Marbach, Esko or Heidelberg publishes a default
                // bridge width or clearance, and that their "nick" (0.15-0.60 mm inside a knife line) is a different
                // thing from our 3 mm, which is a distance between two separate pieces or a stripping isolation. An
                // uncited number does not fail a drawing; it is reported with its measurement.
                kind: 'dieboard-tight-vgap',
                // THE SEVERITY IS DATA, NOT PAINT (main, 2026-12-26). The panel called this INFO while the row still
                // said warn, so any report or export built from the data read a warning on a drawing the screen called
                // clean. A number with no source is information in the data too.
                severity: 'info',
                x: mx,
                y: my,
                detail,
              });
            }
          }
        }
      }

    }
  }

  evaluated['crease-association'] = associatedCreaseEnds + unassociatedCreaseEnds;
  const creaseAssocStatus: 'pass' | 'warn' | 'fail' =
    floatingCreaseComponents > 0
      ? 'fail'
      : unassociatedCreaseEnds > 0
        ? 'warn'
        : 'pass';

  // A CUT CROSSING A CREASE IS NOT A DEFECT (Mido, 2026-12-26, through main, from the EngView reference).
  // EngView has no "cut-crease" line type among the 709 topics in its help, and its own standard drawings cross:
  // drawing 0218 names the intersection points. In manufacture the die maker breaks the path at the crossing. So
  // cutCreaseCrossings is COUNTED AND REPORTED, never a fail, and it enters no counter. It used to sit in this
  // condition and turn the whole check red on a drawing that is ordinary practice.
  // A CUT OUTLINE IS CLOSED RINGS WITH NO BRANCHING (main, 2026-12-26). A cut segment that ends on another cut
  // segment's interior leaves a T where a knife path has a vertex. It is counted here because no other check looks
  // for it: a drawing can pass every rule in this file and still carry four branches (the reference checker does).
  const cutLineEnds: Array<{ x: number; y: number }> = [];
  for (const e of cutEdges) { if (!e.isArc) { cutLineEnds.push(e.p1, e.p2); } }
  let cutBranchCount = 0;
  for (const e of cutEdges) {
    if (e.isArc) continue;
    const dx = e.p2.x - e.p1.x;
    const dy = e.p2.y - e.p1.y;
    const L2 = dx * dx + dy * dy;
    if (L2 < 1e-9) continue;
    const L = Math.sqrt(L2);
    for (const q of cutLineEnds) {
      const t = ((q.x - e.p1.x) * dx + (q.y - e.p1.y) * dy) / L2;
      if (t * L <= SNAP_TOL || (1 - t) * L <= SNAP_TOL) continue;
      const px = e.p1.x + t * dx;
      const py = e.p1.y + t * dy;
      if (Math.hypot(q.x - px, q.y - py) > SNAP_TOL) continue;
      if (hasIssueNear('cut-outline-branch', px, py, 0.6)) continue;
      cutBranchCount++;
      allIssues.push({
        checkId: 'no-overlaps',
        severity: 'fail',
        kind: 'cut-outline-branch',
        x: px,
        y: py,
        detail: `The cut outline has a branch at (${px.toFixed(2)}, ${py.toFixed(2)}) mm: a rule ends on the interior of another rule, so the outline is a T where a knife path is a vertex. Split the long rule at this point, or end the short one on a corner.`,
      });
    }
  }

  const overlapStatus: 'pass' | 'warn' | 'fail' =
    cutCutOverlaps > 0 || cutCutCrossings > 0 || cutCreaseOverlaps > 0 || cutBranchCount > 0
      ? 'fail'
      : creaseCreaseOverlaps > 0 || creaseEndsOnCut > 0
        ? 'warn'
        : 'pass';

  // THIS CHECK NO LONGER FAILS ANYTHING (Mido, 2026-12-22, through main). Its three numbers - the 26 degree angle, the
  // 1.8 mm bridge and the 3 mm gap - are all ours: the 20 December register carries no angle figure at all and says in
  // its own summary that no bridge or clearance width is published by any of the three companies. What does fail, and
  // stays failing, is the part-contact rule, which is his own words of 16 December: zero distance only for two pieces on
  // the same line, never for a curve, otherwise share the line or keep 3 mm. That is a separate check with its own
  // status, so a pocket measurement and a contact rule are never mixed into one line.
  // AND ITS THREE NUMBERS STOPPED BEING A GATE AT ALL (main, 2026-12-26, after Mido's ruling that red is only for
  // input that violates a standard). They are ours, the register publishes no bridge or clearance width, and a 2d
  // inset between two edges of the SAME piece - the rim-panel inset this family carries from its own file - is not a
  // bridge between two pieces. So this check reports and never colours: status is always 'pass', the three counts are
  // printed as information, and nothing here holds the badge down or stops an export.
  const dieboardStatus: 'pass' | 'warn' | 'fail' = 'pass';

  // THE PIECES NOTHING DECLARES, COUNTED FOR THE ROW (main, 2026-12-20): a red line has to show every number that
  // decided it, and "1 refusal · 3 pieces" does not say how many of those pieces carry no part tag.
  const undeclaredPieceCount = Math.max(
    0,
    pieceInfos.filter((pi) => (pi.features ?? []).length === 0).length - multiPiecePieces - piecesByPart.size
  );
  const checks: GeometryVerificationCheck[] = [
    {
      id: 'closed-loop',
      title: 'Closed Outer Loop & Segment Sum',
      status: closedLoopStatus,
      summary:
        closedLoopStatus === 'pass'
          ? `${closedLoopCount}/${islands.length} piece perimeter loop(s) closed cleanly (ΣΔv ≤ ${maxClosureErrorMM.toFixed(2)} mm)${intentionalSlitEndpoints > 0 ? ` · ${intentionalSlitEndpoints} internal slit end(s)` : ''}.`
          : `Not verified: ${islands.length - closedLoopCount} unclosed loop(s), ${openOuterEndpoints} open outer endpoint(s). This check needs a closed ring per piece, and the drawing's own declared dashes, slots and separate pieces are not yet readable by it, so it cannot tell a broken outline from a designed one.`,
      // THE METRIC MUST CARRY THE NUMBER THAT DECIDED THE VERDICT (main, 2026-12-20). It used to read "3/3 closed · err
      // 0.00 mm" beside a FAIL, because the status also counts open outer endpoints and loop issues, and neither was
      // shown. A red row that hides its own input is a row he cannot check.
      metric:
        `${closedLoopCount}/${islands.length} closed · err ${Number.isFinite(maxClosureErrorMM) ? maxClosureErrorMM.toFixed(2) : '∞'} mm` +
        (openOuterEndpoints > 0 ? ` · ${openOuterEndpoints} open end(s)` : '') +
        (loopIssues.length > 0 ? ` · ${loopIssues.length} issue(s)` : '') +
        (intentionalSlitEndpoints > 0 ? ` · ${intentionalSlitEndpoints} intentional slit end(s)` : ''),
      issues: loopIssues,
    },
    {
      id: 'outline-connectivity',
      title: 'One Cut Outline · Every Other Piece Declared',
      // Same rule as the loop check above: this one counts pieces and declared features, and it cannot yet read every
      // generator's declaration, so its failures are UNVERIFIED rather than proven. Yellow with the reason, not red.
      status: outlineFailCount > 0 ? 'warn' : 'pass',
      summary:
        outlineFailCount > 0
          ? `The cut outline is not one piece: ${outlineFailCount} refusal(s) across ${pieceInfos.length} cut piece(s). ${pieceInfos.map(pieceText).join('; ')}.`
          : `One outline per part across ${pieceInfos.length} cut piece(s)${declaredFeatureCount > 0 ? `, ${declaredFeatureCount} declared feature(s) inside it` : ''}.`,
      metric:
        (outlineFailCount > 0
          ? `${outlineFailCount} refusal(s) · ${pieceInfos.length} piece(s)`
          : `1 outline · ${pieceInfos.length - 1} feature(s)`) +
        (undeclaredPieceCount > 0 ? ` · ${undeclaredPieceCount} undeclared` : ''),
      issues: outlineIssues,
    },
    {
      id: 'crease-association',
      title: 'Crease-to-Cut Association',
      status: creaseAssocStatus,
      summary:
        creaseAssocStatus === 'pass'
          ? `All ${associatedCreaseEnds} crease endpoints anchored to cut boundaries or fold nodes with zero floating creases.`
          : `${floatingCreaseComponents} floating crease group(s), ${unassociatedCreaseEnds} unanchored end(s), ${creaseCutCrossings} cut-crossing(s).`,
      metric: `${associatedCreaseEnds}/${associatedCreaseEnds + unassociatedCreaseEnds} anchored`,
      issues: creaseIssues,
    },
    {
      id: 'no-overlaps',
      title: 'Zero Overlapping / Crossing Die Rules',
      status: overlapStatus,
      summary:
        overlapStatus === 'pass'
          ? `No cut-on-cut crossings, collinear cut overlaps, cut-on-crease, or duplicate crease overlaps detected across ${cutEdges.length + creaseEdges.length} segments.`
          : `Detected ${cutCutCrossings} cut-cut crossing(s), ${cutCutOverlaps} cut-cut overlap(s), ${cutCreaseOverlaps} cut-crease overlap(s), and ${creaseCreaseOverlaps} duplicate crease overlap(s).` +
            (cutCreaseCrossings > 0 ? ` Information only: ${cutCreaseCrossings} cut-through-crease crossing(s) - the die maker breaks the path at the crossing.` : '') +
            (cutBranchCount > 0 ? ` The cut outline branches at ${cutBranchCount} point(s): a rule ends on the interior of another rule, so the outline is a T where a knife path is a vertex.` : ''),
      metric: `${cutCutCrossings + cutCutOverlaps + cutCreaseOverlaps + creaseCreaseOverlaps} conflict(s)${cutBranchCount > 0 ? ` · ${cutBranchCount} branch(es)` : ''}${cutCreaseCrossings > 0 ? ` · ${cutCreaseCrossings} cut-through-crease (note, not a fault)` : ''}${creaseEndsOnCut > 0 ? ` · ${creaseEndsOnCut} crease end(s) on a cut (note)` : ''}`,
      issues: overlapIssues,
    },
    {
      id: 'dieboard-safety',
      title: 'Dieboard Knife Angles & Bridges (our numbers)',
      status: dieboardStatus,
      summary:
        `Measured across ${straightCuts.length} straight cut rules: ${acuteAngleCount} sharp cut point(s)` +
        (acuteAngleCount > 0 ? ` (tightest ${minAcuteDeg.toFixed(1)}°)` : '') +
        `, ${tightBridgeCount} narrow bridge(s) and ${tightVgapCount} close parallel rule(s)` +
        (tightVgapCount > 0 ? ` (tightest ${minVgapMM.toFixed(2)} mm)` : '') +
        `. These are measurements, not rules: the angle, the 1.8 mm bridge and the 3 mm gap are all ours and no ` +
        `published width is held here. An inset between two edges of the same piece is not a bridge between pieces.`,
      metric:
        `${acuteAngleCount} angle · ${tightBridgeCount} bridge · ${tightVgapCount} close rule(s) (information)`,
      issues: dieboardIssues,
    },
  ];

  // =========================================================================
  // CHECK 5: A DOUBLED KNIFE LINE INSIDE ONE BLANK
  // =========================================================================
  // THE CONTACT RULE LEFT THE BOX VERIFIER (Mido, 2026-12-22, 216298870). How close two parts may come - zero only on a
  // shared line, never for a curve, otherwise 3 mm - is a rule about laying boxes out on a forme, not about one box's
  // drawing. He confirmed the other half of it the same day (216313748): inside one box, two lines on the same line are
  // ONE knife, allowed and ordinary, and the box verifier must not call them contact or an error. So the curve and
  // contact findings are no longer produced here at all; the rule is implemented where imposition places two pieces.
  // What stays is the doubled knife line, which is not a contact rule: it is the same cut written twice, which his own
  // 21062004 carries and which we report to him as a fault in his master.
  const contact = checkPartContact(classified.paths);
  contact.findings = contact.findings.filter((f) => f.kind === 'duplicate-line');
  evaluated['part-contact'] = contact.compared;
  const contactErrors = contact.findings.filter((f) => f.severity === 'error').length;
  const contactWarns = contact.findings.filter((f) => f.severity === 'warning').length;
  const contactStatus: 'pass' | 'warn' | 'fail' = contactErrors > 0 ? 'fail' : contactWarns > 0 ? 'warn' : 'pass';
  for (const f of contact.findings) {
    allIssues.push({
      checkId: 'part-contact',
      severity: f.severity === 'error' ? 'fail' : 'warn',
      kind: f.kind === 'duplicate-line' ? 'part-duplicate-line' : f.kind === 'curve-contact' ? 'part-curve-contact' : 'part-contact',
      x: f.at.x,
      y: f.at.y,
      detail: f.pair,
    });
  }
  checks.push({
    id: 'part-contact',
    title: 'Doubled Knife Line (one cut written twice)',
    status: contactStatus,
    summary:
      contactStatus === 'pass'
        ? `No cut or crease line is written twice across ${contact.compared} pair(s) compared. How close two separate parts may come is an imposition rule, checked where boxes are laid out on the forme.`
        : `${contactErrors + contactWarns} doubled line(s) across ${contact.compared} pair(s) compared: the same cut or crease written twice.`,
    metric: contactStatus === 'pass' ? 'no doubles' : `${contactErrors + contactWarns} finding(s)`,
    issues: contact.findings.map((f) => ({ x: f.at.x, y: f.at.y, detail: f.pair })),
  });

  // A blind check is a failed check. Anything that compared nothing says so, in the panel and in the
  // issue list, rather than inheriting a clean status from a loop that never ran.
  for (const c of checks) {
    if (evaluated[c.id] > 0) continue;
    // A family declared fold-free in the catalogue has no folds for a fold check to compare. That is
    // "not applicable", stated as such, and it is never shown as a pass. Any other family whose fold
    // check compared nothing still fails: a box that should fold and shows no folds is a defect.
    if (opts?.noCrease) {
      const why = `Not applicable: this family is declared fold-free (no creases in its flat), so this check has nothing to compare.`;
      c.status = 'n/a';
      c.summary = `${why} ${c.summary}`;
      c.metric = 'not applicable';
      continue;
    }
    // GREY, NOT RED (main, 2026-12-20, his decision). A check that compared nothing has verified nothing, but it has not
    // found a defect in the drawing either, and red is reserved for an input that breaks a rule. The sentence stays
    // exactly as it was; only the colour changes. It is never counted as a pass: the badge reports how many checks ran.
    const detail = `Not evaluated: this check compared nothing (0 comparisons), so it has verified nothing. A blind check is not a clean one.`;
    c.status = 'n/a';
    c.issues = [...c.issues, { x: 0, y: 0, detail }];
    c.summary = `${detail} ${c.summary}`;
    c.metric = '0 comparisons · not evaluated';
    allIssues.push({ checkId: c.id, severity: 'warn', kind: 'check-not-evaluated', x: 0, y: 0, detail });
  }

  const overallStatus: 'pass' | 'warn' | 'fail' = checks.some((c) => c.status === 'fail')
    ? 'fail'
    : checks.some((c) => c.status === 'warn')
      ? 'warn'
      : 'pass';

  const passPts = checks.reduce(
    (acc, c) => acc + (c.status === 'pass' ? 100 : c.status === 'warn' ? 60 : 0),
    0
  );
  const scorePct = Math.round(passPts / checks.length);

  stampBasis();
  return {
    overallStatus,
    scorePct,
    totalCutSegments: cutEdges.length,
    totalCreaseSegments: creaseEdges.length,
    closedLoopCount,
    islandCount: islands.length,
    maxClosureErrorMM: Number.isFinite(maxClosureErrorMM) ? maxClosureErrorMM : 0,
    openOuterEndpoints,
    intentionalSlitEndpoints,
    associatedCreaseEnds,
    unassociatedCreaseEnds,
    floatingCreaseComponents,
    creaseCutCrossings,
    creaseEndsOnCut,
    cutCutOverlaps,
    cutCutCrossings,
    cutCreaseOverlaps,
    creaseCreaseOverlaps,
    acuteAngleCount,
    tightBridgeCount,
    checks,
    issues: allIssues,
  };
}
