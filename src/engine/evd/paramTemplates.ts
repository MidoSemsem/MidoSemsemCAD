/**
 * HIS OWN FUNCTION LIBRARY, READ FROM THE FILE (main, 2026-12-19 12:43).
 *
 * Every .evd carries a ParamTemplates stream: the function library the drawing's expressions call. Until now we read only
 * the drawing, so GlueCorr(d()), LSCf(d()) and a bare d resolved to nothing - and the correction layer EngView builds
 * every thickness-dependent value from was invisible to us. That is why our values drift from his: where his expression
 * is derived, ours falls back to a constant or to nothing.
 *
 * The stream is a flat list of tagged strings: the function's signature ("BCDC0x(d,FD,DT)"), its expression
 * ("switch(DT, dtID, IBCDC0x(d, FD), dtSS, 0, dtOD, -O90x(d,FD))"), two fields we do not use, and an English description.
 * The signature states its own parameters, so a call is bound by name, not by position.
 *
 * Nothing here invents a value: a function this table does not carry stays unresolved and says so.
 */

export interface LibraryFunction {
  /** Formal parameters, in the order the signature states them. */
  params: string[];
  /** The expression, in his own syntax, evaluated by the same parser as any parameter. */
  expr: string;
  /** The English description the stream carries, for reports. */
  desc: string;
}

export type FunctionLibrary = Record<string, LibraryFunction>;

/** The tagged-string records inside the stream: 0x1010, two bytes, a 4-byte length, then the text. */
function taggedStrings(bytes: Uint8Array): string[] {
  const out: string[] = [];
  for (let i = 0; i + 8 < bytes.length; i++) {
    if (bytes[i] !== 0x10 || bytes[i + 1] !== 0x10) continue;
    const len = bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | (bytes[i + 7] << 24);
    if (len < 0 || len >= 4096 || i + 8 + len > bytes.length) continue;
    // LATIN1, WITHOUT NODE (measured 2026-12-19 21:20: this line read `Buffer.from(...).toString('latin1')`, and Buffer
    // does not exist in the browser - the whole parameter table came back empty in the packaged HTML with the error
    // "Buffer is not defined", swallowed by a caller's catch. One byte is one character in latin1, so a plain loop is
    // the same result and runs anywhere.
    const slice = bytes.subarray(i + 8, i + 8 + len);
    let text = '';
    for (let k = 0; k < slice.length; k++) text += String.fromCharCode(slice[k]);
    out.push(text);
    i += 7 + len;
  }
  return out;
}

const SIGNATURE = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(([A-Za-z0-9_,\s]*)\)$/;

/**
 * THE SYMBOLS HIS LIBRARY SWITCHES ON, WITH THE VALUES THE FILES THEMSELVES STATE (2026-12-19 12:49).
 *
 * These were invented as 1,2,3.. when the library was first wired, on the argument that only their order matters. The
 * stream says otherwise: it carries the tables, and the values are physical or contractual - "Flutes" states flF 0.9,
 * flE 1.5, flB1 2, flB 3, flC 4, flEB 4.4, flA 4.8, flEC 5.3, flBC 6.9, flBCB 9, flACC 12 (flute heights in mm),
 * "DimTypes" states dtID -1, dtSS 0, dtOD 1, and "FlDirs" states fdX 0, fdY 90. This table is the FALLBACK for a file
 * whose stream does not carry them; parseParamSymbols reads the file's own first and wins.
 */
export const LIBRARY_SYMBOLS: Record<string, number> = {
  DTID: -1, DTSS: 0, DTOD: 1,
  FDX: 0, FDY: 90,
  FLF: 0.9, FLE: 1.5, FLB1: 2, FLB: 3, FLC: 4, FLEB: 4.4, FLA: 4.8, FLEC: 5.3, FLBC: 6.9, FLBCB: 9, FLACC: 12,
};

/**
 * The enum tables inside the same stream: a member name followed by the number it stands for. Measured on Meal Box:
 * Flutes, DimTypes, FlDirs and Gap Definition, and on 3C-Pyramid Powder: Edge Modification (Flat 1, Chamfer 2, LineExt 3).
 * Reading them is what turns "EdgeType" from a name the file never declares into a value the drawing states.
 */
export function parseParamSymbols(bytes: Uint8Array | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!bytes || bytes.length === 0) return out;
  const s = taggedStrings(bytes);
  for (let i = 0; i + 1 < s.length; i++) {
    const member = s[i].trim();
    const value = s[i + 1].trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(member)) continue;
    if (!/^-?\d+(\.\d+)?$/.test(value)) continue;
    if (out[member.toUpperCase()] === undefined) out[member.toUpperCase()] = Number(value);
  }
  return out;
}

export function parseParamTemplates(bytes: Uint8Array | undefined): FunctionLibrary {
  const lib: FunctionLibrary = {};
  if (!bytes || bytes.length === 0) return lib;
  const s = taggedStrings(bytes);
  for (let i = 0; i + 1 < s.length; i++) {
    const m = SIGNATURE.exec(s[i].trim());
    if (!m) continue;
    const expr = s[i + 1];
    // The expression of a function is never itself a signature; when it is, this string was an argument list.
    if (SIGNATURE.test(expr.trim())) continue;
    const name = m[1].toUpperCase();
    if (lib[name]) continue;
    let desc = '';
    for (let j = i + 2; j < Math.min(i + 8, s.length); j++) {
      if (/^[A-Z][A-Za-z ,.()'-]{6,}$/.test(s[j]) && !SIGNATURE.test(s[j].trim())) { desc = s[j]; break; }
    }
    lib[name] = { params: m[2].split(',').map((x) => x.trim()).filter(Boolean), expr, desc };
  }
  return lib;
}

/** What the drawing needs to evaluate his library: a board thickness, a flute, and the symbols above. */
export interface MaterialEnv {
  /** d() - the board thickness the drawing is being built on. Absent means d() stays unresolved, never a guess. */
  thickness?: number;
  /** fd() - the flute height. Absent means fd() stays unresolved. */
  flute?: number;
  library?: FunctionLibrary;
  symbols?: Record<string, number>;
}
