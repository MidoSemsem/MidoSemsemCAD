/**
 * ONE ORIGIN FOR EVERY DRAWING (main, 2026-12-14 13:48).
 *
 * A drawing's datum is the lower-left corner of its own blank: minX and minY over everything drawn become 0 and 0. It is defined
 * here and nowhere else, so the renderer, the exporter and every check read the same numbers, and so our coordinates and his
 * file's coordinates are the same numbers instead of differing by a constant.
 *
 * Measured before this existed, on raised-back-489x387-ffe97fae.evd: our ten vertical creases sat exactly 95.00 mm left of his and
 * our twelve horizontal lines exactly 93.50 mm below his, every one of them, with the same blank 489.00 x 387.00. That is a datum,
 * not a shape difference. His file starts at 0, 0.
 *
 * Nothing else about the drawing changes: every segment moves by the same vector, so lengths, angles, folds and the blank's size
 * are untouched. An arc's centre moves with its endpoints and its radius is not touched.
 */
import type { ComputedDieLine, GeometrySegment, PolyPath } from '../../types/dieline';

function segmentExtent(seg: GeometrySegment, xs: number[], ys: number[]): void {
  xs.push(seg.p1.x, seg.p2.x);
  ys.push(seg.p1.y, seg.p2.y);
  if (seg.kind === 'arc') {
    const arc = seg as any;
    xs.push(arc.cx - arc.r, arc.cx + arc.r);
    ys.push(arc.cy - arc.r, arc.cy + arc.r);
  }
}

function translateSegment(seg: GeometrySegment, dx: number, dy: number): GeometrySegment {
  const out = { ...seg, p1: { x: seg.p1.x + dx, y: seg.p1.y + dy }, p2: { x: seg.p2.x + dx, y: seg.p2.y + dy } } as any;
  if (seg.kind === 'arc') {
    out.cx = (seg as any).cx + dx;
    out.cy = (seg as any).cy + dy;
  }
  return out as GeometrySegment;
}

/** The datum this drawing would be moved by: the vector that puts its lower-left corner on 0, 0. */
export function blankOriginShift(result: ComputedDieLine): { dx: number; dy: number } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const path of result.paths ?? []) for (const seg of path.segments ?? []) segmentExtent(seg, xs, ys);
  if (xs.length === 0) return { dx: 0, dy: 0 };
  return { dx: -Math.min(...xs), dy: -Math.min(...ys) };
}

/** The same drawing, moved so its blank's lower-left corner is the origin. Returns the result untouched when it already is. */
export function normaliseToBlankOrigin(result: ComputedDieLine): ComputedDieLine {
  const { dx, dy } = blankOriginShift(result);
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return result;
  const paths: PolyPath[] = (result.paths ?? []).map((path) => ({
    ...path,
    segments: (path.segments ?? []).map((seg) => translateSegment(seg, dx, dy)),
  }));
  const moved: ComputedDieLine = { ...result, paths };
  // A computed result can carry its own bounds; move them with the geometry rather than leaving two frames in one object.
  const anyMoved = moved as any;
  if (anyMoved.bounds && typeof anyMoved.bounds.minX === 'number') {
    const b = anyMoved.bounds;
    anyMoved.bounds = {
      ...b,
      minX: b.minX + dx,
      minY: b.minY + dy,
      maxX: b.maxX + dx,
      maxY: b.maxY + dy,
    };
  }
  return moved;
}
