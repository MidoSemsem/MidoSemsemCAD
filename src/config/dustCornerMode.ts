/**
 * Which shape the dust-flap corners take. One line switches the whole engine, so the build that ships is
 * whichever Mido points at; nothing else in the app reads this.
 *
 *  legacy       - the 1.1.74 shape: every non-lid side inset by the gap, with the chamfer and beta taper.
 *  flush        - 1.1.75 / 1.1.76: flush with the blank's own end, square beside the other lid panel.
 *  flushThrough - flush, and beside the other lid panel the outer edge runs on to the blank's end.
 *  flushOuterOnly - the 1.1.74 shape with one change: at the dust flap's outer end the short vertical line
 *                   runs to the blank's own end, the way flush does there. Every other corner keeps its
 *                   chamfer, nothing else becomes square.
 */
export type DustCornerMode = 'legacy' | 'flush' | 'flushThrough' | 'flushOuterOnly';

export const DUST_CORNER_MODE: DustCornerMode = 'legacy';
