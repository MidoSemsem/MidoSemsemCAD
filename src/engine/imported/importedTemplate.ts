/**
 * The imported template: his net, rebuilt parametrically through the family layer, wired into the app's import path.
 *
 * `buildExactCustomImportedParams` used to hand the app the file's raw paths, which is why an imported file could only
 * be scaled. This module answers with a net built from the family layer instead: the family is placed from his net's band
 * structure and confirmed by his own drawn extent, the family's own corner is dropped by name, and his corner treatment is
 * placed at the driven blank's four corners. When anything in that chain fails, it returns null and the caller keeps the
 * raw paths - and says so, because a silent fallback is the failure mode this whole night was about.
 */
import type { PolyPath, DieLineFeature } from '../../types/dieline';
import { computeDieLine, DEFAULT_PARAMS } from '../dielineGeometry';
import { placeFamily, type NetAxes } from './familyLayer';
import { cornerTreatments, HIS_CORNER_STEP_MM } from './importedCorner';

export interface ImportedTemplateResult {
  paths: PolyPath[];
  family: string;
  bandScore: number;
  orientation: 'same' | 'swapped';
  droppedCorner: number;
  cornerSegments: number;
  /** Corner segments not drawn because they lay along a fold, and the tolerance used. */
  cornerOnFold?: number;
  /** Crease ends shortened by one step where they met a base corner, so a fold never runs under a cut. */
  creasesTrimmed?: number;
  /** Which low-wall stack the placement used, so any reader that redraws the net draws the same one. */
  heightRule?: 'ph1' | 'h';
  cornerFoldTolMM?: number;
  /** The placement, carried so a later drive rebuilds the same family the same way round. */
  known: KnownPlacement;
}

const cluster = (vals: number[], tol: number) => {
  const s = [...vals].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of s) if (!out.length || Math.abs(v - out[out.length - 1]) > tol) out.push(v);
  return out;
};

/** Build the net the app should draw for an imported file, or null when the chain cannot be completed. */
/** A placement already established at import, so a driven rebuild does not re-gate the extent against a file it no longer is. */
export interface KnownPlacement {
  family: string;
  orientation: 'same' | 'swapped';
  x0: number;
  y0: number;
}

/**
 * WHY NO BUILDER WAS USED, KEPT SO THE SCREEN CAN SAY IT (main, 2026-12-18 20:39: "state it, do not do it silently").
 *
 * The importer falls back to exact-and-locked when no family reproduces the drawing, and until now the reason was thrown
 * away: the panel said "came from a file, a stretch not a rebuild" without ever saying that a builder had been tried and
 * refused. A refusal that is not shown is indistinguishable from a feature that was never attempted.
 */
let lastPlacementRefusal: string | null = null;
export const lastImportedPlacementRefusal = () => lastPlacementRefusal;

export const buildImportedTemplate = (
  rawPaths: Array<{ type: string; segments: Array<{ p1: { x: number; y: number }; p2: { x: number; y: number } }> }>,
  at: { L: number; W: number; H: number; baseL?: number; baseW?: number; baseH?: number },
  drawn: { width: number; height: number },
  known?: KnownPlacement | null,
  /**
   * Family parameters the caller states for this entry, passed straight to the family builder. Used for the library
   * entries whose own drawing puts the corner's inner cut one caliper in from the family's line: his own work keeps the
   * family default, an imported catalogue entry carries its record's offset (main, 2026-12-18 19:00).
   */
  familyParams?: Record<string, unknown>
): ImportedTemplateResult | null => {
  if (!at.L || !at.W || !at.H || !drawn.width || !drawn.height) return null;
  const drawnSegs = rawPaths.filter((p) => /cut|creas/i.test(String(p.type)));
  const creases = rawPaths.filter((p) => /creas/i.test(String(p.type)));
  const xs = drawnSegs.flatMap((p) => p.segments.flatMap((s) => [s.p1.x, s.p2.x]));
  const ys = drawnSegs.flatMap((p) => p.segments.flatMap((s) => [s.p1.y, s.p2.y]));
  if (!xs.length) return null;
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const axes: NetAxes = {
    width: Math.max(...xs) - x0,
    height: Math.max(...ys) - y0,
    x: cluster(creases.flatMap((p) => p.segments.filter((s) => Math.abs(s.p2.x - s.p1.x) < 0.01).map((s) => s.p1.x - x0)), 0.4),
    y: cluster(creases.flatMap((p) => p.segments.filter((s) => Math.abs(s.p2.y - s.p1.y) < 0.01).map((s) => s.p1.y - y0)), 0.4),
  };
  let placed = known
    ? { placed: { family: known.family, bandScore: 0, orientation: known.orientation, ours: [0, 0] as [number, number], his: [0, 0] as [number, number], extentAgrees: true } }
    : placeFamily(axes, at, drawn);
  /**
   * THE ENTRY'S OWN NUMBERS DECIDE THE LOW-WALL STACK (main, 2026-12-18 20:32, EVF41041a).
   *
   * Our raised-back family stacks the low wall as H1 then PH1; entry EVF41041a's drawing stacks it as H then PH, one
   * board more on that side, so our net comes out 2.00 mm short and the extent gate refuses the entry outright. The
   * family now carries both rules, and which one an entry uses is decided by which reproduces the entry's own drawn
   * extent - not by its name and not by its code.
   */
  let usedHeightRule: 'ph1' | 'h' = 'ph1';
  if (!placed.placed) {
    // ONLY the family whose rule this is: the other families ignore the parameter, and letting them compete would
    // swap in a different shape whose extent happens to agree.
    const retry: any = placeFamily(axes, at, drawn, ['raised-back-tray'], { ...(familyParams ?? {}), raisedBackHeightRule: 'h' });
    if (retry.placed && retry.placed.family === 'raised-back-tray') { placed = retry; usedHeightRule = 'h'; }
  }
  if (!placed.placed) {
    lastPlacementRefusal = (placed as any).refusal ?? 'no family could be built at this triple';
    return null;
  }
  lastPlacementRefusal = null;
  // A FAMILY THAT REFUSES THIS SIZE SPEAKS TO THE PANEL (main, 2026-12-19 00:15). The gusset tray refuses an H shorter
  // than the 20.00 mm lip that wraps its wall. That refusal is a throw from the family builder, and before this guard it
  // left the import with no sentence at all - the screen showed the generic "came from a file" note while the real
  // reason (make the box taller, or the lip smaller) was known and discarded. Caught here so the reason reaches
  // `placementRefusal`, which is what the sidebar reads: the raw drawing still opens, exact and locked, and says why.
  let g: any;
  try {
    g = computeDieLine({ ...DEFAULT_PARAMS, ...(familyParams ?? {}), ...(usedHeightRule === 'h' ? { raisedBackHeightRule: 'h' } : {}), boxType: placed.placed.family as never, A: at.L, B: at.W, H: at.H, showDimensions: false } as any);
  } catch (e) {
    lastPlacementRefusal = String((e as any)?.message ?? e).trim() || 'the family that fits this drawing refused this size';
    return null;
  }
  /**
   * THE ENTRY'S OWN NUMBERS DECIDE THE LOW-WALL STACK (main, 2026-12-18 20:32, EVF41041a).
   *
   * Our raised-back family stacks the low wall as H1 then PH1; catalogue entry EVF41041a's drawing stacks it as H then
   * PH, one board more on that side, so our net comes out 2.00 mm short and the extent gate refuses the entry. The
   * family now carries both rules. Which one an entry uses is not decided here by name or by code: it is decided by
   * which rule reproduces the entry's own drawn extent, measured against the drawing we are importing.
   */
  if (placed.placed.family === 'raised-back-tray') {
    const ext = (q: any) => ({ w: q.bounds.maxX - q.bounds.minX, h: q.bounds.maxY - q.bounds.minY });
    const e0 = ext(g);
    const err0 = Math.abs(e0.w - drawn.width) + Math.abs(e0.h - drawn.height);
    const alt: any = computeDieLine({ ...DEFAULT_PARAMS, ...(familyParams ?? {}), boxType: placed.placed.family as never, A: at.L, B: at.W, H: at.H, raisedBackHeightRule: usedHeightRule === 'h' ? 'ph1' : 'h', showDimensions: false } as any);
    const e1 = ext(alt);
    const err1 = Math.abs(e1.w - drawn.width) + Math.abs(e1.h - drawn.height);
    if (err1 < err0 - 0.01) g = alt;
  }
  /**
   * WHEN THE FAMILY IS ALREADY HIS DRAWING, DO NOT GRAFT HIS CORNER ON TOP OF IT (main, 2026-12-19 00:00, EVF41081).
   *
   * The corner graft exists for families whose own corner is not his: raised-back drops the family's corner and lays his
   * treatment at the driven blank's four corners. A master-based family like gusset-tray already draws his corner - and
   * his four detached corner pieces - so grafting a second copy both duplicates it and PINS it at the drawn coordinates,
   * which is exactly what broke when the box grew: at H 60 the corner V points stayed at 60.00 while the panels moved,
   * and the closed-loop check found 3 of 5 loops closed.
   *
   * The test is measured, not a family name: does the family's own net at this triple already contain every cut segment
   * of the drawing? At the drawn size EVF41081 matches 36 of 36, so the family is his drawing and nothing is grafted;
   * raised-back matches 46 of 68, so the graft still runs there exactly as before.
   */
  // MEASURED AND NOT YET USED TO DECIDE ANYTHING (2026-12-19 00:00). Skipping the graft when this is true was tried and
  // REVERTED within the hour: at EVF41081's drawn size it dropped the net from five closed loops to one, because the four
  // corner pieces in that drawing come from the GRAFT, not from the master. So the corner pieces are the graft's job and
  // the defect is that the graft does not follow H - not that the graft should be skipped. The flag is kept because it is
  // the measurement that settled that, and it costs one pass over the cuts.
  const familyIsHisDrawing = (() => {
    // MEASURED AT THE DRAWN SIZE, NOT AT THE TARGET SIZE (2026-12-19 00:05). The first version of this test ran at the
    // size being built, so at H 60 it compared the grown net against a drawing made at H 40, said "not his drawing", and
    // grafted the raised-back corner onto a gusset tray - which is the defect itself. The question "does this family draw
    // his drawing" can only be asked where his drawing is: at its own triple.
    const baseL = (at as any).baseL ?? at.L, baseW = (at as any).baseW ?? at.W, baseH = (at as any).baseH ?? at.H;
    const gBase: any = (baseL === at.L && baseW === at.W && baseH === at.H)
      ? g
      : computeDieLine({ ...DEFAULT_PARAMS, ...(familyParams ?? {}), ...(usedHeightRule === 'h' ? { raisedBackHeightRule: 'h' } : {}), boxType: placed.placed.family as never, A: baseL, B: baseW, H: baseH, showDimensions: false } as any);
    const key = (x: number, y: number) => `${x.toFixed(2)},${y.toFixed(2)}`;
    const hisCuts = rawPaths.filter((q) => /cut/i.test(String(q.type))).flatMap((q) => q.segments ?? []);
    const mineCuts = (gBase.paths as any[]).filter((q) => /cut/i.test(String(q.type))).flatMap((q) => q.segments ?? []);
    if (!hisCuts.length || !mineCuts.length) return false;
    const hisPts = hisCuts.flatMap((s: any) => [s.p1, s.p2]);
    const myPts = mineCuts.flatMap((s: any) => [s.p1, s.p2]);
    const hx = Math.min(...hisPts.map((q: any) => q.x)), hy = Math.min(...hisPts.map((q: any) => q.y));
    const mx = Math.min(...myPts.map((q: any) => q.x)), my = Math.min(...myPts.map((q: any) => q.y));
    const mine = new Set<string>();
    for (const s2 of mineCuts) {
      const ax = s2.p1.x - mx, ay = s2.p1.y - my, bx = s2.p2.x - mx, by = s2.p2.y - my;
      mine.add(key(ax, ay) + '>' + key(bx, by)); mine.add(key(bx, by) + '>' + key(ax, ay));
    }
    for (const s2 of hisCuts) {
      const ax = s2.p1.x - hx, ay = s2.p1.y - hy, bx = s2.p2.x - hx, by = s2.p2.y - hy;
      if (!mine.has(key(ax, ay) + '>' + key(bx, by)) && !mine.has(key(bx, by) + '>' + key(ax, ay))) return false;
    }
    return true;
  })();
  const gw = g.bounds.maxX - g.bounds.minX, gh = g.bounds.maxY - g.bounds.minY;
  const paths: PolyPath[] = [];
  let droppedCorner = 0;
  for (const poly of g.paths) {
    const segs: any[] = [];
    for (const s of poly.segments) {
      const f: DieLineFeature | undefined = (s as any).feature ?? (poly as any).feature;
      if (f === 'corner' && !familyIsHisDrawing) { droppedCorner++; continue; }
      segs.push({ kind: 'line', type: poly.type, p1: { x: s.p1.x - g.bounds.minX, y: s.p1.y - g.bounds.minY }, p2: { x: s.p2.x - g.bounds.minX, y: s.p2.y - g.bounds.minY } });
    }
    if (segs.length) paths.push({ type: poly.type, segments: segs } as PolyPath);
  }
  // A CUT MUST NEVER RUN ALONG A FOLD (main, 2026-12-18 12:24). The corner treatment's "up the step" edge was laid
  // straight along the family's own wall crease - measured on 4C-Straight: four 40.00 mm overlaps, at x 40, x 220 and
  // y 0/200 - so the app's validator saw a cut and a crease on the same line and refused to hand out a file ("Build
  // stopped ... are the same straight line"). His own rule forbids it too: a cut along a fold cuts the wall free.
  // So a corner segment that is collinear with a crease of the net, within CORNER_FOLD_TOL_MM and overlapping it, is not
  // drawn: the crease is the one line there. The 0.50 mm step stays - that is the corner detail and it lies across the
  // fold, not along it. The count is reported so a file that loses more than four is visible.
  const CORNER_FOLD_TOL_MM = 0.05;
  const creaseLines: Array<{ a: { x: number; y: number }; b: { x: number; y: number } }> = [];
  for (const p of paths) if (p.type === 'crease') for (const s of p.segments as any[]) if (s.kind === 'line') creaseLines.push({ a: { x: s.p1.x, y: s.p1.y }, b: { x: s.p2.x, y: s.p2.y } });
  const liesAlongFold = (x1: number, y1: number, x2: number, y2: number): boolean => {
    for (const v of creaseLines) {
      const dx = v.b.x - v.a.x, dy = v.b.y - v.a.y, L = Math.hypot(dx, dy);
      if (L < 0.01) continue;
      const perp = (qx: number, qy: number) => Math.abs((qx - v.a.x) * dy - (qy - v.a.y) * dx) / L;
      if (perp(x1, y1) > CORNER_FOLD_TOL_MM || perp(x2, y2) > CORNER_FOLD_TOL_MM) continue;
      const t = (qx: number, qy: number) => ((qx - v.a.x) * dx + (qy - v.a.y) * dy) / (L * L);
      const t1 = Math.min(t(x1, y1), t(x2, y2)), t2 = Math.max(t(x1, y1), t(x2, y2));
      if (Math.min(1, t2) - Math.max(0, t1) > 0.02) return true;
    }
    return false;
  };
  // THE FOLD STOPS WHERE THE CUT STARTS (main, 2026-12-18 12:25, choice (b)). His drawing gives the half millimetre to
  // the stub and shortens the crease by one step at each end, so the fold stops before the cut begins. Ours gave it to
  // the crease and ran the stub over it, which is the other way round and is why the validator still found four 0.50 mm
  // cut-over-crease overlaps after the corner rule. This trims the imported net's crease by one step at any end that lands
  // on a base corner - the same half millimetre, read from the same `step` the corner treatment uses, so it follows the
  // board rather than being a hard-coded 0.50. The FAMILY is not touched: this happens to the net the import draws.
  const baseCorners: Array<[number, number]> = [
    [at.H, at.H],
    [gw - at.H, at.H],
    [at.H, gh - at.H],
    [gw - at.H, gh - at.H],
  ];
  let creasesTrimmed = 0;
  for (const p of paths) {
    // CUTS TOO, not only creases: the corner's 40.50 edge runs from the blank corner to the step, and the family's wall
    // CUT starts at the base corner, so the two overlap by exactly one step along one line - his file has the same
    // overlap (his own #20 (160,40)->(160,0) L40.00 against #39 (160,0)->(160,40.50) L40.50) and the app's duplicate
    // rule reports it as "the same straight line". A cut must not run along a cut any more than along a fold, so the
    // same one-step rule applies: the wall cut starts at the step, not at the base corner.
    if (p.type !== 'crease' && p.type !== 'cut') continue;
    for (const seg of p.segments as any[]) {
      if (seg.kind !== 'line') continue;
      for (const [bx, by] of baseCorners) {
        const atEnd1 = Math.abs(seg.p1.x - bx) < 0.01 && Math.abs(seg.p1.y - by) < 0.01;
        const atEnd2 = Math.abs(seg.p2.x - bx) < 0.01 && Math.abs(seg.p2.y - by) < 0.01;
        if (!atEnd1 && !atEnd2) continue;
        // ONLY WHERE A STUB ACTUALLY MEETS THE CREASE. His own file shortens the crease that runs ALONG the stub's
        // direction (x 40, 40.5..219.5) and leaves the one that crosses it full length (y 40, 40..160) - measured on
        // 4C-Straight: our first trim shortened both, which made our net 0.5 mm short at four ends his file does not
        // shorten, and the endpoint match saw it as a clean 1.000 mm difference on exactly those lines. So the test is
        // whether this crease is COLLINEAR with a stub, not merely whether it touches a base corner.
        // Our stub runs along y at every base corner ((cx,cy) -> (cx, cy±step)), so only a VERTICAL crease can lie on it.
        const creaseIsVertical = Math.abs(seg.p1.x - seg.p2.x) < 0.01;
        if (!creaseIsVertical) continue;
        const L = Math.hypot(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y);
        if (L <= HIS_CORNER_STEP_MM + 0.01) continue;
        const ux = (seg.p2.x - seg.p1.x) / L, uy = (seg.p2.y - seg.p1.y) / L;
        const s = HIS_CORNER_STEP_MM;
        if (atEnd1) seg.p1 = { x: seg.p1.x + ux * s, y: seg.p1.y + uy * s };
        else seg.p2 = { x: seg.p2.x - ux * s, y: seg.p2.y - uy * s };
        creasesTrimmed++;
      }
    }
  }
  // A CUT ENDS AT A CREASE (main, 2026-12-18 12:52). The corner's side cut runs at the step offset - x 40.50 - and the
  // family's corner chamfer crease runs from (40,40) to (80,0), so the two cross at (40.50,39.50): a blade through a
  // fold, which is exactly what his rule forbids and what the verifier reported as four failures. The rule is not a
  // tolerance: the crease IS where the cut ends. So each corner cut is cut back to the first crease crossing along its
  // length, and only the corner treatment is touched - the family's own geometry is never edited.
  const trimAtCrease = (seg: any): void => {
    const ax = seg.p1.x, ay = seg.p1.y, bx2 = seg.p2.x, by2 = seg.p2.y;
    let bestT = 1;
    for (const v of creaseLines) {
      const dx = bx2 - ax, dy = by2 - ay;
      const ex = v.b.x - v.a.x, ey = v.b.y - v.a.y;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((v.a.x - ax) * ey - (v.a.y - ay) * ex) / den;
      const u = ((v.a.x - ax) * dy - (v.a.y - ay) * dx) / den;
      if (t <= 0.001 || t >= bestT) continue;
      if (u <= 0.001 || u >= 0.999) continue;
      bestT = t;
    }
    if (bestT < 1) seg.p2 = { x: ax + (bx2 - ax) * bestT, y: ay + (by2 - ay) * bestT };
  };
  const corner = familyIsHisDrawing ? [] : cornerTreatments(gw, gh, at.H);
  let cornerOnFold = 0;
  for (const [x1, y1, x2, y2] of corner) {
    if (liesAlongFold(x1, y1, x2, y2)) { cornerOnFold++; continue; }
    const seg: any = { kind: 'line', type: 'cut', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } };
    trimAtCrease(seg);
    if (Math.hypot(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y) < 0.01) { cornerOnFold++; continue; }
    paths.push({ type: 'cut', segments: [seg] } as PolyPath);
  }
  // WHICH WAY ROUND: the extent gate in the layer compares sorted extents, so 260 x 200 and 200 x 260 both pass it.
  // His frame is ordered - his blank is drawn 200.00 wide by 260.00 tall - so the orientation is settled here, by his
  // own drawn extent in order, and the net is transposed when only the transposed one agrees with it.
  let orientation: 'same' | 'swapped' = placed.placed.orientation;
  if (!known) {
    const fits = (w: number, h: number) => Math.abs(w - drawn.width) <= 0.5 && Math.abs(h - drawn.height) <= 0.5;
    if (fits(gw, gh)) orientation = 'same';
    else if (fits(gh, gw)) orientation = 'swapped';
    else return null;
  }
  // WHICH WAY ROUND IS DECIDED BY WHICH PARAMETER THE NET'S X EXTENT CARRIES, not by the family's own ordering.
  // The family lays its LONGER side along x, so with B > A it silently swaps the axes: measured on 4C-Straight's template
  // at A=180 B=190, the built net came out 270 x 260 with the width on x and the length on y, and the transpose the
  // orientation flag asked for then put them the wrong way round - 260 x 270 against his 200 x 260. His frame puts the
  // LENGTH (A) on y and the WIDTH (B) on x, so the net must come out with B + 2H on x; if its x extent is the A one, it
  // is transposed. `orientation` is kept only as the tiebreak when A and B are equal and the extents cannot tell.
  {
    let gx0 = Infinity, gx1 = -Infinity, gy0 = Infinity, gy1 = -Infinity;
    for (const p of paths) for (const s of p.segments as any[]) {
      gx0 = Math.min(gx0, s.p1.x, s.p2.x); gx1 = Math.max(gx1, s.p1.x, s.p2.x);
      gy0 = Math.min(gy0, s.p1.y, s.p2.y); gy1 = Math.max(gy1, s.p1.y, s.p2.y);
    }
    const gx = gx1 - gx0, gy = gy1 - gy0;
    // WHICH PARAMETER LIVES ON X IS A PROPERTY OF HIS DRAWING, settled once from HIS OWN BASE SIZE, and then applied to
    // every edited size. Two rules were tried and both failed on a real file, so this one is built from what was measured:
    //   - "the orientation flag" transposed the already-swapped net whenever B > A (4C-Straight at B 190 came out 260 x 270);
    //   - "B + 2H on x" fits the plain trays but NOT raised-back-489x387, whose blank carries flaps and measures 489 x 387
    //     with A 300, B 200, H 40 - neither B + 2H nor A + 2H describes it, so an A > B test transposed it on a guess;
    //   - an aspect test alone is right for raised-back but wrong when A and B are close, which is exactly an edit.
    // So: decide from the base parameters, where his drawn extent is exact. If his drawn width equals baseW + 2H, the
    // width lives on x; if it equals baseL + 2H, the length does. Only when neither matches (a flapped family) does the
    // aspect test decide. The family lays its LONGER side on x, so the net needs transposing exactly when the parameter
    // that belongs on x is the SHORTER one.
    const baseL = at.baseL ?? at.L, baseW = at.baseW ?? at.W, baseH = at.baseH ?? at.H;
    // His drawn extent is exact AT HIS OWN SIZE, so the comparison uses his base H, not the edited one - with the edited
    // H the formula drifts (measured: H 50 gave 280 x 220 instead of 220 x 280, because 2H had grown on both sides).
    const dW = Math.abs(drawn.width - (baseW + 2 * baseH));
    const dL = Math.abs(drawn.width - (baseL + 2 * baseH));
    const aspect = (w: number, h: number) => (h > 0.01 ? w / h : 1);
    const want = aspect(drawn.width, drawn.height);
    let transpose: boolean;
    if (Math.abs(at.L - at.W) <= 0.01) transpose = orientation === 'swapped';
    else if (dW < 0.5 && dL >= 0.5) transpose = at.L > at.W + 0.01;          // width on x: transpose when the length is longer
    else if (dL < 0.5 && dW >= 0.5) transpose = at.W > at.L + 0.01;          // length on x: transpose when the width is longer
    else {
      // ASK THE FAMILY AT HIS OWN SIZE (2026-12-19 00:25). The aspect fallback below guessed which parameter lived on x
      // from the shape of the blank, and it is wrong wherever the blank carries flaps: EVF41081's blank is 479.00 x 399.00
      // for A 280, B 200, H 40, so neither B + 2H nor A + 2H describes it and the guess decided - a gusset tray whose
      // master lays A on x (ref_41081.xParams) was being judged by a rule written for the families that lay A on y.
      // What decides now is a measurement of his own drawing: build the family at HIS base triple and see which of its two
      // extents equals his drawn width. Same drawing, same size, so the answer is exact, and no convention about axes.
      const gB: any = computeDieLine({ ...DEFAULT_PARAMS, ...(familyParams ?? {}), ...(usedHeightRule === 'h' ? { raisedBackHeightRule: 'h' } : {}), boxType: placed.placed.family as never, A: baseL, B: baseW, H: baseH, showDimensions: false } as any);
      const bwx = gB.bounds.maxX - gB.bounds.minX, bhy = gB.bounds.maxY - gB.bounds.minY;
      if (Math.abs(bwx - drawn.width) <= 0.5) transpose = false;
      else if (Math.abs(bhy - drawn.width) <= 0.5) transpose = true;
      else transpose = Math.abs(Math.log(aspect(gy, gx) / want)) < Math.abs(Math.log(aspect(gx, gy) / want));
    }
    if (transpose) {
      for (const p of paths) for (const s of p.segments as any[]) {
        const a = { x: s.p1.y, y: s.p1.x }, b = { x: s.p2.y, y: s.p2.x };
        s.p1 = a; s.p2 = b;
      }
    }
  }
  for (const p of paths) for (const s of p.segments as any[]) {
    s.p1 = { x: s.p1.x + x0, y: s.p1.y + y0 };
    s.p2 = { x: s.p2.x + x0, y: s.p2.y + y0 };
  }
  return { paths, creasesTrimmed, cornerOnFold, cornerFoldTolMM: CORNER_FOLD_TOL_MM, heightRule: usedHeightRule, family: placed.placed.family, bandScore: placed.placed.bandScore, orientation, droppedCorner, cornerSegments: corner.length, known: { family: placed.placed.family, orientation, x0, y0 } };
};
