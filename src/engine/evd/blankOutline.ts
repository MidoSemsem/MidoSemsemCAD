/**
 * The blank's own size, as opposed to the size of everything the file puts on the cutting layer.
 *
 * A file can carry cut entities that are joined to nothing: a line left behind by an edit, a piece that was dragged
 * away from the blank, a pattern that belongs to another part. Measuring the frame over all of them reports a cut size
 * that is larger than the blank - on file-14053db5 it read 745.25 x 250.50 mm where the blank is 507.25 x 250.50 mm,
 * and the file's own parameters (L 150, Wss 157.5, H 50) add up to the smaller one.
 *
 * So the blank is the largest joined outline of cut entities, where joining means two ends within JOIN_TOL of each
 * other. A cubic Bezier record is an edge between its own two ends, because a curve is how an outline that looks open
 * closes: without them TB.evd chained into fourteen pieces and its largest was a 103 mm fragment, not the blank.
 *
 * Everything outside that outline is counted, and how far it reaches beyond the outline is measured in each direction,
 * so the reader can say why the frame is bigger than the blank instead of hiding either number.
 */
import type { EvdShape } from './evdGeometry';

export interface BlankOutline {
  /** Size of the largest joined outline, long side first, in millimetres. */
  width: number;
  height: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Cut entities in that outline, and how many cubic curves helped close it. */
  entities: number;
  curves: number;
  /** Cut entities that are not part of the outline, and how many separate groups they form. */
  looseEntities: number;
  looseGroups: number;
  /** The shape objects themselves, so a drawing can style them apart from the blank without re-deciding anything. */
  looseShapes: EvdShape[];
  /** How far the loose geometry reaches beyond the outline, in millimetres. Zero when it stays inside. */
  beyond: { left: number; right: number; below: number; above: number };
  /** The size of everything on the cutting layer, which is what the frame used to report. */
  allWidth: number;
  allHeight: number;
  /** False when the largest joined piece is less than half the frame: then it is not claimed as the blank. */
  reliable: boolean;
}

interface Edge {
  a: { x: number; y: number };
  b: { x: number; y: number };
  kind: 'cut' | 'curve';
}

const JOIN_TOL = 0.05;
/** The largest joined piece has to cover this much of the frame before it is called the blank. */
const MIN_SHARE = 0.5;

const isCut = (s: EvdShape): boolean =>
  (s.kind === 'line' || s.kind === 'arc') && (s.layer === 'Cutting' || s.layer === 'Perforating');

export function findBlankOutline(
  shapes: EvdShape[],
  beziers: { start: { x: number; y: number }; end: { x: number; y: number } }[] = []
): BlankOutline | null {
  const cut = shapes.filter(isCut);
  const edges: Edge[] = [
    ...cut.map((s) => ({ a: { x: s.x1, y: s.y1 }, b: { x: s.x2, y: s.y2 }, kind: 'cut' as const })),
    ...beziers.map((b) => ({ a: { ...b.start }, b: { ...b.end }, kind: 'curve' as const })),
  ];
  if (edges.length === 0) return null;

  const parent = edges.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  const touches = (p: { x: number; y: number }, q: { x: number; y: number }) =>
    Math.abs(p.x - q.x) <= JOIN_TOL && Math.abs(p.y - q.y) <= JOIN_TOL;
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const e = edges[i];
      const f = edges[j];
      if (touches(e.a, f.a) || touches(e.a, f.b) || touches(e.b, f.a) || touches(e.b, f.b)) join(i, j);
    }
  }

  const groups = new Map<number, number[]>();
  edges.forEach((_, i) => {
    const k = find(i);
    const g = groups.get(k);
    if (g) g.push(i);
    else groups.set(k, [i]);
  });
  const box = (idx: number[]) => {
    const xs = idx.flatMap((i) => [edges[i].a.x, edges[i].b.x]);
    const ys = idx.flatMap((i) => [edges[i].a.y, edges[i].b.y]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const area = (b: { x0: number; x1: number; y0: number; y1: number }) => (b.x1 - b.x0) * (b.y1 - b.y0);
  const ranked = [...groups.values()]
    .map((g) => ({ g, b: box(g) }))
    .sort((a, b) => area(b.b) - area(a.b) || b.g.length - a.g.length);

  const all = box(edges.map((_, i) => i));
  const main = ranked[0];
  const share = area(main.b) / Math.max(1e-9, area(all));
  const looseGroups = ranked.slice(1).length;
  const looseEntities = edges.length - main.g.length;

  const mainSet = new Set(main.g);
  const looseShapes: EvdShape[] = [];
  cut.forEach((shape, i) => {
    // the edge list starts with one entry per cut shape, in order, so index i is that shape
    if (!mainSet.has(i)) looseShapes.push(shape);
  });

  return {
    width: Math.max(main.b.x1 - main.b.x0, main.b.y1 - main.b.y0),
    height: Math.min(main.b.x1 - main.b.x0, main.b.y1 - main.b.y0),
    ...main.b,
    entities: main.g.filter((i) => edges[i].kind === 'cut').length,
    curves: main.g.filter((i) => edges[i].kind === 'curve').length,
    looseEntities,
    looseGroups,
    looseShapes,
    beyond: {
      left: Math.max(0, main.b.x0 - all.x0),
      right: Math.max(0, all.x1 - main.b.x1),
      below: Math.max(0, main.b.y0 - all.y0),
      above: Math.max(0, all.y1 - main.b.y1),
    },
    allWidth: Math.max(all.x1 - all.x0, all.y1 - all.y0),
    allHeight: Math.min(all.x1 - all.x0, all.y1 - all.y0),
    reliable: share >= MIN_SHARE,
  };
}
