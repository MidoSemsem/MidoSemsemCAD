import { CAD_STANDARDS, INDUSTRY_CONSTANTS } from '../../../config/cadStandards';
import { receivingLockDepth, receivingLockWidth, receivingOpeningHeight } from '../receivingLock';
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
import { B1402_608, B1402_612 } from '../bufferWallProfiles';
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
 * One place that decides whether a die-cut window may be drawn in a panel, and refuses with a
 * reason when it may not. Shared by the open tray and the tray-with-lid so both obey the same
 * clearances: at least 3 mm between any two cuts, so never closer than that to a fold or edge.
 */
function pushPanelWindow(
  paths: PolyPath[],
  warnings: { code: string; messageEn: string }[],
  rect: { x0: number; y0: number; w: number; h: number; nameEn: string },
  wantW: number,
  wantH: number,
  off: number
): boolean {
  const maxW = rect.w - 2 * off;
  const maxH = rect.h - 2 * off;
  const fits = maxW >= 10 && maxH >= 10 && wantW <= maxW + 1e-6 && wantH <= maxH + 1e-6;
  if (!fits) {
    warnings.push({
      code: 'WINDOW_DOES_NOT_FIT',

      messageEn: `Window ${Math.round(wantW)} x ${Math.round(wantH)} mm does not fit the ${rect.nameEn} with a ${off} mm edge gap; the panel allows at most ${Math.round(Math.max(0, maxW))} x ${Math.round(Math.max(0, maxH))} mm. Nothing was drawn.`,
    });
    return false;
  }
  const wx = rect.x0 + (rect.w - wantW) / 2;
  const wy = rect.y0 + (rect.h - wantH) / 2;
  paths.push({
    type: 'cut',
    segments: polylineToSegments('cut', [
      pt(wx, wy),
      pt(wx + wantW, wy),
      pt(wx + wantW, wy + wantH),
      pt(wx, wy + wantH),
      pt(wx, wy),
    ]),
  });
  return true;
}

/**
 * A window size with the window off. The panel takes windowW and windowH, and without windowCut nothing is drawn and
 * nothing used to be said, so the user saw a size the file did not contain (same class as C-105 and C-109). The window
 * is NOT drawn from a size alone: a window the file does not ask for would be us deciding his design. It refuses in
 * words instead, in the same shape as WINDOW_LID_STYLE_UNSUPPORTED.
 */
function refuseWindowSizeWithoutCut(raw: DieLineParams, warnings: { code: string; messageEn: string }[]): void {
  const w = Number(raw.windowW ?? 0);
  const h = Number(raw.windowH ?? 0);
  if (raw.windowCut || (w <= 0 && h <= 0)) return;
  const size = `${w > 0 ? `${Math.round(w)} mm wide` : ''}${w > 0 && h > 0 ? ' by ' : ''}${h > 0 ? `${Math.round(h)} mm high` : ''}`;
  warnings.push({
    code: 'WINDOW_SIZE_WITHOUT_WINDOW',
    messageEn: `A window size is set (${size}) but the window is off, so no window was drawn. Turn the window on, or clear the size.`,
  });
}


export function buildTray4GluedDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    A,
    B,
    H,
    trayFourWalls,
    trayTwoWalls,
    trayCornerLocks,
    trayAutoSwapped,
    trayEffA,
    trayEffB,
    trayFH,
    effectiveShowTrayDustLip,
    effectiveShowGlueMarks,
    finalizeResult,
    emitFourCornerTray,
    paths,
    warnings,
  } = ctx;
    const t4A = trayEffA;
    const t4B = trayEffB;
    const { wingInset, lockFPH4 } = emitFourCornerTray(
      0,
      0,
      t4A,
      t4B,
      H,
      trayCornerLocks,
      trayTwoWalls,
      effectiveShowGlueMarks,
      raw.showThumbNotch,
      trayFourWalls,
      effectiveShowTrayDustLip
    );

    // Die-cut window (option, off by default). A closed cut loop inside one panel.
    // A window only earns its place on a wall or the lid, so the base is offered but is not the
    // default panel.
    refuseWindowSizeWithoutCut(raw, warnings);
    if (raw.windowCut) {
      const panel = raw.windowPanel ?? 'wall-top';
      const off = Math.max(3, raw.windowEdgeOffset ?? 10);
      const rects: Record<string, { x0: number; y0: number; w: number; h: number; nameEn: string }> = {
        base: { x0: 0, y0: 0, w: t4A, h: t4B, nameEn: 'base' },
        'wall-bottom': { x0: 0, y0: -H, w: t4A, h: H, nameEn: 'bottom wall' },
        'wall-top': { x0: 0, y0: t4B, w: t4A, h: H, nameEn: 'top wall' },
        'wall-left': { x0: -H, y0: 0, w: H, h: t4B, nameEn: 'left wall' },
        'wall-right': { x0: t4A, y0: 0, w: H, h: t4B, nameEn: 'right wall' },
      };
      const r0 = rects[panel] ?? rects['wall-top'];
      const wantW = raw.windowW ?? Math.min(80, Math.max(0, r0.w - 2 * off));
      const wantH = raw.windowH ?? Math.min(50, Math.max(0, r0.h - 2 * off));
      pushPanelWindow(paths, warnings, r0, wantW, wantH, off);
    }

    const trayPanels: PanelInfo[] = [
      { index: 0, label: 'Wall L (H)', role: 'dust', x0: -H, x1: 0, width: H },
      { index: 1, label: trayAutoSwapped ? 'Base (B↔A)' : 'Base (A)', role: 'open', x0: 0, x1: t4A, width: t4A },
      { index: 2, label: 'Wall R (H)', role: 'dust', x0: t4A, x1: t4A + H, width: H },
    ];
    return finalizeResult(trayPanels, [
      {
        p1: pt(0, t4B * 0.55),
        p2: pt(t4A, t4B * 0.55),
        offset: 0,
        orientation: 'horizontal',
        textOrientation: 'horizontal',
        label: `(${trayAutoSwapped ? 'B' : 'A'}) ${Number(t4A.toFixed(2))} mm`,
      },
      {
        p1: pt(t4A * 0.72, 0),
        p2: pt(t4A * 0.72, t4B),
        offset: 0,
        orientation: 'vertical',
        textOrientation: 'vertical',
        label: `(${trayAutoSwapped ? 'A' : 'B'}) ${Number(t4B.toFixed(2))} mm`,
      },
      {
        p1: pt(t4A * 0.3, t4B),
        p2: pt(t4A * 0.3, t4B + H),
        offset: 0,
        orientation: 'vertical',
        textOrientation: H >= 24 ? 'vertical' : 'horizontal',
        label: `(H) ${Number(H.toFixed(2))} mm`,
      },
      {
        p1: pt(t4A + H * 0.65, t4B - wingInset),
        p2: pt(t4A + H * 0.65, t4B + (trayCornerLocks ? lockFPH4 - wingInset : H)),
        offset: 0,
        orientation: 'vertical',
        textOrientation: trayFH >= 24 ? 'vertical' : 'horizontal',
        label: trayFourWalls
          ? `(4W H) ${Number(H.toFixed(2))} mm`
          : trayCornerLocks
            ? `(FPH) ${Number(lockFPH4.toFixed(2))} mm`
            : `(FH) ${Number(trayFH.toFixed(2))} mm`,
      },
    ]);
}

export function buildTray4WithLidDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    twoPiecePartMode,
    trayDustLipWidth,
    A,
    B,
    H,
    trayTwoPieceStyle,
    trayTwoWalls,
    trayCornerLocks,
    DC,
    trayLidDelta,
    trayLidShallow5mm,
    trayLidH,
    trayAutoSwapped,
    trayEffA,
    trayEffB,
    trayFH,
    trayFPH,
    effectiveShowTrayDustLip,
    effectiveShowGlueMarks,
    effectiveShowCoverGlueMarks,
    paths,
    emitNotchedHorizEdge,
    emitFlapGlueMarks,
    finalizeResult,
    emitFourCornerTray,
    warnings,
  } = ctx;
    const baseA4 = trayTwoPieceStyle === 'double-wall-pair' ? A : trayEffA;
    const baseB4 = trayTwoPieceStyle === 'double-wall-pair' ? B : trayEffB;
    const lidA = baseA4 + trayLidDelta;
    const lidB = baseB4 + trayLidDelta;
    const lidH = trayLidH;
    const lipExtra = effectiveShowTrayDustLip ? trayDustLipWidth : 0;
    const partGap = Math.max(8, Math.round(3 * d + 6));
    const emitBasePart = twoPiecePartMode !== 'lid-only';
    const emitLidPart = twoPiecePartMode !== 'base-only';

    refuseWindowSizeWithoutCut(raw, warnings);
    // Window in the lid face (option, off by default). The product shows through the closed box,
    // which is the whole point of the option on a premium pack.
    const emitLidWindow = (x0: number, y0: number) => {
      if (!raw.windowCut || (raw.windowPanel ?? 'lid') !== 'lid') return;
      const off = Math.max(3, raw.windowEdgeOffset ?? 10);
      const wantW = raw.windowW ?? Math.min(80, Math.max(0, lidA - 2 * off));
      const wantH = raw.windowH ?? Math.min(50, Math.max(0, lidB - 2 * off));
      pushPanelWindow(
        paths,
        warnings,
        { x0, y0, w: lidA, h: lidB, nameEn: 'lid face' },
        wantW,
        wantH,
        off
      );
    };

    if (trayTwoPieceStyle === 'glued-base-4c-lid') {
      // Left: 4C Corner-Web Lid (lidA x lidB x lidH) using Clean Front Orientation
      const lx0 = 0;
      const ly0 = (baseB4 - lidB) * 0.5;
      if (emitLidPart) {
        emitFourCornerTray(
          lx0,
          ly0,
          lidA,
          lidB,
          lidH,
          false,
          false,
          effectiveShowCoverGlueMarks,
          raw.showThumbNotch,
          false,
          false
        );
        emitLidWindow(lx0, ly0);
      }

      // Right: 4-Wall Double-Glued Sleeve Base (baseA4 x baseB4 x H)
      const innerH = Math.max(6, H - d);
      const lipW = Math.min(12, Math.max(5, H * 0.22));
      const flangeH = Math.min(16, Math.max(6, H * 0.32));
      const bevelLip = Math.min(5, lipW * 0.65);
      const bevelFl = Math.min(6, flangeH * 0.65);
      const bx0 = emitLidPart ? lidA + lidH + partGap + H + innerH + lipW : 0;
      const pB = (dx: number, dy: number) => pt(bx0 + dx, dy);

      if (emitBasePart) {
        // Base creases
        paths.push({ type: 'crease', segments: [line('crease', pB(0, 0), pB(baseA4, 0))] });
        paths.push({ type: 'crease', segments: [line('crease', pB(0, baseB4), pB(baseA4, baseB4))] });
        paths.push({ type: 'crease', segments: [line('crease', pB(0, 0), pB(0, baseB4))] });
        paths.push({ type: 'crease', segments: [line('crease', pB(baseA4, 0), pB(baseA4, baseB4))] });

        // Top & Bottom walls + beveled turn-in flange
        paths.push({ type: 'crease', segments: [line('crease', pB(0, baseB4 + H), pB(baseA4, baseB4 + H))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pB(0, baseB4),
            pB(0, baseB4 + H),
            pB(bevelFl, baseB4 + H + flangeH),
            pB(baseA4 - bevelFl, baseB4 + H + flangeH),
            pB(baseA4, baseB4 + H),
            pB(baseA4, baseB4),
          ]),
        });
        paths.push({ type: 'crease', segments: [line('crease', pB(0, -H), pB(baseA4, -H))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pB(0, 0),
            pB(0, -H),
            pB(bevelFl, -H - flangeH),
            pB(baseA4 - bevelFl, -H - flangeH),
            pB(baseA4, -H),
            pB(baseA4, 0),
          ]),
        });

        // Left & Right double roll-over sleeve walls + paired beveled corner flaps + outer floor lip
        const cFlapH = Math.min(H - 2, baseB4 * 0.44);
        const cBev = Math.min(10, cFlapH * 0.38);
        const emitDoubleSleeveSide = (xSeam: number, dirX: 1 | -1) => {
          const x1 = xSeam + dirX * H;
          const x2 = x1 + dirX * innerH;
          const x3 = x2 + dirX * lipW;
          const xSlit = x1;
          paths.push({ type: 'crease', segments: [line('crease', pB(x1, 0), pB(x1, baseB4))] });
          paths.push({ type: 'crease', segments: [line('crease', pB(x2, 0), pB(x2, baseB4))] });
          paths.push({
            type: 'cut',
            segments: polylineToSegments('cut', [
              pB(x2, baseB4),
              pB(x3, baseB4 - bevelLip),
              pB(x3, bevelLip),
              pB(x2, 0),
            ]),
          });
          const emitPairedFlaps = (yBase: number, dirY: 1 | -1) => {
            const yOut = yBase + dirY * cFlapH;
            paths.push({ type: 'crease', segments: [line('crease', pB(xSeam, yBase), pB(x1, yBase))] });
            paths.push({ type: 'crease', segments: [line('crease', pB(x1, yBase), pB(x2, yBase))] });
            paths.push({
              type: 'cut',
              segments: polylineToSegments('cut', [
                pB(xSeam, yOut),
                pB(xSlit - dirX * cBev, yOut),
                pB(xSlit, yOut - dirY * cBev),
                pB(xSlit, yBase),
              ]),
            });
            paths.push({
              type: 'cut',
              segments: polylineToSegments('cut', [
                pB(xSlit, yOut - dirY * cBev),
                pB(xSlit + dirX * cBev, yOut),
                pB(x2, yOut),
                pB(x2, yBase),
              ]),
            });
            const gm1X0 = bx0 + Math.min(xSeam, xSlit) + 2;
            const gm1X1 = bx0 + Math.max(xSeam, xSlit) - 2;
            const gm2X0 = bx0 + Math.min(xSlit, x2) + 2;
            const gm2X1 = bx0 + Math.max(xSlit, x2) - 2;
            const yMinF = dirY === 1 ? yBase + 2 : yOut + 2;
            const yMaxF = dirY === 1 ? yOut - 2 : yBase - 2;
            emitFlapGlueMarks(gm1X0, gm1X1, yMinF, yMaxF, effectiveShowGlueMarks);
            emitFlapGlueMarks(gm2X0, gm2X1, yMinF, yMaxF, effectiveShowGlueMarks);
          };
          emitPairedFlaps(baseB4, 1);
          emitPairedFlaps(0, -1);
        };
        emitDoubleSleeveSide(0, -1);
        emitDoubleSleeveSide(baseA4, 1);
      }

      const gluedPairPanels: PanelInfo[] = [];
      const gluedPairDims: LinearDimension[] = [];
      if (emitLidPart) {
        gluedPairPanels.push(
          { index: gluedPairPanels.length, label: 'Lid L', role: 'dust', x0: -lidH, x1: 0, width: lidH },
          { index: gluedPairPanels.length + 1, label: 'Lid (A+Δ)', role: 'lid', x0: 0, x1: lidA, width: lidA },
          { index: gluedPairPanels.length + 2, label: 'Lid R', role: 'dust', x0: lidA, x1: lidA + lidH, width: lidH }
        );
        gluedPairDims.push(
          { p1: pt(0, ly0 + lidB * 0.55), p2: pt(lidA, ly0 + lidB * 0.55), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${Number(lidA.toFixed(2))} mm` },
          { p1: pt(lidA * 0.72, ly0), p2: pt(lidA * 0.72, ly0 + lidB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(Lid B) ${Number(lidB.toFixed(2))} mm` },
          { p1: pt(lidA * 0.3, ly0 + lidB), p2: pt(lidA * 0.3, ly0 + lidB + lidH), offset: 0, orientation: 'vertical', textOrientation: lidH >= 24 ? 'vertical' : 'horizontal', label: `(Lid H) ${Number(lidH.toFixed(2))} mm` }
        );
      }
      if (emitBasePart) {
        gluedPairPanels.push(
          { index: gluedPairPanels.length, label: 'Base L', role: 'dust', x0: bx0 - H - innerH - lipW, x1: bx0, width: H + innerH + lipW },
          { index: gluedPairPanels.length + 1, label: 'Base (A)', role: 'open', x0: bx0, x1: bx0 + baseA4, width: baseA4 },
          { index: gluedPairPanels.length + 2, label: 'Base R', role: 'dust', x0: bx0 + baseA4, x1: bx0 + baseA4 + H + innerH + lipW, width: H + innerH + lipW }
        );
        gluedPairDims.push(
          { p1: pt(bx0, baseB4 * 0.55), p2: pt(bx0 + baseA4, baseB4 * 0.55), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${Number(baseA4.toFixed(2))} mm` },
          { p1: pt(bx0 + baseA4 * 0.72, 0), p2: pt(bx0 + baseA4 * 0.72, baseB4), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${Number(baseB4.toFixed(2))} mm` },
          { p1: pt(bx0 + baseA4 * 0.3, baseB4), p2: pt(bx0 + baseA4 * 0.3, baseB4 + H), offset: 0, orientation: 'vertical', textOrientation: H >= 24 ? 'vertical' : 'horizontal', label: `(H) ${Number(H.toFixed(2))} mm` }
        );
      }
      return finalizeResult(gluedPairPanels, gluedPairDims);
    }

    if (trayTwoPieceStyle === 'double-wall-pair') {
      if (raw.windowCut && (raw.windowPanel ?? 'lid') === 'lid') {
        warnings.push({
          code: 'WINDOW_LID_STYLE_UNSUPPORTED',

          messageEn: 'This lid style (double-wall pair) is not a single lid face, so the lid window was not drawn. Use another lid style or put the window on a wall.',
        });
      }
      // Factory 2-Piece Double-Wall Pair (Matches v4.0 FF.jsx):
      // - Base vs Lid: +5 mm standard clearance, optional -5 mm shallower lid (trayLidShallow5mm)
      // - Inner roll-over wall 1.0–1.5 mm shorter than outer wall, ending in 10–13 mm 45° beveled floor flange
      // - Split twin corner lock tabs (outer tab + inner stiffening ear separated by 2.0–3.0 mm slotRelief)
      const bridgeGap = DC;
      const emitDoubleWallBoxPart = (
        ox: number,
        oy: number,
        pA: number,
        pB: number,
        pH: number,
        allowNotch: boolean
      ) => {
        const innerH = Math.max(6, pH - Math.max(1.0, Math.min(1.5, d)));
        const lipH = Math.min(13.0, Math.max(10.0, roundHalf(pH * 0.28)));
        const stepIn = Math.max(1.0, Math.min(3.0, d * 1.5));
        const lipBevel = Math.min(lipH, Math.max(5.0, roundHalf(lipH * 0.72)));
        const slotRelief = Math.max(2.0, Math.min(3.0, roundHalf(d * 1.6 + 1.0)));
        const pP = (dx: number, dy: number) => pt(ox + dx, oy + dy);

        // Floor rectangle creases
        paths.push({ type: 'crease', segments: [line('crease', pP(0, 0), pP(pA, 0))] });
        paths.push({ type: 'crease', segments: [line('crease', pP(0, pB), pP(pA, pB))] });
        paths.push({ type: 'crease', segments: [line('crease', pP(0, 0), pP(0, pB))] });
        paths.push({ type: 'crease', segments: [line('crease', pP(pA, 0), pP(pA, pB))] });

        // Long walls (Top & Bottom, span pA): pH + innerH + lipH (10–13 mm floor flange)
        const emitLongWall = (yBase: number, dirY: 1 | -1, notchEdge: boolean) => {
          const y1 = yBase + dirY * pH;
          const y2 = yBase + dirY * (pH + bridgeGap);
          const y3 = y2 + dirY * innerH;
          const y4 = y3 + dirY * lipH;

          // Outer wall vertical side cuts (separating from short-wall corner locking tabs)
          paths.push({ type: 'cut', segments: [line('cut', pP(0, yBase), pP(0, y1))] });
          paths.push({ type: 'cut', segments: [line('cut', pP(pA, yBase), pP(pA, y1))] });

          // Top rim fold crease(s)
          if (bridgeGap > 0) {
            paths.push({ type: 'crease', segments: [line('crease', pP(0, y1), pP(pA, y1))] });
            paths.push({ type: 'cut', segments: polylineToSegments('cut', [pP(0, y1), pP(stepIn, y2), pP(stepIn, y3)]) });
            paths.push({ type: 'cut', segments: polylineToSegments('cut', [pP(pA, y1), pP(pA - stepIn, y2), pP(pA - stepIn, y3)]) });
            paths.push({ type: 'crease', segments: [line('crease', pP(stepIn, y2), pP(pA - stepIn, y2))] });
          } else {
            paths.push({ type: 'crease', segments: [line('crease', pP(stepIn, y1), pP(pA - stepIn, y1))] });
            paths.push({ type: 'cut', segments: polylineToSegments('cut', [pP(0, y1), pP(stepIn, y1), pP(stepIn, y3)]) });
            paths.push({ type: 'cut', segments: polylineToSegments('cut', [pP(pA, y1), pP(pA - stepIn, y1), pP(pA - stepIn, y3)]) });
          }

          // Floor-lock crease between inner wall and bottom locking lip
          paths.push({ type: 'crease', segments: [line('crease', pP(stepIn, y3), pP(pA - stepIn, y3))] });

          // Beveled bottom locking lip
          const lipL0 = stepIn;
          const lipR0 = pA - stepIn;
          const lipL1 = stepIn + lipBevel;
          const lipR1 = pA - stepIn - lipBevel;
          paths.push({ type: 'cut', segments: [line('cut', pP(lipL0, y3), pP(lipL1, y4))] });
          paths.push({ type: 'cut', segments: [line('cut', pP(lipR0, y3), pP(lipR1, y4))] });
          if (notchEdge) {
            emitNotchedHorizEdge(ox + lipL1, ox + lipR1, oy + y4, lipH * 0.48, true);
          } else {
            paths.push({ type: 'cut', segments: [line('cut', pP(lipL1, y4), pP(lipR1, y4))] });
          }
        };

        emitLongWall(pB, 1, allowNotch);
        emitLongWall(0, -1, false);

        // Short walls (Left & Right, span pB): Outer wall + split twin corner tabs + Inner wall + Side floor flange
        const tabLen = Math.min(Math.max(18, roundHalf(pH * 1.15)), pA * 0.34);
        const tabBevel = Math.min(8.0, pH * 0.30, tabLen * 0.35);
        const innerEndBevel = Math.min(5.0, stepIn + 2.0);
        const sideLipW = Math.min(11.0, Math.max(7.0, roundHalf(pH * 0.24)));

        const emitShortWall = (xBase: number, dirX: 1 | -1) => {
          const x1 = xBase + dirX * pH;
          const x2 = xBase + dirX * (pH + bridgeGap);
          const x3 = x2 + dirX * innerH;
          const x4 = x3 + dirX * sideLipW;
          const xGapA = x1 - dirX * (slotRelief * 0.5);
          const xGapB = x2 + dirX * (slotRelief * 0.5);

          if (bridgeGap > 0) {
            paths.push({ type: 'crease', segments: [line('crease', pP(x1, 0), pP(x1, pB))] });
            paths.push({ type: 'cut', segments: polylineToSegments('cut', [pP(x1, pB), pP(x2, pB - stepIn), pP(xGapB, pB - stepIn)]) });
            paths.push({ type: 'cut', segments: polylineToSegments('cut', [pP(x1, 0), pP(x2, stepIn), pP(xGapB, stepIn)]) });
            paths.push({ type: 'crease', segments: [line('crease', pP(x2, stepIn), pP(x2, pB - stepIn))] });
          } else {
            paths.push({ type: 'crease', segments: [line('crease', pP(x1, stepIn), pP(x1, pB - stepIn))] });
            paths.push({ type: 'cut', segments: polylineToSegments('cut', [pP(x1, pB), pP(x1, pB - stepIn), pP(xGapB, pB - stepIn)]) });
            paths.push({ type: 'cut', segments: polylineToSegments('cut', [pP(x1, 0), pP(x1, stepIn), pP(xGapB, stepIn)]) });
          }
          // Floor flange on short inner wall
          paths.push({ type: 'crease', segments: [line('crease', pP(x3, stepIn), pP(x3, pB - stepIn))] });
          paths.push({
            type: 'cut',
            segments: polylineToSegments('cut', [
              pP(x3, stepIn),
              pP(x4, stepIn + innerEndBevel),
              pP(x4, pB - stepIn - innerEndBevel),
              pP(x3, pB - stepIn),
            ]),
          });

          // Split twin corner tabs (outer wall tab + inner pocket stiffening ear separated by slotRelief gap)
          const emitCornerLockTab = (ySeam: number, dirY: 1 | -1) => {
            const yTip = ySeam + dirY * tabLen;
            const yIn = ySeam - dirY * stepIn;
            // Outer wall corner tab hinge (xBase .. xGapA) + relief cut (xGapA .. x1)
            paths.push({ type: 'crease', segments: [line('crease', pP(xBase, ySeam), pP(xGapA, ySeam))] });
            paths.push({ type: 'cut', segments: [line('cut', pP(xGapA, ySeam), pP(x1, ySeam))] });
            // Inner pocket stiffening ear hinge directly along inner wall edge (xGapB .. x3 at yIn)
            paths.push({ type: 'crease', segments: [line('crease', pP(xGapB, yIn), pP(x3, yIn))] });

            // Outer wall corner tab (xBase .. xGapA): vertical cut along xBase up to pH is already emitted by emitLongWall
            const tabStraightLen = tabLen - tabBevel;
            const tabPts: Point[] = [];
            if (tabStraightLen > pH + 1e-4) {
              tabPts.push(pP(xBase, ySeam + dirY * pH));
            }
            tabPts.push(
              pP(xBase, yTip - dirY * tabBevel),
              pP(xBase + dirX * tabBevel, yTip),
              pP(xGapA, yTip),
              pP(xGapA, ySeam)
            );
            paths.push({
              type: 'cut',
              segments: polylineToSegments('cut', tabPts),
            });
            // Inner pocket stiffening ear (xGapB .. x3), hinged cleanly off yIn
            const earLen = Math.min(tabLen, Math.max(12, pH * 0.92));
            const yEarEnd = yIn + dirY * earLen;
            paths.push({
              type: 'cut',
              segments: polylineToSegments('cut', [
                pP(xGapB, yIn),
                pP(xGapB, yEarEnd),
                pP(x3 - dirX * tabBevel, yEarEnd),
                pP(x3, yEarEnd - dirY * tabBevel),
                pP(x3, yIn),
              ]),
            });
          };
          emitCornerLockTab(pB, 1);
          emitCornerLockTab(0, -1);
        };

        emitShortWall(0, -1);
        emitShortWall(pA, 1);
        return { innerH, lipH, shortExt: pH + bridgeGap + innerH + sideLipW };
      };

      const ly0 = (B - lidB) * 0.5;
      const lidInnerH = Math.max(6, lidH - Math.max(1.0, Math.min(1.5, d)));
      const lidSideLip = Math.min(11.0, Math.max(7.0, roundHalf(lidH * 0.24)));
      const lidShortExt = lidH + bridgeGap + lidInnerH + lidSideLip;
      const baseInnerH = Math.max(6, H - Math.max(1.0, Math.min(1.5, d)));
      const baseSideLip = Math.min(11.0, Math.max(7.0, roundHalf(H * 0.24)));
      const baseExt = H + bridgeGap + baseInnerH + baseSideLip;
      const bx0 = emitLidPart ? lidA + lidShortExt + partGap + baseExt : 0;
      const lidMeta = emitLidPart
        ? emitDoubleWallBoxPart(0, ly0, lidA, lidB, lidH, raw.showThumbNotch)
        : { innerH: lidInnerH, lipH: 0, shortExt: lidShortExt };
      const baseMeta = emitBasePart
        ? emitDoubleWallBoxPart(bx0, 0, A, B, H, false)
        : { innerH: baseInnerH, lipH: 0, shortExt: baseExt };

      const doublePairPanels: PanelInfo[] = [];
      const doublePairDims: LinearDimension[] = [];
      if (emitLidPart) {
        doublePairPanels.push(
          { index: doublePairPanels.length, label: 'Lid L', role: 'dust', x0: -lidMeta.shortExt, x1: 0, width: lidMeta.shortExt },
          { index: doublePairPanels.length + 1, label: 'Lid (A+Δ)', role: 'lid', x0: 0, x1: lidA, width: lidA },
          { index: doublePairPanels.length + 2, label: 'Lid R', role: 'dust', x0: lidA, x1: lidA + lidMeta.shortExt, width: lidMeta.shortExt }
        );
        doublePairDims.push(
          { p1: pt(0, ly0 + lidB * 0.55), p2: pt(lidA, ly0 + lidB * 0.55), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: fmtCm(lidA) },
          { p1: pt(lidA * 0.72, ly0), p2: pt(lidA * 0.72, ly0 + lidB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: fmtCm(lidB) },
          { p1: pt(lidA * 0.30, ly0 + lidB), p2: pt(lidA * 0.30, ly0 + lidB + lidH), offset: 0, orientation: 'vertical', textOrientation: lidH >= 24 ? 'vertical' : 'horizontal', label: fmtCm(lidH) }
        );
      }
      if (emitBasePart) {
        doublePairPanels.push(
          { index: doublePairPanels.length, label: 'Base L', role: 'dust', x0: bx0 - baseExt, x1: bx0, width: baseExt },
          { index: doublePairPanels.length + 1, label: 'Base (A)', role: 'open', x0: bx0, x1: bx0 + A, width: A },
          { index: doublePairPanels.length + 2, label: 'Base R', role: 'dust', x0: bx0 + A, x1: bx0 + A + baseExt, width: baseExt }
        );
        doublePairDims.push(
          { p1: pt(bx0, B * 0.55), p2: pt(bx0 + A, B * 0.55), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: fmtCm(A) },
          { p1: pt(bx0 + A * 0.72, 0), p2: pt(bx0 + A * 0.72, B), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: fmtCm(B) },
          { p1: pt(bx0 + A * 0.25, B), p2: pt(bx0 + A * 0.25, B + H), offset: 0, orientation: 'vertical', textOrientation: H >= 24 ? 'vertical' : 'horizontal', label: fmtCm(H) },
          { p1: pt(bx0 + A * 0.50, B + H + bridgeGap), p2: pt(bx0 + A * 0.50, B + H + bridgeGap + baseMeta.innerH), offset: 0, orientation: 'vertical', textOrientation: baseMeta.innerH >= 24 ? 'vertical' : 'horizontal', label: fmtCm(baseMeta.innerH) },
          { p1: pt(bx0 + A * 0.75, B + H + bridgeGap + baseMeta.innerH), p2: pt(bx0 + A * 0.75, B + H + bridgeGap + baseMeta.innerH + baseMeta.lipH), offset: 0, orientation: 'vertical', textOrientation: 'horizontal', label: fmtCm(baseMeta.lipH) }
        );
      }
      return finalizeResult(doublePairPanels, doublePairDims);
    }

    // Default '4c-standard' (Supports Both / Base-Only / Lid-Only with compact pairing + Base-ONLY side dust-lip)
    const lidX0 = emitBasePart ? baseA4 + H + lipExtra + partGap + lidH : 0;
    const lidY0 = emitBasePart ? (baseB4 - lidB) * 0.5 : 0;
    let baseMeta = { wingInset: 0, lockFPH4: trayFPH };

    if (emitBasePart) {
      baseMeta = emitFourCornerTray(
        0,
        0,
        baseA4,
        baseB4,
        H,
        trayCornerLocks,
        trayTwoWalls,
        effectiveShowGlueMarks,
        false,
        false,
        effectiveShowTrayDustLip
      );
    }

    if (emitLidPart) {
      emitFourCornerTray(
        lidX0,
        lidY0,
        lidA,
        lidB,
        lidH,
        false,
        false,
        effectiveShowCoverGlueMarks,
        raw.showThumbNotch,
        false,
        false
      );
      emitLidWindow(lidX0, lidY0);
    }

    const trayLidPanels: PanelInfo[] = [];
    const trayLidDims: LinearDimension[] = [];
    if (emitBasePart) {
      trayLidPanels.push(
        { index: trayLidPanels.length, label: 'Base L', role: 'dust', x0: -H - lipExtra, x1: 0, width: H + lipExtra },
        { index: trayLidPanels.length + 1, label: trayAutoSwapped ? 'Base (B↔A)' : 'Base (A)', role: 'open', x0: 0, x1: baseA4, width: baseA4 },
        { index: trayLidPanels.length + 2, label: 'Base R', role: 'dust', x0: baseA4, x1: baseA4 + H + lipExtra, width: H + lipExtra }
      );
      trayLidDims.push(
        { p1: pt(0, baseB4 * 0.55), p2: pt(baseA4, baseB4 * 0.55), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${Number(baseA4.toFixed(2))} mm` },
        { p1: pt(baseA4 * 0.72, 0), p2: pt(baseA4 * 0.72, baseB4), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${Number(baseB4.toFixed(2))} mm` },
        { p1: pt(baseA4 * 0.3, baseB4), p2: pt(baseA4 * 0.3, baseB4 + H), offset: 0, orientation: 'vertical', textOrientation: H >= 24 ? 'vertical' : 'horizontal', label: `(H) ${Number(H.toFixed(2))} mm` },
        {
          p1: pt(baseA4 + H * 0.65, baseB4 - baseMeta.wingInset),
          p2: pt(baseA4 + H * 0.65, baseB4 + (trayCornerLocks ? baseMeta.lockFPH4 - baseMeta.wingInset : H)),
          offset: 0,
          orientation: 'vertical',
          textOrientation: trayFH >= 24 ? 'vertical' : 'horizontal',
          label: trayCornerLocks ? `(FPH) ${Number(baseMeta.lockFPH4.toFixed(2))} mm` : `(FH) ${Number(trayFH.toFixed(2))} mm`,
        }
      );
    }
    if (emitLidPart) {
      trayLidPanels.push(
        { index: trayLidPanels.length, label: 'Lid L', role: 'dust', x0: lidX0 - lidH, x1: lidX0, width: lidH },
        { index: trayLidPanels.length + 1, label: 'Lid (A+Δ)', role: 'lid', x0: lidX0, x1: lidX0 + lidA, width: lidA },
        { index: trayLidPanels.length + 2, label: 'Lid R', role: 'dust', x0: lidX0 + lidA, x1: lidX0 + lidA + lidH, width: lidH }
      );
      trayLidDims.push(
        { p1: pt(lidX0, lidY0 + lidB * 0.55), p2: pt(lidX0 + lidA, lidY0 + lidB * 0.55), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${Number(lidA.toFixed(2))} mm` },
        { p1: pt(lidX0 + lidA * 0.72, lidY0), p2: pt(lidX0 + lidA * 0.72, lidY0 + lidB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(Lid B) ${Number(lidB.toFixed(2))} mm` },
        { p1: pt(lidX0 + lidA * 0.3, lidY0 + lidB), p2: pt(lidX0 + lidA * 0.3, lidY0 + lidB + lidH), offset: 0, orientation: 'vertical', textOrientation: lidH >= 24 ? 'vertical' : 'horizontal', label: `(Lid H) ${Number(lidH.toFixed(2))} mm` }
      );
    }
    return finalizeResult(trayLidPanels, trayLidDims);
}

export function buildTray6StandardDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    trayDustLipWidth,
    A,
    B,
    H,
    trayTwoWalls,
    trayCornerLocks,
    trayWallLockCount,
    trayWallLockCountB,
    trayWallLockMargin,
    trayLidDelta,
    trayAutoSwapped,
    trayEffA,
    trayEffB,
    cornerFlapReliefMM,
    cornerFlapAngleMode,
    trayTPH,
    trayLW,
    trayFH,
    lockWallGap,
    trayFPH,
    DxT,
    DyT,
    DyT2,
    DxFT,
    trayLCI,
    trayCT2,
    TCR,
    thumbNotchDepth,
    emitThumbNotchEdge,
    effectiveShowTrayDustLip,
    effectiveShowGlueMarks,
    effectiveShowCoverGlueMarks,
    paths,
    emitCornerFlapGlueMarks,
    emitVertSlotCrease,
    emitRollOverLockWall,
    finalizeResult,
  } = ctx;
    const t6A = trayEffA;
    const t6B = trayEffB;
    const colWidths = [trayTPH, trayLW, H, t6B, H];
    const tx = [
      0,
      colWidths[0],
      colWidths[0] + colWidths[1],
      colWidths[0] + colWidths[1] + colWidths[2],
      colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3],
      colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3] + colWidths[4],
    ];
    const slotDepth = Math.max(0.9, Math.min(4.5, Number((1.5 * d).toFixed(2))));
    const slotEdge = Math.max(lockWallGap + 0.5, trayFPH - trayLCI);

    // Cover vertical oversizing (+trayLidDelta total => -lidYOff bottom, +lidYOff top), subtracting from cover flap heights so outer cut blades stay aligned with base
    const lidYOff = trayLidDelta * 0.5;
    const yLidBot = -lidYOff;
    const yLidTop = t6A + lidYOff;
    const lidSpanY = t6A + trayLidDelta;

    // Left outer edge of Col 0 (TPH): optional semicircular thumb notch curving +X
    const effNotchR6 = Math.min(TCR, lidSpanY * 0.18, trayTPH * 0.45);
    if (raw.showThumbNotch && effNotchR6 >= 1) {
      const n6 = emitThumbNotchEdge(pt(tx[0], yLidBot), pt(tx[0], yLidTop), 1, 0, effNotchR6, Math.min(thumbNotchDepth, trayTPH * 0.8));
      paths.push({ type: 'cut', segments: [...n6.lead, ...n6.notch, ...n6.tail] });
    } else {
      paths.push({ type: 'cut', segments: [line('cut', pt(tx[0], yLidBot), pt(tx[0], yLidTop))] });
    }

    // Vertical creases: tx[1] spans Lid [yLidBot..yLidTop], tx[2] spans Spine [0..t6A]; tx[3] & tx[4] carry corner lock or roll-over slots
    paths.push({ type: 'crease', segments: [line('crease', pt(tx[1], yLidBot), pt(tx[1], yLidTop))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(tx[2], 0), pt(tx[2], t6A))] });
    if (trayCornerLocks) {
      const vSlot1Start = Math.min(t6A * 0.42, trayCT2);
      const vSlot1End = Math.min(t6A * 0.48, vSlot1Start + trayLCI);
      const vSlot2Start = Math.max(t6A * 0.52, t6A - trayCT2 - trayLCI);
      const vSlot2End = Math.max(t6A * 0.58, t6A - trayCT2);
      emitVertSlotCrease(tx[3], 0, t6A, 1, slotDepth, vSlot1Start, vSlot1End, vSlot2Start, vSlot2End);
      if (!trayTwoWalls) {
        emitVertSlotCrease(tx[4], 0, t6A, -1, slotDepth, vSlot1Start, vSlot1End, vSlot2Start, vSlot2End);
      }
    } else {
      paths.push({ type: 'crease', segments: [line('crease', pt(tx[3], 0), pt(tx[3], t6A))] });
      if (!trayTwoWalls) {
        paths.push({ type: 'crease', segments: [line('crease', pt(tx[4], 0), pt(tx[4], t6A))] });
      }
    }

    // Right outer wall (Col 4, span t6A): when Two Walls enabled, uses Length lock count (trayWallLockCount)
    if (trayTwoWalls) {
      emitRollOverLockWall(tx[4], 0, 0, 1, 1, 0, t6A, H, 0, true, trayWallLockCount, raw.showThumbNotch);
    } else {
      paths.push({ type: 'cut', segments: [line('cut', pt(tx[5], 0), pt(tx[5], t6A))] });
    }

    const emitTray6End = (baseAnchorY: number, dir: 1 | -1) => {
      const lidAnchorY = baseAnchorY + dir * lidYOff;
      const wallH = trayCornerLocks || trayTwoWalls ? H : trayFH;
      const lidFlapH = Math.max(4, wallH - lidYOff);
      const cornerH = trayCornerLocks ? trayFPH : trayFH;

      const yLid = lidAnchorY + dir * lidFlapH;
      const yWall = baseAnchorY + dir * wallH;
      const yCorner = baseAnchorY + dir * cornerH;

      const rel6 =
        wallH >= 10 && H >= 10
          ? Math.min(cornerFlapReliefMM, Math.max(3, Math.min(wallH * 0.3, H * 0.3)))
          : Math.min(cornerFlapReliefMM, wallH * 0.24, H * 0.24);
      const rel6Lid =
        lidFlapH >= 10 && trayTPH >= 10
          ? Math.min(cornerFlapReliefMM, Math.max(3, Math.min(lidFlapH * 0.3, trayTPH * 0.3)))
          : Math.min(cornerFlapReliefMM, lidFlapH * 0.24, trayTPH * 0.24);
      const taper6 =
        cornerFlapAngleMode === 'taper-15'
          ? Math.min((H - 2 * rel6) * 0.28, Math.max(0, wallH - rel6) * Math.tan(INDUSTRY_CONSTANTS.TRAY_4C_FLAP_TAPER_DEG * DEG2RAD))
          : 0;
      const taper6Lid =
        cornerFlapAngleMode === 'taper-15'
          ? Math.min((trayTPH - 2 * rel6Lid) * 0.28, Math.max(0, lidFlapH - rel6Lid) * Math.tan(INDUSTRY_CONSTANTS.TRAY_4C_FLAP_TAPER_DEG * DEG2RAD))
          : 0;

      const effDy1 = Math.min(DyT, lidFlapH * 0.35);
      const effDy = Math.min(DyT, cornerH * 0.35);
      const effDyW2 = Math.min(DyT2, cornerH * 0.35);
      const yRel1Lid = lidAnchorY + dir * rel6Lid;
      const yRel = baseAnchorY + dir * rel6;
      const yRelW2 = baseAnchorY + dir * effDyW2;
      const yRelR = baseAnchorY + dir * DxT;
      const yTabShoulder = baseAnchorY + dir * slotEdge;
      const shoulderDrop = Math.min(3, Math.max(1, DxT * 0.65));
      const yTabStart = baseAnchorY + dir * Math.max(DxT + 0.5, slotEdge - shoulderDrop);
      const notchHalf = effDy * 0.5;
      const notchHalf1 = effDy1 * 0.5;

      // Col 0 (TPH cover flap): Exact match to image_6a3ea58d.png — dual 45° base reliefs, straight outer edge, mild taper (or straight) wall edge
      paths.push({ type: 'crease', isGlueHinge: true, segments: [line('crease', pt(tx[0], lidAnchorY), pt(tx[1], lidAnchorY))] });
      paths.push({
        type: 'cut',
        isGlueFlap: true,
        segments: polylineToSegments('cut', [
          pt(tx[0], lidAnchorY),
          pt(tx[0] + rel6Lid, yRel1Lid),
          pt(tx[0] + rel6Lid, yLid),
          pt(tx[1] - rel6Lid - taper6Lid, yLid),
          pt(tx[1] - rel6Lid, yRel1Lid),
          pt(tx[1], lidAnchorY),
        ]),
      });
      emitCornerFlapGlueMarks(
        lidAnchorY,
        yLid,
        tx[0] + rel6Lid,
        tx[1] - rel6Lid,
        tx[1] - rel6Lid - taper6Lid,
        'y',
        effectiveShowCoverGlueMarks
      );

      // Col 1 (LW cover): top/bottom flap height reduced by lidYOff so outer cut knife sits collinearly at yLid
      paths.push({ type: 'crease', segments: [line('crease', pt(tx[1], lidAnchorY), pt(tx[2], lidAnchorY))] });
      const lwTopY = yLid;
      const notchP1L = pt(tx[1] + notchHalf1, lidAnchorY + dir * notchHalf1);
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(tx[1], lidAnchorY),
          notchP1L,
          pt(tx[1], lidAnchorY + dir * effDy1),
          pt(tx[1], lwTopY),
          pt(tx[2], lwTopY),
          pt(tx[2], baseAnchorY),
        ]),
      });
      const diagLW = Math.min(Math.abs(lwTopY - lidAnchorY), trayLW);
      paths.push({ type: 'crease', segments: [line('crease', notchP1L, pt(tx[1] + diagLW, lwTopY))] });

      // Col 2 (H spine): locking tab flap (if Corner Locks) OR glued corner flap (3/5 mm relief + 15°/0° taper)
      if (trayCornerLocks) {
        paths.push({ type: 'crease', segments: [line('crease', pt(tx[2], baseAnchorY), pt(tx[3], baseAnchorY))] });
        const xWallL = tx[3] + lockWallGap;
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(tx[2], baseAnchorY),
            pt(tx[2] + DyT2, yRelW2),
            pt(tx[2] + DxFT, yCorner),
            pt(xWallL, yCorner),
          ]),
        });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(xWallL, yTabShoulder),
            pt(tx[3] - DxT, yTabStart),
            pt(tx[3] - DxT, yRelR),
            pt(tx[3], baseAnchorY),
          ]),
        });
      } else {
        // Col 2 (H spine): Exact match to image_6a3ea58d.png — dual 45° base reliefs, straight outer edge, mild taper (or straight) inner edge
        paths.push({ type: 'crease', isGlueHinge: true, segments: [line('crease', pt(tx[2], baseAnchorY), pt(tx[3], baseAnchorY))] });
        paths.push({
          type: 'cut',
          isGlueFlap: true,
          segments: polylineToSegments('cut', [
            pt(tx[2], baseAnchorY),
            pt(tx[2] + rel6, yRel),
            pt(tx[2] + rel6, yWall),
            pt(tx[3] - rel6 - taper6, yWall),
            pt(tx[3] - rel6, yRel),
            pt(tx[3], baseAnchorY),
          ]),
        });
        emitCornerFlapGlueMarks(
          baseAnchorY,
          yWall,
          tx[2] + rel6,
          tx[3] - rel6,
          tx[3] - rel6 - taper6,
          'y',
          effectiveShowGlueMarks
        );
      }

      // Col 3 (t6B shorter side wall): carries the two 45° diagonal creases + optional 15 mm side dust-lip!
      // CRITICAL FOLDING RULE: 45° diagonal creases MUST extend continuously past wallH all the way to wallH + lipW6!
      const lipW6 = effectiveShowTrayDustLip ? trayDustLipWidth : 0;
      const diagReach6 = Math.min(wallH + lipW6, t6B * 0.5);
      const yDiagEnd6 = baseAnchorY + dir * diagReach6;

      if (trayTwoWalls) {
        emitRollOverLockWall(tx[3], baseAnchorY, 1, 0, 0, dir, t6B, wallH, lockWallGap, false, trayWallLockCountB, false, 'trayWallLockCountB');
      } else if (trayCornerLocks) {
        const s1A = tx[3] + slotEdge;
        const s1B = s1A + trayLCI;
        const s2B = tx[4] - slotEdge;
        const s2A = s2B - trayLCI;
        const effSD6 = Math.min(slotDepth, Math.max(0.6, trayLCI * 0.35));
        paths.push({ type: 'crease', segments: [line('crease', pt(tx[3], baseAnchorY), pt(s1A, baseAnchorY))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(s1A, baseAnchorY),
            pt(s1A + effSD6, baseAnchorY - dir * effSD6),
            pt(s1B - effSD6, baseAnchorY - dir * effSD6),
            pt(s1B, baseAnchorY),
          ]),
        });
        paths.push({ type: 'crease', segments: [line('crease', pt(s1B, baseAnchorY), pt(s2A, baseAnchorY))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(s2A, baseAnchorY),
            pt(s2A + effSD6, baseAnchorY - dir * effSD6),
            pt(s2B - effSD6, baseAnchorY - dir * effSD6),
            pt(s2B, baseAnchorY),
          ]),
        });
        paths.push({ type: 'crease', segments: [line('crease', pt(s2B, baseAnchorY), pt(tx[4], baseAnchorY))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(tx[3], baseAnchorY),
            pt(tx[3] + lockWallGap, baseAnchorY + dir * lockWallGap),
            pt(tx[3] + lockWallGap, yWall),
          ]),
        });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(tx[4] - lockWallGap, yWall),
            pt(tx[4] - lockWallGap, baseAnchorY + dir * lockWallGap),
            pt(tx[4], baseAnchorY),
          ]),
        });
        if (effectiveShowTrayDustLip) {
          const lipBev6 = Math.min(5.0, lipW6 * 0.35, t6B * 0.12);
          const xL6 = tx[3] + lockWallGap;
          const xR6 = tx[4] - lockWallGap;
          paths.push({ type: 'crease', segments: [line('crease', pt(xL6, yWall), pt(xR6, yWall))] });
          paths.push({
            type: 'cut',
            segments: polylineToSegments('cut', [
              pt(xL6, yWall),
              pt(xL6 + lipBev6, yWall + dir * lipW6),
              pt(xR6 - lipBev6, yWall + dir * lipW6),
              pt(xR6, yWall),
            ]),
          });
        } else {
          paths.push({ type: 'cut', segments: [line('cut', pt(tx[3] + lockWallGap, yWall), pt(tx[4] - lockWallGap, yWall))] });
        }
        // Continuous 45° diagonal creases past wallH into 15 mm dust-lip!
        paths.push({ type: 'crease', segments: [line('crease', pt(tx[3] + lockWallGap, baseAnchorY + dir * lockWallGap), pt(tx[3] + diagReach6, yDiagEnd6))] });
        paths.push({ type: 'crease', segments: [line('crease', pt(tx[4] - lockWallGap, baseAnchorY + dir * lockWallGap), pt(tx[4] - diagReach6, yDiagEnd6))] });
      } else {
        paths.push({ type: 'crease', segments: [line('crease', pt(tx[3], baseAnchorY), pt(tx[4], baseAnchorY))] });
        const notchP3L = pt(tx[3] + notchHalf, baseAnchorY + dir * notchHalf);
        const notchP3R = pt(tx[4] - notchHalf, baseAnchorY + dir * notchHalf);
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(tx[3], baseAnchorY),
            notchP3L,
            pt(tx[3], baseAnchorY + dir * effDy),
            pt(tx[3], yWall),
          ]),
        });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(tx[4], yWall),
            pt(tx[4], baseAnchorY + dir * effDy),
            notchP3R,
            pt(tx[4], baseAnchorY),
          ]),
        });
        if (effectiveShowTrayDustLip) {
          const lipBev6 = Math.min(5.0, lipW6 * 0.35, t6B * 0.12);
          paths.push({ type: 'crease', segments: [line('crease', pt(tx[3], yWall), pt(tx[4], yWall))] });
          paths.push({
            type: 'cut',
            segments: polylineToSegments('cut', [
              pt(tx[3], yWall),
              pt(tx[3] + lipBev6, yWall + dir * lipW6),
              pt(tx[4] - lipBev6, yWall + dir * lipW6),
              pt(tx[4], yWall),
            ]),
          });
        } else {
          paths.push({ type: 'cut', segments: [line('cut', pt(tx[3], yWall), pt(tx[4], yWall))] });
        }
        // Continuous 45° diagonal creases extending past wallH all the way to wallH + lipW6!
        paths.push({ type: 'crease', segments: [line('crease', notchP3L, pt(tx[3] + diagReach6, yDiagEnd6))] });
        paths.push({ type: 'crease', segments: [line('crease', notchP3R, pt(tx[4] - diagReach6, yDiagEnd6))] });
      }

      // Col 4 (H front wall, mirrored): 3/5 mm relief + 15°/0° taper
      if (trayCornerLocks) {
        paths.push({ type: 'crease', segments: [line('crease', pt(tx[4], baseAnchorY), pt(tx[5], baseAnchorY))] });
        const xWallR = tx[4] - lockWallGap;
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(tx[4], baseAnchorY),
            pt(tx[4] + DxT, yRelR),
            pt(tx[4] + DxT, yTabStart),
            pt(xWallR, yTabShoulder),
          ]),
        });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(xWallR, yCorner),
            pt(tx[5] - DxFT, yCorner),
            pt(tx[5] - DyT2, yRelW2),
            pt(tx[5], baseAnchorY),
          ]),
        });
      } else {
        // Col 4 (H front wall, mirrored): Exact match to image_6a3ea58d.png — dual 45° base reliefs, straight outer edge, mild taper (or straight) wall edge
        paths.push({ type: 'crease', isGlueHinge: true, segments: [line('crease', pt(tx[4], baseAnchorY), pt(tx[5], baseAnchorY))] });
        paths.push({
          type: 'cut',
          isGlueFlap: true,
          segments: polylineToSegments('cut', [
            pt(tx[4], baseAnchorY),
            pt(tx[4] + rel6, yRel),
            pt(tx[4] + rel6 + taper6, yWall),
            pt(tx[5] - rel6, yWall),
            pt(tx[5] - rel6, yRel),
            pt(tx[5], baseAnchorY),
          ]),
        });
        emitCornerFlapGlueMarks(
          baseAnchorY,
          yWall,
          tx[5] - rel6,
          tx[4] + rel6,
          tx[4] + rel6 + taper6,
          'y',
          effectiveShowGlueMarks
        );
      }
    };

    emitTray6End(t6A, 1);
    emitTray6End(0, -1);

    const tPanels: PanelInfo[] = [
      { index: 0, label: 'TPH', role: 'dust', x0: tx[0], x1: tx[1], width: colWidths[0] },
      { index: 1, label: 'LW', role: 'lid', x0: tx[1], x1: tx[2], width: colWidths[1] },
      { index: 2, label: 'H', role: 'dust', x0: tx[2], x1: tx[3], width: colWidths[2] },
      { index: 3, label: trayAutoSwapped ? 'A↔B' : 'B', role: 'open', x0: tx[3], x1: tx[4], width: colWidths[3] },
      { index: 4, label: 'H', role: 'dust', x0: tx[4], x1: tx[5], width: colWidths[4] },
    ];
    return finalizeResult(tPanels, [
      { p1: pt(tx[0], t6A * 0.45), p2: pt(tx[1], t6A * 0.45), offset: 0, orientation: 'horizontal', textOrientation: colWidths[0] < 26 ? 'vertical' : 'horizontal', label: `(TPH) ${Number(colWidths[0].toFixed(2))} mm` },
      { p1: pt(tx[1], t6A * 0.45), p2: pt(tx[2], t6A * 0.45), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(LW) ${Number(colWidths[1].toFixed(2))} mm` },
      { p1: pt(tx[2], t6A * 0.45), p2: pt(tx[3], t6A * 0.45), offset: 0, orientation: 'horizontal', textOrientation: colWidths[2] < 26 ? 'vertical' : 'horizontal', label: `(H) ${Number(colWidths[2].toFixed(2))} mm` },
      { p1: pt(tx[3], t6A * 0.45), p2: pt(tx[4], t6A * 0.45), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(${trayAutoSwapped ? 'A' : 'B'}) ${Number(colWidths[3].toFixed(2))} mm` },
      { p1: pt(tx[4], t6A * 0.45), p2: pt(tx[5], t6A * 0.45), offset: 0, orientation: 'horizontal', textOrientation: colWidths[4] < 26 ? 'vertical' : 'horizontal', label: `(H) ${Number(colWidths[4].toFixed(2))} mm` },
      { p1: pt(tx[1] + trayLW * 0.35, yLidBot), p2: pt(tx[1] + trayLW * 0.35, yLidTop), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(Lid A) ${Number(lidSpanY.toFixed(2))} mm` },
      { p1: pt(tx[3] + t6B * 0.72, 0), p2: pt(tx[3] + t6B * 0.72, t6A), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(${trayAutoSwapped ? 'B' : 'A'}) ${Number(t6A.toFixed(2))} mm` },
      ...(trayCornerLocks
        ? [
            { p1: pt(tx[2] + H * 0.5, t6A), p2: pt(tx[2] + H * 0.5, t6A + trayFPH), offset: 0, orientation: 'vertical' as const, textOrientation: (trayFPH >= 24 ? 'vertical' : 'horizontal') as 'vertical' | 'horizontal', label: `(FPH) ${Number(trayFPH.toFixed(2))} mm` },
            ...(trayTwoWalls
              ? []
              : [
                  { p1: pt(tx[4] - slotEdge - trayLCI, A + 5), p2: pt(tx[4] - slotEdge, A + 5), offset: 0, orientation: 'horizontal' as const, textOrientation: 'horizontal' as const, label: `(LCI) ${Number(trayLCI.toFixed(2))} mm` },
                ]),
          ]
        : [
            { p1: pt(tx[4] + H * 0.55, A), p2: pt(tx[4] + H * 0.55, A + trayFH), offset: 0, orientation: 'vertical' as const, textOrientation: (trayFH >= 24 ? 'vertical' : 'horizontal') as 'vertical' | 'horizontal', label: `(FH) ${Number(trayFH.toFixed(2))} mm` },
          ]),
    ]);
}

export function buildTray6DoubleLidDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    trayDustLipWidth,
    A,
    B,
    H,
    isCorrBoard,
    trayMailerLidStyle,
    trayMailerWallScope,
    mailerHasDoubleWalls,
    trayWallLockCount,
    trayWallLockCountB,
    trayWallLockMargin,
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
    trayMailerLidW,
    trayMailerLidB,
    trayMailerNoWingOption,
    trayMailerCarrySlot,
    trayMailerSideFlapW,
    trayMailerClosingFlapH,
    showVentHoles,
    TCR,
    thumbNotchDepth,
    emitThumbNotchEdge,
    effectiveShowTuckLock,
    effectiveShowTrayDustLip,
    paths,
    emitRollOverLockWall,
    buildFilletedMixedSegments,
    emitUniversalTuckLockCrease,
    emitUniversalTuckLockTabEdge,
    finalizeResult,
  } = ctx;
    const bridgeH = DC;
    const flapW = Math.max(8, H - d);
    const yBaseBot = -trayBaseOverhang;
    const yBaseTop = B + trayBaseOverhang;
    const baseSpanB = yBaseTop - yBaseBot;

    const isLongFlap = trayMailerFlapLen >= H + bridgeH - 1e-6;
    const reliefRise = flapW >= 12 ? Math.min(3.5, Math.max(3.0, flapW * 0.25)) : Math.min(3.0, Math.max(1.5, flapW * 0.25));
    const xSplitShort = Math.min(
      H - 3,
      Math.max(4, Math.min(H * 0.58, trayMailerFlapLen * 0.48))
    );
    const xTakeoff = isLongFlap ? H : xSplitShort;
    const flapTaper = isLongFlap
      ? Math.min(flapW * 0.45, Math.max(6, (trayMailerFlapLen - H) * 0.35))
      : Math.min(flapW * 0.45, Math.max(reliefRise + 1.5, (trayMailerFlapLen - xSplitShort) * 0.28));
    const lidLeftX = (A - trayMailerLidW) * 0.5;
    const lidRightX = lidLeftX + trayMailerLidW;
    const backH = H + bridgeH;
    const yLid0 = yBaseTop + backH;
    const yLid1 = yLid0 + trayMailerLidB;
    let lipW4cActive = 0;
    const pizzaSideH = Math.max(12, H - (isCorrBoard ? 2.0 : 0.0));
    const pizzaSideLipW =
      trayMailerWallScope === 'front' && trayMailerNoWingOption === 'side-extensions'
        ? trayDustLipWidth
        : 0;

    if (trayMailerWallScope === '4c-web') {
      // CSW IS THE CORNER SEGMENT WIDTH HERE TOO (EVF41041, expression 3, no min/max). It used to be H*0.08 clamped to
      // 2..5, a number nothing in his files states.
      const cornerStep = Math.max(0, Number(raw.CSW ?? INDUSTRY_CONSTANTS.TRAY_4C_CORNER_SEGMENT_MM));
      const webBotDiag = Math.max(4, H - cornerStep);
      const lipW4c = effectiveShowTrayDustLip ? trayDustLipWidth : 0;
      const lipBevel4c = Math.min(5.0, lipW4c * 0.35, baseSpanB * 0.12);
      lipW4cActive = lipW4c;

      // Base floor creases + rear/front wall creases
      paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseBot), pt(0, yBaseTop))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(A, yBaseBot), pt(A, yBaseTop))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseTop), pt(A, yBaseTop))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseBot), pt(A, yBaseBot))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseTop), pt(0, yLid0))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(A, yBaseTop), pt(A, yLid0))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseBot), pt(0, yBaseBot - H))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(A, yBaseBot), pt(A, yBaseBot - H))] });

      // Horizontal web-to-side-wall boundaries are CREASES (unsevered leak-proof gussets)
      paths.push({ type: 'crease', segments: [line('crease', pt(-H, yBaseTop), pt(0, yBaseTop))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(-H, yBaseBot), pt(0, yBaseBot))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(A, yBaseTop), pt(A + H, yBaseTop))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(A, yBaseBot), pt(A + H, yBaseBot))] });

      // 45° diagonal fold creases inside the 4 corner web squares
      paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseTop), pt(-H, yBaseTop + H))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(A, yBaseTop), pt(A + H, yBaseTop + H))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseBot), pt(-webBotDiag, yBaseBot - webBotDiag))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(A, yBaseBot), pt(A + webBotDiag, yBaseBot - webBotDiag))] });

      if (effectiveShowTuckLock) {
        emitUniversalTuckLockTabEdge(pt(0, yBaseBot - H), pt(A, yBaseBot - H), 0, -1, H, {
          pairKey: 'tuck-lock:tray-6-double-lid:base-front<->lid-front',
          kind: 'tuck-lock',
          // The lid front's own edge, named where the lid is drawn; only one lid branch runs per build.
          slotSpan: Math.abs(lidRightX - lidLeftX),
        });
      } else {
        paths.push({ type: 'cut', segments: [line('cut', pt(0, yBaseBot - H), pt(A, yBaseBot - H))] });
      }

      // Left side outer perimeter + optional dust-lip / raised side extension
      if (lipW4c > 0) {
        paths.push({ type: 'crease', segments: [line('crease', pt(-H, yBaseBot), pt(-H, yBaseTop))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(-H, yBaseBot),
            pt(-H - lipW4c, yBaseBot + lipBevel4c),
            pt(-H - lipW4c, yBaseTop - lipBevel4c),
            pt(-H, yBaseTop),
          ]),
        });
      } else {
        paths.push({ type: 'cut', segments: [line('cut', pt(-H, yBaseBot), pt(-H, yBaseTop))] });
      }
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [pt(-H, yBaseTop), pt(-H, yBaseTop + H), pt(0, yBaseTop + H)]),
      });
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(-H, yBaseBot),
          pt(-H, yBaseBot - webBotDiag),
          pt(-webBotDiag, yBaseBot - webBotDiag),
          pt(-webBotDiag, yBaseBot - H),
          pt(0, yBaseBot - H),
        ]),
      });

      // Right side outer perimeter + optional dust-lip / raised side extension
      if (lipW4c > 0) {
        paths.push({ type: 'crease', segments: [line('crease', pt(A + H, yBaseBot), pt(A + H, yBaseTop))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(A + H, yBaseBot),
            pt(A + H + lipW4c, yBaseBot + lipBevel4c),
            pt(A + H + lipW4c, yBaseTop - lipBevel4c),
            pt(A + H, yBaseTop),
          ]),
        });
      } else {
        paths.push({ type: 'cut', segments: [line('cut', pt(A + H, yBaseBot), pt(A + H, yBaseTop))] });
      }
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [pt(A + H, yBaseTop), pt(A + H, yBaseTop + H), pt(A, yBaseTop + H)]),
      });
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(A + H, yBaseBot),
          pt(A + H, yBaseBot - webBotDiag),
          pt(A + webBotDiag, yBaseBot - webBotDiag),
          pt(A + webBotDiag, yBaseBot - H),
          pt(A, yBaseBot - H),
        ]),
      });
    } else if (trayMailerWallScope === 'side-locks') {
      // Same rule as emitRollOverLockWall (C-124 / C-125): the width is his and never shrinks, the count comes down to what
      // fits between the two edge margins and says so with the numbers, and if not one fits the locks are cancelled with
      // the reason. The edge margin is HIS: default 20 mm, minimum 5 mm. The first and the last lock sit at that margin from
      // their own end and the ones between them are spread evenly; the placement is computed, never typed.
      const requested = Math.max(0, Math.round(trayWallLockCountB));
      const tabW = Math.max(0, trayWallTabWidth);
      const SIDE_LOCK_MARGIN_MIN = 5; // mm, HIS minimum
      const marginTyped = Number.isFinite(trayWallLockMargin) ? trayWallLockMargin : 20;
      const edgeMargin = Math.max(SIDE_LOCK_MARGIN_MIN, marginTyped);
      const fitsCount = tabW > 0 ? Math.max(0, Math.floor((baseSpanB - 2 * edgeMargin) / tabW)) : 0;
      const lockCount = Math.min(requested, fitsCount);
      const sideStep = lockCount > 1 ? (baseSpanB - 2 * edgeMargin - tabW) / (lockCount - 1) : 0;
      const sideCenter: number[] = [];
      for (let i = 0; i < lockCount; i++) {
        sideCenter.push(lockCount > 1 ? edgeMargin + i * sideStep + tabW * 0.5 : (baseSpanB - tabW) * 0.5 + tabW * 0.5);
      }
      const sideGap = lockCount > 1 ? sideStep - tabW : 0;
      const pitch = lockCount > 1 ? sideStep : baseSpanB;
      if (requested > 0) {
        const firstStart = lockCount > 1 ? edgeMargin : (baseSpanB - tabW) * 0.5;
        // The margin is nominal and symmetric, so the last lock ends the same distance from ITS edge as the first starts from
        // its own - the same statement the roll-over wall makes (C-127). Reporting an absolute position here read as if the
        // last lock sat 180 mm from the far edge on a 200 mm wall.
        const lastEndsFromFar = lockCount > 1 ? edgeMargin : (baseSpanB - tabW) * 0.5;
        const placement =
          `Placement on the ${baseSpanB.toFixed(2)} mm wall: the first lock starts ${firstStart.toFixed(2)} mm from the edge, ` +
          `the last ends ${lastEndsFromFar.toFixed(2)} mm from its own edge, the gap between locks is ${sideGap.toFixed(2)} mm, ` +
          `and the edge margin is ${edgeMargin.toFixed(2)} mm${lockCount > 1 ? '' : ' (a single lock is centred)'}.`;
        if (lockCount === 0) {
          ctx.clampField('trayWallLockCountB', requested, 0);
          ctx.noteField('trayWallLockCountB',
            `The ${requested} side lock(s) ${tabW.toFixed(2)} mm wide are cancelled: the span is ${baseSpanB.toFixed(2)} mm, ` +
            `the edge margin is ${edgeMargin.toFixed(2)} mm at each end, and one lock between them needs ` +
            `${(2 * edgeMargin + tabW).toFixed(2)} mm. A narrower lock, or a smaller edge margin, would fit.`);
        } else if (lockCount < requested) {
          ctx.clampField('trayWallLockCountB', requested, lockCount);
          ctx.noteField('trayWallLockCountB',
            `${requested} side lock(s) ${tabW.toFixed(2)} mm wide do not fit a ${baseSpanB.toFixed(2)} mm span with the ` +
            `${edgeMargin.toFixed(2)} mm edge margin at each end, so ${lockCount} are drawn at the width you typed - the count ` +
            `was reduced, not the size. ${placement}`);
        } else {
          ctx.noteField('trayWallLockCountB', placement);
        }
      }
      const slotSpan = Math.min(pitch - 2, receivingLockWidth(tabW).width);
      // The side lock's receiving depth follows the same board rule as the roll-over wall (C-128): 2 x board, floored at his
      // 3.00 mm on folding board and 5.00 mm on corrugated, and bounded by the wall it is cut in.
      const useRectSideSlots = d >= 1.5 - 1e-6;
      const sideRecv = receivingLockDepth(d, useRectSideSlots);
      const sideRecvCap = Math.max(8, H - d) * 0.9;
      const slotD = Math.min(sideRecvCap, sideRecv.depth);
      const rectSideThick = Math.min(sideRecvCap, sideRecv.depth);
      const slotBev = Math.min(slotD * 0.85, slotSpan * 0.22);
      const innerSideW = Math.max(8, H - d);
      const tabOut = Math.max(1.5, Math.min(10, trayWallTabHeight + 1.0));
      const tabBev = Math.min(trayWallTabTaper + 1.0, tabOut * 0.85, tabW * 0.24);
      const dustW = Math.max(8, H * 0.85);
      const dustBevelY = Math.min(H * 0.45, dustW * 0.65);

      paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseTop), pt(A, yBaseTop))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseBot), pt(A, yBaseBot))] });

      const emitSideLockCrease = (cxPos: number, inDirX: 1 | -1) => {
        let yCur = yBaseBot;
        for (let i = 0; i < lockCount; i++) {
          const yc = yBaseBot + sideCenter[i];
          const sY1 = yc - slotSpan * 0.5;
          const sY2 = yc + slotSpan * 0.5;
          if (sY1 > yCur + 1e-4) {
            paths.push({ type: 'crease', segments: [line('crease', pt(cxPos, yCur), pt(cxPos, sY1))] });
          }
          if (useRectSideSlots) {
            paths.push({
              type: 'cut',
              segments: polylineToSegments('cut', [
                pt(cxPos, sY1),
                pt(cxPos + inDirX * rectSideThick, sY1),
                pt(cxPos + inDirX * rectSideThick, sY2),
                pt(cxPos, sY2),
                pt(cxPos, sY1),
              ]),
            });
          } else {
            paths.push({
              type: 'cut',
              segments: polylineToSegments('cut', [
                pt(cxPos, sY1),
                pt(cxPos + inDirX * slotD, sY1 + slotBev),
                pt(cxPos + inDirX * slotD, sY2 - slotBev),
                pt(cxPos, sY2),
              ]),
            });
          }
          yCur = sY2;
        }
        if (yBaseTop > yCur + 1e-4) {
          paths.push({ type: 'crease', segments: [line('crease', pt(cxPos, yCur), pt(cxPos, yBaseTop))] });
        }
      };
      emitSideLockCrease(0, 1);
      emitSideLockCrease(A, -1);

      const emitSideLockWing = (xSeam: number, dirX: 1 | -1) => {
        const xCrease = xSeam + dirX * H;
        const xOuter = xCrease + dirX * innerSideW;
        paths.push({ type: 'crease', segments: [line('crease', pt(xCrease, yBaseBot), pt(xCrease, yBaseTop))] });
        paths.push({ type: 'cut', segments: [line('cut', pt(xSeam, yBaseTop), pt(xOuter, yBaseTop))] });
        paths.push({ type: 'cut', segments: [line('cut', pt(xSeam, yBaseBot), pt(xOuter, yBaseBot))] });
        const outerPts: Point[] = [pt(xOuter, yBaseBot)];
        for (let i = 0; i < lockCount; i++) {
          const yc = yBaseBot + sideCenter[i];
          const tY1 = yc - tabW * 0.5;
          const tY2 = yc + tabW * 0.5;
          outerPts.push(
            pt(xOuter, tY1),
            pt(xOuter + dirX * tabOut, tY1 + tabBev),
            pt(xOuter + dirX * tabOut, tY2 - tabBev),
            pt(xOuter, tY2)
          );
        }
        outerPts.push(pt(xOuter, yBaseTop));
        paths.push({ type: 'cut', segments: polylineToSegments('cut', outerPts) });
      };
      emitSideLockWing(0, -1);
      emitSideLockWing(A, 1);

      if (effectiveShowTuckLock) {
        emitUniversalTuckLockTabEdge(pt(0, yBaseBot - H), pt(A, yBaseBot - H), 0, -1, H, {
          pairKey: 'tuck-lock:tray-6-double-lid:base-front<->lid-front',
          kind: 'tuck-lock',
          // The lid front's own edge, named where the lid is drawn; only one lid branch runs per build.
          slotSpan: Math.abs(lidRightX - lidLeftX),
        });
      } else {
        paths.push({ type: 'cut', segments: [line('cut', pt(0, yBaseBot - H), pt(A, yBaseBot - H))] });
      }
      const emitCornerDust = (xSeam: number, outDirX: 1 | -1, yBase: number, dirY: 1 | -1) => {
        paths.push({ type: 'crease', segments: [line('crease', pt(xSeam, yBase), pt(xSeam, yBase + dirY * H))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(xSeam, yBase),
            pt(xSeam + outDirX * dustW, yBase + dirY * dustBevelY),
            pt(xSeam + outDirX * dustW, yBase + dirY * H),
            pt(xSeam, yBase + dirY * H),
          ]),
        });
      };
      emitCornerDust(0, -1, yBaseTop, 1);
      emitCornerDust(A, 1, yBaseTop, 1);
      emitCornerDust(0, -1, yBaseBot, -1);
      emitCornerDust(A, 1, yBaseBot, -1);
    } else if (trayMailerWallScope === 'front') {
      // Pizza Box (matches v4.0 FF.jsx): Front roll-over wall + -2mm lower side walls on corrugated + optional side lip
      paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseBot), pt(0, yBaseTop))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(A, yBaseBot), pt(A, yBaseTop))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseTop), pt(A, yBaseTop))] });

      emitRollOverLockWall(0, yBaseBot, 1, 0, 0, -1, A, H, 0, true, trayWallLockCount, raw.showThumbNotch);
      paths.push({ type: 'cut', segments: [line('cut', pt(0, yBaseBot), pt(0, yBaseBot - H))] });
      paths.push({ type: 'cut', segments: [line('cut', pt(A, yBaseBot), pt(A, yBaseBot - H))] });

      const backStep = Math.max(1, Math.min(2.5, d * 1.5));
      const frontTipW = Math.max(6, pizzaSideH * 0.55);
      const pLipBev = Math.min(5.0, pizzaSideLipW * 0.35, baseSpanB * 0.12);
      const emitPizzaSide = (xSeam: number, dirX: 1 | -1, xLidCorner: number) => {
        const xOuter = xSeam + dirX * pizzaSideH;
        const xInTip = xOuter - dirX * frontTipW;
        paths.push({ type: 'crease', segments: [line('crease', pt(xOuter, yBaseTop), pt(xSeam, yBaseTop))] });
        paths.push({ type: 'cut', segments: [line('cut', pt(xSeam, yBaseTop), pt(xSeam, yBaseTop + H - backStep))] });
        paths.push({ type: 'cut', segments: [line('cut', pt(xSeam, yBaseTop + H - backStep), pt(xLidCorner, yLid0))] });
        paths.push({ type: 'cut', segments: [line('cut', pt(xSeam, yBaseTop + H - backStep), pt(xOuter, yBaseTop + H - backStep))] });
        if (pizzaSideLipW > 0) {
          paths.push({ type: 'cut', segments: [line('cut', pt(xOuter, yBaseTop + H - backStep), pt(xOuter, yBaseTop))] });
          paths.push({ type: 'crease', segments: [line('crease', pt(xOuter, yBaseBot), pt(xOuter, yBaseTop))] });
          paths.push({
            type: 'cut',
            segments: polylineToSegments('cut', [
              pt(xOuter, yBaseTop),
              pt(xOuter + dirX * pizzaSideLipW, yBaseTop - pLipBev),
              pt(xOuter + dirX * pizzaSideLipW, yBaseBot + pLipBev),
              pt(xOuter, yBaseBot),
            ]),
          });
          paths.push({ type: 'cut', segments: [line('cut', pt(xOuter, yBaseBot), pt(xOuter, yBaseBot - H))] });
        } else {
          paths.push({ type: 'cut', segments: [line('cut', pt(xOuter, yBaseTop + H - backStep), pt(xOuter, yBaseBot - H))] });
        }
        paths.push({ type: 'crease', segments: [line('crease', pt(xOuter, yBaseBot), pt(xSeam, yBaseBot))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [pt(xOuter, yBaseBot - H), pt(xInTip, yBaseBot - H), pt(xSeam, yBaseBot)]),
        });
      };
      emitPizzaSide(0, -1, lidLeftX);
      emitPizzaSide(A, 1, lidRightX);
    } else {
      const emitDuplexRollOverWall = (
        ox: number,
        oy: number,
        ux: number,
        uy: number,
        nx: number,
        ny: number,
        span: number,
        outerH: number,
        suppressBaseOuterEdges = false
      ) => {
        const P = (u: number, v: number): Point =>
          pt(ox + u * ux + v * nx, oy + u * uy + v * ny);
        const tph = Math.max(6, outerH - d);
        const dxTB = Math.min(2.0, Math.max(0.5, roundHalf(d * 2)));
        const tph1 = Math.min(14, Math.max(8, roundHalf(outerH * 0.285)));
        const dxTB1 = Math.min(4.0, Math.max(1.5, roundHalf(tph1 * 0.3)));
        const v1 = outerH;
        const v2 = outerH + tph;
        const v3 = v2 + tph1;

        // 1. Solid base hinge crease, top fold crease, inner lip crease
        paths.push({ type: 'crease', segments: [line('crease', P(0, 0), P(span, 0))] });
        paths.push({ type: 'crease', segments: [line('crease', P(0, v1), P(span, v1))] });
        paths.push({ type: 'crease', segments: [line('crease', P(dxTB, v2), P(span - dxTB, v2))] });

        // 2. Outer cut contour (outer wall -> tapered inner wall -> flared locking lip)
        const outerPoly: Point[] = suppressBaseOuterEdges
          ? [
              P(0, v1),
              P(dxTB, v2),
              P(dxTB - dxTB1, v3),
              P(span - dxTB + dxTB1, v3),
              P(span - dxTB, v2),
              P(span, v1),
            ]
          : [
              P(0, 0),
              P(0, v1),
              P(dxTB, v2),
              P(dxTB - dxTB1, v3),
              P(span - dxTB + dxTB1, v3),
              P(span - dxTB, v2),
              P(span, v1),
              P(span, 0),
            ];
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', outerPoly),
        });
      };

      if (d < 1.5 - 1e-6) {
        // Duplex Double-Wall Roll-Over Mailer (H + TPH[H-d] + TPH1[10mm] flared locking lip)
        emitDuplexRollOverWall(0, yBaseBot, 0, 1, -1, 0, baseSpanB, H);
        emitDuplexRollOverWall(A, yBaseBot, 0, 1, 1, 0, baseSpanB, H);
      } else {
        // Corrugated Double-Wall with 2*d Bridge & Floor-Lock Tabs/Slots
        emitRollOverLockWall(0, yBaseBot, 0, 1, -1, 0, baseSpanB, H, 0, false, trayWallLockCountB, false, 'trayWallLockCountB');
        emitRollOverLockWall(A, yBaseBot, 0, 1, 1, 0, baseSpanB, H, 0, false, trayWallLockCountB, false, 'trayWallLockCountB');
      }
      paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseTop), pt(A, yBaseTop))] });

      if (trayFrontDoubleWall) {
        if (d < 1.5 - 1e-6) {
          emitDuplexRollOverWall(0, yBaseBot, 1, 0, 0, -1, A, H, true);
        } else {
          emitRollOverLockWall(0, yBaseBot, 1, 0, 0, -1, A, H, 0, true, trayWallLockCount, raw.showThumbNotch);
        }
        paths.push({ type: 'cut', segments: [line('cut', pt(0, yBaseBot - flapW), pt(0, yBaseBot - H))] });
        paths.push({ type: 'cut', segments: [line('cut', pt(A, yBaseBot - flapW), pt(A, yBaseBot - H))] });
      } else {
        paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseBot), pt(A, yBaseBot))] });
        paths.push({ type: 'cut', segments: [line('cut', pt(0, yBaseBot - flapW), pt(0, yBaseBot - H))] });
        paths.push({ type: 'cut', segments: [line('cut', pt(A, yBaseBot - flapW), pt(A, yBaseBot - H))] });
        if (effectiveShowTuckLock) {
          emitUniversalTuckLockTabEdge(pt(0, yBaseBot - H), pt(A, yBaseBot - H), 0, -1, H, {
          pairKey: 'tuck-lock:tray-6-double-lid:base-front<->lid-front',
          kind: 'tuck-lock',
          // The lid front's own edge, named where the lid is drawn; only one lid branch runs per build.
          slotSpan: Math.abs(lidRightX - lidLeftX),
        });
        } else {
          paths.push({ type: 'cut', segments: [line('cut', pt(0, yBaseBot - H), pt(A, yBaseBot - H))] });
        }
      }

      if (d < 1.5 - 1e-6) {
        // Clean Duplex corner dust flaps matching reference (length H, tapered inner lead)
        const dDustLen = Math.min(H, trayMailerFlapLen);
        const dDustTaper = Math.min(flapW * 0.25, Math.max(2.5, dDustLen * 0.1));
        const dDustDrop = Math.min(2.5, Math.max(1.0, H - flapW));
        paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseTop), pt(0, yBaseTop + flapW))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(0, yBaseTop),
            pt(-dDustDrop, yBaseTop + dDustDrop),
            pt(-dDustLen, yBaseTop + dDustTaper),
            pt(-dDustLen, yBaseTop + flapW),
            pt(0, yBaseTop + flapW),
            pt(lidLeftX, yLid0),
          ]),
        });
        paths.push({ type: 'crease', segments: [line('crease', pt(A, yBaseTop), pt(A, yBaseTop + flapW))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(A, yBaseTop),
            pt(A + dDustDrop, yBaseTop + dDustDrop),
            pt(A + dDustLen, yBaseTop + dDustTaper),
            pt(A + dDustLen, yBaseTop + flapW),
            pt(A, yBaseTop + flapW),
            pt(lidRightX, yLid0),
          ]),
        });
        paths.push({ type: 'crease', segments: [line('crease', pt(0, yBaseBot), pt(0, yBaseBot - flapW))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(0, yBaseBot),
            pt(-dDustDrop, yBaseBot - dDustDrop),
            pt(-dDustLen, yBaseBot - dDustTaper),
            pt(-dDustLen, yBaseBot - flapW),
            pt(0, yBaseBot - flapW),
          ]),
        });
        paths.push({ type: 'crease', segments: [line('crease', pt(A, yBaseBot), pt(A, yBaseBot - flapW))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(A, yBaseBot),
            pt(A + dDustDrop, yBaseBot - dDustDrop),
            pt(A + dDustLen, yBaseBot - dDustTaper),
            pt(A + dDustLen, yBaseBot - flapW),
            pt(A, yBaseBot - flapW),
          ]),
        });
      } else {
        // Exact FEFCO 0427 Corrugated Corner Dust Flap with 45° Bridge Y-Fork Clearance (Image 2 & Image 3):
        // - Tiny 45° corner relief at base wall & lid hinge seams (zero knife pinching)
        // - Runs cleanly along yBaseTop/yBaseBot to inner double-wall bridge crease (±H)
        // - Steps UP/DOWN at 45° across bridgeH (±H -> ±(H + bridgeH)) matching the roll-over wall's opposite 45° chamfer
        // - Runs strictly horizontal out to trayMailerFlapLen with crisp rectangular outer edge (zero overlapping knives)
        const cRel = Math.min(2.0, Math.max(1.0, roundHalf(d * 0.6)));
        const brStep = bridgeH > 0 ? Math.min(bridgeH, Math.max(1.5, flapW * 0.25)) : Math.min(3.0, Math.max(1.5, d));
        const xBridgeIn = H;
        const xBridgeOut = H + brStep;
        const effDustLen = Math.max(xBridgeOut + 4, trayMailerFlapLen);

        const emitCorrBridgeDust = (xSeam: number, outX: 1 | -1, yBase: number, dirY: 1 | -1, connectLidX: number | null) => {
          const yC0 = yBase + dirY * cRel;
          const yC1 = yBase + dirY * (flapW - cRel);
          paths.push({ type: 'crease', segments: [line('crease', pt(xSeam, yC0), pt(xSeam, yBase + dirY * flapW))] });
          const pts: Point[] = [];
          if (effDustLen > xBridgeOut + 0.5) {
            pts.push(
              pt(xSeam + outX * xBridgeIn, yBase),
              pt(xSeam + outX * xBridgeOut, yBase + dirY * brStep),
              pt(xSeam + outX * effDustLen, yBase + dirY * brStep),
              pt(xSeam + outX * effDustLen, yC1),
              pt(xSeam + outX * cRel, yC1),
              pt(xSeam, yBase + dirY * flapW)
            );
          } else {
            pts.push(
              pt(xSeam + outX * xTakeoff, yBase),
              pt(xSeam + outX * xTakeoff, yBase + dirY * reliefRise),
              pt(xSeam + outX * trayMailerFlapLen, yBase + dirY * flapTaper),
              pt(xSeam + outX * trayMailerFlapLen, yC1),
              pt(xSeam + outX * cRel, yC1),
              pt(xSeam, yBase + dirY * flapW)
            );
          }
          if (connectLidX !== null) {
            pts.push(pt(connectLidX, yLid0));
          }
          paths.push({ type: 'cut', segments: polylineToSegments('cut', pts) });
          // Tiny 45° inner root corner relief tick meeting the base wall seam
          paths.push({ type: 'cut', segments: [line('cut', pt(xSeam, yBase), pt(xSeam, yC0))] });
        };

        emitCorrBridgeDust(0, -1, yBaseTop, 1, lidLeftX);
        emitCorrBridgeDust(A, 1, yBaseTop, 1, lidRightX);
        emitCorrBridgeDust(0, -1, yBaseBot, -1, null);
        emitCorrBridgeDust(A, 1, yBaseBot, -1, null);
      }
    }

    const frontTuckH = trayMailerClosingFlapH;
    const wingW = trayMailerSideFlapW;
    const wingBotLeadRaw = Math.min(trayMailerLidB * 0.45, Math.max(0, lidWingBottomTaper));
    // Mido, Dec 7: a deliberate gap under 3 mm between the side wing edge and the panel edge leaves a
    // waste sliver that will not strip. Push any such taper out to the 3 mm stripping limit; an exact
    // 0 stays as it is, because that is one shared knife line and nothing is left between the rules.
    const wingBotLead =
      wingBotLeadRaw > 0.15 && wingBotLeadRaw < 3.0
        ? Math.min(Math.max(3.0, wingBotLeadRaw), trayMailerLidB * 0.45)
        : wingBotLeadRaw;
    const rWingBot =
      lidWingCornerR > 0.5
        ? Math.min(lidWingCornerR, wingW * 0.42, trayMailerLidB * 0.28)
        : wingBotLead > 0.5
          ? Math.min(12, wingW * 0.36, wingBotLead * 0.72)
          : 0;
    const yTuckTop = yLid1 + frontTuckH;

    if ((trayMailerWallScope === '4c-web' || trayMailerWallScope === 'side-locks') && lidLeftX > 1e-4) {
      paths.push({ type: 'cut', segments: [line('cut', pt(0, yLid0), pt(lidLeftX, yLid0))] });
      paths.push({ type: 'cut', segments: [line('cut', pt(A, yLid0), pt(lidRightX, yLid0))] });
    }
    paths.push({ type: 'crease', segments: [line('crease', pt(lidLeftX, yLid0), pt(lidRightX, yLid0))] });

    if (trayMailerLidStyle === 'ears') {
      const earLeftX = lidLeftX - d;
      const earRightX = lidRightX + d;
      const rThroat = Math.max(1.2, Math.min(2.4, d * 1.1));
      const cyT = yLid1 - rThroat;
      const wingTopDrop = Math.max(
        rThroat * 2.5 + 1,
        Math.min(trayMailerLidB * 0.42, lidWingTopTaper > 0 ? lidWingTopTaper : H * 0.32)
      );
      const rWingTop = Math.min(10, wingW * 0.34, wingTopDrop * 0.45);
      const pxL = lidLeftX - wingW;
      const pyWing = yLid1 - wingTopDrop;
      const dxP = pxL - lidLeftX;
      const dyP = pyWing - cyT;
      const distP = Math.hypot(dxP, dyP);
      const angC = Math.atan2(dyP, dxP);
      const tOffset = Math.acos(Math.min(0.95, rThroat / Math.max(rThroat + 0.5, distP)));
      const thetaEntryL = angC + tOffset;
      let thetaStartLDeg = thetaEntryL * RAD2DEG;
      while (thetaStartLDeg >= 90) thetaStartLDeg -= 360;
      const pThroatEntryL = pt(
        lidLeftX + rThroat * Math.cos(thetaEntryL),
        cyT + rThroat * Math.sin(thetaEntryL)
      );
      let thetaExitRDeg = 180 - thetaStartLDeg;
      while (thetaExitRDeg <= 90) thetaExitRDeg += 360;
      const pThroatExitR = pt(
        lidRightX + rThroat * Math.cos(thetaExitRDeg * DEG2RAD),
        cyT + rThroat * Math.sin(thetaExitRDeg * DEG2RAD)
      );

      const earOut = Math.min(Math.max(12, wingW * 0.94), Math.max(12, frontTuckH * 0.85));
      const earTopDrop = Math.min(2.2, Math.max(0.8, frontTuckH * 0.055));
      const yEarTop = yTuckTop - earTopDrop;
      const r1 = Math.min(4.2, Math.max(2.0, frontTuckH * 0.16), earOut * 0.28);
      const lobeLift = Math.min(2.0, Math.max(0.7, frontTuckH * 0.05));
      const dxEar = Math.max(r1 + 2, earOut - r1);
      const cx1L = earLeftX - dxEar;
      const cx1R = earRightX + dxEar;
      const cy1 = yLid1 + r1 + lobeLift;

      // Upper sweeping arc R2 from (earLeftX, yEarTop) tangent to lobe circle (cx1L, cy1, r1)
      const hSpan = Math.max(r1 + 1.5, yEarTop - (cy1 - r1));
      const R2 = (dxEar * dxEar + hSpan * hSpan - r1 * r1) / (2 * Math.max(1, hSpan - r1));
      const cy2 = yEarTop - R2;

      let thetaJoinLDeg = Math.atan2(cy1 - cy2, cx1L - earLeftX) * RAD2DEG;
      while (thetaJoinLDeg <= 90) thetaJoinLDeg += 360;
      while (thetaJoinLDeg >= 270) thetaJoinLDeg -= 360;
      const pJoinL = pt(
        cx1L + r1 * Math.cos(thetaJoinLDeg * DEG2RAD),
        cy1 + r1 * Math.sin(thetaJoinLDeg * DEG2RAD)
      );
      const thetaJoinRDeg = Math.atan2(cy1 - cy2, cx1R - earRightX) * RAD2DEG;
      const pJoinR = pt(
        cx1R + r1 * Math.cos(thetaJoinRDeg * DEG2RAD),
        cy1 + r1 * Math.sin(thetaJoinRDeg * DEG2RAD)
      );

      // Upward-arching concave bottom curve: circle centered BELOW yLid1 passing through (lidLeftX, yLid1)
      // and externally tangent to the outer lobe circle (cx1L, cy1, r1) for exact G1 smooth S-curve
      const distBotL = Math.hypot(cx1L - lidLeftX, cy1 - yLid1);
      const rBot = Math.max(distBotL * 0.92, earOut * 1.08);
      const rB_ext = rBot + r1;
      const aBot = (rBot * rBot - rB_ext * rB_ext + distBotL * distBotL) / (2 * Math.max(1e-4, distBotL));
      const hBot = Math.sqrt(Math.max(0.01, rBot * rBot - aBot * aBot));
      const uxBotL = (cx1L - lidLeftX) / Math.max(1e-4, distBotL);
      const uyBotL = (cy1 - yLid1) / Math.max(1e-4, distBotL);
      // Lower intersection (perpendicular (-uy, ux) points downward when ux < 0)
      const cxBotL = lidLeftX + aBot * uxBotL - hBot * uyBotL;
      const cyBotL = yLid1 + aBot * uyBotL + hBot * uxBotL;
      const tBotFrac = rBot / rB_ext;
      const pBotJoinL = pt(
        cxBotL + (cx1L - cxBotL) * tBotFrac,
        cyBotL + (cy1 - cyBotL) * tBotFrac
      );
      const angBotArchStartL = Math.atan2(yLid1 - cyBotL, lidLeftX - cxBotL) * RAD2DEG;
      const angBotArchEndL = Math.atan2(pBotJoinL.y - cyBotL, pBotJoinL.x - cxBotL) * RAD2DEG;
      let angLobeStartL = Math.atan2(pBotJoinL.y - cy1, pBotJoinL.x - cx1L) * RAD2DEG;
      while (angLobeStartL < 180) angLobeStartL += 360;

      // Exact symmetric mirror for Right Ear
      const mirrorEarX = (xVal: number) => lidRightX + (lidLeftX - xVal);
      const cxBotR = mirrorEarX(cxBotL);
      const cyBotR = cyBotL;
      const pBotJoinR = pt(mirrorEarX(pBotJoinL.x), pBotJoinL.y);
      const angBotArchStartR = Math.atan2(pBotJoinR.y - cyBotR, pBotJoinR.x - cxBotR) * RAD2DEG;
      const angBotArchEndR = Math.atan2(yLid1 - cyBotR, lidRightX - cxBotR) * RAD2DEG;
      const angLobeEndR = Math.atan2(pBotJoinR.y - cy1, pBotJoinR.x - cx1R) * RAD2DEG;

      // Vertical green ear creases stop cleanly on the concave bottom arch
      const dxEarArch = earLeftX - cxBotL;
      const yEarCreaseBot =
        Math.abs(dxEarArch) < rBot
          ? Math.max(yLid1, cyBotL + Math.sqrt(Math.max(0, rBot * rBot - dxEarArch * dxEarArch)))
          : yLid1;

      paths.push({ type: 'crease', segments: [line('crease', pt(lidLeftX, yLid0), pt(lidLeftX, yLid1 - 2 * rThroat))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(lidRightX, yLid0), pt(lidRightX, yLid1 - 2 * rThroat))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(earLeftX, yEarCreaseBot), pt(earLeftX, yEarTop))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(earRightX, yEarCreaseBot), pt(earRightX, yEarTop))] });
      if (effectiveShowTuckLock) {
        emitUniversalTuckLockCrease(pt(lidLeftX, yLid1), pt(lidRightX, yLid1), 0, 1, frontTuckH, trayMailerLidB, {
          pairKey: 'tuck-lock:tray-6-double-lid:base-front<->lid-front',
          kind: 'tuck-lock',
          slotSpan: Math.abs(lidRightX - lidLeftX),
        });
      } else {
        paths.push({ type: 'crease', segments: [line('crease', pt(lidLeftX, yLid1), pt(lidRightX, yLid1))] });
      }

      const leftWingSegs = buildFilletedMixedSegments(
        [
          pt(lidLeftX, yLid0),
          pt(lidLeftX - wingW, yLid0 + wingBotLead),
          pt(lidLeftX - wingW, pyWing),
          pThroatEntryL,
        ],
        [0, rWingBot, rWingTop, 0]
      );
      leftWingSegs.push(
        {
          kind: 'arc',
          type: 'cut',
          cx: lidLeftX,
          cy: cyT,
          r: rThroat,
          startAngleDeg: thetaStartLDeg,
          endAngleDeg: 90,
          ccw: true,
          p1: pThroatEntryL,
          p2: pt(lidLeftX, yLid1),
        },
        // Upward-arching concave bottom curve from throat to outer lobe tip
        {
          kind: 'arc',
          type: 'cut',
          cx: cxBotL,
          cy: cyBotL,
          r: rBot,
          startAngleDeg: angBotArchStartL,
          endAngleDeg: angBotArchEndL,
          ccw: true,
          p1: pt(lidLeftX, yLid1),
          p2: pBotJoinL,
        },
        // Rounded outer lobe tip arc
        {
          kind: 'arc',
          type: 'cut',
          cx: cx1L,
          cy: cy1,
          r: r1,
          startAngleDeg: angLobeStartL,
          endAngleDeg: thetaJoinLDeg,
          ccw: false,
          p1: pBotJoinL,
          p2: pJoinL,
        },
        // Upper sweeping arc to stepped ear top
        {
          kind: 'arc',
          type: 'cut',
          cx: earLeftX,
          cy: cy2,
          r: R2,
          startAngleDeg: thetaJoinLDeg,
          endAngleDeg: 90,
          ccw: false,
          p1: pJoinL,
          p2: pt(earLeftX, yEarTop),
        },
        line('cut', pt(earLeftX, yEarTop), pt(earLeftX, yTuckTop))
      );
      paths.push({ type: 'cut', segments: leftWingSegs });

      const effNotchR_ears = Math.min(TCR, (trayMailerLidW + 2 * d) * 0.25, frontTuckH * 0.4);
      if (raw.showThumbNotch && effNotchR_ears >= 1) {
        const nE = emitThumbNotchEdge(
          pt(earLeftX, yTuckTop),
          pt(earRightX, yTuckTop),
          0,
          -1,
          effNotchR_ears,
          Math.min(thumbNotchDepth, frontTuckH * 0.8)
        );
        paths.push({ type: 'cut', segments: [...nE.lead, ...nE.notch, ...nE.tail] });
      } else {
        paths.push({ type: 'cut', segments: [line('cut', pt(earLeftX, yTuckTop), pt(earRightX, yTuckTop))] });
      }

      const rightWingStartSegs = buildFilletedMixedSegments(
        [
          pThroatExitR,
          pt(lidRightX + wingW, pyWing),
          pt(lidRightX + wingW, yLid0 + wingBotLead),
          pt(lidRightX, yLid0),
        ],
        [0, rWingTop, rWingBot, 0]
      );
      paths.push({
        type: 'cut',
        segments: [
          line('cut', pt(earRightX, yTuckTop), pt(earRightX, yEarTop)),
          {
            kind: 'arc',
            type: 'cut',
            cx: earRightX,
            cy: cy2,
            r: R2,
            startAngleDeg: 90,
            endAngleDeg: thetaJoinRDeg,
            ccw: false,
            p1: pt(earRightX, yEarTop),
            p2: pJoinR,
          },
          {
            kind: 'arc',
            type: 'cut',
            cx: cx1R,
            cy: cy1,
            r: r1,
            startAngleDeg: thetaJoinRDeg,
            endAngleDeg: angLobeEndR,
            ccw: false,
            p1: pJoinR,
            p2: pBotJoinR,
          },
          // Upward-arching concave bottom curve from right outer lobe back to throat
          {
            kind: 'arc',
            type: 'cut',
            cx: cxBotR,
            cy: cyBotR,
            r: rBot,
            startAngleDeg: angBotArchStartR,
            endAngleDeg: angBotArchEndR,
            ccw: true,
            p1: pBotJoinR,
            p2: pt(lidRightX, yLid1),
          },
          {
            kind: 'arc',
            type: 'cut',
            cx: lidRightX,
            cy: cyT,
            r: rThroat,
            startAngleDeg: 90,
            endAngleDeg: thetaExitRDeg,
            ccw: true,
            p1: pt(lidRightX, yLid1),
            p2: pThroatExitR,
          },
          ...rightWingStartSegs,
        ],
      });
    } else if (trayMailerLidStyle === 'tuck-only') {
      // FEFCO 0427 Clean Straight Tuck-Only Lid — NO Side Wings (Exact Match to Reference Image 2)
      const tuckStepIn = Math.min(4.0, Math.max(1.5, roundHalf(d * 1.2)));
      const xTuckL = lidLeftX + tuckStepIn;
      const xTuckR = lidRightX - tuckStepIn;
      const rTuckCorner = Math.min(14, frontTuckH * 0.48, (xTuckR - xTuckL) * 0.14);

      // Straight vertical side cuts along lid panel (no side wings)
      paths.push({ type: 'cut', segments: [line('cut', pt(lidLeftX, yLid0), pt(lidLeftX, yLid1))] });
      paths.push({ type: 'cut', segments: [line('cut', pt(lidRightX, yLid0), pt(lidRightX, yLid1))] });

      if (trayMailerNoWingOption === 'rounded-front') {
        // Full-width rollover front lip (reference box 3): straight front edge, corner radius = lip depth
        if (effectiveShowTuckLock) {
          emitUniversalTuckLockCrease(pt(lidLeftX, yLid1), pt(lidRightX, yLid1), 0, 1, frontTuckH, trayMailerLidB, {
          pairKey: 'tuck-lock:tray-6-double-lid:base-front<->lid-front',
          kind: 'tuck-lock',
          slotSpan: Math.abs(lidRightX - lidLeftX),
        });
        } else {
          paths.push({ type: 'crease', segments: [line('crease', pt(lidLeftX, yLid1), pt(lidRightX, yLid1))] });
        }
        const rFront = Math.min(frontTuckH, Math.max(0, (lidRightX - lidLeftX) * 0.5 - 0.5));
        paths.push({
          type: 'cut',
          segments: buildFilletedMixedSegments(
            [pt(lidLeftX, yLid1), pt(lidLeftX, yTuckTop), pt(lidRightX, yTuckTop), pt(lidRightX, yLid1)],
            [0, rFront, rFront, 0]
          ),
        });
      } else {
      // Crisp horizontal shoulder relief steps at lid front corners into tuck hinge crease
      paths.push({ type: 'cut', segments: [line('cut', pt(lidLeftX, yLid1), pt(xTuckL, yLid1))] });
      paths.push({ type: 'cut', segments: [line('cut', pt(xTuckR, yLid1), pt(lidRightX, yLid1))] });

      const effNotchR_tuckOnly = Math.min(TCR, (xTuckR - xTuckL) * 0.22, frontTuckH * 0.45);
      if (effectiveShowTuckLock) {
        emitUniversalTuckLockCrease(pt(xTuckL, yLid1), pt(xTuckR, yLid1), 0, 1, frontTuckH, trayMailerLidB, {
          pairKey: 'tuck-lock:tray-6-double-lid:base-front<->lid-front',
          kind: 'tuck-lock',
          slotSpan: Math.abs(xTuckR - xTuckL),
        });
      } else if (raw.showThumbNotch && effNotchR_tuckOnly >= 1) {
        const nT = emitThumbNotchEdge(
          pt(xTuckL, yLid1),
          pt(xTuckR, yLid1),
          0,
          1,
          effNotchR_tuckOnly,
          Math.min(thumbNotchDepth, frontTuckH * 0.8),
          'crease'
        );
        if (nT.lead.length) paths.push({ type: 'crease', segments: nT.lead });
        paths.push({ type: 'cut', segments: nT.notch });
        if (nT.tail.length) paths.push({ type: 'crease', segments: nT.tail });
      } else {
        paths.push({ type: 'crease', segments: [line('crease', pt(xTuckL, yLid1), pt(xTuckR, yLid1))] });
      }

      // Option: Inward Front Tuck-Ears on No-Wing Lid (fold 90° inside front corners)
      if (trayMailerNoWingOption === 'front-tuck-ears') {
        const ftEarW = Math.min(Math.max(12.0, frontTuckH * 0.85), Math.max(12.0, trayMailerLidB * 0.35), 42.0);
        const ftEarRel = Math.min(2.5, Math.max(1.0, d * 1.5));
        const ftEarTaper = Math.min(frontTuckH * 0.30, ftEarW * 0.35);
        const ftEarR = Math.min(6.0, ftEarW * 0.35, (frontTuckH - ftEarTaper) * 0.42);
        paths.push({ type: 'crease', segments: [line('crease', pt(xTuckL, yLid1 + ftEarRel), pt(xTuckL, yTuckTop))] });
        paths.push({ type: 'crease', segments: [line('crease', pt(xTuckR, yLid1 + ftEarRel), pt(xTuckR, yTuckTop))] });
        paths.push({ type: 'cut', segments: [line('cut', pt(xTuckL, yTuckTop), pt(xTuckR, yTuckTop))] });
        paths.push({
          type: 'cut',
          segments: buildFilletedMixedSegments(
            [
              pt(xTuckL, yLid1),
              pt(xTuckL, yLid1 + ftEarRel),
              pt(xTuckL - ftEarW, yLid1 + ftEarRel + ftEarTaper),
              pt(xTuckL - ftEarW, yTuckTop - ftEarTaper * 0.4),
              pt(xTuckL, yTuckTop),
            ],
            [0, 0, ftEarR, ftEarR, 0]
          ),
        });
        paths.push({
          type: 'cut',
          segments: buildFilletedMixedSegments(
            [
              pt(xTuckR, yLid1),
              pt(xTuckR, yLid1 + ftEarRel),
              pt(xTuckR + ftEarW, yLid1 + ftEarRel + ftEarTaper),
              pt(xTuckR + ftEarW, yTuckTop - ftEarTaper * 0.4),
              pt(xTuckR, yTuckTop),
            ],
            [0, 0, ftEarR, ftEarR, 0]
          ),
        });
      } else {
        // Rounded front tuck flap
        paths.push({
          type: 'cut',
          segments: buildFilletedMixedSegments(
            [
              pt(xTuckL, yLid1),
              pt(xTuckL, yTuckTop),
              pt(xTuckR, yTuckTop),
              pt(xTuckR, yLid1),
            ],
            [0, rTuckCorner, rTuckCorner, 0]
          ),
        });
      }
      }
    } else {
      const wingTopDrop = Math.min(trayMailerLidB * 0.45, Math.max(0, lidWingTopTaper));
      const rWingTop =
        lidWingCornerR > 0.5
          ? Math.min(lidWingCornerR, wingW * 0.42, trayMailerLidB * 0.28)
          : wingTopDrop > 0.5
            ? Math.min(10, wingW * 0.35, wingTopDrop * 0.72)
            : 0;

      paths.push({ type: 'crease', segments: [line('crease', pt(lidLeftX, yLid0), pt(lidLeftX, yLid1))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(lidRightX, yLid0), pt(lidRightX, yLid1))] });

      const effNotchR_clean = Math.min(TCR, trayMailerLidW * 0.22, frontTuckH * 0.45);
      if (effectiveShowTuckLock) {
        emitUniversalTuckLockCrease(pt(lidLeftX, yLid1), pt(lidRightX, yLid1), 0, 1, frontTuckH, trayMailerLidB, {
          pairKey: 'tuck-lock:tray-6-double-lid:base-front<->lid-front',
          kind: 'tuck-lock',
          slotSpan: Math.abs(lidRightX - lidLeftX),
        });
      } else if (raw.showThumbNotch && effNotchR_clean >= 1) {
        const nC = emitThumbNotchEdge(
          pt(lidLeftX, yLid1),
          pt(lidRightX, yLid1),
          0,
          1,
          effNotchR_clean,
          Math.min(thumbNotchDepth, frontTuckH * 0.8),
          'crease'
        );
        if (nC.lead.length) paths.push({ type: 'crease', segments: nC.lead });
        paths.push({ type: 'cut', segments: nC.notch });
        if (nC.tail.length) paths.push({ type: 'crease', segments: nC.tail });
      } else {
        paths.push({ type: 'crease', segments: [line('crease', pt(lidLeftX, yLid1), pt(lidRightX, yLid1))] });
      }

      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(lidLeftX, yLid0),
            pt(lidLeftX - wingW, yLid0 + wingBotLead),
            pt(lidLeftX - wingW, yLid1 - wingTopDrop),
            pt(lidLeftX, yLid1),
          ],
          [0, rWingBot, rWingTop, 0]
        ),
      });
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(lidRightX, yLid0),
            pt(lidRightX + wingW, yLid0 + wingBotLead),
            pt(lidRightX + wingW, yLid1 - wingTopDrop),
            pt(lidRightX, yLid1),
          ],
          [0, rWingBot, rWingTop, 0]
        ),
      });

      const taperX = Math.min(lidTopFlapTaper, trayMailerLidW * 0.22);
      const rTuckTop =
        lidTopFlapCornerR > 0.5
          ? Math.min(lidTopFlapCornerR, frontTuckH * 0.48, (trayMailerLidW - 2 * taperX) * 0.35)
          : taperX > 0.5
            ? Math.min(12, frontTuckH * 0.45, trayMailerLidW * 0.12)
            : 0;
      paths.push({
        type: 'cut',
        segments: buildFilletedMixedSegments(
          [
            pt(lidLeftX, yLid1),
            pt(lidLeftX + taperX, yTuckTop),
            pt(lidRightX - taperX, yTuckTop),
            pt(lidRightX, yLid1),
          ],
          [0, rTuckTop, rTuckTop, 0]
        ),
      });
    }

    // Optional Capsule Carry / Pull Slot in Front Tuck Flap
    if (trayMailerCarrySlot && frontTuckH >= 18 && trayMailerLidW >= 55) {
      const csH = Math.min(11.0, Math.max(6.0, roundHalf(frontTuckH * 0.28)));
      const csR = csH * 0.5;
      const csW = Math.min(68.0, Math.max(csH + 10.0, roundHalf(trayMailerLidW * 0.38)));
      const csCx = (lidLeftX + lidRightX) * 0.5;
      const csCy = yLid1 + frontTuckH * 0.5;
      const csHalfFlat = Math.max(2.0, csW * 0.5 - csR);
      paths.push({
        type: 'cut',
        closed: true,
        segments: [
          line('cut', pt(csCx - csHalfFlat, csCy + csR), pt(csCx + csHalfFlat, csCy + csR)),
          {
            kind: 'arc',
            type: 'cut',
            cx: csCx + csHalfFlat,
            cy: csCy,
            r: csR,
            startAngleDeg: 90,
            endAngleDeg: -90,
            ccw: false,
            p1: pt(csCx + csHalfFlat, csCy + csR),
            p2: pt(csCx + csHalfFlat, csCy - csR),
          },
          line('cut', pt(csCx + csHalfFlat, csCy - csR), pt(csCx - csHalfFlat, csCy - csR)),
          {
            kind: 'arc',
            type: 'cut',
            cx: csCx - csHalfFlat,
            cy: csCy,
            r: csR,
            startAngleDeg: 270,
            endAngleDeg: 90,
            ccw: false,
            p1: pt(csCx - csHalfFlat, csCy - csR),
            p2: pt(csCx - csHalfFlat, csCy + csR),
          },
        ],
      });
    }

    // Steam Vent Holes:
    // - Standard mailers: 2 rear circular vents
    // - Pizza Box (scope === 'front'): full perimeter vents (2 rear + 2 left side + 2 right side + 2 per lid wing)
    if (showVentHoles && H >= 18) {
      const ventR = Math.min(7.5, Math.max(4.0, backH * 0.22));
      const yBackMid = yBaseTop + backH * 0.5;
      const emitVentCircle = (vcx: number, vcy: number, vr: number) => {
        paths.push({
          type: 'cut',
          closed: true,
          segments: [
            {
              kind: 'arc',
              type: 'cut',
              cx: vcx,
              cy: vcy,
              r: vr,
              startAngleDeg: 0,
              endAngleDeg: 180,
              ccw: true,
              p1: pt(vcx + vr, vcy),
              p2: pt(vcx - vr, vcy),
            },
            {
              kind: 'arc',
              type: 'cut',
              cx: vcx,
              cy: vcy,
              r: vr,
              startAngleDeg: 180,
              endAngleDeg: 360,
              ccw: true,
              p1: pt(vcx - vr, vcy),
              p2: pt(vcx + vr, vcy),
            },
          ],
        });
      };
      emitVentCircle(A * 0.28, yBackMid, ventR);
      emitVentCircle(A * 0.72, yBackMid, ventR);

      if (trayMailerWallScope === 'front' && baseSpanB >= 70) {
        const sVentR = Math.min(ventR, pizzaSideH * 0.24);
        const ySV1 = yBaseBot + baseSpanB * 0.28;
        const ySV2 = yBaseBot + baseSpanB * 0.72;
        emitVentCircle(-pizzaSideH * 0.5, ySV1, sVentR);
        emitVentCircle(-pizzaSideH * 0.5, ySV2, sVentR);
        emitVentCircle(A + pizzaSideH * 0.5, ySV1, sVentR);
        emitVentCircle(A + pizzaSideH * 0.5, ySV2, sVentR);

        if (trayMailerLidStyle !== 'tuck-only' && wingW >= 18 && trayMailerLidB >= 70) {
          const wVentR = Math.min(sVentR, wingW * 0.24);
          const yWV1 = yLid0 + trayMailerLidB * 0.28;
          const yWV2 = yLid0 + trayMailerLidB * 0.72;
          emitVentCircle(lidLeftX - wingW * 0.5, yWV1, wVentR);
          emitVentCircle(lidLeftX - wingW * 0.5, yWV2, wVentR);
          emitVentCircle(lidRightX + wingW * 0.5, yWV1, wVentR);
          emitVentCircle(lidRightX + wingW * 0.5, yWV2, wVentR);
        }
      }
    }

    const sideColW =
      trayMailerWallScope === '4c-web'
        ? H + lipW4cActive
        : trayMailerWallScope === 'front'
          ? pizzaSideH + pizzaSideLipW
          : trayMailerWallScope === 'side-locks'
            ? H + Math.max(8, H - d)
            : 2 * H + bridgeH;
    const mailerPanels: PanelInfo[] = [
      { index: 0, label: 'L-Wall (B)', role: 'dust', x0: -sideColW, x1: 0, width: sideColW },
      { index: 1, label: 'Base (A × B)', role: 'open', x0: 0, x1: A, width: A },
      { index: 2, label: 'R-Wall (B)', role: 'dust', x0: A, x1: A + sideColW, width: sideColW },
    ];
    return finalizeResult(mailerPanels, [
      {
        p1: pt(0, B * 0.55),
        p2: pt(A, B * 0.55),
        offset: 0,
        orientation: 'horizontal',
        textOrientation: 'horizontal',
        label: `(A) ${Number(A.toFixed(2))} mm`,
      },
      {
        p1: pt(A * 0.72, yBaseBot),
        p2: pt(A * 0.72, yBaseTop),
        offset: 0,
        orientation: 'vertical',
        textOrientation: 'vertical',
        label: `${trayBaseOverhang > 0 ? '(Base B+) ' : '(B) '}${Number(baseSpanB.toFixed(2))} mm`,
      },
      {
        p1: pt(A * 0.3, yBaseTop),
        p2: pt(A * 0.3, yLid0),
        offset: 0,
        orientation: 'vertical',
        textOrientation: backH >= 24 ? 'vertical' : 'horizontal',
        label: bridgeH > 0 ? `(H+DC) ${Number(backH.toFixed(2))} mm` : `(H) ${Number(backH.toFixed(2))} mm`,
      },
      {
        p1: pt(lidLeftX, yLid0 + trayMailerLidB * 0.55),
        p2: pt(lidRightX, yLid0 + trayMailerLidB * 0.55),
        offset: 0,
        orientation: 'horizontal',
        textOrientation: 'horizontal',
        label: `(Lid A) ${Number(trayMailerLidW.toFixed(2))} mm`,
      },
      {
        p1: pt(A * 0.72, yLid0),
        p2: pt(A * 0.72, yLid1),
        offset: 0,
        orientation: 'vertical',
        textOrientation: 'vertical',
        label: `(Lid B) ${Number(trayMailerLidB.toFixed(2))} mm`,
      },
      ...(mailerHasDoubleWalls && bridgeH > 0
        ? [
            {
              p1: pt(-trayMailerFlapLen, yBaseTop + flapW * 0.5),
              p2: pt(0, yBaseTop + flapW * 0.5),
              offset: 0,
              orientation: 'horizontal' as const,
              textOrientation: 'horizontal' as const,
              label: `(FL) ${Number(trayMailerFlapLen.toFixed(2))} mm`,
            },
            {
              p1: pt(-H - bridgeH, B * 0.5),
              p2: pt(-H, B * 0.5),
              offset: 0,
              orientation: 'horizontal' as const,
              textOrientation: 'vertical' as const,
              label: `(DC) ${Number(bridgeH.toFixed(1))} mm`,
            },
          ]
        : []),
    ]);
}

export function buildTrayHingedSlitDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    trayDustLipWidth,
    A,
    B,
    H,
    isCorrBoard,
    Z,
    trayHingedHasLid,
    trayHingedDustFlaps,
    trayHingedNoWingMode,
    TCR,
    thumbNotchDepth,
    emitThumbNotchEdge,
    effectiveShowTuckLock,
    paths,
    buildFilletedMixedSegments,
    emitUniversalTuckLockCrease,
    emitUniversalTuckLockTabEdge,
    finalizeResult,
  } = ctx;
    // NO SILENT SUBSTITUTE (2026-12-15, main): the clamp used to redraw a typed 20 mm as 40 mm and export it as if it
    // were the box asked for. The drawing now uses the value entered. The sizes that genuinely fail (measured with the
    // clamp lifted: hinged-slit A 16-22 and 26-28) are refused by the export guard, which names the collision and where,
    // and the sizes that are clean (A 24, 30 and up) export. 40 is not a physical minimum and is not written as one.
    const tA = A;
    const tB = B;
    const tH = Math.max(16, H);
    const hsSpH = trayHingedHasLid ? Math.max(12, tH - (isCorrBoard ? 2.0 : d)) : tH;
    const lidW = tA + d;
    const tuckW = Math.max(14.0, Math.min(35.0, roundHalf(tH / 3.0 + 2.0)));
    const dustH = Math.max(12.0, tH - (isCorrBoard ? 1.0 : d));
    const hsSideExtW = trayHingedNoWingMode === 'side-extensions' ? trayDustLipWidth : 0;

    const xBase0 = 0;
    const xBase1 = tA;
    const xSpine1 = tA + hsSpH;
    const xLid1 = xSpine1 + lidW;
    const y0 = 0;
    const y1 = tB;

    // Base Floor Creases (all 4 sides)
    paths.push({ type: 'crease', segments: [line('crease', pt(xBase0, y0), pt(xBase1, y0))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xBase0, y1), pt(xBase1, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xBase0, y0), pt(xBase0, y1))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(xBase1, y0), pt(xBase1, y1))] });

    // Front wall outer edge (x = -tH)
    if (trayHingedHasLid && effectiveShowTuckLock) {
      emitUniversalTuckLockTabEdge(pt(-tH, y0), pt(-tH, y1), -1, 0, tH, {
        pairKey: 'tuck-lock:tray-hinged-slit:front-wall<->lid-front',
        kind: 'tuck-lock',
        slotSpan: Math.abs(y1 - y0),
      });
    } else if (raw.showThumbNotch && tB >= 44) {
      const nr = Math.min(TCR, tH * 0.42, tB * 0.16);
      const nF = emitThumbNotchEdge(pt(-tH, y0), pt(-tH, y1), 1, 0, nr, Math.min(thumbNotchDepth, tH * 0.8));
      paths.push({ type: 'cut', segments: [...nF.lead, ...nF.notch, ...nF.tail] });
    } else {
      paths.push({ type: 'cut', segments: [line('cut', pt(-tH, y0), pt(-tH, y1))] });
    }

    // Rear wall / Spine right edge (Open Tray terminates here; Hinged Lid continues to Lid)
    if (trayHingedHasLid) {
      paths.push({ type: 'crease', segments: [line('crease', pt(xSpine1, y0), pt(xSpine1, y1))] });
      if (trayHingedDustFlaps) {
        paths.push({ type: 'crease', segments: [line('crease', pt(xSpine1, y0), pt(xLid1, y0))] });
        paths.push({ type: 'crease', segments: [line('crease', pt(xSpine1, y1), pt(xLid1, y1))] });
      } else {
        paths.push({ type: 'cut', segments: [line('cut', pt(xSpine1, y0), pt(xLid1, y0))] });
        paths.push({ type: 'cut', segments: [line('cut', pt(xSpine1, y1), pt(xLid1, y1))] });
      }
      if (effectiveShowTuckLock) {
        emitUniversalTuckLockCrease(pt(xLid1, y0), pt(xLid1, y1), 1, 0, tuckW, lidW, {
          pairKey: 'tuck-lock:tray-hinged-slit:front-wall<->lid-front',
          kind: 'tuck-lock',
          slotSpan: Math.abs(y1 - y0),
        });
      } else {
        paths.push({ type: 'crease', segments: [line('crease', pt(xLid1, y0), pt(xLid1, y1))] });
      }
    } else {
      paths.push({ type: 'cut', segments: [line('cut', pt(xSpine1, y0), pt(xSpine1, y1))] });
    }

    // Exact 90° 3D fold mapping: Ear(z, s) -> SideWall(S = s, Z = z)
    // Single-knife horizontal receiving slits at Z = 0.50*H with 45° inner lead-in tick
    // Semicircular locking lobes (diameter D = 0.50*H, R = 0.25*H) + catch neck C + 45° bevel
    const earOutS = Math.min(tH, tA * 0.44);
    const zSlit = roundHalf(tH * 0.50);
    const zSlitRear = roundHalf(hsSpH * 0.50);
    const earDiam = Math.min(tH - zSlit, earOutS * 0.50);
    const earDiamRear = Math.min(hsSpH - zSlitRear, earOutS * 0.50);
    const earR = earDiam * 0.50;
    const earRRear = earDiamRear * 0.50;
    const sCatch = Math.max(4.0, earOutS - earDiam);
    const sCatchRear = Math.max(4.0, earOutS - earDiamRear);
    const flatNeck = Math.min(2.5, Math.max(1.2, earR * 0.16));
    const sRoot = Math.min(sCatch * 0.45, Math.max(2.0, tH * 0.12));
    const slitExtra = Math.max(1.5, Math.min(3.5, d * 2.0 + 0.8));
    const leadTick = Math.min(5.0, Math.max(2.5, tH * 0.08));
    // THE DUST RELIEF CLEARS THE STRIPPING MINIMUM (measured 2026-12-15). It used to be 1.0-2.0 mm, which left a
    // 1.00 mm waste sliver beside the lid crease: dieboard-tight-vgap at (79.0, 48.9) and (79.0, -2.9) on a 63 x 46 x 15
    // tray, under the 3 mm stripping limit at geometryVerifier.ts 1146. Swept before concluding: the failure depends on H
    // ALONE (H 14/15/16 fail, 17 and above pass, A from 40 to 99 and B from 30 to 80 make no difference), so it is this
    // detail and not a limit of the box. 3.0 clears it; 0 also clears it but would put the cut on the crease, so the
    // relief stays and keeps the machine's minimum.
    const dustRelX = 3.0;

    for (const sgn of [1, -1] as const) {
      const yBase = sgn === 1 ? y1 : y0;
      const yOuter = yBase + sgn * tH;

      // Side wall outer cut (+ optional side-wall extension when No-Wing mode = side-extensions)
      if (hsSideExtW > 0) {
        const hsExtBev = Math.min(5.0, hsSideExtW * 0.35, tA * 0.12);
        paths.push({ type: 'cut', segments: [line('cut', pt(xBase0, yBase), pt(xBase0, yOuter))] });
        paths.push({ type: 'cut', segments: [line('cut', pt(xBase1, yBase), pt(xBase1, yOuter))] });
        paths.push({ type: 'crease', segments: [line('crease', pt(xBase0, yOuter), pt(xBase1, yOuter))] });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(xBase0, yOuter),
            pt(xBase0 + hsExtBev, yOuter + sgn * hsSideExtW),
            pt(xBase1 - hsExtBev, yOuter + sgn * hsSideExtW),
            pt(xBase1, yOuter),
          ]),
        });
      } else {
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(xBase0, yBase),
            pt(xBase0, yOuter),
            pt(xBase1, yOuter),
            pt(xBase1, yBase),
          ]),
        });
      }

      // Single-knife horizontal receiving slits at Z = 0.50*H with 45° lead-in ticks at BOTH ends (Matches P_TH_05_01_17_24214)
      const ySlFront = yBase + sgn * zSlit;
      const ySlRear = yBase + sgn * zSlitRear;
      const maxHalfSlitReach = Math.max(12.0, tA * 0.46 - leadTick);
      const slLeftA = xBase0 + Math.max(2.5, sCatch - slitExtra);
      const slLeftB = xBase0 + Math.max(slLeftA - xBase0 + 4.0, Math.min(maxHalfSlitReach, earOutS + slitExtra));
      const slRightA = xBase1 - Math.max(2.5, sCatchRear - slitExtra);
      const slRightB = xBase1 - Math.max(xBase1 - slRightA + 4.0, Math.min(maxHalfSlitReach, earOutS + slitExtra));

      // C-134: on folding board this stays the single-knife slit it has always been, byte for byte. On corrugated the ear is as
      // thick as the board and a cut with no height cannot take it, so the receiving side becomes a CLOSED opening whose height is
      // max(board + 2.00, 3.00) - his rule, and the 2.00 is the clearance their own length carries. The pointed ends are the same
      // 45 degree lead-ins the slit had, now part of the closed contour instead of two cuts ending in a hole.
      const recvOpening = receivingOpeningHeight(d, isCorrBoard);
      const closedOpening = (ySl: number, xa: number, xb: number) => {
        const lo = Math.min(xa, xb), hi = Math.max(xa, xb), h = recvOpening.height;
        const band = ySl === ySlFront ? tH : hsSpH;
        if (h > band - 1e-9) {
          throw new Error(
            `The receiving opening cannot be made on this board: it needs ${h.toFixed(2)} mm of height (board ${d.toFixed(2)} + ` +
            `${recvOpening.clearance.toFixed(2)} mm clearance, floored at ${recvOpening.floor.toFixed(2)}) and the wall band it sits ` +
            `in is ${band.toFixed(2)} mm high.`
          );
        }
        const pts = [
          pt(lo, ySl - h / 2), pt(hi, ySl - h / 2), pt(hi + leadTick, ySl),
          pt(hi, ySl + h / 2), pt(lo, ySl + h / 2), pt(lo - leadTick, ySl), pt(lo, ySl - h / 2),
        ];
        paths.push({ type: 'cut', closed: true, segments: polylineToSegments('cut', pts) });
      };
      if (recvOpening.isSlit) {
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(slLeftA - leadTick * 0.75, ySlFront - sgn * leadTick * 0.75),
            pt(slLeftA, ySlFront),
            pt(slLeftB, ySlFront),
            pt(slLeftB + leadTick, ySlFront - sgn * leadTick),
          ]),
        });
        paths.push({
          type: 'cut',
          segments: polylineToSegments('cut', [
            pt(slRightA + leadTick * 0.75, ySlRear - sgn * leadTick * 0.75),
            pt(slRightA, ySlRear),
            pt(slRightB, ySlRear),
            pt(slRightB - leadTick, ySlRear - sgn * leadTick),
          ]),
        });
      } else {
        closedOpening(ySlFront, slLeftA, slLeftB);
        closedOpening(ySlRear, slRightA, slRightB);
      }

      // FRONT EAR (hinged on yBase from -tH to 0; semicircle bulges in -x, point C hooks slit)
      paths.push({ type: 'crease', segments: [line('crease', pt(-tH, yBase), pt(xBase0, yBase))] });
      const yOuterF = yBase + sgn * earOutS;
      const yCatchF = yBase + sgn * sCatch;
      const yRootF = yBase + sgn * sRoot;
      const cxArcF = -(zSlit + flatNeck);
      const cyArcF = yBase + sgn * (earOutS - earR);
      paths.push({
        type: 'cut',
        segments: [
          line('cut', pt(xBase0, yOuterF), pt(cxArcF, yOuterF)),
          {
            kind: 'arc',
            type: 'cut',
            cx: cxArcF,
            cy: cyArcF,
            r: earR,
            startAngleDeg: sgn === 1 ? 90 : 270,
            endAngleDeg: sgn === 1 ? 270 : 90,
            ccw: sgn === 1,
            p1: pt(cxArcF, yOuterF),
            p2: pt(cxArcF, yCatchF),
          },
          line('cut', pt(cxArcF, yCatchF), pt(-zSlit, yCatchF)),
          line('cut', pt(-zSlit, yCatchF), pt(-tH, yRootF)),
          line('cut', pt(-tH, yRootF), pt(-tH, yBase)),
        ],
      });

      // REAR EAR (hinged on yBase from xBase1 to xSpine1; semicircle bulges in +x, point C hooks slit)
      paths.push({ type: 'crease', segments: [line('crease', pt(xBase1, yBase), pt(xSpine1, yBase))] });
      const yOuterR = yBase + sgn * earOutS;
      const yCatchR = yBase + sgn * sCatchRear;
      const yRootR = yBase + sgn * sRoot;
      const cxArcR = xBase1 + zSlitRear + flatNeck;
      const cyArcR = yBase + sgn * (earOutS - earRRear);
      paths.push({
        type: 'cut',
        segments: [
          line('cut', pt(xBase1, yOuterR), pt(cxArcR, yOuterR)),
          {
            kind: 'arc',
            type: 'cut',
            cx: cxArcR,
            cy: cyArcR,
            r: earRRear,
            startAngleDeg: sgn === 1 ? 90 : 270,
            endAngleDeg: sgn === 1 ? -90 : 450,
            ccw: sgn !== 1,
            p1: pt(cxArcR, yOuterR),
            p2: pt(cxArcR, yCatchR),
          },
          line('cut', pt(cxArcR, yCatchR), pt(xBase1 + zSlitRear, yCatchR)),
          line('cut', pt(xBase1 + zSlitRear, yCatchR), pt(xSpine1, yRootR)),
          line('cut', pt(xSpine1, yRootR), pt(xSpine1, yBase)),
        ],
      });

      // Optional Lid Side Dust Flaps (Exact smooth rounded factory wing silhouette matching P_TH_05_01_17_24214)
      if (trayHingedDustFlaps) {
        const yDustOut = yBase + sgn * dustH;
        const spineRel = dustRelX;
        const frontTaper = Math.min(12.0, Math.max(4.0, dustH * 0.28), lidW * 0.16);
        const shoulderH = Math.min(3.5, Math.max(1.5, dustH * 0.10));
        const rBack = Math.min(dustH * 0.44, lidW * 0.26, 22.0);
        const rFront = Math.min(dustH * 0.46, lidW * 0.28, 22.0);
        const wingPts: Point[] =
          spineRel > 0
            ? [
                pt(xSpine1, yBase),
                pt(xSpine1 + spineRel, yBase + sgn * spineRel),
                pt(xSpine1 + spineRel, yDustOut),
                pt(xLid1 - frontTaper, yDustOut),
                pt(xLid1 - dustRelX * 0.5, yBase + sgn * shoulderH),
                pt(xLid1, yBase),
              ]
            : [
                pt(xSpine1, yBase),
                pt(xSpine1, yDustOut),
                pt(xLid1 - frontTaper, yDustOut),
                pt(xLid1 - dustRelX * 0.5, yBase + sgn * shoulderH),
                pt(xLid1, yBase),
              ];
        const wingRadii =
          spineRel > 0
            ? [0, 0, rBack, rFront, 1.5, 0]
            : [0, rBack, rFront, 1.5, 0];
        paths.push({
          type: 'cut',
          segments: buildFilletedMixedSegments(wingPts, wingRadii),
        });
      }
    }

    // Lid Front Tuck Flap (with optional inward Front Tuck-Ears when No-Wing mode = front-tuck-ears)
    if (trayHingedHasLid) {
      if (trayHingedNoWingMode === 'front-tuck-ears') {
        const hsEarOut = Math.min(Math.max(12.0, tuckW * 0.90), tB * 0.28, 36.0);
        const hsEarRel = Math.min(2.0, Math.max(1.0, d * 1.5));
        const hsEarTap = Math.min(tuckW * 0.30, hsEarOut * 0.35);
        const hsEarR2 = Math.min(5.5, hsEarOut * 0.35, (tuckW - hsEarTap) * 0.45);
        paths.push({ type: 'crease', segments: [line('crease', pt(xLid1 + hsEarRel, y0), pt(xLid1 + tuckW, y0))] });
        paths.push({ type: 'crease', segments: [line('crease', pt(xLid1 + hsEarRel, y1), pt(xLid1 + tuckW, y1))] });
        paths.push({ type: 'cut', segments: [line('cut', pt(xLid1 + tuckW, y0), pt(xLid1 + tuckW, y1))] });
        paths.push({
          type: 'cut',
          segments: buildFilletedMixedSegments(
            [
              pt(xLid1, y0),
              pt(xLid1 + hsEarRel, y0),
              pt(xLid1 + hsEarRel + hsEarTap, y0 - hsEarOut),
              pt(xLid1 + tuckW - hsEarTap * 0.4, y0 - hsEarOut),
              pt(xLid1 + tuckW, y0),
            ],
            [0, 0, hsEarR2, hsEarR2, 0]
          ),
        });
        paths.push({
          type: 'cut',
          segments: buildFilletedMixedSegments(
            [
              pt(xLid1, y1),
              pt(xLid1 + hsEarRel, y1),
              pt(xLid1 + hsEarRel + hsEarTap, y1 + hsEarOut),
              pt(xLid1 + tuckW - hsEarTap * 0.4, y1 + hsEarOut),
              pt(xLid1 + tuckW, y1),
            ],
            [0, 0, hsEarR2, hsEarR2, 0]
          ),
        });
      } else {
        const tuckR = Math.min(10.0, tuckW * 0.42);
        paths.push({
          type: 'cut',
          segments: buildFilletedMixedSegments(
            [
              pt(xLid1, y0),
              pt(xLid1 + tuckW, y0),
              pt(xLid1 + tuckW, y1),
              pt(xLid1, y1),
            ],
            [0, tuckR, tuckR, 0]
          ),
        });
      }
    }

    const hsDims: LinearDimension[] = [
      { p1: pt(xBase0, tB * 0.5), p2: pt(xBase1, tB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: fmtCm(tA) },
      { p1: pt(xBase0 + tA * 0.72, 0), p2: pt(xBase0 + tA * 0.72, tB), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: fmtCm(tB) },
      { p1: pt(xBase1, tB * 0.5), p2: pt(xSpine1, tB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: hsSpH < 26 ? 'vertical' : 'horizontal', label: fmtCm(hsSpH) },
    ];
    if (trayHingedHasLid) {
      hsDims.push(
        { p1: pt(xSpine1, tB * 0.5), p2: pt(xLid1, tB * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: fmtCm(lidW) },
        { p1: pt(xLid1, tB * 0.35), p2: pt(xLid1 + tuckW, tB * 0.35), offset: 0, orientation: 'horizontal', textOrientation: tuckW < 26 ? 'vertical' : 'horizontal', label: fmtCm(tuckW) }
      );
      const hsPanels: PanelInfo[] = [
        { index: 0, label: `Base (${tA.toFixed(0)}×${tB.toFixed(0)})`, role: 'open', x0: xBase0, x1: xBase1, width: tA },
        { index: 1, label: `Spine (${hsSpH.toFixed(0)})`, role: 'dust', x0: xBase1, x1: xSpine1, width: hsSpH },
        { index: 2, label: `Lid (${lidW.toFixed(0)}×${tB.toFixed(0)})`, role: 'lid', x0: xSpine1, x1: xLid1, width: lidW },
      ];
      return finalizeResult(hsPanels, hsDims);
    }
    const openHsPanels: PanelInfo[] = [
      { index: 0, label: `Front (${tH.toFixed(0)})`, role: 'dust', x0: -tH, x1: xBase0, width: tH },
      { index: 1, label: `Base (${tA.toFixed(0)}×${tB.toFixed(0)})`, role: 'open', x0: xBase0, x1: xBase1, width: tA },
      { index: 2, label: `Rear (${hsSpH.toFixed(0)})`, role: 'dust', x0: xBase1, x1: xSpine1, width: hsSpH },
    ];
    return finalizeResult(openHsPanels, hsDims);
}

export function buildTray2PcRolloverDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    d,
    twoPiecePartMode,
    A,
    B,
    H,
    trayWallLockCount,
    trayLidDelta,
    trayLidH,
    cornerFlapReliefMM,
    cornerFlapAngleMode,
    paths,
    emitRollOverLockWall,
    finalizeResult,
  } = ctx;
    const bA = A;
    const bB = B;
    const baseH = H;
    const lidH = trayLidH;
    // Lid expansion: 4 * d in Corrugated vs 2.0 mm in Duplex (respects manual trayLidAllowance)
    const lidW = Number((bB + trayLidDelta).toFixed(2));
    const lidL = Number((bA + trayLidDelta).toFixed(2));

    const emitRollOverTrayPiece = (
      ox: number,
      oy: number,
      pW: number,
      pL: number,
      pH: number,
      locks: number,
      isBaseWallThumb = false
    ) => {
      // Side straight outer walls (Left & Right along pL) with 4C/6C double-wall standard corner flaps:
      // - Dual 45° base & outer corner reliefs (cornerFlapReliefMM)
      // - 15° inner edge taper (taperDx) when in Duplex / taper-15 mode
      // - Flap length strictly capped < pW / 2 - clearance so opposing flaps never collide inside double walls
      paths.push({ type: 'crease', segments: [line('crease', pt(ox, oy), pt(ox, oy + pL))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(ox + pW, oy), pt(ox + pW, oy + pL))] });
      const flapLen = Math.max(10, Math.min(pH - d, pW * 0.5 - Math.max(4, 2 * d)));
      const rel = pH >= 10 && flapLen >= 10 ? Math.min(cornerFlapReliefMM, Math.max(3.0, Math.min(pH * 0.30, flapLen * 0.30))) : Math.min(cornerFlapReliefMM, pH * 0.24, flapLen * 0.28);
      const outerRel = Math.min(rel, Math.max(1.5, pH * 0.14));
      const taperDx =
        cornerFlapAngleMode === 'square-0'
          ? 0
          : Math.min(pH * 0.24, Math.max(1.5, (flapLen - rel) * Math.tan(15 * DEG2RAD)));
      const innerInset = rel;

      // Left wall + top/bottom double-wall corner flaps
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(ox, oy + pL),
          pt(ox - innerInset, oy + pL + rel),
          pt(ox - innerInset, oy + pL + flapLen),
          pt(ox - pH + taperDx, oy + pL + flapLen),
          pt(ox - pH, oy + pL + outerRel),
          pt(ox - pH, oy - outerRel),
          pt(ox - pH + taperDx, oy - flapLen),
          pt(ox - innerInset, oy - flapLen),
          pt(ox - innerInset, oy - rel),
          pt(ox, oy),
        ]),
      });
      paths.push({ type: 'crease', segments: [line('crease', pt(ox - pH, oy), pt(ox, oy))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(ox - pH, oy + pL), pt(ox, oy + pL))] });

      // Right wall + top/bottom double-wall corner flaps
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [
          pt(ox + pW, oy + pL),
          pt(ox + pW + innerInset, oy + pL + rel),
          pt(ox + pW + innerInset, oy + pL + flapLen),
          pt(ox + pW + pH - taperDx, oy + pL + flapLen),
          pt(ox + pW + pH, oy + pL + outerRel),
          pt(ox + pW + pH, oy - outerRel),
          pt(ox + pW + pH - taperDx, oy - flapLen),
          pt(ox + pW + innerInset, oy - flapLen),
          pt(ox + pW + innerInset, oy - rel),
          pt(ox + pW, oy),
        ]),
      });
      paths.push({ type: 'crease', segments: [line('crease', pt(ox + pW, oy), pt(ox + pW + pH, oy))] });
      paths.push({ type: 'crease', segments: [line('crease', pt(ox + pW, oy + pL), pt(ox + pW + pH, oy + pL))] });

      // Top & Bottom Roll-Over Double Walls with N locking tabs & aligned female base slots
      emitRollOverLockWall(ox, oy + pL, 1, 0, 0, 1, pW, pH, 0, false, locks);
      emitRollOverLockWall(ox + pW, oy, -1, 0, 0, -1, pW, pH, 0, false, locks, isBaseWallThumb);
    };

    // Production Mode: Both / Base Only / Lid Only + Compact Pairing Gap
    const emitBase2 = twoPiecePartMode !== 'lid-only';
    const emitLid2 = twoPiecePartMode !== 'base-only';
    const pieceGap = Math.max(8, Math.round(3 * d + 6));
    const lidOriginX = emitBase2 ? bB + baseH + pieceGap + lidH : 0;
    const lidOriginY = emitBase2 ? (bA - lidL) * 0.5 : 0;

    if (emitBase2) {
      emitRollOverTrayPiece(0, 0, bB, bA, baseH, trayWallLockCount, raw.showThumbNotch);
    }
    if (emitLid2) {
      // THE LID IS ITS OWN PART. This family is two pieces by construction (the same twoPiecePartMode that decides
      // whether the base, the lid or both are emitted), and on one sheet the verifier cannot tell a second blank from a
      // stray shape unless the drawing says which piece each path belongs to. Tagging the paths this call emits changes
      // no coordinate; it only lets the drawing state what it already is.
      const lidFrom = paths.length;
      emitRollOverTrayPiece(lidOriginX, lidOriginY, lidW, lidL, lidH, trayWallLockCount, false);
      for (let i = lidFrom; i < paths.length; i++) paths[i].part = 'lid';
    }

    const twoPcPanels: PanelInfo[] = [];
    const twoPcDims: LinearDimension[] = [];
    if (emitBase2) {
      twoPcPanels.push({ index: twoPcPanels.length, label: `Base (${bB.toFixed(0)}×${bA.toFixed(0)}×${baseH.toFixed(0)})`, role: 'open', x0: 0, x1: bB, width: bB });
      twoPcDims.push(
        { p1: pt(0, bA * 0.35), p2: pt(bB, bA * 0.35), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(B) ${bB.toFixed(1)} mm` },
        { p1: pt(bB * 0.72, 0), p2: pt(bB * 0.72, bA), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(A) ${bA.toFixed(1)} mm` },
        { p1: pt(bB, bA * 0.5), p2: pt(bB + baseH, bA * 0.5), offset: 0, orientation: 'horizontal', textOrientation: baseH < 26 ? 'vertical' : 'horizontal', label: `(H) ${baseH.toFixed(1)} mm` }
      );
    }
    if (emitLid2) {
      twoPcPanels.push({ index: twoPcPanels.length, label: `Lid (${lidW.toFixed(1)}×${lidL.toFixed(1)}×${lidH.toFixed(0)})`, role: 'lid', x0: lidOriginX, x1: lidOriginX + lidW, width: lidW });
      twoPcDims.push(
        { p1: pt(lidOriginX, lidOriginY + lidL * 0.35), p2: pt(lidOriginX + lidW, lidOriginY + lidL * 0.35), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid W) ${lidW.toFixed(1)} mm` },
        { p1: pt(lidOriginX + lidW * 0.72, lidOriginY), p2: pt(lidOriginX + lidW * 0.72, lidOriginY + lidL), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(Lid L) ${lidL.toFixed(1)} mm` },
        { p1: pt(lidOriginX + lidW, lidOriginY + lidL * 0.5), p2: pt(lidOriginX + lidW + lidH, lidOriginY + lidL * 0.5), offset: 0, orientation: 'horizontal', textOrientation: lidH < 26 ? 'vertical' : 'horizontal', label: `(Lid H) ${lidH.toFixed(1)} mm` }
      );
    }
    return finalizeResult(twoPcPanels, twoPcDims);
}


// ---------------------------------------------------------------------------
// tray-1: Roll-Over Double-Wall Tray (wall -> rim -> return ply -> flange)
// Verified against file-2bbe3494 (235x360x30) and file-4d7d026c (400x270x29.5),
// scale 2.8345 pt/mm:
//   band stack per side: wall H | rim R | return H | flange F (B-walls),
//   A-walls (top/bottom) use flange F + 0.5.
//   blank W = A + 2*(2H+R+F),  blank H = B + 2*(2H+R+F+0.5)
//   A-wall ends: wall-band tongue extends (H+R-1) past the base edge
//   (height H-1.5, 1.5 mm chamfer at its outer corner); rim/return/flange
//   flush at the base edge; outer blank corners rounded r = trayRollCornerR.
//   B-wall ends: 45 deg diagonal relief from (-H,0) to (-H-R,-R), then a
//   corner tab (return+flange bands) extending R past the base edge, with a
//   half-round ear (trayRollEarLength x trayRollEarDepth) hinged at the tab
//   end. Observed but NOT modelled yet: 15xH notch in A-wall return bands.
// No cutouts/windows (Mido 11:32).
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// tray-1 variant: EngView EVF31201 "Self Locking Buffer Wall Tray with Double Lid".
// Measured from the library flat (778 x 453 sheet, ~0.684 px/mm, +-0.7 mm):
//   side/front bands: wall H | rim R | return ~H | flange F; side-wall end tongues
//   (28.5 wide, H+2.9 long) hinged to the side wall; slit cut 14.6 from each side
//   panel end across rim + half return; back wall H+2 then (optional) lid
//   L1 + L2 (each ~B+1) then rim | return | flange. No ears, no diagonals.
// No FEFCO code (not given by the library page). Values are estimates.
// ---------------------------------------------------------------------------
// module-level alias so builders with an offset-aware local pt() can still reach the real one
const ptBase = pt;

function buildTray1SlitLockDieLine(ctx: DieLineContext): ComputedDieLine {
  const { A, B, H, paths, finalizeResult } = ctx;
  const a = Math.max(60, A);
  const b = Math.max(60, B);
  const h = Math.max(15, H);
  const R = ctx.trayRollRimWidth;
  const F = ctx.trayRollFlangeWidth;
  const ptModule = ptBase;
  const emitSlit = (a: number, b: number, h: number, offX: number, offY: number) => {
    const pt = (x: number, y: number) => ptModule(x + offX, y + offY);
    const ret = Math.max(5, h - 0.8);
    const T = h + R + ret + F;
    const hasLid = ctx.trayRollHingedLid;
    const bw = h + 2;           // back wall (hinge to lid)
    const lidP = b;             // each lid layer (measured 200.3 / 199.7 for B=200)
    const tg = h + 2.9;         // tongue length
    const tw = h - 1.5;         // tongue width
    const e = 4.4;              // side flange end relief
    const fx = 16.8;            // flange end inset (front/back/lid)
    const sl = 14.6;            // slit offset from side panel end
    const cut = (pts: Point[]) => paths.push({ type: 'cut', segments: polylineToSegments('cut', pts) });
    const crease = (x1: number, y1: number, x2: number, y2: number) =>
      paths.push({ type: 'crease', segments: [line('crease', pt(x1, y1), pt(x2, y2))] });
    const P = (x: number, y: number) => pt(x, y);

    // column stack above (dir=+1) or below (dir=-1) the base. Returns outer end y.
    const stack = (dir: 1 | -1) => {
      const y0 = dir === 1 ? b : 0;
      let yc = y0;                 // current crease position
      const at = (d: number) => y0 + dir * d;
      const cr = (d: number, xa: number, xb: number) => crease(xa, at(d), xb, at(d));
      let d = 0;
      if (dir === 1 && hasLid) {
        d = bw; cr(d, 2.2, a - 2.2);
        d += lidP; cr(d, 0.7, a - 0.7);
        d += lidP; cr(d, 0.7, a - 0.7);
        d += R; cr(d, 0.7, a - 0.7);
        d += ret; cr(d, fx, a - fx);
        d += F;
      } else {
        d = h; cr(d, 2.2, a - 2.2);
        d += R; cr(d, 0.7, a - 0.7);
        d += ret; cr(d, fx, a - fx);
        d += F;
      }
      const dTot = d;
      // column edge cuts (left & right): vertical to dTot-34.4, slope to flange crease, end edge
      const yEdge = at(dTot - 34.4);
      const yFl = at(dTot - F);
      const yEnd = at(dTot);
      const left: Point[] = [P(0, y0), P(0, yEdge), P(fx, yFl), P(fx + 1.2, yEnd)];
      const right: Point[] = [P(a, y0), P(a, yEdge), P(a - fx, yFl), P(a - fx - 1.2, yEnd)];
      cut(left);
      cut(right);
      cut([P(fx + 1.2, yEnd), P(a - fx - 1.2, yEnd)]);
      yc = yEnd;
      return yc;
    };
    const yFront = stack(-1);
    const yBack = stack(1);

    // base outline + wall hinge creases (side-tongue hinge runs through x -tw-1.5..a+tw+1.5)
    crease(-(tw), 0, a + tw, 0);
    crease(-(tw), b, a + tw, b);
    crease(0, 0, 0, b);
    crease(a, 0, a, b);

    // side bands (left sgn=-1, right sgn=+1)
    for (const sgn of [-1, 1]) {
      const bx = sgn === -1 ? 0 : a;
      const X = (v: number) => bx + sgn * v;
      cut([P(X(tw), 0), P(X(T - 10.2), 0), P(X(T), e), P(X(T), b - e), P(X(T - 10.2), b), P(X(tw), b)]);
      crease(X(h), 1.5, X(h), b - 1.5);
      // The rim/return fold is severed by the two lock slits below, so it is drawn in three pieces with its ends
      // landing on the slit. A crease drawn straight through a slit tells the die to fold material the knife has
      // already cut away, and the geometry check refuses the file for it (4 crossings, 10 Dec).
      crease(X(h + R), 1.5, X(h + R), sl);
      crease(X(h + R), sl, X(h + R), b - sl);
      crease(X(h + R), b - sl, X(h + R), b - 1.5);
      crease(X(h + R + ret), 2.9, X(h + R + ret), b - 2.9);
      // lock slits across rim + half the return
      for (const ys of [sl, b - sl]) cut([P(X(h), ys), P(X(h + R + ret / 2), ys)]);
      // end tongues, hinged to the side wall at y=0 / y=b
      cut([P(X(tw), 0), P(X(tw - 2.8), -tg), P(bx, -tg)]);
      cut([P(X(tw), b), P(X(tw - 2.8), b + tg), P(bx, b + tg)]);
    }

    return { yFront, yBack, T };
  };
  const slMode = ctx.trayRollLidPair ? (ctx.twoPiecePartMode ?? 'both') : 'both';
  const slBaseOn = slMode !== 'lid-only';
  const slLidOn = !!ctx.trayRollLidPair && slMode !== 'base-only';
  const base0 = slBaseOn ? emitSlit(a, b, h, 0, 0) : { T: 0 };
  let slitLid: { ox: number; oy: number; la: number; lb: number; lh: number } | null = null;
  if (slLidOn) {
    const clr = ctx.trayRollLidClearance;
    const la = a + clr;
    const lb = b + clr;
    const lh = Math.max(15, ctx.trayRollLidHeight);
    const Tlid = lh + R + Math.max(5, lh - 0.8) + F;
    const gap = 12;
    const ox = slBaseOn ? a + base0.T + gap + Tlid : 0;
    const oy = slBaseOn ? (b - lb) / 2 : 0;
    emitSlit(la, lb, lh, ox, oy);
    slitLid = { ox, oy, la, lb, lh };
  }

  const panels: PanelInfo[] = [];
  const dims: LinearDimension[] = [];
  if (slBaseOn) {
    panels.push({ index: 0, label: `Base (${a.toFixed(0)}\u00d7${b.toFixed(0)}\u00d7${h.toFixed(0)})`, role: 'open', x0: 0, x1: a, width: a });
    dims.push(
    { p1: pt(0, b * 0.35), p2: pt(a, b * 0.35), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${a.toFixed(1)} mm` },
    { p1: pt(a * 0.72, 0), p2: pt(a * 0.72, b), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${b.toFixed(1)} mm` },
    { p1: pt(a, b * 0.5), p2: pt(a + h, b * 0.5), offset: 0, orientation: 'horizontal', textOrientation: h < 26 ? 'vertical' : 'horizontal', label: `(H) ${h.toFixed(1)} mm` }
    );
  }
  if (slitLid) {
    panels.push({
      index: panels.length,
      label: `Lid (${slitLid.la.toFixed(0)}\u00d7${slitLid.lb.toFixed(0)}\u00d7${slitLid.lh.toFixed(0)})`,
      role: 'lid',
      x0: slitLid.ox,
      x1: slitLid.ox + slitLid.la,
      width: slitLid.la,
    });
    dims.push(
      { p1: pt(slitLid.ox, slitLid.oy + slitLid.lb * 0.35), p2: pt(slitLid.ox + slitLid.la, slitLid.oy + slitLid.lb * 0.35), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${slitLid.la.toFixed(1)} mm` },
      { p1: pt(slitLid.ox + slitLid.la * 0.72, slitLid.oy), p2: pt(slitLid.ox + slitLid.la * 0.72, slitLid.oy + slitLid.lb), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(Lid B) ${slitLid.lb.toFixed(1)} mm` }
    );
  }
  return finalizeResult(panels, dims);
}

// ---------------------------------------------------------------------------
// EVF41260 Tapered Buffer Wall Tray with Foot-Lock (tray-1 variant, no FEFCO code).
// The four walls lean outward (trapezoid walls, wider at the top). Corner closure: the
// shared corner edge of an A wall and a B wall has one length, so the lean offsets follow
// from the vertical height Hz and the two slant heights:
//   oA = sqrt(sA^2 - Hz^2) (A wall leans out in y), oB = sqrt(sB^2 - Hz^2) (B wall in x).
// A wall: trapezoid with CREASED slanted edges that carry a triangular corner gusset.
// B wall: trapezoid with CUT slanted edges. Each wall has rim | return | flange; the B
// return bands carry the ear arcs; flanges have the foot-lock step. Sizes are measured from
// the EngView flat (+-1 mm); the vertical height Hz is an estimate (self-consistent with
// both slant heights and the sheet size 547.3 x 495.2).
// ---------------------------------------------------------------------------
function buildTray1TaperDieLine(ctx: DieLineContext): ComputedDieLine {
  const { A, B, paths, finalizeResult } = ctx;
  const L = Math.max(60, A);
  const W = Math.max(60, B);
  const R = ctx.trayRollRimWidth;
  const F = ctx.trayRollFlangeWidth;
  const sA = ctx.trayTaperSlantA;
  const sB = ctx.trayTaperSlantB;
  const Hz = Math.min(ctx.trayTaperH, sA - 0.5, sB - 0.5);
  const ptModule = ptBase;
  const rA = ctx.trayTaperReturnA;
  const rB = ctx.trayTaperReturnB;
  const ins = ctx.trayTaperInset;
  const earD = Math.max(0.5, ctx.trayRollEarDepth); // 0 gave a NaN arc (rr = w^2 / 0)
  // emits one taper blank at offset (offX, offY); the lid pair reuses it with the lid's own size
  const emitTaper = (L: number, W: number, sA: number, sB: number, Hz: number, offX: number, offY: number) => {
    const pt = (x: number, y: number) => ptModule(x + offX, y + offY);
    const oA = Math.sqrt(Math.max(0, sA * sA - Hz * Hz));
    const oB = Math.sqrt(Math.max(0, sB * sB - Hz * Hz));
    const fw = Math.min(ctx.trayTaperFootW, L * 0.2, W * 0.2);
    const fh = Math.min(ctx.trayTaperFootH, F - 1);
    const cut = (pts: Point[]) => paths.push({ type: 'cut', segments: polylineToSegments('cut', pts) });
    const crease = (x1: number, y1: number, x2: number, y2: number) =>
      paths.push({ type: 'crease', segments: [line('crease', pt(x1, y1), pt(x2, y2))] });
    const bulgeArc = (x0: number, x1: number, y: number, depth: number): Point[] => {
      // circular arc over the chord x0..x1 (x0 < x1) bulging +y by `depth`
      const out: Point[] = [];
      const n = 10;
      const w = Math.abs(x1 - x0);
      const cx = (x0 + x1) / 2;
      const rr = (w * w) / (8 * depth) + depth / 2;
      const cyc = y - (rr - depth);
      const a0 = Math.atan2(y - cyc, x0 - cx);
      let a1 = Math.atan2(y - cyc, x1 - cx);
      // Deep-ear fix: keep the bulge on the +y sagitta side even when depth >= chord/2
      // (circle centre crosses the chord and the raw atan2 sweep would flip inward).
      const midY1 = cyc + rr * Math.sin((a0 + a1) / 2);
      const a1Alt = a1 + (a1 > a0 ? -2 * Math.PI : 2 * Math.PI);
      const midY2 = cyc + rr * Math.sin((a0 + a1Alt) / 2);
      if (Math.abs(midY2 - (y + depth)) < Math.abs(midY1 - (y + depth))) a1 = a1Alt;
      for (let i = 0; i <= n; i++) {
        const th = a0 + ((a1 - a0) * i) / n;
        out.push(ptModule(cx + rr * Math.cos(th), cyc + rr * Math.sin(th))); // raw: the caller's Q() adds the offset
      }
      return out;
    };
    const Xr = sB + R + rB; // B return/flange crease, distance from the base edge
    const Xo = Xr + F;
    const yRet = sA + R;
    const yFl = sA + R + rA;
    const yTop = sA + R + rA + F;
    const near = F - fh;

    // corner at base corner (cx, cy); dx/dy = outward direction (-1/+1) in x / y.
    const emitCorner = (cx: number, cy: number, dx: number, dy: number) => {
      const Q = (u: number, v: number) => pt(cx + dx * u, cy + dy * v); // u outward x, v outward y
      // A-wall side: gusset free edge, outer rim edge, return/flange outline with foot step
      cut([
        Q(sB, oA),            // B wall top corner (gusset tip)
        Q(oB, sA),            // A wall top corner
        Q(oB, yRet),
        Q(-ins, yRet),
        Q(-ins, yFl + near),
        Q(-ins - fw, yFl + near),
        Q(-ins - fw, yTop),
      ]);
      // B-wall side: cut slanted edge, rim corner diagonal, ear arc, flange foot step
      const arc = bulgeArc(sB + R, Xr, -ins, earD);
      const pts: Point[] = [Q(0, 0), Q(sB, oA), Q(sB + R, -ins)];
      for (const a of arc.slice(1)) pts.push(Q(a.x, a.y));
      pts.push(Q(Xr + near, -ins), Q(Xr + near, -ins - fw), Q(Xo, -ins - fw));
      cut(pts);
      // A-wall slanted crease (carries the gusset)
      paths.push({ type: 'crease', segments: [line('crease', Q(0, 0), Q(oB, sA))] });
      // ear hinge across the return band end
      paths.push({ type: 'crease', segments: [line('crease', Q(sB + R, -ins), Q(Xr, -ins))] });
    };
    emitCorner(0, 0, -1, -1);
    emitCorner(L, 0, 1, -1);
    emitCorner(0, W, -1, 1);
    emitCorner(L, W, 1, 1);

    // outer straight edges
    cut([pt(ins + fw, -yTop), pt(L - ins - fw, -yTop)]);
    cut([pt(ins + fw, W + yTop), pt(L - ins - fw, W + yTop)]);
    cut([pt(-Xo, ins + fw), pt(-Xo, W - ins - fw)]);
    cut([pt(L + Xo, ins + fw), pt(L + Xo, W - ins - fw)]);

    // base outline
    crease(0, 0, L, 0);
    crease(L, 0, L, W);
    crease(L, W, 0, W);
    crease(0, W, 0, 0);
    // A bands (bottom, top)
    for (const [y0, dy] of [[0, -1], [W, 1]] as Array<[number, number]>) {
      crease(-oB, y0 + dy * sA, L + oB, y0 + dy * sA);       // wall / rim
      crease(ins, y0 + dy * yRet, L - ins, y0 + dy * yRet);  // rim / return
      crease(ins, y0 + dy * yFl, L - ins, y0 + dy * yFl);    // return / flange
    }
    // B bands (left, right)
    for (const [x0, dx] of [[0, -1], [L, 1]] as Array<[number, number]>) {
      crease(x0 + dx * sB, -oA, x0 + dx * sB, W + oA);           // wall / rim
      crease(x0 + dx * (sB + R), ins, x0 + dx * (sB + R), W - ins); // rim / return
      crease(x0 + dx * Xr, ins, x0 + dx * Xr, W - ins);             // return / flange
    }

  };
  const tpMode = ctx.trayRollLidPair ? (ctx.twoPiecePartMode ?? 'both') : 'both';
  const tpBaseOn = tpMode !== 'lid-only';
  const tpLidOn = !!ctx.trayRollLidPair && tpMode !== 'base-only';
  if (tpBaseOn) emitTaper(L, W, sA, sB, Hz, 0, 0);
  let taperLid: { ox: number; oy: number; la: number; lb: number; lh: number } | null = null;
  if (tpLidOn) {
    const clr = ctx.trayRollLidClearance;
    const la = L + clr;
    const lb = W + clr;
    const lh = Math.max(15, ctx.trayRollLidHeight);
    const k = lh / Hz;
    const XoBase = sB + R + rB + F;
    const XoLid = sB * k + R + rB + F;
    const gap = Math.max(8, Math.round(3 * earD + 6));
    const ox = tpBaseOn ? L + XoBase + gap + XoLid : 0;
    const oy = tpBaseOn ? (W - lb) / 2 : 0;
    emitTaper(la, lb, sA * k, sB * k, lh, ox, oy);
    taperLid = { ox, oy, la, lb, lh };
  }

  const panels: PanelInfo[] = [];
  const dims: LinearDimension[] = [];
  if (tpBaseOn) {
    panels.push({ index: 0, label: `Base (${L.toFixed(0)}\u00d7${W.toFixed(0)}\u00d7${Hz.toFixed(0)})`, role: 'open', x0: 0, x1: L, width: L });
    dims.push(
    { p1: pt(0, W * 0.35), p2: pt(L, W * 0.35), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${L.toFixed(1)} mm` },
    { p1: pt(L * 0.72, 0), p2: pt(L * 0.72, W), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${W.toFixed(1)} mm` }
    );
  }
  if (taperLid) {
    panels.push({
      index: panels.length,
      label: `Lid (${taperLid.la.toFixed(0)}\u00d7${taperLid.lb.toFixed(0)}\u00d7${taperLid.lh.toFixed(0)})`,
      role: 'lid',
      x0: taperLid.ox,
      x1: taperLid.ox + taperLid.la,
      width: taperLid.la,
    });
    dims.push(
      { p1: pt(taperLid.ox, taperLid.oy + taperLid.lb * 0.35), p2: pt(taperLid.ox + taperLid.la, taperLid.oy + taperLid.lb * 0.35), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${taperLid.la.toFixed(1)} mm` },
      { p1: pt(taperLid.ox + taperLid.la * 0.72, taperLid.oy), p2: pt(taperLid.ox + taperLid.la * 0.72, taperLid.oy + taperLid.lb), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(Lid B) ${taperLid.lb.toFixed(1)} mm` }
    );
  }
  return finalizeResult(panels, dims);
}

export function buildTray1RolloverDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  if (ctx.trayTaper) return buildTray1TaperDieLine(ctx);
  if (ctx.trayRollSlitLock) return buildTray1SlitLockDieLine(ctx);
  const { A, B, H, d, paths, finalizeResult } = ctx;
  // NO SILENT SUBSTITUTE (2026-12-15, main): the entered size is the drawn size. Rollover's failing depths (B 10-30,
  // measured with the clamp lifted) are refused by the export guard; B 32 and up export. The 40 mm clamp was a
  // substitute the user never asked for, not a limit of the box.
  const a = A;
  const b = B;
  const h = Math.max(15, H);
  const R = ctx.trayRollRimWidth;
  const F = ctx.trayRollFlangeWidth;
  // ear chord = H in both reference vectors; 0 = auto
  const earD = ctx.trayRollEarDepth;

  const cut = (pts: Point[]) =>
    paths.push({ type: 'cut', segments: polylineToSegments('cut', pts) });
  // THE CORNER SLITS DECLARE THEMSELVES (Mido, through main, 2026-12-24). With Corner Slit Only on, these two cuts per
  // corner touch nothing on purpose. The shape is the only thing that knows it drew them, so the path carries the
  // declaration and the verifier honours it; the verifier still refuses any path that arrives undeclared.
  const cutSlit = (pts: Point[]) =>
    paths.push({ type: 'cut', feature: 'corner-slit', segments: polylineToSegments('cut', pts) } as any);
  const crease = (p1: Point, p2: Point) =>
    paths.push({ type: 'crease', segments: [line('crease', p1, p2)] });
  const arc = (cx: number, cy: number, r: number, a0: number, a1: number): Point[] => {
    const out: Point[] = [];
    const n = 8;
    for (let i = 0; i <= n; i++) {
      const th = a0 + ((a1 - a0) * i) / n;
      out.push(pt(cx + r * Math.cos(th), cy + r * Math.sin(th)));
    }
    return out;
  };
  const earArc = (x0: number, x1: number, y: number, depth: number, up: boolean): Point[] => {
    // ear = CIRCULAR arc, chord (x0..x1) with sagitta `depth` (verified against both
    // reference vectors: file 7 chord 29.5 sag 6.31, file 8 chord 30 sag 10, both R-consistent)
    const out: Point[] = [];
    const n = 10;
    const w = Math.abs(x1 - x0);
    const cx = (x0 + x1) / 2;
    const rr = (w * w) / (8 * depth) + depth / 2; // circle radius through chord+sagitta
    const cyc = y + (up ? 1 : -1) * (rr - depth); // circle centre on the far side
    const a0 = Math.atan2(y - cyc, x0 - cx);
    let a1 = Math.atan2(y - cyc, x1 - cx);
    // Deep-ear fix (Mido 12/2): when sagitta >= chord/2 the circle centre crosses the
    // chord and the raw atan2 sweep flips to the wrong side (ear bites INTO the tongue
    // instead of bulging out). Pick the sweep whose midpoint lands on the sagitta side.
    const wantY = up ? y - depth : y + depth;
    const midY1 = cyc + rr * Math.sin((a0 + a1) / 2);
    const a1Alt = a1 + (a1 > a0 ? -2 * Math.PI : 2 * Math.PI);
    const midY2 = cyc + rr * Math.sin((a0 + a1Alt) / 2);
    if (Math.abs(midY2 - wantY) < Math.abs(midY1 - wantY)) a1 = a1Alt;
    for (let i = 0; i <= n; i++) {
      const th = a0 + ((a1 - a0) * i) / n;
      out.push(pt(cx + rr * Math.cos(th), cyc + rr * Math.sin(th)));
    }
    return out;
  };

  // ---- emit one blank (ta x tb x th) with its base lower-left corner at (ox, oy).
  // Band stack: wall H | rim R | return H | flange F (A-walls F+0.5).
  const emitTray = (ta: number, tb: number, th: number, ox: number, oy: number) => {
    const earWt = ctx.trayRollEarLength > 0 ? ctx.trayRollEarLength : th; // ear chord follows THIS piece's wall height (lid uses its own)
    const Tb = 2 * th + R + F;       // left/right (B-edge) band depth
    const Ta = 2 * th + R + F + ctx.trayRollAFlangeExtra; // top/bottom (A-edge) band depth
    const sq = ctx.trayRollSquareCorners; // EVF41201: square outer blank corners
    const cr = Math.max(0, Math.min(ctx.trayRollCornerR, Ta * 0.45, ta * 0.25, tb * 0.25));
    const tongueW = th + R - 1 + ctx.trayRollTongueExtra; // A-wall tongue extension past base edge
    const tongueH = th - ctx.trayRollTongueInset;
    const cham = Math.max(0, Math.min(ctx.trayRollChamfer, tongueW - 2, tongueH - 2));
    const P = (x: number, y: number) => pt(ox + x, oy + y);

    // ---- A-wall (bottom / top) end profile, local coords: base corner (0,0),
    // panel extends -y, end extends -x. Returns the outline polyline of one end
    // from the base corner to the flange outer edge.
    const aEnd = (): Point[] => {
      const pts: Point[] = [pt(0, 0)];
      pts.push(pt(-tongueW, 0));                    // tongue bottom (cut along base edge)
      pts.push(pt(-tongueW, -tongueH));             // tongue left edge
      pts.push(pt(-cham, -tongueH));                // tongue top
      pts.push(pt(0, -th));                         // chamfer to base-edge line
      if (sq) {
        pts.push(pt(0, -Ta));                       // square outer corner
      } else {
        pts.push(pt(0, -(Ta - cr)));                // rim/return/flange flush
        pts.push(...arc(cr, -(Ta - cr), cr, Math.PI, Math.PI * 1.5).slice(1)); // outer corner
      }
      return pts;
    };

    // ---- B-wall (left / right) end profile, local coords: base corner (0,0),
    // panel extends -x and +y. The end is SHORTENED: wall band flush at y=0,
    // 45 deg diagonal across the rim corner, return+flange bands start at y=R,
    // and a half-round ear flap (earWt x earD) is hinged at y=R on the return
    // band, its free edge bulging earD toward the panel end.
    const bEnd = (): Point[] => {
      // base-edge segment (0,0)->(-th,0) is already cut by the A-wall tongue bottom: start at its end
      const pts: Point[] = [pt(-th, 0)];
      pts.push(pt(-(th + R), R));                   // 45 deg diagonal across rim corner
      if (earWt > 0 && earD > 0) {
        pts.push(...earArc(-(th + R), -(th + R + earWt), R, earD, true).slice(1));
      }
      pts.push(pt(-Tb, R));                         // flange band end edge
      return pts;
    };

    const emitAEnd = (ex: number, ey: number, mx: number, my: number) => {
      const ap = aEnd().filter((p, i, arr) => i === 0 || Math.hypot(p.x - arr[i - 1].x, p.y - arr[i - 1].y) > 1e-6);
      cut(ap.map((p) => pt(ex + mx * p.x, ey + my * p.y)));
    };
    const emitBEnd = (ex: number, ey: number, mx: number, my: number) => {
      cut(bEnd().map((p) => pt(ex + mx * p.x, ey + my * p.y)));
    };

    // base corners: BL (0,0), BR (ta,0), TR (ta,tb), TL (0,tb) in local coords
    emitAEnd(ox, oy, 1, 1);
    emitAEnd(ox + ta, oy, -1, 1);
    emitAEnd(ox, oy + tb, 1, -1);
    emitAEnd(ox + ta, oy + tb, -1, -1);
    emitBEnd(ox, oy, 1, 1);
    emitBEnd(ox, oy + tb, 1, -1);
    emitBEnd(ox + ta, oy, -1, 1);
    emitBEnd(ox + ta, oy + tb, -1, -1);

    // ---- straight outer edges ----
    cut([P(sq ? 0 : cr, -Ta), P(sq ? ta : ta - cr, -Ta)]);
    cut([P(sq ? 0 : cr, tb + Ta), P(sq ? ta : ta - cr, tb + Ta)]);
    cut([P(-Tb, R), P(-Tb, tb - R)]);
    cut([P(ta + Tb, R), P(ta + Tb, tb - R)]);

    // ---- creases ----
    // base outline
    crease(P(0, 0), P(ta, 0));
    crease(P(ta, 0), P(ta, tb));
    crease(P(ta, tb), P(0, tb));
    crease(P(0, tb), P(0, 0));
    // tongue hinge creases: base-corner verticals extended through the wall band
    // (verified in the reference die: full wall height H)
    crease(P(0, -th), P(0, 0));
    crease(P(ta, -th), P(ta, 0));
    crease(P(0, tb), P(0, tb + th));
    crease(P(ta, tb), P(ta, tb + th));
    // A-wall band creases (bottom/top panels): wall/rim, rim/return, return/flange
    for (const yBase of [0, tb]) {
      const sgn = yBase === 0 ? -1 : 1;
      crease(P(0, yBase + sgn * th), P(ta, yBase + sgn * th));
      crease(P(0, yBase + sgn * (th + R)), P(ta, yBase + sgn * (th + R)));
      crease(P(ctx.trayRollSlitOnly ? 0 : Math.max(R, cr), yBase + sgn * (2 * th + R)), P(ctx.trayRollSlitOnly ? ta : ta - Math.max(R, cr), yBase + sgn * (2 * th + R)));
    }
    // B-wall band creases (left/right panels)
    for (const xBase of [0, ta]) {
      const sgn = xBase === 0 ? -1 : 1;
      crease(P(xBase + sgn * th, 0), P(xBase + sgn * th, tb));
      crease(P(xBase + sgn * (th + R), R), P(xBase + sgn * (th + R), tb - R)); // starts at the diagonal end (no crease in the cut-away corner)
      crease(P(xBase + sgn * (2 * th + R), R), P(xBase + sgn * (2 * th + R), tb - R));
    }
    // corner U-cuts (verified in the reference vector): at each A-wall band end the
    // outer 15mm of the RETURN band is separated from the rest — a slit at x=cr from
    // the rim/return line to the return/flange line, plus a cut along the
    // return/flange line from the panel edge to that slit. This is what lets the
    // rolled rim wrap the corner and the ear engage.
    // 1.1.63: slit x-offset = Rim width (PDF refs 360x250 / 305x250 H40: Rim15, CornerR10 -> slot 15 wide).
    // max(R,cr) keeps the old position when Rim < Corner R (no reference there).
    const slitX = Math.max(R, cr);
    for (const yBase of [0, tb]) {
      const sgn = yBase === 0 ? -1 : 1;
      const yIn = yBase + sgn * (th + R);      // rim/return line
      const yOut = yBase + sgn * (2 * th + R); // return/flange line
      (ctx.trayRollSlitOnly ? cutSlit : cut)([P(slitX, yIn), P(slitX, yOut)]);
      // The U-cut must end ON the blank outline. When the rounded outer corner (radius cr) already
      // curves away at the return/flange line, stop at the arc instead of crossing it (touch, no overlap).
      const dyArc = sq ? 0 : Math.max(0, (2 * th + R) - (Ta - cr));
      let xEdge = 0;
      if (dyArc > 0 && dyArc < cr) {
        // land on the emitted polyline chord (same 8-segment arc as aEnd) so the join touches exactly
        const ap = arc(cr, -(Ta - cr), cr, Math.PI, Math.PI * 1.5);
        const yT = -(2 * th + R);
        for (let i = 1; i < ap.length; i++) {
          const q0 = ap[i - 1], q1 = ap[i];
          if ((q0.y - yT) * (q1.y - yT) <= 0 && q0.y !== q1.y) { xEdge = q0.x + ((yT - q0.y) / (q1.y - q0.y)) * (q1.x - q0.x); break; }
        }
      }
      if (!ctx.trayRollSlitOnly) cut([P(slitX, yOut), P(xEdge, yOut)]);
      (ctx.trayRollSlitOnly ? cutSlit : cut)([P(ta - slitX, yIn), P(ta - slitX, yOut)]);
      if (!ctx.trayRollSlitOnly) cut([P(ta - slitX, yOut), P(ta - xEdge, yOut)]);
    }
    // THE EAR'S MOUTH CARRIES NO CREASE (2026-12-16, C-130, his ruling on the image).
    // Four creases used to run across the ear at the tab end, along the return band: measured on tray-1-rollover at board 0.50
    // with the ears on, the horizontal crease at (-44.50, 15.00)-(-74.00, 15.00) ran straight across the opening of the ear's
    // U. He looked at the crop and ruled it out: a fold line across the ear lets the ear fold instead of standing out and
    // interlocking, so it would not hold. The vertical creases along the ear stay exactly as they were - his words: they are
    // correct. Nothing is put in their place.
  };

  const rlMode = ctx.trayRollLidPair ? (ctx.twoPiecePartMode ?? 'both') : 'both';
  const rlBaseOn = rlMode !== 'lid-only';
  const rlLidOn = !!ctx.trayRollLidPair && rlMode !== 'base-only';
  if (rlBaseOn) emitTray(a, b, h, 0, 0);

  // optional separate lid piece (base + clearance on A/B, own wall height)
  let lid: { ox: number; oy: number; la: number; lb: number; lh: number } | null = null;
  if (rlLidOn) {
    const clr = ctx.trayRollLidClearance;
    const la = a + clr;
    const lb = b + clr;
    const lh = Math.max(15, ctx.trayRollLidHeight);
    const gap = Math.max(8, Math.round(3 * d + 6));
    const ox = rlBaseOn ? a + (2 * h + R + F) + (2 * lh + R + F) + gap : 0;
    const oy = rlBaseOn ? (b - lb) / 2 : 0;
    emitTray(la, lb, lh, ox, oy);
    lid = { ox, oy, la, lb, lh };
  }

  const panels: PanelInfo[] = [];
  const dims: LinearDimension[] = [];
  if (rlBaseOn) {
    panels.push({ index: 0, label: `Base (${a.toFixed(0)}\u00d7${b.toFixed(0)}\u00d7${h.toFixed(0)})`, role: 'open', x0: 0, x1: a, width: a });
    dims.push(
    { p1: pt(0, b * 0.35), p2: pt(a, b * 0.35), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${a.toFixed(1)} mm` },
    { p1: pt(a * 0.72, 0), p2: pt(a * 0.72, b), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${b.toFixed(1)} mm` },
    { p1: pt(a, b * 0.5), p2: pt(a + h, b * 0.5), offset: 0, orientation: 'horizontal', textOrientation: h < 26 ? 'vertical' : 'horizontal', label: `(H) ${h.toFixed(1)} mm` }
    );
  }
  if (lid) {
    panels.push({
      index: panels.length,
      label: `Lid (${lid.la.toFixed(0)}\u00d7${lid.lb.toFixed(0)}\u00d7${lid.lh.toFixed(0)})`,
      role: 'lid',
      x0: lid.ox,
      x1: lid.ox + lid.la,
      width: lid.la,
    });
    dims.push(
      { p1: pt(lid.ox, lid.oy + lid.lb * 0.35), p2: pt(lid.ox + lid.la, lid.oy + lid.lb * 0.35), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Lid A) ${lid.la.toFixed(1)} mm` },
      { p1: pt(lid.ox + lid.la * 0.72, lid.oy), p2: pt(lid.ox + lid.la * 0.72, lid.oy + lid.lb), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(Lid B) ${lid.lb.toFixed(1)} mm` },
      { p1: pt(lid.ox + lid.la, lid.oy + lid.lb * 0.5), p2: pt(lid.ox + lid.la + lid.lh, lid.oy + lid.lb * 0.5), offset: 0, orientation: 'horizontal', textOrientation: lid.lh < 26 ? 'vertical' : 'horizontal', label: `(Lid H) ${lid.lh.toFixed(1)} mm` }
    );
  }
  return finalizeResult(panels, dims);
}


// #1163 EVF22031 Triangular Tray with Lid: triangular base (side L=A, base angles triA1/triA2),
// tray walls H on the slants, back wall = hinge band (L x H) with locking ears, hinged lid
// triangle with slant flaps + hook tabs, tray apex dovetail cap, lid apex tuck tab.
// hook-tab / receiver-slit positions along the wall, measured from the EVF22031 reference (estimate +-0.7mm)
const TRI_TAB_FRACS = [0.16, 0.83];

function buildTriTrayLidDieLine(ctx: DieLineContext): ComputedDieLine {
  // THE TRIANGULAR LID'S APEX COLLAPSES BELOW A 46 MM FACE (measured 2026-12-15). Swept A from 36 to 56 at B 450 and at
  // B 200, and again at H 40 and H 80: the outer loop fails to close for A up to 42 and closes from A 44, at every B and
  // every H tested. The cause is the lid apex: its V arms shrink with the face and at 38 x 450 the nearest break is the
  // V's own 0.45 mm arm - a sliver, not a rounding gap. The bound is two millimetres above the first closing size.
  if (ctx.A < 46) {
    throw new Error(
      'The triangular lid does not close below a 46 mm face: measured, it closes at A 44 and fails at A 42 and below, ' +
        'at every depth and height tried, because the apex V collapses to a sliver. That is a limit of our own outline, ' +
        'not of the box - make the face 46 mm or more, or tell us the size you need and it will be measured.'
    );
  }
  const { A, H, paths, finalizeResult } = ctx;
  const L = Math.max(40, A);
  const Hw = H;
  const a1 = (ctx.triA1 * Math.PI) / 180;
  const a2 = (ctx.triA2 * Math.PI) / 180;
  const s1 = (L * Math.sin(a2)) / Math.sin(a1 + a2);
  const ta = s1 * Math.sin(a1);
  const ax = s1 * Math.cos(a1);
  const apex = pt(ax, -ta);
  const lidApex = pt(ax, Hw + ta);
  const lidW = ctx.triLidWall;
  const earH = Math.min(ctx.triBackEarH, Hw - 2);
  const tabW = ctx.triHookTabW;
  const tabH = ctx.triHookTabH;
  const apW = Math.min(ctx.triApexTabW, 2 * ta * 0.4);
  const lidTabW = ctx.triLidTabW;
  const lidTabD = ctx.triLidTabDepth;
  const cut = (pts: Point[]) => paths.push({ type: 'cut', segments: polylineToSegments('cut', pts) });
  const crease = (x1: number, y1: number, x2: number, y2: number) =>
    paths.push({ type: 'crease', segments: [line('crease', pt(x1, y1), pt(x2, y2))] });
  const add = (p: Point, q: Point): Point => pt(p.x + q.x, p.y + q.y);
  const mul = (q: Point, k: number): Point => pt(q.x * k, q.y * k);

  const d1 = pt(Math.cos(a1), -Math.sin(a1)); // tray left slant (0,0)->apex
  const n1 = pt(d1.y, -d1.x); // outward normal (down-left)
  const d2 = pt(-Math.cos(a2), -Math.sin(a2)); // tray right slant (L,0)->apex
  const n2 = pt(-d2.y, d2.x); // outward normal (down-right)
  const u1 = pt(Math.cos(a1), Math.sin(a1)); // lid left slant (0,H)->lidApex
  const m1 = pt(-u1.y, u1.x); // outward (up-left)
  const u2 = pt(-Math.cos(a2), Math.sin(a2)); // lid right slant
  const m2 = pt(u2.y, -u2.x); // outward (up-right)

  // apex bisectors (exterior)
  const bn = (v: Point): Point => { const l = Math.hypot(v.x, v.y) || 1; return pt(v.x / l, v.y / l); };
  const bOut = bn(pt(d1.x + d2.x, d1.y + d2.y));
  const hb = pt(-bOut.y, bOut.x); // hinge direction at tray apex (points +x when symmetric)
  const hb2 = hb; // lid apex hinge direction (same axis, mirrored fan)
  const bOutL = pt(-bOut.x, -bOut.y);

  // the EVF22031 reference has NO apex cap or tuck tab: the wall ends are square cuts that meet in a V at the apex point
  const e0 = add(apex, mul(n1, Hw));
  const e1 = add(apex, mul(n2, Hw));
  cut([e0, apex, e1]);

  // tray slant walls (parallelogram strips, mitered back ends; apex end = dovetail end corner,
  // the dovetail side edges h0-e0 / h1-e1 complete the boundary, no double cut)
  cut([pt(0, 0), mul(n1, Hw), e0]);
  cut([pt(L, 0), add(pt(L, 0), mul(n2, Hw)), e1]);

  // back wall (band) with locking ears at both ends
  const y0e = (Hw - earH) / 2;
  const y1e = (Hw + earH) / 2;
  cut([pt(0, 0), pt(0, y0e), pt(-Hw, y0e), pt(-Hw, y1e), pt(0, y1e), pt(0, Hw)]);
  cut([pt(L, 0), pt(L, y0e), pt(L + Hw, y0e), pt(L + Hw, y1e), pt(L, y1e), pt(L, Hw)]);
  crease(0, y0e, 0, y1e);
  crease(L, y0e, L, y1e);

  // lid flap ends are square cuts meeting in a V at the lid apex (no tuck tab in the reference)
  const lidE0 = add(lidApex, mul(m1, lidW));
  const lidE1 = add(lidApex, mul(m2, lidW));
  cut([lidE0, lidApex, lidE1]);

  // lid slant flaps with two hook tabs each
  // THE FLAP ENDS ON THE V'S OWN POINT (measured 2026-12-15). It used to be computed a second time as
  // lidApex + nrm * lidW, which is the same point in exact arithmetic but not in floating point: on a 38 x 450 x 18
  // tray the two expressions landed 0.45 mm apart, leaving a 0.45 mm cut stub at (37.2, 62.8) and an outer loop the
  // verifier could not close (open-outer-loop, 12 free ends). The end point is now passed in, so the outline closes on
  // the point the V already uses - one definition, not two that nearly agree.
  const flap = (base: Point, dir: Point, nrm: Point, oEnd: Point, sideName: 'left' | 'right') => {
    const slantLen = Math.hypot(lidApex.x - base.x, lidApex.y - base.y);
    const oStart = add(base, mul(nrm, lidW));
    const outline: Point[] = [base, oStart];
    for (let ti = 0; ti < TRI_TAB_FRACS.length; ti++) {
      const f = TRI_TAB_FRACS[ti];
      const c = add(base, add(mul(dir, slantLen * f), mul(nrm, lidW)));
      const ta0 = add(c, mul(dir, -tabW / 2));
      const tb0 = add(c, mul(dir, tabW / 2));
      // THE TRIANGULAR LID'S HOOK TABS (2026-12-15): each of these tabs drops into the receiver slit cut in the tray
      // wall hinge at the same fraction along the wall, declared there under the same key. Two tabs on each lid flap,
      // so two pairs a side, four in all.
      ctx.lockPairs.push({
        pairKey: `tri-tray-lid:hook-tab<->receiver-slit:${sideName}:${ti}`,
        kind: 'tray-wall-lock',
        style: 'tri lid hook tab into wall-hinge slit',
        side: 'tab',
        probe: add(c, mul(nrm, tabH * 0.5)),
        width: tabW,
        height: tabH,
        params: { tabW, tabH, lidW, fraction: f },
      });
      const chm = Math.min(2, tabH / 3, tabW / 4);
      outline.push(
        ta0,
        add(ta0, mul(nrm, tabH - chm)),
        add(add(ta0, mul(nrm, tabH)), mul(dir, chm)),
        add(add(tb0, mul(nrm, tabH)), mul(dir, -chm)),
        add(tb0, mul(nrm, tabH - chm)),
        tb0,
      );
      paths.push({ type: 'crease', segments: [line('crease', ta0, tb0)] });
    }
    outline.push(oEnd);
    cut(outline);
  };
  flap(pt(0, Hw), u1, m1, lidE0, 'left');
  flap(pt(L, Hw), u2, m2, lidE1, 'right');

  // creases: tray base, band hinges, lid slants
  crease(0, 0, L, 0);
  crease(0, Hw, L, Hw);
  // tray wall hinges carry the receiver slits for the lid hook tabs (same fractions along the wall as the tabs on the lid flap)
  const slitLen = tabW + 3;
  const wallHinge = (from: Point, sideName: 'left' | 'right') => {
    const len = Math.hypot(apex.x - from.x, apex.y - from.y);
    const at = (t: number) => pt(from.x + ((apex.x - from.x) * t) / len, from.y + ((apex.y - from.y) * t) / len);
    let cur = 0;
    for (let ti = 0; ti < TRI_TAB_FRACS.length; ti++) {
      const f = TRI_TAB_FRACS[ti];
      const a = Math.max(cur, f * len - slitLen / 2);
      const b = Math.min(len, f * len + slitLen / 2);
      // THE RECEIVER SLIT, the other half of the hook tab declared on the lid flap under the same key. It is a cut
      // along the wall hinge, so its height is zero: what the tab enters is the cut line itself.
      ctx.lockPairs.push({
        pairKey: `tri-tray-lid:hook-tab<->receiver-slit:${sideName}:${ti}`,
        kind: 'tray-wall-lock',
        style: 'tri lid hook tab into wall-hinge slit',
        side: 'slot',
        probe: at((a + b) / 2),
        width: b - a,
        height: 0,
        params: { slitLen, fraction: f },
      });
      if (a > cur) paths.push({ type: 'crease', segments: [line('crease', at(cur), at(a))] });
      cut([at(a), at(b)]);
      cur = b;
    }
    if (len > cur) paths.push({ type: 'crease', segments: [line('crease', at(cur), at(len))] });
  };
  wallHinge(pt(0, 0), 'left');
  wallHinge(pt(L, 0), 'right');
  paths.push({ type: 'crease', segments: [line('crease', pt(0, Hw), lidApex)] });
  paths.push({ type: 'crease', segments: [line('crease', pt(L, Hw), lidApex)] });

  const panels: PanelInfo[] = [
    { index: 0, label: `Tri Tray+Lid (${L.toFixed(0)}\u00d7${Hw.toFixed(0)})`, role: 'open', x0: 0, x1: L, width: L },
  ];
  const dims: LinearDimension[] = [
    { p1: pt(0, -ta * 0.4), p2: pt(L, -ta * 0.4), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${L.toFixed(1)} mm` },
    { p1: pt(L * 0.4, 0), p2: pt(L * 0.4, Hw), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(H) ${Hw.toFixed(1)} mm` },
  ];
  return finalizeResult(panels, dims);
}

// ECMA F20.01.00.00.a "Top with Curved Top Panel" (EngView #1441): flat base, 4 walls, each wall carries a fold-over
// flange and a lip, side walls carry corner ears. Proportions measured from the reference (estimate +-0.7mm).
const F2001_EAR_TAPER = 0.09; // ear inner edge tapers 0.09*H away from the end wall
const F2001_LIP = 0.3; // lip depth as a fraction of H

function buildF2001TopDieLine(ctx: DieLineContext): ComputedDieLine {
  const { A, B, H, paths, finalizeResult } = ctx;
  const W = A;
  const D = B;
  const h = H;
  // THE CURVED TOP'S KNIVES COLLIDE BELOW A 24 MM BASE (measured 2026-12-15). Swept one dimension at a time with the
  // 30 mm clamp lifted: A 12 to 22 gives two cut-cut crossings, A 24 and up is clean; B behaves identically; H from 6 to 30
  // is clean at every value. The bound sits two millimetres above the first closing size, as the triangular lid and the
  // fries packet do. Our own outline's limit, not the box's.
  // AND THE WALL MAY NOT OUTGROW THE BASE (same measurement): with the base at 26 the top is clean to H 40 and crosses from
  // 50; at 34 clean to 50, crossing from 60; at 40 clean to 60, crossing from 70; at 60 and 100 clean to 100. 1.7 times the
  // smaller base holds every one of those points without refusing a size that was seen to close.
  if (A < 26 || B < 26 || H > 1.7 * Math.min(A, B)) {
    throw new Error(
      'The curved top does not close below a 26 mm base, or with a wall taller than 1.7 times its smaller base: measured, ' +
        'it closes at a 24 mm base and its knives cross at 22 and below, and at a 26 mm base it is clean to H 40 and crosses ' +
        'from 50, at 34 to H 50, at 40 to H 60. ' +
        'below, at every height tried. That is a limit of our own outline, not of the box - make the base 26 mm or more, ' +
        'or tell us the size you need and it will be measured.'
    );
  }
  const l = h * F2001_LIP;
  const c = l;
  const k = h * F2001_EAR_TAPER;
  const cut = (pts: Point[]) => paths.push({ type: 'cut', segments: polylineToSegments('cut', pts) });
  const crease = (x1: number, y1: number, x2: number, y2: number) =>
    paths.push({ type: 'crease', segments: [line('crease', pt(x1, y1), pt(x2, y2))] });
  const P = (x: number, y: number) => pt(x, y);
  cut([
    P(0, D), P(0, D + 2 * h), P(c, D + 2 * h + l), P(W - c, D + 2 * h + l), P(W, D + 2 * h), P(W, D),
    P(W + k, D + h), P(W + h, D + h), P(W + h, D), P(W + 2 * h, D), P(W + 2 * h + l, D - c),
    P(W + 2 * h + l, c), P(W + 2 * h, 0), P(W + h, 0), P(W + h, -h), P(W + k, -h), P(W, 0),
    P(W, -2 * h), P(W - c, -2 * h - l), P(c, -2 * h - l), P(0, -2 * h), P(0, 0),
    P(-k, -h), P(-h, -h), P(-h, 0), P(-2 * h, 0), P(-2 * h - l, c), P(-2 * h - l, D - c), P(-2 * h, D),
    P(-h, D), P(-h, D + h), P(-k, D + h), P(0, D),
  ]);
  // base + wall hinges (the y=0 / y=D creases run through the ear hinges)
  crease(-h, 0, W + h, 0);
  crease(-h, D, W + h, D);
  crease(0, 0, 0, D);
  crease(W, 0, W, D);
  // flange + lip creases
  crease(0, D + h, W, D + h);
  crease(0, D + 2 * h, W, D + 2 * h);
  crease(0, -h, W, -h);
  crease(0, -2 * h, W, -2 * h);
  crease(-h, 0, -h, D);
  crease(-2 * h, 0, -2 * h, D);
  crease(W + h, 0, W + h, D);
  crease(W + 2 * h, 0, W + 2 * h, D);
  const panels: PanelInfo[] = [
    { index: 0, label: `Top F20.01.00.00.a (${W.toFixed(0)}\u00d7${D.toFixed(0)}\u00d7${h.toFixed(0)})`, role: 'open', x0: 0, x1: W, width: W },
  ];
  const dims: LinearDimension[] = [
    { p1: pt(0, D * 0.5), p2: pt(W, D * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${W.toFixed(1)} mm` },
    { p1: pt(W * 0.5, 0), p2: pt(W * 0.5, D), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${D.toFixed(1)} mm` },
    { p1: pt(W + 0.2 * h, D), p2: pt(W + 0.2 * h, D + h), offset: 0, orientation: 'vertical', textOrientation: 'horizontal', label: `(H) ${h.toFixed(1)} mm` },
  ];
  return finalizeResult(panels, dims);
}

// EVF93020 "Paper Bag with Gusset Sides" (EngView #1398), flat only. Printed values from the library: sheet 450x370,
// B 100, A 250, H 300, PW 40, PW1 60 (glue flap GL = (sheet width - A - B) = 20). Handle holes are left out (holes cancelled).
function buildEvf93020BagDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const { paths, finalizeResult } = ctx;
  const A = Math.max(40, raw.A);
  const B = Math.max(20, raw.B);
  const Hh = Math.max(40, raw.H);
  const pw = Math.max(10, raw.PW);
  const pw1 = Math.max(B / 2, raw.PW1);
  const g = Math.max(6, raw.bagGL);
  // THE GUSSET'S DIAGONAL MUST START ON THE BLANK (measured 2026-12-15). The bottom gusset's 45 degree crease runs from
  // (g + A - pw1, 0), so once the gusset half-width exceeds the front panel plus the glue flap that start is off the
  // blank and the crease crosses the left edge knife - measured at A 14, 18, 22, 26, 30 and 36, always at x = 0 and
  // moving down the edge as A grew: (0,26), (0,22), (0,18), (0,14), (0,10), (0,4). It is a relation, not a floor: the
  // gusset half-width may not exceed A + g. That is our own outline's limit, not the bag's.
  if (g + A < pw1) {
    throw new Error(
      'This bag\'s gusset is wider than the panel it folds from: the gusset half-width is ' + pw1.toFixed(1) +
        ' mm and the front panel plus the glue flap is ' + (g + A).toFixed(1) + ' mm, so the gusset\'s own crease would ' +
        'run off the edge of the blank and be cut by the edge knife. Measured: it draws cleanly while the gusset ' +
        'half-width is no more than the front plus the glue, and crosses the edge below that. That is a limit of our own ' +
        'outline - widen the front or narrow the gusset, and tell us the size you need if neither is possible.'
    );
  }
  const hb = B / 2;
  const W = g + A + B;
  const T = pw + Hh + hb + pw1;
  const cut = (pts: Point[]) => paths.push({ type: 'cut', segments: polylineToSegments('cut', pts) });
  const crease = (x1: number, y1: number, x2: number, y2: number) =>
    paths.push({ type: 'crease', segments: [line('crease', pt(x1, y1), pt(x2, y2))] });
  cut([pt(0, 0), pt(W, 0), pt(W, T), pt(0, T), pt(0, 0)]);
  crease(g, 0, g, T);
  crease(g + A, 0, g + A, T);
  crease(g + A + hb, 0, g + A + hb, T);
  crease(0, pw1, W, pw1);
  crease(0, pw1 + hb, W, pw1 + hb);
  crease(0, T - pw, W, T - pw);
  // bottom gusset diagonals (45 deg)
  crease(0, pw1 + g, g + pw1, 0);
  crease(g + A - pw1, 0, g + A + hb, pw1 + hb);
  crease(g + A + hb, pw1 + hb, W, pw1);
  const panels: PanelInfo[] = [
    { index: 0, label: `Paper Bag with Gusset Sides (${W.toFixed(0)}\u00d7${T.toFixed(0)})`, role: 'open', x0: 0, x1: W, width: W },
  ];
  const dims: LinearDimension[] = [
    { p1: pt(g, T * 0.55), p2: pt(g + A, T * 0.55), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${A.toFixed(1)} mm` },
    { p1: pt(g + A, T * 0.55), p2: pt(g + A + B, T * 0.55), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(B) ${B.toFixed(1)} mm` },
    { p1: pt(g + A * 0.5, pw1 + hb), p2: pt(g + A * 0.5, T - pw), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(H) ${Hh.toFixed(1)} mm` },
  ];
  return finalizeResult(panels, dims);
}

// ECMA B14.02.00.00 (EngView #608) and B14.02.00.00.d (#612) profiles: see bufferWallProfiles.ts, where the
// height bound in featureRules.ts reads the same numbers.

function buildB1402DieLine(ctx: DieLineContext, model: '608' | '612', codeOverride?: string): ComputedDieLine {
  const { A, B, H, paths, finalizeResult, raw } = ctx;
  const W = A;
  const D = B;
  const h = H;
  // THE BUFFER-WALL TOP OPENS ITS OUTER LOOP BELOW A 32 MM BASE (measured 2026-12-15). Swept one dimension at a time with
  // the 30 mm clamp lifted: the 608 model (top-b140200) shows 4 open loops at A 12 falling to 1 at A 30, clean from A 32,
  // and the same on B; the 612 model (top-b140200d) is clean on A at every size and opens on B, 6 at B 12 falling to 4 at
  // B 28, clean from B 30. The two share this builder, so both bounds are stated here, two millimetres above each first
  // closing size. Ours, not the box's.
  const isB1402d = raw.boxType === 'top-b140200d';
  const baseFloor = isB1402d ? { A: 0, B: 32 } : { A: 34, B: 34 };
  // AND THE WALL MAY NOT OUTGROW THE BASE (same measurement): the 608 model is clean to H 30 at a 34 mm base, to 30 at 40,
  // to 50 at 60 and to 90 at 100 - 0.9 times the smaller base holds all four; the 612 model is clean to H 30 at 34, to 40
  // at 40, to 60 at 60 and to 100 at 100 - 1.0 times the smaller base holds all four.
  // The 608 model has no other bound on the wall height, so it carries this one; the 612 model already has the lip-height
  // bound in featureRules (b1402dHeightBound.check.ts measures it at 114.90 for a 600 x 120 and 42.93 for a 40 x 400), and
  // a second bound here would contradict it - that bound is tighter than this relation at small bases and looser at large
  // ones, so the two cannot both stand. The 612's wall failures at small bases are recorded as open, not papered over.
  const wallLimit = isB1402d ? Infinity : 0.9;
  if (A < baseFloor.A || B < baseFloor.B || H > wallLimit * Math.min(A, B)) {
    throw new Error(
      (isB1402d
        ? 'This buffer-wall top does not close below a 32 mm depth: measured, it opens its outer loop at 30 mm and below and closes at 32.'
        : 'This buffer-wall top does not close below a 34 mm base: measured, it opens its outer loop with 4 breaks at 12 mm, 3 at 26, 1 at 30, and closes at 32 and above.') +
        ' That is a limit of our own outline, not of the box - make the base ' + (isB1402d ? '32' : '34') +
        ' mm or more, and with a wall no taller than ' + wallLimit + ' times its smaller base, or tell us the size you need and it will be measured.'
    );
  }
  const pr = model === '608' ? B1402_608 : B1402_612;
  // BW and TPH are typed parameters on both models (Mido, Dec 10). Absent means the profile ratio, which is what
  // every project written before this date carries, so those drawings do not move. The 0.9 x H clamp on the lip
  // used to sit here silently; it is now the stated Max on the field (featureRules 'buffer-wall-lip-height').
  const lipOverride = typeof raw.bufferLipHeight === 'number' && raw.bufferLipHeight > 0 ? raw.bufferLipHeight : 0;
  const bwOverride = typeof raw.bufferWallBW === 'number' && raw.bufferWallBW > 0 ? raw.bufferWallBW : 0;
  const P = bwOverride > 0 ? bwOverride : pr.P * h;
  const F = pr.F * h;
  const L = lipOverride > 0 ? lipOverride : pr.L * h;
  const cutP = (pts: Point[]) => paths.push({ type: 'cut', segments: polylineToSegments('cut', pts) });
  const creaseP = (a: Point, b: Point) => paths.push({ type: 'crease', segments: [line('crease', a, b)] });
  // side: x = -(h+u) (left) or W+h+u (right), y = v. end: y = D+h+u (top) or -(h+u) (bottom), x = v.
  type M = (u: number, v: number) => Point;
  const mL: M = (u, v) => pt(-(h + u), v);
  const mR: M = (u, v) => pt(W + h + u, v);
  const mB: M = (u, v) => pt(v, -(h + u));
  const mT: M = (u, v) => pt(v, D + h + u);
  const mirror = (n: number, pts: Array<[number, number]>): Array<[number, number]> => pts.map(([u, v]) => [u, n - v]);
  const emit = (m: M, pts: Array<[number, number]>) => cutP(pts.map(([u, v]) => m(u, v)));
  const emitC = (m: M, u1: number, v1: number, u2: number, v2: number) => creaseP(m(u1, v1), m(u2, v2));

  const side = (m: M, n: number) => {
    if (model === '608') {
      const e = pr.earTaper * h;
      // outer edge of the fold-over panel + expansion flap with chamfered lip, slits at the flap ends
      const Lc = Math.max(0, Math.min(L, n / 2 - 1 - P)); // 1.1.67: lip chamfers from both ends must not cross on short sides (H > ~0.6 x side depth)
      const half: Array<[number, number]> = [[0, 0], [P + F, 0], [P + F, P], [P + F + Lc, P + Lc]];
      const full: Array<[number, number]> = [...half, ...mirror(n, half).reverse()];
      emit(m, full);
      emit(m, [[P + F, P], [P, P]]);
      emit(m, [[P + F, n - P], [P, n - P]]);
      emitC(m, 0, 0, 0, n);
      emitC(m, P, P, P, n - P);
      emitC(m, P + F, P, P + F, n - P);
      // ears on the wall ends, hinged at the base-side edges of the end walls
      const ear: Array<[number, number]> = [[0, 0], [-e, -h], [-h, -h], [-h, 0]];
      emit(m, ear);
      emit(m, mirror(n, ear));
      emitC(m, -h, 0, 0, 0);
      emitC(m, -h, n, 0, n);
    } else {
      const ni = pr.sideIn * h, li = pr.sideLipIn * h, nub = pr.sideNub * h;
      const lipU = P + F + L;
      const half: Array<[number, number]> = [[0, 0], [P, P], [P + nub, ni], [P + F, ni], [P + F, li], [lipU, li]];
      const full: Array<[number, number]> = [...half, ...mirror(n, half).reverse()];
      emit(m, full);
      emitC(m, 0, 0, 0, n);
      // The wall fold at u = P ends on the cut vertices at (P, P) and (P, n - P), the same two points the 608
      // profile uses. It used to stop at the lip inset li = 0.52 h instead, which is 0.03 h short of that vertex:
      // 3.18 mm at H 106, where the verifier's 3.2 mm contact tolerance still caught it, and 3.21 mm at H 107,
      // where the crease became a floating segment with no contact at all. The shortfall grows with H, so above
      // about 106.7 mm on any width the drawing was reported as broken - not a limit on his box, a misplaced end.
      emitC(m, P, P, P, n - P);
      emitC(m, P + F, li, P + F, n - li);
    }
  };
  const end = (m: M, n: number) => {
    if (model === '608') {
      const Lc = Math.max(0, Math.min(L, n / 2 - 1 - P));
      const half: Array<[number, number]> = [[0, 0], [P, P], [P + F, P], [P + F + Lc, P + Lc]];
      const full: Array<[number, number]> = [...half, ...mirror(n, half).reverse()];
      // the wall edges beside the ears are cut by the ear outlines on the side walls
      emit(m, full);
      emitC(m, 0, 0, 0, n);
      emitC(m, P, P, P, n - P);
      emitC(m, P + F, P, P + F, n - P);
    } else {
      const s = pr.endStrip * h;
      const e = pr.earTaper * h;
      const half: Array<[number, number]> = [[0, 0], [P + F, 0], [P + F, s], [P + F + L, s]];
      const full: Array<[number, number]> = [...half, ...mirror(n, half).reverse()];
      emit(m, full);
      emit(m, [[P, s], [P + F, s]]);
      emit(m, [[P, n - s], [P + F, n - s]]);
      emitC(m, 0, 0, 0, n);
      emitC(m, P, s, P, n - s);
      emitC(m, P + F, s, P + F, n - s);
      // wings on the end wall (hinged at the wall ends)
      const wg: Array<[number, number]> = [[-h, 0], [-h, -h], [-e, -h], [0, 0]];
      emit(m, wg);
      emit(m, mirror(n, wg));
      emitC(m, -h, 0, 0, 0);
      emitC(m, -h, n, 0, n);
    }
  };
  side(mL, D);
  side(mR, D);
  end(mB, W);
  end(mT, W);
  // base hinges
  creaseP(pt(0, 0), pt(W, 0));
  creaseP(pt(0, D), pt(W, D));
  creaseP(pt(0, 0), pt(0, D));
  creaseP(pt(W, 0), pt(W, D));
  const code = codeOverride ?? (model === '608' ? 'B14.02.00.00' : 'B14.02.00.00.d');
  const panels: PanelInfo[] = [
    { index: 0, label: `${code} (${W.toFixed(0)}\u00d7${D.toFixed(0)}\u00d7${h.toFixed(0)})`, role: 'open', x0: 0, x1: W, width: W },
  ];
  const dims: LinearDimension[] = [
    { p1: pt(0, D * 0.5), p2: pt(W, D * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${W.toFixed(1)} mm` },
    { p1: pt(W * 0.5, 0), p2: pt(W * 0.5, D), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${D.toFixed(1)} mm` },
    { p1: pt(W + 0.2 * h, D), p2: pt(W + 0.2 * h, D + h), offset: 0, orientation: 'vertical', textOrientation: 'horizontal', label: `(H) ${h.toFixed(1)} mm` },
  ];
  return finalizeResult(panels, dims);
}

// ECMA B30.02.00.00 (EngView #663): "Self-Locking with Pre-Glued Panels - Locking Flaps with Fold-Over Expansion Piece".
// Base, four walls; each wall carries a full-height fold-over panel and a chamfered lip; the side walls carry corner ears.
// Proportions (fractions of wall height H) measured from the library flat, +-0.7mm. Glue zone and locks not shown in the reference.
function buildB3002DieLine(ctx: DieLineContext, code = 'B30.02.00.00'): ComputedDieLine {
  const { A, B, H, paths, finalizeResult } = ctx;
  const W = A;
  const D = B;
  const h = H;
  // THE WALL MAY NOT OUTGROW THE BASE (measured 2026-12-15). Swept at A = B and H in five-millimetre steps: A = B = 20 is
  // clean to H 30 and fails from 35; 30 is clean to 50 and fails from 55; 40 is clean to 65 and fails from 70; 60 and 100
  // are clean to 80. The tightest boundary seen is 35/20 = 1.75, so the bound sits at 1.7 times the smaller base, which
  // refuses no size that was seen to close and refuses every size that was seen to fail. It is our own outline's limit,
  // not the box's, and it replaces the A/B/H minimums that used to hide it: those raised a typed 20 to 30 and still drew
  // a failing 30 x 30 x 60.
  if (H > 1.7 * Math.min(A, B)) {
    throw new Error(
      'This lid is not drawn with a wall taller than 1.7 times its smaller base: at a ' + Math.min(A, B).toFixed(1) +
        ' mm base the wall may be up to ' + (1.7 * Math.min(A, B)).toFixed(1) + ' mm and you asked for ' + H.toFixed(1) +
        ' mm. Measured: at a 20 mm base it closes to H 30 and fails from 35, at 30 mm to H 50 and fails from 55, at 40 mm ' +
        'to H 65 and fails from 70. That is a limit of our own outline, not of the box - lower the wall or widen the base, ' +
        'and tell us the size you need if neither works.'
    );
  }
  const P = 1.0 * h, L = 0.28 * h, c = 0.3 * h, et = 0.25 * h;
  const cutP = (pts: Point[]) => paths.push({ type: 'cut', segments: polylineToSegments('cut', pts) });
  const creaseP = (a: Point, b: Point) => paths.push({ type: 'crease', segments: [line('crease', a, b)] });
  type M = (u: number, v: number) => Point;
  const mL: M = (u, v) => pt(-(h + u), v);
  const mR: M = (u, v) => pt(W + h + u, v);
  const mB: M = (u, v) => pt(v, -(h + u));
  const mT: M = (u, v) => pt(v, D + h + u);
  const mirror = (n: number, pts: Array<[number, number]>): Array<[number, number]> => pts.map(([u, v]) => [u, n - v]);
  const emit = (m: M, pts: Array<[number, number]>) => cutP(pts.map(([u, v]) => m(u, v)));
  const emitC = (m: M, u1: number, v1: number, u2: number, v2: number) => creaseP(m(u1, v1), m(u2, v2));
  const panel = (m: M, n: number) => {
    const half: Array<[number, number]> = [[0, 0], [P, 0], [P + L, c]];
    const full: Array<[number, number]> = [...half, ...mirror(n, half).reverse()];
    emit(m, full);
    emitC(m, 0, 0, 0, n);
    emitC(m, P, 0, P, n);
  };
  const side = (m: M, n: number) => {
    panel(m, n);
    const ear: Array<[number, number]> = [[0, 0], [-et, -h], [-h, -h], [-h, 0]];
    emit(m, ear);
    emit(m, mirror(n, ear));
    emitC(m, -h, 0, 0, 0);
    emitC(m, -h, n, 0, n);
  };
  side(mL, D);
  side(mR, D);
  panel(mB, W);
  panel(mT, W);
  creaseP(pt(0, 0), pt(W, 0));
  creaseP(pt(0, D), pt(W, D));
  creaseP(pt(0, 0), pt(0, D));
  creaseP(pt(W, 0), pt(W, D));
  const panels: PanelInfo[] = [
    { index: 0, label: `${code} (${W.toFixed(0)}\u00d7${D.toFixed(0)}\u00d7${h.toFixed(0)})`, role: 'open', x0: 0, x1: W, width: W },
  ];
  const dims: LinearDimension[] = [
    { p1: pt(0, D * 0.5), p2: pt(W, D * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${W.toFixed(1)} mm` },
    { p1: pt(W * 0.5, 0), p2: pt(W * 0.5, D), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${D.toFixed(1)} mm` },
    { p1: pt(W + 0.2 * h, D), p2: pt(W + 0.2 * h, D + h), offset: 0, orientation: 'vertical', textOrientation: 'horizontal', label: `(H) ${h.toFixed(1)} mm` },
  ];
  return finalizeResult(panels, dims);
}
function buildB1402aDieLine(ctx: DieLineContext): ComputedDieLine { return buildB1402DieLine(ctx, '608'); }
function buildB1402dDieLine(ctx: DieLineContext): ComputedDieLine { return buildB1402DieLine(ctx, '612'); }

// Double-wall 4-corner cover (PDF refs files 6/7/10-23): each side = wall H + inner wall (H-1) + 13 tab,
// corner flaps hinged on the A-walls. Numbers measured from the reference vectors (+-0.6mm).
export function dwCoverGeom(A: number, B: number, H: number) {
  const O = 2 * H + 12;
  const tab = 13;
  const flapW = (5 / 6) * H + 21.67; // 55 @ H40 (file 6/7), 42.5 @ H25 (file 10): linear estimate
  const f = O - flapW;
  const cham = Math.max(6, (O - H) - f);
  const W = A + 2 * O;
  const T = B + 2 * O;
  // one corner (local coords, origin = blank bbox corner) as cut polylines
  const flap: [number, number][] = [
    [O, O], [O - H, O], [f, O - cham], [f, O - H + 1.8], [O - 1.7, O - H + 1.8], [O, O - H],
    [O - 1.7, O - H - 1.8], [f, O - H - 1.8], [f, tab + cham - 1], [f + cham - 1, tab], [O + 1.3, tab], [O + 9.3, 0],
  ];
  const side: [number, number][] = [[0, O + 9.3], [tab, O + 1.3], [O - H - 1.2, O + 1.3], [O - H, O]];
  return { O, tab, W, T, flap, side };
}

function buildDwCoverDieLine(ctx: DieLineContext): ComputedDieLine {
  const { paths, finalizeResult } = ctx;
  const A = Math.max(40, ctx.A);
  const B = Math.max(40, ctx.B);
  const H = Math.max(25, ctx.H);
  const g = dwCoverGeom(A, B, H);
  const { O, tab, W, T } = g;
  const P = (x: number, y: number) => pt(x - O, y - O);
  const cut = (pts: [number, number][]) => paths.push({ type: 'cut', segments: polylineToSegments('cut', pts.map(([x, y]) => P(x, y))) });
  const crease = (x1: number, y1: number, x2: number, y2: number) =>
    paths.push({ type: 'crease', segments: [line('crease', P(x1, y1), P(x2, y2))] });
  for (const mx of [false, true]) for (const my of [false, true]) {
    const m = (pts: [number, number][]) => pts.map(([x, y]) => [mx ? W - x : x, my ? T - y : y] as [number, number]);
    cut(m(g.flap));
    cut(m(g.side));
  }
  // straight outer edges
  cut([[O + 9.3, 0], [W - O - 9.3, 0]]);
  cut([[O + 9.3, T], [W - O - 9.3, T]]);
  cut([[0, O + 9.3], [0, T - O - 9.3]]);
  cut([[W, O + 9.3], [W, T - O - 9.3]]);
  // creases: base outline + wall folds
  const x0 = O, x1 = O + A, y0 = O, y1 = O + B;
  crease(x0, y0, x1, y0); crease(x0, y1, x1, y1); // base sides x0/x1 are drawn by the full-height hinge creases
  // A-walls (top/bottom): wall fold full width, tab fold inset 1.3
  for (const [yy, ins] of [[O - H, 0], [tab, 1.3]] as [number, number][]) {
    crease(x0 + ins, yy, x1 - ins, yy);
    crease(x0 + ins, T - yy, x1 - ins, T - yy);
  }
  // hinge creases of the corner flaps run the full height
  crease(x0, tab, x0, T - tab); crease(x1, tab, x1, T - tab);
  // B-walls (left/right)
  for (const [xx, ins] of [[O - H, 0], [tab, 1.3]] as [number, number][]) {
    crease(xx, y0 + ins, xx, y1 - ins);
    crease(W - xx, y0 + ins, W - xx, y1 - ins);
  }
  const panels: PanelInfo[] = [{ index: 0, label: `Cover (${A.toFixed(0)}\u00d7${B.toFixed(0)}\u00d7${H.toFixed(0)})`, role: 'open', x0: 0, x1: A, width: A }];
  return finalizeResult(panels, [
    { p1: pt(0, B * 0.5), p2: pt(A, B * 0.5), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${A.toFixed(1)} mm` },
    { p1: pt(A * 0.7, 0), p2: pt(A * 0.7, B), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${B.toFixed(1)} mm` },
    { p1: pt(A * 0.3, B), p2: pt(A * 0.3, B + H), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(H) ${H.toFixed(1)} mm` },
  ]);
}

export function registerTrayHandlers(registry: BoxGeometryRegistry<DieLineContext>): void {
  registry.register('tray-4-glued', { family: 'tray', label: '4-Corner Glued Tray' }, buildTray4GluedDieLine);
  registry.register('tray-4-with-lid', { family: 'tray', label: '2-Piece Tray & Lid Pair' }, buildTray4WithLidDieLine);
  registry.register(['tray-6-glued', 'tray-6-locked'], { family: 'tray', label: '6-Corner Hinged Tray' }, buildTray6StandardDieLine);
  registry.register('tray-6-double-lid', { family: 'tray', label: 'Mailer / Pizza Box' }, buildTray6DoubleLidDieLine);
  registry.register('tray-hinged-slit', { family: 'tray', label: '1-Piece Hinged Slit-Lock Tray' }, buildTrayHingedSlitDieLine);
  registry.register('tray-2pc-rollover', { family: 'tray', label: '2-Piece Roll-Over Double-Wall Tray' }, buildTray2PcRolloverDieLine);
  registry.register('tray-dw-cover', { family: 'tray', label: 'Double-Wall 4-Corner Cover' }, buildDwCoverDieLine);
  registry.register('tray-1-rollover', { family: 'tray', label: 'Tray with Ear Hook Lock Corners' }, buildTray1RolloverDieLine);
  registry.register('top-f2001-curved', { family: 'tray', label: 'Top with Curved Top Panel' }, buildF2001TopDieLine);
  registry.register('bag-evf93020', { family: 'tray', label: 'Paper Bag with Gusset Sides' }, buildEvf93020BagDieLine);
  registry.register('top-b140200', { family: 'tray', label: 'B14.02.00.00 Unglued Self-Locking with Four Buffer Walls' }, buildB1402aDieLine);
  registry.register('top-b140200d', { family: 'tray', label: 'B14.02.00.00.d Unglued Self-Locking with Four Buffer Walls' }, buildB1402dDieLine);
  registry.register('top-b300200', { family: 'tray', label: 'B30.02.00.00 Self-Locking with Pre-Glued Panels' }, (ctx: DieLineContext) => buildB3002DieLine(ctx));
  registry.register('tri-tray-lid', { family: 'tri', label: 'Triangular Tray with Lid' }, buildTriTrayLidDieLine);
}
