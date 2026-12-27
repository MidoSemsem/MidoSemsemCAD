/**
 * The family layer: which catalogue family is this net, and is that placement one the extent agrees with?
 *
 * It sits IN FRONT of the generators and changes nothing inside them (main, 2026-12-18). Three rules, each one measured
 * before it was written:
 *   1. Every candidate is built at the FILE'S OWN triple. A family's default signature is a different proportion from
 *      the file, so comparing against the default measures the default rather than the family (02:44).
 *   2. Each candidate is compared in BOTH orientations, because his drawings and our generators lay the same crease
 *      geometry on the other axis (4C-Straight: the same positions 40, 160 and 220, transposed). The transposition is a
 *      symmetry of the geometry, and the extent test is on the unordered pair, so allowing it is not a fudge. Which
 *      orientation won is reported.
 *   3. The layer step is folded: adjacent crease lines closer than 5 percent of the smaller panel beside them are ONE
 *      crease, because a half-millimetre channel for the board is not a panel. Relative, so it scales with the drawing.
 *   4. EXTENT IS PART OF ACCEPTANCE (02:47): a family places only when its band structure AND its extent both agree.
 *      Band structure alone placed six files the extent contradicts, one of them 1.00 and 3.00 mm out. Where they
 *      disagree the file is refused and both numbers are named.
 */
import { computeDieLine, DEFAULT_PARAMS } from '../dielineGeometry';
import { TEMPLATE_CATALOG } from '../../config/templateCatalog';

const CLUSTER_MM = 0.4;
/** DECLARED: a gap is the layer step when it is at most this fraction of the smaller panel beside it. */
export const STEP_FRACTION = 0.05;
/** The catalogue's own gate, unchanged. */
export const BAND_GATE = 0.02;
/** DECLARED: a placement's extent must agree with the drawing to this. */
export const EXTENT_TOL_MM = 0.5;

export interface NetAxes {
  /** Crease positions along x and y, in mm from the blank's own origin, already clustered. */
  x: number[];
  y: number[];
  width: number;
  height: number;
}

export interface FamilyPlacement {
  family: string;
  bandScore: number;
  orientation: 'same' | 'swapped';
  /** The family's blank at the file's triple, as an unordered pair [smaller, larger]. */
  ours: [number, number];
  /** The drawing's own extent, as an unordered pair [smaller, larger]. */
  his: [number, number];
  extentAgrees: boolean;
}

export interface PlacementResult {
  placed: FamilyPlacement | null;
  /** Every family tried, best first, with its band score - so a refusal can name what was nearest. */
  tried: Array<{ family: string; score: number; orientation: 'same' | 'swapped' }>;
  refusal: string | null;
}

const cluster = (vals: number[], tol: number) => {
  const s = [...vals].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of s) if (!out.length || Math.abs(v - out[out.length - 1]) > tol) out.push(v);
  return out;
};

/** Fold the layer step out of a list of crease positions. Returns the surviving positions and the gaps it merged. */
export const foldLayerStep = (positions: number[]): { positions: number[]; merged: number[] } => {
  const pos = [...positions];
  const merged: number[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 1; i < pos.length; i++) {
      const gap = pos[i] - pos[i - 1];
      const before = i >= 2 ? pos[i - 1] - pos[i - 2] : Infinity;
      const after = i + 1 < pos.length ? pos[i + 1] - pos[i] : Infinity;
      const smaller = Math.min(before, after);
      if (!Number.isFinite(smaller) || gap <= 0) continue;
      if (gap / smaller <= STEP_FRACTION) { merged.push(gap); pos.splice(i, 1); changed = true; break; }
    }
  }
  return { positions: pos, merged };
};

const bandsOf = (p: number[]) => p.slice(1).map((v, i) => v - p[i]);
const maxDiff = (a: number[], b: number[]) => (a.length !== b.length ? Infinity : a.length ? Math.max(...a.map((v, i) => Math.abs(v - b[i]))) : 0);

/** The band signature of a net: panel widths as fractions of the blank, layer step folded. */
export const signatureOf = (axes: NetAxes) => {
  const fx = foldLayerStep(axes.x), fy = foldLayerStep(axes.y);
  return {
    bandsX: bandsOf(fx.positions).map((v) => v / axes.width),
    bandsY: bandsOf(fy.positions).map((v) => v / axes.height),
    mergedGaps: [...fx.merged, ...fy.merged],
  };
};

/** The crease positions a family draws at a given triple, in the same form as a file's. */
export const familyAxes = (family: string, L: number, W: number, H: number, familyParams?: Record<string, unknown>): NetAxes | null => {
  let g: any;
  try {
    g = computeDieLine({ ...DEFAULT_PARAMS, ...(familyParams ?? {}), boxType: family as never, A: L, B: W, H, showDimensions: false } as any);
  } catch (e: any) {
    // A FAMILY THAT REFUSES THE SIZE HAS A REASON AND IT IS KEPT (main, 2026-12-19 00:20). This catch used to throw the
    // sentence away, so the gusset tray's "H is shorter than the lip that wraps the wall" became a silent null and the
    // user saw "no family within the band gate". A refusal that cannot be read is the same as a silent hold.
    lastFamilyRefusals.push(String(e?.message ?? e));
    return null;
  }
  const cre: any[] = [];
  for (const poly of g.paths) if (poly.type !== 'cut') for (const s of poly.segments) cre.push(s);
  return {
    width: g.bounds.maxX - g.bounds.minX,
    height: g.bounds.maxY - g.bounds.minY,
    x: cluster(cre.filter((s) => Math.abs(s.p2.x - s.p1.x) < 0.01).map((s) => s.p1.x - g.bounds.minX), CLUSTER_MM),
    y: cluster(cre.filter((s) => Math.abs(s.p2.y - s.p1.y) < 0.01).map((s) => s.p1.y - g.bounds.minY), CLUSTER_MM),
  };
};

/**
 * Place a net in the catalogue. `at` is the triple the file states; `drawn` is the drawing's own extent.
 * Nothing is chosen to fit: the orientation is reported, the band score is the module's own gate, and the extent is a
 * condition of acceptance rather than a tie-breaker.
 */
/**
 * THE REASONS FAMILIES GAVE FOR REFUSING THIS TRIPLE (main, 2026-12-19 00:20). A family can refuse a size on its own
 * geometry - the gusset tray refuses an H shorter than the lip it wraps - and that sentence is what tells the user what
 * to do next. The band gate wins the placement, so without this the useful reason never reaches the screen.
 */
let lastFamilyRefusals: string[] = [];
export const lastPlacementFamilyRefusals = () => lastFamilyRefusals;

export const placeFamily = (
  axes: NetAxes,
  at: { L: number; W: number; H: number },
  drawn: { width: number; height: number },
  families: string[] = (TEMPLATE_CATALOG as any[]).map((t) => t.id).filter((id) => id !== 'custom-imported'),
  familyParams?: Record<string, unknown>
): PlacementResult => {
  /**
   * THE EMPTY SIGNATURE IS NOT A MATCH (main, 2026-12-18 20:32).
   *
   * A drawing with no crease line at all has an empty band signature, and an empty signature scores 0.000 against every
   * family whose own signature is also empty - which is how PopCorn matched grid-insert at a perfect score. It is not a
   * match: nothing about the file's fold structure was read. Measured across the catalogue: 210 of 2721 entries carry
   * no crease line, so this is a catalogue-wide hole rather than one entry's quirk. Such an entry is reported UNRESOLVED
   * with the reason, and the caller keeps it exact and locked rather than pretending it was recognised.
   */
  if (!axes.x.length && !axes.y.length) {
    return {
      placed: null,
      tried: [],
      refusal: 'the drawing carries no crease line, so its fold structure cannot be read: unresolved rather than matched',
    };
  }
  const mine = signatureOf(axes);
  const tried: Array<{ family: string; score: number; orientation: 'same' | 'swapped' }> = [];
  /**
   * A FAMILY THAT REFUSES THE SIZE SAYS WHY (main, 2026-12-19 00:15). A family can refuse a triple on its own geometry -
   * the gusset tray refuses an H shorter than the lip it wraps - and that reason is the useful one to show, because it
   * names the limit in the shape's own terms. Without this, a family's throw became a silent "no family within the band
   * gate", which tells the user nothing and hides a real bound behind a matching failure.
   */
  const familyRefusals: string[] = [];
  lastFamilyRefusals = familyRefusals;
  familyRefusals.push(...[]);
  for (const family of families) {
    let cand;
    try {
      cand = familyAxes(family, at.L, at.W, at.H, familyParams);
    } catch (e: any) {
      familyRefusals.push(String(e?.message ?? e));
      continue;
    }
    if (!cand) continue;
    const theirs = signatureOf(cand);
    const same = maxDiff(mine.bandsX, theirs.bandsX) + maxDiff(mine.bandsY, theirs.bandsY);
    const swapped = maxDiff(mine.bandsX, theirs.bandsY) + maxDiff(mine.bandsY, theirs.bandsX);
    tried.push({ family, score: Math.min(same, swapped), orientation: swapped < same ? 'swapped' : 'same' });
  }
  tried.sort((a, b) => a.score - b.score);
  if (!tried.length) {
    return {
      placed: null,
      tried,
      refusal: familyRefusals.length
        ? familyRefusals[0]
        : 'no family could be built at this triple',
    };
  }
  const best = tried[0];
  if (!(best.score <= BAND_GATE)) {
    return { placed: null, tried, refusal: `no family within the ${BAND_GATE} band gate; nearest ${best.family} at ${best.score.toFixed(3)}` };
  }
  let b: any;
  try { b = computeDieLine({ ...DEFAULT_PARAMS, ...(familyParams ?? {}), boxType: best.family as never, A: at.L, B: at.W, H: at.H } as any).bounds; } catch (e: any) {
    return { placed: null, tried, refusal: `${best.family} threw when driven: ${e?.message ?? e}` };
  }
  const ours: [number, number] = [Math.min(b.width, b.height), Math.max(b.width, b.height)];
  const his: [number, number] = [Math.min(drawn.width, drawn.height), Math.max(drawn.width, drawn.height)];
  const extentAgrees = Math.abs(ours[0] - his[0]) <= EXTENT_TOL_MM && Math.abs(ours[1] - his[1]) <= EXTENT_TOL_MM;
  if (!extentAgrees) {
    return {
      placed: null,
      tried,
      refusal: `bands say ${best.family} (${best.score.toFixed(3)}) but its extent is ${ours[0].toFixed(2)} x ${ours[1].toFixed(2)} against his ${his[0].toFixed(2)} x ${his[1].toFixed(2)}`,
    };
  }
  return { placed: { family: best.family, bandScore: best.score, orientation: best.orientation, ours, his, extentAgrees }, tried, refusal: null };
};
