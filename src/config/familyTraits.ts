/**
 * Families whose flat carries no folds at all. A fitment like the cross-partition insert is cut
 * from strips and interlocks mechanically, so the fold checks have nothing to compare on it.
 *
 * This is an explicit family trait, never inferred from "the drawing happens to have 0 creases":
 * a family that should have folds and comes out with none is a defect and must still fail.
 */
export const FOLD_FREE_FAMILIES: ReadonlySet<string> = new Set(['grid-insert']);

export function isFoldFreeFamily(boxType: string): boolean {
  return FOLD_FREE_FAMILIES.has(boxType);
}
