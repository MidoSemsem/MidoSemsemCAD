/**
 * The codes a container carries about itself.
 *
 * Identification starts from what the file says, not from what we think it looks like. Three places in an EngView or
 * Prinect container name the template it came from:
 *
 *  - the summary property 0x16, which is the source template name as the application wrote it,
 *  - the drawing names in the library, which are the template or component names inside the file,
 *  - the component names, which carry the same codes one level down.
 *
 * The strings come in two shapes: a library code (B.14.02.00.00, B49.21.00.51, EVC41105, EVF41041, FEFCO 0426) and a
 * plain name (Box TuckLocking, 6 Corners, 4C- Wall With Lid). Both are returned, each with the string it came from, so
 * the matcher can try the code first and fall back to the name, and a person can always see why a match was proposed.
 */

import { readOleStreams } from './evdReader';
import { readEvdProps } from './evdProps';
import { readEvdLibrary } from './evdLibrary';

export type CodeSource = 'source-template' | 'drawing-name' | 'component-name';

export interface FileCode {
  /** The code as it would be written in a catalogue: dots kept, case kept. */
  code: string;
  /** How the code was found, for the evidence line. */
  source: CodeSource;
  /** The whole string it was taken from. */
  raw: string;
}

export interface FileCodes {
  codes: FileCode[];
  /** Distinct parameter names from the main drawing's own table, in file order. */
  mainParamNames: string[];
  /** Distinct parameter names from every table in the file, main drawing first. */
  allParamNames: string[];
}

// B.14.02.00.00, B.40.22.00.61.a, B49.21.00.51, A55.20.01.03, F80.31.00.00, C.01.02.03.04
const ECMA = /^[A-H]\.?\d{2}(?:\.\d{2}){2,3}(?:\.[a-z])?$/i;
// EngView's own component codes: EVC41105, EVF41041, EVB11101, EVD...
const ENGVIEW = /^EV[A-Z]\d{4,6}$/i;
// FEFCO codes as they are written in these files: 0426, 0427_1, 0201
const FEFCO = /^0\d{3}(?:_\d)?$/;

/** Splits "EVC41105 Tray with Self Locking Wall and Hinged Lid.evr" into a code and a name. */
export function splitCodeAndName(raw: string): { code: string; name: string } {
  const cleaned = raw.replace(/\.ev[drbci]?$/i, '').replace(/\.evr$/i, '').trim();
  const parts = cleaned.split(/[\s_]+/).filter(Boolean);
  const first = parts[0] ?? '';
  const looksCode = ECMA.test(first) || ENGVIEW.test(first) || FEFCO.test(first);
  if (looksCode) return { code: first, name: parts.slice(1).join(' ').trim() };
  return { code: '', name: cleaned };
}

function harvest(raw: string, source: CodeSource, out: FileCode[], seen: Set<string>) {
  if (!raw) return;
  const { code } = splitCodeAndName(raw);
  if (!code) return;
  const key = `${source}:${code.toUpperCase()}`;
  if (seen.has(key)) return;
  seen.add(key);
  out.push({ code, source, raw });
}

export function readFileCodes(bytes: Uint8Array): FileCodes {
  const props = readEvdProps(bytes);
  const codes: FileCode[] = [];
  const seen = new Set<string>();

  harvest(props.sourceName, 'source-template', codes, seen);

  let mainParamNames: string[] = [];
  const all: string[] = [];
  try {
    const lib = readEvdLibrary(bytes);
    for (const d of lib?.drawings ?? []) {
      harvest(d.name, d === lib?.mainDrawing ? 'drawing-name' : 'component-name', codes, seen);
      for (const p of d.table?.params ?? []) if (p.name && !all.includes(p.name)) all.push(p.name);
    }
    mainParamNames = (lib?.mainDrawing?.table?.params ?? []).map((p) => p.name).filter((n): n is string => !!n);
    mainParamNames = [...new Set(mainParamNames)];
  } catch {
    // A container whose library will not open still has its summary stream; that evidence is already collected.
  }

  // Some files name their template only in the raw storage paths; look there as a last resort.
  try {
    for (const s of readOleStreams(bytes)) {
      const segs = s.path.split('/');
      if (segs.length >= 2) harvest(segs[1], 'drawing-name', codes, seen);
    }
  } catch {
    // ignore
  }

  return { codes, mainParamNames, allParamNames: all };
}
