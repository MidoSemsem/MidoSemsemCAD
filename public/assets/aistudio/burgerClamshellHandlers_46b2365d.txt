import { CAD_STANDARDS, INDUSTRY_CONSTANTS } from '../../../config/cadStandards';
import {
  ArcSeg,
  BurgerStyle,
  ComputedDieLine,
  DieLineParams,
  GeometrySegment,
  LinearDimension,
  PanelInfo,
  Point,
  PolyPath,
  SegmentType,
} from '../../../types/dieline';
import { BoxGeometryRegistry } from '../boxRegistry';
import { FILE_21042601_PATHS } from './file21042601Geometry';
import {
  DEG2RAD,
  RAD2DEG,
  DieLineContext,
  angleBetweenRaysDeg,
  buildPerforatedLinePaths,
  fmtCm,
  line,
  measureVectorAngleDeg,
  normalizeDimLabelToCm,
  polylineToSegments,
  pt,
  roundHalf,
} from '../sharedContext';

/**
 * Computes matched Base & Lid rim flare so Base rim (A+2*flRim, B+2*flRim) and Lid rim
 * meet 100% flush in both 2D (zero hinge gap) and 3D (exact wall tilt + hinge fold angles).
 */
function computeMatchedBurgerRim(h1: number, h2: number, nominalFlareDeg: number) {
  // THE FLARE COMES FROM THE WALLS THAT ARE ACTUALLY DRAWN (measured 2026-12-23). These used to be floored at 10 mm
  // (safeH1/safeH2), so on a wall shorter than 10 the corner flare was computed for a 10 mm wall and then drawn on a
  // shorter one - the cut outline used the real height and the crease used the floored one, and the fold ran past the
  // knife by 0.33 mm at H 24 and 2.41 mm at H 26. One set of numbers for both.
  const hMin = Math.min(h1, h2);
  const hAvg = 0.5 * (h1 + h2);
  const maxFl = hMin * Math.tan(26 * DEG2RAD);
  const minFl = hMin * Math.tan(5 * DEG2RAD);
  const flRim = roundHalf(Math.max(minFl, Math.min(maxFl, hAvg * Math.tan(nominalFlareDeg * DEG2RAD))));
  const alpha1Deg = Math.atan2(flRim, Math.max(1e-6, h1)) * RAD2DEG;
  const alpha2Deg = Math.atan2(flRim, Math.max(1e-6, h2)) * RAD2DEG;
  return { flRim, alpha1Deg, alpha2Deg };
}

/**
 * Clamps a corner flap / ear / wing vertex so that when the flared wall (tilt `alphaDeg`)
 * and its adjacent flared wall fold upright in 3D, the flap stays strictly inside the
 * adjacent wall's top rim (which meets the slanted corner crease at angle 90° - 2*alphaDeg).
 */
function clampPointToTaperedWallRim(
  p: Point,
  pOrigin: Point,
  pRim: Point,
  alphaDeg: number,
  clearMM = 1.6
): Point {
  const vx = pRim.x - pOrigin.x;
  const vy = pRim.y - pOrigin.y;
  const L = Math.hypot(vx, vy);
  if (L < 4) return p;
  const ux = vx / L;
  const uy = vy / L;
  // Perpendicular unit vector pointing toward p
  const rx = p.x - pOrigin.x;
  const ry = p.y - pOrigin.y;
  const s = rx * ux + ry * uy;
  const cross = ux * ry - uy * rx;
  const rAbs = Math.abs(cross);
  const nx = cross >= 0 ? -uy : uy;
  const ny = cross >= 0 ? ux : -ux;

  const tan2a = Math.tan(Math.min(60, Math.max(0, 2 * alphaDeg)) * DEG2RAD);
  const minS = Math.min(L * 0.28, 4.5);
  let rClamped = rAbs;
  if (tan2a > 0.02) {
    const maxR = Math.max(2.5, (L - minS - clearMM) / tan2a);
    if (rClamped > maxR) rClamped = maxR;
  }
  const sMax = Math.max(minS, L - rClamped * tan2a - clearMM);
  const sClamped = Math.min(s, sMax);
  if (sClamped >= s - 1e-4 && rClamped >= rAbs - 1e-4) return p;
  return pt(
    pOrigin.x + ux * sClamped + nx * rClamped,
    pOrigin.y + uy * sClamped + ny * rClamped
  );
}


/**
 * THE BURGER SLIT, measured on his file 21042800 (2026-12-24). 2D blank frame, mm, origin at the blank's
 * bounding-box minimum corner.
 *   across (perpendicular to the wall's free edge)   6.60 mm, its near edge 26.59 mm from that free edge
 *   along  (across the wall, on the wall's mid-line) 36.07 mm
 * His tongue neck there is 34.96 mm, so his side clearance is (36.07 - 34.96) / 2 = 0.555 mm per side. The 0.70 the
 * side-slot and twin-tab styles use is ours, not his: it is left where it is and reported separately, not changed.
 */
export const BURGER_SLIT_ACROSS_MM = 6.60;
export const BURGER_SLIT_ALONG_MM = 36.07;
export const BURGER_SLIT_FROM_FREE_EDGE_MM = 26.59;
export const BURGER_SLIT_SIDE_CLEARANCE_MM = 0.555;


/**
 * THE CENTRED CRESCENT IN HIS FRONT WALL, measured on his file 21042800 (2026-12-24). 2D blank frame, mm.
 *   across 6.60, along 36.07, its near edge 26.59 mm from the wall's free edge, centred on the wall's mid-line.
 * ITS FUNCTION IS NOT CONFIRMED and it is NOT a lock receiver: his two J hooks sit on the panel's two edges, not at
 * the centre, and the video frame shows the hooks catching the wall's EDGE while this cut sits in the middle of the
 * wall. It is drawn as a named piece with his numbers and left unpaired until Mido says what it is (relief, vent or
 * finger hold). A piece in the drawing either has a known function or is recorded as unconfirmed - never left unnamed.
 */
export const BURGER_CRESCENT_ACROSS_MM = 6.60;
export const BURGER_CRESCENT_ALONG_MM = 36.07;
export const BURGER_CRESCENT_FROM_FREE_EDGE_MM = 26.59;


/**
 * HIS TWO V NOTCHES ON THE LID'S FRONT PANEL EDGE, carried as POINTS from his file 21042800 (2026-12-24), not as a
 * radius or an angle. FRAME: 2D blank frame, origin at the blank's bounding-box minimum corner, mm, y down from the top.
 * MEASURED ON ONE DRAWING AT ONE SIZE - not yet checked against a second size: apex depth 22.13, mouth 27.01, each
 * apex 46.79 from an end of the panel's edge. INTERNAL CONTROL: his edge runs 143.20 between its extreme points, and
 * 143.20 - 2 x 46.79 = 49.62 against the 49.68 measured between the two apexes, so the shape closes to 0.06 mm.
 * Parametric: the edge itself and the symmetry about its mid-line. Fixed, with the limit above: the three numbers.
 */
export const BURGER_NOTCH_DEPTH_MM = 22.13;
export const BURGER_NOTCH_MOUTH_MM = 27.01;
/**
 * THE GAP BETWEEN THE TWO NOTCHES IS THE CONSTANT, not their distance from an end. His drawing: the edge runs
 * 143.20 and the apexes are 49.68 apart, so (143.20 - 49.68) / 2 = 46.76 against a measured 46.79 - the 46.79 was a
 * result, not an input. The constant is the passage the tongue goes through; the offset from each end is derived.
 */
export const BURGER_NOTCH_GAP_MM = 49.68;


/**
 * THE LOCK ON THE WALL'S EDGE, from his file 21042800 (2026-12-24), carried as points. FRAME: 2D blank frame, origin at
 * the blank's bounding-box minimum corner, mm. MEASURED ON ONE DRAWING AT ONE SIZE: the edge tapers in 41.56 at each
 * corner, then a triangular protrusion comes back out 7.26 proud, spanning 123.32 of a 231.65 wall (53.23%), centred on
 * the wall's mid-line. Parametric: the wall's length and its mid-line. Fixed until a second drawing exists: the three
 * numbers. Mido's own description (2026-12-24, 07:40): the lock comes out from the wall and the lid's opening closes
 * over it and holds it down.
 */
export const BURGER_LOCK_PIN_DEPTH_MM = 7.26;
export const BURGER_LOCK_PIN_SPAN_RATIO = 0.5323;
export const BURGER_LOCK_CORNER_INSET_MM = 41.56;

export function buildBurgerSideSlotLock(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    A,
    B,
    burgerH2,
    burgerH1,
    paths,
    buildFilletedMixedSegments,
    finalizeResult,
    emitBurgerRearVentCircles,
  } = ctx;
    // 7A-2. ESKO / ARTIOSCAD / ENGVIEW SIDE-TAB SLIT-LOCK + BARBED FRONT TONGUE BURGER CLAMSHELL
    const bA = A;
    const bB = B;
    const h1 = burgerH1;
    const h2 = burgerH2;
    const rim = computeMatchedBurgerRim(h1, h2, CAD_STANDARDS.BURGER_WALL_FLARE_DEG);
    const fl1 = rim.flRim;
    const fl2 = rim.flRim;
    const flHinge = rim.flRim;

    const xB0 = 0;
    const xB1 = bA;
    const xHinge = xB1 + h1;
    ctx.runtimeMeta.burgerRimFlare = rim.flRim;
    ctx.runtimeMeta.burgerAlpha1Deg = rim.alpha1Deg;
    ctx.runtimeMeta.burgerAlpha2Deg = rim.alpha2Deg;
    ctx.runtimeMeta.burgerHingeX = xHinge;
    const xL0 = xHinge + h2;
    const xL1 = xL0 + bA;
    const y0 = 0;
    const y1 = bB;
    const yMidB = bB * 0.5;

    // Base & Lid floor creases
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y1), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB1, y0), pt(xB1, y1))] });

    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y1), pt(xL1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL1, y0), pt(xL1, y1))] });

    // Clean continuous central rear hinge crease + EXACTLY 2 circular rear vent holes (when enabled)
    paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, y0 - flHinge), pt(xHinge, y1 + flHinge))] });
    emitBurgerRearVentCircles(xHinge, h2, bB);

    // Spine flared creases + 4 rounded inner dust wings (>= 3.0 mm root stripping relief)
    const slotRootRel = Math.max(3.0, roundHalf(d * 2.5));
    for (const sgn of [1, -1] as const) {
      const yBase = sgn === 1 ? y1 : y0;
      const yHingeBase = yBase + sgn * fl1;
      const yHingeLid = yBase + sgn * flHinge;
      const wingH1 = Math.max(12, h1 * 0.80);
      const wingH2 = Math.max(12, h2 * 0.80);
      const rW1 = Math.min((h1 - 6) * 0.44, wingH1 * 0.44);
      const rW2 = Math.min((h2 - 6) * 0.44, wingH2 * 0.44);
      const ySlotBaseRoot = yBase + sgn * (fl1 * (slotRootRel / Math.max(1, h1)));
      const ySlotLidRoot = yBase + sgn * (flHinge * (slotRootRel / Math.max(1, h2)));
      const pSlotBaseRoot = pt(xB1 + slotRootRel, ySlotBaseRoot);
      const pSlotLidRoot = pt(xL0 - slotRootRel, ySlotLidRoot);
      paths.push({ type: 'cut', segments: [line('cut', pt(xB1, yBase), pSlotBaseRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pSlotBaseRoot, pt(xHinge, yHingeBase))] });
      paths.push({ type: 'cut', segments: [line('cut', pt(xL0, yBase), pSlotLidRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, yHingeLid), pSlotLidRoot)] });
      const pBaseSpineRim = pt(xHinge, yHingeBase);
      const pLidSpineRim = pt(xHinge, yHingeLid);
      const pBW1 = clampPointToTaperedWallRim(
        pt(xB1 + Math.min(h1 * 0.30, fl1 + Math.max(3.5, slotRootRel + 0.5)), yBase + sgn * wingH1),
        pt(xB1, yBase),
        pBaseSpineRim,
        rim.alpha1Deg,
        1.8
      );
      const pBW2 = clampPointToTaperedWallRim(
        pt(xHinge - Math.min(h1 * 0.24, 9), yBase + sgn * wingH1),
        pt(xB1, yBase),
        pBaseSpineRim,
        rim.alpha1Deg,
        1.8
      );
      const pLW1 = clampPointToTaperedWallRim(
        pt(xHinge + Math.min(h2 * 0.24, 9), yBase + sgn * wingH2),
        pt(xL0, yBase),
        pLidSpineRim,
        rim.alpha2Deg,
        1.8
      );
      const pLW2 = clampPointToTaperedWallRim(
        pt(xL0 - Math.min(h2 * 0.30, fl2 + Math.max(3.5, slotRootRel + 0.5)), yBase + sgn * wingH2),
        pt(xL0, yBase),
        pLidSpineRim,
        rim.alpha2Deg,
        1.8
      );
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pSlotBaseRoot, pBW1, pBW2, pBaseSpineRim],
          [0, Math.min(rW1, 4.5), Math.min(rW1, 4.5), 0]
        ),
      });
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pLidSpineRim, pLW1, pLW2, pt(xL0 - slotRootRel, ySlotLidRoot)],
          [0, Math.min(rW2, 4.5), Math.min(rW2, 4.5), 0]
        ),
      });
    }

    // Left Base Front Wall + Curved Front Locking Slit (matched strictly to narrow tongue neck!)
    const xFrontOut = xB0 - h1;
    paths.push({ type: 'cut', segments: [line('cut', pt(xFrontOut, y0 - fl1), pt(xFrontOut, y1 + fl1))] });

    const tongueW = Math.min(46, Math.max(24, bB * 0.34));
    const tongueD = Math.min(18, Math.max(12, h2 * 0.44));
    const neckHalf = tongueW * 0.38;
    const barbOut = Math.min(3.8, Math.max(2.6, tongueW * 0.10));
    const earHalf = neckHalf + barbOut; // Wider than the receiving slit on BOTH sides!
    const slitHalfW = neckHalf + Math.max(0.7, d * 1.1); // Strictly narrower than earHalf so barbs lock firmly!
    const xSlitCenter = xFrontOut + Math.min(h1 * 0.45, Math.max(10, tongueD * 0.85));
    const smileArch = Math.min(3.5, h1 * 0.08);
    paths.push({
      type: 'cut',
      segments: buildFilletedMixedSegments(
        [
          pt(xSlitCenter + smileArch, yMidB - slitHalfW),
          pt(xSlitCenter - smileArch, yMidB - slitHalfW * 0.55),
          pt(xSlitCenter - smileArch, yMidB + slitHalfW * 0.55),
          pt(xSlitCenter + smileArch, yMidB + slitHalfW),
        ],
        [0, 3.0, 3.0, 0]
      ),
    });

    // Base Corner Locking Tabs (with positive hook barb) + Base Side Walls with Matching 45° Friction Slits
    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yFlared = yEdge + sgn * fl1;
      const yWallOut = yEdge + sgn * h1;
      const tabReachY = yFlared + sgn * Math.min(26, Math.max(14, h1 * 0.64));
      const tabR = Math.min(7.5, h1 * 0.20);
      const tabInX = xB0 - fl1 - Math.max(3.5, slotRootRel + 0.5);
      const tabOutX = xFrontOut + Math.min(5.0, h1 * 0.14);
      const hookNeckY = yFlared + sgn * Math.min(7.0, h1 * 0.18);
      const yBaseFrontRoot = yEdge + sgn * (fl1 * (slotRootRel / Math.max(1, h1)));
      const pBaseFrontRoot = pt(xB0 - slotRootRel, yBaseFrontRoot);
      paths.push({ type: 'cut', segments: [line('cut', pt(xB0, yEdge), pBaseFrontRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pBaseFrontRoot, pt(xFrontOut, yFlared))] });
      const pBaseFrontOrigin = pt(xB0, yEdge);
      const pBaseFrontRim = pt(xFrontOut, yFlared);
      const pBT1 = clampPointToTaperedWallRim(pt(xFrontOut + 3.2, hookNeckY), pBaseFrontOrigin, pBaseFrontRim, rim.alpha1Deg, 1.4);
      const pBT2 = clampPointToTaperedWallRim(pt(xFrontOut - 1.2, hookNeckY + sgn * 2.5), pBaseFrontOrigin, pBaseFrontRim, rim.alpha1Deg, 1.4);
      const pBT3 = clampPointToTaperedWallRim(pt(tabOutX, tabReachY), pBaseFrontOrigin, pBaseFrontRim, rim.alpha1Deg, 1.8);
      const pBT4 = clampPointToTaperedWallRim(pt(tabInX, tabReachY), pBaseFrontOrigin, pBaseFrontRim, rim.alpha1Deg, 1.8);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pBaseFrontRim, pBT1, pBT2, pBT3, pBT4, pBaseFrontRoot],
          [0, 0.8, 0.8, Math.min(tabR, 4.5), Math.min(tabR, 4.5), 0]
        ),
      });

      const sideR = Math.min(7.0, h1 * 0.18);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xB0, yEdge),
            pt(xB0 - fl1, yWallOut),
            pt(xB1 + fl1, yWallOut),
            pt(xB1, yEdge),
          ],
          [0, sideR, sideR, 0]
        ),
      });
      const sX1 = xB0 + Math.min(18, Math.max(10, bA * 0.12));
      const sY1 = yEdge + sgn * (h1 * 0.28);
      const sX2 = sX1 - Math.min(11, h1 * 0.28);
      const sY2 = yEdge + sgn * (h1 * 0.78);
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(sX1, sY1),
          pt(sX2, sY2),
          pt(sX2 + 2.4, sY2 - sgn * 1.4),
        ]),
      });
    }

    // Right Lid Front Wall with BARBED Flared Locking Tongue (2 retention ears wider than receiving slit!)
    const xLidOut = xL1 + h2;
    const neckDepth = Math.min(4.2, tongueD * 0.28);
    const earPeakX = xLidOut + neckDepth + Math.min(2.5, tongueD * 0.16);
    const tR = Math.min(6.5, (tongueD - neckDepth) * 0.48, earHalf * 0.35);
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [
        pt(xLidOut, y0 - fl2),
        pt(xLidOut, yMidB - neckHalf),
      ]),
    });
    paths.push({
      type: 'crease',
      segments: [line('crease', pt(xLidOut, yMidB - neckHalf), pt(xLidOut, yMidB + neckHalf))],
    });
    // Barbed locking tongue: narrow neck -> flared left/right locking ears (+barbOut each side) -> rounded nose
    paths.push({
      type: 'cut',
      segments: buildFilletedMixedSegments(
        [
          pt(xLidOut, yMidB - neckHalf),
          pt(xLidOut + neckDepth, yMidB - neckHalf),
          pt(earPeakX, yMidB - earHalf),
          pt(xLidOut + tongueD, yMidB - earHalf * 0.62),
          pt(xLidOut + tongueD, yMidB + earHalf * 0.62),
          pt(earPeakX, yMidB + earHalf),
          pt(xLidOut + neckDepth, yMidB + neckHalf),
          pt(xLidOut, yMidB + neckHalf),
        ],
        [0, 0.8, 1.2, tR, tR, 1.2, 0.8, 0]
      ),
    });
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [
        pt(xLidOut, yMidB + neckHalf),
        pt(xLidOut, y1 + fl2),
      ]),
    });

    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yFlared = yEdge + sgn * fl2;
      const yLidWallOut = yEdge + sgn * h2;
      const lTabReachY = yFlared + sgn * Math.min(26, Math.max(14, h2 * 0.64));
      const lTabR = Math.min(7.5, h2 * 0.20);
      const lTabInX = xL1 + fl2 + Math.max(3.5, slotRootRel + 0.5);
      const lTabOutX = xLidOut - Math.min(5.0, h2 * 0.14);
      const lHookNeckY = yFlared + sgn * Math.min(7.0, h2 * 0.18);
      const yLidFrontRoot = yEdge + sgn * (fl2 * (slotRootRel / Math.max(1, h2)));
      const pLidFrontRootS = pt(xL1 + slotRootRel, yLidFrontRoot);
      paths.push({ type: 'cut', segments: [line('cut', pt(xL1, yEdge), pLidFrontRootS)] });
      paths.push({ type: 'crease', segments: [line('crease', pLidFrontRootS, pt(xLidOut, yFlared))] });
      const pLidFrontOrigin = pt(xL1, yEdge);
      const pLidFrontRim = pt(xLidOut, yFlared);
      const pLT1 = clampPointToTaperedWallRim(pt(lTabInX, lTabReachY), pLidFrontOrigin, pLidFrontRim, rim.alpha2Deg, 1.8);
      const pLT2 = clampPointToTaperedWallRim(pt(lTabOutX, lTabReachY), pLidFrontOrigin, pLidFrontRim, rim.alpha2Deg, 1.8);
      const pLT3 = clampPointToTaperedWallRim(pt(xLidOut + 1.2, lHookNeckY + sgn * 2.5), pLidFrontOrigin, pLidFrontRim, rim.alpha2Deg, 1.4);
      const pLT4 = clampPointToTaperedWallRim(pt(xLidOut - 3.2, lHookNeckY), pLidFrontOrigin, pLidFrontRim, rim.alpha2Deg, 1.4);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pLidFrontRootS, pLT1, pLT2, pLT3, pLT4, pLidFrontRim],
          [0, Math.min(lTabR, 4.5), Math.min(lTabR, 4.5), 0.8, 0.8, 0]
        ),
      });

      const lSideR = Math.min(7.0, h2 * 0.18);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xL0, yEdge),
            pt(xL0 - fl2, yLidWallOut),
            pt(xL1 + fl2, yLidWallOut),
            pt(xL1, yEdge),
          ],
          [0, lSideR, lSideR, 0]
        ),
      });
      const lsX1 = xL1 - Math.min(18, Math.max(10, bA * 0.12));
      const lsY1 = yEdge + sgn * (h2 * 0.28);
      const lsX2 = lsX1 + Math.min(11, h2 * 0.28);
      const lsY2 = yEdge + sgn * (h2 * 0.78);
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(lsX1, lsY1),
          pt(lsX2, lsY2),
          pt(lsX2 - 2.4, lsY2 - sgn * 1.4),
        ]),
      });
    }

    const burgerSlotPanels: PanelInfo[] = [
      { index: 0, label: `Base (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'open', x0: xB0, x1: xB1, width: bA },
      { index: 1, label: `Spine (${(h1 + h2).toFixed(0)})`, role: 'dust', x0: xB1, x1: xL0, width: h1 + h2 },
      { index: 2, label: `Lid (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'lid', x0: xL0, x1: xL1, width: bA },
    ];
    return finalizeResult(burgerSlotPanels, [
      { p1: pt(xB0, bB * 0.5), p2: pt(xB1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${bA.toFixed(1)} mm` },
      { p1: pt(xB0 + bA * 0.72, 0), p2: pt(xB0 + bA * 0.72, bB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${bB.toFixed(1)} mm` },
      { p1: pt(xB1, bB * 0.35), p2: pt(xHinge, bB * 0.35), offset: 0, orientation: 'horizontal', textOrientation: h1 < 28 ? 'vertical' : 'horizontal', label: `(h1) ${h1.toFixed(1)} mm` },
      { p1: pt(xHinge, bB * 0.65), p2: pt(xL0, bB * 0.65), offset: 0, orientation: 'horizontal', textOrientation: h2 < 28 ? 'vertical' : 'horizontal', label: `(h2) ${h2.toFixed(1)} mm` },
      { p1: pt(xL0, bB * 0.5), p2: pt(xL1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${bA.toFixed(1)} mm` },
    ]);
}

export function emitAutoCornerGlueTabShared(
  paths: any[],
  ctx: { showGlueMarks: boolean; glueMarkPad: number; clipSegmentToConvexPoly: any },
      xInner: number,
      yInner: number,
      xOuter: number,
      yOuter: number,
      sgn: 1 | -1,
      reach: number,
      /** The wall outlines meeting at this corner: the tab takes the corner over when it leaves less than the double. */
      wallLines?: Array<{ ax: number; ay: number; bx: number; by: number }>
    ): { tip: Point; tookOver: boolean } {
      const dxC = xOuter - xInner;
      const dyC = yOuter - yInner;
      const lenC = Math.max(10, Math.hypot(dxC, dyC));
      const ux = dxC / lenC;
      const uy = dyC / lenC;
      let nx = -uy;
      let ny = ux;
      if (ny * sgn < 0) {
        nx = -nx;
        ny = -ny;
      }

      const relNominal = Math.max(3.0, Math.min(4.5, lenC * 0.16));
      const effReach = Math.min(reach, lenC * 0.78);
      const inBevelNominal = Math.min(lenC * 0.36, Math.max(4.5, effReach * Math.tan(28 * DEG2RAD)));
      const creaseAlphaDeg = Math.atan2(Math.abs(dyC), Math.abs(dxC)) * RAD2DEG;
      const outBevelNominal = Math.min(
        lenC * 0.42,
        Math.max(3.5, effReach * Math.tan(Math.min(55, 2 * creaseAlphaDeg) * DEG2RAD) + 1.5)
      );
      // NOTHING FIXED INSIDE SOMETHING THAT SHRINKS (measured 2026-12-23). rel, inBevel and outBevel carried absolute
      // floors (3.0, 4.5, 3.5) inside a crease whose length shrinks with the box. On a short corner their sum outran the
      // crease that is left, the tab's own two tips crossed, and the drawing failed at H 18..30 while H 32 and above was
      // clean. They are scaled down only when they would outrun it, so a corner that already fits does not move.
      const tabBudget = lenC * 0.95;
      const tabSum = relNominal + inBevelNominal + outBevelNominal;
      const tabScale = tabSum > tabBudget ? tabBudget / tabSum : 1;
      const rel = relNominal * tabScale;
      const inBevel = inBevelNominal * tabScale;
      const outBevel = outBevelNominal * tabScale;

      const pInBase = pt(xInner + ux * rel, yInner + uy * rel);
      const pOutBase = pt(xOuter, yOuter);
      const pOutTip = pt(
        pOutBase.x + nx * effReach - ux * outBevel,
        pOutBase.y + ny * effReach - uy * outBevel
      );
      let pInTip = pt(
        pInBase.x + nx * (effReach * 0.94) + ux * inBevel,
        pInBase.y + ny * (effReach * 0.94) + uy * inBevel
      );
      // NO SLIVER AT THE TAB'S TIP (his rule, 2026-12-23: a gap is 0 when the pieces share a knife, or the double - 3 mm
      // duplex, 5 mm corrugated - and nothing in between). The tab's two long edges converge on the tip; when they stop
      // just short of each other they leave a strip that cannot be stripped - measured glued A100 B30 H30: 0.70 mm,
      // reported as a 1.60 mm sliver at 5.4 degrees. Inside 3 mm the tip is closed: one point, one knife.
      const tipGap = Math.hypot(pOutTip.x - pInTip.x, pOutTip.y - pInTip.y);
      if (tipGap > 1e-6 && tipGap < 3.0) pInTip = pt(pOutTip.x, pOutTip.y);

      paths.push({ type: 'crease', isGlueHinge: true, segments: [line('crease', pInBase, pOutBase)] });
      paths.push({ type: 'cut', segments: [line('cut', pt(xInner, yInner), pInBase)] });
      paths.push({
        type: 'cut',
        isGlueFlap: true,
        segments: polylineToSegments('cut', [pOutBase, pOutTip, pInTip, pInBase]),
      });

      // THE WALL DRAWS UP TO THE TAB AND AWAY FROM IT (main, 2026-12-23). The tab's inner edge runs almost parallel to the
      // wall's diagonal, so two knives 2.32 mm apart leave a strip that cannot be stripped (measured glued A100 B30 H28).
      // Where that strip is under the double, the wall's diagonal is not drawn at all: the tab's edge is the boundary in
      // that span, one knife along the outline instead of a second knife beside it. Where the tab already clears the wall
      // by the double, nothing changes.
      let sliverMM = Number.POSITIVE_INFINITY;
      for (const L of wallLines ?? []) {
        const ldx = L.bx - L.ax;
        const ldy = L.by - L.ay;
        const ll = Math.hypot(ldx, ldy) || 1;
        const dTip = Math.abs(ldx * (pInTip.y - L.ay) - ldy * (pInTip.x - L.ax)) / ll;
        const dBase = Math.abs(ldx * (pInBase.y - L.ay) - ldy * (pInBase.x - L.ax)) / ll;
        const d = Math.min(dTip, dBase);
        if (d < sliverMM) sliverMM = d;
      }
      const tookOver = sliverMM > 1e-6 && sliverMM < 3.0;

      if (ctx.showGlueMarks) {
        const poly = [pInBase, pOutBase, pOutTip, pInTip];
        let area2 = 0;
        for (let k = 0; k < poly.length; k++) {
          const a = poly[k];
          const b = poly[(k + 1) % poly.length];
          area2 += a.x * b.y - b.x * a.y;
        }
        const ccwPoly = area2 >= 0 ? poly : [pInBase, pInTip, pOutTip, pOutBase];
        const safePad = Math.min(ctx.glueMarkPad, effReach * 0.34, lenC * 0.22);
        const cxMid = (pInBase.x + pOutBase.x + pOutTip.x + pInTip.x) * 0.25;
        const cyMid = (pInBase.y + pOutBase.y + pOutTip.y + pInTip.y) * 0.25;

        const angRad = CAD_STANDARDS.BURGER_REAR_SLANT_DEG * DEG2RAD;
        const vx = Math.cos(angRad) * (ux >= 0 ? 1 : -1);
        const vy = Math.sin(angRad) * sgn;
        const mCount = lenC >= 36 ? 4 : 3;
        const spanAlong = Math.max(6, lenC - rel - inBevel * 0.6 - outBevel * 0.6 - 2 * safePad);
        const pitch = mCount > 1 ? spanAlong / (mCount - 1) : 0;

        for (let k = 0; k < mCount; k++) {
          const offsetU = (k - (mCount - 1) * 0.5) * pitch;
          const oxM = cxMid + ux * offsetU;
          const oyM = cyMid + uy * offsetU;
          const clipped = ctx.clipSegmentToConvexPoly(oxM, oyM, vx, vy, ccwPoly, safePad);
          if (clipped && clipped.len >= 2.2) {
            paths.push({
              type: 'glueMark',
              segments: [line('glueMark', clipped.p1, clipped.p2)],
            });
          }
        }
      }

      return { tip: pOutTip, tookOver };
}



/**
 * THE TONGUE'S REACH, from his file 21042800 (2026-12-24). His slit's centre is 29.89 mm from the wall's free edge
 * (near edge 26.59 + 6.60/2), and a slit's centre IS where the tongue lands. Measured on our own geometry, the landing
 * sits at 0.99 x the tongue's reach (h2 20/30/42 -> 11.94/13.10/17.82 for reach 12/13.2/18), so the reach that lands on
 * his slit is 29.89 / 0.99 = 30.20 mm. Our tongue was capped at 18 and could never reach it.
 */
export const BURGER_TONGUE_REACH_MM = 30.20;

/**
 * A DOCUMENTED EXPERIMENT, NOT A SHIPPED STYLE (2026-12-24). Its reference is his file 21042800: the centred cut
 * 36.07 x 6.60, the barbed tongue, and the two V notches carried as points (BURGER_NOTCH_*). It is registered as
 * 'slit-lock' and NOT wired to any family, because his own numbers and ours do not yet agree: his notches leave
 * 49.68 - 27.01 = 22.67 mm of clear space for a tongue and our tongue is 42.56 mm wide, so the notches are refused on
 * every size we have. It stays in the code so the work is not lost; it needs Mido's confirmation before anything is
 * built on it.
 */
export function buildBurgerSlitLock(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    A,
    B,
    burgerH2,
    burgerH1,
    paths,
    buildFilletedMixedSegments,
    finalizeResult,
    emitBurgerRearVentCircles,
  } = ctx;
    // 7A-2. ESKO / ARTIOSCAD / ENGVIEW SIDE-TAB SLIT-LOCK + BARBED FRONT TONGUE BURGER CLAMSHELL
    const bA = A;
    const bB = B;
    const h1 = burgerH1;
    const h2 = burgerH2;
    const rim = computeMatchedBurgerRim(h1, h2, CAD_STANDARDS.BURGER_WALL_FLARE_DEG);
    const fl1 = rim.flRim;
    const fl2 = rim.flRim;
    const flHinge = rim.flRim;

    const xB0 = 0;
    const xB1 = bA;
    const xHinge = xB1 + h1;
    ctx.runtimeMeta.burgerRimFlare = rim.flRim;
    ctx.runtimeMeta.burgerAlpha1Deg = rim.alpha1Deg;
    ctx.runtimeMeta.burgerAlpha2Deg = rim.alpha2Deg;
    ctx.runtimeMeta.burgerHingeX = xHinge;
    const xL0 = xHinge + h2;
    const xL1 = xL0 + bA;
    const y0 = 0;
    const y1 = bB;
    const yMidB = bB * 0.5;

    // Base & Lid floor creases
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y1), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB1, y0), pt(xB1, y1))] });

    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y1), pt(xL1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL1, y0), pt(xL1, y1))] });

    // Clean continuous central rear hinge crease + EXACTLY 2 circular rear vent holes (when enabled)
    paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, y0 - flHinge), pt(xHinge, y1 + flHinge))] });
    emitBurgerRearVentCircles(xHinge, h2, bB);

    // Spine flared creases + 4 rounded inner dust wings (>= 3.0 mm root stripping relief)
    const slotRootRel = Math.max(3.0, roundHalf(d * 2.5));
    for (const sgn of [1, -1] as const) {
      const yBase = sgn === 1 ? y1 : y0;
      const yHingeBase = yBase + sgn * fl1;
      const yHingeLid = yBase + sgn * flHinge;
      const wingH1 = Math.max(12, h1 * 0.80);
      const wingH2 = Math.max(12, h2 * 0.80);
      const rW1 = Math.min((h1 - 6) * 0.44, wingH1 * 0.44);
      const rW2 = Math.min((h2 - 6) * 0.44, wingH2 * 0.44);
      const ySlotBaseRoot = yBase + sgn * (fl1 * (slotRootRel / Math.max(1, h1)));
      const ySlotLidRoot = yBase + sgn * (flHinge * (slotRootRel / Math.max(1, h2)));
      const pSlotBaseRoot = pt(xB1 + slotRootRel, ySlotBaseRoot);
      const pSlotLidRoot = pt(xL0 - slotRootRel, ySlotLidRoot);
      paths.push({ type: 'cut', segments: [line('cut', pt(xB1, yBase), pSlotBaseRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pSlotBaseRoot, pt(xHinge, yHingeBase))] });
      paths.push({ type: 'cut', segments: [line('cut', pt(xL0, yBase), pSlotLidRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, yHingeLid), pSlotLidRoot)] });
      const pBaseSpineRim = pt(xHinge, yHingeBase);
      const pLidSpineRim = pt(xHinge, yHingeLid);
      const pBW1 = clampPointToTaperedWallRim(
        pt(xB1 + Math.min(h1 * 0.30, fl1 + Math.max(3.5, slotRootRel + 0.5)), yBase + sgn * wingH1),
        pt(xB1, yBase),
        pBaseSpineRim,
        rim.alpha1Deg,
        1.8
      );
      const pBW2 = clampPointToTaperedWallRim(
        pt(xHinge - Math.min(h1 * 0.24, 9), yBase + sgn * wingH1),
        pt(xB1, yBase),
        pBaseSpineRim,
        rim.alpha1Deg,
        1.8
      );
      const pLW1 = clampPointToTaperedWallRim(
        pt(xHinge + Math.min(h2 * 0.24, 9), yBase + sgn * wingH2),
        pt(xL0, yBase),
        pLidSpineRim,
        rim.alpha2Deg,
        1.8
      );
      const pLW2 = clampPointToTaperedWallRim(
        pt(xL0 - Math.min(h2 * 0.30, fl2 + Math.max(3.5, slotRootRel + 0.5)), yBase + sgn * wingH2),
        pt(xL0, yBase),
        pLidSpineRim,
        rim.alpha2Deg,
        1.8
      );
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pSlotBaseRoot, pBW1, pBW2, pBaseSpineRim],
          [0, Math.min(rW1, 4.5), Math.min(rW1, 4.5), 0]
        ),
      });
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pLidSpineRim, pLW1, pLW2, pt(xL0 - slotRootRel, ySlotLidRoot)],
          [0, Math.min(rW2, 4.5), Math.min(rW2, 4.5), 0]
        ),
      });
    }

    // Left Base Front Wall + Curved Front Locking Slit (matched strictly to narrow tongue neck!)
    const xFrontOut = xB0 - h1;
    paths.push({ type: 'cut', segments: [line('cut', pt(xFrontOut, y0 - fl1), pt(xFrontOut, y1 + fl1))] });

    const tongueW = Math.min(46, Math.max(24, bB * 0.34));
    const tongueD = BURGER_TONGUE_REACH_MM;
    const neckHalf = tongueW * 0.38;
    const barbOut = Math.min(3.8, Math.max(2.6, tongueW * 0.10));
    const earHalf = neckHalf + barbOut; // Wider than the receiving slit on BOTH sides!
    const slitHalfW = neckHalf + BURGER_SLIT_SIDE_CLEARANCE_MM; // his 0.555 a side (Addendum 39)
    const xSlitCenter = xFrontOut + tongueD; // the slit centres on where the tongue lands
    const smileArch = BURGER_SLIT_ACROSS_MM * 0.5;
    paths.push({
      type: 'cut',
      segments: buildFilletedMixedSegments(
        [
          pt(xSlitCenter + smileArch, yMidB - slitHalfW),
          pt(xSlitCenter - smileArch, yMidB - slitHalfW * 0.55),
          pt(xSlitCenter - smileArch, yMidB + slitHalfW * 0.55),
          pt(xSlitCenter + smileArch, yMidB + slitHalfW),
        ],
        [0, 3.0, 3.0, 0]
      ),
    });
    ctx.lockPairs.push({
      pairKey: 'burger-slit-lock:tongue<->wall-slit',
      kind: 'burger-clasp',
      style: 'burger slit lock: centred barbed tongue through the base front wall slit',
      side: 'slot',
      probe: pt(xSlitCenter, yMidB),
      width: BURGER_SLIT_ALONG_MM,
      height: BURGER_SLIT_ACROSS_MM,
      params: { slitAlong: 2 * slitHalfW, slitAcross: 2 * smileArch, tongueD, neckHalf, earHalf },
    });
    ctx.lockPairs.push({
      pairKey: 'burger-slit-lock:tongue<->wall-slit',
      kind: 'burger-clasp',
      style: 'burger slit lock: centred barbed tongue through the base front wall slit',
      side: 'tab',
      probe: pt(xL1 + h2 + tongueD * 0.5, yMidB),
      width: 2 * earHalf,
      height: tongueD,
      params: { tongueD, neckHalf, earHalf },
    });

    // Base Corner Locking Tabs (with positive hook barb) + Base Side Walls with Matching 45° Friction Slits
    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yFlared = yEdge + sgn * fl1;
      const yWallOut = yEdge + sgn * h1;
      const tabReachY = yFlared + sgn * Math.min(26, Math.max(14, h1 * 0.64));
      const tabR = Math.min(7.5, h1 * 0.20);
      const tabInX = xB0 - fl1 - Math.max(3.5, slotRootRel + 0.5);
      const tabOutX = xFrontOut + Math.min(5.0, h1 * 0.14);
      const hookNeckY = yFlared + sgn * Math.min(7.0, h1 * 0.18);
      const yBaseFrontRoot = yEdge + sgn * (fl1 * (slotRootRel / Math.max(1, h1)));
      const pBaseFrontRoot = pt(xB0 - slotRootRel, yBaseFrontRoot);
      paths.push({ type: 'cut', segments: [line('cut', pt(xB0, yEdge), pBaseFrontRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pBaseFrontRoot, pt(xFrontOut, yFlared))] });
      const pBaseFrontOrigin = pt(xB0, yEdge);
      const pBaseFrontRim = pt(xFrontOut, yFlared);
      const pBT1 = clampPointToTaperedWallRim(pt(xFrontOut + 3.2, hookNeckY), pBaseFrontOrigin, pBaseFrontRim, rim.alpha1Deg, 1.4);
      const pBT2 = clampPointToTaperedWallRim(pt(xFrontOut - 1.2, hookNeckY + sgn * 2.5), pBaseFrontOrigin, pBaseFrontRim, rim.alpha1Deg, 1.4);
      const pBT3 = clampPointToTaperedWallRim(pt(tabOutX, tabReachY), pBaseFrontOrigin, pBaseFrontRim, rim.alpha1Deg, 1.8);
      const pBT4 = clampPointToTaperedWallRim(pt(tabInX, tabReachY), pBaseFrontOrigin, pBaseFrontRim, rim.alpha1Deg, 1.8);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pBaseFrontRim, pBT1, pBT2, pBT3, pBT4, pBaseFrontRoot],
          [0, 0.8, 0.8, Math.min(tabR, 4.5), Math.min(tabR, 4.5), 0]
        ),
      });

      const sideR = Math.min(7.0, h1 * 0.18);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xB0, yEdge),
            pt(xB0 - fl1, yWallOut),
            pt(xB1 + fl1, yWallOut),
            pt(xB1, yEdge),
          ],
          [0, sideR, sideR, 0]
        ),
      });
      const sX1 = xB0 + Math.min(18, Math.max(10, bA * 0.12));
      const sY1 = yEdge + sgn * (h1 * 0.28);
      const sX2 = sX1 - Math.min(11, h1 * 0.28);
      const sY2 = yEdge + sgn * (h1 * 0.78);
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(sX1, sY1),
          pt(sX2, sY2),
          pt(sX2 + 2.4, sY2 - sgn * 1.4),
        ]),
      });
    }

    // Right Lid Front Wall with BARBED Flared Locking Tongue (2 retention ears wider than receiving slit!)
    const xLidOut = xL1 + h2;
    const neckDepth = Math.min(4.2, tongueD * 0.28);
    const earPeakX = xLidOut + neckDepth + Math.min(2.5, tongueD * 0.16);
    const tR = Math.min(6.5, (tongueD - neckDepth) * 0.48, earHalf * 0.35);
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [
        pt(xLidOut, y0 - fl2),
        pt(xLidOut, yMidB - neckHalf),
      ]),
    });
    paths.push({
      type: 'crease',
      segments: [line('crease', pt(xLidOut, yMidB - neckHalf), pt(xLidOut, yMidB + neckHalf))],
    });
    // Barbed locking tongue: narrow neck -> flared left/right locking ears (+barbOut each side) -> rounded nose
    paths.push({
      type: 'cut',
      segments: buildFilletedMixedSegments(
        [
          pt(xLidOut, yMidB - neckHalf),
          pt(xLidOut + neckDepth, yMidB - neckHalf),
          pt(earPeakX, yMidB - earHalf),
          pt(xLidOut + tongueD, yMidB - earHalf * 0.62),
          pt(xLidOut + tongueD, yMidB + earHalf * 0.62),
          pt(earPeakX, yMidB + earHalf),
          pt(xLidOut + neckDepth, yMidB + neckHalf),
          pt(xLidOut, yMidB + neckHalf),
        ],
        [0, 0.8, 1.2, tR, tR, 1.2, 0.8, 0]
      ),
    });
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [
        pt(xLidOut, yMidB + neckHalf),
        pt(xLidOut, y1 + fl2),
      ]),
    });

    // HIS TWO V NOTCHES ON THE PANEL'S OUTER EDGE (his file 21042800; see the constants' note for the evidence limit).
    for (const sgn of [1, -1] as const) {
      const yEnd = sgn === 1 ? y1 : y0;
      const edgeLen = Math.abs(y1 - y0);
      if (edgeLen < BURGER_NOTCH_GAP_MM) {
        throw new Error(
          `This burger panel edge is ${edgeLen.toFixed(2)} mm long and the two notches need ${BURGER_NOTCH_GAP_MM.toFixed(2)} mm ` +
            `between their apexes; the shape cannot be drawn on an edge this short.`
        );
      }
      const offsetFromEnd = (edgeLen - BURGER_NOTCH_GAP_MM) / 2;
      const yApex = yEnd - sgn * offsetFromEnd;
      const halfMouth = BURGER_NOTCH_MOUTH_MM * 0.5;
      if (Math.abs(yApex - yMidB) < halfMouth + earHalf) continue; // it would run into the tongue
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(xLidOut, yApex + sgn * halfMouth),
          pt(xLidOut - BURGER_NOTCH_DEPTH_MM, yApex),
          pt(xLidOut, yApex - sgn * halfMouth),
        ]),
      });
    }

    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yFlared = yEdge + sgn * fl2;
      const yLidWallOut = yEdge + sgn * h2;
      const lTabReachY = yFlared + sgn * Math.min(26, Math.max(14, h2 * 0.64));
      const lTabR = Math.min(7.5, h2 * 0.20);
      const lTabInX = xL1 + fl2 + Math.max(3.5, slotRootRel + 0.5);
      const lTabOutX = xLidOut - Math.min(5.0, h2 * 0.14);
      const lHookNeckY = yFlared + sgn * Math.min(7.0, h2 * 0.18);
      const yLidFrontRoot = yEdge + sgn * (fl2 * (slotRootRel / Math.max(1, h2)));
      const pLidFrontRootS = pt(xL1 + slotRootRel, yLidFrontRoot);
      paths.push({ type: 'cut', segments: [line('cut', pt(xL1, yEdge), pLidFrontRootS)] });
      paths.push({ type: 'crease', segments: [line('crease', pLidFrontRootS, pt(xLidOut, yFlared))] });
      const pLidFrontOrigin = pt(xL1, yEdge);
      const pLidFrontRim = pt(xLidOut, yFlared);
      const pLT1 = clampPointToTaperedWallRim(pt(lTabInX, lTabReachY), pLidFrontOrigin, pLidFrontRim, rim.alpha2Deg, 1.8);
      const pLT2 = clampPointToTaperedWallRim(pt(lTabOutX, lTabReachY), pLidFrontOrigin, pLidFrontRim, rim.alpha2Deg, 1.8);
      const pLT3 = clampPointToTaperedWallRim(pt(xLidOut + 1.2, lHookNeckY + sgn * 2.5), pLidFrontOrigin, pLidFrontRim, rim.alpha2Deg, 1.4);
      const pLT4 = clampPointToTaperedWallRim(pt(xLidOut - 3.2, lHookNeckY), pLidFrontOrigin, pLidFrontRim, rim.alpha2Deg, 1.4);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pLidFrontRootS, pLT1, pLT2, pLT3, pLT4, pLidFrontRim],
          [0, Math.min(lTabR, 4.5), Math.min(lTabR, 4.5), 0.8, 0.8, 0]
        ),
      });

      const lSideR = Math.min(7.0, h2 * 0.18);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xL0, yEdge),
            pt(xL0 - fl2, yLidWallOut),
            pt(xL1 + fl2, yLidWallOut),
            pt(xL1, yEdge),
          ],
          [0, lSideR, lSideR, 0]
        ),
      });
      const lsX1 = xL1 - Math.min(18, Math.max(10, bA * 0.12));
      const lsY1 = yEdge + sgn * (h2 * 0.28);
      const lsX2 = lsX1 + Math.min(11, h2 * 0.28);
      const lsY2 = yEdge + sgn * (h2 * 0.78);
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(lsX1, lsY1),
          pt(lsX2, lsY2),
          pt(lsX2 - 2.4, lsY2 - sgn * 1.4),
        ]),
      });
    }

    const burgerSlotPanels: PanelInfo[] = [
      { index: 0, label: `Base (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'open', x0: xB0, x1: xB1, width: bA },
      { index: 1, label: `Spine (${(h1 + h2).toFixed(0)})`, role: 'dust', x0: xB1, x1: xL0, width: h1 + h2 },
      { index: 2, label: `Lid (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'lid', x0: xL0, x1: xL1, width: bA },
    ];
    return finalizeResult(burgerSlotPanels, [
      { p1: pt(xB0, bB * 0.5), p2: pt(xB1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${bA.toFixed(1)} mm` },
      { p1: pt(xB0 + bA * 0.72, 0), p2: pt(xB0 + bA * 0.72, bB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${bB.toFixed(1)} mm` },
      { p1: pt(xB1, bB * 0.35), p2: pt(xHinge, bB * 0.35), offset: 0, orientation: 'horizontal', textOrientation: h1 < 28 ? 'vertical' : 'horizontal', label: `(h1) ${h1.toFixed(1)} mm` },
      { p1: pt(xHinge, bB * 0.65), p2: pt(xL0, bB * 0.65), offset: 0, orientation: 'horizontal', textOrientation: h2 < 28 ? 'vertical' : 'horizontal', label: `(h2) ${h2.toFixed(1)} mm` },
      { p1: pt(xL0, bB * 0.5), p2: pt(xL1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${bA.toFixed(1)} mm` },
    ]);
}

export function buildBurgerTabOverLock(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    A,
    B,
    burgerH2,
    burgerH1,
    paths,
    buildFilletedMixedSegments,
    finalizeResult,
    emitBurgerRearVentCircles,
  } = ctx;
    // 7A-2. ESKO / ARTIOSCAD / ENGVIEW SIDE-TAB SLIT-LOCK + BARBED FRONT TONGUE BURGER CLAMSHELL
    const bA = A;
    const bB = B;
    const h1 = burgerH1;
    const h2 = burgerH2;
    const rim = computeMatchedBurgerRim(h1, h2, CAD_STANDARDS.BURGER_WALL_FLARE_DEG);
    const fl1 = rim.flRim;
    const fl2 = rim.flRim;
    const flHinge = rim.flRim;

    const xB0 = 0;
    const xB1 = bA;
    const xHinge = xB1 + h1;
    ctx.runtimeMeta.burgerRimFlare = rim.flRim;
    ctx.runtimeMeta.burgerAlpha1Deg = rim.alpha1Deg;
    ctx.runtimeMeta.burgerAlpha2Deg = rim.alpha2Deg;
    ctx.runtimeMeta.burgerHingeX = xHinge;
    const xL0 = xHinge + h2;
    const xL1 = xL0 + bA;
    const y0 = 0;
    const y1 = bB;
    const yMidB = bB * 0.5;

    // Base & Lid floor creases
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y1), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB1, y0), pt(xB1, y1))] });

    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y1), pt(xL1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL1, y0), pt(xL1, y1))] });

    // Clean continuous central rear hinge crease + EXACTLY 2 circular rear vent holes (when enabled)
    paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, y0 - flHinge), pt(xHinge, y1 + flHinge))] });
    emitBurgerRearVentCircles(xHinge, h2, bB);

    // Spine flared creases + 4 rounded inner dust wings (>= 3.0 mm root stripping relief)
    const slotRootRel = Math.max(3.0, roundHalf(d * 2.5));
    for (const sgn of [1, -1] as const) {
      const yBase = sgn === 1 ? y1 : y0;
      const yHingeBase = yBase + sgn * fl1;
      const yHingeLid = yBase + sgn * flHinge;
      const wingH1 = Math.max(12, h1 * 0.80);
      const wingH2 = Math.max(12, h2 * 0.80);
      const rW1 = Math.min((h1 - 6) * 0.44, wingH1 * 0.44);
      const rW2 = Math.min((h2 - 6) * 0.44, wingH2 * 0.44);
      const ySlotBaseRoot = yBase + sgn * (fl1 * (slotRootRel / Math.max(1, h1)));
      const ySlotLidRoot = yBase + sgn * (flHinge * (slotRootRel / Math.max(1, h2)));
      const pSlotBaseRoot = pt(xB1 + slotRootRel, ySlotBaseRoot);
      const pSlotLidRoot = pt(xL0 - slotRootRel, ySlotLidRoot);
      paths.push({ type: 'cut', segments: [line('cut', pt(xB1, yBase), pSlotBaseRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pSlotBaseRoot, pt(xHinge, yHingeBase))] });
      paths.push({ type: 'cut', segments: [line('cut', pt(xL0, yBase), pSlotLidRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, yHingeLid), pSlotLidRoot)] });
      const pBaseSpineRim = pt(xHinge, yHingeBase);
      const pLidSpineRim = pt(xHinge, yHingeLid);
      const pBW1 = clampPointToTaperedWallRim(
        pt(xB1 + Math.min(h1 * 0.30, fl1 + Math.max(3.5, slotRootRel + 0.5)), yBase + sgn * wingH1),
        pt(xB1, yBase),
        pBaseSpineRim,
        rim.alpha1Deg,
        1.8
      );
      const pBW2 = clampPointToTaperedWallRim(
        pt(xHinge - Math.min(h1 * 0.24, 9), yBase + sgn * wingH1),
        pt(xB1, yBase),
        pBaseSpineRim,
        rim.alpha1Deg,
        1.8
      );
      const pLW1 = clampPointToTaperedWallRim(
        pt(xHinge + Math.min(h2 * 0.24, 9), yBase + sgn * wingH2),
        pt(xL0, yBase),
        pLidSpineRim,
        rim.alpha2Deg,
        1.8
      );
      const pLW2 = clampPointToTaperedWallRim(
        pt(xL0 - Math.min(h2 * 0.30, fl2 + Math.max(3.5, slotRootRel + 0.5)), yBase + sgn * wingH2),
        pt(xL0, yBase),
        pLidSpineRim,
        rim.alpha2Deg,
        1.8
      );
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pSlotBaseRoot, pBW1, pBW2, pBaseSpineRim],
          [0, Math.min(rW1, 4.5), Math.min(rW1, 4.5), 0]
        ),
      });
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pLidSpineRim, pLW1, pLW2, pt(xL0 - slotRootRel, ySlotLidRoot)],
          [0, Math.min(rW2, 4.5), Math.min(rW2, 4.5), 0]
        ),
      });
    }

    // Left Base Front Wall + Curved Front Locking Slit (matched strictly to narrow tongue neck!)
    const xFrontOut = xB0 - h1;
    // THE LOCK ON THE WALL'S OWN EDGE (his file 21042800): the edge tapers in at both corners, then a triangular
    // protrusion centred on the wall's mid-line comes back out. Measured on his drawing: corner inset 41.56,
    // protrusion 7.26 proud, spanning 123.32 of a 231.65 wall (53.23%). Carried as points; the wall's length and its
    // mid-line are the parametric parts.
    {
      const wallLen = Math.abs(y1 - y0);
      const pinSpan = wallLen * BURGER_LOCK_PIN_SPAN_RATIO;
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(xFrontOut + BURGER_LOCK_CORNER_INSET_MM, y0 - fl1),
          pt(xFrontOut + BURGER_LOCK_PIN_DEPTH_MM, yMidB - pinSpan * 0.5),
          pt(xFrontOut, yMidB),
          pt(xFrontOut + BURGER_LOCK_PIN_DEPTH_MM, yMidB + pinSpan * 0.5),
          pt(xFrontOut + BURGER_LOCK_CORNER_INSET_MM, y1 + fl1),
        ]),
      });
    }

    const tongueW = Math.min(46, Math.max(24, bB * 0.34));
    const tongueD = BURGER_TONGUE_REACH_MM;
    const neckHalf = tongueW * 0.38;
    const barbOut = Math.min(3.8, Math.max(2.6, tongueW * 0.10));
    const earHalf = neckHalf + barbOut; // Wider than the receiving slit on BOTH sides!
    const slitHalfW = neckHalf + BURGER_SLIT_SIDE_CLEARANCE_MM; // his 0.555 a side (Addendum 39)
    const xSlitCenter = xFrontOut + tongueD; // the slit centres on where the tongue lands
    const smileArch = BURGER_SLIT_ACROSS_MM * 0.5;
    paths.push({
      type: 'cut',
      segments: buildFilletedMixedSegments(
        [
          pt(xSlitCenter + smileArch, yMidB - slitHalfW),
          pt(xSlitCenter - smileArch, yMidB - slitHalfW * 0.55),
          pt(xSlitCenter - smileArch, yMidB + slitHalfW * 0.55),
          pt(xSlitCenter + smileArch, yMidB + slitHalfW),
        ],
        [0, 3.0, 3.0, 0]
      ),
    });
    ctx.lockPairs.push({
      pairKey: 'burger-tab-over-lock:wall-lock<->lid-opening',
      kind: 'burger-clasp',
      style: 'burger tab over lock: the wall edge carries the lock, the lid flap comes down over it',
      side: 'tab',
      probe: pt(xFrontOut + BURGER_LOCK_PIN_DEPTH_MM * 0.5, yMidB),
      width: Math.abs(y1 - y0) * BURGER_LOCK_PIN_SPAN_RATIO,
      height: BURGER_LOCK_PIN_DEPTH_MM,
      params: { pinDepth: BURGER_LOCK_PIN_DEPTH_MM, pinSpan: Math.abs(y1 - y0) * BURGER_LOCK_PIN_SPAN_RATIO },
    });
    ctx.lockPairs.push({
      pairKey: 'burger-tab-over-lock:wall-lock<->lid-opening',
      kind: 'burger-clasp',
      style: 'burger tab over lock: the wall edge carries the lock, the lid flap comes down over it',
      side: 'slot',
      probe: pt(xL1 + h2 - 2, yMidB),
      width: BURGER_NOTCH_GAP_MM - BURGER_NOTCH_MOUTH_MM,
      height: BURGER_NOTCH_DEPTH_MM,
      params: { clear: BURGER_NOTCH_GAP_MM - BURGER_NOTCH_MOUTH_MM, notchDepth: BURGER_NOTCH_DEPTH_MM },
    });

    // Base Corner Locking Tabs (with positive hook barb) + Base Side Walls with Matching 45° Friction Slits
    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yFlared = yEdge + sgn * fl1;
      const yWallOut = yEdge + sgn * h1;
      const tabReachY = yFlared + sgn * Math.min(26, Math.max(14, h1 * 0.64));
      const tabR = Math.min(7.5, h1 * 0.20);
      const tabInX = xB0 - fl1 - Math.max(3.5, slotRootRel + 0.5);
      const tabOutX = xFrontOut + Math.min(5.0, h1 * 0.14);
      const hookNeckY = yFlared + sgn * Math.min(7.0, h1 * 0.18);
      const yBaseFrontRoot = yEdge + sgn * (fl1 * (slotRootRel / Math.max(1, h1)));
      const pBaseFrontRoot = pt(xB0 - slotRootRel, yBaseFrontRoot);
      paths.push({ type: 'cut', segments: [line('cut', pt(xB0, yEdge), pBaseFrontRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pBaseFrontRoot, pt(xFrontOut, yFlared))] });
      const pBaseFrontOrigin = pt(xB0, yEdge);
      const pBaseFrontRim = pt(xFrontOut, yFlared);
      const pBT1 = clampPointToTaperedWallRim(pt(xFrontOut + 3.2, hookNeckY), pBaseFrontOrigin, pBaseFrontRim, rim.alpha1Deg, 1.4);
      const pBT2 = clampPointToTaperedWallRim(pt(xFrontOut - 1.2, hookNeckY + sgn * 2.5), pBaseFrontOrigin, pBaseFrontRim, rim.alpha1Deg, 1.4);
      const pBT3 = clampPointToTaperedWallRim(pt(tabOutX, tabReachY), pBaseFrontOrigin, pBaseFrontRim, rim.alpha1Deg, 1.8);
      const pBT4 = clampPointToTaperedWallRim(pt(tabInX, tabReachY), pBaseFrontOrigin, pBaseFrontRim, rim.alpha1Deg, 1.8);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pBaseFrontRim, pBT1, pBT2, pBT3, pBT4, pBaseFrontRoot],
          [0, 0.8, 0.8, Math.min(tabR, 4.5), Math.min(tabR, 4.5), 0]
        ),
      });

      const sideR = Math.min(7.0, h1 * 0.18);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xB0, yEdge),
            pt(xB0 - fl1, yWallOut),
            pt(xB1 + fl1, yWallOut),
            pt(xB1, yEdge),
          ],
          [0, sideR, sideR, 0]
        ),
      });
      const sX1 = xB0 + Math.min(18, Math.max(10, bA * 0.12));
      const sY1 = yEdge + sgn * (h1 * 0.28);
      const sX2 = sX1 - Math.min(11, h1 * 0.28);
      const sY2 = yEdge + sgn * (h1 * 0.78);
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(sX1, sY1),
          pt(sX2, sY2),
          pt(sX2 + 2.4, sY2 - sgn * 1.4),
        ]),
      });
    }

    // THE TAB OVER THE LOCK (his file 21042800). This construction has no protruding tongue: the material left
    // between the two V notches IS the tab, and the lock is a protrusion on the front wall's own edge. The flap's edge
    // is one continuous knife from end to end - removing the tongue without this line left the panel open at its
    // mid-height, which the fold rig showed as no face at all between x 920 and 962.
    const xLidOut = xL1 + h2;
    paths.push({ type: 'cut', segments: [line('cut', pt(xLidOut, y0 - fl2), pt(xLidOut, y1 + fl2))] });

    // HIS TWO V NOTCHES ON THE PANEL'S OUTER EDGE (his file 21042800; see the constants' note for the evidence limit).
    for (const sgn of [1, -1] as const) {
      const yEnd = sgn === 1 ? y1 : y0;
      const edgeLen = Math.abs(y1 - y0);
      if (edgeLen < BURGER_NOTCH_GAP_MM) {
        throw new Error(
          `This burger panel edge is ${edgeLen.toFixed(2)} mm long and the two notches need ${BURGER_NOTCH_GAP_MM.toFixed(2)} mm ` +
            `between their apexes; the shape cannot be drawn on an edge this short.`
        );
      }
      const offsetFromEnd = (edgeLen - BURGER_NOTCH_GAP_MM) / 2;
      const yApex = yEnd - sgn * offsetFromEnd;
      const halfMouth = BURGER_NOTCH_MOUTH_MM * 0.5;
      if (Math.abs(yApex - yMidB) < halfMouth + earHalf) continue; // it would run into the tongue
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(xLidOut, yApex + sgn * halfMouth),
          pt(xLidOut - BURGER_NOTCH_DEPTH_MM, yApex),
          pt(xLidOut, yApex - sgn * halfMouth),
        ]),
      });
    }

    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yFlared = yEdge + sgn * fl2;
      const yLidWallOut = yEdge + sgn * h2;
      const lTabReachY = yFlared + sgn * Math.min(26, Math.max(14, h2 * 0.64));
      const lTabR = Math.min(7.5, h2 * 0.20);
      const lTabInX = xL1 + fl2 + Math.max(3.5, slotRootRel + 0.5);
      const lTabOutX = xLidOut - Math.min(5.0, h2 * 0.14);
      const lHookNeckY = yFlared + sgn * Math.min(7.0, h2 * 0.18);
      const yLidFrontRoot = yEdge + sgn * (fl2 * (slotRootRel / Math.max(1, h2)));
      const pLidFrontRootS = pt(xL1 + slotRootRel, yLidFrontRoot);
      paths.push({ type: 'cut', segments: [line('cut', pt(xL1, yEdge), pLidFrontRootS)] });
      paths.push({ type: 'crease', segments: [line('crease', pLidFrontRootS, pt(xLidOut, yFlared))] });
      const pLidFrontOrigin = pt(xL1, yEdge);
      const pLidFrontRim = pt(xLidOut, yFlared);
      const pLT1 = clampPointToTaperedWallRim(pt(lTabInX, lTabReachY), pLidFrontOrigin, pLidFrontRim, rim.alpha2Deg, 1.8);
      const pLT2 = clampPointToTaperedWallRim(pt(lTabOutX, lTabReachY), pLidFrontOrigin, pLidFrontRim, rim.alpha2Deg, 1.8);
      const pLT3 = clampPointToTaperedWallRim(pt(xLidOut + 1.2, lHookNeckY + sgn * 2.5), pLidFrontOrigin, pLidFrontRim, rim.alpha2Deg, 1.4);
      const pLT4 = clampPointToTaperedWallRim(pt(xLidOut - 3.2, lHookNeckY), pLidFrontOrigin, pLidFrontRim, rim.alpha2Deg, 1.4);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pLidFrontRootS, pLT1, pLT2, pLT3, pLT4, pLidFrontRim],
          [0, Math.min(lTabR, 4.5), Math.min(lTabR, 4.5), 0.8, 0.8, 0]
        ),
      });

      const lSideR = Math.min(7.0, h2 * 0.18);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xL0, yEdge),
            pt(xL0 - fl2, yLidWallOut),
            pt(xL1 + fl2, yLidWallOut),
            pt(xL1, yEdge),
          ],
          [0, lSideR, lSideR, 0]
        ),
      });
      const lsX1 = xL1 - Math.min(18, Math.max(10, bA * 0.12));
      const lsY1 = yEdge + sgn * (h2 * 0.28);
      const lsX2 = lsX1 + Math.min(11, h2 * 0.28);
      const lsY2 = yEdge + sgn * (h2 * 0.78);
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(lsX1, lsY1),
          pt(lsX2, lsY2),
          pt(lsX2 - 2.4, lsY2 - sgn * 1.4),
        ]),
      });
    }

    const burgerSlotPanels: PanelInfo[] = [
      { index: 0, label: `Base (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'open', x0: xB0, x1: xB1, width: bA },
      { index: 1, label: `Spine (${(h1 + h2).toFixed(0)})`, role: 'dust', x0: xB1, x1: xL0, width: h1 + h2 },
      { index: 2, label: `Lid (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'lid', x0: xL0, x1: xL1, width: bA },
    ];
    return finalizeResult(burgerSlotPanels, [
      { p1: pt(xB0, bB * 0.5), p2: pt(xB1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${bA.toFixed(1)} mm` },
      { p1: pt(xB0 + bA * 0.72, 0), p2: pt(xB0 + bA * 0.72, bB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${bB.toFixed(1)} mm` },
      { p1: pt(xB1, bB * 0.35), p2: pt(xHinge, bB * 0.35), offset: 0, orientation: 'horizontal', textOrientation: h1 < 28 ? 'vertical' : 'horizontal', label: `(h1) ${h1.toFixed(1)} mm` },
      { p1: pt(xHinge, bB * 0.65), p2: pt(xL0, bB * 0.65), offset: 0, orientation: 'horizontal', textOrientation: h2 < 28 ? 'vertical' : 'horizontal', label: `(h2) ${h2.toFixed(1)} mm` },
      { p1: pt(xL0, bB * 0.5), p2: pt(xL1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${bA.toFixed(1)} mm` },
    ]);
}

export function buildBurgerFrontHookLock(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    A,
    B,
    burgerH2,
    burgerH1,
    paths,
    buildFilletedMixedSegments,
    finalizeResult,
    emitBurgerRearVentCircles,
    } = ctx;
    const bA = A;
    const bB = B;
    // THE LID'S WIDTH IS THE BASE'S PLUS THE CLEARANCE (measured on his file: A 110, B 94, TopW 106 - the lid's top
    // width is 4.00 mm less than the base's A, so that lid sits inside the base and the clearance is negative). Zero
    // means the lid is the base's size, which is what this builder drew before the input existed, so the default
    // drawing does not move. The depth (B) has no such relation in any of his files and is left alone, not guessed.
    // READ FROM THE PARAM, NOT FROM ctx: the resolved field burgerLidOverBaseMM is on the shared context (sharedContext.ts
    // line 4451) but it does not reach this handler - measured 2026-12-23 by printing (ctx as any).burgerLidOverBaseMM in
    // the builder and getting undefined for all three values of the input. The param itself always arrives, so the value
    // is taken from there and the ctx gap is written down rather than papered over.
    const lidOverBase = Number.isFinite(Number((raw as any).burgerLidOverBaseMM)) ? Number((raw as any).burgerLidOverBaseMM) : 0;
    const lidA = bA + lidOverBase;
    // THE DEPTH OFFSET, THE SECOND NUMBER (Mido, 2026-12-23: two fields). His file's lid is 1.00 mm shallower than its
    // base as well as 4.00 narrower, and the two are independent, so they are two inputs and not one scaled by a ratio.
    // The lid shrinks about its own centre line, so yMidB (the tongue's centre) needs no change.
    const lidOverBaseDepth = Number.isFinite(Number((raw as any).burgerLidOverBaseDepthMM)) ? Number((raw as any).burgerLidOverBaseDepthMM) : 0;
    const lidDepth = bB + lidOverBaseDepth;
    const h1 = burgerH1;
    const h2 = burgerH2;
    const rim = computeMatchedBurgerRim(h1, h2, CAD_STANDARDS.BURGER_WALL_FLARE_DEG);
    const fl1 = rim.flRim;
    const fl2 = rim.flRim;
    const flHinge = rim.flRim;

    const xB0 = 0;
    const xB1 = bA;
    const xHinge = xB1 + h1;
    ctx.runtimeMeta.burgerRimFlare = rim.flRim;
    ctx.runtimeMeta.burgerAlpha1Deg = rim.alpha1Deg;
    ctx.runtimeMeta.burgerAlpha2Deg = rim.alpha2Deg;
    ctx.runtimeMeta.burgerHingeX = xHinge;
    const xL0 = xHinge + h2;
    const xL1 = xL0 + lidA;
    const y0 = 0;
    const y1 = bB;
    // The lid's own depth edges. At a zero offset they are y0 and y1 exactly, so every drawing made before the offset
    // existed comes out identical; with an offset the lid shrinks about its centre line.
    const lidY0 = y0 + (bB - lidDepth) / 2;
    const lidY1 = lidY0 + lidDepth;

    // Base Panel (xB0..xB1, y0..y1) Creases
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y1), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB1, y0), pt(xB1, y1))] });

    // Lid Panel (xL0..xL1, y0..y1) Creases
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, lidY0), pt(xL1, lidY0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, lidY1), pt(xL1, lidY1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, lidY0), pt(xL0, lidY1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL1, lidY0), pt(xL1, lidY1))] });

    // Clean continuous central spine hinge crease + EXACTLY 2 circular rear vent holes (when enabled)
    paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, y0 - flHinge), pt(xHinge, y1 + flHinge))] });
    emitBurgerRearVentCircles(xHinge, h2, bB);

    // 4 Smooth Rounded-Arch Spine Dust Wings (>= 3.0 mm root stripping relief)
    const hookRootRel = Math.max(3.0, roundHalf(d * 2.5));
    for (const sgn of [1, -1] as const) {
      const yBase = sgn === 1 ? y1 : y0;
      const yHingeBase = yBase + sgn * fl1;
      const yHingeLid = yBase + sgn * flHinge;
      const wingH1 = Math.max(14, h1 * 0.88);
      const wingH2 = Math.max(14, h2 * 0.88);
      const rW1 = Math.min((h1 - 6) * 0.46, wingH1 * 0.44);
      const rW2 = Math.min((h2 - 6) * 0.46, wingH2 * 0.44);
      const yHookBaseRoot = yBase + sgn * (fl1 * (hookRootRel / Math.max(1, h1)));
      const yHookLidRoot = yBase + sgn * (flHinge * (hookRootRel / Math.max(1, h2)));
      const pHookBaseRoot = pt(xB1 + hookRootRel, yHookBaseRoot);
      const pHookLidRoot = pt(xL0 - hookRootRel, yHookLidRoot);
      paths.push({ type: 'cut', segments: [line('cut', pt(xB1, yBase), pHookBaseRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pHookBaseRoot, pt(xHinge, yHingeBase))] });
      paths.push({ type: 'cut', segments: [line('cut', pt(xL0, yBase), pHookLidRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, yHingeLid), pHookLidRoot)] });
      const pHookBaseRim = pt(xHinge, yHingeBase);
      const pHookLidRim = pt(xHinge, yHingeLid);
      const pHBW1 = clampPointToTaperedWallRim(
        pt(xB1 + Math.min(h1 * 0.28, fl1 + Math.max(3.5, hookRootRel + 0.5)), yBase + sgn * wingH1),
        pt(xB1, yBase),
        pHookBaseRim,
        rim.alpha1Deg,
        1.8
      );
      const pHBW2 = clampPointToTaperedWallRim(
        pt(xHinge - Math.min(h1 * 0.24, 9), yBase + sgn * wingH1),
        pt(xB1, yBase),
        pHookBaseRim,
        rim.alpha1Deg,
        1.8
      );
      const pHLW1 = clampPointToTaperedWallRim(
        pt(xHinge + Math.min(h2 * 0.24, 9), yBase + sgn * wingH2),
        pt(xL0, yBase),
        pHookLidRim,
        rim.alpha2Deg,
        1.8
      );
      const pHLW2 = clampPointToTaperedWallRim(
        pt(xL0 - Math.min(h2 * 0.28, fl2 + Math.max(3.5, hookRootRel + 0.5)), yBase + sgn * wingH2),
        pt(xL0, yBase),
        pHookLidRim,
        rim.alpha2Deg,
        1.8
      );
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pHookBaseRoot, pHBW1, pHBW2, pHookBaseRim],
          [0, Math.min(rW1, 4.5), Math.min(rW1, 4.5), 0]
        ),
      });
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pHookLidRim, pHLW1, pHLW2, pt(xL0 - hookRootRel, yHookLidRoot)],
          [0, Math.min(rW2, 4.5), Math.min(rW2, 4.5), 0]
        ),
      });
    }

    // Left Base Front Wall + Smooth Rounded-Arch Locking Ears + Base Side Walls with Catch Beaks
    const xFrontOut = xB0 - h1;
    const hookH = Math.min(7.0, Math.max(4.5, h1 * 0.16));
    const beakOut = Math.min(6.0, Math.max(4.0, h1 * 0.15));
    paths.push({ type: 'cut', segments: [line('cut', pt(xFrontOut, y0 - fl1), pt(xFrontOut, y1 + fl1))] });

    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yFlared = yEdge + sgn * fl1;
      // THE EAR TOP FLEXES WITH THE WALL (measured 2026-12-15). It used to be floored at 14 mm inside something that
      // shrinks: `Math.max(14, min(h1 * 0.82, h1 - hookH - 3))`. When h1 falls to 14 the floor wins, the ear's top edge
      // lands exactly on the wall's own top cut, and the two knives cross - eight cut-cut collisions at H 40 on a
      // 42 x 42 box, at (-6.6, 59.5) and (-3.2, 58.6) and their mirror, gone by H 60. Measured with the tuck lock off,
      // so it was never the lock. Same shape as the clasp rule: nothing fixed inside something that grows.
      // THE EAR TOP AND THE LOCK BEAK ARE ONE POINT (main, 2026-12-23). The design keeps the ear's top edge 3 mm clear of
      // the beak's own line, so the ear top is the beak less 3, not a second formula that has to agree with it. The beak
      // is `h1 - hookH`; both now read from that one number.
      const yBeakLine = h1 - hookH;
      const earTopNominal = Math.min(h1 * 0.82, yBeakLine - 3.0);
      const earLeftTopX = xFrontOut + Math.min(8, h1 * 0.2);
      const earRightTopX = Math.max(earLeftTopX + 4, xB0 - fl1 - beakOut - hookRootRel);
      // THE EAR'S TOP EDGE TAKES THE CREASE'S OWN HEIGHT (measured 2026-12-23). The corner crease climbs from the root to
      // the rim while the ear's top edge is horizontal, so on a short wall the crease passes above the ear's inner corner
      // and the two cross - A100 B30 H24: ear top +1.00, crease +1.55 at that x, crossing 1.16 mm (2.39 mm at H26). This is
      // one point computed once: the ear top is the crease's height at the ear's inner end, never below it.
      const creaseRootX = xB0 - hookRootRel;
      const creaseRootY = yEdge + sgn * (fl1 * (hookRootRel / Math.max(1, h1)));
      const creaseRise = (yFlared - creaseRootY) / (xFrontOut - creaseRootX || 1e-9);
      const creaseYAt = (x: number) => creaseRootY + (x - creaseRootX) * creaseRise;
      const earTopClearsCrease = Math.max(Math.abs(creaseYAt(earLeftTopX) - yEdge), Math.abs(creaseYAt(earRightTopX) - yEdge));
      const earTopY = yEdge + sgn * Math.max(earTopNominal, earTopClearsCrease);
      const earR = Math.min(14, (earRightTopX - earLeftTopX) * 0.46, Math.abs(earTopY - yFlared) * 0.46);
      const earBeakY = yFlared + sgn * Math.min(7.5, h1 * 0.2);
      const yEarFrontRoot = yEdge + sgn * (fl1 * (hookRootRel / Math.max(1, h1)));
      const pEarFrontRoot = pt(xB0 - hookRootRel, yEarFrontRoot);
      paths.push({ type: 'cut', segments: [line('cut', pt(xB0, yEdge), pEarFrontRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pEarFrontRoot, pt(xFrontOut, yFlared))] });
      const pEarOrigin = pt(xB0, yEdge);
      const pEarRim = pt(xFrontOut, yFlared);
      const pEarBeak = clampPointToTaperedWallRim(pt(xFrontOut - 3.5, earBeakY), pEarOrigin, pEarRim, rim.alpha1Deg, 1.4);
      const pEarLT = clampPointToTaperedWallRim(pt(earLeftTopX, earTopY), pEarOrigin, pEarRim, rim.alpha1Deg, 1.8);
      const pEarRT = clampPointToTaperedWallRim(pt(earRightTopX, earTopY), pEarOrigin, pEarRim, rim.alpha1Deg, 1.8);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pEarRim, pEarBeak, pEarLT, pEarRT, pEarFrontRoot],
          [0, 0.8, Math.min(earR, 4.5), Math.min(earR, 4.5), 0]
        ),
      });

      const yWallOut = yEdge + sgn * h1;
      const yBeak = yEdge + sgn * yBeakLine;
      const rearDrop = Math.min(6.5, h1 * 0.16);
      const baseRearInset = Math.min(bA * 0.14, Math.max(3.5, fl1 * 0.65));
      const xRearKnee = xB1 - Math.min(24, Math.max(baseRearInset + 5, bA * 0.20));
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(xB0, yEdge),
          pt(xB0 - fl1, yBeak),
          pt(xB0 - fl1 - beakOut, yBeak),
          pt(xB0 - fl1 + 0.5, yWallOut),
          pt(xRearKnee, yWallOut),
          pt(xB1 - baseRearInset, yWallOut - sgn * rearDrop),
          pt(xB1, yEdge),
        ]),
      });
    }

    // Lid Side Walls with Front Diagonal Clasp Crease + Rounded Clasp Ears + Mating Catch Hooks
    const xLidOut = xL1 + h2;
    const lidHookD = Math.min(6.0, Math.max(4.0, h2 * 0.15));
    const lidCornerInset = Math.min(5.0, fl2 * 0.65);
    paths.push({
      type: 'cut',
      segments: [line('cut', pt(xLidOut, lidY0 - fl2 + lidCornerInset), pt(xLidOut, lidY1 + fl2 - lidCornerInset))],
    });

    for (const sgn of [1, -1] as const) {
      // The lid's own edges, not the base's: with a depth offset the two differ, and this loop draws the lid.
      const yEdge = sgn === 1 ? lidY1 : lidY0;
      const yFlared = yEdge + sgn * fl2;
      const yLidWallOut = yEdge + sgn * h2;
      const xDiagTop = xL1 + fl2;
      const yDiagTop = yLidWallOut;
      const lidRearInset = Math.min(lidA * 0.14, Math.max(3.5, fl2 * 0.65));

      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(xL0, yEdge),
          pt(xL0 + lidRearInset, yLidWallOut - sgn * Math.min(7, h2 * 0.17)),
          pt(xL0 + lidRearInset + 2.5, yLidWallOut),
          pt(xDiagTop, yDiagTop),
        ]),
      });
      // The lid front wall keeps its own edge where the notch used to cut into it, so the outline still closes.

      const dxD = xDiagTop - xL1;
      const dyD = yDiagTop - yEdge;
      const lenD = Math.hypot(dxD, dyD);
      const uDx = dxD / lenD;
      const uDy = dyD / lenD;
      const nDx = sgn > 0 ? uDy : -uDy;
      const nDy = sgn > 0 ? -uDx : uDx;
      const t1 = 0.56;
      const t2 = 0.80;
      const notchDepth = Math.min(6.5, Math.max(4.0, h2 * 0.15));
      const pN1 = pt(xL1 + dxD * t1, yEdge + dyD * t1);
      const pN2 = pt(xL1 + dxD * t2, yEdge + dyD * t2);
      const pN1Out = pt(pN1.x + nDx * notchDepth, pN1.y + nDy * notchDepth);
      const pN2Out = pt(pN2.x + nDx * notchDepth, pN2.y + nDy * notchDepth);

      const pClaspRoot = pt(xL1 + uDx * hookRootRel, yEdge + uDy * hookRootRel);
      paths.push({ type: 'cut', segments: [line('cut', pt(xL1, yEdge), pClaspRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pClaspRoot, pN1)] });
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [pN1, pN1Out, pN2Out, pN2]),
      });
      paths.push({ type: 'crease', segments: [line('crease', pN2, pt(xDiagTop, yDiagTop))] });

      const earReachX = xL1 + Math.min(h2 * 0.72, 26);
      const earBotY = yEdge + sgn * Math.max(fl2 + 4.0, h2 * 0.42);
      const earMidY = yEdge + sgn * Math.max(earBotY * 0.5 + h2 * 0.35, h2 * 0.68);
      const earClaspR = Math.min(8, h2 * 0.24, Math.abs(yDiagTop - earBotY) * 0.36);
      const pClaspOrigin = pt(xL1, yEdge);
      const pClaspRim = pt(xDiagTop, yDiagTop);
      let pClasp1 = clampPointToTaperedWallRim(pt(earReachX, earMidY), pClaspOrigin, pClaspRim, rim.alpha2Deg, 2.5);
      let pClasp2 = clampPointToTaperedWallRim(pt(earReachX - 2.0, earBotY), pClaspOrigin, pClaspRim, rim.alpha2Deg, 2.5);
      const hookEps = Math.max(0.012, d / Math.max(20, lenD));
      const tHook1 = Math.min(t2 - 0.04, t1 + hookEps);
      const tHook2 = Math.max(tHook1 + 0.06, t2 - hookEps);
      const xHookIn = xL1 + h2 * tHook1;
      const yHookIn = yEdge + sgn * fl2 * tHook1;
      const xHookOut = xL1 + h2 * tHook2;
      const yHookOut = yEdge + sgn * fl2 * tHook2;
      const hookPts: Point[] = [
          pt(xL1, yEdge),
          pt(xHookIn, yHookIn),
          pt(xHookIn, yHookIn - sgn * lidHookD),
          pt(xHookOut, yHookOut - sgn * lidHookD),
          pt(xHookOut, yHookOut),
          pt(xLidOut - 1.5, yFlared - sgn * (fl2 * 0.04)),
          pt(xLidOut, yFlared - sgn * lidCornerInset),
      ];

      // 1.1.67 clearance guard: on short walls the clasp ear outline can run through the mating notch
      // (two cut knives crossing). Only when that happens, pull the ear back toward the root until it
      // clears the notch by >= 1.5 mm. Normal sizes are untouched (no change when there is no crossing).
            {
        const segX = (a: Point, b: Point, c: Point, e: Point) => {
          const d1x = b.x - a.x, d1y = b.y - a.y, d2x = e.x - c.x, d2y = e.y - c.y;
          const den = d1x * d2y - d1y * d2x;
          if (Math.abs(den) < 1e-9) return false;
          const t = ((c.x - a.x) * d2y - (c.y - a.y) * d2x) / den;
          const u = ((c.x - a.x) * d1y - (c.y - a.y) * d1x) / den;
          return t > -0.02 && t < 1.02 && u > -0.02 && u < 1.02;
        };
        const nP = [pN1, pN1Out, pN2Out, pN2];
        const hits = (a: Point[]) => {
          for (let i = 0; i < a.length - 1; i++) {
            for (let j = 0; j < nP.length - 1; j++) if (segX(a[i], a[i + 1], nP[j], nP[j + 1])) return true;
            for (let j = 0; j < hookPts.length - 1; j++) if (segX(a[i], a[i + 1], hookPts[j], hookPts[j + 1])) return true;
          }
          return false;
        };
        const distPS = (p: Point, a: Point, b: Point) => {
          const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1;
          const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L2));
          return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
        };
        const clearOf = (a: Point[]) => {
          for (let i = 0; i < a.length - 1; i++) for (const q of nP.concat(hookPts.slice(1))) if (distPS(q, a[i], a[i + 1]) < 1.0) return false;
          return true;
        };
        const mix = (a: Point, b: Point, k: number) => pt(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
        if (hits([pClaspRim, pClasp1, pClasp2, pClaspRoot]) || !clearOf([pClaspRim, pClasp1, pClasp2, pClaspRoot])) {
          const o1 = pClasp1, o2 = pClasp2;
          let fixed = false;
          for (let k = 0.95; k >= 0.05; k -= 0.05) {
            const c1 = mix(pClaspRoot, o1, k), c2 = mix(pClaspRoot, o2, k);
            if (!hits([pClaspRim, c1, c2, pClaspRoot]) && clearOf([pClaspRim, c1, c2, pClaspRoot])) { pClasp1 = c1; pClasp2 = c2; fixed = true; break; }
          }
          // still crossing (short wall): move the ear outward off the notch (hook/notch untouched)
          for (let sh = 1.0; !fixed && sh <= 30.0; sh += 0.5) {
            for (let k = 1.0; k >= 0.35 && !fixed; k -= 0.05) {
              const q1 = pt(o1.x + nDx * sh, o1.y + nDy * sh), q2 = pt(o2.x + nDx * sh, o2.y + nDy * sh);
              const c1 = mix(pClaspRoot, q1, k), c2 = mix(pClaspRoot, q2, k);
              if (!hits([pClaspRim, c1, c2, pClaspRoot]) && clearOf([pClaspRim, c1, c2, pClaspRoot])) { pClasp1 = c1; pClasp2 = c2; fixed = true; }
            }
          }
          // NO EAR IS NOT AN EAR (measured 2026-12-23). Both moves above can run out - the ear shrunk onto its root and the
          // ear pushed 30 mm outward - and the code used to draw the ear anyway. On A100 B60 at H14 that drew the ear's
          // edge 0.07 mm from the notch's own outer edge: a 0.2 mm doubled knife at (216.3, 64.0) and a knife crossing at
          // (217.7, -5.7), and every size below H 22 did the same. A size where the catch ear cannot be placed beside the
          // notch and the hook is a size this box cannot be made at, so it stops and says so instead of being drawn as
          // something else.
          if (!fixed) {
            throw new Error(
              `This burger clamshell is not drawn at a height of ${(h1 + h2).toFixed(1)} mm: at this height the lid's ` +
                `catch ear has nowhere to sit beside the catch notch and the hook - wherever it is placed it cuts into ` +
                `them. The box needs more height than this for that closure.`
            );
          }
        }
      }
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pClaspRim,
            pClasp1,
            pClasp2,
            pClaspRoot,
          ],
          [0, Math.min(earClaspR, 4.0), Math.min(earClaspR * 0.85, 3.5), 0]
        ),
      });

      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          ...hookPts,
        ]),
      });
    }

    const burgerLockPanels: PanelInfo[] = [
      { index: 0, label: `Base (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'open', x0: xB0, x1: xB1, width: bA },
      { index: 1, label: `Spine (${(h1 + h2).toFixed(0)})`, role: 'dust', x0: xB1, x1: xL0, width: h1 + h2 },
      { index: 2, label: `Lid (${lidA.toFixed(0)}×${lidDepth.toFixed(0)})`, role: 'lid', x0: xL0, x1: xL1, width: lidA },
    ];
    return finalizeResult(burgerLockPanels, [
      { p1: pt(xB0, bB * 0.5), p2: pt(xB1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${bA.toFixed(1)} mm` },
      { p1: pt(xB0 + bA * 0.72, 0), p2: pt(xB0 + bA * 0.72, bB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${bB.toFixed(1)} mm` },
      { p1: pt(xB1, bB * 0.35), p2: pt(xHinge, bB * 0.35), offset: 0, orientation: 'horizontal', textOrientation: h1 < 28 ? 'vertical' : 'horizontal', label: `(h1) ${h1.toFixed(1)} mm` },
      { p1: pt(xHinge, bB * 0.65), p2: pt(xL0, bB * 0.65), offset: 0, orientation: 'horizontal', textOrientation: h2 < 28 ? 'vertical' : 'horizontal', label: `(h2) ${h2.toFixed(1)} mm` },
      { p1: pt(xL0, bB * 0.5), p2: pt(xL1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${lidA.toFixed(1)} mm` },
    ]);
}

export function buildBurgerTwinTabGusset(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    A,
    B,
    burgerH2,
    burgerH1,
    paths,
    buildFilletedMixedSegments,
    finalizeResult,
    emitBurgerRearVentCircles,
  } = ctx;
    const bA = A;
    const bB = B;
    const h1 = burgerH1;
    const h2 = burgerH2;
    const rim = computeMatchedBurgerRim(h1, h2, CAD_STANDARDS.BURGER_WALL_FLARE_DEG);
    const fl1 = rim.flRim;
    const fl2 = rim.flRim;
    const flHinge = rim.flRim;

    const xB0 = 0;
    const xB1 = bA;
    const xHinge = xB1 + h1;
    ctx.runtimeMeta.burgerRimFlare = rim.flRim;
    ctx.runtimeMeta.burgerAlpha1Deg = rim.alpha1Deg;
    ctx.runtimeMeta.burgerAlpha2Deg = rim.alpha2Deg;
    ctx.runtimeMeta.burgerHingeX = xHinge;
    const xL0 = xHinge + h2;
    const xL1 = xL0 + bA;
    const y0 = 0;
    const y1 = bB;
    const yMidB = bB * 0.5;

    // Base & Lid floor creases
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y1), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB1, y0), pt(xB1, y1))] });

    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y1), pt(xL1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL1, y0), pt(xL1, y1))] });

    // Central rear spine hinge crease + 2 optional circular steam vents
    paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, y0 - flHinge), pt(xHinge, y1 + flHinge))] });
    emitBurgerRearVentCircles(xHinge, h2, bB);

    const xFrontOut = xB0 - h1;
    const xLidOut = xL1 + h2;
    const g1 = roundHalf((h1 + fl1) * 0.55); // Exact symmetric 45° gusset bisector reach for base
    const g2 = roundHalf((h2 + fl2) * 0.55); // Exact symmetric 45° gusset bisector reach for lid
    const hingeRel = Math.max(3.0, roundHalf(d * 2.5));

    // Base & Lid Side Walls + 8 Leak-Proof Folded Corner Gusset Webs (4 Base + 4 Lid)
    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yBaseOut = yEdge + sgn * h1;
      const yLidOut = yEdge + sgn * h2;
      const yBaseFl = yEdge + sgn * fl1;
      const yLidFl = yEdge + sgn * fl2;

      // Base Front-Corner Web (at xB0, yEdge): symmetric 45° diagonal gusset crease
      paths.push({ type: 'crease', segments: [line('crease', pt(xB0, yEdge), pt(xFrontOut, yBaseFl))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xB0, yEdge), pt(xB0 - fl1, yBaseOut))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xB0, yEdge), pt(xB0 - g1, yEdge + sgn * g1))] });

      // Base Rear-Corner Web (at xB1, yEdge): symmetric 45° diagonal gusset crease, crisp relief at xHinge
      paths.push({ type: 'crease', segments: [line('crease', pt(xB1, yEdge), pt(xHinge - hingeRel, yBaseFl))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xB1, yEdge), pt(xB1 + fl1, yBaseOut))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xB1, yEdge), pt(xB1 + g1, yEdge + sgn * g1))] });

      // Continuous leak-proof outer cut along Base Front Web -> Base Side Wall -> Base Rear Web -> Hinge
      // Exact crease-vertex corners (radius 0 at web vertices) ensure zero crease overshoot past cut boundary
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(xFrontOut, yBaseFl),
          pt(xB0 - g1, yEdge + sgn * g1),
          pt(xB0 - fl1, yBaseOut),
          pt(xB1 + fl1, yBaseOut),
          pt(xB1 + g1, yEdge + sgn * g1),
          pt(xHinge - hingeRel, yBaseFl),
          pt(xHinge, yEdge + sgn * flHinge),
        ]),
      });

      // Lid Rear-Corner Web (at xL0, yEdge): crisp relief at xHinge
      paths.push({ type: 'crease', segments: [line('crease', pt(xL0, yEdge), pt(xHinge + hingeRel, yLidFl))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xL0, yEdge), pt(xL0 - fl2, yLidOut))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xL0, yEdge), pt(xL0 - g2, yEdge + sgn * g2))] });

      // Lid Front-Corner Web (at xL1, yEdge)
      paths.push({ type: 'crease', segments: [line('crease', pt(xL1, yEdge), pt(xLidOut, yLidFl))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xL1, yEdge), pt(xL1 + fl2, yLidOut))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xL1, yEdge), pt(xL1 + g2, yEdge + sgn * g2))] });

      // Continuous leak-proof outer cut along Hinge -> Lid Rear Web -> Lid Side Wall -> Lid Front Web
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(xHinge, yEdge + sgn * flHinge),
          pt(xHinge + hingeRel, yLidFl),
          pt(xL0 - g2, yEdge + sgn * g2),
          pt(xL0 - fl2, yLidOut),
          pt(xL1 + fl2, yLidOut),
          pt(xL1 + g2, yEdge + sgn * g2),
          pt(xLidOut, yLidFl),
        ]),
      });
    }

    // Twin Front Locking Tabs (Lid Front Wall) + Matched Dual Receiving Slits (Base Front Wall)
    const twinOff = bB * 0.24;
    const tabW = Math.min(28, Math.max(15, bB * 0.20));
    const tabD = Math.min(16, Math.max(10, h2 * 0.38));
    const neckHalf = tabW * 0.38;
    const barbOut = Math.min(3.0, Math.max(2.0, tabW * 0.11));
    const earHalf = neckHalf + barbOut;
    const slitHalfW = neckHalf + Math.max(0.7, d * 1.1);
    const xSlitCenter = xFrontOut + Math.min(h1 * 0.44, Math.max(9.5, tabD * 0.80));
    // Published for the 3D rig: the tongue has to be folded far enough past the base wall to clear the
    // board and put its barb behind the slit. Both numbers come from this pattern, so the rig derives the
    // fold angle instead of carrying a chosen one (Mido, Dec 10: the tongues hang flat on the wall).
    ctx.runtimeMeta.burgerTongueSlitDepth = xSlitCenter - xFrontOut;
    ctx.runtimeMeta.burgerTongueBarb = barbOut;
    const smileArch = Math.min(3.0, h1 * 0.08);
    const neckDepth = Math.min(3.8, tabD * 0.28);
    const earPeakX = xLidOut + neckDepth + Math.min(2.2, tabD * 0.16);
    const tR = Math.min(5.0, (tabD - neckDepth) * 0.48, earHalf * 0.35);

    // Base front wall straight outer cut + dual precision curved locking slits
    paths.push({ type: 'cut', segments: [line('cut', pt(xFrontOut, y0 - fl1), pt(xFrontOut, y1 + fl1))] });
    const tabCenters = [yMidB - twinOff, yMidB + twinOff];
    for (const yc of tabCenters) {
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xSlitCenter + smileArch, yc - slitHalfW),
            pt(xSlitCenter - smileArch, yc - slitHalfW * 0.55),
            pt(xSlitCenter - smileArch, yc + slitHalfW * 0.55),
            pt(xSlitCenter + smileArch, yc + slitHalfW),
          ],
          [0, 2.5, 2.5, 0]
        ),
      });
    }

    // Lid front wall outer cut + Twin Barbed Locking Tabs + optional center finger-lift thumb notch
    const yBotT0 = tabCenters[0] - neckHalf;
    const yBotT1 = tabCenters[0] + neckHalf;
    const yTopT0 = tabCenters[1] - neckHalf;
    const yTopT1 = tabCenters[1] + neckHalf;

    paths.push({ type: 'cut', segments: [line('cut', pt(xLidOut, y0 - fl2), pt(xLidOut, yBotT0))] });
    const midGapHalf = (yTopT0 - yBotT1) * 0.5;
    const liftR = Math.min(8.0, midGapHalf * 0.58, h2 * 0.24);
    if (raw.showThumbNotch && liftR >= 3.5) {
      paths.push({
        type: 'cut',
        segments: [
          line('cut', pt(xLidOut, yBotT1), pt(xLidOut, yMidB - liftR)),
          {
            kind: 'arc',
            type: 'cut',
            cx: xLidOut,
            cy: yMidB,
            r: liftR,
            startAngleDeg: 270,
            endAngleDeg: 90,
            ccw: false,
            p1: pt(xLidOut, yMidB - liftR),
            p2: pt(xLidOut, yMidB + liftR),
          },
          line('cut', pt(xLidOut, yMidB + liftR), pt(xLidOut, yTopT0)),
        ],
      });
    } else {
      paths.push({ type: 'cut', segments: [line('cut', pt(xLidOut, yBotT1), pt(xLidOut, yTopT0))] });
    }
    paths.push({ type: 'cut', segments: [line('cut', pt(xLidOut, yTopT1), pt(xLidOut, y1 + fl2))] });

    for (const yc of tabCenters) {
      paths.push({ type: 'crease', segments: [line('crease', pt(xLidOut, yc - neckHalf), pt(xLidOut, yc + neckHalf))] });
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xLidOut, yc - neckHalf),
            pt(xLidOut + neckDepth, yc - neckHalf),
            pt(earPeakX, yc - earHalf),
            pt(xLidOut + tabD, yc - earHalf * 0.62),
            pt(xLidOut + tabD, yc + earHalf * 0.62),
            pt(earPeakX, yc + earHalf),
            pt(xLidOut + neckDepth, yc + neckHalf),
            pt(xLidOut, yc + neckHalf),
          ],
          [0, 0.7, 1.1, tR, tR, 1.1, 0.7, 0]
        ),
      });
    }

    const burgerTwinPanels: PanelInfo[] = [
      { index: 0, label: `Base (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'open', x0: xB0, x1: xB1, width: bA },
      { index: 1, label: `Spine (${(h1 + h2).toFixed(0)})`, role: 'dust', x0: xB1, x1: xL0, width: h1 + h2 },
      { index: 2, label: `Lid (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'lid', x0: xL0, x1: xL1, width: bA },
    ];
    return finalizeResult(burgerTwinPanels, [
      { p1: pt(xB0, bB * 0.5), p2: pt(xB1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${bA.toFixed(1)} mm` },
      { p1: pt(xB0 + bA * 0.72, 0), p2: pt(xB0 + bA * 0.72, bB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${bB.toFixed(1)} mm` },
      { p1: pt(xB1, bB * 0.35), p2: pt(xHinge, bB * 0.35), offset: 0, orientation: 'horizontal', textOrientation: h1 < 28 ? 'vertical' : 'horizontal', label: `(h1) ${h1.toFixed(1)} mm` },
      { p1: pt(xHinge, bB * 0.65), p2: pt(xL0, bB * 0.65), offset: 0, orientation: 'horizontal', textOrientation: h2 < 28 ? 'vertical' : 'horizontal', label: `(h2) ${h2.toFixed(1)} mm` },
      { p1: pt(xL0, bB * 0.5), p2: pt(xL1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${bA.toFixed(1)} mm` },
    ]);
}

export function buildBurgerCornerHookClamshell(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    A,
    B,
    burgerH2,
    burgerH1,
    paths,
    angles,
    buildFilletedMixedSegments,
    finalizeResult,
    emitBurgerRearVentCircles,
  } = ctx;
    const bA = A;
    const bB = B;
    const h1 = burgerH1; // Base wall height (right panel)
    const h2 = burgerH2; // Lid wall height (left panel)
    // Essential user-controllable angle & lock depth parameters
    const wallAngleDeg = Math.max(6, Math.min(22, raw.burgerWallAngle ?? 12));
    const rim = computeMatchedBurgerRim(h1, h2, wallAngleDeg);
    const lockDepth = Math.max(4, Math.min(Math.min(h1, h2) * 0.36, 16, raw.burgerLockDepth ?? 8));
    const fl1 = rim.flRim;
    const fl2 = rim.flRim;
    const flHinge = rim.flRim;
    const slitGap = Math.max(3.0, roundHalf(d * 2.5));
    const flareRad = (rim.alpha1Deg * Math.PI) / 180;

    // Left-to-Right Panel Coordinates: Lid (Left) | Hinge Spine (Center) | Base (Right)
    const xL0 = 0;
    const xL1 = bA;
    const xHinge = xL1 + h2;
    ctx.runtimeMeta.burgerRimFlare = rim.flRim;
    ctx.runtimeMeta.burgerAlpha1Deg = rim.alpha1Deg;
    ctx.runtimeMeta.burgerAlpha2Deg = rim.alpha2Deg;
    ctx.runtimeMeta.burgerHingeX = xHinge;
    const xB0 = xHinge + h1;
    const xB1 = xB0 + bA;
    const y0 = 0;
    const y1 = bB;

    const xLidFront = xL0 - h2;
    const xBaseFront = xB1 + h1;

    // 1. Lid Panel Creases (Left)
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y1), pt(xL1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL1, y0), pt(xL1, y1))] });

    // 2. Base Panel Creases (Right)
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y1), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB1, y0), pt(xB1, y1))] });

    // 3. Center Spine Hinge Crease + Optional Rear Steam Vents
    paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, y0 - flHinge), pt(xHinge, y1 + flHinge))] });
    emitBurgerRearVentCircles(xHinge, h1, bB);

    // 4. Outer Vertical Front Edges (Lid Front Wall on Far Left, Base Front Wall on Far Right)
    const lidFrontCornerCut = Math.min(3.5, h2 * 0.09);
    const baseEarBevel = Math.min(7.5, Math.max(4.0, h1 * 0.14));
    paths.push({
      type: 'cut',
      segments: [line('cut', pt(xLidFront, y0 - fl2 + lidFrontCornerCut), pt(xLidFront, y1 + fl2 - lidFrontCornerCut))],
    });
    paths.push({
      type: 'cut',
      segments: [line('cut', pt(xBaseFront, y0 - fl1 + baseEarBevel), pt(xBaseFront, y1 + fl1 - baseEarBevel))],
    });

    // Symmetric Top (sgn = +1) & Bottom (sgn = -1) Walls, Gussets & Radially-Matched Corner Locks
    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yFl2 = yEdge + sgn * fl2;
      const yFl1 = yEdge + sgn * fl1;
      const yHingeFl = yEdge + sgn * flHinge;
      const yLidWallOut = yEdge + sgn * h2;
      const yBaseWallOut = yEdge + sgn * h1;

      // -----------------------------------------------------------------------
      // A. LID FRONT WALL CORNER LOCKING TAB (Far Left) + LID SIDE WALL HOOK BEAK
      // Clean straight horizontal crown cleared by >= 3.0 mm below hook beak,
      // and root V-slot base emitted as CUT (red) while the fold hinge is CREASE (green).
      // -----------------------------------------------------------------------
      const xLidCreaseEnd = xLidFront + Math.min(2.2, h2 * 0.055);
      const yLidCreaseEnd = yFl2;

      const lidHookDrop = Math.min(h2 * 0.24, Math.max(4.2, lockDepth * 0.85));
      const lidHookReach = Math.min(h2 * 0.26, Math.max(4.5, lockDepth * 0.95));
      // Straight clean horizontal crown strictly >= 3.0 mm clear below the hook beak knife!
      const beakClearMM = Math.max(3.0, slitGap);
      const lidTabTopY = yEdge + sgn * Math.max(fl2 + 5.0, h2 - lidHookDrop - beakClearMM);
      const lidSlitOuterX = xL0 - fl2 * 0.72;
      const lidTabRightX = lidSlitOuterX - slitGap;
      const lidTabLeftOutX = xLidFront - Math.min(4.8, h2 * 0.12);
      const lidTabLeftKneeY = yLidCreaseEnd + sgn * Math.min(7.5, h2 * 0.18);
      const lidTabTopLeftX = xLidFront + Math.min(5.2, h2 * 0.14);

      // Split corner crease: V-slot root gap = CUT (red), actual tab fold hinge = CREASE (green)
      const yLidFrontTabRoot = yEdge + sgn * (fl2 * (slitGap / Math.max(1, xL0 - xLidCreaseEnd)));
      const pLidFrontRoot = pt(xL0 - slitGap, yLidFrontTabRoot);
      paths.push({ type: 'cut', segments: [line('cut', pt(xL0, yEdge), pLidFrontRoot)] });
      paths.push({
        type: 'crease',
        segments: [line('crease', pLidFrontRoot, pt(xLidCreaseEnd, yLidCreaseEnd))],
      });

      // Lid Front Wall Corner Locking Tab (clamped strictly inside Lid Side Wall rim in 3D!)
      const pLidTabOrigin = pt(xL0, yEdge);
      const pLidTabRim = pt(xLidCreaseEnd, yLidCreaseEnd);
      const pLTab1 = clampPointToTaperedWallRim(pt(lidTabLeftOutX, lidTabLeftKneeY), pLidTabOrigin, pLidTabRim, rim.alpha2Deg, 1.4);
      const pLTab2 = clampPointToTaperedWallRim(pt(lidTabTopLeftX, lidTabTopY), pLidTabOrigin, pLidTabRim, rim.alpha2Deg, 1.8);
      const pLTab3 = clampPointToTaperedWallRim(pt(lidTabRightX, lidTabTopY), pLidTabOrigin, pLidTabRim, rim.alpha2Deg, 1.8);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xLidFront, yFl2 - sgn * lidFrontCornerCut),
            pLidTabRim,
            pLTab1,
            pLTab2,
            pLTab3,
            pLidFrontRoot,
          ],
          [0, 0, 0.8, 1.4, 1.0, 0]
        ),
      });

      // Lid Side Wall with Left Pointed Locking Hook Beak & Clean Clearance Slit
      const yLidBeak = yEdge + sgn * (h2 - lidHookDrop);
      const xLidSideRightOut = xL1 + fl2 * 0.95;
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xL0, yEdge),
            pt(lidSlitOuterX, yLidBeak),
            pt(lidSlitOuterX - lidHookReach, yLidBeak),
            pt(lidSlitOuterX - lidHookReach * 0.36, yLidWallOut),
            pt(xLidSideRightOut, yLidWallOut),
            pt(xL1, yEdge),
          ],
          [0, 0.6, 1.8, 1.4, 0.8, 0]
        ),
      });

      // -----------------------------------------------------------------------
      // B. CENTER HINGE TWIN SPINE GUSSET WINGS (V-Notch terminating cleanly at xHinge vertex)
      // Root stripping gap segments = CUT (red); wing fold hinges = CREASE (green).
      // -----------------------------------------------------------------------
      const wingH2 = Math.max(15, h2 * 0.86);
      const wingH1 = Math.max(15, h1 * 0.86);
      const leftWingOuterLeftX = xL1 + fl2 * 0.95 + slitGap;
      const leftWingOuterRightX = Math.max(leftWingOuterLeftX + 5, xHinge - Math.min(h2 * 0.34, 14));
      const rightWingOuterRightX = xB0 - fl1 * 0.85 - slitGap;
      const rightWingOuterLeftX = Math.min(rightWingOuterRightX - 5, xHinge + Math.min(h1 * 0.34, 14));
      const yLeftSpineRoot = yEdge + sgn * (flHinge * (slitGap / Math.max(1, h2)));
      const yRightSpineRoot = yEdge + sgn * (flHinge * (slitGap / Math.max(1, h1)));
      const pLeftSpineRoot = pt(xL1 + slitGap, yLeftSpineRoot);
      const pRightSpineRoot = pt(xB0 - slitGap, yRightSpineRoot);

      paths.push({ type: 'cut', segments: [line('cut', pt(xL1, yEdge), pLeftSpineRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pLeftSpineRoot, pt(xHinge, yHingeFl))] });
      paths.push({ type: 'cut', segments: [line('cut', pt(xB0, yEdge), pRightSpineRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, yHingeFl), pRightSpineRoot)] });

      // Continuous twin spine wings meeting exact V-notch crease vertex at (xHinge, yHingeFl)
      const pCHHingeRim = pt(xHinge, yHingeFl);
      const pCHLW1 = clampPointToTaperedWallRim(pt(leftWingOuterLeftX, yEdge + sgn * (wingH2 * 0.92)), pt(xL1, yEdge), pCHHingeRim, rim.alpha2Deg, 1.8);
      const pCHLW2 = clampPointToTaperedWallRim(pt(leftWingOuterRightX, yEdge + sgn * wingH2), pt(xL1, yEdge), pCHHingeRim, rim.alpha2Deg, 1.8);
      const pCHRW1 = clampPointToTaperedWallRim(pt(rightWingOuterLeftX, yEdge + sgn * wingH1), pt(xB0, yEdge), pCHHingeRim, rim.alpha1Deg, 1.8);
      const pCHRW2 = clampPointToTaperedWallRim(pt(rightWingOuterRightX, yEdge + sgn * (wingH1 * 0.92)), pt(xB0, yEdge), pCHHingeRim, rim.alpha1Deg, 1.8);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pLeftSpineRoot,
            pCHLW1,
            pCHLW2,
            pCHHingeRim,
            pCHRW1,
            pCHRW2,
            pRightSpineRoot,
          ],
          [0, 1.2, 1.2, 0, 1.2, 1.2, 0]
        ),
      });

      // -----------------------------------------------------------------------
      // C. BASE SIDE WALL (Quarter-Round Left Corner + Diagonal J-Hook Locking Wing)
      // Radially calibrated around pivot (xB1, yEdge) to match reference image_984b42a1.png:
      // Diagonal green crease angles ~62° from horizontal so the J-hook undercut pocket
      // sits at exact radial distance R_lock from (xB1, yEdge), matching the Front Catch Ear!
      // -----------------------------------------------------------------------
      const rBaseCorner = Math.min(h1 * 0.44, bA * 0.22, 24);
      const xBaseSideLeft = xB0 - fl1 * 0.85;
      // Diagonal crease angle ~62° (adjusted smoothly by wallAngleDeg)
      const diagCreaseAngleRad = Math.max(54, Math.min(69, 64 - (wallAngleDeg - 12) * 0.45)) * DEG2RAD;
      const diagCreaseLen = h1 * 0.80;
      const xDiagEnd = xB1 + diagCreaseLen * Math.cos(diagCreaseAngleRad);
      const yDiagEnd = yEdge + sgn * (diagCreaseLen * Math.sin(diagCreaseAngleRad));
      const xBaseSlotTop = Math.max(xB1 + 2.0, xDiagEnd - h1 * 0.08);

      // Diagonal green crease attaching Base Corner Locking Wing to Base Side Wall
      // Offset wing root by >= 3.0 mm perpendicular stripping clearance from Base Front Wall catch ear!
      const wingRootDist = Math.max(3.8, slitGap * 1.28);
      const pWingRoot = pt(
        xB1 + wingRootDist * Math.cos(diagCreaseAngleRad),
        yEdge + sgn * (wingRootDist * Math.sin(diagCreaseAngleRad))
      );
      paths.push({ type: 'cut', segments: [line('cut', pt(xB1, yEdge), pWingRoot)] });
      paths.push({
        type: 'crease',
        segments: [line('crease', pWingRoot, pt(xDiagEnd, yDiagEnd))],
      });

      // Base Side Wall outer contour (Large Quarter-Round Left Corner -> Flat Top -> J-Hook Slot Entry -> Diagonal Crease End)
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xB0, yEdge),
            pt(xBaseSideLeft, yBaseWallOut),
            pt(xBaseSlotTop, yBaseWallOut),
            pt(xDiagEnd, yDiagEnd),
          ],
          [0, rBaseCorner, 0.8, 0]
        ),
      });

      // Base Corner Locking Wing with Clean Zero-Backtrack Angled J-Hook Catch Cutout
      // Radially calibrated around pivot (xB1, yEdge) and clamped strictly inside Base Front Wall rim!
      const pJOrigin = pt(xB1, yEdge);
      const pDiagEnd = pt(xDiagEnd, yDiagEnd);
      const jSlotReach = Math.min(h1 * 0.34, Math.max(6.0, lockDepth * 1.35));
      const jSlotRise = Math.min(h1 * 0.16, Math.max(3.5, lockDepth * 0.72));
      const pJSlotIn = clampPointToTaperedWallRim(
        pt(xDiagEnd + jSlotReach * 0.50, yDiagEnd - sgn * Math.min(2.8, jSlotRise * 0.55)),
        pJOrigin,
        pDiagEnd,
        rim.alpha1Deg,
        1.2
      );
      const pJHookTip = clampPointToTaperedWallRim(
        pt(xDiagEnd + jSlotReach * 0.95, yDiagEnd + sgn * Math.min(3.5, jSlotRise * 0.65)),
        pJOrigin,
        pDiagEnd,
        rim.alpha1Deg,
        1.4
      );
      const pWingShoulder = clampPointToTaperedWallRim(
        pt(xDiagEnd + jSlotReach * 1.35, yDiagEnd + sgn * Math.min(2.2, jSlotRise * 0.35)),
        pJOrigin,
        pDiagEnd,
        rim.alpha1Deg,
        1.6
      );
      const R_earRoot = h1 * 0.62;
      const xEarRoot = xB1 + R_earRoot * Math.cos(flareRad);
      const yEarRoot = yEdge + sgn * (R_earRoot * Math.sin(flareRad));
      const R_lock = Math.hypot(xDiagEnd - xB1, yDiagEnd - yEdge) + Math.max(1.0, d * 1.5);
      const xEarNotchIn = Math.min(xBaseFront - 3.5, Math.max(xEarRoot + 2.5, xB1 + R_lock * Math.cos(flareRad)));
      const yEarNotchIn = yEdge + sgn * Math.max(1.5, R_lock * Math.sin(flareRad) - Math.min(4.2, lockDepth * 0.36));
      const xEarTip = Math.min(xBaseFront - 0.8, xEarNotchIn + Math.min(3.0, lockDepth * 0.25));
      const yEarTip = yEdge + sgn * (fl1 + Math.min(h1 * 0.22, Math.max(4.0, lockDepth * 0.85)));

      const pWingApex = clampPointToTaperedWallRim(
        pt(
          Math.min(xEarNotchIn - slitGap * 0.65, xB1 + Math.max(h1 * 0.72, pWingShoulder.x - xB1 + h1 * 0.08)),
          yEdge + sgn * Math.max(Math.abs(yEarTip - yEdge) + slitGap, h1 * 0.54)
        ),
        pJOrigin,
        pDiagEnd,
        rim.alpha1Deg,
        1.6
      );

      // Parallel lower wing edge separated by >= 3.0 mm slitGap above the Base Front Wall top edge
      const xWingBot = Math.min(xEarRoot - 1.2, xB1 + R_earRoot * Math.cos(flareRad));
      const yWingBot = yEdge + sgn * (Math.max(R_earRoot * Math.sin(flareRad), Math.abs(yEarNotchIn - yEdge)) + slitGap);

      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pDiagEnd,
            pJSlotIn,
            pJHookTip,
            pWingShoulder,
            pWingApex,
            pt(xWingBot, yWingBot),
            pWingRoot,
          ],
          [0, 0.8, 1.0, 1.2, 1.2, 0.8, 0]
        ),
      });

      // -----------------------------------------------------------------------
      // D. BASE FRONT WALL WITH RADIALLY MATCHED UNDERCUT HOOK CATCH EARS (Far Right)
      // When folded 90°-wallAngleDeg around (xB1, yEdge), the undercut notch at R_lock
      // snaps directly behind the J-Hook beak with +1.5*d caliper clearance!
      // -----------------------------------------------------------------------
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xB1, yEdge),
            pt(xEarRoot, yEarRoot),
            pt(xEarNotchIn, yEarNotchIn),
            pt(xEarTip, yEarTip),
            pt(xBaseFront, yFl1 - sgn * baseEarBevel),
          ],
          [0, 0.8, 0.7, 2.2, 0]
        ),
      });
    }

    const burgerCornerHookPanels: PanelInfo[] = [
      { index: 0, label: `Lid (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'lid', x0: xL0, x1: xL1, width: bA },
      { index: 1, label: `Hinge (${(h1 + h2).toFixed(0)})`, role: 'dust', x0: xL1, x1: xB0, width: h1 + h2 },
      { index: 2, label: `Base (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'open', x0: xB0, x1: xB1, width: bA },
    ];
    return finalizeResult(burgerCornerHookPanels, [
      { p1: pt(xL0, bB * 0.5), p2: pt(xL1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${bA.toFixed(1)} mm` },
      { p1: pt(xL1, bB * 0.65), p2: pt(xHinge, bB * 0.65), offset: 0, orientation: 'horizontal', textOrientation: h2 < 28 ? 'vertical' : 'horizontal', label: `(h2) ${h2.toFixed(1)} mm` },
      { p1: pt(xHinge, bB * 0.35), p2: pt(xB0, bB * 0.35), offset: 0, orientation: 'horizontal', textOrientation: h1 < 28 ? 'vertical' : 'horizontal', label: `(h1) ${h1.toFixed(1)} mm` },
      { p1: pt(xB0, bB * 0.5), p2: pt(xB1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Base A) ${bA.toFixed(1)} mm` },
      { p1: pt(xB0 + bA * 0.72, 0), p2: pt(xB0 + bA * 0.72, bB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${bB.toFixed(1)} mm` },
      { p1: pt(xB0 + bA * 0.28, y1), p2: pt(xB0 + bA * 0.28, y1 + h1), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(Wall h1) ${h1.toFixed(1)} mm` },
      { p1: pt(xL0 + bA * 0.28, y1), p2: pt(xL0 + bA * 0.28, y1 + h2), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(Lid h2) ${h2.toFixed(1)} mm` },
    ]);
}

export function buildBurgerGlued4C(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  // The one lock this family draws: the base front wall's tab into the lid front's notch. Declared here so both
  // halves carry the same name (lockPairs.ts); the acceptance check pairs on it and never on proximity.
  const BURGER_PAIR = { pairKey: 'tuck-lock:burger-glued-4c:base-front<->lid-front', kind: 'tuck-lock' as const };
  const {
    A,
    B,
    burgerH2,
    burgerH1,
    effectiveShowTuckLock,
    paths,
    clipSegmentToConvexPoly,
    buildFilletedMixedSegments,
    emitUniversalTuckLockCrease,
    emitUniversalTuckLockTabEdge,
    finalizeResult,
    emitBurgerRearVentCircles,
  } = ctx;
    const bA = A;
    const bB = B;
    const h1 = burgerH1;
    const h2 = burgerH2;
    const rim = computeMatchedBurgerRim(h1, h2, CAD_STANDARDS.BURGER_WALL_FLARE_DEG);
    const fl1 = rim.flRim;
    const fl2 = rim.flRim;
    // Matched common rim flare so Base Rear Wall and Lid Rear Wall meet seamlessly at xHinge
    const flHinge = rim.flRim;

    const xB0 = 0;
    const xB1 = bA;
    const xHinge = xB1 + h1;
    ctx.runtimeMeta.burgerRimFlare = rim.flRim;
    ctx.runtimeMeta.burgerAlpha1Deg = rim.alpha1Deg;
    ctx.runtimeMeta.burgerAlpha2Deg = rim.alpha2Deg;
    ctx.runtimeMeta.burgerHingeX = xHinge;
    const xL0 = xHinge + h2;
    const xL1 = xL0 + bA;
    const y0 = 0;
    const y1 = bB;
    const gmPad = Math.max(5.0, CAD_STANDARDS.BURGER_GLUE_CLEARANCE_MM);

    // Base & Lid Panel Creases
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y1), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB1, y0), pt(xB1, y1))] });

    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y1), pt(xL1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL0, y1))] });
    if (effectiveShowTuckLock) {
      emitUniversalTuckLockCrease(pt(xL1, y0), pt(xL1, y1), 1, 0, h2, bA, { ...BURGER_PAIR, slotSpan: Math.abs(y1 - y0) });
    } else {
      paths.push({ type: 'crease', segments: [line('crease', pt(xL1, y0), pt(xL1, y1))] });
    }

    // Clean continuous central spine hinge crease + EXACTLY 2 circular rear vent holes (when enabled)
    paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, y0 - flHinge), pt(xHinge, y1 + flHinge))] });
    emitBurgerRearVentCircles(xHinge, h2, bB);

    // Exact crease-aligned trapezoidal corner glue flap:
    // The corner glue tab is shared with the lock builder: one knife, one rule. See emitAutoCornerGlueTabShared.
    const emitAutoCornerGlueTab = (
      xInner: number,
      yInner: number,
      xOuter: number,
      yOuter: number,
      sgn: 1 | -1,
      reach: number,
      wallLines?: Array<{ ax: number; ay: number; bx: number; by: number }>
    ): { tip: Point; tookOver: boolean } =>
      emitAutoCornerGlueTabShared(paths, { showGlueMarks: raw.showGlueMarks, glueMarkPad: gmPad, clipSegmentToConvexPoly }, xInner, yInner, xOuter, yOuter, sgn, reach, wallLines);

    // Left Base Front Wall Outer Cut
    const xFrontOut = xB0 - h1;
    if (effectiveShowTuckLock) {
      emitUniversalTuckLockTabEdge(pt(xFrontOut, y0 - fl1), pt(xFrontOut, y1 + fl1), -1, 0, h1, { ...BURGER_PAIR, slotSpan: Math.abs(y1 - y0) });
    } else {
      paths.push({ type: 'cut', segments: [line('cut', pt(xFrontOut, y0 - fl1), pt(xFrontOut, y1 + fl1))] });
    }

    // Right Lid Front Wall Outer Cut with Clean Centered Thumb-Lift Lip
    const xLidOut = xL1 + h2;
    const lipW = Math.min(36, bB * 0.32);
    const lipExt = Math.min(8, h2 * 0.22);
    const yMidLip = bB * 0.5;
    paths.push({
      type: 'cut',
      segments: buildFilletedMixedSegments(
        [
          pt(xLidOut, y0 - fl2),
          pt(xLidOut, yMidLip - lipW * 0.5),
          pt(xLidOut + lipExt, yMidLip - lipW * 0.38),
          pt(xLidOut + lipExt, yMidLip + lipW * 0.38),
          pt(xLidOut, yMidLip + lipW * 0.5),
          pt(xLidOut, y1 + fl2),
        ],
        [0, 2.5, 4.0, 4.0, 2.5, 0]
      ),
    });

    const rSideCorner = Math.min(5.0, Math.min(h1, h2) * 0.16);
    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yFl1 = yEdge + sgn * fl1;
      const yFl2 = yEdge + sgn * fl2;
      const yHingeEnd = yEdge + sgn * flHinge;

      const tabReach1 = Math.min(h1 * 0.72, bA * 0.28, 28);
      const tabReach2 = Math.min(h2 * 0.72, bA * 0.28, 26);

      const tabAtB0 = emitAutoCornerGlueTab(xB0, yEdge, xFrontOut, yFl1, sgn, tabReach1, [{ ax: xB0, ay: yEdge, bx: xB0 - fl1, by: yEdge + sgn * h1 }]);
      const tabAtB1 = emitAutoCornerGlueTab(xB1, yEdge, xHinge, yHingeEnd, sgn, tabReach1, [{ ax: xB1, ay: yEdge, bx: xB1 + fl1, by: yEdge + sgn * h1 }]);
      emitAutoCornerGlueTab(xL0, yEdge, xHinge, yHingeEnd, sgn, tabReach2, [{ ax: xL0, ay: yEdge, bx: xL0 - fl2, by: yEdge + sgn * h2 }, { ax: xL0, ay: yEdge, bx: xL0 + fl2, by: yEdge + sgn * h2 }]);
      emitAutoCornerGlueTab(xL1, yEdge, xLidOut, yFl2, sgn, tabReach2, [{ ax: xL1, ay: yEdge, bx: xL1 + fl2, by: yEdge + sgn * h2 }, { ax: xLidOut, ay: yEdge, bx: xLidOut - fl2, by: yEdge + sgn * h2 }]);

      // The wall's outline starts and ends where its own tabs do: a tab that has taken the corner over is the boundary
      // there, so the wall does not draw a second knife beside it (see emitAutoCornerGlueTab).
      const wallStart = tabAtB0.tookOver ? tabAtB0.tip : pt(xB0, yEdge);
      const wallEnd = tabAtB1.tookOver ? tabAtB1.tip : pt(xB1, yEdge);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            wallStart,
            pt(xB0 - fl1, yEdge + sgn * h1),
            pt(xB1 + fl1, yEdge + sgn * h1),
            wallEnd,
          ],
          [0, rSideCorner, rSideCorner, 0]
        ),
      });

      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xL0, yEdge),
            pt(xL0 - fl2, yEdge + sgn * h2),
            pt(xL1 + fl2, yEdge + sgn * h2),
            pt(xL1, yEdge),
          ],
          [0, rSideCorner, rSideCorner, 0]
        ),
      });
    }

    const burgerGluedPanels: PanelInfo[] = [
      { index: 0, label: `Base (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'open', x0: xB0, x1: xB1, width: bA },
      { index: 1, label: `Spine (${(h1 + h2).toFixed(0)})`, role: 'dust', x0: xB1, x1: xL0, width: h1 + h2 },
      { index: 2, label: `Lid (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'lid', x0: xL0, x1: xL1, width: bA },
    ];
    return finalizeResult(burgerGluedPanels, [
      { p1: pt(xB0, bB * 0.5), p2: pt(xB1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${bA.toFixed(1)} mm` },
      { p1: pt(xB0 + bA * 0.72, 0), p2: pt(xB0 + bA * 0.72, bB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${bB.toFixed(1)} mm` },
      { p1: pt(xB1, bB * 0.35), p2: pt(xHinge, bB * 0.35), offset: 0, orientation: 'horizontal', textOrientation: h1 < 28 ? 'vertical' : 'horizontal', label: `(h1) ${h1.toFixed(1)} mm` },
      { p1: pt(xHinge, bB * 0.65), p2: pt(xL0, bB * 0.65), offset: 0, orientation: 'horizontal', textOrientation: h2 < 28 ? 'vertical' : 'horizontal', label: `(h2) ${h2.toFixed(1)} mm` },
      { p1: pt(xL0, bB * 0.5), p2: pt(xL1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${bA.toFixed(1)} mm` },
    ]);
}

export function buildBurgerFrontTuck(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  // The apron's tab into the lid front's notch, same declaration discipline as the glued 4C above.
  const BURGER_PAIR = { pairKey: 'tuck-lock:burger-front-tuck:apron<->lid-front', kind: 'tuck-lock' as const };
  const {
    d,
    A,
    B,
    burgerH2,
    burgerH1,
    effectiveShowTuckLock,
    paths,
    buildFilletedMixedSegments,
    emitUniversalTuckLockCrease,
    emitUniversalTuckLockTabEdge,
    finalizeResult,
  } = ctx;
    const bA = A;
    const bB = B;
    const h1 = burgerH1;
    const h2 = burgerH2;
    const wallAngleDeg = Math.max(8, Math.min(20, raw.burgerWallAngle ?? 13.6));
    const rim = computeMatchedBurgerRim(h1, h2, wallAngleDeg);
    const fl1 = rim.flRim;
    const fl2 = rim.flRim;
    const flHinge = rim.flRim;

    const xB0 = 0;
    const xB1 = bA;
    const xHinge = xB1 + h1;
    ctx.runtimeMeta.burgerRimFlare = rim.flRim;
    ctx.runtimeMeta.burgerAlpha1Deg = rim.alpha1Deg;
    ctx.runtimeMeta.burgerAlpha2Deg = rim.alpha2Deg;
    ctx.runtimeMeta.burgerHingeX = xHinge;
    const xL0 = xHinge + h2;
    const xL1 = xL0 + bA;
    const xFrontOut = xB0 - h1;
    // Fold-over front apron equals h2 so its tuck crease lands directly on the Lid front slot when closed
    const apronH = roundHalf(Math.max(12, h2));
    const xApronOut = xFrontOut - apronH;
    const xLidOut = xL1 + h2;
    const y0 = 0;
    const y1 = bB;
    const yMid = bB * 0.5;

    // Proportional Front Slot & 15 mm Tuck-Over Closure (Ref: 37x3mm on 110, 32x3mm on 95.6, 15mm tuck)
    const slotW = roundHalf(Math.min(bB * 0.52, Math.max(20, bB * 0.336)));
    const slotH = Math.max(2.5, roundHalf(3.0 + (d > 1 ? d * 0.5 : 0)));
    const tuckH = roundHalf(Math.min(18, Math.max(11, Math.min(15, h2 * 0.48))));
    const flareRad = (rim.alpha1Deg * Math.PI) / 180;
    const tuckTaper = roundHalf(Math.min(bB * 0.10, tuckH * Math.tan(flareRad)));
    const xTuckEdge = xApronOut - tuckH;
    const catchStep = Math.max(2.5, Math.min(3.5, roundHalf(slotH)));
    const catchBev = Math.min(1.0, catchStep * 0.35);
    const ySL = yMid - slotW * 0.5;
    const ySR = yMid + slotW * 0.5;

    // 1. Base, Spine & Lid panel creases
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y1), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB1, y0), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, y0 - flHinge), pt(xHinge, y1 + flHinge))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y1), pt(xL1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL0, y1))] });

    // 2. Lid Front Crease (xL1) with centered 3mm receiving slot + 1.5mm corner lead-in bevels (Pacdora ref)
    const slotLeadBev = Math.min(1.5, slotH * 0.5);
    if (effectiveShowTuckLock) {
      emitUniversalTuckLockCrease(pt(xL1, y0), pt(xL1, y1), 1, 0, h2, bA, { ...BURGER_PAIR, slotSpan: Math.abs(y1 - y0) });
    } else {
      paths.push({ type: 'crease', segments: [line('crease', pt(xL1, y0), pt(xL1, ySL - slotLeadBev))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xL1, ySR + slotLeadBev), pt(xL1, y1))] });
      // Closed beveled receiving slot (slotW x slotH with 1.5mm crease lead-in bevels) extending +x into Lid Front Wall
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(xL1, ySL - slotLeadBev),
          pt(xL1 + slotH, ySL),
          pt(xL1 + slotH, ySR),
          pt(xL1, ySR + slotLeadBev),
          pt(xL1, ySL - slotLeadBev),
        ]),
      });
    }

    // 3. Lid Front Outer Cut Edge (straight vertical cut between flared corners)
    paths.push({ type: 'cut', segments: [line('cut', pt(xLidOut, y0 - fl2), pt(xLidOut, y1 + fl2))] });

    // 4. Base Front Wall -> Fold-Over Apron (tapers inward back to [y0..y1]) -> 15mm Tuck Lip w/ Catch Step
    paths.push({ type: 'crease', segments: [line('crease', pt(xFrontOut, y0 - fl1), pt(xFrontOut, y1 + fl1))] });
    if (effectiveShowTuckLock) {
      paths.push({ type: 'cut', segments: [line('cut', pt(xFrontOut, y0 - fl1), pt(xApronOut, y0))] });
      paths.push({ type: 'cut', segments: [line('cut', pt(xFrontOut, y1 + fl1), pt(xApronOut, y1))] });
      emitUniversalTuckLockTabEdge(pt(xApronOut, y0), pt(xApronOut, y1), -1, 0, apronH, { ...BURGER_PAIR, slotSpan: Math.abs(y1 - y0) });
    } else {
      // Apron crease at xApronOut interrupted in center by 3mm inward catch U-cut
      paths.push({ type: 'crease', segments: [line('crease', pt(xApronOut, y0), pt(xApronOut, ySL))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(xApronOut, ySR), pt(xApronOut, y1))] });
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(xApronOut, ySL),
          pt(xApronOut + catchStep, ySL + catchBev),
          pt(xApronOut + catchStep, ySR - catchBev),
          pt(xApronOut, ySR),
        ]),
      });
      // Continuous outer contour from (xFrontOut, y0-fl1) -> apron -> 15mm tuck lip -> (xFrontOut, y1+fl1)
      const rTuck = Math.min(2.5, tuckH * 0.2);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xFrontOut, y0 - fl1),
            pt(xApronOut, y0),
            pt(xTuckEdge, y0 + tuckTaper),
            pt(xTuckEdge, y1 - tuckTaper),
            pt(xApronOut, y1),
            pt(xFrontOut, y1 + fl1),
          ],
          [0, 0, rTuck, rTuck, 0, 0]
        ),
      });
    }

    // 5. Side Walls & 8 Parallel >= 3.0mm Stripping-Clearance Corner Glue Flaps (ZERO root V-pinch!)
    const gapMM = Math.max(3.0, roundHalf(d * 2.5));
    const sideStep = Math.min(2.2, Math.min(h1, h2) * 0.08);
    const flapYInset = Math.min(2.5, Math.min(h1, h2) * 0.08);

    const emitPacdoraCornerFlap = (
      xCorner: number,
      yEdge: number,
      xWallOut: number,
      yWallOut: number,
      hSide: number,
      flSide: number,
      sgn: 1 | -1
    ) => {
      const dirX: 1 | -1 = xWallOut > xCorner ? 1 : -1;
      const wallSpanX = Math.abs(xWallOut - xCorner);
      const wallLen = Math.max(8, Math.hypot(xWallOut - xCorner, yWallOut - yEdge));
      const uCx = (xWallOut - xCorner) / wallLen;
      const uCy = (yWallOut - yEdge) / wallLen;
      // Offset corner flap root by >= 3.0 mm along the flared crease so stripping clearance is >= 3.0 mm everywhere (no 0mm V-pinch!)
      const rootOff = Math.min(wallLen * 0.25, Math.max(3.0, gapMM));
      const pRoot = pt(xCorner + uCx * rootOff, yEdge + uCy * rootOff);

      const flapOutY = Math.max(Math.abs(yWallOut - yEdge) + 4, hSide - flapYInset);
      // Side wall cut extends INWARD into the panel by flSide, whereas the corner flap extends OUTWARD in dirX!
      // Keep the flap inner edge separated by >= gapMM from the vertical reference xCorner so it never crosses the side wall.
      const innerOffsetX = Math.min(wallSpanX * 0.42, Math.max(Math.abs(pRoot.x - xCorner) + 1.8, gapMM + 1.5));
      const xFlapIn = xCorner + dirX * innerOffsetX;
      const remX = Math.max(3, wallSpanX - innerOffsetX);
      const outBevelX = Math.min(remX * 0.48, Math.max(3.5, (flapOutY - Math.abs(yWallOut - yEdge)) * 0.38));
      const xFlapOut = xWallOut - dirX * outBevelX;
      const yFlap = yEdge + sgn * flapOutY;

      // Short root stripping relief cut + flared fold crease along Front/Rear wall edge
      paths.push({ type: 'cut', segments: [line('cut', pt(xCorner, yEdge), pRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pRoot, pt(xWallOut, yWallOut))] });
      // Crisp corner glue flap perimeter strictly >= 3.0 mm clear of adjacent side wall & clamped inside 3D rim!
      const alphaSideDeg = Math.atan2(flSide, Math.max(1, hSide)) * RAD2DEG;
      const pFlapIn = clampPointToTaperedWallRim(pt(xFlapIn, yFlap), pt(xCorner, yEdge), pt(xWallOut, yWallOut), alphaSideDeg, 1.8);
      const pFlapOut = clampPointToTaperedWallRim(pt(xFlapOut, yFlap), pt(xCorner, yEdge), pt(xWallOut, yWallOut), alphaSideDeg, 1.8);
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pRoot,
          pFlapIn,
          pFlapOut,
          pt(xWallOut, yWallOut),
        ]),
      });
    };

    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yFl1 = yEdge + sgn * fl1;
      const yFl2 = yEdge + sgn * fl2;
      const yHE = yEdge + sgn * flHinge;
      const yBaseSide = yEdge + sgn * h1;
      const yLidSide = yEdge + sgn * h2;

      // 4 corner glue flaps on this side (8 total)
      emitPacdoraCornerFlap(xB0, yEdge, xFrontOut, yFl1, h1, fl1, sgn);
      emitPacdoraCornerFlap(xB1, yEdge, xHinge, yHE, h1, fl1, sgn);
      emitPacdoraCornerFlap(xL0, yEdge, xHinge, yHE, h2, fl2, sgn);
      emitPacdoraCornerFlap(xL1, yEdge, xLidOut, yFl2, h2, fl2, sgn);

      // Base Side Wall (flares INWARD into [xB0+fl1 .. xB1-fl1] so corner flaps in [-h1..0] and [xB1..xHinge] never cross!)
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(xB0, yEdge),
          pt(xB0 + fl1, yBaseSide - sgn * sideStep),
          pt(xB0 + fl1 + sideStep, yBaseSide),
          pt(xB1 - fl1 - sideStep, yBaseSide),
          pt(xB1 - fl1, yBaseSide - sgn * sideStep),
          pt(xB1, yEdge),
        ]),
      });
      // Lid Side Wall (flares INWARD into [xL0+fl2 .. xL1-fl2] so spine and front corner flaps never cross!)
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(xL0, yEdge),
          pt(xL0 + fl2, yLidSide - sgn * sideStep),
          pt(xL0 + fl2 + sideStep, yLidSide),
          pt(xL1 - fl2 - sideStep, yLidSide),
          pt(xL1 - fl2, yLidSide - sgn * sideStep),
          pt(xL1, yEdge),
        ]),
      });
    }

    const ftPanels: PanelInfo[] = [
      { index: 0, label: `Base (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'open', x0: xB0, x1: xB1, width: bA },
      { index: 1, label: `Spine (${(h1 + h2).toFixed(0)})`, role: 'dust', x0: xB1, x1: xL0, width: h1 + h2 },
      { index: 2, label: `Lid (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'lid', x0: xL0, x1: xL1, width: bA },
    ];
    return finalizeResult(ftPanels, [
      { p1: pt(xB0, bB * 0.5), p2: pt(xB1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${bA.toFixed(1)} mm` },
      { p1: pt(xB0 + bA * 0.72, 0), p2: pt(xB0 + bA * 0.72, bB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${bB.toFixed(1)} mm` },
      { p1: pt(xB1, bB * 0.35), p2: pt(xHinge, bB * 0.35), offset: 0, orientation: 'horizontal', textOrientation: h1 < 28 ? 'vertical' : 'horizontal', label: `(h1) ${h1.toFixed(1)} mm` },
      { p1: pt(xHinge, bB * 0.65), p2: pt(xL0, bB * 0.65), offset: 0, orientation: 'horizontal', textOrientation: h2 < 28 ? 'vertical' : 'horizontal', label: `(h2) ${h2.toFixed(1)} mm` },
      { p1: pt(xApronOut, bB * 0.25), p2: pt(xFrontOut, bB * 0.25), offset: 0, orientation: 'horizontal', textOrientation: apronH < 28 ? 'vertical' : 'horizontal', label: `(Apron) ${apronH.toFixed(1)} mm` },
      { p1: pt(xTuckEdge, bB * 0.75), p2: pt(xApronOut, bB * 0.75), offset: 0, orientation: 'horizontal', textOrientation: 'vertical', label: `(Tuck) ${tuckH.toFixed(1)} mm` },
    ]);
}

export function buildBurgerVentedLock(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    A,
    B,
    burgerH2,
    burgerH1,
    paths,
    buildFilletedMixedSegments,
    finalizeResult,
  } = ctx;
    const bA = A;
    const bB = B;
    const h1 = burgerH1;
    const h2 = burgerH2;
    // Pacdora vented takeaway uses wider gusset flare (~21.5° at default wallAngle=12°)
    const wallAngleDeg = Math.max(12, Math.min(26, (raw.burgerWallAngle ?? 12) + 9.5));
    const rim = computeMatchedBurgerRim(h1, h2, wallAngleDeg);
    const fl1 = rim.flRim;
    const fl2 = rim.flRim;
    const flHinge = rim.flRim;

    const xB0 = 0;
    const xB1 = bA;
    const xHinge = xB1 + h1;
    ctx.runtimeMeta.burgerRimFlare = rim.flRim;
    ctx.runtimeMeta.burgerAlpha1Deg = rim.alpha1Deg;
    ctx.runtimeMeta.burgerAlpha2Deg = rim.alpha2Deg;
    ctx.runtimeMeta.burgerHingeX = xHinge;
    const xL0 = xHinge + h2;
    const xL1 = xL0 + bA;
    const xFrontOut = xB0 - h1;
    const xLidOut = xL1 + h2;
    const y0 = 0;
    const y1 = bB;
    const yMid = bB * 0.5;

    // 1. Base, Spine & Lid panel creases (CONTINUOUS through all 4 steam vents so louvers fold cleanly!)
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y1), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB1, y0), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, y0 - flHinge), pt(xHinge, y1 + flHinge))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y1), pt(xL1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL1, y0), pt(xL1, y1))] });

    // 2. 4 Angled/Diamond Steam Vents crossing BOTH xL0 and xL1 (Ref: 15mm crease W, 10mm tip W, 15mm/17.5mm, 70/105mm spacing on 190)
    const ventOffset = roundHalf(bB * 0.237);
    const vw = roundHalf(Math.min(18, Math.max(8, bB * 0.079)));
    const vt = roundHalf(vw * 0.667);
    const vIn = roundHalf(Math.min(bA * 0.22, Math.max(8, h2 * 0.50)));
    const vOut = roundHalf(Math.min(h2 * 0.55, Math.max(7, h2 * 0.43)));
    const ventCenters = [yMid - ventOffset, yMid + ventOffset];

    const emitVentsOnCrease = (xCrease: number, dirWall: 1 | -1) => {
      const hwMid = vw * 0.5;
      const hwTip = vt * 0.5;
      const xTipIn = xCrease - dirWall * vIn;
      const xTipOut = xCrease + dirWall * vOut;
      for (const vc of ventCenters) {
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(xTipIn, vc - hwTip),
            pt(xCrease, vc - hwMid),
            pt(xTipOut, vc - hwTip),
          ]),
        });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(xTipIn, vc + hwTip),
            pt(xCrease, vc + hwMid),
            pt(xTipOut, vc + hwTip),
          ]),
        });
      }
    };
    emitVentsOnCrease(xL0, -1);
    emitVentsOnCrease(xL1, 1);

    // 3. Lid Front Twin-Hook Locking Tongue on xLidOut (Single continuous contour — Ref: 76mm outer, 66mm neck, 5mm hook, 4mm bevel, 10mm ext)
    const outerW = roundHalf(Math.min(bB * 0.52, Math.max(32, bB * 0.40)));
    const hookRet = roundHalf(Math.min(6.0, Math.max(3.0, outerW * 0.066)));
    const neckW = Math.max(16, outerW - 2 * hookRet);
    const earExt = roundHalf(Math.min(14, Math.max(6, h2 * 0.286)));
    const earBev = roundHalf(Math.min(5, Math.max(2.5, earExt * 0.4)));
    const undercutX = roundHalf(Math.max(2.0, earExt * 0.28));
    const yHeadA = yMid - outerW * 0.5;
    const yHeadB = yMid + outerW * 0.5;
    const yNeckA = yMid - neckW * 0.5;
    const yNeckB = yMid + neckW * 0.5;

    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [
        pt(xLidOut, y0 - fl2),
        pt(xLidOut, yNeckA),
        pt(xLidOut + undercutX, yNeckA),
        pt(xLidOut + undercutX, yHeadA),
        pt(xLidOut + earExt - earBev, yHeadA),
        pt(xLidOut + earExt, yHeadA + earBev),
        pt(xLidOut + earExt, yHeadB - earBev),
        pt(xLidOut + earExt - earBev, yHeadB),
        pt(xLidOut + undercutX, yHeadB),
        pt(xLidOut + undercutX, yNeckB),
        pt(xLidOut, yNeckB),
        pt(xLidOut, y1 + fl2),
      ]),
    });

    // Perforated / dashed 35x24 mm U push-tab inside the tongue (Ref: 35mm W x 24mm deep from tongue outer tip)
    const perfW = roundHalf(Math.min(neckW - 8, Math.max(16, bB * 0.184)));
    const perfDepth = roundHalf(Math.min(h2 + earExt - 6, Math.max(12, (h2 + earExt) * 0.533)));
    const xPerfTip = xLidOut + earExt;
    const xPerfBack = xPerfTip - perfDepth;
    const yPerfA = yMid - perfW * 0.5;
    const yPerfB = yMid + perfW * 0.5;
    const emitDashedCutLine = (pA: Point, pB: Point, dashLen = 3.5, gapLen = 2.5) => {
      const dist = Math.hypot(pB.x - pA.x, pB.y - pA.y);
      if (dist < 1) return;
      const ux = (pB.x - pA.x) / dist;
      const uy = (pB.y - pA.y) / dist;
      let s = 0;
      while (s < dist - 0.5) {
        const s1 = Math.min(dist, s + dashLen);
        paths.push({
          type: 'cut',
          segments: [line('cut', pt(pA.x + ux * s, pA.y + uy * s), pt(pA.x + ux * s1, pA.y + uy * s1))],
        });
        s += dashLen + gapLen;
      }
    };
    emitDashedCutLine(pt(xPerfTip - 2, yPerfA), pt(xPerfBack, yPerfA));
    emitDashedCutLine(pt(xPerfBack, yPerfA), pt(xPerfBack, yPerfB));
    emitDashedCutLine(pt(xPerfBack, yPerfB), pt(xPerfTip - 2, yPerfB));

    // 4. Base Front Sloped Shoulders + Clean T-Catch Locking Slot (matched to right-side Twin-Hook Tongue)
    const shDepth = roundHalf(Math.min(12, Math.max(6.5, h1 * 0.28)));
    const recW = roundHalf(Math.min(bB * 0.56, Math.max(30, outerW + 4.0))); // Inner pocket wider than outerW head
    const mouthW = roundHalf(Math.min(recW - 6, Math.max(20, neckW + 2.0))); // Throat narrower than outerW head, wider than neckW
    const barT = Math.max(3.5, roundHalf(shDepth * 0.45));
    const xFrontTip = xFrontOut - shDepth;
    const xSlotFront = xFrontOut - (shDepth - barT);
    const shInsetY = roundHalf(Math.min((bB - recW) * 0.32, bB * 0.10));
    const yRecA = yMid - recW * 0.5;
    const yRecB = yMid + recW * 0.5;
    const yMouthA = yMid - mouthW * 0.5;
    const yMouthB = yMid + mouthW * 0.5;
    const rShoulder = Math.min(4.0, shDepth * 0.45);
    const rThroat = Math.min(1.5, barT * 0.35, (recW - mouthW) * 0.25);

    const baseFrontPts: Point[] = [
      pt(xFrontOut, y0 - fl1),
      pt(xFrontTip, y0 + shInsetY),
      pt(xFrontTip, yMouthA),
      pt(xSlotFront, yMouthA),
      pt(xSlotFront, yRecA),
      pt(xFrontOut, yRecA),
      pt(xFrontOut, yRecB),
      pt(xSlotFront, yRecB),
      pt(xSlotFront, yMouthB),
      pt(xFrontTip, yMouthB),
      pt(xFrontTip, y1 - shInsetY),
      pt(xFrontOut, y1 + fl1),
    ];
    paths.push({
      type: 'cut',
      segments: buildFilletedMixedSegments(
        baseFrontPts,
        [0, rShoulder, rThroat, rThroat, 1.0, 1.0, 1.0, 1.0, rThroat, rThroat, rShoulder, 0]
      ),
    });

    // 5. Side Walls & 8 Rounded Corner Gusset Flaps (strict >= 3.0mm front / >= 3.5mm spine V-relief gaps, zero blade crossings)
    const stepRel = roundHalf(Math.min(9.5, Math.max(4.5, h2 * 0.215)));
    const stepRearLen = roundHalf(Math.min(bA * 0.30, Math.max(12, bA * 0.22)));
    const rLidFront = Math.min(8.5, Math.max(4.0, h2 * 0.23));
    const rBaseSide = Math.min(6.0, h1 * 0.18);
    const spineGap = Math.max(3.5, Math.min(4.5, roundHalf(h1 * 0.10)));
    const frontGap = Math.max(3.0, roundHalf(d * 2.5));
    const sideIn1 = Math.max(2.0, roundHalf(h1 * 0.08));
    const sideIn2 = Math.max(2.0, roundHalf(h2 * 0.08));

    const emitVentedGussetFlap = (
      xCorner: number,
      yEdge: number,
      xWallOut: number,
      yWallOut: number,
      hSide: number,
      gap: number,
      sgn: 1 | -1
    ) => {
      const dirX: 1 | -1 = xWallOut > xCorner ? 1 : -1;
      const wallSpanX = Math.abs(xWallOut - xCorner);
      const wallLen = Math.max(8, Math.hypot(xWallOut - xCorner, yWallOut - yEdge));
      const uCx = (xWallOut - xCorner) / wallLen;
      const uCy = (yWallOut - yEdge) / wallLen;
      const rootOff = Math.min(wallLen * 0.22, Math.max(2.5, gap * 0.85));
      const pRoot = pt(xCorner + uCx * rootOff, yEdge + uCy * rootOff);

      const flapOutY = Math.max(Math.abs(yWallOut - yEdge) + 4.5, hSide - gap * 0.5);
      const innerOffX = Math.min(wallSpanX * 0.45, Math.max(Math.abs(pRoot.x - xCorner) + 1.5, gap + 1.5));
      const xTip = xCorner + dirX * innerOffX;
      const yTip = yEdge + sgn * flapOutY;
      const rTip = Math.min(
        4.5,
        Math.hypot(xWallOut - xTip, yWallOut - yTip) * 0.32,
        Math.hypot(xTip - pRoot.x, yTip - pRoot.y) * 0.32
      );

      paths.push({ type: 'cut', segments: [line('cut', pt(xCorner, yEdge), pRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pRoot, pt(xWallOut, yWallOut))] });
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pRoot, pt(xTip, yTip), pt(xWallOut, yWallOut)],
          [0, Math.max(0.5, rTip), 0]
        ),
      });
    };

    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yFl1 = yEdge + sgn * fl1;
      const yFl2 = yEdge + sgn * fl2;
      const yHE = yEdge + sgn * flHinge;
      const yBaseOut = yEdge + sgn * h1;
      const yLidRear = yEdge + sgn * h2;
      const yLidWide = yEdge + sgn * (h2 + stepRel);

      // 4 Rounded Corner Gusset Flaps per side (8 total, clean 3.0 / 3.5 mm V-gaps)
      emitVentedGussetFlap(xB0, yEdge, xFrontOut, yFl1, h1, frontGap, sgn);
      emitVentedGussetFlap(xB1, yEdge, xHinge, yHE, h1, spineGap, sgn);
      emitVentedGussetFlap(xL0, yEdge, xHinge, yHE, h2, spineGap, sgn);
      emitVentedGussetFlap(xL1, yEdge, xLidOut, yFl2, h2 + stepRel, frontGap, sgn);

      // Base Side Wall (flares slightly inward so it stays strictly separated from the corner gusset flaps)
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xB0, yEdge),
            pt(xB0 + sideIn1, yBaseOut),
            pt(xB1 - sideIn1, yBaseOut),
            pt(xB1, yEdge),
          ],
          [0, rBaseSide, rBaseSide, 0]
        ),
      });

      // Lid Side Wall (flares slightly inward with +stepRel front step and R8 front corner)
      const xStepStart = xL0 + stepRearLen;
      const xStepEnd = xStepStart + stepRel;
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xL0, yEdge),
            pt(xL0 + sideIn2, yLidRear),
            pt(xStepStart, yLidRear),
            pt(xStepEnd, yLidWide),
            pt(xL1 - sideIn2, yLidWide),
            pt(xL1, yEdge),
          ],
          [0, rBaseSide, 2.0, 2.0, rLidFront, 0]
        ),
      });
    }

    const vPanels: PanelInfo[] = [
      { index: 0, label: `Base (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'open', x0: xB0, x1: xB1, width: bA },
      { index: 1, label: `Spine (${(h1 + h2).toFixed(0)})`, role: 'dust', x0: xB1, x1: xL0, width: h1 + h2 },
      { index: 2, label: `Lid (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'lid', x0: xL0, x1: xL1, width: bA },
    ];
    return finalizeResult(vPanels, [
      { p1: pt(xB0, bB * 0.5), p2: pt(xB1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${bA.toFixed(1)} mm` },
      { p1: pt(xB0 + bA * 0.72, 0), p2: pt(xB0 + bA * 0.72, bB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${bB.toFixed(1)} mm` },
      { p1: pt(xB1, bB * 0.35), p2: pt(xHinge, bB * 0.35), offset: 0, orientation: 'horizontal', textOrientation: h1 < 28 ? 'vertical' : 'horizontal', label: `(h1) ${h1.toFixed(1)} mm` },
      { p1: pt(xHinge, bB * 0.65), p2: pt(xL0, bB * 0.65), offset: 0, orientation: 'horizontal', textOrientation: h2 < 28 ? 'vertical' : 'horizontal', label: `(h2) ${h2.toFixed(1)} mm` },
      { p1: pt(xLidOut, yHeadA), p2: pt(xLidOut, yHeadB), offset: 14, orientation: 'vertical', textOrientation: 'vertical', label: `(Lock) ${outerW.toFixed(1)} mm` },
    ]);
}

export function buildBurgerDoubleWingLock(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    A,
    B,
    burgerH2,
    burgerH1,
    paths,
    buildFilletedMixedSegments,
    finalizeResult,
  } = ctx;
    const bA = A;
    const bB = B;
    const h1 = burgerH1;
    const h2 = burgerH2;
    const wallAngleDeg = Math.max(6, Math.min(16, raw.burgerWallAngle ?? 10));
    const rim = computeMatchedBurgerRim(h1, h2, wallAngleDeg);
    // Exact Pacdora proportions on 103x107x73 (h1=36.5, h2=36.5):
    // hBaseSide = 46.5mm -> 103 + 2*46.5 = 196mm exact!
    // hBaseFront = 49.5mm -> 49.5 + 107 + 73 + 107 + 36.5 = 373.0mm exact!
    const hBaseSide = roundHalf(h1 * 1.27);
    const hBaseFront = roundHalf(h1 * 1.36);
    const fl1 = rim.flRim;
    const fl2 = rim.flRim;
    const flBaseFront = roundHalf(hBaseFront * Math.tan(rim.alpha1Deg * DEG2RAD));
    const flHinge = rim.flRim;

    const xB0 = 0;
    const xB1 = bA;
    const xHinge = xB1 + h1;
    ctx.runtimeMeta.burgerRimFlare = rim.flRim;
    ctx.runtimeMeta.burgerAlpha1Deg = rim.alpha1Deg;
    ctx.runtimeMeta.burgerAlpha2Deg = rim.alpha2Deg;
    ctx.runtimeMeta.burgerHingeX = xHinge;
    const xL0 = xHinge + h2;
    const xL1 = xL0 + bA;
    const xFrontOut = xB0 - hBaseFront;
    const xLidOut = xL1 + h2;
    const y0 = 0;
    const y1 = bB;

    // 1. Panel Creases (NO unwanted rear circular vent holes)
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y1), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB0, y0), pt(xB0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xB1, y0), pt(xB1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xHinge, y0 - flHinge), pt(xHinge, y1 + flHinge))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y1), pt(xL1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL0, y0), pt(xL0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xL1, y0), pt(xL1, y1))] });

    // 2. Lid Front Outer Cut Edge (clean straight tapered edge — NO center tab)
    paths.push({ type: 'cut', segments: [line('cut', pt(xLidOut, y0 - fl2), pt(xLidOut, y1 + fl2))] });

    // 3. Base Front Outer Cut Edge with Twin Sharp Undercut Corner Barb Catch Ears
    const barbLen = roundHalf(Math.min(10, Math.max(4.5, hBaseFront * 0.14)));
    const barbOut = roundHalf(Math.min(8, Math.max(3.5, hBaseFront * 0.10)));
    const xBarbBack = xFrontOut + barbLen;
    const flareRad = (rim.alpha1Deg * Math.PI) / 180;
    const flBarb = roundHalf((hBaseFront - barbLen) * Math.tan(flareRad));
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [
        pt(xBarbBack, y0 - flBarb),
        pt(xBarbBack, y0 - flBarb - barbOut),
        pt(xFrontOut, y0 - flBaseFront),
        pt(xFrontOut, y1 + flBaseFront),
        pt(xBarbBack, y1 + flBarb + barbOut),
        pt(xBarbBack, y1 + flBarb),
      ]),
    });

    // 4. Side Walls & All 8 Corner Fold Flaps (>= 3.0 mm stripping clearance, ZERO sharp V-pinch)
    const rBaseSide = Math.min(11.0, Math.max(5.0, hBaseSide * 0.23));
    const vSlitGap = Math.max(3.0, Math.min(4.0, roundHalf(Math.max(h1 * 0.085, d * 2.5))));
    const hookFwd = roundHalf(Math.min(h2 * 0.42, Math.max(8, h2 * 0.34)));
    const hookBev = roundHalf(Math.min(5.0, hookFwd * 0.36));
    const hookDrop = roundHalf(Math.min(8.0, Math.max(3.5, h2 * 0.18)));
    const hookBackStep = roundHalf(Math.min(hookFwd * 0.38, Math.max(3.0, hookFwd * 0.30)));

    const offsetCreaseRoot = (pStart: Point, pEnd: Point, dist: number): Point => {
      const len = Math.max(8, Math.hypot(pEnd.x - pStart.x, pEnd.y - pStart.y));
      const t = Math.min(0.25, dist / len);
      return pt(pStart.x + (pEnd.x - pStart.x) * t, pStart.y + (pEnd.y - pStart.y) * t);
    };

    for (const sgn of [1, -1] as const) {
      const yEdge = sgn === 1 ? y1 : y0;
      const yFl2 = yEdge + sgn * fl2;
      const yHE = yEdge + sgn * flHinge;
      const yBarb = yEdge + sgn * flBarb;
      const yBaseOut = yEdge + sgn * hBaseSide;
      const yLidOut = yEdge + sgn * h2;
      const flBaseSide = roundHalf(hBaseSide * Math.tan(flareRad * 0.6));

      // --- A. Base Side Wall (taller hBaseSide = 46.5mm with large smooth R10 rounded corners) ---
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xB0, yEdge),
            pt(xB0 - flBaseSide, yBaseOut),
            pt(xB1 + flBaseSide, yBaseOut),
            pt(xB1, yEdge),
          ],
          [0, rBaseSide, rBaseSide, 0]
        ),
      });

      // --- B. Base Front Corner Flap (hinged on crease with >= 3.0 mm stripping root offset) ---
      const pBfRoot = offsetCreaseRoot(pt(xB0, yEdge), pt(xBarbBack, yBarb), vSlitGap);
      paths.push({ type: 'cut', segments: [line('cut', pt(xB0, yEdge), pBfRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pBfRoot, pt(xBarbBack, yBarb))] });
      const bfFlapReachY = Math.max(flBarb + barbOut + 5, hBaseSide * 0.70);
      const bfTipX = xB0 - Math.min(hBaseFront * 0.56, flBaseSide * (bfFlapReachY / hBaseSide) + vSlitGap + 3.0);
      const pBfTip = clampPointToTaperedWallRim(pt(bfTipX, yEdge + sgn * bfFlapReachY), pt(xB0, yEdge), pt(xBarbBack, yBarb), rim.alpha1Deg, 1.8);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pBfRoot, pBfTip, pt(xBarbBack, yBarb)],
          [0, 3.0, 0]
        ),
      });

      // --- C. Base Rear Spine Gusset Flap (>= 3.0 mm stripping root offset) ---
      const pSpBRoot = offsetCreaseRoot(pt(xB1, yEdge), pt(xHinge, yHE), vSlitGap);
      paths.push({ type: 'cut', segments: [line('cut', pt(xB1, yEdge), pSpBRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pSpBRoot, pt(xHinge, yHE))] });
      const spReach1 = Math.max(flHinge + 6, h1 * 0.78);
      const spBaseInX = xB1 + Math.min(h1 * 0.52, flBaseSide * (spReach1 / hBaseSide) + vSlitGap + 2.5);
      const pSpBTip = clampPointToTaperedWallRim(pt(spBaseInX, yEdge + sgn * spReach1), pt(xB1, yEdge), pt(xHinge, yHE), rim.alpha1Deg, 1.8);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pSpBRoot, pSpBTip, pt(xHinge, yHE)],
          [0, 3.0, 0]
        ),
      });

      // --- D. Lid Rear Spine Gusset Flap (>= 3.0 mm stripping root offset) ---
      const pSpLRoot = offsetCreaseRoot(pt(xL0, yEdge), pt(xHinge, yHE), vSlitGap);
      paths.push({ type: 'cut', segments: [line('cut', pt(xL0, yEdge), pSpLRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pSpLRoot, pt(xHinge, yHE))] });
      const spReach2 = Math.max(flHinge + 6, h2 * 0.78);
      const spLidInX = xL0 - Math.min(h2 * 0.52, fl2 * (spReach2 / h2) + vSlitGap + 2.5);
      const pSpLTip = clampPointToTaperedWallRim(pt(spLidInX, yEdge + sgn * spReach2), pt(xL0, yEdge), pt(xHinge, yHE), rim.alpha2Deg, 1.8);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pSpLRoot, pSpLTip, pt(xHinge, yHE)],
          [0, 3.0, 0]
        ),
      });

      // --- E. Lid Side Wall with Forward Stepped Locking Hook ---
      const xHookTip = xL1 + hookFwd;
      const xHookStepX = xHookTip - hookBackStep;
      const yHookInner = yLidOut - sgn * (hookBev + hookDrop);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(xL0, yEdge),
            pt(xL0 - fl2, yLidOut),
            pt(xHookTip - hookBev, yLidOut),
            pt(xHookTip, yLidOut - sgn * hookBev),
            pt(xHookTip, yHookInner),
            pt(xHookStepX, yHookInner),
            pt(xL1, yEdge),
          ],
          [0, 2.0, 1.5, 1.5, 1.0, 1.0, 0]
        ),
      });

      // --- F. Lid Front Corner Flap (>= 3.0 mm stripping root offset behind hook) ---
      const pLfRoot = offsetCreaseRoot(pt(xL1, yEdge), pt(xLidOut, yFl2), vSlitGap);
      paths.push({ type: 'cut', segments: [line('cut', pt(xL1, yEdge), pLfRoot)] });
      paths.push({ type: 'crease', segments: [line('crease', pLfRoot, pt(xLidOut, yFl2))] });
      const lfTipX = Math.min(xLidOut - 4.0, xHookStepX + vSlitGap + 3.5);
      const lfTipY = yEdge + sgn * Math.max(fl2 + 5, h2 - hookBev - hookDrop - 1.5);
      const pLfTip = clampPointToTaperedWallRim(pt(lfTipX, lfTipY), pt(xL1, yEdge), pt(xLidOut, yFl2), rim.alpha2Deg, 1.8);
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [pLfRoot, pLfTip, pt(xLidOut, yFl2)],
          [0, 2.8, 0]
        ),
      });
    }

    const dwPanels: PanelInfo[] = [
      { index: 0, label: `Base (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'open', x0: xB0, x1: xB1, width: bA },
      { index: 1, label: `Spine (${(h1 + h2).toFixed(0)})`, role: 'dust', x0: xB1, x1: xL0, width: h1 + h2 },
      { index: 2, label: `Lid (${bA.toFixed(0)}×${bB.toFixed(0)})`, role: 'lid', x0: xL0, x1: xL1, width: bA },
    ];
    return finalizeResult(dwPanels, [
      { p1: pt(xB0, bB * 0.5), p2: pt(xB1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${bA.toFixed(1)} mm` },
      { p1: pt(xB0 + bA * 0.72, 0), p2: pt(xB0 + bA * 0.72, bB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${bB.toFixed(1)} mm` },
      { p1: pt(xB1, bB * 0.35), p2: pt(xHinge, bB * 0.35), offset: 0, orientation: 'horizontal', textOrientation: h1 < 28 ? 'vertical' : 'horizontal', label: `(h1) ${h1.toFixed(1)} mm` },
      { p1: pt(xHinge, bB * 0.65), p2: pt(xL0, bB * 0.65), offset: 0, orientation: 'horizontal', textOrientation: h2 < 28 ? 'vertical' : 'horizontal', label: `(h2) ${h2.toFixed(1)} mm` },
      { p1: pt(xL0, bB * 0.5), p2: pt(xL1, bB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${bA.toFixed(1)} mm` },
    ]);
}


/** Mido file 21042601, traced from his PDF exactly (not parametric). */
export function buildBurgerLidOverBase(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  // File 21042601 exactly as drawn (traced vector outline: his dimensions, tab shapes, claws, ears). Not parametric.
  const { paths, finalizeResult } = ctx;
  ctx.runtimeMeta.burgerRimFlare = 0;
  // His flat has a front/rear end-edge slope of 5/24 on the side walls, which is a 12 degree wall lean (asin 0.2083).
  const lean = raw.burgerWallAngle ?? 12;
  ctx.runtimeMeta.burgerAlpha1Deg = lean;
  ctx.runtimeMeta.burgerAlpha2Deg = lean;
  const xHinge = 141;
  ctx.runtimeMeta.burgerHingeX = xHinge;
  for (const [type, pts] of FILE_21042601_PATHS) {
    paths.push({ type, segments: polylineToSegments(type, pts.map(([x, y]) => pt(x, y))) });
  }
  const panels: PanelInfo[] = [
    { index: 0, label: 'Base (110×109)', role: 'open', x0: 0, x1: 109, width: 109 },
    { index: 1, label: 'Back wall (32+32)', role: 'dust', x0: 109, x1: 173, width: 64 },
    { index: 2, label: 'Lid (110×101)', role: 'lid', x0: 173, x1: 273, width: 100 },
  ];
  return finalizeResult(panels, [
    { p1: pt(0, 55), p2: pt(109, 55), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: '109 mm' },
    { p1: pt(173, 55), p2: pt(273, 55), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: '101 mm' },
  ]);
}

type BurgerBuilderFn = (ctx: DieLineContext, raw: DieLineParams) => ComputedDieLine;

export const BURGER_STYLE_REGISTRY: Record<BurgerStyle, BurgerBuilderFn> = {
  // Mido looked at his 21062004 next to this entry on Dec 12 and said it is not the box (the right-hand hook with
  // the slot belongs to another type), so the reference template is NOT pointed here. It stays built and unregistered
  // in referenceMasterHandlers.ts until the corrected pairing is confirmed on the geometry; corrections.json C-017
  // carries the withdrawal.
  'side-slot-lock': buildBurgerSideSlotLock,
  'slit-lock': buildBurgerSlitLock,
  'tab-over-lock': buildBurgerTabOverLock,
  'front-hook-lock': buildBurgerFrontHookLock,
  'twin-tab-gusset': buildBurgerTwinTabGusset,
  'corner-hook-clamshell': buildBurgerCornerHookClamshell,
  'glued-4c': buildBurgerGlued4C,
  'clamshell-front-tuck': buildBurgerFrontTuck,
  'clamshell-vented-lock': buildBurgerVentedLock,
  'clamshell-double-wing-lock': buildBurgerDoubleWingLock,
  'lid-over-base': buildBurgerLidOverBase,
};

export function buildBurgerClamshellDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const styleKey: BurgerStyle = raw.boxType === 'burger-clamshell-glued' ? 'glued-4c' : ctx.burgerStyle;
  const builder = BURGER_STYLE_REGISTRY[styleKey] ?? buildBurgerFrontHookLock;
  return builder(ctx, raw);
}

export function registerBurgerClamshellHandlers(registry: BoxGeometryRegistry<DieLineContext>): void {
  registry.register(
    ['burger-clamshell-lock', 'burger-clamshell-glued'],
    { family: 'burger', label: 'Tapered Burger Clamshell (8 Styles)' },
    buildBurgerClamshellDieLine
  );
}
