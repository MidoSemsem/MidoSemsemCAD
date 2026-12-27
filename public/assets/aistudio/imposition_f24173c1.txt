import {
  ArcSeg,
  BoundingBox,
  ComputedDieLine,
  DieLineParams,
  GeometrySegment,
  LidPosition,
  LineSeg,
  Point,
  PolyPath,
} from '../types/dieline';
import { computeDieLine, fmtCm } from './dielineGeometry';
import { MaterialCostConfig } from './materialCost';
import { cutsLikeKnife, foldsLikeCrease, dxfLayersFor } from './segmentRules';
import { CUT_RULE_WIDTH_MM } from './outputCutback';

export type ImpositionInterlockMode =
  | 'auto'
  | 'regular'
  | 'center'
  | 'standard'
  | 't-interlock'
  | 'mixed-combo'
  | 'pattern';

export type SheetTier = 'full' | 'half-quarter';

export type NestingStrategyId =
  | 'grid-0'
  | 'grid-90'
  | 'interlock-180-h'
  | 'interlock-180-v'
  | 'interlock-180-h-90'
  | 'interlock-180-v-90'
  | 'mixed-0-90';

export interface StandardSheetDef {
  id: string;
  name: string;
  width: number; // mm (long side — ALWAYS landscape)
  height: number; // mm (short side — ALWAYS landscape)
  pressClass: string;
  tier: SheetTier;
}

/**
 * Worldwide Offset & Die-Cutting Press Standard Sheet Catalog (Always Landscape, max 100 × 70 cm)
 * Split into Half/Quarter Press Sheets vs Full Press Sheets for 2-Tier Optimal Recommendations.
 */
// MACHINE SIZES, NOT ENGINEERING RULES - Mido, 29 November 2026 (his form-size decisions file): 70 x 100 cm is the
// default form, 72 x 102 cm is manual only, 71 x 101.5 cm is the narrow case. Recorded 2026-12-22 under his ruling
// 216318392 that no number sits in the code without a source. If the press changes, these change with it and nothing
// else in the engine has to be re-derived; the sheet catalogue, the recommendation tiers and the layout gate all read
// the same machine.
export const MAX_FORM_WIDTH_MM = 1020; // mm - his press, widest form.
export const PREF_FORM_HEIGHT_MM = 700; // mm - his press, preferred height.
export const ABS_FORM_HEIGHT_MM = 720; // mm - his press, absolute ceiling.
export const MAX_SHEET_LONG_MM = MAX_FORM_WIDTH_MM;
export const MAX_SHEET_SHORT_MM = PREF_FORM_HEIGHT_MM;

export const STANDARD_SHEETS: readonly StandardSheetDef[] = [
  { id: '32x45', name: '32 × 45 cm (SRA3 Quarter)', width: 450, height: 320, pressClass: 'Quarter Press (SRA3 / Digital)', tier: 'half-quarter' },
  { id: '35x50', name: '35 × 50 cm (B3 Quarter)', width: 500, height: 350, pressClass: 'Quarter Press (GTO / SM 52)', tier: 'half-quarter' },
  { id: '45x64', name: '45 × 64 cm (SRA2 Half-)', width: 640, height: 450, pressClass: 'Half Press (Compact Duplex)', tier: 'half-quarter' },
  { id: '50x70', name: '50 × 70 cm (B2 Half)', width: 700, height: 500, pressClass: 'Half Press (Heidelberg SM 74 / B2)', tier: 'half-quarter' },
  { id: '33x100', name: '33 × 100 cm (Landscape)', width: 1000, height: 330, pressClass: 'Press Sheet · 33 × 100 cm', tier: 'half-quarter' },
  { id: '35x100', name: '35 × 100 cm (Landscape)', width: 1000, height: 350, pressClass: 'Press Sheet · 35 × 100 cm', tier: 'half-quarter' },
  { id: '40x100', name: '40 × 100 cm (Landscape)', width: 1000, height: 400, pressClass: 'Press Sheet · 40 × 100 cm', tier: 'half-quarter' },
  { id: '45x100', name: '45 × 100 cm (Landscape)', width: 1000, height: 450, pressClass: 'Press Sheet · 45 × 100 cm', tier: 'half-quarter' },
  { id: '50x100', name: '50 × 100 cm (Landscape)', width: 1000, height: 500, pressClass: 'Press Sheet · 50 × 100 cm', tier: 'half-quarter' },
  { id: '55x100', name: '55 × 100 cm (Full Cut)', width: 1000, height: 550, pressClass: 'Full Press · 55 × 100 cm', tier: 'full' },
  { id: '57x82', name: '57 × 82 cm (Mid Full)', width: 820, height: 570, pressClass: 'Full Press (Mid-Format Duplex)', tier: 'full' },
  { id: '60x100', name: '60 × 100 cm (Full Cut)', width: 1000, height: 600, pressClass: 'Full Press · 60 × 100 cm', tier: 'full' },
  { id: '64x90', name: '64 × 90 cm (RA1 Full)', width: 900, height: 640, pressClass: 'Full Press (Speedmaster CD/XL)', tier: 'full' },
  { id: '65x100', name: '65 × 100 cm (Full Cut)', width: 1000, height: 650, pressClass: 'Full Press · 65 × 100 cm', tier: 'full' },
  { id: '66x100', name: '66 × 100 cm (Full Cut)', width: 1000, height: 660, pressClass: 'Full Press · 66 × 100 cm', tier: 'full' },
  { id: '70x100', name: '70 × 100 cm (B1 Full Max)', width: 1000, height: 700, pressClass: 'Full Press (B1 Max 100×70 cm)', tier: 'full' },
] as const;

export const LANDSCAPE_PRESS_HEIGHTS_CM = [33, 35, 40, 45, 50, 55, 60, 65, 66, 70] as const;

export interface ImpositionConfig {
  /** Primary layout driver: 'rows-cols' (user controls Rows × Columns directly) or 'sheet' (press sheet driven) */
  layoutDriver?: 'rows-cols' | 'sheet';
  /** Direct target row count when layoutDriver === 'rows-cols' (default 2) */
  targetRows?: number;
  /** Direct target column count when layoutDriver === 'rows-cols' (default 2) */
  targetCols?: number;
  sheetMode: 'auto-best' | 'custom';
  selectedSheetId: string | null; // null = pick top recommended
  customSheetW: number; // mm (normalized Landscape: W >= H, max 1020)
  customSheetH: number; // mm (normalized Landscape: H <= W, max 720)
  marginLeft: number; // Heidelberg standard 5 mm
  marginRight: number; // Heidelberg standard 5 mm
  marginTop: number; // Back trim 5 mm
  marginGripper: number; // Lead gripper edge 12 mm
  gutterMode: 'common-knife' | 'auto-stripping' | 'custom';
  customGutter: number; // mm
  allowRotation90: boolean;
  allowInterlock180: boolean;
  impositionMode?: ImpositionInterlockMode;
  /** T / ⊥ only: keep blanks Standing (0/180 deg), Lying (90 deg) or Both (engine picks the best). Default 'both'. */
  tOrientation?: 'both' | 'standing' | 'lying';
  /** Legacy boolean alias for +3 mm vertical side-flap gap */
  flapGap3mm?: boolean;
  /** Up/Down micro-spacing (-3, 0, or +3 mm). Never expands Crash-Lock heel seams. */
  flapOffsetMM?: number;
  /** Right/Left micro-spacing (-3, 0, or +3 mm). Ignored at Glue-Flap / Crash-Lock seams so they stay flush. */
  flapOffsetXMM?: number;
  /** Manual override: turn the whole finished layout 180 degrees (pure transform, never changes size or gaps). */
  rotateLayout180?: boolean;
  /** Legacy boolean alias (migrated to printableSpacingAdjMM = 3) */
  printBleed3mm?: boolean;
  /** Printable-side spacing adjustment (-3, 0, or +3 mm) strictly between printable sides; never adds buffer around Glue Flaps */
  printableSpacingAdjMM?: -3 | 0 | 3;
  /** Enforce standard >= 3.0 mm buffer between printable sides of neighboring cartons (Glue Flaps excluded) */
  strictBuffer3mm?: boolean;
  /** Optional +3.0 mm printing registration mark offset on specific layout sides */
  regOffsetSides?: {
    top: boolean;
    bottom: boolean;
    left: boolean;
    right: boolean;
  };
  /** Die-Maker & Press Pack production layer options (PDF, SVG preview & Illustrator) */
  nestingAlignment?: 'auto' | 'centered' | 'side-contact';
  /** Production form outer limits (zero commercial paper sheet dependency) */
  maxFormWidthMM?: number; // default 1020 mm (102 cm)
  prefFormHeightMM?: number; // default 700 mm (70 cm)
  absFormHeightMM?: number; // default 720 mm (72 cm)
  allowAbsHeight?: boolean; // when true, expands form height ceiling from 700 to 720 mm
  /** Independent Top/Lid & Base layout controls (for 2-piece boxes) */
  independentLayout?: boolean;
  imposeBaseEnabled?: boolean;
  imposeLidEnabled?: boolean;
  imposeBaseQty?: number;
  imposeLidQty?: number;
  imposeBaseOrient?: 'auto' | '0' | '90';
  imposeLidOrient?: 'auto' | '0' | '90';
  spoilagePct: number; // makeready waste % (default 3%)
}

export const DEFAULT_IMPOSITION_CONFIG: ImpositionConfig = {
  layoutDriver: 'rows-cols',
  targetRows: 2,
  targetCols: 2,
  sheetMode: 'auto-best',
  selectedSheetId: null,
  customSheetW: 1020,
  customSheetH: 700,
  marginLeft: 5,
  marginRight: 5,
  marginTop: 5,
  marginGripper: 12,
  gutterMode: 'common-knife',
  customGutter: 0,
  allowRotation90: true,
  allowInterlock180: true,
  impositionMode: 'auto',
  flapGap3mm: false,
  flapOffsetMM: 0,
  flapOffsetXMM: 0,
  printBleed3mm: false,
  printableSpacingAdjMM: 0,
  // 1.1.70: legacy field, ignored by the engine (spacing is 0 or +3 only). Kept for preset compat.
  strictBuffer3mm: false,
  regOffsetSides: {
    top: false,
    bottom: false,
    left: false,
    right: false,
  },
  nestingAlignment: 'auto',
  maxFormWidthMM: MAX_FORM_WIDTH_MM,
  prefFormHeightMM: PREF_FORM_HEIGHT_MM,
  absFormHeightMM: ABS_FORM_HEIGHT_MM,
  allowAbsHeight: false,
  independentLayout: false,
  imposeBaseEnabled: true,
  imposeLidEnabled: true,
  imposeBaseQty: 4,
  imposeLidQty: 4,
  imposeBaseOrient: 'auto',
  imposeLidOrient: 'auto',
  spoilagePct: 3,
};

export interface PlacedBlankInstance {
  index: number;
  col: number;
  row: number;
  /** Bottom-left corner of the rotated blank's local [0..w, 0..h] box on the press sheet (mm, Y-up) */
  x: number;
  y: number;
  /** 0 | 90 | 180 | 270 degrees CCW */
  rotationDeg: 0 | 90 | 180 | 270;
  /** True when the blank is vertically flipped (mirror Y in blank-local space before any 90° rotation) — used by Center Lid Flipped mode */
  flipY?: boolean;
  width: number;
  height: number;
  /** True when this opposing instance uses the Center-Lid companion blank (Center Lid Flipped mode) */
  useCenterLidVariant?: boolean;
}

export interface OneUpFootprintMetrics {
  widthMM: number;
  heightMM: number;
  bboxAreaCm2: number;
  netBlankAreaCm2: number;
  fillRatio: number; // netBlankArea / bboxArea
  cutRuleM: number;
  creaseRuleM: number;
  glueMarkRuleM: number;
  totalRuleM: number;
  internalCutoutCount: number;
  interlockSavingH_MM: number;
  interlockSavingV_MM: number;
  isAsymmetricInterlockCandidate: boolean;
}

export interface RulePlacementSpec {
  oneUpCutM: number;
  oneUpCreaseM: number;
  oneUpGlueM: number;
  totalCutRuleM: number;
  totalCreaseRuleM: number;
  totalGlueRuleM: number;
  grandTotalRuleM: number;
  sharedKnifeSavedM: number;
  cutRuleSpec: string;
  cutRuleHeightMM: number;
  creaseRuleSpec: string;
  creaseRuleHeightMM: number;
  matrixChannelWidthMM: number;
  matrixChannelDepthMM: number;
  nicksPerBlank: number;
  totalNicks: number;
  nickWidthMM: number;
  rubberCreaseSpec: string;
  rubberOpenSpec: string;
  rubberHeightMM: number;
}

export interface WastePlanSpec {
  sheetAreaSqm: number;
  netBlanksAreaSqm: number;
  bboxBlanksAreaSqm: number;
  bboxUtilizationPct: number;
  trueUtilizationPct: number;
  gripperTrimWasteSqm: number;
  gripperTrimWastePct: number;
  edgeTrimWasteSqm: number;
  edgeTrimWastePct: number;
  skeletonWasteSqm: number;
  skeletonWastePct: number;
  totalWastePct: number;
  runQuantity: number;
  spoilagePct: number;
  sheetsNeededNet: number;
  makereadySheets: number;
  sheetsNeededGross: number;
  costPerSheet: number;
  costPerBox: number;
  costPer1000Boxes: number;
  totalRunMaterialCost: number;
  currency: string;
}

export interface SheetLayoutOption {
  id: string;
  sheetName: string;
  pressClass: string;
  sheetTier?: SheetTier;
  tierLabel?: string;
  sheetW: number;
  sheetH: number;
  sheetRotated: boolean;
  strategy: NestingStrategyId;
  strategyLabel: string;
  cols: number;
  rows: number;
  totalUp: number;
  interlock180: boolean;
  rotated90: boolean;
  stepX1: number;
  stepX2: number;
  stepY1: number;
  stepY2: number;
  blockW: number;
  blockH: number;
  blockOriginX: number;
  blockOriginY: number;
  staggerOffsetMM: number;
  minSheetW: number;
  minSheetH: number;
  interlockSavedMM: number;
  bboxUtilizationPct: number;
  trueUtilizationPct: number;
  totalWastePct: number;
  costPer1000Boxes: number;
  /** True when placement #0 (origin) is anchored on the main body panels rather than protruding outer flaps */
  mainBodyAnchored?: boolean;
  /** True when zero-gap common-knife tight-fit nesting is active */
  isTightFit?: boolean;
  /** Matched named imposition strategy tag if achieved on this sheet */
  modeTag?: 'regular' | 'center' | 'standard' | 't-interlock' | 'mixed-combo';
  /** Set when a user spacing setting (Up/Down, Left/Right) brings knives into the forbidden 0-3 mm band or to overlap. Applied, never blocked. */
  knifeWarning?: { level: 'contact' | 'overlap'; message: string };
  /** 1.1.71: measured knife state of the final layout (geometry-based, printable sides only). */
  knifeState?: 'overlap' | 'band' | 'contact0' | 'clear';
  placements: PlacedBlankInstance[];
}

export interface LayoutNotice {
  requestedUp: number;
  requestedCols: number;
  requestedRows: number;
  appliedUp: number;
  appliedCols: number;
  appliedRows: number;
  /** Candidate layouts thrown out by the overlap gate during this run */
  overlapRejected: number;
  overlapReasons: Record<string, number>;
  reason: string;
}

export interface ImpositionAnalysisResult {
  /** Set when the applied montage differs from the requested Cols x Rows (never silent) */
  layoutNotice?: LayoutNotice | null;
  oneUp: OneUpFootprintMetrics;
  effectiveGutterMM: number;
  recommendedGutterMM: number;
  /** Pareto-filtered standard sheets: keeps ONLY the smallest/most economical sheet per N-up count */
  optimalOptions: SheetLayoutOption[];
  /** Currently selected / active layout (from optimalOptions or custom sheet) */
  activeLayout: SheetLayoutOption | null;
  rules: RulePlacementSpec | null;
  waste: WastePlanSpec | null;
  /** Optional Center-Lid companion blank computed for 'center' imposition mode */
  centerLidComputed?: ComputedDieLine | null;
  /** True when the user's requested Cols x Rows exceeded max 100 x 70 cm and was auto-clamped */
  clampedToMaxSheet?: boolean;
  /** True when even the 1-up blank (either orientation) exceeds the maximum press form: die must be split in two halves */
  blankExceedsForm?: boolean;
  /** Highest-yield grid that fits strictly inside 100 x 70 cm */
  maxFitGrid?: { cols: number; rows: number; totalUp: number } | null;
  /** Overlap gate result for this analysis (candidate layouts checked / rejected and why) */
  overlapGate?: OverlapGateStats;
  /** Cached normalized 1-up envelope for fast inspection */
  computeTimeMs: number;
}

interface CutLine2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isGlueFlap?: boolean;
}

interface BlankProfile {
  w: number;
  h: number;
  minX: number;
  minY: number;
  xBins: { min: number; max: number; valid: boolean }[];
  yBins: { min: number; max: number; valid: boolean }[];
  /** Sampled cut-line points in normalized blank-local coordinates [0..w, 0..h] for exact 2D collision verification */
  cutSamplePts: Point[];
  /** Strided fast-check points precomputed once per blank profile for O(1) reuse across all sheets */
  fastCheckPts: Array<Point & { isGlue?: boolean }>;
  /** Linearized cut segments in normalized blank-local coordinates [0..w, 0..h] for strict 2D knife-crossing rejection */
  cutLineSegments: CutLine2D[];
  /** Bounding boxes of Glue Flap polygons in [0..w, 0..h] so Glue Flaps are excluded from printable-side buffer */
  glueBBoxes: Array<{ minX: number; maxX: number; minY: number; maxY: number }>;
  /** Main body core panel bounds (from internal crease lines) in [0..w, 0..h] for Main-Body-First origin anchoring */
  mainBodyCore: { minX: number; maxX: number; minY: number; maxY: number };
  /** True when the blank has a protruding left side glue flap (creaseMinX >= 4.0 mm) */
  hasLeftGlueFlapZone: boolean;
  /** Cup-scoped hard no-overlap: boundary contact permitted, but ANY interior penetration is rejected
      (no designed 0.48mm touch forgiveness, plus a 0.01mm conservative chord-uncertainty margin). */
  strictNoPenetration?: boolean;
  netAreaMM2: number;
  internalCenters: Point[];
  oneUp: OneUpFootprintMetrics;
}

// Run-scoped memoization caches shared across all sheet evaluations inside computeImpositionAnalysis (10x+ speedup)
let activePairClearCache: Map<string, boolean> | null = null;
let activePitchCache: Map<string, { dx1: number; dx2: number }> | null = null;
let activeSameDirCache: Map<string, { tightStepX: number; tightStepY: number } | null> | null = null;
let activeCompositePairCache: Map<
  string,
  {
    valid: boolean;
    dyPair: number;
    ax0: number;
    ay0: number;
    bx0: number;
    by0: number;
    basePairW: number;
    basePairH: number;
    pairW: number;
    pairH: number;
    stepColX: number;
    stepRowY: number;
  }
> | null = null;
let activeProfileRefA: BlankProfile | null = null;
let activeProfileRefB: BlankProfile | null = null;

/** Lightweight 1-Up steel rule length calculator (meters) for Die-Maker Specs without running full imposition */
export function computeOneUpRuleMetrics(computed: ComputedDieLine): {
  cutRuleM: number;
  creaseRuleM: number;
  glueMarkRuleM: number;
  totalRuleM: number;
  cutSegments: number;
  creaseSegments: number;
} {
  let cutMM = 0;
  let creaseMM = 0;
  let glueMM = 0;
  let cutSegments = 0;
  let creaseSegments = 0;
  for (const poly of computed.paths) {
    for (const seg of poly.segments) {
      const len = segLength(seg);
      if (cutsLikeKnife(poly.type)) {
        cutMM += len;
        cutSegments++;
      }
      if (foldsLikeCrease(poly.type)) {
        creaseMM += len;
        creaseSegments++;
      }
      if (poly.type === 'glueMark') {
        glueMM += len;
      }
    }
  }
  return {
    cutRuleM: round2(cutMM / 1000),
    creaseRuleM: round2(creaseMM / 1000),
    glueMarkRuleM: round2(glueMM / 1000),
    totalRuleM: round2((cutMM + creaseMM + glueMM) / 1000),
    cutSegments,
    creaseSegments,
  };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function segLength(seg: GeometrySegment): number {
  if (seg.kind === 'line') {
    return Math.hypot(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y);
  }
  let delta = seg.ccw
    ? seg.endAngleDeg - seg.startAngleDeg
    : seg.startAngleDeg - seg.endAngleDeg;
  while (delta <= 0) delta += 360;
  if (delta > 360) delta = delta % 360;
  return seg.r * ((delta * Math.PI) / 180);
}

function sampleSegmentPoints(seg: GeometrySegment, stepMM = 2.0): Point[] {
  if (seg.kind === 'line') {
    const len = Math.hypot(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y);
    const n = Math.max(1, Math.min(80, Math.ceil(len / stepMM)));
    const pts: Point[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push({
        x: seg.p1.x + (seg.p2.x - seg.p1.x) * t,
        y: seg.p1.y + (seg.p2.y - seg.p1.y) * t,
      });
    }
    return pts;
  }
  let delta = seg.ccw
    ? seg.endAngleDeg - seg.startAngleDeg
    : seg.startAngleDeg - seg.endAngleDeg;
  while (delta <= 0) delta += 360;
  const arcLen = seg.r * ((delta * Math.PI) / 180);
  const n = Math.max(3, Math.min(48, Math.ceil(arcLen / stepMM)));
  const pts: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const frac = i / n;
    const deg = seg.ccw
      ? seg.startAngleDeg + delta * frac
      : seg.startAngleDeg - delta * frac;
    const rad = (deg * Math.PI) / 180;
    pts.push({
      x: seg.cx + seg.r * Math.cos(rad),
      y: seg.cy + seg.r * Math.sin(rad),
    });
  }
  return pts;
}

/**
 * Build a fine 2D scanline envelope of the 1-up blank once per blank geometry change.
 * Enables exact collision-free 180° interlock pitch & true net blank area in < 1 ms.
 */
export function buildBlankProfile(computed: ComputedDieLine): BlankProfile {
  const { bounds, paths } = computed;
  const w = Math.max(1, bounds.width);
  const h = Math.max(1, bounds.height);
  const minX = bounds.minX;
  const minY = bounds.minY;

  const NUM_BINS = 360;
  const xBins: { min: number; max: number; valid: boolean }[] = Array.from(
    { length: NUM_BINS },
    () => ({ min: Infinity, max: -Infinity, valid: false })
  );
  const yBins: { min: number; max: number; valid: boolean }[] = Array.from(
    { length: NUM_BINS },
    () => ({ min: Infinity, max: -Infinity, valid: false })
  );

  let cutLenMM = 0;
  let creaseLenMM = 0;
  let glueLenMM = 0;
  const internalCenters: Point[] = [];
  const cutSamplePts: Point[] = [];
  const cutLineSegments: CutLine2D[] = [];
  const glueBBoxes: Array<{ minX: number; maxX: number; minY: number; maxY: number }> = [];
  let creaseMinX = Infinity;
  let creaseMaxX = -Infinity;
  let creaseMinY = Infinity;
  let creaseMaxY = -Infinity;

  for (const poly of paths) {
    let polyMinX = Infinity;
    let polyMaxX = -Infinity;
    let polyMinY = Infinity;
    let polyMaxY = -Infinity;

    for (const seg of poly.segments) {
      const len = segLength(seg);
      if (cutsLikeKnife(poly.type)) cutLenMM += len;
      if (foldsLikeCrease(poly.type)) {
        creaseLenMM += len;
        const cx1 = Math.max(0, Math.min(w, seg.p1.x - minX));
        const cy1 = Math.max(0, Math.min(h, seg.p1.y - minY));
        const cx2 = Math.max(0, Math.min(w, seg.p2.x - minX));
        const cy2 = Math.max(0, Math.min(h, seg.p2.y - minY));
        if (cx1 < creaseMinX) creaseMinX = cx1;
        if (cx2 < creaseMinX) creaseMinX = cx2;
        if (cx1 > creaseMaxX) creaseMaxX = cx1;
        if (cx2 > creaseMaxX) creaseMaxX = cx2;
        if (cy1 < creaseMinY) creaseMinY = cy1;
        if (cy2 < creaseMinY) creaseMinY = cy2;
        if (cy1 > creaseMaxY) creaseMaxY = cy1;
        if (cy2 > creaseMaxY) creaseMaxY = cy2;
      } else if (poly.type === 'glueMark') {
        glueLenMM += len;
        const gx1 = Math.max(0, Math.min(w, seg.p1.x - minX));
        const gy1 = Math.max(0, Math.min(h, seg.p1.y - minY));
        const gx2 = Math.max(0, Math.min(w, seg.p2.x - minX));
        const gy2 = Math.max(0, Math.min(h, seg.p2.y - minY));
        glueBBoxes.push({
          minX: Math.min(gx1, gx2) - 5.5,
          maxX: Math.max(gx1, gx2) + 5.5,
          minY: Math.min(gy1, gy2) - 5.5,
          maxY: Math.max(gy1, gy2) + 5.5,
        });
      }

      if (poly.type === 'cut') {
        const pts = sampleSegmentPoints(seg, Math.max(1.5, Math.min(w, h) / 90));
        if (seg.kind === 'line') {
          const lx1 = Math.max(0, Math.min(w, seg.p1.x - minX));
          const ly1 = Math.max(0, Math.min(h, seg.p1.y - minY));
          const lx2 = Math.max(0, Math.min(w, seg.p2.x - minX));
          const ly2 = Math.max(0, Math.min(h, seg.p2.y - minY));
          if (Math.hypot(lx2 - lx1, ly2 - ly1) >= 0.4) {
            cutLineSegments.push({ x1: lx1, y1: ly1, x2: lx2, y2: ly2 });
          }
        } else {
          // Approximate curved arc with coarse chords for fast exact crossing checks
          const arcChords = sampleSegmentPoints(seg, Math.max(4.0, seg.r * 0.45));
          for (let ai = 0; ai + 1 < arcChords.length; ai++) {
            const lx1 = Math.max(0, Math.min(w, arcChords[ai].x - minX));
            const ly1 = Math.max(0, Math.min(h, arcChords[ai].y - minY));
            const lx2 = Math.max(0, Math.min(w, arcChords[ai + 1].x - minX));
            const ly2 = Math.max(0, Math.min(h, arcChords[ai + 1].y - minY));
            if (Math.hypot(lx2 - lx1, ly2 - ly1) >= 0.4) {
              cutLineSegments.push({ x1: lx1, y1: ly1, x2: lx2, y2: ly2 });
            }
          }
        }
        for (const pt of pts) {
          const lx = Math.max(0, Math.min(w, pt.x - minX));
          const ly = Math.max(0, Math.min(h, pt.y - minY));
          cutSamplePts.push({ x: lx, y: ly });
          if (lx < polyMinX) polyMinX = lx;
          if (lx > polyMaxX) polyMaxX = lx;
          if (ly < polyMinY) polyMinY = ly;
          if (ly > polyMaxY) polyMaxY = ly;

          const yi = Math.min(NUM_BINS - 1, Math.max(0, Math.floor((ly / h) * NUM_BINS)));
          if (lx < xBins[yi].min) xBins[yi].min = lx;
          if (lx > xBins[yi].max) xBins[yi].max = lx;
          xBins[yi].valid = true;

          const xi = Math.min(NUM_BINS - 1, Math.max(0, Math.floor((lx / w) * NUM_BINS)));
          if (ly < yBins[xi].min) yBins[xi].min = ly;
          if (ly > yBins[xi].max) yBins[xi].max = ly;
          yBins[xi].valid = true;
        }
      }
    }

    // Detect closed/small internal waste cutouts (hanger holes, vents, lock slots, handle holes)
    if (cutsLikeKnife(poly.type) && polyMinX < Infinity) {
      const pw = polyMaxX - polyMinX;
      const ph = polyMaxY - polyMinY;
      const isInterior =
        polyMinX > 4 &&
        polyMaxX < w - 4 &&
        polyMinY > 4 &&
        polyMaxY < h - 4 &&
        pw >= 3 &&
        ph >= 2 &&
        pw < w * 0.45 &&
        ph < h * 0.45 &&
        (poly.closed || poly.segments.length >= 2);
      if (isInterior) {
        const cx = (polyMinX + polyMaxX) * 0.5;
        const cy = (polyMinY + polyMaxY) * 0.5;
        const exists = internalCenters.some((c) => Math.hypot(c.x - cx, c.y - cy) < 10);
        if (!exists && internalCenters.length < 16) {
          internalCenters.push({ x: cx, y: cy });
        }
      }
    }
  }

  // Conservatively expand each scanline bin by its immediate neighbors to guard against steep bevels
  const fillEmptyBins = (bins: { min: number; max: number; valid: boolean }[], span: number) => {
    for (let i = 0; i < bins.length; i++) {
      if (bins[i].valid) continue;
      let prev = i - 1;
      while (prev >= 0 && !bins[prev].valid) prev--;
      let next = i + 1;
      while (next < bins.length && !bins[next].valid) next++;
      if (prev >= 0 && next < bins.length) {
        const t = (i - prev) / (next - prev);
        bins[i].min = bins[prev].min + (bins[next].min - bins[prev].min) * t;
        bins[i].max = bins[prev].max + (bins[next].max - bins[prev].max) * t;
        bins[i].valid = true;
      } else if (prev >= 0) {
        bins[i].min = bins[prev].min;
        bins[i].max = bins[prev].max;
        bins[i].valid = true;
      } else if (next < bins.length) {
        bins[i].min = bins[next].min;
        bins[i].max = bins[next].max;
        bins[i].valid = true;
      } else {
        bins[i].min = 0;
        bins[i].max = span;
        bins[i].valid = true;
      }
    }
  };

  fillEmptyBins(xBins, w);
  fillEmptyBins(yBins, h);

  // Estimate net blank area via minimum of horizontal and vertical envelope integrals
  const sliceH = h / NUM_BINS;
  const sliceW = w / NUM_BINS;
  let areaFromX = 0;
  let areaFromY = 0;
  for (let i = 0; i < NUM_BINS; i++) {
    areaFromX += Math.max(0, xBins[i].max - xBins[i].min) * sliceH;
    areaFromY += Math.max(0, yBins[i].max - yBins[i].min) * sliceW;
  }
  const bboxArea = w * h;
  const netAreaMM2 = Math.min(bboxArea, Math.max(bboxArea * 0.25, Math.min(areaFromX, areaFromY)));

  // Compute exact 180° interlock collision-free pair pitches (zero gutter baseline)
  const { dx1: dx1Raw, dx2: dx2Raw } = computeInterlockPitchesShifted(xBins, w, h, 0, 0);
  const { dx1: dy1Raw, dx2: dy2Raw } = computeInterlockPitchesShifted(yBins, h, w, 0, 0);
  const savingH = Math.max(0, w - (dx1Raw + dx2Raw) * 0.5);
  const savingV = Math.max(0, h - (dy1Raw + dy2Raw) * 0.5);

  const oneUp: OneUpFootprintMetrics = {
    widthMM: round2(w),
    heightMM: round2(h),
    bboxAreaCm2: round2(bboxArea / 100),
    netBlankAreaCm2: round2(netAreaMM2 / 100),
    fillRatio: bboxArea > 0 ? netAreaMM2 / bboxArea : 1,
    cutRuleM: round2(cutLenMM / 1000),
    creaseRuleM: round2(creaseLenMM / 1000),
    glueMarkRuleM: round2(glueLenMM / 1000),
    totalRuleM: round2((cutLenMM + creaseLenMM + glueLenMM) / 1000),
    internalCutoutCount: internalCenters.length,
    interlockSavingH_MM: round2(savingH),
    interlockSavingV_MM: round2(savingV),
    isAsymmetricInterlockCandidate: savingH > 3 || savingV > 3,
  };

  const mainBodyCore =
    Number.isFinite(creaseMinX) && creaseMaxX > creaseMinX + 5 && creaseMaxY > creaseMinY + 5
      ? {
          minX: round2(creaseMinX),
          maxX: round2(creaseMaxX),
          minY: round2(creaseMinY),
          maxY: round2(creaseMaxY),
        }
      : {
          minX: round2(w * 0.15),
          maxX: round2(w * 0.85),
          minY: round2(h * 0.15),
          maxY: round2(h * 0.85),
        };

  const hasLeftGlueFlapZone =
    Number.isFinite(creaseMinX) && creaseMinX >= 3.8 && creaseMinX <= Math.min(48, w * 0.35);

  for (let i = 0; i < cutLineSegments.length; i++) {
    const s = cutLineSegments[i];
    const mx = (s.x1 + s.x2) * 0.5;
    const my = (s.y1 + s.y2) * 0.5;
    let isGlue =
      hasLeftGlueFlapZone &&
      Math.max(s.x1, s.x2) <= mainBodyCore.minX + 0.45 &&
      Math.min(s.x1, s.x2) < mainBodyCore.minX - 0.5;
    if (!isGlue && glueBBoxes.length > 0) {
      for (let g = 0; g < glueBBoxes.length; g++) {
        const gb = glueBBoxes[g];
        if (mx >= gb.minX && mx <= gb.maxX && my >= gb.minY && my <= gb.maxY) {
          isGlue = true;
          break;
        }
      }
    }
    if (isGlue) {
      s.isGlueFlap = true;
    }
  }

  const fastStride = Math.max(1, Math.floor(cutSamplePts.length / 420));
  const fastCheckPts: Array<Point & { isGlue?: boolean }> = [];
  for (let i = 0; i < cutSamplePts.length; i += fastStride) {
    const p = cutSamplePts[i];
    let ptIsGlue = hasLeftGlueFlapZone && p.x <= mainBodyCore.minX + 0.55;
    if (!ptIsGlue && glueBBoxes.length > 0) {
      for (let g = 0; g < glueBBoxes.length; g++) {
        const gb = glueBBoxes[g];
        if (p.x >= gb.minX - 0.35 && p.x <= gb.maxX + 0.35 && p.y >= gb.minY - 0.35 && p.y <= gb.maxY + 0.35) {
          ptIsGlue = true;
          break;
        }
      }
    }
    fastCheckPts.push(ptIsGlue ? { x: p.x, y: p.y, isGlue: true } : p);
  }

  return {
    w,
    h,
    minX,
    minY,
    xBins,
    yBins,
    cutSamplePts,
    fastCheckPts,
    cutLineSegments,
    glueBBoxes,
    mainBodyCore,
    hasLeftGlueFlapZone,
    netAreaMM2,
    internalCenters,
    oneUp,
  };
}

/**
 * Exact scanline collision-free pitch for alternating 0° (binsA) and opposing 180° or flipY (binsB) nesting
 * with optional cross-axis shift (shiftMM shifts the opposing piece along the cross axis).
 * - When `flipYOnly === true`, piece B is vertically flipped (mirror Y, X stays un-reversed — Glue stays on LEFT).
 * - When `crossGap <= 0.1` (common-knife), zero horizontal dilation (`radBins = 0`) and a thin seam-straddle margin
 *   prevent vertical common-knife edges (like Red P1 right edge meeting Black P4 left edge at x = GL + A) from falsely colliding.
 */
function computeInterlockPitchesPair(
  binsA: { min: number; max: number; valid: boolean }[],
  binsB: { min: number; max: number; valid: boolean }[],
  span: number,
  crossSpan: number,
  pitchGap: number,
  shiftMM: number,
  crossGap = pitchGap,
  flipYOnly = false
): { dx1: number; dx2: number } {
  let pitchCacheKey = '';
  if (activePitchCache) {
    const idA =
      binsA === activeProfileRefA?.xBins
        ? 'Ax'
        : binsA === activeProfileRefA?.yBins
          ? 'Ay'
          : binsA === activeProfileRefB?.xBins
            ? 'Bx'
            : binsA === activeProfileRefB?.yBins
              ? 'By'
              : '';
    const idB =
      binsB === activeProfileRefA?.xBins
        ? 'Ax'
        : binsB === activeProfileRefA?.yBins
          ? 'Ay'
          : binsB === activeProfileRefB?.xBins
            ? 'Bx'
            : binsB === activeProfileRefB?.yBins
              ? 'By'
              : '';
    if (idA && idB) {
      pitchCacheKey = `${idA}|${idB}|${Math.round(pitchGap * 100)}|${Math.round(shiftMM * 100)}|${Math.round(crossGap * 100)}|${flipYOnly ? 1 : 0}`;
      const hit = activePitchCache.get(pitchCacheKey);
      if (hit) return hit;
    }
  }
  const n = binsA.length;
  const binSize = crossSpan / n;
  const isCommonKnife = crossGap <= 0.1;
  const radBins = isCommonKnife
    ? 0
    : Math.max(1, Math.ceil(crossGap / Math.max(0.4, binSize)));
  // Keep seam margin ultra-thin so narrow slanted crash-lock heels near panel edges are NEVER skipped
  const seamEps = isCommonKnife ? Math.min(0.35, binSize * 0.45) : 0;

  let dx1 = -span;
  let dx2 = -span;
  let anyOverlap = false;

  for (let i = 0; i < n; i++) {
    const xCenterA = (i + 0.5) * binSize;
    if (xCenterA <= seamEps || xCenterA >= crossSpan - seamEps) continue;
    // Map A's cross-axis coordinate into B's local cross-axis coordinate
    const xB = flipYOnly ? xCenterA - shiftMM : crossSpan - (xCenterA - shiftMM);
    if (xB <= seamEps || xB >= crossSpan - seamEps) continue;

    const jCenter = Math.min(n - 1, Math.max(0, Math.floor((xB / crossSpan) * n)));
    let rotMax = -Infinity;
    let rotMin = Infinity;
    let hasOverlap = false;
    for (let dj = -radBins; dj <= radBins; dj++) {
      const j = jCenter + dj;
      if (j >= 0 && j < n) {
        if (!isCommonKnife && dj !== 0) {
          const xBj = (j + 0.5) * binSize;
          if (Math.abs(xBj - xB) > Math.max(0.25, crossGap - 0.15)) continue;
        }
        hasOverlap = true;
        if (binsB[j].max > rotMax) rotMax = binsB[j].max;
        if (binsB[j].min < rotMin) rotMin = binsB[j].min;
      }
    }
    if (!hasOverlap) continue;
    anyOverlap = true;

    // A (0°) -> B (180° or flipY): A.max + pitchGap <= dx1 + (span - B.max) => dx1 >= A.max + B.max - span + pitchGap
    const req1 = binsA[i].max + rotMax - span + pitchGap;
    if (req1 > dx1) dx1 = req1;

    // B (180° or flipY) -> A (0°): (span - B.min) + pitchGap <= dx2 + A.min => dx2 >= span - A.min - B.min + pitchGap
    const req2 = span - binsA[i].min - rotMin + pitchGap;
    if (req2 > dx2) dx2 = req2;
  }

  let result: { dx1: number; dx2: number };
  if (!anyOverlap) {
    result = { dx1: span + pitchGap, dx2: span + pitchGap };
  } else {
    const safeExtra = pitchGap > 0 ? 0.1 : 0.0;
    const maxStep = span + pitchGap;
    dx1 = Math.max(-span * 0.65, Math.min(maxStep, dx1 + safeExtra));
    dx2 = Math.max(span * 0.2 + pitchGap, Math.min(maxStep, dx2 + safeExtra));
    result = { dx1, dx2 };
  }
  if (activePitchCache && pitchCacheKey) {
    activePitchCache.set(pitchCacheKey, result);
  }
  return result;
}

function computeInterlockPitchesShifted(
  bins: { min: number; max: number; valid: boolean }[],
  span: number,
  crossSpan: number,
  gutter: number,
  shiftMM: number
): { dx1: number; dx2: number } {
  const res = computeInterlockPitchesPair(bins, bins, span, crossSpan, gutter, shiftMM, gutter, false);
  return {
    dx1: Math.max(span * 0.25 + gutter, res.dx1),
    dx2: Math.max(span * 0.25 + gutter, res.dx2),
  };
}

interface TopProfileFeatures {
  lidMinX: number;
  lidMaxX: number;
  lidCenterX: number;
  pocketMinX: number;
  pocketMaxX: number;
  pocketCenterX: number;
  pocketTopY: number;
  dustRuns: Array<{ minX: number; maxX: number; centerX: number; avgTopY: number }>;
}

/**
 * Extract top-edge structural zones (lid peak, open front-panel pocket, and side dust flaps)
 * from the normalized blank scanline profile so Imposition Regular, Center Lid, and Standard
 * align exact carton features analytically.
 */
function analyzeBlankTopFeatures(profile: BlankProfile): TopProfileFeatures {
  const { w, h, yBins } = profile;
  const n = yBins.length;
  const binW = w / n;

  // 1. Lid peak (bins within top 6% or 8 mm of h)
  const lidThresh = h - Math.max(8, h * 0.06);
  let lidFirst = -1;
  let lidLast = -1;
  for (let i = 0; i < n; i++) {
    if (yBins[i].max >= lidThresh) {
      if (lidFirst < 0) lidFirst = i;
      lidLast = i;
    }
  }
  const lidMinX = lidFirst >= 0 ? lidFirst * binW : 0;
  const lidMaxX = lidLast >= 0 ? (lidLast + 1) * binW : w * 0.35;
  const lidCenterX = (lidMinX + lidMaxX) * 0.5;

  // 2. Open front-panel pocket (lowest top profile inside interior 8%..92% of blank width)
  const iStart = Math.max(1, Math.floor(n * 0.08));
  const iEnd = Math.min(n - 1, Math.ceil(n * 0.92));
  let pocketTopY = h;
  for (let i = iStart; i < iEnd; i++) {
    if (yBins[i].max < pocketTopY) pocketTopY = yBins[i].max;
  }
  let bestRunLen = 0;
  let bestRunStart = iStart;
  let bestRunEnd = iStart;
  let curStart = -1;
  for (let i = iStart; i <= iEnd; i++) {
    const isPocket = i < iEnd && yBins[i].max <= pocketTopY + 4.5;
    if (isPocket && curStart < 0) curStart = i;
    if (!isPocket && curStart >= 0) {
      if (i - curStart > bestRunLen) {
        bestRunLen = i - curStart;
        bestRunStart = curStart;
        bestRunEnd = i;
      }
      curStart = -1;
    }
  }
  const pocketMinX = bestRunStart * binW;
  const pocketMaxX = bestRunEnd * binW;
  const pocketCenterX = bestRunLen > 0 ? (pocketMinX + pocketMaxX) * 0.5 : w * 0.65;

  // 3. Dust flap runs (mid-height plateaus above open front pocket & below top lid peak)
  const dustRuns: Array<{ minX: number; maxX: number; centerX: number; avgTopY: number }> = [];
  let dStart = -1;
  let dSumY = 0;
  for (let i = 0; i <= n; i++) {
    const isDust =
      i < n &&
      yBins[i].max >= pocketTopY + 3.0 &&
      yBins[i].max <= lidThresh - 4.0;
    if (isDust) {
      if (dStart < 0) {
        dStart = i;
        dSumY = 0;
      }
      dSumY += yBins[i].max;
    } else if (dStart >= 0) {
      const len = i - dStart;
      if (len * binW >= Math.max(12, w * 0.05)) {
        const minX = dStart * binW;
        const maxX = i * binW;
        dustRuns.push({
          minX,
          maxX,
          centerX: (minX + maxX) * 0.5,
          avgTopY: dSumY / len,
        });
      }
      dStart = -1;
    }
  }

  return {
    lidMinX,
    lidMaxX,
    lidCenterX,
    pocketMinX,
    pocketMaxX,
    pocketCenterX,
    pocketTopY,
    dustRuns,
  };
}

/**
 * Strict 2D line-segment interior crossing check (returns true ONLY when two knives genuinely cross
 * through each other's interiors, ignoring collinear shared common-knife edges and endpoint touches).
 */
function segmentsStrictlyCross(
  ax1: number,
  ay1: number,
  ax2: number,
  ay2: number,
  bx1: number,
  by1: number,
  bx2: number,
  by2: number
): boolean {
  const aMinX = ax1 < ax2 ? ax1 : ax2;
  const aMaxX = ax1 > ax2 ? ax1 : ax2;
  const bMinX = bx1 < bx2 ? bx1 : bx2;
  const bMaxX = bx1 > bx2 ? bx1 : bx2;
  if (aMaxX < bMinX - 0.05 || bMaxX < aMinX - 0.05) return false;

  const aMinY = ay1 < ay2 ? ay1 : ay2;
  const aMaxY = ay1 > ay2 ? ay1 : ay2;
  const bMinY = by1 < by2 ? by1 : by2;
  const bMaxY = by1 > by2 ? by1 : by2;
  if (aMaxY < bMinY - 0.05 || bMaxY < aMinY - 0.05) return false;

  const rX = ax2 - ax1;
  const rY = ay2 - ay1;
  const sX = bx2 - bx1;
  const sY = by2 - by1;
  const denom = rX * sY - rY * sX;
  // Parallel or collinear edges (e.g. shared common-knife seams) do NOT count as crossings
  if (Math.abs(denom) < 1e-4) return false;

  const qpx = bx1 - ax1;
  const qpy = by1 - ay1;
  const t = (qpx * sY - qpy * sX) / denom;
  const u = (qpx * rY - qpy * rX) / denom;

  // Require strict interior crossing away from shared endpoints. 1.1.69: margin tightened from
  // 0.45 mm to 0.03 mm so shallow tip crossings (0.05-0.3 mm of glue-flap penetration) still reject.
  // Contact AT an endpoint (touching at 0) stays allowed: t or u == 0 is inside the margin.
  const rLen = Math.hypot(rX, rY);
  const sLen = Math.hypot(sX, sY);
  if (rLen < 0.8 || sLen < 0.8) return false;
  const epsT = Math.min(0.18, 0.02 / rLen);
  const epsU = Math.min(0.18, 0.02 / sLen);
  return t > epsT && t < 1 - epsT && u > epsU && u < 1 - epsU;
}

/**
 * Mandatory Exact 2D Collision Guard (supports single-blank, 180° rotation, AND flipY Center-Lid companion blanks):
 * Checks EVERY pair of neighboring placed blanks on the press sheet using:
 *   1. Exact 2D cut-segment crossing rejection (ZERO crossed knives, especially Crash-Lock / Snap-Lock heels!)
 *   2. Dense cut-perimeter point-in-envelope verification with protected bottom heel zone
 * guaranteeing ZERO overlapping knives on every layout.
 */
function verifyPlacementsZeroOverlap(
  placements: PlacedBlankInstance[],
  profileA: BlankProfile,
  gutter: number,
  profileB?: BlankProfile | null,
  allowedFlapOverlapMM = 0,
  allowedFlapOverlapXMM = 0,
  protectBottomHeelZone = false,
  checkAllPairs = false
): boolean {
  if (placements.length <= 1) return true;
  const minClear = gutter >= 2.95 ? gutter : Math.max(0, gutter - 0.3);
  const isTouchMode = minClear <= 0.05;
  // 1.1.70: touch tolerance tightened 0.48 -> 0.05 mm. At 0-contact packing the old value let
  // glue-flap tips genuinely penetrate the neighbour by up to ~0.48 mm (Mido 17:59: even 0.25 mm
  // of overlap is not allowed). Steps are now snapped up to 0.01 mm, so 0.05 covers float noise.
  const baseTouchTol = 0.02;
  const strictNoPen = !!profileA.strictNoPenetration || !!profileB?.strictNoPenetration;
  const xInset = isTouchMode
    ? baseTouchTol + Math.max(0, allowedFlapOverlapXMM)
    : Math.max(-minClear, allowedFlapOverlapXMM > 0 ? allowedFlapOverlapXMM - minClear + baseTouchTol : -minClear);
  const yInsetUpper = isTouchMode
    ? baseTouchTol + Math.max(0, allowedFlapOverlapMM)
    : Math.max(-minClear, allowedFlapOverlapMM > 0 ? allowedFlapOverlapMM - minClear + baseTouchTol : -minClear);
  // Bottom heel zone (Crash-Lock / Snap-Lock) NEVER receives negative-overlap forgiveness!
  const yInsetHeel = isTouchMode ? baseTouchTol : -minClear;

  const getProfile = (inst: PlacedBlankInstance): BlankProfile =>
    inst.useCenterLidVariant && profileB ? profileB : profileA;

  const sheetToLocal = (
    sx: number,
    sy: number,
    inst: PlacedBlankInstance,
    prof: BlankProfile
  ): Point => {
    const dx = sx - inst.x;
    const dy = sy - inst.y;
    if (inst.flipY) {
      switch (inst.rotationDeg) {
        case 0:
          return { x: dx, y: prof.h - dy };
        case 90:
          return { x: dy, y: dx };
        case 180:
          return { x: prof.w - dx, y: dy };
        case 270:
          return { x: prof.w - dy, y: prof.h - dx };
      }
    }
    switch (inst.rotationDeg) {
      case 0:
        return { x: dx, y: dy };
      case 180:
        return { x: prof.w - dx, y: prof.h - dy };
      case 90:
        return { x: dy, y: prof.h - dx };
      case 270:
        return { x: prof.w - dy, y: dx };
    }
  };

  const isPointInGlueZone = (lx: number, ly: number, prof: BlankProfile): boolean => {
    if (prof.hasLeftGlueFlapZone && lx <= prof.mainBodyCore.minX + 0.55) {
      return true;
    }
    const gbs = prof.glueBBoxes;
    for (let g = 0; g < gbs.length; g++) {
      const gb = gbs[g];
      if (lx >= gb.minX - 0.35 && lx <= gb.maxX + 0.35 && ly >= gb.minY - 0.35 && ly <= gb.maxY + 0.35) {
        return true;
      }
    }
    return false;
  };

  const isInsideBlankDilated = (lx: number, ly: number, prof: BlankProfile, srcIsGlue = false): boolean => {
    const { w, h, xBins, yBins } = prof;
    const nBins = xBins.length;
    // Exclude Glue Flaps from the 3 mm printable-side buffer: when either side is a Glue Flap,
    // allow approaching/touching actual cutting geometry (touch-only tolerance) while preventing overlap!
    const glueTouchOnly = srcIsGlue || isPointInGlueZone(lx, ly, prof);
    const inHeelZone = protectBottomHeelZone && ly < h * 0.42;
    const effYInset = glueTouchOnly
      ? baseTouchTol
      : inHeelZone
        ? yInsetHeel
        : yInsetUpper;
    const effXInset = glueTouchOnly
      ? baseTouchTol
      : inHeelZone
        ? (isTouchMode ? baseTouchTol : -minClear)
        : xInset;

    if (lx <= effXInset || lx >= w - effXInset || ly <= effYInset || ly >= h - effYInset) return false;
    const yi = Math.min(nBins - 1, Math.max(0, Math.floor((Math.max(0, Math.min(h, ly)) / h) * nBins)));
    const xi = Math.min(nBins - 1, Math.max(0, Math.floor((Math.max(0, Math.min(w, lx)) / w) * nBins)));

    let xMin = xBins[yi].min;
    let xMax = xBins[yi].max;
    if (!isTouchMode && !glueTouchOnly) {
      if (yi > 0) {
        xMin = Math.min(xMin, xBins[yi - 1].min);
        xMax = Math.max(xMax, xBins[yi - 1].max);
      }
      if (yi < nBins - 1) {
        xMin = Math.min(xMin, xBins[yi + 1].min);
        xMax = Math.max(xMax, xBins[yi + 1].max);
      }
    }
    if (lx <= xMin + effXInset || lx >= xMax - effXInset) return false;

    let yMin = yBins[xi].min;
    let yMax = yBins[xi].max;
    if (!isTouchMode && !glueTouchOnly) {
      if (xi > 0) {
        yMin = Math.min(yMin, yBins[xi - 1].min);
        yMax = Math.max(yMax, yBins[xi - 1].max);
      }
      if (xi < nBins - 1) {
        yMin = Math.min(yMin, yBins[xi + 1].min);
        yMax = Math.max(yMax, yBins[xi + 1].max);
      }
    }
    if (ly <= yMin + effYInset || ly >= yMax - effYInset) return false;
    return true;
  };

  const checkPtsA = profileA.fastCheckPts;
  const checkPtsB = profileB ? profileB.fastCheckPts : checkPtsA;

  // Pre-transform cut line segments only when pairs actually have overlapping AABBs (cached lazily per instance)
  const transformedSegsCache = new Map<number, CutLine2D[]>();
  const getTransformedSegs = (inst: PlacedBlankInstance, prof: BlankProfile): CutLine2D[] => {
    let cached = transformedSegsCache.get(inst.index);
    if (cached) return cached;
    cached = prof.cutLineSegments.map((s) => {
      const p1 = mapLocalPointToSheet(s.x1, s.y1, prof.w, prof.h, inst);
      const p2 = mapLocalPointToSheet(s.x2, s.y2, prof.w, prof.h, inst);
      return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, isGlueFlap: s.isGlueFlap };
    });
    transformedSegsCache.set(inst.index, cached);
    return cached;
  };

  // Periodic lattice O(1) speedup: every unique relative neighbor offset in a 2-periodic
  // grid/interlock layout already occurs inside the 3×3 origin sub-lattice (col < 3 && row < 3).
  const testPlacements =
    checkAllPairs || placements.length <= 9
      ? placements
      : placements.filter((p) => p.col < 3 && p.row < 3);

  const canUsePairCache =
    activePairClearCache !== null &&
    profileA === activeProfileRefA &&
    (profileB ?? null) === activeProfileRefB;
  const cacheCfgPrefix = canUsePairCache
    ? `${Math.round(minClear * 100)}|${Math.round(allowedFlapOverlapMM * 100)}|${Math.round(allowedFlapOverlapXMM * 100)}|${protectBottomHeelZone ? 1 : 0}|`
    : '';

  const ptToSegDistSq = (px: number, py: number, x1: number, y1: number, x2: number, y2: number): number => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-9) {
      const ex = px - x1;
      const ey = py - y1;
      return ex * ex + ey * ey;
    }
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    const ex = px - (x1 + t * dx);
    const ey = py - (y1 + t * dy);
    return ex * ex + ey * ey;
  };

  for (let a = 0; a < testPlacements.length; a++) {
    const pA = testPlacements[a];
    const profA = getProfile(pA);
    const ptsA = pA.useCenterLidVariant && profileB ? checkPtsB : checkPtsA;
    for (let b = a + 1; b < testPlacements.length; b++) {
      const pB = testPlacements[b];
      if (!checkAllPairs && (Math.abs(pA.col - pB.col) > 1 || Math.abs(pA.row - pB.row) > 1)) continue;

      if (
        pA.x + pA.width + minClear <= pB.x ||
        pB.x + pB.width + minClear <= pA.x ||
        pA.y + pA.height + minClear <= pB.y ||
        pB.y + pB.height + minClear <= pA.y
      ) {
        continue;
      }

      // O(1) Pairwise Relative-Offset Memoization across all 18 evaluated press sheets!
      let pairKey = '';
      if (canUsePairCache) {
        const relX = Math.round((pB.x - pA.x) * 100);
        const relY = Math.round((pB.y - pA.y) * 100);
        pairKey = `${cacheCfgPrefix}${pA.rotationDeg},${pA.flipY ? 1 : 0},${pA.useCenterLidVariant ? 1 : 0}|${pB.rotationDeg},${pB.flipY ? 1 : 0},${pB.useCenterLidVariant ? 1 : 0}|${relX},${relY}`;
        const cachedOk = activePairClearCache!.get(pairKey);
        if (cachedOk !== undefined) {
          if (!cachedOk) return false;
          continue;
        }
      }

      const profB = getProfile(pB);
      const ptsB = pB.useCenterLidVariant && profileB ? checkPtsB : checkPtsA;
      let pairOk = true;

      // 1. Dense perimeter point-in-envelope check (fast reject; Glue Flap points use touch-only check)
      for (let k = 0; k < ptsA.length; k++) {
        const sPt = mapLocalPointToSheet(ptsA[k].x, ptsA[k].y, profA.w, profA.h, pA);
        const locB = sheetToLocal(sPt.x, sPt.y, pB, profB);
        if (isInsideBlankDilated(locB.x, locB.y, profB, !!ptsA[k].isGlue)) {
          pairOk = false;
          break;
        }
      }
      if (pairOk) {
        for (let k = 0; k < ptsB.length; k++) {
          const sPt = mapLocalPointToSheet(ptsB[k].x, ptsB[k].y, profB.w, profB.h, pB);
          const locA = sheetToLocal(sPt.x, sPt.y, pA, profA);
          if (isInsideBlankDilated(locA.x, locA.y, profA, !!ptsB[k].isGlue)) {
            pairOk = false;
            break;
          }
        }
      }

      // 2. Exact 2D cut-segment crossing + strict minimum clearance distance check
      if (pairOk) {
        const segSearchPad = Math.max(0.5, minClear + 0.35);
        const overlapMinX = Math.max(pA.x, pB.x) - segSearchPad;
        const overlapMaxX = Math.min(pA.x + pA.width, pB.x + pB.width) + segSearchPad;
        const overlapMinY = Math.max(pA.y, pB.y) - segSearchPad;
        const overlapMaxY = Math.min(pA.y + pA.height, pB.y + pB.height) + segSearchPad;
        if (overlapMaxX > overlapMinX && overlapMaxY > overlapMinY) {
          const segsA = getTransformedSegs(pA, profA);
          const segsB = getTransformedSegs(pB, profB);
          const candA: CutLine2D[] = [];
          for (let i = 0; i < segsA.length; i++) {
            const s = segsA[i];
            if (
              Math.max(s.x1, s.x2) >= overlapMinX &&
              Math.min(s.x1, s.x2) <= overlapMaxX &&
              Math.max(s.y1, s.y2) >= overlapMinY &&
              Math.min(s.y1, s.y2) <= overlapMaxY
            ) {
              candA.push(s);
            }
          }
          const candB: CutLine2D[] = [];
          for (let i = 0; i < segsB.length; i++) {
            const s = segsB[i];
            if (
              Math.max(s.x1, s.x2) >= overlapMinX &&
              Math.min(s.x1, s.x2) <= overlapMaxX &&
              Math.max(s.y1, s.y2) >= overlapMinY &&
              Math.min(s.y1, s.y2) <= overlapMaxY
            ) {
              candB.push(s);
            }
          }
          if (allowedFlapOverlapMM <= 0.05 && allowedFlapOverlapXMM <= 0.05) {
            // strictNoPen (paper-cup): 0.01mm conservative margin > 2x max chord deviation (2x2.18um),
            // so a true interior overlap can never pass as touch; true contact <0.01mm is safely rejected too.
            const minDistReq = strictNoPen ? 0.01 : minClear > 0.25 ? Math.max(0, minClear - 0.08) : 0;
            const minDistReqSq = minDistReq * minDistReq;
            for (let i = 0; i < candA.length && pairOk; i++) {
              const sa = candA[i];
              const saMinX = Math.min(sa.x1, sa.x2) - minDistReq;
              const saMaxX = Math.max(sa.x1, sa.x2) + minDistReq;
              const saMinY = Math.min(sa.y1, sa.y2) - minDistReq;
              const saMaxY = Math.max(sa.y1, sa.y2) + minDistReq;
              for (let j = 0; j < candB.length; j++) {
                const sb = candB[j];
                if (
                  Math.max(sb.x1, sb.x2) < saMinX ||
                  Math.min(sb.x1, sb.x2) > saMaxX ||
                  Math.max(sb.y1, sb.y2) < saMinY ||
                  Math.min(sb.y1, sb.y2) > saMaxY
                ) {
                  continue;
                }
                if (segmentsStrictlyCross(sa.x1, sa.y1, sa.x2, sa.y2, sb.x1, sb.y1, sb.x2, sb.y2)) {
                  pairOk = false;
                  break;
                }
                // Apply printable-side minimum clearance buffer ONLY between printable sides (exclude Glue Flaps!)
                if (minDistReqSq > 0 && (strictNoPen || (!sa.isGlueFlap && !sb.isGlueFlap))) {
                  const d2 = Math.min(
                    ptToSegDistSq(sa.x1, sa.y1, sb.x1, sb.y1, sb.x2, sb.y2),
                    ptToSegDistSq(sa.x2, sa.y2, sb.x1, sb.y1, sb.x2, sb.y2),
                    ptToSegDistSq(sb.x1, sb.y1, sa.x1, sa.y1, sa.x2, sa.y2),
                    ptToSegDistSq(sb.x2, sb.y2, sa.x1, sa.y1, sa.x2, sa.y2)
                  );
                  if (d2 < minDistReqSq) {
                    pairOk = false;
                    break;
                  }
                }
              }
            }
          }
        }
      }

      if (pairKey && canUsePairCache) {
        activePairClearCache!.set(pairKey, pairOk);
      }
      if (!pairOk) return false;
    }
  }
  return true;
}

/**
 * Compute max count along an axis with alternating pitches (step1, step2) and final piece span.
 */
function countAlternatingFit(avail: number, pieceSpan: number, step1: number, step2: number): {
  count: number;
  usedSpan: number;
} {
  if (avail + 1e-6 < pieceSpan) return { count: 0, usedSpan: 0 };
  let count = 1;
  let offset = 0;
  while (count < 200) {
    const step = count % 2 === 1 ? step1 : step2;
    if (offset + step + pieceSpan <= avail + 1e-6) {
      offset += step;
      count++;
    } else {
      break;
    }
  }
  return { count, usedSpan: offset + pieceSpan };
}

export function getRecommendedGutterMM(params: DieLineParams): number {
  // 1.1.70 (Mido 17:45-18:02): clearance between any two pieces is exactly 0 (contact) or >= 3 mm,
  // never in between. Burger clamshells and the fries packet keep a fixed 3 mm (Mido 17:53, burger moved
  // 5 -> 3, fries 3, no 6 mm option).
  // 2026-12-24 (Mido, answering 0-vs-3 directly): STRIPPING carries the board clearance - 3 mm on duplex,
  // 5 mm on corrugated. The board is read from params.d (>= 1.5 mm = corrugated), the same field the old
  // commonKnifeGapMM used; no new control was added. Common-Knife itself is 0 (see commonKnifeGapMM).
  const t = params.boxType;
  if (t === 'burger-clamshell-lock' || t === 'burger-clamshell-glued' || t === 'fries-packet') {
    return COMMON_KNIFE_DUPLEX_MM;
  }
  return (Number(params.d) || 0.5) >= 1.5 ? COMMON_KNIFE_CORRUGATED_MM : COMMON_KNIFE_DUPLEX_MM;
}

export function resolvePrintableSpacingAdjMM(config: ImpositionConfig): 0 | 3 {
  // 1.1.70: only two fixed states, 0 (default) or +3 mm. Legacy -3 (and the old 4/5 mm strict
  // buffer it modified) migrate to 0 - negative adjustment is now the free nudge instead.
  if (config.printableSpacingAdjMM === 3) return 3;
  if (config.printableSpacingAdjMM === 0 || config.printableSpacingAdjMM === -3) return 0;
  return config.printBleed3mm ? 3 : 0;
}

/**
 * COMMON KNIFE IS ONE SHARED KNIFE: 0.00, in every family, no exception (Mido, 2026-12-24, answering the 0-vs-3
 * question directly through main: "1"). This supersedes the 2026-12-23 reading of the same label as "3 mm": the 3 and
 * the 5 that used to be returned here are duplex and corrugated clearances, and they belong to the STRIPPING mode,
 * where getRecommendedGutterMM now carries them. The panel label reads this same function, so the number on screen is
 * the number the imposition uses.
 */
export const COMMON_KNIFE_DUPLEX_MM = 3;
export const COMMON_KNIFE_CORRUGATED_MM = 5;
export function commonKnifeGapMM(_params: DieLineParams): number {
  return 0;
}

export function resolveEffectiveGutterMM(
  params: DieLineParams,
  config: ImpositionConfig
): number {
  let base: number;
  if (config.gutterMode === 'common-knife') base = commonKnifeGapMM(params);
  else if (config.gutterMode === 'custom') base = Math.max(0, config.customGutter);
  else base = getRecommendedGutterMM(params);
  const isBurgerOrFries =
    params.boxType === 'burger-clamshell-lock' ||
    params.boxType === 'burger-clamshell-glued' ||
    params.boxType === 'fries-packet';
  const adj = resolvePrintableSpacingAdjMM(config);
  // 1.1.70: fixed spacing states 0 or +3 mm on top of the mode base. Burger/fries stay at their
  // fixed 3 mm (no 6 mm option, Mido 17:53) unless the user explicitly set a custom gutter.
  // 2026-12-24: it returns the fixed 3 itself, not `base` - base is now 0 for Common-Knife, and the
  // burger's 3 is his decision of 2 December, independent of which Gap mode is selected.
  if (isBurgerOrFries && config.gutterMode !== 'custom') return COMMON_KNIFE_DUPLEX_MM;
  return Math.max(0, base + adj);
}

/**
 * Canonical geometric arrangement fingerprint (normalized to origin, quantized to 0.5 mm,
 * invariant to 180° whole-sheet inversion) for deduplicating identical imposition layouts.
 */
function computeArrangementFingerprint(
  placements: PlacedBlankInstance[],
  blockW: number,
  blockH: number
): string {
  if (placements.length === 0) return 'empty';
  let minX = Infinity;
  let minY = Infinity;
  for (let i = 0; i < placements.length; i++) {
    if (placements[i].x < minX) minX = placements[i].x;
    if (placements[i].y < minY) minY = placements[i].y;
  }
  const q = (v: number) => Math.round(v * 2);
  const buildKey = (rot180: boolean): string => {
    const items = placements.map((p) => {
      const rx = rot180 ? blockW - (p.x - minX + p.width) : p.x - minX;
      const ry = rot180 ? blockH - (p.y - minY + p.height) : p.y - minY;
      const rot = rot180 ? (p.rotationDeg + 180) % 360 : p.rotationDeg;
      return `${q(rx)},${q(ry)},${q(p.width)},${q(p.height)},${rot},${p.flipY ? 1 : 0}`;
    });
    items.sort();
    return `${placements.length}|${q(blockW)}x${q(blockH)}|${items.join(';')}`;
  };
  const k0 = buildKey(false);
  const k180 = buildKey(true);
  return k0 < k180 ? k0 : k180;
}

const STRATEGY_LABELS: Record<NestingStrategyId, string> = {
  'grid-0': 'Grid 0° (Upright)',
  'grid-90': 'Grid 90° (Rotated)',
  'interlock-180-h': '180° Interlock (H-Nest)',
  'interlock-180-v': '180° Interlock (V-Nest)',
  'interlock-180-h-90': '90° + 180° Interlock (H)',
  'interlock-180-v-90': '90° + 180° Interlock (V)',
  'mixed-0-90': 'Mixed Combo (0° + 90°)',
};

export interface TBlankClass {
  /** Equal-depth, opposite-side protrusions on one axis (real T / ⊥: wide side meets narrow side) */
  symmetricT: boolean;
  /** No protrusion deeper than 3 mm on either axis: a pure strip, repeats plainly */
  strip: boolean;
  /** Box that must never be turned 180 / 270 (crash-lock, snap-lock) */
  no180: boolean;
  depthX: number;
  depthY: number;
}

function sideDepths(bins: { min: number; max: number; valid: boolean }[]): { depth: number; asym: number; known: boolean } {
  const v = bins.filter((b) => b.valid && Number.isFinite(b.min) && Number.isFinite(b.max) && b.max - b.min >= 1);
  if (v.length < 8) return { depth: 0, asym: 0, known: false };
  const gmin = Math.min(...v.map((b) => b.min));
  const gmax = Math.max(...v.map((b) => b.max));
  let depth = 0;
  let asym = 0;
  for (const b of v) {
    const l = b.min - gmin;
    const r = gmax - b.max;
    depth = Math.max(depth, l, r);
    asym = Math.max(asym, Math.abs(l - r));
  }
  return { depth, asym, known: true };
}

/** R3 / 1.1.33: honest T test from the blank outline (not from the box-type name). */
export function classifyTBlank(computed: ComputedDieLine, params: DieLineParams): TBlankClass {
  return classifyProfileForT(buildBlankProfile(computed), params);
}

function classifyProfileForT(profile: BlankProfile, params: DieLineParams): TBlankClass {
  const dx = sideDepths(profile.xBins);
  const dy = sideDepths(profile.yBins);
  const symX = dx.known && dx.depth >= 3 && dx.asym <= 2.5;
  const symY = dy.known && dy.depth >= 3 && dy.asym <= 2.5;
  const no180 =
    params.boxType === 'crash-lock' ||
    params.boxType === 'snap-lock' ||
    (params.boxType === 'basic' && (params.basicBottomClosure === 'crash-lock' || params.basicBottomClosure === 'snap-lock'));
  return {
    symmetricT: symX || symY,
    strip: dx.depth < 3 && dy.depth < 3,
    no180,
    depthX: Math.round(dx.depth * 10) / 10,
    depthY: Math.round(dy.depth * 10) / 10,
  };
}

function detectTShapeBlank(profile: BlankProfile, params: DieLineParams): boolean {
  const tBoxTypes = new Set([
    'tray-4-glued',
    'tray-4-with-lid',
    'tray-6-glued',
    'tray-6-locked',
    'tray-6-double-lid',
    'tray-hinged-slit',
    'tray-2pc-rollover',
    'burger-clamshell-lock',
    'burger-clamshell-glued',
    'corner-hook-clamshell',
  ]);
  if (tBoxTypes.has(params.boxType)) return true;

  // Geometric T-profile check: check if either X or Y scanline width narrows >= 14% between opposing halves
  const checkBins = (bins: { min: number; max: number; valid: boolean }[], span: number): boolean => {
    const n = bins.length;
    if (n < 12) return false;
    const q = Math.floor(n * 0.30);
    let sumStart = 0;
    let sumEnd = 0;
    for (let i = 0; i < q; i++) {
      sumStart += Math.max(0, bins[i].max - bins[i].min);
      sumEnd += Math.max(0, bins[n - 1 - i].max - bins[n - 1 - i].min);
    }
    const avgStart = sumStart / q;
    const avgEnd = sumEnd / q;
    const maxAvg = Math.max(avgStart, avgEnd);
    const minAvg = Math.min(avgStart, avgEnd);
    return maxAvg > span * 0.45 && (maxAvg - minAvg) / maxAvg >= 0.14;
  };

  return checkBins(profile.xBins, profile.w) || checkBins(profile.yBins, profile.h);
}

/**
 * Main-Body-First Origin Check:
 * Computes the outer-flap overhang (mm) facing the montage origin (left & bottom edges) of Placement #0.
 * A smaller value means Placement #0 starts anchored on the main body panel rather than protruding outer flaps.
 */
function computeOriginFlapOverhangMM(
  rotDeg: 0 | 90 | 180 | 270,
  flipY: boolean,
  profile: BlankProfile
): number {
  const { w, h, mainBodyCore } = profile;
  const leftFlap = Math.max(0, mainBodyCore.minX);
  const rightFlap = Math.max(0, w - mainBodyCore.maxX);
  const botFlap = Math.max(0, mainBodyCore.minY);
  const topFlap = Math.max(0, h - mainBodyCore.maxY);

  if (flipY) {
    switch (rotDeg) {
      case 0:
        return leftFlap + topFlap;
      case 90:
        return botFlap + leftFlap;
      case 180:
        return rightFlap + botFlap;
      case 270:
        return topFlap + rightFlap;
    }
  }
  switch (rotDeg) {
    case 0:
      return leftFlap + botFlap;
    case 90:
      return topFlap + leftFlap;
    case 180:
      return rightFlap + topFlap;
    case 270:
      return botFlap + rightFlap;
  }
}

function spanForAlternatingCount(
  count: number,
  pieceSize: number,
  step1: number,
  step2: number
): number {
  if (count <= 0) return 0;
  if (count === 1) return pieceSize;
  const n1 = Math.ceil((count - 1) / 2);
  const n2 = Math.floor((count - 1) / 2);
  return n1 * step1 + n2 * step2 + pieceSize;
}

/**
 * Rotate a montage block 90° CCW around its bottom-left origin so Portrait (H > W)
 * becomes strictly Landscape (W >= H) while preserving exact zero-overlap geometry.
 */
function rotateMontageBlock90CCW(
  placements: PlacedBlankInstance[],
  oldOriginX: number,
  oldOriginY: number,
  oldBlockH: number
): PlacedBlankInstance[] {
  return placements.map((inst) => {
    const bx = inst.x - oldOriginX;
    const by = inst.y - oldOriginY;
    const newBx = oldBlockH - (by + inst.height);
    const newBy = bx;
    const newRot = ((inst.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270;
    return {
      ...inst,
      col: inst.row,
      row: inst.col,
      x: round2(newBx),
      y: round2(newBy),
      width: inst.height,
      height: inst.width,
      rotationDeg: newRot,
    };
  });
}

function evaluateBestLayoutForSheet(
  sheetId: string,
  sheetName: string,
  pressClass: string,
  sheetW: number,
  sheetH: number,
  sheetRotated: boolean,
  profile: BlankProfile,
  params: DieLineParams,
  gutter: number,
  config: ImpositionConfig,
  costConfig: MaterialCostConfig,
  companionProfile?: BlankProfile | null,
  sheetTier?: SheetTier,
  fixedGrid?: { cols: number; rows: number }
): SheetLayoutOption | null {
  const regSides = config.regOffsetSides ?? { top: false, bottom: false, left: false, right: false };
  const effMarginLeft = config.marginLeft + (regSides.left ? 3 : 0);
  const effMarginRight = config.marginRight + (regSides.right ? 3 : 0);
  const effMarginTop = config.marginTop + (regSides.top ? 3 : 0);
  const effMarginGripper = config.marginGripper + (regSides.bottom ? 3 : 0);

  const effFormMaxW = Math.min(MAX_FORM_WIDTH_MM, Math.max(100, config.maxFormWidthMM ?? MAX_FORM_WIDTH_MM));
  const effFormMaxH = config.allowAbsHeight
    ? Math.min(ABS_FORM_HEIGHT_MM, Math.max(100, config.absFormHeightMM ?? ABS_FORM_HEIGHT_MM))
    : Math.min(PREF_FORM_HEIGHT_MM, Math.max(100, config.prefFormHeightMM ?? PREF_FORM_HEIGHT_MM));

  const availMaxW = Math.max(10, effFormMaxW - effMarginLeft - effMarginRight);
  const availMaxH = Math.max(10, effFormMaxH - effMarginTop - effMarginGripper);
  const availW = fixedGrid ? availMaxW : Math.min(sheetW, effFormMaxW) - effMarginLeft - effMarginRight;
  const availH = fixedGrid ? availMaxH : Math.min(sheetH, effFormMaxH) - effMarginTop - effMarginGripper;
  if (availW <= 10 || availH <= 10) return null;

  // Enforce strict 102 cm (1020 mm) max width x 70 cm preferred (72 cm abs max) form ceiling
  const fitsMaxSheetBounds = (bW: number, bH: number, count: number): boolean => {
    if (count <= 1) return true;
    return bW <= availMaxW + 0.1 && bH <= availMaxH + 0.1;
  };

  const { w, h, xBins, yBins, netAreaMM2 } = profile;
  const rawMode = config.impositionMode as string | undefined;
  const normalizedMode: ImpositionInterlockMode | undefined =
    rawMode === 'dust-flap-shift' || rawMode === 'mixed-combo' || rawMode === 'pattern' ? 'auto' : (rawMode as ImpositionInterlockMode | undefined);
  // Mixed (0/90) is only offered when the user picks the Mixed preset by hand; it then competes with every Auto layout.
  const allowMixedSplit = rawMode === 'mixed-combo';
  // Pattern: plain same-orientation repeats only (no flips, no nesting, no 0/90 split), smallest montage first.
  const patternOnly = rawMode === 'pattern';
  const interlockMode: ImpositionInterlockMode =
    normalizedMode ??
    (config.nestingAlignment === 'centered'
      ? 'regular'
      : config.nestingAlignment === 'side-contact'
        ? 'standard'
        : 'auto');

  const tClass = classifyProfileForT(profile, params);
  const printableAdjMM = resolvePrintableSpacingAdjMM(config);
  const effGutter = Math.max(0, gutter);
  const strictBuffer3mm = effGutter >= 2.95;

  // Dual-lid tuck cartons (Top Lid AND Bottom Lid: Reverse/Straight Tuck-End or Basic Top+Bot Tuck)
  // MUST repeat in the same orientation (0°/90° nested) rather than stair-stepped side-shifted 180° pairs.
  const isDualLidTuck =
    params.boxType === 'tuck-end' ||
    (params.boxType === 'basic' &&
      params.basicTopClosure === 'tuck' &&
      params.basicBottomClosure === 'tuck');

  // Glue Flap buffer exclusion: Glue Flaps never receive the 3 mm printable-side buffer,
  // while printable sides enforce effGutter (including -3 / 0 / +3 mm printable spacing adjustment).
  const hasSideGlueFlap =
    params.boxType === 'crash-lock' ||
    params.boxType === 'tuck-end' ||
    params.boxType === 'snap-lock' ||
    params.boxType === 'simple-carton' ||
    params.boxType === 'basic' ||
    params.boxType === 'display-box' ||
    params.boxType === 'seal-end' ||
    params.boxType === 'paper-bag';
  const hasCrashLockBottom =
    params.boxType === 'crash-lock' ||
    (params.boxType === 'basic' && params.basicBottomClosure === 'crash-lock');

  // 1.1.61: Up/Down and Left/Right (-3 / 0 / +3 mm) are user spacing offsets applied to EVERY candidate layout
  // (see applyUserSpacingOffsets). No silent clamps, no per-type lock. A setting that brings knives closer than the
  // safe clearance is applied and flagged (knifeLevel), never blocked.
  const rawFlapOffY =
    typeof config.flapOffsetMM === 'number'
      ? config.flapOffsetMM
      : config.flapGap3mm
        ? 3
        : 0;
  const rawFlapOffX = typeof config.flapOffsetXMM === 'number' ? config.flapOffsetXMM : 0;
  // 1.1.70 (Mido 17:48/17:52): the negative nudge is completely free - any value, never clamped,
  // blocked or auto-fixed by the program. Positive offsets are fixed states only: 0 or +3 mm.
  const snapUserOff = (v: number): number => {
    if (!Number.isFinite(v)) return 0;
    const r = Math.round(v * 10) / 10;
    return r <= 0 ? r : r < 1.5 ? 0 : 3;
  };
  const userOffYMM = snapUserOff(rawFlapOffY);
  const userOffXMM = snapUserOff(rawFlapOffX);
  // The per-strategy search runs at zero offset; offsets are applied uniformly afterwards.
  const flapOffsetMM = 0;
  const flapOffsetXMM = 0;
  // Print-side spacing shift inside interlocked pairs (printable-side contact away from Glue Flaps)
  const printSideBleedX = printableAdjMM > 0 && !strictBuffer3mm ? printableAdjMM : 0;

  // Never allow cutting path overlap even when -3 mm adjustment is selected
  const allowedFlapOverlapMM = 0;
  const allowedFlapOverlapXMM = 0;
  const guardEffectiveGutter = Math.max(0, effGutter);

  // 1.1.70 (Mido 17:45/17:59): a tight step must land at exact knife contact (0), never in the
  // forbidden 0-3 mm band. Snap the bisection result UP to the finest representable step (0.01 mm)
  // instead of the old 0.25 mm grid with +0.15/+0.25 mm margins, which produced 0-0.5 mm gaps.
  const snapContact = (hi: number): number => Math.ceil((hi - 1e-9) * 100) / 100; // callers pass hi + 0.05: the guard's touch tolerance lets the bisection stop up to ~0.08 mm under true contact, so we bias up; residual error stays within 0.06 mm of exact contact (never a visible gap, never a real overlap)

  // 1.1.70/1.1.71 (Mido 17:45/17:59): between any two pieces the distance must be exactly 0
  // (contact) or >= 3 mm, never in between. Shared hoisted knife-gap measure, used by the
  // candidate gate (all cut segments), the user-offset warning, and the live indicator.
  // printableOnly=true ignores glue-flap segments (glue flaps are always at 0 contact by design).
  // Returns 'band' if a pair sits in the forbidden 0.15-2.9 mm zone, else 'contact0' when any
  // pair touches, else 'clear'. True diagonals (bbox separated in both axes) are exempt.
  function knifeSegDist(
    ax1: number, ay1: number, ax2: number, ay2: number,
    bx1: number, by1: number, bx2: number, by2: number
  ): number {
    const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
      (qx - px) * (ry - py) - (qy - py) * (rx - px);
    const d1 = o(ax1, ay1, ax2, ay2, bx1, by1);
    const d2 = o(ax1, ay1, ax2, ay2, bx2, by2);
    const d3 = o(bx1, by1, bx2, by2, ax1, ay1);
    const d4 = o(bx1, by1, bx2, by2, ax2, ay2);
    if (((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9))) return 0;
    const ptSeg = (px: number, py: number, x1: number, y1: number, x2: number, y2: number): number => {
      const vx = x2 - x1;
      const vy = y2 - y1;
      const L = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / L));
      return Math.hypot(px - x1 - vx * t, py - y1 - vy * t);
    };
    return Math.min(
      ptSeg(ax1, ay1, bx1, by1, bx2, by2),
      ptSeg(ax2, ay2, bx1, by1, bx2, by2),
      ptSeg(bx1, by1, ax1, ay1, ax2, ay2),
      ptSeg(bx2, by2, ax1, ay1, ax2, ay2)
    );
  }

  function knifeGapState(
    candPlacements: PlacedBlankInstance[],
    candProfileB: BlankProfile | null,
    printableOnly: boolean
  ): 'band' | 'contact0' | 'clear' {
    const BAND_LO = 0.15;
    const BAND_HI = 2.9;
    const segsCache = new Map<number, { x1: number; y1: number; x2: number; y2: number }[]>();
    const segsOf = (idx: number) => {
      let sv = segsCache.get(idx);
      if (sv) return sv;
      const inst = candPlacements[idx];
      const prof = inst.useCenterLidVariant && candProfileB ? candProfileB : profile;
      sv = [];
      for (const sg of prof.cutLineSegments) {
        if (printableOnly && sg.isGlueFlap) continue;
        const p1 = mapLocalPointToSheet(sg.x1, sg.y1, prof.w, prof.h, inst);
        const p2 = mapLocalPointToSheet(sg.x2, sg.y2, prof.w, prof.h, inst);
        sv.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      }
      segsCache.set(idx, sv);
      return sv;
    };
    let sawContact = false;
    for (let i = 0; i < candPlacements.length; i++) {
      for (let j = i + 1; j < candPlacements.length; j++) {
        const a = candPlacements[i];
        const b = candPlacements[j];
        const gapX = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
        const gapY = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
        if (gapX > 0.02 && gapY > 0.02) continue; // true diagonal: incidental proximity, exempt
        if (gapX > BAND_HI + 0.5 || gapY > BAND_HI + 0.5) continue;
        let md = Infinity;
        for (const sa of segsOf(i)) {
          for (const sb of segsOf(j)) {
            const d = knifeSegDist(sa.x1, sa.y1, sa.x2, sa.y2, sb.x1, sb.y1, sb.x2, sb.y2);
            if (d < md) md = d;
            if (md <= BAND_LO) break;
          }
          if (md <= BAND_LO) break;
        }
        if (md > BAND_LO && md < BAND_HI) return 'band';
        if (md <= BAND_LO) sawContact = true;
      }
    }
    return sawContact ? 'contact0' : 'clear';
  }

  interface Candidate {
    strategy: NestingStrategyId;
    modeTag?: 'regular' | 'center' | 'standard' | 't-interlock' | 'mixed-combo';
    useCenterCompanion?: boolean;
    useFlipY?: boolean;
    cols: number;
    rows: number;
    totalUp: number;
    interlock180: boolean;
    rotated90: boolean;
    interlockAxis: 'none' | 'h' | 'v';
    startFlipped: boolean;
    staggerMM: number;
    pieceW: number;
    pieceH: number;
    stepX1: number;
    stepX2: number;
    stepY1: number;
    stepY2: number;
    blockW: number;
    blockH: number;
    interlockSavedMM: number;
    originFlapOverhangMM: number;
    isTightFit: boolean;
    knifeLevel?: 'contact' | 'overlap';
    placements: PlacedBlankInstance[];
  }

  const buildPlacementsForCandidate = (
    cols: number,
    rows: number,
    rotated90: boolean,
    interlockAxis: 'none' | 'h' | 'v',
    startFlipped: boolean,
    staggerMM: number,
    pieceW: number,
    pieceH: number,
    stepX1: number,
    stepX2: number,
    stepY1: number,
    stepY2: number,
    originX: number,
    originY: number,
    useCenterCompanion = false,
    useFlipY = false
  ): PlacedBlankInstance[] => {
    const out: PlacedBlankInstance[] = [];
    let idx = 0;
    const minStag = Math.min(0, staggerMM);
    for (let r = 0; r < rows; r++) {
      // Exact index multiplication prevents cumulative floating-point rounding drift across rows/cols!
      const nY1 = Math.ceil(r / 2);
      const nY2 = Math.floor(r / 2);
      const curY = originY + nY1 * stepY1 + nY2 * stepY2;
      for (let c = 0; c < cols; c++) {
        const nX1 = Math.ceil(c / 2);
        const nX2 = Math.floor(c / 2);
        const curX = originX + nX1 * stepX1 + nX2 * stepX2;
        let isOpposing = false;
        if (interlockAxis === 'h') isOpposing = startFlipped ? c % 2 === 0 : c % 2 === 1;
        else if (interlockAxis === 'v') isOpposing = startFlipped ? r % 2 === 0 : r % 2 === 1;
        else if (interlockAxis === 'none' && startFlipped) isOpposing = true;

        const isFlipYInst = useFlipY && isOpposing;
        const rotationDeg: 0 | 90 | 180 | 270 = isFlipYInst
          ? rotated90
            ? 90
            : 0
          : rotated90
            ? isOpposing
              ? 270
              : 90
            : isOpposing
              ? 180
              : 0;

        // Apply cross-axis shift cleanly to the opposing pieces, re-anchored to originX/originY
        const offY = interlockAxis === 'h' ? (isOpposing ? staggerMM - minStag : -minStag) : 0;
        const offX = interlockAxis === 'v' ? (isOpposing ? staggerMM - minStag : -minStag) : 0;

        out.push({
          index: idx++,
          col: c,
          row: r,
          x: round2(curX + offX),
          y: round2(curY + offY),
          rotationDeg,
          flipY: isFlipYInst ? true : undefined,
          width: round2(pieceW),
          height: round2(pieceH),
          useCenterLidVariant: useCenterCompanion && isOpposing ? true : undefined,
        });
      }
    }
    return out;
  };

  const candidates: Candidate[] = [];

  const pushCandidate = (
    strategy: NestingStrategyId,
    rotated90: boolean,
    interlockAxis: 'none' | 'h' | 'v',
    startFlipped: boolean,
    staggerMM: number,
    pieceW: number,
    pieceH: number,
    stepX1: number,
    stepX2: number,
    stepY1: number,
    stepY2: number,
    modeTag?: 'regular' | 'center' | 'standard' | 't-interlock' | 'mixed-combo',
    useCenterCompanion = false,
    useFlipY = false,
    overrideGuardGutter?: number
  ) => {
    const absStag = Math.abs(staggerMM);
    let fitXCount: number;
    let fitXUsedSpan: number;
    let fitYCount: number;
    let fitYUsedSpan: number;

    if (fixedGrid) {
      fitXCount = Math.max(1, Math.round(fixedGrid.cols));
      fitYCount = Math.max(1, Math.round(fixedGrid.rows));
      fitXUsedSpan = spanForAlternatingCount(fitXCount, pieceW, stepX1, stepX2);
      fitYUsedSpan = spanForAlternatingCount(fitYCount, pieceH, stepY1, stepY2);
    } else {
      const effAvailW = interlockAxis === 'v' ? availW - absStag : availW;
      const effAvailH = interlockAxis === 'h' ? availH - absStag : availH;
      if (effAvailW + 1e-6 < pieceW || effAvailH + 1e-6 < pieceH) return;

      const fitX = countAlternatingFit(effAvailW, pieceW, stepX1, stepX2);
      const fitY = countAlternatingFit(effAvailH, pieceH, stepY1, stepY2);
      if (fitX.count <= 0 || fitY.count <= 0) return;
      fitXCount = fitX.count;
      fitXUsedSpan = fitX.usedSpan;
      fitYCount = fitY.count;
      fitYUsedSpan = fitY.usedSpan;
    }

    const blockW = fitXUsedSpan + (interlockAxis === 'v' && fitYCount >= 2 ? absStag : 0);
    const blockH = fitYUsedSpan + (interlockAxis === 'h' && fitXCount >= 2 ? absStag : 0);
    if (fixedGrid) {
      if (!fitsMaxSheetBounds(blockW, blockH, fitXCount * fitYCount)) return;
    } else if (blockW > availW + 0.1 || blockH > availH + 0.1) {
      return;
    }

    const allowZeroSavingsNamed = modeTag !== undefined;
    if (interlockAxis === 'h') {
      if (fitXCount < 2) return;
      const gridW = fitXCount * pieceW + (fitXCount - 1) * gutter;
      if (!allowZeroSavingsNamed && gridW - fitXUsedSpan < 2.0) return;
    }
    if (interlockAxis === 'v') {
      if (fitYCount < 2) return;
      const gridH = fitYCount * pieceH + (fitYCount - 1) * gutter;
      if (!allowZeroSavingsNamed && gridH - fitYUsedSpan < 2.0) return;
    }

    const originX = fixedGrid ? 0 : effMarginLeft + (availW - blockW) * 0.5;
    const originY = fixedGrid ? 0 : effMarginGripper + (availH - blockH) * 0.5;
    const placements = buildPlacementsForCandidate(
      fitXCount,
      fitYCount,
      rotated90,
      interlockAxis,
      startFlipped,
      staggerMM,
      pieceW,
      pieceH,
      stepX1,
      stepX2,
      stepY1,
      stepY2,
      originX,
      originY,
      useCenterCompanion,
      useFlipY
    );

    // MANDATORY EXACT 2D COLLISION GUARD:
    // Enforces printable-side buffer (effGutter) between printable sides while excluding Glue Flaps (touch-safe, zero intersections)!
    const effGuardGutter =
      overrideGuardGutter !== undefined ? overrideGuardGutter : guardEffectiveGutter;
    const protectBaseHeel =
      hasCrashLockBottom ||
      params.boxType === 'snap-lock' ||
      (params.boxType === 'basic' && params.basicBottomClosure === 'snap-lock');
    if (
      (interlockAxis !== 'none' || hasSideGlueFlap || profile.hasLeftGlueFlapZone) &&
      !verifyPlacementsZeroOverlap(
        placements,
        profile,
        effGuardGutter,
        useCenterCompanion ? companionProfile : null,
        overrideGuardGutter === 0 ? 0 : allowedFlapOverlapMM,
        overrideGuardGutter === 0 ? 0 : allowedFlapOverlapXMM,
        protectBaseHeel
      )
    ) {
      return;
    }

    const saved =
      interlockAxis === 'h'
        ? Math.max(0, fitXCount * pieceW + (fitXCount - 1) * gutter - fitXUsedSpan)
        : interlockAxis === 'v'
          ? Math.max(0, fitYCount * pieceH + (fitYCount - 1) * gutter - fitYUsedSpan)
          : 0;

    const firstInst = placements[0];
    const originFlapOverhangMM = firstInst
      ? round2(computeOriginFlapOverhangMM(firstInst.rotationDeg, !!firstInst.flipY, profile))
      : 0;
    const isTightFit = (overrideGuardGutter !== undefined ? overrideGuardGutter : gutter) <= 0.05;

    candidates.push({
      strategy,
      modeTag,
      useCenterCompanion,
      useFlipY,
      cols: fitXCount,
      rows: fitYCount,
      totalUp: fitXCount * fitYCount,
      interlock180: interlockAxis !== 'none',
      rotated90,
      interlockAxis,
      startFlipped,
      staggerMM: round2(staggerMM),
      pieceW,
      pieceH,
      stepX1,
      stepX2,
      stepY1,
      stepY2,
      blockW,
      blockH,
      interlockSavedMM: round2(saved),
      originFlapOverhangMM,
      isTightFit,
      placements,
    });
  };

  // Glue Flap is excluded from the 3 mm printable-side buffer: neighboring cartons may touch the Glue Flap cleanly (0 mm buffer on glue axis)!
  const glueAxisGutter = hasSideGlueFlap || profile.hasLeftGlueFlapZone ? 0 : effGutter;
  const gridStepX = Math.max(w + glueAxisGutter, w + glueAxisGutter + flapOffsetXMM);
  const gridStepY = Math.max(h + effGutter, h + effGutter + (hasCrashLockBottom && !strictBuffer3mm ? 0 : flapOffsetMM));

  // 1. Grid 0° & 180° (Main-Body-First origin check picks whichever starts on the main body panels)
  pushCandidate('grid-0', false, 'none', false, 0, w, h, gridStepX, gridStepX, gridStepY, gridStepY);
  pushCandidate('grid-0', false, 'none', true, 0, w, h, gridStepX, gridStepX, gridStepY, gridStepY);

  // 2. Grid 90° & 270°
  if (config.allowRotation90) {
    pushCandidate('grid-90', true, 'none', false, 0, h, w, gridStepY, gridStepY, gridStepX, gridStepX);
    pushCandidate('grid-90', true, 'none', true, 0, h, w, gridStepY, gridStepY, gridStepX, gridStepX);
  }

  // 2B. SAME-DIRECTION INTERLOCKING (0°/0° & 90°/90°, ZERO stair-step side shift!)
  // Essential for Dual-Lid Reverse Tuck-End cartons where Row 2's top lid nests directly into Row 1's
  // open bottom pocket with ALL boxes facing the SAME direction, zero white corner gaps, and strict buffer compliance!
  const pushSameDirInterlockCandidate = (rot90Same: boolean) => {
    const pW = rot90Same ? h : w;
    const pH = rot90Same ? w : h;
    const rotDeg: 0 | 90 = rot90Same ? 90 : 0;
    const protectBaseHeel =
      hasCrashLockBottom ||
      params.boxType === 'snap-lock' ||
      (params.boxType === 'basic' && params.basicBottomClosure === 'snap-lock');

    const testSameY = (candY: number): boolean => {
      const pairY: PlacedBlankInstance[] = [
        { index: 0, col: 0, row: 0, x: 0, y: 0, rotationDeg: rotDeg, width: round2(pW), height: round2(pH) },
        { index: 1, col: 0, row: 1, x: 0, y: round2(candY), rotationDeg: rotDeg, width: round2(pW), height: round2(pH) },
      ];
      return verifyPlacementsZeroOverlap(
        pairY,
        profile,
        guardEffectiveGutter,
        null,
        allowedFlapOverlapMM,
        allowedFlapOverlapXMM,
        protectBaseHeel,
        true
      );
    };

    const effGutterY = rot90Same ? glueAxisGutter : effGutter;
    const effGutterX = rot90Same ? effGutter : glueAxisGutter;
    const baseStepY = round2(pH + effGutterY + (rot90Same ? flapOffsetXMM : flapOffsetMM));
    const baseStepX = round2(pW + effGutterX + (rot90Same ? flapOffsetMM : flapOffsetXMM));
    const sameDirKey = activeSameDirCache ? `${rot90Same ? 1 : 0}|${Math.round(baseStepX * 100)}|${Math.round(baseStepY * 100)}` : '';
    let tightStepY = baseStepY;
    let tightStepX = baseStepX;
    if (activeSameDirCache && sameDirKey && activeSameDirCache.has(sameDirKey)) {
      const hit = activeSameDirCache.get(sameDirKey);
      if (!hit) return;
      tightStepX = hit.tightStepX;
      tightStepY = hit.tightStepY;
    } else {
      const floorY = Math.max(pH * 0.42, pH * 0.5);
      if (!testSameY(floorY) && testSameY(baseStepY)) {
        let lo = floorY;
        let hi = baseStepY;
        for (let it = 0; it < 16; it++) {
          const mid = (lo + hi) * 0.5;
          if (testSameY(mid)) hi = mid;
          else lo = mid;
        }
        const candTightY = Math.min(baseStepY, snapContact(hi + 0.05));
        if (testSameY(candTightY)) {
          tightStepY = round2(candTightY + (strictBuffer3mm ? 0 : Math.max(0, rot90Same ? flapOffsetXMM : flapOffsetMM)));
        }
      }

      const testSameX = (candX: number): boolean => {
        const block2x2: PlacedBlankInstance[] = [
          { index: 0, col: 0, row: 0, x: 0, y: 0, rotationDeg: rotDeg, width: round2(pW), height: round2(pH) },
          { index: 1, col: 1, row: 0, x: round2(candX), y: 0, rotationDeg: rotDeg, width: round2(pW), height: round2(pH) },
          { index: 2, col: 0, row: 1, x: 0, y: round2(tightStepY), rotationDeg: rotDeg, width: round2(pW), height: round2(pH) },
          { index: 3, col: 1, row: 1, x: round2(candX), y: round2(tightStepY), rotationDeg: rotDeg, width: round2(pW), height: round2(pH) },
        ];
        return verifyPlacementsZeroOverlap(
          block2x2,
          profile,
          guardEffectiveGutter,
          null,
          allowedFlapOverlapMM,
          allowedFlapOverlapXMM,
          protectBaseHeel,
          true
        );
      };

      const floorX = Math.max(pW * 0.42, pW - Math.max(25, (params.GL || 10) + 12));
      if (!testSameX(floorX) && testSameX(baseStepX)) {
        let lo = floorX;
        let hi = baseStepX;
        for (let it = 0; it < 16; it++) {
          const mid = (lo + hi) * 0.5;
          if (testSameX(mid)) hi = mid;
          else lo = mid;
        }
        const candTightX = Math.min(baseStepX, snapContact(hi + 0.05));
        if (testSameX(candTightX)) {
          tightStepX = round2(candTightX + (strictBuffer3mm ? 0 : Math.max(0, rot90Same ? flapOffsetMM : flapOffsetXMM)));
        }
      }

      // Only emit when same-direction nesting genuinely saves space over the un-nested grid
      if (tightStepY >= baseStepY - 1.0 && tightStepX >= baseStepX - 1.0) {
        if (activeSameDirCache && sameDirKey) activeSameDirCache.set(sameDirKey, null);
        return;
      }
      if (activeSameDirCache && sameDirKey) {
        activeSameDirCache.set(sameDirKey, { tightStepX, tightStepY });
      }
    }

    let fitCols: number;
    let fitRows: number;
    if (fixedGrid) {
      fitCols = Math.max(1, Math.round(fixedGrid.cols));
      fitRows = Math.max(1, Math.round(fixedGrid.rows));
    } else {
      if (availW + 1e-6 < pW || availH + 1e-6 < pH) return;
      fitCols = 1 + Math.floor((availW - pW + 1e-6) / Math.max(1, tightStepX));
      fitRows = 1 + Math.floor((availH - pH + 1e-6) / Math.max(1, tightStepY));
      if (fitCols <= 0 || fitRows <= 0) return;
    }

    const blockW = round2((fitCols - 1) * tightStepX + pW);
    const blockH = round2((fitRows - 1) * tightStepY + pH);
    if (fixedGrid) {
      if (!fitsMaxSheetBounds(blockW, blockH, fitCols * fitRows)) return;
    } else if (blockW > availW + 0.1 || blockH > availH + 0.1) {
      return;
    }

    const originX = fixedGrid ? 0 : effMarginLeft + (availW - blockW) * 0.5;
    const originY = fixedGrid ? 0 : effMarginGripper + (availH - blockH) * 0.5;
    const placements: PlacedBlankInstance[] = [];
    let idx = 0;
    for (let r = 0; r < fitRows; r++) {
      for (let c = 0; c < fitCols; c++) {
        placements.push({
          index: idx++,
          col: c,
          row: r,
          x: round2(originX + c * tightStepX),
          y: round2(originY + r * tightStepY),
          rotationDeg: rotDeg,
          width: round2(pW),
          height: round2(pH),
        });
      }
    }

    const savedW = Math.max(0, fitCols * pW + (fitCols - 1) * effGutter - blockW);
    const savedH = Math.max(0, fitRows * pH + (fitRows - 1) * effGutter - blockH);
    const originFlapOverhangMM = round2(computeOriginFlapOverhangMM(rotDeg, false, profile));
    candidates.push({
      strategy: rot90Same ? 'grid-90' : 'grid-0',
      modeTag: isDualLidTuck ? 'regular' : undefined,
      useCenterCompanion: false,
      useFlipY: false,
      cols: fitCols,
      rows: fitRows,
      totalUp: fitCols * fitRows,
      interlock180: false,
      rotated90: rot90Same,
      interlockAxis: 'none',
      startFlipped: false,
      staggerMM: 0,
      pieceW: pW,
      pieceH: pH,
      stepX1: tightStepX,
      stepX2: tightStepX,
      stepY1: tightStepY,
      stepY2: tightStepY,
      blockW,
      blockH,
      interlockSavedMM: round2(savedW + savedH),
      originFlapOverhangMM,
      isTightFit: guardEffectiveGutter <= 0.05 || strictBuffer3mm,
      placements,
    });
  };

  pushSameDirInterlockCandidate(false);
  if (config.allowRotation90) {
    pushSameDirInterlockCandidate(true);
  }

  const computeAnalyticalContactShifts = (
    bins: Array<{ min: number; max: number }>,
    binSpan: number,
    contactGap: number
  ): number[] => {
    const nB = bins.length;
    if (nB < 4 || binSpan <= 1e-3) return [];
    let maxBandW = 0;
    for (let i = 0; i < nB; i++) {
      if (bins[i].max > bins[i].min) {
        const bw = bins[i].max - bins[i].min;
        if (bw > maxBandW) maxBandW = bw;
      }
    }
    if (maxBandW <= 1e-3) return [];
    const thresh = maxBandW * 0.84;
    let firstWide = -1;
    let lastWide = -1;
    for (let i = 0; i < nB; i++) {
      if (bins[i].max > bins[i].min && bins[i].max - bins[i].min >= thresh) {
        if (firstWide < 0) firstWide = i;
        lastWide = i;
      }
    }
    if (firstWide < 0) return [];
    const binStep = binSpan / nB;
    const wideMin = firstWide * binStep;
    const wideMax = (lastWide + 1) * binStep;
    const shiftAbove = round2(2 * wideMax - binSpan + contactGap);
    const shiftBelow = round2(2 * wideMin - binSpan - contactGap);
    const maxAllowed = binSpan * 0.55;
    const out: number[] = [];
    for (const s of [shiftAbove, shiftBelow]) {
      if (Math.abs(s) >= 2.0 && Math.abs(s) <= maxAllowed) {
        out.push(s);
      }
    }
    return out;
  };

  const dedupeShifts = (rawShifts: number[]): number[] => {
    const out: number[] = [];
    for (const s of rawShifts) {
      if (!Number.isFinite(s)) continue;
      const r = round2(s);
      if (!out.some((ex) => Math.abs(ex - r) < 1.5)) out.push(r);
    }
    return out;
  };

  // 3. Reference 180° / FlipY Interlock Modes (Regular, Center Lid Flipped, Standard Shifted + Multi-Row Heel Nesting)
  if (config.allowInterlock180) {
    const topFeat = analyzeBlankTopFeatures(profile);
    const isStandard4Panel =
      params.boxType === 'crash-lock' ||
      params.boxType === 'tuck-end' ||
      params.boxType === 'snap-lock' ||
      params.boxType === 'basic';

    // Helper: General 2D Composite-Pair Dual-Axis Interlocking Solver
    // Forms a tight 2-Up composite pair (Unit A 0° + Unit B 180° at (dxPair, dyPair)),
    // binary-search tightens dyPair against exact 2D collision verification (eliminating coarse-bin smearing),
    // computes the composite pair's EXACT 2D X/Y silhouette bins, and tiles the pair
    // along BOTH X (allowing Col 2's glue flap / recess to tuck cleanly into Col 1's pair recess!)
    // and Y (allowing Row 2's bottom to interlock flush against Row 1's inverted top!).
    // Reproduces true zero-gap industrial nesting (e.g., 12-Up in 909 × 630 mm vs 10-Up in 919 × 652 mm).
    const pushCompositePairCandidate = (
      dxPairRaw: number,
      dyPairRaw: number,
      modeTagArg: 'regular' | 'center' | 'standard' | 't-interlock' | 'mixed-combo',
      rotated90Pair: boolean
    ) => {
      const protectBaseHeel =
        hasCrashLockBottom ||
        params.boxType === 'snap-lock' ||
        (params.boxType === 'basic' && params.basicBottomClosure === 'snap-lock');

      // Apply +3 mm print-side double-knife bleed on lid-to-side contact (away from glue flap) when enabled
      const dxPair =
        printSideBleedX > 0 && Math.abs(dxPairRaw) >= 2.0
          ? round2(dxPairRaw + (dxPairRaw >= 0 ? printSideBleedX : -printSideBleedX))
          : round2(dxPairRaw);

      const compCacheKey = activeCompositePairCache
        ? `${Math.round(dxPair * 100)}|${Math.round(dyPairRaw * 100)}|${rotated90Pair ? 1 : 0}`
        : '';

      let dyPair = 0;
      let ax0 = 0;
      let ay0 = 0;
      let bx0 = 0;
      let by0 = 0;
      let basePairW = 0;
      let basePairH = 0;
      let pairW = 0;
      let pairH = 0;
      let stepColX = 0;
      let stepRowY = 0;

      const makePairInstances = (ox: number, oy: number, colIdx: number, rowBase: number): [PlacedBlankInstance, PlacedBlankInstance] => {
        if (!rotated90Pair) {
          return [
            { index: 0, col: colIdx, row: rowBase, x: round2(ox + ax0), y: round2(oy + ay0), rotationDeg: 0, width: round2(w), height: round2(h) },
            { index: 1, col: colIdx, row: rowBase + 1, x: round2(ox + bx0), y: round2(oy + by0), rotationDeg: 180, width: round2(w), height: round2(h) },
          ];
        }
        return [
          {
            index: 0,
            col: rowBase,
            row: colIdx,
            x: round2(ox + (basePairH - (ay0 + h))),
            y: round2(oy + ax0),
            rotationDeg: 90,
            width: round2(h),
            height: round2(w),
          },
          {
            index: 1,
            col: rowBase + 1,
            row: colIdx,
            x: round2(ox + (basePairH - (by0 + h))),
            y: round2(oy + bx0),
            rotationDeg: 270,
            width: round2(h),
            height: round2(w),
          },
        ];
      };

      const compHit = activeCompositePairCache && compCacheKey ? activeCompositePairCache.get(compCacheKey) : undefined;
      if (compHit) {
        if (!compHit.valid) return;
        dyPair = compHit.dyPair;
        ax0 = compHit.ax0;
        ay0 = compHit.ay0;
        bx0 = compHit.bx0;
        by0 = compHit.by0;
        basePairW = compHit.basePairW;
        basePairH = compHit.basePairH;
        pairW = compHit.pairW;
        pairH = compHit.pairH;
        stepColX = compHit.stepColX;
        stepRowY = compHit.stepRowY;
      } else {
        const testPairAt = (testDy: number, testGutter: number): boolean => {
          const ax = dxPair < 0 ? -dxPair : 0;
          const ay = testDy < 0 ? -testDy : 0;
          const bx = dxPair < 0 ? 0 : dxPair;
          const by = testDy < 0 ? 0 : testDy;
          const pairInsts: PlacedBlankInstance[] = [
            { index: 0, col: 0, row: 0, x: round2(ax), y: round2(ay), rotationDeg: 0, width: round2(w), height: round2(h) },
            { index: 1, col: 0, row: 1, x: round2(bx), y: round2(by), rotationDeg: 180, width: round2(w), height: round2(h) },
          ];
          return verifyPlacementsZeroOverlap(
            pairInsts,
            profile,
            testGutter,
            null,
            allowedFlapOverlapMM,
            allowedFlapOverlapXMM,
            protectBaseHeel,
            true
          );
        };

        const dyUpperStart = round2(Math.max(0, dyPairRaw));
        let dyTight = dyUpperStart;
        if (dyUpperStart > 0.5 && testPairAt(dyUpperStart, guardEffectiveGutter)) {
          if (testPairAt(0, guardEffectiveGutter)) {
            dyTight = 0;
          } else {
            let lo = 0;
            let hi = dyUpperStart;
            for (let iter = 0; iter < 16; iter++) {
              const mid = (lo + hi) * 0.5;
              if (testPairAt(mid, guardEffectiveGutter)) {
                hi = mid;
              } else {
                lo = mid;
              }
            }
            dyTight = Math.min(dyUpperStart, snapContact(hi + 0.05));
            if (!testPairAt(dyTight, guardEffectiveGutter)) {
              dyTight = dyUpperStart;
            }
          }
        }
        dyPair = round2(Math.max(0, dyTight + (flapOffsetMM > 0 ? flapOffsetMM : 0)));

        ax0 = dxPair < 0 ? -dxPair : 0;
        ay0 = dyPair < 0 ? -dyPair : 0;
        bx0 = dxPair < 0 ? 0 : dxPair;
        by0 = dyPair < 0 ? 0 : dyPair;
        basePairW = round2(Math.max(ax0 + w, bx0 + w));
        basePairH = round2(Math.max(ay0 + h, by0 + h));

        pairW = rotated90Pair ? basePairH : basePairW;
        pairH = rotated90Pair ? basePairW : basePairH;
        const pTest = makePairInstances(0, 0, 0, 0);
        if (
          !verifyPlacementsZeroOverlap(
            pTest,
            profile,
            guardEffectiveGutter,
            null,
            allowedFlapOverlapMM,
            allowedFlapOverlapXMM,
            protectBaseHeel,
            true
          )
        ) {
          if (activeCompositePairCache && compCacheKey) {
            activeCompositePairCache.set(compCacheKey, {
              valid: false, dyPair, ax0, ay0, bx0, by0, basePairW, basePairH, pairW, pairH, stepColX: 0, stepRowY: 0,
            });
          }
          return;
        }

        const PAIR_BINS = 144;
        const pairXBins = Array.from({ length: PAIR_BINS }, () => ({ min: Infinity, max: -Infinity, valid: false }));
        const pairYBins = Array.from({ length: PAIR_BINS }, () => ({ min: Infinity, max: -Infinity, valid: false }));
        const stride = Math.max(1, Math.floor(profile.cutSamplePts.length / 520));
        for (const inst of pTest) {
          for (let i = 0; i < profile.cutSamplePts.length; i += stride) {
            const sp = mapLocalPointToSheet(profile.cutSamplePts[i].x, profile.cutSamplePts[i].y, w, h, inst);
            const yi = Math.min(PAIR_BINS - 1, Math.max(0, Math.floor((sp.y / Math.max(1, pairH)) * PAIR_BINS)));
            const xi = Math.min(PAIR_BINS - 1, Math.max(0, Math.floor((sp.x / Math.max(1, pairW)) * PAIR_BINS)));
            const xb = pairXBins[yi];
            if (sp.x < xb.min) xb.min = sp.x;
            if (sp.x > xb.max) xb.max = sp.x;
            xb.valid = true;
            const yb = pairYBins[xi];
            if (sp.y < yb.min) yb.min = sp.y;
            if (sp.y > yb.max) yb.max = sp.y;
            yb.valid = true;
          }
        }

        let maxSpanX = 0;
        for (let i = 0; i < PAIR_BINS; i++) {
          if (pairXBins[i].valid) {
            const span = pairXBins[i].max - pairXBins[i].min;
            if (span > maxSpanX) maxSpanX = span;
          }
        }
        let maxSpanY = 0;
        for (let j = 0; j < PAIR_BINS; j++) {
          if (pairYBins[j].valid) {
            const span = pairYBins[j].max - pairYBins[j].min;
            if (span > maxSpanY) maxSpanY = span;
          }
        }

        const extraColGap = strictBuffer3mm
          ? Math.max(0, rotated90Pair ? flapOffsetMM : flapOffsetXMM)
          : rotated90Pair
            ? (hasCrashLockBottom ? 0 : Math.max(0, flapOffsetMM))
            : (hasSideGlueFlap ? 0 : Math.max(0, flapOffsetXMM));
        const extraRowGap = strictBuffer3mm
          ? Math.max(0, rotated90Pair ? flapOffsetXMM : flapOffsetMM)
          : rotated90Pair
            ? (hasSideGlueFlap ? 0 : Math.max(0, flapOffsetXMM))
            : (hasCrashLockBottom ? 0 : Math.max(0, flapOffsetMM));

        const minStepX = Math.max(Math.min(w, h) * 0.5, round2(maxSpanX + effGutter + extraColGap));
        const minStepY = Math.max(Math.min(w, h) * 0.5, round2(maxSpanY + effGutter + extraRowGap));

        const testPairStepX = (candX: number): boolean => {
          const p0 = makePairInstances(0, 0, 0, 0);
          const p1 = makePairInstances(candX, 0, 1, 0);
          p1[0].index = 2;
          p1[1].index = 3;
          return verifyPlacementsZeroOverlap(
            [p0[0], p0[1], p1[0], p1[1]],
            profile,
            guardEffectiveGutter,
            null,
            allowedFlapOverlapMM,
            allowedFlapOverlapXMM,
            protectBaseHeel,
            true
          );
        };

        stepColX = pairW + gutter + extraColGap;
        for (const candidateStepX of [minStepX, round2(minStepX + 3), round2(pairW + gutter + extraColGap)]) {
          if (testPairStepX(candidateStepX)) {
            stepColX = candidateStepX;
            break;
          }
        }
        if (stepColX > Math.min(w, h) * 0.5 + 1.0) {
          const xFloor = Math.max(Math.min(w, h) * 0.5, round2(stepColX - Math.min(25, Math.max(6, (params.GL || 10) + 4))));
          if (!testPairStepX(xFloor)) {
            let lo = xFloor;
            let hi = stepColX;
            for (let iter = 0; iter < 16; iter++) {
              const mid = (lo + hi) * 0.5;
              if (testPairStepX(mid)) hi = mid;
              else lo = mid;
            }
            const tightX = Math.min(stepColX, snapContact(hi + 0.05));
            if (tightX < stepColX && testPairStepX(tightX)) {
              stepColX = round2(tightX + extraColGap);
            }
          }
        }

        const testPairStepY = (candY: number): boolean => {
          const b00 = makePairInstances(0, 0, 0, 0);
          const b10 = makePairInstances(stepColX, 0, 1, 0);
          const b01 = makePairInstances(0, candY, 0, 2);
          const b11 = makePairInstances(stepColX, candY, 1, 2);
          const lattice = [b00[0], b00[1], b10[0], b10[1], b01[0], b01[1], b11[0], b11[1]];
          lattice.forEach((inst, idx) => { inst.index = idx; });
          return verifyPlacementsZeroOverlap(
            lattice,
            profile,
            guardEffectiveGutter,
            null,
            allowedFlapOverlapMM,
            allowedFlapOverlapXMM,
            protectBaseHeel,
            true
          );
        };

        stepRowY = pairH + gutter + extraRowGap;
        for (const candidateStepY of [minStepY, round2(minStepY + 3), round2(pairH + gutter + extraRowGap)]) {
          if (testPairStepY(candidateStepY)) {
            stepRowY = candidateStepY;
            break;
          }
        }
        if (stepRowY > Math.min(w, h) * 0.5 + 1.0) {
          const yFloor = Math.max(Math.min(w, h) * 0.5, round2(stepRowY - 16));
          if (!testPairStepY(yFloor)) {
            let lo = yFloor;
            let hi = stepRowY;
            for (let iter = 0; iter < 16; iter++) {
              const mid = (lo + hi) * 0.5;
              if (testPairStepY(mid)) hi = mid;
              else lo = mid;
            }
            const tightY = Math.min(stepRowY, snapContact(hi + 0.05));
            if (tightY < stepRowY && testPairStepY(tightY)) {
              stepRowY = round2(tightY + extraRowGap);
            }
          }
        }

        if (activeCompositePairCache && compCacheKey) {
          activeCompositePairCache.set(compCacheKey, {
            valid: true, dyPair, ax0, ay0, bx0, by0, basePairW, basePairH, pairW, pairH, stepColX, stepRowY,
          });
        }
      }

      // Determine pair grid counts (and optional extra trailing single row when sheet has room)
      const emitPairLayout = (pCols: number, pRows: number, addExtraSingleRow: boolean) => {
        if (pCols <= 0 || pRows <= 0) return;
        if (addExtraSingleRow && rotated90Pair) return;

        const blockW = round2((pCols - 1) * stepColX + pairW);
        const extraSingleY = addExtraSingleRow ? round2(pRows * stepRowY) : 0;
        const blockH = addExtraSingleRow
          ? round2(Math.max((pRows - 1) * stepRowY + pairH, extraSingleY + ay0 + h))
          : round2((pRows - 1) * stepRowY + pairH);

        if (fixedGrid) {
          const totalInsts = pCols * pRows * 2 + (addExtraSingleRow ? pCols : 0);
          if (!fitsMaxSheetBounds(blockW, blockH, totalInsts)) return;
        } else if (blockW > availW + 0.1 || blockH > availH + 0.1) {
          return;
        }

        const originX = fixedGrid ? 0 : effMarginLeft + (availW - blockW) * 0.5;
        const originY = fixedGrid ? 0 : effMarginGripper + (availH - blockH) * 0.5;

        const placements: PlacedBlankInstance[] = [];
        let idx = 0;
        for (let pr = 0; pr < pRows; pr++) {
          const py = originY + pr * stepRowY;
          for (let pc = 0; pc < pCols; pc++) {
            const px = originX + pc * stepColX;
            const [instA, instB] = makePairInstances(px, py, pc, pr * 2);
            instA.index = idx++;
            instB.index = idx++;
            placements.push(instA, instB);
          }
        }
        if (addExtraSingleRow) {
          for (let pc = 0; pc < pCols; pc++) {
            const px = originX + pc * stepColX;
            placements.push({
              index: idx++,
              col: pc,
              row: pRows * 2,
              x: round2(px + ax0),
              y: round2(originY + extraSingleY + ay0),
              rotationDeg: 0,
              width: round2(w),
              height: round2(h),
            });
          }
          const checkSlice = placements.filter((p) => p.col < 2 && p.row >= (pRows - 1) * 2);
          if (
            !verifyPlacementsZeroOverlap(
              checkSlice,
              profile,
              guardEffectiveGutter,
              null,
              allowedFlapOverlapMM,
              allowedFlapOverlapXMM,
              protectBaseHeel,
              true
            )
          ) {
            return;
          }
        }

        const totalUp = placements.length;
        const effCols = rotated90Pair ? pRows * 2 : pCols;
        const effRows = rotated90Pair ? pCols : (pRows * 2 + (addExtraSingleRow ? 1 : 0));
        const firstInst = placements[0];
        const originFlapOverhangMM = firstInst
          ? round2(computeOriginFlapOverhangMM(firstInst.rotationDeg, !!firstInst.flipY, profile))
          : 0;
        const gridBaselineH = effRows * (rotated90Pair ? w : h) + (effRows - 1) * gutter;
        const gridBaselineW = effCols * (rotated90Pair ? h : w) + (effCols - 1) * gutter;
        const savedMM = round2(Math.max(0, (gridBaselineW - blockW) + (gridBaselineH - blockH)));

        candidates.push({
          strategy: rotated90Pair ? 'interlock-180-h-90' : 'interlock-180-v',
          modeTag: modeTagArg,
          useCenterCompanion: false,
          useFlipY: false,
          cols: effCols,
          rows: effRows,
          totalUp,
          interlock180: true,
          rotated90: rotated90Pair,
          interlockAxis: rotated90Pair ? 'h' : 'v',
          startFlipped: false,
          staggerMM: round2(dxPair),
          pieceW: rotated90Pair ? h : w,
          pieceH: rotated90Pair ? w : h,
          stepX1: rotated90Pair ? dyPair : stepColX,
          stepX2: rotated90Pair ? round2(stepColX - dyPair) : stepColX,
          stepY1: rotated90Pair ? stepRowY : dyPair,
          stepY2: rotated90Pair ? stepRowY : round2(stepRowY - dyPair),
          blockW,
          blockH,
          interlockSavedMM: savedMM,
          originFlapOverhangMM,
          isTightFit: guardEffectiveGutter <= 0.05,
          placements,
        });
      };

      if (fixedGrid) {
        if (!rotated90Pair && fixedGrid.rows >= 2) {
          emitPairLayout(Math.max(1, fixedGrid.cols), Math.floor(fixedGrid.rows / 2), fixedGrid.rows % 2 === 1);
        } else if (rotated90Pair && fixedGrid.cols >= 2 && fixedGrid.cols % 2 === 0) {
          emitPairLayout(Math.max(1, fixedGrid.rows), Math.floor(fixedGrid.cols / 2), false);
        }
      } else {
        if (availW + 1e-6 >= pairW && availH + 1e-6 >= pairH) {
          const maxPCols = 1 + Math.floor((availW - pairW + 1e-6) / Math.max(1, stepColX));
          const maxPRows = 1 + Math.floor((availH - pairH + 1e-6) / Math.max(1, stepRowY));
          emitPairLayout(maxPCols, maxPRows, false);
          if (!rotated90Pair && maxPRows * stepRowY + ay0 + h <= availH + 0.1) {
            emitPairLayout(maxPCols, maxPRows, true);
          }
        }
      }
    };

    // --- MODE A (Reference Image 4): IMPOSITION REGULAR (Pure 180° rotation, shiftX = 0, flush width W) ---
    if (interlockMode === 'regular' || interlockMode === 'auto') {
      const regShifts = interlockMode === 'regular' ? [0] : dedupeShifts([0]);
      for (const shiftX of regShifts) {
        const { dx1: rawDy1, dx2: rawDy2 } = computeInterlockPitchesPair(
          yBins,
          yBins,
          h,
          w,
          gutter,
          shiftX,
          gutter,
          false
        );
        const safeDy1 = Math.max(0, rawDy1 + flapOffsetMM);
        const safeDy2 = Math.max(h * 0.25 + gutter, rawDy2, h + gutter - safeDy1);
        pushCompositePairCandidate(shiftX, safeDy1, 'regular', false);
        if (config.allowRotation90) {
          pushCompositePairCandidate(shiftX, safeDy1, 'regular', true);
        }
        pushCandidate(
          'interlock-180-v',
          false,
          'v',
          false,
          shiftX,
          w,
          h,
          w + gutter,
          w + gutter,
          safeDy1,
          safeDy2,
          'regular',
          false,
          false
        );
        if (config.allowRotation90) {
          // LID-TO-LID FIRST (startFlipped = true): Col 0 = 270° (Base outer LEFT, Lid inner RIGHT)
          // meshes tightly into Col 1 = 90° (Lid inner LEFT, Base outer RIGHT) with stepX1 = safeDy1!
          pushCandidate(
            'interlock-180-h-90',
            true,
            'h',
            true,
            -shiftX,
            h,
            w,
            safeDy1,
            safeDy2,
            w + gutter,
            w + gutter,
            'regular',
            false,
            false
          );
        }
      }
    }

    // --- MODE B (Reference Image 2): CENTER LID FLIPPED (Vertical flipY + Center-Lid companion, Glue stays on LEFT, shiftX = 0) ---
    if (interlockMode === 'center' || (interlockMode === 'auto' && companionProfile)) {
      const hasValidCompanion =
        !!companionProfile &&
        Math.abs(companionProfile.w - w) <= 3 &&
        Math.abs(companionProfile.h - h) <= 3;

      if (hasValidCompanion && companionProfile) {
        const shiftX = 0;
        const { dx1: rawDy1, dx2: rawDy2 } = computeInterlockPitchesPair(
          yBins,
          companionProfile.yBins,
          h,
          w,
          gutter,
          shiftX,
          gutter,
          true // flipYOnly = true -> Glue stays on FAR LEFT, P3 lid drops into P3 open front!
        );
        const safeDy1 = Math.max(0, rawDy1 + flapOffsetMM);
        const safeDy2 = Math.max(h * 0.25 + gutter, rawDy2, h + gutter - safeDy1);
        pushCandidate(
          'interlock-180-v',
          false,
          'v',
          false,
          shiftX,
          w,
          h,
          w + gutter,
          w + gutter,
          safeDy1,
          safeDy2,
          'center',
          true,
          true
        );
        if (config.allowRotation90) {
          // LID-TO-LID FIRST (startFlipped = true): Col 0 = flipY 90° (Base outer LEFT, Lid inner RIGHT)
          // meshes tightly into Col 1 = normal 90° (Lid inner LEFT, Base outer RIGHT) with stepX1 = safeDy1!
          pushCandidate(
            'interlock-180-h-90',
            true,
            'h',
            true,
            shiftX,
            h,
            w,
            safeDy1,
            safeDy2,
            w + gutter,
            w + gutter,
            'center',
            true,
            true
          );
        }
      } else if (interlockMode === 'center') {
        // Fallback for non-4-panel templates (e.g. trays/imported blanks): lid-into-open-pocket alignment
        const pocketShift = topFeat.pocketCenterX - (w - topFeat.lidCenterX);
        for (const shiftX of dedupeShifts([pocketShift, 0].filter((s) => Math.abs(s) <= w * 0.55))) {
          const { dx1: pDy1, dx2: pDy2 } = computeInterlockPitchesPair(
            yBins,
            yBins,
            h,
            w,
            gutter,
            shiftX,
            gutter,
            false
          );
          const safeDy1 = Math.max(0, pDy1 + flapOffsetMM);
          const safeDy2 = Math.max(h * 0.25 + gutter, pDy2);
          pushCandidate(
            'interlock-180-v',
            false,
            'v',
            false,
            shiftX,
            w,
            h,
            w + gutter,
            w + gutter,
            safeDy1,
            safeDy2,
            'center',
            false,
            false
          );
        }
      }
    }

    // --- MODE C (Reference Images 3 & 1): IMPOSITION STANDARD ---
    // Pure 180° rotation shifted horizontally so BOTH opposing lids clear each other's bodies completely.
    // Disabled in Auto mode for Dual-Lid Tuck Cartons (top lid + bottom lid) because stair-stepped side shifts
    // create wasted white corners — Dual-Lid Tuck Cartons nest cleanly in Same-Direction (0°/90°) without flipping!
    if (interlockMode === 'standard' || (interlockMode === 'auto' && !isDualLidTuck)) {
      const horizGutter = effGutter;
      let primaryStdShiftX: number;
      if (isStandard4Panel && !params.mirrorHorizontally && params.lidPosition === 'left') {
        // Lid on P1 (left): shift Box B right by +(GL + A) so Box B's P4/P2 dust flaps sit flush on Box A's P2/P4 dust flaps
        primaryStdShiftX = round2(params.GL + params.A + horizGutter);
      } else if (isStandard4Panel && !params.mirrorHorizontally && params.lidPosition === 'right') {
        // Lid on P3 (right): shift Box B left by -(P4 + A) so NEITHER lid overlaps the other box's body (0.00 mm dust-flap contact!)
        const p4W = Math.max(10, params.B - (params.GLC ?? params.d ?? 0.5));
        primaryStdShiftX = round2(-(p4W + params.A + horizGutter));
      } else if (topFeat.lidCenterX < w * 0.5) {
        primaryStdShiftX = round2(topFeat.lidMaxX + horizGutter);
      } else {
        primaryStdShiftX = round2(-((w - topFeat.lidMinX) + horizGutter));
      }

      const stdShiftsRaw: number[] = [];
      if (Math.abs(primaryStdShiftX) >= 2.0 && Math.abs(primaryStdShiftX) <= w * 0.65) {
        stdShiftsRaw.push(primaryStdShiftX);
      }
      // Also test opposite-side lid-clear shift in case sheet geometry favors the other side
      const altLidClear =
        topFeat.lidCenterX < w * 0.5
          ? round2(-((w - topFeat.lidMinX) + horizGutter))
          : round2(topFeat.lidMaxX + horizGutter);
      if (Math.abs(altLidClear) >= 2.0 && Math.abs(altLidClear) <= w * 0.65) {
        stdShiftsRaw.push(altLidClear);
      }
      // For right-lid 4-panel cartons, also include compact -p4W in case sheet width is tight
      if (isStandard4Panel && !params.mirrorHorizontally && params.lidPosition === 'right') {
        const p4W = Math.max(10, params.B - (params.GLC ?? params.d ?? 0.5));
        if (p4W >= 2.0 && p4W <= w * 0.55) {
          stdShiftsRaw.push(round2(-(p4W + horizGutter)));
        }
      }
      if (interlockMode === 'auto') {
        stdShiftsRaw.push(...computeAnalyticalContactShifts(yBins, w, horizGutter));
      }
      const stdShifts = dedupeShifts(stdShiftsRaw);

      for (const shiftX of stdShifts) {
        const { dx1: rawDy1, dx2: rawDy2 } = computeInterlockPitchesPair(
          yBins,
          yBins,
          h,
          w,
          gutter,
          shiftX,
          horizGutter,
          false
        );
        // TWO-CASE SIDE-FLAP CONTACT & LID-OVERHANG RULE:
        // 1) If touching opposing side dust flaps keeps Box B's inverted lid >= Box A's bottom (rawDy1 >= 0):
        //    lock side dust flaps flush head-to-head (ZERO gap, plus optional user ±3mm flapOffsetMM).
        // 2) If Box B's lid is longer and drops below Box A's bottom (rawDy1 < 0):
        //    stop at stepY1 = 0 so Box B's inverted lid tip aligns FLUSH with Box A's bottom edge!
        const clampedDy1 = Math.max(0, rawDy1 + flapOffsetMM);
        const clampedDy2 = Math.max(h * 0.25 + gutter, rawDy2, h + gutter - clampedDy1);

        // PRIMARY: True 2D Composite-Pair Dual-Axis Interlock (nests Column 2 into Column 1's glue-flap recess!)
        pushCompositePairCandidate(shiftX, clampedDy1, 'standard', false);
        if (config.allowRotation90) {
          pushCompositePairCandidate(shiftX, clampedDy1, 'standard', true);
        }

        const colStepX = w + Math.abs(shiftX) + gutter;
        pushCandidate(
          'interlock-180-v',
          false,
          'v',
          false,
          shiftX,
          w,
          h,
          colStepX,
          colStepX,
          clampedDy1,
          clampedDy2,
          'standard',
          false,
          false
        );
        if (config.allowRotation90) {
          // LID-TO-LID FIRST (startFlipped = true): Col 0 = 270° (Base outer LEFT, Lid inner RIGHT)
          // meshes into Col 1 = 90° (Lid inner LEFT, Base outer RIGHT) with stepX1 = clampedDy1!
          pushCandidate(
            'interlock-180-h-90',
            true,
            'h',
            true,
            -shiftX,
            h,
            w,
            clampedDy1,
            clampedDy2,
            colStepX,
            colStepX,
            'standard',
            false,
            false
          );
        }
      }
    }

    // --- MODE D: T-SHAPE / INVERTED-T (T / ⊥ & ⊥ / T) NESTING ---
    // For 4-corner (tray-4-*) & 6-corner (tray-6-*, burger-clamshell-*, corner-hook-clamshell) boxes and any T-profile blank:
    // Evaluates BOTH Regular (T / ⊥, startFlipped=false) AND Inverted (⊥ / T, startFlipped=true) across H, V, and 90°/270°.
    // When explicitly selected as 't-interlock', defaults to 0 mm (respecting +3 mm if chosen); in 'auto', respects effGutter (-3/0/+3 mm).
    const isTShape = detectTShapeBlank(profile, params);
    if (interlockMode === 't-interlock' || (interlockMode === 'auto' && isTShape)) {
      const tGutter = interlockMode === 't-interlock' ? Math.max(0, printableAdjMM) : effGutter;
      const tGlueGutter = hasSideGlueFlap || profile.hasLeftGlueFlapZone ? 0 : tGutter;
      const tShiftsH = dedupeShifts([0, ...computeAnalyticalContactShifts(xBins, h, tGutter)]);
      for (const sY of tShiftsH) {
        const { dx1: tDx1, dx2: tDx2 } = computeInterlockPitchesPair(xBins, xBins, w, h, tGutter, sY, 0, false);
        const safeTDx1 = Math.max(w * 0.25, tDx1);
        const safeTDx2 = Math.max(w * 0.25, tDx2, w + tGutter - safeTDx1);
        const rowPitchT = Math.max(h + tGutter, h + tGutter + flapOffsetMM);
        // Regular T / ⊥ Horizontal
        pushCandidate(
          'interlock-180-h',
          false,
          'h',
          false,
          sY,
          w,
          h,
          safeTDx1,
          safeTDx2,
          rowPitchT,
          rowPitchT,
          't-interlock',
          false,
          false,
          tGutter
        );
        // Inverted ⊥ / T Horizontal
        pushCandidate(
          'interlock-180-h',
          false,
          'h',
          true,
          sY,
          w,
          h,
          safeTDx2,
          safeTDx1,
          rowPitchT,
          rowPitchT,
          't-interlock',
          false,
          false,
          tGutter
        );
        if (config.allowRotation90) {
          // Regular T / ⊥ Rotated 90°/270° Vertical
          pushCandidate(
            'interlock-180-v-90',
            true,
            'v',
            false,
            sY,
            h,
            w,
            rowPitchT,
            rowPitchT,
            safeTDx1,
            safeTDx2,
            't-interlock',
            false,
            false,
            tGutter
          );
          // Inverted ⊥ / T Rotated 270°/90° Vertical
          pushCandidate(
            'interlock-180-v-90',
            true,
            'v',
            true,
            sY,
            h,
            w,
            rowPitchT,
            rowPitchT,
            safeTDx2,
            safeTDx1,
            't-interlock',
            false,
            false,
            tGutter
          );
        }
      }

      const tShiftsV = dedupeShifts([0, ...computeAnalyticalContactShifts(yBins, w, tGutter)]);
      for (const sX of tShiftsV) {
        const { dx1: tDy1, dx2: tDy2 } = computeInterlockPitchesPair(yBins, yBins, h, w, tGutter, sX, 0, false);
        const safeTDy1 = Math.max(0, tDy1);
        const safeTDy2 = Math.max(h * 0.25, tDy2, h + tGutter - safeTDy1);
        const colPitchT = Math.max(w + tGlueGutter, w + tGlueGutter + Math.abs(sX) + flapOffsetXMM);
        pushCompositePairCandidate(sX, safeTDy1, 't-interlock', false);
        if (config.allowRotation90) {
          pushCompositePairCandidate(sX, safeTDy1, 't-interlock', true);
        }
        // Regular T / ⊥ Vertical
        pushCandidate(
          'interlock-180-v',
          false,
          'v',
          false,
          sX,
          w,
          h,
          colPitchT,
          colPitchT,
          safeTDy1,
          safeTDy2,
          't-interlock',
          false,
          false,
          tGutter
        );
        // Inverted ⊥ / T Vertical
        pushCandidate(
          'interlock-180-v',
          false,
          'v',
          true,
          sX,
          w,
          h,
          colPitchT,
          colPitchT,
          safeTDy2,
          safeTDy1,
          't-interlock',
          false,
          false,
          tGutter
        );
        if (config.allowRotation90) {
          // Regular & Inverted 90°/270° Horizontal
          pushCandidate(
            'interlock-180-h-90',
            true,
            'h',
            true,
            -sX,
            h,
            w,
            safeTDy1,
            safeTDy2,
            colPitchT,
            colPitchT,
            't-interlock',
            false,
            false,
            tGutter
          );
          pushCandidate(
            'interlock-180-h-90',
            true,
            'h',
            false,
            -sX,
            h,
            w,
            safeTDy2,
            safeTDy1,
            colPitchT,
            colPitchT,
            't-interlock',
            false,
            false,
            tGutter
          );
        }
      }
    }

    // --- AUTO BEST: Additional general horizontal/vertical stagger sweeps for trays/non-tube cartons ---
    if (interlockMode === 'auto' && !isDualLidTuck) {
      const baseFracs = [0, -0.18, 0.18, -0.34, 0.34];
      const hShifts = dedupeShifts([
        ...baseFracs.map((f) => f * h),
        ...computeAnalyticalContactShifts(xBins, h, effGutter),
      ]);
      const vShifts = dedupeShifts([
        ...baseFracs.map((f) => f * w),
        ...computeAnalyticalContactShifts(yBins, w, effGutter),
      ]);
      const autoColX = Math.max(w + effGutter, w + effGutter + flapOffsetXMM);
      const autoRowY = Math.max(h + effGutter, h + effGutter + (hasCrashLockBottom && !strictBuffer3mm ? 0 : flapOffsetMM));

      for (const shiftY of hShifts) {
        const { dx1: hDx1, dx2: hDx2 } = computeInterlockPitchesShifted(xBins, w, h, effGutter, shiftY);
        pushCandidate('interlock-180-h', false, 'h', false, shiftY, w, h, Math.max(w * 0.25, hDx1 + flapOffsetXMM), hDx2, autoRowY, autoRowY);
        pushCandidate('interlock-180-h', false, 'h', true, shiftY, w, h, hDx2, Math.max(w * 0.25, hDx1 + flapOffsetXMM), autoRowY, autoRowY);
      }
      for (const shiftX of vShifts) {
        const { dx1: vDy1, dx2: vDy2 } = computeInterlockPitchesShifted(yBins, h, w, effGutter, shiftX);
        pushCandidate('interlock-180-v', false, 'v', false, shiftX, w, h, autoColX, autoColX, Math.max(0, vDy1 + flapOffsetMM), vDy2);
      }
      if (config.allowRotation90) {
        for (const shiftX90 of hShifts) {
          const { dx1: rh1, dx2: rh2 } = computeInterlockPitchesShifted(xBins, w, h, effGutter, -shiftX90);
          pushCandidate('interlock-180-v-90', true, 'v', false, shiftX90, h, w, autoRowY, autoRowY, rh1, rh2);
          pushCandidate('interlock-180-v-90', true, 'v', true, shiftX90, h, w, autoRowY, autoRowY, rh2, rh1);
        }
      }
    }
    // --- MODE F: MIXED-ORIENTATION COMBO (0° + 90° Split Sheet Packing, e.g. PDF 21091107) ---
    if (!fixedGrid && config.allowRotation90 && (interlockMode === 'mixed-combo' || interlockMode === 'auto')) {
      const mGap = Math.max(effGutter, 0);
      const stepW0 = w + mGap;
      const stepH0 = h + mGap;
      const stepW90 = h + mGap;
      const stepH90 = w + mGap;

      const tryMixedSplit = (
        c0: number,
        r0: number,
        c90: number,
        r90: number,
        splitMode: 'right' | 'top'
      ) => {
        if (c0 <= 0 || r0 <= 0 || c90 <= 0 || r90 <= 0) return;
        const w0Block = c0 * w + (c0 - 1) * mGap;
        const h0Block = r0 * h + (r0 - 1) * mGap;
        const w90Block = c90 * h + (c90 - 1) * mGap;
        const h90Block = r90 * w + (r90 - 1) * mGap;
        const bW = splitMode === 'right' ? w0Block + mGap + w90Block : Math.max(w0Block, w90Block);
        const bH = splitMode === 'right' ? Math.max(h0Block, h90Block) : h0Block + mGap + h90Block;
        const total = c0 * r0 + c90 * r90;
        if (bW > availW + 0.1 || bH > availH + 0.1 || !fitsMaxSheetBounds(bW, bH, total)) return;

        const originX = effMarginLeft + (availW - bW) * 0.5;
        const originY = effMarginGripper + (availH - bH) * 0.5;
        // Row order rule (owner): in a top/bottom split the wider / fuller group sits at the bottom (y = originY), the shorter group above it.
        const nineAtBottom =
          splitMode === 'top' &&
          (w90Block > w0Block + 0.01 || (Math.abs(w90Block - w0Block) <= 0.01 && c90 * r90 > c0 * r0));
        const y0Base = nineAtBottom ? originY + h90Block + mGap : originY;
        const pls: PlacedBlankInstance[] = [];
        let idx = 0;
        for (let r = 0; r < r0; r++) {
          for (let c = 0; c < c0; c++) {
            pls.push({
              index: idx++,
              col: c,
              row: r,
              x: round2(originX + c * stepW0),
              y: round2(y0Base + r * stepH0),
              rotationDeg: 0,
              width: w,
              height: h,
            });
          }
        }
        const offX = splitMode === 'right' ? originX + w0Block + mGap : originX;
        const offY = splitMode === 'right' || nineAtBottom ? originY : originY + h0Block + mGap;
        for (let r = 0; r < r90; r++) {
          for (let c = 0; c < c90; c++) {
            pls.push({
              index: idx++,
              col: c0 + c,
              row: r0 + r,
              x: round2(offX + c * stepW90),
              y: round2(offY + r * stepH90),
              rotationDeg: 90,
              width: h,
              height: w,
            });
          }
        }
        if (
          !verifyPlacementsZeroOverlap(
            pls,
            profile,
            Math.max(0, mGap),
            null,
            0,
            0,
            false,
            true
          )
        ) {
          return;
        }
        candidates.push({
          strategy: 'mixed-0-90',
          modeTag: 'mixed-combo',
          cols: splitMode === 'right' ? c0 + c90 : Math.max(c0, c90),
          rows: splitMode === 'right' ? Math.max(r0, r90) : r0 + r90,
          totalUp: total,
          interlock180: false,
          rotated90: true,
          interlockAxis: 'none',
          startFlipped: false,
          staggerMM: 0,
          pieceW: w,
          pieceH: h,
          stepX1: stepW0,
          stepX2: stepW0,
          stepY1: stepH0,
          stepY2: stepH0,
          blockW: round2(bW),
          blockH: round2(bH),
          interlockSavedMM: 0,
          originFlapOverhangMM: computeOriginFlapOverhangMM(0, false, profile),
          isTightFit: mGap <= 0.1,
          placements: pls,
        });
      };

      const maxC0 = Math.floor((availW + mGap + 0.05) / stepW0);
      const maxR0 = Math.floor((availH + mGap + 0.05) / stepH0);
      // Right-strip 90° split
      for (let c0 = 1; c0 <= maxC0; c0++) {
        const w0Used = c0 * w + (c0 - 1) * mGap;
        const remW = availW - w0Used - mGap;
        if (remW < h - 0.05) continue;
        const c90 = Math.floor((remW + mGap + 0.05) / stepW90);
        const r90 = Math.floor((availH + mGap + 0.05) / stepH90);
        if (c90 > 0 && r90 > 0 && maxR0 > 0) {
          tryMixedSplit(c0, maxR0, c90, r90, 'right');
        }
      }
      // Top-strip 90° split
      for (let r0 = 1; r0 <= maxR0; r0++) {
        const h0Used = r0 * h + (r0 - 1) * mGap;
        const remH = availH - h0Used - mGap;
        if (remH < w - 0.05) continue;
        const r90 = Math.floor((remH + mGap + 0.05) / stepH90);
        const c90 = Math.floor((availW + mGap + 0.05) / stepW90);
        if (c90 > 0 && r90 > 0 && maxC0 > 0) {
          tryMixedSplit(maxC0, r0, c90, r90, 'top');
        }
      }
    }
  }

  // Owner rule: never place 0° and 90° blanks side by side (the mixed 0/90 split produced overlaps).
  // The 180° row/column nesting (lid-in-lid / base-in-base) and plain grids stay exactly as before.
  // Owner rule: when a blank lies on its side its glue flap must be at the bottom edge of the montage
  // (white tab for the operator). That is rotation 90 only; rotation 270 puts the glue flap on top.
  for (let ci = candidates.length - 1; ci >= 0; ci--) {
    const cd = candidates[ci];
    // The montage is turned 90 degrees CCW afterwards when it would be portrait (see below), so test the FINAL rotation.
    const turnsLater = fixedGrid && cd.blockH > cd.blockW + 0.5 ? 90 : 0;
    // R3 (owner yes 7:39): T / ⊥ set to Lying may use a 270 blank (glue flap on top). All other modes keep the rule.
    const tLyingAllows270 = interlockMode === 't-interlock' && config.tOrientation === 'lying' && tClass.symmetricT && !tClass.no180;
    if (!tLyingAllows270 && cd.placements.some((q) => (q.rotationDeg + turnsLater) % 360 === 270)) candidates.splice(ci, 1);
  }
  if (!allowMixedSplit) {
    for (let ci = candidates.length - 1; ci >= 0; ci--) {
      if (candidates[ci].strategy === 'mixed-0-90') candidates.splice(ci, 1);
    }
  }

  // 1.1.61: uniform user spacing offsets (sheet axes: Up/Down = row spacing, Left/Right = column spacing)
  if (userOffXMM !== 0 || userOffYMM !== 0) {
    const protectHeel =
      hasCrashLockBottom ||
      params.boxType === 'snap-lock' ||
      (params.boxType === 'basic' && params.basicBottomClosure === 'snap-lock');
    for (let ci = candidates.length - 1; ci >= 0; ci--) {
      const cd = candidates[ci];
      const maxCol = cd.placements.reduce((m, q) => Math.max(m, q.col), 0);
      const maxRow = cd.placements.reduce((m, q) => Math.max(m, q.row), 0);
      const oMinX = Math.min(...cd.placements.map((q) => q.x));
      const oMaxX = Math.max(...cd.placements.map((q) => q.x + q.width));
      const oMinY = Math.min(...cd.placements.map((q) => q.y));
      const oMaxY = Math.max(...cd.placements.map((q) => q.y + q.height));
      let keepCols = maxCol + 1;
      let keepRows = maxRow + 1;
      if (!fixedGrid) {
        const nW = oMaxX - oMinX + maxCol * userOffXMM;
        const nH = oMaxY - oMinY + maxRow * userOffYMM;
        if (userOffXMM > 0 && nW > availW + 0.1) keepCols = Math.max(1, maxCol + 1 - Math.ceil((nW - availW - 0.1) / (userOffXMM + (oMaxX - oMinX) / Math.max(1, maxCol + 1))));
        if (userOffYMM > 0 && nH > availH + 0.1) keepRows = Math.max(1, maxRow + 1 - Math.ceil((nH - availH - 0.1) / (userOffYMM + (oMaxY - oMinY) / Math.max(1, maxRow + 1))));
      }
      let pls = cd.placements.filter((q) => q.col < keepCols && q.row < keepRows).map((q) => ({ ...q, x: q.x + q.col * userOffXMM, y: q.y + q.row * userOffYMM }));
      if (pls.length === 0) { candidates.splice(ci, 1); continue; }
      // trim further if still too big (rare), then recentre on the old block centre
      const mnX = Math.min(...pls.map((q) => q.x));
      const mxX = Math.max(...pls.map((q) => q.x + q.width));
      const mnY = Math.min(...pls.map((q) => q.y));
      const mxY = Math.max(...pls.map((q) => q.y + q.height));
      if (!fixedGrid && (mxX - mnX > availW + 0.1 || mxY - mnY > availH + 0.1)) { candidates.splice(ci, 1); continue; }
      const dX = (oMinX + oMaxX) / 2 - (mnX + mxX) / 2;
      const dY = (oMinY + oMaxY) / 2 - (mnY + mxY) / 2;
      pls = pls.map((q, i) => ({ ...q, index: i, x: round2(q.x + dX), y: round2(q.y + dY) }));
      cd.placements = pls;
      cd.cols = Math.min(cd.cols, keepCols);
      cd.rows = Math.min(cd.rows, keepRows);
      cd.totalUp = pls.length;
      cd.blockW = round2(mxX - mnX);
      cd.blockH = round2(mxY - mnY);
      cd.stepX1 = round2(Math.max(0, cd.stepX1 + userOffXMM));
      cd.stepX2 = round2(Math.max(0, cd.stepX2 + userOffXMM));
      cd.stepY1 = round2(Math.max(0, cd.stepY1 + userOffYMM));
      cd.stepY2 = round2(Math.max(0, cd.stepY2 + userOffYMM));
      cd.isTightFit = false;
      // Knife clearance check (never blocks): overlap = red, below safe clearance = orange
      const overlapReason = activeGateA ? overlapGateReason(pls) : null;
      if (overlapReason) cd.knifeLevel = 'overlap';
      else if (knifeGapState(pls, cd.useCenterCompanion ? (companionProfile ?? null) : null, false) === 'band')
        cd.knifeLevel = 'contact'; // 1.1.71: amber only for a true 0-3 mm gap; exact contact is the approved 0 state
    }
  }

  // Overlap gate: reject every candidate whose real geometry overlaps (touching allowed)
  overlapGateFilter(candidates);

  // R3: Standing / Lying choice for T / ⊥ (no silent fallback: an empty result is reported through layoutNotice)
  if (interlockMode === 't-interlock' && (config.tOrientation === 'standing' || config.tOrientation === 'lying')) {
    const wantLying = config.tOrientation === 'lying';
    for (let ci = candidates.length - 1; ci >= 0; ci--) {
      const cd = candidates[ci];
      const turnsLaterT = fixedGrid && cd.blockH > cd.blockW + 0.5 ? 90 : 0;
      const lying = cd.placements.some((q) => (q.rotationDeg + turnsLaterT) % 180 === 90);
      if (lying !== wantLying) candidates.splice(ci, 1);
    }
  }

  // 1.1.33: T / ⊥ chosen explicitly. A box that cannot be turned 180 (crash-lock, snap-lock) or a pure strip
  // (no protrusion) never gets a turned partner: it repeats plainly / keeps its dedicated layout.
  if (interlockMode === 't-interlock' && (tClass.no180 || tClass.strip)) {
    for (let ci = candidates.length - 1; ci >= 0; ci--) {
      const rs = new Set(candidates[ci].placements.map((q) => q.rotationDeg));
      const turned = [...rs].some((r) => rs.has(((r + 180) % 360) as 0 | 90 | 180 | 270));
      if (turned) candidates.splice(ci, 1);
    }
  }

  if (candidates.length === 0) return null;

  // Sort candidates:
  // 1. Honor explicit named mode (Regular / Center / Standard / T-Interlock)
  // 2. Highest N-Up (minimum waste)
  // 3. Prioritize Tight-Fit (0mm common-knife / T-interlock) & smallest montage footprint area
  // 4. Main-Body-First Origin Check: prefer layout whose Placement #0 starts on main body panels rather than outer flaps
  candidates.sort((a, b) => {
    if (interlockMode !== 'auto' && interlockMode !== 't-interlock') {
      const aMatch = a.modeTag === interlockMode;
      const bMatch = b.modeTag === interlockMode;
      if (aMatch !== bMatch) return aMatch ? -1 : 1;
      if (interlockMode === 'center' && Boolean(a.useCenterCompanion) !== Boolean(b.useCenterCompanion)) {
        return a.useCenterCompanion ? -1 : 1;
      }
      if (interlockMode === 'standard') {
        const aShifted = a.interlock180 && Math.abs(a.staggerMM) >= 2.0;
        const bShifted = b.interlock180 && Math.abs(b.staggerMM) >= 2.0;
        if (aShifted !== bShifted) return aShifted ? -1 : 1;
      }
    }
    if (b.totalUp !== a.totalUp) return b.totalUp - a.totalUp;
    // In Auto Best on an equal N-Up tie, prefer unchanged 1-Up typical blank over companion-lid variant
    // Owner rule (1.1.20): Auto always picks the SMALLEST montage for a given count; companion (center-lid) layouts are allowed.
    // The companion only loses a (near) tie in area.
    const smallerBy = Math.abs(a.blockW * a.blockH - b.blockW * b.blockH);
    if (interlockMode === 'auto' && smallerBy <= 150 && Boolean(a.useCenterCompanion) !== Boolean(b.useCenterCompanion)) {
      return a.useCenterCompanion ? 1 : -1;
    }
    // Prioritize Tight-Fit 0mm zero-gap layouts over wider-gap strategies on equal N-Up
    if (a.isTightFit !== b.isTightFit && smallerBy <= 150) return a.isTightFit ? -1 : 1;
    const areaA = a.blockW * a.blockH;
    const areaB = b.blockW * b.blockH;
    if (Math.abs(areaA - areaB) > 150) return areaA - areaB;
    // 1.1.70 (Mido 18:02, option B): interlock is chosen ONLY when it actually gives a smaller
    // sheet. On a (near) tie, normal packing wins.
    if (interlockMode === 'auto' && a.interlock180 !== b.interlock180) return a.interlock180 ? 1 : -1;
    if (interlockMode === 't-interlock') {
      const aT = a.modeTag === 't-interlock';
      const bT = b.modeTag === 't-interlock';
      if (aT !== bT) return aT ? -1 : 1;
    }
    // In fixed Rows x Cols mode, prefer candidates that are already naturally Landscape (W >= H) on equal area
    if (fixedGrid) {
      const aLand = a.blockW >= a.blockH;
      const bLand = b.blockW >= b.blockH;
      if (aLand !== bLand) return aLand ? -1 : 1;
    }
    // Main-Body-First Origin Check: prefer smaller flap overhang at origin (starts on main body panel, not outer flaps)
    if (Math.abs(a.originFlapOverhangMM - b.originFlapOverhangMM) > 2.0) {
      return a.originFlapOverhangMM - b.originFlapOverhangMM;
    }
    if (Math.abs(a.staggerMM) !== Math.abs(b.staggerMM)) {
      return Math.abs(a.staggerMM) - Math.abs(b.staggerMM);
    }
    return a.rotated90 ? 1 : -1;
  });

  // Deduplicate candidates that produce the exact same effective production arrangement,
  // retaining the single highest-ranked structural nesting pattern for each unique carton layout.
  const seenArrangements = new Set<string>();
  const uniqueCandidates: Candidate[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    const fp = computeArrangementFingerprint(cand.placements, cand.blockW, cand.blockH);
    if (seenArrangements.has(fp)) continue;
    seenArrangements.add(fp);
    uniqueCandidates.push(cand);
  }

  if (patternOnly) {
    const isPatternGrid = (c: Candidate): boolean => {
      const pl = c.placements;
      if (pl.length === 0) return false;
      const rot0 = pl[0].rotationDeg;
      if (pl.some((q) => q.rotationDeg !== rot0 || q.flipY || q.useCenterLidVariant)) return false;
      // rectangles must not overlap (plain grids never nest), touching allowed
      for (let i = 0; i < pl.length; i++) {
        for (let j = i + 1; j < pl.length; j++) {
          const a = pl[i];
          const b = pl[j];
          if (a.x + a.width > b.x + 0.02 && b.x + b.width > a.x + 0.02 && a.y + a.height > b.y + 0.02 && b.y + b.height > a.y + 0.02) return false;
        }
      }
      return true;
    };
    const plain = uniqueCandidates.filter(isPatternGrid);
    if (plain.length > 0) {
      uniqueCandidates.length = 0;
      uniqueCandidates.push(...plain);
    }
  }
  let best = uniqueCandidates[0];
  // The band check only matters for nested / mixed-orientation layouts; plain same-rotation grids
  // sit at exactly 0 or +effGutter by construction. Walk at most the first few winners.
  const isPlainGridC = (c: Candidate): boolean => {
    const pl = c.placements;
    if (pl.length === 0) return true;
    const r = pl[0].rotationDeg;
    return !pl.some((q) => q.rotationDeg !== r || q.flipY || q.useCenterLidVariant);
  };
  let checked = 0;
  for (const c of uniqueCandidates) {
    if (isPlainGridC(c) || knifeGapState(c.placements, c.useCenterCompanion ? (companionProfile ?? null) : null, false) !== 'band') {
      best = c;
      break;
    }
    if (++checked >= 8) break;
  }
  {
    // Upright tie-break: a plain same-rotation grid at 180 loses to the identical-size 0 variant (lid on top).
    const plainRot = (c: Candidate): number | null => {
      const pl = c.placements;
      if (pl.length === 0) return null;
      const r = pl[0].rotationDeg;
      if (pl.some((q) => q.rotationDeg !== r || q.flipY || q.useCenterLidVariant)) return null;
      for (let i = 0; i < pl.length; i++)
        for (let j = i + 1; j < pl.length; j++) {
          const a = pl[i], b = pl[j];
          if (a.x + a.width > b.x + 0.02 && b.x + b.width > a.x + 0.02 && a.y + a.height > b.y + 0.02 && b.y + b.height > a.y + 0.02) return null;
        }
      return r;
    };
    if (plainRot(best) === 180) {
      const alt = candidates.find((c) => plainRot(c) === 0 && c.totalUp === best.totalUp && Math.abs(c.blockW - best.blockW) < 0.02 && Math.abs(c.blockH - best.blockH) < 0.02);
      if (alt) best = alt;
    }
  }

  // Enforce ALWAYS LANDSCAPE (blockW >= blockH) in Rows × Cols mode by rotating the montage 90° CCW if Portrait
  let finalBlockW = best.blockW;
  let finalBlockH = best.blockH;
  let finalCols = best.cols;
  let finalRows = best.rows;
  let finalRotated90 = best.rotated90;
  let finalStepX1 = best.stepX1;
  let finalStepX2 = best.stepX2;
  let finalStepY1 = best.stepY1;
  let finalStepY2 = best.stepY2;
  let finalPlacements = best.placements;

  if (fixedGrid && finalBlockH > finalBlockW + 0.5) {
    finalPlacements = rotateMontageBlock90CCW(finalPlacements, 0, 0, finalBlockH);
    const tmpW = finalBlockW;
    finalBlockW = finalBlockH;
    finalBlockH = tmpW;
    const tmpC = finalCols;
    finalCols = finalRows;
    finalRows = tmpC;
    finalRotated90 = !finalRotated90;
    const sx1 = finalStepX1;
    const sx2 = finalStepX2;
    finalStepX1 = finalStepY1;
    finalStepX2 = finalStepY2;
    finalStepY1 = sx1;
    finalStepY2 = sx2;
  }

  // Recompute exact minSheetW / minSheetH and resolve enclosing press sheet for Rows × Cols mode
  const minSheetW = Math.ceil(finalBlockW + effMarginLeft + effMarginRight);
  const minSheetH = Math.ceil(finalBlockH + effMarginTop + effMarginGripper);

  let resolvedSheetW = sheetW;
  let resolvedSheetH = sheetH;
  let resolvedSheetName = sheetName;
  let resolvedPressClass = pressClass;
  let resolvedSheetTier = sheetTier;
  let blockOriginX = effMarginLeft + (availW - finalBlockW) * 0.5;
  let blockOriginY = effMarginGripper + (availH - finalBlockH) * 0.5;

  if (config.rotateLayout180) {
    const bw = finalBlockW;
    const bh = finalBlockH;
    finalPlacements = finalPlacements.map((inst) => ({
      ...inst,
      x: round2(bw - inst.x - inst.width),
      y: round2(bh - inst.y - inst.height),
      rotationDeg: ((inst.rotationDeg + 180) % 360) as 0 | 90 | 180 | 270,
    }));
  }

  if (fixedGrid) {
    // Pure Montage mode: no paper sheet size catalog — size tightly around the exact nested montage block
    resolvedSheetW = round2(finalBlockW + effMarginLeft + effMarginRight);
    resolvedSheetH = round2(finalBlockH + effMarginTop + effMarginGripper);
    resolvedSheetName = `${finalCols}×${finalRows} Montage (${best.totalUp}-Up) · ${(finalBlockW / 10).toFixed(2)} × ${(finalBlockH / 10).toFixed(2)} cm`;
    resolvedPressClass = 'Pure Montage (Forma Only)';
    resolvedSheetTier = 'full';
    blockOriginX = effMarginLeft;
    blockOriginY = effMarginGripper;
    finalPlacements = finalPlacements.map((inst) => ({
      ...inst,
      x: round2(inst.x + blockOriginX),
      y: round2(inst.y + blockOriginY),
    }));
  }

  const refAreaMM2 = fixedGrid ? Math.max(1, finalBlockW * finalBlockH) : resolvedSheetW * resolvedSheetH;
  const sheetAreaMM2 = resolvedSheetW * resolvedSheetH;

  const minPossibleOriginOverhang = Math.min(
    computeOriginFlapOverhangMM(0, false, profile),
    computeOriginFlapOverhangMM(180, false, profile),
    computeOriginFlapOverhangMM(90, false, profile),
    computeOriginFlapOverhangMM(270, false, profile)
  );
  const mainBodyAnchored = best.originFlapOverhangMM <= minPossibleOriginOverhang + 4.0;

  const bboxUsedArea = Math.min(refAreaMM2, best.totalUp * w * h);
  const netUsedArea = Math.min(refAreaMM2, best.totalUp * netAreaMM2);
  const bboxUtilizationPct = round2((bboxUsedArea / refAreaMM2) * 100);
  const trueUtilizationPct = round2((netUsedArea / refAreaMM2) * 100);
  const totalWastePct = round2(Math.max(0, 100 - trueUtilizationPct));
  const sheetCost = (sheetAreaMM2 / 1_000_000) * Math.max(0, costConfig.costPerSqm);
  const costPer1000Boxes = round2((sheetCost / best.totalUp) * 1000);

  const stratBase = STRATEGY_LABELS[best.strategy];
  const gapParts: string[] = [];
  if (userOffYMM !== 0) gapParts.push(`${userOffYMM > 0 ? '+' : ''}${userOffYMM}mm V`);
  if (userOffXMM !== 0) gapParts.push(`${userOffXMM > 0 ? '+' : ''}${userOffXMM}mm H`);
  const gapTag = gapParts.length > 0 ? ` · ${gapParts.join(' / ')}` : '';
  const tModeName = best.startFlipped ? '⊥ / T Inverted Tight (0mm)' : 'T / ⊥ Regular Tight (0mm)';
  const strategyLabel =
    best.modeTag === 't-interlock'
      ? (() => {
          const rs0 = new Set(best.placements.map((q) => q.rotationDeg));
          const plainRepeat = rs0.size === 1 && !best.placements.some((q) => q.flipY);
          if (plainRepeat) return `Plain repeat${gapTag}`;
          return tClass.symmetricT && !tClass.no180 ? `${tModeName}${gapTag}` : `180° Interlock (no T on this box)${gapTag}`;
        })()
      : best.modeTag === 'mixed-combo'
        ? `Mixed Combo (0° + 90° · ${best.totalUp}-Up)${gapTag}`
        : best.modeTag === 'regular'
          ? `Imposition Regular (180°)${gapTag}`
          : best.modeTag === 'center'
            ? `Center Lid (${best.useFlipY ? 'Flipped' : 'Paired'})${gapTag}`
            : best.modeTag === 'standard'
              ? `Imposition Standard (${best.staggerMM >= 0 ? '+' : ''}${best.staggerMM.toFixed(0)}mm)${gapTag}`
                : best.interlock180 && Math.abs(best.staggerMM) > 1.5
                  ? `${stratBase} · Shifted (${best.staggerMM > 0 ? '+' : ''}${best.staggerMM.toFixed(0)}mm)${gapTag}`
                  : best.interlock180
                    ? `${stratBase} · Zero-Shift${gapTag}`
                    : stratBase;

  return {
    id: `${sheetId}_L`,
    sheetName: resolvedSheetName,
    pressClass: resolvedPressClass,
    sheetTier: resolvedSheetTier,
    sheetW: resolvedSheetW,
    sheetH: resolvedSheetH,
    sheetRotated: false,
    strategy: best.strategy,
    strategyLabel,
    cols: finalCols,
    rows: finalRows,
    totalUp: best.totalUp,
    interlock180: best.interlock180,
    rotated90: finalRotated90,
    stepX1: round2(finalStepX1),
    stepX2: round2(finalStepX2),
    stepY1: round2(finalStepY1),
    stepY2: round2(finalStepY2),
    blockW: round2(finalBlockW),
    blockH: round2(finalBlockH),
    blockOriginX: round2(blockOriginX),
    blockOriginY: round2(blockOriginY),
    staggerOffsetMM: best.staggerMM,
    minSheetW,
    minSheetH,
    interlockSavedMM: best.interlockSavedMM,
    bboxUtilizationPct,
    trueUtilizationPct,
    totalWastePct,
    costPer1000Boxes,
    mainBodyAnchored,
    isTightFit: best.isTightFit,
    modeTag: best.modeTag,
    knifeState:
      best.knifeLevel === 'overlap'
        ? 'overlap'
        : knifeGapState(finalPlacements, best.useCenterCompanion ? (companionProfile ?? null) : null, true),
    knifeWarning: best.knifeLevel
      ? {
          level: best.knifeLevel,
          message:
            (best.knifeLevel === 'overlap' ? 'Knife lines overlap' : 'Knives are between 0 and 3 mm apart (allowed: exactly 0 or at least 3 mm)') +
            ` (${[userOffYMM !== 0 ? `Up/Down ${userOffYMM > 0 ? '+' : ''}${userOffYMM} mm` : '', userOffXMM !== 0 ? `Left/Right ${userOffXMM > 0 ? '+' : ''}${userOffXMM} mm` : ''].filter(Boolean).join(', ')}). Applied as requested; set the offset back to 0 to clear.`,
        }
      : undefined,
    placements: finalPlacements,
  };
}

function buildToolingAndWaste(
  layout: SheetLayoutOption,
  profile: BlankProfile,
  params: DieLineParams,
  gutter: number,
  config: ImpositionConfig,
  costConfig: MaterialCostConfig
): {
  rules: RulePlacementSpec;
  waste: WastePlanSpec;
} {
  const d = params.d ?? 0.5;
  const isCorr = d >= 1.5;

  // 2. Cutting & Creasing Rule Placement
  // Estimate common-knife savings when gutter === 0 and non-interlocked grid shares straight boundaries
  let sharedKnifeSavedMM = 0;
  if (gutter <= 0.05 && !layout.interlock180) {
    const sharedCols = Math.max(0, layout.cols - 1) * layout.rows;
    const sharedRows = Math.max(0, layout.rows - 1) * layout.cols;
    // Conservative 55% straight-edge sharing factor on common-knife layouts
    sharedKnifeSavedMM =
      sharedCols * (layout.rotated90 ? profile.w : profile.h) * 0.55 +
      sharedRows * (layout.rotated90 ? profile.h : profile.w) * 0.55;
  }

  const totalCutRuleM = round2(
    Math.max(0.1, profile.oneUp.cutRuleM * layout.totalUp - sharedKnifeSavedMM / 1000)
  );
  const totalCreaseRuleM = round2(profile.oneUp.creaseRuleM * layout.totalUp);
  const totalGlueRuleM = round2(profile.oneUp.glueMarkRuleM * layout.totalUp);
  const grandTotalRuleM = round2(totalCutRuleM + totalCreaseRuleM + totalGlueRuleM);

  const cutRuleHeightMM = 23.8;
  const creaseRuleHeightMM = round2(23.8 - d - (isCorr ? 0.3 : 0.15));
  // COMPUTED FROM THE POINT SIZE (main, 2026-12-24): 2 pt = 0.7056 mm, 3 pt = 1.0584 mm. It was typed as 0.71 / 1.05.
  const cutRulePtMM = CUT_RULE_WIDTH_MM(d);
  const creaseRulePtMM = isCorr ? 1.05 : 0.71;
  const matrixChannelWidthMM = round2((isCorr ? 2.0 : 1.5) * d + creaseRulePtMM);
  const nicksPerBlank = Math.max(4, Math.min(10, Math.round((profile.w + profile.h) / 140) * 2));

  const rules: RulePlacementSpec = {
    oneUpCutM: profile.oneUp.cutRuleM,
    oneUpCreaseM: profile.oneUp.creaseRuleM,
    oneUpGlueM: profile.oneUp.glueMarkRuleM,
    totalCutRuleM,
    totalCreaseRuleM,
    totalGlueRuleM,
    grandTotalRuleM,
    sharedKnifeSavedM: round2(sharedKnifeSavedMM / 1000),
    cutRuleSpec: d >= 2.5 ? '3 pt (1.05 mm) CB' : '2 pt (0.71 mm) CB',
    cutRuleHeightMM,
    creaseRuleSpec: isCorr ? '3 pt (1.05 mm) Round-Top' : '2 pt (0.71 mm) Round-Top',
    creaseRuleHeightMM,
    matrixChannelWidthMM,
    matrixChannelDepthMM: round2(d),
    nicksPerBlank,
    totalNicks: nicksPerBlank * layout.totalUp,
    nickWidthMM: isCorr ? 1.5 : 0.5,
    rubberCreaseSpec: isCorr ? 'C-Profile 70 Shore A' : 'Solid Profile 65 Shore A',
    rubberOpenSpec: isCorr ? 'Open-Cell 45 Shore A' : 'Ejection Foam 55 Shore A',
    rubberHeightMM: round2(cutRuleHeightMM + (isCorr ? 2.0 : 1.2)),
  };

  // 4. Waste Planning & Production Economics
  const sheetAreaMM2 = layout.sheetW * layout.sheetH;
  const sheetAreaSqm = sheetAreaMM2 / 1_000_000;
  const netBlanksAreaSqm = Math.min(sheetAreaSqm, (layout.totalUp * profile.netAreaMM2) / 1_000_000);
  const bboxBlanksAreaSqm = Math.min(sheetAreaSqm, (layout.totalUp * profile.w * profile.h) / 1_000_000);

  const gripperStripMM2 = layout.sheetW * config.marginGripper;
  const blockAreaMM2 = layout.blockW * layout.blockH;
  const edgeTrimMM2 = Math.max(0, sheetAreaMM2 - blockAreaMM2 - gripperStripMM2);
  const skeletonMM2 = Math.max(0, sheetAreaMM2 - gripperStripMM2 - edgeTrimMM2 - netBlanksAreaSqm * 1_000_000);

  const gripperTrimWasteSqm = gripperStripMM2 / 1_000_000;
  const edgeTrimWasteSqm = edgeTrimMM2 / 1_000_000;
  const skeletonWasteSqm = skeletonMM2 / 1_000_000;

  const runQuantity = Math.max(1, Math.round(costConfig.runQuantity || 1000));
  const spoilagePct = Math.max(0, Math.min(25, config.spoilagePct));
  const sheetsNeededNet = Math.ceil(runQuantity / layout.totalUp);
  const makereadySheets = Math.max(25, Math.ceil(sheetsNeededNet * (spoilagePct / 100)));
  const sheetsNeededGross = sheetsNeededNet + makereadySheets;

  const safeCostPerSqm = Math.max(0, costConfig.costPerSqm || 0);
  const costPerSheet = sheetAreaSqm * safeCostPerSqm;
  const costPerBox = costPerSheet / layout.totalUp;
  const totalRunMaterialCost = sheetsNeededGross * costPerSheet;

  const waste: WastePlanSpec = {
    sheetAreaSqm: round2(sheetAreaSqm * 100) / 100,
    netBlanksAreaSqm: round2(netBlanksAreaSqm * 100) / 100,
    bboxBlanksAreaSqm: round2(bboxBlanksAreaSqm * 100) / 100,
    bboxUtilizationPct: layout.bboxUtilizationPct,
    trueUtilizationPct: layout.trueUtilizationPct,
    gripperTrimWasteSqm: round2(gripperTrimWasteSqm * 1000) / 1000,
    gripperTrimWastePct: round2((gripperStripMM2 / sheetAreaMM2) * 100),
    edgeTrimWasteSqm: round2(edgeTrimWasteSqm * 1000) / 1000,
    edgeTrimWastePct: round2((edgeTrimMM2 / sheetAreaMM2) * 100),
    skeletonWasteSqm: round2(skeletonWasteSqm * 1000) / 1000,
    skeletonWastePct: round2((skeletonMM2 / sheetAreaMM2) * 100),
    totalWastePct: layout.totalWastePct,
    runQuantity,
    spoilagePct,
    sheetsNeededNet,
    makereadySheets,
    sheetsNeededGross,
    costPerSheet: round2(costPerSheet),
    costPerBox: round2(costPerBox * 100) / 100,
    costPer1000Boxes: round2(costPerBox * 1000),
    totalRunMaterialCost: round2(totalRunMaterialCost),
    currency: costConfig.currency || 'EGP',
  };

  return { rules, waste };
}

/**
 * Transform a point from blank-local [0..w, 0..h] to press-sheet coordinates (mm, Y-up).
 * Supports 0°/90°/180°/270° rotations and vertical flipY (Center Lid Flipped mode).
 */
export function mapLocalPointToSheet(
  lx: number,
  ly: number,
  blankW: number,
  blankH: number,
  inst: PlacedBlankInstance
): Point {
  const effY = inst.flipY ? blankH - ly : ly;
  switch (inst.rotationDeg) {
    case 0:
      return { x: inst.x + lx, y: inst.y + effY };
    case 180:
      return { x: inst.x + (blankW - lx), y: inst.y + (blankH - effY) };
    case 90:
      // 90° CCW: (x, y) -> (H - y, x) mapped into [0..H, 0..W]
      return { x: inst.x + (blankH - effY), y: inst.y + lx };
    case 270:
      // 270° CCW (90° CW): (x, y) -> (y, W - x) mapped into [0..H, 0..W]
      return { x: inst.x + effY, y: inst.y + (blankW - lx) };
  }
}


// ---------------------------------------------------------------------------
// R3 (release 1.1.32): T / ⊥ Standing / Lying selector (config.tOrientation), see "R3" block above.
// Overlap gate (release 1.1.31): exact geometric check of every final candidate layout.
// Touching at zero distance is allowed; cut crossing, crease-through-neighbour,
// flap-on-flap (area overlap) and coincident/stacked blanks are rejected.
// ---------------------------------------------------------------------------
type GatePt = { x: number; y: number };
type GateSeg = [GatePt, GatePt];
interface GateBlank {
  w: number;
  h: number;
  cut: GateSeg[];
  crease: GateSeg[];
  /** cut segments plus closing segments for open endpoints, used only for point-in-blank tests */
  area: GateSeg[];
  /** 0.5 mm raster of the blank interior (cut + crease lines act as walls); 1 = inside */
  mask: { nx: number; ny: number; data: Uint8Array };
}
const GATE_CELL = 0.5;
let activeGateA: GateBlank | null = null;
let activeGateB: GateBlank | null = null;
let activeGatePairCache: Map<string, string | null> | null = null;
export interface OverlapGateStats {
  checked: number;
  rejected: number;
  reasons: Record<string, number>;
}
let activeGateStats: OverlapGateStats | null = null;

function gateFlatten(seg: GeometrySegment, b: BoundingBox): GatePt[] {
  const m = (p: Point): GatePt => ({ x: p.x - b.minX, y: p.y - b.minY });
  if (seg.kind === 'line') return [m(seg.p1), m(seg.p2)];
  const a0 = seg.startAngleDeg;
  const a1 = seg.endAngleDeg;
  let d = seg.ccw ? a1 - a0 : a0 - a1;
  while (d < 0) d += 360;
  if (d === 0) d = 360;
  const n = Math.max(4, Math.ceil(d / 2));
  const out: GatePt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((seg.ccw ? a0 + (d * i) / n : a0 - (d * i) / n) * Math.PI) / 180;
    out.push(m({ x: seg.cx + seg.r * Math.cos(a), y: seg.cy + seg.r * Math.sin(a) }));
  }
  return out;
}


function gateBuildMask(w: number, h: number, walls: GateSeg[]): { nx: number; ny: number; data: Uint8Array } {
  const nx = Math.ceil(w / GATE_CELL) + 6;
  const ny = Math.ceil(h / GATE_CELL) + 6;
  const wall = new Uint8Array(nx * ny);
  const off = 3;
  for (const [a, b] of walls) {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(len / (GATE_CELL / 2)));
    for (let k = 0; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const y = a.y + ((b.y - a.y) * k) / n;
      const ci = Math.floor(x / GATE_CELL) + off;
      const cj = Math.floor(y / GATE_CELL) + off;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const ii = ci + di, jj = cj + dj;
        if (ii >= 0 && ii < nx && jj >= 0 && jj < ny) wall[jj * nx + ii] = 1;
      }
    }
  }
  const outside = new Uint8Array(nx * ny);
  const stack = new Int32Array(nx * ny);
  let sp = 0;
  stack[sp++] = 0;
  outside[0] = 1;
  while (sp > 0) {
    const idx = stack[--sp];
    const i = idx % nx, j = (idx - i) / nx;
    const nb = [i > 0 ? idx - 1 : -1, i < nx - 1 ? idx + 1 : -1, j > 0 ? idx - nx : -1, j < ny - 1 ? idx + nx : -1];
    for (const q of nb) if (q >= 0 && !outside[q] && !wall[q]) { outside[q] = 1; stack[sp++] = q; }
  }
  const data = new Uint8Array(nx * ny);
  for (let q = 0; q < data.length; q++) data[q] = !outside[q] && !wall[q] ? 1 : 0;
  return { nx, ny, data };
}
function gateMaskAt(m: { nx: number; ny: number; data: Uint8Array }, x: number, y: number): boolean {
  const i = Math.floor(x / GATE_CELL) + 3;
  const j = Math.floor(y / GATE_CELL) + 3;
  return i >= 0 && i < m.nx && j >= 0 && j < m.ny && m.data[j * m.nx + i] === 1;
}

function buildGateBlank(c: ComputedDieLine): GateBlank {
  const cut: GateSeg[] = [];
  const crease: GateSeg[] = [];
  for (const path of c.paths) {
    // the gate walks the knife contour and the fold rig: a cut-crease is both, so it goes into both
    const targets: GateSeg[][] = [];
    if (cutsLikeKnife(path.type)) targets.push(cut);
    if (foldsLikeCrease(path.type)) targets.push(crease);
    if (targets.length === 0) continue;
    for (const sg of path.segments) {
      const pts = gateFlatten(sg, c.bounds);
      if (pts.some((q) => !Number.isFinite(q.x) || !Number.isFinite(q.y))) continue; // degenerate (NaN) segment draws nothing
      for (const target of targets)
        for (let i = 0; i < pts.length - 1; i++) target.push([pts[i], pts[i + 1]]);
    }
  }
  // Close open outlines (endpoints with odd degree) so even-odd point-in-blank tests stay valid.
  const key = (q: GatePt) => `${Math.round(q.x * 10)},${Math.round(q.y * 10)}`;
  const deg = new Map<string, { p: GatePt; n: number }>();
  for (const [a, b] of cut) for (const q of [a, b]) {
    const k = key(q);
    const e = deg.get(k);
    if (e) e.n++; else deg.set(k, { p: q, n: 1 });
  }
  const odd = [...deg.values()].filter((e) => e.n % 2 === 1).map((e) => e.p);
  const area: GateSeg[] = cut.slice();
  const used = new Set<number>();
  for (let i = 0; i < odd.length; i++) {
    if (used.has(i)) continue;
    let bj = -1, bd = Infinity;
    for (let j = i + 1; j < odd.length; j++) {
      if (used.has(j)) continue;
      const d = Math.hypot(odd[i].x - odd[j].x, odd[i].y - odd[j].y);
      if (d < bd) { bd = d; bj = j; }
    }
    if (bj >= 0) { used.add(i); used.add(bj); area.push([odd[i], odd[bj]]); }
  }
  // A crease that overshoots its own blank's cut line is a template defect, not a neighbour collision:
  // keep only the part of each crease that lies inside its own blank.
  const mask = gateBuildMask(c.bounds.width, c.bounds.height, cut.concat(crease));
  const clipped: GateSeg[] = [];
  for (const [a, b] of crease) {
    const ts = [0, 1];
    const rx = b.x - a.x, ry = b.y - a.y;
    for (const [c1, d1] of cut) {
      const sx = d1.x - c1.x, sy = d1.y - c1.y;
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((c1.x - a.x) * sy - (c1.y - a.y) * sx) / den;
      const u = ((c1.x - a.x) * ry - (c1.y - a.y) * rx) / den;
      if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) ts.push(t);
    }
    ts.sort((x, y) => x - y);
    for (let k = 0; k < ts.length - 1; k++) {
      if (ts[k + 1] - ts[k] < 1e-6) continue;
      const m = { x: a.x + rx * (ts[k] + ts[k + 1]) / 2, y: a.y + ry * (ts[k] + ts[k + 1]) / 2 };
      const L = Math.hypot(rx, ry) || 1;
      const px = -ry / L, py = rx / L;
      if (gateMaskAt(mask, m.x + px * 1.5, m.y + py * 1.5) || gateMaskAt(mask, m.x - px * 1.5, m.y - py * 1.5)) {
        clipped.push([{ x: a.x + rx * ts[k], y: a.y + ry * ts[k] }, { x: a.x + rx * ts[k + 1], y: a.y + ry * ts[k + 1] }]);
      }
    }
  }
  return { w: c.bounds.width, h: c.bounds.height, cut, crease: clipped, area, mask };
}

function gateCross(a: GatePt, b: GatePt, c: GatePt): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}
function gateProper(a: GatePt, b: GatePt, c: GatePt, d: GatePt, eps: number): boolean {
  const l1 = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const l2 = Math.hypot(d.x - c.x, d.y - c.y) || 1;
  const d1 = gateCross(a, b, c) / l1;
  const d2 = gateCross(a, b, d) / l1;
  const d3 = gateCross(c, d, a) / l2;
  const d4 = gateCross(c, d, b) / l2;
  return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps));
}
function gatePtSegDist(p: GatePt, a: GatePt, b: GatePt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = dx * dx + dy * dy;
  let t = l ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function gateInside(p: GatePt, cut: GateSeg[]): boolean {
  let c = false;
  for (let i = 0; i < cut.length; i++) {
    const a = cut[i][0];
    const b = cut[i][1];
    if (a.y > p.y !== b.y > p.y) {
      const x = a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (x > p.x) c = !c;
    }
  }
  return c;
}
function gateDistToCut(p: GatePt, cut: GateSeg[]): number {
  let m = Infinity;
  for (let i = 0; i < cut.length; i++) {
    const d = gatePtSegDist(p, cut[i][0], cut[i][1]);
    if (d < m) m = d;
  }
  return m;
}

function gateMapSegs(segs: GateSeg[], g: GateBlank, inst: PlacedBlankInstance): GateSeg[] {
  return segs.map(([a, b]) => [
    mapLocalPointToSheet(a.x, a.y, g.w, g.h, inst),
    mapLocalPointToSheet(b.x, b.y, g.w, g.h, inst),
  ]);
}
function gateBBox(segs: GateSeg[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [a, b] of segs) {
    x0 = Math.min(x0, a.x, b.x); y0 = Math.min(y0, a.y, b.y);
    x1 = Math.max(x1, a.x, b.x); y1 = Math.max(y1, a.y, b.y);
  }
  return { x0, y0, x1, y1 };
}

function gateSheetInMask(inst: PlacedBlankInstance, g: GateBlank, sx: number, sy: number): boolean {
  const dx = sx - inst.x;
  const dy = sy - inst.y;
  let lx: number;
  let ey: number;
  switch (inst.rotationDeg) {
    case 0: lx = dx; ey = dy; break;
    case 180: lx = g.w - dx; ey = g.h - dy; break;
    case 90: lx = dy; ey = g.h - dx; break;
    default: lx = g.w - dy; ey = dx; break;
  }
  const ly = inst.flipY ? g.h - ey : ey;
  return gateMaskAt(g.mask, lx, ly);
}

/** Pair test in sheet space, only the relative transform of the two blanks matters, so results are cached. */
function gatePairReason(a: PlacedBlankInstance, b: PlacedBlankInstance): string | null {
  const ga = a.useCenterLidVariant && activeGateB ? activeGateB : activeGateA!;
  const gb = b.useCenterLidVariant && activeGateB ? activeGateB : activeGateA!;
  const key = `${a.useCenterLidVariant ? 1 : 0}${a.rotationDeg}${a.flipY ? 1 : 0}|${b.useCenterLidVariant ? 1 : 0}${b.rotationDeg}${b.flipY ? 1 : 0}|${Math.round((b.x - a.x) * 20)}|${Math.round((b.y - a.y) * 20)}`;
  const hit = activeGatePairCache!.get(key);
  if (hit !== undefined) return hit;
  const res = gatePairReasonUncached(a, b, ga, gb);
  activeGatePairCache!.set(key, res);
  return res;
}

function gatePairReasonUncached(a: PlacedBlankInstance, b: PlacedBlankInstance, ga: GateBlank, gb: GateBlank): string | null {
  const TOL = 0.3;
  const cutA = gateMapSegs(ga.cut, ga, a);
  const cutB = gateMapSegs(gb.cut, gb, b);
  const creA = gateMapSegs(ga.crease, ga, a);
  const creB = gateMapSegs(gb.crease, gb, b);
  const bA = gateBBox(cutA.concat(creA));
  const bB = gateBBox(cutB.concat(creB));
  if (bA.x1 < bB.x0 + 0.05 || bB.x1 < bA.x0 + 0.05 || bA.y1 < bB.y0 + 0.05 || bB.y1 < bA.y0 + 0.05) return null;
  // 1. cut x cut crossing
  for (const [p, q] of cutA) for (const [r, s] of cutB) if (gateProper(p, q, r, s, TOL)) return 'cut-crossing';
  // 2. crease of one blank through the other blank's cut line
  for (const [p, q] of creB) for (const [r, s] of cutA) if (gateProper(p, q, r, s, TOL)) return 'crease-through-neighbour';
  for (const [p, q] of creA) for (const [r, s] of cutB) if (gateProper(p, q, r, s, TOL)) return 'crease-through-neighbour';
  // 3. area overlap (flap on flap, one blank inside another, stacked blanks), 1 mm sampling on the 0.5 mm interior masks
  const x0 = Math.max(bA.x0, bB.x0), x1 = Math.min(bA.x1, bB.x1);
  const y0 = Math.max(bA.y0, bB.y0), y1 = Math.min(bA.y1, bB.y1);
  for (let x = x0 + 0.5; x < x1; x += 1) {
    for (let y = y0 + 0.5; y < y1; y += 1) {
      if (gateSheetInMask(a, ga, x, y) && gateSheetInMask(b, gb, x, y)) return 'area-overlap';
    }
  }
  // 4. coincident / stacked outlines
  let near = 0;
  for (const [p, q] of cutB) {
    const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    if (gateDistToCut(m, cutA) < 0.3) near++;
  }
  if (cutB.length > 0 && near / cutB.length > 0.6) return 'coincident-blanks';
  return null;
}

/** Returns null when the layout is overlap-free, otherwise a short reason code. */
function overlapGateReason(placements: PlacedBlankInstance[]): string | null {
  if (!activeGateA || placements.length < 2) return null;
  if (!activeGatePairCache) activeGatePairCache = new Map();
  for (let i = 0; i < placements.length; i++) {
    const a = placements[i];
    for (let j = i + 1; j < placements.length; j++) {
      const b = placements[j];
      // cheap reject: far apart rectangles can never overlap
      if (a.x + a.width < b.x - 1 || b.x + b.width < a.x - 1 || a.y + a.height < b.y - 1 || b.y + b.height < a.y - 1) continue;
      const r = gatePairReason(a, b);
      if (r) return r;
    }
  }
  return null;
}

function overlapGateFilter<T extends { placements: PlacedBlankInstance[]; knifeLevel?: 'contact' | 'overlap' }>(cands: T[]): void {
  if (!activeGateA) return;
  for (let ci = cands.length - 1; ci >= 0; ci--) {
    // 1.1.61: layouts flagged by a user spacing setting are kept and warned about, never silently dropped
    if (cands[ci].knifeLevel) continue;
    const r = overlapGateReason(cands[ci].placements);
    if (activeGateStats) activeGateStats.checked++;
    if (r) {
      if (activeGateStats) {
        activeGateStats.rejected++;
        activeGateStats.reasons[r] = (activeGateStats.reasons[r] ?? 0) + 1;
      }
      cands.splice(ci, 1);
    }
  }
}

/**
 * Main Lazy/On-Demand Imposition, Nesting, Dieboard & Tooling Solver.
 * Evaluates standard sheets, filters out redundant larger sheets yielding the same N-up count,
 * and computes full Dieboard, Rule Placement, Stripping Dies & Waste Planning metrics.
 */
export function computeImpositionAnalysis(
  computed: ComputedDieLine,
  params: DieLineParams,
  config: ImpositionConfig,
  costConfig: MaterialCostConfig
): ImpositionAnalysisResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const profile = buildBlankProfile(computed);
  // Paper-cup only: Mido's hard rule — touching at 0 allowed, ANY overlap is a hard fail.
  if (params.boxType === 'paper-cup') profile.strictNoPenetration = true;
  const recommendedGutterMM = getRecommendedGutterMM(params);
  const effectiveGutterMM = resolveEffectiveGutterMM(params, config);

  // Build Center-Lid companion blank when Center Lid or Auto Best imposition mode is active (for 4-panel tuck cartons)
  const supportsLidSwitch =
    params.boxType === 'crash-lock' ||
    params.boxType === 'tuck-end' ||
    params.boxType === 'snap-lock' ||
    params.boxType === 'basic';
  let centerLidComputed: ComputedDieLine | null = null;
  let companionProfile: BlankProfile | null = null;
  const effMode = config.impositionMode ?? 'auto';
  if (config.allowInterlock180 && (effMode === 'center' || effMode === 'auto' || effMode === 'mixed-combo') && supportsLidSwitch) {
    const companionLidPos: LidPosition =
      params.lidPosition === 'left'
        ? 'center-right'
        : params.lidPosition === 'right'
          ? 'center-left'
          : params.lidPosition === 'center-right'
            ? 'left'
            : 'right';
    try {
      centerLidComputed = computeDieLine({ ...params, lidPosition: companionLidPos });
      companionProfile = buildBlankProfile(centerLidComputed);
    } catch {
      centerLidComputed = null;
      companionProfile = null;
    }
  }

  // Activate run-scoped memoization caches across all 18 sheet evaluations (eliminates redundant pitch/collision sweeps!)
  activeProfileRefA = profile;
  activeProfileRefB = companionProfile;
  activeGateA = buildGateBlank(computed);
  activeGateB = centerLidComputed ? buildGateBlank(centerLidComputed) : null;
  activeGatePairCache = new Map();
  activeGateStats = { checked: 0, rejected: 0, reasons: {} };
  activePairClearCache = new Map<string, boolean>();
  activePitchCache = new Map<string, { dx1: number; dx2: number }>();
  activeSameDirCache = new Map();
  activeCompositePairCache = new Map();

  try {
  const layoutDriver = config.layoutDriver ?? 'rows-cols';

  // Skip standard press paper catalog completely in Pure Montage ('rows-cols') mode
  const rawOptions: SheetLayoutOption[] = [];
  if (layoutDriver !== 'rows-cols') {
    for (const s of STANDARD_SHEETS) {
      const landW = Math.max(s.width, s.height);
      const landH = Math.min(s.width, s.height);
      const optL = evaluateBestLayoutForSheet(
        s.id,
        s.name,
        s.pressClass,
        landW,
        landH,
        false,
        profile,
        params,
        effectiveGutterMM,
        config,
        costConfig,
        companionProfile,
        s.tier
      );
      if (optL) rawOptions.push(optL);
    }
  }

  const findBestIdInTier = (tier: SheetTier): string | null => {
    const inTier = rawOptions.filter((o) => o.sheetTier === tier);
    if (inTier.length === 0) return null;
    inTier.sort((a, b) => {
      if (effMode !== 'auto') {
        const aMatch = a.modeTag === effMode ? 0 : 1;
        const bMatch = b.modeTag === effMode ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
      }
      if (Math.abs(a.totalWastePct - b.totalWastePct) > 0.25) {
        return a.totalWastePct - b.totalWastePct;
      }
      if (b.totalUp !== a.totalUp) return b.totalUp - a.totalUp;
      return a.sheetW * a.sheetH - b.sheetW * b.sheetH;
    });
    return inTier[0].id;
  };

  const bestFullId = findBestIdInTier('full');
  const bestHalfId = findBestIdInTier('half-quarter');

  const sortedOptimalOptions: SheetLayoutOption[] = rawOptions
    .map((opt) => {
      const isBestFull = opt.id === bestFullId;
      const isBestHalf = opt.id === bestHalfId;
      const tierLabel = isBestFull
        ? '★ Best Full'
        : isBestHalf
          ? '★ Best Half/Quarter'
          : opt.sheetTier === 'full'
            ? 'Full Sheet'
            : 'Half / Quarter';
      return { ...opt, tierLabel };
    })
    .sort((a, b) => {
      if (effMode !== 'auto') {
        const aMatch = a.modeTag === effMode ? 0 : 1;
        const bMatch = b.modeTag === effMode ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
      }
      if (Math.abs(a.totalWastePct - b.totalWastePct) > 0.25) {
        return a.totalWastePct - b.totalWastePct;
      }
      if (b.totalUp !== a.totalUp) return b.totalUp - a.totalUp;
      return a.sheetW * a.sheetH - b.sheetW * b.sheetH;
    });

  // Deduplicate sheet options that produce the exact same effective production arrangement
  // (keeping the single best / smallest-waste structural option per unique carton layout).
  const seenSheetArrangements = new Set<string>();
  const optimalOptions: SheetLayoutOption[] = [];
  for (let i = 0; i < sortedOptimalOptions.length; i++) {
    const opt = sortedOptimalOptions[i];
    const fp = computeArrangementFingerprint(opt.placements, opt.blockW, opt.blockH);
    if (seenSheetArrangements.has(fp)) continue;
    seenSheetArrangements.add(fp);
    optimalOptions.push(opt);
  }

  let activeLayout: SheetLayoutOption | null = null;
  let clampedToMaxSheet = false;
  let maxFitGrid: { cols: number; rows: number; totalUp: number } | null = null;

  const effFormMaxW = Math.min(MAX_FORM_WIDTH_MM, Math.max(100, config.maxFormWidthMM ?? MAX_FORM_WIDTH_MM));
  const effFormMaxH = config.allowAbsHeight
    ? Math.min(ABS_FORM_HEIGHT_MM, Math.max(100, config.absFormHeightMM ?? ABS_FORM_HEIGHT_MM))
    : Math.min(PREF_FORM_HEIGHT_MM, Math.max(100, config.prefFormHeightMM ?? PREF_FORM_HEIGHT_MM));
  const formCapLabel = `${Math.round(effFormMaxW / 10)}×${Math.round(effFormMaxH / 10)} cm`;

  if (layoutDriver === 'rows-cols') {
    const tRows = Math.max(1, Math.min(20, Math.round(config.targetRows ?? 2)));
    const tCols = Math.max(1, Math.min(20, Math.round(config.targetCols ?? 2)));

    // Compute maximum valid layout within 102 x 70/72 cm production form envelope
    const maxFitRaw = evaluateBestLayoutForSheet(
      `max_${Math.round(effFormMaxW / 10)}x${Math.round(effFormMaxH / 10)}`,
      `Max ${formCapLabel} Form`,
      `Production Form (Max ${formCapLabel})`,
      effFormMaxW,
      effFormMaxH,
      false,
      profile,
      params,
      effectiveGutterMM,
      config,
      costConfig,
      companionProfile
    );
    if (maxFitRaw) {
      maxFitGrid = { cols: maxFitRaw.cols, rows: maxFitRaw.rows, totalUp: maxFitRaw.totalUp };
    }

    activeLayout = evaluateBestLayoutForSheet(
      `grid_${tCols}x${tRows}`,
      `${tCols}×${tRows} Montage`,
      `Production Form (Max ${formCapLabel})`,
      effFormMaxW,
      effFormMaxH,
      false,
      profile,
      params,
      effectiveGutterMM,
      config,
      costConfig,
      companionProfile,
      undefined,
      { cols: tCols, rows: tRows }
    );

    if (!activeLayout && maxFitRaw) {
      // Requested Cols x Rows exceeded max form bounds -> clamp tightly to max fitting layout
      clampedToMaxSheet = true;
      const regSidesF = config.regOffsetSides ?? { top: false, bottom: false, left: false, right: false };
      const mL = config.marginLeft + (regSidesF.left ? 3 : 0);
      const mR = config.marginRight + (regSidesF.right ? 3 : 0);
      const mT = config.marginTop + (regSidesF.top ? 3 : 0);
      const mG = config.marginGripper + (regSidesF.bottom ? 3 : 0);
      const tightW = Math.min(effFormMaxW, round2(maxFitRaw.blockW + mL + mR));
      const tightH = Math.min(effFormMaxH, round2(maxFitRaw.blockH + mT + mG));
      const shiftX = mL - maxFitRaw.blockOriginX;
      const shiftY = mG - maxFitRaw.blockOriginY;
      const refArea = Math.max(1, maxFitRaw.blockW * maxFitRaw.blockH);
      const trueUtil = round2(Math.min(100, ((maxFitRaw.totalUp * profile.netAreaMM2) / refArea) * 100));
      activeLayout = {
        ...maxFitRaw,
        id: `grid_${maxFitRaw.cols}x${maxFitRaw.rows}`,
        sheetName: `${maxFitRaw.cols}×${maxFitRaw.rows} Montage (${maxFitRaw.totalUp}-Up · Max ${formCapLabel})`,
        pressClass: `Production Form (Max ${formCapLabel})`,
        sheetW: tightW,
        sheetH: tightH,
        blockOriginX: round2(mL),
        blockOriginY: round2(mG),
        trueUtilizationPct: trueUtil,
        totalWastePct: round2(Math.max(0, 100 - trueUtil)),
        placements: maxFitRaw.placements.map((pl) => ({
          ...pl,
          x: round2(pl.x + shiftX),
          y: round2(pl.y + shiftY),
        })),
      };
    }
  } else if (config.sheetMode === 'custom') {
    // Force custom form to Landscape (W >= H, max 1020 × 700/720 mm)
    const rawW = Math.max(100, config.customSheetW);
    const rawH = Math.max(100, config.customSheetH);
    const cw = Math.min(effFormMaxW, Math.max(rawW, rawH));
    const ch = Math.min(effFormMaxH, Math.min(rawW, rawH));
    activeLayout = evaluateBestLayoutForSheet(
      'custom',
      `Custom ${(cw / 10).toFixed(1)} × ${(ch / 10).toFixed(1)} cm (Landscape)`,
      'Custom Sheet Size (Landscape)',
      cw,
      ch,
      false,
      profile,
      params,
      effectiveGutterMM,
      config,
      costConfig,
      companionProfile
    );
  } else {
    if (config.selectedSheetId) {
      const targetNorm = config.selectedSheetId.replace(/[_-][LP]$/, '');
      activeLayout =
        optimalOptions.find((o) => o.id === config.selectedSheetId || o.id.replace(/[_-][LP]$/, '') === targetNorm) ??
        null;
    }
    if (!activeLayout && optimalOptions.length > 0) {
      activeLayout = optimalOptions[0];
    }
  }

  let rules: RulePlacementSpec | null = null;
  let waste: WastePlanSpec | null = null;

  if (activeLayout) {
    const full = buildToolingAndWaste(
      activeLayout,
      profile,
      params,
      effectiveGutterMM,
      config,
      costConfig
    );
    rules = full.rules;
    waste = full.waste;
  }

  let layoutNotice: LayoutNotice | null = null;
  if (layoutDriver === 'rows-cols') {
    const rc = Math.max(1, Math.min(20, Math.round(config.targetCols ?? 2)));
    const rr = Math.max(1, Math.min(20, Math.round(config.targetRows ?? 2)));
    const appliedUp = activeLayout?.totalUp ?? 0;
    if (appliedUp !== rc * rr) {
      const gs = activeGateStats;
      const rej = gs?.rejected ?? 0;
      const reasonParts: string[] = [];
      if (rej > 0) {
        const names: Record<string, string> = {
          'cut-crossing': 'cut lines cross',
          'crease-through-neighbour': 'a crease runs through the neighbour blank',
          'area-overlap': 'blanks overlap (flap on flap / inside each other)',
          'coincident-blanks': 'blanks are stacked on the same position',
        };
        reasonParts.push(
          `${rej} layout candidate(s) were rejected because they overlap: ` +
            Object.entries(gs!.reasons).map(([k, v]) => `${names[k] ?? k} x${v}`).join(', ')
        );
      }
      if (clampedToMaxSheet) reasonParts.push('the requested Cols×Rows does not fit the maximum press form, so the largest layout that fits is shown instead');
      else if (appliedUp === 0) reasonParts.push('no overlap-free layout was found for this request');
      else reasonParts.push('no overlap-free layout with the requested count fits the form');
      layoutNotice = {
        requestedUp: rc * rr,
        requestedCols: rc,
        requestedRows: rr,
        appliedUp,
        appliedCols: activeLayout?.cols ?? 0,
        appliedRows: activeLayout?.rows ?? 0,
        overlapRejected: rej,
        overlapReasons: { ...(gs?.reasons ?? {}) },
        reason: reasonParts.join('; '),
      };
    }
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const formAvailW = effFormMaxW - (config.marginLeft ?? 5) - (config.marginRight ?? 5);
  const formAvailH = effFormMaxH - (config.marginTop ?? 5) - (config.marginGripper ?? 12);
  const blankExceedsForm =
    !(profile.w <= formAvailW + 0.1 && profile.h <= formAvailH + 0.1) &&
    !(profile.h <= formAvailW + 0.1 && profile.w <= formAvailH + 0.1);
  return {
    layoutNotice,
    oneUp: profile.oneUp,
    effectiveGutterMM,
    recommendedGutterMM,
    optimalOptions,
    activeLayout,
    rules,
    waste,
    centerLidComputed,
    clampedToMaxSheet,
    blankExceedsForm,
    maxFitGrid,
    overlapGate: activeGateStats ? { ...activeGateStats, reasons: { ...activeGateStats.reasons } } : undefined,
    computeTimeMs: round2(t1 - t0),
  };
  } finally {
    activePairClearCache = null;
    activePitchCache = null;
    activeSameDirCache = null;
    activeCompositePairCache = null;
    activeProfileRefA = null;
    activeProfileRefB = null;
    activeGateA = null;
    activeGateB = null;
    activeGateStats = null;
    activeGatePairCache = null;
  }
}

/**
 * Transform a 1-up GeometrySegment onto a placed blank instance on the press sheet.
 */
export function transformSegmentToSheet(
  seg: GeometrySegment,
  bounds: BoundingBox,
  inst: PlacedBlankInstance
): GeometrySegment {
  const bw = bounds.width;
  const bh = bounds.height;
  const mapPt = (p: Point) =>
    mapLocalPointToSheet(p.x - bounds.minX, p.y - bounds.minY, bw, bh, inst);

  if (seg.kind === 'line') {
    return {
      kind: 'line',
      type: seg.type,
      p1: mapPt(seg.p1),
      p2: mapPt(seg.p2),
    } as LineSeg;
  }

  const center = mapPt({ x: seg.cx, y: seg.cy });
  const rot = inst.rotationDeg;
  const normDeg = (deg: number) => ((deg % 360) + 360) % 360;
  const startAngleDeg = inst.flipY
    ? normDeg(-seg.startAngleDeg + rot)
    : normDeg(seg.startAngleDeg + rot);
  const endAngleDeg = inst.flipY
    ? normDeg(-seg.endAngleDeg + rot)
    : normDeg(seg.endAngleDeg + rot);
  return {
    kind: 'arc',
    type: seg.type,
    cx: center.x,
    cy: center.y,
    r: seg.r,
    startAngleDeg,
    endAngleDeg,
    ccw: inst.flipY ? !seg.ccw : seg.ccw,
    p1: mapPt(seg.p1),
    p2: mapPt(seg.p2),
  } as ArcSeg;
}

/**
 * Export clean Multi-Up Imposed Die Layout (ONLY Cut / Crease / GlueMarks — zero outer frames, pins, or sheet clutter) to DXF.
 */
export function exportImposedLayoutToDXF(
  computed: ComputedDieLine,
  analysis: ImpositionAnalysisResult
): string {
  const { activeLayout } = analysis;
  if (!activeLayout) return '';

  let blkMinX = Infinity;
  let blkMinY = Infinity;
  for (const inst of activeLayout.placements) {
    if (inst.x < blkMinX) blkMinX = inst.x;
    if (inst.y < blkMinY) blkMinY = inst.y;
  }
  const shiftX = Number.isFinite(blkMinX) ? -blkMinX : 0;
  const shiftY = Number.isFinite(blkMinY) ? -blkMinY : 0;

  const lines: string[] = [
    '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '70', '3',
    '0', 'LAYER', '2', 'CUT', '70', '0', '62', '1', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'CREASE', '70', '0', '62', '3', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'GLUE_MARK', '70', '0', '62', '30', '6', 'CONTINUOUS',
    '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];

  // Clean nested N-up blanks ONLY
  for (const inst of activeLayout.placements) {
    const blankSrc =
      inst.useCenterLidVariant && analysis.centerLidComputed
        ? analysis.centerLidComputed
        : computed;
    for (const poly of blankSrc.paths) {
      if (poly.type === 'reference') continue; // guide arcs are annotation, not die rule
      // which layers a line goes out on is segmentRules.ts's answer, not this exporter's. It used to be
      // a three-way test here, and a cut-crease fell through it onto the GLUE_MARK layer.
      const LAYER_NAME: Record<string, string> = { cut: 'CUT', crease: 'CREASE', glueMark: 'GLUE_MARK', reference: 'REFERENCE' };
      const layers = dxfLayersFor(poly.type).map((k) => LAYER_NAME[k]);
      for (const layer of layers)
      for (const seg of poly.segments) {
        const tSeg = transformSegmentToSheet(seg, blankSrc.bounds, inst);
        if (tSeg.kind === 'line') {
          lines.push(
            '0', 'LINE', '8', layer,
            '10', (tSeg.p1.x + shiftX).toFixed(4), '20', (tSeg.p1.y + shiftY).toFixed(4), '30', '0.0',
            '11', (tSeg.p2.x + shiftX).toFixed(4), '21', (tSeg.p2.y + shiftY).toFixed(4), '31', '0.0'
          );
        } else {
          const rawStart = tSeg.ccw ? tSeg.startAngleDeg : tSeg.endAngleDeg;
          const rawEnd = tSeg.ccw ? tSeg.endAngleDeg : tSeg.startAngleDeg;
          const startA = ((rawStart % 360) + 360) % 360;
          const endA = ((rawEnd % 360) + 360) % 360;
          lines.push(
            '0', 'ARC', '8', layer,
            '10', (tSeg.cx + shiftX).toFixed(4), '20', (tSeg.cy + shiftY).toFixed(4), '30', '0.0',
            '40', tSeg.r.toFixed(4),
            '50', startA.toFixed(4), '51', endA.toFixed(4)
          );
        }
      }
    }
  }

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
}

export interface IndependentPartImposition {
  label: 'Base' | 'Lid';
  partMode: 'base-only' | 'lid-only';
  partParams: DieLineParams;
  computed: ComputedDieLine;
  analysis: ImpositionAnalysisResult;
  targetQty: number;
  sheetsNeeded: number;
}

export interface IndependentTwoPieceImpositionResult {
  base: IndependentPartImposition | null;
  lid: IndependentPartImposition | null;
  baseComputed: ComputedDieLine | null;
  lidComputed: ComputedDieLine | null;
  baseAnalysis: ImpositionAnalysisResult | null;
  lidAnalysis: ImpositionAnalysisResult | null;
}

/**
 * Independent Base & Top/Lid Imposition for 2-piece boxes (tray-4-with-lid, tray-2pc-rollover).
 * Computes completely separate production forms with independent toggles, quantities, and orientations.
 */
export function computeIndependentTwoPieceImposition(
  params: DieLineParams,
  config: ImpositionConfig,
  costConfig: MaterialCostConfig
): IndependentTwoPieceImpositionResult {
  const isTwoPiece =
    params.boxType === 'tray-4-with-lid' ||
    params.boxType === 'tray-2pc-rollover' ||
    params.boxType === 'paper-cup' ||
    (params.boxType === 'tray-1-rollover' && !!params.trayRollLidPair);
  if (!isTwoPiece) {
    return {
      base: null,
      lid: null,
      baseComputed: null,
      lidComputed: null,
      baseAnalysis: null,
      lidAnalysis: null,
    };
  }

  const runPart = (
    label: 'Base' | 'Lid',
    partMode: 'base-only' | 'lid-only',
    enabled: boolean,
    targetQty: number,
    orient: 'auto' | '0' | '90'
  ): IndependentPartImposition | null => {
    if (!enabled) return null;
    const partParams: DieLineParams = { ...params, twoPiecePartMode: partMode };
    const comp = computeDieLine(partParams);
    const partConfig: ImpositionConfig = {
      ...config,
      layoutDriver: 'sheet',
      allowRotation90: orient !== '0',
    };
    const analysis = computeImpositionAnalysis(comp, partParams, partConfig, costConfig);
    const up = Math.max(1, analysis.activeLayout?.totalUp ?? 1);
    const safeQty = Math.max(1, Math.round(targetQty));
    return {
      label,
      partMode,
      partParams,
      computed: comp,
      analysis,
      targetQty: safeQty,
      sheetsNeeded: Math.ceil(safeQty / up),
    };
  };

  // Paper cup: Mido's rule - body (fan) alone OR bottom (disc) alone, never together.
  // Exactly one part is active; default (flags unset) is the body.
  const cupBaseOn =
    params.boxType === 'paper-cup'
      ? config.imposeBaseEnabled === true && config.imposeLidEnabled === false
      : config.imposeBaseEnabled !== false;
  const cupLidOn =
    params.boxType === 'paper-cup' ? !cupBaseOn : config.imposeLidEnabled !== false;
  const base = runPart(
    'Base',
    'base-only',
    cupBaseOn,
    config.imposeBaseQty ?? 1000,
    config.imposeBaseOrient ?? 'auto'
  );
  const lid = runPart(
    'Lid',
    'lid-only',
    cupLidOn,
    config.imposeLidQty ?? 1000,
    config.imposeLidOrient ?? 'auto'
  );

  return {
    base,
    lid,
    baseComputed: base?.computed ?? null,
    lidComputed: lid?.computed ?? null,
    baseAnalysis: base?.analysis ?? null,
    lidAnalysis: lid?.analysis ?? null,
  };
}

/**
 * Export clean Multi-Up Imposed Die Layout (Cut / Crease / GlueMarks + Representative Box #1 & 2x Overall Form Dimensions — zero paper sheet borders) to millimeter SVG.
 */
export function exportImposedLayoutToSVG(
  computed: ComputedDieLine,
  analysis: ImpositionAnalysisResult,
  showDimensions = true
): string {
  const { activeLayout } = analysis;
  if (!activeLayout) return '';

  let blkMinX = Infinity;
  let blkMaxX = -Infinity;
  let blkMinY = Infinity;
  let blkMaxY = -Infinity;
  for (const inst of activeLayout.placements) {
    if (inst.x < blkMinX) blkMinX = inst.x;
    if (inst.x + inst.width > blkMaxX) blkMaxX = inst.x + inst.width;
    if (inst.y < blkMinY) blkMinY = inst.y;
    if (inst.y + inst.height > blkMaxY) blkMaxY = inst.y + inst.height;
  }
  if (!Number.isFinite(blkMinX)) {
    blkMinX = 0;
    blkMaxX = activeLayout.blockW;
    blkMinY = 0;
    blkMaxY = activeLayout.blockH;
  }

  const blkW = Math.max(1, blkMaxX - blkMinX);
  const blkH = Math.max(1, blkMaxY - blkMinY);
  const pad = showDimensions ? 34 : 20;
  const vbW = blkW + pad * 2;
  const vbH = blkH + pad * 2;
  const toSvgX = (xMM: number) => xMM - blkMinX;
  const toSvgY = (yUp: number) => blkMaxY - yUp;

  const segToD = (seg: GeometrySegment, isFirst: boolean): string => {
    const x1 = toSvgX(seg.p1.x);
    const y1 = toSvgY(seg.p1.y);
    const x2 = toSvgX(seg.p2.x);
    const y2 = toSvgY(seg.p2.y);
    const prefix = isFirst ? `M ${x1.toFixed(3)} ${y1.toFixed(3)} ` : '';
    if (seg.kind === 'line') {
      return `${prefix}L ${x2.toFixed(3)} ${y2.toFixed(3)}`;
    }
    const sweep = seg.ccw ? 0 : 1;
    let delta = seg.ccw
      ? seg.endAngleDeg - seg.startAngleDeg
      : seg.startAngleDeg - seg.endAngleDeg;
    while (delta < 0) delta += 360;
    const largeArc = delta > 180 ? 1 : 0;
    return `${prefix}A ${seg.r.toFixed(3)} ${seg.r.toFixed(3)} 0 ${largeArc} ${sweep} ${x2.toFixed(3)} ${y2.toFixed(3)}`;
  };

  const cutPaths: string[] = [];
  const creasePaths: string[] = [];
  const gluePaths: string[] = [];

  for (const inst of activeLayout.placements) {
    const blankSrc =
      inst.useCenterLidVariant && analysis.centerLidComputed
        ? analysis.centerLidComputed
        : computed;
    for (const poly of blankSrc.paths) {
      if (poly.segments.length === 0) continue;
      const dStr = poly.segments
        .map((s, i) => segToD(transformSegmentToSheet(s, blankSrc.bounds, inst), i === 0))
        .join(' ');
      // a cut-crease is a knife and a fold: it is drawn in both the cut and the crease groups, the
      // same answer the DXF export gets from segmentRules.ts
      if (cutsLikeKnife(poly.type)) cutPaths.push(`<path d="${dStr}" />`);
      if (foldsLikeCrease(poly.type)) creasePaths.push(`<path d="${dStr}" />`);
      if (poly.type === 'glueMark') gluePaths.push(`<path d="${dStr}" />`);
    }
  }

  // Synchronized Imposition Dimensions:
  // 1) Representative carton #1 ONLY (normal internal font size = 5.3 mm ≈ 15 pt)
  // 2) Overall Imposition Form W × H measured from outermost dielines at EXACT 2× font size (10.6 mm ≈ 30 pt)
  const dimItems: string[] = [];
  if (showDimensions && activeLayout.placements.length > 0) {
    const internalFont = 5.3;
    const overallFont = internalFont * 2.0; // Exact 2× font size!

    // Representative carton #1
    const repInst = activeLayout.placements[0];
    const repSrc =
      repInst.useCenterLidVariant && analysis.centerLidComputed
        ? analysis.centerLidComputed
        : computed;
    for (const dm of repSrc.dimensions) {
      if (dm.isOverall || dm.isParamOnly) continue;
      const p1s = mapLocalPointToSheet(
        dm.p1.x - repSrc.bounds.minX,
        dm.p1.y - repSrc.bounds.minY,
        repSrc.bounds.width,
        repSrc.bounds.height,
        repInst
      );
      const p2s = mapLocalPointToSheet(
        dm.p2.x - repSrc.bounds.minX,
        dm.p2.y - repSrc.bounds.minY,
        repSrc.bounds.width,
        repSrc.bounds.height,
        repInst
      );
      const x1 = toSvgX(p1s.x);
      const y1 = toSvgY(p1s.y);
      const x2 = toSvgX(p2s.x);
      const y2 = toSvgY(p2s.y);
      const distMM = Math.hypot(dm.p2.x - dm.p1.x, dm.p2.y - dm.p1.y);
      if (distMM < 2.0) continue;
      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5;
      const isH = Math.abs(x2 - x1) >= Math.abs(y2 - y1);
      const lbl = fmtCm(distMM);
      dimItems.push(`<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke-width="0.35" />`);
      if (isH) {
        dimItems.push(`<text x="${mx.toFixed(2)}" y="${(my - 1.8).toFixed(2)}" font-size="${internalFont}" text-anchor="middle" fill="#1d4ed8" stroke="none">${lbl}</text>`);
      } else {
        dimItems.push(`<text x="${(mx - 1.8).toFixed(2)}" y="${my.toFixed(2)}" font-size="${internalFont}" text-anchor="middle" fill="#1d4ed8" stroke="none" transform="rotate(-90 ${(mx - 1.8).toFixed(2)} ${my.toFixed(2)})">${lbl}</text>`);
      }
    }

    // Overall Imposition Form Width (top) & Height (left) at 2× font size
    const topDimY = -12;
    dimItems.push(`<line x1="0" y1="0" x2="0" y2="${topDimY - 3}" stroke-width="0.35" />`);
    dimItems.push(`<line x1="${blkW.toFixed(2)}" y1="0" x2="${blkW.toFixed(2)}" y2="${topDimY - 3}" stroke-width="0.35" />`);
    dimItems.push(`<line x1="0" y1="${topDimY}" x2="${blkW.toFixed(2)}" y2="${topDimY}" stroke-width="0.6" />`);
    dimItems.push(`<text x="${(blkW * 0.5).toFixed(2)}" y="${(topDimY - 3.5).toFixed(2)}" font-size="${overallFont}" font-weight="700" text-anchor="middle" fill="#1e3a8a" stroke="none">${fmtCm(blkW)}</text>`);

    const leftDimX = -12;
    dimItems.push(`<line x1="0" y1="0" x2="${leftDimX - 3}" y2="0" stroke-width="0.35" />`);
    dimItems.push(`<line x1="0" y1="${blkH.toFixed(2)}" x2="${leftDimX - 3}" y2="${blkH.toFixed(2)}" stroke-width="0.35" />`);
    dimItems.push(`<line x1="${leftDimX}" y1="0" x2="${leftDimX}" y2="${blkH.toFixed(2)}" stroke-width="0.6" />`);
    dimItems.push(`<text x="${(leftDimX - 3.5).toFixed(2)}" y="${(blkH * 0.5).toFixed(2)}" font-size="${overallFont}" font-weight="700" text-anchor="middle" fill="#1e3a8a" stroke="none" transform="rotate(-90 ${(leftDimX - 3.5).toFixed(2)} ${(blkH * 0.5).toFixed(2)})">${fmtCm(blkH)}</text>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${vbW.toFixed(1)}mm" height="${vbH.toFixed(1)}mm" viewBox="${-pad} ${-pad} ${vbW.toFixed(2)} ${vbH.toFixed(2)}">
  <g id="Crease" fill="none" stroke="#16a34a" stroke-width="0.3528" stroke-linecap="round" stroke-linejoin="round">
    ${creasePaths.join('\n    ')}
  </g>
  <g id="GlueMarks" fill="none" stroke="#f59e0b" stroke-width="0.3528" stroke-linecap="round" stroke-linejoin="round">
    ${gluePaths.join('\n    ')}
  </g>
  <g id="Cut" fill="none" stroke="#dc2626" stroke-width="0.3528" stroke-linecap="round" stroke-linejoin="round">
    ${cutPaths.join('\n    ')}
  </g>
  ${dimItems.length > 0 ? `<g id="Dimensions" fill="none" stroke="#1d4ed8" font-family="Arial, Helvetica, sans-serif">\n    ${dimItems.join('\n    ')}\n  </g>` : ''}
</svg>`;
}
