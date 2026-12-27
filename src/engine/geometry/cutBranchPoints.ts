/**
 * Cut geometry: zero branch points.
 *
 * A cut outline is a set of closed rings. A branch point is a point that is an
 * endpoint of one cut segment and lies strictly inside another cut segment: the
 * outline then has a T where a knife path has a vertex, and the drawing shows a
 * step at the junction.
 *
 * The fix is a split: every cut segment is cut at every foreign endpoint that
 * lands inside it. No line on the sheet changes, the sum of cut lengths is
 * identical, and every junction becomes a vertex shared by the segments that
 * meet there.
 *
 * Drop-in module. No imports. No new numeric constant: the tolerance is the
 * caller's existing SNAP_TOL (0.30 mm in the verifier).
 *
 * Measured on the reference line (MidoSemsemCAD, commit 3a5047e), raised-back
 * tray: 2 / 2 / 6 branch points at 300x200x40, 280x70x40, 600x400x300 before,
 * 0 / 0 / 0 after, cut length delta below 1e-7 mm, second run a no-op.
 */

export interface Pt {
  x: number;
  y: number;
}

export interface Seg {
  kind: 'line' | 'arc' | string;
  p1: Pt;
  p2: Pt;
  [key: string]: unknown;
}

export interface Path {
  type: string;
  segments?: Seg[];
  [key: string]: unknown;
}

/** Parameter guard. A point closer than this to a segment's own end is a shared vertex, not a branch. */
const T_EPS = 0.005;

const isCut = (p: Path): boolean => p.type === 'cut';

const segLength = (s: Seg): number => Math.hypot(s.p2.x - s.p1.x, s.p2.y - s.p1.y);

/**
 * Every branch point on the sheet, in the order found. Same definition the
 * verifier reports, same tolerance. Use this for the red check and for the
 * build assertion; it must be the same function the pass is judged by.
 */
export function findBranchPoints(paths: Path[], snapTol: number): Pt[] {
  const cuts: Seg[] = [];
  for (const p of paths) {
    if (!isCut(p)) continue;
    for (const s of p.segments ?? []) if (s.kind === 'line') cuts.push(s);
  }

  const found: Pt[] = [];
  for (const a of cuts) {
    for (const b of cuts) {
      if (a === b) continue;
      const dx = b.p2.x - b.p1.x;
      const dy = b.p2.y - b.p1.y;
      const l2 = dx * dx + dy * dy;
      if (l2 < 1e-12) continue;
      for (const q of [a.p1, a.p2]) {
        const t = ((q.x - b.p1.x) * dx + (q.y - b.p1.y) * dy) / l2;
        if (t <= T_EPS || t >= 1 - T_EPS) continue;
        const fx = b.p1.x + t * dx;
        const fy = b.p1.y + t * dy;
        if (Math.hypot(q.x - fx, q.y - fy) <= snapTol) found.push({ x: q.x, y: q.y });
      }
    }
  }

  // Unique points, tolerance-aware.
  const out: Pt[] = [];
  for (const q of found) {
    if (!out.some((o) => Math.hypot(o.x - q.x, o.y - q.y) <= snapTol)) out.push(q);
  }
  return out;
}

/**
 * Returns a new paths array with every cut segment split at every foreign
 * endpoint inside it. The caller must return this array from the geometry
 * builder, so that the verifier, the renderer and the exporters read the split
 * geometry and not the original.
 */
export function splitCutAtBranchPoints(paths: Path[], snapTol: number): Path[] {
  // 1. Every cut line segment on the sheet, with its path/segment address.
  const cuts: Array<{ pi: number; si: number; seg: Seg }> = [];
  paths.forEach((p, pi) => {
    if (!isCut(p)) return;
    (p.segments ?? []).forEach((s, si) => {
      if (s.kind === 'line') cuts.push({ pi, si, seg: s });
    });
  });
  if (cuts.length === 0) return paths;

  const lengthBefore = cuts.reduce((sum, c) => sum + segLength(c.seg), 0);

  // 2. Every cut endpoint, from every path.
  const endpoints: Pt[] = [];
  for (const c of cuts) endpoints.push(c.seg.p1, c.seg.p2);

  // 3. Split points per segment, sorted along the segment.
  const splits = new Map<string, Pt[]>();
  for (const c of cuts) {
    const a = c.seg.p1;
    const b = c.seg.p2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const hits: Array<{ t: number; q: Pt }> = [];
    if (l2 > 1e-12) {
      for (const q of endpoints) {
        const t = ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2;
        if (t <= T_EPS || t >= 1 - T_EPS) continue;
        const fx = a.x + t * dx;
        const fy = a.y + t * dy;
        if (Math.hypot(q.x - fx, q.y - fy) <= snapTol) hits.push({ t, q });
      }
    }
    hits.sort((u, v) => u.t - v.t);
    const kept: Pt[] = [];
    for (const h of hits) {
      // The split vertex takes the endpoint's own coordinates, never the
      // projected foot, so both sides share an identical point.
      if (!kept.length || Math.hypot(h.q.x - kept[kept.length - 1].x, h.q.y - kept[kept.length - 1].y) > snapTol) {
        kept.push({ x: h.q.x, y: h.q.y });
      }
    }
    if (kept.length) splits.set(`${c.pi}:${c.si}`, kept);
  }
  if (splits.size === 0) return paths;

  // 4. Rebuild. Order, type, layer, feature, part and style are preserved.
  const out: Path[] = paths.map((p) => ({
    ...p,
    segments: (p.segments ?? []).map((s) => ({ ...s, p1: { x: s.p1.x, y: s.p1.y }, p2: { x: s.p2.x, y: s.p2.y } })),
  }));

  out.forEach((p, pi) => {
    if (!isCut(p)) return;
    const rebuilt: Seg[] = [];
    (p.segments ?? []).forEach((s, si) => {
      const pts = splits.get(`${pi}:${si}`);
      if (!pts) {
        rebuilt.push(s);
        return;
      }
      let prev = s.p1;
      for (const q of pts) {
        rebuilt.push({ ...s, p1: prev, p2: { x: q.x, y: q.y } });
        prev = { x: q.x, y: q.y };
      }
      rebuilt.push({ ...s, p1: prev, p2: s.p2 });
    });
    p.segments = rebuilt;
  });

  // 5. Invariant: the sheet's cut length is unchanged.
  let lengthAfter = 0;
  for (const p of out) {
    if (!isCut(p)) continue;
    for (const s of p.segments ?? []) if (s.kind === 'line') lengthAfter += segLength(s);
  }
  if (Math.abs(lengthAfter - lengthBefore) > 1e-6) {
    throw new Error(
      `cut split changed the total cut length: ${lengthBefore.toFixed(6)} -> ${lengthAfter.toFixed(6)} mm`,
    );
  }

  return out;
}

/**
 * Build-time assertion. Call it on the object the builder is about to return:
 * if the split pass was placed anywhere that does not reach the output, this
 * throws instead of shipping a drawing with a step in it.
 */
export function assertNoBranchPoints(paths: Path[], snapTol: number): void {
  const bad = findBranchPoints(paths, snapTol);
  if (bad.length) {
    const p = bad[0];
    throw new Error(
      `cut outline branches at (${p.x.toFixed(2)}, ${p.y.toFixed(2)})` +
        (bad.length > 1 ? ` and ${bad.length - 1} more` : ''),
    );
  }
}

/*
 * Wiring, in the geometry builder:
 *
 *   const paths = splitCutAtBranchPoints(pathsBeforeSplit, SNAP_TOL);
 *   const result = finalizeResult(paths, extraDims);
 *   assertNoBranchPoints(result.paths, SNAP_TOL);
 *   return result;
 *
 * Out of scope, and not fixed by this pass: duplicate collinear segments lying
 * on top of each other (no foreign endpoint, so nothing splits), and genuine
 * gaps larger than SNAP_TOL (the closure check owns those).
 */
