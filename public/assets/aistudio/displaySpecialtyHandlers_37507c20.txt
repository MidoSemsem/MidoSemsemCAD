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

export function buildDisplayBoxDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    A,
    B,
    H,
    GLC,
    P1,
    P2,
    P3,
    P4,
    TEH,
    TER,
    TCRCustom,
    TCS,
    TEC,
    SLO,
    SLL_raw,
    GL,
    GLA,
    GLA1,
    effectiveShowTuckLock,
    panels,
    paths,
    emitSideGlueFlap,
    buildFilletedMixedSegments,
    emitUniversalTuckLockCrease,
    finalizeResult,
    emitTubeCrashLockBottom,
  } = ctx;
    const dpW = [A, B, A, B - GLC];
    const dx: number[] = [0];
    for (let i = 0; i < 4; i++) dx.push(dx[i] + dpW[i]);

    emitSideGlueFlap(0, 0, H, GL, GLA, GLA1, raw.showGlueMarks);
    for (let i = 1; i <= 3; i++) {
      paths.push({ type: 'crease', segments: [line('crease', pt(dx[i], 0), pt(dx[i], H))] });
    }
    paths.push({ type: 'cut', segments: [line('cut', pt(dx[4], 0), pt(dx[4], H))] });
    emitTubeCrashLockBottom(dx, dpW);

    // Top P1 & P3 (A panels): Tapered dust retainers (15.0 mm standard at B=80)
    const lowFlapH = Math.min(24, Math.max(12, roundHalf(B * 0.1875)));
    const shoulderY = Math.min(4.5, lowFlapH * 0.3);
    const shoulderX = Math.min(3.0, Math.max(1.5, lowFlapH * 0.18));
    const topTaperX = Math.min(6.0, lowFlapH * 0.35);
    for (const pIdx of [0, 2]) {
      const fx0 = dx[pIdx];
      const fx1 = dx[pIdx + 1];
      paths.push({ type: 'crease', segments: [line('crease', pt(fx0, H), pt(fx1, H))] });
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(fx0, H),
          pt(fx0 + shoulderX, H + shoulderY),
          pt(fx0 + shoulderX, H + shoulderY + 1.5),
          pt(fx0 + topTaperX, H + lowFlapH),
          pt(fx1 - topTaperX, H + lowFlapH),
          pt(fx1 - shoulderX, H + shoulderY + 1.5),
          pt(fx1 - shoulderX, H + shoulderY),
          pt(fx1, H),
        ]),
      });
    }

    // Top P2 (B Front Dispenser Face). Off by default: the plain display box has a plain front panel
    // and its top edge is one straight rule. With raw.displayDispenser on, the edge is interrupted and
    // a rounded U-shaped scoop is cut into the panel - a deliberate choice, not a family default.
    const fX0 = dx[1];
    const fX1 = dx[2];
    const fW = dpW[1];
    if (raw.displayDispenser) {
      const scoopMargin = Math.max(8, fW * 0.16);
      const scoopDepth = Math.min(H * 0.65, Math.max(20, H * 0.56));
      const scoopTaper = Math.min(10, Math.max(4, (fW - 2 * scoopMargin) * 0.14));
      const scoopR = Math.min(8, Math.max(3, (fW - 2 * scoopMargin) * 0.15));
      const scoopTopR = Math.min(4, scoopMargin * 0.4);
      const scL = fX0 + scoopMargin;
      const scR = fX1 - scoopMargin;
      const scY = H - scoopDepth;
      // The panel's top edge stops at the dispenser mouth. Between the scoop's two ends there is no
      // material, so a rule drawn across it is a knife in air, and over the scoop's 1 mm straight
      // lead-ins it is a duplicate knife on the same line - the 1.02 mm cut-cut overlap the verifier
      // found on 24 of 832 of our own display boxes. The edge is drawn in two pieces now, ending
      // exactly where the scoop path starts and ends, so the contour still closes on a shared endpoint.
      paths.push({
        type: 'cut',
        segments: [
          line('cut', pt(fX0, H), pt(scL - scoopTopR, H)),
          line('cut', pt(scR + scoopTopR, H), pt(fX1, H)),
        ],
      });
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(scL - scoopTopR, H),
            pt(scL, H),
            pt(scL + scoopTaper, scY),
            pt(scR - scoopTaper, scY),
            pt(scR, H),
            pt(scR + scoopTopR, H),
          ],
          [0, scoopTopR, scoopR, scoopR, scoopTopR, 0]
        ),
      });
    } else {
      paths.push({
        type: 'cut',
        segments: [line('cut', pt(fX0, H), pt(fX1, H))],
      });
    }

    // Top P4 (B Back Hinged Lid + True Curved Tuck Flap)
    const lX0 = dx[3];
    const lX1 = dx[4];
    const lidH = Math.max(20, A - 2 * d);
    const yLidTop = H + lidH;
    const tuckH = Math.max(8, TEH);
    const slitLen = Math.min(SLL_raw, dpW[3] * 0.25);
    const ySlit = yLidTop + SLO;
    const yOut = yLidTop + tuckH;
    // Tuck corner: TER as before, with the independent TCRCustom/TCS pair able to set a file's own radius and
    // sweep. TCS = 0 (Auto) leaves this identical to the old geometry.
    const dyArcGeo = Math.max(0.5, yOut - ySlit);
    const customSweep = TCS > 1;
    const rTuck = customSweep ? Math.max(0.01, TCRCustom) : Math.max(dyArcGeo + 0.01, TER);
    const dyArc = customSweep ? rTuck * Math.sin((TCS * Math.PI) / 180) : dyArcGeo;
    const dxArc = Math.min(
      (dpW[3] - 2 * TEC - 2) * 0.5,
      customSweep
        ? rTuck - rTuck * Math.cos((TCS * Math.PI) / 180)
        : rTuck - Math.sqrt(Math.max(0, rTuck * rTuck - dyArcGeo * dyArcGeo))
    );
    const sweepDeg = customSweep
      ? Math.min(
          179,
          Math.max(1, 2 * Math.asin(Math.min(1, Math.hypot(dxArc, dyArc) / (2 * rTuck))) * RAD2DEG)
        )
      : Math.asin(Math.min(1, dyArcGeo / rTuck)) * RAD2DEG;
    const yArcOut = ySlit + dyArc;
    const pL0 = pt(lX0 + TEC, ySlit);
    const pL1 = pt(lX0 + TEC + dxArc, yArcOut);
    const pR0 = pt(lX1 - TEC - dxArc, yArcOut);
    const pR1 = pt(lX1 - TEC, ySlit);

    paths.push({ type: 'crease', segments: [line('crease', pt(lX0, H), pt(lX1, H))] });
    paths.push({ type: 'cut', segments: [line('cut', pt(lX0, H), pt(lX0, yLidTop))] });
    paths.push({ type: 'cut', segments: [line('cut', pt(lX1, H), pt(lX1, yLidTop))] });
    if (effectiveShowTuckLock) {
      emitUniversalTuckLockCrease(pt(lX0 + slitLen, yLidTop), pt(lX1 - slitLen, yLidTop), 0, 1, tuckH, lidH);
    } else {
      paths.push({
        type: 'crease',
        segments: [line('crease', pt(lX0 + slitLen, yLidTop), pt(lX1 - slitLen, yLidTop))],
      });
    }
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [
        pt(lX0, yLidTop),
        pt(lX0, ySlit),
        pt(lX0 + slitLen, ySlit),
        pt(lX0 + slitLen, yLidTop),
      ]),
    });
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [
        pt(lX1, yLidTop),
        pt(lX1, ySlit),
        pt(lX1 - slitLen, ySlit),
        pt(lX1 - slitLen, yLidTop),
      ]),
    });
    paths.push({
      type: 'cut',
      segments: [
        {
          kind: 'arc',
          type: 'cut',
          cx: lX0 + TEC + rTuck,
          cy: ySlit,
          r: rTuck,
          startAngleDeg: 180,
          endAngleDeg: 180 - sweepDeg,
          ccw: false,
          p1: pL0,
          p2: pL1,
        },
        line('cut', pL1, pR0),
        {
          kind: 'arc',
          type: 'cut',
          cx: lX1 - TEC - rTuck,
          cy: ySlit,
          r: rTuck,
          startAngleDeg: sweepDeg,
          endAngleDeg: 0,
          ccw: false,
          p1: pR0,
          p2: pR1,
        },
      ],
    });

    const dispPanels: PanelInfo[] = [
      { index: 0, label: 'P1 (A)', role: 'dust', x0: dx[0], x1: dx[1], width: dpW[0] },
      { index: 1, label: 'P2 (B Front)', role: 'open', x0: dx[1], x1: dx[2], width: dpW[1] },
      { index: 2, label: 'P3 (A)', role: 'dust', x0: dx[2], x1: dx[3], width: dpW[2] },
      { index: 3, label: 'P4 (B Lid)', role: 'lid', x0: dx[3], x1: dx[4], width: dpW[3] },
    ];
    return finalizeResult(dispPanels, [
      { p1: pt(-GL, H * 0.5), p2: pt(0, H * 0.5), offset: 0, orientation: 'horizontal', textOrientation: GL < 22 ? 'vertical' : 'horizontal', label: `(GL) ${GL.toFixed(1)} mm` },
      { p1: pt(dx[1], H * 0.22), p2: pt(dx[2], H * 0.22), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(B) ${B.toFixed(1)} mm` },
      { p1: pt(dx[2], H * 0.5), p2: pt(dx[3], H * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${A.toFixed(1)} mm` },
      { p1: pt(dx[2] + A * 0.72, 0), p2: pt(dx[2] + A * 0.72, H), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(H) ${H.toFixed(1)} mm` },
      { p1: pt(lX0 + dpW[3] * 0.5, yLidTop), p2: pt(lX0 + dpW[3] * 0.5, yOut), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(TEH) ${tuckH.toFixed(1)} mm` },
    ]);
}

export function buildSleeveTrayDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    A,
    B,
    H,
    GL,
    GLA,
    GLA1,
    trayTwoWalls,
    trayCornerLocks,
    DC,
    effectiveShowGlueMarks,
    paths,
    emitNotchedHorizEdge,
    emitSideGlueFlap,
    finalizeResult,
    emitFourCornerTray,
  } = ctx;
    // Left Part: Exact 4-Corner Inner Drawer Tray (A × B × H)
    emitFourCornerTray(0, 0, A, B, H, trayCornerLocks, trayTwoWalls, effectiveShowGlueMarks, false, false);
    // DC IS NOT IN THIS FAMILY'S PARAMETERS (main, 2026-12-26). sleeve-tray's defaultParams carry no DC, so the
    // ternary read `2 * H + undefined` and every coordinate downstream of it became NaN - 12 vertices, thrown at
    // every size. The guard below is not a new number: an absent parameter contributes nothing, which is what the
    // two-wall branch means when DC is not set.
    const DCv = Number.isFinite(Number(DC)) ? Number(DC) : 0;
    const drawerRightExt = trayTwoWalls ? 2 * H + DCv : H;

    // Right Part: Mathematically Coupled Outer Sliding Sleeve
    // Sleeve Length = A + 2*d; Wrap Panels = [B+clr, H+clr, B+clr, H+clr-d]
    const clrS = d >= 1.5 - 1e-6 ? Math.max(3.0, roundHalf(2.5 * d)) : 1.5;
    const sLen = A + 2 * d;
    const sB = B + clrS;
    const sH = H + clrS;
    const sH2 = Math.max(10, sH - d);
    const sGap = 28;
    const sx0 = A + drawerRightExt + sGap + GL;
    const sy0 = (B - sLen) * 0.5;
    const sxE = [sx0, sx0 + sB, sx0 + sB + sH, sx0 + 2 * sB + sH, sx0 + 2 * sB + sH + sH2];

    emitSideGlueFlap(sx0, sy0, sy0 + sLen, GL, GLA, GLA1, raw.showGlueMarks);
    for (let msi = 1; msi < 4; msi++) {
      paths.push({
        type: 'crease',
        segments: [line('crease', pt(sxE[msi], sy0), pt(sxE[msi], sy0 + sLen))],
      });
    }
    paths.push({ type: 'cut', segments: [line('cut', pt(sxE[4], sy0), pt(sxE[4], sy0 + sLen))] });
    paths.push({ type: 'cut', segments: [line('cut', pt(sxE[0], sy0), pt(sxE[4], sy0))] });
    paths.push({ type: 'cut', segments: [line('cut', pt(sxE[0], sy0 + sLen), pt(sxE[2], sy0 + sLen))] });
    emitNotchedHorizEdge(sxE[2], sxE[3], sy0 + sLen, sLen * 0.35, raw.showThumbNotch);
    paths.push({ type: 'cut', segments: [line('cut', pt(sxE[3], sy0 + sLen), pt(sxE[4], sy0 + sLen))] });

    const stPanels: PanelInfo[] = [
      { index: 0, label: 'Drawer Base (A×B)', role: 'open', x0: 0, x1: A, width: A },
      { index: 1, label: 'Sleeve Top (B+clr)', role: 'lid', x0: sxE[0], x1: sxE[1], width: sB },
      { index: 2, label: 'Sleeve Side (H+clr)', role: 'dust', x0: sxE[1], x1: sxE[2], width: sH },
      { index: 3, label: 'Sleeve Bot (B+clr)', role: 'open', x0: sxE[2], x1: sxE[3], width: sB },
    ];
    return finalizeResult(stPanels, [
      { p1: pt(0, B * 0.55), p2: pt(A, B * 0.55), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${A.toFixed(1)} mm` },
      { p1: pt(A * 0.72, 0), p2: pt(A * 0.72, B), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${B.toFixed(1)} mm` },
      { p1: pt(A * 0.3, B), p2: pt(A * 0.3, B + H), offset: 0, orientation: 'vertical', textOrientation: H >= 24 ? 'vertical' : 'horizontal', label: `(H) ${H.toFixed(1)} mm` },
      { p1: pt(sxE[0], sy0 + sLen * 0.5), p2: pt(sxE[1], sy0 + sLen * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(B+clr) ${sB.toFixed(1)} mm` },
      { p1: pt(sxE[1], sy0 + sLen * 0.5), p2: pt(sxE[2], sy0 + sLen * 0.5), offset: 0, orientation: 'horizontal', textOrientation: sH < 26 ? 'vertical' : 'horizontal', label: `(H+clr) ${sH.toFixed(1)} mm` },
      { p1: pt(sxE[2] + sB * 0.72, sy0), p2: pt(sxE[2] + sB * 0.72, sy0 + sLen), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(Len) ${sLen.toFixed(1)} mm` },
    ]);
}

export function registerDisplaySpecialtyHandlers(registry: BoxGeometryRegistry<DieLineContext>): void {
  registry.register('display-box', { family: 'specialty', label: 'Counter Display Box' }, buildDisplayBoxDieLine);
  registry.register('sleeve-tray', { family: 'specialty', label: 'Sleeve & Drawer Tray' }, buildSleeveTrayDieLine);
}
