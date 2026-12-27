/**
 * THE OUTLINE POLYGON, APPLIED WHEREVER A DRAWING IS MADE (C-324, 2026-12-19 12:35).
 *
 * The polygon was applied only inside buildFromEvdTable, which only the IMPORT path calls. So a file opened with his
 * outline and then edited lost it: the studio redraws through computeDieLine, and the outline went back to the builder's
 * rectangle - the crash lock's step, the tapered bottom and the glue flap's chamfered ends all gone at the first edit.
 * This is the one function both paths call, so the outline is his at import and stays his after every edit.
 *
 * The rule for what the polygon replaces, unchanged from the import path: the outline is the largest JOINED cut component
 * (segments grouped by shared endpoints); that component is dropped and the polygon is added as one closed cut path. Every
 * other cut component - the dust flap, the lock's reliefs - is left exactly as built, and no path of type 'crease' or
 * 'glueMark' is touched.
 */
import { buildOutlinePolygon } from './outlinePolygon';

export interface ApplyOutlineResult {
  paths: any[];
  used: boolean;
  note: string;
}

export function applyOutlinePolygon(
  paths: any[],
  values: Record<string, number>,
  boxType: string | null | undefined,
  frame?: { widthMM: number; heightMM: number }
): ApplyOutlineResult {
  const type = boxType === 'crash-lock' ? 'crash-lock' : boxType === 'crash-center' ? 'crash-center' : '';
  if (!type) return { paths, used: false, note: 'outline: no placement for this type' };
  try {
    const allX: number[] = [];
    const allY: number[] = [];
    for (const pth of paths) for (const sg of pth?.segments ?? []) for (const q of [sg?.p1, sg?.p2]) {
      if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
      allX.push(q.x); allY.push(q.y);
    }
    if (!allX.length) return { paths, used: false, note: 'outline: no geometry to measure' };
    const bx = Math.min(...allX), by = Math.min(...allY);
    const spanW = Math.max(...allX) - bx;
    // THE BOTTOM FLAP IS MEASURED FROM THE DRAWING, NOT FIXED AT 40 (C-331, 2026-12-19 13:46). It was 40 on every
    // crash-lock file read at its own size, so 40 looked like a constant. It is not: on 3C-CrashLock, changing B from 60
    // to 70 moves his panel-bottom fold from y 69.76 to 74.76 while the origin stays at 29.76 - his bottom flap becomes
    // 45. The polygon kept using 40, so its rows sat 5 mm below his folds and its knife crossed a crease (4 places at
    // B+10). The bottom flap is the distance from the drawing's bottom edge to its lowest full-width horizontal fold.
    let bottomFlapMM = 40.0;
    let bottomFlapFrom = 'stated default 40.00 (no full-width horizontal fold found)';
    {
      const rows = new Map<string, number>();
      for (const pth of paths) {
        if (pth?.type !== 'crease') continue;
        for (const sg of pth?.segments ?? []) {
          if (!sg?.p1 || !sg?.p2) continue;
          if (Math.abs(sg.p1.y - sg.p2.y) > 0.01) continue;
          const len = Math.abs(sg.p2.x - sg.p1.x);
          // A FOLD IS NOT ONE SEGMENT: his fold at y 69.76 is drawn as 58.5 + 1.9 + 58.0 + 1.9 + 88.0 + 89.0 with the
          // lock's reliefs between the pieces, so the row's total is what says it spans the net, not any single piece.
          const key = sg.p1.y.toFixed(2);
          rows.set(key, (rows.get(key) ?? 0) + len);
        }
      }
      const above = [...rows.keys()].map(Number).filter((y) => y > by + 0.01).sort((a, b) => a - b);
      if (above.length) { bottomFlapMM = above[0] - by; bottomFlapFrom = `measured from his lowest full-width fold at y ${above[0].toFixed(2)}`; }
    }
    const polygon = buildOutlinePolygon({
      values,
      origin: { x: bx, y: by },
      frame: frame ? { width: frame.widthMM, height: frame.heightMM } : { width: Math.max(...allX) - bx, height: Math.max(...allY) - by },
      type,
      bottomFlapMM,
      unresolved: { tabOffsetMM: 3.10, tabFlatMM: 18.00, vRiseMM: 26.86 },
    });
    if (polygon.gapMM > 0.01) return { paths, used: false, note: `outline: the polygon does not close (gap ${polygon.gapMM.toFixed(2)} mm)` };
    const poly = polygon.points;
    const segsAll: Array<{ p1: any; p2: any; owner: number; idx: number }> = [];
    paths.forEach((pth: any, pi: number) => {
      if (pth?.type !== 'cut') return;
      (pth?.segments ?? []).forEach((sg: any, si: number) => segsAll.push({ p1: sg.p1, p2: sg.p2, owner: pi, idx: si }));
    });
    const key = (q: any) => `${q.x.toFixed(2)},${q.y.toFixed(2)}`;
    const parent = segsAll.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const byPoint = new Map<string, number>();
    segsAll.forEach((sg, i) => {
      for (const q of [sg.p1, sg.p2]) {
        const k = key(q);
        const j = byPoint.get(k);
        if (j === undefined) byPoint.set(k, i); else parent[find(i)] = find(j);
      }
    });
    const compLen = new Map<number, number>();
    segsAll.forEach((sg, i) => {
      const r = find(i);
      compLen.set(r, (compLen.get(r) ?? 0) + Math.hypot(sg.p2.x - sg.p1.x, sg.p2.y - sg.p1.y));
    });
    let outlineComp = -1, best = -1;
    for (const [r, L] of compLen) if (L > best) { best = L; outlineComp = r; }
    const dropByOwner = new Map<number, Set<number>>();
    segsAll.forEach((sg, i) => {
      if (find(i) !== outlineComp) return;
      if (!dropByOwner.has(sg.owner)) dropByOwner.set(sg.owner, new Set());
      dropByOwner.get(sg.owner)!.add(sg.idx);
    });
    let dropped = 0;
    const kept: any[] = [];
    paths.forEach((pth: any, pi: number) => {
      const drop = dropByOwner.get(pi);
      if (!drop) { kept.push(pth); return; }
      const segs = (pth?.segments ?? []).filter((_: any, si: number) => { if (drop.has(si)) { dropped++; return false; } return true; });
      if (segs.length) kept.push({ ...pth, segments: segs });
    });
    const outlinePath = {
      type: 'cut',
      isGlueFlap: false,
      segments: poly.slice(0, -1).map((pt, i) => ({ kind: 'line', type: 'cut', p1: { x: pt.x, y: pt.y }, p2: { x: poly[i + 1].x, y: poly[i + 1].y } })),
    };
    return {
      paths: [...kept, outlinePath],
      used: true,
      note: `Outline from his own cuts: ${poly.length - 1} edges, ${polygon.lengthMM.toFixed(2)} mm, ${dropped} built cut segment(s) replaced; bottom flap ${bottomFlapMM.toFixed(2)} ${bottomFlapFrom}.`,
    };
  } catch (err) {
    return { paths, used: false, note: `Outline polygon not used: ${err instanceof Error ? err.message : String(err)}` };
  }
}
