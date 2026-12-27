/**
 * Reader for EngView SYNERGY and Prinect Package Designer die-line files (.evd).
 *
 * The file is an OLE2 compound document (the same container as legacy .doc/.xls). Each drawing lives in a
 * stream named .../ZContents, zlib-compressed. Inside the inflated stream the objects are tagged records:
 *   tag 0x1010 + u32 length + bytes            a string
 *   tag 0x0b10 + string                        the layer name of the object that ends just before it
 *   tag 0x1003                                 start of a parameter record
 * Geometry is stored in inches; every coordinate here is converted to millimetres.
 *
 * Nothing in this file guesses. A stream that cannot be inflated, an object that cannot be parsed and a
 * parameter with no numeric value are all reported in `warnings`.
 */
import { resolveExpression } from './evdExpression';
import { parseParamTemplates, parseParamSymbols, LIBRARY_SYMBOLS, type MaterialEnv } from './paramTemplates';
import { unzlibSync, inflateSync } from 'fflate';
import { resolveDiametralArcs } from './arcSide';

/** Decompress a compressed EVD/EVR stream using fflate (zlib first, raw deflate fallback). */
export function inflateEvdStream(bytes: Uint8Array): Uint8Array {
  try {
    return unzlibSync(bytes);
  } catch {
    return inflateSync(bytes);
  }
}

export interface EvdStreamMeta {
  path: string;
  name: string;
  size: number;
  depth: number;
  isZContents: boolean;
  inflatedSize: number | null;
}

export interface EvdDrawingStreamSummary {
  streamPath: string;
  parentPath: string;
  drawingName: string;
  drawingKind: 'main' | '3d' | 'base' | 'component' | 'variant' | 'unknown';
  kindCode: number;
  depth: number;
  entityCount: number;
  arcCount: number;
  paramCount: number;
  entities: EvdEntity[];
  arcs: EvdArc[];
  params: EvdParam[];
}

export interface EvdEntity {
  name: string;
  layer: string;
  type: 'cut' | 'crease' | 'perf' | 'other';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface EvdArc {
  /**
   * The third point the file itself carries for this arc, in mm. In the older layout it is a point on the circle; in
   * the 73- and 97-byte layouts it is the point the record stores after the two ends, and what that point IS - the
   * centre or a point on the curve - is not stated by the file (C-260). Kept so the drawing can test both readings.
   */
  fileThirdPoint?: { x: number; y: number };
  name: string;
  layer: string;
  type: 'cut' | 'crease' | 'perf' | 'other';
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  p3: { x: number; y: number };
  cx: number;
  cy: number;
  r: number;
  ccw: boolean;
}

export interface EvdParam {
  name: string;
  formula: string;
  /** The number stored beside the expression. It is a CACHE and may lag; resolution says what the expression states. */
  value: number | null;
  /** What the expression resolves to, with a state and a reason - never a silent fallback to `value` (C-272). */
  resolution?: import('./evdExpression').Resolution;
  /** The number the record carried BEFORE resolution replaced it, kept so a resolved value can be checked against it. */
  storedValue?: number | null;
}

export interface EvdImportInfo {
  application: string;
  drawingName: string;
  drawingStreamPath: string;
  streamCount: number;
  /** Every stream present in the OLE2 container, not only the main drawing (Work Order #3). */
  allStreams?: EvdStreamMeta[];
  /** Every readable ZContents drawing stream in the container, at any depth (Work Order #3). */
  allDrawings?: EvdDrawingStreamSummary[];
  /** Non-main component/variant drawing streams read from the container (Work Order #3). */
  componentDrawings?: EvdDrawingStreamSummary[];
  /** The functions this file's own ParamTemplates stream carries (C-328). */
  functionLibrary?: import('./paramTemplates').FunctionLibrary;
  /** The enum tables this file's stream carries: member name to the number it stands for (C-328). */
  functionSymbols?: Record<string, number>;
  entities: EvdEntity[];
  arcs: EvdArc[];
  params: EvdParam[];
  /** Every parameter record as the file stores it, duplicates and all; `params` is one per name (the definition). */
  paramRecordsRaw?: EvdParam[];
  /**
   * Names an expression uses that the parameter table never defines. His files do carry them: "B" is used by
   * X2=B, X4=B-GLC, SBH1=B/2 and SA=atan(PH/(B/2)) in Pyramid-Powder-SnapLock and is defined nowhere, so its
   * value can only come from those dependents and from the flat net's own width. Reporting them is what stops the
   * reader inventing a parameter named B with the value 0, which is what it did until 2026-12-17.
   */
  undefinedParams?: string[];
  /**
   * Per parameter name, the record that supplied its value when the definition record stated none. A value that is
   * read is never inferred, so this names the record it came from - the shape of the SBH defect of 2026-12-17.
   */
  paramValueSource?: Record<string, { formula: string; value: number }>;
  /**
   * The parameter table of every component template in the file, one per template and NEVER merged: two templates may
   * define the same name with different values (152 such collisions across 63 of the 70 files, measured 2026-12-17),
   * so a flattened map would hand one component another component's parameter.
   */
  componentTables?: ComponentTable[];
  distinctParamNames: number;
  paramRecordCount: number;
  /** Rows where the expression is a plain number and the value the scan found contradicted it, so the expression won. */
  literalCorrected: number;
  /** Extent of the drawing as drawn by the importer, in mm. */
  blankWidthMM: number;
  blankHeightMM: number;
  /**
   * The extent of the file's own geometry, before the importer closes open cut ends. It differs from the drawn
   * extent on files with open ends (the burger file: 370.50 x 224.00 raw, 370.74 x 224.47 drawn).
   */
  fileBlankWidthMM: number;
  fileBlankHeightMM: number;
  minX: number;
  minY: number;
  layerCounts: Record<string, number>;
  openCutEndpoints: number;
  /**
   * Cut or crease records the reader could not read, counted by payload length. A record it cannot read is geometry
   * the drawing has and the net does not: 120 of them across nine files on 2026-12-17, all of them silent until this
   * field existed (payload 48, named C2, and payload 105, named Bz*).
   */
  unreadGeometryRecords: number;
  unreadPayloadLengths: Record<string, number>;
  arcTangentCutEnds: number;
  libraryRef: string | null;
  warnings: string[];
}

const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const INCH_TO_MM = 25.4;
// Record payload lengths, measured from the end of the object's name to its layer tag.
const LINE_PAYLOAD = 68;
/** The same line record with its 20 trailing bytes absent: six doubles and nothing else. 108 of them in nine files. */
const SHORT_LINE_PAYLOAD = 48;
const ARC_PAYLOAD = 73;
const ARC2_PAYLOAD = 97;
const LAYER_TAG = 0x0b10;
const STRING_TAG = 0x1010;


/** The side the library viewer draws an arc on: the shorter one between its ends. One expression, both paths. */
function viewerCcw(x1: number, y1: number, x2: number, y2: number, cx: number, cy: number): boolean {
  const a1 = Math.atan2(y1 - cy, x1 - cx);
  const a2 = Math.atan2(y2 - cy, x2 - cx);
  return (a2 - a1 + Math.PI * 4) % (Math.PI * 2) <= Math.PI;
}

export function isEvdContainer(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 512) return false;
  for (let i = 0; i < OLE_SIGNATURE.length; i++) {
    if (bytes[i] !== OLE_SIGNATURE[i]) return false;
  }
  return true;
}

function u16(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}
function u32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}
function u64(b: Uint8Array, o: number): number {
  return u32(b, o) + u32(b, o + 4) * 4294967296;
}

interface OleStream {
  path: string;
  name: string;
  size: number;
  bytes: Uint8Array;
}

interface DirEntry {
  id: number;
  name: string;
  type: number;
  left: number;
  right: number;
  child: number;
  start: number;
  size: number;
}

/** Read every stream of an OLE2 container with its full path. Returns an empty list if the header is unusable. */
export function readOleStreams(bytes: Uint8Array): OleStream[] {
  if (!isEvdContainer(bytes)) return [];
  const sectorShift = u16(bytes, 30);
  const miniShift = u16(bytes, 32);
  const sectorSize = 1 << sectorShift;
  const miniSize = 1 << miniShift;
  const numFat = u32(bytes, 44);
  const dirStart = u32(bytes, 48);
  const miniCutoff = u32(bytes, 56);
  const miniFatStart = u32(bytes, 60);
  const numMiniFat = u32(bytes, 64);
  const difatStart = u32(bytes, 68);

  const sector = (i: number): Uint8Array => {
    const s = (i + 1) * sectorSize;
    return bytes.subarray(s, Math.min(s + sectorSize, bytes.length));
  };

  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const v = u32(bytes, 76 + 4 * i);
    if (v < 0xfffffffa) fatSectors.push(v);
  }
  let next = difatStart;
  while (next < 0xfffffffa && fatSectors.length < numFat) {
    const sec = sector(next);
    const per = sectorSize / 4;
    for (let i = 0; i < per - 1; i++) {
      const v = u32(sec, 4 * i);
      if (v < 0xfffffffa) fatSectors.push(v);
    }
    next = u32(sec, 4 * (per - 1));
  }

  const fat: number[] = [];
  for (const s of fatSectors.slice(0, numFat)) {
    const sec = sector(s);
    for (let i = 0; i < sectorSize / 4; i++) fat.push(u32(sec, 4 * i));
  }

  const chain = (start: number): number[] => {
    const out: number[] = [];
    const seen = new Set<number>();
    let c = start;
    while (c < 0xfffffffa && !seen.has(c) && out.length < 100000) {
      seen.add(c);
      out.push(c);
      c = c < fat.length ? fat[c] : 0xfffffffe;
    }
    return out;
  };
  const readChain = (start: number, size?: number): Uint8Array => {
    const parts = chain(start).map(sector);
    const total = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const p of parts) {
      out.set(p, off);
      off += p.length;
    }
    return size !== undefined ? out.subarray(0, Math.min(size, out.length)) : out;
  };

  const dirBytes = readChain(dirStart);
  const entries: DirEntry[] = [];
  for (let i = 0; i + 128 <= dirBytes.length; i += 128) {
    const nameLen = u16(dirBytes, i + 64);
    const type = dirBytes[i + 66];
    if (type === 0 && nameLen === 0) continue;
    let name = '';
    for (let c = 0; c + 1 < Math.max(0, nameLen - 2); c += 2) {
      const code = dirBytes[i + c] | (dirBytes[i + c + 1] << 8);
      if (code === 0) break;
      name += String.fromCharCode(code);
    }
    entries.push({
      id: i / 128,
      name,
      type,
      left: u32(dirBytes, i + 68),
      right: u32(dirBytes, i + 72),
      child: u32(dirBytes, i + 76),
      start: u32(dirBytes, i + 116),
      size: u64(dirBytes, i + 120),
    });
  }
  if (entries.length === 0) return [];
  const root = entries[0];

  const miniFat: number[] = [];
  if (numMiniFat > 0) {
    const mb = readChain(miniFatStart);
    for (let i = 0; i + 4 <= mb.length; i += 4) miniFat.push(u32(mb, i));
  }
  const miniStream = root.size > 0 ? readChain(root.start, root.size) : new Uint8Array(0);

  const readStream = (e: DirEntry): Uint8Array => {
    if (e.size === 0) return new Uint8Array(0);
    if (e.size < miniCutoff) {
      const out: number[] = [];
      let c = e.start;
      const seen = new Set<number>();
      while (c < 0xfffffffa && !seen.has(c)) {
        seen.add(c);
        const s = c * miniSize;
        for (let i = s; i < Math.min(s + miniSize, miniStream.length); i++) out.push(miniStream[i]);
        c = c < miniFat.length ? miniFat[c] : 0xfffffffe;
      }
      return new Uint8Array(out.slice(0, Math.min(e.size, out.length)));
    }
    return readChain(e.start, e.size);
  };

  const parent = new Map<number, number>();
  const walk = (id: number, p: number) => {
    if (id >= entries.length || parent.has(id)) return;
    parent.set(id, p);
    walk(entries[id].left, p);
    walk(entries[id].right, p);
    walk(entries[id].child, id);
  };
  walk(0, -1);

  const pathOf = (id: number): string => {
    const names: string[] = [];
    let c: number | undefined = id;
    while (c !== undefined && c !== -1) {
      names.push(entries[c].name);
      c = parent.get(c);
    }
    return names.reverse().join('/');
  };

  const out: OleStream[] = [];
  for (const e of entries) {
    if (e.type !== 2) continue;
    out.push({ path: pathOf(e.id), name: e.name, size: e.size, bytes: readStream(e) });
  }
  return out;
}

interface ScannedString {
  start: number;
  text: string;
  end: number;
}

function scanStrings(buf: Uint8Array): ScannedString[] {
  const out: ScannedString[] = [];
  const n = buf.length;
  for (let i = 0; i + 8 <= n; i++) {
    if (buf[i] !== 0x10 || buf[i + 1] !== 0x10 || buf[i + 2] !== 0x00 || buf[i + 3] !== 0x00) continue;
    const len = u32(buf, i + 4);
    if (len > 4096 || i + 8 + len > n) continue;
    let text = '';
    for (let c = 0; c < len; c++) text += String.fromCharCode(buf[i + 8 + c]);
    out.push({ start: i, text, end: i + 8 + len });
    i += 7 + len;
  }
  return out;
}

/**
 * A LAYER NAME IS THE MACHINE, SO IT IS READ BY MEANING (main, 2026-12-20; Mido's rule that his layer names carry
 * the operation). Exact string equality read only two of his layer names, so a file whose folds live on
 * "3D View Creasing" opened with zero creases and its panels merged into one, and a file cut on "Half Cut",
 * "V-Cut", "Perforating" or "Dashed Knife" lost those lines. Every name below is a name HIS files actually carry
 * (layerCounts across the corpus); nothing here is a name we invented.
 *
 * "Plotting" is deliberately NOT a knife: it is the plot layer, the pen drawing of a shape, not a cut.
 */
const CUT_LAYERS = new Set(['cutting', 'cut', 'half cut', 'halfcut', 'v-cut', 'v cut', 'vcut', 'dashed knife', '3d view cutting']);
const CREASE_LAYERS = new Set(['creasing', 'crease', '3d view creasing']);
/**
 * A PERFORATION KEEPS ITS OWN NAME (main, 2026-12-20 15:51). Perforating and perforated were listed among the cut
 * layers, so a perf rule came through as a continuous knife. The name his files carry is the evidence; it is read as
 * 'perf' here and stays 'perf' through the drawing and into the DXF PERF layer.
 */
const PERF_LAYERS = new Set(['perforating', 'perforated', 'perforation', 'perf', 'microperf', 'dashed perforation']);
function layerType(layer: string): 'cut' | 'crease' | 'perf' | 'other' {
  const l = layer.trim().toLowerCase();
  if (PERF_LAYERS.has(l)) return 'perf';
  if (CUT_LAYERS.has(l)) return 'cut';
  if (CREASE_LAYERS.has(l)) return 'crease';
  return 'other';
}

function readDouble(buf: Uint8Array, at: number): number | null {
  if (at + 8 > buf.length) return null;
  const view = new DataView(buf.buffer, buf.byteOffset + at, 8);
  const v = view.getFloat64(0, true);
  return Number.isFinite(v) ? v : null;
}

interface RawDrawing {
  entities: EvdEntity[];
  arcs: EvdArc[];
  params: EvdParam[];
  paramValueSource?: Record<string, { formula: string; value: number }>;
  /** Every parameter record as the file stores it, duplicates and all; `params` is one per name (the definition). */
  paramRecordsRaw?: EvdParam[];
  /** Names an expression uses that the table never defines; their value has to come from the dependents. */
  undefinedParams?: string[];
  paramRecords: number;
  layerCounts: Record<string, number>;
  unparsedLayerTags: number;
  /** The payload lengths of the cut/crease records that could not be read, counted by length. */
  unreadPayloadLengths: Record<string, number>;
  pointRecords: number;
  auxiliaryTags: number;
  arcCandidates: number;
  literalCorrected: number;
  /**
   * Named records the reader did NOT read as geometry, counted by `name@layer` (2026-12-19, C-26x).
   *
   * The third instance of one class: the '#', the coerced ';', and now the named entity. His files carry named objects
   * on the Axes layer - Pt-1, L-2, L-3 - and the name test here is /^L\d+$/ or /^A\d+$/, so every one of them failed
   * the test and was dropped without a word. Measured across three of his files: 372 records, of which Pt1@Normal 51,
   * Pt-1@Axes 45, L-2@Axes 45, L-3@Axes 45 are the bulk. Nothing is read from them yet - they are placement frames as
   * far as the measurements go - but they are NAMED in the result instead of vanishing.
   */
  skippedNamed: Record<string, number>;
}

/**
 * Words an expression can carry that are not parameter references: the functions his formulas call, and the
 * enumeration values they compare against (an edge type is "Chamfer", a layer is "Cutting", a switch is "Yes"). The
 * list is not a guess about his files - every entry was seen in a formula on 2026-12-17 and none of them is a
 * quantity. Anything outside this list that the table never defines is reported as an undefined reference, because
 * that is a value the drawing uses and does not state.
 */
export const NON_PARAMETER_TOKENS = new Set([
  'ATAN', 'COS', 'SIN', 'TAN', 'SQRT', 'ABS', 'MIN', 'MAX', 'ROUND', 'IF', 'IF1', 'D', 'PI', 'LSCF', 'GLUECORR',
  'YES', 'NO', 'CUTTING', 'CREASING', 'AXES', 'NORMAL', 'FLAT', 'CHAMFER', 'LINEEXT', 'EDGETYPE', 'ACTIVEX',
  'SWITCH', 'CASE', 'AND', 'OR', 'NOT', 'TRUE', 'FALSE',
]);

export function parseDrawingStream(buf: Uint8Array, material?: MaterialEnv): RawDrawing {
  const strings = scanStrings(buf);
  const entities: EvdEntity[] = [];
  const arcs: EvdArc[] = [];
  const layerCounts: Record<string, number> = {};
  let unparsedLayerTags = 0;
  const unreadPayloadLengths: Record<string, number> = {};
  let pointRecords = 0;
  let auxiliaryTags = 0;
  let arcCandidates = 0;
  const skippedNamed: Record<string, number> = {};
  // A layer word is never an object's name. The walk below pairs a record with the string that precedes its layer tag,
  // and an object carrying a second layer tag leaves the layer word itself as the preceding string - counting those
  // would report a skipped entity that does not exist.
  const LAYER_WORDS = new Set(['Cutting', 'Creasing', 'Axes', 'Normal', 'Dimensions', 'Text']);

  // Every layer tag closes the object that ends just before it. Read the name that belongs to that object
  // and use the gap between the name and the tag to tell a line (8 doubles + 4 bytes) from an arc.
  // One object can carry a second layer tag. That tag has no record of its own, so counting it as an object
  // that failed to parse reported objects that are in fact drawn. Each name occurrence is read once.
  const taggedNames = new Set<number>();
  for (let i = 0; i + 8 <= buf.length; i++) {
    if (buf[i] !== 0x0b || buf[i + 1] !== 0x10 || buf[i + 2] !== 0x00 || buf[i + 3] !== 0x00) continue;
    const tagAt = i;
    let prev: ScannedString | null = null;
    for (const s of strings) {
      if (s.end <= tagAt) prev = s;
      else break;
    }
    if (!prev) continue;
    if (taggedNames.has(prev.start)) continue;
    taggedNames.add(prev.start);
    const gap = tagAt - prev.end;

    let layer = '';
    if (buf[tagAt + 4] === 0x10 && buf[tagAt + 5] === 0x10 && buf[tagAt + 6] === 0x00 && buf[tagAt + 7] === 0x00) {
      const len = u32(buf, tagAt + 8);
      if (len < 64 && tagAt + 12 + len <= buf.length) {
        for (let c = 0; c < len; c++) layer += String.fromCharCode(buf[tagAt + 12 + c]);
      }
    }
    layerCounts[layer || '(none)'] = (layerCounts[layer || '(none)'] ?? 0) + 1;

    // The record's own payload length says what it is: 68 bytes is a line, 73 an arc (two ends and the
    // centre), 97 an arc that carries a second extra point (a full circle is written this way). Classifying
    // by name and by the gap alone read a 73-byte arc as nothing at all, which is why the round corners in
    // some files were drawn as square corners: the record was skipped and the wall lines stopped at the
    // corner. The name is still accepted as a fallback below for the older layout.
    if (gap === ARC_PAYLOAD || gap === ARC2_PAYLOAD || (/^A\d+$/.test(prev.text) && gap > ARC2_PAYLOAD)) {
      arcCandidates++;
      const x1 = readDouble(buf, prev.end);
      const y1 = readDouble(buf, prev.end + 8);
      const x2 = readDouble(buf, prev.end + 24);
      const y2 = readDouble(buf, prev.end + 32);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        // The centre is the next triple; the 97-byte form carries a second one, so try each and keep the
        // first that is equidistant from both ends.
        let cx: number | null = null;
        let cy: number | null = null;
        const extraPoints = gap === ARC2_PAYLOAD ? 2 : gap === ARC_PAYLOAD ? 1 : 0;
        for (let k = 0; k < extraPoints; k++) {
          const px = readDouble(buf, prev.end + 48 + 24 * k);
          const py = readDouble(buf, prev.end + 56 + 24 * k);
          if (px === null || py === null) continue;
          if (Math.abs(Math.hypot(px - x1, py - y1) - Math.hypot(px - x2, py - y2)) < 1e-9) {
            cx = px;
            cy = py;
            break;
          }
        }
        let arc: EvdArc | null = null;
        if (cx !== null && cy !== null) {
          const r = Math.hypot(x1 - cx, y1 - cy);
          const a1 = Math.atan2(y1 - cy, x1 - cx);
          const a2 = Math.atan2(y2 - cy, x2 - cx);
          let sweep = a2 - a1;
          while (sweep <= -Math.PI) sweep += 2 * Math.PI;
          while (sweep > Math.PI) sweep -= 2 * Math.PI;
          const am = a1 + sweep / 2;
          arc = {
            name: prev.text,
            layer,
            type: layerType(layer),
            p1: { x: x1 * INCH_TO_MM, y: y1 * INCH_TO_MM },
            p2: { x: (cx + r * Math.cos(am)) * INCH_TO_MM, y: (cy + r * Math.sin(am)) * INCH_TO_MM },
            p3: { x: x2 * INCH_TO_MM, y: y2 * INCH_TO_MM },
            cx: cx * INCH_TO_MM,
            cy: cy * INCH_TO_MM,
            r: r * INCH_TO_MM,
            fileThirdPoint: { x: cx * INCH_TO_MM, y: cy * INCH_TO_MM },
            // The side is decided on the millimetre values, with the same expression the library viewer uses
            // (EvdLibraryViewer arcCcw). Deciding it here on the inch values instead put two semicircles of the
            // corpus on opposite sides in the two paths, because a semicircle sits exactly on the branch point
            // and the last bit of an inch-to-mm conversion is enough to move it across.
            ccw: viewerCcw(x1 * INCH_TO_MM, y1 * INCH_TO_MM, x2 * INCH_TO_MM, y2 * INCH_TO_MM, cx * INCH_TO_MM, cy * INCH_TO_MM),
          };
        } else {
          // Older layout: the record gives three points on the circle and no centre of its own.
          const fit = circleThrough(
            { x: x1 * INCH_TO_MM, y: y1 * INCH_TO_MM },
            { x: x2 * INCH_TO_MM, y: y2 * INCH_TO_MM },
            { x: (readDouble(buf, prev.end + 48) ?? NaN) * INCH_TO_MM, y: (readDouble(buf, prev.end + 56) ?? NaN) * INCH_TO_MM }
          );
          if (fit) {
            const filePoint = { x: (readDouble(buf, prev.end + 48) ?? NaN) * INCH_TO_MM, y: (readDouble(buf, prev.end + 56) ?? NaN) * INCH_TO_MM };
            const fa1 = Math.atan2(y1 - fit.cy, x1 - fit.cx);
            const fa2 = Math.atan2(y2 - fit.cy, x2 - fit.cx);
            let fsweep = fa2 - fa1;
            while (fsweep <= -Math.PI) fsweep += 2 * Math.PI;
            while (fsweep > Math.PI) fsweep -= 2 * Math.PI;
            const fam = fa1 + fsweep / 2;
            arc = {
              name: prev.text,
              layer,
              type: layerType(layer),
              p1: { x: x1 * INCH_TO_MM, y: y1 * INCH_TO_MM },
              p2: { x: (fit.cx + fit.r * Math.cos(fam)) * INCH_TO_MM, y: (fit.cy + fit.r * Math.sin(fam)) * INCH_TO_MM },
              p3: { x: x2 * INCH_TO_MM, y: y2 * INCH_TO_MM },
              cx: fit.cx,
              cy: fit.cy,
              r: fit.r,
              ccw: fsweep > 0,
              // The file's own point on the circle. It is the only witness to WHICH SIDE of the chord the arc runs
              // on; the midpoint below is ours, computed from the sweep, so a test against it cannot fail (2026-12-17).
              fileThirdPoint: Number.isFinite(filePoint.x) && Number.isFinite(filePoint.y) ? filePoint : undefined,
            };
          }
        }
        if (arc) arcs.push(arc);
      }
      continue;
    }

    // A SHORT LINE IS STILL A LINE (2026-12-18). Nine files carry 108 cut records with a 48-byte payload: six doubles
    // and nothing else, the same six as the 68-byte form with its 20 trailing bytes missing. Read on 2026-12-17 they
    // were dropped in silence - all of them named C2, 10 to 15 mm long, on the Cutting layer - and the boxes that carry
    // them (Burger, Food-Tray, 6C-Pizza, TB) were opened with those cuts missing. The layout is the same six doubles:
    // x1, y1, 0, x2, y2, 0.
    if (gap === LINE_PAYLOAD || gap === SHORT_LINE_PAYLOAD || (/^L\d+$/.test(prev.text) && gap >= LINE_PAYLOAD)) {
      const vals: number[] = [];
      for (let k = 0; k < 6; k++) {
        const v = readDouble(buf, prev.end + 8 * k);
        if (v === null) break;
        vals.push(v);
      }
      if (vals.length === 6) {
        entities.push({
          name: prev.text,
          layer,
          type: layerType(layer),
          x1: vals[0] * INCH_TO_MM,
          y1: vals[1] * INCH_TO_MM,
          x2: vals[3] * INCH_TO_MM,
          y2: vals[4] * INCH_TO_MM,
        });
      }
      continue;
    }

    const geomLayer = layerType(layer) !== 'other';
    const namedSkip = (n: string) => {
      if (!n || LAYER_WORDS.has(n) || /^\d+(\.\d+)?$/.test(n)) return;
      const key = `${n}@${layer || '(none)'}`;
      skippedNamed[key] = (skippedNamed[key] ?? 0) + 1;
    };
    if (!geomLayer) {
      if (layer === 'Normal' && gap >= 24) { pointRecords++; namedSkip(prev.text); }
      else { auxiliaryTags++; if (gap >= 16) namedSkip(prev.text); }
    } else if (gap >= 24) {
      unparsedLayerTags++;
      unreadPayloadLengths[String(gap)] = (unreadPayloadLengths[String(gap)] ?? 0) + 1;
      namedSkip(prev.text);
    } else {
      auxiliaryTags++;
      if (gap >= 16) namedSkip(prev.text);
    }
  }

  // Parameter records: 0x1003, name, formula, optional value-as-text, two empty strings, then the double.
  const params: EvdParam[] = [];
  let paramRecords = 0;
  let literalCorrected = 0;
  for (let k = 0; k + 3 < strings.length; k++) {
    const name = strings[k].text;
    // THE NAME LENGTH WAS A GUESS AT HIS ABBREVIATIONS, AND IT WAS TOO SHORT (2026-12-19, C-270). It allowed four
    // characters, which is right for A, PH, TEH, GLC and wrong for every longer name he actually uses: alpha1, alpha2,
    // gama1, gama2, CLFC1, CLFC2, CreaseOffset. Measured on 3C-CrashLock's EVStream329: the file states alpha1 = 60 and
    // alpha2 = 50 in the plain record layout - name, value text, empty strings, the double - and the four-character gate
    // threw both away, which is why component 1's formulas looked like they used names the file never declares. The gate
    // is now a shape rather than a length, and the words that are never parameter names (layer names, functions, switch
    // keywords) are rejected by the reader's own NON_PARAMETER_TOKENS list instead of by counting characters.
    if (!/^[A-Za-z][A-Za-z0-9_]{0,15}$/.test(name)) continue;
    if (NON_PARAMETER_TOKENS.has(name.toUpperCase())) continue;
    // A LAYER NAME IS NOT A PARAMETER. Widening the length gate let layer words through - v_04_116-1b82dec1 states a line
    // L145 on the layer "HalfCut", and "HalfCut" then read as a parameter with a value taken from the bytes that follow
    // (1.7e-312, which is not a number any record states). The layer vocabulary is the file's own: it is the set of layer
    // tags this stream already used, so this rejects his words rather than a list of ours.
    if (layerCounts[name] !== undefined) continue;
    // TWO LAYOUTS, and the second one was invisible until 2026-12-19 (C-270). The first states the value as text, leaves
    // two empty strings and then the double. The second MIRRORS the record: name, the value twice, then the name again
    // (alpha1 / 60 / 60 / alpha1, and for an expression beta / 180-alpha2-alpha1 / 180-alpha2-alpha1 / beta). Requiring the
    // empty strings alone dropped every mirrored record: in 3C-CrashLock that hid alpha1 = 60 and alpha2 = 50 in
    // EVStream329, so component 1's formulas looked like they used names the file never declares. Measured before the fix
    // on that stream: 61 strings, 9 records read, and alpha1 and alpha2 absent; the mirrored test reads them.
    const mirrored =
      strings[k + 3].text === name &&
      strings[k + 1].text !== '' &&
      strings[k + 1].text === strings[k + 2].text;
    // THIRD LAYOUT (2026-12-19, C-271): name, a plain number, ONE empty string, then the next record's name. Measured on
    // 1C-Regular Tube-d639ab93.evd, which states B = 40 this way; requiring two empty strings threw the record away and a
    // later expression-less B record became the definition, so we read B = 0 - the box width. The witnesses are the file's
    // own arithmetic: PH = B - 4*d() reads 38 with d() = 0.5, so B = 40; X3 = B reads 40; X1 = B - GLC reads 39.5.
    // The rule is deliberately narrow: the value must be a PLAIN NUMBER (so an expression is not swallowed), and the name
    // must not be an entity name (L12, A7, F3), because entity records also carry a number and accepting those would
    // invent a parameter for every line on the drawing.
    const thirdLayout =
      strings[k + 3].text !== '' &&
      strings[k + 2].text === '' &&
      /^-?\d+(\.\d+)?$/.test(strings[k + 1].text) &&
      !/^[LAF]\d+$/.test(name);
    if (strings[k + 3].text !== '' && !mirrored && !thirdLayout) continue;
    // A name-like string can be another record's EXPRESSION rather than a record of its own ("B" in X2=B). Dropping
    // those on contiguity alone was tried on 2026-12-17 and REVERTED: it removed 9,085 records across his 70 files
    // and left N1..N20 undefined in toplock-crash-bottom, where the file does carry a record for N1 with the value
    // 15. Contiguity is not a reliable discriminator - a text-valued record puts its strings flush together too - so
    // the reader keeps the record and the caller decides, from the dependents, whether its value was ever stated.
    // What is reported instead is `undefinedParams`: a name an expression uses that no record defines.
    const formula = strings[k + 1].text;
    let value: number | null = null;
    for (let off = 0; off <= 8; off++) {
      const v = readDouble(buf, strings[k + 3].end + off);
      if (v !== null && Math.abs(v) < 1e6) {
        value = Math.round(v * 1e6) / 1e6;
        break;
      }
    }
    // A parameter whose expression is a plain number carries that number as its value. The double that follows the
    // record is found by scanning a few bytes, and for the smallest literals (0.01, 0.1) that scan lands on a 0 that
    // belongs to something else: measured 2026-12-13, 35 of 703 literal rows across his 21 files carried a value that
    // contradicted their own expression. Where the expression states the number, it wins - that is the file's own
    // statement, and the invariant (literal expression equals value) is checkable, so it is checked rather than hoped.
    if (value !== null && /^-?\d+(\.\d+)?$/.test(formula.trim())) {
      const literal = Number(formula.trim());
      if (Math.abs(literal - value) > 1e-6) {
        value = literal;
        literalCorrected++;
      }
    }
    paramRecords++;
    params.push({ name, formula, value });
  }

  // A parameter's DEFINITION is the first record that states an expression; the records that follow it with no
  // expression are not definitions of it. Measured 2026-12-16 across his 21 files (tools/_fidOrder.ts): of 1,266
  // distinct names, 1,053 already state an expression on their first record, only 14 state it later, and 3,446
  // records with no expression sit AFTER a defined record for the same name. Handing on the last record - which is
  // what this reader did - compared the index's published table against those trailing empties: value agreement was
  // 17.8% of the 428 shared parameters before and 58.4% after (tools/_fidRule.ts). The change is the file's own
  // order, not a preference for the value that happens to agree, and the raw list is kept so nothing is lost.
  // First-name-declares-value (Work Order #4): the FIRST occurrence of a parameter name declares its value.
  // A later duplicate record never overwrites a first record that already states a formula or finite value.
  const definedByName = new Map<string, EvdParam>();
  for (const pr of params) {
    const key = pr.name.toUpperCase();
    const held = definedByName.get(key);
    if (!held) { definedByName.set(key, pr); continue; }
    const heldHasValue = held.value !== null && Number.isFinite(held.value);
    const heldHasFormula = String(held.formula ?? '').trim() !== '';
    if (!heldHasFormula && !heldHasValue && (String(pr.formula ?? '').trim() !== '' || pr.value !== null)) {
      definedByName.set(key, pr);
    }
  }
  // A name's VALUE can sit on a record later than its definition. Measured 2026-12-17 on Pyramid-Powder-SnapLock:
  // SBH has two records, ("SBH1", 0) and ("SBH2", 42); the definition is the first and carries no value, and 42 is
  // the number STH = SBH-UL*STLL*LSC stores 41.50 from, to the last digit. So when the definition record states no
  // value, the first later record for the same name that states one supplies it, and the record is reported.
  const valueSource: Record<string, { formula: string; value: number }> = {};
  const laterByName = new Map<string, EvdParam[]>();
  for (const pr of params) {
    const key = pr.name.toUpperCase();
    if (!laterByName.has(key)) laterByName.set(key, []);
    laterByName.get(key)!.push(pr);
  }
  for (const [key, def] of definedByName) {
    if (def.value !== null && Math.abs(def.value) > 1e-9) continue;
    // A definition whose expression is a plain number STATES its value; a later record cannot override it. Without
    // this, IPC1 ("0") took 10.352762 from a later record and broke the invariant that a literal expression equals
    // its own value - measured by tools/checks/evdParamValues.check.ts on 5 rows the first time this ran.
    if (/^-?\d+(\.\d+)?$/.test(String(def.formula ?? '').trim())) continue;
    const list = laterByName.get(key) ?? [];
    const stated = list.find((r) => r !== def && r.value !== null && Math.abs(r.value) > 1e-9);
    if (!stated) continue;
    valueSource[def.name] = { formula: String(stated.formula ?? ''), value: Number(stated.value) };
    def.value = stated.value;
  }
  const paramsByDefinition = [...definedByName.values()];
  // Resolve what each definition STATES, against the expressions declared in this same component (C-272). The stored
  // number stays where it is for the consumers that still read it, but every definition now carries its resolution and
  // its reason, so a caller can tell a resolved value from a cache.
  {
    const exprByName = new Map<string, string>();
    for (const pr of paramsByDefinition) exprByName.set(String(pr.name).toUpperCase(), String(pr.formula ?? ''));
    const lookup = (n: string) => exprByName.get(n.toUpperCase());
    for (const pr of paramsByDefinition) {
      const r = resolveExpression(String(pr.formula ?? ''), lookup, material);
      pr.resolution = r;
      pr.storedValue = pr.value;
      // THE CONSUMER SWITCH (main, 2026-12-19 02:10): the reported value is the one the EXPRESSION states, not the cache
      // stored beside it. A record with no expression keeps its number, because the number is all it states; a record
      // whose expression is a keyword, or cannot be resolved, reports NO value and carries the reason. Measured before
      // this change: in 1,449 of 2,667 checkable formulas the stored number disagreed with the expression.
      if (r.state === 'literal' || r.state === 'resolved') pr.value = r.value;
      else if (r.state === 'keyword' || r.state === 'unresolved') pr.value = null;
      // 'stored' (no expression at all) keeps the number it carries.
    }
  }
  const undefinedNames = new Set<string>();
  for (const pr of paramsByDefinition) {
    for (const tok of String(pr.formula ?? '').match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []) {
      if (definedByName.has(tok.toUpperCase())) continue;
      if (NON_PARAMETER_TOKENS.has(tok.toUpperCase())) continue;
      undefinedNames.add(tok);
    }
  }

  return { entities, arcs, params: paramsByDefinition, paramRecords, paramRecordsRaw: params, undefinedParams: [...undefinedNames], paramValueSource: valueSource, literalCorrected, layerCounts, unparsedLayerTags, unreadPayloadLengths, pointRecords, auxiliaryTags, arcCandidates, skippedNamed };
}

function circleThrough(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number }
): { cx: number; cy: number; r: number; ccw: boolean } | null {
  const d = 2 * (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y));
  if (Math.abs(d) < 1e-9) return null;
  const s1 = p1.x * p1.x + p1.y * p1.y;
  const s2 = p2.x * p2.x + p2.y * p2.y;
  const s3 = p3.x * p3.x + p3.y * p3.y;
  const cx = (s1 * (p2.y - p3.y) + s2 * (p3.y - p1.y) + s3 * (p1.y - p2.y)) / d;
  const cy = (s1 * (p3.x - p2.x) + s2 * (p1.x - p3.x) + s3 * (p2.x - p1.x)) / d;
  const r = Math.hypot(p1.x - cx, p1.y - cy);
  const cross = (p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x);
  return { cx, cy, r, ccw: cross > 0 };
}

// True when (x,y) lies on the arc itself, not only on its circle: on the arc's own sweep, within 0.05 mm.
function arcCoversPoint(a: EvdArc, x: number, y: number): boolean {
  const d = Math.hypot(x - a.cx, y - a.cy);
  if (Math.abs(d - a.r) > 0.05) return false;
  const ang = (px: number, py: number) => (Math.atan2(py - a.cy, px - a.cx) * 180) / Math.PI;
  const norm = (v: number) => {
    let t = v;
    while (t < 0) t += 360;
    while (t >= 360) t -= 360;
    return t;
  };
  const a1 = ang(a.p1.x, a.p1.y);
  const a3 = ang(a.p3.x, a.p3.y);
  const at = ang(x, y);
  const span = a.ccw ? norm(a3 - a1) : norm(a1 - a3);
  const rel = a.ccw ? norm(at - a1) : norm(a1 - at);
  return rel <= span + 0.05 || rel >= 359.95;
}

function latin1Has(haystack: Uint8Array, needle: string): boolean {
  const n = needle.length;
  if (n === 0) return false;
  outer: for (let i = 0; i + n <= haystack.length; i++) {
    for (let c = 0; c < n; c++) {
      if (haystack[i + c] !== needle.charCodeAt(c)) continue outer;
    }
    return true;
  }
  return false;
}

function findLibraryRef(bytes: Uint8Array): string | null {
  const marker = '.evr';
  const n = marker.length;
  for (let i = 0; i + n <= bytes.length; i++) {
    let hit = true;
    for (let c = 0; c < n; c++) {
      if (bytes[i + c] !== marker.charCodeAt(c)) {
        hit = false;
        break;
      }
    }
    if (!hit) continue;
    let start = i;
    while (start > 0 && bytes[start - 1] >= 0x20 && bytes[start - 1] <= 0x7e) start--;
    let end = i + n;
    while (end < bytes.length && bytes[end] >= 0x20 && bytes[end] <= 0x7e) end++;
    const name = String.fromCharCode(...Array.from(bytes.subarray(start, end))).trim();
    if (name.length >= 4 && name.length <= 120) return name;
  }
  return null;
}

function readDrawingType(stream: Uint8Array | undefined): string {
  if (!stream || stream.length < 8) return '';
  const count = u32(stream, 4);
  if (count <= 0 || count > 512) return '';
  let out = '';
  for (let c = 0; c < count; c++) {
    const code = stream[8 + c * 2] | (stream[9 + c * 2] << 8);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out.trim();
}

/**
 * Read an .evd file. Returns null when the file is not an OLE2 container or carries no drawing at all;
 * every partial result is described in `warnings` rather than dropped silently.
 */
/**
 * Read one drawing out of an EVD container.
 *
 * A container holds 2 to 10 COMPLETE drawings stacked at the same origin - not pieces laid out on a sheet: the body,
 * the lid, the insert and the dividers of one box, each its own drawing. Measured on Mido's own set, 3 of 70 files
 * carry more than one (4c-wall-with-lid 2, Dividers-Currugated 3).
 *
 * With no options this returns the drawing with the most cut or crease entities, which is the behaviour every existing
 * caller depends on and which is left byte-identical. Pass `streamPath` to read one named drawing, and use
 * `listEvdDrawings` to see them all. A caller that takes the first or largest and stops loses the lid, and a box whose
 * lid is a separate drawing cannot have its lid direction changed because the lid is not in the model to turn.
 */
export function readEvd(
  bytes: Uint8Array,
  opts?: { streamPath?: string; thicknessMM?: number; fluteMM?: number }
): EvdImportInfo | null {
  if (!isEvdContainer(bytes)) return null;
  const warnings: string[] = [];
  const streams = readOleStreams(bytes);
  if (streams.length === 0) return null;

  const byPath = new Map<string, OleStream>();
  for (const s of streams) byPath.set(s.path, s);
  // HIS FUNCTION LIBRARY, FROM THIS FILE (C-327). Read before the drawing so every expression can call it.
  const templateBytes = streams.find((s) => s.name === 'ParamTemplates')?.bytes;
  const material: MaterialEnv = {
    library: parseParamTemplates(templateBytes),
    thickness: opts?.thicknessMM,
    flute: opts?.fluteMM,
    // THE FILE'S OWN ENUM TABLES FIRST; the fallback table only fills names this file does not state.
    symbols: { ...LIBRARY_SYMBOLS, ...parseParamSymbols(templateBytes) },
  };

  const KIND_BY_CODE: Record<number, 'main' | '3d' | 'base' | 'component' | 'variant'> = {
    17: 'main',
    10: '3d',
    18: 'base',
    19: 'component',
    20: 'variant',
  };
  const readKindCode = (stream: Uint8Array | undefined): number =>
    stream && stream.length >= 4 ? u32(stream, 0) : -1;

  // Read EVERY stream in the container via fflate, not only the main drawing (Work Order #3).
  const allStreams: EvdStreamMeta[] = [];
  const allDrawings: EvdDrawingStreamSummary[] = [];
  const parsedByPath = new Map<string, { stream: OleStream; drawing: RawDrawing; summary: EvdDrawingStreamSummary }>();

  for (const s of streams) {
    const depth = s.path.split('/').length;
    const isZ = s.name === 'ZContents';
    if (!isZ) {
      allStreams.push({ path: s.path, name: s.name, size: s.size, depth, isZContents: false, inflatedSize: null });
      continue;
    }
    let inflated: Uint8Array;
    try {
      inflated = inflateEvdStream(s.bytes);
    } catch {
      allStreams.push({ path: s.path, name: s.name, size: s.size, depth, isZContents: true, inflatedSize: null });
      warnings.push(`Stream ${s.path} could not be inflated and was skipped.`);
      continue;
    }
    allStreams.push({ path: s.path, name: s.name, size: s.size, depth, isZContents: true, inflatedSize: inflated.length });
    const drawing = parseDrawingStream(inflated, material);
    const parent = s.path.replace(/\/ZContents$/, '');
    const dtBytes = byPath.get(`${parent}/DrawingType`)?.bytes;
    const kindCode = readKindCode(dtBytes);
    const drawingNameForStream = readDrawingType(dtBytes) || parent.split('/').pop() || s.path;
    let drawingKind: EvdDrawingStreamSummary['drawingKind'] = KIND_BY_CODE[kindCode] ?? 'unknown';
    if (drawingKind === 'unknown' && /MMCompTemplatesStg/i.test(s.path)) drawingKind = 'component';
    const geom = drawing.entities.filter((e) => e.type !== 'other');
    const summary: EvdDrawingStreamSummary = {
      streamPath: s.path,
      parentPath: parent,
      drawingName: drawingNameForStream,
      drawingKind,
      kindCode,
      depth,
      entityCount: geom.length,
      arcCount: drawing.arcs.length,
      paramCount: drawing.params.length,
      entities: geom,
      arcs: drawing.arcs,
      params: drawing.params,
    };
    allDrawings.push(summary);
    parsedByPath.set(s.path, { stream: s, drawing, summary });
  }

  // Pick the primary drawing: explicit streamPath first; otherwise prefer depth-3/main/depth-2 with geometry,
  // falling back to any readable ZContents stream across all depths (supports both .evd and .evr containers).
  let best: { stream: OleStream; drawing: RawDrawing } | null = null;
  if (opts?.streamPath) {
    const hit = parsedByPath.get(opts.streamPath);
    if (hit) best = { stream: hit.stream, drawing: hit.drawing };
  } else {
    const rankScore = (entry: { stream: OleStream; drawing: RawDrawing; summary: EvdDrawingStreamSummary }) => {
      const geomCount = entry.summary.entityCount + entry.summary.arcCount;
      const isMain = entry.summary.drawingKind === 'main';
      const isComp = entry.summary.drawingKind === 'component' || entry.summary.drawingKind === 'variant' || /MMCompTemplatesStg/i.test(entry.stream.path);
      const isTopLevel = entry.summary.depth <= 3;
      const tier = isMain && geomCount > 0 ? 4 : !isComp && isTopLevel && geomCount > 0 ? 3 : !isComp && geomCount > 0 ? 2 : geomCount > 0 ? 1 : 0;
      return tier * 1e7 + geomCount * 100 + entry.summary.paramCount;
    };
    let bestScore = -1;
    for (const entry of parsedByPath.values()) {
      const score = rankScore(entry);
      if (entry.summary.entityCount + entry.summary.arcCount === 0 && entry.summary.paramCount === 0) continue;
      if (score > bestScore) {
        bestScore = score;
        best = { stream: entry.stream, drawing: entry.drawing };
      }
    }
  }
  if (!best) return null;

  const parentPath = best.stream.path.replace(/\/ZContents$/, '');

  // THE DRAWING THE FILE KEEPS MERGED IS THE ONE TO READ (Mido, 2026-12-26, through main: the imported project must
  // look like the EngView preview, and the checks must not judge his file by our model). An EngView file stores the
  // drawing twice: once with every part carrying its own closed outline - which is what makes the box read as cut
  // into pieces - and once already merged, in a stream under the drawing's own stream. Measured on
  // Burger-1a333e3f: the raw EVStream1 holds 325 records (136 cut or crease) and its child EVStream21 holds 81, all
  // of them cut or crease, with the two holes as closed circles the raw stream does not contain at all (it carries
  // only their 10 mm chords). The reader has drawn the child since 2026-12-26; this is the same rule in the import,
  // so the two paths cannot show him two different boxes.
  //
  // The child is taken only when it is the same drawing: the same box within a millimetre, every entity on a drawing
  // layer, and fewer records than the parent. Anything else is left alone.
  const DRAWING_LAYERS = new Set(['cut', 'crease', 'perf']);
  const boxOf = (d: RawDrawing) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const e of d.entities) {
      if (e.type === 'other') continue;
      for (const [x, y] of [[e.x1, e.y1], [e.x2, e.y2]] as [number, number][]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    return { minX, minY, maxX, maxY };
  };
  let mergedFrom: { path: string; raw: number; merged: number } | null = null;
  {
    const parentBox = boxOf(best.drawing);
    const parentCount = best.drawing.entities.filter((e) => e.type !== 'other').length;
    const children = streams.filter(
      (s) => s.name === 'ZContents' && s.path.startsWith(`${parentPath}/`) && s.path !== best!.stream.path
    );
    let chosen: { stream: OleStream; drawing: RawDrawing } | null = null;
    for (const s of children) {
      let inflated: Uint8Array;
      try { inflated = inflateEvdStream(s.bytes); } catch { continue; }
      const d = parseDrawingStream(inflated, material);
      const geom = d.entities.filter((e) => e.type !== 'other');
      if (!geom.length) continue;
      if (!geom.every((e) => DRAWING_LAYERS.has(String(e.type)))) continue;
      const b = boxOf(d);
      const sameBox =
        Math.abs(b.minX - parentBox.minX) <= 1 && Math.abs(b.maxX - parentBox.maxX) <= 1 &&
        Math.abs(b.minY - parentBox.minY) <= 1 && Math.abs(b.maxY - parentBox.maxY) <= 1;
      if (!sameBox) continue;
      if (geom.length >= parentCount) continue;
      if (!chosen || geom.length > chosen.drawing.entities.filter((e) => e.type !== 'other').length) chosen = { stream: s, drawing: d };
    }
    if (chosen) {
      mergedFrom = { path: chosen.stream.path, raw: parentCount, merged: chosen.drawing.entities.filter((e) => e.type !== 'other').length };
      best = chosen;
    }
  }

  const drawingName = readDrawingType(byPath.get(`${parentPath}/DrawingType`)?.bytes);
  if (!drawingName) warnings.push('The drawing name stream (DrawingType) is missing or unreadable.');

  const drawing = best.drawing;
  const geo = drawing.entities.filter((e) => e.type !== 'other');

  // A semicircle carries no direction in the record: its sweep is +pi or -pi, and which of the two comes
  // down to the last bit of the angle subtraction. It is drawn exactly as the record has it, which is what the
  // library viewer does too, so the two paths cannot disagree on the same file. What the inside test would have
  // said is reported in the warnings and never applied.
  const diametral = resolveDiametralArcs(drawing.entities, drawing.arcs);
  for (const d of diametral) {
    const fmt = (p: { x: number; y: number }) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)})`;
    if (!d.ambiguous) {
      warnings.push(
        `Arc ${d.index} is a semicircle whose stored direction is not determined by the file; it is drawn as the file stores it, reaching ${fmt(d.drawnSide)}. The inside test would put it at ${fmt(d.otherSide)}, and that is not applied: the viewer and the import draw the same arc the same way.`
      );
    } else {
      warnings.push(
        `Arc ${d.index} is a semicircle whose stored direction is not determined by the file, and the drawing cannot settle it: both candidate sides are ${d.drawnInside ? 'inside' : 'outside'} the blank, reaching ${fmt(d.drawnSide)} and ${fmt(d.otherSide)}. It is drawn as the file stores it.`
      );
    }
  }
  const xs = geo.flatMap((e) => [e.x1, e.x2]);
  const ys = geo.flatMap((e) => [e.y1, e.y2]);
  for (const a of drawing.arcs) {
    // The three defining points do not reach the widest point of an arc: a quarter-round's bulge sits outside the
    // triangle its ends and midpoint make. Taking only those points made the blank read 0.24 mm narrow on the
    // burger file (370.50 where the drawing measures 370.74). So the arc's own extremes are included: the two
    // ends, plus each axis crossing that actually lies on the swept part.
    xs.push(a.p1.x, a.p2.x, a.p3.x);
    ys.push(a.p1.y, a.p2.y, a.p3.y);
    const a1 = Math.atan2(a.p1.y - a.cy, a.p1.x - a.cx);
    const a3 = Math.atan2(a.p3.y - a.cy, a.p3.x - a.cx);
    const TWO_PI = Math.PI * 2;
    const sweep = a.ccw
      ? ((a3 - a1) % TWO_PI + TWO_PI) % TWO_PI
      : ((a1 - a3) % TWO_PI + TWO_PI) % TWO_PI;
    const onArc = (t: number) => {
      const rel = a.ccw ? ((t - a1) % TWO_PI + TWO_PI) % TWO_PI : ((a1 - t) % TWO_PI + TWO_PI) % TWO_PI;
      return rel <= sweep + 1e-9;
    };
    for (const t of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
      if (!onArc(t)) continue;
      const x = a.cx + a.r * Math.cos(t);
      const y = a.cy + a.r * Math.sin(t);
      xs.push(x);
      ys.push(y);
    }
  }
  const minX = xs.length ? Math.min(...xs) : 0;
  const minY = ys.length ? Math.min(...ys) : 0;
  const maxX = xs.length ? Math.max(...xs) : 0;
  const maxY = ys.length ? Math.max(...ys) : 0;

  // Open cut endpoints: a point used by exactly one cut end. A cut end that lands on a corner arc is shared with
  // that arc (a wall line meets the arc tangentially), and a relief nick ends free on purpose. Both are counted
  // and reported as they are, not treated as a gap in what was read.
  const endpointUse = new Map<string, number>();
  const endpointPoint = new Map<string, { x: number; y: number }>();
  const key = (x: number, y: number) => `${Math.round(x * 100)},${Math.round(y * 100)}`;
  for (const e of geo) {
    if (e.type !== 'cut') continue;
    for (const p of [
      { x: e.x1, y: e.y1 },
      { x: e.x2, y: e.y2 },
    ]) {
      const k = key(p.x, p.y);
      endpointUse.set(k, (endpointUse.get(k) ?? 0) + 1);
      if (!endpointPoint.has(k)) endpointPoint.set(k, p);
    }
  }
  let openCutEndpoints = 0;
  let arcTangentCutEnds = 0;
  for (const [k, v] of endpointUse) {
    if (v !== 1) continue;
    const p = endpointPoint.get(k);
    if (p && drawing.arcs.some((a) => arcCoversPoint(a, p.x, p.y))) arcTangentCutEnds++;
    else openCutEndpoints++;
  }
  if (openCutEndpoints > 0) {
    warnings.push(
      `${openCutEndpoints} cut endpoint(s) are not shared with another cut rule. Some are relief nicks or lock slits; where the gap is large the outline is not fully read.`
    );
  }
  if (arcTangentCutEnds > 0 || openCutEndpoints > 0) {
    const parts: string[] = [];
    if (arcTangentCutEnds > 0) parts.push(`${arcTangentCutEnds} cut end(s) meet a corner arc and are shared with it`);
    if (openCutEndpoints > 0) parts.push(`${openCutEndpoints} are the free end of a relief nick or a slit`);
    warnings.push(
      `${parts.join('; ')}. The validator will still report findings on those ends; that is how the drawing is made, not a gap in what was read.`
    );
  }
  // A cut or crease layer tag can sit on an object that carries no record of its own, so a bare tag count is
  // not evidence that anything was skipped. Measured against the geometry reader on every file we hold, the
  // objects drawn match the objects in the file exactly: no line missing, no line added, and the arcs agree on
  // centre and radius. The count stays as a diagnostic, and the warning is raised only when nothing at all
  // could be read from a drawing that does carry cut or crease tags.
  // A record the reader cannot read is geometry the file has and the net does not. It is named with its payload length
  // whether or not other records were read: before this, 120 of them across nine files were dropped in silence
  // (payload 48 named C2, payload 105 named Bz*, measured 2026-12-17).
  if (drawing.unparsedLayerTags > 0 && drawing.entities.length + drawing.arcs.length > 0) {
    const byLen = Object.entries(drawing.unreadPayloadLengths ?? {})
      .sort((a, b) => b[1] - a[1])
      .map(([len, n]) => `${n} at payload ${len}`)
      .join(', ');
    warnings.push(
      `${drawing.unparsedLayerTags} cut or crease record(s) could not be read (${byLen}); the drawing is missing them and the net will not match the file.`
    );
  }
  if (drawing.unparsedLayerTags > 0 && drawing.entities.length + drawing.arcs.length === 0) {
    warnings.push(
      `${drawing.unparsedLayerTags} cut/crease layer tag(s) carried no line or arc record of their own, and no cut or crease object could be read from this drawing.`
    );
  }

  // NAMED RECORDS THAT ARE NOT GEOMETRY ARE STILL REPORTED (2026-12-19). His files place named objects on the Axes layer
  // (Pt-1, L-2, L-3) and the reader's name test accepts only L<digits>/A<digits>, so all of them were dropped in silence.
  // They are named here with their layer and count; the count is stated so a reader can tell one stray record from a
  // whole placement frame per component.
  const skipped = Object.entries(drawing.skippedNamed ?? {}).sort((a, b) => b[1] - a[1]);
  if (skipped.length > 0) {
    const total = skipped.reduce((n, [, c]) => n + c, 0);
    const named = skipped.slice(0, 8).map(([k, c]) => `${k} (${c})`).join(', ');
    warnings.push(
      `${total} named record(s) were not read as geometry and are listed rather than dropped: ${named}${skipped.length > 8 ? `, and ${skipped.length - 8} more` : ''}.`
    );
  }
  if (drawing.arcs.length === 0) {
    warnings.push(
      drawing.arcCandidates > 0
        ? `${drawing.arcCandidates} arc record(s) were found but their points do not define a circle in this file, so no round corner is drawn.`
        : 'No arc records were found in this drawing, so nothing in it is drawn as an arc.'
    );
  }

  const application = latin1Has(bytes, 'Prinect')
    ? 'Prinect Package Designer'
    : latin1Has(bytes, 'EngView')
      ? 'EngView SYNERGY'
      : 'Unknown (OLE2 container)';

  const distinct = new Set(drawing.params.map((p) => p.name));

  const componentDrawings = allDrawings.filter(
    (d) => d.streamPath !== best!.stream.path && (d.drawingKind === 'component' || d.drawingKind === 'variant' || /MMCompTemplatesStg/i.test(d.streamPath))
  );

  return {
    application,
    drawingName,
    drawingStreamPath: best.stream.path,
    streamCount: streams.length,
    allStreams,
    allDrawings,
    componentDrawings,
    // C-328: the file's own function library, so a caller that evaluates his expressions has it without re-reading the file.
    functionLibrary: material.library,
    functionSymbols: material.symbols,
    entities: geo,
    arcs: drawing.arcs,
    params: drawing.params,
    // The declared field, previously parsed and then dropped here: without it a caller cannot see that a name
    // has more than one record, which is how a placeholder record for a name can shadow its definition.
    paramRecordsRaw: drawing.paramRecordsRaw,
    undefinedParams: drawing.undefinedParams,
    paramValueSource: drawing.paramValueSource,
    componentTables: readComponentTables(bytes),
    distinctParamNames: distinct.size,
    paramRecordCount: drawing.paramRecords,
    literalCorrected: drawing.literalCorrected,
    blankWidthMM: Math.round((maxX - minX) * 100) / 100,
    blankHeightMM: Math.round((maxY - minY) * 100) / 100,
    fileBlankWidthMM: Math.round((maxX - minX) * 100) / 100,
    fileBlankHeightMM: Math.round((maxY - minY) * 100) / 100,
    minX,
    minY,
    layerCounts: drawing.layerCounts,
    openCutEndpoints,
    unreadGeometryRecords: drawing.unparsedLayerTags,
    unreadPayloadLengths: drawing.unreadPayloadLengths,
    arcTangentCutEnds,
    libraryRef: findLibraryRef(bytes),
    warnings,
  };
}

/**
 * Every complete drawing in the container, largest first. This is what Import CAD offers as pieces: each entry is a
 * full read of one drawing, so the caller never has to know which stream it came from to draw it.
 */
export function listEvdDrawings(bytes: Uint8Array): EvdImportInfo[] {
  if (!isEvdContainer(bytes)) return [];
  const paths = readOleStreams(bytes)
    .filter((s) => s.name === 'ZContents')
    .map((s) => s.path);
  const out: EvdImportInfo[] = [];
  for (const path of paths) {
    const info = readEvd(bytes, { streamPath: path });
    if (info) out.push(info);
  }
  out.sort((a, b) => b.entities.length - a.entities.length || a.drawingStreamPath.localeCompare(b.drawingStreamPath));
  return out;
}

export type ComponentTable = {
  streamPath: string;
  name: string | null;
  params: Array<{ name: string; expression: string; value: number }>;
};

export function readComponentTables(bytes: Uint8Array): ComponentTable[] {
  if (!isEvdContainer(bytes)) return [];
  const streams = readOleStreams(bytes);
  const byPath = new Map<string, OleStream>();
  for (const s of streams) byPath.set(s.path, s);
  const out: ComponentTable[] = [];
  for (const s of streams) {
    if (s.name !== 'ZContents') continue;
    const depth = s.path.split('/').length;
    const parentPath = s.path.replace(/\/ZContents$/, '');
    const dtBytes = byPath.get(`${parentPath}/DrawingType`)?.bytes;
    const kindCode = dtBytes && dtBytes.length >= 4 ? u32(dtBytes, 0) : -1;
    const isComponent = depth >= 4 || kindCode === 19 || kindCode === 20 || /MMCompTemplatesStg/i.test(s.path);
    if (!isComponent) continue;
    let inflated: Uint8Array;
    try {
      inflated = inflateEvdStream(s.bytes);
    } catch {
      continue;
    }
    let drawing: RawDrawing;
    try {
      drawing = parseDrawingStream(inflated);
    } catch {
      continue;
    }
    out.push({
      streamPath: s.path,
      name: readDrawingType(dtBytes) || null,
      params: (drawing.params ?? []).map((p) => ({ name: String(p.name), expression: String((p as any).formula ?? (p as any).expression ?? ''), value: Number((p as any).value ?? 0) })),
    });
  }
  return out;
}
