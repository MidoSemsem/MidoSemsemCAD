/**
 * Global Industry-Standard CAD Constants & Factory Tolerances
 * Based on ECMA, FEFCO, ArtiosCAD, EngView, and Heidelberg Prinect standards.
 *
 * Static micro-tolerances and automatic folder-gluer angles are centralized here
 * to keep the main CAD UI clean while remaining easily editable by die-makers.
 */

import { FLUTE_TYPES, fluteForBoard, glueFlapWidthForFlute, type FluteType } from '../engine/geometry/flute';

export const CAD_STANDARDS = {
  /**
   * The smallest lip chamfer a buffer-wall tray may keep (mm).
   *
   * The B14.02 tray's wall lip ends in a 45 degree chamfer; when it collapses the lip's crease lands on the
   * outline's cut edge and the knife takes the fold away. The chamfer is a fold relief, not a hair: the
   * catalog's own presets draw their smallest 45 degree chamfer at 1.414 mm (tray-6-glued and
   * tray-hinged-slit, a 1 x 1 mm chamfer on the diagonal; the burger clamshell carries 1.406), measured
   * across every catalog type at its preset. That is the floor used for the height bound.
   *
   * Deliberately not the verifier's 0.20 mm collinearity tolerance: that is a detector threshold, and a
   * bound that tight would allow a chamfer no die can hold.
   */
  BUFFER_WALL_MIN_LIP_CHAMFER_MM: 1.414,
  // Glue Flap Factory Standards (Folder-Gluer Automatic vs Manual Assembly)
  /**
   * GlueCorr, the glue-lap correction, from the published templates: 0.5 at a 0.5 board and 0.0 at a 1.5 board.
   * Our two supported boards are exactly those two, so the function is defined on both and nothing between them
   * is invented. It replaced copying d into GLC, which gave 1.5 at a 1.5 board where the program gives 0.
   */
  GLUE_CORRECTION_AT_THIN_MM: 0.5,
  GLUE_CORRECTION_AT_THICK_MM: 0.0,
  // THE LEGACY DEFAULT, NOW ONLY A SENTINEL (2026-12-22). 12 was our number: Mido states the glue flap is FIXED by
  // board type - 10 mm duplex/kraft, 15 mm corrugated (2026-12-01 08:21). The note saying so was written here and the
  // value was never wired: the default stayed 12 at every board, measured on tuck-end (12.000 at d=0.5 and at d=1.5).
  // A stored 12 is treated as "not chosen" and replaced by the material default below; any other number is his.
  GLUE_FLAP_DEFAULT_WIDTH_MM: 12,
  /** Mido, 2026-12-01 08:21: 1 cm duplex/kraft. Switches with the material, and he can still type his own. */
  GLUE_FLAP_DUPLEX_MM: 10,
  /** Mido, 2026-12-01 08:21: 1.5 cm corrugated. */
  GLUE_FLAP_CORRUGATED_CARTON_MM: 15,
  // The corrugated SHIPPING ladder (EngView flute table, 25-70 mm). Different thing from the carton flap above: this
  // one is for RSC and corrugated shippers, and it is reached through glMigrated, not through the carton default.
  GLUE_FLAP_CORRUGATED_WIDTH_MM: 25,
  GLUE_TOP_ANGLE_DEG: 75, // Standard top lead-in bevel (75°)
  GLUE_BOT_ANGLE_AUTO_DEG: 45, // Automatic assembly (Crash-Lock / Glued Clamshell / Display / Gable / SRP)
  GLUE_BOT_ANGLE_MANUAL_DEG: 75, // Manual / Tuck-End / RSC / Pillow / Hex / Sleeve
  GLUE_MARK_SPACING_MM: 10,
  GLUE_MARK_CLEARANCE_MM: 3,
  GLUE_FLAP_END_MARGIN_MM: 10,

  // Crash-Lock Auto-Bottom (ECMA A60.20) Factory Tolerances
  CRASH_CB_RISER_MM: 4, // Vertical locking hook riser height
  CRASH_SNT_DEFAULT_MM: 10, // Total locking tongue depth below B/2
  CRASH_MAIN_ANGLE_DEG: 87, // Left sloped cut angle on A panels
  CRASH_SIDE_LEFT_ANGLE_DEG: 70, // Left sloped cut angle on B heel panels
  CRASH_SIDE_RIGHT_ANGLE_DEG: 45, // Right sloped cut angle on B heel panels
  CRASH_RIGHT_GAP_MM: 2, // Right vertical cut clearance on A crash-lock
  // MEASURED OFF HIS OWN FILES (2026-12-20): the long leg of the crash-lock notch is 6.00 mm in BOTH of his files,
  // 3C-Reflected Step Crashlock (the file this build was made from) and TopLock-Crash Bottom. A 45 degree leg of
  // 6.00 mm is an axis drop of 6.00 / SQRT2, so the constant is written as that division, not as a decimal. It stood
  // at 6, which drew a leg of 8.49 mm - 2.49 mm longer than his - on every crash-lock drawing. With the drop at
  // 6.00/SQRT2 and the gap at 2, the second leg comes out 3.17 mm, which is TopLock-Crash Bottom's own number.
  CRASH_RIGHT_ZAP_MM: 6.00 / Math.SQRT2, // Upper-right 45° cut drop from corner = the long leg 6.00 mm along 45°
  CRASH_RIGHT_VAP_MM: 4, // Lower vertical relief drop (ZAP - Gap)
  CRASH_DIAG_PERF_PITCH_MM: 5, // Target alternating Cut/Crease pitch on 45° diagonal
  // A knife must not touch a fold. When the crash-lock relief's vertical cut meets the diagonal fold, the
  // relief's leg drops clear of the fold's end by this much instead of running along it (Mido's clearance).
  CRASH_RELIEF_KNIFE_CLEARANCE_MM: 3.0,

  // Crash-Lock Side Heel Glue Marks (45° up-right '/' stacked across the bonded region).
  // Nothing reads these: the emitter in engine/geometry/sharedContext.ts holds its own constants
  // (3.0 mm off cuts, 2.2 mm off the crease and the crash-lock relief + 0.2, 3.0 mm between marks,
  // 2 to 4 lines, no stub, 45° up-right). They said 5.0 / 5.0 / 5.0 / 3 narrow / 4 wide, which is not
  // the rule that ships, so they are kept in step with it rather than left to mislead.
  CRASH_HEEL_GLUE_OFFSET_MM: 3.0, // Minimum clearance from the heel's cut edges
  CRASH_HEEL_GLUE_CLEARANCE_MM: 2.2, // Clearance from the top crease (floor; follows the relief above it)
  CRASH_HEEL_GLUE_DIAG_CLEARANCE_MM: 0, // The perforated diagonal is not a boundary of the bond area
  CRASH_HEEL_GLUE_MIN_SPACING_MM: 3.0, // Minimum spacing between neighbouring marks
  CRASH_HEEL_GLUE_MAX_LINES_NARROW: 4, // Max lines per heel (no narrow/wide split any more)
  CRASH_HEEL_GLUE_MAX_LINES_WIDE: 4,
  CRASH_HEEL_GLUE_WIDE_DROP_THRESHOLD_MM: 38, // unused, kept so the object shape stays the same

  // Balanced Glue-Mark Limits (45° up-right '/')
  GLUE_FLAP_MAX_MARKS_CARTON: 12,
  GLUE_FLAP_MAX_MARKS_BAG: 6,
  GLUE_FLAP_MAX_MARKS_CORNER_TAB: 5,
  GLUE_FLAP_MAX_MARKS_FRIES: 4,
  GLUE_FLAP_MAX_MARKS_CUP: 4,

  // Illustrator Prepress Export & Typography Standards
  ARTBOARD_MARGIN_MM: 40.0,
  DIM_FONT_INTERNAL_PT: 12,
  DIM_FONT_OVERALL_PT: 21,

  // Hanger Header Standards
  HANGER_EXTRA_LIP_DEFAULT_MM: 10.0,

  // Tray Inward Dust Lip & 4-Corner Flap Standards
  TRAY_DUST_LIP_DEFAULT_MM: 15.0,
  // THE CORNER SEGMENT WIDTH IS HIS FIELD, NOT OURS (Mido, 2026-12-22 15:59, through main). EngView's EVF41041
  // carries CSW 'Cutting Segment Width', expression 3, value 3.00, min/max null (library corpus full/58157.json).
  // It is the same 3.00 we had written here as a 'mandatory' step with no source behind it, so the number stands and
  // the name it gets is his: CSW, with Auto = 3. The 5.00 we applied to corrugated was ours alone; it is replaced.
  TRAY_4C_CORNER_SEGMENT_MM: 3.0,
  TRAY_4C_RELIEF_DUPLEX_MM: 3.0, // kept for the callers that still name the duplex case; same number as CSW's 3
  TRAY_4C_RELIEF_CORRUGATED_MM: 5.0, // Mandatory knife separation step in Corrugated (d >= 1.5 mm)
  TRAY_4C_FLAP_TAPER_DEG: 8.5, // Global standard 8.5° inward wall-side taper after 45° root relief (straight 90° outer rim)

  // Tuck-End Lid (ECMA A20.20) Static Micro-Tolerances
  TUCK_SLIT_OFFSET_SLO_MM: 1.0, // Friction slit offset above crease
  TUCK_SLIT_DEPTH_SLD_MM: 1.5, // Friction slit tick depth
  TUCK_SLIT_LENGTH_SLL_MM: 9.0, // Friction slit length

  // Dust Flaps Static Micro-Tolerances
  // Z AND ZZ FROM ENGVIEW'S OWN DISTRIBUTION (2026-12-22). These two were 9.0 and 4.5 - our numbers.
  // EngView's library carries Z: '7 (208) | 10 (9) | 8 (8)' and ZZ: '2 (186) | 3 (15) | 2.00 (2)', and his own
  // 3C-CrashLock file states Z = 7 and ZZ = 2. Mido's rule is that EngView is the reference where we differ, so
  // the constants follow the distribution rather than a number we picked. Measured before the change: the two
  // values move 12 segments, all four tuck-flap corners, by 1.75 mm on the diagonal (chamfer start x 158.06 -> 159.35).
  DUST_STRAIGHT_Z_MM: 7.0, // EngView: 7 in 208 designs; his file Z = 7 (was 9.0, ours)
  DUST_CHAMFER_ZZ_MM: 2.0, // EngView: 2 in 186 designs; his file ZZ = 2 (was 4.5 = 1.5 gap + 3.0 step, ours)
  DUST_CHAMFER_45_STEP_MM: 3.0, // Exact 3.0 mm × 3.0 mm 45° corner step before 15° taper
  DUST_OUTER_TAPER_BETA_DEG: 15, // Outer taper angle (15° after 3×3 mm 45° step)
  DUST_RELIEF_DX_MM: 3.0, // Lid-adjacent 45° relief X (3.0 mm)
  DUST_RELIEF_DY_MM: 3.0, // Lid-adjacent 45° relief Y (3.0 mm)
  DUST_TOP_INSET_ZX_MM: 5.0, // Top corner inset on lid-adjacent side
  /**
   * NOT USED. Kept only so the number that used to govern DFC is written down where it was.
   *
   * 1.5 mm was our own figure, with no source: it is not in the die-line rule register, not in /memory, and no
   * .evd of his carries a DFC key at all. It was used as a floor under DFC, which we had mis-read as a knife
   * clearance between the dust flap and the panel beside it. EngView's help text (naming.ts:80) says DFC is the
   * BOTTOM CORRECTION of the dust flap computed from the board thickness - a correction, not a gap - so the floor
   * was the wrong kind of rule and has been removed from both the resolver and the dust-flap builder (2026-12-22).
   * Nothing should read this again. If Mido states a workshop clearance for that gap, it enters as its own named
   * bound with his name on it, not as a floor under DFC.
   */
  DUST_OPEN_GAP_MIN_MM: 1.5, // unsourced, unused - see the note above
  DUST_HANGER_GAP_MIN_MM: 2.5, // Crisp horizontal knife clearance gap between dust flap & Hanger Header wall

  // Snap-Lock Bottom (ECMA A55.20 1-2-3) Static Micro-Tolerances
  SNAP_HOOK_ANGLE_DEG: 66,
  SNAP_CORNER_RADIUS_MM: 6,

  // Tray Static Corner Relief Micro-Tolerances
  TRAY_DX_T1_MM: 2,
  TRAY_DY_T1_MM: 2,
  TRAY_DX_FB1_MM: 10,
  TRAY_DX_T2_MM: 2,
  TRAY_DY_T2_MM: 2,
  TRAY_DX_FB2_MM: 2,
  TRAY_DX_TB_MM: 0,
  TRAY_DX_TF_MM: 2,
  TRAY_LCI_MM: 15,
  TRAY_WALL_TAB_HEIGHT_MM: 3,
  TRAY_WALL_TAB_TAPER_MM: 1,

  // Burger Clamshell (Self-Locking & 4-Corner Glued) Standards
  BURGER_WALL_FLARE_DEG: 10.5, // Tapered frustum wall flare angle (~10.5°)
  BURGER_REAR_SLANT_DEG: 70, // 70° slanted rear wall glue-mark alignment
  BURGER_GLUED_TOP_ANGLE_DEG: 75, // Automatic assembly glue flap lead-in bevel (75°)
  BURGER_GLUED_BOT_ANGLE_DEG: 45, // Automatic assembly glue flap inner clearance bevel (45°)
  BURGER_GLUE_CLEARANCE_MM: 5.0, // 5.0 mm safe clearance from cutting lines for burger rear/corner glue marks

  // Hexagonal Prism Box (ECMA E10 / ArtiosCAD) Standards
  HEX_DUST_RELIEF_MM: 3.0,
  HEX_DUST_HEIGHT_RATIO: 0.56,
} as const;

export const INDUSTRY_CONSTANTS = CAD_STANDARDS;

/**
 * GlueCorr(d), the glue-lap correction, as a function of board thickness.
 *
 * The published templates give two points and only two: 0.5 at a 0.5 board and 0.0 at a 1.5 board. Those are the
 * two boards the machine supports, so those are the values we can state. Anything between them is a straight line
 * between the two published points and is marked unconfirmed; it is not a published value.
 *
 * This replaced copying d into GLC, which produced 1.5 at a 1.5 board where the program gives 0.
 */
export function glueCorrectionFor(d: number): number {
  if (!Number.isFinite(d) || d <= 0.5) return CAD_STANDARDS.GLUE_CORRECTION_AT_THIN_MM;
  if (d >= 1.5) return CAD_STANDARDS.GLUE_CORRECTION_AT_THICK_MM;
  const t = (d - 0.5) / 1.0;
  return (
    CAD_STANDARDS.GLUE_CORRECTION_AT_THIN_MM +
    t * (CAD_STANDARDS.GLUE_CORRECTION_AT_THICK_MM - CAD_STANDARDS.GLUE_CORRECTION_AT_THIN_MM)
  );
}

/**
 * GLWidth(d): the glue flap width the published templates use - 12 mm on carton board, and on corrugated the row of THEIR
 * flute ladder for the flute that board is (C-139, wired 2026-12-17).
 *
 * The corrugated branch used to be one constant, 25 mm, which is flE's row and also flF's and flB1's - so it was right on
 * those three flutes and wrong on the other eight, drawing 25 where a 3.0 mm board (flB) takes 30. The board is the only
 * thing an old project carries, so the flute comes from the board thickness where the caller does not name one, and a board
 * that matches no flute height falls back to flE with the fallback STATED on the drawing (fluteAssumptionNote).
 */
export function glueFlapWidthFor(d: number, isCorrugated: boolean, flute?: string): number {
  if (!(isCorrugated && d >= 1.5)) return CAD_STANDARDS.GLUE_FLAP_DEFAULT_WIDTH_MM;
  const chosen = flute && (FLUTE_TYPES as readonly string[]).includes(flute) ? (flute as FluteType) : fluteForBoard(d).flute;
  return glueFlapWidthForFlute(chosen);
}
