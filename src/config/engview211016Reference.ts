/**
 * Prinect Package Designer / EngView Online Help 21.10.16 — Verified Reference & Mapping Layer.
 *
 * Authority URL:
 *   https://www.engview.com/online_help/21.10.16/prinect_package_designer/en/home.htm#t=default.htm
 *
 * STRICT VERIFICATION POLICY:
 *   - Every entry marked `status: 'verified'` is directly verified against EngView / Prinect
 *     Package Designer 21.10.16 online help and/or measured verbatim from vendor `.evd`
 *     `ParamTemplates` streams in this repository (`src/engine/evd/formulaEval.ts`,
 *     `src/engine/geometry/flute.ts`, `src/config/cadStandards.ts`).
 *   - Every entry whose formula is NOT publicly verified in accessible 21.10.16 documentation
 *     (including file-carried vendor library macros or external archives such as the cited MEGA
 *     folder) is explicitly marked `status: 'UNVERIFIED'` / `provenance: 'undefined_in_help'`.
 *     Formulas are NEVER fabricated or guessed, and user-saved project values are NEVER
 *     overwritten on open.
 */

import {
  FLUTE_DIRECTION,
  FLUTE_HEIGHT_MM,
  FLUTE_TYPES,
  GLUE_FLAP_WIDTH_BY_FLUTE,
  SLOT_WIDTH_BY_FLUTE,
  type FluteType,
} from '../engine/geometry/flute';
import { CAD_STANDARDS } from './cadStandards';

export const ENGVIEW_21_10_16_HELP_URL =
  'https://www.engview.com/online_help/21.10.16/prinect_package_designer/en/home.htm#t=default.htm';

export type EngViewVerificationStatus = 'verified' | 'UNVERIFIED';

export interface EngView211016Entry {
  code: string;
  kind: 'function' | 'parameter' | 'selection' | 'external-archive';
  status: EngViewVerificationStatus;
  provenance: 'verified_21_10_16' | 'undefined_in_help';
  formulaOrRule: string | null;
  source: string;
  notes: string;
  familyScopes?: string[];
}

/**
 * Verified EngView 21.10.16 shared functions, selection constants, and caliper/flap conventions.
 */
export const ENGVIEW_21_10_16_VERIFIED_MAPPINGS: readonly EngView211016Entry[] = [
  {
    code: 'd()',
    kind: 'function',
    status: 'verified',
    provenance: 'verified_21_10_16',
    formulaOrRule: 'd() = active drawing material caliper (mm); d(Drawing) declined on single-drawing scope',
    source: 'EngView 21.10.16 Online Help ("Using material thickness in parameter formulas and dimension expressions")',
    notes: 'Extracts active board caliper d in local/global expressions. Never invents values for cross-drawing d(Drawing).',
  },
  {
    code: 'fd()',
    kind: 'function',
    status: 'verified',
    provenance: 'verified_21_10_16',
    formulaOrRule: 'fd() = flute direction (fdX = 0 deg along X, fdY = 90 deg along Y)',
    source: 'EngView 21.10.16 Corrugated Specifics & verified .evd corpus (src/engine/geometry/flute.ts)',
    notes: 'Returns flute direction enum, not flute height; flute height comes from FLUTE_HEIGHT_MM table.',
  },
  {
    code: 'GLWidth(a)',
    kind: 'function',
    status: 'verified',
    provenance: 'verified_21_10_16',
    formulaOrRule: 'switch(a; flF;25; flE;25; flB1;25; flB;30; flC;30; flEB;30; flA;35; flEC;35; flBC;40; flBCB;50; flACC;70)',
    source: 'EngView 21.10.16 Online Help (Corrugated Standards / Conditional Functions) & ParamTemplates',
    notes: 'Corrugated shipping glue-flap ladder keyed strictly by flute type (a). Duplex cartons use fixed 10 mm / corrugated cartons 15 mm unless overridden.',
  },
  {
    code: 'SlotWidth(a)',
    kind: 'function',
    status: 'verified',
    provenance: 'verified_21_10_16',
    formulaOrRule: 'switch(a; flF;3; flE;3; flB1;3; flB;6; flC;6; flEB;6; flA;8; flEC;8; flBC;10; flBCB;12; flACC;15)',
    source: 'EngView 21.10.16 Corrugated Standards & ParamTemplates (src/engine/geometry/flute.ts)',
    notes: 'Corrugated slot width ladder keyed by flute type.',
  },
  {
    code: 'SWITCH / IF / IFn',
    kind: 'function',
    status: 'verified',
    provenance: 'verified_21_10_16',
    formulaOrRule: 'IF(E1,Arg,E2,R) => E1 < Arg <= E2; SWITCH bands cut at midpoints between listed expressions',
    source: 'EngView 21.10.16 Online Help (Conditional Expressions)',
    notes: 'Case-insensitive parameter and function names; implemented verbatim in src/engine/evd/formulaEval.ts.',
  },
  {
    code: 'GlueCorr(d())',
    kind: 'function',
    status: 'verified',
    provenance: 'verified_21_10_16',
    formulaOrRule: '0.5 mm at d = 0.5 mm (duplex); 0.0 mm at d = 1.5 mm (corrugated)',
    source: 'EngView 21.10.16 published folding/corrugated templates (src/config/cadStandards.ts)',
    notes: 'Applied when GLCAuto is enabled; manual GLC values saved in projects are preserved untouched.',
  },
  {
    code: 'DFC',
    kind: 'parameter',
    status: 'verified',
    provenance: 'verified_21_10_16',
    formulaOrRule: '1.5 * d() (0.75 mm at d = 0.5 mm)',
    source: 'EngView 21.10.16 folding carton dust-flap bottom correction',
    notes: 'Bottom correction of dust flap computed from caliper d(), not a knife-to-knife gap.',
    familyScopes: ['crash-lock', 'tuck-end', 'snap-lock', 'basic', 'seal-end'],
  },
  {
    code: 'UL',
    kind: 'parameter',
    status: 'verified',
    provenance: 'verified_21_10_16',
    formulaOrRule: 'Boolean selection (Use Layers): accounts for material layers & collinear flap/crease alignment',
    source: 'EngView 21.10.16 Online Help (Use Layers parameter)',
    notes: 'Controls layer-thickness compensation across overlapping flaps and trays.',
  },
  {
    code: 'Z / ZZ',
    kind: 'parameter',
    status: 'verified',
    provenance: 'verified_21_10_16',
    formulaOrRule: 'Z = 7 mm (dust flap shoulder), ZZ = 2 mm (dust flap chamfer)',
    source: 'EngView 21.10.16 folding carton distribution & 3C-CrashLock reference',
    notes: 'Measured verbatim across EngView ECMA A20/A55/A60 folding cartons.',
    familyScopes: ['crash-lock', 'tuck-end', 'snap-lock', 'basic'],
  },
  {
    code: 'CSW',
    kind: 'parameter',
    status: 'verified',
    provenance: 'verified_21_10_16',
    formulaOrRule: 'CSW = 3.0 mm (Cutting Segment Width on EVF41041 / 6C corner relief)',
    source: 'EngView 21.10.16 EVF41041 library specification',
    notes: '4-Corner glued trays use explicit cornerFlapReliefMM = 4 mm; 6-Corner trays use 3 mm.',
    familyScopes: ['tray-4-glued', 'tray-4-with-lid', 'tray-6-glued', 'sleeve-tray'],
  },
  {
    code: 'dtID / dtOD / dtSS',
    kind: 'selection',
    status: 'verified',
    provenance: 'verified_21_10_16',
    formulaOrRule: 'dtID = -1 (Inside), dtSS = 0 (Score-to-Score), dtOD = +1 (Outside)',
    source: 'EngView 21.10.16 Online Help (Dimension Type selection group)',
    notes: 'Named selection constants for inside/score-to-score/outside dimensioning conventions.',
  },
];

/**
 * Entries explicitly flagged UNVERIFIED / undefined_in_help.
 * Zero formulas are guessed or fabricated for these entries.
 */
export const ENGVIEW_21_10_16_UNVERIFIED_ENTRIES: readonly EngView211016Entry[] = [
  {
    code: 'C90x / C90y / I90x / O90x',
    kind: 'function',
    status: 'UNVERIFIED',
    provenance: 'undefined_in_help',
    formulaOrRule: null,
    source: 'EngView 21.10.16 Online Help (macro names referenced; expressions live per-file in .evd ParamTemplates)',
    notes: 'Evaluated strictly from the drawing own ParamTemplates stream when importing .evd; never invented as hardcoded global formulas.',
  },
  {
    code: 'LC / LSCf / LPCorr / BCDC0x',
    kind: 'function',
    status: 'UNVERIFIED',
    provenance: 'undefined_in_help',
    formulaOrRule: null,
    source: 'EngView 21.10.16 Online Help (corrugated layer step & correction macro references; file-local definitions)',
    notes: 'Left UNVERIFIED outside file-carried ParamTemplates; formulaEval.ts refuses unknown calls rather than guessing.',
  },
  {
    code: 'MEGA_ARCHIVE_21_10_16',
    kind: 'external-archive',
    status: 'UNVERIFIED',
    provenance: 'undefined_in_help',
    formulaOrRule: null,
    source: 'https://mega.nz/folder/zZxQlIoR#2ietuYKolnwuvqgN6VlCGQ (inaccessible from sandbox environment)',
    notes: 'External MEGA folder could not be fetched/inspected in this environment; all archive-only tables remain UNVERIFIED and are never fabricated.',
  },
  {
    code: 'STUDIO_CUSTOM_PARAMS',
    kind: 'parameter',
    status: 'UNVERIFIED',
    provenance: 'undefined_in_help',
    formulaOrRule: null,
    source: 'MidoSemsemCAD Studio extensions (seatD, cornerNotchStyle/Size/Angle, redEdgeTrim, scoreLineType, bagShowHoles, pdfShowBleedGuides)',
    notes: 'Marked custom / undefined_in_help in the parameter table provenance badge.',
  },
];

export const ENGVIEW_21_10_16_FLUTE_TABLE: Readonly<
  Record<FluteType, { heightMM: number; glWidthMM: number; slotWidthMM: number }>
> = FLUTE_TYPES.reduce(
  (acc, fl) => {
    acc[fl] = {
      heightMM: FLUTE_HEIGHT_MM[fl],
      glWidthMM: GLUE_FLAP_WIDTH_BY_FLUTE[fl],
      slotWidthMM: SLOT_WIDTH_BY_FLUTE[fl],
    };
    return acc;
  },
  {} as Record<FluteType, { heightMM: number; glWidthMM: number; slotWidthMM: number }>
);

export const ENGVIEW_21_10_16_SUMMARY = {
  helpUrl: ENGVIEW_21_10_16_HELP_URL,
  fluteDirection: FLUTE_DIRECTION,
  glueCorrectionDuplexMM: CAD_STANDARDS.GLUE_CORRECTION_AT_THIN_MM,
  glueCorrectionCorrugatedMM: CAD_STANDARDS.GLUE_CORRECTION_AT_THICK_MM,
  dustShoulderZMM: CAD_STANDARDS.DUST_STRAIGHT_Z_MM,
  dustChamferZZMM: CAD_STANDARDS.DUST_CHAMFER_ZZ_MM,
  cuttingSegmentWidthMM: CAD_STANDARDS.TRAY_4C_CORNER_SEGMENT_MM,
  verifiedCount: ENGVIEW_21_10_16_VERIFIED_MAPPINGS.length,
  unverifiedCount: ENGVIEW_21_10_16_UNVERIFIED_ENTRIES.length,
} as const;
