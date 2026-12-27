/**
 * THE GRAPH BUILDER (2026-12-19, main's order): one construction, built from the panel graph, used by every caller.
 * This first stage builds the FOLD EDGES only - for every fold, the cut at the panel's full width and the crease on
 * the same line inset at its ends - because that rule is measured on his file and is most of the missing lines.
 *
 * It draws in HIS frame: the origin is the graph's own frame origin, so a comparison needs no translation. Anything
 * that needs a shift to line up has not been built in his frame, and the check says so.
 */
import type { PanelGraph } from './panelGraph';

export interface GraphParams {
  A: number;
  B: number;
  H: number;
  GL: number;
  /** How far the crease is pulled in from a corner. Measured per file; not yet derived - see the graph's underived list. */
  creaseInset: number;
  /** Width of the outer panel. Measured; not yet derived. */
  outerPanel: number;
  /** Height of the bottom flap and the lid row. Measured; not yet derived. */
  bottomFlap: number;
  lidRow: number;
}

export interface BuiltEdge {
  type: 'cut' | 'crease';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Which fold produced it, for the report. */
  fold: string;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/** The panel boundaries across the blank, in his frame, from the graph's columns and the parameters. */
export function columnBoundaries(graph: PanelGraph, p: GraphParams): number[] {
  const xs = [graph.frame.x0];
  for (const c of graph.columns) {
    const w = typeof c.width === 'number' ? (c.role === 'outer-panel' ? p.outerPanel : c.width) : c.width === 'A' ? p.A : c.width === 'B' ? p.B : p.GL;
    xs.push(round(xs[xs.length - 1] + w));
  }
  return xs;
}

/** The row boundaries up the blank, in his frame. */
export function rowBoundaries(graph: PanelGraph, p: GraphParams): number[] {
  const ys = [graph.frame.y0];
  for (const r of graph.rows) {
    // Every branch must yield a number: the last one used to return the row's own string, so the sum below was a
    // number plus a string (2026-12-20, typecheck).
    const h = typeof r.height === 'number' ? (r.role === 'bottom-flap' ? p.bottomFlap : r.role === 'lid' ? p.lidRow : r.height) : r.height === 'H' ? p.H : Number(r.height);
    ys.push(round(ys[ys.length - 1] + h));
  }
  return ys;
}

/**
 * The fold edges. For a horizontal fold, every panel it crosses gets a cut at the panel's full width, and a crease on
 * the same line inset from each end that meets a corner - flush where the panel runs to the blank's own edge. Which
 * panels fold at all is stated in the graph (two panels at the lid fold are cut free), and that choice is not yet
 * derived from a parameter; it is recorded as such.
 */
export function buildFoldEdges(graph: PanelGraph, p: GraphParams): BuiltEdge[] {
  const xs = columnBoundaries(graph, p);
  const ys = rowBoundaries(graph, p);
  const out: BuiltEdge[] = [];
  // Horizontal folds: the boundaries between rows, excluding the blank's own top and bottom edges.
  const horizontalFolds = ys.slice(1, -1);
  for (const y of horizontalFolds) {
    const fl = graph.foldLines.find((f) => f.axis === 'y' && Math.abs(f.at - y) < 0.05);
    for (let i = 0; i < xs.length - 1; i++) {
      const from = xs[i];
      const to = xs[i + 1];
      if (fl && i >= fl.cutFromPanel) out.push({ type: 'cut', x1: from, y1: y, x2: to, y2: y, fold: `y ${y}` });
      // The crease SPAN is derived here: the panel edge plus the relief the graph states for that end.
      const c = fl?.creases.find((q) => q.panel === i);
      if (c) out.push({ type: 'crease', x1: round(from + c.reliefFrom), y1: y, x2: round(to - c.reliefTo), y2: y, fold: `y ${y}` });
    }
  }
  // The relief cuts: at a crossing his file cuts a piece of the relief's own length on each side of the fold, so the
  // crease stops short and the board is cut through where the two folds meet.
  for (const fl of graph.foldLines) {
    if (fl.axis !== 'y' || !fl.reliefCutAt) continue;
    for (const rc of fl.reliefCutAt) {
      if (rc.side !== 'right') out.push({ type: 'cut', x1: round(rc.at - fl.reliefMM), y1: fl.at, x2: rc.at, y2: fl.at, fold: `relief at x ${rc.at}` });
      if (rc.side !== 'left') out.push({ type: 'cut', x1: rc.at, y1: fl.at, x2: round(rc.at + fl.reliefMM), y2: fl.at, fold: `relief at x ${rc.at}` });
    }
  }
  // Vertical folds: the boundaries between columns, spanning the body row.
  const bodyFrom = ys[1];
  const bodyTo = ys[ys.length - 2];
  for (let i = 1; i < xs.length - 1; i++) {
    const x = xs[i];
    const fl = graph.foldLines.find((f) => f.axis === 'x' && Math.abs(f.at - x) < 0.05);
    if (fl?.cutAlongBody) out.push({ type: 'cut', x1: x, y1: bodyFrom, x2: x, y2: bodyTo, fold: `x ${x}` });
    if (fl && fl.creases.length) out.push({ type: 'crease', x1: x, y1: bodyFrom, x2: x, y2: bodyTo, fold: `x ${x}` });
  }
  return out;
}
