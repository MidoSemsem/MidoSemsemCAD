/**
 * The one place where stored EVD records become the geometry that gets drawn.
 *
 * Every path that draws an .evd - the standalone reader, the library viewer in the studio, the studio's CAD import -
 * has to make the same decisions, and they used to make them separately. That is how the same corner came back twice:
 * the trim that stops a straight rule running across a rounded corner was called by the import and by the reader, and
 * the library viewer, built later, had its own copy of the conversion. A fix in one place did not reach the other.
 *
 * So the conversion lives here and nowhere else. A path that cannot call this does not draw EVD records.
 *
 * One rule can leave here as two pieces: an arc whose two ends sit on a single rule (a bulge) has the rule split at
 * those ends, so the piece between them is gone and the arc is the edge there. A caller that assumes one rule in, one
 * line out silently loses half of that split, which is why the shape of this return value matters.
 */
import type { EvdGeometryInfo, EvdShape } from './evdGeometry';
import { trimFilletLines, type TrimReport } from './arcTrim';

const CUT_LAYERS = new Set(['Cutting', 'Creasing', 'CutCrease']);

export function isCutLayer(layer: string): boolean {
  return CUT_LAYERS.has(layer);
}

/** The direction the record draws its arc in: the minor sweep from its first end to its second. */
function arcCcw(s: EvdShape): boolean {
  const a1 = Math.atan2(s.y1 - (s.cy as number), s.x1 - (s.cx as number));
  const a2 = Math.atan2(s.y2 - (s.cy as number), s.x2 - (s.cx as number));
  return ((a2 - a1 + Math.PI * 4) % (Math.PI * 2)) <= Math.PI;
}

/** The blank's own box, which is all the interior test below needs. */
export interface BlankBox { minX: number; minY: number; maxX: number; maxY: number }

/**
 * THE SAME NOTCH WAS DRAWN TWO WAYS (measured 2026-12-26, Mido: "thumb notch is also wrong").
 *
 * A thumb notch is a semicircle whose two ends sit on the blank's edge. Both of its arcs are exactly 180 degrees, so
 * its centre - which is what proves the side of every other arc - sits ON the chord and says nothing about which way
 * to go. The minor-sweep rule therefore picked a side from the order the two ends happen to be stored in.
 *
 * Measured across the 182 files in the corpus: 84 arcs have their centre exactly on the chord (offset 0.000 mm), and
 * 13 of those have both ends on the blank's own edge. Of those 13 the same r 8.00 notch on the same 6-corner family
 * came out as a recess in 8 files and as a bump sticking out of the panel in 5 - 6C-Wide, 6C-Wide with Locks (twice)
 * and file-3ac8979f among them - purely because the ends were stored the other way round.
 *
 * A notch is a recess cut into the material, not a bump on it (Mido, 2026-12-26). So an edge semicircle bulges INTO
 * the blank, whichever way its ends are stored. Every other arc keeps the minor-sweep rule, because its centre
 * already decides the side, and the trimmer keeps using `arcCcw`: this changes what is DRAWN, not which arcs are
 * read as fillets.
 */
const ON_CHORD_MM = 0.01; // measured 0.000 on all 84; a hundredth of a millimetre cannot hide a real offset
const ON_EDGE_MM = 0.01;

export function arcDrawCcw(s: EvdShape, box: BlankBox): boolean {
  if (s.cx === null || s.cy === null || s.radius === null) return true;
  const midX = (s.x1 + s.x2) / 2;
  const midY = (s.y1 + s.y2) / 2;
  const onChord = Math.hypot(s.cx - midX, s.cy - midY) <= ON_CHORD_MM;
  if (!onChord) return arcCcw(s);
  const onLeft = Math.abs(s.x1 - box.minX) <= ON_EDGE_MM && Math.abs(s.x2 - box.minX) <= ON_EDGE_MM;
  const onRight = Math.abs(s.x1 - box.maxX) <= ON_EDGE_MM && Math.abs(s.x2 - box.maxX) <= ON_EDGE_MM;
  const onBottom = Math.abs(s.y1 - box.minY) <= ON_EDGE_MM && Math.abs(s.y2 - box.minY) <= ON_EDGE_MM;
  const onTop = Math.abs(s.y1 - box.maxY) <= ON_EDGE_MM && Math.abs(s.y2 - box.maxY) <= ON_EDGE_MM;
  if (!(onLeft || onRight || onBottom || onTop)) return arcCcw(s);
  const a1 = Math.atan2(s.y1 - s.cy, s.x1 - s.cx);
  const ccwMid = { x: s.cx + s.radius * Math.cos(a1 + Math.PI / 2), y: s.cy + s.radius * Math.sin(a1 + Math.PI / 2) };
  const inside = onLeft ? ccwMid.x > midX : onRight ? ccwMid.x < midX : onBottom ? ccwMid.y > midY : ccwMid.y < midY;
  return inside;
}

/** Check whether an arc's centre lies on its chord (within ON_CHORD_MM). */
export function isCenterOnChord(s: Pick<EvdShape, 'x1' | 'y1' | 'x2' | 'y2' | 'cx' | 'cy'>): boolean {
  if (s.cx === null || s.cy === null) return false;
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const chordLen = Math.hypot(dx, dy);
  if (chordLen < 1e-6) return false;
  const perp = Math.abs((s.cx - s.x1) * dy - (s.cy - s.y1) * dx) / chordLen;
  if (perp > ON_CHORD_MM) return false;
  const t = ((s.cx - s.x1) * dx + (s.cy - s.y1) * dy) / (chordLen * chordLen);
  return t >= -0.01 && t <= 1.01;
}

/** Check whether both endpoints of an arc lie on an outer edge of the blank sheet. */
export function isArcOnSheetEdge(
  s: Pick<EvdShape, 'x1' | 'y1' | 'x2' | 'y2'>,
  box: BlankBox,
  tol = 0.05
): boolean {
  const onLeft = Math.abs(s.x1 - box.minX) <= tol && Math.abs(s.x2 - box.minX) <= tol;
  const onRight = Math.abs(s.x1 - box.maxX) <= tol && Math.abs(s.x2 - box.maxX) <= tol;
  const onBottom = Math.abs(s.y1 - box.minY) <= tol && Math.abs(s.y2 - box.minY) <= tol;
  const onTop = Math.abs(s.y1 - box.maxY) <= tol && Math.abs(s.y2 - box.maxY) <= tol;
  return onLeft || onRight || onBottom || onTop;
}

/** True when a closed circular hole is stored as two 180-degree partner arcs with the same centre and opposite ends. */
function hasCirclePartner(s: EvdShape, allArcs: EvdShape[]): boolean {
  if (s.cx === null || s.cy === null || s.radius === null) return false;
  for (const o of allArcs) {
    if (o === s || o.cx === null || o.cy === null || o.radius === null) continue;
    if (Math.hypot(o.cx - s.cx, o.cy - s.cy) > 0.05) continue;
    if (Math.abs(o.radius - s.radius) > 0.05) continue;
    const swapped = Math.hypot(o.x1 - s.x2, o.y1 - s.y2) <= 0.05 && Math.hypot(o.x2 - s.x1, o.y2 - s.y1) <= 0.05;
    if (swapped) return true;
  }
  return false;
}

/**
 * Item 3: Read a feature's landing point directly off the actual edge geometry at its landing height `y`
 * (never off one constant `x`, because real edges lean — e.g. 0.94 mm over a window height).
 */
export function pointOnEdgeAtY(
  edge: { x1: number; y1: number; x2: number; y2: number },
  y: number
): { x: number; y: number } | null {
  const dy = edge.y2 - edge.y1;
  if (Math.abs(dy) < 1e-6) return null;
  const minY = Math.min(edge.y1, edge.y2) - 0.05;
  const maxY = Math.max(edge.y1, edge.y2) + 0.05;
  if (y < minY || y > maxY) return null;
  const t = Math.max(0, Math.min(1, (y - edge.y1) / dy));
  return { x: edge.x1 + t * (edge.x2 - edge.x1), y: edge.y1 + t * dy };
}

/** Symmetric helper for nearly horizontal leaning edges. */
export function pointOnEdgeAtX(
  edge: { x1: number; y1: number; x2: number; y2: number },
  x: number
): { x: number; y: number } | null {
  const dx = edge.x2 - edge.x1;
  if (Math.abs(dx) < 1e-6) return null;
  const minX = Math.min(edge.x1, edge.x2) - 0.05;
  const maxX = Math.max(edge.x1, edge.x2) + 0.05;
  if (x < minX || x > maxX) return null;
  const t = Math.max(0, Math.min(1, (x - edge.x1) / dx));
  return { x: edge.x1 + t * dx, y: edge.y1 + t * (edge.y2 - edge.y1) };
}

/**
 * Snap feature arc endpoints that float off a leaning cut edge onto the exact point on that edge
 * at the endpoint's landing coordinate (Item 3).
 */
export function snapFeatureEndsToLeaningEdges(shapes: EvdShape[], maxSnapMM = 1.0): EvdShape[] {
  const cutLines = shapes.filter((s) => s.kind === 'line' && s.layer !== 'Creasing');
  if (cutLines.length === 0) return shapes;
  return shapes.map((s) => {
    if (s.kind !== 'arc' || s.layer === 'Creasing') return s;
    const snapEnd = (ex: number, ey: number): { x: number; y: number } => {
      let best: { x: number; y: number; dist: number } | null = null;
      for (const ln of cutLines) {
        const dx = ln.x2 - ln.x1;
        const dy = ln.y2 - ln.y1;
        const cand = Math.abs(dy) >= Math.abs(dx) ? pointOnEdgeAtY(ln, ey) : pointOnEdgeAtX(ln, ex);
        if (!cand) continue;
        const d = Math.hypot(cand.x - ex, cand.y - ey);
        if (d > 0.002 && d <= maxSnapMM && (!best || d < best.dist)) {
          best = { x: cand.x, y: cand.y, dist: d };
        }
      }
      return best ? { x: best.x, y: best.y } : { x: ex, y: ey };
    };
    const p1 = snapEnd(s.x1, s.y1);
    const p2 = snapEnd(s.x2, s.y2);
    if (p1.x === s.x1 && p1.y === s.y1 && p2.x === s.x2 && p2.y === s.y2) return s;
    // Re-project centre onto perpendicular bisector of snapped endpoints to maintain exact equidistance
    let cx = s.cx;
    let cy = s.cy;
    let radius = s.radius;
    if (cx !== null && cy !== null) {
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const cdx = p2.x - p1.x;
      const cdy = p2.y - p1.y;
      const clen = Math.hypot(cdx, cdy);
      if (clen > 1e-6) {
        const nx = -cdy / clen;
        const ny = cdx / clen;
        const proj = (cx - mx) * nx + (cy - my) * ny;
        cx = mx + proj * nx;
        cy = my + proj * ny;
        radius = Math.hypot(p1.x - cx, p1.y - cy);
      }
    }
    return { ...s, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, cx, cy, radius };
  });
}

export interface DrawnShapes {
  /** Cut and crease shapes as they should be drawn. A trimmed rule is a copy with a shorter extent. */
  shapes: EvdShape[];
  report: TrimReport;
}

/**
 * Item 1 (R rule — extension replaces side): remove any overlapped portion of a longer same-layer
 * base line sitting directly beneath a shorter edit/extension segment, so no base line is left under an edit.
 */
function stripBaseLinesUnderExtensions(shapes: EvdShape[], tol = 0.05): EvdShape[] {
  const lines = shapes.filter((s) => s.kind === 'line');
  const others = shapes.filter((s) => s.kind !== 'line');
  const kept: EvdShape[] = [];
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i];
    const adx = a.x2 - a.x1;
    const ady = a.y2 - a.y1;
    const aLen = Math.hypot(adx, ady);
    if (aLen < 1e-6) continue;
    const ux = adx / aLen;
    const uy = ady / aLen;
    const cuts: Array<[number, number]> = [];
    for (let j = 0; j < lines.length; j++) {
      if (i === j) continue;
      const b = lines[j];
      if (b.layer !== a.layer) continue;
      const bLen = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
      if (bLen >= aLen - tol || bLen < 1e-6) continue; // only shorter edits/extensions cut longer base lines
      const d1 = Math.abs((b.x1 - a.x1) * uy - (b.y1 - a.y1) * ux);
      const d2 = Math.abs((b.x2 - a.x1) * uy - (b.y2 - a.y1) * ux);
      if (d1 > tol || d2 > tol) continue;
      const t1 = ((b.x1 - a.x1) * ux + (b.y1 - a.y1) * uy) / aLen;
      const t2 = ((b.x2 - a.x1) * ux + (b.y2 - a.y1) * uy) / aLen;
      const lo = Math.max(0, Math.min(t1, t2));
      const hi = Math.min(1, Math.max(t1, t2));
      if (hi - lo > 1e-4) cuts.push([lo, hi]);
    }
    if (!cuts.length) {
      kept.push(a);
      continue;
    }
    let spans: Array<[number, number]> = [[0, 1]];
    for (const [lo, hi] of cuts) {
      spans = spans.flatMap(([s0, s1]) => {
        const res: Array<[number, number]> = [];
        if (lo > s0 + 1e-5) res.push([s0, Math.min(lo, s1)]);
        if (hi < s1 - 1e-5) res.push([Math.max(hi, s0), s1]);
        return res;
      });
    }
    for (const [s0, s1] of spans) {
      const nx1 = a.x1 + adx * s0;
      const ny1 = a.y1 + ady * s0;
      const nx2 = a.x1 + adx * s1;
      const ny2 = a.y1 + ady * s1;
      if (Math.hypot(nx2 - nx1, ny2 - ny1) > 0.05) {
        kept.push({ ...a, x1: nx1, y1: ny1, x2: nx2, y2: ny2 });
      }
    }
  }
  return [...kept, ...others];
}

/**
 * Item 2: End every knife at a shared point — split cut lines at any cut endpoint landing on their
 * interior and at proper cut-cut crossings, snapping near-coincident vertices within 0.015 mm (Item 15).
 */
export function splitCutRulesAtSharedPoints(shapes: EvdShape[], snapTol = 0.015, tTol = 0.05): EvdShape[] {
  const cuts = shapes.filter((s) => s.kind === 'line' && s.layer !== 'Creasing');
  const nonCutLines = shapes.filter((s) => !(s.kind === 'line' && s.layer !== 'Creasing'));
  const cutArcs = nonCutLines.filter((s) => s.kind === 'arc' && s.layer !== 'Creasing');

  const endpoints: Array<{ x: number; y: number }> = [];
  for (const s of cuts) {
    endpoints.push({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 });
  }
  for (const a of cutArcs) {
    endpoints.push({ x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 });
  }

  const splits: number[][] = cuts.map(() => [0, 1]);
  // T-junction splits (endpoint of any cut line or arc landing on interior of cut line i)
  for (let i = 0; i < cuts.length; i++) {
    const a = cuts[i];
    const dx = a.x2 - a.x1;
    const dy = a.y2 - a.y1;
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-8) continue;
    const len = Math.sqrt(l2);
    for (const pt of endpoints) {
      const t = ((pt.x - a.x1) * dx + (pt.y - a.y1) * dy) / l2;
      if (t * len <= tTol || (1 - t) * len <= tTol) continue;
      const px = a.x1 + t * dx;
      const py = a.y1 + t * dy;
      if (Math.hypot(pt.x - px, pt.y - py) <= tTol) {
        splits[i].push(t);
      }
    }
  }
  // Proper X-crossing splits (Item 2 & Item 16)
  for (let i = 0; i < cuts.length; i++) {
    const a = cuts[i];
    const adx = a.x2 - a.x1;
    const ady = a.y2 - a.y1;
    const aLen = Math.hypot(adx, ady);
    if (aLen < 1e-4) continue;
    for (let j = i + 1; j < cuts.length; j++) {
      const b = cuts[j];
      const bdx = b.x2 - b.x1;
      const bdy = b.y2 - b.y1;
      const bLen = Math.hypot(bdx, bdy);
      if (bLen < 1e-4) continue;
      const denom = adx * bdy - ady * bdx;
      if (Math.abs(denom) <= 1e-7 * aLen * bLen) continue;
      const t = ((b.x1 - a.x1) * bdy - (b.y1 - a.y1) * bdx) / denom;
      const u = ((b.x1 - a.x1) * ady - (b.y1 - a.y1) * adx) / denom;
      const ea = tTol / aLen;
      const eb = tTol / bLen;
      if (t > ea && t < 1 - ea && u > eb && u < 1 - eb) {
        splits[i].push(t);
        splits[j].push(u);
      }
    }
  }

  // Canonical vertex snapping within snapTol (fixes 0.006 mm near-coincident points)
  const canonVerts: Array<{ x: number; y: number }> = [];
  const snapPt = (x: number, y: number): { x: number; y: number } => {
    for (const v of canonVerts) {
      if (Math.hypot(v.x - x, v.y - y) <= snapTol) return v;
    }
    const v = { x, y };
    canonVerts.push(v);
    return v;
  };

  const outCuts: EvdShape[] = [];
  for (let i = 0; i < cuts.length; i++) {
    const a = cuts[i];
    const ts = splits[i].sort((p, q) => p - q);
    const uniq: number[] = [ts[0]];
    for (let k = 1; k < ts.length; k++) {
      if (ts[k] - uniq[uniq.length - 1] > 1e-5) uniq.push(ts[k]);
    }
    for (let k = 0; k + 1 < uniq.length; k++) {
      const p1 = snapPt(a.x1 + (a.x2 - a.x1) * uniq[k], a.y1 + (a.y2 - a.y1) * uniq[k]);
      const p2 = snapPt(a.x1 + (a.x2 - a.x1) * uniq[k + 1], a.y1 + (a.y2 - a.y1) * uniq[k + 1]);
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 0.05) {
        outCuts.push({ ...a, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      }
    }
  }
  return [...outCuts, ...nonCutLines];
}

/** Turn the cut-layer shapes of a geometry into the shapes to draw. The records passed in are never modified. */
export function drawEvdShapes(cutShapes: EvdShape[], boxOverride?: BlankBox): DrawnShapes {
  // 1. Snap floating feature ends onto leaned straight edges (Item 3)
  const snapped = snapFeatureEndsToLeaningEdges(cutShapes, 1.0);

  // Compute blank bounding box if not supplied
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of snapped) {
    minX = Math.min(minX, s.x1, s.x2);
    maxX = Math.max(maxX, s.x1, s.x2);
    minY = Math.min(minY, s.y1, s.y2);
    maxY = Math.max(maxY, s.y1, s.y2);
  }
  const box: BlankBox = boxOverride ?? {
    minX: Number.isFinite(minX) ? minX : 0,
    minY: Number.isFinite(minY) ? minY : 0,
    maxX: Number.isFinite(maxX) ? maxX : 0,
    maxY: Number.isFinite(maxY) ? maxY : 0,
  };

  // 2. Apply arc rules (Item 1):
  //    - arc on the sheet edge curves into the material (recess)
  //    - unpaired arc whose centre lies on its chord draws as a straight run
  const allArcs = snapped.filter((s) => s.kind === 'arc');
  const normalized: EvdShape[] = snapped.map((s) => {
    if (s.kind !== 'arc' || s.cx === null || s.cy === null || s.radius === null) return s;
    const onEdge = isArcOnSheetEdge(s, box);
    if (onEdge) {
      return s; // keeps arc; arcDrawCcw(s, box) directs it into the material
    }
    if (isCenterOnChord(s) && !hasCirclePartner(s, allArcs)) {
      return { ...s, kind: 'line', cx: null, cy: null, radius: null };
    }
    return s;
  });

  // 3. R rule: trim base legs back to corner arcs & remove corner slivers (Item 1)
  const typeOf = (s: EvdShape) => (s.layer === 'Creasing' ? 'crease' : 'cut');
  const rules = normalized
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.kind === 'line')
    .map(({ s, i }) => ({ ...s, type: typeOf(s), at: i }));
  const fillets = normalized
    .filter((s) => s.kind === 'arc' && s.cx !== null && s.cy !== null && s.radius !== null)
    .map((s) => ({
      type: typeOf(s),
      cx: s.cx as number,
      cy: s.cy as number,
      r: s.radius as number,
      p1: { x: s.x1, y: s.y1 },
      p3: { x: s.x2, y: s.y2 },
      ccw: isArcOnSheetEdge(s, box) ? arcDrawCcw(s, box) : arcCcw(s),
    }));

  const trimmed = trimFilletLines(rules, fillets);
  // A rule can come back as two pieces (a bulge split) or as none (a sliver the fillet replaces).
  const pieces = new Map<number, Array<{ x1: number; y1: number; x2: number; y2: number }>>();
  for (const l of trimmed.lines) {
    const at = (l as unknown as { at: number }).at;
    const list = pieces.get(at);
    const piece = { x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2 };
    if (list) list.push(piece);
    else pieces.set(at, [piece]);
  }

  const out: EvdShape[] = [];
  let index = -1;
  for (const s of normalized) {
    index++;
    if (s.kind !== 'line') {
      out.push(s);
      continue;
    }
    const list = pieces.get(index);
    if (!list) continue; // dropped: the sliver left inside the corner the fillet cuts away
    for (const piece of list) {
      const same = piece.x1 === s.x1 && piece.y1 === s.y1 && piece.x2 === s.x2 && piece.y2 === s.y2;
      out.push(same ? s : { ...s, ...piece });
    }
  }

  // 4. R rule extension-replaces-side + shared-knife splitting (Items 1 & 2)
  const noBaseUnderEdit = stripBaseLinesUnderExtensions(out);
  const splitClean = splitCutRulesAtSharedPoints(noBaseUnderEdit);
  return { shapes: splitClean, report: trimmed.report };
}

/** The cut-layer shapes of a whole geometry, drawn and merged to zero duplicates & zero internal cut boundaries. */
export function drawingShapes(geo: EvdGeometryInfo): EvdShape[] {
  const box: BlankBox = { minX: geo.minX, minY: geo.minY, maxX: geo.maxX, maxY: geo.maxY };
  const drawn = drawEvdShapes(geo.shapes.filter((s) => isCutLayer(s.layer)), box).shapes;

  // Build crease key set so any internal duplicate panel-border cut lying identically on a crease is suppressed
  // while preserving genuine non-coincident creases (zero internal boundaries, Item 1).
  const creaseKeys = new Set<string>();
  const lineKey = (s: EvdShape) =>
    [
      Math.min(s.x1, s.x2).toFixed(2),
      Math.min(s.y1, s.y2).toFixed(2),
      Math.max(s.x1, s.x2).toFixed(2),
      Math.max(s.y1, s.y2).toFixed(2),
    ].join('|');

  for (const s of drawn) {
    if (s.kind === 'line' && s.layer === 'Creasing') creaseKeys.add(lineKey(s));
  }

  // Deduplicate exact same-layer shapes (preserving arc direction so two-half circular holes stay closed).
  const seen = new Set<string>();
  const out: EvdShape[] = [];
  for (const s of drawn) {
    // Drop internal boundary cut that duplicates a crease on the exact same segment (Item 1: zero internal boundaries)
    if (s.kind === 'line' && s.layer !== 'Creasing' && creaseKeys.has(lineKey(s))) continue;
    const k = s.kind === 'arc'
      ? [s.layer, 'arc', s.cx?.toFixed(3), s.cy?.toFixed(3), s.x1.toFixed(2), s.y1.toFixed(2), s.x2.toFixed(2), s.y2.toFixed(2)].join('|')
      : [s.layer, s.kind, lineKey(s)].join('|');
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}


/**
 * THE DRAWING THE FILE ITSELF KEEPS MERGED (measured on Burger, 2026-12-26).
 *
 * Selects EngView's own merged child stream when valid, AND preserves any standalone Creasing lines
 * from the parent stream that lie inside the blank bounding box and were omitted from the child stream
 * (Item 14: keep all eighteen creases).
 */
const DRAWING_LAYERS = new Set(['Cutting', 'Creasing', 'CutCrease']);
const SAME_BOX_MM = 1.0;

export function mergedStreamOf(geo: Map<string, EvdGeometryInfo>, parentPath: string): { path: string; info: EvdGeometryInfo } | null {
  const parent = geo.get(parentPath);
  if (!parent) return null;
  const prefix = parentPath.replace(/\/ZContents$/, '/');
  let best: { path: string; info: EvdGeometryInfo } | null = null;
  for (const [path, info] of geo) {
    if (path === parentPath || !path.startsWith(prefix)) continue;
    if (!info.shapes.length) continue;
    if (!info.shapes.every((s) => DRAWING_LAYERS.has(s.layer))) continue;
    const sameBox =
      Math.abs(info.minX - parent.minX) <= SAME_BOX_MM && Math.abs(info.maxX - parent.maxX) <= SAME_BOX_MM &&
      Math.abs(info.minY - parent.minY) <= SAME_BOX_MM && Math.abs(info.maxY - parent.maxY) <= SAME_BOX_MM;
    if (!sameBox) continue;
    if (info.shapes.length >= parent.shapes.length) continue;
    if (!best || info.shapes.length > best.info.shapes.length) best = { path, info };
  }
  if (!best) return null;

  // Item 14: Keep any standalone Creasing line present in the parent stream inside the blank box
  // if the merged child stream omitted it.
  const childCreaseKeys = new Set<string>();
  const lk = (s: EvdShape) =>
    `${Math.min(s.x1, s.x2).toFixed(2)}|${Math.min(s.y1, s.y2).toFixed(2)}|${Math.max(s.x1, s.x2).toFixed(2)}|${Math.max(s.y1, s.y2).toFixed(2)}`;
  for (const s of best.info.shapes) {
    if (s.kind === 'line' && s.layer === 'Creasing') childCreaseKeys.add(lk(s));
  }
  const missingCreases: EvdShape[] = [];
  for (const s of parent.shapes) {
    if (s.kind !== 'line' || s.layer !== 'Creasing') continue;
    if (Math.hypot(s.x2 - s.x1, s.y2 - s.y1) < 0.5) continue;
    const inBox =
      s.x1 >= best.info.minX - 0.5 && s.x1 <= best.info.maxX + 0.5 &&
      s.x2 >= best.info.minX - 0.5 && s.x2 <= best.info.maxX + 0.5 &&
      s.y1 >= best.info.minY - 0.5 && s.y1 <= best.info.maxY + 0.5 &&
      s.y2 >= best.info.minY - 0.5 && s.y2 <= best.info.maxY + 0.5;
    if (!inBox) continue;
    const k = lk(s);
    if (!childCreaseKeys.has(k)) {
      childCreaseKeys.add(k);
      missingCreases.push(s);
    }
  }
  if (missingCreases.length > 0) {
    return {
      path: best.path,
      info: { ...best.info, shapes: [...best.info.shapes, ...missingCreases] },
    };
  }
  return best;
}

