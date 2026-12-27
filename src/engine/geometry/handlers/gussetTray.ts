/**
 * Gusset tray: his library entry EVF41081 (58173), drawn from its own net.
 *
 * The net is a double-walled tray with mitered corner gussets. Measured off the drawing at A 280 B 200 H 40: the blank
 * is 479.00 x 399.00 and the bands run 20.00 | 39.50 | 40.00 | 280.00 | 40.00 | 39.50 | 20.00 across, the same down
 * with 200.00 in the middle. Three things in the drawing are easy to lose, and all three are carried by the master
 * because they are HIS segments rather than ours:
 *   1. the corner gussets are mitered: a 45 degree V cut at each corner, meeting 30.00 in from both panel lines;
 *   2. the 20.00 edge flaps are chamfered 7.50 mm at their root - a feature nothing else in our library draws;
 *   3. the gusset throat carries the same 0.50 board offset the raised-back corner does.
 *
 * WHAT MOVES AND WHAT DOES NOT: A and B drive the base cell, H drives both wall cells, and the cell one board inside
 * them is H - 0.50, measured rather than typed twice. The 20.00 lip keeps the value it was drawn at, because it is a
 * closure feature and not a box dimension - the same rule the reference masters follow.
 */
import type { ComputedDieLine, DieLineParams, LinearDimension, PanelInfo } from '../../../types/dieline';
import type { BoxGeometryRegistry } from '../boxRegistry';
import { buildFromMaster, masterFrame, type MasterParams } from '../pdfMaster';
import { DieLineContext, fmtCm, pt } from '../sharedContext';
import { REF_41081, REF_41081_PARAMS } from '../masters/ref_41081';

/** The drawn lip, in mm. It is the 20.00 band in his file, and it stays that value as the box resizes. */
const LIP = REF_41081_PARAMS.LIP;
/** One board between the outer wall cell and the cell inside it - measured 40.00 against 39.50 at H 40. */
const BOARD = REF_41081_PARAMS.H - REF_41081_PARAMS.H2;

export function buildGussetTray(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  /**
   * THE LIP IS THE FLOOR, AND IT IS A REFUSAL, NOT A CLAMP (main, 2026-12-19 00:15).
   *
   * The 20.00 mm lip wraps the outside of the wall. Below H 20 the lip is longer than the wall it wraps and hangs past
   * the base edge, so the box cannot close: that is a real limit of the shape, and it is bigger than the other two
   * candidates (the inner wall cell H - 0.50 only needs H > 0.50). The shared context floors H at 15 for every family,
   * which sits BELOW the lip - so between 15 and 20 the app was quietly drawing a wall shorter than its own lip.
   * Refusing is the honest answer: a field that holds a value nobody typed is the defect he keeps catching.
   */
  if (raw.H < LIP) {
    throw new Error(
      `gusset tray: H ${Number(raw.H).toFixed(2)} mm is shorter than the ${LIP.toFixed(2)} mm lip that wraps the wall, ` +
      `so the lip would hang past the base edge and the box would not close. The smallest H this shape can be made at is ${LIP.toFixed(2)} mm.`
    );
  }
  const p: MasterParams = {
    ...REF_41081_PARAMS,
    A: ctx.A,
    B: ctx.B,
    H: ctx.H,
    H2: Math.max(0, ctx.H - BOARD),
    LIP,
  };
  const built = buildFromMaster(REF_41081, p);
  for (const path of built.paths) ctx.paths.push(path);
  const { xs, ys } = masterFrame(REF_41081, p);
  const panels: PanelInfo[] = [
    { index: 0, label: `Base (${p.A.toFixed(0)}×${p.B.toFixed(0)})`, role: 'open', x0: xs[3], x1: xs[4], width: p.A },
  ];
  const dim = (x1: number, y1: number, x2: number, y2: number, label: string, o: 'horizontal' | 'vertical'): LinearDimension =>
    ({ p1: pt(x1, y1), p2: pt(x2, y2), offset: 0, orientation: o, textOrientation: o, label });
  const dims: LinearDimension[] = [
    dim(xs[3], ys[3], xs[4], ys[3], `${fmtCm(p.A)}`, 'horizontal'),
    dim(xs[3], ys[3], xs[3], ys[4], `${fmtCm(p.B)}`, 'vertical'),
  ];
  return ctx.finalizeResult(panels, dims);
}

export function registerGussetTray(registry: BoxGeometryRegistry<DieLineContext>): void {
  registry.register('gusset-tray', { family: 'tray', label: 'Gusset Tray (double wall)' }, buildGussetTray);
}
