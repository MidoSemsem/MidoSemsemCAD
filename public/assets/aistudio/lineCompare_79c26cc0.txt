/**
 * THE ONE LINE COMPARATOR (2026-12-19, main's order).
 *
 * Two comparison functions measuring the same drawing is the same defect as two paths drawing the same drawing, and
 * tonight it cost a disputed count: the harness said 43 of 91, the real import path said 39, and the difference was
 * that one of them matched a cut line to a crease line because it never compared kinds. There is one comparator now,
 * here, and both the harness and the import path call it. The only thing allowed to differ between two runs is the
 * input.
 *
 * Rules, each with the case that put it here:
 *  - A segment has no direction. The file and the build may draw the same line from opposite ends; comparing endpoints
 *    in order counted those as misses whose nearest distance was exactly the line's own length.
 *  - A cut is not a crease. Matching across layers hides a real difference behind a line of another layer.
 *  - A zero-length entity is not geometry. His files carry a few, and no build can match a line of no length, so they
 *    are counted and named separately instead of inflating the denominator.
 *  - A line that only matches in reverse fails loudly rather than passing as a miss.
 */
export interface LineSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: string;
  name?: string;
}

export interface LineCompareResult {
  total: number;
  matched: number;
  degenerate: LineSeg[];
  missing: Array<{ name: string; kind: string; len: number; nearest: number | null; from: [number, number]; to: [number, number] }>;
  extra: number;
  worstError: number;
  offset: { dx: number; dy: number };
  byKind: Record<string, { matched: number; total: number }>;
}

const TOL = 0.05;
const len = (s: LineSeg) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
const dist = (a: LineSeg, b: LineSeg) =>
  Math.min(
    Math.max(Math.hypot(a.x1 - b.x1, a.y1 - b.y1), Math.hypot(a.x2 - b.x2, a.y2 - b.y2)),
    Math.max(Math.hypot(a.x1 - b.x2, a.y1 - b.y2), Math.hypot(a.x2 - b.x1, a.y2 - b.y1))
  );

export function compareLines(
  fileSegsAll: LineSeg[],
  builtSegs: LineSeg[],
  /**
   * THE REVERSE TELL ONLY MAKES SENSE WHEN THE SAME BOX IS BEING COMPARED. It caught a real comparator fault on
   * 2026-12-19, but it fires falsely the moment the build is deliberately resized: with A changed by 20, a 45-degree
   * chamfer 14.14 long has a nearest same-kind line exactly its own length away and the check threw on honest
   * geometry. The caller states whether the blanks agree; when they do not, a reverse-looking miss is a miss.
   */
  opts: { sameBlank?: boolean } = {}
): LineCompareResult {
  const degenerate = fileSegsAll.filter((s) => len(s) < 0.01);
  const fileSegs = fileSegsAll.filter((s) => len(s) >= 0.01);
  const minOf = (segs: LineSeg[], k: 'x' | 'y') => Math.min(...segs.flatMap((s) => [k === 'x' ? s.x1 : s.y1, k === 'x' ? s.x2 : s.y2]));
  const dx = fileSegs.length && builtSegs.length ? minOf(fileSegs, 'x') - minOf(builtSegs, 'x') : 0;
  const dy = fileSegs.length && builtSegs.length ? minOf(fileSegs, 'y') - minOf(builtSegs, 'y') : 0;
  const moved = builtSegs.map((s) => ({ ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy }));
  const used = new Set<number>();
  const byKind: Record<string, { matched: number; total: number }> = {};
  const missing: LineCompareResult['missing'] = [];
  let worst = 0;
  for (const f of fileSegs) {
    byKind[f.kind] = byKind[f.kind] ?? { matched: 0, total: 0 };
    byKind[f.kind].total++;
    let best = Infinity;
    let bi = -1;
    moved.forEach((b, i) => {
      if (used.has(i) || b.kind !== f.kind) return;
      const d = dist(f, b);
      if (d < best) {
        best = d;
        bi = i;
      }
    });
    const ownLen = len(f);
    if ((opts.sameBlank ?? true) && best > TOL && Math.abs(best - ownLen) <= 0.02 && ownLen > 5) {
      throw new Error(
        `segment ${f.name ?? '?'} matched only in reverse (nearest ${best.toFixed(2)} equals its own length ${ownLen.toFixed(2)}) - the comparator is comparing endpoints in order again`
      );
    }
    if (bi >= 0 && best <= TOL) {
      used.add(bi);
      byKind[f.kind].matched++;
      if (best > worst) worst = best;
    } else {
      missing.push({
        name: f.name ?? '?',
        kind: f.kind,
        len: +ownLen.toFixed(2),
        nearest: Number.isFinite(best) ? +best.toFixed(2) : null,
        from: [+f.x1.toFixed(2), +f.y1.toFixed(2)],
        to: [+f.x2.toFixed(2), +f.y2.toFixed(2)],
      });
    }
  }
  return { total: fileSegs.length, matched: used.size, degenerate, missing, extra: moved.length - used.size, worstError: worst, offset: { dx, dy }, byKind };
}

/** Every segment of a build result, with the layer the path carries. */
export function buildSegments(paths: Array<{ type?: string; segments?: Array<{ p1?: { x: number; y: number }; p2?: { x: number; y: number } }> }>): LineSeg[] {
  const out: LineSeg[] = [];
  for (const p of paths ?? []) {
    for (const g of p.segments ?? []) {
      if (!g.p1 || !g.p2) continue;
      out.push({ x1: g.p1.x, y1: g.p1.y, x2: g.p2.x, y2: g.p2.y, kind: String(p.type ?? '') });
    }
  }
  return out;
}

/** Every entity of a read .evd, with its layer. */
export function fileSegments(info: { entities?: Array<Record<string, unknown>> }): LineSeg[] {
  return (info.entities ?? []).map((e) => ({
    x1: Number(e.x1),
    y1: Number(e.y1),
    x2: Number(e.x2),
    y2: Number(e.y2),
    kind: String(e.type),
    name: String(e.name ?? '?'),
  }));
}
