import { splitCutAtBranchPoints } from './cutBranchPoints';
import {
  AngleCallout,
  ArcSeg,
  BasicBottomClosure,
  BasicTopClosure,
  BoxType,
  BurgerStyle,
  ComputedDieLine,
  CornerFlapAngleMode,
  DieLineParams,
  GeometrySegment,
  GlueMarkPlacementReport,
  HeelGlueMarksReport,
  HangerStyle,
  LinearDimension,
  LineSeg,
  MailerLidStyle,
  MailerWallScope,
  NoWingLidMode,
  PanelInfo,
  Point,
  PolyPath,
  SegmentType,
  SnapLockStyle,
  TuckLockStyle,
  TwoPiecePartMode,
  TwoPieceTrayStyle,
  ValidationWarning,
} from '../../types/dieline';
import { receivingLockDepth, receivingLockWidth, tongueHeight } from './receivingLock';
import { FLUTE_TYPES, FLUTE_HEIGHT_MM, fluteForBoard, glueFlapWidthForFlute, slotWidthForFlute, fluteAssumptionNote, type FluteType } from './flute';
import { glueCorrectionFor, CAD_STANDARDS, INDUSTRY_CONSTANTS } from '../../config/cadStandards';
import { getMachineLimits } from '../../config/machineLimits';
import { standardClasp, tuckLockPair, notchRadiusFor } from '../standards/claspStandard';
import type { LockPairDecl, LockPairKind } from './lockPairs';
import { burgerVentPlan } from '../standards/burgerVents';


export const DEG2RAD = Math.PI / 180;

/**
 * FAMILIES WHOSE TWO WALL HEIGHTS ARE THE INPUTS AND WHOSE H IS THEIR SUM.
 *
 * EngView's burger box has no H parameter at all: its height is TH + TPH + lid, two separate wall heights (our record of
 * the EngView library, 2026-12-15). Mido's answer when asked which model is right: "EngView is the reference." So for a
 * family listed here the base wall and the lid wall are each their own number and H is the total they add up to.
 *
 * The keys are OUR parameter names, not EngView's codes: TPH is already the buffer-wall tray's top-panel height in this
 * tree, so reusing that code for a burger lid wall would give one name two meanings.
 *
 * Not listed here yet: the other 30 families keep H as a typed input. That is a decision to migrate family by family on
 * his word, not a finding that they do not need it.
 */
const TWO_WALL_FAMILIES: Record<string, { baseKey: string; lidKey: string }> = {
  'burger-clamshell-lock': { baseKey: 'burgerBaseWallHeight', lidKey: 'burgerLidHeight' },
  'burger-clamshell-glued': { baseKey: 'burgerBaseWallHeight', lidKey: 'burgerLidHeight' },
  'burger-arched-front': { baseKey: 'burgerBaseWallHeight', lidKey: 'burgerLidHeight' },
  'burger-hook-window': { baseKey: 'burgerBaseWallHeight', lidKey: 'burgerLidHeight' },
};

/**
 * THE LID WALL'S DEFAULT, IN ONE PLACE: H/2.
 *
 * The reference splits in half and it is not our choice: EngView's F40.71 carries four parameters - A, B, TPH, BAng -
 * with ONE wall height TPH driving both halves, so its split is 50/50 by construction; measured off its 2D at defaults,
 * floors 40.1 mm, each wall 9.94 mm, closed height 2 x TPH = 20 mm with the seam at the half. ECMA draws F40.71 the same
 * way (A, B, a, b only, walls identical), and four published generators that draw his construction are all at half.
 * The two-height MODEL stays - his own big burger, Luxe and Base/Cover have unequal walls - but a NEW box starts at half.
 * The panel reads this same function, so the number on screen and the number drawn cannot diverge.
 */
export function defaultBurgerLidWallMM(H: number): number {
  return H / 2;
}

function resolveTwoWallHeights(
  raw: DieLineParams,
  Htyped: number
): { base: number; lid: number; total: number; lidOverBase: number; lidOverBaseDepth: number } | null {
  const fam = TWO_WALL_FAMILIES[String(raw.boxType ?? '')];
  if (!fam) return null;
  const anyRaw = raw as any;
  const lidGiven = Number.isFinite(Number(anyRaw[fam.lidKey])) && anyRaw[fam.lidKey] !== undefined;
  const baseGiven = Number.isFinite(Number(anyRaw[fam.baseKey])) && anyRaw[fam.baseKey] !== undefined;
  // THE LID DEFAULT IS A CAP, NOT A FIXED VALUE: min(36, H/2). 36 IS OURS and so is the cap - neither comes from a
  // standard, and a later reader must not read this as one. The cap applies ONLY when the user has not set the wall: a
  // value the user typed is used exactly as typed, even when it is taller than half the box, and the field says so. If the
  // cap is ever applied to a typed value, the silent clamp is back under a new name.
  const lid = Math.max(4, lidGiven ? Number(anyRaw[fam.lidKey]) : defaultBurgerLidWallMM(Htyped));
  // The base is what the typed H leaves after the lid, so every size that was drawn before opens exactly as it did.
  const base = Math.max(4, baseGiven ? Number(anyRaw[fam.baseKey]) : Htyped - lid);
  // THE LID-OVER-BASE CLEARANCE (his rule, 2026-12-23): the closure follows the lid against the base - a lid larger than
  // the base closes on the outside, a lid smaller closes inward. Our burger draws one size for both halves, so the relation
  // could not be expressed at all until this input existed. Default 0 = both halves the same, which is every drawing we
  // have made so far; positive = lid larger (outward), negative = lid smaller (inward). The only file measurement we hold is
  // negative: /downloads/burger box-c18d44d0.evd, TopW 106 against A 110, so that box is -4.00 mm.
  const lidOverBase = Number.isFinite(Number(anyRaw.burgerLidOverBaseMM)) ? Number(anyRaw.burgerLidOverBaseMM) : 0;
  // The second offset, on the depth. His answer of 2026-12-23 is two fields, not one: his file's lid is 4.00 narrower
  // AND 1.00 shallower than its base, and a single number cannot say both.
  const lidOverBaseDepth = Number.isFinite(Number(anyRaw.burgerLidOverBaseDepthMM)) ? Number(anyRaw.burgerLidOverBaseDepthMM) : 0;
  return { base, lid, total: Math.round((base + lid) * 2) / 2, lidOverBase, lidOverBaseDepth };
}
export const RAD2DEG = 180 / Math.PI;

export function roundHalf(val: number): number {
  return Math.round(val * 2) / 2;
}

/**
 * MIGRATION ONLY. The snap-lock SNT used to be computed as min(10, max(3, 0.4*B)) whenever snapLockExtAuto was
 * on. Mido settled it on Dec 10: SNT is a typed value with a default of 1 cm and there is no automatic
 * calculation at all. This function survives for exactly one purpose: freezing the value an old project drew,
 * once, when it is opened, so nothing jumps. It must never be called while drawing.
 */
export function legacyAutoSnapExt(sideB: number): number {
  return Math.min(10, Math.max(3, roundHalf(sideB * 0.4)));
}

/**
 * The one geometric ceiling on the snap-lock tongue extension, and the only number here that is derived:
 * the flap body is B/2 deep (tubeSideB / 2 with tubeSideB = B) and the far wall's inner face sits d inside
 * the box, so the flap plus its tongue must stay 1 mm short of that face:
 *   B/2 + SNT <= B - d - 1   =>   SNT <= B/2 - d - 1.
 * Deliberately not rounded: callers compare against it exactly, and a 0.5 mm rounding here would move the
 * threshold of the validator that uses it.
 */
export function snapLockExtCeiling(sideB: number, caliper: number): number {
  return sideB * 0.5 - caliper - 1;
}

/**
 * 0.5 mm (0.05 cm) ceiling rounding rule for manufacturing / montage dimensions:
 * Always rounds UP to the nearest 0.5 mm (e.g. 709.1 mm -> 709.5 mm = 70.95 cm,
 * 909.3 mm -> 909.5 mm = 90.95 cm, 703.8 mm -> 704.0 mm = 70.40 cm).
 */
export function ceilHalfMM(mmVal: number): number {
  if (!isFinite(mmVal)) return 0;
  return Math.ceil(mmVal * 2 - 1e-6) / 2;
}

export function fmtCm(mmVal: number): string {
  const roundedMm = ceilHalfMM(mmVal);
  const cmVal = roundedMm / 10;
  const fixed = cmVal.toFixed(2).replace(/\.00$/, '');
  return `${fixed} cm`;
}

export const ALL_TUCK_LOCK_STYLES: TuckLockStyle[] = [
  'pocket-thumb-lock',
  'barbed-trapezoid-lock',
  'twin-v-slit-lock',
  'standard-tuck-lock',
];

/**
 * Universal Cross-Box Lock Compatibility Registry.
 * Returns the list of TuckLockStyle mechanisms structurally compatible with the given box type & closure.
 * Automatically disables locks on incompatible open/sleeve/bag/cup/dedicated-clamshell templates.
 */
export function getCompatibleTuckLocks(
  boxType: BoxType,
  burgerStyle?: BurgerStyle,
  basicTopClosure?: BasicTopClosure
): TuckLockStyle[] {
  if (
    boxType === 'tuck-end' ||
    boxType === 'snap-lock' ||
    boxType === 'crash-lock' ||
    boxType === 'tray-6-double-lid' ||
    boxType === 'tray-hinged-slit' ||
    boxType === 'display-box' ||
    boxType === 'burger-clamshell-glued'
  ) {
    return ALL_TUCK_LOCK_STYLES;
  }
  if (boxType === 'basic' && basicTopClosure === 'tuck') {
    return ALL_TUCK_LOCK_STYLES;
  }
  if (
    boxType === 'burger-clamshell-lock' &&
    (burgerStyle === 'glued-4c' || burgerStyle === 'clamshell-front-tuck')
  ) {
    return ALL_TUCK_LOCK_STYLES;
  }
  return [];
}

export function normalizeDimLabelToCm(label: string): string {
  // Convert any "(Code) 145.5 mm" or "Overall 260 mm" to pure "14.55 cm" / "26 cm" (0.5 mm ceiling rule)
  const mMm = label.match(/(-?\d+(?:\.\d+)?)\s*mm\b/i);
  if (mMm) {
    return fmtCm(parseFloat(mMm[1]));
  }
  const mCm = label.match(/(-?\d+(?:\.\d+)?)\s*cm\b/i);
  if (mCm) {
    return fmtCm(parseFloat(mCm[1]) * 10);
  }
  return label;
}

export function isCorrugatedStyle(_boxType: BoxType, _lidStyle?: string): boolean {
  // simple-carton draws on both 0.5 mm folding carton stock and corrugated stock (Item 11).
  return false;
}

export function supportsCorrugated(boxType: BoxType): boolean {
  return (
    boxType !== 'paper-bag' &&
    boxType !== 'fries-packet' &&
    boxType !== 'paper-cup'
  );
}

/**
 * Values the engine changed before drawing, keyed by parameter.
 *
 * The engine clamps about thirty inputs so the geometry stays buildable. Until now that happened in
 * silence: the field kept showing what he typed and the drawing used something else. This map is the
 * record of every such change for the most recent compute, so the field can say what it did, and so a
 * check can compare what was asked for against what was drawn.
 */
export const clampNotesByKey = new Map<string, { from: number; to: number }>();

/**
 * The same record, published for the fields to read. The sidebar writes it from the computed result on
 * every render, so a field always shows the clamp that belongs to the drawing on screen.
 */
export let currentClampNotes: Record<string, { from: number; to: number }> = {};
export function setCurrentClampNotes(list: Array<{ key: string; from: number; to: number }> | undefined): void {
  const next: Record<string, { from: number; to: number }> = {};
  for (const c of list ?? []) next[c.key] = { from: c.from, to: c.to };
  currentClampNotes = next;
}

/**
 * Notes about a field that are not clamps: the value was drawn exactly as typed, and something about the
 * geometry it produced is worth saying at the field. The relief's floating fold end is the first one. Same
 * channel shape as the clamp notes, so a field shows whichever belongs to the drawing on screen.
 */
export let currentFieldNotes: Record<string, string> = {};
export function setCurrentFieldNotes(next: Record<string, string> | undefined): void {
  currentFieldNotes = next ?? {};
}

/**
 * The crash-lock relief against the diagonal fold it sits next to: one decision, in one place.
 *
 * Two emitters build this relief - the shared one below, and the tube-carton handler's own copy - and the
 * decision had drifted between them: the shared copy said the fold's end dangles, the handler's copy drew
 * the same geometry and said nothing, so the note only ever appeared on the one box that uses the shared
 * copy. Both now ask this function, so the geometry and the sentence cannot separate again.
 *
 * The rule: if the vertical cut at the relief gap passes the diagonal fold, the cut stops on the fold and
 * the leg moves down with it; if the fold then ends short of the relief by more than the knife clearance,
 * the fold dangles over the notch and the field says so.
 */
export const CRASH_RELIEF_FOLD_END_NOTE =
  'The diagonal fold ends 3 mm clear of the relief, so the fold stops short of the notch.';

export function crashReliefAtFold(args: {
  xCut: number;
  foldA: { x: number; y: number };
  foldB: { x: number; y: number };
  reliefTopY: number;
  foldEndY: number;
}): { cutStopsOnFold: boolean; reliefTop: number; note: string | null } {
  const { xCut, foldA, foldB, reliefTopY, foldEndY } = args;
  const dx = foldB.x - foldA.x;
  const insideFoldSpan =
    Math.abs(dx) > 1e-9 && xCut > Math.min(foldA.x, foldB.x) + 1e-6 && xCut < Math.max(foldA.x, foldB.x) - 1e-6;
  const foldYAtCut = insideFoldSpan ? foldA.y + ((foldB.y - foldA.y) * (xCut - foldA.x)) / dx : null;
  const cutStopsOnFold = foldYAtCut !== null && foldYAtCut < reliefTopY - 1e-6;
  const reliefTop = cutStopsOnFold
    ? Math.min(foldYAtCut as number, foldEndY - CAD_STANDARDS.CRASH_RELIEF_KNIFE_CLEARANCE_MM)
    : reliefTopY;
  const note =
    cutStopsOnFold && (foldYAtCut as number) < foldEndY - CAD_STANDARDS.CRASH_RELIEF_KNIFE_CLEARANCE_MM - 0.01
      ? CRASH_RELIEF_FOLD_END_NOTE
      : null;
  return { cutStopsOnFold, reliefTop, note };
}

export const DEFAULT_PARAMS: DieLineParams = {
  boxType: 'crash-lock',
  tuckStyle: 'reverse',
  A: 100,
  B: 70,
  H: 150,
  d: 0.5,
  lidPosition: 'left',
  mirrorHorizontally: false,
  showTuckLock: false,
  displayDispenser: false,
  tuckLockStyle: 'standard-tuck-lock',
  tuckLockWidth: 20,
  tuckLockHeightAuto: true,
  TTH: 15,
  tuckLockNotchAuto: true,
  TCR2: 6,
  GLC: 0.5,
  UL: true,
  LSC: 0.5,
  PHAuto: true,
  PH: 68.5,
  TEH: 12,
  cupDiscFactor: 0.909,
  cupRimArcPct: 11.0,
  cupBottomArcPct: 2.6,
  TERAuto: true,
  DFCAuto: true,
  tuckLockWidthAuto: false, // off: the base is the 20 mm tuckLockWidth above
  TER: 17,
  TCRAuto: true,
  TCRCustom: 17,
  TCSAuto: true,
  TCSCustom: 90,
  tuckCornerMode: 'fillet',
  TEC: 0.5,
  SLO: CAD_STANDARDS.TUCK_SLIT_OFFSET_SLO_MM,
  SLD: CAD_STANDARDS.TUCK_SLIT_DEPTH_SLD_MM,
  SLLAuto: true,
  SLL: CAD_STANDARDS.TUCK_SLIT_LENGTH_SLL_MM,
  DFHAuto: true,
  DFH: 42,
  Z: CAD_STANDARDS.DUST_STRAIGHT_Z_MM,
  ZZ: CAD_STANDARDS.DUST_CHAMFER_ZZ_MM,
  beta: CAD_STANDARDS.DUST_OUTER_TAPER_BETA_DEG,
  DxZY: CAD_STANDARDS.DUST_RELIEF_DX_MM,
  DyZY: CAD_STANDARDS.DUST_RELIEF_DY_MM,
  ZX: CAD_STANDARDS.DUST_TOP_INSET_ZX_MM,
  DFC: 1.0,
  singleKnifeDustSeamAuto: true,
  singleKnifeDustSeam: false,
  GL: CAD_STANDARDS.GLUE_FLAP_DEFAULT_WIDTH_MM,
  GLA: CAD_STANDARDS.GLUE_TOP_ANGLE_DEG,
  GLA1: CAD_STANDARDS.GLUE_BOT_ANGLE_AUTO_DEG,
  CB: CAD_STANDARDS.CRASH_CB_RISER_MM, // Vertical hook height (4 mm); 45-deg chamfer = SNT - CB
  SNT: CAD_STANDARDS.CRASH_SNT_DEFAULT_MM,
  ExtAuto: true,
  Ext: CAD_STANDARDS.CRASH_SNT_DEFAULT_MM,
  CLPA: CAD_STANDARDS.CRASH_MAIN_ANGLE_DEG,
  CLFA: CAD_STANDARDS.CRASH_SIDE_LEFT_ANGLE_DEG,
  crashSideRightAngle: CAD_STANDARDS.CRASH_SIDE_RIGHT_ANGLE_DEG,
  crashRightGap: CAD_STANDARDS.CRASH_RIGHT_GAP_MM,
  crashRightZAP: CAD_STANDARDS.CRASH_RIGHT_ZAP_MM,
  crashRightVAPAuto: true,
  crashRightVAP: CAD_STANDARDS.CRASH_RIGHT_VAP_MM,
  STEPs: 0, // off: the stepped shelf is an option (his words: ممكن نعمله كأوبشن بس مش هيبقى أساسي)
  // C-284 (2026-12-19) measured all 182 of his .evd files and found not one with a joined alternating short 45-degree
  // run of three or more pieces: his crash-lock diagonal is a single cut - 42.43 mm as one entity (L41) in
  // 3C-CrashLock-bc5161e2, 50.00 mm as one entity (L7) in 3 Corners-907ee06a. On that measurement the flag was off.
  //
  // IT IS ON NOW, BY HIS DECISION (Mido, 2026-12-20, through main): "المفروض يبقى في الشريط ومفعل افتراضيًا، أول ما
  // بختار الكراش لوك بيظهر في الشريط ويتفعل افتراضيًا." The switch lives in the DISPLAY strip under the canvas and
  // starts ticked, so a crash-lock box draws the alternating cut/crease on its two diagonals until he unticks it. The
  // flag only reaches the crash-lock diagonals; every other family ignores it. Stated, not done silently: the drawing
  // this makes now differs on the diagonal from every one of his 182 files, which is the opposite of C-284's finding,
  // and that is his call to make, not ours.
  // THE BASE DIAGONAL IS ONE CONTINUOUS CREASE (main, 2026-12-24, after Mido pointed at the dashed line three times).
  // It was true - a score/knife perforation along the crash-lock base diagonal - with no reference behind it, and a
  // dashed diagonal is not what a crash-lock base looks like. One crease, no dashes.
  diagCutCrease: false,
  diagPerfLength: CAD_STANDARDS.CRASH_DIAG_PERF_PITCH_MM,
  snapLockStyle: 'standard',
  snapLockExt: 10,
  snapTongueWidthAuto: true,
  snapTongueWidth: 48,
  snapCornerRadius: 6,
  snapHookDropAuto: true,
  snapHookDrop: 24.5,
  snapHookAngle: 66,
  snap45CornersAuto: true,
  snap45Corners: false,
  snap45SizeAuto: true,
  snap45Size: 1.5,
  basicTopClosure: 'open',
  basicBottomClosure: 'open',
  rscFlapAuto: true,
  FH: 35,
  rscSlotGapAuto: true,
  SW: 3.0,
  basicFlapStepAuto: true,
  basicFlapStep: 0.5,
  DxT1: 1.5,
  DyT1: 4,
  carryHandleHeightAuto: true,
  TFH: 31.5,
  carryHandleTopH: 26,
  CHHH: 16,
  carryHandleGableAuto: true,
  carryHandleGableH: 33.5,
  trayCornerLocks: false,
  trayCornerChamfer: 0,
  trayTwoWalls: false,
  trayFourWalls: false,
  trayTwoPieceStyle: '4c-standard',
  trayWallLockCount: 2,
  trayWallLockCountB: 2,
  trayWallTabWidth: 30,
  trayWallLockMargin: 20,
  trayWallTabHeight: 3,
  trayWallTabTaper: 1,
  trayDoubleCreaseAuto: true,
  DC: 0,
  trayLidAllowanceAuto: true,
  trayLidAllowance: 2,
  concertinaEnabled: false,
  concertinaCompartments: 12,
  concertinaOrientation: 'across',
  dividerEnabled: false,
  dividerCellsL: 3,
  dividerCellsW: 2,
  dividerSlotWidth: 0,
  DH: 0,
  LG: 1,
  trayLidInsideLayers: 2,
  trayBaseInsideLayers: 0,
  trayLidHeightAuto: true,
  LH: 30,
  DxT: 2,
  DyT: 2,
  DxFB1: 10,
  DxT2: 2,
  DyT2: 2,
  trayDxFB2Auto: true,
  trayDxFB2: 2,
  trayDxTB: 0,
  trayFPHAuto: true,
  trayFPH: 25,
  DxFT: 2,
  trayLCI: 15,
  trayFrontDoubleWall: false,
  trayMailerWallScope: 'sides',
  trayMailerLidStyle: 'clean',
  trayRollRimWidth: 15,
  trayRollFlangeWidth: 14,
  trayRollEarLength: 0,
  trayRollEarDepth: 10,
  trayRollCornerR: 15,
  trayRollChamfer: 1.5,
  trayRollLidPair: false,
  trayRollSlitLock: false,
  trayRollHingedLid: false,
  trayRollSquareCorners: false,
  trayRollSlitOnly: false,
  trayTaper: false,
  trayTaperH: 39.85,
  trayTaperSlantA: 43.58,
  trayTaperSlantB: 44.14,
  trayTaperReturnA: 39,
  trayTaperReturnB: 39.5,
  trayTaperFootW: 10,
  trayTaperFootH: 10,
  trayTaperInset: 2,
  triA1: 60,
  triA2: 60,
  triLidWall: 20,
  // THE LOCK IS THE STANDARD 20 x 15 (Mido, 2026-12-24, through main): width 20 mm, depth 15 mm, and the depth is
  // the width less 5. It was 14.5 x 9, which is neither the standard nor a derived value - it was a number nobody
  // could cite. The tab is built along the flap edge with the outward normal, so it already sits outside the edge
  // only and rotates with the edge; only its two sizes were wrong.
  triHookTabW: 20,
  triHookTabH: 15,
  triBackEarH: 14,
  triApexTabW: 4.7,
  triLidTabW: 8,
  triLidTabDepth: 10,
  trayRollTongueInset: 1.5,
  trayRollTongueExtra: 0,
  trayRollAFlangeExtra: 0.5,
  trayRollLidClearance: 5,
  trayRollLidHeight: 40,
  trayMailerNoWingOption: 'none',
  trayMailerCarrySlot: false,
  trayLidShallow5mm: false,
  trayMailerFlapAuto: true,
  trayMailerFlapLen: 30,
  trayMailerSideFlapAuto: true,
  trayMailerSideFlapW: 29.5,
  trayMailerClosingFlapAuto: true,
  trayMailerClosingFlapH: 29.5,
  trayBaseOverhangAuto: true,
  trayBaseOverhang: 0,
  lidWingBottomTaper: 8,
  lidWingTopTaper: 8,
  lidWingCornerR: 10,
  lidTopFlapTaper: 6,
  lidTopFlapCornerR: 12,
  friesGussetD: 40,
  friesCamberE: 28.5,
  cupCount: 2,
  cupAutoSize: true,
  cupDiameter: 75,
  cupTabCount: 8,
  cupTabLength: 8,
  cupCellSpacing: 20,
  burgerStyle: 'front-hook-lock',
  twoPiecePartMode: 'both',
  showTrayDustLip: false,
  trayDustLipWidth: CAD_STANDARDS.TRAY_DUST_LIP_DEFAULT_MM,
  trayOverrideAutoOrient: false,
  cornerFlapAngleAuto: true,
  cornerFlapAngleMode: 'square-0',
  srpFrontHeight: 42,
  showVentHoles: false,
  lockOnWideSide: true,
  trayHingedHasLid: true,
  showHingedSlitDustFlaps: true,
  trayHingedNoWingMode: 'none',
  showThumbNotch: false,
  TCR: 8,
  showBleed: false,
  bleedAuto: true,
  bleedOffsetMM: 2.0,
  includeGlueInBleed: false,
  showParamDims: false,
  showHanger: false,
  hangerStyle: 'euro',
  hangerHeight: 28,
  hangerExtraLip: CAD_STANDARDS.HANGER_EXTRA_LIP_DEFAULT_MM,
  hangerCornerR: 4,
  HHW: 25,
  hangerSlotHeight: 4,
  hangerCircleD: 8,
  hangerCurveLeft: 0,
  hangerCurveRight: 0,
  hangerNeckR: 4,
  hangerTopClearance: 6,
  OS: 0.5,
  PW: 40,
  bagPW1Auto: true,
  PW1: 100,
  bagGLAuto: true,
  bagGL: 30,
  bagCR: 2.5,
  bagOS: 1,
  bagDistAuto: true,
  bagDist: 100,
  showDimensions: false,
  showGlueMarks: true,
  crashHeelBondRegion: 'whole-triangle' as 'footprint' | 'whole-triangle',
  crashHeelMarkStartLine: 'panel-crease' as 'panel-crease' | 'diagonal-crease',
  glueMarkSpacing: 10,
  glueMarkClearance: 3,
  glueFlapEndMargin: 10,
  illustratorShowDialog: true,
};

export function pt(x: number, y: number): Point {
  return { x, y };
}

export function line(type: SegmentType, p1: Point, p2: Point): LineSeg {
  return { kind: 'line', type, p1, p2 };
}

export function polylineToSegments(type: SegmentType, points: Point[]): LineSeg[] {
  const segs: LineSeg[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-6) {
      segs.push(line(type, a, b));
    }
  }
  return segs;
}

export function measureVectorAngleDeg(from: Point, to: Point): number {
  let deg = Math.atan2(to.y - from.y, to.x - from.x) * RAD2DEG;
  if (deg < 0) deg += 360;
  return deg;
}

export function angleBetweenRaysDeg(vertex: Point, rayAEnd: Point, rayBEnd: Point): number {
  const ux = rayAEnd.x - vertex.x;
  const uy = rayAEnd.y - vertex.y;
  const vx = rayBEnd.x - vertex.x;
  const vy = rayBEnd.y - vertex.y;
  const mag = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  if (mag < 1e-9) return 0;
  const cosVal = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / mag));
  return Math.acos(cosVal) * RAD2DEG;
}

/**
 * Splits any 2D line segment (e.g. the 45° crash-lock diagonal) into alternating
 * Crease (Green) and Cut (Red) segments: Green -> Red -> Green -> Red -> ... -> Green.
 */
/**
 * PERFORATION - one path of type 'perf', alternating score and knife, FIRST AND LAST A SCORE.
 *
 * Mido, 2026-12-24 (voice, through main), recorded as Addenda 72 and 73 of the register:
 *   "first thing on the line is a score, last thing on the line is a score, so the paper stays held. The rest in the
 *    middle score-knife-score-knife. Even if it costs a little length - the 10 becomes 3-and-a-bit, or 2.7, 2.8 - but
 *    best it is 3 mm or more, but it does not reach 4."
 *
 * HARD RULES (his, not negotiable): the first segment is a SCORE, the last segment is a SCORE, and a line never starts
 * or ends with a knife - if it does, the paper is not held.
 * SOFT RULES (his practice, never red): target 3 mm per segment, the range is 3 up to but not including 4, and when the
 * length does not divide into that range the real lengths are stated in plain words instead of being adjusted silently.
 *
 * THE FIT. n = the largest odd count whose segment is still at least the target (floor(len / target), forced odd), so
 * every segment lands at or just above 3 mm and never below it - the paper is always held. If that puts a segment at
 * 4 mm or over (a short line, e.g. 12 mm), the range cannot be met and the note says the real length; the fitter does
 * not shrink a segment below 3 mm to force the range. Below three segments (score + knife + score) there is no
 * perforation at all: the line is drawn as a plain crease and the note says it is too short.
 *
 * WHAT IT REPLACES. The old fitter divided the line into EQUAL pieces of len/count with count = round(len / max(4, t))
 * and typed them 'crease'/'cut' as separate paths, so (a) a segment could come out at 4.0 mm or at 2.4 mm, both outside
 * his range, (b) a line of 10 mm or less silently became a single crease with no word about it, and (c) nothing was a
 * perforation type, so the screen drew a solid green/red sequence where a dashed perforation belongs.
 */
export interface PerforationFit {
  /** One 'perf' path carrying the alternating segments, or a single crease when the line cannot be perforated. */
  paths: PolyPath[];
  /** The real length of every segment, in order, mm. */
  segmentMM: number[];
  /** The line is shorter than score + knife + score at the target length. */
  tooShort: boolean;
  /** Every segment sits inside [target, 4). */
  inRange: boolean;
  /** Plain words for the screen when the fit is not in range; null when it is. */
  note: string | null;
}

/** His range: 3 mm or more, and it does not reach 4. The target is his 3, the ceiling his "does not reach 4". */
export const PERF_SEGMENT_MIN_MM = 3;
export const PERF_SEGMENT_MAX_MM = 4;

export function fitPerforation(
  p1: Point,
  p2: Point,
  targetSegLen: number = PERF_SEGMENT_MIN_MM
): PerforationFit {
  const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const target = Math.max(0.5, targetSegLen || PERF_SEGMENT_MIN_MM);
  const plain: PolyPath[] = [{ type: 'crease', segments: [line('crease', p1, p2)] }];
  if (len < target * 3) {
    return {
      paths: plain,
      segmentMM: [len],
      tooShort: true,
      inRange: false,
      note: `The line is ${len.toFixed(2)} mm: too short for a perforation, which needs at least ${(target * 3).toFixed(2)} mm for a score, a knife and a score.`,
    };
  }
  let n = Math.floor(len / target);
  if (n % 2 === 0) n -= 1;                      // odd: score first and score last
  if (n < 3) n = 3;
  const seg = len / n;
  const inRange = seg >= target - 1e-9 && seg < PERF_SEGMENT_MAX_MM;
  const segments: GeometrySegment[] = [];
  const segmentMM: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = i / n;
    const t1 = (i + 1) / n;
    const sp = pt(p1.x + (p2.x - p1.x) * t0, p1.y + (p2.y - p1.y) * t0);
    const ep = pt(p1.x + (p2.x - p1.x) * t1, p1.y + (p2.y - p1.y) * t1);
    const segType: SegmentType = i % 2 === 0 ? 'crease' : 'cut';   // first and last are scores, by construction
    segments.push(line(segType, sp, ep));
    segmentMM.push(seg);
  }
  return {
    paths: [{ type: 'perf', segments }],
    segmentMM,
    tooShort: false,
    inRange,
    note: inRange
      ? null
      : `The line is ${len.toFixed(2)} mm: it does not divide into ${target} mm or more and under ${PERF_SEGMENT_MAX_MM} mm, so the real segments are ${seg.toFixed(2)} mm each.`,
  };
}

/**
 * The call sites' entry point. Off returns the plain crease it always did; on returns the fitted perforation path.
 */
export function buildPerforatedLinePaths(
  p1: Point,
  p2: Point,
  enabled: boolean,
  targetSegLen: number
): PolyPath[] {
  if (!enabled) return [{ type: 'crease', segments: [line('crease', p1, p2)] }];
  return fitPerforation(p1, p2, targetSegLen).paths;
}


/**
 * Where a clamp sits on the box, in his words, and one sentence shape for all of them:
 *
 *     <place>: set 500 mm, the drawing uses 45 mm - the most this panel takes.
 *
 * The direction of the clamp says which limit it is: a value that comes back smaller was too big for the panel
 * or the cell it sits in, and a value that comes back larger was below the smallest the process can make.
 */
const CLAMP_PLACES: Record<string, string> = {
  TCR: 'thumb notch on the lid',
  lidWingBottomTaper: 'lid wing, bottom edge',
  lidWingTopTaper: 'lid wing, top edge',
  lidTopFlapTaper: 'lid top flap',
  trayWallLockCount: 'wall locks',
  trayWallLockCountB: 'wall locks on the other wall',
  trayWallTabWidth: 'wall lock tab',
  trayWallLockMargin: 'wall lock edge margin',
  trayWallTabHeight: 'wall lock tab',
  trayWallTabTaper: 'wall lock tab taper',
  PW1: 'bag panel width',
  bagGL: 'bag glue flap',
  friesGussetD: 'gusset depth',
  friesCamberE: 'camber',
};
/** A count is a count: it says "6 locks", never "6 mm". */
const CLAMP_COUNTS = new Set(['trayWallLockCount', 'trayWallLockCountB']);

/**
 * One short line, place first, each number once, the reason once:
 *
 *     The gusset depth: you set 500 mm, the drawing uses 90 mm, the most this panel takes.
 *     The wall locks: you set 500, the drawing uses 6 locks, the most this wall takes.
 *
 * The parameter key stays out of it: that is for us, not for him. The strip's own label already says the value was
 * adjusted, so the sentence does not say it a second time.
 */
export function clampSentence(key: string, from: number, to: number): string {
  const place = CLAMP_PLACES[key] ?? 'this value';
  const isCount = CLAMP_COUNTS.has(key);
  const unit = isCount ? '' : ' mm';
  const f = Number(from.toFixed(2));
  const t = Number(to.toFixed(2));
  const used = isCount ? `${t} ${t === 1 ? 'lock' : 'locks'}` : `${t}${unit}`;
  const why =
    key === 'trayWallLockMargin' && to > from
      ? 'the minimum you set'
      : to > from
        ? 'the smallest this part can be and still be made'
        : isCount
          ? 'the most this wall takes'
          : 'the most this panel takes';
  return `The ${place}: you set ${f}${unit}, the drawing uses ${used}, ${why}.`;
}

/**
 * THE ONE MEASURE OF A DRAWING'S EXTENT (2026-12-15). A build's bounds used to be taken inside finalizeResult, and
 * families that emit a feature after they call it left that feature out: crash-lock with its tuck lock on drew
 * 351.50 x 279.00 and reported 351.50 x 276.00, and bounds is what the displayed blank size, the PDF page/trim/bleed
 * boxes and the DXF extents are all built from. So the measurement lives here, finalizeResult uses it, and
 * computeDieLine measures again once every path is in - the last measurement wins, whatever order a family emitted in.
 * Arcs contribute their true extremes, never a chord.
 */
export function measurePathsBounds(paths: PolyPath[]): {
  minX: number; minY: number; maxX: number; maxY: number; width: number; height: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expandP = (p: Point) => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };
  const angleInSweep = (deg: number, seg: ArcSeg): boolean => {
    let span = seg.ccw ? seg.endAngleDeg - seg.startAngleDeg : seg.startAngleDeg - seg.endAngleDeg;
    while (span < 0) span += 360;
    if (span >= 359.99) return true;
    const rawRel = seg.ccw ? deg - seg.startAngleDeg : seg.startAngleDeg - deg;
    const rel = ((rawRel % 360) + 360) % 360;
    return rel <= span + 1e-6;
  };
  for (const poly of paths) {
    for (const seg of poly.segments) {
      expandP(seg.p1);
      expandP(seg.p2);
      if (seg.kind === 'arc') {
        if (angleInSweep(0, seg)) expandP(pt(seg.cx + seg.r, seg.cy));
        if (angleInSweep(90, seg)) expandP(pt(seg.cx, seg.cy + seg.r));
        if (angleInSweep(180, seg)) expandP(pt(seg.cx - seg.r, seg.cy));
        if (angleInSweep(270, seg)) expandP(pt(seg.cx, seg.cy - seg.r));
      }
    }
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/**
 * WHICH SIDE THE CLOSURE IS ACTUALLY ON (2026-12-15). One rule, read by the drawing and by the checkbox that states it, so
 * the control cannot say "wide side" while the die is on the narrow one. A project that carries no value keeps the die it
 * was saved with: the families that always flipped still flip, the rest stay where their numbers put them.
 */
export function legacyFlipWasAlwaysOn(raw: Record<string, unknown>): boolean {
  return (
    raw.boxType === 'crash-lock' ||
    raw.boxType === 'snap-lock' ||
    (raw.boxType === 'basic' &&
      ((raw.basicBottomClosure ?? 'open') === 'crash-lock' || (raw.basicBottomClosure ?? 'open') === 'snap-lock'))
  );
}

/** The value the drawing is using, whether the project states it or not. */
export function effectiveLockOnWideSide(raw: Record<string, unknown>): boolean {
  if (raw.lockOnWideSide === true) return true;
  if (raw.lockOnWideSide === false) return false;
  return legacyFlipWasAlwaysOn(raw);
}

/**
 * THE HOOK RISER, DERIVED AND NEVER READ (C-191, 2026-12-17), AND NO LONGER CALLED CB.
 *
 * The vertical leg is the lock's own constant, 4.000 mm, cited to his 3C (4.000 + 6.000 = 10.000) and to 57601
 * (4.000 + 3.000 = 7.000); 246 records carry a CB and none carries an SNT, so the old "vertical = SNT - CB" rule never ran,
 * and 57601 states CB 8 and draws 3.000. CB is therefore the chamfer left over, SNT less that leg, and it is a readout: a
 * typed CB drives nothing. This is the one place the number is computed, so the drawing, the validator and the panel cannot
 * disagree about it - before this, closureValidator and dielineReconstruction read the stored params.CB while the engine
 * derived its own, which is how a validator comes to bless a box that was drawn differently.
 */
export function derivedCrashHookRiser(sntMM: number, legMM: number): number {
  const leg = Number.isFinite(legMM) ? legMM : 4.0;
  const snt = Number.isFinite(sntMM) ? sntMM : 0;
  return Math.max(0.5, snt - leg);
}

export function createDieLineContext(raw: DieLineParams) {
  const isMailer6C = raw.boxType === 'tray-6-double-lid';
  const trayMailerWallScopeInit: MailerWallScope = isMailer6C
    ? raw.trayMailerWallScope ?? (raw.trayFrontDoubleWall ? 'sides-front' : 'sides')
    : 'sides';
  const mailerHasSideDoubleWallInit =
    isMailer6C && (trayMailerWallScopeInit === 'sides' || trayMailerWallScopeInit === 'sides-front');
  // Curved Ears hook mechanically into Side Double Walls — strictly require 'sides' or 'sides-front'
  const trayMailerLidStyleInit: MailerLidStyle =
    raw.trayMailerLidStyle === 'ears' && mailerHasSideDoubleWallInit
      ? 'ears'
      : raw.trayMailerLidStyle === 'tuck-only'
        ? 'tuck-only'
        : 'clean';
  const corrugatedAllowed = supportsCorrugated(raw.boxType);
  const minAllowedD = isCorrugatedStyle(raw.boxType, trayMailerLidStyleInit) ? 1.5 : 0.5;
  // Thickest board is a stock fact (machineLimits.maxBoardThicknessMM, default 8 mm), not a
  // constant buried here: the field refuses anything above it and the build stops, so this
  // clamp only ever sees a value the limit already allows.
  // BOARD THICKNESS IS REFUSED, NOT CLAMPED (Mido, 2026-12-22, through main: a field that takes a number and quietly
  // becomes a different number is the defect he hit on 1.1.98.236). This line used to be
  //   Math.max(minAllowedD, Math.min(getMachineLimits().maxBoardThicknessMM, raw.d))
  // so d = -1, d = 0 and d = 0.1 all drew the same 0.5 mm board with no red and no message. The resolver is where the
  // UI, an imported file and a saved project all pass, so the refusal has to be here and not in the field.
  if (!Number.isFinite(raw.d) || raw.d <= 0) {
    throw new Error(
      `Board thickness must be greater than 0 mm: ${raw.d} was given. A board has a thickness; a zero or negative one ` +
        `draws a box with no wall. Enter the board you are cutting, between ${minAllowedD.toFixed(2)} mm and ` +
        `${getMachineLimits().maxBoardThicknessMM.toFixed(2)} mm on this family.`
    );
  }
  if (corrugatedAllowed && raw.d > getMachineLimits().maxBoardThicknessMM + 1e-9) {
    throw new Error(
      `Board thickness ${raw.d} mm is above this machine's maximum of ` +
        `${getMachineLimits().maxBoardThicknessMM.toFixed(2)} mm. Nothing is drawn rather than a box the machine ` +
        `cannot cut - use a board up to ${getMachineLimits().maxBoardThicknessMM.toFixed(2)} mm.`
    );
  }
  if (corrugatedAllowed && raw.d < minAllowedD - 1e-9) {
    // THE FLOOR IS REFUSED TOO, NOT APPLIED SILENTLY. d = 0.1 drew a 0.5 mm board before this line existed: the value
    // the user typed and the value the drawing used were different numbers with nothing said about it.
    throw new Error(
      `Board thickness ${raw.d} mm is below the thinnest board this family draws, ${minAllowedD.toFixed(2)} mm. ` +
        `Enter ${minAllowedD.toFixed(2)} mm or more - a thinner board would draw a wall the material cannot make.`
    );
  }
  const d = corrugatedAllowed ? raw.d : 0.5;
  const burgerStyle: BurgerStyle =
    // MIDO'S DECISION (2026-12-24, through main): the burger lock is the one on his box - the lock comes out of the
    // wall's edge and the lid's opening closes over it. These three families load that construction unless a style is
    // chosen explicitly; every other family and every other style is untouched.
    (raw.burgerStyle === undefined || raw.burgerStyle === null || raw.burgerStyle === ('' as any)) &&
    (raw.boxType === 'burger-clamshell-lock' || raw.boxType === 'burger-arched-front' || raw.boxType === 'burger-hook-window')
      ? 'tab-over-lock'
      : raw.boxType === 'burger-clamshell-glued' || raw.burgerStyle === 'glued-4c'
      ? 'glued-4c'
      : raw.burgerStyle === 'tab-over-lock'
        ? 'tab-over-lock'
      : raw.burgerStyle === 'slit-lock'
        ? 'slit-lock'
      : raw.burgerStyle === 'side-slot-lock'
        ? 'side-slot-lock'
        : raw.burgerStyle === 'twin-tab-gusset'
          ? 'twin-tab-gusset'
          : raw.burgerStyle === 'corner-hook-clamshell'
            ? 'corner-hook-clamshell'
            : raw.burgerStyle === 'clamshell-front-tuck'
              ? 'clamshell-front-tuck'
              : raw.burgerStyle === 'clamshell-vented-lock'
                ? 'clamshell-vented-lock'
                : raw.burgerStyle === 'clamshell-double-wing-lock'
                  ? 'clamshell-double-wing-lock'
                  : raw.burgerStyle === 'lid-over-base'
                    ? 'lid-over-base'
                    : 'front-hook-lock';
  const twoPiecePartMode: TwoPiecePartMode =
    raw.twoPiecePartMode === 'base-only' || raw.twoPiecePartMode === 'lid-only'
      ? raw.twoPiecePartMode
      : 'both';
  const trayDustLipWidth = Math.max(8, Math.min(35, raw.trayDustLipWidth ?? CAD_STANDARDS.TRAY_DUST_LIP_DEFAULT_MM));

  const cupCount: 1 | 2 | 4 | 6 =
    raw.cupCount === 1 || raw.cupCount === 4 || raw.cupCount === 6 ? raw.cupCount : 2;
  const cupCols = cupCount === 1 ? 1 : cupCount === 6 ? 3 : 2;
  const cupRows = cupCount <= 2 ? 1 : 2;
  const cupDiameter = Math.max(30, raw.cupDiameter ?? 75);
  const cupTabCount = Math.max(0, Math.min(24, Math.round(raw.cupTabCount ?? 8)));
  const cupTabLength = cupTabCount > 0 ? Math.max(3, Math.min(25, raw.cupTabLength ?? 8)) : 0;
  const cupCellSpacing = Math.max(8, raw.cupCellSpacing ?? 20);
  const cupOuterR = cupDiameter * 0.5 + cupTabLength;

  // THE A/B/H FLOORS ARE OURS AND UNCITED (register C-081, addendum 339), and they are on their way out family by
  // family. Seven families are proved to close below every one of them - swept at A 19/18/16/12, B 17/16/12 and H 14/12/10
  // with the floor lifted, every size closing with no verification fault and the blank following A - so they carry no
  // floor now. The rest keep it until each has been swept the same way and either loses it or is given a stated bound.
  // This list is the record of what has been proved, not a preference.
  const FLOOR_FREE = new Set(['crash-lock', 'tuck-end', 'snap-lock', 'basic', 'seal-end', 'simple-carton', 'sleeve-tray']);
  // MEASUREMENT SWITCH, NOT A FEATURE (2026-12-19 00:10). The floors below are ours and uncited (register C-081), and the
  // sweep that decides what each family actually does as H falls has to ask the family at a size the floor would have
  // changed - asking it at 15 only reports the floor. The switch is read from a process global that ONLY the tools set
  // before a sweep; nothing on the app's build path sets it, so in the app this line is always false.
  // HONOURED ONLY OUTSIDE A PRODUCTION BUILD (main, 2026-12-19 00:05). `import.meta.env.MODE` is replaced at build time,
  // so in the offline studio bundle this whole expression is `false` before the global is ever read, and the minifier
  // drops the reference: tools/checks/noFloorSwitch.check.ts greps the shipped HTML for the name and fails if it appears.
  // A flag that can disable every family's floor is one leaked reference away from a build that draws nonsense quietly.
  const notProduction = (import.meta as any).env?.MODE !== 'production';
  const measuringWithoutFloors = notProduction && typeof globalThis !== 'undefined' && (globalThis as any).__MSCAD_MEASURE_NO_FLOORS__ === true;
  const floored = !FLOOR_FREE.has(String(raw.boxType)) && !measuringWithoutFloors;
  let A = floored ? Math.max(20, raw.A) : raw.A;
  let B = floored ? Math.max(18, raw.B) : raw.B;
  const Htyped = floored ? Math.max(15, raw.H) : raw.H;
  // H IS WHAT THE TWO WALL HEIGHTS ADD UP TO (main, 2026-12-23; authority: Mido, "EngView is the reference", and our own
  // record of the EngView library - its burger has no H parameter, the height is TH + TPH + lid, two separate wall
  // heights). The burger family opts in now; the resolver is written so any other family can opt in by name later.
  // H stays the default source: with neither wall set, each takes half of the typed H, so the sum returns the typed H and
  // every drawing stays exactly as it was. Where the number comes from changes; what it comes out to does not.
  const twoWall = resolveTwoWallHeights(raw, Htyped);
  const H = twoWall ? twoWall.total : Htyped;

  // Reversed-dims auto-flip (Mido 2:06 rule): crash-lock & snap-lock closures are engineered for
  // B <= A. When the long side is entered in B, swap A/B for the whole tube so the closure always
  // lands on the long side. Never silent: an AUTO_FLIP_B_GT_A warning is emitted below.
  // 1.1.57 (Mido "do all the suggestions", item 1): basic also flips when its bottom closure is
  // crash-lock or snap-lock, since it uses the same closure geometry.
  // HIS RULE, EVERY CLOSURE FAMILY (Mido, Dec 2 and again 2026-12-15: "the right thing is that it is on the wide side").
  // The closure sits on a tube panel, and the tube's panels are P1 = A, P2 = B, P3 = A, P4 = B - GLC. When the lid lands
  // on an A panel (lidPosition left or center-right) and B is the larger number, A and B are swapped so the closure
  // lands on the wide side. This used to be crash-lock, snap-lock and basic-with-a-crash-or-snap-bottom only, which left
  // tuck-end, seal-end, simple-carton and basic-with-a-tuck drawing their closure on the narrow side at A 12 B 70.
  const lidOnAnAPanel =
    raw.lidPosition === undefined ||
    raw.lidPosition === 'left' ||
    raw.lidPosition === 'center-right';
  const tubeFamilyWithClosure =
    raw.boxType === 'crash-lock' ||
    raw.boxType === 'snap-lock' ||
    raw.boxType === 'tuck-end' ||
    raw.boxType === 'seal-end' ||
    raw.boxType === 'simple-carton' ||
    raw.boxType === 'basic';
  // OLD PROJECTS KEEP THE DIE THEY WERE SAVED AS (main, 2026-12-15). A project saved before this flag existed carries no
  // value for it, and defaulting that to "flip" would redraw every older project with the closure on the wide side - a
  // different die from the one he saved, silently. So the flag only turns the flip ON: absent means the families that
  // always flipped (crash-lock, snap-lock, basic with a crash or snap bottom) still flip, and the families that never
  // flipped keep their saved behaviour. New work carries lockOnWideSide: true from the defaults. When an old project is
  // one the new rule would move, it says so and offers the switch rather than changing quietly.
  const flipWasAlwaysOn = legacyFlipWasAlwaysOn(raw as unknown as Record<string, unknown>);
  const flipAllowed = raw.lockOnWideSide === true || (raw.lockOnWideSide === undefined && flipWasAlwaysOn);
  // C-164 (2026-12-17): THE OLD SYSTEM'S RULE FOR THESE THREE. The Illustrator script (and the app before the
  // closure rule was widened) flipped a crash-lock or a snap-lock - and a basic whose bottom is one of those -
  // whenever B > A, with no other condition:
  //   var tubeReversedFlip = (c.boxType === "crash-lock" || c.boxType === "snap-lock" || basicClosureFlip) && (B > A);
  // The widened rule put lidOnAnAPanel in front of it for every family, so a crash-lock whose lid sits on a B
  // panel stopped flipping and only got a B_GT_A note. Restored here for those three. An explicit
  // lockOnWideSide === false is still honoured: that is the user saying he wants it as it is.
  const alwaysFlipFamily =
    raw.boxType === 'crash-lock' ||
    raw.boxType === 'snap-lock' ||
    (raw.boxType === 'basic' &&
      ((raw as unknown as Record<string, unknown>).basicBottomClosure === 'crash-lock' ||
        (raw as unknown as Record<string, unknown>).basicBottomClosure === 'snap-lock'));
  const wouldMoveIfNewRule = tubeFamilyWithClosure && lidOnAnAPanel && B > A && !flipAllowed && !alwaysFlipFamily;
  const tubeReversedFlip =
    B > A && ((alwaysFlipFamily && raw.lockOnWideSide !== false) || (tubeFamilyWithClosure && lidOnAnAPanel && flipAllowed));
  if (tubeReversedFlip) {
    const tmpA = A;
    A = B;
    B = tmpA;
  }

  const GLC = Math.max(0, raw.GLC === 0.5 && d > 0.5 ? glueCorrectionFor(d) : raw.GLC);
  const LSC = Math.max(0, raw.LSC === 0.5 && d > 0.5 ? d : raw.LSC);
  const UL = raw.UL;

  const isTubeStyle =
    raw.boxType === 'crash-lock' ||
    raw.boxType === 'tuck-end' ||
    raw.boxType === 'snap-lock' ||
    raw.boxType === 'seal-end' ||
    raw.boxType === 'simple-carton' ||
    raw.boxType === 'basic';
  const isCenteredLid =
    raw.lidPosition === 'center-left' || raw.lidPosition === 'center-right';
  const lidIndexMap: Record<DieLineParams['lidPosition'], number> = {
    left: 0,
    'center-left': 1,
    'center-right': 2,
    right: 3,
  };
  // Restored classic Lid on Width B: tube panels stay P1=A, P2=B, P3=A, P4=B-GLC
  // and the lid sits directly on panel P2 (center-left) or P4 (right) without swapping sides.
  const P1 = A;
  const P2 = B;
  const P3 = A;
  const P4 = Math.max(10, B - GLC);
  const tubeMainA = A;
  const tubeSideB = B;

  const lidPanelIndex = lidIndexMap[raw.lidPosition];
  const basicTopClosure: BasicTopClosure =
    raw.boxType === 'basic' ? raw.basicTopClosure ?? 'open' : 'open';
  const basicBottomClosure: BasicBottomClosure =
    raw.boxType === 'basic' ? raw.basicBottomClosure ?? 'open' : 'open';
  const basicHasTopTuck = raw.boxType === 'basic' && basicTopClosure === 'tuck';
  const basicHasBotTuck = raw.boxType === 'basic' && basicBottomClosure === 'tuck';
  const basicHasAnyTuck = basicHasTopTuck || basicHasBotTuck;
  const botLidPanelIndex =
    (raw.boxType === 'tuck-end' || (basicHasTopTuck && basicHasBotTuck)) &&
    raw.tuckStyle === 'reverse'
      ? (lidPanelIndex + 2) % 4
      : lidPanelIndex;
  const openPanelIndex = (lidPanelIndex + 2) % 4;
  const dustPanelIndices: [number, number] = [
    (lidPanelIndex + 1) % 4,
    (lidPanelIndex + 3) % 4,
  ];

  const lidOnP2P4 = lidPanelIndex === 1 || lidPanelIndex === 3;
  const lidIsOnA = !lidOnP2P4;
  const opposingDepth = lidOnP2P4 ? A : B;
  const lidPanelWidth = lidOnP2P4 ? B : A;
  const isCorrBoard = d >= 1.5 - 1e-6;
  const PH = raw.PHAuto
    ? Math.max(10, opposingDepth - (isCorrBoard ? d : 1.5))
    : Math.max(10, raw.PH);

  // The plain tuck end's own depth, when a file states one (see TPH in types/dieline). null = the old geometry.
  const TPH = raw.TPHAuto === false && Number.isFinite(Number(raw.TPH)) ? Math.max(0, Number(raw.TPH)) : null;
  const TEH = Math.max(5, raw.TEH);
  // AN ABSENT TER TAKES THE AUTO RULE THE EXPRESSION ALREADY CARRIES (main, 2026-12-26). crash-lock, tuck-end and
  // snap-lock declare neither TERAuto, TER nor SLO, so the else branch evaluated Math.max(TEH - undefined, undefined)
  // and TER - and TCRCustom after it - were NaN, which is what put NaN into four components of their drawings.
  // No new number is introduced here: when the file states no TER, the rule this same line already carries for the
  // automatic case (TEH + 2) is the only value it can produce. A file that states TERAuto false and a finite TER is
  // unchanged, byte for byte.
  const TER =
    raw.TERAuto || !Number.isFinite(Number(raw.TER))
      ? TEH + 2
      : Math.max(TEH - (Number.isFinite(Number(raw.SLO)) ? Number(raw.SLO) : 0), Number(raw.TER));
  // Tuck corner radius and sweep as their own parameters. A file from another system can carry a
  // corner radius and a sweep that TER alone cannot express (TER always derives the sweep from the
  // flap band), so both are settable. Auto on both leaves every existing template byte-identical:
  // TCRCustom falls back to TER, and TCS 0 means "derive the sweep exactly as before".
  // The EngView corner is a 0.312 in round; in that mode the radius defaults to it rather than to TER.
  const TUCK_CORNER_MODE: 'fillet' | 'engview' = raw.tuckCornerMode === 'engview' ? 'engview' : 'fillet';
  const tcrRaw = Number(raw.TCRCustom);
  const TCRCustom =
    raw.TCRAuto === false && Number.isFinite(tcrRaw) && tcrRaw > 0
      ? tcrRaw
      : TUCK_CORNER_MODE === 'engview'
        ? 7.9248
        : TER;
  const tcsRaw = Number(raw.TCSCustom);
  const TCS =
    raw.TCSAuto === false && Number.isFinite(tcsRaw) && tcsRaw > 1 ? Math.min(179, tcsRaw) : 0;
  // TEC, the tuck-end clearance, is family-specific in the published templates. Three forms are published:
  //   d()                                A20.20.03.01.a and F10.12.00.00  (our tuck-end)
  //   DxPI + d()                         0215_2 and 0713
  //   DxPI - UL*LSC + DC + O90Y          0421
  // Only the first can be built here: DxPI, DC and O90Y are published parameters our engine does not carry,
  // and inventing them would be inventing the rule. So the tuck-end follows d() and every other family keeps
  // the stored value and is listed unconfirmed rather than guessed at.
  const tecIsSentinel = Math.abs(raw.TEC - 0.5) < 0.01;
  const TEC = Math.max(
    0,
    raw.boxType === 'tuck-end'
      ? tecIsSentinel || Math.abs(raw.TEC - d) < 0.01
        ? d
        : raw.TEC
      : isCorrBoard && tecIsSentinel
        ? d
        : raw.TEC
  );
  // AN ABSENT SLO IS NO OFFSET, NOT NaN (main, 2026-12-26). crash-lock, tuck-end and snap-lock carry no SLO, so
  // Math.min(TEH - 1, undefined) returned NaN, and TER and TCRCustom are both computed from it - three families
  // refused their own default size. Zero here is not an invented dimension: SLO is an offset, and a drawing that
  // does not set one has no offset. Every family that sets it is unchanged.
  const SLO = Math.max(0, Math.min(TEH - 1, Number.isFinite(Number(raw.SLO)) ? raw.SLO : 0));
  const SLD = Math.max(0.2, raw.SLD);
  const Z = Math.max(1, raw.Z);
  const ZZ = Math.max(0, raw.ZZ);
  // C-319 (2026-12-19): SLL UNDER AUTO IS Z + 2, his formula. Ours was Z, two millimetres short at every box.
  // AN ABSENT SLL IS NOT A NUMBER (main, 2026-12-26). crash-lock, tuck-end and snap-lock carry no SLL, so
  // Math.max(1, undefined) returned NaN. A parameter that is not set takes the auto rule the same expression already
  // carries. This is a correction in its own right; it is not the whole cause of those three families refusing.
  const SLL_raw = (raw.SLLAuto || !Number.isFinite(Number(raw.SLL))) ? Z + 2 : Math.max(1, raw.SLL);

  // When Lid sits on Width B, dust flaps fold across B so cap DFH at 0.5 * B - d to prevent dust collision.
  const maxDFH = lidOnP2P4 ? Math.max(0, 0.5 * B - d) : null;
  // Dust flap height is family-specific in the published templates:
  //   tuck end        (PH + UL*LSC + TEH) / 2
  //   snap-lock bottom  Lss / 3, with Lss = L - d() in the file that carries it
  // Crash lock's published rule is L/3 + C90x(d(), fd(), DT). C90x is a corner compensation our engine does not
  // have, so crash lock keeps the tuck-end rule and is listed as unconfirmed rather than guessed at.
  const refDFH =
    raw.DFHAuto && raw.boxType === 'snap-lock'
      ? Math.max(4, (A - d) / 3)
      : Math.max(4, (PH + (UL ? LSC : 0) + TEH) / 2);

  const rawDFH = raw.DFHAuto
    ? refDFH
    : Math.max(0, raw.DFH);
  const DFH = maxDFH !== null ? Math.min(rawDFH, maxDFH) : rawDFH;

  const beta = Math.max(0, Math.min(45, raw.beta));
  const DxZY = Math.max(0, raw.DxZY);
  const DyZY = Math.max(0, raw.DyZY);
  const ZX = Math.max(DxZY, raw.ZX);
  // C-149 (2026-12-17): 1.5*d is NOT rounded. 36 of his crash-lock files declare DFC = 1.5*d(), so 0.75 at
  // 0.5 board and 2.25 at 1.5 are his own numbers; roundHalf turned them into 1.0 and 2.5, which are ours alone.
  // C-149 (2026-12-17): 1.5*d is NOT rounded. 36 of his crash-lock files declare DFC = 1.5*d(), so 0.75 at
  // 0.5 board and 2.25 at 1.5 are his own numbers; roundHalf turned them into 1.0 and 2.5, which are ours alone.
  // C-319 (2026-12-19): DFC GETS AN AUTO PAIR. On, it is his formula 1.5*d() at every board thickness; off, it is the
  // number the file states. The old rule only computed it for corrugated board, so on duplex the drawing used our 1.00
  // where his uses 0.75. His rule is not a default change, it is a switch - a hand-made file keeps its own number.
  const DFCAuto = raw.DFCAuto !== false;
  // DFC IS A CORRECTION, NOT A CLEARANCE (2026-12-22). We had been reading DFC as a knife-clearance gap and holding
  // it up to CAD_STANDARDS.DUST_OPEN_GAP_MIN_MM = 1.5, a number with no source anywhere: not in the rule register, not
  // in /memory, not in any of his files (his .evd files do not even carry a DFC key). EngView's own help text, quoted
  // in naming.ts:80, says what it is: "Defines the bottom correction of the dust flap taking into account the material
  // thickness (d) as well as the inside correction when the folding is at ...". A correction is added to the dust
  // flap, so a 1.5 mm floor under it was the wrong kind of rule, not a wrong number. The floor and the refusal built
  // on it are gone; DFC is his formula 1.5*d() when Auto is on and the stated number when it is off.
  const DFC = Math.max(0, DFCAuto ? 1.5 * d : raw.DFC);

  const singleKnifeDustSeam =
    raw.singleKnifeDustSeamAuto !== false
      ? d > 0.5 + 1e-6
      : !!raw.singleKnifeDustSeam;

  // THE GLUE FLAP IS THE FLUTE'S ROW, NOT ONE CONSTANT (C-139, wired 2026-12-17 with Mido's approval).
  //
  // Corrugated used to draw 25 mm at every board. 25 is flE's row (and flF's and flB1's); a 3.0 mm board is flB and takes 30,
  // a 4.0 mm board flC and 40. The board is what an old project carries, so the flute comes from the board where the project
  // names none, and only the legacy constant itself is migrated - a number he typed stays his and the note says so.
  const fluteChoice = fluteForBoard(d);
  const rawFlute = String((raw as unknown as Record<string, unknown>).fluteType ?? '');
  const fluteName: FluteType = (FLUTE_TYPES as readonly string[]).includes(rawFlute) ? (rawFlute as FluteType) : fluteChoice.flute;
  const fluteWasDerived = !(FLUTE_TYPES as readonly string[]).includes(rawFlute);
  const fluteExact = fluteWasDerived ? fluteChoice.exact : true;
  const ladderGL = glueFlapWidthForFlute(fluteName);
  // GL'S FLOOR IS A WORKSHOP FACT, NOT A STANDARD, AND IT IS REFUSED RATHER THAN APPLIED (main, 2026-12-22).
  // This read `Math.max(4, raw.GL)`, so GL = 1 drew a 4 mm flap with no red and nothing said - the same silent
  // clamp as d. The floor stays at 4 because that is the number he works to, but a number below it is refused in
  // the resolver, with the number and the limit in the message, and the panel turns red instead of the drawing
  // quietly changing. Recorded in the rule register as a workshop fact (his, not a published standard).
  const GL_FLOOR_MM = 4;
  if (Number.isFinite(Number(raw.GL)) && Number(raw.GL) < GL_FLOOR_MM - 1e-9) {
    throw new Error(
      `Glue flap GL ${Number(raw.GL)} mm is below the ${GL_FLOOR_MM} mm workshop floor: a flap thinner than ` +
        `${GL_FLOOR_MM} mm will not hold glue on the folder-gluer. The smallest flap this box can take is ` +
        `${GL_FLOOR_MM} mm. This floor is a workshop fact, not a published standard.`
    );
  }
  // THE GLUE FLAP FOLLOWS THE MATERIAL (Mido, 2026-12-01 08:21: 10 mm duplex/kraft, 15 mm corrugated). Measured
  // before this: tuck-end drew 12.000 at d=0.5 and 12.000 at d=1.5 - the note in cadStandards said the flap is fixed by
  // board type and the value was never wired. A stored 12 is our old default, not a choice, so it is replaced by the
  // material's number; anything else is a number he typed and stands. Auto stays on: change the board, the flap follows.
  const materialGL = isCorrBoard ? CAD_STANDARDS.GLUE_FLAP_CORRUGATED_CARTON_MM : CAD_STANDARDS.GLUE_FLAP_DUPLEX_MM;
  // WHETHER THE FLAP FOLLOWS THE MATERIAL IS A STORED FACT, NOT A GUESS FROM THE NUMBER (main, 2026-12-22 15:48).
  // 12 is the old default, so a stored 12 used to be read as "auto" - and a 12 he typed by hand was silently replaced by
  // the material's number the moment he changed the board. The value looked right and was not his. The source is now its
  // own field: glAuto true means the material decides, false means the number is his and stands, whatever it is.
  // A drawing saved before this field existed has no glAuto, and its stored 12 still means the old default, so the
  // legacy reading applies only to that case. From the moment the field is present it is the answer, and the number is
  // never consulted again. That keeps every existing drawing exactly where it was and stops the guess for new ones.
  const legacyAuto =
    raw.GL === undefined ||
    (Number.isFinite(Number(raw.GL)) && Math.abs(Number(raw.GL) - CAD_STANDARDS.GLUE_FLAP_DEFAULT_WIDTH_MM) < 1e-9);
  const glAuto = raw.glAuto === undefined ? legacyAuto : raw.glAuto !== false;
  const storedGL = Math.max(GL_FLOOR_MM, glAuto ? materialGL : Number(raw.GL ?? materialGL));
  const glMigrated = isCorrBoard && Math.abs(storedGL - CAD_STANDARDS.GLUE_FLAP_CORRUGATED_WIDTH_MM) < 1e-9 && ladderGL !== storedGL;
  // THE BOARD IS ADDED ONCE TO THE GLUE SIDE (Mido, 2026-12-21 10:43, through main; the rule read out of his own files).
  // Every crash-lock file of his carries, in its own function library, "GlueCorr(d) = d" - a correction because of the
  // glue flap - and the blank measures 2*(A+B) + glue term, where the glue term is GL plus that correction: 3C-Reflected
  // Step Crashlock A170 B85 = 519.00 against 2*(A+B) = 510.00, TopLock-Crash Bottom A138 B60 = 405.50 against 396.00,
  // 3C-CrashCenter A100 B60 = 329.50 against 320.00. So the outline grows by the board exactly once, through the glue
  // side, and A and B stay the panel widths. Ours carried no board term at all: the glue was a plain width, so a 4.5 mm
  // board drew the same sheet as a 0.5 mm one. This is that correction, on the crash-lock family where their files state
  // it. It moves every crash-lock blank by d, including the half millimetre at the 0.5 mm default.
  const crashLockAddsBoardToGlue = raw.boxType === 'crash-lock' || (raw.boxType === 'basic' && raw.basicBottom === 'crash-lock');
  const GLStated = glMigrated ? ladderGL : storedGL;
  // THE BOARD IS TAKEN OFF THE GLUE SIDE, NOT ADDED (measured 2026-12-23 on five of his crash-lock files, from each
  // file's own GL and its own drawn blank):
  //   3C-CrashCenter 00740288   A 90  B 60  GL 10  blank 309.50  2(A+B) 300  -> term 9.50 = GL - 0.5
  //   3C-Reflected Step f105348a A 170 B 85  GL 10  blank 519.00  2(A+B) 510  -> term 9.00 = GL - 1.0
  //   TopLock-Crash Bottom       A 138 B 60  GL 10  blank 405.50  2(A+B) 396  -> term 9.50 = GL - 0.5
  //   3C-CrashCenter Reflected   A 100 B 60  GL 10  blank 329.50  2(A+B) 320  -> term 9.50 = GL - 0.5
  //   3C-Reflected 57472b39      A 155 B 155 GL 10  blank 629.50  2(A+B) 620  -> term 9.50 = GL - 0.5
  //   EVF11201 57601             A 90  B 60  GL 12  blank 311.50  2(A+B) 300  -> term 11.50 = GL - 0.5
  // Every one of them takes the board OFF the glue term. The line this replaces added it, and the comment that justified
  // that read the same six numbers the other way round: a term of 9.50 against GL 10 is GL - d, not GL + d. So every
  // crash-lock blank we have drawn is 2d too wide - 1.00 mm at the 0.5 mm board.
  // AND THE CORRECTION IS ALREADY IN THE BUILDER (measured 2026-12-23, same six files). With the glue term written as
  // GL and nothing added, crash-lock A90/B60/GL10 draws 309.50 and EVF11201 57601 A90/B60/GL12 draws 311.50 - his numbers
  // exactly. Adding d gave 310.00 and 312.00, subtracting it gave 309.00 and 311.00, so the resolver must not move GL at
  // all: the board term the comment below describes is applied once, by the builder, and this line was applying a second
  // one in the wrong direction. GLStated is the number his file states and the drawing uses it unchanged.
  const GL = GLStated;
  // THE GLUE FLAP CANNOT BE WIDER THAN THE PANEL IT GLUES ONTO (main, 2026-12-22). Measured on tuck-end: the blank
  // runs GL | A | B | A | B, the flap sits on the first A panel at 0..A and glues onto the far B panel, so GL is
  // bounded by B - a 4 cm flap on a 3 cm box is the example he gave, and here it is B. Until this line nothing
  // checked it: GL = 400 on A = 100 / B = 70 drew a 479.50 mm blank with no finding at all, because no check asks
  // whether a flap is wider than what it is glued to. Refused rather than clamped, in the resolver, so an imported
  // file and a saved project meet the same rule as the field.
  // THE GLUE CLEARANCE CANNOT EAT THE GLUE FLAP (main, 2026-12-22). Measured on tuck-end at A 100 / B 70: the blank
  // width is 352.00 at GLC 0, 341.00 at GLC 11, 340.00 at GLC 12 - which is exactly 2A + 2B, the body with no flap at
  // all - and 332.00 at GLC 20, so past the flap's own width the clearance starts eating the body. A clearance larger
  // than the flap it clears is not a clearance.
  if (raw.boxType === 'tuck-end') {
    const glcRaw = Number(raw.GLC);
    if (Number.isFinite(glcRaw) && glcRaw > 0 && GL > 0 && glcRaw >= GL - 1e-9) {
      throw new Error(
        `Glue flap clearance GLC ${glcRaw} mm is not smaller than the ${GL.toFixed(2)} mm glue flap it clears. ` +
          `At GLC = GL the flap has no width left - the blank is the body alone - and above it the clearance starts ` +
          `eating the body. The largest clearance this flap can take is below ${GL.toFixed(2)} mm.`
      );
    }
  }
  // THE LID SIDE CLEARANCE CANNOT EXCEED THE PANEL IT CLEARS (main, 2026-12-22). Measured on tuck-end: LSC grows the
  // blank 2 x LSC - 311.00 at LSC 0, 611.00 at 150, 711.00 at 200 - with no break anywhere, because the clearance is
  // simply added. The panel it clears is the lid's side wall, whose height is H, so a clearance at or above H has no
  // panel left to clear. Refused in the resolver, stated with the number.
  if (raw.boxType === 'tuck-end') {
    const lscRaw = Number(raw.LSC);
    const hRaw = Number(raw.H);
    if (Number.isFinite(lscRaw) && lscRaw > 0 && Number.isFinite(hRaw) && hRaw > 0 && lscRaw >= hRaw - 1e-9) {
      throw new Error(
        `Lid side clearance LSC ${lscRaw} mm is not smaller than the ${hRaw.toFixed(2)} mm lid side wall it clears. ` +
          `A clearance at or above the wall leaves no wall to clear. The largest clearance this box can take is ` +
          `below ${hRaw.toFixed(2)} mm.`
      );
    }
  }
  if (raw.boxType === 'tuck-end') {
    const gluePanelB = Number(raw.B);
    if (Number.isFinite(gluePanelB) && gluePanelB > 0 && GL > gluePanelB + 1e-9) {
      throw new Error(
        `Glue flap GL ${GL} mm is wider than the ${gluePanelB.toFixed(2)} mm side panel it glues onto. ` +
          `The widest flap this box can take is ${gluePanelB.toFixed(2)} mm; anything more hangs past the panel ` +
          `and the carton cannot close.`
      );
    }
  }
  const GLA = Math.max(30, Math.min(89.9, raw.GLA));
  const GLA1 = Math.max(20, Math.min(85, raw.GLA1));

  const SNT = Math.max(4, raw.SNT);
  // Ext, the crash-lock extension, is published in two forms:
  //   0.1 * B + 1     A60.01.00.00 and EVF12042
  //   Wss / 8         0713 and 0725, with Wss = B + d (201.5 at B 200 and d 1.5, so 25.19)
  // Our crash-lock is A60.20: the same automatic bottom as A60.01.00.00 with a tuck top, so it takes the first
  // form. The 0713 and 0725 templates have no counterpart among our families, so the second form is written
  // here and applied to nothing rather than attached to a family by guesswork; every other family keeps the
  // stored value and is listed unconfirmed. The published Ext1 = Ext has no counterpart in our parameter set.
  // C-164 (2026-12-17): EXT = SNT. Mido's rule, in his words: "Real ext should = b/2+10" - the crash-lock
  // tongue's real length is half the panel plus the extension, and the extension he sets is the same 10 mm on
  // both sides. Measured in his own files before this change: the 3C blank (A 120, B 60, EXT 10) draws its
  // bottom flap 40.000 mm from the crease to the lowest cut = B/2 30 + 10, and the snap-lock (A 90, B 60)
  // draws 44.500 = 30 + 14.5. So the flap drop was already side/2 + EXT in his geometry; only our auto value
  // was wrong. It used to be 0.1*B+1 here, which is the formula ONE of his files states for its own EXT
  // (57601 at B 60 = 7) and not a rule - on the crash lock it made the right side differ from the left by
  // (SNT - (0.1*B+1)), 3.00 mm at B 60 and -3.00 mm at B 120, so a square box was never symmetric.
  const crashExtFromB = SNT;
  // WITH STEPs THERE IS NO EXT (Mido, 2026-12-21 10:22, by voice, through main): on a stepped shelf the right side is
  // the shelf, so the extension is 0 whatever is typed there. The field says so in place instead of holding a number the
  // drawing does not use.
  const Ext = raw.STEPs === 1
    ? 0
    : raw.ExtAuto
      ? SNT
      : Math.max(0, raw.Ext);
  // CB is the vertical riser segment (default 4 mm); 45-deg chamfer = SNT - CB
  // C-191 (2026-12-17): THE LEG IS THE LOCK'S CONSTANT, AND CB IS RETIRED AS ITS SOURCE. Measured on 157 records
  // that yield an interlock corner by context, 117 have every corner at 4.000 mm and the rest are other products
  // (carrying handles, tapered semi-auto locks, trays and displays). So 4.000 is the lock's constant, cited to his
  // 3C (4.000 + 6.000 = 10.000) and to 57601 (4.000 + 3.000 = 7.000). CB never supplied it: 246 records carry a CB,
  // none carries an SNT, none carries both, so the old "vertical = SNT - CB" rule never ran; and CB is not the
  // chamfer, since 57601 states CB 8 and draws 3.000. A build from a file that states a leg of its own overrides
  // the constant and says so in the warnings; CB is derived from the leg (CB = SNT - vertical) and is never read.
  const crashVerticalLegMM =
    typeof (raw as unknown as Record<string, unknown>).crashVerticalLegMM === 'number' &&
    Number.isFinite(Number((raw as unknown as Record<string, unknown>).crashVerticalLegMM))
      ? Number((raw as unknown as Record<string, unknown>).crashVerticalLegMM)
      : 4.0;
  const crashHookRiser = derivedCrashHookRiser(SNT, crashVerticalLegMM);
  const CLPA = Math.max(60, Math.min(89.9, raw.CLPA));
  const CLFA = Math.max(30, Math.min(88, raw.CLFA));
  const crashSideRightAngle = Math.max(20, Math.min(80, raw.crashSideRightAngle));
  // No maximum of its own any more. The relief used to be bounded at 6 mm because above it the vertical
  // cut crossed the 45 degree diagonal fold; the cut now stops on the fold and the leg drops clear of it
  // (see emitTubeCrashLockBottom), so crossings are 0 at every gap measured up to 18 mm. The only limit
  // left is the geometry's own: the cut cannot sit past half the side depth. Above about 11 mm on a
  // default display box the fold's end stops meeting the relief and dangles over the notch, which is said
  // at the field rather than turned into a number that moves with the box.
  const crashRightGap = Math.max(
    0.5,
    Math.min(Math.max(1, tubeSideB / 2 - 1), raw.crashRightGap)
  );
  const crashRightZAP = Math.max(0.5, Math.min(Math.max(1, tubeSideB / 2 - 2), raw.crashRightZAP));
  const maxRightVAP = Math.max(0.2, tubeSideB / 2 + Ext - crashRightZAP - 0.5);
  // VAP = ZAP - Gap by default (or manually overridden if crashRightVAPAuto === false)
  const rawVAP = raw.crashRightVAPAuto
    ? Math.max(0, crashRightZAP - crashRightGap)
    : raw.crashRightVAP;
  const crashRightVAP = Math.max(0, Math.min(maxRightVAP, rawVAP));

  const snapLockStyle: SnapLockStyle = raw.snapLockStyle ?? 'standard';
  // SNT is typed, not derived (Mido, Dec 10). The floor is 0: at 0 the tongue does not pass the mid-height line and
  // the validator raises a warning, but the value is accepted and the box still draws. The ceiling is a refusal
  // handled by snapLockExtCeiling() in the validator, not a silent clamp here.
  const snapExt = Math.max(0, raw.snapLockExt);
  const snapTotalDrop = tubeSideB / 2 + snapExt;
  const snapTongueW = Math.max(
    8,
    Math.min(tubeMainA - 8, raw.snapTongueWidthAuto ? roundHalf(tubeMainA * 0.48) : raw.snapTongueWidth)
  );
  // Auto-calculate SLH (snapHookDrop) directly from shoulderW = (tubeMainA - SLW)/2 & tubeSideB so P2/P4 hooks always match SLW
  const snapShoulderW = Math.max(4, (tubeMainA - snapTongueW) * 0.5);
  // Hook tip depth = receiver shoulder width, so the folded tip stops exactly on the slot corner in P3.
  //
  // SLH IS A FIELD, SO IT HAS TO BE READ (2026-12-22). The panel shows Snap Hook Drop with its own Auto switch, and
  // until now this line ignored both: the value was always derived from the shoulder, so a typed SLH changed nothing in
  // the drawing while the panel showed the number as if it were in use - a field that lies about its number. Auto is
  // the default and keeps exactly the old behaviour (the derived value); with Auto off the typed value is used, inside
  // the same bounds, so the hook still cannot run past the flap it sits on.
  const snapHookDrop = Math.max(
    4,
    Math.min(snapTotalDrop - 5, raw.snapHookDropAuto !== false ? snapShoulderW : (raw.snapHookDrop ?? snapShoulderW))
  );
  const snapHookAngle = Math.max(50, Math.min(82, raw.snapHookAngle));
  const snapCornerRadius = Math.max(0.5, raw.snapCornerRadius);

  const rawSnap45 =
    raw.snap45SizeAuto !== false
      // THE FLOOR IS 2.00, FROM HIS FILE (measured 2026-12-22 on SnapLock Locked-02373e14.evd). The four 45 degree
      // corner cuts in his snap-lock are 2.83 mm and 4.24 mm long - 2.00 x root 2 and 3.00 x root 2 - so his corner
      // sizes are 2.00 and 3.00, never the 1.50 this floor used to carry. With 2.00 the auto size is 2.00 at d 0.5
      // and 1.0, 3.00 at d 1.5: both of his numbers appear, and nothing below 2.00 is drawn.
      ? Math.max(2.0, roundHalf(2 * d))
      : Math.max(0.5, raw.snap45Size ?? 3);
  // THE CORNER IS DECIDED BY THE SIZE, NOT BY A COMPARISON WITH d (main, 2026-12-22). This read
  // `d > 0.5 + 1e-6` - the switch sat exactly on the board he uses by default, so at 0.50 the stored
  // snap45Size of 1.50 was thrown away and the drawing showed 0 with nothing saying why. The question the
  // corner actually asks is whether there is a 45 size to draw at all, which is the same 0.2 the handler
  // tests before it cuts one (tubeCartonHandlers.ts, has45). Auto still means "the program sets the size";
  // the field stays locked and shows the computed number, and turning Auto off hands it to the panel.
  const snap45Corners =
    raw.snap45CornersAuto !== false ? rawSnap45 > 0.2 : !!raw.snap45Corners;
  const snap45Size = snap45Corners ? Math.min(12, rawSnap45) : 0;

  // One floor, and it is geometry: the two end flaps meet at the centre seam, so each needs
  // half the width. The 6 mm floor that used to sit here disagreed with B/2 and drew a short
  // flap on a small box; a machine minimum flap height is his to set (default off) and arrives
  // through machineLimits instead of a literal.
  const rscFlapFloor = Math.max(0.5 * tubeSideB, getMachineLimits().minFlapHeightMM);
  const rscFlapH = raw.rscFlapAuto
    ? Math.max(rscFlapFloor, roundHalf(tubeSideB * 0.5))
    : Math.max(rscFlapFloor, raw.FH);
  const SW = raw.rscSlotGapAuto
    ? Math.max(0.5, roundHalf(2 * d))
    : Math.max(0, Math.min(12, raw.SW));
  const basicFlapStep =
    raw.basicFlapStepAuto !== false
      ? Math.max(0.5, roundHalf(d))
      : Math.max(0, Math.min(6, raw.basicFlapStep ?? d));
  const DxT1 = Math.max(0.5, Math.min(8, raw.DxT1 ?? 1.5));
  const DyT1 = Math.max(1, Math.min(rscFlapH * 0.5, raw.DyT1 ?? 4));
  const TFH =
    raw.carryHandleHeightAuto !== false
      ? Math.max(18, Math.min(45, roundHalf(0.45 * tubeSideB)))
      : Math.max(14, raw.TFH ?? 30);
  const carryHandleTopH = Math.max(16, Math.min(60, raw.carryHandleTopH ?? 26));
  const CHHH = Math.max(8, Math.min(carryHandleTopH * 0.75, raw.CHHH ?? 16));
  const carryHandleGableH =
    raw.carryHandleGableAuto !== false
      ? Math.max(14, Math.min(tubeSideB * 0.48, roundHalf(TFH + carryHandleTopH * 0.45)))
      : Math.max(12, Math.min(tubeSideB * 0.55, raw.carryHandleGableH ?? TFH));

  // Tray & Hinged-Lid Mailer derived dimensions
  const is4CType =
    raw.boxType === 'tray-4-glued' || raw.boxType === 'tray-4-with-lid';
  const is6CType = raw.boxType === 'tray-6-glued' || raw.boxType === 'tray-6-locked';
  const isTrayType = is4CType || is6CType || isMailer6C;

  const trayMailerLidStyle: MailerLidStyle = trayMailerLidStyleInit;
  const trayMailerWallScope: MailerWallScope = isMailer6C
    ? raw.trayMailerWallScope ?? (raw.trayFrontDoubleWall ? 'sides-front' : 'sides')
    : 'sides';
  const mailerHasDoubleWalls =
    isMailer6C &&
    (trayMailerWallScope === 'sides' ||
      trayMailerWallScope === 'front' ||
      trayMailerWallScope === 'sides-front');
  const trayFourWalls = raw.boxType === 'tray-4-glued' && !!raw.trayFourWalls;
  const trayTwoPieceStyle: TwoPieceTrayStyle =
    raw.boxType === 'tray-4-with-lid' ? raw.trayTwoPieceStyle ?? '4c-standard' : '4c-standard';
  const trayTwoWalls = isMailer6C
    ? mailerHasDoubleWalls
    : raw.boxType === 'tray-4-with-lid' && trayTwoPieceStyle !== '4c-standard'
      ? false
      : isTrayType
        ? !!raw.trayTwoWalls || trayFourWalls
        : false;
  // In Two Walls / Four Walls / Mailer mode, corner locks (tabs & slots) are automatically cancelled
  const trayCornerLocks = trayTwoWalls
    ? false
    : raw.boxType === 'tray-4-with-lid' && trayTwoPieceStyle !== '4c-standard'
      ? false
      : raw.boxType === 'tray-6-locked'
        ? true
        : isTrayType
          ? raw.trayCornerLocks
          : false;
  // No cap of ours on the count (C-124): the count is his, and a span that cannot carry it is refused with the numbers
  // in emitRollOverLockWall rather than quietly reduced to six here.
  const trayWallLockCount = Math.max(0, Math.round(raw.trayWallLockCount ?? 2));
  const trayWallLockCountB = Math.max(0, Math.round(raw.trayWallLockCountB ?? 2));
  const trayWallTabWidth = Math.max(4, raw.trayWallTabWidth ?? 30);
  // The edge margin is HIS (C-125): default 20 mm, minimum 5 mm. Kept as typed here so the drawing can state a
  // margin below his minimum rather than quietly correcting it.
  const trayWallLockMargin = Math.max(0, raw.trayWallLockMargin ?? 20);
  // The 10 mm ceiling here was not a limit: with it removed the drawing keeps building to 30 mm and only the
  // geometric cap H * 0.35 stops it (measured Dec 10, tray-2pc-rollover, no verifier failure anywhere).
  // THE TONGUE IS DERIVED, NOT TYPED (C-132, his rule): board + 2.00 mm, never under his 3.00 mm minimum. The old default was
  // max(3.00, 2 x board), which made the tongue exactly as deep as the receiving opening, so it had no clearance to go in. His
  // numbers: board 3.00 -> 5.00, board 0.50 -> 2.50 floored to 3.00. Their expression (1.5 x board) is superseded by his rule.
  const trayWallTabHeight = Math.max(1, Math.min(H * 0.35, tongueHeight(d).height));
  const trayWallTabTaper = Math.max(0, Math.min(3, raw.trayWallTabTaper ?? 1));

  // Double-Wall Crease Bridge: 0 when d <= 1.0 mm; 2*d (or >= 2 manual) ONLY when d >= 1.5 mm
  const hasDoubleWallActive =
    mailerHasDoubleWalls || trayTwoWalls || trayTwoPieceStyle === 'double-wall-pair';
  const DC =
    hasDoubleWallActive && d >= 1.5 - 1e-6
      ? raw.trayDoubleCreaseAuto !== false
        ? roundHalf(2 * d)
        : Math.max(2, raw.DC ?? roundHalf(2 * d))
      : 0;

  const trayBaseOverhang = isMailer6C
    ? raw.trayBaseOverhangAuto !== false
      ? d >= 1.0 - 1e-6
        ? roundHalf(d)
        : 0
      : Math.max(0, Math.min(10, raw.trayBaseOverhang ?? 0))
    : 0;
  const lidWingBottomTaper = Math.max(0, Math.min(45, raw.lidWingBottomTaper ?? 8));
  const lidWingTopTaper = Math.max(0, Math.min(45, raw.lidWingTopTaper ?? 8));
  const lidWingCornerR = Math.max(0, Math.min(25, raw.lidWingCornerR ?? 10));
  const lidTopFlapTaper = Math.max(0, Math.min(25, raw.lidTopFlapTaper ?? 6));
  const lidTopFlapCornerR = Math.max(0, Math.min(25, raw.lidTopFlapCornerR ?? 12));

  // 6C Double with Lid (FEFCO 0427 Mailer & Hinged Variants) derived dimensions
  const trayFrontDoubleWall =
    isMailer6C && (trayMailerWallScope === 'front' || trayMailerWallScope === 'sides-front');
  const effBaseB = B + 2 * trayBaseOverhang;
  const maxMailerFL = Math.max(10, (effBaseB - 5) * 0.5);
  const defaultMailerFL = Math.min(H + DC, maxMailerFL);
  const rawMailerFL =
    raw.trayMailerFlapAuto !== false
      ? defaultMailerFL
      : Math.max(10, raw.trayMailerFlapLen ?? defaultMailerFL);

  // The values the clamp pass compares against what was asked for. This is a hand-picked list of 36 keys, NOT a
  // record of what the drawing read - it has no A, B, H, TEH, SFH or d, and every one of those moves the drawing
  // (measured 2026-12-16 by perturbing all 146 numeric parameters on all 31 families: 84 are live somewhere, 36
  // are listed here). What it is for is the clamp notes: a key in this list that came back different from the
  // value asked for gets announced. A key that is not in the list cannot produce a clamp note, and that is a real
  // gap rather than a claim that the value was unused. The measured liveness surface is
  // tools/checks/paramLiveness.check.ts; when a field needs a clamp note, add it here deliberately.
  // Keys driven by an Auto flag are left out: there the field already shows the derived number, so nothing was
  // hidden. Everything else is a clamp, and a clamp is announced.
  const USED_VALUES: Record<string, number> = {
    GL, GLA, GLA1, SNT, Ext, crashHookRiser,
    CLPA, CLFA, crashSideRightAngle,
    crashRightGap, crashRightZAP, crashRightVAP,
    snapExt, snapTongueW, snapHookDrop, snapHookAngle, snapCornerRadius, snap45Size,
    rscFlapH, SW, basicFlapStep, DxT1, DyT1,
    TFH, carryHandleTopH, CHHH, carryHandleGableH,
    trayWallLockCount, trayWallTabWidth, trayWallLockMargin, trayWallTabHeight, trayWallTabTaper,
    lidWingBottomTaper, lidWingTopTaper, lidWingCornerR, lidTopFlapTaper, lidTopFlapCornerR,
  };
  const AUTO_DRIVEN = new Set([
    'Ext', 'snapExt', 'snapTongueW', 'snap45Size', 'rscFlapH', 'SW', 'basicFlapStep',
    'TFH', 'carryHandleGableH',
    // derived from the tongue and shoulder width on every build, not a clamp of his input
    'snapHookDrop', 'snapCornerRadius',
  ]);
  for (const [key, used] of Object.entries(USED_VALUES)) {
    if (AUTO_DRIVEN.has(key)) continue;
    const asked = (raw as unknown as Record<string, unknown>)[key];
    if (typeof asked !== 'number' || !Number.isFinite(asked)) continue;
    if (Math.abs(asked - used) > 1e-9) clampNotesByKey.set(key, { from: asked, to: used });
  }
  const CLAMPED_PARAMS = Array.from(clampNotesByKey, ([key, v]) => ({ key, from: v.from, to: v.to }));
  // Notes that are not clamps, filled by the geometry as it draws. Cleared with the clamp notes.
  const FIELD_NOTES: Record<string, string> = {};
  // A clamp that nobody can read is the same as a silent one: the field row is the first place it is shown, but
  // the field can be hidden on a family, so the same sentence also goes into the notes the amber strip renders.
  // One shape for all of them, and it leads with the place rather than with a coordinate.
  for (const c of CLAMPED_PARAMS) {
    FIELD_NOTES[c.key] = clampSentence(c.key, c.from, c.to);
  }
  const trayMailerFlapLen = roundHalf(Math.max(10, Math.min(rawMailerFL, maxMailerFL)));
  const trayMailerFlapGap = Number((effBaseB - 2 * trayMailerFlapLen).toFixed(2));
  const mailerHasDoubleSides =
    trayMailerWallScope === 'sides' || trayMailerWallScope === 'sides-front';
  const mailerSideClearTotal = isCorrBoard
    ? mailerHasDoubleSides
      ? Math.max(4.0, 2.0 * DC)
      : 4.0
    : 2.0 * d;
  const mailerDepthClear = isCorrBoard ? 2.0 : d;
  const trayMailerLidW = Math.max(16, Number((A - mailerSideClearTotal).toFixed(2)));
  const trayMailerLidB =
    trayMailerLidStyle === 'ears'
      ? Math.max(12, Number((B - (isCorrBoard ? 2.0 : 0.0)).toFixed(2)))
      : Math.max(12, Number((B - mailerDepthClear).toFixed(2)));
  const trayMailerNoWingOption: NoWingLidMode =
    isMailer6C && trayMailerLidStyle === 'tuck-only'
      ? raw.trayMailerNoWingOption === 'front-tuck-ears' ||
        raw.trayMailerNoWingOption === 'side-extensions' ||
        raw.trayMailerNoWingOption === 'rounded-front'
        ? raw.trayMailerNoWingOption
        : 'none'
      : 'none';
  const trayMailerCarrySlot = isMailer6C && !!raw.trayMailerCarrySlot;
  const isDuplexMailer = isMailer6C && d < 1.5 - 1e-6;
  const defaultMailerFlapDim = isDuplexMailer
    ? Math.max(10, Math.min(H - d, roundHalf(H * 0.7)))
    : Math.max(8, roundHalf(H - d));
  const trayMailerSideFlapW = Number(
    Math.max(
      8,
      Math.min(
        trayMailerLidW * 0.48,
        raw.trayMailerSideFlapAuto !== false
          ? defaultMailerFlapDim
          : (raw.trayMailerSideFlapW ?? defaultMailerFlapDim)
      )
    ).toFixed(2)
  );
  const trayMailerClosingFlapH = Number(
    Math.max(
      8,
      raw.trayMailerClosingFlapAuto !== false
        ? defaultMailerFlapDim
        : (raw.trayMailerClosingFlapH ?? defaultMailerFlapDim)
    ).toFixed(2)
  );

  // THE LID ALLOWANCE IS THE VENDOR'S RULE, QUOTED, NOT OURS (C-121, 2026-12-16).
  // From the EVD expressions, params.paramMap, drawing scopes held in one record:
  //   EVC41201 Lid.Wss  = W+Wlc+2*LG+2*C90Y        EVC41201 Body.Wss = W+Wlc+2*BG+2*C90Y
  //   EVC41202 Lid.Wss  = W+Wlc+2*LG+2*C90Y        EVC41202 Body.Wss = W+Wlc+2*BG+2*C90Y
  //   EVC41220 Lid.Wss  = W+Wlc+2*LG+2*C90X        EVC41220 Body.Wss = W+Wlc+2*BG+2*C90X
  // with Wlc = LC(d(), DT, WILN, WOLN), LG the global .G - described in the file as "Gap between the
  // body/sleeve and the lid" and typed per template: 1, 2 and 0 in those three - and BG 0 in all three.
  // So the lid is the base's size plus its own layer correction plus 2*G. The gap is a typed number and
  // does not move with d; the thickness enters only through the layer counts.
  // MEASURED in those files at d 1.5: inside layers 2 -> 3.0, 4 -> 6.0, 6 -> 9.0, 8 -> 12.0, i.e. d per
  // inside layer, and outside layers leave the score line at 0.0 (WOLN 2, 4 and 6 all give 0.0). At d 1.5
  // the lid's score-to-score exceeds the base's by 5.0 (186.5 - 181.5) - the file's own stored numbers, not
  // an extrapolation - which is 2 layers * 1.5 + 2 * 1.0. At d 0.5 the same rule gives 3.0 mm total, 1.5
  // per side, which is bd2809bc: 228 against a 225 floor.
  // REPLACED, NOT TUNED: the corrugated branch was exactly 4*d with no gap at all (line-to-line at every
  // thickness) and the duplex branch was 2*(d + 1.1); both are gone (C-119 recorded what they were).
  // C-118 still holds: the 3D rig cannot measure this fit, because its faces are zero-thickness, so the
  // number has to come from here and not from the view.
  const lidLayerDelta = (raw.trayLidInsideLayers ?? 2) - (raw.trayBaseInsideLayers ?? 0);
  const lidGapPerSide = Math.max(0, raw.LG ?? 1.0);
  const defaultLidDelta = Math.max(0, roundHalf(lidLayerDelta * d + 2 * lidGapPerSide));
  const rawLidDelta = raw.trayLidAllowanceAuto
    ? defaultLidDelta
    : Math.abs(raw.trayLidAllowance ?? defaultLidDelta);
  // THE SIGN LIVES HERE, in the value every surface reads. An outside lid is larger than its base by the allowance and
  // an inside lid is smaller by it (Mido, 2026-12-21), so the number the field shows and the number the drawing uses
  // are the same signed number - a stored sign the field never sees is how the control came to change the words and
  // not the limit.
  const lidFitInside = raw.trayLidFit === 'inside'; // the field is typed now, so the cast goes
  const lidMagnitude = is6CType ? Math.min(rawLidDelta, Math.max(0, H - 6)) : rawLidDelta;
  const trayLidDelta = lidFitInside ? -lidMagnitude : lidMagnitude;
  const trayLidShallow5mm = raw.boxType === 'tray-4-with-lid' && !!raw.trayLidShallow5mm;
  const autoLidHVal = trayLidShallow5mm ? Math.max(12, H - 5.0) : H;
  const trayLidH =
    raw.boxType === 'tray-4-with-lid'
      ? raw.trayLidHeightAuto
        ? autoLidHVal
        : Math.max(12, raw.LH ?? autoLidHVal)
      : raw.boxType === 'tray-2pc-rollover'
        ? raw.trayLidHeightAuto
          ? Math.max(18, roundHalf(H * 0.5))
          : Math.max(14, raw.LH ?? roundHalf(H * 0.5))
        : H;
  const trayHingedHasLid = raw.trayHingedHasLid !== false;
  const trayHingedDustFlaps = trayHingedHasLid && raw.showHingedSlitDustFlaps !== false;
  const trayHingedNoWingMode: NoWingLidMode =
    trayHingedHasLid && !trayHingedDustFlaps
      ? raw.trayHingedNoWingMode === 'front-tuck-ears' || raw.trayHingedNoWingMode === 'side-extensions'
        ? raw.trayHingedNoWingMode
        : 'none'
      : 'none';
  // THE BURGER STOPS BEING A BOX BELOW H 18 (measured 2026-12-15). The lid is pinned at 18 and the base wall takes what
  // is left of H, which is a legitimate split above 18 - H still sums exactly and A and B are untouched. Below 18 the
  // base wall goes negative and the drawing stops following H at all: at A = B = 42, H 10, 12 and 14 all return the same
  // 123.50 x 78.00 blank, so three different heights draw one box. That is refused rather than drawn, and the refusal is
  // ours, not the box's.
  const burgerFamily =
    raw.boxType === 'burger-clamshell-lock' ||
    raw.boxType === 'burger-clamshell-glued' ||
    raw.boxType === 'burger-arched-front' ||
    raw.boxType === 'burger-hook-window';
  // NO BURGER HEIGHT FLOOR. The floor that lived here (18 mm, then 28 mm) was ours and came from the lid taking 65 per cent
  // of the height; at 50/50 the ear is what sets the limit, and the lock builder now refuses a size where the catch ear
  // cannot be placed beside the notch and the hook, naming the smallest height that works (measured 2026-12-23). A floor
  // here as well would duplicate that refusal and go stale the moment the corner changes.
  // THE BURGER SPLITS IN HALF (main, 2026-12-23, with the evidence): EngView F40.71 carries one wall-height parameter,
  // TPH, and it drives both halves, so the template cannot express anything but 50/50; ECMA EN 2022 page 75 draws it
  // symmetric with no height parameter; Esko publishes no parameter table; FEFCO has no burger style. Every published
  // generator splits it in half, and Dieline Studio's own output is exact half at every height (H 73 -> 36.50 + 36.50,
  // H 18 -> 9.00 + 9.00). burgerLidHeight stays, but it can only LOWER the lid now, never raise the base's share.
  // The burger's two wall heights come from the resolver above when the family has opted in (it has), and from the old
  // arithmetic otherwise. H is already their sum for an opted-in family, so nothing downstream needs to know which.
  // THE LID IS THE BASE, 1:1 (Mido, through main, 2026-12-24; Addendum 65). The published reference for the burger
  // clamshell (ECMA F40.71.00.00) is SYMMETRIC: lid and base are the same depth and it has no H parameter at all. The
  // old line took min(H/2, burgerLidHeight), so a 65/35 split was possible and did not match the reference. Now the lid
  // is exactly half the height. The 4 mm floor stays: it is the published minimum tongue length, and without it a small
  // size has no tongue to catch.
  const burgerH2 = twoWall ? roundHalf(twoWall.lid) : Math.max(4, H / 2);
  const burgerH1 = twoWall ? roundHalf(twoWall.base) : roundHalf(H - burgerH2);
  const burgerLidOverBaseMM = twoWall ? twoWall.lidOverBase : 0;
  const burgerLidOverBaseDepthMM = twoWall ? twoWall.lidOverBaseDepth : 0;
  const srpFrontH = Math.max(18, Math.min(H - 16, raw.srpFrontHeight ?? roundHalf(H * 0.35)));
  const showVentHoles = !!raw.showVentHoles;

  // Clean Front Orientation Rule (4C, 4C+Lid, 6C Trays):
  // Longer side MUST be clean front wall (zero diagonal creases); shorter side carries 45° diagonal creases.
  const supportsCleanFrontOrient =
    (raw.boxType === 'tray-4-glued' ||
      (raw.boxType === 'tray-4-with-lid' && trayTwoPieceStyle !== 'double-wall-pair') ||
      raw.boxType === 'tray-6-glued' ||
      raw.boxType === 'tray-6-locked') &&
    !trayTwoWalls &&
    !trayFourWalls;
  const trayOverrideAutoOrient = !!raw.trayOverrideAutoOrient;
  const trayAutoSwapped = supportsCleanFrontOrient && A < B && !trayOverrideAutoOrient;
  const trayEffA = trayAutoSwapped ? B : A;
  const trayEffB = trayAutoSwapped ? A : B;

  // 4C vs 6C explicit corner flap relief: 3 mm on 6-Corner (tray-6-glued), 4 mm on 4-Corner (tray-4-glued, tray-4-with-lid, sleeve-tray).
  const is4CExplicitRelief =
    raw.boxType === 'tray-4-glued' ||
    raw.boxType === 'tray-4-with-lid' ||
    raw.boxType === 'sleeve-tray';
  const defaultCornerReliefMM = is6CType
    ? INDUSTRY_CONSTANTS.TRAY_4C_CORNER_SEGMENT_MM
    : is4CExplicitRelief
      ? 4
      : INDUSTRY_CONSTANTS.TRAY_4C_CORNER_SEGMENT_MM;
  const cornerFlapReliefMM =
    raw.CSW !== undefined && Number.isFinite(Number(raw.CSW))
      ? Math.max(0, Number(raw.CSW))
      : raw.cornerFlapReliefMM !== undefined && Number.isFinite(Number(raw.cornerFlapReliefMM))
        ? Math.max(0, Number(raw.cornerFlapReliefMM))
        : defaultCornerReliefMM;
  // Default is straight (square-0) for all boards; the 15-degree taper only when the user picks it explicitly.
  const cornerFlapAngleMode: CornerFlapAngleMode =
    raw.cornerFlapAngleAuto !== false
      ? 'square-0'
      : raw.cornerFlapAngleMode === 'taper-15'
        ? 'taper-15'
        : 'square-0';

  // In 6C ONLY: scoped manual TPH override changes lid side walls/glue flap without altering base height H.
  // EngView 21.00 (D20.40.00.55 / EVF41163 / EVF41164): 6C lid width LW = B + d() (= trayEffB + trayLidDelta * 0.5).
  const trayTPH = is6CType
    ? raw.TPHAuto === false && Number.isFinite(Number(raw.TPH))
      ? Math.max(6, Number(raw.TPH))
      : Math.max(6, H - trayLidDelta)
    : Math.max(8, H);
  const trayLW = raw.boxType === 'tray-6-glued' ? trayEffB + trayLidDelta * 0.5 : trayEffB + trayLidDelta;
  const trayFH = H + (UL ? LSC : 0);
  const trayFH1 = Math.max(4, trayTPH + (UL ? LSC : 0));
  const lockWallGap = Math.min(1.5, Math.max(1.0, 2 * d));
  const lockWallSpan = is4CType ? trayEffA : trayEffB;
  const maxLockFPH = Math.max(10, Math.min(H, (lockWallSpan - 4) * 0.5));
  const rawFPH = raw.trayFPHAuto
    ? Math.max(10, Math.min(H - 5, lockWallSpan / 2 - 5))
    : Math.max(10, Math.min(H, raw.trayFPH));
  const trayFPH = Math.min(rawFPH, maxLockFPH);
  const DxT = Math.max(0.5, Math.min(raw.DxT, H * 0.28, trayTPH * 0.28));
  const DyT = Math.max(0.5, Math.min(raw.DyT, trayFPH * 0.35, H * 0.35));
  const DxFB1 = Math.max(DxT, Math.min(raw.DxFB1, H * 0.45, trayTPH * 0.45));
  const DxT2 = Math.max(0.5, Math.min(raw.DxT2, H * 0.28, trayTPH * 0.28));
  const DyT2 = Math.max(0.5, Math.min(raw.DyT2, trayFPH * 0.35, H * 0.35));
  const trayDxFB2 = raw.trayDxFB2Auto
    ? DxT2
    : Math.max(0.5, Math.min(raw.trayDxFB2, H * 0.45, trayTPH * 0.45));
  // AN ABSENT PARAMETER IS NOT ZERO AND NOT NaN (main, 2026-12-26). sleeve-tray carries no trayDxTB and no trayLCI,
  // so Math.min(undefined, ...) returned NaN and it travelled into every side-wall coordinate: 12 non-finite vertices
  // at every size. When the parameter is not set the value is the one the same expression already uses as its upper
  // bound, so nothing new is invented and a family that sets it is unchanged.
  const trayDxTB = Math.max(0, Math.min(Number.isFinite(Number(raw.trayDxTB)) ? raw.trayDxTB : H * 0.3, H * 0.3));
  // THE OLD SPELLING STILL READS (main, 2026-12-21): DxTF was ours, DxFT is EngView's. A file saved under the old name
  // carries DxTF, and its number must still be the one drawn.
  const DxFT = Math.max(1, Math.min(raw.DxFT ?? (raw as unknown as { DxTF?: number }).DxTF ?? 2, H * 0.42));
  const trayLCI = Math.max(4, Math.min(Number.isFinite(Number(raw.trayLCI)) ? raw.trayLCI : Math.max(4, trayFPH - DxT - 2), Math.max(4, trayFPH - DxT - 2)));
  const trayCT2 = Math.max(2, trayFPH - DxT - trayLCI);
  const TCR = Math.max(2, Math.min(25, raw.TCR));
  // NO SILENT CEILING (measured 2026-12-23): this used to clamp at 25, so a typed 30 was drawn as 25 and nothing said
  // so - the field showed one number and the geometry used another. The real ceiling is the notch's own half width and
  // it lives at the field (D_nt <= R) and in the emitter, which caps at the radius and warns when it does.
  const thumbNotchDepth = Math.max(
    2,
    typeof raw.thumbNotchDepth === 'number' && raw.thumbNotchDepth > 0 ? raw.thumbNotchDepth : TCR
  );
  const hangerSupported =
    raw.boxType === 'tuck-end' ||
    raw.boxType === 'snap-lock' ||
    raw.boxType === 'crash-lock' ||
    basicHasTopTuck;
  const effectiveShowHanger = raw.showHanger && hangerSupported;
  const compatibleTuckLocks = getCompatibleTuckLocks(raw.boxType, burgerStyle, basicTopClosure);
  const tuckLockSupported =
    compatibleTuckLocks.length > 0 && !(raw.boxType === 'tray-hinged-slit' && !trayHingedHasLid);
  const effectiveShowTuckLock = tuckLockSupported && !!raw.showTuckLock && !effectiveShowHanger;

  // Production Front Tuck-Lock Normalization (4 Verified Production Locks — Duplex & Corrugated caliper-aware):
  // 'pocket-thumb-lock' | 'barbed-trapezoid-lock' | 'twin-v-slit-lock' | 'standard-tuck-lock'
  const rawTLS = raw.tuckLockStyle as string;
  let tuckLockStyle: TuckLockStyle;
  if (
    rawTLS === 'pocket-thumb-lock' ||
    rawTLS === 'barbed-trapezoid-lock' ||
    rawTLS === 'twin-v-slit-lock' ||
    rawTLS === 'standard-tuck-lock'
  ) {
    tuckLockStyle = rawTLS;
  } else if (rawTLS === 'w-lock' || rawTLS === 'corrugated-w' || rawTLS === 'twin-v') {
    tuckLockStyle = 'twin-v-slit-lock';
  } else if (rawTLS === 'corrugated-tab' || rawTLS === 'ear-lock' || rawTLS === 'corrugated-ear') {
    tuckLockStyle = 'barbed-trapezoid-lock';
  } else {
    tuckLockStyle = 'pocket-thumb-lock';
  }
  // The clasp is a standard feature and is derived from the box on every build. A stored value is never used, because
  // its hook only closes at its own proportion; a stored value that disagrees is reported instead of being replaced
  // quietly. See src/engine/standards/claspStandard.ts for the rule in Mido's own words.
  const claspStandard = standardClasp({ lidPanelWidth, style: tuckLockStyle });
  // C-319 (2026-12-19): tuckLockWidth GETS AN AUTO PAIR. On, the clasp standard derives it from the box (his rule: a clasp
  // dimension is never typed); off, the number the file states is used exactly as written.
  // REVERTED 2026-12-20: the 20 mm reading was mine, not his - measured against 1.1.97.9, the drawn tongue is 88.32 x 11
  // (the lid tuck) and the face tab 52.86 x 40.50, so a 20 mm tuckLockWidth never touched the shape he pointed at. It goes
  // back to the clasp standard until he names the tongue with a measurement.
  // HIS WIDTH (Mido, 2026-12-20): the locking tongue's width is the number he sets, base 20 mm, and the height follows
  // from it through the clasp's own relation (width less 5).
  // THE AUTO PATH IS GONE (main, 2026-12-20): he has no saved projects yet, so a project that still carries the old
  // auto flag must open on the 20 mm lock - a fresh box and an opened box have to draw the same lock. The flag is read
  // and ignored rather than deleted, so an old file carrying it still parses.
  // AUTO, HIS ANSWER (Mido, 2026-12-21, through main): each clasp field carries its own Auto switch. Auto on means the
  // engine's own number - the one that is drawn today - and the field is locked with the reason in it. Auto off means
  // his number stands exactly, and a number the geometry cannot carry is refused at the field with the reason instead of
  // being quietly replaced. The defaults are chosen so that every drawing that exists today is byte-identical: the
  // width keeps his 20 mm base (Auto off), and the height and the notch keep their derivations (Auto on).
  const tuckLockWidthAuto = raw.tuckLockWidthAuto === true;
  const TUCK_LOCK_W_MIN = 10;
  const TUCK_LOCK_W_MAX = 80;
  const tuckLockWidth = tuckLockWidthAuto
    ? claspStandard.width
    : Math.min(TUCK_LOCK_W_MAX, Math.max(TUCK_LOCK_W_MIN, Number(raw.tuckLockWidth ?? 20)));
  const tthAuto = raw.tuckLockHeightAuto !== false;
  const tthDerived =
    tuckLockStyle === 'standard-tuck-lock'
      ? Math.max(4, Math.round((tuckLockWidth - 5) * 2) / 2)
      : Math.min(20, Math.max(8, Math.round(tuckLockWidth * 0.44 * 2) / 2));
  // THE FLOOR IS THE DRAWING'S OWN (Mido, 2026-12-21 09:37, through main): the field offered 8 while the drawn tongue
  // starts at 9, so the field and the drawing carried two different numbers. One number in both places: the floor the
  // field refuses below is the floor the drawing produces, and the ceiling is the 45 the field already stated.
  const TTH_MIN = 9;
  const TTH_MAX = 45;
  const TTH = tthAuto
    ? tthDerived
    : Math.min(TTH_MAX, Math.max(TTH_MIN, Number(raw.TTH ?? tthDerived)));
  const tcr2Auto = raw.tuckLockNotchAuto !== false;
  const TCR2 = tcr2Auto
    ? notchRadiusFor(tuckLockWidth)
    : Math.min(25, Math.max(0, Number(raw.TCR2 ?? notchRadiusFor(tuckLockWidth))));
  const effectiveMirror =
    (hangerSupported || basicHasAnyTuck) && isCenteredLid && !!raw.mirrorHorizontally;
  // Side dust-lip allowed on single-wall 4C/6C trays and 6C Hinged Tray with No-Wings lid ('tuck-only')
  const dustLipSupported =
    (raw.boxType === 'tray-4-glued' && !trayTwoWalls && !trayFourWalls) ||
    (raw.boxType === 'tray-4-with-lid' && trayTwoPieceStyle === '4c-standard' && !trayTwoWalls) ||
    ((raw.boxType === 'tray-6-glued' || raw.boxType === 'tray-6-locked') && !trayTwoWalls) ||
    (isMailer6C &&
      trayMailerLidStyle === 'tuck-only' &&
      (trayMailerWallScope === '4c-web' || trayMailerNoWingOption === 'side-extensions'));
  const effectiveShowTrayDustLip =
    dustLipSupported && (!!raw.showTrayDustLip || (isMailer6C && trayMailerNoWingOption === 'side-extensions'));
  // Two/Four Walls suppresses base flap glue marks (6C cover TPH flaps & 4C-with-Lid glued lid still show glue marks)
  const effectiveShowGlueMarks =
    raw.showGlueMarks &&
    !(isTrayType && trayTwoWalls) &&
    !(raw.boxType === 'tray-4-with-lid' && trayTwoPieceStyle === 'double-wall-pair');
  const effectiveShowCoverGlueMarks =
    raw.showGlueMarks &&
    !(raw.boxType === 'tray-4-with-lid' && trayTwoPieceStyle === 'double-wall-pair');
  const friesGussetD = Math.max(12, Math.min(B * 1.5, raw.friesGussetD ?? 40));
  const friesGlueBottomExt = Math.max(0, Math.min(5, raw.friesGlueBottomExt ?? 0));
  const friesCamberE = Math.max(2, Math.min(H * 0.35, raw.friesCamberE ?? 28.5));

  // Hanger Header: Euro Slot & Circle Hole ONLY
  const hangerStyle: HangerStyle = raw.hangerStyle === 'circle' ? 'circle' : 'euro';
  const hangerHeight = Math.max(14, Math.min(80, raw.hangerHeight));
  const hangerExtraLip = Math.max(0, Math.min(25, raw.hangerExtraLip ?? INDUSTRY_CONSTANTS.HANGER_EXTRA_LIP_DEFAULT_MM));
  const hangerCornerR = Math.max(0, Math.min(35, raw.hangerCornerR));
  const HHW = Math.max(8, Math.min(80, raw.HHW));
  const hangerSlotHeight = Math.max(2, Math.min(16, raw.hangerSlotHeight));
  const hangerNeckR = Math.max(1.5, Math.min(15, raw.hangerNeckR));
  const hangerCircleD = Math.max(4, Math.min(30, raw.hangerCircleD ?? 8));
  const hangerTopClearance = Math.max(2, Math.min(25, raw.hangerTopClearance));
  const OS = Math.max(0, Math.min(3, raw.OS));
  const hangerCurveLeft = Math.max(0, Math.min(30, raw.hangerCurveLeft ?? 0));
  const hangerCurveRight = Math.max(0, Math.min(30, raw.hangerCurveRight ?? 0));
  const thumbSideLabel =
    raw.boxType === 'paper-cup'
      ? 'N/A (Conical Cup)'
      : raw.boxType === 'fries-packet'
        ? 'N/A (Scoop Top)'
        : isMailer6C
          ? 'Front Tuck Edge (Lid)'
          : is6CType
            ? 'Left Lid Flap (TPH)'
            : raw.boxType === 'tray-4-with-lid'
              ? 'Lid Top Wall (A+Δ)'
              : is4CType
                ? trayTwoWalls
                  ? 'N/A (Roll-Over Walls)'
                  : 'Top Long Wall (A)'
                : raw.boxType === 'paper-bag'
                  ? 'Top Front Rim (Face A)'
                  : raw.boxType === 'simple-carton'
                    ? 'Top Major Flap (P3)'
                    : raw.boxType === 'basic'
                      ? basicTopClosure === 'tuck'
                        ? `Top Open Edge (P${openPanelIndex + 1})`
                        : basicTopClosure === 'rsc' ||
                            basicTopClosure === 'stepped-flaps' ||
                            basicTopClosure === 'tapered-flaps'
                          ? 'Top Major Flap (P3)'
                          : basicTopClosure === 'open'
                            ? 'Front Top Edge (P3)'
                            : 'N/A (Top Closure)'
                      : `Top Open Edge (P${openPanelIndex + 1})`;
  const hangerSideLabel = hangerSupported
    ? `Top Open Edge (P${openPanelIndex + 1})`
    : 'Tuck / Snap / Crash only';

  // Paper Bag derived dimensions (EngView reference: C=B/2, Y=H-C, PW1=C+10, GL=C/3, bagDist=A/3)
  const bagC = B * 0.5;
  const bagY = Math.max(0, H - bagC);
  const PW = Math.max(8, raw.PW);
  const PW1 = raw.bagPW1Auto
    ? Math.max(bagC, roundHalf(bagC + 10))
    : Math.max(bagC, raw.PW1);
  const bagGL = raw.bagGLAuto
    ? Math.max(6, roundHalf(bagC / 3))
    : Math.max(6, raw.bagGL);
  const bagCR = Math.max(1, Math.min(8, raw.bagCR));
  const bagOS = Math.max(0.5, raw.bagOS);
  const bagDistMax = Math.max(8, A - 2 * (bagCR + bagOS));
  const bagDist = Math.max(
    8,
    Math.min(bagDistMax, raw.bagDistAuto ? roundHalf(A / 3) : raw.bagDist)
  );
  const bagHHO = Math.max(1, (A - (bagDist + 2 * bagCR)) * 0.5);
  const bagVHO = Math.max(
    1,
    Math.min(Math.max(1, PW - 2 * (bagCR + bagOS)), (PW - 2 * bagCR) * 0.5)
  );

  const gmClear = Math.max(0, raw.glueMarkClearance);
  const gmSpacing = Math.max(2, raw.glueMarkSpacing);
  const gmEndMargin = Math.max(gmClear, raw.glueFlapEndMargin);

  const warnings: ValidationWarning[] = [];
  if (raw.boxType === 'paper-bag') {
    if (raw.bagCR !== bagCR) {
      warnings.push({
        code: 'BAG_HOLE_R_CLAMPED',

        messageEn: `Bag handle hole radius ${raw.bagCR} mm was changed to ${bagCR} mm (allowed range 1 to 8 mm).`,
      });
    }
    if (!raw.bagDistAuto && raw.bagDist !== bagDist) {
      warnings.push({
        code: 'BAG_HOLE_DIST_CLAMPED',

        messageEn: `Bag handle hole distance ${raw.bagDist} mm was changed to ${bagDist} mm to fit the bag width.`,
      });
    }
  }
  if (supportsCleanFrontOrient && A < B && trayOverrideAutoOrient) {
    warnings.push({
      code: 'TRAY_ORIENT_OVERRIDE',

      messageEn: 'Orientation Override Warning: A < B kept unswapped — 45° diagonal creases are placed on the longer side wall.',
    });
  }
  if (wouldMoveIfNewRule) {
    warnings.push({
      code: 'CLOSURE_ON_NARROW_SIDE',
      messageEn:
        (raw.lockOnWideSide === false
          ? 'The closure is kept where the numbers put it: on the ' + (raw.A ?? 0).toFixed(1) + ' mm panel, with B the larger side at ' + (raw.B ?? 0).toFixed(1) + ' mm. Tick "Closure on the wide side" to move it to the wide panel.'
          : 'This project was saved before the closure-on-the-wide-side rule, so it is drawn exactly as saved: the closure stays on the ' + (raw.A ?? 0).toFixed(1) + ' mm panel and B is the larger side at ' + (raw.B ?? 0).toFixed(1) + ' mm. Tick "Closure on the wide side" to move it to the wide panel - the die changes when you do.'),
    });
  }
  if (tubeReversedFlip) {
    warnings.push({
      code: 'AUTO_FLIP_B_GT_A',

      messageEn:
        'A and B were swapped so the closure sits on the wide side: it is now on the ' +
        (raw.B ?? 0).toFixed(1) +
        ' mm panel instead of the ' +
        (raw.A ?? 0).toFixed(1) +
        ' mm one. Untick "Closure on the wide side" to keep the closure where you put it.',
    });
  }
  // 1.1.57 (item 2): engine-level guard mirroring the UI clamp - 4C/6C tray walls open at most B/2.
  const is4C6CTrayType =
    raw.boxType === 'tray-4-glued' ||
    raw.boxType === 'tray-4-with-lid' ||
    raw.boxType === 'tray-6-glued' ||
    raw.boxType === 'tray-6-locked' ||
    raw.boxType === 'tray-6-double-lid';
  if (is4C6CTrayType && H > B / 2 + 1e-9) {
    warnings.push({
      code: 'TRAY_H_GT_HALF_B',

      messageEn: `Geometry warning: H (${H}) exceeds B/2 (${(B / 2).toFixed(1)}) - 4C/6C tray height is limited to B/2 and the preview clamps it at that limit.`,
    });
  }
  if (raw.boxType === 'crash-lock' || (raw.boxType === 'basic' && basicBottomClosure === 'crash-lock')) {
    if (!tubeReversedFlip && tubeSideB > tubeMainA) {
      warnings.push({
        code: 'B_GT_A',

        messageEn: 'Note: B > A. Standard crash-lock geometry assumes B ≤ A for center shelf alignment.',
      });
    }
    if (tubeSideB / 2 - Ext < crashRightGap + 1) {
      warnings.push({
        code: 'SMALL_B_EXT',

        messageEn: 'Side panel depth is small relative to Ext; bottom right edge may be tight.',
      });
    }
  }

  // C-218 (2026-12-17): board-inclusive body panels are NOT implemented here. See the note in evdBuild.
  const widths = [P1, P2, P3, P4];
  const xEdges = [0, P1, P1 + P2, P1 + P2 + P3, P1 + P2 + P3 + P4];
  const SLL = Math.min(SLL_raw, widths[lidPanelIndex] * 0.35);

  clampNotesByKey.clear();

  const panels: PanelInfo[] = widths.map((w, idx) => ({
    index: idx,
    label: idx === 0 || idx === 2 ? 'A' : idx === 1 ? 'B' : 'B-GLC',
    role: idx === lidPanelIndex ? 'lid' : idx === openPanelIndex ? 'open' : 'dust',
    x0: xEdges[idx],
    x1: xEdges[idx + 1],
    width: w,
  }));

  const paths: PolyPath[] = [];
  /**
   * Every lock half this drawing emitted, declared by the code that emitted it (see lockPairs.ts). Carried out on
   * the computed result so the acceptance check measures declared pairs instead of guessing them from the mesh.
   */
  const lockPairs: LockPairDecl[] = [];
  const dimensions: LinearDimension[] = [];
  const angles: AngleCallout[] = [];
  const runtimeMeta: {
    hasSideGlueFlap: boolean;
    sideGlueMarkCount: number;
    glueMarkReport?: GlueMarkPlacementReport;
    heelGlueMarks?: HeelGlueMarksReport;
    usedParams?: Record<string, number>;
    clampedParams?: Array<{ key: string; from: number; to: number }>;
    fieldNotes?: Record<string, string>;
    burgerRimFlare?: number;
    burgerAlpha1Deg?: number;
    burgerAlpha2Deg?: number;
    burgerHingeX?: number;
    /** Twin-tab-gusset: how far down the base front wall the slit sits, and how far the barb stands proud. */
    burgerTongueSlitDepth?: number;
    burgerTongueBarb?: number;
  } = {
    hasSideGlueFlap: false,
    sideGlueMarkCount: 0,
  };
  // Filled from the clamp pass above: what the geometry draws with, and what it changed to get there.
  runtimeMeta.usedParams = USED_VALUES;
  // Final pass. Some values are resolved after the clamp list was built, so they are compared here, where every
  // resolved value exists. These five were clamped without ever being recorded, so no note could be shown for them
  // (measured Dec 10: sleeve-tray thumb notch, fries-packet gusset and camber, bag panel width and glue flap).
  for (const [key, used, auto] of [
    ['TCR', TCR, undefined],
    ['friesGussetD', friesGussetD, undefined],
    ['friesCamberE', friesCamberE, undefined],
    ['PW1', PW1, raw.bagPW1Auto],
    ['bagGL', bagGL, raw.bagGLAuto],
    // THE CLASP FIELDS COMPARED AGAINST WHAT IS DRAWN (main, 2026-12-20): the stored value used to be checked against
    // the panel-derived standard, so a stored radius of 10 was certified while the drawing used 4.50. These three are
    // the numbers the emitter actually draws with, so a field that disagrees with the drawing now says so.
    ['tuckLockWidth', tuckLockWidth, false],
    ['TTH', TTH, raw.tuckLockHeightAuto !== false],
    ['TCR2', TCR2, raw.tuckLockNotchAuto !== false],
  ] as Array<[string, number, boolean | undefined]>) {
    if (auto) continue; // an Auto field already shows the derived number, so nothing was hidden
    // Only say it on a box that has the part: a note about a gusset on a tray is noise, and noise is what makes
    // people stop reading the notes that matter.
    if (key === 'TCR' && !raw.showThumbNotch) continue;
    if ((key === 'friesGussetD' || key === 'friesCamberE') && raw.boxType !== 'fries-packet') continue;
    if ((key === 'PW1' || key === 'bagGL') && raw.boxType !== 'paper-bag' && raw.boxType !== 'bag-evf93020') continue;
    const asked = (raw as unknown as Record<string, unknown>)[key];
    if (typeof asked !== 'number' || !Number.isFinite(asked)) continue;
    if (Math.abs(asked - used) <= 1e-9) continue;
    if (CLAMPED_PARAMS.some((c) => c.key === key)) continue;
    CLAMPED_PARAMS.push({ key, from: asked, to: used });
    FIELD_NOTES[key] = clampSentence(key, asked, used);
  }

  runtimeMeta.clampedParams = CLAMPED_PARAMS;
  runtimeMeta.fieldNotes = FIELD_NOTES;
  // A family that emits a shared feature through this context writes its note and its clamp through these, so the note
  // lands in the same record the amber strip and the parameter panel read (C-124/C-125 in the mailer side locks).
  const noteField = (key: string, text: string) => { FIELD_NOTES[key] = text; };
  // WHERE THE FLUTE CAME FROM, said where he looks (main, 2026-12-17): the note sits on GL in the parameter panel, and it
  // distinguishes a flute taken from the board from one that was assumed because the board matched nothing.
  if (isCorrBoard) {
    noteField(
      'GL',
      (fluteWasDerived ? fluteAssumptionNote(d, fluteName, fluteExact) : `Flute ${fluteName} (${FLUTE_HEIGHT_MM[fluteName].toFixed(1)} mm) chosen on this project; the glue flap is its ladder row, ${ladderGL} mm.`) +
        (glMigrated ? ` The ${storedGL} mm stored in this project was the old single corrugated value; it is drawn at ${ladderGL} mm now.` : '') +
        ` Their SlotWidth for ${fluteName} is ${slotWidthForFlute(fluteName)} mm; it is not drawn - the lock opening we draw is a different quantity (the tongue's receiving hole, C-131).`
    );
  }
  const clampField = (key: string, from: number, to: number) => { CLAMPED_PARAMS.push({ key, from, to }); };

  // Shared helper: horizontal top edge with optional inward (-Y) thumb notch (independent radius & depth)
  const emitNotchedHorizEdge = (
    x0: number,
    x1: number,
    y: number,
    maxDepth: number,
    allowNotch: boolean = raw.showThumbNotch
  ) => {
    const xa = Math.min(x0, x1);
    const xb = Math.max(x0, x1);
    const span = xb - xa;
    const effR = Math.min(TCR, span * 0.35, maxDepth);
    if (allowNotch && raw.TCR - effR > 0.05 && !warnings.some((w) => w.code === 'THUMB_NOTCH_R_CLAMPED')) {
      warnings.push({
        code: 'THUMB_NOTCH_R_CLAMPED',

        messageEn: `Thumb notch radius ${raw.TCR} mm was reduced to ${effR.toFixed(1)} mm to fit the panel (max 35% of panel width, and not deeper than the panel allows).`,
      });
    }
    const effDepth = Math.min(thumbNotchDepth, maxDepth);
    if (!allowNotch || effR < 1 || effDepth < 1) {
      paths.push({ type: 'cut', segments: [line('cut', pt(xa, y), pt(xb, y))] });
      return;
    }
    const cx = (xa + xb) * 0.5;
    // One continuous arc, always: the cut flows into the edge at both ends and closes nothing.
    // Depth is the sag of that arc and cannot pass the half width without the ends turning back,
    // so it is capped there and the cap is reported in the card.
    const dEffA = Math.min(effDepth, effR);
    if (effDepth - effR > 0.05 && !warnings.some((w) => w.code === 'THUMB_NOTCH_DEPTH_CAPPED')) {
      warnings.push({
        code: 'THUMB_NOTCH_DEPTH_CAPPED',

        messageEn: `Thumb notch depth ${effDepth.toFixed(1)} mm was capped at ${effR.toFixed(1)} mm: deeper than that the ends turn back on themselves and the notch closes a pocket.`,
      });
    }
    const radA = (effR * effR + dEffA * dEffA) / (2.0 * dEffA);
    const cyA = y + (radA - dEffA);
    const aLeftA = Math.atan2(y - cyA, -effR) * RAD2DEG;
    const aRightA = Math.atan2(y - cyA, effR) * RAD2DEG;
    paths.push({
      type: 'cut',
      segments: [
        line('cut', pt(xa, y), pt(cx - effR, y)),
        {
          kind: 'arc',
          type: 'cut',
          cx,
          cy: cyA,
          r: radA,
          startAngleDeg: aLeftA,
          endAngleDeg: aRightA,
          ccw: true,
          p1: pt(cx - effR, y),
          p2: pt(cx + effR, y),
        },
        line('cut', pt(cx + effR, y), pt(xb, y)),
      ],
    });
  };

  // Thumb notch on any straight edge: one circular arc through the two mouth points and the depth point.
  //   depth = halfW  -> semicircle (exactly the old shape)
  //   depth < halfW  -> wider, shallower arc; the cut flows into the edge at a small angle
  //   depth > halfW  -> capped at halfW and reported: past that the ends turn back and close a pocket.
  // Never a straight wall and never a closed pocket: the knife is one continuous curve.
  // The edge runs pA -> pB; (nInX, nInY) is the unit normal pointing INTO the panel, which is the
  // side the notch is cut from. The notch is centred on the edge, so the caller keeps its own
  // crease/line on either side if it wants one.
  const emitThumbNotchEdge = (
    pA: Point,
    pB: Point,
    nInX: number,
    nInY: number,
    halfW: number,
    depth: number,
    edgeType: SegmentType = 'cut'
  ): { lead: GeometrySegment[]; notch: GeometrySegment[]; tail: GeometrySegment[]; hw: number } => {
    const L = Math.hypot(pB.x - pA.x, pB.y - pA.y);
    const hwMax = L * 0.5 - 0.6;
    const hw = Math.min(halfW, hwMax);
    if (L < 1.2 || hw < 0.5) return { lead: [line(edgeType, pA, pB)], notch: [], tail: [], hw: 0 };
    const ux = (pB.x - pA.x) / L;
    const uy = (pB.y - pA.y) / L;
    const cxMid = (pA.x + pB.x) * 0.5;
    const cyMid = (pA.y + pB.y) * 0.5;
    const midS = L * 0.5;
    const d = Math.max(0.2, Math.min(depth, Math.max(0.2, hwMax * 6)));
    const sP = (s: number) => pt(pA.x + ux * s, pA.y + uy * s);
    const pStart = sP(midS - hw);
    const pEnd = sP(midS + hw);
    const n360 = (v: number) => ((v % 360) + 360) % 360;
    const aIn = Math.atan2(nInY, nInX) * RAD2DEG;
    const notch: GeometrySegment[] = [];
    // One continuous arc, always. The cut flows into the edge at both ends and nothing is closed:
    // no straight wall, no pocket. Depth is the sag; past the half width the ends would turn back on
    // themselves, so it is capped there and the cap is reported.
    const dEff = Math.min(d, hw);
    if (d - hw > 0.05 && !warnings.some((w) => w.code === 'THUMB_NOTCH_DEPTH_CAPPED')) {
      warnings.push({
        code: 'THUMB_NOTCH_DEPTH_CAPPED',

        messageEn: `Thumb notch depth ${d.toFixed(1)} mm was capped at ${hw.toFixed(1)} mm: deeper than that the ends turn back on themselves and the notch closes a pocket.`,
      });
    }
    const rad = (hw * hw + dEff * dEff) / (2 * dEff);
    const cS = pt(cxMid - nInX * (rad - dEff), cyMid - nInY * (rad - dEff));
    const c0 = Math.atan2(pStart.y - cS.y, pStart.x - cS.x) * RAD2DEG;
    const c1 = Math.atan2(pEnd.y - cS.y, pEnd.x - cS.x) * RAD2DEG;
    notch.push({
      kind: 'arc',
      type: 'cut',
      cx: cS.x,
      cy: cS.y,
      r: rad,
      startAngleDeg: c0,
      endAngleDeg: c1,
      ccw: n360(aIn - c0) <= n360(c1 - c0) + 1e-9,
      p1: pStart,
      p2: pEnd,
    });
    const lead: GeometrySegment[] = midS - hw > 0.01 ? [line(edgeType, pA, pStart)] : [];
    const tail: GeometrySegment[] = L - (midS + hw) > 0.01 ? [line(edgeType, pEnd, pB)] : [];
    return { lead, notch, tail, hw };
  };

  // Exact Analytical Line Clipper against Convex Half-Planes: a*x + b*y <= c
  const clipParametricLine = (
    px: number,
    py: number,
    vx: number,
    vy: number,
    planes: Array<{ a: number; b: number; c: number }>
  ): { p1: Point; p2: Point; len: number } | null => {
    let tMin = -1e9;
    let tMax = 1e9;
    for (let i = 0; i < planes.length; i++) {
      const pl = planes[i];
      const num = pl.c - (pl.a * px + pl.b * py);
      const den = pl.a * vx + pl.b * vy;
      if (Math.abs(den) < 1e-9) {
        if (num < 0) return null;
      } else {
        const tVal = num / den;
        if (den > 0) {
          if (tVal < tMax) tMax = tVal;
        } else {
          if (tVal > tMin) tMin = tVal;
        }
      }
      if (tMin >= tMax) return null;
    }
    const p1 = pt(px + vx * tMin, py + vy * tMin);
    const p2 = pt(px + vx * tMax, py + vy * tMax);
    return { p1, p2, len: Math.hypot(vx, vy) * (tMax - tMin) };
  };

  // Exact Convex Polygon Inset Half-Plane Line Clipper (CCW polygon vertices)
  const clipSegmentToConvexPoly = (
    px: number,
    py: number,
    vx: number,
    vy: number,
    ccwPoly: Point[],
    insetMM: number
  ): { p1: Point; p2: Point; len: number } | null => {
    const planes: Array<{ a: number; b: number; c: number }> = [];
    const nP = ccwPoly.length;
    for (let i = 0; i < nP; i++) {
      const aP = ccwPoly[i];
      const bP = ccwPoly[(i + 1) % nP];
      const ex = bP.x - aP.x;
      const ey = bP.y - aP.y;
      const eLen = Math.hypot(ex, ey);
      if (eLen < 1e-6) continue;
      // Outward normal for CCW polygon: (ey/eLen, -ex/eLen)
      const nx = ey / eLen;
      const ny = -ex / eLen;
      planes.push({ a: nx, b: ny, c: nx * aP.x + ny * aP.y - insetMM });
    }
    return clipParametricLine(px, py, vx, vy, planes);
  };

  // Shared helper: Proportional +45° up-right (/) glue marks inside a rectangular glued flap zone
  // Uncrowded distribution (capped at maxMarks; supports optional multi-row for wide seal-end flaps)
  const emitFlapGlueMarks = (
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    enabledOverride?: boolean,
    maxMarksOverride?: number,
    rowCountOverride?: number,
    clearOverride?: number
  ) => {
    if (!(enabledOverride ?? effectiveShowGlueMarks)) return;
    const rawW = Math.abs(xMax - xMin);
    const rawH = Math.abs(yMax - yMin);
    const rawLong = Math.max(rawW, rawH);
    const rawShort = Math.min(rawW, rawH);
    const effClear =
      typeof clearOverride === 'number'
        ? Math.min(clearOverride, rawShort * 0.34)
        : rawShort >= 10
          ? Math.max(3.2, Math.min(4.5, Math.max(gmClear, 3.5), rawShort * 0.28))
          : Math.max(2.0, rawShort * 0.24);
    const xA = Math.min(xMin, xMax) + effClear;
    const xB = Math.max(xMin, xMax) - effClear;
    const yA = Math.min(yMin, yMax) + effClear;
    const yB = Math.max(yMin, yMax) - effClear;
    const uw = xB - xA;
    const uh = yB - yA;
    if (uw < 1.5 || uh < 1.5) return;

    const axis: 'x' | 'y' = uw >= uh ? 'x' : 'y';
    const maxMarks = Math.max(2, maxMarksOverride ?? CAD_STANDARDS.GLUE_FLAP_MAX_MARKS_CORNER_TAB);
    const xMid = (xA + xB) * 0.5;
    const yMid = (yA + yB) * 0.5;

    if (axis === 'y') {
      // Vertical strip (e.g. paper bag seam or 4C/6C vertical corner flap): centered column of 3-4 +45° (/) slashes
      const hDiag = Math.min(uw * 0.44, Math.min(8.0, Math.max(2.0, uh * 0.11)));
      const availSpan = Math.max(0, uh - 2 * hDiag);
      let count = 1;
      let stepPitch = 0;
      if (rawLong > 12 && availSpan >= 4.0) {
        const targetPitch = Math.max(10.0, Math.min(55.0, gmSpacing * 1.6, availSpan / Math.max(1, maxMarks - 1)));
        count = Math.max(2, Math.min(maxMarks, Math.floor(availSpan / targetPitch) + 1));
        stepPitch = count > 1 ? availSpan / (count - 1) : 0;
      }
      for (let k = 0; k < count; k++) {
        const cy = yMid + (k - (count - 1) * 0.5) * stepPitch;
        paths.push({
          type: 'glueMark',
          feature: 'corner',
          segments: [line('glueMark', pt(xMid - hDiag, cy - hDiag), pt(xMid + hDiag, cy + hDiag))],
        });
      }
    } else {
      // Horizontal strip (e.g. horizontal corner flap or single-row Seal-End flap): +45° up-right (/) slashes
      const rows = Math.max(1, Math.min(2, rowCountOverride ?? 1));
      const rowH = uh / rows;
      // Longer single-row diagonal marks when rows === 1 (e.g. Seal-End top & bottom flaps)
      const hDiag =
        rows === 1
          ? Math.min(rowH * 0.45, uw * 0.14, 11.5)
          : Math.min(rowH * 0.38, uw * 0.14, 7.5);
      if (hDiag < 1.0) return;
      const availSpan = Math.max(0, uw - 2 * hDiag);
      let count = 1;
      let stepPitch = 0;
      if (rawLong > 12 && availSpan >= 4.0) {
        const targetPitch =
          rows === 1 && maxMarks >= 7
            ? Math.max(10.0, Math.min(20.0, gmSpacing * 1.1))
            : Math.max(8.5, Math.min(32.0, gmSpacing * 1.35, availSpan / Math.max(1, maxMarks - 1)));
        count = Math.max(2, Math.min(maxMarks, Math.floor(availSpan / targetPitch) + 1));
        stepPitch = count > 1 ? availSpan / (count - 1) : 0;
      }
      for (let r = 0; r < rows; r++) {
        const ry = yA + (r + 0.5) * rowH;
        for (let k = 0; k < count; k++) {
          const cx = xMid + (k - (count - 1) * 0.5) * stepPitch;
          paths.push({
            type: 'glueMark',
            feature: 'corner',
            segments: [line('glueMark', pt(cx - hDiag, ry - hDiag), pt(cx + hDiag, ry + hDiag))],
          });
        }
      }
    }
  };

  // Dedicated unified corner-flap glue mark helper (4C, 4C+Lid, and 6C Base & Lid flaps)
  // Matches reference (image_6a3ea58d.png): 3-4 uniform +45° (/) slashes centered along true trapezoid midline
  const emitCornerFlapGlueMarks = (
    hingeCoord: number,
    tipCoord: number,
    straightSideCoord: number,
    taperBaseCoord: number,
    taperTipCoord: number,
    stackAxis: 'x' | 'y',
    enabled: boolean
  ) => {
    if (!enabled) return;
    const flapLen = Math.abs(tipCoord - hingeCoord);
    const dirOut = tipCoord >= hingeCoord ? 1 : -1;
    const wBase = Math.abs(straightSideCoord - taperBaseCoord);
    const wTip = Math.abs(straightSideCoord - taperTipCoord);
    const minW = Math.min(wBase, wTip);
    if (flapLen < 12 || minW < 7) return;

    const endClear = Math.max(3.5, Math.min(5.0, flapLen * 0.14));
    const sideClear = Math.max(2.8, Math.min(5.0, minW * 0.18));
    const usableLen = flapLen - 2 * endClear;
    if (usableLen < 4.5) return;

    const count = flapLen >= 62 ? 4 : flapLen >= 20 ? 3 : 2;
    const hDiag = Math.min(8.5, (minW - 2 * sideClear) * 0.34, usableLen / (count * 1.95));
    if (hDiag < 1.6) return;

    const availSpan = Math.max(0, usableLen - 2 * hDiag);
    const stepPitch = count > 1 ? availSpan / (count - 1) : 0;

    for (let k = 0; k < count; k++) {
      const dAlong = endClear + hDiag + k * stepPitch;
      const t = Math.max(0, Math.min(1, dAlong / flapLen));
      const taperAtT = taperBaseCoord + (taperTipCoord - taperBaseCoord) * t;
      const cCross = (straightSideCoord + taperAtT) * 0.5;
      const cAlong = hingeCoord + dirOut * dAlong;
      const cx = stackAxis === 'x' ? cAlong : cCross;
      const cy = stackAxis === 'x' ? cCross : cAlong;
      paths.push({
        type: 'glueMark',
        feature: 'corner',
        segments: [line('glueMark', pt(cx - hDiag, cy - hDiag), pt(cx + hDiag, cy + hDiag))],
      });
    }
  };

  // Shared helper: Manufacturing-First Uniform Smart Glue Marks Engine
  // Applicable ONLY to Side/Seam Glue Flaps (Crash Lock, Snap Lock, Tuck End, Fries Boxes, Bags, Paper Cup).
  // Explicitly excludes 4-Corner flaps, 6-Corner flaps, and 3-Corner/Crash-Lock bottom heels.
  // Guarantees:
  //   1. Strict >= 3.0 mm clearance in all 4 directions (Left, Right, Top, Bottom) from every cut/crease edge.
  //   2. Strict >= 3.0 mm perpendicular clearance between adjacent Glue Marks.
  //   3. 100% uniform mark dimensions (equal length and angle; NEVER places clipped stubs in tapered chamfer tips).
  //   4. Symmetrical centered distribution across the safe untapered core of the Glue Flap.
  const emitSmartSideGlueMarksInPoly = (
    rawPoly: Point[],
    hingeP0: Point,
    hingeP1: Point,
    showMarksOverride?: boolean,
    maxAllowedMarks: number = Math.max(CAD_STANDARDS.GLUE_FLAP_MAX_MARKS_CARTON + 2, 10),
    spreadGuard: boolean = false
  ): number => {
    runtimeMeta.hasSideGlueFlap = true;
    const isEnabled = showMarksOverride ?? raw.showGlueMarks;
    const borderMM = Math.max(3.0, gmClear);

    // Point-to-segment & segment-to-segment distance helpers for exact clearance verification
    const ptSegDist = (p: Point, a: Point, b: Point): number => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      if (len2 < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
      return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    };
    const segSegDist = (p1: Point, p2: Point, q1: Point, q2: Point): number =>
      Math.min(
        ptSegDist(p1, q1, q2),
        ptSegDist(p2, q1, q2),
        ptSegDist(q1, p1, p2),
        ptSegDist(q2, p1, p2)
      );

    if (!isEnabled || rawPoly.length < 3) {
      runtimeMeta.glueMarkReport = {
        applicable: true,
        count: 0,
        markLengthMM: 0,
        markAngleDeg: 45,
        minClearanceLeftMM: 0,
        minClearanceRightMM: 0,
        minClearanceTopMM: 0,
        minClearanceBottomMM: 0,
        minClearanceOverallMM: 0,
        minMarkGapMM: 0,
        usableGlueAreaMM2: 0,
        flapWidthMM: 0,
        flapCoreSpanMM: 0,
        status: 'valid',
        explanation: 'Glue Marks disabled by user.',
      };
      return 0;
    }

    // Normalize polygon to CCW
    let area2 = 0;
    for (let i = 0; i < rawPoly.length; i++) {
      const a = rawPoly[i];
      const b = rawPoly[(i + 1) % rawPoly.length];
      area2 += a.x * b.y - b.x * a.y;
    }
    const ccwPoly = area2 >= 0 ? rawPoly : [...rawPoly].reverse();
    const totalFlapAreaMM2 = Math.abs(area2) * 0.5;

    const hLen = Math.hypot(hingeP1.x - hingeP0.x, hingeP1.y - hingeP0.y);
    if (hLen < 6.0) return 0;
    const ux = (hingeP1.x - hingeP0.x) / hLen;
    const uy = (hingeP1.y - hingeP0.y) / hLen;

    // Determine inward normal pointing from hinge edge into polygon centroid
    let cx = 0;
    let cy = 0;
    for (const p of ccwPoly) {
      cx += p.x;
      cy += p.y;
    }
    cx /= ccwPoly.length;
    cy /= ccwPoly.length;
    let nx = -uy;
    let ny = ux;
    if ((cx - hingeP0.x) * nx + (cy - hingeP0.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }

    // Measure flap width perpendicular to hinge
    let maxW = 0;
    for (const p of ccwPoly) {
      const wProj = (p.x - hingeP0.x) * nx + (p.y - hingeP0.y) * ny;
      if (wProj > maxW) maxW = wProj;
    }

    const usableW = maxW - 2 * borderMM;
    // Mido 19:58: the glue mark must always stay inside the glue flap. A mark tilted further toward the hinge
    // needs almost no usable width, so a flap that is too narrow for a 45-degree mark can still take a short
    // tilted one. The 3 mm inset test below is unchanged and still decides what fits.
    const narrowSliver = usableW >= 0.4 && usableW < 1.8;
    if (usableW < 0.4) {
      runtimeMeta.sideGlueMarkCount = 0;
      runtimeMeta.glueMarkReport = {
        applicable: true,
        count: 0,
        markLengthMM: 0,
        markAngleDeg: 0,
        minClearanceLeftMM: roundHalf(maxW * 0.5),
        minClearanceRightMM: roundHalf(maxW * 0.5),
        minClearanceTopMM: 0,
        minClearanceBottomMM: 0,
        minClearanceOverallMM: roundHalf(maxW * 0.5),
        minMarkGapMM: 0,
        usableGlueAreaMM2: 0,
        flapWidthMM: roundHalf(maxW),
        flapCoreSpanMM: 0,
        status: 'unsafe',
        explanation: `Glue Flap width (${maxW.toFixed(1)} mm) is too narrow to maintain ${borderMM.toFixed(1)} mm left/right clearance (requires >= ${(2 * borderMM + 2).toFixed(1)} mm).`,
      };
      warnings.push({
        code: 'GLUE_MARK_UNSAFE',

        messageEn: `Glue Flap width (${maxW.toFixed(1)} mm) is too narrow for ${borderMM.toFixed(1)} mm left/right safety clearance.`,
      });
      return 0;
    }

    // Build inset half-planes for the CCW polygon: a*x + b*y <= c
    // Also classify polygon edges into Left (outer cut), Right (hinge crease), Top (upper chamfer), Bottom (lower chamfer)
    const insetPlanes: Array<{ a: number; b: number; c: number }> = [];
    const edgeList: Array<{
      pA: Point;
      pB: Point;
      role: 'left' | 'right' | 'top' | 'bottom';
    }> = [];
    let perimeterLen = 0;
    for (let i = 0; i < ccwPoly.length; i++) {
      const aP = ccwPoly[i];
      const bP = ccwPoly[(i + 1) % ccwPoly.length];
      const ex = bP.x - aP.x;
      const ey = bP.y - aP.y;
      const eLen = Math.hypot(ex, ey);
      if (eLen < 1e-6) continue;
      perimeterLen += eLen;
      // Outward unit normal for CCW polygon
      const onx = ey / eLen;
      const ony = -ex / eLen;
      insetPlanes.push({
        a: onx,
        b: ony,
        c: onx * aP.x + ony * aP.y - borderMM,
      });

      // Classify edge direction relative to (u, n) frame
      const dotN = onx * nx + ony * ny; // +1 = outer cut (Left), -1 = hinge crease (Right)
      const dotU = onx * ux + ony * uy; // +1 = upper chamfer (Top), -1 = lower chamfer (Bottom)
      let role: 'left' | 'right' | 'top' | 'bottom' = 'left';
      if (Math.abs(dotU) > 0.32) {
        role = dotU > 0 ? 'top' : 'bottom';
      } else {
        role = dotN >= 0 ? 'left' : 'right';
      }
      edgeList.push({ pA: aP, pB: bP, role });
    }

    const pointInsideInsetPoly = (px: number, py: number, extraMargin = 0): boolean => {
      for (let i = 0; i < insetPlanes.length; i++) {
        const pl = insetPlanes[i];
        if (pl.a * px + pl.b * py > pl.c - extraMargin + 1e-3) {
          return false;
        }
      }
      return true;
    };

    let xMidOffset = maxW * 0.5;
    const widthScalesAll = spreadGuard ? [1.0, 0.85, 0.7, 0.55, 0.4] : [1.0, 0.85, 0.7];
    // 1.0/0.85/0.7 are the original v5.0 scales; 0.55/0.4 are only reached when the earlier ones leave the marks bunched (< 25% of the flap).

    let bestMarks: Array<{ p1: Point; p2: Point }> = [];
    // Distribution guard (Mido 9:25): span of mark centres along the hinge. The original v5.0 search keeps
    // the FIRST angle/width combination that yields >= 2 marks; that stays unchanged whenever those marks
    // already cover >= 40% of the flap. Only when they are bunched in a short stretch (< 25% of the flap) do we keep searching
    // the remaining combinations for the widest spread. The 3 mm inset test is unchanged and still hard.
    const markSpanAlongHinge = (ms: Array<{ p1: Point; p2: Point }>): number => {
      if (ms.length < 2) return 0;
      let lo = Infinity;
      let hi = -Infinity;
      for (const m of ms) {
        const sv = ((m.p1.x + m.p2.x) * 0.5 - hingeP0.x) * ux + ((m.p1.y + m.p2.y) * 0.5 - hingeP0.y) * uy;
        if (sv < lo) lo = sv;
        if (sv > hi) hi = sv;
      }
      return hi - lo;
    };
    const GLUE_MARK_MIN_COVER = spreadGuard ? 0.25 : 0;
    let bestAngleDeg = 45;
    let bestSegLen = 0;
    let bestCoreSpan = 0;

    const searchPass = (narrowMode: boolean): void => {
    bestMarks = []; bestAngleDeg = 45; bestSegLen = 0; bestCoreSpan = 0;
    // Narrow flaps (Mido 19:58): a 3 mm mark tilted from 60 to 85 degrees away from the across-axis, i.e. further
    // toward the hinge and never at 90. The 3 mm clearance is not reduced and the mark is not shortened.
    const offFactors = narrowMode ? [0.5, 0.45, 0.55, 0.4, 0.6] : (spreadGuard ? [0.5, 0.42, 0.36] : [0.5]);
    // 45 FIRST, EVERY TIME, AND THE TILT ONLY WHEN IT DOES NOT FIT (Mido, 2026-12-04, restated 2026-12-22:
    // "المفروض الخطوط المايلة تبقى 45 درجة"). The narrow-flap pass started its search at 60 degrees, so on a narrow
    // flap 45 was never a candidate at all - his exception had become the default. Measured on the Paper Cup
    // 200x150x225 before this change: six marks, every one at 64.9 degrees, on a flap wide enough to take 45. The
    // narrow pass now walks up from 45 in 5 degree steps and still stops at the first angle that fits, so a narrow
    // flap that genuinely cannot hold a 45 degree mark with its clearances tilts exactly as far as it must, and no
    // further. 85 remains the ceiling: a mark at 90 lies on the hinge and bonds nothing.
    const candidateAngles = narrowMode ? [45, 50, 55, 60, 65, 70, 75, 80, 85] : [45, 35, 25, 15, 0];
    const widthScales = narrowMode ? [1.0] : widthScalesAll;
    // 0.5 is the original v5.0 centre line. 0.42/0.36 (closer to the hinge) are only tried if the marks stay bunched.
    for (const offFactor of offFactors) {
    xMidOffset = maxW * offFactor;
    for (let ai = 0; ai < candidateAngles.length; ai++) {
      const angDeg = candidateAngles[ai];
      const angRad = angDeg * DEG2RAD;
      const cosA = Math.cos(angRad);
      const sinA = Math.sin(angRad);
      // Mark unit vector (+45° up-right slash when angDeg=45)
      const vx = -nx * cosA + ux * sinA;
      const vy = -ny * cosA + uy * sinA;

      for (let wsi = 0; wsi < widthScales.length; wsi++) {
        const effW = usableW * widthScales[wsi];
        // Uniform mark length across the safe core strip
        const targetSegLen = narrowMode ? 3.0 : Math.min(13.5, Math.max(3.6, effW / Math.max(0.5, cosA)));
        if (targetSegLen * cosA > usableW + 0.05) continue;
        const halfL = targetSegLen * 0.5;

        // Sweep longitudinal coordinate s along hinge to find exact domain [validMinS, validMaxS]
        // where the FULL UNCLIPPED mark [o - halfL*v, o + halfL*v] fits inside the 3.0mm-inset polygon!
        const sStart = borderMM;
        const sEnd = hLen - borderMM;
        if (sEnd <= sStart) continue;
        const sampleCount = Math.max(40, Math.min(200, Math.ceil((sEnd - sStart) / 0.5)));
        let validMinS = Infinity;
        let validMaxS = -Infinity;

        for (let si = 0; si <= sampleCount; si++) {
          const s = sStart + ((sEnd - sStart) * si) / sampleCount;
          const ox = hingeP0.x + ux * s + nx * xMidOffset;
          const oy = hingeP0.y + uy * s + ny * xMidOffset;
          const p1x = ox - halfL * vx;
          const p1y = oy - halfL * vy;
          const p2x = ox + halfL * vx;
          const p2y = oy + halfL * vy;
          if (pointInsideInsetPoly(p1x, p1y) && pointInsideInsetPoly(p2x, p2y)) {
            if (s < validMinS) validMinS = s;
            if (s > validMaxS) validMaxS = s;
          }
        }

        if (!Number.isFinite(validMinS) || validMaxS < validMinS) continue;

        const coreSpan = validMaxS - validMinS;
        // Minimum center-to-center step along u so:
        //  1) perpendicular gap between parallel marks >= borderMM (>= 3.0 mm)
        //  2) longitudinal gap between mark bounding boxes is clean and non-overlapping
        const minPerpStepU = borderMM / Math.max(0.25, cosA);
        const markProjU = targetSegLen * sinA;
        const comfortableStepU = Math.max(
          minPerpStepU + 2.0,
          markProjU + borderMM,
          Math.max(8.5, gmSpacing * 1.15)
        );
        const compactStepU = Math.max(minPerpStepU, markProjU * 0.75 + borderMM, 5.0);

        // Apply optional extra longitudinal end-padding from the chamfer transitions when coreSpan is generous
        const desiredExtraEndPad = Math.max(0, gmEndMargin - borderMM);
        const effExtraPad =
          coreSpan > compactStepU + 2 * desiredExtraEndPad
            ? desiredExtraEndPad
            : Math.max(0, (coreSpan - compactStepU) * 0.22);

        const usableSpan = Math.max(0, coreSpan - 2 * effExtraPad);
        const midS = (validMinS + validMaxS) * 0.5;

        // Try comfortable step first, then compact step
        const candidateSteps = [comfortableStepU, (comfortableStepU + compactStepU) * 0.5, compactStepU, minPerpStepU];
        for (let ci = 0; ci < candidateSteps.length; ci++) {
          const stepPitch = candidateSteps[ci];
          if (stepPitch < minPerpStepU - 1e-4) continue;

          let count = usableSpan < stepPitch - 1e-4 ? 1 : Math.floor(usableSpan / stepPitch) + 1;
          count = Math.max(1, Math.min(maxAllowedMarks, count));
          // Use equal-margin centered distribution so outer marks sit comfortably away from top/bottom slanted cuts
          const actualStep =
            count > 1
              ? Math.max(stepPitch, Math.min(usableSpan / (count - 1), usableSpan / (count - 0.35)))
              : 0;
          if (count > 1 && (count - 1) * actualStep > coreSpan + 1e-3) continue;

          const marks: Array<{ p1: Point; p2: Point }> = [];
          for (let mi = 0; mi < count; mi++) {
            const s = count > 1 ? midS + (mi - (count - 1) * 0.5) * actualStep : midS;
            const ox = hingeP0.x + ux * s + nx * xMidOffset;
            const oy = hingeP0.y + uy * s + ny * xMidOffset;
            const pA = pt(ox - halfL * vx, oy - halfL * vy);
            const pB = pt(ox + halfL * vx, oy + halfL * vy);
            if (pointInsideInsetPoly(pA.x, pA.y) && pointInsideInsetPoly(pB.x, pB.y)) {
              marks.push({ p1: pA, p2: pB });
            }
          }

          if (marks.length >= 2) {
            if (bestMarks.length < 2) {
              bestMarks = marks;
              bestAngleDeg = angDeg;
              bestSegLen = targetSegLen;
              bestCoreSpan = coreSpan;
            } else if (marks.length > bestMarks.length) {
              bestMarks = marks;
              bestAngleDeg = angDeg;
              bestSegLen = targetSegLen;
              bestCoreSpan = coreSpan;
            } else if (
              spreadGuard &&
              marks.length >= bestMarks.length &&
              markSpanAlongHinge(marks) > markSpanAlongHinge(bestMarks) + 1e-6
            ) {
              bestMarks = marks;
              bestAngleDeg = angDeg;
              bestSegLen = targetSegLen;
              bestCoreSpan = coreSpan;
            }
            // Short glue flaps (Mido, Dec 7): do not stop at the first two marks. Keep stepping down the
            // spacing until a third mark fits inside the same 3 mm rules, and stop there. A flap that
            // already carries three or more keeps the comfortable spacing it has today.
            if (bestMarks.length >= 3) break;
            continue;
          }
          if (marks.length > bestMarks.length) {
            bestMarks = marks;
            bestAngleDeg = angDeg;
            bestSegLen = targetSegLen;
            bestCoreSpan = coreSpan;
          }
        }
        if (bestMarks.length >= 2 && markSpanAlongHinge(bestMarks) >= GLUE_MARK_MIN_COVER * hLen) break;
      }
      if (bestMarks.length >= 2 && markSpanAlongHinge(bestMarks) >= GLUE_MARK_MIN_COVER * hLen) break;
    }
    if (bestMarks.length >= 2 && markSpanAlongHinge(bestMarks) >= GLUE_MARK_MIN_COVER * hLen) break;
    }
    };

    if (narrowSliver) {
      searchPass(true);
    } else {
      searchPass(false);
      if (bestMarks.length === 0 && maxW < 12.0) searchPass(true);
    }

    // Emit the uniform glue marks
    for (const m of bestMarks) {
      paths.push({
        type: 'glueMark',
        segments: [line('glueMark', m.p1, m.p2)],
      });
    }

    // Compute exact clearance metrics for GlueMarkPlacementReport
    let minLeft = Infinity;
    let minRight = Infinity;
    let minTop = Infinity;
    let minBottom = Infinity;
    for (const m of bestMarks) {
      for (const e of edgeList) {
        const dSeg = segSegDist(m.p1, m.p2, e.pA, e.pB);
        if (e.role === 'left' && dSeg < minLeft) minLeft = dSeg;
        if (e.role === 'right' && dSeg < minRight) minRight = dSeg;
        if (e.role === 'top' && dSeg < minTop) minTop = dSeg;
        if (e.role === 'bottom' && dSeg < minBottom) minBottom = dSeg;
      }
    }
    if (!Number.isFinite(minLeft)) minLeft = borderMM;
    if (!Number.isFinite(minRight)) minRight = borderMM;
    if (!Number.isFinite(minTop)) minTop = borderMM;
    if (!Number.isFinite(minBottom)) minBottom = borderMM;

    let minGap = Infinity;
    for (let i = 0; i + 1 < bestMarks.length; i++) {
      const g = segSegDist(bestMarks[i].p1, bestMarks[i].p2, bestMarks[i + 1].p1, bestMarks[i + 1].p2);
      if (g < minGap) minGap = g;
    }
    if (!Number.isFinite(minGap)) minGap = 0;

    const minOverall =
      bestMarks.length > 0
        ? Math.min(minLeft, minRight, minTop, minBottom, bestMarks.length > 1 ? minGap : Infinity)
        : 0;
    const usableArea = Math.max(0, totalFlapAreaMM2 - perimeterLen * borderMM);

    let status: GlueMarkPlacementReport['status'] = 'valid';
    let explanation = `${bestMarks.length} uniform Glue Marks (${bestSegLen.toFixed(1)} mm @ ${bestAngleDeg}°) placed with >= ${minOverall.toFixed(1)} mm safety clearance on all 4 sides.`;
    if (bestMarks.length === 1) {
      status = 'reduced';
      explanation = `Short Glue Flap core (${bestCoreSpan.toFixed(1)} mm): reduced to 1 uniform Glue Mark to preserve >= ${borderMM.toFixed(1)} mm safety clearance from top/bottom chamfer cuts.`;
      warnings.push({
        code: 'GLUE_MARK_REDUCED',

        messageEn: explanation,
      });
    } else if (bestMarks.length === 0) {
      status = 'unsafe';
      explanation = `Glue Flap height/chamfer leaves insufficient core area for ${borderMM.toFixed(1)} mm safety clearance. Reduce GLA/GLA1 or increase H/GL.`;
      warnings.push({
        code: 'GLUE_MARK_UNSAFE',

        messageEn: explanation,
      });
    }

    runtimeMeta.glueMarkReport = {
      applicable: true,
      count: bestMarks.length,
      markLengthMM: Number(bestSegLen.toFixed(2)),
      markAngleDeg: bestAngleDeg,
      minClearanceLeftMM: Number(minLeft.toFixed(2)),
      minClearanceRightMM: Number(minRight.toFixed(2)),
      minClearanceTopMM: Number(minTop.toFixed(2)),
      minClearanceBottomMM: Number(minBottom.toFixed(2)),
      minClearanceOverallMM: Number(minOverall.toFixed(2)),
      minMarkGapMM: Number(minGap.toFixed(2)),
      usableGlueAreaMM2: Math.round(usableArea),
      flapWidthMM: Number(maxW.toFixed(2)),
      flapCoreSpanMM: Number(bestCoreSpan.toFixed(2)),
      status,
      explanation,
    };

    runtimeMeta.sideGlueMarkCount =
      runtimeMeta.sideGlueMarkCount === 0
        ? bestMarks.length
        : Math.min(runtimeMeta.sideGlueMarkCount, bestMarks.length);
    return bestMarks.length;
  };

  // Shared helper: Side Glue Flap (GL) with strict >= 3.0 mm die-maker clearance & bleed-exclusion tags
  const emitSideGlueFlap = (
    xCrease: number,
    yBotBase: number,
    yTopBase: number,
    flapGL: number,
    topAngleDeg: number,
    botAngleDeg: number,
    showMarksOverride?: boolean
  ) => {
    const gTopDrop = flapGL / Math.tan(topAngleDeg * DEG2RAD);
    const gBotRise = flapGL / Math.tan(botAngleDeg * DEG2RAD);
    const gTopY = yTopBase - gTopDrop;
    const gBotY = Math.min(gTopY - 2, yBotBase + gBotRise);
    const flapPoly = [
      pt(xCrease, yBotBase),
      pt(xCrease, yTopBase),
      pt(xCrease - flapGL, gTopY),
      pt(xCrease - flapGL, gBotY),
    ];
    paths.push({
      type: 'cut',
      isGlueFlap: true,
      segments: polylineToSegments('cut', [
        pt(xCrease, yTopBase),
        pt(xCrease - flapGL, gTopY),
        pt(xCrease - flapGL, gBotY),
        pt(xCrease, yBotBase),
      ]),
    });
    paths.push({
      type: 'crease',
      isGlueHinge: true,
      segments: [line('crease', pt(xCrease, yBotBase), pt(xCrease, yTopBase))],
    });

    emitSmartSideGlueMarksInPoly(
      flapPoly,
      pt(xCrease, yBotBase),
      pt(xCrease, yTopBase),
      showMarksOverride
    );
  };

  // ---- Crash-Lock Bottom Heel Glue Marks (item 3, Mido 8 Dec) --------------------------------
  // 45 degree diagonals parallel to the heel's diagonal crease, packed inside the bonded region.
  // Both hard rules hold by construction rather than by tuned margins: at least HEEL_MARK_MIN_GAP
  // between adjacent marks measured perpendicular, and at least HEEL_MARK_CUT_CLEAR from every cut
  // and crease. The heel is expressed as half-planes, eroded by the clearance, then sliced by the
  // 45 degree family, so no mark can sit closer than the clearance to an edge and no two marks can
  // sit closer than the gap.
  //
  // crashHeelBondRegion picks the region:
  //   'footprint'      (default) only the part of the heel that actually bonds, i.e. the side of
  //                    the heel's diagonal crease where the crash panel makes contact.
  //   'whole-triangle' the whole heel trapezoid, the old behaviour, kept behind the flag.
  // Mido's own voice on 2026-12-09 14:08 supersedes the 4.0 mm minimum in the Dec 8 forwarded spec
  // (which was a proposal, not his standard): 3.0 mm between adjacent marks, and 3.0 mm margin from
  // every edge of the region. The 4.0 figure is recorded here as superseded so nobody restores it by
  // accident. The margin and the gap are the same number by his instruction, but they are separate
  // rules in the code and must stay separate.
  const HEEL_MARK_MIN_GAP = 3.0;
  const HEEL_MARK_MAX_SPREAD = 10.0;
  // Two to four lines (Mido, 15:34 text read by main: two to four, two is a normal case now, not an
  // exception), and the placement is chosen for length rather than for coverage.
  const HEEL_MARK_MIN_STRIPS = 2;
  const HEEL_MARK_MAX_STRIPS = 4;
  const HEEL_MARK_CUT_CLEAR = 3.0;
  // Crease clearance, main 18:08: his rule is 3 mm clear of cutting geometry, and a crease is not
  // cutting geometry. His reference holds 1.6 mm to the top crease, measured off the screenshot.
  // Cuts keep 3.0. The perforated diagonal is not a boundary of the joint at all (see the laid-plane
  // loop below), so it is not part of this question. 2.2 is measured, not chosen: it is the tightest
  // crease clearance that still lands every mark inside the bonded contact area (heelBondLanding
  // +0.20 mm; 2.0 gives -0.08, 1.6 gives -1.06).
  const HEEL_MARK_CREASE_CLEAR = 2.2;
  // The bond edge on that crease side is the crash-lock relief cut, so the clearance has to follow it:
  // a box drawn with a 3 mm relief leaves the marks 0.15 mm past the edge of the glue at a flat 2.2.
  // 2.2 is kept as the floor (his reference holds 1.6 mm to the crease, so the floor is not raised
  // further), and the clearance is reliefGap + 0.2 above it. At the default relief of 2 mm this is
  // 2.2, exactly as before.
  // Shortest chord a mark may occupy. Below this a mark stops reading as a glue mark on the
  // die-line and turns into a nick, so the count is chosen only over chords this long and no
  // candidate is ever picked and then dropped.
  const HEEL_MARK_MIN_CHORD = 6.0;
  // Every mark on a heel must also be at least this fraction of the longest chord available there,
  // so a set never mixes one long mark with a stub at the corner.
  const HEEL_MARK_LEN_RATIO = 0.5;
  // The band the marks live in (main, 17:52): pack them where they can be longest instead of
  // spreading them across the whole usable stretch, which pushed the outer two down to the stub
  // floor. A mark has to be at least this fraction of the longest chord, and 0.75 is the spread his
  // own reference shows: his four marks are 23.9 to 31.7 mm, a ratio of 0.75.
  const HEEL_MARK_BAND_RATIO = 0.75;
  // Mido, 13:27 voice note (2026-12-09): the heel hatch runs the wrong way, so the family below is
  // reversed. The region stays the heel trapezoid, which already clips every mark inside it with the
  // clearance held: 'footprint' was tried as the default and collapses the default 100x70x150 heel
  // to a single 78 mm chord, which is a line, not a hatch.
  const crashHeelBondRegion: 'footprint' | 'whole-triangle' =
    raw.crashHeelBondRegion === 'footprint' ? 'footprint' : 'whole-triangle';
  // Where the marks sit: the receiving flap below the dashed diagonal (his 13:33 note) or the
  // heel trapezoid itself, which is where they used to be and stays behind this input.
  // Back on the heel trapezoid itself: Mido's 13:39 voice note withdraws the receiving-flap
  // reading. The marks stay on the trapezoid that folds over and glues, but only on the part of it
  // that is actually covered once it lies on the receiving flap. The receiving flap placement stays
  // available behind this input.
  const crashHeelMarkRegion: 'receiving-flap' | 'heel-trapezoid' =
    raw.crashHeelMarkRegion === 'receiving-flap' ? 'receiving-flap' : 'heel-trapezoid';
  // Which line the mark field starts at. Mido's 17:39 voice note has the marks running from the
  // thick line to the end of the fold square with no inner inset; the thick line is either the
  // panel crease at the heel's top edge or the diagonal crease inside the triangle, and that is the
  // one open question. It is a named input so his answer moves one value, not the code.
  const crashHeelMarkStartLine: 'panel-crease' | 'diagonal-crease' =
    raw.crashHeelMarkStartLine === 'diagonal-crease' ? 'diagonal-crease' : 'panel-crease';
  // Direction of the line family on the heel, in degrees from the +x axis of the blank with y up.
  // Mido's 14:41 voice note asked to see the family turned, so it is an input. He tried 115 at 14:47
  // and went back at 15:14, drawing the lines on the carton himself: those strokes measure about 27
  // degrees up to the right, which is the family square to the slanted left edge, 160 in his
  // numbering.
  //
  // SIGN FIXED AT 17:59 on his reference screenshot. Measured off the image, his four marks are
  // signed -45 deg in image coordinates (y down), i.e. they run up to the right, parallel to the
  // perforated diagonal in the glue-flap triangle, at 45.3, 45.3, 45.2 and 45.0 deg. This family was
  // on the other diagonal (-45 here, down to the right), which is 90 deg off and is why the numbers
  // all passed while the picture looked nothing like his. +45 is the up-to-the-right family.
  const rawHeelAngle = (raw as unknown as Record<string, unknown>).crashHeelMarkAngleDeg;
  const crashHeelMarkAngleDeg =
    typeof rawHeelAngle === 'number' && Number.isFinite(rawHeelAngle) ? rawHeelAngle : 45;

  type HeelPlane = { a: number; b: number; c: number; kind?: 'cut' | 'crease' }; // a*x + b*y <= c

  const heelClip = (poly: Array<[number, number]>, hp: HeelPlane): Array<[number, number]> => {
    if (poly.length === 0) return poly;
    const out: Array<[number, number]> = [];
    const val = (p: [number, number]) => hp.a * p[0] + hp.b * p[1] - hp.c;
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i];
      const nxt = poly[(i + 1) % poly.length];
      const vc = val(cur);
      const vn = val(nxt);
      if (vc <= 1e-12) out.push(cur);
      if ((vc < -1e-12 && vn > 1e-12) || (vc > 1e-12 && vn < -1e-12)) {
        const t = vc / (vc - vn);
        out.push([cur[0] + (nxt[0] - cur[0]) * t, cur[1] + (nxt[1] - cur[1]) * t]);
      }
    }
    return out;
  };

  const heelArea = (poly: Array<[number, number]>): number => {
    let a = 0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return Math.abs(a) * 0.5;
  };

  const emitCrashLockHeelGlueMarks = (
    bx0: number,
    bx1: number,
    effDrop: number,
    leftAngDeg: number,
    rightAngDeg: number,
    enabled: boolean,
    extInward = 0,
    receivingPoly?: Array<[number, number]>,
    // Index into receivingPoly of the perforated diagonal, the edge from pShelfR to pCreaseTop.
    // Defaults to 0, which is how the caller builds that polygon.
    perforatedEdgeIndex = 0,
    // The crash-lock relief cut: how far inside the panel line the receiving flap's own edge sits.
    // It was hardcoded at 2 here, which is only its default; a box drawn with a wider relief had the
    // marks clipped to a line that is not on the drawing. Passed in now (crashRightGap).
    reliefGap = 2
  ) => {
    // The validation layer has to be able to see a heel that took no marks, so the summary is
    // written on the paths that return early as well. A call that does place marks overwrites it.
    if (!runtimeMeta.heelGlueMarks) {
      runtimeMeta.heelGlueMarks = { count: 0, spacingMM: 0, regionAreaMM2: 0, safeAreaMM2: 0, totalGlueMM: 0 };
    }
    if (!enabled || effDrop < 8) return;
    // EXT does not shorten the heel trapezoid. Measured off the drawing (tools/checks/tmpExtDiff.ts):
    // the Ext parameter moves the NEIGHBOURING flap's bottom edge from y = -35 at Ext 0 to y = -45 at
    // Ext 10, and leaves the heel trapezoid itself unchanged. That extra 10 mm is the locking tongue
    // on the other flap, which tucks into the lock and never enters the bond, so the marks keep the
    // trapezoid's full depth at every EXT. extInward stays in the signature for the caller but does
    // not shrink the region.
    void extInward;
    const bondedDrop = effDrop;
    if (bondedDrop < 8) return;
    const tanL = Math.tan(leftAngDeg * DEG2RAD);
    const tanR = Math.tan(rightAngDeg * DEG2RAD);
    const dxL = effDrop / tanL;
    const dxR = effDrop / tanR;
    const topL: [number, number] = [bx0, 0];
    const topR: [number, number] = [bx1, 0];
    const botL: [number, number] = [bx0 + dxL, -effDrop];
    const botR: [number, number] = [bx1 - dxR, -effDrop];

    // Which region carries the marks. Mido, 13:33 voice note (2026-12-09): the marks belong on
    // the receiving flap, the shape on the left whose upper-left edge is the alternating red and
    // green diagonal, not inside the heel trapezoid. That receiving shape is the mirror of the
    // heel across the panel crease: apex on the crease at bx0, down the panel line to the bottom
    // edge, and back along the bottom edge to where the 45 degree dashed diagonal starts. It is
    // the surface the folded heel actually bonds to.
    // The left shape is the bonded corner of the receiving flap as the die-line draws it, handed in
    // by the caller from the same points it puts on the paper: the part of the main flap beyond the
    // perforated diagonal. A modelled triangle here gave 379 mm2, so the strips could not be placed
    // inside the real overlap at all. The triangle stays only as the fallback for a caller that has
    // no drawn flap to hand over. The measured bonded region at the default box is 930.07 mm2 (Ext
    // 10, 4 marks, 98.81 mm of glue); the older 774.2 mm2 figure in this file was that region while
    // the perforated diagonal was still clipping it, and it is not the bond area.
    const receiving: Array<[number, number]> =
      receivingPoly && receivingPoly.length >= 3
        ? receivingPoly.map(([x, y]) => [x, y] as [number, number])
        : [
            [bx0 - reliefGap, 0],
            [bx0 - reliefGap, -bondedDrop],
            [bx0 - bondedDrop, -bondedDrop],
          ];
    const receivingPlanes: HeelPlane[] = [
      // The receiving flap's own edge sits reliefGap inside the panel line (the crash-lock relief
      // cut); clipping to bx0 alone left the marks 1 mm from that cut.
      { a: 1, b: 0, c: bx0 - reliefGap }, // flap edge: x <= bx0 - reliefGap
      { a: 0, b: -1, c: bondedDrop }, // bottom edge of the bonded area: y >= -bondedDrop
      // dashed diagonal x - y = bx0, the bonded side is x - y >= bx0, normal unit
      { a: -Math.SQRT1_2, b: Math.SQRT1_2, c: -bx0 * Math.SQRT1_2 },
      // the neighbouring cut leaves the far corner along x + y = bx0 - 2*effDrop; without this the
      // marks at that corner land 1 mm from it, under the 3 mm clearance
      { a: -Math.SQRT1_2, b: -Math.SQRT1_2, c: -(bx0 - 2 * bondedDrop) * Math.SQRT1_2 },
    ];

    // Heel as half-planes, normals pointing into the heel.
    const planes: HeelPlane[] = [
      { a: 0, b: 1, c: 0, kind: 'crease' }, // top crease: y <= 0
      // EXT is taken inward here too: the bonded part of the trapezoid stops at the EXT band, and
      // the side cuts keep their own slope, so the remainder is the same trapezoid, cut short.
      { a: 0, b: -1, c: bondedDrop, kind: 'cut' }, // bottom edge of the bonded area: y >= -bondedDrop
    ];
    // Left cut edge, walking topL -> botL: the heel is on the +cross side, so
    // -effDrop*x - dxL*y <= -effDrop*bx0 with the normal made unit.
    const lLen = Math.hypot(effDrop, dxL);
    planes.push({
      a: -effDrop / lLen,
      b: -dxL / lLen,
      c: (-effDrop * bx0) / lLen,
    });
    // Right cut edge, walking topR -> botR: the heel is on the -cross side, so
    // effDrop*x - dxR*y <= effDrop*bx1.
    const rLen = Math.hypot(effDrop, dxR);
    planes.push({
      a: effDrop / rLen,
      b: -dxR / rLen,
      c: (effDrop * bx1) / rLen,
    });

    const whole: Array<[number, number]> = [topL, topR, botR, botL];
    const useReceiving = crashHeelMarkRegion !== 'heel-trapezoid';
    let region: Array<[number, number]> = useReceiving ? receiving : whole;
    const activePlanes: HeelPlane[] = useReceiving ? [...receivingPlanes] : [...planes];
    if (!useReceiving && (crashHeelBondRegion === 'footprint' || crashHeelMarkStartLine === 'diagonal-crease')) {
      // Diagonal crease from the heel's top-left corner to its bottom-right corner; the bonded
      // side is the one holding the bottom-left corner.
      const dx = botR[0] - topL[0];
      const dy = botR[1] - topL[1];
      let a = -dy;
      let b = dx;
      const len = Math.hypot(a, b);
      a /= len;
      b /= len;
      const side = a * (botL[0] - topL[0]) + b * (botL[1] - topL[1]);
      if (side < 0) {
        a = -a;
        b = -b;
      }
      const diag: HeelPlane = { a, b, c: a * topL[0] + b * topL[1], kind: 'crease' };
      activePlanes.push(diag);
      region = heelClip(whole, diag);
    }

    if (!useReceiving) {
      // The marks go inside the real bonded overlap, not the whole trapezoid (Mido, 14:31 voice note
      // read by main: the green boundary covers about half the shape). The overlap is the trapezoid
      // intersected with the left shape turned 90 degrees and laid from the trapezoid's top-left
      // corner, the region Mido marked in green. Counter-clockwise is the direction that reproduces
      // that overlap. The area it yields is 930.07 mm2 at the default box (Ext 10); the 774.2 mm2 /
      // 48 percent quoted here before was measured while the perforated diagonal still clipped the
      // region, so it understated the bond area.
      const rot: Array<[number, number]> = receiving.map(([x, y]) => [-y, x]);
      let anchor = rot[0];
      for (const q of rot) if (q[1] > anchor[1] || (q[1] === anchor[1] && q[0] < anchor[0])) anchor = q;
      const laid: Array<[number, number]> = rot.map(([x, y]) => [x - anchor[0] + topL[0], y - anchor[1] + topL[1]]);
      const cxL = laid.reduce((t, q) => t + q[0], 0) / laid.length;
      const cyL = laid.reduce((t, q) => t + q[1], 0) / laid.length;
      const laidPlanes: HeelPlane[] = [];
      for (let i = 0; i < laid.length; i++) {
        const q0 = laid[i];
        const q1 = laid[(i + 1) % laid.length];
        let a = q1[1] - q0[1];
        let b = q0[0] - q1[0];
        const len = Math.hypot(a, b);
        if (len < 1e-12) continue;
        a /= len;
        b /= len;
        let c = a * q0[0] + b * q0[1];
        if (a * cxL + b * cyL > c) { a = -a; b = -b; c = -c; }
        // An edge that lands on y = 0 is the panel crease itself; every other edge of the laid flap
        // is its outline, a cut.
        const kind: 'cut' | 'crease' = Math.abs(a) < 1e-9 && b > 0 ? 'crease' : 'cut';
        // THE PERFORATION IS NOT A BOUNDARY OF THE GLUE JOINT (main, 18:14). The perforated
        // diagonal is the receiving flap's own first edge seen inside the overlap: the flap carries
        // on past it, so the joint carries on past it too. It is a fold line running through the
        // joint, not the edge of it, and clipping the marks there was us being conservative about a
        // boundary that is not a boundary. Measured on Mido's reference: his four marks cross this
        // line by up to 5.7 mm, and with it treated as a boundary the same rules give 80.4 mm of
        // glue against his 109.1, while with it open they give 99.4 mm at 5.18 mm spacing, which is
        // the band his picture shows. Do not re-tighten this: it is not a clearance question, the
        // line is not cutting geometry at all.
        if (i === perforatedEdgeIndex) continue;
        laidPlanes.push({ a, b, c, kind });
      }
      const bondedRegion = activePlanes.reduce((poly, hp) => heelClip(poly, hp), region);
      const overlapRegion = laidPlanes.reduce((poly, hp) => heelClip(poly, hp), bondedRegion);
      (globalThis as unknown as Record<string, unknown>).__heelAreas = {
        bonded: heelArea(bondedRegion),
        covered: heelArea(overlapRegion),
        exposed: heelArea(bondedRegion) - heelArea(overlapRegion),
      };
      if (overlapRegion.length >= 3 && heelArea(overlapRegion) > 0) {
        region = overlapRegion;
        activePlanes.push(...laidPlanes);
      }
    }

    if (false) {
      // The region is the whole bonded trapezoid: Mido, 13:45 voice note, "the strips repeat and fill
      // the trapezoid shape", after both covered-part models (mirror across the panel line and the
      // rotated left shape) produced a single strip he does not want. EXT still comes out of the
      // trapezoid, so the region is the trapezoid cut short at the EXT band.
      const bondedRegion = activePlanes.reduce((poly, hp) => heelClip(poly, hp), region);
      (globalThis as unknown as Record<string, unknown>).__heelAreas = {
        bonded: heelArea(bondedRegion),
        covered: heelArea(bondedRegion),
        exposed: 0,
      };
    }

    // Erode by the margin: with unit normals, moving the line in is c -= clearance. Cuts keep the
    // 3 mm Mido stated; creases hold the 1.6 mm his own reference uses (main, 18:08).
    // The bond edge on the crease side is the crash-lock relief cut, so that clearance follows it:
    // with a flat 2.2 a box drawn with a 3 mm relief put the marks 0.15 mm past the edge of the glue.
    // The floor stays 2.2 (his reference holds 1.6 mm to the crease) and the clearance is
    // reliefGap + 0.2 above it, which is 2.2 at the default relief of 2 mm, exactly as before.
    const creaseClear = Math.max(HEEL_MARK_CREASE_CLEAR, reliefGap + 0.2);
    const safe = activePlanes.reduce(
      (poly, hp) =>
        heelClip(poly, {
          a: hp.a,
          b: hp.b,
          c: hp.c - (hp.kind === 'crease' ? creaseClear : HEEL_MARK_CUT_CLEAR),
        }),
      region
    );
    if (safe.length < 3 || heelArea(safe) <= 0) {
      runtimeMeta.heelGlueMarks = {
        count: 0,
        spacingMM: 0,
        regionAreaMM2: heelArea(region),
        safeAreaMM2: safe.length >= 3 ? heelArea(safe) : 0,
        totalGlueMM: 0,
      };
      return;
    }

    // The line family: direction u at crashHeelMarkAngleDeg, so a line is n . p = k with n the unit
    // normal to u, and k is already the perpendicular distance, so spacing between neighbours is
    // just the difference in k. -45 reproduces the x + y = k family that was here before.
    const heelRad = crashHeelMarkAngleDeg * DEG2RAD;
    const ux = Math.cos(heelRad);
    const uy = Math.sin(heelRad);
    const nx = -uy;
    const ny = ux;
    let kMin = Infinity;
    let kMax = -Infinity;
    for (const p of safe) {
      const k = nx * p[0] + ny * p[1];
      kMin = Math.min(kMin, k);
      kMax = Math.max(kMax, k);
    }
    // Count from the span, never more than four marks on a heel: a small heel gets fewer marks
    // rather than marks closer than the 3 mm minimum, and a large heel spreads them up to 10 mm.
    // Chord of the family at a given k, inside the margined region.
    const chordAt = (k: number): { p0: [number, number]; p1: [number, number]; len: number } | null => {
      let seg = heelClip(safe, { a: nx, b: ny, c: k });
      seg = heelClip(seg, { a: -nx, b: -ny, c: -k });
      if (seg.length < 2) return null;
      let p0 = seg[0];
      let p1 = seg[0];
      let tMin = ux * seg[0][0] + uy * seg[0][1];
      let tMax = tMin;
      for (const p of seg) {
        const t = ux * p[0] + uy * p[1];
        if (t < tMin) {
          tMin = t;
          p0 = p;
        }
        if (t > tMax) {
          tMax = t;
          p1 = p;
        }
      }
      return { p0, p1, len: Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) };
    };

    // The chord profile of a convex region peaks somewhere in the middle and falls to zero at both
    // ends of k, so each side of the peak is monotone and a bisection finds where a line stops
    // being a real line. That usable stretch is where the lines live: they are spread evenly across
    // it, so the first and last sit on the boundary of what still counts as a mark rather than on a
    // corner where the chord is zero.
    const chordLen = (k: number) => {
      const c = chordAt(k);
      return c ? c.len : 0;
    };
    const PROF = 200;
    let maxChord = 0;
    let kBest = kMin;
    for (let i = 0; i <= PROF; i++) {
      const k = kMin + ((kMax - kMin) * i) / PROF;
      const L = chordLen(k);
      if (L > maxChord) {
        maxChord = L;
        kBest = k;
      }
    }
    if (maxChord <= 0) return;
    // Lines, not bands (Mido, 14:36). Count is two to four (his 15:34 note).
    // Placement, main 17:52: pack the lines into the band where they can be longest instead of
    // spreading them across the whole usable stretch, which forced the outer two onto the stub floor
    // and made every set come out half short. A line lives in the band where the chord is at least
    // HEEL_MARK_BAND_RATIO of the longest chord the region offers, and the count is the most that
    // fits that band at the 3 mm minimum. On a small heel that band can be too narrow to hold two
    // lines, so the band widens one step at a time, down to the old half-the-longest floor, until two
    // fit: a heel that used to carry two marks never silently drops to none.
    const kSpan = kMax - kMin;
    type HeelLine = { k: number; p0: [number, number]; p1: [number, number]; len: number };
    const bandAt = (ratio: number) => {
      const floor = Math.max(HEEL_MARK_MIN_CHORD, ratio * maxChord);
      // Largest k between the peak and the far end that still gives a chord above the band floor.
      const edgeIn = (peak: number, far: number): number => {
        let good = peak;
        let bad = far;
        for (let i = 0; i < 48; i++) {
          const mid = (good + bad) / 2;
          if (chordLen(mid) >= floor) good = mid;
          else bad = mid;
        }
        return good;
      };
      const lo = edgeIn(kBest, kMin);
      const hi = edgeIn(kBest, kMax);
      const width = hi - lo;
      if (width <= 1e-9) return null;
      const fits = Math.floor(width / HEEL_MARK_MIN_GAP + 1e-9) + 1;
      const n = Math.min(HEEL_MARK_MAX_STRIPS, fits);
      if (n < HEEL_MARK_MIN_STRIPS) return null;
      const step = width / (n - 1);
      const set: HeelLine[] = [];
      for (let i = 0; i < n; i++) {
        const k = lo + step * i;
        const c = chordAt(k);
        if (!c || c.len < floor - 1e-9) return null;
        set.push({ k, p0: [c.p0[0], c.p0[1]], p1: [c.p1[0], c.p1[1]], len: c.len });
      }
      return { lo, hi, step, set, floor };
    };
    let band: ReturnType<typeof bandAt> = null;
    for (const ratio of [HEEL_MARK_BAND_RATIO, 0.65, HEEL_MARK_LEN_RATIO]) {
      band = bandAt(ratio);
      if (band) break;
    }
    const kLo = band ? band.lo : kBest;
    const kHi = band ? band.hi : kBest;
    const usable = kHi - kLo;
    const stubFloor = band ? band.floor : Math.max(HEEL_MARK_MIN_CHORD, HEEL_MARK_LEN_RATIO * maxChord);
    const lines: HeelLine[] = band ? band.set : [];
    const spacingMM = band ? band.step : 0;
    for (const ln of lines) {
      paths.push({
        type: 'glueMark',
        segments: [line('glueMark', pt(ln.p0[0], ln.p0[1]), pt(ln.p1[0], ln.p1[1]))],
      });
    }
    (globalThis as unknown as Record<string, unknown>).__heelMarks = {
      count: lines.length,
      spacingMM,
      gapMM: HEEL_MARK_MIN_GAP,
      angleDeg: crashHeelMarkAngleDeg,
      stubFloorMM: stubFloor,
      longestChordMM: maxChord,
      peakK: kBest,
      regionPoly: region.map((q) => [Number(q[0].toFixed(3)), Number(q[1].toFixed(3))]),
      receivingPoly: receiving.map((q) => [Number(q[0].toFixed(3)), Number(q[1].toFixed(3))]),
      bx0,
      bx1,
      effDrop,
      leftAngDeg,
      rightAngDeg,
      safePoly: safe.map((q) => [Number(q[0].toFixed(3)), Number(q[1].toFixed(3))]),
      kMin,
      kMax,
      kLo,
      kHi,
      lines: lines.map((l) => ({
        k: Number(l.k.toFixed(4)),
        p0: [Number(l.p0[0].toFixed(3)), Number(l.p0[1].toFixed(3))],
        p1: [Number(l.p1[0].toFixed(3)), Number(l.p1[1].toFixed(3))],
        len: Number(l.len.toFixed(3)),
      })),
      regionAreaMM2: heelArea(region),
      marginedAreaMM2: heelArea(safe),
      spanMM: usable,
      lengthsMM: lines.map((l) => l.len),
      glueLengthMM: lines.reduce((t, l) => t + l.len, 0),
      shortestMM: lines.length ? Math.min(...lines.map((l) => l.len)) : 0,
    };
    runtimeMeta.heelGlueMarks = {
      count: lines.length,
      spacingMM,
      regionAreaMM2: heelArea(region),
      safeAreaMM2: heelArea(safe),
      totalGlueMM: lines.reduce((t, l) => t + l.len, 0),
    };
    // One record per heel call, for the parity check that runs the Illustrator template's own copy
    // of this rule and must feed it exactly these inputs (tools/checks/heelParity.check.ts).
    {
      const g = globalThis as unknown as Record<string, unknown>;
      const calls = (g.__heelCalls as Array<Record<string, unknown>>) ?? [];
      calls.push({
        bx0,
        bx1,
        effDrop,
        leftAngDeg,
        rightAngDeg,
        reliefGap,
        receivingPoly: receiving.map((q) => [q[0], q[1]]),
        marks: lines.map((l) => [l.p0[0], l.p0[1], l.p1[0], l.p1[1]]),
      });
      g.__heelCalls = calls;
    }
    // No single-line fallback any more. Mido's range is two to four lines (15:34), so a heel that
    // cannot take two gets none rather than one long mark dressed up as a set.
  };

  // Shared helper: vertical crease interrupted by two locking slots (dirX = +1 right or -1 left)
  const emitVertSlotCrease = (
    xPos: number,
    yStart: number,
    yEnd: number,
    dirX: 1 | -1,
    slotDepth: number,
    vSlot1Start: number,
    vSlot1End: number,
    vSlot2Start: number,
    vSlot2End: number
  ) => {
    const effD1 = Math.min(slotDepth, Math.max(0.6, (vSlot1End - vSlot1Start) * 0.35));
    const effD2 = Math.min(slotDepth, Math.max(0.6, (vSlot2End - vSlot2Start) * 0.35));
    paths.push({ type: 'crease', segments: [line('crease', pt(xPos, yStart), pt(xPos, vSlot1Start))] });
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [
        pt(xPos, vSlot1Start),
        pt(xPos + dirX * effD1, vSlot1Start + effD1),
        pt(xPos + dirX * effD1, vSlot1End - effD1),
        pt(xPos, vSlot1End),
      ]),
    });
    paths.push({ type: 'crease', segments: [line('crease', pt(xPos, vSlot1End), pt(xPos, vSlot2Start))] });
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [
        pt(xPos, vSlot2Start),
        pt(xPos + dirX * effD2, vSlot2Start + effD2),
        pt(xPos + dirX * effD2, vSlot2End - effD2),
        pt(xPos, vSlot2End),
      ]),
    });
    paths.push({ type: 'crease', segments: [line('crease', pt(xPos, vSlot2End), pt(xPos, yEnd))] });
  };

  // Shared helper: Roll-over double wall with N locking tabs (outer edge) + N aligned female slots (base crease)
  // Supports 45-degree bridge chamfers & closed rectangular base slots when corrugated (d >= 1mm or tray-6-double-lid)
  const emitRollOverLockWall = (
    ox: number,
    oy: number,
    ux: number,
    uy: number,
    nx: number,
    ny: number,
    span: number,
    outerH: number,
    wallInset: number,
    hasSideCreaseHinges: boolean,
    lockCountParam: number,
    frontThumbCircle = false,
    countKey = 'trayWallLockCount'
  ) => {
    const P = (u: number, v: number): Point =>
      pt(ox + u * ux + v * nx, oy + u * uy + v * ny);
    const bridgeH = DC;
    const useRectSlots = bridgeH > 0 || d >= 1.5 - 1e-6;
    const innerH = Math.max(6, outerH - d);
    const wallStep = Math.max(0.5, d);
    const uWallL = wallInset;
    const uWallR = span - wallInset;
    const maxChamfer = Math.max(0, (uWallR - uWallL - 8) * 0.45);
    const chamferDx = bridgeH > 0 ? Math.min(bridgeH, maxChamfer) : 0;
    const uRollL = bridgeH > 0 ? uWallL + chamferDx : uWallL + wallStep;
    const uRollR = bridgeH > 0 ? uWallR - chamferDx : uWallR - wallStep;
    const rollSpan = Math.max(8, uRollR - uRollL);
    // THE LOCK HAS THREE CONTROLS, ALL HIS (2026-12-16, C-125, his numbers): the count, the width, and the edge margin.
    // "The minimum on narrow boxes is 5 mm. Normally it is 10, 15 or 20 mm depending on the box... The default is 20 mm.
    // He can make it smaller to fit more locks, or bigger to centre them better. It is an option, not a constant."
    // The WIDTH never shrinks: the drawn tab is exactly the width he typed. The COUNT comes down to the largest number
    // that fits between the two margins, and the drawing says so with the numbers. The placement is computed, never
    // typed: the first and the last lock are anchored at the margin he typed from their own end, and the locks between
    // them are spread evenly. If not even one lock fits, the lock is cancelled with the reason. The 4 mm safety gap this
    // code used to hold was OURS and is gone; the margin is his.
    const LOCK_MARGIN_MIN = 5; // mm, HIS minimum
    const requested = Math.max(0, Math.round(lockCountParam));
    const tabW = Math.max(0, trayWallTabWidth);
    const marginTyped = Number.isFinite(trayWallLockMargin) ? trayWallLockMargin : 20;
    const edgeMargin = Math.max(LOCK_MARGIN_MIN, marginTyped);
    if (marginTyped < LOCK_MARGIN_MIN && !CLAMPED_PARAMS.some((c: any) => c.key === 'trayWallLockMargin')) {
      CLAMPED_PARAMS.push({ key: 'trayWallLockMargin', from: marginTyped, to: edgeMargin });
    }
    // THE MARGIN HE TYPES IS NOMINAL (2026-12-16, C-127, his words: "he will type 2 cm anyway, and the program calculates
    // the clearance - the half millimetre - from its side"). The margin is measured from the wall's own cut edge, the way he
    // thinks of the wall, and the board's own step at each end (wallStep, the roll-over inset) is absorbed here: the run is
    // the part of the nominal wall that is actually on the roll-over panel. He never adjusts his number for the board.
    const nomStart = Math.max(edgeMargin, uRollL);
    const nomEnd = Math.min(span - edgeMargin, uRollR);
    const usable = Math.max(0, nomEnd - nomStart);
    const fitsCount = tabW > 0 ? Math.floor(usable / tabW + 1e-9) : 0;
    const lockCount = Math.min(requested, fitsCount);
    const step = lockCount > 1 ? (usable - tabW) / (lockCount - 1) : 0;
    const lockCenter: number[] = [];
    for (let i = 0; i < lockCount; i++) {
      lockCenter.push(lockCount > 1 ? nomStart + i * step + tabW * 0.5 : (nomStart + nomEnd) * 0.5);
    }
    const gapBetween = lockCount > 1 ? step - tabW : 0;
    const pitch = lockCount > 1 ? step : Math.max(tabW, usable);
    // The board's own reduction, said out loud only when it actually moved a lock off the number he typed.
    const boardNote = Math.abs(nomStart - edgeMargin) > 0.005 || Math.abs((span - nomEnd) - edgeMargin) > 0.005
      ? ` The board takes ${Math.abs(nomStart - edgeMargin).toFixed(2)} mm more at the edge than the margin you typed; the drawing absorbs it.`
      : '';
    if (requested > 0 && lockCount > 0) {
      // THE STATEMENT DESCRIBES WHERE THE LOCKS ARE, NOT WHERE A RUN WOULD START (2026-12-16). It reported the margin for a
      // single lock too, while the drawing centres that lock: measured on tray-4-with-lid at board 1.5, one 30 mm lock, the
      // slot is at x 126.75..158.25 on a 285 mm wall (centred at 142.5) and the note said "starts 20.00 mm from the edge".
      // Both numbers now come from the positions the drawing actually used.
      const firstStart = lockCenter[0] - tabW * 0.5;
      const lastEndsFromFar = span - (lockCenter[lockCount - 1] + tabW * 0.5);
      const placement =
        `Placement on the ${span.toFixed(2)} mm wall: the first lock starts ${firstStart.toFixed(2)} mm from the edge, ` +
        `the last ends ${lastEndsFromFar.toFixed(2)} mm from its own edge, the gap between locks is ${gapBetween.toFixed(2)} mm, ` +
        `and the edge margin is ${edgeMargin.toFixed(2)} mm${lockCount > 1 ? '' : ' (a single lock is centred, so its start is not the margin)'}.${boardNote}`;
      if (lockCount < requested) {
        CLAMPED_PARAMS.push({ key: countKey, from: requested, to: lockCount });
        FIELD_NOTES[countKey] =
          `${requested} lock(s) ${tabW.toFixed(2)} mm wide do not fit a ${span.toFixed(2)} mm wall with the ` +
          `${edgeMargin.toFixed(2)} mm edge margin at each end, so ${lockCount} ${lockCount === 1 ? 'is' : 'are'} drawn at the width you typed - the count ` +
          `was reduced, not the size. ${placement}`;
      } else {
        FIELD_NOTES[countKey] = placement;
      }
    } else if (requested > 0) {
      CLAMPED_PARAMS.push({ key: countKey, from: requested, to: 0 });
      FIELD_NOTES[countKey] =
        `The ${requested} lock(s) ${tabW.toFixed(2)} mm wide are cancelled: the wall is ${span.toFixed(2)} mm, ` +
        `the edge margin is ${edgeMargin.toFixed(2)} mm at each end, and one lock between them needs ` +
        `${(2 * edgeMargin + tabW).toFixed(2)} mm. A narrower lock, or a smaller edge margin, would fit.`;
    }
    const effTH = Math.min(trayWallTabHeight, innerH * 0.35, span * 0.15);
    const effDxTT = Math.min(trayWallTabTaper, tabW * 0.28, effTH);
    // THE OPENING IS THE TONGUE PLUS THEIR 2.00 mm (C-131), not tabW + d: theirs is `TL+2` on the tongue's length, measured
    // on dbId 42408 as tongue 56.63 and hole 58.63. It is still capped by the pitch so two openings cannot run together.
    const recvWidth = receivingLockWidth(tabW);
    const slotMouthW = Math.min(pitch - 2, recvWidth.width);
    // THE DEPTH COMES FROM THE BOARD, FLOORED AT HIS NUMBER (C-128): 2 x board, never under 3.00 mm on folding board or
    // 5.00 mm on corrugated. It used to be 1.5*d for the rectangular slot and 2.5*d capped at 3.0 for the tapered one, so a
    // corrugated board drew a 2.25 mm opening where his floor is 5.00 mm.
    const recv = receivingLockDepth(d, isCorrBoard);
    const recvCap = innerH * 0.9;
    const recvDepth = Math.min(recvCap, recv.depth);
    if (recv.depth > recvCap + 1e-6) {
      // STATED, NOT SILENTLY SHRUNK (C-128): the wall is too shallow to carry the opening his board asks for.
      // APPENDED, NOT REPLACED: every wall that carries locks writes its own placement note on the same key, so a later
      // wall's placement used to overwrite this statement and the fault went unreported. Measured 2026-12-16: board 3.0, H 8,
      // opening asks for 6.00 mm and the wall leaves 5.40, and only the placement line survived.
      const capNote =
        `The receiving opening is ${recv.depth.toFixed(2)} mm deep from the board (${recv.fromBoard.toFixed(2)} mm from ` +
        `${(recv.fromBoard / 2).toFixed(2)} mm board, floored at ${recv.floor.toFixed(2)} mm), but the wall only leaves ` +
        `${recvCap.toFixed(2)} mm, so the opening is drawn at ${recvDepth.toFixed(2)} mm. A taller wall would carry it.`;
      const already = FIELD_NOTES[countKey];
      noteField(countKey, already ? `${already} ${capNote}` : capNote);
    }
    const rectSlotThick = recvDepth;
    const duplexSlotDepth = recvDepth;
    const slotTaper = Math.min(effDxTT, slotMouthW * 0.22, duplexSlotDepth * 0.85);

    // 1. Base hinge crease (v = 0) interrupted by N female locking slots indenting into base
    let uCur = 0;
    for (let i = 0; i < lockCount; i++) {
      const uc = lockCenter[i];
      const sL = uc - slotMouthW * 0.5;
      const sR = uc + slotMouthW * 0.5;
      if (sL > uCur + 1e-4) {
        paths.push({ type: 'crease', segments: [line('crease', P(uCur, 0), P(sL, 0))] });
      }
      // A LOCK SLOT IS A FEATURE OF THE WALL, NOT A LOOSE PIECE. It is a closed cut shape inside the wall panel, so the
      // verifier counts it as an undeclared piece unless it says what it is; the tag is metadata and no coordinate
      // depends on it (PolyPath.feature). Nothing about the cut changes - the shape is the same five points.
      if (useRectSlots) {
        paths.push({
          type: 'cut',
          feature: 'slot',
          segments: polylineToSegments('cut', [
            P(sL, 0),
            P(sL, -rectSlotThick),
            P(sR, -rectSlotThick),
            P(sR, 0),
            P(sL, 0),
          ]),
        });
      } else {
        paths.push({
          type: 'cut',
          feature: 'slot',
          segments: polylineToSegments('cut', [
            P(sL, 0),
            P(sL + slotTaper, -duplexSlotDepth),
            P(sR - slotTaper, -duplexSlotDepth),
            P(sR, 0),
          ]),
        });
      }
      uCur = sR;
    }
    if (span > uCur + 1e-4) {
      paths.push({ type: 'crease', segments: [line('crease', P(uCur, 0), P(span, 0))] });
    }

    // 2. Outer wall side relief edges + step / 45-degree chamfer to inner roll-over panel
    const vRoll1 = outerH;
    const vRoll2 = outerH + bridgeH;

    if (bridgeH > 0) {
      if (!hasSideCreaseHinges) {
        const leftPts: Point[] =
          wallInset > 0
            ? [P(0, 0), P(uWallL, wallInset), P(uWallL, vRoll1)]
            : [P(0, 0), P(uWallL, vRoll1)];
        const rightPts: Point[] =
          wallInset > 0
            ? [P(span, 0), P(uWallR, wallInset), P(uWallR, vRoll1)]
            : [P(span, 0), P(uWallR, vRoll1)];
        paths.push({ type: 'cut', segments: polylineToSegments('cut', leftPts) });
        paths.push({ type: 'cut', segments: polylineToSegments('cut', rightPts) });
      }
      // Optional corrugated front double-wall circular finger cutout straddling top bridge (vRoll1..vRoll2)
      const uMidW = span * 0.5;
      const vMidW = outerH + bridgeH * 0.5;
      const rThumbW = Math.max(7.5, Math.min(13.0, TCR, outerH * 0.36, span * 0.14));
      const halfBr = bridgeH * 0.5;
      const emitThumbCircle =
        frontThumbCircle &&
        d >= 1.5 - 1e-6 &&
        span >= 55 &&
        outerH >= 20 &&
        rThumbW > halfBr + 1.0 &&
        uMidW - rThumbW > uRollL + 3.0 &&
        uMidW + rThumbW < uRollR - 3.0;

      if (emitThumbCircle) {
        const chordHalf = Math.sqrt(Math.max(0, rThumbW * rThumbW - halfBr * halfBr));
        paths.push({ type: 'crease', segments: [line('crease', P(uWallL, vRoll1), P(uMidW - chordHalf, vRoll1))] });
        paths.push({ type: 'crease', segments: [line('crease', P(uMidW + chordHalf, vRoll1), P(uWallR, vRoll1))] });
        paths.push({ type: 'cut', segments: [line('cut', P(uWallL, vRoll1), P(uRollL, vRoll2))] });
        paths.push({ type: 'cut', segments: [line('cut', P(uWallR, vRoll1), P(uRollR, vRoll2))] });
        paths.push({ type: 'crease', segments: [line('crease', P(uRollL, vRoll2), P(uMidW - chordHalf, vRoll2))] });
        paths.push({ type: 'crease', segments: [line('crease', P(uMidW + chordHalf, vRoll2), P(uRollR, vRoll2))] });
        const cPt = P(uMidW, vMidW);
        paths.push({
          type: 'cut',
          segments: [
            {
              kind: 'arc',
              type: 'cut',
              cx: cPt.x,
              cy: cPt.y,
              r: rThumbW,
              startAngleDeg: 0,
              endAngleDeg: 180,
              ccw: true,
              p1: pt(cPt.x + rThumbW, cPt.y),
              p2: pt(cPt.x - rThumbW, cPt.y),
            },
            {
              kind: 'arc',
              type: 'cut',
              cx: cPt.x,
              cy: cPt.y,
              r: rThumbW,
              startAngleDeg: 180,
              endAngleDeg: 360,
              ccw: true,
              p1: pt(cPt.x - rThumbW, cPt.y),
              p2: pt(cPt.x + rThumbW, cPt.y),
            },
          ],
        });
      } else {
        // Crease 1 spans full outer wall; 45-deg chamfers step inward across bridgeH; Crease 2 spans inner wall
        paths.push({ type: 'crease', segments: [line('crease', P(uWallL, vRoll1), P(uWallR, vRoll1))] });
        paths.push({ type: 'cut', segments: [line('cut', P(uWallL, vRoll1), P(uRollL, vRoll2))] });
        paths.push({ type: 'cut', segments: [line('cut', P(uWallR, vRoll1), P(uRollR, vRoll2))] });
        paths.push({ type: 'crease', segments: [line('crease', P(uRollL, vRoll2), P(uRollR, vRoll2))] });
      }

      // Inner roll-over wall + N protruding trapezoidal locking tabs
      const outerPoly: Point[] = [P(uRollL, vRoll2), P(uRollL, vRoll2 + innerH)];
      for (let i = 0; i < lockCount; i++) {
        const uc = lockCenter[i];
        const tL = uc - tabW * 0.5;
        const tR = uc + tabW * 0.5;
        outerPoly.push(
          P(tL, vRoll2 + innerH),
          P(tL + effDxTT, vRoll2 + innerH + effTH),
          P(tR - effDxTT, vRoll2 + innerH + effTH),
          P(tR, vRoll2 + innerH)
        );
      }
      outerPoly.push(P(uRollR, vRoll2 + innerH), P(uRollR, vRoll2));
      paths.push({ type: 'cut', segments: polylineToSegments('cut', outerPoly) });
    } else {
      if (!hasSideCreaseHinges) {
        const leftPts: Point[] =
          wallInset > 0
            ? [P(0, 0), P(uWallL, wallInset), P(uWallL, outerH), P(uRollL, outerH)]
            : [P(0, 0), P(0, outerH), P(uRollL, outerH)];
        const rightPts: Point[] =
          wallInset > 0
            ? [P(span, 0), P(uWallR, wallInset), P(uWallR, outerH), P(uRollR, outerH)]
            : [P(span, 0), P(span, outerH), P(uRollR, outerH)];
        paths.push({ type: 'cut', segments: polylineToSegments('cut', leftPts) });
        paths.push({ type: 'cut', segments: polylineToSegments('cut', rightPts) });
      } else {
        paths.push({ type: 'cut', segments: [line('cut', P(0, outerH), P(uRollL, outerH))] });
        paths.push({ type: 'cut', segments: [line('cut', P(span, outerH), P(uRollR, outerH))] });
      }
      const uMidW0 = span * 0.5;
      const rThumbW0 = Math.max(7.5, Math.min(13.0, TCR, outerH * 0.36, span * 0.14));
      const emitThumbCircle0 =
        frontThumbCircle &&
        d >= 1.5 - 1e-6 &&
        span >= 55 &&
        outerH >= 20 &&
        uMidW0 - rThumbW0 > uRollL + 3.0 &&
        uMidW0 + rThumbW0 < uRollR - 3.0;

      if (emitThumbCircle0) {
        paths.push({ type: 'crease', segments: [line('crease', P(uRollL, vRoll1), P(uMidW0 - rThumbW0, vRoll1))] });
        paths.push({ type: 'crease', segments: [line('crease', P(uMidW0 + rThumbW0, vRoll1), P(uRollR, vRoll1))] });
        const cPt0 = P(uMidW0, vRoll1);
        paths.push({
          type: 'cut',
          segments: [
            {
              kind: 'arc',
              type: 'cut',
              cx: cPt0.x,
              cy: cPt0.y,
              r: rThumbW0,
              startAngleDeg: 0,
              endAngleDeg: 180,
              ccw: true,
              p1: pt(cPt0.x + rThumbW0, cPt0.y),
              p2: pt(cPt0.x - rThumbW0, cPt0.y),
            },
            {
              kind: 'arc',
              type: 'cut',
              cx: cPt0.x,
              cy: cPt0.y,
              r: rThumbW0,
              startAngleDeg: 180,
              endAngleDeg: 360,
              ccw: true,
              p1: pt(cPt0.x - rThumbW0, cPt0.y),
              p2: pt(cPt0.x + rThumbW0, cPt0.y),
            },
          ],
        });
      } else {
        paths.push({ type: 'crease', segments: [line('crease', P(uRollL, vRoll1), P(uRollR, vRoll1))] });
      }

      const outerPoly: Point[] = [P(uRollL, vRoll1), P(uRollL, vRoll1 + innerH)];
      for (let i = 0; i < lockCount; i++) {
        const uc = lockCenter[i];
        const tL = uc - tabW * 0.5;
        const tR = uc + tabW * 0.5;
        outerPoly.push(
          P(tL, vRoll1 + innerH),
          P(tL + effDxTT, vRoll1 + innerH + effTH),
          P(tR - effDxTT, vRoll1 + innerH + effTH),
          P(tR, vRoll1 + innerH)
        );
      }
      outerPoly.push(P(uRollR, vRoll1 + innerH), P(uRollR, vRoll1));
      paths.push({ type: 'cut', segments: polylineToSegments('cut', outerPoly) });
    }
  };

  // Shared helper: convert a polyline + per-vertex fillet radii into tangent lines & circular arcs
  const buildFilletedMixedSegments = (pts: Point[], radii: number[]): GeometrySegment[] => {
    const n = pts.length;
    if (n < 2) return [];
    const segLens: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      segLens.push(Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y));
    }
    const cornerData: Array<{
      ux: number;
      uy: number;
      vx: number;
      vy: number;
      alpha: number;
      tanAlpha: number;
      tDist: number;
    }> = [];
    for (let i = 0; i < n; i++) {
      if (i === 0 || i === n - 1 || (radii[i] ?? 0) < 0.2) {
        cornerData.push({ ux: 0, uy: 0, vx: 0, vy: 0, alpha: 0, tanAlpha: 0, tDist: 0 });
        continue;
      }
      const lPrev = segLens[i - 1];
      const lNext = segLens[i];
      if (lPrev < 1e-4 || lNext < 1e-4) {
        cornerData.push({ ux: 0, uy: 0, vx: 0, vy: 0, alpha: 0, tanAlpha: 0, tDist: 0 });
        continue;
      }
      const ux = (pts[i - 1].x - pts[i].x) / lPrev;
      const uy = (pts[i - 1].y - pts[i].y) / lPrev;
      const vx = (pts[i + 1].x - pts[i].x) / lNext;
      const vy = (pts[i + 1].y - pts[i].y) / lNext;
      const dot = Math.max(-0.999, Math.min(0.999, ux * vx + uy * vy));
      const alpha = 0.5 * Math.acos(dot);
      const tanAlpha = Math.tan(alpha);
      const tDist = tanAlpha > 0.02 ? (radii[i] ?? 0) / tanAlpha : 0;
      cornerData.push({ ux, uy, vx, vy, alpha, tanAlpha, tDist });
    }
    for (let i = 0; i < n - 1; i++) {
      const sum = cornerData[i].tDist + cornerData[i + 1].tDist;
      const maxAllow = segLens[i] * 0.94;
      if (sum > maxAllow && sum > 1e-6) {
        const s = maxAllow / sum;
        cornerData[i].tDist *= s;
        cornerData[i + 1].tDist *= s;
      }
    }
    const segs: GeometrySegment[] = [];
    let cur = pts[0];
    for (let i = 1; i < n - 1; i++) {
      const cd = cornerData[i];
      const effR = cd.tDist * cd.tanAlpha;
      if (cd.tDist < 0.2 || effR < 0.2) {
        if (Math.hypot(pts[i].x - cur.x, pts[i].y - cur.y) > 1e-4) {
          segs.push(line('cut', cur, pts[i]));
        }
        cur = pts[i];
        continue;
      }
      const pIn = pt(pts[i].x + cd.ux * cd.tDist, pts[i].y + cd.uy * cd.tDist);
      const pOut = pt(pts[i].x + cd.vx * cd.tDist, pts[i].y + cd.vy * cd.tDist);
      const bxRaw = cd.ux + cd.vx;
      const byRaw = cd.uy + cd.vy;
      const bMag = Math.hypot(bxRaw, byRaw);
      if (bMag < 1e-6) {
        if (Math.hypot(pts[i].x - cur.x, pts[i].y - cur.y) > 1e-4) {
          segs.push(line('cut', cur, pts[i]));
        }
        cur = pts[i];
        continue;
      }
      const cDist = effR / Math.max(0.05, Math.sin(cd.alpha));
      const cx = pts[i].x + (bxRaw / bMag) * cDist;
      const cy = pts[i].y + (byRaw / bMag) * cDist;
      const startDeg = Math.atan2(pIn.y - cy, pIn.x - cx) * RAD2DEG;
      let endDeg = Math.atan2(pOut.y - cy, pOut.x - cx) * RAD2DEG;
      const cross = cd.ux * cd.vy - cd.uy * cd.vx;
      const ccw = cross < 0;
      if (ccw) {
        while (endDeg <= startDeg) endDeg += 360;
        while (endDeg - startDeg > 360) endDeg -= 360;
      } else {
        while (endDeg >= startDeg) endDeg -= 360;
        while (startDeg - endDeg > 360) endDeg += 360;
      }
      if (Math.hypot(pIn.x - cur.x, pIn.y - cur.y) > 1e-4) {
        segs.push(line('cut', cur, pIn));
      }
      segs.push({
        kind: 'arc',
        type: 'cut',
        cx,
        cy,
        r: effR,
        startAngleDeg: startDeg,
        endAngleDeg: endDeg,
        ccw,
        p1: pIn,
        p2: pOut,
      });
      cur = pOut;
    }
    const lastPt = pts[n - 1];
    if (Math.hypot(lastPt.x - cur.x, lastPt.y - cur.y) > 1e-4) {
      segs.push(line('cut', cur, lastPt));
    }
    return segs;
  };

  // Shared helper: Fold-Over Retail Hanger Header (Euro Slot & Circle Hole ONLY)
  // Extra +10 mm inner locking lip with sharp 90° top outer corners (r = 0) and safely clamped fold-line corner curves
  const emitHangerHeader = (
    originX: number,
    originY: number,
    span: number,
    rotatedLeft: boolean
  ) => {
    if (span < 16) return;
    const rotDeg = rotatedLeft ? 90 : 0;
    const tw = (u: number, v: number): Point =>
      rotatedLeft ? pt(originX - v, originY + u) : pt(originX + u, originY + v);
    const makeArc = (
      cu: number,
      cv: number,
      r: number,
      startLocalDeg: number,
      endLocalDeg: number,
      ccw: boolean
    ): ArcSeg => {
      const center = tw(cu, cv);
      const sRad = startLocalDeg * DEG2RAD;
      const eRad = endLocalDeg * DEG2RAD;
      let sDeg = startLocalDeg + rotDeg;
      let eDeg = endLocalDeg + rotDeg;
      if (ccw) {
        while (eDeg < sDeg) eDeg += 360;
      } else {
        while (eDeg > sDeg) eDeg -= 360;
      }
      return {
        kind: 'arc',
        type: 'cut',
        cx: center.x,
        cy: center.y,
        r,
        startAngleDeg: sDeg,
        endAngleDeg: eDeg,
        ccw,
        p1: tw(cu + r * Math.cos(sRad), cv + r * Math.sin(sRad)),
        p2: tw(cu + r * Math.cos(eRad), cv + r * Math.sin(eRad)),
      };
    };

    const hng = hangerHeight;
    const extraLip = hangerExtraLip;
    const upperH = hng + extraLip;
    const vFold = hng;
    const vLipCrease = 2 * hng;
    const vTop = vFold + upperH;

    // Resolve cutout size first so fold-line corner curves are safely clamped with zero hole collision
    const uMid = span * 0.5;
    const effHHW = Math.min(hangerSlotHeight, Math.max(2, hng * 0.35));
    const rEnd = effHHW * 0.5;
    const holeFootprintW =
      hangerStyle === 'circle'
        ? Math.min(hangerCircleD, span * 0.5, hng * 0.64)
        : Math.min(HHW, Math.max(12, span - 10));
    const maxFoldR = Math.max(
      0,
      Math.min(hng * 0.45, (span - holeFootprintW) * 0.5 - 3.0, span * 0.28)
    );
    const reqFoldL = hangerCurveLeft > 0 ? hangerCurveLeft : hangerCornerR;
    const reqFoldR = hangerCurveRight > 0 ? hangerCurveRight : hangerCornerR;
    const rFoldL = Math.max(0, Math.min(reqFoldL, maxFoldR));
    const rFoldR = Math.max(0, Math.min(reqFoldR, maxFoldR));

    // Base crease, middle 180° fold crease, AND inner locking lip fold crease (at v = 2*hng)
    paths.push({ type: 'crease', segments: [line('crease', tw(0, 0), tw(span, 0))] });
    paths.push({
      type: 'crease',
      segments: [line('crease', tw(rFoldL, vFold), tw(span - rFoldR, vFold))],
    });
    const hasInnerLipRelief = extraLip >= 2.0;
    const maxShoulderV = Math.max(1.0, (vLipCrease - (vFold + Math.max(rFoldL, rFoldR))) * 0.4);
    const lipShoulderStep = hasInnerLipRelief
      ? Math.min(2.0, Math.max(1.0, extraLip * 0.14), span * 0.028, maxShoulderV)
      : 0;
    const lipTopInset = hasInnerLipRelief
      ? Math.min(span * 0.12, lipShoulderStep + Math.max(1.0, extraLip * Math.tan(8.5 * DEG2RAD)))
      : 0;
    if (hasInnerLipRelief) {
      // Horizontal crease strictly between the 45-degree stepped-in shoulder endpoints
      paths.push({
        type: 'crease',
        segments: [line('crease', tw(lipShoulderStep, vLipCrease), tw(span - lipShoulderStep, vLipCrease))],
      });
    }

    // Outer perimeter:
    // - Independent fold-line quarter-arcs (rFoldL, rFoldR) meeting cleanly at v = vFold
    // - 45° inward chamfer shoulder up to vLipCrease + ~10° inward-tapered trapezoidal extra lip
    const perimSegs: GeometrySegment[] = [];
    const leftUpperTargetV = hasInnerLipRelief ? vLipCrease - lipShoulderStep : vTop;
    if (rFoldL >= 0.5) {
      perimSegs.push(
        line('cut', tw(0, 0), tw(0, vFold - rFoldL)),
        makeArc(rFoldL, vFold - rFoldL, rFoldL, 180, 90, false),
        makeArc(rFoldL, vFold + rFoldL, rFoldL, 270, 180, false),
        line('cut', tw(0, vFold + rFoldL), tw(0, leftUpperTargetV))
      );
    } else {
      perimSegs.push(line('cut', tw(0, 0), tw(0, leftUpperTargetV)));
    }
    if (hasInnerLipRelief) {
      perimSegs.push(
        line('cut', tw(0, vLipCrease - lipShoulderStep), tw(lipShoulderStep, vLipCrease)),
        line('cut', tw(lipShoulderStep, vLipCrease), tw(lipTopInset, vTop)),
        line('cut', tw(lipTopInset, vTop), tw(span - lipTopInset, vTop)),
        line('cut', tw(span - lipTopInset, vTop), tw(span - lipShoulderStep, vLipCrease)),
        line('cut', tw(span - lipShoulderStep, vLipCrease), tw(span, vLipCrease - lipShoulderStep))
      );
    } else {
      perimSegs.push(line('cut', tw(0, vTop), tw(span, vTop)));
    }
    if (rFoldR >= 0.5) {
      perimSegs.push(
        line('cut', tw(span, leftUpperTargetV), tw(span, vFold + rFoldR)),
        makeArc(span - rFoldR, vFold + rFoldR, rFoldR, 0, -90, false),
        makeArc(span - rFoldR, vFold - rFoldR, rFoldR, 90, 0, false),
        line('cut', tw(span, vFold - rFoldR), tw(span, 0))
      );
    } else {
      perimSegs.push(line('cut', tw(span, leftUpperTargetV), tw(span, 0)));
    }
    paths.push({ type: 'cut', segments: perimSegs });

    // 2 Retail Hanger Cutout Standards ONLY: 'euro' | 'circle'
    const availSpan = Math.max(12, span - 2 * Math.max(rFoldL, rFoldR) - 6);
    const effHHL = Math.min(HHW, availSpan);
    const maxRByWidth = Math.max(1, effHHL * 0.5 - rEnd - 2 * OS - 0.5);
    const effR = Math.min(hangerNeckR, maxRByWidth, Math.max(1.5, hng * 0.35));
    const effVO = Math.min(
      hangerTopClearance,
      Math.max(OS + 1.5, hng - effR - effHHW - 2)
    );
    const effOS = Math.min(OS, effVO - 0.5, (availSpan - effHHL) * 0.35);

    // Ply order (Mido, 5 Dec 2026): the header folds over at the mid crease, so the UPPER half is the ply you
    // see from outside and the LOWER half (attached to the wall) is the ply behind it. The outer opening must be
    // the smaller one, otherwise the edge of the ply behind shows through it. Both openings are concentric after
    // the fold (the crease maps v -> 2*vFold - v at a full 180), so the offset only changes the sizes.
    const eOuter = 0; // outer ply, upper half: base size
    const eInner = effOS; // inner ply, lower half: bigger by the allowance all round

    if (hangerStyle === 'circle') {
      const rCirc = Math.min(hangerCircleD * 0.5, availSpan * 0.35, hng * 0.32);
      const vCenterLow = vFold - Math.min(hng * 0.5, effVO + rCirc);
      const vCenterHigh = vFold + Math.min(hng * 0.5, effVO + rCirc);
      const rCircInner = rCirc + eInner;
      paths.push({
        type: 'cut',
        closed: true,
        segments: [
          makeArc(uMid, vCenterLow, rCircInner, 0, 180, true),
          makeArc(uMid, vCenterLow, rCircInner, 180, 360, true),
        ],
      });
      paths.push({
        type: 'cut',
        closed: true,
        segments: [
          makeArc(uMid, vCenterHigh, rCirc + eOuter, 0, 180, true),
          makeArc(uMid, vCenterHigh, rCirc + eOuter, 180, 360, true),
        ],
      });
    } else {
      // Retail euro slot, two closed cut paths. The two constructions below are the same pair the tool has always
      // cut, exchanged: the lower half (attached to the wall, the ply BEHIND) now carries the offset and the upper
      // half (folds over, the ply you SEE) is the plain one, so the outer opening is the smaller one.
      // Lower half, inner ply: crown up, bar below the crown chord, outline offset outward by eInner.
      const RIn = effR + eInner;
      const rEIn = rEnd + eInner;
      const vcIn = vFold - effVO - effR;
      const vBarTopIn = vcIn + eInner;
      const vBarBotIn = vcIn - effHHW - eInner;
      const vCapIn = (vBarTopIn + vBarBotIn) * 0.5;
      const uCapLIn = uMid - (effHHL * 0.5 - rEnd);
      const uCapRIn = uMid + (effHHL * 0.5 - rEnd);
      const dxIn = Math.sqrt(Math.max(0.25, RIn * RIn - eInner * eInner));
      const thetaInDeg = Math.asin(Math.min(1, eInner / Math.max(0.5, RIn))) * RAD2DEG;
      paths.push({
        type: 'cut',
        closed: true,
        segments: [
          line('cut', tw(uMid - dxIn, vBarTopIn), tw(uCapLIn, vBarTopIn)),
          makeArc(uCapLIn, vCapIn, rEIn, 90, 270, true),
          line('cut', tw(uCapLIn, vBarBotIn), tw(uCapRIn, vBarBotIn)),
          makeArc(uCapRIn, vCapIn, rEIn, 270, 90, true),
          line('cut', tw(uCapRIn, vBarTopIn), tw(uMid + dxIn, vBarTopIn)),
          makeArc(uMid, vcIn, RIn, thetaInDeg, 180 - thetaInDeg, true),
        ],
      });

      // Upper half, outer ply: crown down, bar above the crown chord, plain size.
      const ROut = effR + eOuter;
      const rEOut = rEnd + eOuter;
      const vcOut = vFold + effVO + effR;
      const vBarBotOut = vcOut - eOuter;
      const vBarTopOut = vcOut + effHHW + eOuter;
      const vCapOut = (vBarBotOut + vBarTopOut) * 0.5;
      const uCapLOut = uMid - (effHHL * 0.5 - rEnd);
      const uCapROut = uMid + (effHHL * 0.5 - rEnd);
      const dxOut = Math.sqrt(Math.max(0.25, ROut * ROut - eOuter * eOuter));
      const thetaOutDeg = Math.asin(-Math.min(1, eOuter / Math.max(0.5, ROut))) * RAD2DEG;
      paths.push({
        type: 'cut',
        closed: true,
        segments: [
          line('cut', tw(uMid - dxOut, vBarBotOut), tw(uCapLOut, vBarBotOut)),
          makeArc(uCapLOut, vCapOut, rEOut, 270, 90, false),
          line('cut', tw(uCapLOut, vBarTopOut), tw(uCapROut, vBarTopOut)),
          makeArc(uCapROut, vCapOut, rEOut, 90, -90, false),
          line('cut', tw(uCapROut, vBarBotOut), tw(uMid + dxOut, vBarBotOut)),
          makeArc(uMid, vcOut, ROut, 360 + thetaOutDeg, 180 - thetaOutDeg, false),
        ],
      });
    }

    if (!rotatedLeft) {
      dimensions.push(
        {
          p1: tw(Math.min(span * 0.12, 12), 0),
          p2: tw(Math.min(span * 0.12, 12), vFold),
          offset: 0,
          orientation: 'vertical',
          textOrientation: 'vertical',
          label: `(HNG) ${Number(hng.toFixed(1))} mm`,
        },
        {
          p1: tw(Math.min(span * 0.12, 12), vFold),
          p2: tw(Math.min(span * 0.12, 12), vTop),
          offset: 0,
          orientation: 'vertical',
          textOrientation: 'vertical',
          label: `(HNG+Lip) ${Number(upperH.toFixed(1))} mm`,
        }
      );
    }
  };

  /**
   * Universal Cross-Box Tuck-Lock Helpers (works on horizontal AND vertical edges).
   * - outNx, outNy: unit normal pointing OUTWARD into the tuck flap / away from the box wall.
   */
  const emitOrientedInwardSemicircle = (
    p0: Point,
    tx: number,
    ty: number,
    outNx: number,
    outNy: number,
    uCenter: number,
    vCenter: number,
    r: number
  ) => {
    const P = (u: number, v: number): Point =>
      pt(p0.x + u * tx + v * outNx, p0.y + u * ty + v * outNy);
    const c = P(uCenter, vCenter);
    const ps = P(uCenter - r, vCenter);
    const pm = P(uCenter, vCenter - r);
    const pe = P(uCenter + r, vCenter);
    const aS = Math.atan2(ps.y - c.y, ps.x - c.x) * RAD2DEG;
    const aE = Math.atan2(pe.y - c.y, pe.x - c.x) * RAD2DEG;
    const cross = (ps.x - c.x) * (pm.y - c.y) - (ps.y - c.y) * (pm.x - c.x);
    paths.push({
      type: 'cut',
      segments: [
        {
          kind: 'arc',
          type: 'cut',
          cx: c.x,
          cy: c.y,
          r,
          startAngleDeg: aS,
          endAngleDeg: aE,
          ccw: cross > 0,
          p1: ps,
          p2: pe,
        },
      ],
    });
  };

  const emitUniversalTuckLockCrease = (
    p0: Point,
    p1: Point,
    outNx: number,
    outNy: number,
    tuckDepth: number,
    lidDepth: number,
    /**
     * Names the lock this notch receives, so the tab declared by emitUniversalTuckLockTabEdge with the same key is
     * known to be its other half. Omitted by a call site that has not named its panel yet: the notch is drawn as
     * before and declares nothing, rather than declaring a pair nobody can match.
     */
    decl?: { pairKey: string; kind: LockPairKind; slotSpan?: number }
  ) => {
    const span = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    if (span < 14) {
      paths.push({ type: 'crease', segments: [line('crease', p0, p1)] });
      return;
    }
    const tx = (p1.x - p0.x) / span;
    const ty = (p1.y - p0.y) / span;
    const P = (u: number, v: number): Point =>
      pt(p0.x + u * tx + v * outNx, p0.y + u * ty + v * outNy);
    const uMid = span * 0.5;
    const availSpan = Math.max(10, span - 6);
    const effLockW = Math.min(Math.max(10, tuckLockWidth), availSpan * 0.78);

    if (tuckLockStyle === 'twin-v-slit-lock') {
      // Synchronized Twin-V Slit upper lid geometry coupled to tuckLockWidth, TTH, TEH (tuckDepth), & span
      paths.push({ type: 'crease', segments: [line('crease', p0, p1)] });
      const twLid = Math.min(effLockW, availSpan * 0.72);
      const vSpread = twLid * 0.42;
      const vHalfW = Math.min(vSpread * 0.45, Math.max(2.2, twLid * 0.14));
      const vOff = Math.min(tuckDepth * 0.32, Math.max(isCorrBoard ? 1.5 * d : 2.2, tuckDepth * 0.22));
      const trapH = Math.min(Math.max(2.5, tuckDepth - vOff - 2.0), Math.max(3.0, TTH * 0.48));
      const botHalf = Math.max(2.0, vSpread - vHalfW * 0.85);
      const topHalf = Math.min(availSpan * 0.46, Math.max(botHalf + 2.0, vSpread + vHalfW * 0.65));
      const vTopC = vOff + trapH;
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          P(uMid - topHalf, vTopC),
          P(uMid - botHalf, vOff),
          P(uMid + botHalf, vOff),
          P(uMid + topHalf, vTopC),
        ]),
      });
    } else if (tuckLockStyle === 'standard-tuck-lock') {
      // Factory positive barb-to-slot interference fit: slotW = neck + 1.5*d (strictly narrower than barbed ears)
      // ONE RULE FOR BOTH HALVES (claspStandard.tuckLockPair): the slot is capped by what this panel can carry, and the
      // tab is derived from the slot. Before this, the slot was capped by the span here while the tab was capped by the
      // standard 80 mm above, and at a small box they parted company - a 24.50 tab into a 9.02 slot.
      // THE POCKET IS SIZED FROM THE TONGUE, NOT FROM THE BOX (Mido, 2026-12-20): the tab now takes its width from
      // LTW, so the slot must take the same width or the two halves part company - a 20 mm tongue entering a 57 mm
      // slot, which is exactly the defect he found. Passing the override here keeps the pair matched by construction.
      const pair = tuckLockPair({ span, caliper: d, style: tuckLockStyle, lidPanelWidth, capacity: Math.min(A, B, decl?.slotSpan ?? Infinity), tabWidthOverride: tuckLockWidthAuto ? undefined : tuckLockWidth });
      // THE SLOT KEEPS THE STRIPPING MINIMUM FROM THIS PANEL'S OWN ENDS (3.0 mm, geometryVerifier.ts 1146). The pair is
      // sized from the box's short side, but this panel may be narrower, and then the slot's end lands inside the
      // minimum: on a 35 x 25 box the crease ended 1.20 mm from the flap's side cut and the verifier reported a 1.31 mm
      // gap. Capping the slot ALONE is not the answer - it parts the slot from the tab it must interlock with (measured:
      // an 11.00 slot against an 18.20 tab) - so where the margin cannot be met the drawing REFUSES and names the
      // machine's limit, which is main's ruling of 05:18.
      // MEASURED AND REVERTED THE SAME MINUTE (05:35): a refusal keyed on this panel's own margin fires on ordinary
      // square boxes (35 to 70 all refuse) because the crease's edge is shorter than the box side the pair is sized
      // from - it refuses the wrong sizes, which is worse than the gap it was meant to remove. The real fix is to size
      // the pair from the SMALLER OF THE TWO EDGES the halves sit on, which means the slot's span has to reach the tab
      // emitter; that is plumbing across the call sites, not a clamp. Until then the two 1.31 mm gaps at 35x25 stay
      // labelled as our gap.
      const slotW = pair.slotW;
      const halfSW = slotW * 0.5;
      const slitDrop = Math.max(1.4, Math.min(3.5, Number((1.4 * d + 0.8).toFixed(2))));
      const tickUp = Math.max(1.6, Math.min(3.8, slitDrop * 1.15));
      const tickDx = Math.max(1.0, Math.min(2.8, (slitDrop + tickUp) * 0.45));
      const uSL = Math.max(1.2, uMid - halfSW);
      const uSR = Math.min(span - 1.2, uMid + halfSW);
      const uSLIn = Math.min(uMid - 2.0, uSL + tickDx * 0.4);
      const uSRIn = Math.max(uMid + 2.0, uSR - tickDx * 0.4);
      // THE TICK LEAVES THE CREASE'S OWN END (measured 2026-12-15). It used to start tickDx * 0.6 OUTSIDE the crease
      // end, which leaves a waste sliver between the crease's end point and the tick's first cut: 1.79 mm on a 55 x 39
      // box and 0.60 mm on a 35 x 25 one, both under the 3 mm stripping minimum, so the knife pinches. The sliver is
      // not the ear's doing - sweeping the barb's proudness from 0 to 7 mm leaves the gap at exactly the same value -
      // it is this offset. Starting the tick where the crease ends leaves nothing between them.
      const uSLOut = uSL;
      const uSROut = uSR;
      paths.push({ type: 'crease', segments: [line('crease', p0, P(uSL, 0))] });
      paths.push({ type: 'crease', segments: [line('crease', P(uSR, 0), p1)] });
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          P(uSLOut, tickUp),
          P(uSLIn, -slitDrop),
          P(uSRIn, -slitDrop),
          P(uSROut, tickUp),
        ]),
      });
      if (decl) {
        // The notch dips to -slitDrop into the panel, so the panel's material is on the -v side. The probe sits
        // clear of the notch by one caliper, which is the board's own thickness and not a number of ours.
        const probe = P(uMid, -(slitDrop + Math.max(0.5, d)));
        lockPairs.push({
          pairKey: decl.pairKey,
          kind: decl.kind,
          style: tuckLockStyle,
          side: 'slot',
          probe: { x: probe.x, y: probe.y },
          width: slotW,
          height: slitDrop,
          params: { slotW, slitDrop, tickUp, span },
        });
      }
    } else if (tuckLockStyle === 'barbed-trapezoid-lock') {
      const slotW = Math.min(availSpan * 0.82, effLockW + Math.max(0.8, 1.5 * d));
      const halfSW = slotW * 0.5;
      const stepV = Math.max(1.5, Math.min(4.0, Number((1.5 * d + 0.8).toFixed(2))));
      const uSL = Math.max(0.8, uMid - halfSW);
      const uSR = Math.min(span - 0.8, uMid + halfSW);
      paths.push({ type: 'crease', segments: [line('crease', p0, P(uSL, 0))] });
      paths.push({ type: 'crease', segments: [line('crease', P(uSR, 0), p1)] });
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          P(uSL, 0),
          P(uSL, stepV),
          P(uSR, stepV),
          P(uSR, 0),
        ]),
      });
    } else {
      // pocket-thumb-lock
      const slotW = Math.min(availSpan * 0.82, effLockW + Math.max(0.8, 1.5 * d));
      const halfSW = slotW * 0.5;
      const stepV = Math.max(1.5, Math.min(4.0, Number((1.5 * d + 0.8).toFixed(2))));
      const uSL = Math.max(0.8, uMid - halfSW);
      const uSR = Math.min(span - 0.8, uMid + halfSW);
      const arcR = Math.min((uSR - uSL) * 0.34, TCR2, Math.max(4, lidDepth * 0.32));
      paths.push({ type: 'crease', segments: [line('crease', p0, P(uSL, 0))] });
      paths.push({ type: 'crease', segments: [line('crease', P(uSR, 0), p1)] });
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          P(uSL, 0),
          P(uSL, stepV),
          P(uSR, stepV),
          P(uSR, 0),
        ]),
      });
      if (arcR >= 1.5) {
        emitOrientedInwardSemicircle(p0, tx, ty, outNx, outNy, uMid, stepV, arcR);
      }
    }
  };

  const emitUniversalTuckLockTabEdge = (
    p0: Point,
    p1: Point,
    outNx: number,
    outNy: number,
    wallDepth: number,
    /** Names the lock this tab enters. See the note on emitUniversalTuckLockCrease. */
    decl?: { pairKey: string; kind: LockPairKind; slotSpan?: number }
  ) => {
    const span = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    if (span < 16 || wallDepth < 10) {
      paths.push({ type: 'cut', segments: [line('cut', p0, p1)] });
      return;
    }
    const tx = (p1.x - p0.x) / span;
    const ty = (p1.y - p0.y) / span;
    const P = (u: number, v: number): Point =>
      pt(p0.x + u * tx + v * outNx, p0.y + u * ty + v * outNy);
    const uMid = span * 0.5;
    // The tab's neck comes from the same pair function as the slot, so the two cannot be clamped by different rules.
    const tabPair = tuckLockPair({ span, caliper: d, style: tuckLockStyle, lidPanelWidth, wallDepth, capacity: Math.min(A, B, decl?.slotSpan ?? Infinity), tabWidthOverride: tuckLockWidthAuto ? undefined : tuckLockWidth });
    const tw = Math.min(Math.max(10, tabPair.tabW), Math.max(10, span * 0.7));
    const halfTW = tw * 0.5;
    const tabH = tabPair.tabH;
    const pocketH = Math.min(wallDepth * 0.44, Math.max(5.0, TTH * 0.85));

    if (tuckLockStyle === 'twin-v-slit-lock') {
      // Synchronized front-wall twin V-notches aligned dynamically with upper lid V-slit (tuckLockWidth, TTH, TEH, span)
      const availWall = Math.max(10, span - 6);
      const twSync = Math.min(Math.max(10, tuckLockWidth), availWall * 0.72);
      const vSpread = twSync * 0.42;
      const vHalfW = Math.min(vSpread * 0.45, Math.max(2.2, twSync * 0.14));
      const vOffRef = Math.min(TEH * 0.32, Math.max(isCorrBoard ? 1.5 * d : 2.2, TEH * 0.22));
      const trapHRef = Math.min(Math.max(2.5, TEH - vOffRef - 2.0), Math.max(3.0, TTH * 0.48));
      const vDepth = Math.min(wallDepth * 0.36, Math.max(3.5, vOffRef + trapHRef * 0.85));
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          p0,
          P(uMid - vSpread - vHalfW, 0),
          P(uMid - vSpread, -vDepth),
          P(uMid - vSpread + vHalfW, 0),
          P(uMid + vSpread - vHalfW, 0),
          P(uMid + vSpread, -vDepth),
          P(uMid + vSpread + vHalfW, 0),
          p1,
        ]),
      });
    } else if (tuckLockStyle === 'standard-tuck-lock') {
      const uL = Math.max(2.5, uMid - halfTW);
      const uR = Math.min(span - 2.5, uMid + halfTW);
      const effHalf = (uR - uL) * 0.5;
      const barbU = Math.min(5.0, Math.max(2.5, effHalf * 0.26));
      const barbV = Math.min(tabH * 0.36, Math.max(2.0, barbU * 0.95));
      const topHalf = Math.max(3.5, effHalf - Math.min(3.5, effHalf * 0.12));
      const rTop = Math.min(3.5, Math.max(1.2, (tabH - barbV) * 0.34), topHalf * 0.35);
      const pullR = Math.min(effHalf * 0.72, pocketH * 0.78, TCR2);

      paths.push({ type: 'cut', segments: [line('cut', p0, P(uL, 0))] });
      paths.push({ type: 'cut', segments: [line('cut', P(uR, 0), p1)] });
      paths.push({ type: 'cut', segments: [line('cut', P(uL, 0), P(uL, -pocketH))] });
      paths.push({ type: 'cut', segments: [line('cut', P(uR, 0), P(uR, -pocketH))] });
      paths.push({ type: 'crease', segments: [line('crease', P(uL, -pocketH), P(uR, -pocketH))] });

      if (pullR >= 1.5 && uMid - pullR > uL + 0.5) {
        paths.push({ type: 'crease', segments: [line('crease', P(uL, 0), P(uMid - pullR, 0))] });
        paths.push({ type: 'crease', segments: [line('crease', P(uMid + pullR, 0), P(uR, 0))] });
        emitOrientedInwardSemicircle(p0, tx, ty, outNx, outNy, uMid, 0, pullR);
      } else {
        paths.push({ type: 'crease', segments: [line('crease', P(uL, 0), P(uR, 0))] });
      }
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            P(uL, 0),
            P(uL - barbU, barbV),
            P(uMid - topHalf, tabH),
            P(uMid + topHalf, tabH),
            P(uR + barbU, barbV),
            P(uR, 0),
          ],
          [0, 0.8, rTop, rTop, 0.8, 0]
        ),
      });
      if (decl) {
        // The tab stands proud to +tabH, so half its height is inside the tongue and inside nothing else.
        const probe = P(uMid, tabH * 0.5);
        lockPairs.push({
          pairKey: decl.pairKey,
          kind: decl.kind,
          style: tuckLockStyle,
          side: 'tab',
          probe: { x: probe.x, y: probe.y },
          width: uR - uL,
          height: tabH,
          params: { tabW: uR - uL, tabH, barbU, barbV, span },
        });
      }
    } else if (tuckLockStyle === 'barbed-trapezoid-lock') {
      const barbU = Math.min(4.5, Math.max(2.0, tw * 0.13));
      const barbV = Math.min(tabH * 0.36, Math.max(1.6, barbU * 0.65));
      const topHalf = Math.max(4.0, halfTW - Math.min(4.5, tw * 0.14));
      const rTop = Math.min(3.2, Math.max(1.0, (tabH - barbV) * 0.34), topHalf * 0.35);
      const uBL = Math.max(2.0, uMid - halfTW);
      const uBR = Math.min(span - 2.0, uMid + halfTW);
      paths.push({ type: 'cut', segments: [line('cut', p0, P(uBL, 0))] });
      paths.push({ type: 'cut', segments: [line('cut', P(uBR, 0), p1)] });
      paths.push({ type: 'crease', segments: [line('crease', P(uBL, 0), P(uBR, 0))] });
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            P(uBL, 0),
            P(uBL - barbU, barbV),
            P(uMid - topHalf, tabH),
            P(uMid + topHalf, tabH),
            P(uBR + barbU, barbV),
            P(uBR, 0),
          ],
          [0, 0, rTop, rTop, 0, 0]
        ),
      });
    } else {
      // pocket-thumb-lock
      const uL = Math.max(2.0, uMid - halfTW);
      const uR = Math.min(span - 2.0, uMid + halfTW);
      const effHalf = (uR - uL) * 0.5;
      const rTop = Math.min(5.5, tabH * 0.48, effHalf * 0.42);
      const pullR = Math.min(effHalf * 0.72, pocketH * 0.78, TCR2);
      paths.push({ type: 'cut', segments: [line('cut', p0, P(uL, 0))] });
      paths.push({ type: 'cut', segments: [line('cut', P(uR, 0), p1)] });
      paths.push({ type: 'crease', segments: [line('crease', P(uL, 0), P(uR, 0))] });
      paths.push({ type: 'crease', segments: [line('crease', P(uL, -pocketH), P(uR, -pocketH))] });
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [P(uL, -pocketH), P(uL, tabH), P(uR, tabH), P(uR, -pocketH)],
          [0, rTop, rTop, 0]
        ),
      });
      if (pullR >= 1.5) {
        emitOrientedInwardSemicircle(p0, tx, ty, outNx, outNy, uMid, 0, pullR);
      }
    }
  };

  const finalizeResult = (
    customPanels: PanelInfo[],
    extraDims: LinearDimension[] = []
  ): ComputedDieLine => {
    // A CUT OUTLINE IS CLOSED RINGS WITH NO BRANCHING (main, 2026-12-26). Every cut segment is split at every foreign
    // endpoint that lands inside it, in place, so no caller changes and every reader downstream sees the split set.
    // No line on the sheet changes and the sum of cut lengths is identical - the module refuses if it is not.
    {
      const split = splitCutAtBranchPoints(paths as any, 0.30) as any;
      if (Array.isArray(split) && split !== paths) { paths.length = 0; paths.push(...split); }
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const measured = measurePathsBounds(paths);
    minX = measured.minX; minY = measured.minY; maxX = measured.maxX; maxY = measured.maxY;
    const totalWidth = measured.width;
    const totalHeight = measured.height;
    dimensions.unshift(
      {
        p1: pt(minX, maxY),
        p2: pt(maxX, maxY),
        offset: 24,
        orientation: 'horizontal',
        textOrientation: 'horizontal',
        label: fmtCm(totalWidth),
        isOverall: true,
      },
      {
        p1: pt(minX, minY),
        p2: pt(minX, maxY),
        offset: -24,
        orientation: 'vertical',
        textOrientation: 'vertical',
        label: fmtCm(totalHeight),
        isOverall: true,
      }
    );
    dimensions.push(...extraDims);
    for (const dm of dimensions) {
      dm.label = normalizeDimLabelToCm(dm.label);
    }
    return {
      resolved: {
        d,
        isCorrugated: isCorrBoard,
        PH,
        DFH,
        DFC,
        // THE GLUE FLAP THE DRAWING USES (2026-12-22). The panel read params.GL (12) while the drawing took the
        // material's number (10 duplex / 15 corrugated) - a field saying one thing and the drawing another.
        GL,
        maxDFH,
        lidOnP2P4,
        TER,
        TCRCustom,
        TCS,
        SLL,
        Ext,
        VAP: crashRightVAP,
        snapLockStyle,
        snapExt,
        snapTongueW,
        snapHookDrop,
        snapTotalDrop,
        basicTopClosure,
        basicBottomClosure,
        rscFlapH,
        SW,
        basicFlapStep,
        TFH,
        carryHandleGableH,
        trayFH,
        trayFPH,
        trayLCI,
        trayCT2,
        trayTPH,
        trayLW,
        trayCornerLocks,
        trayTwoWalls,
        trayFourWalls,
        trayTwoPieceStyle,
        trayWallLockCount,
        trayWallLockCountB,
        trayWallTabHeight,
        trayWallTabTaper,
        trayWallTabWidth,
        trayWallLockMargin,
        DC,
        trayLidDelta,
        trayLidH,
        DxT2,
        DyT2,
        trayDxFB2,
        trayFrontDoubleWall,
        trayMailerWallScope,
        trayMailerLidStyle,
        trayMailerFlapLen,
        trayMailerFlapGap,
        trayMailerLidW,
        trayMailerLidB,
        trayMailerSideFlapW,
        trayMailerClosingFlapH,
        bagC,
        bagY,
        PW1,
        bagGL,
        bagDist,
        bagHHO,
        bagVHO,
        TCR,
        thumbSideLabel,
        mirrorHorizontally: effectiveMirror,
        showTuckLock: effectiveShowTuckLock,
        tuckLockSupported,
        compatibleTuckLocks,
        tuckLockStyle,
        tuckLockWidth,
        TTH,
        TCR2,
        hangerSupported,
        hangerStyle,
        hangerHeight,
        hangerExtraLip,
        hangerCornerR,
        hangerCircleD,
        hangerCurveLeft,
        hangerCurveRight,
        hangerSideLabel,
        trayAutoSwapped,
        trayEffectiveA: trayEffA,
        trayEffectiveB: trayEffB,
        cornerFlapAngleMode,
        cornerFlapReliefMM,
        singleKnifeDustSeam,
        snap45Corners,
        snap45Size,
        trayBaseOverhang,
        lidWingBottomTaper,
        lidWingTopTaper,
        lidWingCornerR,
        lidTopFlapTaper,
        lidTopFlapCornerR,
        friesGussetD,
        friesCamberE,
        friesGlueBottomExt,
        cupCount,
        cupDiameter,
        cupTabCount,
        cupTabLength,
        cupCellSpacing,
        burgerStyle,
        burgerH1,
        burgerH2,
    burgerLidOverBaseMM,
    burgerLidOverBaseDepthMM,
        twoPiecePartMode,
        showTrayDustLip: effectiveShowTrayDustLip,
        trayDustLipWidth,
        corrugatedAllowed,
        srpFrontH,
        showVentHoles,
        isCustomImported: false,
        P1,
        P2,
        P3,
        P4,
        lidPanelIndex,
        botLidPanelIndex,
        dustPanelIndices,
        openPanelIndex,
        burgerRimFlare: runtimeMeta.burgerRimFlare,
        burgerAlpha1Deg: runtimeMeta.burgerAlpha1Deg,
        burgerAlpha2Deg: runtimeMeta.burgerAlpha2Deg,
        burgerHingeX: runtimeMeta.burgerHingeX,
        burgerTongueSlitDepth: runtimeMeta.burgerTongueSlitDepth,
        burgerTongueBarb: runtimeMeta.burgerTongueBarb,
        hasSideGlueFlap: runtimeMeta.hasSideGlueFlap,
        sideGlueMarkCount: runtimeMeta.sideGlueMarkCount,
        glueMarkReport: runtimeMeta.glueMarkReport,
        heelGlueMarks: runtimeMeta.heelGlueMarks,
        usedParams: runtimeMeta.usedParams,
        clampedParams: runtimeMeta.clampedParams,
      },
      panels: customPanels,
      paths,
      lockPairs,
      dimensions,
      angles,
      bounds: {
        minX,
        minY,
        maxX,
        maxY,
        width: totalWidth,
        height: totalHeight,
      },
      warnings,
    };
  };


  // Shared 4-Corner Tray emitter (used by 4C Tray, Cup Holder AND 4C with Lid)
  const emitFourCornerTray = (
    ox: number,
    oy: number,
    tA: number,
    tB: number,
    tH: number,
    useCornerLocks: boolean,
    useTwoWalls: boolean,
    allowGlueMarks: boolean,
    allowThumbNotch: boolean,
    useFourWalls = false,
    allowDustLip = false
  ) => {
    const wingInset = UL ? LSC : 0;
    const slotDepth = Math.max(0.9, Math.min(4.5, Number((1.5 * d).toFixed(2))));
    const lockFPH4 = Math.min(trayFPH, tH + wingInset);
    const slotEdge4 = Math.max(lockWallGap + wingInset + 0.5, lockFPH4 - trayLCI);
    const pt4 = (dx: number, dy: number) => pt(ox + dx, oy + dy);

    if (useFourWalls) {
      // 4 Walls w/ Roll-Over Locks on Top/Bot A and Left/Right B + 4 tapered corner locking flaps
      emitRollOverLockWall(ox, oy + tB, 1, 0, 0, 1, tA, tH, 0, true, trayWallLockCount, allowThumbNotch);
      emitRollOverLockWall(ox, oy, 1, 0, 0, -1, tA, tH, 0, true, trayWallLockCount);
      emitRollOverLockWall(ox, oy, 0, 1, -1, 0, tB, tH, 0, true, trayWallLockCountB);
      emitRollOverLockWall(ox + tA, oy, 0, 1, 1, 0, tB, tH, 0, true, trayWallLockCountB);

      // Seal Left/Right B outer wall top/bottom horizontal edges at y=0 and y=tB
      paths.push({ type: 'cut', segments: [line('cut', pt4(-tH, tB), pt4(0, tB))] });
      paths.push({ type: 'cut', segments: [line('cut', pt4(-tH, 0), pt4(0, 0))] });
      paths.push({ type: 'cut', segments: [line('cut', pt4(tA, tB), pt4(tA + tH, tB))] });
      paths.push({ type: 'cut', segments: [line('cut', pt4(tA, 0), pt4(tA + tH, 0))] });

      // Four tapered corner flaps hinged vertically off Top/Bot A outer walls (tB..tB+tH & -tH..0)
      const flapOut = Math.max(8, tH - Math.max(1, d));
      const cGap = Math.max(1.5, Math.min(3.5, d * 1.5));
      const topStep = Math.min(1.5, Math.max(0.5, d));
      const flapTaper = Math.min(flapOut * 0.28, (tH - cGap - topStep) * 0.35);
      const emit4WFlap = (xSeam: number, outDirX: 1 | -1, yBase: number, dirY: 1 | -1) => {
        const y0 = yBase;
        const yG = yBase + dirY * cGap;
        const yFTop = yBase + dirY * (tH - topStep);
        const yEnd = yBase + dirY * tH;
        paths.push({ type: 'cut', segments: [line('cut', pt4(xSeam, y0), pt4(xSeam, yG))] });
        paths.push({ type: 'crease', segments: [line('crease', pt4(xSeam, yG), pt4(xSeam, yFTop))] });
        paths.push({ type: 'cut', segments: [line('cut', pt4(xSeam, yFTop), pt4(xSeam, yEnd))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt4(xSeam, yG),
            pt4(xSeam + outDirX * flapOut, yG + dirY * flapTaper),
            pt4(xSeam + outDirX * flapOut, yFTop),
            pt4(xSeam, yFTop),
          ]),
        });
      };
      emit4WFlap(0, -1, tB, 1);
      emit4WFlap(tA, 1, tB, 1);
      emit4WFlap(0, -1, 0, -1);
      emit4WFlap(tA, 1, 0, -1);

      return { wingInset, lockFPH4 };
    }

    // Clean Front Orientation (ECMA D20 / FEFCO 0452):
    // - Top & Bottom walls (span tA = longer side) are CLEAN front/back walls (ZERO diagonal creases)
    //   and carry the 4 corner flaps hinged vertically off x = 0 and x = tA (or roll-over walls if useTwoWalls).
    // - Left & Right walls (span tB = shorter side) carry the two 45° diagonal creases AND optional 15 mm side dust-lip,
    //   with the two 45° diagonal creases extending continuously past tH all the way to tH + lipW!
    if (useTwoWalls) {
      // 2 Roll-Over Walls on Top & Bottom (span tA); plain Left/Right walls with corner flaps
      paths.push({ type: 'crease', segments: [line('crease', pt4(0, wingInset), pt4(0, tB - wingInset))] });
      paths.push({ type: 'crease', segments: [line('crease', pt4(tA, wingInset), pt4(tA, tB - wingInset))] });
      emitRollOverLockWall(ox, oy + tB, 1, 0, 0, 1, tA, tH, 0, false, trayWallLockCount);
      emitRollOverLockWall(ox, oy, 1, 0, 0, -1, tA, tH, 0, false, trayWallLockCount);
      const emitTwoWallCornerFlap = (xOuter: number, xSeam: number, inwardX: 1 | -1, yHinge: number, dirY: 1 | -1) => {
        const yOuter = dirY === 1 ? tB + tH : -tH;
        const rel = tH >= 10 ? Math.min(cornerFlapReliefMM, Math.max(3.0, tH * 0.30)) : Math.min(cornerFlapReliefMM, tH * 0.24);
        const taperDx =
          cornerFlapAngleMode === 'taper-15'
            ? Math.min((tH - 2 * rel) * 0.28, Math.max(0, tH - rel) * Math.tan(INDUSTRY_CONSTANTS.TRAY_4C_FLAP_TAPER_DEG * DEG2RAD))
            : 0;
        const yRel = yHinge + dirY * rel;
        // Exact match to image_6a3ea58d.png: dual 45° base corner reliefs, straight vertical outer edge, mild taper (or straight 0°) inner edge
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt4(xOuter, yHinge),
            pt4(xOuter + inwardX * rel, yRel),
            pt4(xOuter + inwardX * rel, yOuter),
            pt4(xSeam - inwardX * (rel + taperDx), yOuter),
            pt4(xSeam - inwardX * rel, yRel),
            pt4(xSeam, yHinge),
          ]),
        });
      };
      if (wingInset > 1e-4) {
        paths.push({ type: 'cut', segments: [line('cut', pt4(0, tB - wingInset), pt4(0, tB))] });
        paths.push({ type: 'cut', segments: [line('cut', pt4(0, 0), pt4(0, wingInset))] });
        paths.push({ type: 'cut', segments: [line('cut', pt4(tA, tB - wingInset), pt4(tA, tB))] });
        paths.push({ type: 'cut', segments: [line('cut', pt4(tA, 0), pt4(tA, wingInset))] });
      }
      paths.push({ type: 'cut', segments: [line('cut', pt4(-tH, wingInset), pt4(-tH, tB - wingInset))] });
      paths.push({ type: 'crease', segments: [line('crease', pt4(-tH, tB - wingInset), pt4(0, tB - wingInset))] });
      paths.push({ type: 'crease', segments: [line('crease', pt4(-tH, wingInset), pt4(0, wingInset))] });
      emitTwoWallCornerFlap(-tH, 0, 1, tB - wingInset, 1);
      emitTwoWallCornerFlap(-tH, 0, 1, wingInset, -1);

      paths.push({ type: 'cut', segments: [line('cut', pt4(tA + tH, wingInset), pt4(tA + tH, tB - wingInset))] });
      paths.push({ type: 'crease', segments: [line('crease', pt4(tA, tB - wingInset), pt4(tA + tH, tB - wingInset))] });
      paths.push({ type: 'crease', segments: [line('crease', pt4(tA, wingInset), pt4(tA + tH, wingInset))] });
      emitTwoWallCornerFlap(tA + tH, tA, -1, tB - wingInset, 1);
      emitTwoWallCornerFlap(tA + tH, tA, -1, wingInset, -1);
      return { wingInset, lockFPH4 };
    }

    // Horizontal base creases (Top & Bottom CLEAN front/back walls along tA)
    paths.push({ type: 'crease', segments: [line('crease', pt4(0, 0), pt4(tA, 0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt4(0, tB), pt4(tA, tB))] });

    // Top & Bottom CLEAN front/back outer cuts (ZERO diagonal creases on front/back faces)
    emitNotchedHorizEdge(ox, ox + tA, oy + tB + tH, tH * 0.45, allowThumbNotch);
    paths.push({ type: 'cut', segments: [line('cut', pt4(0, -tH), pt4(tA, -tH))] });

    // Vertical base creases (Left & Right shorter side walls along tB): slotted if Corner Locks, else solid
    if (useCornerLocks) {
      const s1A = Math.min(tB * 0.42, slotEdge4);
      const s1B = Math.min(tB * 0.48, s1A + trayLCI);
      const s2B = Math.max(tB * 0.58, tB - slotEdge4);
      const s2A = Math.max(tB * 0.52, s2B - trayLCI);
      emitVertSlotCrease(ox, oy, oy + tB, 1, slotDepth, oy + s1A, oy + s1B, oy + s2A, oy + s2B);
      emitVertSlotCrease(ox + tA, oy, oy + tB, -1, slotDepth, oy + s1A, oy + s1B, oy + s2A, oy + s2B);
    } else {
      paths.push({ type: 'crease', segments: [line('crease', pt4(0, 0), pt4(0, tB))] });
      paths.push({ type: 'crease', segments: [line('crease', pt4(tA, 0), pt4(tA, tB))] });
    }

    // Left & Right side walls (span tB) carrying the two 45° diagonal creases + optional Base-only dust-lip
    // CRITICAL FOLDING RULE: 45° diagonal creases MUST extend continuously past tH all the way to tH + lipW!
    const useDustLip4 = allowDustLip && effectiveShowTrayDustLip;
    const lipW4 = useDustLip4 ? trayDustLipWidth : 0;
    const totalSideReach = tH + lipW4;
    const diagReachB = Math.min(totalSideReach, tB * 0.5);

    const emitSideWallWithDiag = (xSeam: number, outDirX: 1 | -1) => {
      const xWall = xSeam + outDirX * tH;
      const yGap = useCornerLocks ? lockWallGap : 0;
      const yBotCut = yGap;
      const yTopCut = tB - yGap;
      const xStartDiag = xSeam + outDirX * yGap;

      // Top & bottom horizontal cuts of the side wall
      if (useCornerLocks) {
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt4(xSeam, tB),
            pt4(xStartDiag, yTopCut),
            pt4(xWall, yTopCut),
          ]),
        });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt4(xSeam, 0),
            pt4(xStartDiag, yBotCut),
            pt4(xWall, yBotCut),
          ]),
        });
      } else {
        paths.push({ type: 'cut', segments: [line('cut', pt4(xSeam, tB), pt4(xWall, tB - trayDxTB))] });
        paths.push({ type: 'cut', segments: [line('cut', pt4(xSeam, 0), pt4(xWall, trayDxTB))] });
      }

      // Outer edge of side wall + optional 15 mm side dust-lip (Base ONLY)
      if (useDustLip4) {
        const yBotEdge = useCornerLocks ? yBotCut : trayDxTB;
        const yTopEdge = useCornerLocks ? yTopCut : tB - trayDxTB;
        const lipBevel = Math.min(5.0, lipW4 * 0.35, (yTopEdge - yBotEdge) * 0.12);
        const xLipOut = xWall + outDirX * lipW4;
        paths.push({ type: 'crease', segments: [line('crease', pt4(xWall, yBotEdge), pt4(xWall, yTopEdge))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt4(xWall, yBotEdge),
            pt4(xLipOut, yBotEdge + lipBevel),
            pt4(xLipOut, yTopEdge - lipBevel),
            pt4(xWall, yTopEdge),
          ]),
        });
      } else {
        const yBotEdge = useCornerLocks ? yBotCut : trayDxTB;
        const yTopEdge = useCornerLocks ? yTopCut : tB - trayDxTB;
        paths.push({ type: 'cut', segments: [line('cut', pt4(xWall, yBotEdge), pt4(xWall, yTopEdge))] });
      }

      // Two 45° diagonal creases extending continuously from corner seam through wall AND dust-lip!
      paths.push({
        type: 'crease',
        segments: [line('crease', pt4(xStartDiag, yTopCut), pt4(xSeam + outDirX * diagReachB, tB - diagReachB))],
      });
      paths.push({
        type: 'crease',
        segments: [line('crease', pt4(xStartDiag, yBotCut), pt4(xSeam + outDirX * diagReachB, diagReachB))],
      });
    };

    emitSideWallWithDiag(0, -1);
    emitSideWallWithDiag(tA, 1);

    // Four Corner Flaps hinged vertically off the Top & Bottom CLEAN Front/Back walls (x = 0 and x = tA):
    // - Mandatory knife separation relief step away from corner crease: 3.0 mm Duplex / 5.0 mm Corrugated
    // - Outer flap taper: 'taper-15' (15° Duplex default) OR 'square-0' (0° straight Corrugated default)
    const emit4CCleanCornerFlap = (
      xHinge: number,
      outDirX: 1 | -1,
      yBase: number,
      dirY: 1 | -1
    ) => {
      const yOuter = yBase + dirY * tH;
      if (useCornerLocks) {
        const lockReach = Math.min(lockFPH4, tB * 0.46);
        const xEnd = xHinge + outDirX * lockReach;
        const xRelOut = xHinge + outDirX * DyT2;
        const xRelIn = xHinge + outDirX * DxT;
        const xTabShoulder = xHinge + outDirX * Math.min(slotEdge4, lockReach - 1.5);
        const shoulderDrop = Math.min(3, Math.max(1, DxT * 0.65));
        const xTabStart = xHinge + outDirX * Math.max(DxT + 0.5, Math.min(slotEdge4, lockReach - 1.5) - shoulderDrop);
        const yWallBlade = yBase - dirY * lockWallGap;
        paths.push({ type: 'crease', segments: [line('crease', pt4(xHinge, yBase), pt4(xHinge, yOuter))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt4(xHinge, yOuter),
            pt4(xRelOut, yOuter - dirY * DyT2),
            pt4(xEnd, yOuter - dirY * DxFT),
            pt4(xEnd, yWallBlade),
          ]),
        });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt4(xTabShoulder, yWallBlade),
            pt4(xTabStart, yBase + dirY * DxT),
            pt4(xRelIn, yBase + dirY * DxT),
            pt4(xHinge, yBase),
          ]),
        });
      } else {
        // Exact match to image_6a3ea58d.png:
        // - Continuous green fold crease along full flap base (xHinge, yBase..yOuter)
        // - Dual 45° relief bevels at BOTH base corners (3.0 mm Duplex / 5.0 mm Corrugated)
        // - Outer edge (at yOuter) runs STRAIGHT 90° perpendicular to the crease after its 45° relief
        // - Inner wall-adjacent edge (at yBase) runs with mild 7.5° inward taper (taper-15) OR straight 90° parallel (square-0)
        const rel = Math.min(cornerFlapReliefMM, tH * 0.24);
        const flapLen = Math.min(tH, tB * 0.48);
        const taperDy =
          cornerFlapAngleMode === 'taper-15'
            ? Math.min(
                (tH - 2 * rel) * 0.28,
                Math.max(0, flapLen - rel) * Math.tan(INDUSTRY_CONSTANTS.TRAY_4C_FLAP_TAPER_DEG * DEG2RAD)
              )
            : 0;
        const yRelIn = yBase + dirY * rel;
        const yRelOut = yOuter - dirY * rel;
        const xOut = xHinge + outDirX * flapLen;
        const xRelStep = xHinge + outDirX * rel;

        paths.push({
          type: 'crease',
          isGlueHinge: true,
          segments: [line('crease', pt4(xHinge, yBase), pt4(xHinge, yOuter))],
        });

        // NAMED FEATURES (main, 2026-12-18 03:05 and 03:12). The corner treatment is the knife-separation relief step
        // and its bevels; the piece that runs along x = xHinge lies on the BLANK'S OUTER BOUNDARY and belongs to the
        // boundary, not to the corner - so the name reaches segment level. Metadata only: no coordinate depends on it.
        paths.push({
          type: 'cut',
          isGlueFlap: true,
          feature: 'corner',
          segments: polylineToSegments('cut', [
            pt4(xHinge, yOuter),
            pt4(xRelStep, yRelOut),
            pt4(xOut, yRelOut),
            pt4(xOut, yRelIn + dirY * taperDy),
            pt4(xRelStep, yRelIn),
            pt4(xHinge, yBase),
          ]).map((seg) => (seg.p1.x === seg.p2.x && Math.abs(seg.p1.x - (ox + xHinge)) < 1e-9
            ? { ...seg, feature: 'boundary' as const }
            : seg)),
        });

        // Unified centered +45° (/) corner-flap glue marks (exact match to image_6a3ea58d.png)
        emitCornerFlapGlueMarks(
          ox + xHinge,
          ox + xOut,
          oy + yRelOut,
          oy + yRelIn,
          oy + yRelIn + dirY * taperDy,
          'x',
          allowGlueMarks
        );
      }
    };

    emit4CCleanCornerFlap(0, -1, tB, 1);
    emit4CCleanCornerFlap(tA, 1, tB, 1);
    emit4CCleanCornerFlap(0, -1, 0, -1);
    emit4CCleanCornerFlap(tA, 1, 0, -1);

    return { wingInset, lockFPH4 };
  };


  // Shared helper for exact Crash-Lock Bottom on any 4-panel tube (with safe extended heel glue marks)
  const emitTubeCrashLockBottom = (txEdges: number[], tWidths: number[]) => {
    const tanMain = Math.tan(CLPA * DEG2RAD);
    const tanL = Math.tan(CLFA * DEG2RAD);
    const tanR = Math.tan(crashSideRightAngle * DEG2RAD);
    const cRightGap = Math.max(0.5, raw.crashRightGap);
    const cRightZAP = Math.max(0.5, Math.min(B / 2 - 1, raw.crashRightZAP));
    const cRightVAP = raw.crashRightVAPAuto
      ? Math.max(0, cRightZAP - cRightGap)
      : Math.max(0, raw.crashRightVAP);

    for (let idx = 0; idx < 4; idx++) {
      const x0 = txEdges[idx];
      const x1 = txEdges[idx + 1];
      const w = tWidths[idx];
      const isMainA = idx === 0 || idx === 2;
      if (isMainA) {
        const yMid = -B / 2;
        const yBot = -(B / 2 + SNT);
        const yExtBot = -(B / 2 + Ext);
        const dxLeft = (B / 2 + SNT) / tanMain;
        const xNotchL = x0 + Math.min(w * 0.42, B / 2);
        const xNotchMid = xNotchL + Math.max(1.5, Math.min(12, w * 0.14));
        const xDiagBase = x1 - cRightZAP;
        const yDiagBase = -cRightZAP;
        const yDiagBot = yMid;
        const xDiagBot = xNotchMid;
        const xRightCut = x1 - cRightGap;
        // The diagonal fold runs from the shelf to (xDiagBase, yDiagBase). Widen the relief gap and the
        // vertical cut at xRightCut passes through it, which is a knife through a fold: the die scores a
        // line it should cut, or cuts one it should score. Above a gap of 6 mm that is what a display box
        // did. So the cut stops where the fold meets it, and the leg at the top of the cut moves down with
        // it. Below the crossing this changes nothing.
        const reliefTopY = -(cRightZAP + cRightVAP);
        const relief = crashReliefAtFold({
          xCut: xRightCut,
          foldA: { x: xNotchMid, y: yDiagBot },
          foldB: { x: xDiagBase, y: yDiagBase },
          reliefTopY,
          foldEndY: yDiagBase,
        });
        const cutStopsOnFold = relief.cutStopsOnFold;
        // Stop on the fold, then keep the leg clear of the fold's END by the knife clearance rather than
        // running along it: a knife touching a fold is what that clearance exists to prevent, and a
        // generator must not produce a cut-crease by accident. The leg then runs to the panel edge.
        const reliefTop = relief.reliefTop;
        if (relief.note) {
          // the fold's end no longer governs the relief, so the fold stops short of it and dangles over the
          // notch. Say it at the field, in his words, rather than only in a verifier list he must go looking for.
          FIELD_NOTES.crashRightGap =
  'The diagonal fold ends 3 mm clear of the relief, so the fold stops short of the notch.';
        }
        const reliefLegX = cutStopsOnFold ? x1 : xDiagBase;
        const reliefLegY = cutStopsOnFold ? reliefTop : yDiagBase;

        paths.push({ type: 'crease', segments: [line('crease', pt(x0, 0), pt(x1, 0))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(x0, 0),
            pt(x0 + dxLeft, yBot),
            pt(xNotchL - Math.max(0, SNT - crashHookRiser), yBot),
            pt(xNotchL, yBot + Math.max(0, SNT - crashHookRiser)),
            pt(xNotchL, yMid),
            pt(xNotchMid, yMid),
            pt(xNotchMid + Math.max(0, Ext), yExtBot),
            pt(xRightCut, yExtBot),
            pt(xRightCut, reliefTop),
            pt(reliefLegX, reliefLegY),
            pt(x1, 0),
          ]),
        });
        paths.push({
          type: 'crease',
          segments: [line('crease', pt(xDiagBot, yDiagBot), pt(xDiagBase, yDiagBase))],
        });
      } else {
        const maxDropForAngles = Math.max(4, (w - 2) / (1 / tanL + 1 / tanR));
        const effDrop = Math.min(B / 2, maxDropForAngles);
        const yBot = -effDrop;
        const dxL = effDrop / tanL;
        const dxR = effDrop / tanR;
        paths.push({ type: 'crease', segments: [line('crease', pt(x0, 0), pt(x1, 0))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(x0, 0),
            pt(x0 + dxL, yBot),
            pt(x1 - dxR, yBot),
            pt(x1, 0),
          ]),
        });
        emitCrashLockHeelGlueMarks(
          x0,
          x1,
          effDrop,
          CLFA,
          crashSideRightAngle,
          raw.showGlueMarks
        );
      }
    }
  };


  // Shared helper: Emit EXACTLY TWO (2) circular steam vent holes on the rear/back wall of Burger Clamshell
  const emitBurgerRearVentCircles = (xRearStart: number, rearSpan: number, bSpanY: number) => {
    // The vents are drawn when the two circles fit, not when a dimension passes a minimum (2026-12-15). The rule and its
    // numbers live in standards/burgerVents.ts, one definition for the Studio and the Illustrator template body.
    if (!showVentHoles) return;
    const ventPlan = burgerVentPlan(bSpanY, rearSpan);
    if (!ventPlan) return;
    const vr = ventPlan.r;
    const vcx = xRearStart + rearSpan * 0.5;
    for (const vcy of ventPlan.ys) {
      paths.push({
        type: 'cut',
        closed: true,
        segments: [
          {
            kind: 'arc',
            type: 'cut',
            cx: vcx,
            cy: vcy,
            r: vr,
            startAngleDeg: 0,
            endAngleDeg: 180,
            ccw: true,
            p1: pt(vcx + vr, vcy),
            p2: pt(vcx - vr, vcy),
          },
          {
            kind: 'arc',
            type: 'cut',
            cx: vcx,
            cy: vcy,
            r: vr,
            startAngleDeg: 180,
            endAngleDeg: 360,
            ccw: true,
            p1: pt(vcx - vr, vcy),
            p2: pt(vcx + vr, vcy),
          },
        ],
      });
    }
  };

  return {
    raw,
    isMailer6C,
    trayMailerWallScopeInit,
    mailerHasSideDoubleWallInit,
    trayMailerLidStyleInit,
    corrugatedAllowed,
    minAllowedD,
    d,
    burgerStyle,
    twoPiecePartMode,
    trayDustLipWidth,
    cupCount,
    cupCols,
    cupRows,
    cupDiameter,
    cupTabCount,
    cupTabLength,
    cupCellSpacing,
    cupOuterR,
    A,
    B,
    H,
    GLC,
    LSC,
    UL,
    P1,
    P2,
    P3,
    P4,
    lidIndexMap,
    lidPanelIndex,
    basicTopClosure,
    basicBottomClosure,
    basicHasTopTuck,
    basicHasBotTuck,
    basicHasAnyTuck,
    botLidPanelIndex,
    openPanelIndex,
    dustPanelIndices,
    lidIsOnA,
    lidOnP2P4,
    opposingDepth,
    isCorrBoard,
    PH,
    TPH,
    TEH,
    TER,
    TCRCustom,
    TCS,
    TUCK_CORNER_MODE,
    TEC,
    SLO,
    SLD,
    Z,
    ZZ,
    SLL_raw,
    maxDFH,
    refDFH,
    rawDFH,
    DFH,
    beta,
    DxZY,
    DyZY,
    ZX,
    DFC,
    singleKnifeDustSeam,
    GL,
    GLA,
    GLA1,
    SNT,
    Ext,
    crashHookRiser,
    CLPA,
    CLFA,
    crashSideRightAngle,
    crashRightGap,
    crashRightZAP,
    maxRightVAP,
    rawVAP,
    crashRightVAP,
    snapLockStyle,
    snapExt,
    snapTotalDrop,
    snapTongueW,
    snapShoulderW,
    snapHookDrop,
    snapHookAngle,
    snapCornerRadius,
    snap45Corners,
    rawSnap45,
    snap45Size,
    rscFlapH,
    SW,
    basicFlapStep,
    DxT1,
    DyT1,
    TFH,
    carryHandleTopH,
    CHHH,
    carryHandleGableH,
    is4CType,
    is6CType,
    isTrayType,
    trayMailerLidStyle,
    trayMailerWallScope,
    trayRollRimWidth: Math.max(5, Math.min(60, raw.trayRollRimWidth ?? 15)),
    trayRollFlangeWidth: Math.max(3, Math.min(60, raw.trayRollFlangeWidth ?? 14)),
    trayRollEarLength: Math.max(0, Math.min(120, raw.trayRollEarLength ?? 0)),
    trayRollEarDepth: Math.max(0, Math.min(40, raw.trayRollEarDepth ?? 10)),
    trayRollCornerR: Math.max(0, Math.min(60, raw.trayRollCornerR ?? 15)),
    trayRollChamfer: Math.max(0, Math.min(6, raw.trayRollChamfer ?? 1.5)),
    trayRollLidPair: raw.trayRollLidPair ?? false,
    // Both flags are forced off: with them on together they draw EVF31201, the Roll-Over Tray + Double Lid, which
    // Mido had removed on 10 Dec 2026 and asked that it not be reachable by any route. A project file that still
    // carries them loads as a plain roll-over tray instead of resurrecting the removed box. The geometry is kept;
    // see docs/removed-families/evf31201-roll-over-tray-double-lid.md to restore it.
    // EVF31201's slit-lock corner was unreachable: the builder tests ctx.trayRollSlitLock and this object hardcoded
    // false, so the catalogue variant drew the ear-hook corner instead. The flag is the variant's, read from the params.
    trayRollSlitLock: raw.trayRollSlitLock ?? false,
    trayRollHingedLid: false,
    trayRollSquareCorners: raw.trayRollSquareCorners ?? false,
    trayRollSlitOnly: raw.trayRollSlitOnly ?? false,
    trayTaper: raw.trayTaper ?? false,
    trayTaperH: Math.max(10, Math.min(200, raw.trayTaperH ?? 39.85)),
    trayTaperSlantA: Math.max(10, Math.min(200, raw.trayTaperSlantA ?? 43.58)),
    trayTaperSlantB: Math.max(10, Math.min(200, raw.trayTaperSlantB ?? 44.14)),
    trayTaperReturnA: Math.max(5, Math.min(120, raw.trayTaperReturnA ?? 39)),
    trayTaperReturnB: Math.max(5, Math.min(120, raw.trayTaperReturnB ?? 39.5)),
    trayTaperFootW: Math.max(0, Math.min(40, raw.trayTaperFootW ?? 10)),
    trayTaperFootH: Math.max(0, Math.min(40, raw.trayTaperFootH ?? 10)),
    trayTaperInset: Math.max(0, Math.min(20, raw.trayTaperInset ?? 2)),
    triA1: Math.max(20, Math.min(85, raw.triA1 ?? 60)),
    triA2: Math.max(20, Math.min(85, raw.triA2 ?? 60)),
    triLidWall: Math.max(5, Math.min(60, raw.triLidWall ?? 20)),
    triHookTabW: Math.max(4, Math.min(30, raw.triHookTabW ?? 20)),
    triHookTabH: Math.max(2, Math.min(20, raw.triHookTabH ?? 15)),
    triBackEarH: Math.max(4, Math.min(60, raw.triBackEarH ?? 14)),
    triApexTabW: Math.max(2, Math.min(40, raw.triApexTabW ?? 4.7)),
    triLidTabW: Math.max(3, Math.min(40, raw.triLidTabW ?? 8)),
    triLidTabDepth: Math.max(3, Math.min(40, raw.triLidTabDepth ?? 10)),
    trayRollTongueInset: Math.max(0, Math.min(10, raw.trayRollTongueInset ?? 1.5)),
    trayRollTongueExtra: Math.max(-10, Math.min(10, raw.trayRollTongueExtra ?? 0)),
    trayRollAFlangeExtra: Math.max(-5, Math.min(5, raw.trayRollAFlangeExtra ?? 0.5)),
    trayRollLidClearance: Math.max(0, Math.min(20, raw.trayRollLidClearance ?? 5)),
    trayRollLidHeight: Math.max(10, Math.min(200, raw.trayRollLidHeight ?? 40)),
    mailerHasDoubleWalls,
    trayFourWalls,
    trayTwoPieceStyle,
    trayTwoWalls,
    trayCornerLocks,
    trayWallLockCount,
    trayWallLockCountB,
    trayWallTabWidth,
    trayWallLockMargin,
    trayWallTabHeight,
    trayWallTabTaper,
    hasDoubleWallActive,
    DC,
    trayBaseOverhang,
    lidWingBottomTaper,
    lidWingTopTaper,
    lidWingCornerR,
    lidTopFlapTaper,
    lidTopFlapCornerR,
    trayFrontDoubleWall,
    effBaseB,
    maxMailerFL,
    defaultMailerFL,
    rawMailerFL,
    trayMailerFlapLen,
    trayMailerFlapGap,
    mailerHasDoubleSides,
    mailerSideClearTotal,
    mailerDepthClear,
    trayMailerLidW,
    trayMailerLidB,
    trayMailerNoWingOption,
    trayMailerCarrySlot,
    isDuplexMailer,
    defaultMailerFlapDim,
    trayMailerSideFlapW,
    trayMailerClosingFlapH,
    defaultLidDelta,
    rawLidDelta,
    trayLidDelta,
    trayLidShallow5mm,
    autoLidHVal,
    trayLidH,
    trayHingedHasLid,
    trayHingedDustFlaps,
    trayHingedNoWingMode,
    burgerH2,
    burgerH1,
    srpFrontH,
    showVentHoles,
    supportsCleanFrontOrient,
    trayOverrideAutoOrient,
    trayAutoSwapped,
    trayEffA,
    trayEffB,
    cornerFlapReliefMM,
    cornerFlapAngleMode,
    trayTPH,
    trayLW,
    trayFH,
    trayFH1,
    lockWallGap,
    lockWallSpan,
    maxLockFPH,
    rawFPH,
    trayFPH,
    DxT,
    DyT,
    DxFB1,
    DxT2,
    DyT2,
    trayDxFB2,
    trayDxTB,
    DxFT,
    trayLCI,
    trayCT2,
    TCR,
    thumbNotchDepth,
    hangerSupported,
    effectiveShowHanger,
    compatibleTuckLocks,
    tuckLockSupported,
    effectiveShowTuckLock,
    rawTLS,
    tuckLockStyle,
    tuckLockWidth,
    // The clasp carries no auto flags any more: every clasp value is derived, so there is nothing to toggle. The
    // fields stay on the context at their derived values so no reader of it has to change.
    autoTuckLockH: TTH,
    TTH,
    autoTuckNotchR: TCR2,
    TCR2,
    isCenteredLid,
    effectiveMirror,
    dustLipSupported,
    effectiveShowTrayDustLip,
    effectiveShowGlueMarks,
    effectiveShowCoverGlueMarks,
    friesGussetD,
    friesCamberE,
    friesGlueBottomExt,
    hangerStyle,
    hangerHeight,
    hangerExtraLip,
    hangerCornerR,
    HHW,
    hangerSlotHeight,
    hangerNeckR,
    hangerCircleD,
    hangerTopClearance,
    OS,
    hangerCurveLeft,
    hangerCurveRight,
    thumbSideLabel,
    hangerSideLabel,
    bagC,
    bagY,
    PW,
    PW1,
    bagGL,
    bagCR,
    bagOS,
    bagDistMax,
    bagDist,
    bagHHO,
    bagVHO,
    gmClear,
    gmSpacing,
    gmEndMargin,
    warnings,
    widths,
    xEdges,
    SLL,
    panels,
    paths,
    dimensions,
    angles,
    runtimeMeta,
    emitNotchedHorizEdge,
    emitThumbNotchEdge,
    clipParametricLine,
    clipSegmentToConvexPoly,
    emitFlapGlueMarks,
    emitCornerFlapGlueMarks,
    emitSmartSideGlueMarksInPoly,
    emitSideGlueFlap,
    emitCrashLockHeelGlueMarks,
    emitVertSlotCrease,
    emitRollOverLockWall,
    buildFilletedMixedSegments,
    emitHangerHeader,
    emitOrientedInwardSemicircle,
    emitUniversalTuckLockCrease,
    emitUniversalTuckLockTabEdge,
    /** Every lock half the drawing declared (lockPairs.ts). Read by computeDieLine after dispatch. */
    lockPairs,
    noteField,
    clampField,
    finalizeResult,
    emitFourCornerTray,
    emitTubeCrashLockBottom,
    emitBurgerRearVentCircles,
  };
}

export type DieLineContext = ReturnType<typeof createDieLineContext>;

/**
 * Bottom-Only Smart Snap Calibration:
 * Adjusts ONLY bottom snap-lock parameters (snapTongueWidth, snapLockExt, snapHookAngle,
 * snapCornerRadius, snap45Corners, snap45Size) for reliable interlock on the current carton.
 * STRICTLY NEVER mutates A, B, or H!
 */
export function runSmartSnapBottomOnly(params: DieLineParams): Partial<DieLineParams> {
  const A = Math.max(20, params.A);
  const B = Math.max(15, params.B);
  const d = Math.max(0.3, params.d);
  const isCorr = d >= 1.5 - 1e-6;

  // Tongue width: ~46% of A, clamped safely inside [12, A - 12] so side shoulders keep strong lock engagement
  const idealTongueW = roundHalf(Math.max(12, Math.min(A - 12, A * 0.46)));
  // Lock extension (SNT on the snap-lock, the callout EngView prints as TH): auto 0.4*B clamped 3..10 mm.
  // The only geometric ceiling on it is B/2 + SNT <= B - d - 3 mm, which at B 60 allows 27 mm - far above the 10 cap.
  const maxSafeExt = Math.max(3, roundHalf(B * 0.5 - d - 3));
  const idealExt = roundHalf(Math.max(3, Math.min(12, maxSafeExt, B * 0.28)));
  // Hook angle: steeper on narrow boxes so side hooks clear tongue smoothly, 64°–70° standard
  const idealHookAngle = B < 45 ? 70 : A > 160 ? 64 : 66;
  // Corner radius: proportional to shoulder & extension
  const shoulderW = Math.max(6, (A - idealTongueW) * 0.5);
  const idealCornerR = roundHalf(Math.max(2, Math.min(8, shoulderW * 0.24, idealExt * 0.85)));
  const use45 = isCorr || d > 0.6;
  const ideal45Size = use45 ? Math.max(1.5, Math.min(6, roundHalf(2 * d))) : 1.5;

  return {
    snapTongueWidthAuto: false,
    snapTongueWidth: idealTongueW,
    snapLockExt: idealExt,
    snapHookDropAuto: true,
    snapHookAngle: idealHookAngle,
    snapCornerRadius: idealCornerR,
    snap45CornersAuto: false,
    snap45Corners: use45,
    snap45SizeAuto: false,
    snap45Size: ideal45Size,
  };
}


// The imported-blank edit model lives in cadImport (it needs the full structure diagnosis).
// It is registered here at module load so the geometry handlers can use it without an import cycle.
export type AssociativeStretchFn = (
  basePaths: any[],
  structure: any,
  origBounds: any,
  targetA: number,
  targetB: number,
  targetH: number
) => ComputedDieLine;

export let associativeStretch: AssociativeStretchFn | null = null;

export function registerAssociativeStretch(fn: AssociativeStretchFn): void {
  associativeStretch = fn;
}
