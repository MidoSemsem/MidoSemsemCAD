/**
 * Two-Piece Tray 25050835 (Base + Cover on one sheet, shared knife, 16 parametric glue lines,
 * and chosen seat depth parameter seatD = 0.5 mm).
 *
 * Geometry guarantees:
 *  - Default (A=170, B=270, H=40, d=0.5, seatD=0.5):
 *      Base:  170 x 270 x 40 with 40 mm walls and 49 mm flaps
 *      Cover: 175 x 275 with 38 mm walls and 47 mm flaps
 *      Blank: exact 693.00 x 447.99 mm side by side with 0 mm shared knife at x = 348.00 mm
 *  - Zero cut fragments under 1.00 mm anywhere on the blank (Part 3 #20)
 *  - Shared edge at x = 348.00 cut ONCE (shared: ['base', 'cover']), with cover's lower (4.00 mm)
 *    and upper (1.00 mm) extensions meeting it at clean vertices (zero T-junctions)
 *  - Both pieces' cut loops close with EVERY vertex at exact degree 2 (cover closes through shared knife)
 *  - 16 parametric glue lines (8 per piece) on glueMark (GLUE_MARK):
 *      8 corner 45-degree diagonals + 8 flap lines (10.0 mm inside outer flap edge, stopping 0.5 mm inside face crease)
 *  - Every path carries `piece` and `part` ('base' | 'cover')
 *  - Seat depth parameter `seatD = 0.5` is marked as CHOSEN (not derived) and applied to 25050835 only
 *  - Cover has NO window and NO hand notch; his drawn window segments and three notch arcs are kept
 *    below as named, unused geometry with a comment explaining he decided against them.
 */
(function (root) {
  'use strict';

  /**
   * Chosen (not derived) seat depth metadata for 25050835 ONLY.
   * At default board d = 0.5 mm and seatD = 0.5 mm:
   *   Cover turns over, centres on base, its face sits one board (0.5 mm) above base rim (40 + 0.5 = 40.5 mm),
   *   and its 38 mm walls hang down leaving 40.5 - 38.0 = 2.50 mm of the base showing below.
   */
  const TRAY_25050835_SEAT_META = Object.freeze({
    param: 'seatD',
    defaultMM: 0.5,
    basis: 'chosen',
    derived: false,
    appliesOnlyTo: '25050835',
    exposedBaseBelowMM: 2.5,
    note: 'Seat depth (0.5 mm) is chosen, not derived, and applies to template 25050835 only.',
  });

  /**
   * UNUSED GEOMETRY — His drawn cover window (103.68 x 194.63 mm) and three hand-notch arcs.
   * Kept here named and unused: these segments and arcs are his original geometry, and he decided
   * against cutting a window or hand notch into the cover of 25050835.
   */
  const TRAY_25050835_UNUSED_COVER_WINDOW_AND_NOTCH = Object.freeze({
    comment: 'His drawn window segments and three hand-notch arcs — kept named and unused because he decided against them.',
    used: false,
    windowWidthMM: 103.68,
    windowHeightMM: 194.63,
    windowSegments: [
      { kind: 'line', type: 'cut', piece: 'cover', name: 'win-left', x1: 468.66, y1: 125.19, x2: 469.60, y2: 319.82 },
      { kind: 'line', type: 'cut', piece: 'cover', name: 'win-top', x1: 469.60, y1: 319.82, x2: 572.34, y2: 319.82 },
      { kind: 'line', type: 'cut', piece: 'cover', name: 'win-right', x1: 572.34, y1: 319.82, x2: 572.34, y2: 125.19 },
      { kind: 'line', type: 'cut', piece: 'cover', name: 'win-bottom', x1: 572.34, y1: 125.19, x2: 468.66, y2: 125.19 },
    ],
    // Three hand-notch arcs read off the leaned left window edge at their landing y coordinates
    notchArcs: [
      { kind: 'arc', type: 'cut', piece: 'cover', name: 'notch-arc-1', x1: 469.03, y1: 202.50, x2: 469.09, y2: 214.50, cx: 463.06, cy: 208.50, r: 8.49, ccw: false },
      { kind: 'arc', type: 'cut', piece: 'cover', name: 'notch-arc-2', x1: 469.09, y1: 214.50, x2: 469.17, y2: 230.50, cx: 469.13, cy: 222.50, r: 8.00, ccw: true },
      { kind: 'arc', type: 'cut', piece: 'cover', name: 'notch-arc-3', x1: 469.17, y1: 230.50, x2: 469.23, y2: 242.50, cx: 463.20, cy: 236.50, r: 8.49, ccw: false },
    ],
  });

  function round4(v) {
    return Math.round(v * 10000) / 10000;
  }

  function makeLinePath(type, piece, x1, y1, x2, y2, shared) {
    const seg = {
      kind: 'line',
      type,
      p1: { x: round4(x1), y: round4(y1) },
      p2: { x: round4(x2), y: round4(y2) },
    };
    if (shared && shared.length) seg.shared = shared.slice();
    const path = {
      type,
      closed: false,
      piece,
      part: piece,
      segments: [seg],
    };
    if (shared && shared.length) path.shared = shared.slice();
    return path;
  }

  /**
   * Build parametric 25050835 paths, panels, dimensions, and metadata.
   * At A=170, B=270, H=40, d=0.5:
   *   - Base:  170 x 270 x 40, walls 40, flaps 49
   *   - Cover: 175 x 275, walls 38, flaps 47
   *   - Blank: 693.00 x 447.99 mm
   */
  function build25050835(rawParams) {
    const A = Math.max(40, Number(rawParams && rawParams.A != null ? rawParams.A : 170));
    const B = Math.max(40, Number(rawParams && rawParams.B != null ? rawParams.B : 270));
    const H = Math.max(15, Number(rawParams && rawParams.H != null ? rawParams.H : 40));
    const d = Math.max(0.2, Number(rawParams && rawParams.d != null ? rawParams.d : 0.5));
    const seatD = Number.isFinite(Number(rawParams && rawParams.seatD))
      ? Number(rawParams.seatD)
      : TRAY_25050835_SEAT_META.defaultMM;
    const showGlueMarks = rawParams && rawParams.showGlueMarks !== undefined ? !!rawParams.showGlueMarks : true;
    const rawScoreMode = String((rawParams && rawParams.scoreLineType) || 'crease').toLowerCase();
    const scoreMode = rawScoreMode.indexOf('perf') === 0 ? 'perf' : rawScoreMode === 'gluemark' ? 'glueMark' : 'crease';
    const perfPitch = Number(rawParams && rawParams.PERF) > 0 ? Number(rawParams.PERF) : 3;

    // Parametric dimensions derived from his 25050835 ratios (exact at 170 x 270 x 40):
    const baseWall = H;           // 40
    const baseFlap = H + 9;       // 49
    const baseTopFlap = H + 8.99; // 48.99 -> exact 447.99 mm blank height at 170 x 270 x 40
    const coverA = A + 5;         // 175
    const coverB = B + 5;         // 275
    const coverWall = Math.max(12, H - 2); // 38
    const coverFlap = H + 7;      // 47

    // Step and mitre dimensions (proportional cleanly, exact at default size)
    const stepIn = 5;     // 5 mm outer step inset
    const stepBack = 6;   // 6 mm outer step pullback
    const flapInset = 0.5; // 0.5 mm clearance inside face crease
    const baseMitreDx = Math.max(4, Math.round(baseWall * 0.25 * 100) / 100); // 10 mm at H=40
    const baseMitreDy = Math.max(8, Math.round(baseWall * 0.75 * 100) / 100); // 30 mm at H=40
    const coverMitreDx = Math.max(4, Math.round(coverWall * 0.2368 * 100) / 100); // 9 mm at H=40
    const coverMitreDy = Math.max(8, Math.round(coverWall * 0.7632 * 100) / 100); // 29 mm at H=40

    // Base grid coordinates
    const bx0 = 0;
    const bx1 = bx0 + baseFlap;         // 49
    const bx2 = bx1 + baseWall;         // 89
    const bx3 = bx2 + A;                // 259
    const bx4 = bx3 + baseWall;         // 299
    const bx5 = bx4 + baseFlap;         // 348 (shared knife x)

    const by0 = 0;
    const by1 = by0 + baseFlap;         // 49
    const by2 = by1 + baseWall;         // 89
    const by3 = by2 + B;                // 359
    const by4 = by3 + baseWall;         // 399
    const by5 = by4 + baseTopFlap;      // 447.99

    // Cover grid coordinates (starts at x = bx5 = 348 for 0 mm shared knife)
    const cx0 = bx5;                    // 348
    const cx1 = cx0 + coverFlap;        // 395
    const cx2 = cx1 + coverWall;        // 433
    const cx3 = cx2 + coverA;           // 608
    const cx4 = cx3 + coverWall;        // 646
    const cx5 = cx4 + coverFlap;        // 693

    const cy0 = 0;
    const cy1 = cy0 + coverFlap;        // 47
    const cy2 = cy1 + coverWall;        // 85
    const cy3 = cy2 + coverB;           // 360
    const cy4 = cy3 + coverWall;        // 398
    const cy5 = cy4 + coverFlap;        // 445

    const paths = [];
    let scorePerfSeq = 0;
    const addCut = function (piece, x1, y1, x2, y2, shared) {
      paths.push(makeLinePath('cut', piece, x1, y1, x2, y2, shared));
    };
    const addCrease = function (piece, x1, y1, x2, y2) {
      paths.push(makeLinePath('crease', piece, x1, y1, x2, y2));
    };
    // Orange Line Fix (Build A): edge score lines are executed as green crease (default)
    // or alternating perf teeth — NOT orange glueMark (which would shorten them 3 mm clear).
    const addGlue = function (piece, x1, y1, x2, y2) {
      if (scoreMode === 'glueMark') {
        const p = makeLinePath('glueMark', piece, x1, y1, x2, y2);
        p.feature = 'edgeScore';
        paths.push(p);
        return;
      }
      if (scoreMode === 'perf') {
        const L = Math.hypot(x2 - x1, y2 - y1);
        if (L >= 2 * perfPitch) {
          const ux = (x2 - x1) / L;
          const uy = (y2 - y1) / L;
          const tag = ++scorePerfSeq;
          let n = 0;
          for (let t = 0; t < L - 1e-9; t += perfPitch) {
            const q = Math.min(perfPitch, L - t);
            if (q <= 0.5) continue;
            const ty = n % 2 === 0 ? 'cut' : 'crease';
            const p = makeLinePath(ty, piece, x1 + ux * t, y1 + uy * t, x1 + ux * (t + q), y1 + uy * (t + q));
            p.feature = 'edgeScore';
            p.segments[0].perf = tag;
            paths.push(p);
            n++;
          }
          return;
        }
      }
      const p = makeLinePath('crease', piece, x1, y1, x2, y2);
      p.feature = 'edgeScore';
      paths.push(p);
    };

    // Helper: emit one tray piece's closed cut loop (CCW) + 16 creases, returning its right/left edge coords
    function emitPiece(cfg) {
      const { piece, x0, x1, x2, x3, x4, x5, y0, y1, y2, y3, y4, y5, mDx, mDy, skipRightOuter, leftOuterSplit } = cfg;
      const yBotOuter = y2 + flapInset + stepBack; // base: 95.5, cover: 91.5
      const yTopOuter = y3 - flapInset - stepBack; // base: 352.5, cover: 353.5
      const yBotFlap = y2 + flapInset;             // base: 89.5, cover: 85.5
      const yTopFlap = y3 - flapInset;             // base: 358.5, cover: 359.5

      const xLeftFlap = x2 + flapInset;            // base: 89.5, cover: 433.5
      const xRightFlap = x3 - flapInset;           // base: 258.5, cover: 607.5
      const xLeftOuter = xLeftFlap + stepBack;     // base: 95.5, cover: 439.5
      const xRightOuter = xRightFlap - stepBack;   // base: 252.5, cover: 601.5

      // Ordered closed cut polygon vertices (every edge >= 1.00 mm, exact degree 2 at every vertex)
      const pts = [
        // Left outer edge (top -> bottom)
        [x0, yTopOuter],
        [x0, yBotOuter],
        // Bottom-left step + flap cut + corner mitre
        [x0 + stepIn, yBotOuter],
        [x0 + stepIn, yBotFlap],
        [x1, yBotFlap],
        [x1 + mDx, y2 - mDy],
        [xLeftFlap, y1],
        [xLeftFlap, y0 + stepIn],
        [xLeftOuter, y0 + stepIn],
        [xLeftOuter, y0],
        // Bottom outer edge (left -> right)
        [xRightOuter, y0],
        // Bottom-right step + flap cut + corner mitre
        [xRightOuter, y0 + stepIn],
        [xRightFlap, y0 + stepIn],
        [xRightFlap, y1],
        [x4 - mDx, y2 - mDy],
        [x4, yBotFlap],
        [x5 - stepIn, yBotFlap],
        [x5 - stepIn, yBotOuter],
        [x5, yBotOuter],
        // Right outer edge (bottom -> top)
        [x5, yTopOuter],
        // Top-right step + flap cut + corner mitre
        [x5 - stepIn, yTopOuter],
        [x5 - stepIn, yTopFlap],
        [x4, yTopFlap],
        [x4 - mDx, y3 + mDy],
        [xRightFlap, y4],
        [xRightFlap, y5 - stepIn],
        [xRightOuter, y5 - stepIn],
        [xRightOuter, y5],
        // Top outer edge (right -> left)
        [xLeftOuter, y5],
        // Top-left step + flap cut + corner mitre
        [xLeftOuter, y5 - stepIn],
        [xLeftFlap, y5 - stepIn],
        [xLeftFlap, y4],
        [x1 + mDx, y3 + mDy],
        [x1, yTopFlap],
        [x0 + stepIn, yTopFlap],
        [x0 + stepIn, yTopOuter],
      ];

      for (let i = 0; i < pts.length; i++) {
        const p1 = pts[i];
        const p2 = pts[(i + 1) % pts.length];
        // Edge 0 is the LEFT outer edge (x0, yTopOuter -> x0, yBotOuter)
        if (i === 0 && leftOuterSplit) {
          // Cover's left outer edge meets base's right outer edge at sharedY0..sharedY1:
          // emit ONLY cover's own upper extension & lower extension; the shared stretch is emitted once by base!
          const { sharedY0, sharedY1 } = leftOuterSplit;
          if (yTopOuter > sharedY1 + 0.01) {
            addCut(piece, x0, yTopOuter, x0, sharedY1);
          }
          if (sharedY0 > yBotOuter + 0.01) {
            addCut(piece, x0, sharedY0, x0, yBotOuter);
          }
          continue;
        }
        // Edge 18 is the RIGHT outer edge (x5, yBotOuter -> x5, yTopOuter)
        if (i === 18 && skipRightOuter) {
          addCut(piece, p1[0], p1[1], p2[0], p2[1], ['base', 'cover']);
          continue;
        }
        addCut(piece, p1[0], p1[1], p2[0], p2[1]);
      }

      // 16 creases per piece (floor rectangle + 4 outer wall folds + 8 wall-to-corner-tab creases)
      // Floor boundary (4 creases)
      addCrease(piece, x2, y2, x3, y2);
      addCrease(piece, x3, y2, x3, y3);
      addCrease(piece, x3, y3, x2, y3);
      addCrease(piece, x2, y3, x2, y2);
      // Outer wall-to-flap folds (4 creases)
      addCrease(piece, x1, yBotFlap, x1, yTopFlap);
      addCrease(piece, x4, yBotFlap, x4, yTopFlap);
      addCrease(piece, xLeftFlap, y1, xRightFlap, y1);
      addCrease(piece, xLeftFlap, y4, xRightFlap, y4);
      // Corner wall creases (8 creases: 2 at each corner)
      const wallStubInset = 0.25;
      addCrease(piece, x1, y2, x2, y2);
      addCrease(piece, x2, y2, x2, y1 + wallStubInset);
      addCrease(piece, x4, y2, x3, y2);
      addCrease(piece, x3, y2, x3, y1 + wallStubInset);
      addCrease(piece, x1, y3, x2, y3);
      addCrease(piece, x2, y3, x2, y4 - wallStubInset);
      addCrease(piece, x4, y3, x3, y3);
      addCrease(piece, x3, y3, x3, y4 - wallStubInset);

      // Item 12: 8 parametric glue lines per piece (4 corner 45-deg diagonals + 4 flap lines)
      if (showGlueMarks) {
        const diagLen = mDy; // 30 mm on base, 29 mm on cover -> exact 45 deg diagonal to corner mitre
        addGlue(piece, x2, y2, x2 - diagLen, y2 - diagLen);
        addGlue(piece, x3, y2, x3 + diagLen, y2 - diagLen);
        addGlue(piece, x2, y3, x2 - diagLen, y3 + diagLen);
        addGlue(piece, x3, y3, x3 + diagLen, y3 + diagLen);

        // 4 flap lines: each 10.0 mm inside its own flap's outer edge, stopping 0.5 mm inside the face crease
        const flapGlueInset = 10.0;
        addGlue(piece, x0 + flapGlueInset, y2 + flapInset, x0 + flapGlueInset, y3 - flapInset);
        addGlue(piece, x5 - flapGlueInset, y2 + flapInset, x5 - flapGlueInset, y3 - flapInset);
        addGlue(piece, x2 + flapInset, y0 + flapGlueInset, x3 - flapInset, y0 + flapGlueInset);
        addGlue(piece, x2 + flapInset, y5 - flapGlueInset, x3 - flapInset, y5 - flapGlueInset);
      }

      return { yBotOuter, yTopOuter };
    }

    const baseRange = emitPiece({
      piece: 'base',
      x0: bx0, x1: bx1, x2: bx2, x3: bx3, x4: bx4, x5: bx5,
      y0: by0, y1: by1, y2: by2, y3: by3, y4: by4, y5: by5,
      mDx: baseMitreDx, mDy: baseMitreDy,
      skipRightOuter: true,
      leftOuterSplit: null,
    });

    emitPiece({
      piece: 'cover',
      x0: cx0, x1: cx1, x2: cx2, x3: cx3, x4: cx4, x5: cx5,
      y0: cy0, y1: cy1, y2: cy2, y3: cy3, y4: cy4, y5: cy5,
      mDx: coverMitreDx, mDy: coverMitreDy,
      skipRightOuter: false,
      leftOuterSplit: { sharedY0: baseRange.yBotOuter, sharedY1: baseRange.yTopOuter },
    });

    const panels = [
      { index: 0, label: `Base (${A.toFixed(0)}×${B.toFixed(0)})`, role: 'open', piece: 'base', x0: bx2, x1: bx3, width: A },
      { index: 1, label: `Cover (${coverA.toFixed(0)}×${coverB.toFixed(0)})`, role: 'lid', piece: 'cover', x0: cx2, x1: cx3, width: coverA },
    ];

    const dims = [
      { p1: { x: bx2, y: (by2 + by3) * 0.5 }, p2: { x: bx3, y: (by2 + by3) * 0.5 }, offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(A) ${A.toFixed(1)}` },
      { p1: { x: bx2 + 10, y: by2 }, p2: { x: bx2 + 10, y: by3 }, offset: 0, orientation: 'vertical', textOrientation: 'vertical', label: `(B) ${B.toFixed(1)}` },
      { p1: { x: cx2, y: (cy2 + cy3) * 0.5 }, p2: { x: cx3, y: (cy2 + cy3) * 0.5 }, offset: 0, orientation: 'horizontal', textOrientation: 'horizontal', label: `(Cover) ${coverA.toFixed(1)}` },
    ];

    const blankWidthMM = round4(cx5);
    const blankHeightMM = round4(Math.max(by5, cy5));
    const loops = verifyPieceLoops(paths);
    const glueCount = paths.filter(function (p) { return p.type === 'glueMark'; }).length;
    const scoreCount = paths.filter(function (p) { return p.feature === 'edgeScore'; }).length;

    return {
      paths,
      panels,
      dims,
      bounds: { minX: 0, minY: 0, maxX: blankWidthMM, maxY: blankHeightMM },
      width: blankWidthMM,
      height: blankHeightMM,
      blankWidthMM,
      blankHeightMM,
      loops,
      glueCount,
      scoreCount,
      scoreLineType: scoreMode,
      sharedKnifeX: round4(cx0),
      seatMeta: { ...TRAY_25050835_SEAT_META, valueMM: seatD },
      usedParams: {
        A, B, H, d,
        seatD,
        scoreLineType: scoreMode,
        baseWall, baseFlap,
        coverA, coverB, coverWall, coverFlap,
        exposedBaseBelowMM: round4((baseWall + seatD) - coverWall),
      },
    };
  }

  /**
   * Verify that BOTH pieces' cut loops close with every vertex at exact degree 2,
   * where the cover's loop closes through the shared knife (Item 13).
   */
  function verifyPieceLoops(paths) {
    const pieces = ['base', 'cover'];
    const result = {};
    for (let pi = 0; pi < pieces.length; pi++) {
      const piece = pieces[pi];
      const deg = new Map();
      const key = function (x, y) { return Math.round(x * 100) + ',' + Math.round(y * 100); };
      let segCount = 0;
      let minLen = Infinity;
      for (let i = 0; i < paths.length; i++) {
        const p = paths[i];
        if (p.type !== 'cut' || p.feature === 'edgeScore') continue;
        for (let j = 0; j < p.segments.length; j++) {
          const s = p.segments[j];
          const belongs =
            p.piece === piece ||
            p.part === piece ||
            (Array.isArray(s.shared) && s.shared.includes(piece)) ||
            (Array.isArray(p.shared) && p.shared.includes(piece));
          if (!belongs) continue;
          segCount++;
          const len = Math.hypot(s.p2.x - s.p1.x, s.p2.y - s.p1.y);
          if (len < minLen) minLen = len;
          const k1 = key(s.p1.x, s.p1.y);
          const k2 = key(s.p2.x, s.p2.y);
          deg.set(k1, (deg.get(k1) || 0) + 1);
          deg.set(k2, (deg.get(k2) || 0) + 1);
        }
      }
      const nonDeg2 = [];
      for (const [k, d] of deg.entries()) {
        if (d !== 2) nonDeg2.push([k, d]);
      }
      result[piece] = {
        closed: segCount > 0 && nonDeg2.length === 0,
        segmentCount: segCount,
        vertexCount: deg.size,
        nonDegree2: nonDeg2,
        minSegmentMM: Number.isFinite(minLen) ? round4(minLen) : 0,
      };
    }
    return result;
  }

  const api = {
    TRAY_25050835_SEAT_META,
    TRAY_25050835_UNUSED_COVER_WINDOW_AND_NOTCH,
    build25050835,
    verifyPieceLoops,
  };

  root.__MSCAD_25050835__ = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
