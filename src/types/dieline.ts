export type LidPosition = 'left' | 'center-left' | 'center-right' | 'right';
export type BoxType =
  | 'grid-insert'
  | 'crash-lock'
  | 'tuck-end'
  | 'snap-lock'
  | 'simple-carton'
  | 'basic'
  | 'display-box'
  | 'seal-end'
  | 'sleeve-tray'
  | 'octagon-tray'
  | 'paper-cup'
  | 'fries-packet'
  | 'tray-4-glued'
  | 'tray-4-with-lid'
  | 'tray-6-glued'
  | 'tray-6-locked'
  | 'tray-6-double-lid'
  | 'tray-hinged-slit'
  | 'tray-2pc-rollover'
  | 'tray-dw-cover'
  | 'tray-1-rollover'
  | 'tri-tray-lid'
  | 'top-f2001-curved'
  | 'top-b140200'
  | 'top-b140200d'
  | 'top-b300200'
  | 'raised-back-tray'
  | 'bag-evf93020'
  | 'burger-clamshell-lock'
  | 'burger-clamshell-glued'
  | 'burger-arched-front'
  | 'gusset-tray'
  | 'burger-hook-window'
  | 'paper-bag'
  | 'sleeve-band'
  | 'lock-tray-5'
  | 'walls-lock-tray'
  | 'ngon-body'
  | 'drawer-box'
  | '02212312'
  | '25050835'
  | '25071205'
  | 'meal-box-2'
  | 'tart-tray'
  | 'burger-double-face'
  | 'carrying-box'
  | 'ice-cream-box'
  | 'aquafit'
  | 'seal-glued'
  | 'detergent'
  | 'dispenser-tapered-top'
  | 'gable-carry-0217'
  | 'mailer-0427'
  | 'counter-display-box'
  | 'pillow-box'
  | 'custom-imported';
export type ScoreLineType = 'crease' | 'perf' | 'glueMark';
export type TopLockStyle = 'none' | 'slit-lock' | 'tuck-tongue';
export type TuckStyle = 'reverse' | 'straight';
export type TuckLockStyle =
  | 'pocket-thumb-lock'
  | 'barbed-trapezoid-lock'
  | 'twin-v-slit-lock'
  | 'standard-tuck-lock';
export type HangerStyle = 'euro' | 'circle';
export type BurgerStyle =
  | 'front-hook-lock'
  | 'side-slot-lock'
  | 'twin-tab-gusset'
  | 'corner-hook-clamshell'
  | 'glued-4c'
  | 'clamshell-front-tuck'
  | 'clamshell-vented-lock'
  | 'clamshell-double-wing-lock'
  | 'lid-over-base' | 'slit-lock' | 'tab-over-lock';
export type BurgerClamshellStyle = BurgerStyle;
export type TwoPiecePartMode = 'both' | 'base-only' | 'lid-only';
export type CornerFlapAngleMode = 'taper-15' | 'square-0';
export type MailerWallScope = 'sides' | 'front' | 'sides-front' | '4c-web' | 'side-locks';
export type MailerLidStyle = 'clean' | 'tuck-only' | 'ears';
export type NoWingLidMode = 'none' | 'front-tuck-ears' | 'side-extensions' | 'rounded-front';
export type TwoPieceTrayStyle = '4c-standard' | 'glued-base-4c-lid' | 'double-wall-pair';
export type BasicTopClosure =
  | 'open'
  | 'tuck'
  | 'rsc'
  | 'stepped-flaps'
  | 'tapered-flaps'
  | 'carry-handle'
  | 'snap-lock';
export type BasicBottomClosure =
  | 'open'
  | 'tuck'
  | 'crash-lock'
  | 'snap-lock'
  | 'rsc'
  | 'stepped-flaps'
  | 'tapered-flaps';
export type SnapLockStyle = 'standard' | 'twin-tab' | 'angular' | 'rounded' | 'dovetail';

export interface DieLineParams {
  /** Dimensions read from the imported drawing itself: the reference the form is checked against. */
  importedTrace?: { A: number; B: number; H: number; blank?: { w: number; h: number } };
  /**
   * The imported drawing ITSELF, carried with the document rather than with the session (main, 2026-12-17).
   *
   * Until now an import kept only A, B, H and the blank size, and the canvas drew OUR generated dieline from those
   * three numbers - which is why changing a dimension stretched instead of rebuilding: his geometry was never in the
   * document to rebuild. The source travels here so a saved document can be reopened, re-driven and exported, instead
   * of silently reverting to the generator on the next load.
   *
   * The bytes are the file as he sent it, base64. His .evd files are never modified - this is a copy of the original.
   */
  importedSource?: { fileName: string; evdBase64: string };
  // Box structure & closure type
  boxType: BoxType;
  /** Raised-back tray: the back wall's standing height (his FH). Absent means 1.5 x H, which is his formula. */
  raisedBackGussetLength?: number;
  /** Raised-back tray: the lip along each side wall's outer edge (his TPH). Absent means 15 mm. */
  raisedBackLipWidth?: number;
  /**
   * Raised-back tray: how far the corner's inner cut sits in from the gusset line, in millimetres.
   *
   * WHY THIS IS A PARAMETER AND NOT A CONSTANT (main, 2026-12-18 19:00). His own file raised-back-489x387-ffe97fae.evd
   * draws that cut at 35.00 on a 300 x 200 x 40 tray; the library entry EVF41041 (drawing 58157) draws it at 35.50, and
   * he has ruled the library right for that entry. The two references therefore disagree by one caliper, and a single
   * builder cannot be both. Default 0 keeps his own work exactly as he cuts it; the import path sets it to the board
   * thickness for a library entry. Moving it must NOT move the full-width cuts that share that vertex, so the flap
   * carries a separate vertex for each.
   */
  raisedBackCornerInset?: number;
  /**
   * Raised-back tray: which rows the LOW wall's stack is built from.
   *
   * 'ph1' (default) is our family's own stack, H1 then PH1 - 39.50 + 39.00 at H 40 - and it is what every drawing that
   * exists today is built on. 'h' is the stack catalogue entry EVF41041a's own drawing uses, H then PH - 50.00 + 49.50
   * at H 50 - which its record states as W + 2*(TPH + PH + H) = 399.00 against our 397.00. The two differ by one board
   * on that side only; the raised back is unaffected.
   */
  raisedBackHeightRule?: 'ph1' | 'h';
  raisedBackDxT2?: number;
  raisedBackDyT2?: number;
  /** His DyPT row: the horizontal run of the 2 x 1 chamfer at the base corners of the side assembly. */
  raisedBackDyPT?: number;
  raisedBackChamferWidth?: number;
  /**
   * How far a fold stops short of the cut at each end, in millimetres. Zero by default: the reference decides, and his
   * own file runs the side folds to the cut (register C-034). Set it when a job wants the stop.
   */
  creaseEndRelief?: number;
  /** Raised-back tray: how far each end flap is inset from the base's corners. OURS, not his: his table has no row
   *  for it. Absent means 3 mm. */
  raisedBackFlapInset?: number;
  /** Raised-back tray: which end carries the raised back. OURS, not his: his flat does not settle it. */
  raisedBackAtTop?: boolean;
  tuckStyle: TuckStyle; // 'reverse' (RTE) | 'straight' (STE)

  // Main box dimensions (mm)
  A: number; // Front/Back panel length (or Tray length / Bag width / Cup Top D)
  B: number; // Side panel depth (or Tray width / Bag gusset width / Cup Bot D)
  H: number; // Box height (or Tray wall height / Bag height / Cup H)
  isCorrugated?: boolean; // Toggle corrugated flute thickness vs 0.5mm duplex
  /**
   * The flute type for a corrugated drawing (flF, flE, flB1, flB, flC, flEB, flA, flEC, flBC, flBCB, flACC). The glue flap
   * and the slot are sized from it by the vendor's ladders, so it is required on corrugated board and refused when absent
   * (src/engine/geometry/flute.ts). Folding board does not use it.
   */
  fluteType?: string;
  /** Flute direction: fdX = 0 (along X) or fdY = 90 (along Y). Their two values, named. */
  fluteDirection?: 'fdX' | 'fdY';
  corrugatedThickness?: number; // 1.5, 2.0, 3.0, 4.0, 5.0 mm
  d: number; // Board thickness / caliper

  // Lid & flap placement
  lidPosition: LidPosition;
  mirrorHorizontally: boolean;

  // Display box: the dispenser opening in the front panel. Off by default - the plain display box has a
  // plain front panel, and the opening is a deliberate choice. On, the front panel's top edge is
  // interrupted at the opening and the scoop is drawn.
  displayDispenser?: boolean;

  // Tuck Lock (Interlocking tongue & pocket, Standard Tuck-Lock, or Twin-V notches on open panel + lid cut)
  showTuckLock: boolean;
  tuckLockStyle: TuckLockStyle;
  tuckLockWidth: number;
  /**
   * How far a crease stops short of a knife it dies into. Esko E7 states 0.05 mm as its program default; it is a
   * setting, not one of our standards, and 0 turns the rule off and gives back the drawing as it was (2026-12-20).
   */
  creaseCutbackMM?: number;
  /**
   * The stretch of knife a bridge holds open. 0 draws no bridge (2026-12-20): none of Marbach, Esko or Heidelberg
   * publishes a default width, so we start at none rather than invent one.
   */
  bridgeWidthMM?: number;
  /** Distance between bridge centres. 0 draws no bridge, for the same reason. */
  bridgeSpacingMM?: number;
  /** Width of a nick inside a knife: 0.15 / 0.30 / 0.40 / 0.50 / 0.60 (Marbach M5). 0 cuts no nick at all. */
  nickWidthMM?: number;
  /** Distance between nick centres. 0 cuts no nick. Neither number is published by anyone, so neither has a default. */
  nickSpacingMM?: number;
  /** On, the tuck-lock width comes from the clasp standard; off, from the number the file states. */
  tuckLockWidthAuto?: boolean;
  tuckLockHeightAuto?: boolean;
  TTH?: number;
  tuckLockNotchAuto?: boolean;
  TCR2?: number;

  // Main corrections
  GLC: number; // Glue panel correction (default d on duplex, 0 on corrugated per EngView GlueCorr(d()))
  GLCAuto?: boolean;
  UL: boolean; // Lid overlap / under-layer correction
  LSC: number; // Lid step correction (default d)
  // Build A merged options (Orange Line Fix, "7" corner, crash-lock top lock, pour spout, ngon, gable, 25050835 seat)
  scoreLineType?: ScoreLineType;
  trayCornerChL?: number;
  trayCornerDxCh?: number;
  cornerFlapReliefMM?: number;
  topLockStyle?: TopLockStyle;
  showPourSpout?: boolean;
  PERF?: number;
  ngonClosure?: 'open' | 'tuck-end';
  ngonSides?: number;
  ngonDxPT?: number;
  ngonEndFlap?: number;
  ngonOtherEndFlap?: number;
  sides?: number;
  gableH?: number;
  seatD?: number;
  W?: number;
  s1?: number;
  s2?: number;

  // Panel & Tuck-End Lid
  PHAuto: boolean;
  PH: number;
  /**
   * THE PLAIN TUCK END'S DEPTH (2026-12-19, C-265). His tuck-end files draw the flap at one end of the blank at TPH -
   * the "tuck panel height" their own dimension tables name - and the other end (the lock end) at PH. Measured on
   * 3 Corners: his plain end is 45.00 deep (35.00 flap + 10.00 lip) where our construction drew 83.50 at both ends,
   * and that file's table carries no TPH, so the drawing states it. Across his 70 files, of the 32 that state both TPH
   * and B, the end matches TPH alone in 25 and B/2 alone in 0 (tools/_tphVsB.ts). Auto keeps the old geometry exactly.
   */
  TPHAuto?: boolean;
  /**
   * HIS NAME, NOT A SUFFIXED ONE (main, 2026-12-19 14:24). This was TPHCustom - ours with a suffix - while EngView's page
   * for the tuck-end family calls the quantity TPH, so the suffix had to go. The Auto switch stays a switch of its own.
   */
  TPH?: number;
  TEH: number; // Tuck end height
  TERAuto: boolean;
  TER: number; // Tuck end corner radius (default TEH + 2)
  // Tuck corner as its own pair (added for .evd import): a file can carry a corner radius and a
  // sweep that TER alone cannot express. Auto on both = exactly the old geometry.
  TCRAuto: boolean; // Auto: the corner radius follows TER
  TCRCustom: number; // Tuck corner radius (mm) used when TCRAuto is false
  TCSAuto: boolean; // Auto: the sweep is derived from the flap band, as before
  TCSCustom: number; // Tuck corner sweep (deg) used when TCSAuto is false
  // Which construction draws the tuck corner. 'fillet' is what every existing template has; 'engview'
  // is the round the EngView library draws, selected only by an imported file.
  tuckCornerMode: 'fillet' | 'engview';
  TEC: number; // Tuck end side clearance (default d)
  SLO: number; // Friction slit offset above crease
  SLD: number; // Friction slit tick depth
  SLLAuto: boolean;
  SLL: number; // Friction slit length (default Z, 9 mm)

  // Dust Flaps
  DFHAuto: boolean;
  /** The DFC switch: on, 1.5*d() at every board; off, the number the file states (C-319, 2026-12-19). */
  DFCAuto?: boolean;
  DFH: number;
  Z: number; // Vertical height on open side before beta taper (default 9)
  ZZ: number; // Chamfer setback on open side (default 3.5)
  beta: number; // Taper angle on open side (deg, default 15)
  /**
   * THE SIX EVF11003 PARAMETERS THAT WERE MISSING (main, 2026-12-19 14:25). All optional and all with NO default of ours:
   * his value comes from the file, and where a file has none it stays empty. PH1's own family proves why a fallback would
   * be wrong - across the 27 EVF110 designs it carries EIGHT different defaults (B-d(), B-1.5, DFH1-d(), 80, 70,
   * B-2*d(), A, B-d()-1.5), so any single default of ours would be wrong on most of them.
   *
   * PH1 is NOT a type change yet: the page says "Defines the height of the bottom Panel" on EVF11003, but the same name
   * sits in 14 of 27 designs under five different group names, so which panel it drives is not established. It exists as
   * a parameter so an imported file can carry his number; the layout change comes the day one of these families is drawn
   * natively by us.
   */
  PH1?: number; // mm - height of the bottom panel (his definition on EVF11003 only; see above)
  /** mm. The page states NO description for this one; twin of DxZY ("Relief X on lid-adjacent side"). INFERRED, not stated. */
  DxZY1?: number;
  /** mm. No description on the page; twin of DyZY ("Relief Y on lid-adjacent side"). INFERRED, not stated. */
  DyZY1?: number;
  /** mm. No description on the page; twin of ZX ("Top corner setback on lid-adjacent side"). INFERRED, not stated. */
  ZX1?: number;
  /** DEGREES, not mm: "Defines slit lock angle", default 90 here and 45 on EVF11080. */
  SLA?: number;
  /** DEGREES, not mm: "Defines angle of the Trapezium bevel bearing the bigger base", default 90-beta. */
  BAng?: number;
  DxZY: number; // Relief X on lid-adjacent side
  DyZY: number; // Relief Y on lid-adjacent side
  ZX: number; // Top corner setback on lid-adjacent side
  DFC: number; // Base relief inset (default 1.5 * d)
  singleKnifeDustSeamAuto: boolean; // Auto corrugated single-knife seam between lid and dust flaps
  singleKnifeDustSeam: boolean;

  // Glue Flap
  GL: number; // Glue flap width
  /** Whether the glue flap follows the board material (10 duplex / 15 corrugated). False means GL is his number. */
  glAuto?: boolean;
  /**
   * CSW - 'Cutting Segment Width' in his EngView family EVF41041 (expression 3, no min/max): the corner segment where
   * the cut steps in to meet the base crease on a 4- or 6-corner tray. Absent means 3 mm.
   */
  CSW?: number;
  GLA: number; // Top angle from vertical fold (deg, default 75)
  GLA1: number; // Bottom angle from horizontal (deg, default 45 for crash-lock, 75 for tuck-end/basic/carton)

  // Crash Lock Bottom
  CB: number; // Vertical locking hook riser height (default 4 mm); 45-deg chamfer = SNT - CB
  SNT: number; // Total locking tongue depth below B/2 (default 10)
  ExtAuto: boolean; // Link Ext = SNT automatically
  Ext: number; // Right locking extension depth (min 0)
  CLPA: number; // Left edge angle of A panels from horizontal (deg, default 87)
  CLFA: number; // Left edge angle of B panels from horizontal (deg, default 70)
  crashSideRightAngle: number; // Right edge angle of B panels from horizontal (deg, default 45)
  crashRightGap: number; // Vertical cut clearance on right of A crash-lock (default 2)
  crashRightZAP: number; // Upper-right 45-deg red cut drop along diagonal from corner (default 6)
  crashRightVAPAuto: boolean; // Auto compute VAP = ZAP - Gap
  crashRightVAP: number; // Lower red relief drop from end of ZAP to vertical wall at Gap (default 4)
  diagCutCrease: boolean; // Perforated alternating Crease/Cut on the two 45-deg crash-lock diagonals
  diagPerfLength: number; // Target segment length for 45-deg cut-crease diagonals (mm, default 5)

  /** Crash-lock stepped shelf (STEPs). 0 = off and is the family's default drawing, untouched. 1 = the stepped
   *  join measured on his own file 3C-Reflected Step Crashlock-f105348a.evd: the shelf runs 1.500 mm past the
   *  side wall, a 4.240 x 4.240 leg at 45 degrees drops to (wall - 2.740), a 2.740 x 2.740 leg at 45 degrees
   *  returns to the wall, and the wall base sits 6.980 mm above the shelf. Those four numbers are his file's
   *  (shelf 290.26 -> 286.02 -> 288.76, y 69.76 -> 65.52 -> 62.78), not ours. Drawn only when the lid is on
   *  the right: with the lid elsewhere the flap that carries this join is not the one his file shows.
   *  Bounds: min 0. Max: not known (مش معروف) - his file shows one step size, and no file of his shows a
   *  larger or smaller one, so no maximum is claimed. */
  STEPs?: number;

  // Snap-Lock Bottom (1-2-3 Bottom)
  snapLockStyle: SnapLockStyle; // 'standard' | 'twin-tab' | 'angular' | 'rounded' | 'dovetail'
  /** LEGACY ONLY: read once by parseProjectFile to freeze the value the old auto drew, then deleted.
   *  Nothing reads it while drawing: SNT is a typed field (Mido, Dec 10). */
  snapLockExtAuto?: boolean;
  snapLockExt: number; // Locking tongue & female flap extension below B/2 (mm)
  snapTongueWidthAuto: boolean; // Auto compute P1 tongue / P3 slot width (0.48 * A)
  snapTongueWidth: number; // P1 tongue / P3 slot width (mm)
  snapCornerRadius: number; // Corner fillet radius on tongue, slot, and side hooks (mm)
  snapHookDropAuto: boolean; // Auto compute P2/P4 hook apex drop (0.35 * B)
  snapHookDrop: number; // P2/P4 hook apex vertical drop from y=0 (mm)
  snapHookAngle: number; // P2/P4 undercut angle from horizontal (deg, default 66)
  snap45CornersAuto: boolean; // Auto enable 45-deg corner relief on corrugated snap-lock
  snap45Corners: boolean;
  snap45SizeAuto: boolean;
  snap45Size: number;

  // Simple Carton (RSC Regular Slotted Container) & Basic Modular Closures
  basicTopClosure: BasicTopClosure;
  basicBottomClosure: BasicBottomClosure;
  /** Legacy alias for basicBottomClosure, still read where older saved files and imports carry it. */
  basicBottom?: BasicBottomClosure;
  rscFlapAuto: boolean; // Auto compute top/bottom flap height = B / 2
  FH: number; // Top/bottom flap height (mm)
  rscSlotGapAuto: boolean; // Auto compute slot gap = 2 * d
  SW: number; // Kerf / slot gap between adjacent flaps (mm, default 2 * d)
  basicFlapStepAuto: boolean; // Stepped/Tapered flap crease step SE = d Auto
  basicFlapStep: number; // Crease step SE between inner/outer flaps (mm)
  DxT1: number; // Tapered flap V-notch corner inset DxT (mm)
  DyT1: number; // Tapered flap V-notch corner drop DyT (mm)
  carryHandleHeightAuto: boolean; // Auto CHBW = min(45, max(20, 0.45 * B))
  TFH: number; // Handle base wall height CHBW (mm)
  carryHandleTopH: number; // Upper handle grip height above CHBW crease (mm)
  CHHH: number; // Hand-hole die-cut pill height CHHH (mm)
  carryHandleGableAuto: boolean; // Auto side gable height TFH
  carryHandleGableH: number; // Side gable triangle height TFH (mm)

  // Trays (4-Corner & 6-Corner Tray — Glued, Corner Locks, Two-Wall Locks, Two-Piece Base & Lid)
  trayCornerLocks: boolean; // Enable corner locking tabs & slots on 4C/6C trays
  /**
   * 45 degree chamfer, in mm, on each base corner of the four-corner trays (ECMA F40.11 style). Default 0, so every
   * existing drawing is unchanged. DESIGNED, NOT DRAWN YET: the parameter is here and the tray families refuse it with
   * a stated reason rather than ignoring it, because a value that changes nothing and says nothing is the fault this
   * day was about. See tools/STATE-trays-2026-12-09.md addendum 436 for the five coordinates the drawing change needs.
   */
  trayCornerChamfer?: number;
  trayTwoWalls: boolean; // Enable roll-over double walls with locking tabs/slots (4C: 2 walls; 6C: 3 base outer walls)
  trayFourWalls: boolean; // 4C Tray: enable roll-over double walls with locks on all 4 sides
  trayTwoPieceStyle: TwoPieceTrayStyle; // 4C with Lid: pair style ('4c-standard' | 'glued-base-4c-lid' | 'double-wall-pair')
  trayWallLockCount: number; // Number of locking tabs & slots on Length (A) roll-over walls (1..6)
  trayWallLockCountB: number; // Number of locking tabs & slots on Width (B) roll-over walls in 6C/4-wall (1..6)
  trayWallLockMargin: number; // Edge margin from each end of the lock span, first and last lock anchored here (mm). HIS: default 20, minimum 5
  trayWallTabWidth: number; // Manual roll-over locking tab width TL (mm)
  trayWallTabHeight: number; // Roll-over locking tab height / slot depth TH (mm)
  trayWallTabTaper: number; // Roll-over locking tab/slot bevel DxTT (mm)
  trayDoubleCreaseAuto: boolean; // Auto compute double-wall middle crease gap = max(3, 2*d) when d >= 1 mm
  DC: number; // Middle double-crease spacing when d >= 1 mm (min 3 mm)
  trayLidAllowanceAuto: boolean; // Auto compute the lid allowance by the vendor's own rule: (lid inside layers - base inside layers) * d + 2 * gap
  trayLidAllowance: number; // Manual lid A/B oversizing delta (mm); signed, positive = lid larger than the base
  /**
   * Which side the lid sits on. 'outside' = the lid folds over the base, so it is larger by 2 x board at least;
   * 'inside' = the lid goes inside the base, so it is smaller by 2 x board at least. Mido, 2026-12-21: "the lid is
   * always two pieces and always larger than the base", then, on the 6-corner families: "the lid is outside, except
   * corrugated boxes which are mostly inside" - so the direction is a choice per box, not one rule. Left absent in
   * DEFAULT_PARAMS on purpose: the family decides when nobody has said, and templateCatalog.ts:1249 is where that
   * decision is written (corrugated -> inside, otherwise outside). A default here would silently overrule it.
   */
  trayLidFit?: 'outside' | 'inside';
  /**
   * THE BURGER'S LID-OVER-BASE OFFSETS, TWO NUMBERS BECAUSE HIS FILE GIVES TWO (Mido, 2026-12-23, answer 2).
   * Width offset moves the lid's A against the base's A; depth offset moves its B. Positive = lid larger than the base
   * (closes outward), negative = smaller (closes inward), 0 = the same size, which is every drawing made before these
   * existed. Measured, not derived: /downloads/burger box-c18d44d0.evd has A 110, B 94, TopW 106 and a lid panel drawn
   * 106.00 x 93.00, so that box is -4.00 width and -1.00 depth. No formula behind either number: the corpus of 182
   * .evd files carries a TopW in three copies of that one file and nowhere else, so there is nothing to derive from.
   */
  burgerLidOverBaseMM?: number;
  burgerLidOverBaseDepthMM?: number;
  // THE LID ALLOWANCE, IN THE VENDOR'S OWN TERMS (read from its EVD expressions, 2026-12-16; C-121).
  // Lid.Wss = W+Wlc+2*LG+2*C90Y and Body.Wss = W+Wlc+2*BG+2*C90Y, with Wlc = LC(d(), DT, WILN, WOLN).
  // The lid is the base's size plus its own layer correction plus 2*G - the gap is a typed number, not a
  // function of d, and the thickness enters only through the layer counts.
  // DIVIDER COMPONENT (C-122). Not a family: an option on the box, derived from the box, refused when the box
  // cannot take one. The division is chosen per box (cells along the length x cells along the width).
  // CONCERTINA INSERT (C-123). Same component as the divider, same attachment and box-derived sizing; the cells are
  // formed by folding a zigzag strip instead of slotting two pieces. The count is the POST-FOLD compartment count.
  concertinaEnabled?: boolean; // Draw a concertina insert in this box
  concertinaCompartments?: number; // Compartments after folding (never a panel count)
  concertinaOrientation?: 'along' | 'across'; // 'across' = compartments one behind the other along the length
  dividerEnabled?: boolean; // Draw a divider inside this box
  dividerCellsL?: number; // Cells along the box's length
  dividerCellsW?: number; // Cells along the box's width
  dividerSlotWidth?: number; // Slot width (mm); 0 = the vendor's DHSW = d()
  DH?: number; // Divider height (mm); 0 = the box's inside height. Their slot depth is half of THIS
  LG?: number; // Gap between the base's outside and the lid's inside, per side (mm). The vendor's .G, "Gap between the body/sleeve and the lid": 1, 2 and 0 in EVC41201/02/20. Default 1.0
  trayLidInsideLayers?: number; // Inside board layers on the lid's walls (vendor Lid.WILN). Default 2
  trayBaseInsideLayers?: number; // Inside board layers on the base's walls (vendor Body.WILN). Default 0
  trayLidHeightAuto: boolean; // Auto match 4C separate lid wall height to base H
  LH: number; // Separate 4C lid wall height (mm)
  trayLidShallow5mm?: boolean; // Optional -5.0 mm shallower lid height on 2-piece boxes for easy opening
  DxT: number; // Right/seam corner relief horizontal inset DxT (mm)
  DyT: number; // Right/seam corner relief vertical drop DyT (mm)
  DxFB1: number; // Right/seam glue flap outer bevel DxFB1 (mm)
  DxT2: number; // Left/outer corner relief horizontal inset DxT2 (mm)
  DyT2: number; // Left/outer corner relief vertical drop DyT2 (mm)
  trayDxFB2Auto: boolean; // Auto link trayDxFB2 = DxT2 (straight vertical outer edge)
  trayDxFB2: number; // Left/outer flap outer bevel trayDxFB2 (mm)
  trayDxTB: number; // Outer wall/trapezium taper DxTB1 (mm)
  trayFPHAuto: boolean; // Corner lock auto flap height min(H-5, span/2-5)
  trayFPH: number; // Corner lock side locking flap height FPH (mm)
  DxFT: number; // Corner lock side flap outer taper (EngView's DxFT, "Horizontal Size of Flap Taper")
  /**
   * THE OLD SPELLING, KEPT AS AN ALIAS (main, 2026-12-21). Our key used to be DxTF - the same letters in the wrong
   * order against EngView's DxFT. A file written before the rename still carries DxTF, and it must still open with its
   * number, so anything reading DxFT falls back to it.
   */
  DxTF?: number;
  /**
   * ALIASES FROM BEFORE THE ENGVIEW RENAME (main, 2026-12-21). A file written under the old spelling still carries it,
   * and it must still open with its number.
   */
  tuckLockNotchRadius?: number;
  trayLCI: number; // Corner lock slot/tab length LCI (mm)
  trayFrontDoubleWall: boolean; // Legacy mirror of front double wall flag
  trayMailerWallScope: MailerWallScope; // 6C Double with Lid wall/structure variant
  trayMailerLidStyle: MailerLidStyle; // 6C Double with Lid tuck style ('clean' | 'tuck-only' | 'ears')
  // tray-1 Roll-Over Double-Wall Tray (wall -> rim -> return ply -> flange)
  trayRollRimWidth?: number; // Fold-over rim strip width between wall and return ply (mm)
  trayRollFlangeWidth?: number; // Outer flange strip width (mm)
  trayRollEarLength?: number; // Corner lock ear width along the rim (mm, 0 = none)
  trayRollEarDepth?: number; // Corner lock ear depth past the base corner (mm)
  trayRollCornerR?: number; // Blank outer corner radius (mm)
  trayRollChamfer?: number; // Tongue outer corner chamfer (mm)
  trayRollLidPair?: boolean; // Emit a matching separate lid piece
  trayRollSlitLock?: boolean; // EVF31201 slit-lock corner (no ears/diagonals) instead of ear-hook
  trayRollHingedLid?: boolean; // EVF31201 hinged double lid on the back wall
  trayRollSquareCorners?: boolean; // EVF41201 square outer blank corners (ear-hook)
  trayRollSlitOnly?: boolean; // EVF41220 corner slit only (no cut along the return/flange line)
  evfModel?: string; // active EngView model variant id (UI selection inside Package Type; geometry uses the values it sets)
  trayTaper?: boolean; // EVF41260 tapered tray
  trayTaperH?: number; // EVF41260 tapered tray
  trayTaperSlantA?: number; // EVF41260 tapered tray
  trayTaperSlantB?: number; // EVF41260 tapered tray
  trayTaperReturnA?: number; // EVF41260 tapered tray
  trayTaperReturnB?: number; // EVF41260 tapered tray
  trayTaperFootW?: number; // EVF41260 tapered tray
  trayTaperFootH?: number; // EVF41260 tapered tray
  trayTaperInset?: number; // EVF41260 tapered tray
  triA1?: number; // EVF22031 triangular tray: left base angle (deg)
  triA2?: number; // EVF22031 triangular tray: right base angle (deg)
  triLidWall?: number; // EVF22031: lid slant flap width (mm)
  triHookTabW?: number; // EVF22031: lid hook tab width along flap (mm)
  triHookTabH?: number; // EVF22031: lid hook tab height (mm)
  triBackEarH?: number; // EVF22031: back wall locking ear height (mm)
  triApexTabW?: number; // EVF22031: tray apex dovetail hinge width (mm)
  triLidTabW?: number; // EVF22031: lid apex tuck tab hinge width (mm)
  triLidTabDepth?: number; // EVF22031: lid apex tuck tab depth (mm)
  trayRollTongueInset?: number; // A-wall tongue height = H - inset (mm, default 1.5)
  trayRollTongueExtra?: number; // A-wall tongue length extra (mm, default 0)
  trayRollAFlangeExtra?: number; // A-wall flange extra vs B (mm, default 0.5)
  trayRollLidClearance?: number; // Lid oversize on A/B (mm)
  trayRollLidHeight?: number; // Lid wall height for the lid pair (mm)
  trayMailerNoWingOption?: NoWingLidMode; // When lid has no wings: none | front-tuck-ears | side-extensions
  trayMailerCarrySlot?: boolean; // Optional centered capsule carry/pull slot in mailer front tuck flap
  trayMailerFlapAuto: boolean; // 6C Double with Lid: Auto corner flap length FL = min(H + DC, (B - 5) / 2)
  trayMailerFlapLen: number; // 6C Double with Lid: Corner flap length FL along B (max (B - 5) / 2 for >= 5 mm gap)
  trayMailerSideFlapAuto: boolean; // 6C Double with Lid: Auto lid side wing flaps = H - d
  trayMailerSideFlapW: number; // 6C Double with Lid: Lid side wing flap width SF (mm)
  trayMailerClosingFlapAuto: boolean; // 6C Double with Lid: Auto lid closing/tuck flap = H - d
  trayMailerClosingFlapH: number; // 6C Double with Lid: Lid closing/tuck flap height CF (mm)
  trayBaseOverhangAuto: boolean; // 6C Mailer base overhang = d Auto
  trayBaseOverhang: number;
  lidWingBottomTaper: number;
  lidWingTopTaper: number;
  lidWingCornerR?: number;
  lidTopFlapTaper?: number;
  lidTopFlapCornerR?: number;

  // Specialty Packaging: French Fries Scoop & Beverage Cup Carrier
  friesGussetD: number;
  friesCamberE: number;
  // Bottom glue extension on the fries scoop: how much wider the glue tab gets at the base end than
  // at the scoop top. 0 keeps the tab parallel. Never more than 5 mm.
  friesGlueBottomExt?: number;
  cupCount: number; // 1 | 2 | 4 | 6
  cupAutoSize: boolean;
  cupDiameter: number;
  cupTabCount: number;
  cupTabLength: number;
  cupCellSpacing: number;

  // Paper Cup: bottom disc cut diameter = cupDiscFactor x B (editable factor).
  // Default 0.909 is pixel-estimated from the EngView reference (cut 876px / dashed-bottom 964px);
  // Mido confirmed the k-factor approach 2026-12-01 without exact EngView measurements.
  cupDiscFactor?: number;
  // Paper Cup: dashed reference arcs concentric with the body fan (EngView-style guides, not die rule).
  // Percentages of the slant height; defaults pixel-estimated from the reference (rim ~11.0%, bottom ~2.6%), editable.
  cupRimArcPct?: number;
  cupBottomArcPct?: number;

  // Burger Clamshell (Unified Lock/Glued Mechanisms), Tray Side Dust Lip, Clean-Front Orientation & 4C Flap Angle
  burgerStyle?: BurgerStyle; // 'front-hook-lock' | 'side-slot-lock' | 'twin-tab-gusset' | 'corner-hook-clamshell' | 'glued-4c'
  burgerLidHeight?: number; // Upper clamshell lid wall height h2 (mm, default ~0.45 * H)
  burgerWallAngle?: number; // Tapered wall draft angle in degrees (default 12°, range 6°..22°)
  burgerLockDepth?: number; // Corner J-hook & lid-beak locking engagement depth (mm, default 8 mm)
  twoPiecePartMode?: TwoPiecePartMode; // 'both' | 'base-only' | 'lid-only' for 2-piece trays
  showTrayDustLip?: boolean; // Side inward dust-lip flange on 4C / 6C single-wall trays
  trayDustLipWidth?: number; // Side dust-lip width (default 15 mm)
  // Die-cut window (option, OFF by default): a closed cut loop inside the tray base panel.
  // Off means the family draws exactly what it drew before this option existed.
  windowCut?: boolean;
  windowW?: number;
  windowH?: number;
  // Which panel carries the window. A window is useful on a wall or the lid (the product shows
  // through); the base is offered as a third choice, not the default.
  windowPanel?: 'base' | 'lid' | 'wall-top' | 'wall-bottom' | 'wall-left' | 'wall-right';
  // Clear distance from the panel's own edges (which are folds or the contour) to the window.
  windowEdgeOffset?: number;
  // Cross-partition insert (ECMA F80.31): interlocking strips, no glue. Cells across A / B,
  // strip height, board thickness, and the cell pitch (derived from A/cellsA and B/cellsB).
  gridCellsA?: number;
  gridCellsB?: number;
  gridH?: number;
  gridBoardT?: number;
  gridPartGap?: number;
  bufferLipHeight?: number; // B14.02.00.00 lip height in mm (0/unset = 0.33H; EngView #738 uses 14)
  // B14.02.00.00 buffer band width (EngView BW). 0/unset = the profile ratio 0.49 x H, which is what every project
  // written before Dec 10 carries, so those drawings do not move. Typed since Mido approved it at 10:40.
  bufferWallBW?: number;
  trayOverrideAutoOrient?: boolean; // Allow keeping A < B unswapped on 4C / 6C trays (shows warning)
  bagHalfMode?: 'auto' | 'full' | 'half'; // paper-bag: auto = half bag when the full sheet width passes 1000 mm
  lockSwitchOrigin?: 'tray-2pc-rollover'; // set on the glued single-wall type reached by lowering Roll-Over locks to 0; lets + return to Roll-Over
  cornerFlapAngleAuto?: boolean; // Auto pick 'taper-15' (Duplex) vs 'square-0' (Corrugated)
  cornerFlapAngleMode?: CornerFlapAngleMode; // 'taper-15' | 'square-0'
  srpFrontHeight?: number; // Legacy field
  showVentHoles?: boolean; // Optional circular steam vent holes on pizza/mailer/burger boxes
  // HIS RULE IS NOT UNIVERSAL (Mido, 2026-12-15): the closure normally goes on the wide side, but there are cases where
  // the lock on the small side is right and he will name them. This is the override: false keeps the closure where the
  // numbers put it. The swap is never silent - it raises AUTO_FLIP_B_GT_A naming the panel it moved to.
  lockOnWideSide?: boolean;
  trayHingedHasLid?: boolean; // Hinged Slit-Lock Tray: true = With Hinged Lid (ECMA B60), false = Open Tray (No Lid)
  showHingedSlitDustFlaps?: boolean; // Optional top/bottom lid dust flaps on 1-piece hinged slit-lock tray
  trayHingedNoWingMode?: NoWingLidMode; // When hinged slit-lock lid has no side wings: none | front-tuck-ears | side-extensions

  // Universal Thumb Notch (auto-detects open side for each package type)
  showThumbNotch: boolean;
  TCR: number; // Thumb cutout radius R (mm)
  thumbNotchDepth?: number; // Independent thumb cutout depth (mm, defaults to TCR)

  // Clean Outer-Only Bleed Outline (0 = off / default 2.0 mm duplex, 5.0 mm corrugated)
  showBleed?: boolean;
  bleedAuto?: boolean;
  bleedOffsetMM?: number;
  /** Leave the base out of the bleed outline (his Excl. Base control, restored 2026-12-17). */
  excludeBaseFromBleed?: boolean;
  includeGlueInBleed?: boolean;

  // Hanger Header (fold-over double-thickness header with matched offset cutouts + locking lip)
  showHanger: boolean;
  /** Crash-lock heel glue marks: 'footprint' (bonded region only, default) or 'whole-triangle'. */
  crashHeelBondRegion?: 'footprint' | 'whole-triangle';
  /** Where the crash-lock heel glue marks sit: the receiving flap below the dashed diagonal, or the heel itself. */
  crashHeelMarkRegion?: 'receiving-flap' | 'heel-trapezoid';
  /** Where the crash-lock heel glue marks start: the heel's panel crease, or the diagonal crease. */
  crashHeelMarkStartLine?: 'panel-crease' | 'diagonal-crease';
  hangerStyle: HangerStyle;
  hangerHeight: number; // HNG: base header height above top crease
  hangerExtraLip?: number; // Extra inner locking lip extension (default 10 mm)
  hangerCornerR: number; // HCR: top-left / top-right corner fillet radius (mm, 0 = square)
  HHW: number; // HHL: horizontal outer width of euro-slot capsule (mm)
  hangerSlotHeight: number; // HHW: capsule vertical thickness (mm)
  hangerNeckR: number; // R: central arch radius (mm)
  hangerCircleD?: number; // Circle hole diameter (mm)
  hangerTopClearance: number; // HHVO: gap from fold crease to R arch peak (mm)
  OS: number; // bagOS: outward clearance offset on folded-back upper slot (mm)
  hangerCurveLeft: number; // Fold-line corner rounding left (mm)
  hangerCurveRight: number; // Fold-line corner rounding right (mm)

  // Paper Bag
  PW: number; // Top turn-over hem height PW (mm)
  bagPW1Auto: boolean; // Bottom fold flap PW1 = C + 10 Auto
  PW1: number; // Bottom fold flap height PW1 (mm)
  bagGLAuto: boolean; // Left-side glue flap GL = C / 3 Auto
  bagGL: number; // Left-side glue flap width GL (mm)
  bagCR: number; // Handle hole radius bagCR (mm)
  bagOS: number; // Handle hole edge offset bagOS (mm)
  bagDistAuto: boolean; // Handle hole spacing bagDist = A / 3 Auto
  bagDist: number; // Handle hole spacing bagDist (mm)

  // Glue marks & Display / Export options
  showDimensions: boolean;
  showParamDims?: boolean;
  showGlueMarks: boolean;
  glueMarkSpacing: number; // Spacing between glue marks (default 10 mm = 1 cm)
  glueMarkClearance: number; // Minimum clearance from neighboring dielines (default 3 mm)
  glueFlapEndMargin: number; // Top/bottom margin on glue flap (default 10 mm = 1 cm)
  illustratorShowDialog: boolean;
  customImported?: CustomImportedData;
  /**
   * A BOX OPENED FROM THE ENGVVIEW LIBRARY (main, 2026-12-19 15:21). The drawing's own SVG travels with the parameters so
   * the driver can rebuild it: this section is independent of ours, and nothing here is a copy of one of our families.
   */
  librarySource?: { code: string; dbId: string; svg: string };
  originalImportedSnapshot?: Omit<DieLineParams, 'originalImportedSnapshot'>;
}

/**
 * Crash-lock heel glue lines, as the emitter placed them. Written on every path, including the ones
 * that place no marks, so the validation layer can see a heel that got no glue at all.
 */
export interface HeelGlueMarksReport {
  count: number;
  spacingMM: number;
  regionAreaMM2: number;
  safeAreaMM2: number;
  totalGlueMM: number;
}

export interface GlueMarkPlacementReport {
  applicable: boolean;
  count: number;
  markLengthMM: number;
  markAngleDeg: number;
  minClearanceLeftMM: number;
  minClearanceRightMM: number;
  minClearanceTopMM: number;
  minClearanceBottomMM: number;
  minClearanceOverallMM: number;
  minMarkGapMM: number;
  usableGlueAreaMM2: number;
  flapWidthMM: number;
  flapCoreSpanMM: number;
  status: 'valid' | 'reduced' | 'unsafe';
  explanation: string;
}

export interface CustomImportedData {
  /** Why no family was built for this drawing, carried to the screen; null when a family placed. */
  placementRefusal?: string | null;
  /** Carried so a rebuild after a drive keeps the corner offset the entry was placed with. */
  raisedBackCornerInset?: number;
  fileName: string;
  format: string;
  baseA: number;
  baseB: number;
  baseH: number;
  baseBounds: BoundingBox;
  basePaths: PolyPath[];
  layers: string[];
  /** Picture imports: X and Y always share one scale factor (A/baseA). */
  uniformScale?: boolean;
  /** Structure diagnosis of the imported blank: lets A/B/H edit the panels instead of scaling the picture. */
  structure?: any;
  /**
   * The exact segments of the file this project came from, when it carries them (a project written by the reader
   * has them in its source block, and opening it fills this in). The studio draws these instead of basePaths, so
   * what it shows is what the reader read rather than a second reading of the same file. Never written into a
   * project file: the source block is the one place that geometry is stored.
   */
  sourcePaths?: PolyPath[];
  /**
   * The family this drawing was recognised as, or null when the reading matched none (src/engine/importFamilyMatch.ts).
   * Absent on projects written before the matcher existed, which keep the old behaviour. An explicit null is a refusal:
   * the drawing is not opened as parametric, because a fixed polygon that accepts a change to A, B or H can only
   * stretch, and a stretched drawing exports wrong without anyone noticing (Mido, 2026-12-14).
   */
  familyMatch?: { familyId: string; score: number } | null;
  /**
   * The raw segments exactly as the reader read them, and the extent the file was drawn at. With these the drawing is
   * rebuilt from A, B and H through the family layer instead of being stretched, so an imported net can be driven.
   * Absent on older projects, which keep their behaviour.
   */
  rawPaths?: Array<{ type: string; feature?: string; segments: Array<{ p1: { x: number; y: number }; p2: { x: number; y: number } }> }>;
  templateDrawn?: { width: number; height: number };
  /** The placement established at import (family, way round, origin), so a drive rebuilds rather than re-places. */
  templateKnown?: { family: string; orientation: 'same' | 'swapped'; x0: number; y0: number } | null;
  /** Where the imported triple came from: the catalogue record for a library entry, or the drawing's measured structure. */
  tripleFrom?: { kind: 'catalogue'; code: string; L: number; W: number; H: number } | { kind: 'measured' };
  /** Family parameters the placed template was built with, carried so a rebuild after a drive keeps them. */
  templateFamilyParams?: Record<string, unknown>;
  /** Which low-wall stack the placement used ('ph1' by default), so a rebuild after a drive draws the same net. */
  templateHeightRule?: 'ph1' | 'h';
}

export interface Point {
  x: number;
  y: number;
}

/**
 * A PERFORATION IS ITS OWN ROLE (main, 2026-12-20 15:51). His files carry a perforating layer, and the DXF export has
 * had a PERF layer of its own since 1.1.77.0 - but nothing ever produced a perf path, so a perforation read as a plain
 * cut went onto CUT and the die-maker was handed a continuous knife where the file asked for a perf rule. That is the
 * class of error he calls catastrophic. The role is carried from the layer it was read on, through the drawing, to the
 * layer it is written on; everywhere that only draws, it draws like a knife (it is one, run as a dash).
 */
export type SegmentType = 'cut' | 'crease' | 'cutCrease' | 'perf' | 'glueMark' | 'reference' | 'bridge' | 'bleed';

export interface LineSeg {
  kind: 'line';
  type: SegmentType;
  p1: Point;
  p2: Point;
  /**
   * The named feature THIS SEGMENT belongs to, when it differs from its path's. A corner flap path contributes its
   * corner segments to the corner and the piece that lies on the blank's outer boundary to the boundary, so the feature
   * has to reach segment level (main, 2026-12-18 03:12). Metadata only: no coordinate depends on it.
   */
  feature?: DieLineFeature;
}

export interface ArcSeg {
  kind: 'arc';
  type: SegmentType;
  cx: number;
  cy: number;
  r: number;
  startAngleDeg: number; // standard math angle (CCW from +X, Y-up)
  endAngleDeg: number;
  ccw: boolean;
  p1: Point;
  p2: Point;
}

export type GeometrySegment = LineSeg | ArcSeg;

/**
 * WHICH OUTPUT A PATH BELONGS TO (2026-12-16, C-126, his rule: the insert is never the box's sheet). Every path a
 * drawing emits carries the part it is cut from. A path with no tag is the box's own blank - that is what every family
 * emitted before this field existed, and leaving it undefined keeps those drawings unchanged.
 */
/**
 * Which piece of the job a path belongs to. 'box' is the blank itself and is also what an untagged path means.
 * 'lid' exists because a two-piece box is a real product: the base and the lid are separate blanks imposed on one
 * sheet, and until now nothing could say so - which is why the verifier refused tray-2pc-rollover for carrying two
 * blanks and declaring no parts. A part tag is metadata; no coordinate depends on it.
 */
export type DieLinePart =
  | 'box'
  | 'lid'
  | 'divider'
  | 'concertina'
  /**
   * ANOTHER CUT BLANK OF THE SAME PRODUCT, AND WE ARE NOT ASSERTING WHAT IT IS (2026-12-22). A sleeve and its
   * drawer, a cup's body and its base disc, an insert's grid: the engine knows each is a blank of its own, and it
   * does not know his word for it. This tag says exactly that much and no more. It is deliberately not a trade word:
   * those are his to choose, and when he names a piece the neutral tag splits into his name rather than ours. Never
   * shown to him as a label.
   */
  | 'second-blank';

/**
 * The features a drawing carries that a family's own construction does not decide: his file's corner treatment, its lock,
 * its tongue. Named here once so an import can drop or add a feature BY NAME rather than by a region test or a coordinate
 * window (main, 2026-12-18 03:05). A tag is metadata: it never moves a point.
 */
// 'opening' is a CLOSED cut piece that lies inside the blank: a window, a hand hole, a vent cut as a hole. It is the
// engine's own topological name for that piece (dielineGeometry.ts declares cut pieces by shape), not a size class.
export type DieLineFeature = 'corner' | 'lock' | 'tongue' | 'glue-flap' | 'dust-flap' | 'slot' | 'vent' | 'boundary' | 'opening';

export interface PolyPath {
  type: SegmentType;
  /**
   * The source layer this path came from, when the drawing was read from a file. Two cut rules lying on one another
   * are one rule when they come from the same layer and a real double-cut only when they come from different ones
   * (Mido, 2026-12-17 13:51: the coincident and contained rules in his EngView files are the program's own emission).
   */
  layer?: string;
  /** The part this path is cut from. Undefined means the box's own blank. */
  part?: DieLinePart;
  /** The named feature this path belongs to, when it belongs to one. Metadata only: no coordinate depends on it. */
  feature?: DieLineFeature;
  closed?: boolean;
  isGlueFlap?: boolean;
  isGlueHinge?: boolean;
  /** Set when a nicked knife had a curved piece, which the nick pass rebuilt as straight chords. */
  nickedFromCurve?: boolean;
  segments: GeometrySegment[];
}

export interface LinearDimension {
  p1: Point;
  p2: Point;
  offset: number; // perpendicular offset in mm
  orientation: 'horizontal' | 'vertical';
  textOrientation?: 'horizontal' | 'vertical';
  label: string;
  paramName?: string;
  isParamOnly?: boolean;
  isOverall?: boolean;
}

export interface AngleCallout {
  vertex: Point;
  startDeg: number; // CCW from +X (Y-up)
  endDeg: number;
  radius: number;
  label: string;
  targetDeg: number;
  measuredDeg: number;
}

export interface PanelInfo {
  index: number;
  label: string;
  role: 'lid' | 'dust' | 'open';
  x0: number;
  x1: number;
  width: number;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  singleWidth?: number;
  singleHeight?: number;
}

export interface ValidationWarning {
  code: string;

  messageEn: string;
}

export interface ComputedDieLine {
  /**
   * What the drawing did to its creases, when crease cutback ran (src/engine/creaseCutback.ts). Absent when the cutback
   * is zero, so a drawing with nothing shortened carries no record.
   */
  creaseCutback?: { mm: number; shortened: number; tooShort: number };
  /**
   * The glue flap the drawing actually used: 10 mm on duplex, 15 mm on corrugated carton, chosen by the material. The
   * stored parameter carries 12 as a sentinel, so the resolved number is what the panel must show and what was drawn.
   */
  GL?: number;
  /** Knife bridges added beside the knife, when the bridge width and spacing are both above zero (src/engine/knifeBreaks.ts). */
  bridges?: { widthMM: number; spacingMM: number; count: number; skipped: number };
  /** Nicks cut into the knife, when the nick width and spacing are both above zero (src/engine/knifeBreaks.ts). */
  nicks?: { widthMM: number; spacingMM: number; count: number; skipped: number };
  /** The bleed outline computed once for display and export (computeCleanOuterBleedRings). Absent when it cannot be built. */
  bleed?: { mm: number; rings: Array<Array<[number, number]>> };

  /**
   * Every lock half the drawing declared while emitting it (src/engine/geometry/lockPairs.ts): the tab and the
   * slot it goes into, each with a point inside its own panel. Absent on drawings that declare none.
   */
  lockPairs?: import('../engine/geometry/lockPairs').LockPairDecl[];
  /**
   * What closes this box when no lock halves are declared. Two kinds, and both are statements rather than guesses
   * (main, 2026-12-15): 'no-lock' means the closure is a glued seam or a friction fit and the family draws no lock at
   * all, with the reason named; 'inline-undeclared' means the family draws a lock with its own code and the two halves
   * are not named yet, which is our gap and is shown as one. Silence is never used for either.
   */
  lockStatement?: { kind: 'no-lock' | 'inline-undeclared'; reason: string };
  resolved: {
    /**
     * A family's own fold plan, as the creases it is stated on: the panel beyond each of these folds turns to this
     * angle. Stated on the crease, not on a face id, because the face numbering belongs to the fold builder. A
     * positive angle folds one way, a negative one the other, and 0 keeps the panel in the plane of its parent -
     * which is how a raised back stands up out of a tray.
     */
    /**
     * A fold stated on the crease it belongs to.
     *
     * `a` and `b` are a point inside each of the two panels the crease joins, and they are the crease's identity: the
     * builder resolves each point to the panel it falls in and finds the link between exactly those two panels. The
     * x1/y1/x2/y2 are then a check on that match, not the key - two creases can sit half a board apart by design, and
     * a coordinate window wide enough to be forgiving picks the wrong neighbour (measured 2026-12-14).
     */
    foldPlanByCrease?: Array<{
      x1: number; y1: number; x2: number; y2: number; angleDeg: number;
      a?: [number, number];
      b?: [number, number];
    }>;
    d?: number;
    isCorrugated?: boolean;
    singleKnifeDustSeam: boolean;
    PH: number;
    DFH: number;
    DFC?: number; // dust-flap bottom correction actually used: 1.5*d when Auto, the stated number when off (2026-12-22)
    maxDFH: number | null;
    lidOnP2P4: boolean;
    TER: number;
    TCRCustom?: number; // tuck corner radius actually used (TER when auto)
    TCS?: number; // tuck corner sweep actually used (0 = derived, as before)
    SLL: number;
    Ext: number;
    VAP: number;
    snapLockStyle: SnapLockStyle;
    snapExt: number;
    snapTongueW: number;
    snapHookDrop: number;
    snapTotalDrop: number;
    snap45Corners: boolean;
    snap45Size: number;
    basicTopClosure: BasicTopClosure;
    basicBottomClosure: BasicBottomClosure;
    /** The glue flap the drawing used, resolved from the material or from his own number. */
    GL?: number;
    rscFlapH: number;
    SW: number;
    basicFlapStep: number;
    TFH: number;
    carryHandleGableH: number;
    trayFH: number;
    trayFPH: number;
    trayLCI: number;
    trayCT2: number;
    trayTPH: number;
    trayLW: number;
    trayCornerLocks: boolean;
    trayTwoWalls: boolean;
    trayFourWalls: boolean;
    trayTwoPieceStyle: TwoPieceTrayStyle;
    trayWallLockCount: number;
    trayWallLockCountB: number;
    trayWallLockMargin: number;
    trayWallTabHeight: number;
    trayWallTabTaper: number;
    trayWallTabWidth: number;
    DC: number;
    trayLidDelta: number;
    trayLidH: number;
    DxT2: number;
    DyT2: number;
    trayDxFB2: number;
    trayFrontDoubleWall: boolean;
    trayMailerWallScope: MailerWallScope;
    trayMailerLidStyle: MailerLidStyle;
    trayRollRimWidth?: number;
    trayRollFlangeWidth?: number;
    trayRollEarLength?: number;
    trayRollEarDepth?: number;
    trayRollCornerR?: number;
    trayRollLidPair?: boolean;
    trayRollSlitLock?: boolean;
    trayRollHingedLid?: boolean;
    trayRollSquareCorners?: boolean;
    trayRollSlitOnly?: boolean;
    trayTaper?: boolean;
    trayTaperH?: number;
    trayTaperSlantA?: number;
    trayTaperSlantB?: number;
    trayTaperReturnA?: number;
    trayTaperReturnB?: number;
    trayTaperFootW?: number;
    trayTaperFootH?: number;
    trayTaperInset?: number;
    trayRollTongueInset?: number;
    trayRollTongueExtra?: number;
    trayRollAFlangeExtra?: number;
    trayRollLidClearance?: number;
    trayRollLidHeight?: number;
    trayMailerFlapLen: number;
    trayMailerFlapGap: number;
    trayMailerLidW: number;
    trayMailerLidB: number;
    trayMailerSideFlapW: number;
    trayMailerClosingFlapH: number;
    trayBaseOverhang: number;
    lidWingBottomTaper: number;
    lidWingTopTaper: number;
    lidWingCornerR?: number;
    lidTopFlapTaper?: number;
    lidTopFlapCornerR?: number;
    friesGussetD: number;
    friesCamberE: number;
    friesGlueBottomExt?: number;
    cupCount: number;
    cupDiameter: number;
    cupTabCount: number;
    cupTabLength: number;
    cupCellSpacing: number;
    burgerStyle?: BurgerStyle;
    burgerH1?: number;
    burgerH2?: number;
    /** Lid-over-base clearance for the burger family: positive = lid larger (closes outward), negative = lid smaller (closes inward), 0 = same size. Ours; the only file measurement held is -4.00 mm on his 110x94 box. */
    burgerLidOverBaseMM?: number;
    burgerLidOverBaseDepthMM?: number;
    burgerRimFlare?: number;
    burgerAlpha1Deg?: number;
    burgerAlpha2Deg?: number;
    burgerHingeX?: number;
    /** Twin-tab-gusset: slit depth down the base front wall and how far the barb stands proud, both in mm. */
    burgerTongueSlitDepth?: number;
    burgerTongueBarb?: number;
    hasSideGlueFlap?: boolean;
    sideGlueMarkCount?: number;
    glueMarkReport?: GlueMarkPlacementReport;
    heelGlueMarks?: HeelGlueMarksReport;
    /**
     * The allowance and closure values the clamp pass compared against what was asked for, keyed by parameter.
     *
     * NOT a record of everything the drawing read: it is a fixed list of 36 keys chosen by hand in
     * sharedContext.ts, and it does not contain A, B, H, TEH, SFH or d, every one of which moves the drawing.
     * Measured on 2026-12-16 by perturbing every numeric parameter on all 31 families: 84 of 146 numeric
     * parameters are live on at least one family, and only 36 keys appear here. What this is for is the clamp
     * notes - a value that came back different from the one asked for - and for that it is exact.
     * For "does the drawing depend on this field", the answer is tools/checks/paramLiveness.check.ts.
     */
    usedParams?: Record<string, number>;
    /** Values the engine changed before drawing: what was asked for and what was used. */
    clampedParams?: Array<{ key: string; from: number; to: number }>;
    /** Notes about a field that are not clamps: the value was drawn as typed, and the geometry is worth a word. */
    fieldNotes?: Record<string, string>;
    twoPiecePartMode?: TwoPiecePartMode;
    showTrayDustLip?: boolean;
    trayDustLipWidth?: number;
    corrugatedAllowed?: boolean;
    srpFrontH?: number;
    showVentHoles?: boolean;
    trayHingedHasLid?: boolean;
    trayHingedDustFlaps?: boolean;
    trayHingedNoWingMode?: NoWingLidMode;
    trayMailerNoWingOption?: NoWingLidMode;
    trayMailerCarrySlot?: boolean;
    trayLidShallow5mm?: boolean;
    bagC: number;
    bagY: number;
    PW1: number;
    bagGL: number;
    bagDist: number;
    bagHHO: number;
    bagVHO: number;
    TCR: number;
    thumbNotchDepth?: number;
    thumbSideLabel: string;
    mirrorHorizontally: boolean;
    tuckLockSupported?: boolean;
    compatibleTuckLocks?: TuckLockStyle[];
    showTuckLock: boolean;
    tuckLockStyle: TuckLockStyle;
    tuckLockWidth: number;
    TTH: number;
    TCR2: number;
    hangerSupported: boolean;
    hangerStyle: HangerStyle;
    hangerHeight: number;
    hangerExtraLip?: number;
    hangerCornerR: number;
    hangerCircleD?: number;
    hangerCurveLeft?: number;
    hangerCurveRight?: number;
    hangerSideLabel: string;
    trayAutoSwapped?: boolean;
    trayEffectiveA?: number;
    trayEffectiveB?: number;
    cornerFlapAngleMode?: CornerFlapAngleMode;
    cornerFlapReliefMM?: number;
    P1: number;
    P2: number;
    P3: number;
    P4: number;
    lidPanelIndex: number;
    botLidPanelIndex: number;
    dustPanelIndices: [number, number];
    openPanelIndex: number;
    isCustomImported?: boolean;
  };
  panels: PanelInfo[];
  paths: PolyPath[];
  dimensions: LinearDimension[];
  angles: AngleCallout[];
  bounds: BoundingBox;
  warnings: ValidationWarning[];
  verification?: GeometryVerificationReport;
}

export interface GeometryVerificationLocation {
  x: number;
  y: number;
  detail: string;
}

export interface GeometryVerificationCheck {
  id: 'closed-loop' | 'outline-connectivity' | 'crease-association' | 'no-overlaps' | 'dieboard-safety' | 'part-contact';
  title: string;
  status: 'pass' | 'warn' | 'fail' | 'n/a';
  summary: string;
  metric: string;
  issues: GeometryVerificationLocation[];
}

// WHAT AN ISSUE RESTS ON (main, 2026-12-26). 'sourced' - a rule with a written source decides it. 'reading' - an
// arithmetic tolerance or a number we carry with no published counterpart: it reports a measurement and decides
// nothing. Derived from the row's own severity, not from a list: a row that is information is a reading.
export type IssueBasis = 'sourced' | 'reading';

export interface GeometryVerificationIssue {
  checkId:
    | 'closed-loop'
    | 'outline-connectivity'
    | 'crease-association'
    | 'no-overlaps'
    | 'dieboard-safety'
    | 'part-contact';
  severity: 'warn' | 'fail';
  kind:
    | 'open-outer-loop'
    | 'open-outer-endpoint'
    | 'outline-split'
    | 'undeclared-part'
    | 'stray-segment'
    | 'undeclared-piece'
    | 'floating-crease-component'
    | 'unassociated-crease-end'
    | 'crease-crosses-cut'
    | 'cut-cut-overlap'
    | 'cut-cut-crossing'
    | 'cut-crease-overlap'
    | 'crease-crease-overlap'
    | 'check-not-evaluated'
    | 'dieboard-acute-angle'
    | 'dieboard-tight-bridge'
    | 'dieboard-tight-vgap'
    | 'part-duplicate-line'
    | 'part-curve-contact'
    | 'part-contact'
    // 2026-12-20: the verifier emits these two and the union did not carry them, so typecheck reported them as errors
    // in a file that had been shipping them for days.
    | 'crease-end-open-in-source'
    | 'crease-ends-on-cut';
  x: number;
  y: number;
  detail: string;
  /** Dieboard check: angle in degrees at a sharp cut point. */
  angleDeg?: number;
  /** Dieboard check: gap in mm between two parallel knife rules. */
  gapMM?: number;
  basis?: IssueBasis;
}

export interface GeometryVerificationReport {
  overallStatus: 'pass' | 'warn' | 'fail';
  scorePct: number;
  totalCutSegments: number;
  totalCreaseSegments: number;
  closedLoopCount: number;
  islandCount: number;
  maxClosureErrorMM: number;
  openOuterEndpoints: number;
  intentionalSlitEndpoints: number;
  associatedCreaseEnds: number;
  unassociatedCreaseEnds: number;
  floatingCreaseComponents: number;
  creaseCutCrossings: number;
  cutCutOverlaps: number;
  cutCutCrossings?: number;
  cutCreaseOverlaps: number;
  creaseCreaseOverlaps: number;
  /** Dieboard check: cut corners sharper than 26 degrees. */
  acuteAngleCount?: number;
  /** Dieboard check: parallel knife bridges narrower than 1.8 mm. */
  tightBridgeCount?: number;
  /** Crease ends that land on a cut line (2026-12-20: the verifier reported it, the report type did not carry it). */
  creaseEndsOnCut?: number;
  checks: GeometryVerificationCheck[];
  issues: GeometryVerificationIssue[];
}

export type GlueMarkZoneStatus = 'optimal' | 'adapted' | 'limited' | 'omitted';

export interface GlueMarkZoneReport {
  zoneId: string;
  zoneLabel: string;
  placedCount: number;
  markLengthMM: number;
  angleDeg: number;
  minClearanceMM: number;
  minInterMarkSpacingMM: number;
  status: GlueMarkZoneStatus;
  reason?: string;
}

export interface GlueMarkReport {
  minRequiredClearanceMM: number;
  totalMarksPlaced: number;
  overallStatus: GlueMarkZoneStatus;
  zones: GlueMarkZoneReport[];
  summary: string;
}

export interface StructuralClassification {
  family: string;
  closureVariant: string;
  standardCode: string;
  panelCount: number;
  hasLid: boolean;
  hasSideFlaps: boolean;
  hasLockingElements: boolean;
  symmetry: 'symmetric' | 'asymmetric';
  foldSummary: string;
  closureSequence: string[];
  notes: string[];
}


