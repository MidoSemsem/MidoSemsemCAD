/**
 * Single Primary Owner Panel registry & legacyStudioCode migration adapters.
 *
 * Every parameter code in MidoSemsemCAD Studio has ONE authoritative Primary Owner Panel
 * (`package` = Main, `flaps` = Dust flap, `tuckend` = Tuck end, `glue` = Glue flap,
 * `base` = Base, `corners` = Corners, `addons` = Add-ons, `board` = Board).
 *
 * Advanced controls remain inside their owning panel's sub-section rather than duplicating
 * conflicting inputs across multiple drawers.
 */

export type PrimaryOwnerDockId =
  | 'package'
  | 'flaps'
  | 'tuckend'
  | 'glue'
  | 'base'
  | 'corners'
  | 'addons'
  | 'board';

export const OWNER_DOCK_LABELS: Record<PrimaryOwnerDockId, string> = {
  package: 'Main',
  flaps: 'Dust flap',
  tuckend: 'Tuck end',
  glue: 'Glue flap',
  base: 'Base',
  corners: 'Corners',
  addons: 'Add-ons',
  board: 'Board',
};

export interface ParamOwnershipEntry {
  /** Canonical EngView / Studio parameter code */
  code: string;
  /** Human-readable label */
  label: string;
  /** Single Primary Owner Panel dock id */
  ownerDock: PrimaryOwnerDockId;
  /** Human-readable sub-panel / section inside the owning dock */
  subPanel: string;
  /** Live DieLineParams state key (null when formula-derived / read-only) */
  paramKey: string | null;
  /** Associated AUTO boolean key if applicable */
  autoKey?: string;
  /** Accepted search & legacy studio aliases */
  aliases?: string[];
  /** Whether the control lives inside an Advanced sub-panel within its owner dock */
  advanced?: boolean;
  /** Optional family-scoped owner dock overrides (e.g. bags hide glue/tuckend) */
  familyDockOverrides?: Record<string, PrimaryOwnerDockId>;
}

/**
 * Legacy Studio code -> canonical DieLineParams key migration map.
 * Applied non-destructively on project open: canonical keys saved by the user are NEVER overwritten.
 */
export const LEGACY_STUDIO_CODE_MAP: Readonly<Record<string, string>> = {
  TH: 'TEH',
  EXT: 'Ext',
  H1: 'LH',
  H2: 'burgerLidHeight',
  ALid: 'trayLidAllowance',
  FPH: 'trayFPH',
  BW: 'bufferWallBW',
  CHArcD: 'archCrown',
  RedEdgeTrim: 'redEdgeTrim',
  SFH: 'FH',
  Slot: 'SW',
  'd()': 'd',
  GL_BAG: 'bagGL',
};

export const PARAM_PRIMARY_OWNER: Readonly<Record<string, ParamOwnershipEntry>> = {
  // --- Main (package) ---
  A: {
    code: 'A',
    label: 'Length (A)',
    ownerDock: 'package',
    subPanel: 'Primary Dimensions',
    paramKey: 'A',
    aliases: ['L', 'Length'],
  },
  B: {
    code: 'B',
    label: 'Width (B)',
    ownerDock: 'package',
    subPanel: 'Primary Dimensions',
    paramKey: 'B',
    aliases: ['W', 'Width'],
  },
  H: {
    code: 'H',
    label: 'Height / Depth (H)',
    ownerDock: 'package',
    subPanel: 'Primary Dimensions',
    paramKey: 'H',
    aliases: ['D', 'Height', 'Depth'],
  },
  BW: {
    code: 'BW',
    label: 'Buffer Wall Width (BW)',
    ownerDock: 'package',
    subPanel: 'Buffer Wall',
    paramKey: 'bufferWallBW',
    aliases: ['bufferWallBW', 'Buffer Wall'],
  },

  // --- Dust flap / End flaps (flaps) ---
  DFH: {
    code: 'DFH',
    label: 'Dust Flap Height (DFH)',
    ownerDock: 'flaps',
    subPanel: 'Dust Flaps',
    paramKey: 'DFH',
    autoKey: 'DFHAuto',
  },
  DFC: {
    code: 'DFC',
    label: 'Dust Flap Correction (DFC = 1.5·d)',
    ownerDock: 'flaps',
    subPanel: 'Dust Flaps · Advanced',
    paramKey: 'DFC',
    autoKey: 'DFCAuto',
    advanced: true,
  },
  PH: {
    code: 'PH',
    label: 'Panel / Dust Reference Height (PH)',
    ownerDock: 'flaps',
    subPanel: 'Dust Flaps · Formula',
    paramKey: null,
  },
  Z: {
    code: 'Z',
    label: 'Dust Flap Straight Shoulder (Z = 7)',
    ownerDock: 'flaps',
    subPanel: 'Dust Flaps · Advanced',
    paramKey: 'Z',
    advanced: true,
  },
  ZZ: {
    code: 'ZZ',
    label: 'Dust Flap Chamfer (ZZ = 2)',
    ownerDock: 'flaps',
    subPanel: 'Dust Flaps · Advanced',
    paramKey: 'ZZ',
    advanced: true,
  },
  ZX: {
    code: 'ZX',
    label: 'Dust Flap Top Inset (ZX)',
    ownerDock: 'flaps',
    subPanel: 'Dust Flaps · Advanced',
    paramKey: 'ZX',
    advanced: true,
  },
  FH: {
    code: 'FH',
    label: 'RSC / End Flap Height (FH)',
    ownerDock: 'flaps',
    subPanel: 'End Flaps (RSC)',
    paramKey: 'FH',
    autoKey: 'rscFlapAuto',
    aliases: ['SFH'],
  },
  SW: {
    code: 'SW',
    label: 'RSC Slot Width (SW)',
    ownerDock: 'flaps',
    subPanel: 'End Flaps (RSC)',
    paramKey: 'SW',
    autoKey: 'rscSlotGapAuto',
    aliases: ['Slot'],
  },
  bufferLipHeight: {
    code: 'bufferLipHeight',
    label: 'Buffer Wall Lip Height (TPH)',
    ownerDock: 'flaps',
    subPanel: 'Buffer Wall Lip',
    paramKey: 'bufferLipHeight',
  },
  PW: {
    code: 'PW',
    label: 'Paper Bag Top Hem (PW)',
    ownerDock: 'flaps',
    subPanel: 'Paper Bag',
    paramKey: 'PW',
  },
  PW1: {
    code: 'PW1',
    label: 'Paper Bag Bottom Fold (PW1)',
    ownerDock: 'flaps',
    subPanel: 'Paper Bag',
    paramKey: 'PW1',
    autoKey: 'bagPW1Auto',
  },
  bagGL: {
    code: 'bagGL',
    label: 'Paper Bag Glue Seam (bagGL)',
    ownerDock: 'flaps',
    subPanel: 'Paper Bag',
    paramKey: 'bagGL',
    autoKey: 'bagGLAuto',
    aliases: ['GL_BAG'],
  },
  bagCR: {
    code: 'bagCR',
    label: 'Bag Handle Hole Radius (bagCR)',
    ownerDock: 'flaps',
    subPanel: 'Paper Bag',
    paramKey: 'bagCR',
  },
  bagOS: {
    code: 'bagOS',
    label: 'Bag Handle Top Offset (bagOS)',
    ownerDock: 'flaps',
    subPanel: 'Paper Bag',
    paramKey: 'bagOS',
  },
  bagDist: {
    code: 'bagDist',
    label: 'Bag Handle Hole Spacing (bagDist)',
    ownerDock: 'flaps',
    subPanel: 'Paper Bag',
    paramKey: 'bagDist',
    autoKey: 'bagDistAuto',
  },

  // --- Tuck end (tuckend) ---
  TEH: {
    code: 'TEH',
    label: 'Tuck End Height (TEH)',
    ownerDock: 'tuckend',
    subPanel: 'Tuck End Flap',
    paramKey: 'TEH',
    aliases: ['TH'],
  },
  TER: {
    code: 'TER',
    label: 'Tuck End Corner Radius (TER)',
    ownerDock: 'tuckend',
    subPanel: 'Tuck End Flap',
    paramKey: 'TER',
    autoKey: 'TERAuto',
  },
  TEC: {
    code: 'TEC',
    label: 'Tuck End Clearance (TEC)',
    ownerDock: 'tuckend',
    subPanel: 'Tuck End Flap · Advanced',
    paramKey: 'TEC',
    advanced: true,
  },
  TCRCustom: {
    code: 'TCRCustom',
    label: 'Tuck Corner Radius Custom (TCRCustom)',
    ownerDock: 'tuckend',
    subPanel: 'Tuck End Flap · Advanced',
    paramKey: 'TCRCustom',
    advanced: true,
  },
  TCS: {
    code: 'TCS',
    label: 'Tuck Corner Style (TCS)',
    ownerDock: 'tuckend',
    subPanel: 'Tuck End Flap',
    paramKey: 'TCS',
  },
  LSC: {
    code: 'LSC',
    label: 'Lock Slit Clearance (LSC)',
    ownerDock: 'tuckend',
    subPanel: 'Tuck End Flap · Advanced',
    paramKey: 'LSC',
    advanced: true,
  },

  // --- Glue flap (glue) ---
  GL: {
    code: 'GL',
    label: 'Glue Flap Width (GL)',
    ownerDock: 'glue',
    subPanel: 'Glue Flap',
    paramKey: 'GL',
    autoKey: 'glAuto',
    familyDockOverrides: { 'paper-bag': 'flaps', 'bag-evf93020': 'flaps' },
  },
  GLA: {
    code: 'GLA',
    label: 'Glue Flap Top Angle (GLA)',
    ownerDock: 'glue',
    subPanel: 'Glue Flap',
    paramKey: 'GLA',
  },
  GLA1: {
    code: 'GLA1',
    label: 'Glue Flap Bottom Angle (GLA1)',
    ownerDock: 'glue',
    subPanel: 'Glue Flap · Advanced',
    paramKey: 'GLA1',
    advanced: true,
  },
  GLC: {
    code: 'GLC',
    label: 'Glue Flap Correction (GLC)',
    ownerDock: 'glue',
    subPanel: 'Glue Flap · Advanced',
    paramKey: 'GLC',
    autoKey: 'GLCAuto',
    advanced: true,
  },
  GMS: {
    code: 'GMS',
    label: 'Glue Mark Spacing (GMS)',
    ownerDock: 'glue',
    subPanel: 'Glue Marks',
    paramKey: 'GMS',
  },
  GMC: {
    code: 'GMC',
    label: 'Clearance, side flap, 0 / 3 / 5 (GMC)',
    ownerDock: 'glue',
    subPanel: 'Glue Marks',
    paramKey: 'GMC',
  },
  GMEM: {
    code: 'GMEM',
    label: 'Glue Mark End Margin (GMEM)',
    ownerDock: 'glue',
    subPanel: 'Glue Marks',
    paramKey: 'GMEM',
  },

  // --- Base (base) ---
  SNT: {
    code: 'SNT',
    label: 'Crash-Lock Notch Depth (SNT)',
    ownerDock: 'base',
    subPanel: 'Crash-Lock Base',
    paramKey: 'SNT',
  },
  Ext: {
    code: 'Ext',
    label: 'Crash-Lock Extension (EXT)',
    ownerDock: 'base',
    subPanel: 'Crash-Lock Base',
    paramKey: 'Ext',
    autoKey: 'ExtAuto',
    aliases: ['EXT'],
  },
  CLPA: {
    code: 'CLPA',
    label: 'Crash-Lock Main Panel Angle (CLPA)',
    ownerDock: 'base',
    subPanel: 'Crash-Lock Base · Advanced',
    paramKey: 'CLPA',
    advanced: true,
  },
  CLFA: {
    code: 'CLFA',
    label: 'Crash-Lock Side Flap Angle (CLFA)',
    ownerDock: 'base',
    subPanel: 'Crash-Lock Base · Advanced',
    paramKey: 'CLFA',
    advanced: true,
  },
  CB: {
    code: 'CB',
    label: 'Crash-Lock Hook Riser (CB)',
    ownerDock: 'base',
    subPanel: 'Crash-Lock Base · Advanced',
    paramKey: 'CB',
    advanced: true,
  },
  STEPs: {
    code: 'STEPs',
    label: 'Crash-Lock Step Offset (STEPs)',
    ownerDock: 'base',
    subPanel: 'Crash-Lock Base',
    paramKey: 'STEPs',
  },

  // --- Corners & Trays (corners) ---
  DxT: {
    code: 'DxT',
    label: '4C/6C Corner Taper X (DxT)',
    ownerDock: 'corners',
    subPanel: '4C / 6C Tray Corners',
    paramKey: 'DxT',
    aliases: ['DxT1'],
  },
  DyT: {
    code: 'DyT',
    label: '4C/6C Corner Taper Y (DyT)',
    ownerDock: 'corners',
    subPanel: '4C / 6C Tray Corners',
    paramKey: 'DyT',
    aliases: ['DyT1'],
  },
  CSW: {
    code: 'CSW',
    label: 'Cutting Segment Width (CSW)',
    ownerDock: 'corners',
    subPanel: '4C / 6C Tray Corners',
    paramKey: 'CSW',
  },
  trayCornerChL: {
    code: 'trayCornerChL',
    label: '7-Corner Chamfer Leg (ChL)',
    ownerDock: 'corners',
    subPanel: '4C / 6C Tray Corners',
    paramKey: 'trayCornerChL',
    aliases: ['ChL'],
  },
  trayCornerDxCh: {
    code: 'trayCornerDxCh',
    label: '7-Corner Chamfer Offset (DxCh)',
    ownerDock: 'corners',
    subPanel: '4C / 6C Tray Corners',
    paramKey: 'trayCornerDxCh',
    aliases: ['DxCh'],
  },
  LH: {
    code: 'LH',
    label: 'Tray Lid Height (LH)',
    ownerDock: 'corners',
    subPanel: 'Tray Lid',
    paramKey: 'LH',
    autoKey: 'trayLidHeightAuto',
    aliases: ['H1'],
  },
  ALid: {
    code: 'ALid',
    label: 'Tray Lid Allowance (ALid)',
    ownerDock: 'corners',
    subPanel: 'Tray Lid',
    paramKey: 'trayLidAllowance',
    autoKey: 'trayLidAllowanceAuto',
    aliases: ['trayLidAllowance'],
  },
  TPH: {
    code: 'TPH',
    label: '6C Lid Side Wall Height (TPH)',
    ownerDock: 'corners',
    subPanel: '6C Lid Walls',
    paramKey: 'TPH',
    autoKey: 'TPHAuto',
  },
  FPH: {
    code: 'FPH',
    label: '6C Lid Front Flap Height (FPH)',
    ownerDock: 'corners',
    subPanel: '6C Lid Walls',
    paramKey: 'trayFPH',
    autoKey: 'trayFPHAuto',
    aliases: ['trayFPH'],
  },
  lidWallH: {
    code: 'lidWallH',
    label: 'Hinged Lid Side Wall Height (lidWallH)',
    ownerDock: 'corners',
    subPanel: 'Hinged Lid Walls',
    paramKey: 'lidWallH',
    autoKey: 'lidWallHAuto',
  },
  lidWallAngle: {
    code: 'lidWallAngle',
    label: 'Hinged Lid Side Wall Taper (°)',
    ownerDock: 'corners',
    subPanel: 'Hinged Lid Walls',
    paramKey: 'lidWallAngle',
  },
  lidWallCurveR: {
    code: 'lidWallCurveR',
    label: 'Hinged Lid Side Wall Curve R',
    ownerDock: 'corners',
    subPanel: 'Hinged Lid Walls',
    paramKey: 'lidWallCurveR',
  },
  cornerNotchStyle: {
    code: 'cornerNotchStyle',
    label: 'Corner Notch Style',
    ownerDock: 'corners',
    subPanel: 'Corner Notches',
    paramKey: 'cornerNotchStyle',
  },

  // --- Add-ons & Locks (addons) ---
  PERF: {
    code: 'PERF',
    label: 'Perforation Pitch (PERF / X46)',
    ownerDock: 'addons',
    subPanel: 'Side Pour Spout (X46)',
    paramKey: 'PERF',
  },
  CHArcD: {
    code: 'CHArcD',
    label: 'Arch Carry-Handle Crown Depth (CHArcD)',
    ownerDock: 'addons',
    subPanel: 'Carry Handle',
    paramKey: 'archCrown',
    aliases: ['archCrown'],
  },
  gableH: {
    code: 'gableH',
    label: 'Gable Roof Height (gableH / PH1)',
    ownerDock: 'addons',
    subPanel: 'Gable-Top Lock',
    paramKey: 'gableH',
    autoKey: 'gableHAuto',
  },
  HsAngL: {
    code: 'HsAngL',
    label: 'Hinged Side Left Angle (HsAngL)',
    ownerDock: 'addons',
    subPanel: 'Advanced (classified)',
    paramKey: 'HsAngL',
    advanced: true,
  },
  HsAngR: {
    code: 'HsAngR',
    label: 'Hinged Side Right Angle (HsAngR)',
    ownerDock: 'addons',
    subPanel: 'Advanced (classified)',
    paramKey: 'HsAngR',
    advanced: true,
  },
  HsCurL: {
    code: 'HsCurL',
    label: 'Hinged Side Left Curve (HsCurL)',
    ownerDock: 'addons',
    subPanel: 'Advanced (classified)',
    paramKey: 'HsCurL',
    advanced: true,
  },
  HsCurR: {
    code: 'HsCurR',
    label: 'Hinged Side Right Curve (HsCurR)',
    ownerDock: 'addons',
    subPanel: 'Advanced (classified)',
    paramKey: 'HsCurR',
    advanced: true,
  },

  // --- Board & Prepress (board) ---
  d: {
    code: 'd',
    label: 'Board Caliper / Thickness d()',
    ownerDock: 'board',
    subPanel: 'Board & Caliper',
    paramKey: 'd',
    aliases: ['d()', 'caliper', 'thickness'],
  },
  UL: {
    code: 'UL',
    label: 'Use Layers (UL)',
    ownerDock: 'board',
    subPanel: 'Board & Caliper',
    paramKey: 'UL',
  },
  RedEdgeTrim: {
    code: 'RedEdgeTrim',
    label: 'Outer Bleed / Trim Width',
    ownerDock: 'board',
    subPanel: 'Bleed & Export',
    paramKey: 'redEdgeTrim',
    autoKey: 'redEdgeTrimAuto',
    aliases: ['redEdgeTrim', 'Bleed'],
  },
};

export function resolveOwnerForCode(code: string, boxType?: string): ParamOwnershipEntry | null {
  const raw = String(code || '').trim();
  if (!raw) return null;
  const normalized = raw === 'd()' ? 'd' : raw;
  if (PARAM_PRIMARY_OWNER[normalized]) {
    const entry = PARAM_PRIMARY_OWNER[normalized];
    if (boxType && entry.familyDockOverrides && entry.familyDockOverrides[boxType]) {
      return { ...entry, ownerDock: entry.familyDockOverrides[boxType] };
    }
    return entry;
  }
  const lower = normalized.toLowerCase();
  for (const entry of Object.values(PARAM_PRIMARY_OWNER)) {
    if (entry.code.toLowerCase() === lower) {
      if (boxType && entry.familyDockOverrides && entry.familyDockOverrides[boxType]) {
        return { ...entry, ownerDock: entry.familyDockOverrides[boxType] };
      }
      return entry;
    }
    if (entry.aliases && entry.aliases.some((a) => a.toLowerCase() === lower)) {
      if (boxType && entry.familyDockOverrides && entry.familyDockOverrides[boxType]) {
        return { ...entry, ownerDock: entry.familyDockOverrides[boxType] };
      }
      return entry;
    }
  }
  return null;
}

/**
 * Non-destructive legacyStudioCode project migration adapter.
 * Copies legacy codes into their canonical keys ONLY when the canonical key is absent/undefined,
 * guaranteeing user-saved canonical project values are never overwritten on open.
 */
export function migrateLegacyProjectParams<T extends Record<string, unknown>>(
  saved: T
): { params: T; migrated: Array<{ from: string; to: string; value: unknown }> } {
  const next: Record<string, unknown> = { ...saved };
  const migrated: Array<{ from: string; to: string; value: unknown }> = [];
  for (const [legacyCode, canonicalKey] of Object.entries(LEGACY_STUDIO_CODE_MAP)) {
    if (
      Object.prototype.hasOwnProperty.call(saved, legacyCode) &&
      saved[legacyCode] !== undefined &&
      saved[legacyCode] !== null &&
      (next[canonicalKey] === undefined || next[canonicalKey] === null)
    ) {
      next[canonicalKey] = saved[legacyCode];
      migrated.push({ from: legacyCode, to: canonicalKey, value: saved[legacyCode] });
    }
  }
  return { params: next as T, migrated };
}
