/**
 * The cubic Bezier record of an EngView drawing stream.
 *
 * Layout proved on the 12 records in the file he sent on 2026-12-12 (payload 105 bytes, names Bz12..Bz60):
 *
 *   4 points of 3 doubles (x, y, z)   start, control, control, end
 *   a 4-byte pad after the FIRST point only
 *   a u32 (1 in all 12 records)
 *   one trailing byte (0 in all 12)
 *
 * 24 + 4 + 24 + 24 + 24 + 4 + 1 = 105. Coordinates are inches, as everywhere else in the file.
 *
 * The reading is proved, not assumed: in that file all 12 records have both their first and their last point on a
 * line end that meets nothing else, so the curves close an outline that is otherwise open. A record that does not
 * land that way is still returned, and the caller reports it rather than drawing a line it cannot justify.
 */
export interface EvdBezier {
  name: string;
  layer: string;
  start: { x: number; y: number };
  c1: { x: number; y: number };
  c2: { x: number; y: number };
  end: { x: number; y: number };
}

const INCH_TO_MM = 25.4;
const BEZIER_PAYLOAD = 105;
const STRING_TAG = 0x1010;
const LAYER_TAG = 0x100b;

function u32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}
function f64(b: Uint8Array, o: number): number {
  return new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, true);
}

/** Every cubic Bezier record in one inflated drawing stream, in stream order. */
export function readBeziers(buf: Uint8Array): EvdBezier[] {
  const strings: { text: string; start: number; end: number }[] = [];
  for (let i = 0; i + 8 <= buf.length; ) {
    if (u32(buf, i) === STRING_TAG) {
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
  const out: EvdBezier[] = [];
  let cursor = 0;
  for (let t = 0; t + 4 <= buf.length; t++) {
    if (u32(buf, t) !== LAYER_TAG) continue;
    let prev: { text: string; start: number; end: number } | null = null;
    for (const s of strings) { if (s.end <= t) prev = s; else break; }
    if (!prev || prev.start < cursor) continue;
    cursor = prev.start;
    if (t - prev.end !== BEZIER_PAYLOAD) continue;
    let layer = '';
    if (u32(buf, t + 4) === STRING_TAG) {
      const len = u32(buf, t + 8);
      if (len < 200 && t + 12 + len <= buf.length) for (let k = 0; k < len; k++) layer += String.fromCharCode(buf[t + 12 + k]);
    }
    const at = (k: number) => ({ x: f64(buf, prev!.end + k) * INCH_TO_MM, y: f64(buf, prev!.end + k + 8) * INCH_TO_MM });
    out.push({ name: prev.text, layer, start: at(0), c1: at(28), c2: at(52), end: at(76) });
  }
  return out;
}
