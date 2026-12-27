/**
 * Lock pairs, declared where the drawing emits them.
 *
 * A lock is two features that only mean anything together: the tab, and the slot it goes into. Nothing in the
 * geometry says which tab belongs to which slot. The planar graph the fold builder walks keeps coordinates and
 * a cut/crease kind and nothing else (RawSeg2D, src/engine/fold3dBuilder.ts), and the only lock knowledge the rig
 * has is `TopoFace.isLockOrTab`, set in two places by shape - a hole with no crease boundary, and a deep leaf
 * under 45% of the root area. Both describe what a face looks like; neither states what it is for. A check built
 * on that would be reconstructing the pair from meshes, which is the guessing route that has already produced
 * three false findings on this tree (the chord sum, the convex hull, the debug-hook reading).
 *
 * So the drawing declares each side of the pair at the moment it emits it, and the declaration carries the
 * feature's identity the way the fold plan already carries a crease's: a point inside the material of the panel
 * the feature belongs to. The builder resolves that point to the face it falls in; the coordinates of the
 * feature are then a check on the match, not the key.
 *
 * What the check then measures on the closed pose at fold 100, per declared pair (Mido's own definition,
 * 2026-12-14: "the lock goes into something to hold it ... I do not want something placed next to something or on
 * top of something just touching"):
 *
 *   ENGAGEMENT      how far the tab's tip passes the slot's inner edge. Positive means behind material.
 *   PENETRATION     intersection between the tab and the wall it passes through. Must be zero: a tab through the
 *                   board is a collision, and it tears on paper.
 *   LATERAL SPILL   how far the tab sits outside the slot's own width at its ends.
 *
 * Thresholds are not ours. They are measured on his own boxes (register C-073), and until they are, the band
 * prints beside the number as not yet measured while the structural half - material behind the tab, the tab past
 * the slot's inner edge - is judged on its own.
 */

export type LockPairKind =
  | 'tuck-lock'
  | 'crash-lock'
  | 'snap-lock'
  | 'tray-wall-lock'
  | 'roll-over-lock'
  | 'burger-clasp';

/** Which half of the lock a declaration is. The call site says it; nothing infers it from shape. */
export type LockSide = 'tab' | 'slot';

export interface LockPairDecl {
  /**
   * Names the pair: the tab and the slot declared with the same key are the two halves of one lock. Two
   * declarations on the same key and the same side is itself a finding, and so is a key with only one half.
   */
  pairKey: string;
  kind: LockPairKind;
  /** The style the emitter used, verbatim, so the report names what was drawn. */
  style: string;
  side: LockSide;
  /** A point inside the material of the panel this feature belongs to, in blank coordinates (mm). */
  probe: { x: number; y: number };
  /** The feature's own extent in mm, taken from the numbers the emitter used for it. */
  width: number;
  height: number;
  /** The numbers the emitter used, for the report. Values only; no keys are shown to anyone. */
  params: Record<string, number>;
}

export interface LockPairSummary {
  declared: number;
  pairs: string[];
  /** A key that carries one side only: a tab with no slot, or a slot with no tab. */
  unpaired: string[];
  /** A key declared twice on the same side: two tabs into one slot, or one slot declared twice. */
  duplicated: string[];
  byKind: Record<string, number>;
}

/** Read-only account of what a drawing declared. Pairing is by declared key, never by proximity. */
export function summarizeLockPairs(decls: readonly LockPairDecl[]): LockPairSummary {
  const sides = new Map<string, Set<LockSide>>();
  const counts = new Map<string, number>();
  const byKind: Record<string, number> = {};
  for (const d of decls) {
    if (!sides.has(d.pairKey)) sides.set(d.pairKey, new Set());
    sides.get(d.pairKey)!.add(d.side);
    counts.set(`${d.pairKey}|${d.side}`, (counts.get(`${d.pairKey}|${d.side}`) ?? 0) + 1);
    byKind[d.kind] = (byKind[d.kind] ?? 0) + 1;
  }
  const pairs: string[] = [];
  const unpaired: string[] = [];
  const duplicated: string[] = [];
  for (const [key, set] of sides) {
    if (set.has('tab') && set.has('slot')) pairs.push(key);
    else unpaired.push(key);
    if ((counts.get(`${key}|tab`) ?? 0) > 1 || (counts.get(`${key}|slot`) ?? 0) > 1) duplicated.push(key);
  }
  return { declared: decls.length, pairs, unpaired, duplicated, byKind };
}
