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

export function buildPaperCupDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    A,
    B,
    H,
    GL,
    paths,
    warnings,
    emitSmartSideGlueMarksInPoly,
    finalizeResult,
    twoPiecePartMode,
  } = ctx;
    const partMode = twoPiecePartMode ?? 'both';
    // No silent dimension changes: entered A/B/H are used as-is (only degenerate-guard at >= 1 mm).
    const topDin = Math.max(1, A);
    const botDin = Math.max(1, B);
    const cupH = Math.max(1, H);
    const discFactor = Math.max(0.01, raw.cupDiscFactor ?? 0.909);
    const rimArcPct = Math.max(0, raw.cupRimArcPct ?? 11.0);
    const bottomArcPct = Math.max(0, raw.cupBottomArcPct ?? 2.6);
    const inverted = botDin > topDin + 0.001;
    if (inverted) {
      warnings.push({
        code: 'CUP_INVERTED_TAPER',

        messageEn: 'Bottom diameter B exceeds top diameter A: frustum computed with swapped roles (same paper shape); entered values are labeled on their correct arcs.',
      });
    }
    warnings.push({
      code: 'CUP_DISC_FACTOR_PIXEL_EST',

      messageEn: 'Bottom disc cut diameter = k x B (default 0.909 pixel-estimated from the reference, editable) - estimated value, not a confirmed manufacturing rule.',
    });
    const rLarge = (inverted ? botDin : topDin) * 0.5;
    const rSmall = (inverted ? topDin : botDin) * 0.5;
    const rDisc = botDin * 0.5 * discFactor;
    const discGap = 10;
    const dims: LinearDimension[] = [];

    // Collision-safety: radius-aware arc subdivision. Each sub-arc is small enough that even a
    // single-chord downstream sampler (montage overlap gate) deviates <= CUP_ARC_TOL_MM radially,
    // for any editable radius. Exported geometry is the same mathematical circle, only segmented finer.
    const CUP_ARC_TOL_MM = 0.02;
    const cupArcSegs = (cx: number, cy: number, r: number, startDeg: number, endDeg: number, ccw: boolean, segType: 'cut' | 'reference' = 'cut') => {
      let sweep = ccw ? endDeg - startDeg : startDeg - endDeg;
      while (sweep <= 0) sweep += 360;
      if (sweep > 360) sweep = 360;
      const maxStep = (2 * Math.acos(Math.max(-1, Math.min(1, 1 - CUP_ARC_TOL_MM / r))) * 180) / Math.PI;
      const n = Math.max(1, Math.min(720, Math.ceil(sweep / maxStep)));
      const step = sweep / n;
      const segs = [];
      for (let i = 0; i < n; i++) {
        const s0 = ccw ? startDeg + step * i : startDeg - step * i;
        const s1 = ccw ? startDeg + step * (i + 1) : startDeg - step * (i + 1);
        const rad0 = (s0 * Math.PI) / 180;
        const rad1 = (s1 * Math.PI) / 180;
        segs.push({
          kind: 'arc' as const,
          type: segType,
          cx, cy, r,
          startAngleDeg: s0,
          endAngleDeg: s1,
          ccw,
          p1: pt(cx + r * Math.cos(rad0), cy + r * Math.sin(rad0)),
          p2: pt(cx + r * Math.cos(rad1), cy + r * Math.sin(rad1)),
        });
      }
      return segs;
    };

    // Bottom disc: separate cut piece, two 180-degree arc segments, placed right of the body blank.
    const emitDisc = (minBX: number, maxBX: number, minBY: number, maxBY: number): void => {
      const dcx = maxBX + discGap + rDisc;
      const dcy = (minBY + maxBY) * 0.5;
      paths.push({
        type: 'cut',
        segments: cupArcSegs(dcx, dcy, rDisc, 0, 180, true),
      });
      paths.push({
        type: 'cut',
        segments: cupArcSegs(dcx, dcy, rDisc, 180, 360, true),
      });
      dims.push({
        p1: pt(dcx - rDisc, dcy),
        p2: pt(dcx + rDisc, dcy),
        offset: 0,
        orientation: 'horizontal',
        textOrientation: 'horizontal',
        label: `(Disc D = k x B, est.) ${Number((2 * rDisc).toFixed(1))} mm`,
      });
    };

    // Equal diameters: straight-wall cylinder. Wrap is a plain rectangle; no frustum singularities.
    if (rLarge - rSmall < 0.01) {
      const wrapW = 2 * Math.PI * rLarge;
      const stepGL = Math.min(GL * 0.45, cupH * 0.08);
      const hBot = pt(0, 0);
      const hTop = pt(0, cupH);
      const gBot = pt(-GL, stepGL);
      const gTop = pt(-GL, cupH - stepGL);
      if (partMode !== 'base-only') {
        paths.push({ type: 'crease', isGlueHinge: true, segments: [line('crease', hBot, hTop)] });
        paths.push({
          type: 'cut',
          isGlueFlap: true,
          segments: [line('cut', hTop, gTop), line('cut', gTop, gBot), line('cut', gBot, hBot)],
        });
        paths.push({
          type: 'cut',
          segments: [
            line('cut', hBot, pt(wrapW, 0)),
            line('cut', pt(wrapW, 0), pt(wrapW, cupH)),
            line('cut', pt(wrapW, cupH), hTop),
          ],
        });
        emitSmartSideGlueMarksInPoly(
          [hBot, hTop, gTop, gBot],
          hBot,
          hTop,
          raw.showGlueMarks,
          INDUSTRY_CONSTANTS.GLUE_FLAP_MAX_MARKS_CUP + 2
        );
      }
      if (partMode !== 'lid-only') {
        // base-only: disc alone, centred near origin; otherwise right of the body as before.
        if (partMode === 'base-only') emitDisc(-rDisc, -discGap - rDisc, -rDisc, rDisc);
        else emitDisc(-GL, wrapW, 0, cupH);
      }
      if (partMode !== 'base-only') dims.push(
        {
          p1: pt(-rLarge, cupH * 0.5),
          p2: pt(rLarge, cupH * 0.5),
          offset: 0,
          orientation: 'horizontal',
          textOrientation: 'horizontal',
          label: `(Diameter: A = B) ${Number(topDin.toFixed(1))} mm`,
        },
        {
          p1: pt(0, 0),
          p2: pt(0, cupH),
          offset: 0,
          orientation: 'vertical',
          textOrientation: 'vertical',
          label: `(Height: H) ${Number(cupH.toFixed(1))} mm`,
        }
      );
      return finalizeResult(
        partMode === 'base-only' ? [] : [{ index: 0, label: 'Body Wrap', role: 'open', x0: 0, x1: wrapW, width: wrapW }],
        dims
      );
    }

    const r1 = rLarge;
    const r2 = rSmall;
    const slantS = Math.hypot(r1 - r2, cupH);
    const rOut = (r1 * slantS) / (r1 - r2);
    const rIn = rOut - slantS;
    // No theta cap: theta < 360 deg strictly whenever cupH > 0, so the sector is always drawable.
    const thetaDeg = ((2 * Math.PI * r1) / rOut) * RAD2DEG;

    const aMid = 90;
    const aRight = aMid - thetaDeg * 0.5;
    const aLeft = aMid + thetaDeg * 0.5;

    const cupPt = (rad: number, deg: number): Point => {
      const rRad = deg * DEG2RAD;
      return pt(rad * Math.cos(rRad), rad * Math.sin(rRad) - rIn);
    };

    const pLIn = cupPt(rIn, aLeft);
    const pLOut = cupPt(rOut, aLeft);
    const pRIn = cupPt(rIn, aRight);
    const pROut = cupPt(rOut, aRight);

    if (partMode !== 'base-only') {
      paths.push({ type: 'crease', isGlueHinge: true, segments: [line('crease', pLIn, pLOut)] });
    }

    const radL = aLeft * DEG2RAD;
    const txL = -Math.sin(radL);
    const tyL = Math.cos(radL);
    const uxL = Math.cos(radL);
    const uyL = Math.sin(radL);
    const stepGL = Math.min(GL * 0.45, slantS * 0.08);
    const gBotCorner = pt(pLIn.x + txL * GL + uxL * stepGL, pLIn.y + tyL * GL + uyL * stepGL);
    const gTopCorner = pt(pLOut.x + txL * GL - uxL * stepGL, pLOut.y + tyL * GL - uyL * stepGL);

    if (partMode !== 'base-only') {
      paths.push({
        type: 'cut',
        segments: cupArcSegs(0, -rIn, rOut, aRight, aLeft, true),
      });
      paths.push({
        type: 'cut',
        isGlueFlap: true,
        segments: [
          line('cut', pLOut, gTopCorner),
          line('cut', gTopCorner, gBotCorner),
          line('cut', gBotCorner, pLIn),
        ],
      });
      paths.push({
        type: 'cut',
        segments: [...cupArcSegs(0, -rIn, rIn, aLeft, aRight, false), line('cut', pRIn, pROut)],
      });

      // EngView-style dashed reference arcs (rim roll + bottom tuck guides), concentric with the fan.
      // Pixel-estimated editable percentages of the slant height; 0 disables each guide. Annotation only.
      if (rimArcPct > 0) {
        const rRimRef = Math.max(rIn + 0.5, rOut - (rimArcPct / 100) * slantS);
        paths.push({ type: 'reference', segments: cupArcSegs(0, -rIn, rRimRef, aRight, aLeft, true, 'reference') });
      }
      if (bottomArcPct > 0) {
        const rBotRef = Math.min(rOut - 0.5, rIn + (bottomArcPct / 100) * slantS);
        paths.push({ type: 'reference', segments: cupArcSegs(0, -rIn, rBotRef, aRight, aLeft, true, 'reference') });
      }

      // Strict >= 3.0 mm smart side/seam glue marks inside left cup glue flap
      emitSmartSideGlueMarksInPoly(
        [pLIn, pLOut, gTopCorner, gBotCorner],
        pLIn,
        pLOut,
        raw.showGlueMarks,
        INDUSTRY_CONSTANTS.GLUE_FLAP_MAX_MARKS_CUP + 2
      );
    }

    const minBX = Math.min(pLIn.x, pLOut.x, gBotCorner.x);
    const maxBX = pROut.x;
    const minBY = Math.min(pLIn.y, pRIn.y, pLOut.y, pROut.y, gBotCorner.y);
    const maxBY = slantS;
    if (partMode !== 'lid-only') {
      if (partMode === 'base-only') emitDisc(-rDisc, -discGap - rDisc, -rDisc, rDisc);
      else emitDisc(minBX, maxBX, minBY, maxBY);
    }

    const outerLabel = inverted
      ? `(Bot D: B) ${Number(botDin.toFixed(1))} mm`
      : `(Top D: A) ${Number(topDin.toFixed(1))} mm`;
    const innerLabel = inverted
      ? `(Top D: A) ${Number(topDin.toFixed(1))} mm`
      : `(Bot D: B) ${Number(botDin.toFixed(1))} mm`;
    if (partMode !== 'base-only') dims.push(
      {
        p1: pt(-r1, slantS * 0.5),
        p2: pt(r1, slantS * 0.5),
        offset: 0,
        orientation: 'horizontal',
        textOrientation: 'horizontal',
        label: outerLabel,
      },
      {
        p1: pt(-r2, 8),
        p2: pt(r2, 8),
        offset: 0,
        orientation: 'horizontal',
        textOrientation: 'horizontal',
        label: innerLabel,
      },
      {
        p1: pt(0, 0),
        p2: pt(0, slantS),
        offset: 0,
        orientation: 'vertical',
        textOrientation: 'vertical',
        label: `(Slant S) ${Number(slantS.toFixed(1))} mm`,
      }
    );
    return finalizeResult(
      partMode === 'base-only'
        ? []
        : [
            { index: 0, label: 'Body Arc', role: 'open', x0: pLOut.x, x1: pROut.x, width: pROut.x - pLOut.x },
          ],
      dims
    );
}

export function buildFriesPacketDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  // THE OUTLINE STOPS CLOSING BELOW A FRONT THAT DEPENDS ON THE HEIGHT (measured 2026-12-15). Swept A 40 to 62 in
  // one-millimetre steps against H, and repeated at B 90, 150 and 300: the B value does not move the boundary at all
  // (identical rows at all three), and H moves it plainly. Measured boundary, the smallest A that closes: H 50 - under
  // 40 (nothing failed down to 40); H 60 - 42; H 65 - 46; H 70 - 49; H 75 - 53; H 80 - 56; H 85 and above - 57, where
  // it saturates. The line through those points is 42 + 0.6 * (H - 60), clamped to 57, and the guard sits two
  // millimetres above it, the same margin as the triangular lid. A plain A bound is wrong here: it would refuse a
  // 45 mm front at H 50, which closes.
  const friesClosingA = Math.min(57, Math.max(0, 42 + 0.6 * (ctx.H - 60)));
  const friesFloorA = friesClosingA + 2;
  if (ctx.A < friesFloorA) {
    throw new Error(
      'This packet\'s outline does not close below a ' + friesFloorA.toFixed(0) + ' mm front at a height of ' +
        ctx.H.toFixed(1) + ' mm: measured, it closes at A ' + friesClosingA.toFixed(0) + ' and fails below that at this ' +
        'height, and the height sets the bound - the same front closes on a shorter packet. That is a limit of our own ' +
        'outline, not of the box - make the front ' + friesFloorA.toFixed(0) + ' mm or more, or tell us the size you ' +
        'need and it will be measured.'
    );
  }
  const {
    A,
    B,
    H,
    GL,
    friesGussetD,
    friesCamberE,
    friesGlueBottomExt,
    paths,
    emitSmartSideGlueMarksInPoly,
    finalizeResult,
  } = ctx;
    // NO FLOOR ON THE FRONT OR THE HEIGHT (register C-084, 2026-12-15). These were `Math.max(40, A)` and
    // `Math.max(40, H)`: a typed 38 drew a 40 and said nothing. The family's own bound, measured today, already refuses
    // the sizes it cannot close - a closing front of 42 + 0.6 * (H - 60) clamped at 57, plus two millimetres - so the
    // clamp was only hiding the refusal behind a substitution. The base is still held six millimetres inside the top,
    // which is the taper's own geometry and not a floor.
    const fTopA = A;
    const fBaseB = Math.max(0, Math.min(fTopA - 6, B));
    const fH = H;
    const fD = friesGussetD;
    const fE = friesCamberE;

    const halfB = fBaseB * 0.5;
    const halfMidB = halfB + Math.min(3, fD * 0.06);
    const halfA = fTopA * 0.5;
    const halfFrontA = Math.max(halfB + 6, halfA);
    // Lens: crease ends sit 0.36*D from the centre fold (source files: 14.4 mm for D 40)
    const yBaseTop = fD * 0.36;
    const yBaseBot = -fD * 0.36;
    const yTopPeak = yBaseTop + fH;
    const yBotFront = yBaseBot - fH * 0.96;
    // Circular arc through two chord ends with a given sag (convexity sign: +1 bulges up, -1 down)
    const arcPts = (xa: number, xb: number, yEnd: number, sag: number, dir: 1 | -1, n: number): Point[] => {
      const c = Math.abs(xb - xa);
      const sg = Math.max(0.01, sag);
      const R = (c * c * 0.25 + sg * sg) / (2 * sg);
      const cx = (xa + xb) * 0.5;
      const cyc = yEnd + dir * (sg - R);
      const out: Point[] = [];
      for (let i = 0; i <= n; i++) {
        const x = xa + (xb - xa) * (i / n);
        const dy = Math.sqrt(Math.max(0, R * R - (x - cx) * (x - cx)));
        out.push(pt(x, cyc + dir * dy));
      }
      return out;
    };

    paths.push({ type: 'crease', segments: [line('crease', pt(-halfMidB, 0), pt(halfMidB, 0))] });
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [pt(-halfB, yBaseTop), pt(-halfMidB, 0), pt(-halfB, yBaseBot)]),
    });
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [pt(halfB, yBaseTop), pt(halfMidB, 0), pt(halfB, yBaseBot)]),
    });

    const bArchH = Math.max(3, fBaseB * 0.15);
    const bSegs = 16;
    const bUpperPts: Point[] = [];
    for (let si = 0; si <= bSegs; si++) {
      const tU = si / bSegs;
      bUpperPts.push(pt(-halfB + 2 * halfB * tU, yBaseTop + bArchH * Math.sin(Math.PI * tU)));
    }
    paths.push({ type: 'crease', segments: polylineToSegments('crease', bUpperPts) });

    const notchW = Math.min(fBaseB * 0.28, 14);
    const notchH = Math.min(fD * 0.34, 13.4);
    const lLeftPts: Point[] = [];
    const lRightPts: Point[] = [];
    for (let si = 0; si <= 8; si++) {
      const xL = -halfB + (halfB - notchW * 0.5) * (si / 8);
      const normL = (xL + halfB) / (2 * halfB);
      lLeftPts.push(pt(xL, yBaseBot - bArchH * 0.75 * Math.sin(Math.PI * normL)));
    }
    for (let si = 0; si <= 8; si++) {
      const xR = notchW * 0.5 + (halfB - notchW * 0.5) * (si / 8);
      const normR = (xR + halfB) / (2 * halfB);
      lRightPts.push(pt(xR, yBaseBot - bArchH * 0.75 * Math.sin(Math.PI * normR)));
    }
    paths.push({ type: 'crease', segments: polylineToSegments('crease', lLeftPts) });
    paths.push({ type: 'crease', segments: polylineToSegments('crease', lRightPts) });

    const pNotchL = lLeftPts[lLeftPts.length - 1];
    const pNotchR = lRightPts[0];
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [
        pNotchL,
        pt(-notchW * 0.35, pNotchL.y + notchH),
        pt(notchW * 0.35, pNotchR.y + notchH),
        pNotchR,
      ]),
    });

    const frontBotPts: Point[] = [pt(-halfB, yBaseBot)];
    frontBotPts.push(...arcPts(-halfFrontA, halfFrontA, yBotFront, fE * 1.18, -1, 24));
    frontBotPts.push(pt(halfB, yBaseBot));
    paths.push({ type: 'cut', segments: polylineToSegments('cut', frontBotPts) });

    const topScoopPts: Point[] = arcPts(-halfA, halfA, yTopPeak, fE, -1, 24);
    paths.push({ type: 'cut', segments: polylineToSegments('cut', topScoopPts) });

    const vxR = halfA - halfB;
    const vyR = yTopPeak - yBaseTop;
    const vLen = Math.hypot(vxR, vyR);
    const nxR = vyR / vLen;
    const nyR = -vxR / vLen;
    const ribB = fD * 0.40; // spacing next to the lens (source: 16.1 mm for D 40)
    const ribT = fD * 0.5175; // spacing at the scoop top (source: 20.7 mm), so the gusset creases fan out
    const ribW = ribB;
    const glueW = Math.max(10, GL);
    // Bottom glue extension (Mido, Dec 7): the tab keeps GL at the scoop top and flares wider at the base
    // end, so the bottom seal carries more glue without widening the blank at the scoop top. Capped at 5 mm
    // and never steeper than the end chamfer, so the outer edge stays one clean taper.
    const glueExt = Math.max(0, Math.min(5, friesGlueBottomExt ?? 0));
    const glueWBotRaw = glueW + glueExt;
    let glueWBotEff = glueWBotRaw;

    const emitFriesWing = (signX: 1 | -1) => {
      const bx0 = signX * halfB;
      const by0 = yBaseTop;
      const tx0 = signX * halfA;
      const ty0 = yTopPeak;
      const nX = signX * nxR;
      const nY = nyR;
      const uX = (tx0 - bx0) / vLen;
      const uY = (ty0 - by0) / vLen;

      paths.push({ type: 'crease', segments: [line('crease', pt(bx0, by0), pt(tx0, ty0))] });

      const bx1 = bx0 + nX * ribB - uX * (ribW * 0.12);
      const by1 = by0 + nY * ribB - uY * (ribW * 0.12);
      const tx1 = tx0 + nX * ribT - uX * (ribW * 0.12);
      const ty1 = ty0 + nY * ribT - uY * (ribW * 0.12);
      paths.push({ type: 'crease', segments: [line('crease', pt(bx1, by1), pt(tx1, ty1))] });

      const bx2 = bx0 + nX * (2 * ribB) - uX * (ribW * 0.24);
      const by2 = by0 + nY * (2 * ribB) - uY * (ribW * 0.24);
      const tx2 = tx0 + nX * (2 * ribT) - uX * (ribW * 0.24);
      const ty2 = ty0 + nY * (2 * ribT) - uY * (ribW * 0.24);
      paths.push({ type: 'crease', isGlueHinge: true, segments: [line('crease', pt(bx2, by2), pt(tx2, ty2))] });

      const gChamfer = Math.min(14, vLen * 0.16);
      // The flare widens the bottom outer corner. Guard: it must stay at least 1 mm clear of the wing's own
      // base cut and of the base lens crease. The side gusset crease is the tab's hinge, so widening moves
      // the outer edge away from it and it cannot bind there.
      let glueWBot = glueWBotRaw;
      const ptSegD = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
        const dx = bx - ax;
        const dy = by - ay;
        const L2 = dx * dx + dy * dy;
        const t = L2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
        return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      };
      const clearOfWing = (w: number) => {
        const px = bx2 + nX * w + uX * gChamfer;
        const py = by2 + nY * w + uY * gChamfer;
        return Math.min(
          ptSegD(px, py, bx2, by2, bx1, by1),
          ptSegD(px, py, bx1, by1, bx0, by0)
        );
      };
      while (glueWBot > glueW && clearOfWing(glueWBot) < 1.0) glueWBot = Math.max(glueW, glueWBot - 0.25);
      glueWBotEff = glueWBot;
      const gxTop = tx2 + nX * glueW - uX * gChamfer;
      const gyTop = ty2 + nY * glueW - uY * gChamfer;
      const gxBot = bx2 + nX * glueWBot + uX * gChamfer;
      const gyBot = by2 + nY * glueWBot + uY * gChamfer;

      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [pt(tx0, ty0), pt(tx1, ty1), pt(tx2, ty2)]),
      });
      paths.push({
        type: 'cut',
        isGlueFlap: true,
        segments: polylineToSegments('cut', [pt(tx2, ty2), pt(gxTop, gyTop), pt(gxBot, gyBot), pt(bx2, by2)]),
      });
      paths.push({
        type: 'cut',
        segments: polylineToSegments('cut', [pt(bx2, by2), pt(bx1, by1), pt(bx0, by0)]),
      });

      // Strict >= 3.0 mm smart side glue marks inside each tapered fries wing glue tab
      emitSmartSideGlueMarksInPoly(
        [pt(bx2, by2), pt(tx2, ty2), pt(gxTop, gyTop), pt(gxBot, gyBot)],
        pt(bx2, by2),
        pt(tx2, ty2),
        raw.showGlueMarks,
        INDUSTRY_CONSTANTS.GLUE_FLAP_MAX_MARKS_FRIES + 2,
        true
      );
    };
    emitFriesWing(-1);
    emitFriesWing(1);

    // DEBUG, OFF BY DEFAULT: MSCAD_DEBUG_FRIES_SWEEP=1 prints the fries construction's own inputs and its bbox height
    // as they stand BEFORE finalizeResult. It exists because the H response of this family had to be bisected from
    // measurements (C-146, 2026-12-17): the walls gave 1.96 per mm and the drawing moved 2.37, and the difference
    // turned out to be the camber (min(0.35*H, 28.5), drawn at 1.18 on the bottom arc). Nothing reads this in the app;
    // it runs only when the flag is set, and tools/_friesBisect.ts is the sweep that uses it.
    if (process.env.MSCAD_DEBUG_FRIES_SWEEP) {
      let mn = 1e9, mx = -1e9;
      for (const q of paths) for (const sg of q.segments ?? []) for (const pp of [sg.p1, sg.p2]) {
        if (!pp || !Number.isFinite(pp.y)) continue;
        mn = Math.min(mn, pp.y); mx = Math.max(mx, pp.y);
      }
      console.log(`FRIES_SWEEP H=${H} before=${(mx - mn).toFixed(2)} fD=${Number(fD).toFixed(3)} fE=${Number(fE).toFixed(3)} bArchH=${bArchH.toFixed(3)} yBaseTop=${yBaseTop.toFixed(3)} yBaseBot=${yBaseBot.toFixed(3)}`);
    }
    return finalizeResult(
      [
        { index: 0, label: 'Left Gusset + Glue', role: 'dust', x0: -halfA - fD - glueWBotEff, x1: -halfA, width: fD + glueWBotEff },
        { index: 1, label: 'Scoop Body (A)', role: 'open', x0: -halfA, x1: halfA, width: fTopA },
        { index: 2, label: 'Right Gusset + Glue', role: 'dust', x0: halfA, x1: halfA + fD + glueWBotEff, width: fD + glueWBotEff },
      ],
      [
        {
          p1: pt(-halfA, yTopPeak + 8),
          p2: pt(halfA, yTopPeak + 8),
          offset: 0,
          orientation: 'horizontal',
          textOrientation: 'horizontal',
          label: `(Top A) ${Number(fTopA.toFixed(1))} mm`,
        },
        {
          p1: pt(-halfB, 0),
          p2: pt(halfB, 0),
          offset: 0,
          orientation: 'horizontal',
          textOrientation: 'horizontal',
          label: `(Base B) ${Number(fBaseB.toFixed(1))} mm`,
        },
        {
          p1: pt(0, yBaseTop),
          p2: pt(0, yTopPeak - fE),
          offset: 0,
          orientation: 'vertical',
          textOrientation: 'vertical',
          label: `(Height C) ${Number(fH.toFixed(1))} mm`,
        },
        {
          p1: pt(halfB + 12, yBaseBot),
          p2: pt(halfB + 12, yBaseTop),
          offset: 0,
          orientation: 'vertical',
          textOrientation: 'horizontal',
          label: `(D) ${Number(fD.toFixed(1))} mm`,
        },
      ]
    );
}

export function buildPaperBagDieLine(ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  const {
    A,
    B,
    H,
    GL,
    bagC,
    bagY,
    PW,
    PW1,
    bagGL,
    bagCR,
    bagDist,
    bagVHO,
    paths,
    angles,
    runtimeMeta,
    emitNotchedHorizEdge,
    emitSmartSideGlueMarksInPoly,
    finalizeResult,
  } = ctx;
    // 7-column layout matching EngView Paper Bag drawing: [GL | A | C | C | A | C | C-1mm]
    // 4th gusset half has -1.0 mm folding clearance so flat-folded bag does not bind at glue seam
    const bagC2 = bagC > 12 ? Math.max(6, bagC - 1.0) : bagC;
    const bx = [
      0,
      bagGL,
      bagGL + A,
      bagGL + A + bagC,
      bagGL + A + 2 * bagC,
      bagGL + 2 * A + 2 * bagC,
      bagGL + 2 * A + 3 * bagC,
      bagGL + 2 * A + 3 * bagC + bagC2,
    ];
    const yBotCut = -PW1;
    const yTopCut = H + PW;
    // Half bag (Mido 2026-12-02): a full bag sheet is at most 1000 mm wide (GL + 2A + 4C). Past that it is made as
    // two identical halves [GL | A | C | C] (about half the width each), each glued to the other (two seams).
    // Mode: auto / full / half.
    const BAG_FULL_MAX_WIDTH_MM = 1000;
    const bagHalfMode = (raw as any).bagHalfMode ?? 'auto';
    const isHalfBag = bagHalfMode === 'half' || (bagHalfMode === 'auto' && bx[7] > BAG_FULL_MAX_WIDTH_MM);
    const xe = isHalfBag ? 4 : 7;
    const lastCrease = isHalfBag ? 3 : 6;
    // Stacked halves (Mido 2026-12-02): the half bag is made as TWO identical halves [GL|A|C|C] in one sheet,
    // the second half placed BELOW the first with a 10 mm knife gap. We emit the first half, then duplicate
    // every emitted path/angle translated down by one half span + gap.
    const BAG_HALF_STACK_GAP_MM = 10;
    const halfSnapPaths = paths.length;
    const halfSnapAngles = angles.length;

    // Left glue seam perimeter (tagged isGlueFlap so bleed excludes glue seam by default)
    paths.push({
      type: 'cut',
      isGlueFlap: true,
      segments: polylineToSegments('cut', [
        pt(bx[1], yTopCut),
        pt(bx[0], yTopCut),
        pt(bx[0], yBotCut),
        pt(bx[1], yBotCut),
      ]),
    });
    // Main outer cut perimeter (top rim on Face A [bx[1]..bx[2]] supports optional Hanger or Thumb Notch)
    paths.push({
      type: 'cut',
      segments: polylineToSegments('cut', [
        pt(bx[1], yBotCut),
        pt(bx[xe], yBotCut),
        pt(bx[xe], yTopCut),
        pt(bx[2], yTopCut),
      ]),
    });
    emitNotchedHorizEdge(bx[1], bx[2], yTopCut, PW * 0.45);
    // Strict >= 3.0 mm smart vertical/rotated glue marks along left GL glue seam
    emitSmartSideGlueMarksInPoly(
      [pt(bx[1], 0), pt(bx[1], H), pt(bx[0], H), pt(bx[0], 0)],
      pt(bx[1], 0),
      pt(bx[1], H),
      raw.showGlueMarks,
      CAD_STANDARDS.GLUE_FLAP_MAX_MARKS_BAG + 2
    );

    // 6 full-height vertical creases (vi === 1 is glue seam hinge!)
    for (let vi = 1; vi <= lastCrease; vi++) {
      paths.push({
        type: 'crease',
        isGlueHinge: vi === 1,
        segments: [line('crease', pt(bx[vi], yBotCut), pt(bx[vi], yTopCut))],
      });
    }

    // 3 horizontal creases: top PW hem (H), bottom gusset top (C), bottom fold (0)
    paths.push({ type: 'crease', segments: [line('crease', pt(bx[0], H), pt(bx[xe], H))] });
    if (bagC < H) {
      paths.push({ type: 'crease', segments: [line('crease', pt(bx[0], bagC), pt(bx[xe], bagC))] });
    }
    paths.push({ type: 'crease', segments: [line('crease', pt(bx[0], 0), pt(bx[xe], 0))] });

    // Bottom 45-degree gusset fold creases matching EngView reference drawing:
    // 1. Left GL | A seam at (bx[1], 0): up-left to (0, min(GL,H)), down-left to (0, -min(GL,PW1)), down-right 45° into A panel
    const reachGLUp = Math.min(bagGL, H);
    const reachGLDown = Math.min(bagGL, PW1);
    const reachBotA = Math.min(PW1, A);
    paths.push({ type: 'crease', segments: [line('crease', pt(bx[1], 0), pt(bx[1] - reachGLUp, reachGLUp))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(bx[1], 0), pt(bx[1] - reachGLDown, -reachGLDown))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(bx[1], 0), pt(bx[1] + reachBotA, -reachBotA))] });

    // 2. First gusset (bx[2]..bx[3]..bx[4]): continuous 45° diagonals from (bx[3], C) through (bx[2],0) & (bx[4],0) + bottom V
    const vDrop = Math.min(bagC, PW1);
    paths.push({
      type: 'crease',
      segments: [line('crease', pt(bx[3], bagC), pt(bx[2] - reachBotA, -reachBotA))],
    });
    paths.push({
      type: 'crease',
      segments: [line('crease', pt(bx[3], bagC), isHalfBag ? pt(bx[4], 0) : pt(bx[4] + reachBotA, -reachBotA))],
    });
    paths.push({ type: 'crease', segments: [line('crease', pt(bx[2], 0), pt(bx[3], -vDrop))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(bx[4], 0), pt(bx[3], -vDrop))] });

    if (!isHalfBag) {
    // 3. Second gusset (bx[5]..bx[6]..bx[7]): continuous down-left 45° from (bx[6], C) through (bx[5], 0), down-right 45° to (bx[7], 0) + bottom V
    paths.push({
      type: 'crease',
      segments: [line('crease', pt(bx[6], bagC), pt(bx[5] - reachBotA, -reachBotA))],
    });
    paths.push({
      type: 'crease',
      segments: [line('crease', pt(bx[6], bagC), pt(bx[7], 0))],
    });
    paths.push({ type: 'crease', segments: [line('crease', pt(bx[5], 0), pt(bx[6], -vDrop))] });
    paths.push({ type: 'crease', segments: [line('crease', pt(bx[7], 0), pt(bx[6], -vDrop))] });

    }

    // Angle verification callout at first gusset peak (bx[3], C): 45.00°
    const gApex = pt(bx[3], bagC);
    const gDiagR = pt(bx[4], 0);
    angles.push({
      vertex: gApex,
      startDeg: 270,
      endDeg: measureVectorAngleDeg(gApex, gDiagR),
      radius: Math.min(24, bagC * 0.35),
      label: `45.00°`,
      targetDeg: 45,
      measuredDeg: angleBetweenRaysDeg(gApex, pt(bx[3], 0), gDiagR),
    });

    // Handle holes: 4 holes per A panel (8 total), radius bagCR, centered horizontally by bagDist = A/3
    // Clear vertical offset VHO from y = H crease (center offset = VHO + bagCR)
    const emitHoleCircle = (cx: number, cy: number, r: number) => {
      const pRight = pt(cx + r, cy);
      const pLeft = pt(cx - r, cy);
      paths.push({
        type: 'cut',
        segments: [
          {
            kind: 'arc',
            type: 'cut',
            cx,
            cy,
            r,
            startAngleDeg: 0,
            endAngleDeg: 180,
            ccw: true,
            p1: pRight,
            p2: pLeft,
          },
          {
            kind: 'arc',
            type: 'cut',
            cx,
            cy,
            r,
            startAngleDeg: 180,
            endAngleDeg: 360,
            ccw: true,
            p1: pLeft,
            p2: pRight,
          },
        ],
      });
    };

    const holeCenterOffY = bagVHO + bagCR;
    const holeCentersX = [
      (bx[1] + bx[2]) * 0.5 - bagDist * 0.5,
      (bx[1] + bx[2]) * 0.5 + bagDist * 0.5,
      ...(isHalfBag ? [] : [(bx[4] + bx[5]) * 0.5 - bagDist * 0.5, (bx[4] + bx[5]) * 0.5 + bagDist * 0.5]),
    ];
    for (const hcx of holeCentersX) {
      emitHoleCircle(hcx, H + holeCenterOffY, bagCR);
      if (H - holeCenterOffY > bagC + bagCR) {
        emitHoleCircle(hcx, H - holeCenterOffY, bagCR);
      }
    }

    if (isHalfBag) {
      const halfSpan = yTopCut - yBotCut;
      const dy2 = -(halfSpan + BAG_HALF_STACK_GAP_MM); // second half BELOW the first
      const dupPath = (p: (typeof paths)[number]): (typeof paths)[number] => ({
        ...p,
        segments: p.segments.map((s: any) => {
          if (s.kind === 'arc') {
            return {
              ...s,
              cy: s.cy + dy2,
              p1: { x: s.p1.x, y: s.p1.y + dy2 },
              p2: { x: s.p2.x, y: s.p2.y + dy2 },
            };
          }
          return {
            ...s,
            p1: { x: s.p1.x, y: s.p1.y + dy2 },
            p2: { x: s.p2.x, y: s.p2.y + dy2 },
          };
        }),
      });
      const firstHalfPaths = paths.slice(halfSnapPaths);
      for (const p of firstHalfPaths) paths.push(dupPath(p));
      const firstHalfAngles = angles.slice(halfSnapAngles);
      for (const a of firstHalfAngles) {
        angles.push({ ...a, vertex: { x: a.vertex.x, y: a.vertex.y + dy2 } });
      }
      // Glue-mark report reflects ONE half; the sheet carries two identical halves.
      if (runtimeMeta.glueMarkReport?.applicable) {
        runtimeMeta.glueMarkReport = {
          ...runtimeMeta.glueMarkReport,
          count: runtimeMeta.glueMarkReport.count * 2,
          usableGlueAreaMM2: runtimeMeta.glueMarkReport.usableGlueAreaMM2 * 2,
          explanation: `${runtimeMeta.glueMarkReport.explanation ?? ''} (x2 stacked halves)`,
        };
      }
    }

    const bagPanels: PanelInfo[] = [
      { index: 0, label: 'GL', role: 'dust', x0: bx[0], x1: bx[1], width: bagGL },
      { index: 1, label: 'A', role: 'open', x0: bx[1], x1: bx[2], width: A },
      { index: 2, label: 'C (B/2)', role: 'dust', x0: bx[2], x1: bx[3], width: bagC },
      { index: 3, label: 'C (B/2)', role: 'dust', x0: bx[3], x1: bx[4], width: bagC },
      { index: 4, label: 'A', role: 'open', x0: bx[4], x1: bx[5], width: A },
      { index: 5, label: 'C (B/2)', role: 'dust', x0: bx[5], x1: bx[6], width: bagC },
      { index: 6, label: 'C (B/2)', role: 'dust', x0: bx[6], x1: bx[7], width: bagC },
    ];
    const yBagDim = Math.max(bagC + 25, H * 0.52);
    const bagPanelsOut = isHalfBag ? bagPanels.slice(0, 4) : bagPanels;
    const bagDimsAll: LinearDimension[] = [
      { p1: pt(bx[0], H + 12), p2: pt(bx[1], H + 12), offset: 0, orientation: 'horizontal', textOrientation: bagGL < 26 ? 'vertical' : 'horizontal', label: `(GL) ${Number(bagGL.toFixed(2))} mm` },
      { p1: pt(bx[1], yBagDim), p2: pt(bx[2], yBagDim), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${Number(A.toFixed(2))} mm` },
      { p1: pt(bx[2], yBagDim), p2: pt(bx[4], yBagDim), offset: 0, orientation: 'horizontal', textOrientation: B < 26 ? 'vertical' : 'horizontal', label: `(B) ${Number(B.toFixed(2))} mm` },
      { p1: pt(bx[4], yBagDim), p2: pt(bx[5], yBagDim), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${Number(A.toFixed(2))} mm` },
      { p1: pt(bx[5], yBagDim + 32), p2: pt(bx[6], yBagDim + 32), offset: 0, orientation: 'horizontal', textOrientation: bagC < 26 ? 'vertical' : 'horizontal', label: `(C) ${Number(bagC.toFixed(2))} mm` },
      { p1: pt(bx[6], yBagDim + 32), p2: pt(bx[7], yBagDim + 32), offset: 0, orientation: 'horizontal', textOrientation: bagC < 26 ? 'vertical' : 'horizontal', label: `(C) ${Number(bagC.toFixed(2))} mm` },
      { p1: pt(bx[3] + bagC * 0.5, H), p2: pt(bx[3] + bagC * 0.5, yTopCut), offset: 0, orientation: 'vertical', textOrientation: PW >= 24 ? 'vertical' : 'horizontal', label: `(PW) ${Number(PW.toFixed(2))} mm` },
      { p1: pt(bx[3] + bagC * 0.5, yBotCut), p2: pt(bx[3] + bagC * 0.5, 0), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(PW1) ${Number(PW1.toFixed(2))} mm` },
      { p1: pt(bx[4] + A * 0.25, bagC), p2: pt(bx[4] + A * 0.25, H), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(Y) ${Number(bagY.toFixed(2))} mm` },
      { p1: pt(bx[2] - 25, 0), p2: pt(bx[2] - 25, H), offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(H) ${Number(H.toFixed(2))} mm` },
      { p1: pt(holeCentersX[0], H - holeCenterOffY - 14), p2: pt(holeCentersX[1], H - holeCenterOffY - 14), offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(bagDist) ${Number(bagDist.toFixed(2))} mm` },
    ];
    const bagDimsOut = isHalfBag
      ? bagDimsAll.filter((_, k) => k <= 2 || k === 6 || k === 7 || k === 9 || k === 10)
      : bagDimsAll;
    return finalizeResult(bagPanelsOut, bagDimsOut);
}

export function registerFoodSpecialtyHandlers(registry: BoxGeometryRegistry<DieLineContext>): void {
  registry.register('paper-cup', { family: 'food', label: 'Conical Paper Cup Blank' }, buildPaperCupDieLine);
  registry.register('fries-packet', { family: 'food', label: 'French Fries Scoop Packet' }, buildFriesPacketDieLine);
  registry.register('paper-bag', { family: 'bag', label: 'Gusseted Paper Bag' }, buildPaperBagDieLine);
}
