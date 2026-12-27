/**
 * Feature-level validation rules.
 *
 * A rule belongs to the FEATURE, not to the box. Every family that has a tuck end
 * inherits the tuck-end rule; a family whose geometry genuinely differs carries a
 * written exception with its reason, and nothing else does. Bounds are expressions
 * over the parameters, never literals we picked.
 *
 * source: 'G' geometry (computable from the shape), 'M' machine (sheet / paper),
 *         'C' chosen by us with no geometry behind it - the field says which.
 *
 * 2026-12-09: every literal that used to sit in a rule was checked against that test.
 * The RSC flap floor is B/2 and nothing else; the 6 mm and 10 mm floors that used to
 * disagree with it are gone. A machine minimum flap height is his to set and arrives
 * through machineLimits (default 0 = off).
 */
import { DieLineParams } from '../../types/dieline';
import { FEATURES } from '../../config/paramRegistry.generated';
import { getMachineLimits } from '../../config/machineLimits';
import { CAD_STANDARDS } from '../../config/cadStandards';
import { B1402_612 } from './bufferWallProfiles';
import { tableBoundsFor } from './tableBounds';

export type BoundSource = 'G' | 'M' | 'C' | 'E'; // E = from Mido's EngView parameter table

/** The group a parameter sits in, mirroring his own table's column. It is what makes a bound legible. */
export type BoundGroup = 'Main' | 'Panel' | 'Flap' | 'Tongue' | 'Lock' | 'Cut' | 'Hole';

// The snap-lock family's own numbers, read the same way the engine reads them, so a bound and the drawing can never
// disagree about what the field's value means.
const halfMM = (v: number) => Math.round(v * 2) / 2;
const snapExtOf = (p: DieLineParams) => Math.max(0, p.snapLockExt);
const snapTongueWidthOf = (p: DieLineParams) =>
  Math.max(8, Math.min(p.A - 8, p.snapTongueWidthAuto ? halfMM(p.A * 0.48) : p.snapTongueWidth));
const snapShoulder = (p: DieLineParams) => Math.max(4, (p.A - snapTongueWidthOf(p)) * 0.5);
const snapRelief = (p: DieLineParams) => {
  const on = p.snap45CornersAuto !== false ? p.d > 0.5 + 1e-6 : !!p.snap45Corners;
  const raw = p.snap45SizeAuto !== false ? Math.max(1.5, halfMM(2 * p.d)) : Math.max(0.5, p.snap45Size ?? 3);
  return on ? Math.min(12, raw) : 0;
};

export interface FeatureBound {
  min?: number;
  max?: number;
  source: BoundSource;
  /** Shown to the user when a value is refused. Plain words, no formula. */
  why: string;
  /** Per-side reasons when one field carries a floor from one rule and a ceiling from another. */
  whyMin?: string;
  whyMax?: string;
  sourceMin?: BoundSource;
  sourceMax?: BoundSource;
  /** Which group of his table the parameter belongs to. */
  group?: BoundGroup;
  /** false = this field has no bound, and that is a stated state, not a blank. */
  stated?: boolean;
  /** Why there is no bound: 'nothing in the geometry or the machine restricts this', or 'not worked out yet'. */
  noBoundReason?: string;
  /** refuse = out of range is stopped; warn = out of range is kept and the consequence stated. */
  tier?: 'refuse' | 'warn';
}

/**
 * Sheet bound is per job, not a constant: it follows the stock selected for the job
 * and the orientation the blank is laid in. 72x102 is manual-only. With no stock
 * selected the sheet bound is unset and the field says so.
 */
export const SHEET_BOUND_UNSET = true;

/**
 * The group every rule's parameter sits in, as his own table groups them. One table rather than a field on each rule,
 * so a rule cannot be added without a group by accident: a missing entry is caught by the relevance check.
 */
export const FEATURE_RULE_GROUPS: Record<string, BoundGroup> = {
  'rsc-flap-height': 'Flap',
  'rsc-slot-gap': 'Flap',
  'glue-flap-width': 'Panel',
  'tuck-end-height': 'Flap',
  'snap-lock-tongue-drop': 'Tongue',
  'snap-lock-tongue-width': 'Tongue',
  'snap-lock-corner-radius': 'Lock',
  'snap-lock-relief-size': 'Lock',
  'buffer-wall-lip': 'Flap',
  'buffer-wall-lip-612': 'Flap',
  'buffer-wall-lip-height': 'Flap',
  'buffer-wall-chamfer': 'Flap',
  'tray-lid-allowance': 'Panel',
  'notch-taper-depth': 'Flap',
  'notch-flap-depth': 'Flap',
  'notch-panel-share': 'Panel',
  'notch-taper-width': 'Flap',
  'raised-back-gusset': 'Flap',
};

export interface RuleCtx {
  blankW?: number;
  /** Resolved RSC flap height, the number the drawing actually uses. */
  sfh?: number;
}

export interface FeatureRule {
  /** The group the parameter belongs to, as Mido's own table groups them. */
  group?: BoundGroup;
  /** refuse = out of range is stopped; warn = out of range is kept and the consequence stated. */
  tier?: 'refuse' | 'warn';
  min?: (p: DieLineParams, ctx: RuleCtx) => number | undefined;
  max?: (p: DieLineParams, ctx: RuleCtx) => number | undefined;
  source: BoundSource | ((p: DieLineParams, ctx: RuleCtx) => BoundSource);
  why: string;
  /**
   * When the floor sits above the ceiling, this sentence says so at the field and the build goes on.
   * For a rule whose two numbers were read off a table row that may not describe this family at this size:
   * stopping the build would put our mapping of the row in charge of his drawing.
   */
  conflictAsNote?: string;
}

/** Board thickness the engine works with: 0.5 mm board, or the flute thickness. */
const boardThickness = (p: DieLineParams): number =>
  p.isCorrugated
    ? Math.min(
        getMachineLimits().maxBoardThicknessMM,
        Math.max(1.5, Number(p.corrugatedThickness ?? 1.5))
      )
    : 0.5;

/** Glue-lap compensation, the engine's own GLC: the board thickness unless a value is set. */
const glueLapComp = (p: DieLineParams): number => {
  const d = boardThickness(p);
  const raw = Number(p.GLC ?? 0.5);
  return raw === 0.5 && d > 0.5 ? d : raw;
};

/** Width of the panel the glue flap lands on: P4 = max(10, B - GLC), straight from the engine. */
const landingPanelWidth = (p: DieLineParams): number => Math.max(10, p.B - glueLapComp(p));

/** The geometry floor on an RSC flap: the two flaps meet at the centre seam. */
const rscFlapGeometryFloor = (p: DieLineParams): number => p.B / 2;

/** The verifier's own dieboard floor for a knife point, and the formula value that lands on it as measured. */
const NOTCH_TIP_DEG = 26;
const NOTCH_TIP_FORMULA_DEG = 27.5;
const notchHalfTan = (): number => Math.tan(((NOTCH_TIP_FORMULA_DEG / 2) * Math.PI) / 180);
const notchStep = (p: DieLineParams): number => Math.max(0.1, Number(p.basicFlapStep ?? 0.5));
/** Deepest notch drop whose tip still stands at the safe angle for the notch width the field holds. */
const notchDropMax = (p: DieLineParams): number => {
  const dx = Math.max(0.1, Number(p.DxT1 ?? 1.5));
  const st = notchStep(p);
  return Math.max(st, Math.floor((dx / notchHalfTan() + 1e-9) / st) * st);
};
/** Narrowest notch width whose tip still stands at the safe angle for the drop the field holds. */
const notchWidthMin = (p: DieLineParams): number => {
  const dy = Math.max(0.1, Number(p.DyT1 ?? 4));
  const st = notchStep(p);
  return Math.max(0.5, Math.ceil((dy * notchHalfTan() - 1e-9) / st) * st);
};
/** The flap's own cap on the notch: the handler never cuts deeper than 40% of the flap height. */
const notchFlapCap = (p: DieLineParams, ctx: RuleCtx): number => {
  const sfh =
    ctx.sfh ??
    (p.rscFlapAuto === false ? Number(p.FH) : undefined) ??
    p.B / 2;
  const st = notchStep(p);
  return Math.max(st, Math.floor((Math.max(0, sfh * 0.4) + 1e-9) / st) * st);
};

/** The panel share the taper may take: the handler cuts at most 15% of the panel width out of each corner. */
const notchWidthMax = (p: DieLineParams): number => {
  const narrowest = Math.min(Number(p.A ?? 0), Math.max(10, Number(p.B ?? 0) - glueLapComp(p)));
  const st = notchStep(p);
  return Math.max(0.5, Math.floor((narrowest * 0.15 + 1e-9) / st) * st);
};

/** The notch is only drawn on a basic carton with a tapered-flap closure; elsewhere these fields move nothing. */
export const taperedNotchDrawn = (p: DieLineParams): boolean =>
  String(p.boxType) === 'basic' &&
  (String((p as any).basicTopClosure ?? '') === 'tapered-flaps' ||
    String((p as any).basicBottomClosure ?? '') === 'tapered-flaps');

export const FEATURE_RULES: Record<string, FeatureRule> = {
  // RSC end flaps: the two flaps have to meet at the centre seam, so each flap has
  // to reach half the width. This is a FLOOR, not a ceiling: a shorter flap leaves
  // the open seam he reported, a longer one overlaps, which is normal. B / 2 is
  // also the number Auto already sets. There is no upper bound from this feature.
  // A machine minimum flap height is a separate, his-to-set limit (default off); when
  // it is set higher than B/2 it becomes the floor and the reason says it is the machine.
  'rsc-flap-height': {
    min: (p) => Math.max(rscFlapGeometryFloor(p), getMachineLimits().minFlapHeightMM),
    source: (p) =>
      getMachineLimits().minFlapHeightMM > rscFlapGeometryFloor(p) ? 'M' : 'G',
    why: 'the two end flaps meet at the centre seam, so the flap height cannot be under half the width',
  },
  // ---------------------------------------------------------------------------
  // Tapered V-notch (basic, tapered-flaps closure). The notch is two straight taper legs meeting at one point, so
  // the tip angle is 2 atan(DxT / DyT). Below 26 degrees the verifier says the rule tip pinches and the 18 mm
  // dieboard can break out there, and it is the FIELD that has to stop the value: the handler's own
  // min(dyT, rscFlapH * 0.4) clamp used to swallow a deeper notch silently, so the field showed one number and the
  // drawing used another.
  //
  // The formula is exact for an ideal V. Measured against the app's own verifier (tools/_notchFormula.ts, Dec 11)
  // the reported angle sits 3-5% under it, because the legs are trimmed by the flap step. So the bound holds the
  // FORMULA at 27.5 degrees, which is 26 degrees as measured, and rounds inward to the field's own 0.5 mm step so
  // the ceiling is a number the field can actually hold.
  'notch-taper-depth': {
    min: () => 1,
    max: (p) => notchDropMax(p),
    // 'C' and not 'G': the 26 degrees the ceiling is derived from is a constant of ours, and so is the 27.5 the formula
    // uses, and neither carries a source. The geometry does say that a notch is two legs meeting at a point - that part
    // is real - but the angle at which the rule tip pinches is our number, so the bound is ours and says so.
    source: 'C',
    why: 'the notch is two taper legs meeting at a point, and at this depth they close below the 26 degrees we hold as the pinch limit for an 18 mm dieboard; the angle is ours, not a number his drawing states',
  },
  // The other half of the same question, and the one the handler's clamp was really hiding: the notch is cut out of
  // the flap, and past 40% of the flap height it eats the shoulder the flap folds on. Without this the angle bound
  // alone would let a wide notch reach 20 mm on a field while the drawing stopped at 14.
  'notch-flap-depth': {
    max: (p, ctx) => notchFlapCap(p, ctx),
    source: 'G',
    why: 'the notch is cut out of the flap, so past 40% of the flap height it takes the shoulder the flap folds on',
  },
  // The width's other limit, and the handler's second silent clamp: min(dxT, w * 0.15). The 15% is ours, not
  // geometry, so this rule is sourced 'C' and says so: past it the flap corner has no shoulder left to fold on.
  'notch-panel-share': {
    max: (p) => notchWidthMax(p),
    source: 'C',
    why: 'the taper is cut out of the panel corner, and we hold it to 15% of the narrowest panel width, past which the flap has no shoulder left to fold on',
  },
  // ---------------------------------------------------------------------------
  // Raised-back tray, corner gusset (his FH row). His table states the floor and the ceiling and our drawing already
  // sizes the gusset from this parameter, so this is the first bound in the layer whose numbers are his, not ours.
  //   floor: H + UL * LSC + 1  - the gusset starts above the back and leaves a board thickness plus 1 mm
  //   ceiling: W / 2           - half the depth, which is where his table stops it
  // Nothing here is derived by us: both ends are his numbers, and the note says so at the field.
  // ---------------------------------------------------------------------------
  // 'raised-back-height' IS GONE, 2026-12-16, both ends. It held min 40 and max 40 with the reason "the corner flaps
  // have only been measured at H 40, so nothing is drawn at any other height". That reason was disproved by
  // measurement: with the handler's own size guard out, the drawing closes at 16 sizes from 30x30x30 to 600x400x300
  // (largest open end 0.00 mm, tools/_rbt.ts), because the 5.00 corner tab is a constant of his corner component and
  // not a function of the box. A bound whose reason has been disproved comes off, and it comes off at both ends: the
  // same measurement that kills the ceiling kills the floor. Physical protection is unchanged and lives where it
  // always did - the handler still refuses a size it cannot draw.
  'raised-back-gusset': {
    // THE TABLE'S TWO ENDS REACH THE GATE (2026-12-24). This entry carried no min and no max, on the 2026-12-16 ruling that
    // his own table is the definition and tableBoundsFor resolves it. The SIDEBAR read the table, so the field went red - but
    // boundFor returned nothing and collectBoundViolations never saw a limit, so the build gate stopped a short gusset only
    // through a geometry failure and never named his numbers: measured at H 40, FH 41 (floor 41.50) gave bound 0 and five
    // geometry failures. Both readers now come through the same table, so the field and the gate cannot disagree.
    min: (p: any) => tableBoundsFor(String(p.boxType), p).get('FH')?.min,
    max: (p: any) => tableBoundsFor(String(p.boxType), p).get('FH')?.max,
    // NO BOUND OF ITS OWN HERE, BY RULING (2026-12-16). This entry used to carry min = H and max = B, while his own table
    // (RAISED_BACK_TABLE, resolved by tableBoundsFor) gives min = H+UL*LSC+1 and max = W/2. Two definitions of one
    // field meant the same drawing was judged by a different ceiling depending on which path read it: at the
    // family's defaults, 41.5 to 100 from his row against 40 to 200 from ours. His row is the definition - it was
    // settled against his own EVF41041 rows - so the competing numbers are deleted rather than kept as a fallback,
    // because a fallback that disagrees is how one field gets two answers. The check still runs: it now resolves
    // through the table, and the message quotes his expressions.
    source: 'E',
    why: 'his own table states both ends for this field (min H+UL*LSC+1, max W/2) and this entry resolves them through tableBoundsFor, so the field and the build gate read the same two numbers; where the floor is above the ceiling no value fits and the refusal names both',
  },
  'notch-taper-width': {
    min: (p) => notchWidthMin(p),
    source: 'G',
    why: 'the notch is two taper legs meeting at a point; at this width they close below 26 degrees at the drop you have, where the rule tip pinches and the 18 mm dieboard can break out',
  },
  // The glue flap runs down the edge of the first panel and lands on the panel
  // opposite it, whose width is B less the glue-lap compensation. A flap wider than
  // that panel overhangs the box. This is his own case: a 40 mm flap on a 30 mm box.
  // The sheet bound is a separate question and stays unset.
  // ---------------------------------------------------------------------------
  // Snap Lock (1-2-3) bottom. Four typed fields whose limits were silent clamps in the handler. Every one of them
  // is measured as drawn by snap-lock alone (tools/ruleRelevance.ts, Dec 10), so no other family can inherit them.
  // ---------------------------------------------------------------------------

  'snap-lock-tongue-drop': {
    // SNT: the flap body is B/2 deep and the far wall's inner face sits d inside B, so the tongue must stop 1 mm
    // short of it. No lower bound: 0 is accepted and warns at the field, not here (Mido, Dec 10).
    max: (p) => p.B * 0.5 - p.d - 1,
    source: 'G',
    group: 'Tongue',
    tier: 'refuse',
    why: 'the flap is half the box depth, and its tongue has to stop 1 mm short of the far wall',
  },
  'snap-lock-tongue-width': {
    // SLW: the shoulders either side carry the corner slot, whose radius is capped at (shoulder - relief) * 0.65,
    // so the shoulder minus the relief must stay above 0.77 mm.
    min: () => 8,
    max: (p) => p.A - 2 * snapRelief(p) - 1.5,
    source: 'G',
    group: 'Tongue',
    tier: 'refuse',
    why: 'the tongue has to leave a shoulder either side for the corner slot, so it cannot take the whole panel',
  },
  'snap-lock-corner-radius': {
    max: (p) => Math.min(snapExtOf(p) * 0.85, (snapShoulder(p) - snapRelief(p)) * 0.65),
    min: () => 0.5,
    source: 'G',
    group: 'Lock',
    tier: 'refuse',
    why: 'the corner curve cannot be bigger than the slot it sits in, or it eats the lock',
  },
  'snap-lock-relief-size': {
    max: (p) => Math.min(p.A * 0.12, p.B * 0.5 * 0.35),
    min: () => 0,
    source: 'G',
    group: 'Lock',
    tier: 'refuse',
    why: 'the relief cannot take more than a tenth of the panel, or the corner loses its material',
  },
  'glue-flap-width': {
    max: (p) => landingPanelWidth(p),
    source: 'G',
    why: 'the glue flap lands on the panel opposite it, so it cannot be wider than that panel',
  },
  // The tuck flap folds down the front panel of the box: it is measured from the lid
  // crease out to its free edge, and that free edge has to land on the panel it covers.
  // Longer than the panel and it runs past the bottom edge - the fold model degenerates
  // at 260 mm on a 180 mm box. Whether the slit offset should be added on top is not
  // established, so this bound is the plain panel height.
  'tuck-end-height': {
    max: (p) => p.H,
    source: 'G',
    why: 'the tuck flap folds down the front panel, so it cannot be longer than that panel is tall',
  },
  // RSC slot gap: the engine draws halfGap = min(gap / 2, flapHeight * 0.35), so a gap
  // wider than 0.7 of the flap height changes nothing - the notch has already taken the
  // whole flap. Left alone the field reads as live and does nothing.
  'rsc-slot-gap': {
    max: (_p, ctx) => (ctx.sfh !== undefined && ctx.sfh > 0 ? 0.7 * ctx.sfh : undefined),
    // 'C' and not 'G': the geometry says a slot cannot be wider than the flap it is cut from, but the 70 percent is a
    // ratio we chose. Labelling it geometry made a number of ours look like one his drawing states.
    source: 'C',
    why: 'the slot is cut out of the flap, so it cannot open wider than the flap height; we hold it to 70 percent of that height, which is our ratio and not his',
  },
  // 2-Piece Tray & Lid lid allowance: the oversize is split over two sides, so half of
  // it is the gap on each side. Once that gap passes the tray wall height the lid no
  // longer overlaps the wall it is meant to grip, and the pair stops being a box.
  // The old ceiling here was a flat 20 mm we picked; this replaces it.
  // Mido, 2026-12-21: "the lid is two pieces and always larger than the base". So this field carries a floor, not a
  // ceiling: the lid has to clear the base walls by one board thickness on each side, which is 2 x d of allowance.
  // The number is geometry (two walls, two thicknesses); the direction is his instruction.
  //
  // REMOVED on the user's instruction, 2026-12-21: a ceiling of 2 x H here, which carried source 'G' and said the
  // allowance stops overlapping the wall past twice the tray height. It refused a lid larger than the base, which is
  // the opposite of what he says a lid is. Removing a bound we had attributed to the drawing is his decision, not
  // ours, so it is recorded here instead of being dropped silently.
  //
  // NO CEILING until he names the maximum overhang above the 2 x board clearance. Asked, not yet answered: a ceiling
  // invented now would refuse a lid he considers correct.
  'tray-lid-allowance': {
    // One bound, and which side it sits on follows the choice, never both at once. Outside: the lid is larger, so the
    // allowance has a floor of 2 x board. Inside: the lid is smaller, so the same clearance is a ceiling of -2 x board
    // and there is no floor - a lid can go as far inside as the base allows.
    min: (p) => ((p as any).trayLidFit === 'inside' ? undefined : 2 * Number(p.d ?? 0.5)),
    max: (p) => ((p as any).trayLidFit === 'inside' ? -2 * Number(p.d ?? 0.5) : undefined),
    source: 'G',
    why: 'his rule (2026-12-21): the lid is a separate piece and sits either outside the base (larger by at least 2 x board) or inside it (smaller by at least 2 x board); the choice decides which side the limit applies to',
  },
  // The crash-lock relief gap had a 6 mm maximum here until 2026-12-09. Its reason was measured and real:
  // the vertical cut at x = A - gap ran up to the flap edge and crossed the 45 degree diagonal fold from
  // 6 mm up. The drawing is now repaired - the cut stops on the fold and the leg drops clear of it by the
  // knife clearance - so crossings are 0 at every gap measured to 18 mm, and the maximum is gone rather
  // than replaced with another number. What is left is said at the field: above about 11 mm on a default
  // display box the fold's end stops meeting the relief (sharedContext sets that note).

  // B14.02.00.00 self-locking buffer-wall tray, solved from its own geometry rather than fitted to
  // measurements. Each wall's lip ends in a chamfer Lc = min(L, n/2 - 1 - P), where P = 0.49 H and n is the
  // length of the wall the lip sits on - B for the side walls, A for the end walls. When P reaches
  // n/2 - 1 the chamfer collapses and the lip's crease at u = P + F lands on the outline's cut edge: the
  // score sits on the trim line, the knife takes the fold away, and the wing arrives with no fold.
  // The bound is the H at which the chamfer would shrink below the smallest one the catalog already draws
  // (CAD_STANDARDS.BUFFER_WALL_MIN_LIP_CHAMFER_MM, 1.414 mm). Three numbers, all from the drawing: 0.49
  // (the profile), the 1 mm the chamfer clamp keeps back, and that chamfer floor. The verifier's 0.20 mm
  // collinearity tolerance stays in the verifier: it detects the fault, it does not size the relief.
  // Measured against the verifier, which fails later because it only objects once the chamfer is under
  // 0.20 mm: B 70 bound 66.50 against a first fail at 69.0; B 150 bound 148.13 against 151.0; B 200 bound
  // 199.15 against 202.0; B 300 with A 200 the same 199.15, because the end wall binds first there
  // (min(A, B) = 200), which is why the fourth measured point did not track B. No fitted curve.
  // The lip ceiling that used to be a silent Math.min in the handler. 0.9 x H is what the drawing already did; it
  // is stated now instead of applied.
  'buffer-wall-lip-height': {
    max: (p) => 0.9 * Math.max(8, p.H),
    source: 'G',
    why: 'the lip is chamfered from both ends and needs the room on the short sides; past 0.9 x H the two chamfers meet',
  },
  // OURS, not his: his table states no bound on TPH. The chamfer is cut from both ends of the side panel, so the
  // lip cannot exceed half the shortest side less 1 mm and the buffer band. This is the truncation the drawing used
  // to apply silently through Lc = max(0, min(L, n/2 - 1 - P)).
  'buffer-wall-chamfer': {
    max: (p) => {
      const h = Math.max(8, p.H);
      const band = typeof (p as any).bufferWallBW === 'number' && (p as any).bufferWallBW > 0 ? (p as any).bufferWallBW : 0.49 * h;
      const c = Math.min(Math.max(30, p.A), Math.max(30, p.B)) / 2 - 1 - band;
      // Same clamp as the table row this rule states: a ceiling at or below zero would refuse 0 as well, and 0
      // (no chamfer) is the one value the geometry always allows.
      return c > 0 ? c : 0;
    },
    // 'C' and not 'G': the note above and this reason both say ours, not his, and the label contradicted them. A
    // source label that points at a rule his drawing does not state is worse than no label - a reviewer trusts it.
    source: 'C',
    // A KNOWN UNATTACHED BOUND (main, 2026-12-16). It stays declared and unenforced: deleting it loses the statement
    // of our own truncation, and attaching it to a field invents a meaning - the only candidate, the buffer lip height,
    // already carries a rule of its own, and two bounds of different provenance on one field is how a clean-looking
    // table ends up contradicting itself. Declaring it does neither.
    why: 'ours, not his: the lip chamfer runs from both ends of the side panel, so the lip cannot pass half the shortest side less 1 mm and the buffer band. KNOWN UNATTACHED BOUND: it computes a real ceiling and no field reads it, so no drawing can be refused by it',
  },
  'buffer-wall-lip': {
    // Only this family has the lip: the rule reads the drawing's own profile, so it must not be handed to a
    // box that has no lip to collapse.
    max: (p) =>
      p.boxType === 'top-b140200'
        ? (Math.min(p.A, p.B) / 2 - 1 - CAD_STANDARDS.BUFFER_WALL_MIN_LIP_CHAMFER_MM) / 0.49
        : undefined,
    source: 'G',
    why: "at this height the wing's fold lands on the cut edge and the fold would be cut away, so the height stops where the lip still has a chamfer",
  },
  // B14.02.00.00.d (612) carries the same wall lip with no chamfer on it: a plain strip that runs along the wall
  // between two identical insets, li = 0.52 H from each end on the side walls (whose length is B) and s = 0.46 H
  // on the end walls (length A). Its width is n - 2 * inset * H, so it closes up at H = n / (2 * inset); there the
  // two ends of its outer cut edge meet on one line, the verifier reports the duplicate knife, and past that the
  // outline crosses itself. The bound stops one board thickness short of that, because a strip thinner than the
  // board cannot be cut and stripped - below it the lip is not a lip.
  // Both fractions are read from B1402_612, the profile the drawing uses, so this cannot drift from the shape.
  // Measured, bisected to 0.05 mm, against the verifier (which only objects once the strip is under its own
  // 0.20 mm collinearity tolerance, so it fails a little later than this bound): see the table in
  // tools/checks/b1402dHeightBound.check.ts, which fails if the two ever disagree.
  'buffer-wall-lip-612': {
    max: (p) => {
      if (p.boxType !== 'top-b140200d') return undefined;
      // The drawing clamps A and B at 30 mm, so the bound measures the walls the drawing actually builds.
      const W = Math.max(30, p.A);
      const D = Math.max(30, p.B);
      const floor = boardThickness(p);
      return Math.min(
        (W - floor) / (2 * B1402_612.endStrip),
        (D - floor) / (2 * B1402_612.sideLipIn)
      );
    },
    source: 'G',
    why: 'the lip at each end of a wall closes up at this height: the two ends of its cut edge meet on one line and the knife would be cut twice',
  },
};

/** Retired 2026-12-09: the repair made the crossing this bound guarded against impossible. */
/**
 * STAGED, NOT ENFORCED. The snap-lock bounds from tools/DESIGN-bounds-2026-12-10.md, held outside FEATURE_RULES
 * until each one is measured by tools/ruleRelevance.ts and listed in FEATURE_RULE_FAMILIES. The relevance check
 * refuses a rule that speaks for every box type without proof, and that check is right: these must not be applied
 * to a box that does not draw a snap-lock bottom. Nothing reads this table yet.
 */
/**
 * STAGED, NOT ENFORCED, and each for its own reason.
 *
 * SLH (hook drop): the engine derives it every build, `max(4, min(total - 5, shoulderW))`, so there is no field
 * holding a number for a bound to guard. If it ever becomes typed, its limits are already the derivation.
 *
 * SLA (hook angle): the field carries 50 to 82 as plain min/max today and the resolver clamps to the same range,
 * so field and drawing agree. It is a chosen pair, not derived, and it gets a stated bound only when someone can
 * say why those two numbers; the design's 15 to 85 would let the field accept a value the drawing then changes.
 */
export const SNAP_BOUND_RULES_PENDING: Record<string, FeatureRule> = {
  'snap-lock-hook-drop': {
    min: () => 4,
    max: (p) => p.B * 0.5 + snapExtOf(p) - 5,
    source: 'G',
    group: 'Lock',
    tier: 'refuse',
    why: 'the hook tip stops 5 mm short of the tongue tip, so the folded tip lands on the slot corner',
  },
  'snap-lock-hook-angle': {
    min: () => 15,
    max: () => 85,
    source: 'C',
    group: 'Lock',
    tier: 'refuse',
    why: 'chosen, not derived: outside this the hook either cannot undercut or jams, and we have not worked out which',
  },
};


export const CRASH_RELIEF_MAX_GAP = 6;
export const FAMILY_FEATURES: Record<string, string[]> = {
  'simple-carton': ['rsc-flap-height', 'rsc-slot-gap'],
  'tuck-end': ['glue-flap-width', 'tuck-end-height'],
  'crash-lock': ['glue-flap-width'],
  'snap-lock': ['glue-flap-width'],
  'seal-end': ['glue-flap-width'],
  'basic': ['glue-flap-width'],
  'tray-4-with-lid': ['tray-lid-allowance'],
  'tray-6-double-lid': ['tray-lid-allowance'],
  'top-b140200': ['buffer-wall-lip'],
};

/**
 * Which families each rule may speak for, measured from the drawing rather than kept by hand.
 *
 * `tools/ruleRelevance.ts` perturbs one parameter at a time on every registered type and hashes the geometry: a
 * family is listed here only if its drawing moves when that parameter changes, so the box really has the feature.
 * `tools/checks/ruleFamilyRelevance.check.ts` re-runs that measurement on every build and fails when this table
 * and the drawings disagree in either direction, so a new family cannot quietly inherit a rule about a feature it
 * does not draw, and cannot quietly lose one it does.
 *
 * Two things the measurement settled on Dec 10 that the hand-kept list had wrong:
 *   - glue-flap-width does not apply to ANY tray: no tray's glue flap width comes from GL (tray-4-glued,
 *     tray-6-glued, tray-6-double-lid and burger-clamshell-glued draw theirs from their own values, so GL moves
 *     nothing). It was being checked on every tray anyway.
 *   - tray-lid-allowance was listed for tray-6-double-lid, which ignores it completely, and was missing from
 *     tray-6-glued, tray-6-locked and tray-2pc-rollover, which all draw with it.
 */
export const FEATURE_RULE_FAMILIES: Record<string, string[]> = {
  'rsc-flap-height': ['simple-carton'],
  'rsc-slot-gap': ['simple-carton'],
  'glue-flap-width': [
    'paper-cup',
    'fries-packet',
    'display-box',
    'sleeve-tray',
    'crash-lock',
    'tuck-end',
    'snap-lock',
    'seal-end',
    'simple-carton',
    'basic',
  ],
  'tuck-end-height': ['display-box', 'crash-lock', 'tuck-end', 'snap-lock'],
  // 'tray-6-locked' is a handler family that is NOT in the picker catalogue but IS in the geometry registry, so it is
  // reachable by boxType and its limits still apply. tray-6-double-lid is the obvious guess for a typo and it is
  // wrong: measured by tools/checks/paramLiveness.check.ts, trayLidAllowance moves the drawing on tray-4-with-lid,
  // tray-6-glued and tray-2pc-rollover and moves nothing on tray-6-double-lid. So the four below stand.
  'tray-lid-allowance': ['tray-4-with-lid', 'tray-6-glued', 'tray-6-locked', 'tray-2pc-rollover'],
  // Measured Dec 10 by tools/ruleRelevance.ts: perturbing each of these parameters moves the drawing on
  // snap-lock and on nothing else.
  'snap-lock-tongue-drop': ['snap-lock'],
  'snap-lock-tongue-width': ['snap-lock'],
  'snap-lock-corner-radius': ['snap-lock'],
  'snap-lock-relief-size': ['snap-lock'],
  'buffer-wall-lip': ['top-b140200'],
  'buffer-wall-lip-612': ['top-b140200d'],
  'buffer-wall-lip-height': ['top-b140200', 'top-b140200d'],
  'buffer-wall-chamfer': ['top-b140200', 'top-b140200d'],
  // The tapered V-notch is drawn on the basic carton only, and only when a closure is tapered-flaps; the check in
  // collectBoundViolations guards the closure, so the rule does not fire on a basic carton without the notch.
  'notch-taper-depth': ['basic'],
  'notch-flap-depth': ['basic'],
  'notch-panel-share': ['basic'],
  'raised-back-gusset': ['raised-back-tray'],
  'notch-taper-width': ['basic'],
};

/**
 * Families a rule applies to that the measurement cannot see, each with its reason. Only types with no geometry of
 * their own belong here: an imported drawing has no preset to perturb, and the RSC flap floor still has to hold on
 * one once it is mapped to a tube.
 */
export const FEATURE_RULE_EXTRA_FAMILIES: Record<string, string[]> = {
  'rsc-flap-height': ['custom-imported'],
  'rsc-slot-gap': ['custom-imported'],
};

/** Whether a rule about this feature may speak for this box at all. */
export function featureAppliesToFamily(feature: string, boxType: string): boolean {
  const fam = String(boxType);
  if (FEATURE_RULE_FAMILIES[feature]?.includes(fam)) return true;
  return Boolean(FEATURE_RULE_EXTRA_FAMILIES[feature]?.includes(fam));
}

/** Written exceptions, each with its reason. Nothing overrides a rule silently. */
export const FEATURE_EXCEPTIONS: Record<string, Record<string, Partial<FeatureRule>>> = {};

export function boundFor(
  feature: string,
  p: DieLineParams,
  ctx: RuleCtx = {}
): FeatureBound | undefined {
  const base = FEATURE_RULES[feature];
  if (!base) return undefined;
  // A rule about a feature the box does not draw is not a limit on that box. Asking here rather than at each call
  // site is what stops the field from showing a bound the build would ignore, and the reverse.
  if (!featureAppliesToFamily(feature, String(p.boxType))) return undefined;
  const fam = String(p.boxType);
  const ex = FEATURE_EXCEPTIONS[fam]?.[feature];
  const rule = ex ? { ...base, ...ex } : base;
  return {
    min: rule.min ? rule.min(p, ctx) : undefined,
    max: rule.max ? rule.max(p, ctx) : undefined,
    source: typeof rule.source === 'function' ? rule.source(p, ctx) : rule.source,
    why: rule.why,
    group: rule.group ?? FEATURE_RULE_GROUPS[feature],
    tier: rule.tier ?? 'refuse',
    stated: true,
  };
}

/**
 * Every feature bound the current parameters sit outside of.
 *
 * The fields refuse an out-of-range value as it is typed, so this exists for the values
 * that arrive without a keystroke: an import, a preset, an Auto toggle, a project file.
 * A non-empty list stops the build (PDF, DXF, Draw) and says which field and which limit.
 */
export interface BoundViolation {
  /** Field the value belongs to, as the sidebar names it. */
  label: string;
  code: string;
  paramKey: string;
  value: number;
  which: 'min' | 'max';
  limit: number;
  source: BoundSource;
  why: string;
  /** Set when the field's floor sits above its ceiling: no value fits, and both numbers have to be said. */
  conflict?: { min: number; max: number };
}

/** The one ceiling the Notch Drop field shows: the angle rule and the flap's own cap, whichever is tighter. */
export function notchDropBound(p: DieLineParams, ctx: RuleCtx = {}): FeatureBound | undefined {
  const angle = boundFor(FEATURES.notchTaperDepth, p, ctx);
  const flap = boundFor(FEATURES.notchFlapDepth, p, ctx);
  if (!angle) return flap;
  if (!flap) return angle;
  const cap = flap.max ?? Infinity;
  if (cap < (angle.max ?? Infinity)) return { ...angle, max: cap, why: flap.why, whyMax: flap.why, sourceMax: flap.source };
  return { ...angle, whyMax: angle.why, whyMin: angle.why };
}

/** The one ceiling the Notch Width field shows: the angle rule's floor and the panel share, whichever binds. */
export function notchWidthBound(p: DieLineParams, ctx: RuleCtx = {}): FeatureBound | undefined {
  const angle = boundFor(FEATURES.notchTaperWidth, p, ctx);
  const share = boundFor(FEATURES.notchPanelShare, p, ctx);
  if (!angle) return share;
  if (!share) return angle;
  const cap = share.max ?? Infinity;
  if (cap < (angle.max ?? Infinity))
    return { ...angle, max: cap, why: angle.why, whyMin: angle.why, whyMax: share.why, sourceMax: share.source };
  return { ...angle, whyMin: angle.why, whyMax: angle.why };
}

export function collectBoundViolations(
  p: DieLineParams,
  ctx: RuleCtx = {}
): BoundViolation[] {
  const out: BoundViolation[] = [];
  const check = (
    feature: string,
    label: string,
    code: string,
    paramKey: string,
    value: number | undefined,
    ruleCtx: RuleCtx = {}
  ) => {
    if (value === undefined || !Number.isFinite(value)) return;
    const b = boundFor(feature, p, ruleCtx);
    if (!b) return;
    // A floor above a ceiling is not "over the maximum": no value in the field fits, so both numbers are named once
    // rather than the value being reported against whichever side it happens to miss.
    if (b.min !== undefined && b.max !== undefined && b.min > b.max + 1e-9) {
      // A rule that carries a conflict note says it at the field and lets the drawing build.
      if (FEATURE_RULES[feature]?.conflictAsNote) return;
      out.push({
        label,
        code,
        paramKey,
        value,
        which: 'max',
        limit: b.max,
        source: b.source,
        why: b.why,
        conflict: { min: b.min, max: b.max },
      });
      return;
    }
    if (b.min !== undefined && value < b.min - 1e-9) {
      out.push({ label, code, paramKey, value, which: 'min', limit: b.min, source: b.source, why: b.why });
    } else if (b.max !== undefined && value > b.max + 1e-9) {
      out.push({ label, code, paramKey, value, which: 'max', limit: b.max, source: b.source, why: b.why });
    }
  };

  // Every rule below is gated by featureAppliesToFamily inside boundFor, from the table measured off the drawings.
  // Before that, each rule spoke for every box type: the RSC flap floor reported a 75 mm minimum on a tray at
  // B 150, and the glue flap ceiling was checked on trays that do not draw a glue flap from GL at all.
  // Auto is checked on the number the drawing actually uses; a typed value is checked as typed,
  // because the field holds his number even when the resolver floors the geometry above it.
  check(
    'rsc-flap-height',
    'Flap Height',
    'SFH',
    'FH',
    p.rscFlapAuto ? ctx.sfh ?? p.FH : p.FH,
    ctx
  );
  check('rsc-slot-gap', 'Slot Gap', 'Slot', 'SW', p.SW, { sfh: ctx.sfh });
  check('tuck-end-height', 'Tuck Height', 'TEH', 'TEH', p.TEH);
  // The notch angle is a property of the pair (DxT, DyT), so both fields are checked, and only when the notch is
  // actually drawn: on a basic carton with no tapered closure these two numbers move nothing.
  // Checked on the number the drawing actually uses: with nothing typed the engine takes his table's own 1.5 x H.
  check(
    'raised-back-gusset',
    'Gusset',
    'FH',
    'raisedBackGussetLength',
    p.raisedBackGussetLength ?? 1.5 * Number(p.H ?? 0)
  );
  if (taperedNotchDrawn(p)) {
    check('notch-taper-width', 'Notch Width', 'DxT', 'DxT1', p.DxT1);
    check('notch-panel-share', 'Notch Width', 'DxT', 'DxT1', p.DxT1);
    check('notch-taper-depth', 'Notch Drop', 'DyT', 'DyT1', p.DyT1);
    check('notch-flap-depth', 'Notch Drop', 'DyT', 'DyT1', p.DyT1, ctx);
  }
  check('glue-flap-width', 'Flap Width', 'GL', 'GL', p.GL);
  // The relief gap has no feature bound any more: the crossing it guarded against was repaired in the
  // drawing, and a wide gap is drawn as typed with the floating fold end said at the field instead.
  check('buffer-wall-lip', 'Height', 'H', 'H', p.H);
  check('buffer-wall-lip-612', 'Height', 'H', 'H', p.H);
  check(
    'tray-lid-allowance',
    'Lid Allowance',
    'ALid',
    'trayLidAllowance',
    p.trayLidAllowanceAuto ? undefined : p.trayLidAllowance
  );

  // Board thickness: a stock limit, not a feature rule. The engine clamps the geometry to
  // it, so a value above it has to be reported here rather than silently flattened.
  const limits = getMachineLimits();
  const d = Number(p.d ?? 0.5);
  if (Number.isFinite(d) && d > limits.maxBoardThicknessMM + 1e-9) {
    out.push({
      label: 'Board Thickness',
      code: 'd',
      paramKey: 'd',
      value: d,
      which: 'max',
      limit: limits.maxBoardThicknessMM,
      source: 'M',
      why: 'that is this build\'s software default for the thickest board, not a machine fact - set your own in Machine limits',
    });
  }

  return out;
}

/**
 * The family's own stated limit on H, whichever rule carries it: one of the two buffer-wall profiles. Used where a
 * family arrives with a height it did not choose - switching family from the package-type dropdown carries the
 * previous box's H - so the caller can ask whether that height is even drawable. The raised-back tray no longer has a
 * stated limit: its 16-size measurement removed it (2026-12-16).
 */
export function heightBoundForFamily(p: DieLineParams, ctx: RuleCtx = {}): FeatureBound | undefined {
  return boundFor(FEATURES.bufferWallLip, p, ctx) ?? boundFor(FEATURES.bufferWallLip-612, p, ctx);
}

/**
 * The note a field shows when its rule's floor sits above its ceiling and the rule asks for a note instead of a
 * refusal. Wording carries the numbers so it stays true at every size, and it blames our reading of his row rather
 * than his row: his library is the reference, and a table read onto the wrong family is the likelier fault.
 */
export function boundConflictNote(
  feature: string,
  p: DieLineParams,
  ctx: RuleCtx = {}
): string | undefined {
  const rule = FEATURE_RULES[feature];
  if (!rule?.conflictAsNote) return undefined;
  const b = boundFor(feature, p, ctx);
  if (!b || b.min === undefined || b.max === undefined || b.min <= b.max + 1e-9) return undefined;
  const min = Number(b.min.toFixed(2));
  const max = Number(b.max.toFixed(2));
  return `${rule.conflictAsNote}: it asks at least ${min} mm and allows at most ${max} mm, so no value satisfies both. The drawing uses the number in this field, and the geometry check stops a gusset that breaks the outline.`;
}
