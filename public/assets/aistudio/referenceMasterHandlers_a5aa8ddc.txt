/**
 * The two burger types that came from his own drawings rather than from our builder.
 *
 *   Burger Box, Arched Front   his 21042800, added as a type of its own (Mido, Dec 12, approved and named).
 *   Burger Box, Wave Edge      his 21042906, added as a type of its own (Mido, Dec 12: add the third, it was new
 *                               too). Its two faces are not equal - 110.00 and 106.00 - so only the base is a field.
 *   Burger Box, Hook & Window  his 21062004, added as a type of its own (Mido, Dec 12, his choice of the two
 *                               options put to him). It was pointed at the side-slot lock first and he said that
 *                               is not the box: its right panel carries a hook with a slot, and no entry in the
 *                               catalogue draws that construction (searched, measured, C-020). Front-hook-lock is
 *                               left exactly as it was: fixing it would change every box drawn from it and would
 *                               still leave his left lock - the hinged 20 x 17 window - undrawn (C-021).
 *
 * Both work the same way, and it is the rule the register already carries: the box's own dimensions move, the
 * closure features do not. The reference's crease cells are the frame (pdfMaster.ts); A and B drive the cells
 * that are the box's face, and every cell that belongs to a lock, a tuck or a spine keeps the millimetre value it
 * was drawn at. That is deliberate: the tuck, the lock strips and the spine in his drawing are one matched set,
 * so moving one of them alone would make a box that no longer closes. A different depth is a new reference from
 * him, or a matched rescale we measure before it is offered, not a number typed into this template.
 */
import type { ComputedDieLine, DieLineParams, LinearDimension, PanelInfo } from '../../../types/dieline';
import type { BoxGeometryRegistry } from '../boxRegistry';
import { buildFromMaster, masterFrame, type MasterParams, type MasterTemplate } from '../pdfMaster';
import { DieLineContext, fmtCm, pt } from '../sharedContext';
import { REF_21062004, REF_21062004_PARAMS } from '../masters/ref_21062004';
import { REF_21042800, REF_21042800_PARAMS } from '../masters/ref_21042800';
import { REF_21042906, REF_21042906_PARAMS } from '../masters/ref_21042906';

/** What a reference template needs to become a box type: its frame, its drawn values, and how it is labelled. */
interface ReferenceSpec {
  master: MasterTemplate;
  reference: MasterParams;
  /** The drawn values with the box's own dimensions substituted. */
  paramsOf: (raw: DieLineParams, ctx: DieLineContext) => MasterParams;
  panelsOf: (p: MasterParams) => PanelInfo[];
  dimsOf: (p: MasterParams) => LinearDimension[];
}

function buildFromReference(ctx: DieLineContext, raw: DieLineParams, spec: ReferenceSpec): ComputedDieLine {
  const p = spec.paramsOf(raw, ctx);
  const built = buildFromMaster(spec.master, p);
  for (const path of built.paths) ctx.paths.push(path);
  return ctx.finalizeResult(spec.panelsOf(p), spec.dimsOf(p));
}

const dim = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  label: string,
  orientation: 'horizontal' | 'vertical'
): LinearDimension => ({
  p1: pt(x1, y1),
  p2: pt(x2, y2),
  offset: 0,
  orientation,
  textOrientation: orientation,
  label,
});

// ---------------------------------------------------------------------------------------------------------------
// His 21062004 - the side-slot lock clamshell. Cells across: 12 edge | 27 lock slot | 10 fold | face A |
// 10 | 25 | 35 spine | face A | 47 tuck. Bands down: 46 flap | B | 46 flap.
// ---------------------------------------------------------------------------------------------------------------
const REF1_SPEC: ReferenceSpec = {
  master: REF_21062004,
  reference: REF_21062004_PARAMS,
  paramsOf: (_raw, ctx) => ({ ...REF_21062004_PARAMS, A: ctx.A, B: ctx.B }),
  panelsOf: (p) => {
    const { xs } = masterFrame(REF_21062004, p);
    return [
      { index: 0, label: `Base (${p.A.toFixed(0)}×${p.B.toFixed(0)})`, role: 'open', x0: xs[3], x1: xs[4], width: p.A },
      { index: 1, label: `Spine (${(p.S1 + p.S2 + p.S3).toFixed(0)}, fixed)`, role: 'dust', x0: xs[4], x1: xs[7], width: p.S1 + p.S2 + p.S3 },
      { index: 2, label: `Lid (${p.A.toFixed(0)}×${p.B.toFixed(0)})`, role: 'lid', x0: xs[7], x1: xs[8], width: p.A },
    ];
  },
  dimsOf: (p) => {
    const { xs, ys } = masterFrame(REF_21062004, p);
    return [
      dim(xs[3], ys[1] * 0.5, xs[4], ys[1] * 0.5, `(A) ${fmtCm(p.A)}`, 'horizontal'),
      dim(xs[3] + p.A * 0.25, 0, xs[3] + p.A * 0.25, ys[2], `(B) ${fmtCm(p.B)}`, 'vertical'),
      dim(xs[4], ys[1] * 0.85, xs[7], ys[1] * 0.85, `(spine, fixed) ${fmtCm(p.S1 + p.S2 + p.S3)}`, 'horizontal'),
    ];
  },
};

export function buildBurgerHookWindow(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  return buildFromReference(ctx, raw, REF1_SPEC);
}

// ---------------------------------------------------------------------------------------------------------------
// His 21042800 - the arched front. Cells across: 54 side flap | face A | 54 side flap.
// Bands down: 87 flap | face B | 45.5 | 46 spine | face B | 47.5 flap.
// ---------------------------------------------------------------------------------------------------------------
const REF2_SPEC: ReferenceSpec = {
  master: REF_21042800,
  reference: REF_21042800_PARAMS,
  paramsOf: (_raw, ctx) => ({ ...REF_21042800_PARAMS, A: ctx.A, B: ctx.B }),
  panelsOf: (p) => {
    const { xs } = masterFrame(REF_21042800, p);
    return [
      { index: 0, label: `Base (${p.A.toFixed(0)}×${p.B.toFixed(0)})`, role: 'open', x0: xs[1], x1: xs[2], width: p.A },
      { index: 1, label: `Spine (${(p.M1 + p.M2).toFixed(1)}, fixed)`, role: 'dust', x0: xs[1], x1: xs[2], width: p.A },
      { index: 2, label: `Lid (${p.A.toFixed(0)}×${p.B.toFixed(0)})`, role: 'lid', x0: xs[1], x1: xs[2], width: p.A },
    ];
  },
  dimsOf: (p) => {
    const { xs, ys } = masterFrame(REF_21042800, p);
    return [
      dim(xs[1], (ys[1] + ys[2]) * 0.5, xs[2], (ys[1] + ys[2]) * 0.5, `(A) ${fmtCm(p.A)}`, 'horizontal'),
      dim(xs[1] + p.A * 0.3, ys[1], xs[1] + p.A * 0.3, ys[2], `(B) ${fmtCm(p.B)}`, 'vertical'),
      dim(xs[1] + p.A * 0.7, ys[2], xs[1] + p.A * 0.7, ys[3], `(spine, fixed) ${fmtCm(p.M1)}`, 'vertical'),
    ];
  },
};

/**
 * THE FOLD PLAN FOR HIS 21042800 (burger-arched-front), written 2026-12-24 from the drawing's own panels.
 *
 * Before this the family had no plan at all (`foldPlanByCrease` absent), so the rig derived one: eleven hinges, every
 * one +89.5 with one sign for all of them, and six bottom dust flaps with no hinge - and then presented the box as
 * closed. Measured in that pose the wall's lock and the lid's opening sat 187.10 mm apart with a 0.00 height
 * difference: the flap had folded onto the far side of the box.
 *
 * Each entry names the two panels it joins by a point inside each of them; the coordinates are a check on the match,
 * not the key (raisedBackTray.ts carries the same rule and the reason for it).
 *
 * Angles come from what each panel IS, not from one number for everything:
 *   front wall off the base        90     (it stands up)
 *   first spine wall off the base  90     (it stands up)
 *   second spine wall              180    (it folds back down, making the spine double)
 *   lid off the second wall        180    (it comes over the top)
 *   lid flap off the lid           -90    (it comes down the front, outside the wall)
 *   dust flaps, +y side            90     (up, inside)
 *   dust flaps, -y side           -90     (down, inside)
 *
 * THE EIGHT DIAGONAL CORNER CREASES ARE NOT IN THIS PLAN. Their role is not settled from the drawing - they may be
 * corner folds of the dust flaps or part of the arched front - so they are recorded as UNKNOWN and left out rather
 * than given the default 89.5 that was the whole defect.
 */
const ARCHED_FRONT_FOLD_PLAN: Array<{ x1: number; y1: number; x2: number; y2: number; angleDeg: number; a?: [number, number]; b?: [number, number] }> = (() => {
  const plan: Array<{ x1: number; y1: number; x2: number; y2: number; angleDeg: number; a?: [number, number]; b?: [number, number] }> = [];
  const midY = 115.5;
  // THE PLAN DESCRIBES THE CREASES THE NET ACTUALLY HAS (2026-12-24). The first version drew the five wall boundaries as
  // full-height lines (y 0..231) and each dust-flap root as a 40 mm segment centred on a panel, while the net's creases
  // run only between the panel edges (y 54..177) and the flap roots run the whole panel width. Fifteen entries therefore
  // disagreed with the creases they named, and the builder reported each one as a plan-mismatch. The coordinates below
  // are the measured crease endpoints; the angle of every face is unchanged by this edit and was verified face by face.
  // walls, down the blank: his creases at x 87, 209.95, 255.50, 301.50, 424.50
  const vertical: Array<[number, number, number, number, number]> = [
    [87.0, 176.95, 87.0, 54.05, 90],
    [209.95, 177.0, 209.95, 54.0, 90],
    // 5 -> 6 is NOT a fold: faces 5 (45.5 mm) and 6 (46 mm) are one back wall of H = 91.5 mm split by a crease, so the
    // panel continues straight up. Measured: at 180 the wall doubles back and the whole lid chain zigzags, leaving the
    // lock and the opening 160.07 mm apart; at 0 they are 15.95 mm apart (tools/_archedAngleSweep.ts, 26 combinations).
    [255.5, 187.0, 255.5, 44.0, 0],
    [301.5, 176.95, 301.5, 54.05, 90],
    [424.5, 176.95, 424.5, 54.05, 90],
  ];
  for (const [x1, y1, x2, y2, angleDeg] of vertical) {
    plan.push({ x1, y1, x2, y2, angleDeg, a: [x1 - 20, midY], b: [x1 + 20, midY] });
  }
  // THE EIGHT DIAGONAL CREASES ARE CORNER FOLDS, tested 2026-12-24: each one joins exactly two faces that share two
  // vertices with it, so they are the corner triangles of the dust flaps, not an unknown. Their angle is 90.
  // The probe points are the centroids of the two panels the crease joins (measured, `face.cx/cy`). Two of them used to
  // sit outside every panel - a probe inside a concave quad is not a probe - and those entries were dropped from the
  // panel map, so their angle only survived through the coordinate match.
  const corners: Array<[number, number, number, number, [number, number], [number, number]]> = [
    [83.05, 177.88, 41.55, 186.99, [62, 200], [74, 212]], [212.93, 177.64, 255.5, 187.0, [233.31, 115.5], [232.29, 194.28]],
    [255.5, 187.0, 298.52, 177.65, [277, 193], [289, 205]], [471.95, 186.99, 427.48, 177.65, [446.37, 115.5], [447.47, 194.18]],
    [83.05, 53.12, 41.55, 44.01, [62, 30], [74, 18]], [212.93, 53.36, 255.5, 44.0, [233.31, 115.5], [232.29, 36.72]],
    [255.5, 44.0, 298.52, 53.35, [277.92, 115.5], [278.94, 36.74]], [471.95, 44.01, 427.48, 53.35, [446.37, 115.5], [447.47, 36.82]],
  ];
  for (const [x1, y1, x2, y2, a, b] of corners) {
    plan.push({ x1, y1, x2, y2, angleDeg: 90, a, b });
  }
  // dust-flap roots: the horizontal creases at y 177 and y 54, each running the full width of the panel it belongs to
  // (measured, not a 40 mm segment in the middle of it). +y roots fold 90, -y roots fold -90.
  const roots: Array<[number, number, number, number, number, number, number]> = [
    [87.0, 176.95, 209.95, 177.0, 148, 115.5, 90],
    [301.5, 176.95, 424.5, 176.95, 363, 115.5, 90],
    [87.0, 54.05, 209.95, 54.0, 148, 115.5, -90],
    [301.5, 54.05, 424.5, 54.05, 363, 115.5, -90],
  ];
  for (const [x1, y1, x2, y2, px, py, angleDeg] of roots) {
    plan.push({ x1, y1, x2, y2, angleDeg, a: [px, py], b: [px, py + (angleDeg > 0 ? 84.5 : -85.5)] });
  }
  return plan;
})();

export function buildBurgerArchedFront(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const out: any = buildFromReference(ctx, raw, REF2_SPEC);
  out.resolved = { ...(out.resolved ?? {}), foldPlanByCrease: ARCHED_FRONT_FOLD_PLAN };
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// His 21042906 - the wave edge. Cells across: 52.02 flap | face A | 36.00 | 36.00 | lid 106.00 | 39.00 flap.
// Bands down: 49.00 | 5.00 | B | 5.00 | 49.00. His two faces are NOT equal - 110.00 and 106.00, a 4.00 mm lid
// allowance of his own - so only the base face is a field; the lid keeps the value he drew. Inventing a rule that
// ties them would be a change he did not ask for (C-022).
// ---------------------------------------------------------------------------------------------------------------
const REF3_SPEC: ReferenceSpec = {
  master: REF_21042906,
  reference: REF_21042906_PARAMS,
  // A only. Measured: his four 20.45 mm wave arcs are drawn ACROSS the 110.00 band, so a longer band changes the
  // chord between their ends while the radius stays his - at B+30 the arc end is 2.96 mm off its own circle, and at
  // A+90 B+120 it is 12.20 mm off. The only way to keep B a field is to let the radius grow with the band, and his
  // radii are the wave (C-022: no change of any kind). So B is not a field on this template, and it is hidden with
  // the reason written under it rather than shown as a control that would either lie or stretch his curve.
  paramsOf: (_raw, ctx) => ({ ...REF_21042906_PARAMS, A: ctx.A }),
  panelsOf: (p) => {
    const { xs } = masterFrame(REF_21042906, p);
    return [
      { index: 0, label: `Base (${p.A.toFixed(0)}×${p.B.toFixed(0)})`, role: 'open', x0: xs[1], x1: xs[2], width: p.A },
      { index: 1, label: `Spine (${(p.S1 + p.S2).toFixed(0)}, fixed)`, role: 'dust', x0: xs[2], x1: xs[4], width: p.S1 + p.S2 },
      { index: 2, label: `Lid (${p.L1.toFixed(0)}×${p.B.toFixed(0)}, fixed)`, role: 'lid', x0: xs[4], x1: xs[5], width: p.L1 },
    ];
  },
  dimsOf: (p) => {
    const { xs, ys } = masterFrame(REF_21042906, p);
    return [
      dim(xs[1], (ys[2] + ys[3]) * 0.5, xs[2], (ys[2] + ys[3]) * 0.5, `(A) ${fmtCm(p.A)}`, 'horizontal'),
      dim(xs[1] + p.A * 0.25, ys[2], xs[1] + p.A * 0.25, ys[3], `(B) ${fmtCm(p.B)}`, 'vertical'),
      dim(xs[2], (ys[2] + ys[3]) * 0.5, xs[4], (ys[2] + ys[3]) * 0.5, `(spine, fixed) ${fmtCm(p.S1 + p.S2)}`, 'horizontal'),
    ];
  },
};

export function buildBurgerWaveEdge(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  return buildFromReference(ctx, raw, REF3_SPEC);
}

export function registerReferenceMasterHandlers(registry: BoxGeometryRegistry<DieLineContext>): void {
  registry.register(
    'burger-arched-front',
    { family: 'burger', label: 'Burger Box, Arched Front' },
    buildBurgerArchedFront
  );
  registry.register(
    'burger-hook-window',
    { family: 'burger', label: 'Burger Box, Hook & Window' },
    buildBurgerHookWindow
  );
}
