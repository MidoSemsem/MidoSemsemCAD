import { BoxType, DieLineParams } from '../types/dieline';
import { tableBoundsFor } from '../engine/geometry/tableBounds';
import { DEFAULT_PARAMS, roundHalf } from '../engine/dielineGeometry';
import { heightBoundForFamily } from '../engine/geometry/featureRules';
import { isFoldFreeFamily } from './familyTraits';

export type TemplateCategory =
  | 'folding-cartons'
  | 'corrugated-retail'
  | 'trays-mailers'
  | 'foodservice-bags';

export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  'folding-cartons': 'Folding Cartons',
  'corrugated-retail': 'Corrugated & Retail',
  'trays-mailers': 'Trays & Mailers',
  'foodservice-bags': 'Foodservice & Bags',
};

export const TEMPLATE_CATEGORY_ORDER: TemplateCategory[] = [
  'folding-cartons',
  'corrugated-retail',
  'trays-mailers',
  'foodservice-bags',
];

export interface TemplateCatalogEntry {
  /**
   * OFF THE SHELF, KEPT IN THE CODE (Mido's decision, through main, 2026-12-24). A disabled entry stays in the catalog
   * and its handler stays alive, so every existing project and every route that resolves it keeps working; it is only
   * hidden from the library list. Turning it back on is deleting these two lines - not restoring deleted code.
   */
  disabled?: boolean;
  disabledReason?: string;
  id: BoxType;
  label: string;
  shortLabel: string;
  standardCode: string;
  category: TemplateCategory;
  supportsCorrugated: boolean;
  filePrefix: string;
  description: string;
  defaultParams: Partial<DieLineParams>;
  /** Declared explicitly per family: its flat carries no folds, so fold checks are not applicable. */
  noCrease?: boolean;
}

/**
 * Centralized Catalog of the 17 Production Packaging Box Families.
 * Single source of truth for dropdown selectors, default factory dimensions,
 * material constraints, and clean App state switching.
 */
export const TemplateCatalog: readonly TemplateCatalogEntry[] = [
  {
    id: 'crash-lock',
    label: 'Crash-Lock Bottom Box',
    shortLabel: 'Crash Lock',
    standardCode: 'ECMA A60.20',
    category: 'folding-cartons',
    supportsCorrugated: true,
    filePrefix: 'CrashLock',
    description: 'Auto-bottom folder-gluer carton with 45° diagonal fold & tuck top.',
    defaultParams: {
      boxType: 'crash-lock',
      A: 100,
      B: 70,
      H: 150,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      GLCAuto: true,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 0.75,
      GL: 10,
      PERF: 3,
      GLA: 75,
      GLA1: 45,
      UL: true,
      TEH: 12,
      lidPosition: 'left',
      topLockStyle: 'none',
      showPourSpout: false,
      showThumbNotch: false,
      showGlueMarks: true,
      diagCutCrease: false,
    },
  },
  {
    id: 'tuck-end',
    label: 'Tuck-End Box',
    shortLabel: 'Tuck End',
    standardCode: 'ECMA A20.20',
    category: 'folding-cartons',
    supportsCorrugated: true,
    filePrefix: 'TuckEnd',
    description: 'Reverse or straight tuck-end folding carton with dust flaps.',
    defaultParams: {
      boxType: 'tuck-end',
      tuckStyle: 'reverse',
      A: 100,
      B: 70,
      H: 150,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      GL: 12,
      GLA: 75,
      GLA1: 75,
      UL: true,
      TEH: 12,
      lidPosition: 'left',
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'snap-lock',
    label: 'Snap-Lock Bottom Box',
    shortLabel: 'Snap Lock',
    standardCode: 'ECMA A55.20',
    category: 'folding-cartons',
    supportsCorrugated: true,
    filePrefix: 'SnapLock',
    description: 'Manual snap-lock bottom carton with interlocking base tabs.',
    defaultParams: {
      boxType: 'snap-lock',
      snapLockStyle: 'standard',
      A: 100,
      B: 70,
      H: 150,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      GL: 12,
      GLA: 75,
      GLA1: 75,
      UL: true,
      TEH: 12,
      snapLockExt: 10.5,
      snapTongueWidthAuto: true,
      snapTongueWidth: 48,
      snapHookDropAuto: true,
      snapHookDrop: 24.5,
      lidPosition: 'left',
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'basic',
    label: 'Four-Panel Tube',
    shortLabel: 'Custom Modular',
    standardCode: 'Modular',
    category: 'folding-cartons',
    supportsCorrugated: true,
    filePrefix: 'BasicModular',
    description: 'Configurable 4-panel tube with independent top & bottom closures.',
    defaultParams: {
      boxType: 'basic',
      basicTopClosure: 'open',
      basicBottomClosure: 'open',
      A: 100,
      B: 70,
      H: 150,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      GL: 12,
      GLA: 75,
      GLA1: 75,
      UL: true,
      rscFlapAuto: true,
      FH: 35,
      rscSlotGapAuto: true,
      SW: 1.0,
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'seal-end',
    label: 'Seal-End Carton',
    shortLabel: 'Seal-End Carton',
    standardCode: 'ECMA A10',
    category: 'folding-cartons',
    supportsCorrugated: true,
    filePrefix: 'SealEnd',
    description: 'Full-overlap glued top and bottom end-seal carton.',
    defaultParams: {
      boxType: 'seal-end',
      A: 120,
      B: 55,
      H: 180,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      GL: 12,
      GLA: 75,
      GLA1: 75,
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'simple-carton',
    label: 'Shipping Box',
    shortLabel: 'Shipping Box',
    standardCode: 'FEFCO 0201',
    category: 'corrugated-retail',
    supportsCorrugated: true,
    filePrefix: 'Carton_RSC',
    description: 'Regular slotted corrugated shipping container with all flaps meeting at the centre.',
    defaultParams: {
      boxType: 'simple-carton',
      A: 200,
      B: 140,
      H: 180,
      d: 1.5,
      isCorrugated: true,
      corrugatedThickness: 1.5,
      GLC: 1.5,
      LSC: 1.5,
      TEC: 1.5,
      DFC: 2.5,
      GL: 30,
      GLA: 75,
      GLA1: 75,
      rscFlapAuto: true,
      FH: 70,
      rscSlotGapAuto: true,
      SW: 3.0,
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'sleeve-tray',
    label: 'Sleeve + Drawer Tray',
    shortLabel: 'Sleeve + Tray',
    standardCode: 'ECMA B10',
    category: 'corrugated-retail',
    supportsCorrugated: true,
    filePrefix: 'SleeveTray',
    description: 'Two-component sliding rigid drawer tray with outer glued sleeve.',
    defaultParams: {
      boxType: 'sleeve-tray',
      A: 140,
      B: 90,
      H: 35,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      GL: 12,
      GLA: 75,
      GLA1: 75,
      cornerFlapReliefMM: 4,
      trayCornerChL: 4,
      trayCornerDxCh: 4,
      showThumbNotch: true,
      showGlueMarks: true,
    },
  },
  {
    id: 'grid-insert',
    label: 'Cross-Partition Insert',
    shortLabel: 'Grid Insert',
    standardCode: 'ECMA F80.31',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'GridInsert',
    description:
      'Cell-grid insert of interlocking strips (no glue, no folds). Strips along B and along A, slot depth H/2, slot width = board + 0.2 mm.',
    noCrease: isFoldFreeFamily('grid-insert'),
    defaultParams: {
      boxType: 'grid-insert',
      A: 200,
      B: 150,
      H: 40,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      gridCellsA: 3,
      gridCellsB: 2,
      gridH: 40,
      gridBoardT: 0.5,
      gridPartGap: 10,
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'gusset-tray',
    label: 'Gusset Tray (double wall)',
    shortLabel: 'Gusset Tray',
    standardCode: 'Library EVF41081',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'GussetTray',
    description:
      'The gusset tray from library entry EVF41081, drawn from its own net rather than from a family of ours: a double wall on every side, mitered V corner gussets, and a 7.50 mm chamfer on the 20.00 edge flaps that no other type carries. At A 280 B 200 H 40 it reproduces his drawing segment for segment (60 of 60), blank 479.00 x 399.00. A and B move the base, H moves both wall cells, the cell one board inside them is H - 0.50, and the 20.00 lip keeps its drawn value because it is a closure feature, not a box dimension.',
    defaultParams: {
      boxType: 'gusset-tray',
      A: 280,
      B: 200,
      H: 40,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
    },
  },
  {
    id: 'tray-4-glued',
    label: '4-Corner Tray',
    shortLabel: '4-Corner Tray',
    standardCode: 'ECMA B40',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'Tray4C',
    description: 'Four-corner glued, corner-locked, or roll-over double-wall open tray.',
    defaultParams: {
      boxType: 'tray-4-glued',
      A: 285,
      B: 160,
      H: 30,
      UL: true,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      trayCornerLocks: false,
      trayTwoWalls: false,
      trayFourWalls: false,
      trayTwoPieceStyle: '4c-standard',
      trayMailerWallScope: 'sides',
      trayMailerLidStyle: 'clean',
      trayWallLockCount: 2,
      trayWallLockCountB: 2,
      trayWallTabWidth: 30,
      trayWallTabHeight: 3,
      trayWallTabTaper: 1,
      trayDoubleCreaseAuto: true,
      DC: 0,
      trayLidAllowanceAuto: true,
      trayLidAllowance: 2,
      trayLidFit: 'outside',
      trayLidHeightAuto: true,
      LH: 30,
      DxT: 2,
      DyT: 2,
      DxFB1: 5,
      DxT2: 2,
      DyT2: 2,
      trayDxFB2Auto: true,
      trayDxFB2: 2,
      trayDxTB: 0,
      trayFPHAuto: true,
      DxFT: 2,
      trayLCI: 15,
      showTrayDustLip: false,
      trayDustLipWidth: 15,
      trayOverrideAutoOrient: false,
      cornerFlapAngleAuto: true,
      cornerFlapAngleMode: 'square-0',
      cornerFlapReliefMM: 4,
      trayCornerChL: 4,
      trayCornerDxCh: 4,
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'tray-4-with-lid',
    label: '4-Corner Tray + Lid',
    shortLabel: '4-Corner Base + Lid',
    standardCode: 'ECMA B40-2PC',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'Tray4WithLid',
    description: 'Telescoping two-piece base and oversized lid tray set.',
    defaultParams: {
      boxType: 'tray-4-with-lid',
      A: 285,
      B: 160,
      H: 30,
      UL: true,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      twoPiecePartMode: 'both',
      trayCornerLocks: false,
      trayTwoWalls: false,
      trayFourWalls: false,
      trayTwoPieceStyle: '4c-standard',
      trayMailerWallScope: 'sides',
      trayMailerLidStyle: 'clean',
      trayWallLockCount: 2,
      trayWallLockCountB: 2,
      trayWallTabWidth: 30,
      trayWallTabHeight: 3,
      trayWallTabTaper: 1,
      trayDoubleCreaseAuto: true,
      DC: 0,
      trayLidAllowanceAuto: true,
      trayLidAllowance: 2,
      trayLidFit: 'outside',
      trayLidHeightAuto: true,
      LH: 30,
      DxT: 2,
      DyT: 2,
      DxFB1: 5,
      DxT2: 2,
      DyT2: 2,
      trayDxFB2Auto: true,
      trayDxFB2: 2,
      trayDxTB: 0,
      trayFPHAuto: true,
      DxFT: 2,
      trayLCI: 15,
      showTrayDustLip: false,
      trayDustLipWidth: 15,
      trayOverrideAutoOrient: false,
      cornerFlapAngleAuto: true,
      cornerFlapAngleMode: 'square-0',
      cornerFlapReliefMM: 4,
      trayCornerChL: 4,
      trayCornerDxCh: 4,
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'tray-6-glued',
    label: '6-Corner Tray',
    shortLabel: '6-Corner Tray',
    standardCode: 'ECMA B60',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'Tray6C',
    description: 'Six-corner hinged-lid folding tray with 45° diagonal corners.',
    defaultParams: {
      boxType: 'tray-6-glued',
      A: 180,
      B: 120,
      H: 30,
      UL: false,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      trayCornerLocks: false,
      trayTwoWalls: false,
      trayFourWalls: false,
      trayTwoPieceStyle: '4c-standard',
      trayMailerWallScope: 'sides',
      trayMailerLidStyle: 'clean',
      trayWallLockCount: 2,
      trayWallLockCountB: 2,
      trayWallTabWidth: 30,
      trayWallTabHeight: 3,
      trayWallTabTaper: 1,
      trayDoubleCreaseAuto: true,
      DC: 0,
      trayLidAllowanceAuto: true,
      trayLidAllowance: 2,
      trayLidFit: 'outside',
      trayLidHeightAuto: true,
      LH: 30,
      DxT: 2,
      DyT: 2,
      DxFB1: 10,
      DxT2: 2,
      DyT2: 2,
      trayDxFB2Auto: true,
      trayDxFB2: 2,
      trayFPHAuto: true,
      DxFT: 2,
      trayLCI: 15,
      showTrayDustLip: false,
      trayDustLipWidth: 15,
      trayOverrideAutoOrient: false,
      cornerFlapAngleAuto: true,
      cornerFlapAngleMode: 'square-0',
      cornerFlapReliefMM: 3,
      trayCornerChL: 4,
      trayCornerDxCh: 4,
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'tray-6-double-lid',
    disabled: true,
    disabledReason: 'Mido, 2026-12-24: off the shelf. Its ear dies to a point at 1.94 degrees in four places '
      + '((-30.00,0.00), (-30.00,150.00), (230.00,0.00), (230.00,150.00)), measured at a shared vertex, so it cannot be '
      + 'run as drawn. Disabled, not deleted: the handler and every route stay, and returning it is one line.',
    label: 'Roll-Over Mailer Box',
    shortLabel: 'Mailer / Pizza',
    standardCode: 'FEFCO 0427',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'MailerDoubleWall',
    description: 'Roll-over self-locking e-commerce mailer and pizza box.',
    defaultParams: {
      boxType: 'tray-6-double-lid',
      A: 300,
      B: 200,
      H: 30,
      UL: true,
      isCorrugated: false,
      d: 0.5,
      LSC: 0.5,
      GLC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      trayCornerLocks: false,
      trayTwoWalls: true,
      trayFourWalls: false,
      trayTwoPieceStyle: '4c-standard',
      trayFrontDoubleWall: false,
      trayMailerWallScope: 'sides',
      trayMailerLidStyle: 'clean',
      trayWallLockCount: 2,
      trayWallLockCountB: 2,
      trayWallTabWidth: 30,
      trayWallTabHeight: 3,
      trayWallTabTaper: 1,
      trayDoubleCreaseAuto: true,
      DC: 0,
      trayMailerFlapAuto: true,
      trayMailerFlapLen: 30,
      trayMailerSideFlapAuto: true,
      trayMailerSideFlapW: 24.5,
      trayMailerClosingFlapAuto: true,
      trayMailerClosingFlapH: 24.5,
      trayBaseOverhangAuto: true,
      trayBaseOverhang: 0,
      lidWingBottomTaper: 0,
      lidWingTopTaper: 0,
      lidWingCornerR: 14,
      lidTopFlapTaper: 0,
      lidTopFlapCornerR: 14,
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'tray-hinged-slit',
    label: 'Hinged Slit-Lock Tray',
    shortLabel: 'Hinged Slit-Lock',
    standardCode: 'FEFCO 0421',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'HingedSlitTray',
    description: 'Glue-free 1-piece hinged box with rear and front slit locks.',
    defaultParams: {
      boxType: 'tray-hinged-slit',
      A: 180,
      B: 130,
      H: 30,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      showHingedSlitDustFlaps: true,
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'tray-dw-cover',
    label: 'Double-Wall Cover',
    shortLabel: 'Double-Wall Cover',
    standardCode: '',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'DoubleWallCover',
    description: 'Cover with double walls and double corner flaps (hinged on the A-walls).',
    defaultParams: {
      boxType: 'tray-dw-cover',
      A: 310,
      B: 255,
      H: 40,
      d: 1.5,
      isCorrugated: true,
      corrugatedThickness: 1.5,
      GLC: 1.5,
      LSC: 1.5,
      TEC: 1.5,
      DFC: 2.5,
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'tray-2pc-rollover',
    label: 'Roll-Over Tray + Lid',
    shortLabel: 'Roll-Over + Lid',
    standardCode: 'FEFCO 0320',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'TwoPieceRollOver',
    description: 'Heavy-duty corrugated roll-over double-wall base and lid set.',
    defaultParams: {
      boxType: 'tray-2pc-rollover',
      A: 300,
      B: 200,
      H: 100,
      twoPiecePartMode: 'both',
      trayLidHeightAuto: false,
      LH: 50,
      d: 1.5,
      isCorrugated: true,
      corrugatedThickness: 1.5,
      GLC: 1.5,
      LSC: 1.5,
      TEC: 1.5,
      DFC: 2.5,
      trayWallLockCount: 2,
      trayWallLockCountB: 2,
      trayWallTabWidth: 30,
      trayWallTabHeight: 3,
      trayDoubleCreaseAuto: true,
      DC: 3,
      trayLidAllowanceAuto: true,
      trayLidAllowance: 6,
      trayLidFit: 'inside',
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'tray-1-rollover',
    label: 'Roll-Over Tray',
    shortLabel: 'Roll-Over Tray',
    standardCode: 'FEFCO 0457',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'TrayRollOver',
    description: 'One-piece roll-over double-wall tray: wall, fold-over rim, return ply and outer flange with rounded corners and 45-degree corner reliefs.',
    defaultParams: {
      boxType: 'tray-1-rollover',
      A: 400,
      B: 270,
      H: 29.5,
      d: 1.5,
      isCorrugated: true,
      corrugatedThickness: 1.5,
      GLC: 1.5,
      LSC: 1.5,
      TEC: 1.5,
      DFC: 2.5,
      trayRollRimWidth: 15,
      trayRollFlangeWidth: 14,
      trayRollEarLength: 0, // 0 = auto = H (verified: chord = H in both reference vectors)
      trayRollEarDepth: 10,
      trayRollCornerR: 15,
      trayRollLidPair: false,
      trayRollLidClearance: 5,
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'tri-tray-lid',
    label: 'Triangular Tray + Lid',
    shortLabel: 'Triangular Tray+Lid',
    standardCode: 'EVF22031',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'TriTrayLid',
    description: 'One-piece triangular tray with hinged lid: triangular base (side A, base angles TrA1/TrA2), walls on the slants, back-wall hinge band with locking ears, lid flaps with hook tabs, dovetail apex cap.',
    defaultParams: {
      boxType: 'tri-tray-lid',
      A: 150,
      B: 150,
      H: 20,
      d: 1.5,
      isCorrugated: true,
      corrugatedThickness: 1.5,
      GLC: 1.5,
      LSC: 1.5,
      TEC: 1.5,
      DFC: 2.5,
      triA1: 60,
      triA2: 60,
      triLidWall: 20,
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'top-f2001-curved',
    label: 'Curved Top Panel',
    shortLabel: 'Curved Top',
    standardCode: 'ECMA F20.01.00.00.a',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'TopF2001',
    description: 'Shallow double-wall top: base panel, four walls with fold-over flanges and lips, corner ears on the side walls. The 3D closing is the reference.',
    defaultParams: {
      boxType: 'top-f2001-curved',
      A: 230,
      B: 340,
      H: 40,
      d: 1.5,
      isCorrugated: false,
      GLC: 1.5,
      LSC: 1.5,
      TEC: 1.5,
      DFC: 2.5,
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'bag-evf93020',
    label: 'Gusset Paper Bag',
    shortLabel: 'Gusset Bag',
    standardCode: 'EVF93020',
    category: 'foodservice-bags',
    supportsCorrugated: false,
    filePrefix: 'BagEVF93020',
    description: 'Gusset paper bag flat blank: glue flap, front panel A, gusset B (two halves), top hem PW, bottom fold flap PW1 with 45 deg gusset diagonals. Flat only; handle holes left out.',
    defaultParams: {
      boxType: 'bag-evf93020',
      A: 250,
      B: 100,
      H: 300,
      d: 0.5,
      isCorrugated: false,
      PW: 40,
      bagPW1Auto: false,
      PW1: 60,
      bagGLAuto: false,
      bagGL: 20,
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'top-b140200',
    label: 'Self-Locking Tray, Buffer Walls',
    shortLabel: 'Self-Locking Tray',
    standardCode: 'B14.02.00.00',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'TopB140200',
    description: 'One type in two lip heights; the only difference is the lip height (10 vs 14), set by the Lip Height parameter. Base, four walls; each wall carries a fold-over panel, an expansion flap and a lip; the side walls carry corner ears. Unglued.',
    defaultParams: {
      boxType: 'top-b140200',
      A: 200,
      B: 300,
      H: 30,
      d: 1.5,
      isCorrugated: false,
      GLC: 1.5,
      LSC: 1.5,
      TEC: 1.5,
      DFC: 2.5,
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'top-b300200',
    label: 'Fold-Over Panel Tray',
    shortLabel: 'Fold-Over Tray',
    standardCode: 'B30.02.00.00',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'TopB300200',
    description: 'Base, four walls; each wall carries a full-height fold-over panel and a lip; the side walls carry corner ears.',
    defaultParams: {
      boxType: 'top-b300200',
      A: 200,
      B: 300,
      H: 30,
      d: 1.5,
      isCorrugated: false,
      GLC: 1.5,
      LSC: 1.5,
      TEC: 1.5,
      DFC: 2.5,
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'octagon-tray',
    disabled: true,
    disabledReason: 'Mido, 2026-12-24: off the shelf. Disabled, not deleted - the handler and every route stay, and '
      + 'returning it is deleting these two lines. Its four knife pairs under 3 mm are not the reason; he simply does not '
      + 'want the type in the library.',
    label: 'Octagonal Tray',
    shortLabel: 'Octagon',
    standardCode: '',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'OctagonTray',
    description:
      'His 0459 octagonal tray: two mirrored parts, each a base A x B with creases on three sides and a cut on the fourth, two walls of depth H ending 2.83 short with an 11.69 relief, a 45 degree corner cut of length H closed by an 8.02 short cut, and a lock tab at each corner - cut on three sides, hinged on the fourth. All 26 of his piece-1 segments are reproduced at his own numbers. The 25 mm gap between the two mirrored parts is our number, not his: his file carries one part at one size.',
    defaultParams: {
      creaseEndRelief: 0,
      boxType: 'octagon-tray',
      A: 191.81,
      B: 494.33,
      H: 188.97,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'raised-back-tray',
    label: 'Double Wall Tray with Foot-Lock',
    shortLabel: 'Double Wall Foot-Lock',
    standardCode: '',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'RaisedBackTray',
    description:
      'His EngView model: a base with a wall left and right, a lip along each wall, and a flap at each end, one standing at 1.5 x H. Built from his eighteen-row table. Three things are drawn neutrally and listed as open: which end carries the raised back, the mitred wall corners, and the band in each end zone.',
    defaultParams: {
      creaseEndRelief: 0,
      boxType: 'raised-back-tray',
      A: 300,
      B: 200,
      H: 40,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      showThumbNotch: false,
      showGlueMarks: false,
      raisedBackGussetLength: 60,
      raisedBackLipWidth: 15,
      raisedBackDxT2: 3,
      raisedBackDyT2: 3,
      raisedBackChamferWidth: 3,
    },
  },
  {
    id: 'top-b140200d',
    label: 'Self-Locking Tray, Corner Wings',
    shortLabel: 'Self-Locking (Wings)',
    standardCode: 'B14.02.00.00.d',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'TopB140200d',
    description: 'Base, four walls; each wall carries a fold-over panel, an expansion flap and a lip; the end walls carry corner wings. Unglued.',
    defaultParams: {
      boxType: 'top-b140200d',
      A: 200,
      B: 280,
      H: 30,
      d: 1.5,
      isCorrugated: false,
      GLC: 1.5,
      LSC: 1.5,
      TEC: 1.5,
      DFC: 2.5,
      showThumbNotch: false,
      showGlueMarks: false,
    },
  },
  {
    id: 'burger-clamshell-lock',
    label: 'Burger Clamshell Box',
    shortLabel: 'Burger Clamshell',
    standardCode: 'Fast-Food Clamshell',
    category: 'foodservice-bags',
    supportsCorrugated: true,
    filePrefix: 'BurgerClamshell',
    description: 'Tapered frustum clamshell supporting Hook, Side-Slot, and 4C Glued.',
    defaultParams: {
      boxType: 'burger-clamshell-lock',
      burgerStyle: 'front-hook-lock',
      A: 120,
      B: 120,
      H: 80,
      burgerLidHeight: 42,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      GLA: 75,
      GLA1: 45,
      showVentHoles: true,
      showGlueMarks: false,
      showThumbNotch: false,
    },
  },
  {
    id: 'burger-arched-front',
    label: 'Burger Box, Arched Front',
    shortLabel: 'Arched Front',
    standardCode: 'His reference 21042800',
    category: 'foodservice-bags',
    supportsCorrugated: true,
    filePrefix: 'BurgerArchedFront',
    description:
      'His reference 21042800 as a parametric template: two faces joined by a two-wall spine, a side flap on each side and a tuck at each end, with the R 55.50 arched front that no other type carries. Built by anchoring his own crease cells, so at his values every path lands on his path (0.0001 mm over 91 segments). A and B move the faces. The spine, the side flaps and the tucks keep the millimetre values he drew, because they are one matched set that has to keep closing; H is not a field on this template.',
    defaultParams: {
      boxType: 'burger-arched-front',
      A: 123,
      B: 123,
      H: 91.5,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      showVentHoles: false,
      showGlueMarks: false,
      showThumbNotch: false,
    },
  },
  {
    id: 'burger-hook-window',
    label: 'Burger Box, Hook & Window',
    shortLabel: 'Hook & Window',
    standardCode: 'His reference 21062004',
    category: 'foodservice-bags',
    supportsCorrugated: true,
    filePrefix: 'BurgerHookWindow',
    description:
      'His reference 21062004 as a parametric template: two faces joined by a lock spine, 192 long, with a hook and a slot at each end of the closing panel and a hinged window in the left lock. Built by anchoring his own crease cells, so at his values every path lands on his path (0.0001 mm over 134 segments). A and B move the faces; the spine, the locks, the hook and the window keep the millimetre values he drew, because they are one matched set that has to keep closing. H is not a field on this template.',
    defaultParams: {
      boxType: 'burger-hook-window',
      A: 110,
      B: 192,
      H: 80,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      showVentHoles: false,
      showGlueMarks: false,
      showThumbNotch: false,
    },
  },
  {
    id: 'paper-cup',
    label: 'Paper Cup / Bucket',
    shortLabel: 'Paper Cup',
    standardCode: 'Conical Wrap',
    category: 'foodservice-bags',
    supportsCorrugated: false,
    filePrefix: 'PaperCup',
    description: 'Conical paper cup / bucket wrap blank with overlap glue seam (Paper Only).',
    defaultParams: {
      boxType: 'paper-cup',
      A: 200,
      B: 150,
      H: 225,
      isCorrugated: false,
      d: 0.5,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      GL: 10,
      DC: 0,
      showThumbNotch: false,
      showGlueMarks: true,
      cupDiscFactor: 0.909,
      cupRimArcPct: 11.0,
      cupBottomArcPct: 2.6,
    },
  },
  {
    id: 'fries-packet',
    label: 'Fries Scoop',
    shortLabel: 'Fries Scoop',
    standardCode: 'Food Scoop',
    category: 'foodservice-bags',
    supportsCorrugated: false,
    filePrefix: 'FriesPacket',
    description: 'Curved-camber French fries scoop carton with side gussets (Paper Only).',
    defaultParams: {
      boxType: 'fries-packet',
      A: 100,
      B: 50,
      H: 100,
      isCorrugated: false,
      d: 0.5,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      friesGussetD: 40,
      friesCamberE: 28.5,
      GL: 10,
      DC: 0,
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'paper-bag',
    label: 'Paper Bag',
    shortLabel: 'Paper Bag',
    standardCode: 'Retail Bag',
    category: 'foodservice-bags',
    supportsCorrugated: false,
    filePrefix: 'PaperBag',
    description: 'Gusseted luxury shopping bag with turnover hem & rope holes (Paper Only).',
    defaultParams: {
      boxType: 'paper-bag',
      A: 300,
      B: 180,
      H: 400,
      isCorrugated: false,
      d: 0.5,
      GLC: 0.5,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 1.0,
      DC: 0,
      PW: 40,
      bagPW1Auto: true,
      PW1: 100,
      bagGLAuto: true,
      bagGL: 30,
      bagCR: 2.5,
      bagOS: 1,
      bagDistAuto: true,
      bagDist: 100,
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  // --- 16 Active Families Ported from Build A (ecbd793c) ---
  {
    id: 'sleeve-band',
    label: 'Sleeve (No Flaps, Glued Tube)',
    shortLabel: 'Sleeve',
    standardCode: 'ECMA A01.01.00.00',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'Sleeve',
    description: 'ECMA A01.01.00.00 No Flaps glued four-panel sleeve band open at both ends.',
    defaultParams: {
      boxType: 'sleeve-band',
      A: 175,
      B: 45,
      H: 165,
      d: 0.5,
      isCorrugated: false,
      GL: 20,
      GLC: 0.5,
      GLCAuto: true,
      LSC: 0.5,
      TEC: 0.5,
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'lock-tray-5',
    label: '5.00-Step Locking Tray',
    shortLabel: '5.00-Step Lock',
    standardCode: '',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'LockTray5',
    description: 'Two-piece 5.00-step locking tray verified at 355x275, 355x225, and 264x264.',
    defaultParams: {
      boxType: 'lock-tray-5',
      A: 355,
      B: 275,
      H: 40,
      d: 1.5,
      isCorrugated: true,
      corrugatedThickness: 1.5,
      GLC: 0,
      GLCAuto: true,
      LSC: 1.5,
      TEC: 1.5,
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'walls-lock-tray',
    label: 'Walls-Lock Tray',
    shortLabel: 'Walls Lock',
    standardCode: '',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'WallsLockTray',
    description: '4C-2 Walls-Lock unglued tray with tongue-and-slot opposing walls.',
    defaultParams: {
      boxType: 'walls-lock-tray',
      A: 131,
      B: 215,
      H: 40,
      d: 1.5,
      isCorrugated: true,
      corrugatedThickness: 1.5,
      GLC: 0,
      GLCAuto: true,
      LSC: 1.5,
      TEC: 1.5,
      showThumbNotch: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'ngon-body',
    label: 'Any-Sided Body',
    shortLabel: 'Any-Sided',
    standardCode: '',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'NgonBody',
    description: 'Multi-sided polygonal body (3-10 sides) with open sleeve or tuck-end closure.',
    defaultParams: {
      creaseEndRelief: 0,
      boxType: 'ngon-body',
      A: 120,
      B: 70,
      H: 80,
      ngonDxPT: 20.28,
      d: 0.5,
      isCorrugated: false,
      GLC: 0.5,
      GLCAuto: true,
      LSC: 0.5,
      TEC: 0.5,
      DFC: 0.75,
      showThumbNotch: false,
      showGlueMarks: true,
      GL: 10,
      GLA: 75,
      GLA1: 45,
      sides: 6,
      ngonSides: 6,
      ngonEndFlap: 0,
      ngonOtherEndFlap: 0,
      ngonClosure: 'open',
    },
  },
  {
    id: 'drawer-box',
    label: 'Drawer Box with Heel',
    shortLabel: 'Drawer',
    standardCode: 'DRAWER-HEEL',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'DrawerBox',
    description: 'Two-piece drawer with rounded heel and curved sides plus cover on one sheet.',
    defaultParams: {
      boxType: 'drawer-box',
      A: 250,
      B: 125,
      H: 80,
      d: 0.5,
      isCorrugated: false,
      showGlueMarks: true,
    },
  },
  {
    id: '02212312',
    label: 'His 02212312',
    shortLabel: '02212312',
    standardCode: '02212312',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'Box02212312',
    description: 'Two-piece tray 02-02212312 with declared 250x180 opening and green crease / perf score lines.',
    defaultParams: {
      boxType: '02212312',
      A: 290,
      B: 220,
      H: 45,
      d: 1.75,
      isCorrugated: false,
      showGlueMarks: true,
      scoreLineType: 'crease',
    },
  },
  {
    id: '25050835',
    label: 'Two-Piece Tray 25050835',
    shortLabel: '25050835',
    standardCode: '25050835',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'Tray25050835',
    description: 'Two-piece shared-knife tray (base + cover, 693x447.99 blank) with seatD=0.5 and crease/perf score lines.',
    defaultParams: {
      boxType: '25050835',
      A: 170,
      B: 270,
      H: 40,
      d: 0.5,
      seatD: 0.5,
      isCorrugated: false,
      showGlueMarks: true,
      scoreLineType: 'crease',
    },
  },
  {
    id: '25071205',
    label: 'His 25071205',
    shortLabel: '25071205',
    standardCode: '25071205',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'Box25071205',
    description: 'Parametric box 25071205 (295x226x226 default).',
    defaultParams: {
      boxType: '25071205',
      A: 295,
      B: 226,
      H: 226,
      W: 25,
      s1: 13,
      s2: 14,
      d: 0.5,
      isCorrugated: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'meal-box-2',
    label: 'His Meal Box 2',
    shortLabel: 'Meal 2',
    standardCode: 'MEAL-2',
    category: 'foodservice-bags',
    supportsCorrugated: true,
    filePrefix: 'MealBox2',
    description: 'Parametric meal box 15-meal-box-2.',
    defaultParams: {
      boxType: 'meal-box-2',
      A: 200,
      B: 101,
      H: 30,
      d: 0.5,
      isCorrugated: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'tart-tray',
    label: 'His Tart Tray',
    shortLabel: 'Tart',
    standardCode: 'TART-TRAY',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'TartTray',
    description: 'Parametric tart tray measured from 17-tart-20-20 and 18-tart-33-33.',
    defaultParams: {
      boxType: 'tart-tray',
      A: 220,
      B: 218,
      H: 100.5,
      d: 0.5,
      isCorrugated: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'burger-double-face',
    label: 'Burger Box',
    shortLabel: 'Burger',
    standardCode: 'BURGER-DF',
    category: 'foodservice-bags',
    supportsCorrugated: true,
    filePrefix: 'BurgerDoubleFace',
    description: 'Double-face burger box with spine crossing guard.',
    defaultParams: {
      boxType: 'burger-double-face',
      A: 100,
      B: 108.1,
      H: 60,
      d: 0.5,
      isCorrugated: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'carrying-box',
    label: 'Carrying Box',
    shortLabel: 'Carrying Box',
    standardCode: 'CARRY-BOX',
    category: 'foodservice-bags',
    supportsCorrugated: true,
    filePrefix: 'CarryingBox',
    description: 'Carrying box with handle slot top flaps and locked base.',
    defaultParams: {
      boxType: 'carrying-box',
      A: 200,
      B: 70,
      H: 200,
      d: 0.5,
      isCorrugated: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'ice-cream-box',
    label: 'Ice Cream Box',
    shortLabel: 'Ice Cream',
    standardCode: 'ICE-CREAM',
    category: 'foodservice-bags',
    supportsCorrugated: false,
    filePrefix: 'IceCreamBox',
    description: 'Ice cream box with two faces, two gussets, glued seam, and top/bottom flaps.',
    defaultParams: {
      boxType: 'ice-cream-box',
      A: 60,
      B: 40,
      H: 120,
      d: 0.5,
      isCorrugated: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'aquafit',
    label: 'Aquafit',
    shortLabel: 'Aquafit',
    standardCode: 'AQUAFIT',
    category: 'foodservice-bags',
    supportsCorrugated: false,
    filePrefix: 'Aquafit',
    description: 'Aquafit carton with two faces, two gussets, glued seam, and tapered flaps.',
    defaultParams: {
      boxType: 'aquafit',
      A: 80,
      B: 40,
      H: 105,
      d: 0.5,
      isCorrugated: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'seal-glued',
    label: 'Seal Glued',
    shortLabel: 'Seal Glued',
    standardCode: 'SEAL-GLUED',
    category: 'foodservice-bags',
    supportsCorrugated: false,
    filePrefix: 'Seal Glued',
    description: 'Seal Glued carton with 10 mm glued seam and 30 mm top/bottom flaps.',
    defaultParams: {
      boxType: 'seal-glued',
      A: 80,
      B: 30,
      H: 150,
      d: 0.5,
      isCorrugated: false,
      showGlueMarks: true,
    },
  },
  {
    id: 'detergent',
    label: 'Detergent',
    shortLabel: 'Detergent',
    standardCode: 'DETERGENT',
    category: 'foodservice-bags',
    supportsCorrugated: false,
    filePrefix: 'Detergent',
    description: 'Detergent carton with 10 mm glued seam, tear-strip bands, and PERF pitch.',
    defaultParams: {
      boxType: 'detergent',
      A: 110,
      B: 38,
      H: 152,
      d: 0.5,
      isCorrugated: false,
      showGlueMarks: true,
      PERF: 3,
    },
  },
  // --- 5 Active Extended Library Families (EVF12080, ECMA A60/0217, FEFCO 0427, FEFCO 0451, EVF50101) ---
  {
    id: 'dispenser-tapered-top',
    label: 'Dispenser with Tapered Top (EVF12080)',
    shortLabel: 'Tapered Dispenser',
    standardCode: 'EVF12080',
    category: 'folding-cartons',
    supportsCorrugated: true,
    filePrefix: 'EVF12080_Dispenser',
    description: 'Gravity-feed retail dispenser carton with sloped tuck-top lid, thumb notch, and tilt-out lower hopper bin with curved side cheeks.',
    defaultParams: {
      boxType: 'dispenser-tapered-top',
      A: 150,
      B: 130,
      H: 280,
      d: 0.5,
      isCorrugated: false,
      GL: 12,
      GLA: 75,
      TEH: 20,
      TER: 10,
      showGlueMarks: true,
    },
  },
  {
    id: 'gable-carry-0217',
    label: 'Auto-Bottom Gable Carry Box (ECMA A60 / FEFCO 0217)',
    shortLabel: 'Gable Carry 0217',
    standardCode: 'ECMA A60 / 0217',
    category: 'folding-cartons',
    supportsCorrugated: true,
    filePrefix: 'ECMA_A60_GableCarry',
    description: 'Triangular gable roof carry carton with interlocking twin pop-up handle tabs, side peak lock slots, and fast-erect 45° crash-lock auto-bottom.',
    defaultParams: {
      boxType: 'gable-carry-0217',
      A: 180,
      B: 110,
      H: 95,
      d: 0.5,
      isCorrugated: false,
      GL: 16,
      showGlueMarks: true,
    },
  },
  {
    id: 'mailer-0427',
    label: 'Ear-Lock E-Commerce Mailer (FEFCO 0427)',
    shortLabel: 'Mailer 0427',
    standardCode: 'FEFCO 0427',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'FEFCO_0427_Mailer',
    description: 'Self-locking corrugated e-commerce shipping mailer with double-rollover side walls, hinged dust-wing lid, and twin front ear-lock tabs.',
    defaultParams: {
      boxType: 'mailer-0427',
      A: 220,
      B: 160,
      H: 65,
      d: 1.5,
      isCorrugated: true,
      showThumbNotch: true,
    },
  },
  {
    id: 'counter-display-box',
    label: 'Countertop PDQ Display with Header (FEFCO 0451)',
    shortLabel: 'PDQ Display 0451',
    standardCode: 'FEFCO 0451',
    category: 'trays-mailers',
    supportsCorrugated: true,
    filePrefix: 'FEFCO_0451_Display',
    description: 'Retail point-of-sale countertop display tray with stepped side walls, double-rollover front/side locks, and upright rounded POS header card.',
    defaultParams: {
      boxType: 'counter-display-box',
      A: 240,
      B: 180,
      H: 120,
      d: 1.5,
      isCorrugated: true,
    },
  },
  {
    id: 'pillow-box',
    label: 'Curved Pillow Gift Box (ECMA F / EVF50101)',
    shortLabel: 'Pillow Box',
    standardCode: 'ECMA F / EVF50101',
    category: 'folding-cartons',
    supportsCorrugated: false,
    filePrefix: 'ECMA_F_PillowBox',
    description: 'Single-piece curved crescent gift pillow pack with matched concave/convex circular arcs, tapered side glue seam, and thumb pull notches.',
    defaultParams: {
      boxType: 'pillow-box',
      A: 140,
      B: 90,
      H: 32,
      d: 0.5,
      isCorrugated: false,
      GL: 14,
      showGlueMarks: true,
      showThumbNotch: true,
    },
  },
] as const;

export const TEMPLATE_CATALOG = TemplateCatalog;

/** What the library LISTS. Everything else still resolves by id, so a disabled package keeps working for old projects. */
export const TEMPLATE_CATALOG_VISIBLE = (TemplateCatalog as TemplateCatalogEntry[]).filter((e) => !e.disabled);

export const TEMPLATE_CATALOG_MAP: Readonly<Record<string, TemplateCatalogEntry>> =
  TemplateCatalog.reduce<Record<string, TemplateCatalogEntry>>((acc, entry) => {
    acc[entry.id] = entry;
    return acc;
  }, {});

/**
 * Normalize legacy boxType aliases to their canonical 17-family catalog ID.
 */
export function normalizeTemplateId(boxType: BoxType): BoxType {
  if (boxType === 'tray-6-locked') return 'tray-6-glued';
  if (boxType === 'burger-clamshell-glued') return 'burger-clamshell-lock';
  // display-box used to resolve to crash-lock here. That alias was the reason a project file carrying a
  // display box came back drawn as a crash-lock box under crash-lock defaults. It is gone: an unmapped
  // type stays itself, and the caller says it does not know rather than being handed a different box.
  // display-box itself is deliberately not in the catalog (Mido, Dec 9: the box is not right, take it out
  // of the list). The geometry stays registered; it is simply not offered.
  return boxType;
}

/**
 * Look up a TemplateCatalogEntry by boxType (resolving legacy aliases cleanly).
 */
export function getTemplateCatalogEntry(boxType: BoxType): TemplateCatalogEntry | undefined {
  return TEMPLATE_CATALOG_MAP[normalizeTemplateId(boxType)];
}

export type DimensionFamilyKey = 'regular-box' | 'burger' | `indep:${string}` | `cat:${string}`;

export interface SharedDimensions {
  A: number;
  B: number;
  H: number;
}

const rememberedDimsByFamily: Record<string, SharedDimensions> = {};

/**
 * Group templates into persistent dimension families so users comparing regular boxes
 * (e.g. 100 × 70 × 150 mm across Crash-Lock, Snap-Lock, Tuck-End, Trays, etc.) keep
 * the exact same L × W × H across switches, while Burger Clamshells share their own
 * dims and irregular shapes (Fries Packet, Paper Bag, Paper Cup, etc.) stay isolated.
 */
export function getDimensionFamily(boxType: BoxType): DimensionFamilyKey {
  if (
    boxType === 'burger-clamshell-lock' ||
    boxType === 'burger-clamshell-glued'
  ) {
    return 'burger';
  }
  if (
    boxType === 'paper-bag' ||
    boxType === 'fries-packet' ||
    boxType === 'paper-cup' ||
    boxType === 'tri-tray-lid' ||
    boxType === 'top-f2001-curved' ||
    boxType === 'top-b140200' ||
    boxType === 'top-b140200d' ||
    boxType === 'top-b300200' ||
    boxType === 'bag-evf93020' ||
    boxType === 'custom-imported' ||
    // The three reference types are three separate designs, each built at the millimetre values he drew. Sharing a
    // remembered A and B with the clamshell or with each other opened a burger at another box's dimensions, which is
    // a blank that is not his drawing.
    boxType === 'burger-arched-front' ||
    boxType === 'burger-hook-window'
  ) {
    return `indep:${boxType}`;
  }
  // A CARTON'S SIZE IS NOT A TRAY'S SIZE (main, 2026-12-24). Everything outside the list above shared one key, so a
  // crash-lock at 100x70x150 was handed to the next tray as if it were that tray's size. The raised-back tray then opened at
  // a size its own table refuses (FH at least 151.5 and at most 35) and the field was red before anyone touched anything.
  // The key is the catalogue's own category: trays keep sharing with trays, cartons with cartons - that sharing was
  // deliberate - and no longer across them.
  const cat = TEMPLATE_CATALOG_MAP[boxType]?.category;
  return cat ? `cat:${cat}` : 'regular-box';
}

export function rememberTemplateDimensions(
  boxType: BoxType,
  A: number,
  B: number,
  H: number
): void {
  if (!Number.isFinite(A) || !Number.isFinite(B) || !Number.isFinite(H)) return;
  if (A <= 0 || B <= 0 || H <= 0) return;
  rememberedDimsByFamily[getDimensionFamily(boxType)] = { A, B, H };
}

export function getRememberedDimensions(boxType: BoxType): SharedDimensions | null {
  return rememberedDimsByFamily[getDimensionFamily(boxType)] ?? null;
}

export function clearRememberedDimensions(): void {
  for (const key of Object.keys(rememberedDimsByFamily)) {
    delete rememberedDimsByFamily[key];
  }
}

/**
 * Construct a clean, fully hydrated DieLineParams object when switching templates
 * in App state. Uses the centralized TemplateCatalog defaults while preserving
 * persistent family dimensions (A, B, H) and user-level view/export preferences.
 */
export function createTemplateParams(
  nextType: BoxType,
  prev?: DieLineParams,
  options?: { resetDimensions?: boolean }
): DieLineParams {
  if (nextType === 'custom-imported' && prev?.customImported) {
    return {
      ...prev,
      boxType: 'custom-imported',
    };
  }

  // Persist current family dimensions before switching away
  if (prev && !options?.resetDimensions) {
    rememberTemplateDimensions(prev.boxType, prev.A, prev.B, prev.H);
  }

  const canonicalId = normalizeTemplateId(nextType);
  const entry = TEMPLATE_CATALOG_MAP[canonicalId];
  const base: DieLineParams = {
    ...DEFAULT_PARAMS,
    showDimensions: prev?.showDimensions ?? DEFAULT_PARAMS.showDimensions,
    illustratorShowDialog: prev?.illustratorShowDialog ?? DEFAULT_PARAMS.illustratorShowDialog,
  };

  if (!entry) {
    return { ...base, boxType: nextType };
  }

  const next: DieLineParams = {
    ...base,
    ...entry.defaultParams,
    boxType: entry.id,
  };

  // Preserve burger-clamshell-glued intent if selected from a legacy preset
  if (nextType === 'burger-clamshell-glued') {
    next.burgerStyle = 'glued-4c';
    // A PRESET RESTORE, NOT A DEFAULT. This 36 puts back the shape of the old glued preset when it is chosen by name; it is
    // deliberately not capped by defaultBurgerLidWallMM, because capping it would silently change a drawing a user picked.
    // The default for an unset lid wall lives in sharedContext.defaultBurgerLidWallMM and nowhere else.
    next.burgerLidHeight = 36;
    next.showVentHoles = false;
    next.showGlueMarks = true;
  }

  // Apply persistent family dimensions unless explicit Reset Defaults was requested
  if (options?.resetDimensions) {
    rememberTemplateDimensions(entry.id, next.A, next.B, next.H);
  } else {
    const remembered = getRememberedDimensions(entry.id);
    if (remembered) {
      next.A = remembered.A;
      next.B = remembered.B;
      // Tray / 4-corner / 6-corner / drawer previews always open at the catalog height (about 3 cm) so the
      // box is visible (Mido 2026-12-02); A/B stay remembered, H can still be changed freely afterwards.
      // 1.1.57 (item 4): sleeve-tray drawer joins this rule - a tall tube's carried H (e.g. 150) produced
      // a nonsensical deep drawer on switch.
      const keepCatalogH = (/^tray-/.test(entry.id) || entry.id === 'sleeve-tray') && typeof entry.defaultParams?.H === 'number';
      next.H = keepCatalogH ? (entry.defaultParams as any).H : remembered.H;
      // A REMEMBERED SIZE THE FAMILY'S OWN TABLE REFUSES IS NOT A SIZE IT CAN MAKE (main, 2026-12-24). The table sets
      // TableBound.contradiction when its two ends cannot both hold, which is exactly "no value of this field exists at this
      // size". The memory then falls back to the family's own defaults instead of opening the family red. The condition is the
      // table's own flag - no size limit is written here - so a family added later opens legal without anyone noticing it.
      const contradicted = [...tableBoundsFor(entry.id, next).values()].some((b) => !!b.contradiction);
      if (contradicted && entry.defaultParams) {
        const def: any = entry.defaultParams;
        if (typeof def.A === 'number') next.A = def.A;
        if (typeof def.B === 'number') next.B = def.B;
        if (typeof def.H === 'number') next.H = def.H;
      }
      if (
        entry.id === 'burger-clamshell-lock' &&
        next.burgerLidHeight !== undefined &&
        next.burgerLidHeight >= next.H - 8
      ) {
        next.burgerLidHeight = Math.max(12, Math.round(next.H * 0.5));
      }
      if (entry.id === 'tray-2pc-rollover' && !next.trayLidHeightAuto) {
        next.LH = Math.max(12, Math.round(next.H * 0.5));
      }
    } else {
      rememberTemplateDimensions(entry.id, next.A, next.B, next.H);
    }
  }

  // A family whose own stated limit refuses the height it is arriving with opens on a stopped build. The tray
  // families already open at their catalog height for the same reason (2 Dec, extended in 1.1.57); this makes that
  // rule general: if the family's own H limit refuses the carried H, take the catalog height. A and B always carry,
  // because comparing one size across families is the point of switching. Never silent: the H field says why.
  if (typeof entry.defaultParams?.H === 'number') {
    const hb = heightBoundForFamily(next);
    // Only where the family draws at exactly one height. A family with a ceiling (the buffer-wall trays) keeps his
    // number and states the ceiling instead: jumping 200 mm down to the catalog's 30 would be a bigger surprise than
    // the refusal, and the field would have to explain a change it cannot name.
    const singleHeight = hb && hb.min !== undefined && hb.max !== undefined && Math.abs(hb.max - hb.min) < 1e-9;
    if (singleHeight && Math.abs(next.H - (hb as any).min) > 1e-9) next.H = (entry.defaultParams as any).H;
  }

  // Enforce paper-only material lockout
  if (!entry.supportsCorrugated) {
    next.isCorrugated = false;
    next.d = 0.5;
    next.GLC = 0.5;
    next.LSC = 0.5;
    next.TEC = 0.5;
    next.DFC = 1.0;
  }

  // Ensure derived auto parameters match initial A/B/H/d cleanly
  const dVal = next.d;
  // The lid's side: the family's own default where it states one, else the material decides - corrugated goes inside,
  // board and paper go outside. Mido's own split: 6-corner lids are outside, most corrugated boxes inside.
  next.trayLidFit = (next as any).trayLidFit ?? (next.isCorrugated ? 'inside' : 'outside');
  if (next.trayLidAllowanceAuto) {
    // The vendor's lid rule (C-121): (lid inside layers - base inside layers) * d + 2 * gap.
    const layers = (next.trayLidInsideLayers ?? 2) - (next.trayBaseInsideLayers ?? 0);
    // Signed by the side the lid sits on: outside the lid is larger by the allowance, inside it is smaller by it.
    const sign = (next as any).trayLidFit === 'inside' ? -1 : 1;
    next.trayLidAllowance = roundHalf(sign * (layers * dVal + 2 * Math.max(0, next.LG ?? 1.0)));
  }
  if (next.rscSlotGapAuto) {
    next.SW = Math.max(0.5, roundHalf(2 * dVal));
  }

  return next;
}

/**
 * Roll-Over lock count <-> glued single-wall switch (Mido 2026-12-02).
 * 2-Piece Roll-Over (double wall) with locks lowered to 0 becomes the single-wall glued pair
 * (4C Base + Lid, standard style); adding a lock on that pair returns to Roll-Over with 1 lock.
 * A/B/H and the board stay as they are.
 */
export function rollOverLocksTo(prev: DieLineParams, count: number): DieLineParams {
  const keep = (n: DieLineParams): DieLineParams => ({
    ...n,
    A: prev.A,
    B: prev.B,
    H: prev.H,
    d: prev.d,
    isCorrugated: prev.isCorrugated,
    corrugatedThickness: prev.corrugatedThickness,
    GLC: prev.GLC,
    LSC: prev.LSC,
    TEC: prev.TEC,
    DFC: prev.DFC,
    twoPiecePartMode: prev.twoPiecePartMode,
    showDimensions: prev.showDimensions,
  });
  if (prev.boxType === 'tray-2pc-rollover') {
    if (count >= 1) return { ...prev, trayWallLockCount: count };
    return keep({ ...createTemplateParams('tray-4-with-lid', prev), lockSwitchOrigin: 'tray-2pc-rollover' });
  }
  if (prev.boxType === 'tray-4-with-lid' && prev.lockSwitchOrigin === 'tray-2pc-rollover' && count >= 1) {
    return keep({ ...createTemplateParams('tray-2pc-rollover', prev), trayWallLockCount: count });
  }
  return prev;
}

export interface TemplateVariant {
  id: string;
  label: string;
  standardCode: string;
  baseType: BoxType;
  category: TemplateCategory;
  after: BoxType; // listed right after this family in the Package Type dropdown
  description: string;
  values: Partial<DieLineParams>;
}

/**
 * EngView (EVF) models that are listed as their own Package Type entry, nested under their closest family.
 * They run on the base family's geometry; selecting one sets the values below.
 */
export const TemplateVariants: readonly TemplateVariant[] = [
  { id: 'evf41201', label: 'Roll-Over Tray, Square Corners', standardCode: 'EVF41201', baseType: 'tray-1-rollover', category: 'trays-mailers', after: 'tray-1-rollover', description: 'Roll-over tray with square outer corners and ear-hook locks.', values: { A: 280, B: 200, H: 30, trayRollFlangeWidth: 14.25, trayRollAFlangeExtra: -0.75, trayRollSquareCorners: true, trayRollTongueInset: 0, trayRollTongueExtra: 1.5, trayRollChamfer: 0, trayRollEarDepth: 5.5 } },
  { id: 'evf41220', label: 'Roll-Over Tray, Corner Slits', standardCode: 'EVF41220', baseType: 'tray-1-rollover', category: 'trays-mailers', after: 'tray-1-rollover', description: 'Roll-over tray with corner slits instead of a full return cut.', values: { A: 280, B: 200, H: 30, trayRollFlangeWidth: 14.25, trayRollAFlangeExtra: -0.75, trayRollSquareCorners: true, trayRollSlitOnly: true, trayRollCornerR: 15.5, trayRollTongueInset: 0, trayRollTongueExtra: 1.5, trayRollChamfer: 0, trayRollEarDepth: 5.5 } },
  { id: 'evf41260', label: 'Roll-Over Tray, Tapered Foot-Lock', standardCode: 'EVF41260', baseType: 'tray-1-rollover', category: 'trays-mailers', after: 'tray-1-rollover', description: 'Tapered roll-over tray with foot-lock corners.', values: { A: 300, B: 250, H: 39.85, trayTaper: true, trayRollRimWidth: 20, trayRollFlangeWidth: 20, trayRollEarDepth: 4.7 } },
];

export function getTemplateVariant(id: string | undefined): TemplateVariant | undefined {
  return id ? TemplateVariants.find((v) => v.id === id) : undefined;
}

export function applyTemplateVariant(variantId: string, prev?: DieLineParams): DieLineParams {
  const v = getTemplateVariant(variantId);
  if (!v) return createTemplateParams('tray-1-rollover', prev);
  return { ...createTemplateParams(v.baseType, prev, { resetDimensions: true }), ...v.values, evfModel: v.id };
}
