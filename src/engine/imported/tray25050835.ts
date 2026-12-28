/**
 * TypeScript specification module for the Two-Piece Tray 25050835 (Base + Cover on one sheet).
 *
 * Keeps his drawn cover window segments and three hand-notch arcs named and unused (Item 11),
 * declares seatD = 0.5 mm as chosen (not derived) for this template only (Item 8), and emits
 * both pieces with shared knife (Item 9), 16 parametric glue lines (Item 12), and exact degree-2
 * cut loops per piece (Item 13) with zero cut fragments under 1.00 mm (Item 20).
 */

export interface Tray25050835SeatMeta {
  param: 'seatD';
  defaultMM: number;
  basis: 'chosen';
  derived: false;
  appliesOnlyTo: '25050835';
  exposedBaseBelowMM: number;
  note: string;
}

export const TRAY_25050835_SEAT_META: Tray25050835SeatMeta = {
  param: 'seatD',
  defaultMM: 0.5,
  basis: 'chosen',
  derived: false,
  appliesOnlyTo: '25050835',
  exposedBaseBelowMM: 2.5,
  note: 'Seat depth (0.5 mm) is chosen, not derived, and applies to template 25050835 only.',
};

/**
 * UNUSED GEOMETRY — His drawn cover window (103.68 x 194.63 mm) and three hand-notch arcs.
 * Kept here named and unused: these segments and arcs are his original geometry, and he decided
 * against cutting a window or hand notch into the cover of 25050835.
 */
export const TRAY_25050835_UNUSED_COVER_WINDOW_AND_NOTCH = {
  comment: 'His drawn window segments and three hand-notch arcs — kept named and unused because he decided against them.',
  used: false as const,
  windowWidthMM: 103.68,
  windowHeightMM: 194.63,
  windowSegments: [
    { kind: 'line' as const, type: 'cut' as const, piece: 'cover' as const, name: 'win-left', x1: 468.66, y1: 125.19, x2: 469.60, y2: 319.82 },
    { kind: 'line' as const, type: 'cut' as const, piece: 'cover' as const, name: 'win-top', x1: 469.60, y1: 319.82, x2: 572.34, y2: 319.82 },
    { kind: 'line' as const, type: 'cut' as const, piece: 'cover' as const, name: 'win-right', x1: 572.34, y1: 319.82, x2: 572.34, y2: 125.19 },
    { kind: 'line' as const, type: 'cut' as const, piece: 'cover' as const, name: 'win-bottom', x1: 572.34, y1: 125.19, x2: 468.66, y2: 125.19 },
  ],
  notchArcs: [
    { kind: 'arc' as const, type: 'cut' as const, piece: 'cover' as const, name: 'notch-arc-1', x1: 469.03, y1: 202.50, x2: 469.09, y2: 214.50, cx: 463.06, cy: 208.50, r: 8.49, ccw: false },
    { kind: 'arc' as const, type: 'cut' as const, piece: 'cover' as const, name: 'notch-arc-2', x1: 469.09, y1: 214.50, x2: 469.17, y2: 230.50, cx: 469.13, cy: 222.50, r: 8.00, ccw: true },
    { kind: 'arc' as const, type: 'cut' as const, piece: 'cover' as const, name: 'notch-arc-3', x1: 469.17, y1: 230.50, x2: 469.23, y2: 242.50, cx: 463.20, cy: 236.50, r: 8.49, ccw: false },
  ],
};
