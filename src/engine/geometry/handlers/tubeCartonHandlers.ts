import { CAD_STANDARDS, INDUSTRY_CONSTANTS } from '../../../config/cadStandards';
import { lidIsOnBSide } from '../../lidSide';
import { DUST_CORNER_MODE } from '../../../config/dustCornerMode';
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
import {
  DEG2RAD,
  RAD2DEG,
  DieLineContext,
  angleBetweenRaysDeg,
  buildPerforatedLinePaths,
  crashReliefAtFold,
  fmtCm,
  line,
  measureVectorAngleDeg,
  normalizeDimLabelToCm,
  polylineToSegments,
  pt,
  roundHalf,
} from '../sharedContext';

export function buildTubeCartonDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    corrugatedAllowed,
    d,
    burgerStyle,
    twoPiecePartMode,
    trayDustLipWidth,
    cupCount,
    cupDiameter,
    cupTabCount,
    cupTabLength,
    cupCellSpacing,
    A,
    B,
    H,
    GLC,
    LSC,
    UL,
    P1,
    P2,
    P3,
    P4,
    lidPanelIndex,
    basicTopClosure,
    basicBottomClosure,
    botLidPanelIndex,
    openPanelIndex,
    dustPanelIndices,
    lidOnP2P4,
    isCorrBoard,
    PH,
    TPH,
    TEH,
    TER,
    TCRCustom,
    TCS,
    TUCK_CORNER_MODE,
    TEC,
    SLO,
    SLD,
    Z,
    ZZ,
    SLL_raw,
    maxDFH,
    refDFH,
    DFH,
    beta,
    DxZY,
    DyZY,
    ZX,
    DFC,
    singleKnifeDustSeam,
    GL,
    GLA,
    GLA1,
    SNT,
    Ext,
    CB,
    CLPA,
    CLFA,
    crashSideRightAngle,
    crashRightGap,
    crashRightZAP,
    crashRightVAP,
    snapLockStyle,
    snapExt,
    snapTotalDrop,
    snapTongueW,
    snapShoulderW,
    snapHookDrop,
    snapHookAngle,
    snapCornerRadius,
    snap45Corners,
    snap45Size,
    rscFlapH,
    SW,
    basicFlapStep,
    DxT1,
    DyT1,
    TFH,
    carryHandleTopH,
    CHHH,
    carryHandleGableH,
    trayMailerLidStyle,
    trayMailerWallScope,
    trayFourWalls,
    trayTwoPieceStyle,
    trayTwoWalls,
    trayCornerLocks,
    trayWallLockCount,
    trayWallLockCountB,
    trayWallTabWidth,
    trayWallTabHeight,
    trayWallTabTaper,
    DC,
    trayBaseOverhang,
    lidWingBottomTaper,
    lidWingTopTaper,
    lidWingCornerR,
    lidTopFlapTaper,
    lidTopFlapCornerR,
    trayFrontDoubleWall,
    trayMailerFlapLen,
    trayMailerFlapGap,
    trayMailerLidW,
    trayMailerLidB,
    trayMailerNoWingOption,
    trayMailerCarrySlot,
    trayMailerSideFlapW,
    trayMailerClosingFlapH,
    trayLidDelta,
    trayLidShallow5mm,
    trayLidH,
    trayHingedHasLid,
    trayHingedDustFlaps,
    trayHingedNoWingMode,
    burgerH2,
    burgerH1,
    srpFrontH,
    showVentHoles,
    trayAutoSwapped,
    trayEffA,
    trayEffB,
    cornerFlapReliefMM,
    cornerFlapAngleMode,
    trayTPH,
    trayLW,
    trayFH,
    trayFPH,
    DxT2,
    DyT2,
    trayDxFB2,
    trayLCI,
    trayCT2,
    TCR,
    thumbNotchDepth,
    hangerSupported,
    effectiveShowHanger,
    compatibleTuckLocks,
    tuckLockSupported,
    effectiveShowTuckLock,
    tuckLockStyle,
    tuckLockWidth,
    TTH,
    TCR2,
    effectiveMirror,
    effectiveShowTrayDustLip,
    friesGussetD,
    friesCamberE,
    hangerStyle,
    hangerHeight,
    hangerExtraLip,
    hangerCornerR,
    hangerCircleD,
    hangerCurveLeft,
    hangerCurveRight,
    thumbSideLabel,
    hangerSideLabel,
    bagC,
    bagY,
    PW1,
    bagGL,
    bagDist,
    bagHHO,
    bagVHO,
    warnings,
    widths,
    xEdges,
    SLL,
    panels,
    paths,
    dimensions,
    angles,
    emitNotchedHorizEdge,
    emitFlapGlueMarks,
    emitSideGlueFlap,
    emitCrashLockHeelGlueMarks,
    buildFilletedMixedSegments,
    emitHangerHeader,
    emitUniversalTuckLockCrease,
    emitUniversalTuckLockTabEdge,
  } = ctx;
  // Restored classic Lid on Width B: tube body panels always stay P1=A, P2=B, P3=A, P4=B-GLC
  const mainA = A;
  const sideB = B;
  const mainLbl = 'A';
  const sideLbl = 'B';

  // =========================================================================
  // 1. GLUE FLAP (Left of Panel 1, x = 0) — Shared by Crash-Lock, Tuck-End, Snap-Lock, Seal-End, Gable-Top, RSC, Basic
  // =========================================================================
  const glueTopDrop = GL / Math.tan(GLA * DEG2RAD);
  const glueBotRise = GL / Math.tan(GLA1 * DEG2RAD);
  const glueTopY = H - glueTopDrop;
  const glueBotY = Math.min(glueTopY - 2, glueBotRise);

  const gfP0 = pt(0, H);
  const gfP1 = pt(-GL, glueTopY);
  const gfP2 = pt(-GL, glueBotY);
  const gfP3 = pt(0, 0);

  emitSideGlueFlap(0, 0, H, GL, GLA, GLA1, raw.showGlueMarks);

  dimensions.push({
    p1: pt(-GL, H * 0.35),
    p2: pt(0, H * 0.35),
    offset: 0,
    orientation: 'horizontal',
    textOrientation: GL < 26 ? 'vertical' : 'horizontal',
    label: `(GL) ${Number(GL.toFixed(2))} mm`,
  });

  // Glue flap angles verification
  angles.push({
    vertex: gfP0,
    startDeg: measureVectorAngleDeg(gfP0, gfP1),
    endDeg: 270,
    radius: Math.min(18, GL * 1.4),
    label: `GLA ${GLA.toFixed(2)}°`,
    targetDeg: GLA,
    measuredDeg: angleBetweenRaysDeg(gfP0, pt(0, 0), gfP1),
  });
  angles.push({
    vertex: gfP3,
    startDeg: 90,
    endDeg: measureVectorAngleDeg(gfP3, gfP2),
    radius: Math.min(18, GL * 1.4),
    label: `GLA1 ${GLA1.toFixed(2)}°`,
    targetDeg: GLA1,
    measuredDeg: angleBetweenRaysDeg(gfP3, pt(0, H), gfP2),
  });

  // =========================================================================
  // 2. MAIN BODY VERTICAL CREASES & OUTER RIGHT EDGE
  // =========================================================================
  for (let i = 1; i < 4; i++) {
    const vx = xEdges[i];
    paths.push({
      type: 'crease',
      segments: [line('crease', pt(vx, 0), pt(vx, H))],
    });
  }
  const totalRightX = xEdges[4];
  paths.push({
    type: 'cut',
    segments: [line('cut', pt(totalRightX, 0), pt(totalRightX, H))],
  });

  // =========================================================================
  // 3. TOP & TUCK-END CLOSURE BUILDER (Shared for Top and Bottom Tuck Ends)
  // =========================================================================

  const emitTuckAndDustEnd = (
    anchorY: number,
    dir: 1 | -1,
    endLidIdx: number,
    emitDimsAndAngles: boolean
  ) => {
    const endOpenIdx = (endLidIdx + 2) % 4;
    const endDust0 = (endLidIdx + 1) % 4;
    const endSLL = Math.min(SLL_raw, widths[endLidIdx] * 0.35);
    // flushThrough: a dust flap may run on to the blank's own end, across the open panel, so that its outer
    // edge crosses the corner instead of stopping with a right angle. Only a run with nothing in the way
    // (no other dust flap, no lid) is allowed, and the edges it runs over are no longer cut.
    const isDustPanel = (j: number) => j !== endLidIdx && j !== endOpenIdx;
    const blocksCarry = (j: number) => isDustPanel(j) || j === endLidIdx;
    const carriesRight = (p: number): boolean => {
      if (DUST_CORNER_MODE !== 'flushThrough') return false;
      if (xEdges[p + 1] >= xEdges[4] - 0.01) return false;
      for (let j = p + 1; j <= 3; j++) if (blocksCarry(j)) return false;
      return true;
    };
    const carriesLeft = (p: number): boolean => {
      if (DUST_CORNER_MODE !== 'flushThrough') return false;
      if (xEdges[p] <= xEdges[0] + 0.01) return false;
      for (let j = 0; j <= p - 1; j++) if (blocksCarry(j)) return false;
      return true;
    };
    const coveredPanels = new Set<number>();
    for (let p = 0; p < 4; p++) {
      if (!isDustPanel(p)) continue;
      if (carriesRight(p)) for (let j = p + 1; j <= 3; j++) coveredPanels.add(j);
      if (carriesLeft(p)) for (let j = 0; j <= p - 1; j++) coveredPanels.add(j);
    }

    for (let idx = 0; idx < 4; idx++) {
      const x0 = xEdges[idx];
      const x1 = xEdges[idx + 1];
      const w = widths[idx];

      if (idx === endLidIdx) {
        // --- TUCK-END LID ---
        // HIS H PANEL IS EXACTLY H DEEP (2026-12-19, C-265). In 3 Corners the panel between the two ends runs
        // 86.99 -> 236.99, which is H to the hundredth, and the 0.50 crease sits ABOVE that edge (237.49) inside the
        // lock end. Our construction added UL*LSC at the lock end's base, making the panel 150.50 and pushing every
        // line above it half a board high. Only a file that states a TPH takes this path.
        // THE WALL IS H, NOT H + ONE CALIPER (main, 2026-12-24, from two references that agree). EngView's A.60.20
        // has no Hss correction at all, and his own file EVF11001 measures 120.000 on every wall crease for H = 120
        // (tools/_hisEvdWall.ts). The `UL * LSC` term below used to add one caliper when no TPH was stated, which is
        // what made the panel 150.50 at H = 150 and pushed every line above it half a board high - the fault this
        // comment has described since C-265 while the code kept doing it. Measured before: crash-lock and tuck-end
        // 150.500, seal-end 151.000; after: 150.000 in all three (tools/_wallCrease.ts).
        const yBase = anchorY;
        // HIS PLAIN END IS TPH DEEP, HIS LOCK END IS PH DEEP (2026-12-19, C-265). Only a file that states a TPH takes
        // this path; every existing template keeps PH + TEH at both ends, byte for byte.
        const plainTuck = dir === -1 && TPH !== null;
        const flapDepth = plainTuck ? (TPH as number) : PH;
        const lipDepth = plainTuck ? Math.max(0, Ext) : TEH;
        const yTuck = yBase + dir * flapDepth;
        const ySlit = yTuck + dir * SLO;
        const yOuter = yTuck + dir * lipDepth;

        paths.push({
          type: 'crease',
          segments: [line('crease', pt(x0, yBase), pt(x1, yBase))],
        });

        const leftSlitPts = [
          pt(x0, anchorY),
          pt(x0, ySlit),
          pt(x0 + endSLL, ySlit),
          pt(x0 + endSLL, ySlit - dir * SLD),
        ];
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', leftSlitPts),
        });

        const rightSlitPts = [
          pt(x1, anchorY),
          pt(x1, ySlit),
          pt(x1 - endSLL, ySlit),
          pt(x1 - endSLL, ySlit - dir * SLD),
        ];
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', rightSlitPts),
        });

        if (dir === 1 && effectiveShowTuckLock) {
          emitUniversalTuckLockCrease(
            pt(x0 + endSLL, yTuck),
            pt(x1 - endSLL, yTuck),
            0,
            dir,
            TEH,
            PH,
            // This end's tuck lock is the notch on panel endLidIdx's flap and the tab on panel endOpenIdx's flap,
            // both emitted by this same call. The key names both panels, so the two halves match each other and no
            // other lock in the box.
            {
              pairKey: `tuck-lock:panel${endLidIdx}-panel${endOpenIdx}`,
              kind: 'tuck-lock',
              // The slot's own edge, so both halves size the pair from the smaller of the two edges they sit on.
              slotSpan: x1 - x0 - 2 * endSLL,
            }
          );
        } else {
          paths.push({
            type: 'crease',
            segments: [line('crease', pt(x0 + endSLL, yTuck), pt(x1 - endSLL, yTuck))],
          });
        }

        // Tuck corner: TER (Auto = TEH + 2) still drives it exactly as before. The pair TCRCustom/TCS lets a
        // file's own corner be set: TCRCustom is the radius, and TCS a sweep in degrees when the sweep cannot be
        // derived from the band. With TCS = 0 (Auto) nothing below changes.
        // Tuck corner, two constructions:
        //   fillet  - the shape every existing template has: TER (Auto = TEH + 2) drives it, and TCRCustom/TCS
        //             can carry a file's own radius and sweep when they can be expressed this way.
        //   engview - the corner as the EngView library draws it, derived from its four arc records:
        //             a 0.312 in (7.9248 mm) round tangent to the flap's inner edge, starting SLO in from the
        //             free edge and TEC along from the end edge, ending where the circle meets the free edge,
        //             swept the long way round through the inner side. An imported file selects this mode;
        //             nothing existing does.
        // The EngView round is tangent to the flap's inner edge, which only has a solution while
        // TEH <= 2R + SLO (16.6 mm for the library's 7.9248 mm round). Above that the mode falls back to
        // the ordinary fillet rather than drawing a degenerate loop.
        const engviewCorner =
          TUCK_CORNER_MODE === 'engview' &&
          TEH >= Math.max(0.5, TCRCustom) + SLO - 1e-9 &&
          TEH <= 2 * Math.max(0.5, TCRCustom) + 1e-9;
        const dyArcGeo = Math.max(0.5, Math.abs(yOuter - ySlit));
        const customSweep = TCS > 1;
        const safeR = customSweep ? Math.max(0.01, TCRCustom) : Math.max(dyArcGeo + 0.01, TER);
        const dyArc = customSweep ? safeR * Math.sin((TCS * Math.PI) / 180) : dyArcGeo;
        let dxArc = customSweep
          ? safeR - safeR * Math.cos((TCS * Math.PI) / 180)
          : safeR - Math.sqrt(Math.max(0, safeR * safeR - dyArcGeo * dyArcGeo));
        const maxDx = (w - 2 * TEC - 2) / 2;
        let dxClamped = false;
        if (dxArc > maxDx) {
          dxArc = Math.max(0.5, maxDx);
          dxClamped = true;
        }

        // With a custom sweep the two ends may no longer sit exactly on a circle of radius safeR after the
        // width clamp, so the drawn sweep is re-derived from the chord actually used.
        const sweepDeg = customSweep
          ? Math.min(179, Math.max(1, 2 * Math.asin(Math.min(1, Math.hypot(dxArc, dyArc) / (2 * safeR))) * RAD2DEG))
          : Math.asin(Math.min(1, dyArcGeo / safeR)) * RAD2DEG;

        let arcR = safeR;
        let cxL = x0 + TEC + safeR;
        let cyL = ySlit;
        let cxR = x1 - TEC - safeR;
        let cyR = ySlit;
        let lStart = 180;
        let lEnd = dir === 1 ? 180 - sweepDeg : 180 + sweepDeg;
        let rStart = dir === 1 ? sweepDeg : 360 - sweepDeg;
        let rEnd = dir === 1 ? 0 : 360;
        let lCcw = dir !== 1;
        let rCcw = dir !== 1;
        let vTangent = 0;
        let leftArcStart = pt(x0 + TEC, ySlit);
        let leftArcEnd = pt(x0 + TEC + dxArc, ySlit + dir * dyArc);
        let rightArcStart = pt(x1 - TEC - dxArc, ySlit + dir * dyArc);
        let rightArcEnd = pt(x1 - TEC, ySlit);

        if (engviewCorner) {
          const R = Math.max(0.5, TCRCustom);
          // Anchored at the flap base, which is what his file does: the centre sits TEH - R out from the
          // base, so the round is tangent to the free edge, it starts SLO out from the base and TEC along
          // from the end edge (on the relief line), and it comes back onto the base vE along. Exact while
          // R + SLO <= TEH <= 2R; outside that the rule has no solution and the mode falls back.
          const uC = Math.max(SLO + 0.01, TEH - R);
          const vC = TEC + Math.sqrt(Math.max(0, R * R - (uC - SLO) * (uC - SLO)));
          const vE = Math.min(vC + Math.sqrt(Math.max(0, R * R - uC * uC)), Math.max(TEC + 0.5, w * 0.5 - 0.01));
          const yC = yTuck + dir * uC;
          vTangent = vC;
          arcR = R;
          cxL = x0 + vC;
          cxR = x1 - vC;
          cyL = yC;
          cyR = yC;
          leftArcStart = pt(x0 + TEC, yTuck + dir * SLO);
          leftArcEnd = pt(x0 + vE, yTuck);
          rightArcStart = pt(x1 - vE, yTuck);
          rightArcEnd = pt(x1 - TEC, yTuck + dir * SLO);
          // The free-edge tangency sits straight outboard of the centre: +90 deg for a top end, -90 for a
          // bottom one. The arc is the one of the two through the endpoints whose midpoint is nearer it.
          const tangDeg = dir === 1 ? 90 : -90;
          const angOf = (p: Point, cx: number, cy: number) => Math.atan2(p.y - cy, p.x - cx) * RAD2DEG;
          const wrap = (a: number) => (((a % 360) + 540) % 360) - 180;
          const angDist = (a: number, b: number) => Math.abs(wrap(a - b));
          const pickArc = (aS: number, aE: number) => {
            const cw = (((aE - aS) % 360) + 360) % 360;
            const midCcw = aS + cw / 2;
            const useCcw = angDist(midCcw, tangDeg) < angDist(midCcw - 180, tangDeg);
            return { aS, aE: useCcw ? aS + cw : aS + cw - 360, ccw: useCcw };
          };
          const lp = pickArc(angOf(leftArcStart, cxL, cyL), angOf(leftArcEnd, cxL, cyL));
          const rp = pickArc(angOf(rightArcStart, cxR, cyR), angOf(rightArcEnd, cxR, cyR));
          lStart = lp.aS; lEnd = lp.aE; lCcw = lp.ccw;
          rStart = rp.aS; rEnd = rp.aE; rCcw = rp.ccw;
        }

        // THE ARC IS RE-CENTRED WHEN THE WIDTH CLAMP BITES (2026-12-22). `dxArc` is clamped to maxDx above, which
        // slides the endpoint along x while the circle keeps the radius it had: at TEH 75 the radius is TER 77.00,
        // the unclamped dxArc is 55.72, maxDx is 48.50, and the endpoint (49.00, 294.00) ends up 79.298 from the
        // centre - 2.298 mm off its own circle. An arc whose endpoint is not on it is not an arc: the cutter would
        // follow the circle and miss the point the flap actually needs. One circle through the base point and the
        // endpoint that is drawn has radius (dx^2 + dy^2) / (2 dx); the centre moves with it, and the sweep is taken
        // from the chord that is drawn. Measured on tuck-end at TEH 75: radius 77.000 -> 80.697, endpoint on the
        // circle to 1e-9, and the drawing's arcs now close on the flat they meet.
        if (dxClamped) {
          const reRadius = (dxArc * dxArc + dyArc * dyArc) / (2 * dxArc);
          if (Number.isFinite(reRadius) && reRadius > 0.01) {
            arcR = reRadius;
            cxL = x0 + TEC + reRadius;
            cxR = x1 - TEC - reRadius;
            lStart = 180;
            lEnd = dir === 1 ? 180 - 2 * Math.asin(Math.min(1, Math.hypot(dxArc, dyArc) / (2 * reRadius))) * RAD2DEG
                             : 180 + 2 * Math.asin(Math.min(1, Math.hypot(dxArc, dyArc) / (2 * reRadius))) * RAD2DEG;
            const sw = 2 * Math.asin(Math.min(1, Math.hypot(dxArc, dyArc) / (2 * reRadius))) * RAD2DEG;
            rStart = dir === 1 ? sw : 360 - sw;
            rEnd = dir === 1 ? 0 : 360;
          }
        }

        const leftArc: ArcSeg = {
          kind: 'arc',
          type: 'cut',
          cx: cxL,
          cy: cyL,
          r: arcR,
          startAngleDeg: lStart,
          endAngleDeg: lEnd,
          ccw: lCcw,
          p1: leftArcStart,
          p2: leftArcEnd,
        };
        const rightArc: ArcSeg = {
          kind: 'arc',
          type: 'cut',
          cx: cxR,
          cy: cyR,
          r: arcR,
          startAngleDeg: rStart,
          endAngleDeg: rEnd,
          ccw: rCcw,
          p1: rightArcStart,
          p2: rightArcEnd,
        };

        if (engviewCorner) {
          // His contour is not a chain across the flap: each scoop runs from the relief line out through the
          // free edge and back onto the crease, and the free edge between the two scoops is its own cut.
          paths.push({ type: 'cut', segments: [leftArc] });
          paths.push({ type: 'cut', segments: [rightArc] });
          paths.push({
            type: 'cut',
            segments: [line('cut', pt(x0 + vTangent, yOuter), pt(x1 - vTangent, yOuter))],
          });
        } else {
          paths.push({
            type: 'cut',
            segments: [leftArc, line('cut', leftArcEnd, rightArcStart), rightArc],
          });
        }

        if (emitDimsAndAngles) {
          dimensions.push({
            p1: pt(x0 + w * 0.38, yTuck),
            p2: pt(x0 + w * 0.38, yOuter),
            offset: 0,
            orientation: 'vertical',
            textOrientation: TEH >= 28 ? 'vertical' : 'horizontal',
            label: `(TEH) ${Number(TEH.toFixed(2))} mm`,
          });
        }
      } else if (idx === endOpenIdx) {
        if (coveredPanels.has(idx)) {
          continue;
        }
        if (dir === 1 && effectiveShowHanger) {
          emitHangerHeader(x0, anchorY, x1 - x0, false);
        } else if (dir === 1 && effectiveShowTuckLock) {
          emitUniversalTuckLockTabEdge(pt(x0, anchorY), pt(x1, anchorY), 0, dir, H, {
            pairKey: `tuck-lock:panel${endLidIdx}-panel${endOpenIdx}`,
            kind: 'tuck-lock',
            slotSpan: x1 - x0 - 2 * endSLL,
          });
        } else if (dir === 1) {
          emitNotchedHorizEdge(x0, x1, anchorY, H * 0.42);
        } else {
          paths.push({
            type: 'cut',
            segments: [line('cut', pt(x0, anchorY), pt(x1, anchorY))],
          });
        }
      } else {
        // --- DUST FLAP (Parallel-Cut Shortening: shortening DFH slices horizontally without squishing side slopes) ---
        if (DFH <= 0.05) {
          paths.push({
            type: 'cut',
            segments: [line('cut', pt(x0, anchorY), pt(x1, anchorY))],
          });
          continue;
        }
        const leftIsLidSide = (idx + 3) % 4 === endLidIdx;
        const rightIsLidSide = (idx + 1) % 4 === endLidIdx;
        const leftSharesLidSeam = idx > 0 && idx - 1 === endLidIdx;
        const rightSharesLidSeam = idx < 3 && idx + 1 === endLidIdx;
        const yDFOuter = anchorY + dir * DFH;
        const isHangerEnd = dir === 1 && effectiveShowHanger;
        // DFC IS A CORRECTION, NOT A CLEARANCE (2026-12-22). EngView's help text (naming.ts:80): "Defines the bottom
        // correction of the dust flap taking into account the material thickness (d)". We had treated it as a knife
        // clearance and held it up to DUST_OPEN_GAP_MIN_MM = 1.5, an unsourced number of ours, which raised his
        // 1.5*d() (0.75 at a 0.5 board) to 1.5 and made the panel, the resolver and the drawing disagree three ways.
        // The clamp is gone: what the resolver computes is what is drawn. C-157's dfcFromFile branch disappears with
        // it, since there is no floor left for a file's own number to fight.
        const rawGapDFC = isHangerEnd
          ? Math.max(CAD_STANDARDS.DUST_HANGER_GAP_MIN_MM, roundHalf(1.5 * d), DFC)
          : DFC;
        const effDFC = Math.min(rawGapDFC, w * 0.28);
        const effZZ = Math.min(w * 0.36, Math.max(ZZ, effDFC + 2.0));
        const effDxZY = Math.min(DxZY, w * 0.28);
        const effZX = Math.min(ZX, w * 0.35);

        // Reference lid-side slope computed from un-truncated refDFH so changing DFH acts as a clean horizontal slice
        const lidSlope = (effZX - effDxZY) / Math.max(1.0, refDFH - DyZY);
        const evalLidSideInset = (hAt: number): number => {
          if (singleKnifeDustSeam) return 0;
          if (DyZY > 1e-4 && hAt <= DyZY) {
            return effDxZY * (hAt / DyZY);
          }
          return Math.min(w * 0.45, Math.max(0, effDxZY + (hAt - DyZY) * lidSlope));
        };

        // Which corner shape to draw, behind one switch (see src/config/dustCornerMode.ts). Mido rejected the
        // flush-only shape at the corner where a dust flap ends beside the other lid panel, so all three stay
        // available until he points at the corner he means:
        //   legacy       - the 1.1.74 shape: every non-lid side inset by the gap, with the chamfer and beta taper.
        //   flush        - 1.1.75/1.1.76: flush at the blank's own end, square beside the other lid panel.
        //   flushThrough - flush, and beside the other lid panel the outer edge runs on to the blank's end.
        const chamferDropFull = Math.min(Math.max(0, Z - 0.5), Math.max(0, effZZ - effDFC));
        // THE VERTICAL RUNS THE FULL Z, AND THE CHAMFER SITS ABOVE IT (2026-12-19, C-273). His 3 Corners dust flap, measured:
        // the vertical is 7.00 at inset DFC 0.75 - exactly his Z - and the 45-degree chamfer runs from (inset 0.75, Z 7.00)
        // to (inset 2.75, 9.00), which is Z + the drop, and 9.00 is his SLL = Z + ZZ. Our code put the vertical at Z - drop
        // (5.00) and the chamfer between 5.00 and 7.00, which shortened the vertical by 2.00 and pushed the taper start
        // 1.75 out. That single rule was worth 8 of his 95 lines.
        const zVertFull = Math.max(0.5, Z);
        const evalOpenSideInset = (hAt: number): number => {
          if (hAt <= zVertFull) return effDFC;
          if (hAt <= Z + chamferDropFull && chamferDropFull > 1e-4) {
            const t = (hAt - zVertFull) / Math.max(1e-4, chamferDropFull);
            return effDFC + (effZZ - effDFC) * t;
          }
          return effZZ + Math.max(0, hAt - Z - chamferDropFull) * Math.tan(beta * DEG2RAD);
        };

        const leftNeighbourHasFlap = idx > 0 && idx - 1 !== endLidIdx && idx - 1 !== endOpenIdx;
        const rightNeighbourHasFlap = idx < 3 && idx + 1 !== endLidIdx && idx + 1 !== endOpenIdx;
        const outerOnly = DUST_CORNER_MODE === 'flushOuterOnly';
        const legacyCorners = DUST_CORNER_MODE === 'legacy' || outerOnly;
        const leftFlush = !legacyCorners && !leftIsLidSide && !leftNeighbourHasFlap && !singleKnifeDustSeam;
        const rightFlush = !legacyCorners && !rightIsLidSide && !rightNeighbourHasFlap && !singleKnifeDustSeam;
        const openInsetLeft = leftFlush ? 0 : effDFC;
        const openInsetRight = rightFlush ? 0 : effDFC;

        // flushOuterOnly: only the end that sits on the blank's own edge becomes flush, and only there.
        const flushLeftEnd = outerOnly && !leftIsLidSide && x0 <= xEdges[0] + 0.01;
        const flushRightEnd = outerOnly && !rightIsLidSide && x1 >= xEdges[4] - 0.01;
        const throughLeft = carriesLeft(idx) && !leftIsLidSide && !leftNeighbourHasFlap;
        const throughRight = carriesRight(idx) && !rightIsLidSide && !rightNeighbourHasFlap;

        const creaseX0 = throughLeft || flushLeftEnd ? xEdges[0] : leftIsLidSide || leftFlush ? x0 : x0 + effDFC;
        const creaseX1 =
          throughRight || flushRightEnd ? xEdges[4] : rightIsLidSide || rightFlush ? x1 : x1 - effDFC;

        paths.push({
          type: 'crease',
          segments: [line('crease', pt(creaseX0, anchorY), pt(creaseX1, anchorY))],
        });

        let topLeftX = leftIsLidSide
          ? x0 + evalLidSideInset(DFH)
          : legacyCorners
            ? x0 + evalOpenSideInset(DFH)
            : x0 + openInsetLeft;
        let topRightX = rightIsLidSide
          ? x1 - evalLidSideInset(DFH)
          : legacyCorners
            ? x1 - evalOpenSideInset(DFH)
            : x1 - openInsetRight;
        if (throughLeft || flushLeftEnd) topLeftX = xEdges[0];
        if (throughRight || flushRightEnd) topRightX = xEdges[4];
        if (topLeftX > topRightX - 2) {
          const midDFX = (topLeftX + topRightX) * 0.5;
          topLeftX = midDFX - 1;
          topRightX = midDFX + 1;
        }

        const pts: Point[] = [];
        if (leftIsLidSide) {
          if (singleKnifeDustSeam) {
            if (!leftSharesLidSeam) {
              pts.push(pt(x0, anchorY));
            }
            pts.push(pt(x0, yDFOuter));
          } else {
            pts.push(pt(x0, anchorY));
            if (DFH > DyZY + 0.05 && DyZY > 0.05) {
              pts.push(pt(x0 + effDxZY, anchorY + dir * DyZY));
            }
            pts.push(pt(topLeftX, yDFOuter));
          }
        } else if (flushLeftEnd) {
          pts.push(pt(x0, anchorY));
          pts.push(pt(topLeftX, yDFOuter));
        } else if (legacyCorners) {
          if (effDFC > 0) {
            pts.push(pt(x0, anchorY));
          }
          pts.push(pt(x0 + effDFC, anchorY));
          if (DFH > zVertFull + 0.05) {
            pts.push(pt(x0 + effDFC, anchorY + dir * zVertFull));
            if (DFH > Z + chamferDropFull + 0.05 && chamferDropFull > 1e-4) {
              pts.push(pt(x0 + effZZ, anchorY + dir * (Z + chamferDropFull)));
            }
          }
          pts.push(pt(topLeftX, yDFOuter));
        } else if (throughLeft) {
          pts.push(pt(xEdges[0], anchorY));
          pts.push(pt(topLeftX, yDFOuter));
        } else {
          if (openInsetLeft > 0) {
            pts.push(pt(x0, anchorY));
          }
          pts.push(pt(x0 + openInsetLeft, anchorY));
          pts.push(pt(topLeftX, yDFOuter));
        }

        if (rightIsLidSide) {
          if (singleKnifeDustSeam) {
            pts.push(pt(x1, yDFOuter));
            if (!rightSharesLidSeam) {
              pts.push(pt(x1, anchorY));
            }
          } else {
            pts.push(pt(topRightX, yDFOuter));
            if (DFH > DyZY + 0.05 && DyZY > 0.05) {
              pts.push(pt(x1 - effDxZY, anchorY + dir * DyZY));
            }
            pts.push(pt(x1, anchorY));
          }
        } else if (flushRightEnd) {
          pts.push(pt(topRightX, yDFOuter));
          pts.push(pt(xEdges[4], anchorY));
        } else if (legacyCorners) {
          pts.push(pt(topRightX, yDFOuter));
          if (DFH > Z + chamferDropFull + 0.05 && chamferDropFull > 1e-4) {
            pts.push(pt(x1 - effZZ, anchorY + dir * (Z + chamferDropFull)));
          }
          if (DFH > zVertFull + 0.05) {
            pts.push(pt(x1 - effDFC, anchorY + dir * zVertFull));
          }
          pts.push(pt(x1 - effDFC, anchorY));
          if (effDFC > 0) {
            pts.push(pt(x1, anchorY));
          }
        } else if (throughRight) {
          pts.push(pt(topRightX, yDFOuter));
          pts.push(pt(xEdges[4], anchorY));
        } else {
          pts.push(pt(topRightX, yDFOuter));
          pts.push(pt(x1 - openInsetRight, anchorY));
          if (openInsetRight > 0) {
            pts.push(pt(x1, anchorY));
          }
        }

        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', pts),
        });

        if (emitDimsAndAngles && idx === endDust0) {
          dimensions.push({
            p1: pt(x0 + w * 0.5, anchorY),
            p2: pt(x0 + w * 0.5, yDFOuter),
            offset: 0,
            orientation: 'vertical',
            textOrientation: DFH >= 24 ? 'vertical' : 'horizontal',
            label: `(DFH) ${Number(DFH.toFixed(2))} mm`,
          });
        }
      }
    }
  };

  const emitSimpleCartonFlaps = (
    anchorY: number,
    dir: 1 | -1,
    emitDim: boolean
  ) => {
    const halfGap = Math.min(SW * 0.5, rscFlapH * 0.35);
    const yOuter = anchorY + dir * rscFlapH;

    for (let idx = 0; idx < 4; idx++) {
      const x0 = xEdges[idx];
      const x1 = xEdges[idx + 1];
      const w = widths[idx];
      const leftGap = idx === 0 ? 0 : Math.min(halfGap, w * 0.25);
      const rightGap = idx === 3 ? 0 : Math.min(halfGap, w * 0.25);

      // Horizontal fold crease across panel width
      paths.push({
        type: 'crease',
        segments: [line('crease', pt(x0, anchorY), pt(x1, anchorY))],
      });

      const ptsL: Point[] = [];
      if (leftGap > 1e-4) {
        ptsL.push(pt(x0, anchorY));
        ptsL.push(pt(x0 + leftGap, anchorY + dir * leftGap));
      } else {
        ptsL.push(pt(x0, anchorY));
      }
      ptsL.push(pt(x0 + leftGap, yOuter));

      const ptsR: Point[] = [];
      ptsR.push(pt(x1 - rightGap, yOuter));
      if (rightGap > 1e-4) {
        ptsR.push(pt(x1 - rightGap, anchorY + dir * rightGap));
        ptsR.push(pt(x1, anchorY));
      } else {
        ptsR.push(pt(x1, anchorY));
      }

      if (dir === 1 && idx === 2 && raw.showThumbNotch) {
        paths.push({ type: 'cut', segments: polylineToSegments('cut', ptsL) });
        emitNotchedHorizEdge(x0 + leftGap, x1 - rightGap, yOuter, rscFlapH * 0.45);
        paths.push({ type: 'cut', segments: polylineToSegments('cut', ptsR) });
      } else {
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [...ptsL, ...ptsR]),
        });
      }

      if (emitDim && idx === 0) {
        dimensions.push({
          p1: pt(x0 + w * 0.5, anchorY),
          p2: pt(x0 + w * 0.5, yOuter),
          offset: 0,
          orientation: 'vertical',
          textOrientation: rscFlapH >= 24 ? 'vertical' : 'horizontal',
          label: `(SFH) ${Number(rscFlapH.toFixed(2))} mm`,
        });
      }
    }
  };

  // Stepped Slot Flaps (image_1d870128.png: FH/FH1 + SE stepped creases + SW1/SW2 vertical slots)
  const emitSteppedSlotFlaps = (
    anchorY: number,
    dir: 1 | -1,
    emitDim: boolean
  ) => {
    const slotW = Math.max(0.8, Math.min(SW, rscFlapH * 0.35));
    const halfSlot = slotW * 0.5;
    const stepH = Math.min(basicFlapStep, rscFlapH * 0.35);
    const yOuter = anchorY + dir * (rscFlapH + stepH);

    for (let idx = 0; idx < 4; idx++) {
      const x0 = xEdges[idx];
      const x1 = xEdges[idx + 1];
      const w = widths[idx];
      const leftGap = idx === 0 ? Math.min(slotW * 0.75, w * 0.15) : Math.min(halfSlot, w * 0.2);
      const rightGap = idx === 3 ? Math.min(slotW * 0.75, w * 0.15) : Math.min(halfSlot, w * 0.2);
      const isOuterFlap = idx === 0 || idx === 2;
      const yCrease = anchorY + dir * (isOuterFlap ? stepH : 0);

      paths.push({
        type: 'crease',
        segments: [line('crease', pt(x0 + leftGap, yCrease), pt(x1 - rightGap, yCrease))],
      });

      const ptsL: Point[] = [
        pt(x0, anchorY),
        pt(x0 + leftGap, anchorY),
        pt(x0 + leftGap, yOuter),
      ];
      const ptsR: Point[] = [
        pt(x1 - rightGap, yOuter),
        pt(x1 - rightGap, anchorY),
        pt(x1, anchorY),
      ];

      if (dir === 1 && idx === 2 && raw.showThumbNotch) {
        paths.push({ type: 'cut', segments: polylineToSegments('cut', ptsL) });
        emitNotchedHorizEdge(x0 + leftGap, x1 - rightGap, yOuter, rscFlapH * 0.45);
        paths.push({ type: 'cut', segments: polylineToSegments('cut', ptsR) });
      } else {
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [...ptsL, ...ptsR]),
        });
      }

      if (emitDim && idx === 2) {
        dimensions.push({
          p1: pt(x0 + w * 0.5, yCrease),
          p2: pt(x0 + w * 0.5, yOuter),
          offset: 0,
          orientation: 'vertical',
          textOrientation: rscFlapH >= 24 ? 'vertical' : 'horizontal',
          label: `(FH) ${Number(rscFlapH.toFixed(2))} mm`,
        });
      }
    }
  };

  // Tapered V-Notch Flaps (image_a3140b96.png: FH/FH1 + SE stepped creases + DxT/DyT V-notches)
  const emitTaperedNotchFlaps = (
    anchorY: number,
    dir: 1 | -1,
    emitDim: boolean
  ) => {
    const stepH = Math.min(basicFlapStep, rscFlapH * 0.35);
    const yOuter = anchorY + dir * (rscFlapH + stepH);

    for (let idx = 0; idx < 4; idx++) {
      const x0 = xEdges[idx];
      const x1 = xEdges[idx + 1];
      const w = widths[idx];
      const isOuterFlap = idx === 0 || idx === 2;
      const yCrease = anchorY + dir * (isOuterFlap ? stepH : 0);
      const dxT = Math.min(DxT1, w * 0.15);
      const dyT = Math.min(DyT1, rscFlapH * 0.4);

      // The stepped crease runs only as far as the taper: the knife that cuts the notch corner ends the fold.
      // Drawn full width it crossed the cut at x = edge - dxT * stepH / (stepH + dyT), which the verifier reports as a
      // knife crossing a fold line, and a real crease cannot run past the cut that removes the material it needs.
      const creaseInset = stepH > 0 ? Math.min(w * 0.4, (dxT * stepH) / (stepH + dyT)) : 0;
      paths.push({
        type: 'crease',
        segments: [line('crease', pt(x0 + creaseInset, yCrease), pt(x1 - creaseInset, yCrease))],
      });

      const ptsL: Point[] = [
        pt(x0, anchorY),
        pt(x0 + dxT, yCrease + dir * dyT),
        pt(x0 + dxT, yOuter),
      ];
      const ptsR: Point[] = [
        pt(x1 - dxT, yOuter),
        pt(x1 - dxT, yCrease + dir * dyT),
        pt(x1, anchorY),
      ];

      if (dir === 1 && idx === 2 && raw.showThumbNotch) {
        paths.push({ type: 'cut', segments: polylineToSegments('cut', ptsL) });
        emitNotchedHorizEdge(x0 + dxT, x1 - dxT, yOuter, rscFlapH * 0.45);
        paths.push({ type: 'cut', segments: polylineToSegments('cut', ptsR) });
      } else {
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [...ptsL, ...ptsR]),
        });
      }

      if (emitDim && idx === 2) {
        dimensions.push({
          p1: pt(x0 + w * 0.5, yCrease),
          p2: pt(x0 + w * 0.5, yOuter),
          offset: 0,
          orientation: 'vertical',
          textOrientation: rscFlapH >= 24 ? 'vertical' : 'horizontal',
          label: `(FH) ${Number(rscFlapH.toFixed(2))} mm`,
        });
      }
    }
  };

  // Carry Handle Top (image_d1d875ea.png: CHBW + R CHR lobes + pill cutout on A; TFH gabled triangle w/ slit on B)
  const emitCarryHandleTop = (
    anchorY: number,
    dir: 1 | -1,
    emitDim: boolean
  ) => {
    const chbw = TFH;
    const topH = carryHandleTopH;
    const chGap = Math.max(0.4, Math.min(1.5, d));
    const yMid = anchorY + dir * chbw;
    const yPeak = yMid + dir * topH;

    for (let idx = 0; idx < 4; idx++) {
      const x0 = xEdges[idx];
      const x1 = xEdges[idx + 1];
      const w = widths[idx];
      const isHandlePanel = idx === 0 || idx === 2;

      if (isHandlePanel) {
        paths.push({
          type: 'crease',
          segments: [line('crease', pt(x0, anchorY), pt(x1, anchorY))],
        });
        paths.push({
          type: 'crease',
          segments: [line('crease', pt(x0, yMid), pt(x1, yMid))],
        });

        const lobeR = Math.max(4, Math.min(w * 0.1, topH * 0.36));
        const flatValleyW = Math.max(2, Math.min(w * 0.06, 5));
        const slopeDx = Math.max(6, Math.min(w * 0.18, (w - 4 * lobeR - 2 * flatValleyW) * 0.34));
        const valleyH = Math.max(2, topH * 0.14);
        const yValley = yMid + dir * valleyH;
        const yLobeBase = yMid + dir * (valleyH + lobeR * 0.35);

        const segs: GeometrySegment[] = [
          line('cut', pt(x0, anchorY), pt(x0, yLobeBase)),
          {
            kind: 'arc',
            type: 'cut',
            cx: x0 + lobeR,
            cy: yLobeBase,
            r: lobeR,
            startAngleDeg: 180,
            endAngleDeg: dir > 0 ? 0 : 360,
            ccw: dir < 0,
            p1: pt(x0, yLobeBase),
            p2: pt(x0 + 2 * lobeR, yLobeBase),
          },
          line('cut', pt(x0 + 2 * lobeR, yLobeBase), pt(x0 + 2 * lobeR, yValley)),
          line('cut', pt(x0 + 2 * lobeR, yValley), pt(x0 + 2 * lobeR + flatValleyW, yValley)),
          line('cut', pt(x0 + 2 * lobeR + flatValleyW, yValley), pt(x0 + 2 * lobeR + flatValleyW + slopeDx, yPeak)),
          line('cut', pt(x0 + 2 * lobeR + flatValleyW + slopeDx, yPeak), pt(x1 - 2 * lobeR - flatValleyW - slopeDx, yPeak)),
          line('cut', pt(x1 - 2 * lobeR - flatValleyW - slopeDx, yPeak), pt(x1 - 2 * lobeR - flatValleyW, yValley)),
          line('cut', pt(x1 - 2 * lobeR - flatValleyW, yValley), pt(x1 - 2 * lobeR, yValley)),
          line('cut', pt(x1 - 2 * lobeR, yValley), pt(x1 - 2 * lobeR, yLobeBase)),
          {
            kind: 'arc',
            type: 'cut',
            cx: x1 - lobeR,
            cy: yLobeBase,
            r: lobeR,
            startAngleDeg: 180,
            endAngleDeg: dir > 0 ? 0 : 360,
            ccw: dir < 0,
            p1: pt(x1 - 2 * lobeR, yLobeBase),
            p2: pt(x1, yLobeBase),
          },
          line('cut', pt(x1, yLobeBase), pt(x1, anchorY)),
        ];
        paths.push({ type: 'cut', segments: segs });

        // Die-cut Pill/Stadium Hand Hole centered in upper handle zone
        const cxH = (x0 + x1) * 0.5;
        const innerSpan = Math.max(12, w - 4 * lobeR - 2 * flatValleyW - 10);
        const holeH = Math.min(CHHH, Math.max(6, (topH - valleyH) * 0.68));
        const holeR = holeH * 0.5;
        const holeW = Math.max(holeH + 6, Math.min(innerSpan * 0.72, 72));
        const halfStraight = Math.max(2, holeW * 0.5 - holeR);
        const cyH = yValley + dir * ((topH - valleyH) * 0.44);
        const yHoleBot = cyH - holeR;
        const yHoleTop = cyH + holeR;
        paths.push({
          type: 'cut',
          closed: true,
          segments: [
            line('cut', pt(cxH - halfStraight, yHoleBot), pt(cxH + halfStraight, yHoleBot)),
            {
              kind: 'arc',
              type: 'cut',
              cx: cxH + halfStraight,
              cy: cyH,
              r: holeR,
              startAngleDeg: 270,
              endAngleDeg: 90,
              ccw: true,
              p1: pt(cxH + halfStraight, yHoleBot),
              p2: pt(cxH + halfStraight, yHoleTop),
            },
            line('cut', pt(cxH + halfStraight, yHoleTop), pt(cxH - halfStraight, yHoleTop)),
            {
              kind: 'arc',
              type: 'cut',
              cx: cxH - halfStraight,
              cy: cyH,
              r: holeR,
              startAngleDeg: 90,
              endAngleDeg: 270,
              ccw: true,
              p1: pt(cxH - halfStraight, yHoleTop),
              p2: pt(cxH - halfStraight, yHoleBot),
            },
          ],
        });

        if (emitDim && idx === 0) {
          dimensions.push({
            p1: pt(x0 + w * 0.25, anchorY),
            p2: pt(x0 + w * 0.25, yMid),
            offset: 0,
            orientation: 'vertical',
            textOrientation: chbw >= 24 ? 'vertical' : 'horizontal',
            label: `(CHBW) ${Number(chbw.toFixed(2))} mm`,
          });
        }
      } else {
        // Side B Gable Triangle Dust Flap (TFH + rounded apex + central expansion slit)
        const gableH = Math.min(carryHandleGableH, w * 0.65);
        const cxG = (x0 + x1) * 0.5;
        const apexR = Math.min(8, w * 0.1, gableH * 0.28);
        paths.push({
          type: 'crease',
          segments: [line('crease', pt(x0 + chGap, anchorY), pt(x1 - chGap, anchorY))],
        });
        paths.push({
          type: 'cut',
          segments: buildFilletedMixedSegments(
            [
              pt(x0, anchorY),
              pt(x0 + chGap, anchorY),
              pt(cxG, anchorY + dir * gableH),
              pt(x1 - chGap, anchorY),
              pt(x1, anchorY),
            ],
            [0, 0, apexR, 0, 0]
          ),
        });
        const slitH = Math.max(6, gableH * 0.56);
        const slitHalfW = Math.max(0.25, Math.min(0.6, d * 0.5));
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(cxG - slitHalfW, anchorY),
            pt(cxG - slitHalfW, anchorY + dir * slitH),
            pt(cxG + slitHalfW, anchorY + dir * slitH),
            pt(cxG + slitHalfW, anchorY),
          ]),
        });
        if (emitDim && idx === 3) {
          dimensions.push({
            p1: pt(x1 - w * 0.18, anchorY),
            p2: pt(x1 - w * 0.18, anchorY + dir * gableH),
            offset: 0,
            orientation: 'vertical',
            textOrientation: gableH >= 24 ? 'vertical' : 'horizontal',
            label: `(TFH) ${Number(gableH.toFixed(2))} mm`,
          });
        }
      }
    }
  };

  // Modular Snap-Lock Closure (supports all 5 styles + 45-deg corner relief)
  const emitSnapLockClosure = (anchorY: number, dir: 1 | -1) => {
    const sy = (dy: number) => anchorY + dir * dy;
    const dyHalf = sideB * 0.5;
    const dyBot = snapTotalDrop;
    const dyApex = snapHookDrop;
    const TH = Math.max(3, snapExt);
    const alphaRad = snapHookAngle * DEG2RAD;
    const sinA = Math.sin(alphaRad);
    const cosA = Math.cos(alphaRad);
    const tanA = Math.tan(alphaRad);
    const arcMap = (aDeg: number) => (dir < 0 ? aDeg : 360 - aDeg);
    const arcCcw = dir < 0;
    const has45 = snap45Corners && snap45Size > 0.2;

    for (let idx = 0; idx < 4; idx++) {
      const x0 = xEdges[idx];
      const x1 = xEdges[idx + 1];
      const w = widths[idx];
      const cx = (x0 + x1) * 0.5;
      const c45 = has45 ? Math.min(snap45Size, w * 0.12, dyHalf * 0.35) : 0;

      // ONE STATEMENT PER SNAP-LOCK HALF (2026-12-15). Every style draws the same pair of features on the same two
      // panels - panel 0's flap carries the tongue, panel 2's flap carries the pocket it snaps into - and only the
      // shape of each differs. So the halves are declared through one helper, from the width the style branch below
      // actually drew the feature with, instead of five copies that could drift apart from the geometry.
      const declareSnapHalf = (side: 'tab' | 'slot', pairKey: string, probe: Point, width: number, height: number) =>
        ctx.lockPairs.push({
          pairKey,
          kind: 'snap-lock',
          style: `snap-lock ${snapLockStyle}`,
          side,
          probe,
          width,
          height,
          params: { snapTongueW, snapExt, snapHookDrop, sideB, panelWidth: w },
        });

      paths.push({
        type: 'crease',
        segments: [line('crease', pt(x0, anchorY), pt(x1, anchorY))],
      });

      // Dynamic SLW -> P2/P4 hook reach coupling so resizing SLW updates all 4 bottom flaps in lockstep
      // Receiver-aligned hook reach (Mido 2026-12-02): the hook tip lands exactly on the slot corner in C,
      // i.e. it sits dyHalf from the shared crease edge (slot top depth), never beyond it.
      const sideHookReach = dyHalf;
      const p1ShX = Math.max(4, Math.min(w * 0.42, (w - snapTongueW) * 0.5));

      if (snapLockStyle === 'standard') {
        if (idx === 0) {
          const tongueInset = (w - snapTongueW) * 0.5;
          const tongueL = x0 + tongueInset;
          const tongueR = x1 - tongueInset;
          const rTongue = Math.max(0.5, Math.min(snapCornerRadius, snapExt * 0.85, snapTongueW * 0.38));

          const pLTop = pt(x0, anchorY);
          const pLNeck = pt(tongueL, sy(dyHalf));
          const pLArcStart = pt(tongueL, sy(dyBot - rTongue));
          const pLArcEnd = pt(tongueL + rTongue, sy(dyBot));
          const pRArcStart = pt(tongueR - rTongue, sy(dyBot));
          const pRArcEnd = pt(tongueR, sy(dyBot - rTongue));
          const pRNeck = pt(tongueR, sy(dyHalf));
          const pRTop = pt(x1, anchorY);

          // THE SNAP-LOCK'S TAB HALF, on the panel that draws it.
          declareSnapHalf('tab', 'snap-lock:panel0-panel2', pt(cx, sy(dyBot * 0.6)), snapTongueW, Math.max(0, dyBot - dyHalf));

          paths.push({
            type: 'cut',
            segments: [
              line('cut', pLTop, pLNeck),
              line('cut', pLNeck, pLArcStart),
              {
                kind: 'arc',
                type: 'cut',
                cx: tongueL + rTongue,
                cy: sy(dyBot - rTongue),
                r: rTongue,
                startAngleDeg: arcMap(180),
                endAngleDeg: arcMap(270),
                ccw: arcCcw,
                p1: pLArcStart,
                p2: pLArcEnd,
              },
              line('cut', pLArcEnd, pRArcStart),
              {
                kind: 'arc',
                type: 'cut',
                cx: tongueR - rTongue,
                cy: sy(dyBot - rTongue),
                r: rTongue,
                startAngleDeg: arcMap(270),
                endAngleDeg: arcMap(360),
                ccw: arcCcw,
                p1: pRArcStart,
                p2: pRArcEnd,
              },
              line('cut', pRArcEnd, pRNeck),
              line('cut', pRNeck, pRTop),
            ],
          });
        } else if (idx === 1) {
          const xApex = Math.max(x0 + c45 + 4, Math.min(x1 - 4, x1 - sideHookReach));
          const maxRWingY = (dyBot - dyApex) / (1 + cosA) - 0.5;
          const maxRWingX = (x1 - xApex - 1) / (1 + sinA);
          const rWing = Math.max(0.5, Math.min(snapCornerRadius, maxRWingY, maxRWingX));
          const dyArcEnd = dyBot - rWing * (1 + cosA);
          const xArcEnd = xApex + (dyArcEnd - dyApex) / tanA;
          const cxWing = Math.max(x0 + c45 + 1, xArcEnd - rWing * sinA);
          const cyWing = sy(dyBot - rWing);

          const pArcStart = pt(cxWing, sy(dyBot));
          const pArcEnd = pt(xArcEnd, sy(dyArcEnd));
          const pApex = pt(xApex, sy(dyApex));
          const pTR = pt(x1, anchorY);

          const segs2: GeometrySegment[] = [];
          if (c45 > 0) {
            segs2.push(line('cut', pt(x0, anchorY), pt(x0 + c45, sy(c45))));
            segs2.push(line('cut', pt(x0 + c45, sy(c45)), pt(x0 + c45, sy(dyBot))));
            segs2.push(line('cut', pt(x0 + c45, sy(dyBot)), pArcStart));
          } else {
            segs2.push(line('cut', pt(x0, anchorY), pt(x0, sy(dyBot))));
            segs2.push(line('cut', pt(x0, sy(dyBot)), pArcStart));
          }
          segs2.push(
            {
              kind: 'arc',
              type: 'cut',
              cx: cxWing,
              cy: cyWing,
              r: rWing,
              startAngleDeg: arcMap(270),
              endAngleDeg: arcMap(450 - snapHookAngle),
              ccw: arcCcw,
              p1: pArcStart,
              p2: pArcEnd,
            },
            line('cut', pArcEnd, pApex),
            line('cut', pApex, pTR)
          );
          paths.push({ type: 'cut', segments: segs2 });
        } else if (idx === 2) {
          const shoulderW = (w - snapTongueW) * 0.5;
          const slotL = x0 + shoulderW;
          const slotR = x1 - shoulderW;
          // THE SNAP-LOCK'S SLOT HALF, the same key as the tongue declared on panel 0.
          declareSnapHalf('slot', 'snap-lock:panel0-panel2', pt(cx, sy(dyHalf * 0.5)), slotR - slotL, Math.max(0, dyBot - dyHalf));
          const rSlot = Math.max(0.5, Math.min(snapCornerRadius, snapExt * 0.85, (shoulderW - c45) * 0.65));

          const pLArcStart = pt(slotL - rSlot, sy(dyBot));
          const pLArcEnd = pt(slotL, sy(dyBot - rSlot));
          const pLSlotTop = pt(slotL, sy(dyHalf));
          const pRSlotTop = pt(slotR, sy(dyHalf));
          const pRArcStart = pt(slotR, sy(dyBot - rSlot));
          const pRArcEnd = pt(slotR + rSlot, sy(dyBot));

          const segs3: GeometrySegment[] = [];
          if (c45 > 0) {
            segs3.push(line('cut', pt(x0, anchorY), pt(x0 + c45, sy(c45))));
            segs3.push(line('cut', pt(x0 + c45, sy(c45)), pt(x0 + c45, sy(dyBot))));
            segs3.push(line('cut', pt(x0 + c45, sy(dyBot)), pLArcStart));
          } else {
            segs3.push(line('cut', pt(x0, anchorY), pt(x0, sy(dyBot))));
            segs3.push(line('cut', pt(x0, sy(dyBot)), pLArcStart));
          }
          segs3.push(
            {
              kind: 'arc',
              type: 'cut',
              cx: slotL - rSlot,
              cy: sy(dyBot - rSlot),
              r: rSlot,
              startAngleDeg: arcMap(270),
              endAngleDeg: arcMap(360),
              ccw: arcCcw,
              p1: pLArcStart,
              p2: pLArcEnd,
            },
            line('cut', pLArcEnd, pLSlotTop),
            line('cut', pLSlotTop, pRSlotTop),
            line('cut', pRSlotTop, pRArcStart),
            {
              kind: 'arc',
              type: 'cut',
              cx: slotR + rSlot,
              cy: sy(dyBot - rSlot),
              r: rSlot,
              startAngleDeg: arcMap(180),
              endAngleDeg: arcMap(270),
              ccw: arcCcw,
              p1: pRArcStart,
              p2: pRArcEnd,
            }
          );
          if (c45 > 0) {
            segs3.push(line('cut', pRArcEnd, pt(x1 - c45, sy(dyBot))));
            segs3.push(line('cut', pt(x1 - c45, sy(dyBot)), pt(x1 - c45, sy(c45))));
            segs3.push(line('cut', pt(x1 - c45, sy(c45)), pt(x1, anchorY)));
          } else {
            segs3.push(line('cut', pRArcEnd, pt(x1, sy(dyBot))));
            segs3.push(line('cut', pt(x1, sy(dyBot)), pt(x1, anchorY)));
          }
          paths.push({ type: 'cut', segments: segs3 });
        } else {
          const xApex = Math.min(x1 - c45 - 4, Math.max(x0 + 4, x0 + Math.min(sideHookReach, w * 0.64)));
          const maxRWingY = (dyBot - dyApex) / (1 + cosA) - 0.5;
          const maxRWingX = (xApex - x0 - 1) / (1 + sinA);
          const rWing = Math.max(0.5, Math.min(snapCornerRadius, maxRWingY, maxRWingX));
          const dyArcStart = dyBot - rWing * (1 + cosA);
          const xArcStart = xApex - (dyArcStart - dyApex) / tanA;
          const cxWing = Math.min(x1 - c45 - 1, xArcStart + rWing * sinA);
          const cyWing = sy(dyBot - rWing);

          const pTL = pt(x0, anchorY);
          const pApex = pt(xApex, sy(dyApex));
          const pArcStart = pt(xArcStart, sy(dyArcStart));
          const pArcEnd = pt(cxWing, sy(dyBot));

          const segs4: GeometrySegment[] = [
            line('cut', pTL, pApex),
            line('cut', pApex, pArcStart),
            {
              kind: 'arc',
              type: 'cut',
              cx: cxWing,
              cy: cyWing,
              r: rWing,
              startAngleDeg: arcMap(90 + snapHookAngle),
              endAngleDeg: arcMap(270),
              ccw: arcCcw,
              p1: pArcStart,
              p2: pArcEnd,
            },
          ];
          if (c45 > 0) {
            segs4.push(line('cut', pArcEnd, pt(x1 - c45, sy(dyBot))));
            segs4.push(line('cut', pt(x1 - c45, sy(dyBot)), pt(x1 - c45, sy(c45))));
            segs4.push(line('cut', pt(x1 - c45, sy(c45)), pt(x1, anchorY)));
          } else {
            segs4.push(line('cut', pArcEnd, pt(x1, sy(dyBot))));
            segs4.push(line('cut', pt(x1, sy(dyBot)), pt(x1, anchorY)));
          }
          paths.push({ type: 'cut', segments: segs4 });
        }
      } else if (snapLockStyle === 'twin-tab') {
        // Factory-Verified Double / Twin-Tab Snap-Lock (Matches 22052603 & 25051001):
        // - P1: 45° outer chamfers + 2 symmetrical rounded tongues + flat center cutout at dyHalf
        // - P3: 2 exact-aligned undercut trapezoidal locking pockets + flared center trapezoidal post
        // - P2 & P4: 45° diagonal cut on inner edge + outward-flared locking hook wing
        const shX = Math.max(8, Math.min(mainA * 0.24, dyHalf * 0.88));
        const availW = Math.max(20, mainA - 2 * shX);
        const centerGap = Math.max(10, Math.min(availW * 0.28, mainA * 0.18));
        const tongueW = Math.max(8, (availW - centerGap) * 0.5);
        const rT = Math.max(1.0, Math.min(snapCornerRadius, tongueW * 0.36, TH * 0.72));
        const jawFlare = Math.max(2.0, Math.min(7.5, TH * 0.38, tongueW * 0.24));
        const twinApexDepth = Math.max(4, Math.min(dyBot - 4, shX - 0.5)); // = depth of the outer pocket corner in P3

        if (idx === 0) {
          const t1L = x0 + shX;
          const t1R = cx - centerGap * 0.5;
          const t2L = cx + centerGap * 0.5;
          const t2R = x1 - shX;
          // TWO tongues on this flap, each into its own pocket on panel 2: two locks, two keys.
          declareSnapHalf('tab', 'snap-lock:panel0-panel2:a', pt((t1L + t1R) / 2, sy((dyHalf + dyBot) / 2)), t1R - t1L, Math.max(0, dyBot - dyHalf));
          declareSnapHalf('tab', 'snap-lock:panel0-panel2:b', pt((t2L + t2R) / 2, sy((dyHalf + dyBot) / 2)), t2R - t2L, Math.max(0, dyBot - dyHalf));
          paths.push({
            type: 'cut',
            segments: buildFilletedMixedSegments(
              [
                pt(x0, anchorY),
                pt(t1L, sy(dyHalf)),
                pt(t1L, sy(dyBot)),
                pt(t1R, sy(dyBot)),
                pt(t1R, sy(dyHalf)),
                pt(t2L, sy(dyHalf)),
                pt(t2L, sy(dyBot)),
                pt(t2R, sy(dyBot)),
                pt(t2R, sy(dyHalf)),
                pt(x1, anchorY),
              ],
              [0, 0, rT, rT, 0, 0, rT, rT, 0, 0]
            ),
          });
        } else if (idx === 1) {
          const xApex = Math.max(x0 + c45 + w * 0.34, x1 - Math.min(dyHalf, w * 0.55));
          const hookFlare = Math.min(jawFlare, Math.max(2.0, (x1 - xApex) * 0.42));
          const pts2: Point[] =
            c45 > 0
              ? [pt(x0, anchorY), pt(x0 + c45, sy(c45)), pt(x0 + c45, sy(dyBot))]
              : [pt(x0, anchorY), pt(x0, sy(dyBot))];
          pts2.push(pt(xApex + hookFlare, sy(dyBot)), pt(xApex, sy(twinApexDepth)), pt(x1, anchorY));
          paths.push({ type: 'cut', segments: polylineToSegments('cut', pts2) });
        } else if (idx === 2) {
          const tol = 0.5;
          const p1OutTop = x0 + shX - tol;
          const p1InTop = cx - centerGap * 0.5 + tol;
          const p2InTop = cx + centerGap * 0.5 - tol;
          const p2OutTop = x1 - shX + tol;

          const p1OutBot = Math.max(x0 + c45 + 3, p1OutTop + jawFlare);
          const p1InBot = Math.min(p1InTop - jawFlare, cx - centerGap * 0.5 - jawFlare);
          const p2InBot = Math.max(p2InTop + jawFlare, cx + centerGap * 0.5 + jawFlare);
          const p2OutBot = Math.min(x1 - c45 - 3, p2OutTop - jawFlare);
          // The two pockets, under the same keys as the two tongues on panel 0.
          declareSnapHalf('slot', 'snap-lock:panel0-panel2:a', pt((p1OutTop + p1InTop) / 2, sy(dyHalf * 0.5)), p1InTop - p1OutTop, Math.max(0, dyBot - dyHalf));
          declareSnapHalf('slot', 'snap-lock:panel0-panel2:b', pt((p2InTop + p2OutTop) / 2, sy(dyHalf * 0.5)), p2OutTop - p2InTop, Math.max(0, dyBot - dyHalf));

          const pts3: Point[] =
            c45 > 0
              ? [pt(x0, anchorY), pt(x0 + c45, sy(c45)), pt(x0 + c45, sy(dyBot))]
              : [pt(x0, anchorY), pt(x0, sy(dyBot))];
          pts3.push(
            pt(p1OutBot, sy(dyBot)),
            pt(p1OutTop, sy(dyHalf)),
            pt(p1InTop, sy(dyHalf)),
            pt(p1InBot, sy(dyBot)),
            pt(p2InBot, sy(dyBot)),
            pt(p2InTop, sy(dyHalf)),
            pt(p2OutTop, sy(dyHalf)),
            pt(p2OutBot, sy(dyBot))
          );
          if (c45 > 0) {
            pts3.push(pt(x1 - c45, sy(dyBot)), pt(x1 - c45, sy(c45)), pt(x1, anchorY));
          } else {
            pts3.push(pt(x1, sy(dyBot)), pt(x1, anchorY));
          }
          paths.push({ type: 'cut', segments: polylineToSegments('cut', pts3) });
        } else {
          const xApex = Math.min(x1 - c45 - w * 0.34, x0 + Math.min(dyHalf, w * 0.55));
          const hookFlare = Math.min(jawFlare, Math.max(2.0, (xApex - x0) * 0.42));
          const pts4: Point[] = [pt(x0, anchorY), pt(xApex, sy(twinApexDepth)), pt(xApex - hookFlare, sy(dyBot))];
          if (c45 > 0) {
            pts4.push(pt(x1 - c45, sy(dyBot)), pt(x1 - c45, sy(c45)), pt(x1, anchorY));
          } else {
            pts4.push(pt(x1, sy(dyBot)), pt(x1, anchorY));
          }
          paths.push({ type: 'cut', segments: polylineToSegments('cut', pts4) });
        }
      } else if (snapLockStyle === 'angular') {
        const shX = p1ShX;
        if (idx === 0) {
          declareSnapHalf('tab', 'snap-lock:panel0-panel2', pt(cx, sy(dyBot * 0.6)), w - 2 * shX, Math.max(0, dyBot - dyHalf));
          paths.push({
            type: 'cut',
            segments: polylineToSegments('cut', [
              pt(x0, anchorY),
              pt(x0 + shX, sy(dyBot - TH)),
              pt(x0 + shX, sy(dyBot)),
              pt(x1 - shX, sy(dyBot)),
              pt(x1 - shX, sy(dyBot - TH)),
              pt(x1, anchorY),
            ]),
          });
        } else if (idx === 1) {
          const xApex = Math.max(x0 + c45 + 4, Math.min(x1 - 4, x1 - sideHookReach));
          const pts2: Point[] =
            c45 > 0
              ? [pt(x0, anchorY), pt(x0 + c45, sy(c45)), pt(x0 + c45, sy(dyBot))]
              : [pt(x0, anchorY), pt(x0, sy(dyBot))];
          pts2.push(pt(xApex, sy(dyBot)), pt(xApex, sy(dyApex)), pt(x1, anchorY));
          paths.push({ type: 'cut', segments: polylineToSegments('cut', pts2) });
        } else if (idx === 2) {
          const shoulderW = (w - snapTongueW) * 0.5;
          const slotL = x0 + shoulderW;
          const slotR = x1 - shoulderW;
          declareSnapHalf('slot', 'snap-lock:panel0-panel2', pt(cx, sy(dyHalf * 0.5)), slotR - slotL, Math.max(0, dyBot - dyHalf));
          const pts3: Point[] =
            c45 > 0
              ? [pt(x0, anchorY), pt(x0 + c45, sy(c45)), pt(x0 + c45, sy(dyBot))]
              : [pt(x0, anchorY), pt(x0, sy(dyBot))];
          pts3.push(pt(slotL, sy(dyBot)), pt(slotL, sy(dyHalf)), pt(slotR, sy(dyHalf)), pt(slotR, sy(dyBot)));
          if (c45 > 0) {
            pts3.push(pt(x1 - c45, sy(dyBot)), pt(x1 - c45, sy(c45)), pt(x1, anchorY));
          } else {
            pts3.push(pt(x1, sy(dyBot)), pt(x1, anchorY));
          }
          paths.push({ type: 'cut', segments: polylineToSegments('cut', pts3) });
        } else {
          const xApex = Math.min(x1 - c45 - 4, Math.max(x0 + 4, x0 + Math.min(sideHookReach, w * 0.62)));
          const pts4: Point[] = [pt(x0, anchorY), pt(xApex, sy(dyApex)), pt(xApex, sy(dyBot))];
          if (c45 > 0) {
            pts4.push(pt(x1 - c45, sy(dyBot)), pt(x1 - c45, sy(c45)), pt(x1, anchorY));
          } else {
            pts4.push(pt(x1, sy(dyBot)), pt(x1, anchorY));
          }
          paths.push({ type: 'cut', segments: polylineToSegments('cut', pts4) });
        }
      } else if (snapLockStyle === 'rounded') {
        const shX = p1ShX;
        if (idx === 0) {
          declareSnapHalf('tab', 'snap-lock:panel0-panel2', pt(cx, sy(dyBot * 0.6)), w - 2 * shX, Math.max(0, dyBot - dyHalf));
          const rTip = Math.max(1, Math.min(snapCornerRadius, TH * 0.85, snapTongueW * 0.35));
          paths.push({
            type: 'cut',
            segments: buildFilletedMixedSegments(
              [
                pt(x0, anchorY),
                pt(x0 + shX, sy(dyBot - TH)),
                pt(x0 + shX, sy(dyBot)),
                pt(x1 - shX, sy(dyBot)),
                pt(x1 - shX, sy(dyBot - TH)),
                pt(x1, anchorY),
              ],
              [0, 0, rTip, rTip, 0, 0]
            ),
          });
        } else if (idx === 1) {
          const rHook = Math.max(3, Math.min((dyBot - dyApex) * 0.5, w * 0.24));
          const dyHookTop = dyBot - 2 * rHook;
          const xArcBot = Math.max(x0 + c45 + 4, Math.min(x1 - rHook - 2, x1 - sideHookReach));
          const segsR2: GeometrySegment[] = [];
          if (c45 > 0) {
            segsR2.push(line('cut', pt(x0, anchorY), pt(x0 + c45, sy(c45))));
            segsR2.push(line('cut', pt(x0 + c45, sy(c45)), pt(x0 + c45, sy(dyBot))));
            segsR2.push(line('cut', pt(x0 + c45, sy(dyBot)), pt(xArcBot, sy(dyBot))));
          } else {
            segsR2.push(line('cut', pt(x0, anchorY), pt(x0, sy(dyBot))));
            segsR2.push(line('cut', pt(x0, sy(dyBot)), pt(xArcBot, sy(dyBot))));
          }
          segsR2.push(
            {
              kind: 'arc',
              type: 'cut',
              cx: xArcBot,
              cy: sy(dyBot - rHook),
              r: rHook,
              startAngleDeg: arcMap(270),
              endAngleDeg: arcMap(90),
              ccw: arcCcw,
              p1: pt(xArcBot, sy(dyBot)),
              p2: pt(xArcBot, sy(dyHookTop)),
            },
            line('cut', pt(xArcBot, sy(dyHookTop)), pt(x1, anchorY))
          );
          paths.push({ type: 'cut', segments: segsR2 });
        } else if (idx === 2) {
          const shoulderW = (w - snapTongueW) * 0.5;
          const slotL = x0 + shoulderW;
          const slotR = x1 - shoulderW;
          declareSnapHalf('slot', 'snap-lock:panel0-panel2', pt(cx, sy(dyHalf * 0.5)), slotR - slotL, Math.max(0, dyBot - dyHalf));
          const pts3: Point[] =
            c45 > 0
              ? [pt(x0, anchorY), pt(x0 + c45, sy(c45)), pt(x0 + c45, sy(dyBot))]
              : [pt(x0, anchorY), pt(x0, sy(dyBot))];
          pts3.push(pt(slotL, sy(dyBot)), pt(slotL, sy(dyHalf)), pt(slotR, sy(dyHalf)), pt(slotR, sy(dyBot)));
          if (c45 > 0) {
            pts3.push(pt(x1 - c45, sy(dyBot)), pt(x1 - c45, sy(c45)), pt(x1, anchorY));
          } else {
            pts3.push(pt(x1, sy(dyBot)), pt(x1, anchorY));
          }
          paths.push({ type: 'cut', segments: polylineToSegments('cut', pts3) });
        } else {
          const rHook = Math.max(3, Math.min((dyBot - dyApex) * 0.5, w * 0.24));
          const dyHookTop = dyBot - 2 * rHook;
          const xArcBot = Math.min(x1 - c45 - 4, Math.max(x0 + rHook + 2, x0 + Math.min(sideHookReach, w * 0.62)));
          const segsR4: GeometrySegment[] = [
            line('cut', pt(x0, anchorY), pt(xArcBot, sy(dyHookTop))),
            {
              kind: 'arc',
              type: 'cut',
              cx: xArcBot,
              cy: sy(dyBot - rHook),
              r: rHook,
              startAngleDeg: arcMap(90),
              endAngleDeg: arcMap(270),
              ccw: arcCcw,
              p1: pt(xArcBot, sy(dyHookTop)),
              p2: pt(xArcBot, sy(dyBot)),
            },
          ];
          if (c45 > 0) {
            segsR4.push(line('cut', pt(xArcBot, sy(dyBot)), pt(x1 - c45, sy(dyBot))));
            segsR4.push(line('cut', pt(x1 - c45, sy(dyBot)), pt(x1 - c45, sy(c45))));
            segsR4.push(line('cut', pt(x1 - c45, sy(c45)), pt(x1, anchorY)));
          } else {
            segsR4.push(line('cut', pt(xArcBot, sy(dyBot)), pt(x1, sy(dyBot))));
            segsR4.push(line('cut', pt(x1, sy(dyBot)), pt(x1, anchorY)));
          }
          paths.push({ type: 'cut', segments: segsR4 });
        }
      } else {
        const shX = p1ShX;
        if (idx === 0) {
          declareSnapHalf('tab', 'snap-lock:panel0-panel2', pt(cx, sy(dyBot * 0.6)), w - 2 * shX, Math.max(0, dyBot - dyHalf));
          paths.push({
            type: 'cut',
            segments: polylineToSegments('cut', [
              pt(x0, anchorY),
              pt(x0 + shX, sy(dyBot - TH)),
              pt(x0 + shX, sy(dyBot)),
              pt(x1 - shX, sy(dyBot)),
              pt(x1 - shX, sy(dyBot - TH)),
              pt(x1, anchorY),
            ]),
          });
        } else if (idx === 1) {
          const xApex = Math.max(x0 + c45 + 4, Math.min(x1 - 4, x1 - sideHookReach));
          const undercut = Math.min(6, TH * 0.65, w * 0.12);
          const outerTaper = Math.min(3, w * 0.06);
          const pts2: Point[] =
            c45 > 0
              ? [pt(x0, anchorY), pt(x0 + c45, sy(c45)), pt(x0 + c45, sy(dyBot))]
              : [pt(x0, anchorY), pt(x0 + outerTaper, sy(dyBot))];
          pts2.push(pt(xApex + undercut, sy(dyBot)), pt(xApex, sy(dyApex)), pt(x1, anchorY));
          paths.push({ type: 'cut', segments: polylineToSegments('cut', pts2) });
        } else if (idx === 2) {
          const shoulderW = (w - snapTongueW) * 0.5;
          const slotL = x0 + shoulderW;
          const slotR = x1 - shoulderW;
          declareSnapHalf('slot', 'snap-lock:panel0-panel2', pt(cx, sy(dyHalf * 0.5)), slotR - slotL, Math.max(0, dyBot - dyHalf));
          const doveIn = Math.min(6, TH * 0.6, snapTongueW * 0.16);
          const pts3: Point[] =
            c45 > 0
              ? [pt(x0, anchorY), pt(x0 + c45, sy(c45)), pt(x0 + c45, sy(dyBot))]
              : [pt(x0, anchorY), pt(x0, sy(dyBot))];
          pts3.push(
            pt(slotL + doveIn, sy(dyBot)),
            pt(slotL, sy(dyHalf)),
            pt(slotR, sy(dyHalf)),
            pt(slotR - doveIn, sy(dyBot))
          );
          if (c45 > 0) {
            pts3.push(pt(x1 - c45, sy(dyBot)), pt(x1 - c45, sy(c45)), pt(x1, anchorY));
          } else {
            pts3.push(pt(x1, sy(dyBot)), pt(x1, anchorY));
          }
          paths.push({ type: 'cut', segments: polylineToSegments('cut', pts3) });
        } else {
          const xApex = Math.min(x1 - c45 - 4, Math.max(x0 + 4, x0 + Math.min(sideHookReach, w * 0.62)));
          const undercut = Math.min(6, TH * 0.65, w * 0.12);
          const outerTaper = Math.min(3, w * 0.06);
          const pts4: Point[] = [pt(x0, anchorY), pt(xApex, sy(dyApex)), pt(xApex - undercut, sy(dyBot))];
          if (c45 > 0) {
            pts4.push(pt(x1 - c45, sy(dyBot)), pt(x1 - c45, sy(c45)), pt(x1, anchorY));
          } else {
            pts4.push(pt(x1 - outerTaper, sy(dyBot)), pt(x1, anchorY));
          }
          paths.push({ type: 'cut', segments: polylineToSegments('cut', pts4) });
        }
      }
    }
  };

  // The fixed vertical leg of the crash-lock interlock, in mm. Measured from his own 3C blank (A.01.75.00.03):
// the vertical cut at x 90.30 runs y 27.63 -> 23.63 = 4.000, with the 45 degree leg above it rising 6.000 at
// SNT 10. Mido, 2026-12-17: the vertical part does not change, the 45 degree leg is what grows when SNT grows.
const CRASH_VERTICAL_LEG_MM = 4.0;

// THE STEPPED SHELF (STEPs), from his own file 3C-Reflected Step Crashlock-f105348a.evd, bottom band, panel one
// (wall at x = 33.76, shelf at y = 27.26, bottom edge at y = 17.26):
//   L39  cut  (-59.25, 17.28) -> (-59.24, 21.28)   vertical 4.00, 89.90 deg   - the step up off the bottom edge
//   L40  cut  (-59.24, 21.28) -> (-49.24, 23.26)   10.20 at 11.21 deg, rise 1.98, run 10.00
//   L40  cut  (-49.24, 27.26) -> (-49.24, 23.26)   vertical 4.00, 90.00 deg   - up to the shelf
// The step sits 83.00 mm left of the wall (33.76 - (-49.24)), and the shelf then runs 42.50 to where the diagonal
// starts. Both panels carry it (the second panel is the same geometry shifted +255.00 in x).
// WHICH OF THESE IS A CONSTANT AND WHICH IS NOT, measured rather than assumed. Across every crash-lock of his:
// 11 designs measured (A 65..300, B 49..155) all carry the 4.00 vertical, all carry the family's 10.35 mm / 15 degree
// notch chamfer, and all sit at a shelf-to-bottom-edge drop of exactly 10.00. The step's own 10.20 at 11.21 degrees,
// its 4.00 lower vertical and its 83.00 offset appear in ONE design at ONE drop (A 170, B 85, H 110; his file and its
// duplicate), and no second design carries a step at all - so there is no second data point to separate the lower
// vertical's growth from the angle's. THIS EQUATION IS THEREFORE TEMPORARY: drawn as measured, closing on the shelf
// at any SNT, and not claimed to hold at any other size until a file with a step at a different SNT shows it.
const STEP_VERT_MM = 4.0;          // the upper vertical, fixed: his words, 2026-12-20 09:23
const STEP_SLANT_RUN_MM = 10.0;    // L40 run
const STEP_SLANT_RISE_MM = 1.98;   // L40 rise
// The step is CENTRED ON THE PANEL, not placed at a fixed offset from the wall: in his file the step's upper vertical
// sits at x = -49.24 and the panel spans -134.24 .. 35.76, whose centre is exactly -49.24 (0.00 mm off); the second
// panel's step sits at 205.76 against a centre of 205.76 on a 120.76 .. 290.76 panel, again 0.00 mm off. Mido,
// 2026-12-20 09:26 (voice 191230358): "المفروض دي تبقى متسنترة زيها". So it is drawn at the panel centre, and it
// follows a different panel width by construction.
// The diagonal, also his file's: L20 runs (248.26, 27.26) -> (286.52, 65.52), so it starts 40.500 mm left of the
// wall on the crease line and ends 2.240 mm left of the wall and 4.240 mm above the shelf.
const STEP_DIAG_SPAN_MM = 40.5;
const STEP_DIAG_END_FROM_WALL_MM = 2.24;   // 33.76 - 31.52
const STEP_DIAG_RISE_MM = 38.26;           // 65.52 - 27.26, and 31.52 - (-6.74): 45 degrees, 54.10 long

const emitCrashLockBottom = () => {
    // C-147 REVERTED (C-163, 2026-12-17). Mido's own words, unprompted, are the spec: the wide part under the
    // crash-lock bottom has a tongue on each side, the left one is SNT and the right one is EXT, and he needs to
    // control both - SNT 1 cm and EXT 1 cm, or zero - because it saves him in imposition. Collapsing the two
    // removed a control he uses. So SNT drives the left side, its notch rise and its chamfer again, and EXT
    // drives the right side only. The 3.00 mm it had "fixed" at A90/B60/H150 is a default disagreement, not a
    // geometry defect: our SNT default is 10 and his file carries no SNT at all (its extension is EXT =
    // 0.1*B+1 = 7.0). Diagnosed in C-163, not removed by taking a parameter away.
    const sntEff = SNT;
    // The bonded corner of the receiving flap, taken from the points the main-flap branch below
    // actually draws (the part of that flap beyond the perforated diagonal). It is handed to the
    // heel emitter on the following panel, so the marks sit inside the overlap the drawing makes
    // instead of inside a modelled shape.
    let receivingBondPoly: Array<[number, number]> | null = null;
    for (let idx = 0; idx < 4; idx++) {
      const x0 = xEdges[idx];
      const x1 = xEdges[idx + 1];
      const w = widths[idx];
      const isMainA = idx === 0 || idx === 2;

      if (isMainA) {
        const yCrease = 0;
        const yShelf = -(sideB / 2);
        const yBotLeft = -(sideB / 2 + sntEff);
        const yBotRight = -(sideB / 2 + Ext);

        paths.push({
          type: 'crease',
          segments: [line('crease', pt(x0, yCrease), pt(x1, yCrease))],
        });

        // THE OPTION BELONGS TO CRASH-LOCK BOXES ONLY. Mido, 2026-12-20 09:51: "هنضيف الأوبشن ده مع علب الكراش لوك
        // فقط". This emitter is only reached by a crash-lock bottom, and the box is named here as well so a future
        // caller cannot switch the step on for a family that has no crash-lock: both the type and the closure say it.
        const isCrashLockBox =
          raw.boxType === 'crash-lock' ||
          (raw.boxType === 'basic' && raw.basicBottomClosure === 'crash-lock');
        // THE LID GATE IS ONE PREDICATE (Mido, 2026-12-21, through main): the lid being on the B side, read from the
        // resolved position - 'right' (Lid on B) or 'center-left' (Centered with Lid on B). It used to accept
        // 'center-right', which is the lid on A, and refused 'center-left', which is the lid on B.
        const stepOn =
          isCrashLockBox &&
          Math.round(Number((raw as unknown as Record<string, unknown>).STEPs ?? 0)) === 1 &&
          lidIsOnBSide(raw.lidPosition);
        const diagLen = Math.max(4, Math.min(sideB / 2, w - 8));
        // His shelf ends 40.500 mm left of the wall (33.76 - (-6.74)) where his diagonal starts, so the stepped
        // branch puts the shelf corner there and the 45 degree chamfer follows from it.
        const xDiagShelf = stepOn ? x1 - STEP_DIAG_SPAN_MM : x1 - diagLen;
        const notchTargetX = Math.max(x0 + 3.5, Math.min(x0 + w / 2, xDiagShelf - 1.5));
        // C-169 (2026-12-17): THE VERTICAL LEG IS FIXED, THE CHAMFER IS WHAT GROWS. Mido's answer to the one
        // question his file could not settle: at SNT 12 the vertical stays 4.000 and the 45 degree rise goes to
        // 8.000. So SNT = vertical leg + chamfer height, the vertical is a constant of the lock, and the chamfer
        // is the remainder. Measured on his 3C (A 120, B 60): vertical x 90.30, y 27.63 -> 23.63 = 4.000; its
        // 45 degree leg (90.30, 23.63) -> (84.30, 17.63) rise 6.000, slant 8.485, at SNT 10. The slant is never
        // computed - the leg is drawn from this height.
        // C-170: the vertical leg is the file's own when the build came from a file, else the 3C default.
        // CB IS THE VERTICAL LEG'S OWN FIELD (main, 2026-12-22). Until today the leg came from the file's
        // crashVerticalLegMM or the constant 4.00, and CB - the panel's "Cut back length", stored at 4.00 - was read
        // nowhere in this path: typing 3 in CB drew the same 6.00 chamfer, a field that says a number and draws
        // another. The order is the file's own value first (C-170), then CB, then the 3C default.
        const cbRaw = Number((raw as unknown as Record<string, unknown>).CB);
        const verticalLegMM =
          typeof (raw as unknown as Record<string, unknown>).crashVerticalLegMM === 'number'
            ? Number((raw as unknown as Record<string, unknown>).crashVerticalLegMM)
            : Number.isFinite(cbRaw) && cbRaw > 0
              ? cbRaw
              : CRASH_VERTICAL_LEG_MM;
        const verticalHook = verticalLegMM;
        const chamferH = Math.max(0.5, sntEff - verticalLegMM);
        // REFUSED, NOT WARNED. Below the fixed vertical leg the 45 degree chamfer would be zero or negative and the
        // hook degenerates into a square step, so the build stops and says why rather than drawing something plausible.
        if (sntEff - verticalLegMM < 0.5) {
          throw new Error(
            `SNT ${sntEff} mm leaves no 45 degree chamfer above this lock's ${verticalLegMM.toFixed(3)} mm vertical leg; the smallest SNT it can draw is ${(verticalLegMM + 0.5).toFixed(1)} mm`
          );
        }

        const pTopL = pt(x0, yCrease);
        const leftDrop = Math.abs(yBotLeft - yCrease);
        const rawDxLeft = leftDrop / Math.tan(CLPA * DEG2RAD);
        const availNotchSpan = Math.max(1.2, notchTargetX - x0);
        const effChamfer = Math.max(0.4, Math.min(chamferH, availNotchSpan * 0.48));
        const dxLeft = Math.max(0, Math.min(rawDxLeft, availNotchSpan - effChamfer - 0.5));
        const pBotL = pt(x0 + dxLeft, yBotLeft);

        const pNotchStart = pt(Math.max(pBotL.x + 0.4, notchTargetX - effChamfer), yBotLeft);
        const pNotchCorner = pt(notchTargetX, yBotLeft + effChamfer);
        const pShelfL = pt(notchTargetX, yShelf);
        const pShelfR = pt(xDiagShelf, yShelf);
        // THE CRASH-LOCK'S SLOT HALF (2026-12-15). The notch cut into this main flap is what the neighbouring side
        // flap's tongue enters. Declared here, on the panel that draws it, so the pair is named by construction rather
        // than inferred from proximity; the tab half is declared in the side-flap branch below with the same key.
        ctx.lockPairs.push({
          pairKey: `crash-lock:panel${idx}-panel${idx + 1}`,
          kind: 'crash-lock',
          style: 'crash-lock bottom',
          side: 'slot',
          probe: pt(
            (pNotchStart.x + pNotchCorner.x + pShelfL.x) / 3,
            (pNotchStart.y + pNotchCorner.y + pShelfL.y) / 3
          ),
          width: Math.hypot(pShelfL.x - pNotchStart.x, pShelfL.y - pNotchStart.y),
          height: Math.abs(yShelf - yBotLeft),
          params: { SNT, Ext, sideB, notchSpan: notchTargetX - x0 },
        });

        const pExtBot = pt(Math.min(x1 - crashRightGap, Math.max(pShelfR.x, xDiagShelf + Ext)), yBotRight);
        const pBotR = pt(x1 - crashRightGap, yBotRight);

        const pCreaseTop = pt(x1 - crashRightZAP, -crashRightZAP);
        const reliefTopY = -(crashRightZAP + crashRightVAP);
        // The diagonal fold runs from the shelf corner to the crease end. Widen the relief gap far enough
        // and the vertical cut at x = x1 - gap passes through it, which is a knife through a fold: the die
        // scores a line it should cut, or cuts one it should score. Above a gap of 6 mm that is exactly what
        // happens on a display box. So the cut stops where the fold meets it, and the leg that used to sit
        // at the top of the cut moves down with it, out to the panel edge. Below the crossing the shape is
        // unchanged to the last decimal.
        // Stop on the fold, then keep the leg clear of the fold's END by the knife clearance rather than
        // running along it, and take the leg out to the panel edge. A knife touching a fold is what that
        // clearance exists to prevent; a generator must not produce a cut-crease by accident.
        // The decision itself lives in one place now (crashReliefAtFold): this copy and the shared emitter
        // had drifted, and the field note existed in only one of them.
        const relief = crashReliefAtFold({
          xCut: x1 - crashRightGap,
          foldA: { x: pShelfR.x, y: pShelfR.y },
          foldB: { x: pCreaseTop.x, y: pCreaseTop.y },
          reliefTopY,
          foldEndY: pCreaseTop.y,
        });
        const cutStopsOnFold = relief.cutStopsOnFold;
        const reliefTop = relief.reliefTop;
        if (relief.note) {
          // The fold ends short of the relief, so it dangles over the notch. Say it where he meets the field.
          ctx.runtimeMeta.fieldNotes = { ...(ctx.runtimeMeta.fieldNotes ?? {}), crashRightGap: relief.note };
        }
        const pReliefJog = pt(x1 - crashRightGap, reliefTop);
        const pLegEnd = cutStopsOnFold ? pt(x1, reliefTop) : pCreaseTop;
        const pCornerTopR = pt(x1, yCrease);

        // THE STEPPED SHELF (STEPs). His words are the spec for the switch itself: ممكن نعمله كأوبشن بس مش هيبقى
        // أساسي - so it is off by default and the default path below is untouched to the last decimal. When it is
        // on, the shelf runs 1.500 mm past the side wall and the two 45 degree legs are what joins it to the wall,
        // whose base stands 6.980 mm above the shelf. That replaces the corner his file has; the wall then carries
        // on up from the end of leg 2 at its own x, with no horizontal leg and no closing vertical in between.
        // Drawn only with the lid on the right, because that is the flap his file draws it on.
        // The step replaces the notch on the shelf's bottom-edge end: out along the bottom edge, up 4.00, the
        // 10.20 slant at 11.21 degrees, then up to the shelf. Nothing else about the bottom changes.
        // WHERE THE STEP STARTS: at the MIDDLE OF THE EDGE, which is where the shelf's bottom-edge end already sits in
        // both drawings. Mido, 2026-12-20 09:26 (voice 191234883): "النقطة اللي أنا واقف عندها هي دي اللي في السنتر،
        // وبنبتدي من عندها ننزل تحت" - one starting point for both shapes. In his file the shelf's left end is at
        // x = -49.24 on a panel spanning -134.24 .. 35.76, whose centre is -49.24: 0.00 mm off. In our 110 mm panel
        // that same point is 55.00, and our own default's 45 degree chamfer already starts there. So the step's first
        // vertical stands on the panel centre and the shape descends from it, exactly like the default's does.
        const xStep = x0 + w / 2;
        const stepGap = yShelf - yBotLeft;
        // Mido, 2026-12-20 09:23 (voice 191212033): "الحتة الصغيرة اللي تحت دي بس هي اللي بتطول وبتقصر مع الـ SNT" -
        // the lower vertical is the piece that changes with SNT, and the 4.00 upper one is fixed. So the lower one
        // absorbs the gap: lower = SNT - 4.00 - 1.98, and the shape closes on the shelf at every SNT. At his own
        // SNT of 10.00 that gives 4.02 against his 4.00, which is his file's own 0.02 rounding (17.28 vs 17.26).
        // HIS SECOND CLAUSE IS NOT IMPLEMENTED: he also said the slanted leg's angle goes up and down with SNT.
        // With one file at one SNT there is no way to separate the lower vertical's change from the angle's, and a
        // ratio between them would be invented. The slant is left exactly as measured (10.00 run, 1.98 rise,
        // 11.21 degrees) until a second file at a different SNT says how the two share the change.
        const stepLowerVert = stepGap - STEP_VERT_MM - STEP_SLANT_RISE_MM;
        if (stepOn && stepLowerVert < 0.5) {
          throw new Error(
            `The stepped shelf needs ${(STEP_VERT_MM + STEP_SLANT_RISE_MM + 0.5).toFixed(2)} mm between the shelf and the bottom edge to draw its 4.00 mm upper step and the 1.98 mm slant and still leave a lower step; this box has ${stepGap.toFixed(2)} mm.`
          );
        }
        const pStepBot = stepOn ? pt(xStep - STEP_SLANT_RUN_MM, yBotLeft) : pShelfR;
        const pStepV1 = stepOn ? pt(pStepBot.x, yBotLeft + stepLowerVert) : pShelfR;
        const pStepV2 = stepOn ? pt(xStep, pStepV1.y + STEP_SLANT_RISE_MM) : pShelfR;
        const pStepTop = stepOn ? pt(xStep, yShelf) : pShelfR;
        // His diagonal ends 2.240 mm left of the wall and 38.260 mm above the shelf, and in HIS drawing it ends on
        // the wall step (L32) that we do not draw in this branch. Our wall ends in the relief chamfer from the relief
        // jog up to the crease, so the diagonal is taken down to where it meets that chamfer: the 45 degree line
        // through the shelf corner crosses it at (x1 - 5.000, -7.000) for this geometry. Stated as a difference, not
        // smoothed over: the diagonal's far end lands on our wall because his wall step is not in this branch.
        const pDiagEnd = stepOn
          ? pt(x1 - STEP_DIAG_END_FROM_WALL_MM, yShelf + STEP_DIAG_RISE_MM)
          : pShelfR;
        // where the 45 degree diagonal meets the relief chamfer (relief jog -> crease corner)
        const pDiagStop = (() => {
          if (!stepOn) return pDiagEnd;
          const ax = x1 - STEP_DIAG_SPAN_MM, ay = yShelf;
          const bx = pDiagEnd.x, by = pDiagEnd.y;
          const cx = pReliefJog.x, cy = pReliefJog.y;
          const dx = pCreaseTop.x, dy = pCreaseTop.y;
          const d1x = bx - ax, d1y = by - ay, d2x = dx - cx, d2y = dy - cy;
          const den = d1x * d2y - d1y * d2x;
          if (Math.abs(den) < 1e-9) return pDiagEnd;
          const t = ((cx - ax) * d2y - (cy - ay) * d2x) / den;
          if (t <= 0 || t >= 1) return pDiagEnd;
          return pt(ax + t * d1x, ay + t * d1y);
        })();

        receivingBondPoly = [
          [pShelfR.x, pShelfR.y],
          [pCreaseTop.x, pCreaseTop.y],
          [pReliefJog.x, pReliefJog.y],
          [pBotR.x, pBotR.y],
          [pExtBot.x, pExtBot.y],
        ];

        paths.push({
          type: 'cut',
          segments: polylineToSegments(
            'cut',
            stepOn
              ? [
                  pTopL,
                  pBotL,
                  pStepBot,
                  pStepV1,
                  pStepV2,
                  pStepTop,
                  pShelfR,
                  pExtBot,
                  pBotR,
                  pReliefJog,
                  pLegEnd,
                  pCornerTopR,
                ]
              : [
                  pTopL,
                  pBotL,
                  pNotchStart,
                  pNotchCorner,
                  pShelfL,
                  pShelfR,
                  pExtBot,
                  pBotR,
                  pReliefJog,
                  pLegEnd,
                  pCornerTopR,
                ]
          ),
        });

        // THE FOLD GOES BACK WHERE IT WAS (Mido, 2026-12-21 10:18, second voice note, through main): "do not touch the
        // green crease at all" - today's 09:09 change (which moved the line to start at the apex of the relief cut) is
        // reverted, and the line is the one that was drawn before it: buildPerforatedLinePaths(pShelfR, pCreaseTop, ...),
        // in every crash-lock box. The STEPs family no longer gets a line of its own; the only thing STEPs changes is the
        // interlock in the middle of the base - vertical, slant, vertical, against vertical, slant for the others. The
        // perforation option (raw.diagCutCrease / raw.diagPerfLength) stays available exactly as it was.
        // THE 45 DEGREE DIAGONAL IS DERIVED, NOT ASSUMED (Mido, 2026-12-21, through main: "الخط المائل ده لازم يفضل
        // 45 درجة مش يتغير مع تغيير القفلة من تحت"). It used to start at pShelfR, the shelf's own corner, and its head
        // pCreaseTop is fixed by the relief - so the angle was whatever the difference between those two x's and y's
        // happened to be. In the default branch they happened to differ by the same amount on both axes (both were
        // sideB/2 - ZAP) and the line measured 45.00; in the stepped branch his measured 40.500 mm shelf span replaced
        // sideB/2 as the run while the rise stayed sideB/2 - ZAP, and the same line measured 40.31 at B 70. A 45 degree
        // line through the head is one rise to the left of it and one rise below it, so the foot IS the rise: run and
        // rise are the same number by construction, and no lock value and no panel height can bend it. Measured after
        // the change: 45.00 in both branches, at SNT 10 and 20, B 70/100/120, STEPs on and off.
        const diagRise = pCreaseTop.y - yShelf;
        const pDiagFoot = pt(pCreaseTop.x - diagRise, yShelf);
        paths.push(
          ...buildPerforatedLinePaths(
            pDiagFoot,
            pCreaseTop,
            raw.diagCutCrease,
            raw.diagPerfLength
          )
        );

        if (idx === 2) {
          angles.push({
            vertex: pTopL,
            startDeg: measureVectorAngleDeg(pTopL, pBotL),
            endDeg: 360,
            radius: 18,
            label: `${CLPA.toFixed(2)}°`,
            targetDeg: CLPA,
            measuredDeg: angleBetweenRaysDeg(pTopL, pt(x0 + 20, yCrease), pBotL),
          });
          angles.push({
            vertex: pCornerTopR,
            startDeg: 180,
            endDeg: measureVectorAngleDeg(pCornerTopR, pShelfR),
            radius: 16,
            label: `45.00°`,
            targetDeg: 45,
            measuredDeg: angleBetweenRaysDeg(pCornerTopR, pt(x1 - 20, yCrease), pShelfR),
          });
          angles.push({
            vertex: pNotchStart,
            startDeg: 0,
            endDeg: measureVectorAngleDeg(pNotchStart, pNotchCorner),
            radius: 10,
            label: `45.00°`,
            targetDeg: 45,
            measuredDeg: angleBetweenRaysDeg(
              pNotchStart,
              pt(pNotchStart.x + 10, pNotchStart.y),
              pNotchCorner
            ),
          });
        }
      } else {
        const tanL = Math.tan(CLFA * DEG2RAD);
        const tanR = Math.tan(crashSideRightAngle * DEG2RAD);
        const maxDropForAngles = Math.max(4, (w - 2) / (1 / tanL + 1 / tanR));
        const effDrop = Math.min(sideB / 2, maxDropForAngles);
        const yBot = -effDrop;

        const dxL = effDrop / tanL;
        const dxR = effDrop / tanR;

        paths.push({
          type: 'crease',
          segments: [line('crease', pt(x0, 0), pt(x1, 0))],
        });

        const pTL = pt(x0, 0);
        const pBL = pt(x0 + dxL, yBot);
        const pBR = pt(x1 - dxR, yBot);
        const pTR = pt(x1, 0);
        // THE CRASH-LOCK'S TAB HALF (2026-12-15): this side flap's lower edge is the tongue that enters the notch on the
        // main flap before it, which declared the slot half under the same key.
        ctx.lockPairs.push({
          pairKey: `crash-lock:panel${idx - 1}-panel${idx}`,
          kind: 'crash-lock',
          style: 'crash-lock bottom',
          side: 'tab',
          probe: pt((pTL.x + pBL.x + pBR.x + pTR.x) / 4, (pTL.y + pBL.y + pBR.y + pTR.y) / 4),
          width: Math.hypot(pBR.x - pBL.x, pBR.y - pBL.y),
          height: Math.abs(yBot),
          params: { sideB, effDrop, Ext },
        });

        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [pTL, pBL, pBR, pTR]),
        });

        emitCrashLockHeelGlueMarks(
          x0,
          x1,
          effDrop,
          CLFA,
          crashSideRightAngle,
          raw.showGlueMarks,
          Ext,
          receivingBondPoly ?? undefined,
          // receivingBondPoly starts at pShelfR and its first edge is pShelfR -> pCreaseTop, the
          // perforated diagonal built by buildPerforatedLinePaths below. The heel emitter needs to
          // know which edge that is so it does not treat it as the edge of the glue joint.
          0,
          // the same relief the receiving flap is drawn with, not a hardcoded 2 mm
          crashRightGap
        );

        if (idx === 1) {
          angles.push({
            vertex: pTL,
            startDeg: measureVectorAngleDeg(pTL, pBL),
            endDeg: 360,
            radius: 18,
            label: `${CLFA.toFixed(2)}°`,
            targetDeg: CLFA,
            measuredDeg: angleBetweenRaysDeg(pTL, pt(x0 + 20, 0), pBL),
          });
          angles.push({
            vertex: pTR,
            startDeg: 180,
            endDeg: measureVectorAngleDeg(pTR, pBR),
            radius: 18,
            label: `${crashSideRightAngle.toFixed(2)}°`,
            targetDeg: crashSideRightAngle,
            measuredDeg: angleBetweenRaysDeg(pTR, pt(x1 - 20, 0), pBR),
          });
        }
      }
    }
  };

  // Exact ECMA A21.20 Seal-End / Machine-Glued Flaps Helper
  const emitSealEndFlaps = (anchorY: number, dir: 1 | -1, emitDim: boolean) => {
    const outerSealH = Math.max(10, roundHalf(sideB - 2 * d));
    const innerSealH = Math.max(8, roundHalf(sideB * 0.65));
    const dustSealH = Math.max(6, roundHalf(sideB * 0.5 - d));
    const stepOut = Math.max(0.5, d);
    const chamf = Math.min(2.5, outerSealH * 0.12);
    const dustTap = Math.min(6.0, sideB * 0.14, dustSealH * 0.28);

    for (let sIdx = 0; sIdx < 4; sIdx++) {
      const sx0 = xEdges[sIdx];
      const sx1 = xEdges[sIdx + 1];
      const sw = widths[sIdx];
      if (sIdx === 0) {
        // Outer Overlapping Glue Flap (P1). THE STEP-OUT BELONGS TO THE FLAP, NOT TO THE WALL (main, 2026-12-24).
        // P1 is the first A wall (100 mm wide in a 100 x 70 box), and the crease here is its fold line, so stepping it
        // out by one board made the WALL 150.50 while every other wall was 150.00 - measured on the top-end creases:
        // y = 150.50 over x 0.1..100 and y = 150.00 over the other three panels (tools/_sealP1.ts). The wall's crease
        // now sits at H, and the board the flap needs to wrap the inner flap is added to the FLAP's depth instead, so
        // the flap's outer edge does not move and the overlap between the two seal flaps is unchanged.
        const yCrOut = anchorY;
        const yEndOut = yCrOut + dir * (outerSealH + stepOut);
        paths.push({ type: 'crease', segments: [line('crease', pt(sx0, yCrOut), pt(sx1, yCrOut))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(sx0, anchorY),
            pt(sx0, yEndOut - dir * chamf),
            pt(sx0 + chamf, yEndOut),
            pt(sx1 - chamf, yEndOut),
            pt(sx1, yEndOut - dir * chamf),
            pt(sx1, anchorY),
          ]),
        });
        if (emitDim) {
          dimensions.push({
            p1: pt(sx0 + sw * 0.5, yCrOut),
            p2: pt(sx0 + sw * 0.5, yEndOut),
            offset: 0,
            orientation: 'vertical',
            textOrientation: outerSealH >= 24 ? 'vertical' : 'horizontal',
            label: `(SF) ${outerSealH.toFixed(1)} mm`,
          });
        }
      } else if (sIdx === 2) {
        // Inner Glue-Receiving Flap (P3) with board reliefs & safe yellow-orange glue marks
        const yEndIn = anchorY + dir * innerSealH;
        paths.push({
          type: 'crease',
          segments: [line('crease', pt(sx0 + d, anchorY), pt(sx1 - d, anchorY))],
        });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(sx0, anchorY),
            pt(sx0 + d, anchorY),
            pt(sx0 + d + chamf, yEndIn),
            pt(sx1 - d - chamf, yEndIn),
            pt(sx1 - d, anchorY),
            pt(sx1, anchorY),
          ]),
        });
        // SINGLE-ROW ONLY +45° up-right (/) glue marks (longer & more repetitions, >= 5 mm clearance ONCE, NEVER 2 rows!)
        const yGmA = Math.min(anchorY, yEndIn);
        const yGmB = Math.max(anchorY, yEndIn);
        emitFlapGlueMarks(sx0 + d + chamf, sx1 - d - chamf, yGmA, yGmB, raw.showGlueMarks, 10, 1, 5.0);
      } else {
        // Tapered Side Dust Flaps (P2, P4)
        const yEndD = anchorY + dir * dustSealH;
        paths.push({
          type: 'crease',
          segments: [line('crease', pt(sx0 + d, anchorY), pt(sx1 - d, anchorY))],
        });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(sx0, anchorY),
            pt(sx0 + d, anchorY),
            pt(sx0 + d + dustTap, yEndD),
            pt(sx1 - d - dustTap, yEndD),
            pt(sx1 - d, anchorY),
            pt(sx1, anchorY),
          ]),
        });
      }
    }
  };

  // Top Closure Registry Dispatch
  const basicTopHandlers: Record<string, () => void> = {
    tuck: () => emitTuckAndDustEnd(H, 1, lidPanelIndex, true),
    rsc: () => emitSimpleCartonFlaps(H, 1, true),
    'stepped-flaps': () => emitSteppedSlotFlaps(H, 1, true),
    'tapered-flaps': () => emitTaperedNotchFlaps(H, 1, true),
    'carry-handle': () => emitCarryHandleTop(H, 1, true),
    'snap-lock': () => emitSnapLockClosure(H, 1),
    open: () => {
      paths.push({ type: 'cut', segments: [line('cut', pt(xEdges[0], H), pt(xEdges[2], H))] });
      emitNotchedHorizEdge(xEdges[2], xEdges[3], H, H * 0.42);
      paths.push({ type: 'cut', segments: [line('cut', pt(xEdges[3], H), pt(xEdges[4], H))] });
    },
  };
  const tubeTopHandlers: Record<string, () => void> = {
    basic: () => (basicTopHandlers[basicTopClosure] ?? basicTopHandlers.open)(),
    'simple-carton': () => emitSimpleCartonFlaps(H, 1, true),
    'seal-end': () => emitSealEndFlaps(H, 1, true),
  };
  (tubeTopHandlers[raw.boxType] ?? (() => emitTuckAndDustEnd(H, 1, lidPanelIndex, true)))();

  // =========================================================================
  // 4. BOTTOM STRUCTURE (y <= 0): Registry-Dispatched Tube Closures
  // =========================================================================
  const emitBotDim =
    basicTopClosure !== 'stepped-flaps' &&
    basicTopClosure !== 'tapered-flaps' &&
    basicTopClosure !== 'rsc' &&
    basicTopClosure !== 'tuck';
  const basicBottomHandlers: Record<string, () => void> = {
    tuck: () => emitTuckAndDustEnd(0, -1, botLidPanelIndex, emitBotDim),
    'crash-lock': () => emitCrashLockBottom(),
    'snap-lock': () => emitSnapLockClosure(0, -1),
    rsc: () => emitSimpleCartonFlaps(0, -1, emitBotDim),
    'stepped-flaps': () => emitSteppedSlotFlaps(0, -1, emitBotDim),
    'tapered-flaps': () => emitTaperedNotchFlaps(0, -1, emitBotDim),
    open: () => {
      paths.push({ type: 'cut', segments: [line('cut', pt(xEdges[0], 0), pt(xEdges[4], 0))] });
    },
  };
  const tubeBottomHandlers: Record<string, () => void> = {
    basic: () => (basicBottomHandlers[basicBottomClosure] ?? basicBottomHandlers.open)(),
    'simple-carton': () => emitSimpleCartonFlaps(0, -1, false),
    'seal-end': () => emitSealEndFlaps(0, -1, false),
    'tuck-end': () => emitTuckAndDustEnd(0, -1, botLidPanelIndex, false),
    'snap-lock': () => emitSnapLockClosure(0, -1),
  };
  (tubeBottomHandlers[raw.boxType] ?? (() => emitCrashLockBottom()))();

  // Push body panel dimensions before optional horizontal mirror so labels mirror with panels
  dimensions.push(
    {
      p1: pt(xEdges[0], H * 0.35),
      p2: pt(xEdges[1], H * 0.35),
      offset: 0,
      orientation: 'horizontal',
      textOrientation: P1 < 26 ? 'vertical' : 'horizontal',
      label: `(${mainLbl}) ${Number(P1.toFixed(2))} mm`,
    },
    {
      p1: pt(xEdges[1], H * 0.35),
      p2: pt(xEdges[2], H * 0.35),
      offset: 0,
      orientation: 'horizontal',
      textOrientation: P2 < 26 ? 'vertical' : 'horizontal',
      label: `(${sideLbl}) ${Number(P2.toFixed(2))} mm`,
    },
    {
      p1: pt(xEdges[2], H * 0.35),
      p2: pt(xEdges[3], H * 0.35),
      offset: 0,
      orientation: 'horizontal',
      textOrientation: P3 < 26 ? 'vertical' : 'horizontal',
      label: `(${mainLbl}) ${Number(P3.toFixed(2))} mm`,
    },
    {
      p1: pt(xEdges[3], H * 0.35),
      p2: pt(xEdges[4], H * 0.35),
      offset: 0,
      orientation: 'horizontal',
      textOrientation: P4 < 26 ? 'vertical' : 'horizontal',
      label: `(${sideLbl}-GLC) ${Number(P4.toFixed(2))} mm`,
    },
    {
      p1: pt(xEdges[2] + P3 * 0.78, 0),
      p2: pt(xEdges[2] + P3 * 0.78, H),
      offset: 0,
      orientation: 'vertical',
      textOrientation: 'vertical',
      label: `(H) ${Number(H.toFixed(2))} mm`,
    }
  );

  // =========================================================================
  // 4B. OPTIONAL HORIZONTAL MIRROR (Centered Lid + Reflected only)
  // =========================================================================
  let outPanels = panels;
  let outLidPanelIndex = lidPanelIndex;
  let outBotLidPanelIndex = botLidPanelIndex;
  let outDustPanelIndices: [number, number] = dustPanelIndices;
  let outOpenPanelIndex = openPanelIndex;

  if (effectiveMirror) {
    const mirrorAxisX = xEdges[4] * 0.5;
    const mx = (x: number) => 2 * mirrorAxisX - x;
    const norm360 = (deg: number) => ((deg % 360) + 360) % 360;

    for (const poly of paths) {
      poly.segments = poly.segments.map((seg) => {
        if (seg.kind === 'line') {
          return {
            ...seg,
            p1: pt(mx(seg.p1.x), seg.p1.y),
            p2: pt(mx(seg.p2.x), seg.p2.y),
          };
        }
        let origSpan = seg.ccw
          ? seg.endAngleDeg - seg.startAngleDeg
          : seg.startAngleDeg - seg.endAngleDeg;
        while (origSpan < 0) origSpan += 360;
        while (origSpan > 360) origSpan -= 360;
        const newCcw = !seg.ccw;
        let newStart = norm360(180 - seg.startAngleDeg);
        let newEnd = newCcw ? newStart + origSpan : newStart - origSpan;
        if (!newCcw && newEnd < 0) {
          newStart += 360;
          newEnd += 360;
        }
        return {
          ...seg,
          cx: mx(seg.cx),
          startAngleDeg: newStart,
          endAngleDeg: newEnd,
          ccw: newCcw,
          p1: pt(mx(seg.p1.x), seg.p1.y),
          p2: pt(mx(seg.p2.x), seg.p2.y),
        };
      });
    }

    for (const dim of dimensions) {
      const rx1 = mx(dim.p1.x);
      const rx2 = mx(dim.p2.x);
      if (dim.orientation === 'horizontal') {
        dim.p1 = pt(Math.min(rx1, rx2), dim.p1.y);
        dim.p2 = pt(Math.max(rx1, rx2), dim.p2.y);
      } else {
        dim.p1 = pt(rx1, dim.p1.y);
        dim.p2 = pt(rx2, dim.p2.y);
      }
    }

    for (const ang of angles) {
      ang.vertex = pt(mx(ang.vertex.x), ang.vertex.y);
      const oldS = ang.startDeg;
      const oldE = ang.endDeg;
      ang.startDeg = norm360(180 - oldE);
      ang.endDeg = norm360(180 - oldS);
    }

    outPanels = [...panels].reverse().map((p, newIdx) => ({
      ...p,
      index: newIdx,
      x0: mx(p.x1),
      x1: mx(p.x0),
    }));
    outLidPanelIndex = 3 - lidPanelIndex;
    outBotLidPanelIndex = 3 - botLidPanelIndex;
    outDustPanelIndices = [3 - dustPanelIndices[0], 3 - dustPanelIndices[1]];
    outOpenPanelIndex = 3 - openPanelIndex;
  }

  // =========================================================================
  // 5. BOUNDING BOX & OVERALL DIMENSIONS
  // =========================================================================
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const expand = (p: Point) => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };

  const angleInSweep = (deg: number, seg: ArcSeg): boolean => {
    let span = seg.ccw
      ? seg.endAngleDeg - seg.startAngleDeg
      : seg.startAngleDeg - seg.endAngleDeg;
    while (span < 0) span += 360;
    if (span >= 359.99) return true;
    const rawRel = seg.ccw ? deg - seg.startAngleDeg : seg.startAngleDeg - deg;
    const rel = ((rawRel % 360) + 360) % 360;
    return rel <= span + 1e-6;
  };

  for (const poly of paths) {
    for (const seg of poly.segments) {
      expand(seg.p1);
      expand(seg.p2);
      if (seg.kind === 'arc') {
        if (angleInSweep(0, seg)) expand(pt(seg.cx + seg.r, seg.cy));
        if (angleInSweep(90, seg)) expand(pt(seg.cx, seg.cy + seg.r));
        if (angleInSweep(180, seg)) expand(pt(seg.cx - seg.r, seg.cy));
        if (angleInSweep(270, seg)) expand(pt(seg.cx, seg.cy - seg.r));
      }
    }
  }

  const totalWidth = maxX - minX;
  const totalHeight = maxY - minY;

  dimensions.unshift(
    {
      p1: pt(minX, maxY),
      p2: pt(maxX, maxY),
      offset: 24,
      orientation: 'horizontal',
      textOrientation: 'horizontal',
      label: fmtCm(totalWidth),
      isOverall: true,
    },
    {
      p1: pt(minX, minY),
      p2: pt(minX, maxY),
      offset: -24,
      orientation: 'vertical',
      textOrientation: 'vertical',
      label: fmtCm(totalHeight),
      isOverall: true,
    }
  );
  for (const dm of dimensions) {
    dm.label = normalizeDimLabelToCm(dm.label);
  }

  return {
    resolved: {
      PH,
      DFH,
      // THE NUMBER THE DRAWING ACTUALLY USES (2026-12-22). Without it the panel had nothing to show but the stored
      // catalogue value: it read 1 mm while the builder drew 1.5 (our unsourced clamp) and the resolver held 0.75
      // (his 1.5*d). Three numbers for one parameter. This is the one that reaches the geometry.
      DFC,
      // Same for the glue flap: 10 mm duplex / 15 mm corrugated is what is drawn, 12 was what the field showed.
      GL,
      // Catalogue default, cited in sharedContext.ts 322; it used to arrive undefined and be defaulted silently there.
      trayWallLockMargin: 20,
      maxDFH,
      lidOnP2P4,
      TER,
      TCRCustom,
      TCS,
      SLL,
      Ext,
      VAP: crashRightVAP,
      snapLockStyle,
      snapExt,
      snapTongueW,
      snapHookDrop,
      snapTotalDrop,
      basicTopClosure,
      basicBottomClosure,
      rscFlapH,
      SW,
      basicFlapStep,
      TFH,
      carryHandleGableH,
      trayFH,
      trayFPH,
      trayLCI,
      trayCT2,
      trayTPH,
      trayLW,
      trayCornerLocks,
      trayTwoWalls,
      trayFourWalls,
      trayTwoPieceStyle,
      trayWallLockCount,
      trayWallLockCountB,
      trayWallTabHeight,
      trayWallTabTaper,
      trayWallTabWidth,
      DC,
      trayLidDelta,
      trayLidH,
      DxT2,
      DyT2,
      trayDxFB2,
      trayFrontDoubleWall,
      trayMailerWallScope,
      trayMailerLidStyle,
      trayMailerFlapLen,
      trayMailerFlapGap,
      trayMailerLidW,
      trayMailerLidB,
      trayMailerSideFlapW,
      trayMailerClosingFlapH,
      bagC,
      bagY,
      PW1,
      bagGL,
      bagDist,
      bagHHO,
      bagVHO,
      TCR,
      thumbSideLabel,
      mirrorHorizontally: effectiveMirror,
      showTuckLock: effectiveShowTuckLock,
      tuckLockSupported,
      compatibleTuckLocks,
      tuckLockStyle,
      tuckLockWidth,
      TTH,
      TCR2,
      hangerSupported,
      hangerStyle,
      hangerHeight,
      hangerCornerR,
      hangerSideLabel,
      singleKnifeDustSeam,
      snap45Corners,
      snap45Size,
      trayBaseOverhang,
      lidWingBottomTaper,
      lidWingTopTaper,
      lidWingCornerR,
      lidTopFlapTaper,
      lidTopFlapCornerR,
      friesGussetD,
      friesCamberE,
      cupCount,
      cupDiameter,
      cupTabCount,
      cupTabLength,
      cupCellSpacing,
      burgerStyle,
      burgerH1,
      burgerH2,
      twoPiecePartMode,
      showTrayDustLip: effectiveShowTrayDustLip,
      trayDustLipWidth,
      corrugatedAllowed,
      d,
      isCorrugated: isCorrBoard,
      hangerExtraLip,
      hangerCircleD,
      hangerCurveLeft,
      hangerCurveRight,
      trayAutoSwapped,
      trayEffectiveA: trayEffA,
      trayEffectiveB: trayEffB,
      cornerFlapAngleMode,
      cornerFlapReliefMM,
      srpFrontH,
      showVentHoles,
      trayHingedHasLid,
      trayHingedDustFlaps,
      trayHingedNoWingMode,
      trayMailerNoWingOption,
      trayMailerCarrySlot,
      trayLidShallow5mm,
      thumbNotchDepth,
      isCustomImported: false,
      P1,
      P2,
      P3,
      P4,
      lidPanelIndex: outLidPanelIndex,
      botLidPanelIndex: outBotLidPanelIndex,
      dustPanelIndices: outDustPanelIndices,
      openPanelIndex: outOpenPanelIndex,
    },
    panels: outPanels,
    paths,
    dimensions,
    angles,
    bounds: {
      minX,
      minY,
      maxX,
      maxY,
      width: totalWidth,
      height: totalHeight,
    },
    warnings,
  };
}

export function registerTubeCartonHandlers(registry: BoxGeometryRegistry<DieLineContext>): void {
  registry.register('crash-lock', { family: 'tube', label: 'Crash-Lock Auto-Bottom Carton' }, buildTubeCartonDieLine);
  registry.register('tuck-end', { family: 'tube', label: 'Reverse / Straight Tuck-End Carton' }, buildTubeCartonDieLine);
  registry.register('snap-lock', { family: 'tube', label: 'Snap-Lock 1-2-3 Bottom Carton' }, buildTubeCartonDieLine);
  registry.register('seal-end', { family: 'tube', label: 'Seal-End Glued Carton' }, buildTubeCartonDieLine);
  registry.register('simple-carton', { family: 'tube', label: 'Simple Carton' }, buildTubeCartonDieLine);
  registry.register('basic', { family: 'tube', label: 'Modular Basic Folding Carton' }, buildTubeCartonDieLine);
}
