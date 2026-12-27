/**
 * CONCERTINA INSERT - C-123, 2026-12-16.
 *
 * The same component as the divider: attached to the box, sized from the box, refused when the box cannot take one.
 * What differs is the construction - the cells are formed by folding a zigzag strip, not by slotting two pieces.
 *
 * HIS SPECIFICATION, as he gave it: he asks for a concertina and gives the number of COMPARTMENTS (his example
 * twelve across). The number is the state AFTER the paper is folded: twelve compartments, and the product is stacked
 * in them. It is never a count of panels on the blank - the blank carries more panels than that. The orientation is
 * a real parameter: if the zigzag runs ACROSS, the compartments are one behind the other (the rows behind each
 * other); if it runs ALONG, they are side by side.
 *
 * Construction: one wall panel per compartment boundary (N+1 walls, each the box's inside height) and one
 * floor/ceiling panel per compartment (N floors, each the compartment size), creased at every boundary with the fold
 * direction alternating. Compartment size = the box's inside dimension along the fold direction, divided by N.
 */
import { DieLineParams, Point, PolyPath } from '../../types/dieline';

export type ConcertinaOrientation = 'across' | 'along';

export interface ConcertinaPlan {
  compartments: number;
  orientation: ConcertinaOrientation;
  compartmentSize: number;
  wallHeight: number;
  wallSpan: number;
  panelCount: number;
  flatLength: number;
  creases: number[];
  paths: PolyPath[];
  summary: string;
}

const MIN_COMPARTMENT = 3.0; // mm, ours: below this a compartment cannot be reached or cut
const MIN_HEIGHT = 3.0; // his own example boxes are low; a 3 mm wall is the floor, not 6

const DIVIDABLE = (boxType: string): boolean =>
  boxType === 'basic' || boxType === 'simple-carton' || boxType.startsWith('tray-') || boxType.startsWith('top-') || boxType.startsWith('burger-');

export function planConcertina(
  params: DieLineParams,
  box: { insideL: number; insideW: number; height: number; d: number },
  origin: { x: number; y: number },
  gap: number
): ConcertinaPlan | { refusal: string } {
  if (!DIVIDABLE(params.boxType)) {
    return {
      refusal:
        `A concertina cannot be attached to this box: ${params.boxType} has no rectangular cavity to hold one. ` +
        `It is offered on boxes with an inside floor - basic, simple carton, trays, tops and clamshells.`,
    };
  }
  const compartments = Math.max(1, Math.round(params.concertinaCompartments ?? 12));
  if (compartments < 2) {
    return { refusal: `A concertina of ${compartments} compartment is a single sheet: there is nothing to fold.` };
  }
  const orientation: ConcertinaOrientation = params.concertinaOrientation === 'along' ? 'along' : 'across';
  // 'across': the zigzag runs across the box, so the compartments sit one behind the other along the LENGTH.
  // 'along': the zigzag runs along the box, so the compartments sit side by side across the WIDTH.
  const divided = orientation === 'across' ? box.insideL : box.insideW;
  const wallSpan = orientation === 'across' ? box.insideW : box.insideL;
  const wallHeight = box.height;
  const compartmentSize = divided / compartments;
  if (compartmentSize < MIN_COMPARTMENT) {
    return {
      refusal:
        `A concertina of ${compartments} compartments does not fit this box: the compartments come out ` +
        `${compartmentSize.toFixed(2)} mm on an inside span of ${divided.toFixed(2)} mm, and a compartment below ` +
        `${MIN_COMPARTMENT} mm cannot be reached. Reduce the count or enlarge the box.`,
    };
  }
  if (wallHeight < MIN_HEIGHT) {
    return { refusal: `A concertina needs an inside height of at least ${MIN_HEIGHT} mm; this box is ${wallHeight.toFixed(2)} mm.` };
  }
  // Panels: wall, floor, wall, floor ... ending on a wall. N compartments = N+1 walls and N floors.
  const panels: number[] = [];
  for (let i = 0; i < compartments; i++) {
    panels.push(wallHeight); // a wall
    panels.push(compartmentSize); // a floor or ceiling
  }
  panels.push(wallHeight); // the closing wall
  const flatLength = panels.reduce((a, b) => a + b, 0);
  const creases: number[] = [];
  let run = 0;
  for (let i = 0; i < panels.length - 1; i++) {
    run += panels[i];
    creases.push(Math.round(run * 100) / 100);
  }
  const x0 = origin.x + gap;
  const y0 = origin.y;
  const pt = (x: number, y: number): Point => ({ x, y });
  const outline: Point[] = [pt(x0, y0), pt(x0 + flatLength, y0), pt(x0 + flatLength, y0 + wallSpan), pt(x0, y0 + wallSpan)];
  const paths: PolyPath[] = [
    {
      type: 'cut',
      closed: true,
      segments: outline.map((p, i) => ({ kind: 'line' as const, p1: p, p2: outline[(i + 1) % outline.length] })),
    } as PolyPath,
  ];
  for (const c of creases) {
    paths.push({ type: 'crease', closed: false, segments: [{ kind: 'line' as const, p1: pt(x0 + c, y0), p2: pt(x0 + c, y0 + wallSpan) }] } as PolyPath);
  }
  const footprintClearance = divided - compartmentSize * compartments;
  const summary =
    `${compartments} compartments ${orientation === 'across' ? 'one behind the other along the length' : 'side by side across the width'}, ` +
    `compartment ${compartmentSize.toFixed(2)} mm, walls ${wallHeight.toFixed(2)} mm tall spanning ${wallSpan.toFixed(2)} mm, ` +
    `blank ${flatLength.toFixed(2)} mm with ${creases.length} creases (${panels.length} panels) | ` +
    `folded footprint ${(compartmentSize * compartments).toFixed(2)} mm against an inside span of ${divided.toFixed(2)} mm ` +
    `(clearance ${footprintClearance.toFixed(2)} mm)`;
  return { compartments, orientation, compartmentSize, wallHeight, wallSpan, panelCount: panels.length, flatLength, creases, paths, summary };
}
