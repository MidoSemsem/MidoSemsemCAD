import {
  ArcSeg,
  ComputedDieLine,
  DieLineParams,
  GeometrySegment,
  LinearDimension,
  Point,
  PolyPath,
} from '../../../types/dieline';
import { BoxGeometryRegistry } from '../boxRegistry';
import { buildImportedTemplate, lastImportedPlacementRefusal } from '../../imported/importedTemplate';
import { lastPlacementFamilyRefusals } from '../../imported/familyLayer';
import { DEG2RAD, DieLineContext, associativeStretch, fmtCm, line, pt, roundHalf } from '../sharedContext';

export function buildCustomImportedDieLine(_ctx: DieLineContext, raw: DieLineParams): ComputedDieLine {
  if (!raw.customImported || raw.customImported.basePaths.length === 0) {
    throw new Error('custom-imported requires non-empty customImported.basePaths');
  }
    const ci = raw.customImported;
    // A drawing whose family was not recognised is not opened as parametric. Scaling a fixed polygon is not a rebuild:
    // it moves every panel by the same factor and produces a drawing nobody checked, which is the defect Mido reported
    // on 2026-12-14. An explicit null is the matcher's refusal; an absent field is an older project and keeps its
    // behaviour, so nothing already saved changes meaning.
    if (ci.familyMatch === null) {
      throw new Error(
        'imported drawing: no family was recognised in this file, so it is not opened as parametric. ' +
          'Changing A, B or H would stretch the drawing instead of rebuilding it. Open it read-only, or add the family.'
      );
    }
    // THE IMPORTED TEMPLATE (main, 2026-12-18 04:06): when the raw net is carried, the drawing is rebuilt from A, B and
    // H through the family layer - the family placed from his band structure and confirmed by his extent, the family's
    // corner dropped by name, his corner placed. That is a rebuild, not a stretch, so the refusal below does not apply.
    //
    // IT IS COMPUTED HERE AND USED BELOW, NOT RETURNED FROM HERE (2026-12-18 11:56). The first version of this returned
    // early with `resolved: {}`, and an empty resolved crashed the app on 4C-Straight: closureValidator.ts:2295 reads
    // `r.dustPanelIndices.map(...)` and `resolved` is where every handler puts the panel indices, so an imported net
    // reached the closure validator with no roles and the page went white. A rebuild must flow through the handler's own
    // tail - panels, dimensions, resolved - like every other drawing, so the only thing this changes is which paths the
    // tail draws.
    const templateNet = (() => {
      if (!Array.isArray((ci as any).rawPaths) || !(ci as any).rawPaths.length || !(ci as any).templateDrawn) return null;
      try {
        return buildImportedTemplate((ci as any).rawPaths, { L: raw.A, W: raw.B, H: raw.H, baseL: (ci as any).baseA, baseW: (ci as any).baseB, baseH: (ci as any).baseH }, (ci as any).templateDrawn, (ci as any).templateKnown ?? null, { ...((ci as any).templateFamilyParams ?? {}), ...((ci as any).templateHeightRule && (ci as any).templateHeightRule !== 'ph1' ? { raisedBackHeightRule: (ci as any).templateHeightRule } : {}) });
      } catch {
        return null;
      }
    })();
    // A CHANGE THE DRAWING CANNOT FOLLOW IS REFUSED, NOT FOLLOWED BY HALF (main, 2026-12-14 11:57). Scaling a fixed
    // polygon is not a rebuild: on raised-back a 489 mm envelope came back at 244.5 mm after an A change and on engview-c
    // 471 came back at 235.5 - a die at half size, which is the defect that costs money. Until the net can be rebuilt
    // from A, B and H, an imported drawing asked for any size but its own is refused with the reason, and the screen
    // keeps the last drawing that could be made. A size equal to its own passes through untouched, so opening a file
    // still draws it.
    {
      const ownA = Math.max(1, ci.baseA || ci.baseBounds.width);
      const ownB = Math.max(1, ci.baseB || ci.baseBounds.width);
      const ownH = Math.max(1, ci.baseH || ci.baseBounds.height);
      const moved = [
        ['A', raw.A, ownA],
        ['B', raw.B, ownB],
        ['H', raw.H, ownH],
      ].filter(([, now, own]) => Math.abs(Number(now) - Number(own)) > 0.01);
      if (moved.length > 0 && !templateNet) {
        const which = moved.map(([k, now, own]) => `${k} ${Number(own).toFixed(2)} to ${Number(now).toFixed(2)}`).join(', ');
        // A FAMILY THAT REFUSES THE SIZE SPEAKS HERE (main, 2026-12-19 00:15): the gusset tray refuses an H shorter than
        // the lip it wraps, and that sentence is more useful than "cannot be followed". It is read from the placement,
        // which is the same reason the panel shows for an entry that does not place.
        const why = (() => {
          try {
            const fam = lastPlacementFamilyRefusals();
            if (fam && fam.length) return fam[0];
            return lastImportedPlacementRefusal();
          } catch { return null; }
        })();
        // THE FAMILY'S OWN REASON LEADS (main, 2026-12-19 00:15). The screen banner opens with the sentence he can act
        // on - the lip is 20.00 mm, so make H taller or the lip smaller - and the mechanical statement follows it. The
        // other order put the reason second, after a sentence about our internals.
        throw new Error(
          (why ? `${why} ` : `imported drawing: ${which} cannot be followed. `) +
            `This build cannot rebuild the net from A, B and H to the size asked for, and ` +
            'stretching the drawing is not a rebuild - it moves every panel by the same factor and makes a die nobody ' +
            `checked. The drawing stays at its own size: A ${ownA.toFixed(2)}, B ${ownB.toFixed(2)}, H ${ownH.toFixed(2)} mm.`
        );
      }
    }
    // A project written by the reader carries the file's own segments. They are drawn as they were read, so what
    // the studio shows is what the reader showed, not a second reading of the same file. Panel-wise editing needs
    // a structure diagnosis of that same drawing, which is only made for an import, so an exact drawing scales.
    const exact = Array.isArray(ci.sourcePaths) && ci.sourcePaths.length > 0 ? ci.sourcePaths : null;
    // THE ASSOCIATIVE STRETCH IS NOT CALLED ANY MORE, and this is deliberate (parent's decision, 2026-12-14 09:30).
    // `applyAssociativeStretch` moved only the panels the structure classified as A panels and B panels, with guards, and
    // left every other zone where it was - a net where the front opening and the middle move and the rest does not. That
    // is the one state nobody can see, and it is worse than a refusal. An import now gets one of three WHOLE states:
    //   a recognised family          -> rebuild the whole net from A, B and H;
    //   an unrecognised one with a parameter table -> whole-net rebuild from the table's own numbers;
    //   neither                      -> parameters locked, the file stays at its own size, and the screen says so.
    // The function itself stays in cadImport.ts, unreferenced, with this note at its head.
    const baseA = Math.max(1, ci.baseA || ci.baseBounds.width);
    const baseH = Math.max(1, ci.baseH || ci.baseBounds.height);
    const targetA = Math.max(1, raw.A);
    const targetH = Math.max(1, raw.H);
    const sx = targetA / baseA;
    const sy = ci.uniformScale ? sx : targetH / baseH;
    const ox = ci.baseBounds.minX;
    const oy = ci.baseBounds.minY;
    const scalePt = (p: Point): Point => pt((p.x - ox) * sx, (p.y - oy) * sy);

    // A PLACED TEMPLATE IS THE PROJECT'S GEOMETRY (main, 2026-12-18 12:37, his 12.5). The imported design must be
    // reconstructed in our own geometry and must not be a frozen copy of the file's geometry - and a project whose
    // geometry is his raw paths is exactly that frozen copy. So when the template placed, OUR net is what the project
    // draws, validates and exports. His paths stay in `ci.sourcePaths`, untouched, as the SOURCE REFERENCE layer: that is
    // what 12.4 compares against by coordinates and what 12.8's diagnostics name as coming from the file. Nothing is
    // thrown away; what changes is which of the two is the project.
    //
    // A file the template could NOT place is untouched by this: templateNet is null, so exact still wins and the drawing
    // is his, read as read - and if it then trips the duplicate banner that is correct and it stays.
    //
    // Measured before the change on 4C-Straight: with exact winning, the project carried his 44 paths and the validator
    // reported his four cut-over-cut pairs ("box path 20 and box path 39 are the same straight line" and three more),
    // refusing export. Our net measures 0 duplicate-line findings by the same rule.
    const referencePaths: PolyPath[] | null = exact;
    const templatePaths: PolyPath[] | null = templateNet ? (templateNet.paths as PolyPath[]) : null;
    void referencePaths;
    const scaledPaths: PolyPath[] = templatePaths ?? (exact ?? ci.basePaths).map((poly) => {
      const segs: GeometrySegment[] = [];
      for (const seg of poly.segments) {
        if (seg.kind === 'line') {
          segs.push(line(seg.type, scalePt(seg.p1), scalePt(seg.p2)));
        } else if (Math.abs(sx - sy) < 1e-4) {
          const c = scalePt(pt(seg.cx, seg.cy));
          segs.push({
            kind: 'arc',
            type: seg.type,
            cx: c.x,
            cy: c.y,
            r: seg.r * sx,
            startAngleDeg: seg.startAngleDeg,
            endAngleDeg: seg.endAngleDeg,
            ccw: seg.ccw,
            p1: scalePt(seg.p1),
            p2: scalePt(seg.p2),
          });
        } else {
          let span = seg.ccw
            ? seg.endAngleDeg - seg.startAngleDeg
            : seg.startAngleDeg - seg.endAngleDeg;
          while (span <= 0) span += 360;
          const steps = 24;
          const dirSign = seg.ccw ? 1 : -1;
          for (let k = 0; k < steps; k++) {
            const a0 = (seg.startAngleDeg + dirSign * (span * k) / steps) * DEG2RAD;
            const a1 = (seg.startAngleDeg + dirSign * (span * (k + 1)) / steps) * DEG2RAD;
            const p0 = scalePt(pt(seg.cx + seg.r * Math.cos(a0), seg.cy + seg.r * Math.sin(a0)));
            const p1 = scalePt(pt(seg.cx + seg.r * Math.cos(a1), seg.cy + seg.r * Math.sin(a1)));
            segs.push(line(seg.type, p0, p1));
          }
        }
      }
      return {
        type: poly.type,
        closed: poly.closed,
        segments: segs,
      };
    });

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const expandP = (p: Point) => {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    };
    const angleInSweepCI = (deg: number, seg: ArcSeg): boolean => {
      let span = seg.ccw
        ? seg.endAngleDeg - seg.startAngleDeg
        : seg.startAngleDeg - seg.endAngleDeg;
      while (span < 0) span += 360;
      if (span >= 359.99) return true;
      const rawRel = seg.ccw ? deg - seg.startAngleDeg : seg.startAngleDeg - deg;
      const rel = ((rawRel % 360) + 360) % 360;
      return rel <= span + 1e-6;
    };
    for (const poly of scaledPaths) {
      for (const seg of poly.segments) {
        expandP(seg.p1);
        expandP(seg.p2);
        if (seg.kind === 'arc') {
          if (angleInSweepCI(0, seg)) expandP(pt(seg.cx + seg.r, seg.cy));
          if (angleInSweepCI(90, seg)) expandP(pt(seg.cx, seg.cy + seg.r));
          if (angleInSweepCI(180, seg)) expandP(pt(seg.cx - seg.r, seg.cy));
          if (angleInSweepCI(270, seg)) expandP(pt(seg.cx, seg.cy - seg.r));
        }
      }
    }
    if (!Number.isFinite(minX)) {
      minX = 0;
      minY = 0;
      maxX = targetA;
      maxY = targetH;
    }
    const totalWidth = maxX - minX;
    const totalHeight = maxY - minY;
    const ciDims: LinearDimension[] = [
      {
        p1: pt(minX, maxY),
        p2: pt(maxX, maxY),
        offset: 18,
        orientation: 'horizontal',
        textOrientation: 'horizontal',
        label: `Overall ${totalWidth.toFixed(2)} mm`,
      },
      {
        p1: pt(minX, minY),
        p2: pt(minX, maxY),
        offset: -18,
        orientation: 'vertical',
        textOrientation: 'vertical',
        label: `Overall ${totalHeight.toFixed(2)} mm`,
      },
    ];
    return {
      resolved: {
        PH: raw.PH,
        DFH: raw.DFH,
        // Catalogue default, cited in sharedContext.ts 322; it used to arrive undefined and be defaulted silently there.
        trayWallLockMargin: 20,
        maxDFH: null,
        lidOnP2P4: false,
        TER: raw.TER,
        SLL: raw.SLL,
        Ext: raw.Ext,
        VAP: raw.crashRightVAP,
        snapLockStyle: raw.snapLockStyle,
        snapExt: raw.snapLockExt,
        snapTongueW: raw.snapTongueWidth,
        snapHookDrop: raw.snapHookDrop,
        snapTotalDrop: raw.B * 0.5 + raw.snapLockExt,
        basicTopClosure: raw.basicTopClosure,
        basicBottomClosure: raw.basicBottomClosure,
        rscFlapH: raw.FH,
        SW: raw.SW,
        basicFlapStep: raw.basicFlapStep,
        TFH: raw.TFH,
        carryHandleGableH: raw.carryHandleGableH,
        trayFH: raw.H,
        trayFPH: raw.trayFPH,
        trayLCI: raw.trayLCI,
        trayCT2: Math.max(2, raw.trayFPH - raw.DxT - raw.trayLCI),
        trayTPH: raw.H,
        trayLW: raw.B,
        trayCornerLocks: false,
        trayTwoWalls: false,
        trayFourWalls: false,
        trayTwoPieceStyle: raw.trayTwoPieceStyle,
        trayWallLockCount: raw.trayWallLockCount,
        trayWallLockCountB: raw.trayWallLockCountB,
        trayWallTabHeight: raw.trayWallTabHeight,
        trayWallTabTaper: raw.trayWallTabTaper,
        trayWallTabWidth: raw.trayWallTabWidth,
        DC: 0,
        trayLidDelta: 0,
        trayLidH: raw.H,
        DxT2: raw.DxT2,
        DyT2: raw.DyT2,
        trayDxFB2: raw.trayDxFB2,
        trayFrontDoubleWall: false,
        trayMailerWallScope: raw.trayMailerWallScope,
        trayMailerLidStyle: raw.trayMailerLidStyle,
        trayMailerFlapLen: raw.trayMailerFlapLen,
        trayMailerFlapGap: 0,
        trayMailerLidW: raw.A,
        trayMailerLidB: raw.B,
        trayMailerSideFlapW: raw.trayMailerSideFlapW,
        trayMailerClosingFlapH: raw.trayMailerClosingFlapH,
        bagC: raw.B * 0.5,
        bagY: Math.max(0, raw.H - raw.B * 0.5),
        PW1: raw.PW1,
        bagGL: raw.bagGL,
        bagDist: raw.bagDist,
        bagHHO: 0,
        bagVHO: 0,
        TCR: raw.TCR,
        thumbSideLabel: 'Imported CAD Vector',
        mirrorHorizontally: false,
        showTuckLock: false,
        tuckLockStyle: raw.tuckLockStyle,
        tuckLockWidth: raw.tuckLockWidth,
        TTH: raw.TTH ?? 11.5,
        TCR2: raw.TCR2 ?? 6,
        hangerSupported: false,
        hangerStyle: raw.hangerStyle ?? 'euro',
        hangerHeight: raw.hangerHeight,
        hangerCornerR: raw.hangerCornerR,
        hangerSideLabel: 'Imported CAD',
        singleKnifeDustSeam: false,
        snap45Corners: false,
        snap45Size: 0,
        trayBaseOverhang: 0,
        lidWingBottomTaper: raw.lidWingBottomTaper ?? 10,
        lidWingTopTaper: raw.lidWingTopTaper ?? 5,
        friesGussetD: raw.friesGussetD ?? 40,
        friesCamberE: raw.friesCamberE ?? 15,
        cupCount: raw.cupCount ?? 2,
        cupDiameter: raw.cupDiameter ?? 75,
        cupTabCount: raw.cupTabCount ?? 8,
        cupTabLength: raw.cupTabLength ?? 8,
        cupCellSpacing: raw.cupCellSpacing ?? 20,
        isCustomImported: true,
        P1: targetA,
        P2: Math.max(18, raw.B),
        P3: targetA,
        P4: Math.max(10, raw.B - raw.GLC),
        lidPanelIndex: 0,
        botLidPanelIndex: 0,
        dustPanelIndices: [1, 3],
        openPanelIndex: 2,
      },
      panels: [
        {
          index: 0,
          label: `${ci.fileName} (${ci.format.toUpperCase()})`,
          role: 'open',
          x0: minX,
          x1: maxX,
          width: totalWidth,
        },
      ],
      paths: scaledPaths,
      dimensions: ciDims,
      angles: [],
      bounds: { minX, minY, maxX, maxY, width: totalWidth, height: totalHeight },
      warnings: [],
    };
}

export function registerCustomImportedHandlers(registry: BoxGeometryRegistry<DieLineContext>): void {
  registry.register(
    'custom-imported',
    { family: 'imported', label: 'Custom Imported CAD Vector' },
    buildCustomImportedDieLine
  );
}
