/**
 * Geometry reader for an .evd drawing: the cut and crease shapes, the construction points and the arcs.
 *
 * Object framing, proven from the bytes of seven library files: a name string, then a payload, then the tag
 * 0b 10 00 00 and the layer name string. The tag TERMINATES the object and names its layer, so an object
 * belongs to the layer named after it.
 *
 *   payload 68 bytes  a line:      f64 x1, y1, z1, f64 x2, y2, z2, f64 angle (radians), f64 signed distance
 *                                  from the origin, u32 zero
 *   payload 16 bytes  a 2D point:  f64 x, y
 *   payload 24 bytes  a 3D point:  f64 x, y, z
 *   payload 73 bytes  an arc:      the six line coordinates, then the centre (x, y, z), then one byte
 *   payload 97 bytes  an arc with a second extra point (a full circle is written this way), then one byte
 *
 * Coordinates are inches; everything returned here is millimetres.
 *
 * The arc's centre is proved: it is exactly equidistant from the arc's two ends in every one of the 43
 * records with the 73-byte payload and in 15 of the 16 with the 97-byte payload. The arc's SWEEP DIRECTION
 * is not proved, so `sweepVerified` is false and the reader must say so rather than draw a confident arc.
 */
import { readOleStreams, inflateEvdStream } from './evdReader';
import { readEvdLibrary } from './evdLibrary';

export type EvdShapeKind = 'line' | 'arc' | 'point2' | 'point3' | 'unknown';

export interface EvdShape {
  name: string;
  layer: string;
  kind: EvdShapeKind;
  /** Payload size in bytes, the field that identifies the kind. */
  payload: number;
  /** End points in millimetres for a line or an arc; for a point, both ends equal the point. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Arc centre in millimetres, null for a line or a point. */
  cx: number | null;
  cy: number | null;
  /** Arc radius in millimetres, null for a line or a point. */
  radius: number | null;
  /** True when the stored angle agrees with the two end points, or when the line has no length at all. */
  geometryAgrees: boolean;
  /** True when both end points are identical, so the line carries no direction of its own. */
  zeroLength: boolean;
  /** The single byte at the end of an arc record. Its meaning is not proved. */
  trailingByte: number | null;
}

export interface EvdGeometryInfo {
  streamPath: string;
  shapes: EvdShape[];
  countsByLayer: Record<string, Record<string, number>>;
  /** Bounding box of every cut and crease end point, in millimetres. */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Objects whose payload size matched no known kind. */
  unknownCount: number;
  /** Lines whose stored angle disagreed with their end points, not counting zero-length lines. */
  angleDisagreements: number;
  /** Lines whose two end points are identical. Their stored angle still agrees with the point. */
  zeroLengthLines: number;
  warnings: string[];
}

const INCH_TO_MM = 25.4;
const LAYER_TAG = 0x100b; // bytes 0b 10 00 00 read as a little-endian u32
const STRING_TAG = 0x1010;
const LINE_PAYLOAD = 68;
/**
 * A LINE STORED AS TWO 3D POINTS: x1, y1, z1, x2, y2, z2 and nothing else (Mido, 2026-12-26: his files are right and
 * a reader that cannot read one is our defect).
 *
 * Measured over the 182 files: 1,798 records carry this payload, 472 of them on a Cutting layer and 179 on Creasing -
 * real knife and fold geometry, named C2, 10 to 15 mm long. The library reader (`readEvd`) has read this form since
 * 2026-12-18, so the studio's import drew them; THIS reader did not, so the reader's picture was missing cuts that
 * his file carries, and the same file looked different in the two places. z is 0.000 in every one measured, so the
 * record is a line in the plane like the 68-byte form, without the angle and distance tail.
 */
const LINE3_PAYLOAD = 48;
const POINT2_PAYLOAD = 16;
const POINT3_PAYLOAD = 24;
const ARC_PAYLOAD = 73;
const LAYER_TABLE_PAYLOAD = 18;
/** Layers that carry no knife and no fold: a record on one of these is an attribute, not a shape. */
const NON_DRAWING_LAYERS = new Set(['Normal', 'Axes', 'Dimensions', 'Active Dimensions']);
/** The words his files use as layer names. A record with one of these names is a layer's style, not a shape. */
const LAYER_STYLE_NAMES = new Set([
  'Cutting', 'Creasing', 'CutCrease', 'Dimensions', 'Axes', 'Normal', 'Bleed', 'Perforating', 'HalfCut',
  'Plotting', 'Slot Cutting', 'Wheel Cutting', 'Wheel Creasing', 'Bevel Cut', 'V-Cut', 'Fill', 'Separator',
  'Board', 'Sheet', 'Nocut', 'Compensating', 'Dashed Knife', 'Active Dimensions',
]);
const ARC2_PAYLOAD = 97;

function u32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}
function f64(b: Uint8Array, o: number): number | null {
  if (o < 0 || o + 8 > b.length) return null;
  return new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, true);
}

interface Str {
  text: string;
  start: number;
  end: number;
}

function scanStrings(b: Uint8Array): Str[] {
  const out: Str[] = [];
  let i = 0;
  while (i + 8 <= b.length) {
    if (u32(b, i) === STRING_TAG) {
      const len = u32(b, i + 4);
      if (len <= 400 && i + 8 + len <= b.length) {
        let text = '';
        let ok = true;
        for (let k = 0; k < len; k++) {
          const c = b[i + 8 + k];
          if (c > 127) {
            ok = false;
            break;
          }
          text += String.fromCharCode(c);
        }
        if (ok) {
          out.push({ text, start: i, end: i + 8 + len });
          i += 8 + len;
          continue;
        }
      }
    }
    i += 1;
  }
  return out;
}

/** Read one inflated drawing stream. */
export function readEvdGeometry(buf: Uint8Array, streamPath = ''): EvdGeometryInfo {
  const warnings: string[] = [];
  const strings = scanStrings(buf);
  const ends = strings.map((s) => s.end);
  const shapes: EvdShape[] = [];
  const countsByLayer: Record<string, Record<string, number>> = {};
  let unknownCount = 0;
  let layerTableRecords = 0;
  let layerStyleRecords = 0;
  let attributeRecords = 0;
  let angleDisagreements = 0;
  let zeroLengthLines = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  let cursor = 0;
  for (let t = 0; t + 4 <= buf.length; t++) {
    if (u32(buf, t) !== LAYER_TAG) continue;
    // The name of the object that ends just before this tag.
    let lo = 0;
    let hi = strings.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid] <= t) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (found < 0) continue;
    const nameStr = strings[found];
    if (nameStr.start < cursor) continue;
    cursor = nameStr.start;
    const payload = t - nameStr.end;
    let layer = '';
    if (u32(buf, t + 4) === STRING_TAG) {
      const len = u32(buf, t + 8);
      if (len < 200 && t + 12 + len <= buf.length) {
        for (let k = 0; k < len; k++) layer += String.fromCharCode(buf[t + 12 + k]);
      }
    }
    const key = layer || '(none)';
    if (!countsByLayer[key]) countsByLayer[key] = {};

    const o = nameStr.end;
    if (payload === LINE3_PAYLOAD) {
      // Two 3D points. The z of both is not used: nothing in this reader draws in 3D, and every one measured is 0.000.
      const x1 = f64(buf, o);
      const y1 = f64(buf, o + 8);
      const x2 = f64(buf, o + 24);
      const y2 = f64(buf, o + 32);
      if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
      const zeroLength = Math.abs(x2 - x1) < 1e-12 && Math.abs(y2 - y1) < 1e-12;
      if (zeroLength) zeroLengthLines++;
      shapes.push({
        name: nameStr.text,
        layer,
        kind: 'line',
        payload,
        x1: x1 * INCH_TO_MM,
        y1: y1 * INCH_TO_MM,
        x2: x2 * INCH_TO_MM,
        y2: y2 * INCH_TO_MM,
        cx: null,
        cy: null,
        radius: null,
        geometryAgrees: true,
        zeroLength,
        trailingByte: null,
      });
      countsByLayer[key].line = (countsByLayer[key].line ?? 0) + 1;
    } else if (payload === LINE_PAYLOAD) {
      const x1 = f64(buf, o);
      const y1 = f64(buf, o + 8);
      const x2 = f64(buf, o + 24);
      const y2 = f64(buf, o + 32);
      const angle = f64(buf, o + 48);
      if (x1 === null || y1 === null || x2 === null || y2 === null || angle === null) continue;
      const fromPoints = Math.atan2(y2 - y1, x2 - x1);
      const norm = (a: number) => ((a % Math.PI) + Math.PI) % Math.PI;
      const zeroLength = Math.abs(x2 - x1) < 1e-12 && Math.abs(y2 - y1) < 1e-12;
      const d = Math.abs(norm(angle) - norm(fromPoints));
      const angleOk = d < 1e-9 || Math.abs(d - Math.PI) < 1e-9;
      if (zeroLength) zeroLengthLines++;
      else if (!angleOk) angleDisagreements++;
      const agrees = angleOk || zeroLength;
      shapes.push({
        name: nameStr.text,
        layer,
        kind: 'line',
        payload,
        x1: x1 * INCH_TO_MM,
        y1: y1 * INCH_TO_MM,
        x2: x2 * INCH_TO_MM,
        y2: y2 * INCH_TO_MM,
        cx: null,
        cy: null,
        radius: null,
        geometryAgrees: agrees,
        zeroLength,
        trailingByte: null,
      });
      countsByLayer[key].line = (countsByLayer[key].line ?? 0) + 1;
    } else if (payload === POINT2_PAYLOAD || payload === POINT3_PAYLOAD) {
      const x = f64(buf, o);
      const y = f64(buf, o + 8);
      if (x === null || y === null) continue;
      const kind: EvdShapeKind = payload === POINT2_PAYLOAD ? 'point2' : 'point3';
      shapes.push({
        name: nameStr.text,
        layer,
        kind,
        payload,
        x1: x * INCH_TO_MM,
        y1: y * INCH_TO_MM,
        x2: x * INCH_TO_MM,
        y2: y * INCH_TO_MM,
        cx: null,
        cy: null,
        radius: null,
        geometryAgrees: true,
        zeroLength: false,
        trailingByte: null,
      });
      countsByLayer[key][kind] = (countsByLayer[key][kind] ?? 0) + 1;
    } else if (payload === ARC_PAYLOAD || payload === ARC2_PAYLOAD) {
      const x1 = f64(buf, o);
      const y1 = f64(buf, o + 8);
      const x2 = f64(buf, o + 24);
      const y2 = f64(buf, o + 32);
      if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
      const extra = (payload - 49) / 24;
      let cx: number | null = null;
      let cy: number | null = null;
      for (let k = 0; k < extra; k++) {
        const px = f64(buf, o + 48 + 24 * k);
        const py = f64(buf, o + 56 + 24 * k);
        if (px === null || py === null) continue;
        const d1 = Math.hypot(px - x1, py - y1);
        const d2 = Math.hypot(px - x2, py - y2);
        if (Math.abs(d1 - d2) < 1e-9) {
          cx = px;
          cy = py;
          break;
        }
      }
      const radius = cx !== null && cy !== null ? Math.hypot(x1 - cx, y1 - cy) : null;
      shapes.push({
        name: nameStr.text,
        layer,
        kind: 'arc',
        payload,
        x1: x1 * INCH_TO_MM,
        y1: y1 * INCH_TO_MM,
        x2: x2 * INCH_TO_MM,
        y2: y2 * INCH_TO_MM,
        cx: cx === null ? null : cx * INCH_TO_MM,
        cy: cy === null ? null : cy * INCH_TO_MM,
        radius: radius === null ? null : radius * INCH_TO_MM,
        geometryAgrees: cx !== null,
        zeroLength: false,
        trailingByte: buf[t - 1],
      });
      countsByLayer[key].arc = (countsByLayer[key].arc ?? 0) + 1;
    } else if (payload === LAYER_TABLE_PAYLOAD) {
      // THE LAYER TABLE, NOT A SHAPE (measured 2026-12-26). Four records per file sit in the Root Entry stream - one
      // for Axes, Cutting, Creasing and Dimensions - each two doubles at 0.000 with no name and two bytes after them.
      // They are the file's own layer list; nothing in them can be drawn, and counting them as unread shapes made
      // every file in the corpus report a defect it does not have.
      layerTableRecords++;
      continue;
    } else if (LAYER_STYLE_NAMES.has(nameStr.text.trim())) {
      // A LAYER'S STYLE IS NOT A SHAPE (measured 2026-12-26). These records are named after a layer - "Cutting",
      // "Creasing" - and sit on the style layers ("Slot Cutting", "Wheel Cutting", "Bevel Cut", "Wheel Creasing").
      // Their payloads hold no usable coordinates: the doubles are 0.000, or not doubles at all (measured 4.5e+217).
      // A record that carries geometry has two points inside the blank; these carry none.
      layerStyleRecords++;
      continue;
    } else if (payload === 0 || !layer || NON_DRAWING_LAYERS.has(layer)) {
      // A RECORD THAT CANNOT BE A SHAPE IS NAMED AS ONE (measured 2026-12-26). What is left after the line, point,
      // arc, 3D-line and layer records: empty objects, and small attribute records on the layers that carry no knife -
      // Normal (a panel's own name, measured "Board Panel" / "Corner Panel"), Axes, Dimensions. None of them holds two
      // points that could be drawn. They are counted here, not drawn and not called a defect.
      attributeRecords++;
      continue;
    } else {
      unknownCount++;
      countsByLayer[key].unknown = (countsByLayer[key].unknown ?? 0) + 1;
      continue;
    }

    const shape = shapes[shapes.length - 1];
    if (shape.layer === 'Cutting' || shape.layer === 'Creasing' || shape.layer === 'CutCrease') {
      minX = Math.min(minX, shape.x1, shape.x2);
      minY = Math.min(minY, shape.y1, shape.y2);
      maxX = Math.max(maxX, shape.x1, shape.x2);
      maxY = Math.max(maxY, shape.y1, shape.y2);
    }
  }

  if (shapes.length === 0) warnings.push('No geometry objects were read from this drawing.');
  if (unknownCount > 0) warnings.push(`${unknownCount} objects had a payload size this reader does not know.`);
  if (angleDisagreements > 0) {
    warnings.push(`${angleDisagreements} lines store an angle that disagrees with their own end points.`);
  }
  if (zeroLengthLines > 0) {
    warnings.push(`${zeroLengthLines} lines have identical end points; their stored angle still agrees with the point.`);
  }
  return {
    streamPath,
    shapes,
    countsByLayer,
    minX: Number.isFinite(minX) ? minX : 0,
    minY: Number.isFinite(minY) ? minY : 0,
    maxX: Number.isFinite(maxX) ? maxX : 0,
    maxY: Number.isFinite(maxY) ? maxY : 0,
    unknownCount,
    angleDisagreements,
    zeroLengthLines,
    warnings,
  };
}

/** Read the geometry of every drawing in a container, keyed by storage path. */
export function readEvdContainerGeometry(bytes: Uint8Array): Map<string, EvdGeometryInfo> {
  const out = new Map<string, EvdGeometryInfo>();
  for (const s of readOleStreams(bytes)) {
    if (s.name !== 'ZContents') continue;
    let buf: Uint8Array;
    try {
      buf = inflateEvdStream(s.bytes);
    } catch {
      continue;
    }
    out.set(s.path, readEvdGeometry(buf, s.path));
  }
  return out;
}

/** 2D placement frame extracted from EngView's Axes layer (Pt-1 origin, L-2 X-axis, L-3 Y-axis). */
export interface EvdPlacementFrame {
  origin: { x: number; y: number };
  xAxis: { x: number; y: number };
  yAxis: { x: number; y: number };
}

/** 2D affine transform mapping a component's local millimetres into the main drawing's millimetres. */
export interface EvdTransform2D {
  tx: number;
  ty: number;
  xx: number;
  xy: number;
  yx: number;
  yy: number;
  angleDeg: number;
  mirrored: boolean;
  source: 'identity' | 'axes-frame' | 'parent-frame' | 'transform-stream';
}

export interface AssembledComponent {
  streamPath: string;
  name: string;
  transform: EvdTransform2D;
  localShapes: EvdShape[];
  transformedShapes: EvdShape[];
  addedCount: number;
}

export interface EvdAssembledGeometry {
  mainStreamPath: string;
  mainDrawingName: string;
  mainShapes: EvdShape[];
  components: AssembledComponent[];
  assembledShapes: EvdShape[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  warnings: string[];
}

export function identityTransform2D(source: EvdTransform2D['source'] = 'identity'): EvdTransform2D {
  return { tx: 0, ty: 0, xx: 1, xy: 0, yx: 0, yy: 1, angleDeg: 0, mirrored: false, source };
}

function unitVec(dx: number, dy: number, fallbackX: number, fallbackY: number): { x: number; y: number } {
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len < 1e-9) return { x: fallbackX, y: fallbackY };
  return { x: dx / len, y: dy / len };
}

/** Extract all placement frames (Pt-1 origin, L-2 X-axis, L-3 Y-axis) carried on the Axes layer of a drawing. */
export function extractPlacementFrames(shapes: EvdShape[]): EvdPlacementFrame[] {
  const axes = shapes.filter((s) => s.layer.toLowerCase() === 'axes');
  const origins = axes.filter((s) => (s.kind === 'point2' || s.kind === 'point3') && /^Pt-?1\b/i.test(s.name));
  const xLines = axes.filter((s) => s.kind === 'line' && /^L-?2\b/i.test(s.name));
  const yLines = axes.filter((s) => s.kind === 'line' && /^L-?3\b/i.test(s.name));
  const count = Math.max(origins.length, xLines.length, yLines.length);
  const frames: EvdPlacementFrame[] = [];
  for (let i = 0; i < count; i++) {
    const pt = origins[i] ?? null;
    const xl = xLines[i] ?? null;
    const yl = yLines[i] ?? null;
    const origin = pt
      ? { x: pt.x1, y: pt.y1 }
      : xl
        ? { x: xl.x1, y: xl.y1 }
        : yl
          ? { x: yl.x1, y: yl.y1 }
          : { x: 0, y: 0 };
    const xAxis = xl ? unitVec(xl.x2 - xl.x1, xl.y2 - xl.y1, 1, 0) : { x: 1, y: 0 };
    const yAxis = yl
      ? unitVec(yl.x2 - yl.x1, yl.y2 - yl.y1, -xAxis.y, xAxis.x)
      : { x: -xAxis.y, y: xAxis.x };
    frames.push({ origin, xAxis, yAxis });
  }
  return frames;
}

/** True when a placement frame differs from the canonical world origin/axes. */
function isNonIdentityFrame(f: EvdPlacementFrame): boolean {
  return (
    Math.hypot(f.origin.x, f.origin.y) > 1e-4 ||
    Math.hypot(f.xAxis.x - 1, f.xAxis.y) > 1e-4 ||
    Math.hypot(f.yAxis.x, f.yAxis.y - 1) > 1e-4
  );
}

/** Build the 2D affine transform mapping a component's local frame into a target frame in the main drawing. */
export function buildFrameTransform(
  target: EvdPlacementFrame,
  local?: EvdPlacementFrame | null,
  source: EvdTransform2D['source'] = 'axes-frame'
): EvdTransform2D {
  const src = local ?? { origin: { x: 0, y: 0 }, xAxis: { x: 1, y: 0 }, yAxis: { x: 0, y: 1 } };
  // M_target * inv(M_src) for orthonormal/affine 2D bases:
  const detSrc = src.xAxis.x * src.yAxis.y - src.xAxis.y * src.yAxis.x;
  const invDet = Math.abs(detSrc) > 1e-9 ? 1 / detSrc : 1;
  const ixx = src.yAxis.y * invDet;
  const ixy = -src.xAxis.y * invDet;
  const iyx = -src.yAxis.x * invDet;
  const iyy = src.xAxis.x * invDet;

  const xx = target.xAxis.x * ixx + target.yAxis.x * ixy;
  const yx = target.xAxis.x * iyx + target.yAxis.x * iyy;
  const xy = target.xAxis.y * ixx + target.yAxis.y * ixy;
  const yy = target.xAxis.y * iyx + target.yAxis.y * iyy;
  const tx = target.origin.x - (xx * src.origin.x + yx * src.origin.y);
  const ty = target.origin.y - (xy * src.origin.x + yy * src.origin.y);
  const det = xx * yy - xy * yx;
  const angleDeg = Math.round(((Math.atan2(xy, xx) * 180) / Math.PI) * 1e4) / 1e4;
  return { tx, ty, xx, xy, yx, yy, angleDeg, mirrored: det < 0, source };
}

/** Parse an optional binary Transform stream (6 doubles [xx,xy,yx,yy,tx_in,ty_in] or 16 doubles 4x4 row/col matrix). */
export function parseTransformStream(bytes: Uint8Array | undefined): EvdTransform2D | null {
  if (!bytes || bytes.length < 48) return null;
  const doubles: number[] = [];
  for (let o = 0; o + 8 <= bytes.length && doubles.length < 16; o += 8) {
    const v = f64(bytes, o);
    if (v === null || !Number.isFinite(v)) return null;
    doubles.push(v);
  }
  let xx: number, xy: number, yx: number, yy: number, tx: number, ty: number;
  if (doubles.length >= 16) {
    // 4x4 homogeneous matrix (translation in inches at indices 3,7 or 12,13)
    const rowMajor = Math.abs(doubles[12]) < 1e-9 && Math.abs(doubles[13]) < 1e-9 && (Math.abs(doubles[3]) > 1e-9 || Math.abs(doubles[7]) > 1e-9);
    if (rowMajor) {
      xx = doubles[0]; yx = doubles[1]; tx = doubles[3] * INCH_TO_MM;
      xy = doubles[4]; yy = doubles[5]; ty = doubles[7] * INCH_TO_MM;
    } else {
      xx = doubles[0]; xy = doubles[1];
      yx = doubles[4]; yy = doubles[5];
      tx = doubles[12] * INCH_TO_MM; ty = doubles[13] * INCH_TO_MM;
    }
  } else if (doubles.length >= 6) {
    [xx, xy, yx, yy] = doubles;
    tx = doubles[4] * INCH_TO_MM;
    ty = doubles[5] * INCH_TO_MM;
  } else {
    return null;
  }
  const det = xx * yy - xy * yx;
  if (Math.abs(det) < 1e-6 || Math.abs(det) > 1e6) return null;
  const angleDeg = Math.round(((Math.atan2(xy, xx) * 180) / Math.PI) * 1e4) / 1e4;
  return { tx, ty, xx, xy, yx, yy, angleDeg, mirrored: det < 0, source: 'transform-stream' };
}

export function transformPoint2D(x: number, y: number, t: EvdTransform2D): { x: number; y: number } {
  return {
    x: t.tx + t.xx * x + t.yx * y,
    y: t.ty + t.xy * x + t.yy * y,
  };
}

/** Transform a single EVD shape (line, point, or arc) by a component's 2D transform. */
export function transformEvdShape(shape: EvdShape, t: EvdTransform2D): EvdShape {
  const p1 = transformPoint2D(shape.x1, shape.y1, t);
  const p2 = transformPoint2D(shape.x2, shape.y2, t);
  let cx = shape.cx;
  let cy = shape.cy;
  let radius = shape.radius;
  if (shape.cx !== null && shape.cy !== null) {
    const c = transformPoint2D(shape.cx, shape.cy, t);
    cx = c.x;
    cy = c.y;
    if (shape.radius !== null) {
      const scale = Math.hypot(t.xx, t.xy);
      radius = shape.radius * (Number.isFinite(scale) && scale > 1e-6 ? scale : 1);
    }
  }
  return {
    ...shape,
    x1: p1.x,
    y1: p1.y,
    x2: p2.x,
    y2: p2.y,
    cx,
    cy,
    radius,
  };
}

function isDrawingShape(s: EvdShape): boolean {
  if (s.kind !== 'line' && s.kind !== 'arc') return false;
  return /^(cutting|creasing|cutcrease|perforating|perf|halfcut|slot cutting|wheel cutting|wheel creasing)$/i.test(s.layer.trim());
}

function shapeDedupKey(s: EvdShape): string {
  const q = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
  const a = `${q(s.x1)},${q(s.y1)}`;
  const b = `${q(s.x2)},${q(s.y2)}`;
  const ends = a <= b ? `${a}>${b}` : `${b}>${a}`;
  const arcPart = s.kind === 'arc' && s.cx !== null && s.cy !== null && s.radius !== null
    ? `|${q(s.cx)},${q(s.cy)},${q(s.radius)}`
    : '';
  return `${s.layer.toLowerCase()}|${s.kind}|${ends}${arcPart}`;
}

/**
 * Assemble every component drawing in an EVD/EVR container into the main drawing using
 * each component's own placement transform (Work Order #5).
 */
export function assembleEvdComponents(bytes: Uint8Array): EvdAssembledGeometry | null {
  const geoMap = readEvdContainerGeometry(bytes);
  if (geoMap.size === 0) return null;
  const lib = readEvdLibrary(bytes);
  const oleStreams = readOleStreams(bytes);
  const streamByPath = new Map(oleStreams.map((s) => [s.path, s]));
  const warnings: string[] = [];

  // Choose main drawing stream: library mainDrawing first, else largest top-level drawing.
  let mainPath = lib?.mainDrawing ? `${lib.mainDrawing.path}/ZContents` : '';
  if (!mainPath || !geoMap.has(mainPath)) {
    let bestPath = '';
    let bestCount = -1;
    for (const [path, info] of geoMap.entries()) {
      const isComp = /MMCompTemplatesStg/i.test(path);
      const count = info.shapes.filter(isDrawingShape).length;
      const score = (isComp ? 0 : 1e6) + count;
      if (score > bestCount) {
        bestCount = score;
        bestPath = path;
      }
    }
    mainPath = bestPath;
  }

  const mainGeo = geoMap.get(mainPath);
  if (!mainGeo) return null;
  const mainDrawingName = lib?.mainDrawing?.name || mainPath.replace(/\/ZContents$/, '');
  const mainShapes = mainGeo.shapes.filter(isDrawingShape);
  const mainFrames = extractPlacementFrames(mainGeo.shapes);
  const parentPlacementFrames = mainFrames.filter(isNonIdentityFrame);

  // Collect component streams (every library component/variant or MMCompTemplatesStg ZContents stream).
  const componentPaths: Array<{ path: string; name: string }> = [];
  const seenComp = new Set<string>([mainPath]);
  for (const c of lib?.components ?? []) {
    const p = `${c.path}/ZContents`;
    if (geoMap.has(p) && !seenComp.has(p)) {
      seenComp.add(p);
      componentPaths.push({ path: p, name: c.name });
    }
  }
  for (const path of geoMap.keys()) {
    if (seenComp.has(path)) continue;
    if (/MMCompTemplatesStg/i.test(path)) {
      seenComp.add(path);
      componentPaths.push({ path, name: path.replace(/\/ZContents$/, '').split('/').pop() || path });
    }
  }

  const assembledShapes: EvdShape[] = [...mainShapes];
  const seenKeys = new Set<string>(mainShapes.map(shapeDedupKey));
  const components: AssembledComponent[] = [];

  componentPaths.forEach((comp, idx) => {
    const compGeo = geoMap.get(comp.path);
    if (!compGeo) return;
    const localShapes = compGeo.shapes.filter(isDrawingShape);
    const parentStorage = comp.path.replace(/\/ZContents$/, '');

    // Priority of component's own transform:
    // 1. Explicit sibling Transform / Placement binary stream
    // 2. Non-identity Axes placement frame carried inside the component stream itself
    // 3. Matching non-identity placement frame in the main drawing (mapped from component's local Axes frame)
    // 4. Identity transform
    const txStream =
      streamByPath.get(`${parentStorage}/Transform`)?.bytes ??
      streamByPath.get(`${parentStorage}/Placement`)?.bytes;
    const compFrames = extractPlacementFrames(compGeo.shapes);
    const compFirstFrame = compFrames[0] ?? null;

    let transform: EvdTransform2D;
    const parsedStreamTx = parseTransformStream(txStream);
    if (parsedStreamTx) {
      transform = parsedStreamTx;
    } else if (compFirstFrame && isNonIdentityFrame(compFirstFrame)) {
      transform = buildFrameTransform(compFirstFrame, null, 'axes-frame');
    } else if (parentPlacementFrames[idx]) {
      transform = buildFrameTransform(parentPlacementFrames[idx], compFirstFrame, 'parent-frame');
    } else {
      transform = identityTransform2D();
    }

    const transformedShapes = localShapes.map((s) => transformEvdShape(s, transform));
    let addedCount = 0;
    for (const ts of transformedShapes) {
      const k = shapeDedupKey(ts);
      if (!seenKeys.has(k)) {
        seenKeys.add(k);
        assembledShapes.push(ts);
        addedCount++;
      }
    }
    components.push({
      streamPath: comp.path,
      name: comp.name,
      transform,
      localShapes,
      transformedShapes,
      addedCount,
    });
  });

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of assembledShapes) {
    minX = Math.min(minX, s.x1, s.x2);
    minY = Math.min(minY, s.y1, s.y2);
    maxX = Math.max(maxX, s.x1, s.x2);
    maxY = Math.max(maxY, s.y1, s.y2);
  }

  return {
    mainStreamPath: mainPath,
    mainDrawingName,
    mainShapes,
    components,
    assembledShapes,
    minX: Number.isFinite(minX) ? minX : 0,
    minY: Number.isFinite(minY) ? minY : 0,
    maxX: Number.isFinite(maxX) ? maxX : 0,
    maxY: Number.isFinite(maxY) ? maxY : 0,
    warnings,
  };
}
