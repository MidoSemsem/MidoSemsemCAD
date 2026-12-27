/**
 * WHAT CLOSES A BOX THAT DECLARES NO LOCK HALVES (2026-12-15, main's rule: a declared gap beats a guessed lock).
 *
 * The acceptance run reads criterion 3 from the declarations only, so a family that draws no lock and a family whose
 * lock is drawn by its own code and never named both read the same way - as silence. This table replaces the silence
 * with one of two statements per family, and both are visible in the run:
 *
 *   'no-lock'            the closure is a glued seam or a friction fit; the family draws no lock at all. The reason is
 *                        what closes it, in the words the catalogue uses for it.
 *   'inline-undeclared'  the family draws a lock with its own code and the two halves are not named yet. That is OUR
 *                        gap, it blocks the acceptance run, and it is listed as ours rather than dressed up as a design.
 *
 * A family missing from this table and declaring nothing is still silence, and the run says so.
 */
export type LockStatementKind = 'no-lock' | 'inline-undeclared';

export const LOCK_STATEMENTS: Record<string, { kind: LockStatementKind; reason: string }> = {
  // glued seams and friction fits: no lock is drawn, so there is nothing to pair
  'seal-end': { kind: 'no-lock', reason: 'seal end: the closure is the glued seam down the end panel, no lock is drawn' },
  'simple-carton': { kind: 'no-lock', reason: 'RSC with a glued manufacturer joint: no lock is drawn' },
  'grid-insert': { kind: 'no-lock', reason: 'an insert that sits inside the box: it closes nothing and draws no lock' },
  'tray-4-glued': { kind: 'no-lock', reason: 'four glued corners: the corners are glued, no lock is drawn' },
  'tray-6-glued': { kind: 'no-lock', reason: 'six glued corners: the corners are glued, no lock is drawn' },
  'tray-dw-cover': { kind: 'no-lock', reason: 'double-wall cover: the walls are glued in pairs, no lock is drawn' },
  'tray-2pc-rollover': { kind: 'no-lock', reason: 'roll-over two-piece: the lid rolls over the base walls, no lock is drawn' },
  'paper-bag': { kind: 'no-lock', reason: 'paper bag: glued side seam and folded base, no lock is drawn' },
  'paper-cup': { kind: 'no-lock', reason: 'paper cup: the side seam is glued along the glue flap and the rim is rolled, no lock is drawn' },
  'fries-packet': { kind: 'no-lock', reason: 'fries packet: the side seam is glued along the glue flap, no lock is drawn' },
  'bag-evf93020': { kind: 'no-lock', reason: 'paper bag with gusset sides: glued side seam and folded base, no lock is drawn' },

  // a lock is drawn by the family's own code and its halves are not named yet - ours to close
  'sleeve-tray': { kind: 'inline-undeclared', reason: 'the lid carries a tuck flap whose hinge takes a tuck-lock notch from the shared emitter, but the tab side is never emitted - what the flap locks against is the sleeve itself, so the two halves are not separable in this drawing' },
  'tray-4-with-lid': { kind: 'inline-undeclared', reason: 'the lid closes on the walls with tabs drawn in the family code, halves not named' },
  'tray-1-rollover': { kind: 'inline-undeclared', reason: 'ear hook lock corners drawn in the family code, halves not named' },
  'top-f2001-curved': { kind: 'inline-undeclared', reason: 'curved top locks to the walls in the family code, halves not named' },
  'top-b140200': { kind: 'inline-undeclared', reason: 'self-locking buffer walls drawn in the family code, halves not named' },
  'top-b140200d': { kind: 'inline-undeclared', reason: 'self-locking buffer walls drawn in the family code, halves not named' },
  'top-b300200': { kind: 'inline-undeclared', reason: 'self-locking with pre-glued panels, the lock is drawn in the family code, halves not named' },
  // His own drawings, replayed cell for cell (referenceMasterHandlers.ts). The closure is in the master, not in code
  // that emits a named feature, and the master stores cut and crease segments with no feature identity - so naming a
  // half here would be a guess, and the reason says so rather than dressing the gap up.
  'tray-6-double-lid': { kind: 'inline-undeclared', reason: 'the mailer / pizza box locks its double walls with roll-over wall tabs drawn in the family code (trayHandlers.ts ~1245-1247 and the emitRollOverLockWall calls at ~1358, ~1455-1456, ~1464, sized by trayWallLockCount / trayWallLockCountB and trayWallTabWidth), and neither the tab nor the slot it rolls into is named. Measured 2026-12-15 at the catalogue defaults: 66 segments, 0 pairs declared' },
  'tray-hinged-slit': { kind: 'inline-undeclared', reason: 'the lid carries a hinged ear on each side (trayHandlers.ts ~2408 front ear, ~2437 rear ear, point C hooks the slit) and each base wall draws a single-knife horizontal receiving slit with 45-degree lead-in ticks (~2326, ~2380) - a mechanical lock drawn in the family code with neither half named. Measured 2026-12-15: drawn at the catalogue defaults (70 segments, 0 pairs declared); the separate tuck-lock option adds a second, named pair (tuck-lock:tray-hinged-slit:front-wall<->lid-front) on top of it' },
  'raised-back-tray': { kind: 'inline-undeclared', reason: 'the raised back is held by a 5.00 mm corner tab that folds against the neighbouring corner (measured at his H 40, TPH 15, board 0.50); the tab and its receiver are not named' },
};

/**
 * The statement for a family that declared nothing, read against the configuration it was actually drawn at. A static
 * table cannot answer for a family whose closure is a parameter: `basic` draws a crash-lock, snap-lock or tuck bottom
 * when it is asked to and nothing when it is not, and the difference has to reach the run or the run lies in one
 * direction or the other.
 */
export function lockStatementFor(raw: Record<string, unknown>): { kind: LockStatementKind; reason: string } | undefined {
  const boxType = String(raw.boxType ?? '');
  if (boxType === 'basic') {
    const bottom = String(raw.basicBottomClosure ?? 'open');
    const top = String(raw.basicTopClosure ?? 'open');
    // A plain tuck is a flap, not a lock: it is held by friction in the slot the tube draws, and nothing pairs with it.
    // Crash-lock and snap-lock are mechanical locks, and the tube builder draws them without naming their halves.
    const mechanical = [bottom, top].filter((c) => c === 'crash-lock' || c === 'snap-lock');
    if (!mechanical.length) {
      const tucks = [bottom, top].filter((c) => c === 'tuck');
      return {
        kind: 'no-lock',
        reason: tucks.length
          ? `the ${tucks.length === 2 ? 'top and bottom' : tucks[0] === 'tuck' ? 'bottom' : 'top'} tuck is a flap held by friction, no lock is drawn`
          : 'both closures are open, so no lock is drawn',
      };
    }
    return {
      kind: 'inline-undeclared',
      reason: `the ${mechanical[0]} closure is a mechanical lock drawn by the tube builder and its halves are not named`,
    };
  }
  // A TUCK-END BOX IS TWO DIFFERENT THINGS DEPENDING ON ONE OPTION (measured 2026-12-15, tools/_closureSweep.ts).
  // With the tuck lock on, the tube builder draws the tab and the notch and names both halves (2 pairs, 95 segments at
  // A 110 B 94 H 150); the declarations speak for themselves and no statement is needed. With it off - which is what a new
  // project starts as - the flap has only its own corner relief slits and corner cuts, nothing is drawn for it to pair with,
  // and the flap folds into the tube and is held by friction. Silence there reads as an unnamed lock, which it is not.
  if (boxType === 'tuck-end') {
    if (raw.showTuckLock === true) return undefined;
    return {
      kind: 'no-lock',
      reason: 'the tuck lock option is off, so the lid flap carries only its own corner relief slits and corner cuts; it folds into the tube and is held by friction, and nothing is drawn for it to pair with',
    };
  }
  return LOCK_STATEMENTS[boxType];
}
