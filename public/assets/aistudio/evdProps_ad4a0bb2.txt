/**
 * What an EngView or Prinect container says about itself.
 *
 * Every one of these files carries an OLE property-set stream named SummaryInformation. Its property 0x12 is the
 * application and its property 0x08 is the string the application wrote when it last saved, which in every file we
 * hold is the format code plus the version: "EVPDDHDB 21.10.26.2131" from Prinect Package Designer, "EVPDDHDB 17.00.22"
 * from EngView SYNERGY. That string is the only version evidence in the file, so it is what we report, and when the
 * stream or the property is missing we say the file does not state a version instead of inventing one.
 */

import { readOleStreams } from './evdReader';

export interface CustomProperty {
  name: string;
  /** The value as the file stores it, decoded from the file's own codepage. Empty when the file left it empty. */
  value: string;
}

export interface EvdProps {
  /** True when a SummaryInformation stream was found and at least one property decoded. */
  found: boolean;
  /** Application name, property 0x12. */
  appName: string;
  /** The whole last-saved-by string, property 0x08, as written. */
  savedBy: string;
  /** The format code from that string, e.g. EVPDDHDB. */
  formatCode: string;
  /** The version from that string, e.g. 21.10.26.2131. */
  version: string;
  author: string;
  title: string;
  comments: string;
  /** Property 0x16 as these files write it: the template the drawing came from, e.g. Box TuckLocking.evr. */
  sourceName: string;
  created: Date | null;
  modified: Date | null;
  /** Named properties the file carries beyond the standard set, e.g. OriginStdCode. Kept even when empty. */
  custom: CustomProperty[];
}

const EMPTY: EvdProps = {
  found: false,
  appName: '',
  savedBy: '',
  formatCode: '',
  version: '',
  author: '',
  title: '',
  comments: '',
  sourceName: '',
  created: null,
  modified: null,
  custom: [],
};

function u16(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}
function u32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}
function filetime(b: Uint8Array, o: number): Date | null {
  const low = u32(b, o);
  const high = u32(b, o + 4);
  if (low === 0 && high === 0) return null;
  const ticks = high * 4294967296 + low;
  const ms = ticks / 10000 - 11644473600000;
  const d = new Date(ms);
  return Number.isFinite(d.getTime()) && d.getFullYear() > 1980 && d.getFullYear() < 2200 ? d : null;
}

/**
 * Decodes a VT_LPSTR value. The codepage property (0x01) is 1252 in most files and 1251 in the Prinect ones, where
 * the values are Russian (shtamp = die), so the file's own codepage is used rather than assuming ASCII.
 */
function lpstr(b: Uint8Array, at: number, codepage = 1252): string {
  const len = u32(b, at + 4);
  if (len === 0 || at + 8 + len > b.length) return '';
  const raw = b.subarray(at + 8, at + 8 + Math.max(0, len - 1));
  try {
    return new TextDecoder(codepage === 1251 ? 'windows-1251' : 'windows-1252').decode(raw).replace(/\0/g, '').trim();
  } catch {
    let s = '';
    for (const c of raw) s += c >= 32 && c < 127 ? String.fromCharCode(c) : '';
    return s.trim();
  }
}

export function readEvdProps(bytes: Uint8Array): EvdProps {
  let stream: { name: string; bytes: Uint8Array } | undefined;
  try {
    stream = readOleStreams(bytes).find((s) => s.name.endsWith('SummaryInformation'));
  } catch {
    return { ...EMPTY };
  }
  if (!stream) return { ...EMPTY };
  const b = stream.bytes;
  if (b.length < 28 || u16(b, 0) !== 0xfffe) return { ...EMPTY };

  // A fresh array: EMPTY.custom is shared, and pushing into a copy's array was pushing into EMPTY's own list, which
  // made the panel repeat every named property once per reader call.
  const out: EvdProps = { ...EMPTY, found: true, custom: [] };
  const sections = u32(b, 24);
  let codepage = 1252;
  const namedIds = new Map<number, string>();
  const namedValues = new Map<number, string>();
  for (let i = 0; i < Math.min(sections, 4); i++) {
    const base = 28 + i * 20;
    if (base + 20 > b.length) break;
    const off = u32(b, base + 16);
    if (off + 8 > b.length) continue;
    const count = u32(b, off + 4);
    for (let k = 0; k < Math.min(count, 64); k++) {
      const entry = off + 8 + k * 8;
      if (entry + 8 > b.length) break;
      const id = u32(b, entry);
      const at = off + u32(b, entry + 4);
      if (at + 4 > b.length) continue;
      const vt = u32(b, at);
      if (id === 0x01 && vt === 0x02) codepage = u16(b, at + 4);
      // Property id 0 is the dictionary of named properties: a count, then (id, length, name) for each.
      if (id === 0x00 && at + 8 <= b.length) {
        // count at +0, then (id, length, name) per entry
        const n = Math.min(u32(b, at), 40);
        let p = at + 4;
        for (let d = 0; d < n && p + 8 <= b.length; d++) {
          const pid = u32(b, p);
          const nameLen = Math.min(u32(b, p + 4), 80);
          p += 8;
          if (p + nameLen > b.length) break;
          let name = '';
          for (let q = 0; q < nameLen; q++) {
            const c = b[p + q];
            if (c >= 32 && c < 127) name += String.fromCharCode(c);
          }
          p += nameLen;
          if (name) namedIds.set(pid, name);
        }
      }
      if (vt === 0x1e) {
        const v = lpstr(b, at, codepage);
        if (id === 0x02) out.title = v;
        else if (id === 0x04) out.author = v;
        else if (id === 0x06) out.comments = v;
        else if (id === 0x08) out.savedBy = v;
        else if (id === 0x12) out.appName = v;
        else if (id === 0x16) out.sourceName = v;
        if (namedIds.has(id)) namedValues.set(id, v);
      } else if (vt === 0x40) {
        const d = filetime(b, at + 4);
        if (id === 0x0c) out.created = d;
        else if (id === 0x0d) out.modified = d;
      }
    }
  }

  // Every named property the file declares, with its value or an empty string when the file left it empty. A field
  // that exists and is empty is information: it says the file had somewhere to record the standard and did not.
  // One row per name. A file can carry the same dictionary twice (two property sets); the later non-empty value
  // wins, so an empty field never overwrites a filled one.
  const byName = new Map<string, string>();
  for (const [id, name] of namedIds) {
    const key = name.trim();
    const v = namedValues.get(id) ?? '';
    if (!byName.has(key) || (byName.get(key) === '' && v !== '')) byName.set(key, v);
  }
  for (const [name, value] of byName) out.custom.push({ name, value });

  // "EVPDDHDB 21.10.26.2131": the format code, then the version the application wrote.
  const m = /^([A-Z]{6,12})\s+(\d+(?:\.\d+){1,3})$/.exec(out.savedBy);
  if (m) {
    out.formatCode = m[1];
    out.version = m[2];
  } else {
    const v = /(\d+(?:\.\d+){1,3})/.exec(out.savedBy);
    if (v) out.version = v[1];
  }
  return out;
}
