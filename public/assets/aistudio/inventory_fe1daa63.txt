/**
 * Piece 1 of the EVD reader rebuild: every record in every stream, by kind, with a count and a name.
 *
 * The point is not to draw anything. It is that a file can fail honestly: a record kind this reader does not know is
 * reported as unknown, with its payload length, its layer and the names it carries, and it is never drawn as a cut.
 * Everything downstream may only draw records that appear here as known, so nothing can arrive in the drawing without
 * having passed this inventory first.
 *
 * A record is layer-tagged: a name string, then a 0x100b marker, then an optional layer string, then a payload whose
 * length is what identifies the kind. The payload length is the only thing this reader uses to tell kinds apart, so it
 * is what the inventory keys on, and an unknown length is a fact worth printing rather than an error to swallow.
 */
import { readOleStreams } from './evdReader';
import { unzlibSync } from 'fflate';

/** Payload length -> what the record is. The whole list the reader draws from. */
export const RECORD_KINDS: Record<number, string> = {
  16: 'a 2D point',
  24: 'a 3D point',
  68: 'a line',
  73: 'an arc',
  97: 'an arc with a second point',
  105: 'a cubic Bezier curve',
};

/**
 * Record lengths this reader does not draw, and why. These are not "unknown": they have been looked at, measured
 * across his files, and decided to be non-geometry, so the inventory says what they are in words instead of leaving
 * them in a list of things we have not explained.
 *
 * 18 bytes: one record per layer in the main drawing stream (Axes 21, Creasing 18, Dimensions 17, Cutting 17,
 * Perforating 4, and one each on a dozen rarer layers over 21 files). The first field counts the layers, the rest is a
 * fixed block of flags and two 4-byte values that never vary with the drawing. That is a per-layer settings record.
 *
 * 48 bytes: 216 records across 20 files, and not one of them in the main drawing stream - every one sits in a
 * component template stream under MMCompTemplatesStg. The doubles are a zero vector followed by a length in inches
 * (1.5748 = 40 mm, 1.1811 = 30 mm, 3.9370 = 100 mm), which is a component's own axis, not a blank's geometry.
 */
export const NON_GEOMETRY: Record<number, { what: string; draws: false }> = {
  18: { what: 'per-layer settings, one record per layer; never drawn', draws: false },
  48: { what: 'component template axis; only ever in the component template streams, never in the drawing; never drawn', draws: false },
};

export interface InventoryRecord {
  /** Payload length, which is what identifies the kind. */
  payload: number;
  /** What the record is, or 'unknown' when this reader has no reading for that length. */
  kind: string;
  known: boolean;
  /** True when the length is understood to carry no drawing geometry, with the reason in NON_GEOMETRY. */
  nonGeometry: boolean;
  layer: string;
  name: string;
}

export interface StreamInventory {
  path: string;
  records: InventoryRecord[];
  /** Records per kind, known kinds only, largest first. */
  byKind: Array<{ kind: string; count: number }>;
  unknown: Array<{ payload: number; layer: string; count: number; names: string[] }>;
  knownCount: number;
  unknownCount: number;
}

const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** Every layer-tagged record in one stream, in the order the bytes hold them. */
export function inventoryStream(path: string, buf: Uint8Array): StreamInventory {
  const strings: { text: string; start: number; end: number }[] = [];
  for (let i = 0; i + 8 <= buf.length; ) {
    if (u32(buf, i) === 0x1010) {
      const len = u32(buf, i + 4);
      if (len <= 400 && i + 8 + len <= buf.length) {
        let t = '';
        let ok = true;
        for (let k = 0; k < len; k++) {
          const c = buf[i + 8 + k];
          if (c > 127) { ok = false; break; }
          t += String.fromCharCode(c);
        }
        if (ok) { strings.push({ text: t, start: i, end: i + 8 + len }); i += 8 + len; continue; }
      }
    }
    i++;
  }
  const records: InventoryRecord[] = [];
  let cursor = 0;
  for (let t = 0; t + 4 <= buf.length; t++) {
    if (u32(buf, t) !== 0x100b) continue;
    let prev: { text: string; start: number; end: number } | null = null;
    for (const s of strings) { if (s.end <= t) prev = s; else break; }
    if (!prev || prev.start < cursor) continue;
    cursor = prev.start;
    let layer = '';
    if (u32(buf, t + 4) === 0x1010) {
      const len = u32(buf, t + 8);
      if (len < 200 && t + 12 + len <= buf.length) for (let k = 0; k < len; k++) layer += String.fromCharCode(buf[t + 12 + k]);
    }
    const payload = t - prev.end;
    const kind = RECORD_KINDS[payload];
    const nonGeom = NON_GEOMETRY[payload];
    records.push({
      payload,
      kind: kind ?? (nonGeom ? nonGeom.what : 'unknown'),
      known: !!kind || !!nonGeom,
      nonGeometry: !!nonGeom,
      layer,
      name: prev.text,
    });
  }

  const kinds = new Map<string, number>();
  const unknownMap = new Map<string, { payload: number; layer: string; count: number; names: string[] }>();
  for (const r of records) {
    if (r.known) kinds.set(r.kind, (kinds.get(r.kind) ?? 0) + 1);
    else {
      const key = `${r.layer}|${r.payload}`;
      const row = unknownMap.get(key) ?? { payload: r.payload, layer: r.layer, count: 0, names: [] };
      row.count++;
      if (row.names.length < 4 && !row.names.includes(r.name)) row.names.push(r.name);
      unknownMap.set(key, row);
    }
  }

  return {
    path,
    records,
    byKind: [...kinds.entries()].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count),
    unknown: [...unknownMap.values()].sort((a, b) => b.count - a.count),
    knownCount: records.filter((r) => r.known).length,
    unknownCount: records.filter((r) => !r.known).length,
  };
}

/**
 * Every drawing stream in a container, inventoried.
 *
 * The records live in the decompressed ZContents stream; the other streams hold the library, the parameter tables and
 * the container's own properties, which are not record streams and are not inventoried here. A stream that will not
 * decompress is reported as such rather than counted as empty.
 */
export function inventoryFile(bytes: Uint8Array): { streams: StreamInventory[]; undecompressable: string[] } {
  const streams: StreamInventory[] = [];
  const undecompressable: string[] = [];
  for (const s of readOleStreams(bytes)) {
    if (s.name !== 'ZContents') continue;
    let buf: Uint8Array;
    try {
      buf = unzlibSync(s.bytes);
    } catch {
      undecompressable.push(s.path);
      continue;
    }
    streams.push(inventoryStream(s.path, buf));
  }
  return { streams, undecompressable };
}
