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

export interface DrawnShapes {
  /** Cut and crease shapes as they should be drawn. A trimmed rule is a copy with a shorter extent. */
  shapes: EvdShape[];
  report: TrimReport;
}

/** Turn the cut-layer shapes of a geometry into the shapes to draw. The records passed in are never modified. */
export function drawEvdShapes(cutShapes: EvdShape[]): DrawnShapes {
  const typeOf = (s: EvdShape) => (s.layer === 'Creasing' ? 'crease' : 'cut');
  const rules = cutShapes
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.kind === 'line')
    .map(({ s, i }) => ({ ...s, type: typeOf(s), at: i }));
  const fillets = cutShapes
    .filter((s) => s.kind === 'arc' && s.cx !== null && s.cy !== null && s.radius !== null)
    .map((s) => ({
      type: typeOf(s),
      cx: s.cx as number,
      cy: s.cy as number,
      r: s.radius as number,
      p1: { x: s.x1, y: s.y1 },
      p3: { x: s.x2, y: s.y2 },
      ccw: arcCcw(s),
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
  for (const s of cutShapes) {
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
  return { shapes: out, report: trimmed.report };
}

/** The cut-layer shapes of a whole geometry, drawn. */
export function drawingShapes(geo: EvdGeometryInfo): EvdShape[] {
  const drawn = drawEvdShapes(geo.shapes.filter((s) => isCutLayer(s.layer))).shapes;
  // THE SAME EDGE IS DRAWN ONCE (main, 2026-12-26). Every object in the file carries its own boundary, so an edge two
  // objects share arrives twice and the box reads as cut into pieces - Mido: "it reads every board with its own
  // outline, so the box looks cut". Measured on 4C-With Lid: 305 cut/crease shapes, 252 distinct, 53 duplicated.
  // Only duplicates of the SAME layer are dropped: a cut and a crease on the same edge is a conflict, not a repeat,
  // and both are kept so it stays visible.
  const seen = new Set<string>();
  const out: EvdShape[] = [];
  for (const s of drawn) {
    // AN ARC'S TWO HALVES SHARE THEIR END POINTS (measured on Burger, 2026-12-26). A hole in a panel is written as two
    // arcs with the same centre and the same two ends in the opposite order - r 5.00, centre (446.90, 130.02), ends
    // (446.90, 125.02) and (446.90, 135.02), then the same pair the other way round. Sorted end points make the two
    // identical, so the first version of this rule dropped one half and a closed hole was drawn as a single "(" -
    // exactly what Mido saw. An arc's key keeps its own direction, so the halves are two shapes and the hole closes.
    const k = s.kind === 'arc'
      ? [s.layer, 'arc', s.cx?.toFixed(3), s.cy?.toFixed(3), s.x1.toFixed(2), s.y1.toFixed(2), s.x2.toFixed(2), s.y2.toFixed(2)].join('|')
      : [
          s.layer, s.kind,
          Math.min(s.x1, s.x2).toFixed(2), Math.min(s.y1, s.y2).toFixed(2),
          Math.max(s.x1, s.x2).toFixed(2), Math.max(s.y1, s.y2).toFixed(2),
        ].join('|');
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}


/**
 * THE DRAWING THE FILE ITSELF KEEPS MERGED (measured on Burger, 2026-12-26).
 *
 * An EngView file stores the drawing as one object per part, each with its own closed outline - which is why the box
 * reads as cut into pieces - and, next to it, a second stream under the drawing's own stream that holds the same
 * drawing already merged. On Burger-1a333e3f the raw stream `EVStream1` carries 325 records (136 of them cut or
 * crease) and the child `EVStream1/EVStream21` carries 81, every one of them cut or crease, with the two holes as
 * closed circles that the raw stream does not contain at all (it carries only their 10 mm chords). Drawn from the
 * child, the blank is exactly the EngView preview: one outline per edge and two round holes.
 *
 * The child is taken only when it is the same drawing: its box equals the parent's within a millimetre, every shape
 * in it is on a drawing layer, and it carries fewer records than the parent. Anything else is left alone and the
 * parent is drawn, because a wrong child would replace his drawing with another one.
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
  return best;
}
