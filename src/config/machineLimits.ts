/**
 * Machine and stock limits.
 *
 * A number that describes Mido's machine or the board he keeps in stock is his to set, not ours
 * to assume. Each one below is a named, editable limit with a default, saved in this browser and
 * read by the validator, so the field, the check and the geometry all agree on the same number.
 *
 * A number that is our invention does not live here: it is either derived from the geometry (see
 * featureRules.ts, source 'G') or removed.
 *
 * 2026-12-09 decisions:
 *  - maxBoardThicknessMM 8 mm: this build's software default, NOT a machine fact. It came from an
 *    old Math.min(8, d) clamp in the resolver and a Math.min(4, v) clamp in the field, which proves a
 *    software choice and says nothing about his press. The field, the tooltip, the validator message
 *    and the feature rule all say so, and he sets his own limit in Machine limits
 *    (Mido 2026-12-09 15:35: a chosen number must never be presented as a machine fact).
 *  - minFlapHeightMM 0: a flap shorter than X mm may not fold or glue on his machine. Nobody has
 *    stated X, so the default is 0 = off, and he sets it when he knows it. The geometry floor
 *    (B/2 on an RSC) is separate and always applies.
 *  - importAcceptPct 70: his own rule (Dec 4): a template at 70-100% opens directly. The code
 *    opened at 50% - a defect against his rule, now the 70 he stated.
 */

import { MAX_FORM_WIDTH_MM, ABS_FORM_HEIGHT_MM } from '../engine/imposition';

export interface MachineLimits {
  /** Thickest board the machine runs. Stock fact, his to set. */
  maxBoardThicknessMM: number;
  /** Shortest flap his folder will fold and glue. 0 = off. Machine fact, his to set. */
  minFlapHeightMM: number;
  /** A template at or above this similarity opens directly. His rule, default 70. */
  importAcceptPct: number;
  /**
   * Longest side of a sheet the press runs, in mm. HIS NUMBER, from the frame-size decisions file
   * (Mido, 29 November): 1020. A blank wider than this cannot be cut on one sheet, so the field refuses it.
   * Editable here, so the refusal follows the machine and never a constant buried in the resolver.
   */
  maxSheetWidthMM: number;
  /** Shortest side of a sheet the press runs, in mm: 700 in his frame-size file, 720 the absolute largest. */
  maxSheetHeightMM: number;
}

// The two sheet numbers come from the imposition module, which already carries his press: MAX_FORM_WIDTH_MM 1020
// (widest form) and ABS_FORM_HEIGHT_MM 720 (absolute ceiling). Read here rather than typed again, so the panel, the
// imposition gate and this file can never disagree about the sheet.
export const DEFAULT_MACHINE_LIMITS: MachineLimits = {
  maxBoardThicknessMM: 8,
  minFlapHeightMM: 0,
  importAcceptPct: 70,
  // THE DEFAULT SHEET IS HIS DEFAULT SHEET (main, 2026-12-23, his rule): 700 x 1000 by default, 720 x 1020 only when he
  // selects it by hand. These two used to ship at the machine's absolute ceiling (1020 x 720), which is the by-hand
  // sheet - so the bound would have been the largest sheet he owns on every job. 1020 and 720 stay reachable: they are
  // the field's own maximum, and the wider sheet is one keystroke away.
  // 700 x 1000 is the default form in his own form-size file ("70 x 100 cm is the default form"), and 720 x 1020 is the
  // same file's manual-only sheet - which is what MAX_FORM_WIDTH_MM / ABS_FORM_HEIGHT_MM already hold as the ceiling.
  // These two are the SETTING's defaults, so they carry his default sheet, not his ceiling: the wider sheet stays one
  // keystroke away and the imposition gate keeps its own constants.
  maxSheetWidthMM: 1000,
  maxSheetHeightMM: 700,
};

export interface MachineLimitField {
  key: keyof MachineLimits;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  /** What the limit does at its extremes, in plain words. */
  why: string;
}

export const MACHINE_LIMIT_FIELDS: MachineLimitField[] = [
  {
    key: 'maxBoardThicknessMM',
    label: 'Thickest board',
    unit: 'mm',
    min: 0.5,
    max: 15,
    step: 0.5,
    why: 'a thicker board is refused and the last value kept, instead of the geometry quietly flattening it to this number. The 8 mm it ships with is this build\'s software default, not your machine\'s limit',
  },
  {
    key: 'minFlapHeightMM',
    label: 'Shortest flap',
    unit: 'mm',
    min: 0,
    max: 30,
    step: 0.5,
    why: '0 turns the machine floor off and leaves the geometry floor alone; set it and no flap field accepts anything shorter',
  },
  {
    key: 'maxSheetWidthMM',
    label: 'Longest sheet side',
    unit: 'mm',
    min: 200,
    max: 3000,
    step: 10,
    why: 'his frame-size decision of 29 November: 1020 mm. A blank wider than this cannot be cut on one sheet, so the box is refused instead of drawn past the sheet',
  },
  {
    key: 'maxSheetHeightMM',
    label: 'Shortest sheet side',
    unit: 'mm',
    min: 200,
    max: 3000,
    step: 10,
    why: '700 mm in his frame-size file, 720 the absolute largest he runs. Used with the longest side to refuse a blank that will not fit the sheet',
  },
  {
    key: 'importAcceptPct',
    label: 'Import match opens at',
    unit: '%',
    min: 40,
    max: 100,
    step: 1,
    why: 'a template at or above this opens directly; lower it and weaker matches open on their own. The match score tops out at 99, so 100 means no template is used at all and the file\'s own read decides the style',
  },
];

const STORAGE_KEY = 'mscad.machine-limits.v1';

let cache: MachineLimits | null = null;

const clean = (raw: Partial<MachineLimits> | null | undefined): MachineLimits => {
  const out: MachineLimits = { ...DEFAULT_MACHINE_LIMITS };
  if (!raw) return out;
  for (const f of MACHINE_LIMIT_FIELDS) {
    const v = Number((raw as Record<string, unknown>)[f.key]);
    if (Number.isFinite(v)) out[f.key] = Math.min(f.max, Math.max(f.min, v));
  }
  return out;
};

export function getMachineLimits(): MachineLimits {
  if (cache) return cache;
  try {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    cache = clean(stored ? (JSON.parse(stored) as Partial<MachineLimits>) : null);
  } catch {
    cache = { ...DEFAULT_MACHINE_LIMITS };
  }
  return cache;
}

export function saveMachineLimits(patch: Partial<MachineLimits>): MachineLimits {
  const next = clean({ ...getMachineLimits(), ...patch });
  cache = next;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // A browser that refuses storage still gets the limit for this session.
  }
  return next;
}

export function resetMachineLimits(): MachineLimits {
  cache = { ...DEFAULT_MACHINE_LIMITS };
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
  } catch {
    // nothing to clear
  }
  return cache;
}

/** Changes whenever a limit changes, so a caller can recompute when one moves. */
export function machineLimitsSignature(limits: MachineLimits = getMachineLimits()): string {
  return MACHINE_LIMIT_FIELDS.map((f) => `${f.key}=${limits[f.key]}`).join(';');
}
