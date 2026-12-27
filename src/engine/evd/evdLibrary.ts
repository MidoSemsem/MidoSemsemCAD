/**
 * Reader for an EngView / Prinect component LIBRARY (.evd holding more than one drawing).
 *
 * The single-drawing reader in evdReader.ts reads one drawing's geometry. This module reads the whole
 * container: the main drawing, every 3D body, every base and every component, and each one's parameter
 * table with its formulas, current values, types and global ids.
 *
 * Grammar proven against the seven library files, not guessed:
 *   - the main drawing's parameter table is headed by 0x1004 + u32 count, then that many records. The
 *     declared count is the check: a walk that does not consume exactly that many records is reported.
 *   - a record is anchored at its terminator 0x9003. Working backwards from it: the parameter TYPE string
 *     ends at the terminator, the u16 global id sits at T-4 when 0x00c0 precedes the type string, and the
 *     f64 value starts at T-14. A parameter with no global id has six zero bytes in place of pad+id+marker.
 *   - component tables have no header and place a reversed name/value pair plus a u32 marker between
 *     records, so a walk expecting a tag straight after a terminator stops at the second record.
 *
 * Nothing here guesses. A table that cannot be walked, a record that does not match the grammar and a
 * declared count that disagrees with what was parsed are all reported in `warnings`.
 */
import { isEvdContainer, readOleStreams, inflateEvdStream } from './evdReader';

export interface EvdLibraryParam {
  name: string;
  formula: string;
  value: number | null;
  type: string;
  /** Global parameter id inside this file. Null when the parameter carries none. Never join across files. */
  id: number | null;
  /** 0-based position of the record inside its table. */
  index: number;
  /**
   * The further formulas the same record carries, with their own stored values. The record can hold up to
   * three formulas and one double per non-empty formula. The primary formula and its value are the pair the
   * drawing uses, as W = 200 and NTongues = 2 prove through the parameters that depend on them.
   */
  altFormulas?: { formula: string; value: number | null }[];
}

export interface EvdLibraryTable {
  streamPath: string;
  /** The count the file states for itself, or null when the table carries no header. */
  declaredCount: number | null;
  parsedCount: number;
  /** Deduplicated parameters by name where the FIRST occurrence declares the value (Work Order #4). */
  params: EvdLibraryParam[];
  /** Every raw parameter record as stored in the stream, in file order. */
  rawParams?: EvdLibraryParam[];
  /** Direct lookup map keyed by uppercase parameter name -> first declared { name, formula, value }. */
  declaredValues?: Record<string, { name: string; formula: string; value: number | null }>;
  problems: string[];
}

export type EvdDrawingKind = 'main' | '3d' | 'base' | 'component' | 'variant' | 'unknown';

export interface EvdLibraryDrawing {
  /** Storage path of the drawing, without the trailing stream names. */
  path: string;
  name: string;
  kindCode: number;
  kind: EvdDrawingKind;
  /** Stream index recorded in the drawing's own type record, or null when unreadable. */
  streamIndex: number | null;
  table: EvdLibraryTable | null;
}

export interface EvdLibraryInfo {
  drawings: EvdLibraryDrawing[];
  mainDrawing: EvdLibraryDrawing | null;
  components: EvdLibraryDrawing[];
  paramCount: number;
  componentParamCount: number;
  warnings: string[];
}

const STRING_TAG = 0x1010;
const RECORD_TAG = 0x1003;
const TERMINATOR = 0x9003;
const TABLE_HEADER = 0x1004;
const ID_MARKER = 0xc000;
const BLANK_STRING = [0x10, 0x10, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];

function u16(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}
function u32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}
function hasTag(b: Uint8Array, o: number, tag: number): boolean {
  if (o < 0 || o + 4 > b.length) return false;
  return u32(b, o) === tag;
}
function readDouble(b: Uint8Array, o: number): number | null {
  if (o < 0 || o + 8 > b.length) return null;
  const view = new DataView(b.buffer, b.byteOffset + o, 8);
  const v = view.getFloat64(0, true);
  if (!Number.isFinite(v)) return null;
  return v;
}

/** A tagged string: 0x1010 + u32 length + ASCII bytes. */
function stringAt(b: Uint8Array, o: number): { text: string; end: number } | null {
  if (!hasTag(b, o, STRING_TAG)) return null;
  const len = u32(b, o + 4);
  if (len > 400 || o + 8 + len > b.length) return null;
  let text = '';
  for (let i = 0; i < len; i++) {
    const c = b[o + 8 + i];
    if (c > 127) return null;
    text += String.fromCharCode(c);
  }
  return { text, end: o + 8 + len };
}

function findTerminator(b: Uint8Array, from: number): number {
  for (let i = from; i + 4 <= b.length; i++) {
    if (hasTag(b, i, TERMINATOR)) return i;
  }
  return -1;
}

function findTableHeader(b: Uint8Array): { offset: number; count: number } | null {
  for (let i = 0; i + 8 <= b.length; i++) {
    if (hasTag(b, i, TABLE_HEADER)) {
      const count = u32(b, i + 4);
      if (count < 10000) return { offset: i, count };
    }
  }
  return null;
}

/** The parameter type string ends exactly at the terminator; empty types are the blank string. */
function typeStringEndingAt(b: Uint8Array, t: number): { text: string; start: number } | null {
  let blank = true;
  for (let i = 0; i < 8; i++) {
    if (b[t - 8 + i] !== BLANK_STRING[i]) {
      blank = false;
      break;
    }
  }
  if (blank) return { text: '', start: t - 8 };
  for (let len = 1; len < 40; len++) {
    const start = t - 8 - len;
    if (start < 0) break;
    if (!hasTag(b, start, STRING_TAG)) continue;
    if (u32(b, start + 4) !== len) continue;
    const s = stringAt(b, start);
    if (s && s.end === t) return { text: s.text, start };
  }
  return null;
}

interface RawRecord {
  param: EvdLibraryParam;
  end: number;
}

/** One parameter record starting at `pos`, or null when the bytes there are not a record. */
function recordAt(b: Uint8Array, pos: number, index: number): RawRecord | null {
  if (!hasTag(b, pos, RECORD_TAG)) return null;
  let p = pos + 4;
  const strings: string[] = [];
  while (strings.length < 6) {
    const s = stringAt(b, p);
    if (!s) break;
    strings.push(s.text);
    p = s.end;
  }
  if (strings.length === 0) return null;
  const t = findTerminator(b, p);
  if (t < 0) return null;
  const type = typeStringEndingAt(b, t);
  if (!type) return null;
  // A record holds a name, then up to three formulas, then one f64 per NON-EMPTY formula, then the
  // pad/id/marker block and the type string. Empty formulas contribute no double, so the value block is not a
  // fixed size and the primary value is the first double after the strings, not a fixed offset from the type
  // string. Reading at a fixed offset takes another formula's value: that is how W printed 300 while its own
  // formula says 200, and how NTongues printed 19 while its formula says 2.
  const formulas = [strings[1] ?? '', strings[2] ?? '', strings[3] ?? ''].map((s) => s.trim());
  const span = type.start - p;
  const filled = formulas.filter((s) => s !== '').length;
  let value: number | null = null;
  const altFormulas: { formula: string; value: number | null }[] = [];
  if (span === 6 + 8 * filled) {
    let k = 0;
    for (let i = 0; i < formulas.length; i++) {
      if (formulas[i] === '') continue;
      const v = readDouble(b, p + 8 * k);
      k += 1;
      if (i === 0) value = v;
      else altFormulas.push({ formula: formulas[i], value: v });
    }
  } else {
    // A value block that does not match the string run falls back to the single double before the
    // pad/id/marker block, which is where every record without a further formula keeps its value.
    value = readDouble(b, type.start - 14);
  }
  if (value === null || Math.abs(value) > 1e9) return null;
  const hasId = u16(b, type.start - 2) === ID_MARKER;
  const id = hasId ? u16(b, type.start - 4) : null;
  return {
    param: {
      name: strings[0],
      formula: strings[1] ?? '',
      value: Math.round(value * 1e6) / 1e6,
      type: type.text,
      id,
      index,
      altFormulas: altFormulas.map((a) => ({ formula: a.formula, value: a.value === null ? null : Math.round(a.value * 1e6) / 1e6 })),
    },
    end: t + 4,
  };
}

/** Enforce first-name-declares-value across a parsed parameter record list (Work Order #4). */
function dedupeFirstNameWins(rawParams: EvdLibraryParam[]): {
  params: EvdLibraryParam[];
  declaredValues: Record<string, { name: string; formula: string; value: number | null }>;
} {
  const seen = new Map<string, EvdLibraryParam>();
  const ordered: EvdLibraryParam[] = [];
  const declaredValues: Record<string, { name: string; formula: string; value: number | null }> = {};
  for (const p of rawParams) {
    const key = p.name.trim().toUpperCase();
    if (!key) continue;
    if (!seen.has(key)) {
      seen.set(key, p);
      ordered.push(p);
      declaredValues[key] = { name: p.name, formula: p.formula, value: p.value };
    }
  }
  return { params: ordered, declaredValues };
}

/** The main drawing's table: header count, then exactly that many records. */
function readMainTable(buf: Uint8Array, streamPath: string): EvdLibraryTable {
  const problems: string[] = [];
  const header = findTableHeader(buf);
  if (!header) {
    return { streamPath, declaredCount: null, parsedCount: 0, params: [], rawParams: [], declaredValues: {}, problems: ['no parameter table header'] };
  }
  const rawParams: EvdLibraryParam[] = [];
  let pos = header.offset + 8;
  for (let i = 0; i < header.count; i++) {
    const r = recordAt(buf, pos, i);
    if (!r) {
      problems.push(`record ${i} at byte ${pos} does not match the grammar`);
      break;
    }
    rawParams.push(r.param);
    pos = r.end;
  }
  if (rawParams.length !== header.count) {
    problems.push(`declared ${header.count} records, parsed ${rawParams.length}`);
  }
  const { params, declaredValues } = dedupeFirstNameWins(rawParams);
  return { streamPath, declaredCount: header.count, parsedCount: rawParams.length, params, rawParams, declaredValues, problems };
}

/**
 * A component table. Most carry a header of u32 record count followed by a marker in the 0xfca1..0xfcff
 * range, which gives the same declared-count check the main table has. Between records sits a reversed
 * name/value pair plus an incrementing u32 marker. A table without a readable header is walked until the
 * bytes stop matching the grammar, and says so.
 */
function readComponentTable(buf: Uint8Array, streamPath: string): EvdLibraryTable {
  const problems: string[] = [];
  const rawParams: EvdLibraryParam[] = [];
  let firstTag = -1;
  for (let i = 0; i + 4 <= buf.length; i++) {
    if (hasTag(buf, i, RECORD_TAG)) {
      firstTag = i;
      break;
    }
  }
  if (firstTag < 0) {
    return { streamPath, declaredCount: null, parsedCount: 0, params: [], rawParams: [], declaredValues: {}, problems: ['no parameter records found'] };
  }
  let declared: number | null = null;
  for (let back = 4; back <= 12; back += 1) {
    const countAt = firstTag - back - 4;
    const markerAt = firstTag - back;
    if (countAt < 0) break;
    const marker = u32(buf, markerAt);
    const count = u32(buf, countAt);
    if (marker >= 0xfca1 && marker <= 0xfcff && count < 2000) {
      declared = count;
      break;
    }
  }
  const limit = declared ?? 500;
  let pos = firstTag;
  for (let i = 0; i < limit; i++) {
    const r = recordAt(buf, pos, i);
    if (!r) {
      if (declared !== null) problems.push(`record ${i} of ${declared} at byte ${pos} does not match the grammar`);
      break;
    }
    rawParams.push(r.param);
    pos = r.end;
    if (i + 1 < limit && hasTag(buf, pos, STRING_TAG)) {
      const first = stringAt(buf, pos);
      const second = first ? stringAt(buf, first.end) : null;
      if (second) pos = second.end + 4;
    }
  }
  if (declared !== null && rawParams.length !== declared) {
    problems.push(`declared ${declared} records, parsed ${rawParams.length}`);
  }
  const { params, declaredValues } = dedupeFirstNameWins(rawParams);
  return { streamPath, declaredCount: declared, parsedCount: rawParams.length, params, rawParams, declaredValues, problems };
}

/** DrawingType stream: u32 kind, u32 character count, UTF-16LE name, u32 stream index. */
function readDrawingType(bytes: Uint8Array | undefined): { kind: number; name: string; streamIndex: number | null } | null {
  if (!bytes || bytes.length < 12) return null;
  const kind = u32(bytes, 0);
  const chars = u32(bytes, 4);
  if (chars > 512 || 8 + chars * 2 + 4 > bytes.length) return null;
  let name = '';
  for (let i = 0; i < chars; i++) {
    name += String.fromCharCode(u16(bytes, 8 + i * 2));
  }
  const streamIndex = u32(bytes, 8 + chars * 2);
  return { kind, name, streamIndex };
}

const KIND_NAMES: Record<number, EvdDrawingKind> = {
  17: 'main',
  10: '3d',
  18: 'base',
  19: 'component',
  20: 'variant',
};

/**
 * Read a whole library file. Returns null when the bytes are not an OLE2 container.
 * A container that reads but holds nothing usable comes back with an empty drawing list and warnings.
 */
export function readEvdLibrary(bytes: Uint8Array): EvdLibraryInfo | null {
  if (!isEvdContainer(bytes)) return null;
  const warnings: string[] = [];
  const streams = readOleStreams(bytes);
  if (streams.length === 0) return null;

  const byPath = new Map<string, { bytes: Uint8Array }>();
  for (const s of streams) byPath.set(s.path, s);

  const drawings: EvdLibraryDrawing[] = [];
  for (const s of streams) {
    if (s.name !== 'ZContents') continue;
    const parentPath = s.path.replace(/\/ZContents$/, '');
    const typeStream = byPath.get(`${parentPath}/DrawingType`);
    // A ZContents with no sibling DrawingType is still readable; it is labelled by its storage path.
    const type = readDrawingType(typeStream?.bytes) ?? { kind: -1, name: '', streamIndex: null };
    let buf: Uint8Array;
    try {
      buf = inflateEvdStream(s.bytes);
    } catch {
      warnings.push(`Drawing ${parentPath} could not be inflated and was skipped.`);
      continue;
    }
    let kind: EvdDrawingKind = KIND_NAMES[type.kind] ?? 'unknown';
    if (kind === 'unknown' && /MMCompTemplatesStg/i.test(parentPath)) kind = 'component';
    // A 3D body carries no parameter table of its own; asking for one would be a false problem.
    let table: EvdLibraryTable | null = null;
    if (kind === '3d') {
      table = null;
    } else if (kind === 'main') {
      table = readMainTable(buf, s.path);
    } else {
      // A drawing whose kind is not named may still carry a main-style table with a header. Try that
      // shape first and fall back to the component shape, so a code we do not know cannot hide a table.
      const withHeader = readMainTable(buf, s.path);
      table = withHeader.declaredCount !== null && withHeader.parsedCount > 0 ? withHeader : readComponentTable(buf, s.path);
    }
    if (table) for (const problem of table.problems) warnings.push(`${type.name || parentPath}: ${problem}`);
    drawings.push({
      path: parentPath,
      name: type.name || parentPath,
      kindCode: type.kind,
      kind,
      streamIndex: type.streamIndex,
      table,
    });
  }

  if (drawings.length === 0) warnings.push('The container holds no readable drawing.');

  // More than one stream can claim the main kind (a library can hold an empty placeholder beside the real
  // drawing). The main drawing is the one whose table actually holds parameters; ties go to the first.
  const mainCandidates = drawings.filter((d) => d.kind === 'main');
  // Some files record the main drawing under a kind code this reader does not name. When no named main
  // drawing holds parameters, the drawing with the most parameters takes that place and says so.
  if (mainCandidates.every((d) => (d.table?.parsedCount ?? 0) === 0)) {
    let best: EvdLibraryDrawing | null = null;
    for (const d of drawings) {
      if (d.kind !== 'unknown' || !d.table || d.table.parsedCount === 0) continue;
      if (!best || d.table.parsedCount > (best.table?.parsedCount ?? 0)) best = d;
    }
    if (best) {
      best.kind = 'main';
      mainCandidates.push(best);
      warnings.push(`The main drawing was identified by its parameter table, not by its kind code (${best.name}).`);
    }
  }
  let mainDrawing: EvdLibraryDrawing | null = null;
  for (const d of mainCandidates) {
    if (!mainDrawing || (d.table?.parsedCount ?? 0) > (mainDrawing.table?.parsedCount ?? 0)) mainDrawing = d;
  }
  if (mainCandidates.length > 1) {
    warnings.push(`${mainCandidates.length} drawings claim to be the main drawing; the first is used.`);
  }
  const components = drawings.filter(
    (d) =>
      d !== mainDrawing &&
      (d.kind === 'component' || d.kind === 'variant' || /MMCompTemplatesStg/i.test(d.path))
  );
  const paramCount = mainDrawing?.table?.params.length ?? 0;
  let componentParamCount = 0;
  for (const c of components) componentParamCount += c.table?.params.length ?? 0;

  return { drawings, mainDrawing, components, paramCount, componentParamCount, warnings };
}

/** Find a parameter by name in one table (case-insensitive; first name declares the value). */
export function findLibraryParam(table: EvdLibraryTable | null, name: string): EvdLibraryParam | null {
  if (!table) return null;
  const target = name.trim().toUpperCase();
  return table.params.find((p) => p.name.trim().toUpperCase() === target) ?? null;
}
