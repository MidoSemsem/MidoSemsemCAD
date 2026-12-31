/**
 * Build A Active Families, Orange-Line Score Converter, and In-Engine Collinear Cut/Crease Deduplication.
 *
 * TypeScript source-of-truth interface mirroring unpacked/buildAFamilies.js:
 *  - 15 Build A active families ported into the unified library (plus 25050835 in unpacked/tray25050835.js)
 *  - Orange Line Fix: converts edge score lines from orange glueMark to green crease (default) or perf teeth
 *  - In-Engine Collinear Cut/Crease Deduplication with keptAsCut / keptAsCrease reporting
 */

import type { BoxType, ScoreLineType } from '../../../types/dieline';

export const BUILD_A_ACTIVE_FAMILY_IDS: readonly BoxType[] = [
  'sleeve-band',
  'lock-tray-5',
  'walls-lock-tray',
  'ngon-body',
  'drawer-box',
  '02212312',
  '25050835',
  '25071205',
  'meal-box-2',
  'tart-tray',
  'burger-double-face',
  'carrying-box',
  'ice-cream-box',
  'aquafit',
  'seal-glued',
  'detergent',
] as const;

export interface Segment2D {
  kind: 'line' | 'arc';
  type: 'cut' | 'crease' | 'perf' | 'glueMark' | string;
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  perf?: number;
}

export interface Path2DLike {
  type: string;
  closed?: boolean;
  piece?: string;
  part?: string;
  feature?: string;
  segments: Segment2D[];
}

export interface DedupSegmentRecord {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface DedupReport {
  keptAsCrease: DedupSegmentRecord[];
  keptAsCut: DedupSegmentRecord[];
}

/** Resolve Orange-Line Fix score mode: 'crease' (green, default) or 'perf' (alternating cut/crease teeth). */
export function resolveScoreLineMode(raw?: { scoreLineType?: ScoreLineType | string }): 'crease' | 'perf' {
  const m = String(raw?.scoreLineType || 'crease').toLowerCase();
  return m.startsWith('perf') ? 'perf' : 'crease';
}

let scorePerfSeq = 0;

/**
 * Emit edge score line paths for 02212312 and 25050835.
 * Replaces orange glueMark with full-length green crease (default) or alternating perf teeth.
 */
export function buildScoreLinePaths(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  mode: 'crease' | 'perf',
  pitch?: number,
  piece?: string,
): Path2DLike[] {
  const one: Segment2D[] = [{ kind: 'line', type: 'crease', p1: { x: p1.x, y: p1.y }, p2: { x: p2.x, y: p2.y } }];
  if (mode !== 'perf') {
    return [{ type: 'crease', closed: false, piece, part: piece, feature: 'edgeScore', segments: one }];
  }
  const d = Number(pitch) > 0 ? Number(pitch) : 3;
  const L = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (L < 2 * d) {
    return [{ type: 'crease', closed: false, piece, part: piece, feature: 'edgeScore', segments: one }];
  }
  const ux = (p2.x - p1.x) / L;
  const uy = (p2.y - p1.y) / L;
  const tag = ++scorePerfSeq;
  const out: Path2DLike[] = [];
  let n = 0;
  for (let t = 0; t < L - 1e-9; t += d) {
    const q = Math.min(d, L - t);
    if (q <= 0.5) continue;
    const ty = n % 2 === 0 ? 'cut' : 'crease';
    out.push({
      type: ty,
      closed: false,
      piece,
      part: piece,
      feature: 'edgeScore',
      segments: [
        {
          kind: 'line',
          type: ty,
          p1: { x: p1.x + ux * t, y: p1.y + uy * t },
          p2: { x: p1.x + ux * (t + q), y: p1.y + uy * (t + q) },
          perf: tag,
        },
      ],
    });
    n++;
  }
  return out;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const segKey = (x1: number, y1: number, x2: number, y2: number) => {
  const a = `${r2(x1)},${r2(y1)}`;
  const b = `${r2(x2)},${r2(y2)}`;
  return a < b ? `${a}|${b}` : `${b}|${a}`;
};

/**
 * In-engine collinear duplicate cut/crease deduplication (ported from Build A `nE`).
 * Resolves exact overlapping cut + crease pairs directly inside geometry generation
 * and returns a structured `{ keptAsCut, keptAsCrease }` report.
 */
export function dedupOverlappingCutCrease<T extends { paths?: Path2DLike[] }>(
  computed: T,
  opts?: { creaseWins?: DedupSegmentRecord[] },
): { computed: T; report: DedupReport } {
  const report: DedupReport = { keptAsCrease: [], keptAsCut: [] };
  const creaseWins = opts?.creaseWins ?? [];
  const isCreaseForced = (s: DedupSegmentRecord) =>
    creaseWins.some((w) => {
      const d1 = Math.hypot(s.x1 - w.x1, s.y1 - w.y1) + Math.hypot(s.x2 - w.x2, s.y2 - w.y2);
      const d2 = Math.hypot(s.x1 - w.x2, s.y1 - w.y2) + Math.hypot(s.x2 - w.x1, s.y2 - w.y1);
      return Math.min(d1, d2) <= 0.12;
    });

  const paths = computed.paths ?? [];
  const entries: Array<{ path: number; seg: number; type: string; s: DedupSegmentRecord }> = [];
  paths.forEach((p, pi) => {
    p.segments.forEach((seg, si) => {
      if (seg.kind === 'line' && (seg.type === 'cut' || seg.type === 'crease')) {
        entries.push({
          path: pi,
          seg: si,
          type: seg.type,
          s: { x1: seg.p1.x, y1: seg.p1.y, x2: seg.p2.x, y2: seg.p2.y },
        });
      }
    });
  });

  const byKey = new Map<string, typeof entries>();
  for (const e of entries) {
    const k = segKey(e.s.x1, e.s.y1, e.s.x2, e.s.y2);
    const list = byKey.get(k);
    if (list) list.push(e);
    else byKey.set(k, [e]);
  }

  const conflicts = [...byKey.values()].filter((group) => new Set(group.map((g) => g.type)).size > 1);
  if (!conflicts.length) return { computed, report };

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of paths) {
    for (const seg of p.segments) {
      if (seg.kind !== 'line') continue;
      for (const pt of [seg.p1, seg.p2]) {
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
    }
  }
  const touchesBoundary = (s: DedupSegmentRecord) => {
    const onEdge = (x: number, y: number) =>
      Math.abs(x - minX) <= 0.25 || Math.abs(x - maxX) <= 0.25 || Math.abs(y - minY) <= 0.25 || Math.abs(y - maxY) <= 0.25;
    return onEdge(s.x1, s.y1) || onEdge(s.x2, s.y2);
  };

  const toDrop = new Set<string>();
  for (const group of conflicts) {
    const seg = group[0].s;
    const keepCut = !isCreaseForced(seg) && touchesBoundary(seg);
    const dropType = keepCut ? 'crease' : 'cut';
    if (keepCut) report.keptAsCut.push(seg);
    else report.keptAsCrease.push(seg);
    for (const g of group) {
      if (g.type === dropType) toDrop.add(`${g.path}:${g.seg}`);
    }
  }

  if (!toDrop.size) return { computed, report };
  const nextPaths = paths
    .map((p, pi) => ({
      ...p,
      segments: p.segments.filter((_, si) => !toDrop.has(`${pi}:${si}`)),
    }))
    .filter((p) => p.segments.length > 0);

  return { computed: { ...computed, paths: nextPaths }, report };
}
