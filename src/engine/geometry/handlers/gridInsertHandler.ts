import {
  ComputedDieLine,
  DieLineParams,
  LinearDimension,
  PanelInfo,
  PolyPath,
} from '../../../types/dieline';
import { BoxGeometryRegistry } from '../boxRegistry';
import { DieLineContext, line, polylineToSegments, pt } from '../sharedContext';

/**
 * Cross-partition insert, ECMA F80.31 (corrugated equivalent: FEFCO 0900 interior fitment).
 *
 * Two families of strips, no glue and no folds: one set runs along B, the other along A, and they
 * interlock where they cross. Slot depth is H/2, slot width is board thickness + 0.2 mm, and the
 * slot pitch is the cell size. Slots come from opposite edges on the two sets so the strips drop
 * into each other.
 *
 * A slot that would land closer than 3 mm to a strip end is not cut; the crossing it was meant for
 * is reported instead, because a slot there would open the strip's end.
 */
export function buildGridInsertDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const { d, paths, warnings, finalizeResult } = ctx;

  const A = raw.A;
  const B = raw.B;
  // H is the field the sidebar shows for this family; gridH is a stored duplicate that used to win over it,
  // so typing H moved nothing (audit 2026-12-17). The field the user sees is the one that decides.
  const H = Math.max(15, raw.H ?? raw.gridH ?? 40);
  const t = Math.max(0.3, raw.gridBoardT ?? raw.d ?? d);
  const cellsA = Math.max(1, Math.min(12, Math.round(raw.gridCellsA ?? 3)));
  const cellsB = Math.max(1, Math.min(12, Math.round(raw.gridCellsB ?? 2)));
  const gap = Math.max(6, raw.gridPartGap ?? 10);

  const pitchA = A / cellsA;
  const pitchB = B / cellsB;
  // THE SLOT IS THE BOARD THICKNESS, NOT THE BOARD PLUS A CLEARANCE (Mido, through main, 2026-12-24; Addendum 64):
  // "it will run the knife to the end and go in pressed as it comes - the option you made makes more sense with
  // corrugated". Measured before this line: the slot was t + 0.2 = 0.70 and the two halves' cuts sat 0.35 = slotW/2
  // apart, i.e. drawn at half their own width. Now it is t exactly, and the halves coincide (offset zero), which is
  // Mido's rule for a feature inside one piece: the knife runs straight through.
  const slotW = Number(t.toFixed(2));
  const slotD = Number((H / 2).toFixed(2));
  const minEndGap = 3;

  const stripsV = cellsA + 1; // run along B, slot from the bottom edge at every B-strip crossing
  const stripsH = cellsB + 1; // run along A, slot from the top edge at every A-strip crossing

  // Where the crossings sit along each strip, measured from the strip's start.
  const crossingPositions = (count: number, pitch: number, span: number) => {
    const out: number[] = [];
    for (let i = 0; i < count; i++) out.push(i * pitch);
    return out.filter((x) => x <= span + 1e-6);
  };

  const slotsV = crossingPositions(stripsH, pitchB, B); // positions along a B-running strip
  const slotsH = crossingPositions(stripsV, pitchA, A); // positions along an A-running strip

  // A crossing that sits at a strip end is an OPEN NOTCH (the standard's end notch), not a slot:
  // the material from the end to the crossing is cut away. Any other slot must keep 3 mm of
  // material to the nearest strip end, or it would open the strip.
  // THE NOTCH IS MEASURED FROM THE SLOT'S OWN LINE, NOT FROM HALF A WIDTH (Mido's 0/3/5 rule, 2026-12-24): the slot is
  // one knife now, so there is no half-width to stand off by. slotW/2 was leaving 0.25 mm between the slot and the notch
  // start - a number between 0 and 3, which the rule forbids.
  const classify = (pos: number, len: number) => {
    if (pos <= minEndGap) return 'notch-start';
    if (len - pos <= minEndGap) return 'notch-end';
    return 'slot';
  };

  const plan = (positions: number[], len: number) => {
    const slots: number[] = [];
    let notchStart = false;
    let notchEnd = false;
    for (const p of positions) {
      const kind = classify(p, len);
      if (kind === 'notch-start') notchStart = true;
      else if (kind === 'notch-end') notchEnd = true;
      else slots.push(p);
    }
    return { slots, notchStart, notchEnd };
  };

  const planV = plan(slotsV, B);
  const planH = plan(slotsH, A);
  const blockedV = slotsV.filter((p) => {
    const k = classify(p, B);
    return k === 'slot' && (p - slotW / 2 < minEndGap || B - p - slotW / 2 < minEndGap);
  });
  if (blockedV.length) {
    warnings.push({
      code: 'GRID_SLOT_TOO_CLOSE_TO_END',

      messageEn: `${blockedV.length} slot(s) sat within ${minEndGap} mm of a strip end and were not cut.`,
    });
  }

  const slotsAll = (p: { slots: number[]; notchStart: boolean; notchEnd: boolean }, len: number) => {
    const all = [...p.slots];
    if (p.notchStart) all.push(0);
    if (p.notchEnd) all.push(len);
    return all.length ? all : [minEndGap];
  };

  /**
   * ONE STRIP: A CLOSED CUT OUTLINE, AND EACH SLOT AS A SINGLE KNIFE LINE.
   *
   * THE SLOT USED TO BE TWO PARALLEL CUTS 0.50 mm APART - the board thickness - and that is one knife drawn twice
   * (Mido, 2026-12-24, through main: the safe distances are 0, 3 and 5 mm; 0 means one shared knife, 3 duplex, 5
   * corrugated, and anything between them is wrong). Two cuts 0.50 apart would ask the die maker to leave 0.50 mm of
   * wood standing between two knives, which cannot be bent or seated. So the slot is now a SEPARATE path holding ONE
   * line, from the strip's edge inward, and the strip outline closes straight through where the slot used to be.
   */
  const stripPath = (
    ox: number,
    oy: number,
    len: number,
    p: { slots: number[]; notchStart: boolean; notchEnd: boolean },
    fromBottom: boolean
  ): PolyPath[] => {
    const yBase = fromBottom ? oy : oy + H;
    const depth = fromBottom ? slotD : -slotD;
    const yDeep = yBase + depth;
    const pts: ReturnType<typeof pt>[] = [];
    const firstPos = Math.min(...slotsAll(p, len));
    const lastPos = Math.max(...slotsAll(p, len));

    if (fromBottom) {
      pts.push(pt(ox, oy + H)); // top-left
      pts.push(pt(ox + len, oy + H)); // top-right
      if (p.notchEnd) {
        pts.push(pt(ox + len, yDeep), pt(ox + lastPos, yDeep), pt(ox + lastPos, yBase));
      } else {
        pts.push(pt(ox + len, yBase));
      }
      // slots are emitted as their own single-line paths below, not as a rectangle in this outline
      if (p.notchStart) {
        pts.push(pt(ox + firstPos, yBase), pt(ox + firstPos, yDeep), pt(ox, yDeep));
      } else {
        pts.push(pt(ox, yBase));
      }
    } else {
      pts.push(pt(ox, oy)); // bottom-left
      pts.push(pt(ox + len, oy)); // bottom-right
      if (p.notchEnd) {
        pts.push(pt(ox + len, yDeep), pt(ox + lastPos, yDeep), pt(ox + lastPos, yBase));
      } else {
        pts.push(pt(ox + len, yBase));
      }
      // slots are emitted as their own single-line paths below, not as a rectangle in this outline
      if (p.notchStart) {
        pts.push(pt(ox + firstPos, yBase), pt(ox + firstPos, yDeep), pt(ox, yDeep));
      } else {
        pts.push(pt(ox, yBase));
      }
    }
    // close the loop: a strip is one closed cut outline, not an open polyline
    pts.push(fromBottom ? pt(ox, oy + H) : pt(ox, oy));
    const outline: PolyPath = { type: 'cut', segments: polylineToSegments('cut', pts) };
    const slits: PolyPath[] = [...p.slots].map((sp) => ({
      type: 'cut',
      segments: [line('cut', pt(ox + sp, yBase), pt(ox + sp, yDeep))],
    }));
    return [outline, ...slits];
  };

  // Left block: the B-running strips stacked along Y, each one its own closed outline.
  let cursorY = 0;
  for (let i = 0; i < stripsV; i++) {
    paths.push(...stripPath(0, cursorY, B, planV, true));
    cursorY += H + gap;
  }
  const leftW = B;
  const leftH = stripsV * H + (stripsV - 1) * gap;

  // Right block: the A-running strips, same layout, slots from the opposite edge.
  const x2 = leftW + gap;
  let cursorY2 = 0;
  for (let j = 0; j < stripsH; j++) {
    paths.push(...stripPath(x2, cursorY2, A, planH, false));
    cursorY2 += H + gap;
  }
  const rightH = stripsH * H + (stripsH - 1) * gap;

  const panels: PanelInfo[] = [
    { index: 0, label: `Strips along B (${stripsV})`, role: 'dust', x0: 0, x1: leftW, width: leftW },
    { index: 1, label: `Strips along A (${stripsH})`, role: 'dust', x0: x2, x1: x2 + A, width: A },
  ];

  const dims: LinearDimension[] = [
    {
      p1: pt(0, leftH + 6),
      p2: pt(leftW, leftH + 6),
      offset: 0,
      orientation: 'horizontal',
      textOrientation: 'horizontal',
      label: `B ${Number(B.toFixed(2))} mm`,
    },
    {
      p1: pt(x2, rightH + 6),
      p2: pt(x2 + A, rightH + 6),
      offset: 0,
      orientation: 'horizontal',
      textOrientation: 'horizontal',
      label: `A ${Number(A.toFixed(2))} mm`,
    },
  ];

  return finalizeResult(panels, dims);
}

export function registerGridInsertHandlers(registry: BoxGeometryRegistry<DieLineContext>) {
  registry.register(
    'grid-insert',
    { family: 'insert', label: 'Cross-Partition Insert (F80.31)' },
    buildGridInsertDieLine
  );
}
