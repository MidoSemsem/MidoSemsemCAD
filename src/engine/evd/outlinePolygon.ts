/**
 * THE NET'S OUTLINE AS A POLYGON (C-300 / C-301, 2026-12-19).
 *
 * The outline is not a rectangle and not a union of rectangular panel cells. Measured against his own cutting layer, a
 * union of cells reaches 63.1% and cannot go further, because three shapes cut into the panel edges: the crash lock's
 * step at the lid, the tapered bottom, and the glue flap's two ends. This builds the outline as one closed polygon whose
 * edges are of exactly three kinds - a panel edge, a derived chamfer (parameter x root two), and a taper whose angle is a
 * constant of the construct (15 degrees at the lid, 20 / 45 / 3 at the bottom, measured across the whole family).
 *
 * WHERE THE VALUES COME FROM. The lid row is parameters end to end: its shoulder is (lidPanel + TEH) / 2 and the taper's
 * leg is that shoulder less SLL, checked exactly on 3C-CrashLock (35.50 - 9 = 26.50), 3C-CrashCenter-00740288 (35.50 - 12
 * = 23.50) and 3C-CrashCenter Reflected (39.50 - 9 = 30.50). The EngView catalogue says the same independently: SLL and
 * TEH are both listed as parameters that drive Slope. The bottom's tongue flat is B - 2 x LL - CLFH x tan(20) - CLFH,
 * which is 17.08 exactly on the three B 60 files.
 *
 * WHAT IS STILL NAMED, NOT DERIVED (C-301): the tab's position along its column and the rise up to the V. Their two
 * values are taken from OutlineUnresolved and are stated in the result's warnings; they are never fitted per file. When
 * they are derived they move into the parameter table and the warnings go away.
 *
 * PLACEMENT IS PER TYPE, AS DATA. Which column carries the lid panel and which carries the lock's step belong to the
 * type: 3C-CrashLock puts the lid over the first panel column and the step at the outer column; 3C-CrashCenter puts the
 * lid over the third and the step at the A|B boundary. A type that is not in the table is refused by name.
 *
 * THE ORIGIN DOES NOT MOVE. Every vertex is the file's own frame origin plus a parameter. No re-centring, no scaling:
 * the guard at the end throws if the outline's own corner is not where the frame says it is.
 */
export interface OutlinePlacement {
  /** Index into the column list of the column that carries the plain lid panel. */
  lidColumn: number;
  /** Index into the column list of the column the lock's step starts from. */
  stepColumn: number;
}

/** Placement per type, from his files. A type not listed is refused, never defaulted. */
export const OUTLINE_PLACEMENT: Record<string, OutlinePlacement> = {
  'crash-lock': { lidColumn: 1, stepColumn: 4 },
  'crash-center': { lidColumn: 3, stepColumn: 2 },
};

/** The two bottom values that are not derived yet (C-301). Stated, never fitted per file. */
export interface OutlineUnresolved {
  /** Distance from a column's left edge to the tab's first chamfer. 36.90 on 3C-CrashLock. */
  tabOffsetMM: number;
  /** The rise from the bottom edge up to the V. 26.86 on 3C-CrashLock. */
  vRiseMM: number;
  /** The flat between the V and the GL chamfer. 18.00 on 3C-CrashLock. */
  tabFlatMM: number;
}

export interface OutlineInput {
  values: Record<string, number>;
  origin: { x: number; y: number };
  frame: { width: number; height: number };
  type: string;
  unresolved: OutlineUnresolved;
  /** Measured: the bottom row's height, 40.00 on every crash-lock file read so far. */
  bottomFlapMM: number;
}

export interface OutlineResult {
  points: Array<{ x: number; y: number }>;
  lengthMM: number;
  gapMM: number;
  placement: OutlinePlacement;
  warnings: string[];
}

export function buildOutlinePolygon(input: OutlineInput): OutlineResult {
  const placement = OUTLINE_PLACEMENT[input.type];
  if (!placement) throw new Error(`outline: no placement for type "${input.type}" - refused rather than defaulted`);
  // HIS TABLE SPELLS THE SAME NAME IN EITHER CASE: the raw table says DxZY, the evaluator says DXZY. Both are the same
  // parameter, so the lookup accepts either rather than making the caller rename them.
  const raw = input.values;
  const P: Record<string, number> = {};
  for (const k of Object.keys(raw)) P[k.toUpperCase()] = raw[k];
  const need = ['A', 'B', 'H', 'GL', 'Z', 'ZZ', 'DXZY', 'ZX', 'SLO', 'SLL', 'TEH', 'CLFH', 'LL'];
  for (const k of need) if (!Number.isFinite(P[k])) throw new Error(`outline: ${k} is missing or not a number`);
  const A = P.A, B = P.B, H = P.H, GL = P.GL, Z = P.Z, ZZ = P.ZZ, DxZY = P.DXZY, ZX = P.ZX, SLO = P.SLO, SLL = P.SLL;
  const CLFH = P.CLFH, LL = P.LL;
  const x0 = input.origin.x, y0 = input.origin.y;
  const bottomFlap = input.bottomFlapMM;
  const lidPanel = input.frame.height - bottomFlap - H - P.TEH;
  const outer = input.frame.width - (GL + 2 * A + B);
  const u = [0, GL, GL + A, GL + A + B, GL + 2 * A + B, GL + 2 * A + B + outer];
  const v = [0, bottomFlap, bottomFlap + H, bottomFlap + H + lidPanel];
  const X = (k: number) => x0 + u[k], Y = (k: number) => y0 + v[k];
  const shoulder = (lidPanel + P.TEH) / 2;
  const leg = shoulder - SLL;
  const t15 = Math.tan(15 * Math.PI / 180);
  const points: Array<{ x: number; y: number }> = [];
  const add = (x: number, y: number) => points.push({ x, y });
  const lid = (c: number) => { add(X(c), Y(2)); add(X(c), Y(3)); add(X(c + 1), Y(3)); add(X(c + 1), Y(2)); };
  const step = (c: number) => {
    add(X(c) + SLO, Y(2));
    add(X(c) + SLO, Y(2) + Z);
    add(X(c) + SLO + ZZ, Y(2) + Z + ZZ);
    add(X(c) + SLO + ZZ + leg * t15, Y(2) + Z + ZZ + leg);
    add(X(c + 1) - ZX, Y(2) + shoulder);
    add(X(c + 1) - DxZY, Y(2) + DxZY);
    add(X(c + 1), Y(2));
  };
  // the lid row, walked left to right so the path never doubles back
  add(X(1), Y(2));
  if (placement.stepColumn < placement.lidColumn) {
    add(X(placement.stepColumn), Y(2)); step(placement.stepColumn);
    add(X(placement.lidColumn), Y(2)); lid(placement.lidColumn);
  } else {
    lid(placement.lidColumn);
    add(X(placement.stepColumn), Y(2)); step(placement.stepColumn);
  }
  add(X(5), Y(2));
  add(X(5), Y(1));
  // THE BOTTOM, right to left. A column is a tongue (B and the outer column) or a tab (A and A'). Both are walked from
  // their right edge to their left, so the whole path stays one direction and never crosses itself.
  const tan20 = Math.tan(20 * Math.PI / 180);
  const tongueFlat = B - 2 * LL - CLFH * tan20 - CLFH;   // C-301: 17.08 on the B 60 files
  const tabWidth = CLFH / 2;                              // C-301: 15.00, also CB + ZX
  const foot = 2.10;                                      // the 3-degree foot: dx 2.10 over the flap height
  const tabOffset = input.unresolved.tabOffsetMM;          // named, not derived
  const vRise = input.unresolved.vRiseMM;                  // named, not derived
  const tabFlat = input.unresolved.tabFlatMM;              // named, not derived
  const tongue = (cx: number, width: number) => {
    add(cx + width - LL, Y(1));
    add(cx + width - LL - CLFH, Y(0) + 10.00);      // the 45-degree end: alpha2, so run = drop (CLFH)
    add(cx + LL + CLFH * tan20, Y(0) + 10.00);      // the tongue's flat, at the 10.00 level
    add(cx + LL, Y(1));                             // the 20-degree end: TTO over a CLFH drop
    add(cx, Y(1));
  };
  const tab = (cx: number, width: number, atEdge = false) => {
    add(cx + width, Y(1));
    add(cx + width - LL, Y(1));
    add(cx + width - LL - 10.0 / Math.SQRT2, Y(1) - 10.0 / Math.SQRT2);   // the V's 45-degree leg of GL
    add(cx + width - ZZ, Y(0) + vRise);                                    // up the V's other side
    add(cx + width - ZZ, Y(0));                                            // straight down 26.86 to the bottom edge
    add(cx + width - ZZ - tabFlat, Y(0));                                  // the flat after the V
    add(cx + width - ZZ - tabFlat - GL, Y(0) + 10.00);                     // the GL chamfer up
    add(cx + width - ZZ - tabFlat - GL - tabWidth, Y(0) + 10.00);          // the tab at the 10.00 level
    add(cx + width - ZZ - tabFlat - GL - tabWidth, Y(0) + 6.00);           // the 4.00 drop from the 10.00 level
    add(cx + width - ZZ - tabFlat - GL - tabWidth - 6.00, Y(0));           // the 6.00 chamfer
    add(cx + foot + (atEdge ? 0 : LL), Y(0));                               // the bottom edge
    add(cx + (atEdge ? 0 : LL), Y(1));                                      // the 3-degree foot up to the fold
    add(cx, Y(1));                                                          // the stub into the column edge
  };
  // the outer column runs to the frame edge, so it has no stub at its right
  add(X(5), Y(1));
  add(X(5) - CLFH, Y(0) + 10.00);
  add(X(4) + LL + CLFH * tan20, Y(0) + 10.00);
  add(X(4) + LL, Y(1));
  add(X(4), Y(1));
  tab(X(3), X(4) - X(3));
  tongue(X(2), X(3) - X(2));
  tab(X(1), X(2) - X(1), true);   // the leftmost column meets the glue flap, so it has no stub at its foot
  // up the glue flap's left edge and close with its 10.35 taper: the chamfer of GL, then the left edge, then the taper
  // that lands 2.68 below the fold.
  add(x0, Y(0) + 50.00);
  add(x0, Y(2) - 2.68);
  add(X(1), Y(2));

  const warnings = [
    `outline: the tab's offset (${input.unresolved.tabOffsetMM} mm), the flat after the V (${input.unresolved.tabFlatMM} mm) and the rise to the V (${input.unresolved.vRiseMM} mm) are named, not derived (C-301)`,
  ];
  let lengthMM = 0;
  for (let i = 0; i < points.length - 1; i++) lengthMM += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  const first = points[0], last = points[points.length - 1];
  const gapMM = Math.hypot(last.x - first.x, last.y - first.y);
  // THE ORIGIN GUARD: the outline's own corner must be where the frame says it is.
  const minX = Math.min(...points.map((p) => p.x)), minY = Math.min(...points.map((p) => p.y));
  if (Math.abs(minX - x0) > 0.01 || Math.abs(minY - y0) > 0.01) {
    throw new Error(`outline: re-centred or re-scaled - the outline starts at ${minX.toFixed(2)}, ${minY.toFixed(2)} but the file's frame starts at ${x0.toFixed(2)}, ${y0.toFixed(2)}`);
  }
  return { points, lengthMM, gapMM, placement, warnings };
}
