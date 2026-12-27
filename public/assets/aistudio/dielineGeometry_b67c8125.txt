import {
  BoundingBox,
  BoxType,
  ComputedDieLine,
  DieLineParams,
  Point,
  PolyPath,
} from '../types/dieline';
import { tongueHeight } from './geometry/receivingLock';
import { BOX_GEOMETRY_REGISTRY } from './geometry/handlers';
import { verifyDieLineGeometry } from './geometry/geometryVerifier';
import { calibrateVerificationAgainstReference } from './geometry/referenceCalibration';
// import { normaliseToBlankOrigin } from './geometry/blankOrigin'; // parked 13:53, see computeDieLine
import { createDieLineContext, DEG2RAD, DEFAULT_PARAMS, DieLineContext, measurePathsBounds } from './geometry/sharedContext';
import { applyCreaseCutback, DEFAULT_CREASE_CUTBACK_MM } from './creaseCutback';
import { applyCutStopAtCrease, DEFAULT_CUT_STOP_MM } from './cutStopAtCrease';
import { bridgePaths, applyNicks } from './knifeBreaks';
import { cutsLikeKnife, foldsLikeCrease } from './segmentRules';
import { isFoldFreeFamily } from '../config/familyTraits';
import { lockStatementFor } from './geometry/lockStatements';
import type { DieLinePart } from '../types/dieline';
import { planDivider } from './geometry/divider';
import { planConcertina } from './geometry/concertina';

export {
  ALL_TUCK_LOCK_STYLES,
  DEFAULT_PARAMS,
  ceilHalfMM,
  fmtCm,
  getCompatibleTuckLocks,
  isCorrugatedStyle,
  roundHalf,
  supportsCorrugated,
} from './geometry/sharedContext';

export { BOX_GEOMETRY_REGISTRY, BURGER_STYLE_REGISTRY } from './geometry/handlers';
export { BoxGeometryRegistry } from './geometry/boxRegistry';
export type { BoxGeometryBuilder, BoxGeometryFamily, BoxRegistryEntry } from './geometry/boxRegistry';
export { verifyDieLineGeometry } from './geometry/geometryVerifier';

export function listRegisteredBoxTypes() {
  return BOX_GEOMETRY_REGISTRY.list();
}

export function getRegisteredBoxBuilder(boxType: BoxType) {
  return BOX_GEOMETRY_REGISTRY.get(boxType);
}

/**
 * Modular Registry-Based Die-Line Geometry Engine.
 * Dispatches cleanly to each box type's isolated registration handler in BOX_GEOMETRY_REGISTRY,
 * then executes the post-computation geometry verification suite automatically.
 */
/**
 * Which drawing a verification report is calibrated against. A box type is one drawing: the two burger types built
 * from his files are types of their own, so their key is their own id and no closure style can inherit their counts.
 */
export function referenceCalibrationKey(raw: DieLineParams, _result: ComputedDieLine): string {
  return raw.boxType;
}

// A FAMILY THAT HAS BEEN TAKEN OUT OF THE PROGRAM (2026-12-22). Mido cancelled the wave-edge box in his own words -
// "الغي الموجة خالص" - so it is not in the catalogue any more. An old project that still carries the id must not open as
// an empty canvas and must not quietly become a different box: it says what happened and draws nothing. The geometry is
// kept, unregistered, so the drawing can be restored if he ever asks for it back.
const REMOVED_FAMILIES: Record<string, string> = {
  'burger-wave-edge':
    'The Burger Box, Wave Edge has been removed from the program. Mido cancelled it on 22 December 2026: the wave he drew ' +
    'carries a 2.54 mm sliver between two cut rules at every size (measured at A 90, 100, 110, 120, 130 and 150 - the ' +
    'number never moves), and a 3 mm sliver on an 18 mm dieboard cannot be had without drawing a different wave. Nothing ' +
    'is drawn for this type now. Choose another box type; if you need this one back, tell us and it will be restored.',
};

export function computeDieLine(rawIn: DieLineParams): ComputedDieLine {
  // A FAMILY THAT DOES NOT STATE A PARAMETER GETS THE HOUSE DEFAULT, NOT undefined (main, 2026-12-26). A caller that
  // passes a family's own defaultParams and nothing else - which is what the catalogue does - left TERAuto, SLO, TER and
  // every other unstated key absent, and an absent key is NaN the moment arithmetic touches it. This is the merge the
  // check below has been describing since 2026-12-17; it is applied here, once, at the one door every family comes
  // through, instead of in each caller. Every family that states a key still wins over the default.
  const raw: DieLineParams = { ...(DEFAULT_PARAMS as any), ...(rawIn as any) };
  const removed = REMOVED_FAMILIES[String(raw.boxType)];
  if (removed) throw new Error(removed);
  let result: ComputedDieLine;
  if (raw.boxType === 'custom-imported' && raw.customImported && raw.customImported.basePaths.length > 0) {
    result = BOX_GEOMETRY_REGISTRY.dispatch('custom-imported', null as unknown as DieLineContext, raw);
  } else {
    const ctx = createDieLineContext(raw);
    result = BOX_GEOMETRY_REGISTRY.dispatch(raw.boxType, ctx, raw);
    // The lock halves the drawing declared while emitting them. Attached here rather than inside each family's
    // result literal: families build their own ComputedDieLine, and one of them missing the field would read as
    // "declares no locks" - a worse finding than the truth (addendum 307).
    // MEASURED LAST, NOT FIRST (2026-12-15). A family that emits a feature after it calls finalizeResult used to leave
    // that feature out of bounds - crash-lock's tuck lock made the drawing 3.00 mm taller than the blank size it
    // reported, and the PDF page boxes and DXF extents are built from that number. Whatever order a family emitted in,
    // the drawing that exists at the end is the one measured here.
    result.bounds = measurePathsBounds(result.paths);
    // DIVIDER COMPONENT (C-122, 2026-12-16). Attached to the box and derived from it, so a change of size moves the
    // divider with it; refused with its reason when the box cannot take one. A and B are the box's inside length and
    // width in our convention, H its inside height. The strips are emitted as separate parts beside the blank, the
    // same way the two-piece lid already places its second part.
    if (raw.dividerEnabled) {
      const dividerPlan = planDivider(
        raw,
        { insideL: raw.A, insideW: raw.B, height: raw.H, d: raw.d },
        { x: result.bounds.maxX, y: result.bounds.minY },
        Math.max(8, Math.round(3 * raw.d + 6))
      );
      if ('refusal' in dividerPlan) throw new Error(dividerPlan.refusal);
      result.paths.push(...dividerPlan.paths.map((q) => ({ ...q, part: 'divider' as const })));
      result.bounds = measurePathsBounds(result.paths);
      (result as unknown as { dividerSummary?: string }).dividerSummary = dividerPlan.summary;
    }
    // CONCERTINA INSERT (C-123). Same attachment and the same box-derived sizing as the divider; the cells come from
    // folding a zigzag strip. Emitted after the divider so the two never share a position on the sheet.
    if (raw.concertinaEnabled) {
      const concertinaPlan = planConcertina(
        raw,
        { insideL: raw.A, insideW: raw.B, height: raw.H, d: raw.d },
        { x: result.bounds.maxX, y: result.bounds.minY },
        Math.max(8, Math.round(3 * raw.d + 6))
      );
      if ('refusal' in concertinaPlan) throw new Error(concertinaPlan.refusal);
      result.paths.push(...concertinaPlan.paths.map((q) => ({ ...q, part: 'concertina' as const })));
      result.bounds = measurePathsBounds(result.paths);
      (result as unknown as { concertinaSummary?: string }).concertinaSummary = concertinaPlan.summary;
    }
    // SECOND BLANKS ARE DECLARED BY THE FAMILY, NOT INFERRED BY THE CHECK (2026-12-22). Six families draw more than one
    // cut blank: a tray and its lid, a sleeve and its drawer, a cup body and its base disc, an insert's grid, a bag's
    // parts. The verifier's rule is already right - a part whose pieces all close and whose tag is not the default 'box'
    // is a multi-piece part and passes - but the engine never said which pieces those were, so every one of them read as
    // a second 'box' and every one of them was refused as a broken outline. Measured before this: sleeve-tray,
    // tray-4-with-lid, octagon-tray, paper-cup, grid-insert and paper-bag all failed outline-connectivity at their own
    // defaults. Classification only: not one coordinate is touched, and the largest cut piece keeps no tag because it is
    // the blank the rest of the drawing is about.
    {
      const SECOND_BLANK: Record<string, 'lid' | 'second-blank'> = {
        'tray-4-with-lid': 'lid',
        'octagon-tray': 'lid',
        'sleeve-tray': 'second-blank',
        'paper-cup': 'second-blank',
        'grid-insert': 'second-blank',
        'paper-bag': 'second-blank',
      };
      const tag = SECOND_BLANK[String(raw.boxType)];
      if (tag) {
        const cutIdx = result.paths.map((q, i) => (q.type === 'cut' ? i : -1)).filter((i) => i >= 0);
        if (cutIdx.length > 1) {
          // A PIECE, NOT A PATH (2026-12-22, corrected the same day). The first version of this declaration tagged every
          // cut path except the longest one, which split the outline itself: a cup's body is drawn as three cut paths (its
          // top arc, its left glue flap, its front edge), so two thirds of the body blank came out tagged 'second-blank'
          // while the remaining third stayed 'box'. The contact check reads the tag as the part a path belongs to, so it
          // then compared the body's own edges against each other and reported the blank touching itself. Measured at
          // their own defaults before this correction: paper-cup failed part-contact with 2 curved findings at
          // (269.4, 66.0) and (-236.4, -40.0), and sleeve-tray, tray-4-with-lid, octagon-tray and paper-bag each carried
          // 2 contact warnings - every one of them the same piece meeting itself. Pieces are what the tag is about, so the
          // paths are grouped into pieces by their shared endpoints first and only the pieces other than the longest are
          // tagged. No coordinate changes here, only which paths carry the name.
          const lengthOf = (i: number) => {
            let L = 0;
            for (const sg of result.paths[i].segments) {
              if (sg.kind === 'arc') { L += Math.abs((sg.endAngleDeg - sg.startAngleDeg) * Math.PI / 180) * sg.r; continue; }
              if (sg.p1 && sg.p2) L += Math.hypot(sg.p2.x - sg.p1.x, sg.p2.y - sg.p1.y);
            }
            return L;
          };
          // Union-find over cut paths, joined where two paths share an endpoint to 1/1000 mm. A path that closes on itself
          // joins its own two ends, which is correct: it is one piece either way.
          const parent = new Map<number, number>();
          const find = (a: number): number => {
            const p = parent.get(a);
            if (p === undefined || p === a) { parent.set(a, a); return a; }
            const r = find(p);
            parent.set(a, r);
            return r;
          };
          const union = (a: number, b: number) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
          for (const i of cutIdx) parent.set(i, i);
          const endKey = (x: number, y: number) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
          const firstAtEnd = new Map<string, number>();
          for (const i of cutIdx) {
            for (const sg of result.paths[i].segments) {
              for (const q of [sg.p1, sg.p2]) {
                if (!q) continue;
                const k = endKey(q.x, q.y);
                const prev = firstAtEnd.get(k);
                if (prev === undefined) firstAtEnd.set(k, i);
                else union(prev, i);
              }
            }
          }
          const pieceLength = new Map<number, number>();
          for (const i of cutIdx) { const r = find(i); pieceLength.set(r, (pieceLength.get(r) ?? 0) + lengthOf(i)); }
          // THE OUTLINE IS THE LONGEST PIECE, so that is the one left untagged: the verifier measures the outline by the
          // length of its segments, not by the area it encloses, and the two disagree on a cup's curved blank and on a
          // tray whose lid is wide but short. Matching the verifier's own measure here keeps the declaration and the
          // check talking about the same piece.
          let mainRoot = find(cutIdx[0]);
          for (const r of pieceLength.keys()) if ((pieceLength.get(r) ?? 0) > (pieceLength.get(mainRoot) ?? 0)) mainRoot = r;
          for (const i of cutIdx) if (find(i) !== mainRoot) result.paths[i] = { ...result.paths[i], part: tag };
        }
      }
    }
    // A CUT PIECE INSIDE THE BLANK IS A FEATURE, AND ITS OWN TOPOLOGY SAYS WHICH (main, 2026-12-22).
    // The cause of type A, stated: no handler declares its cut pieces. They emit raw `paths` and the engine used to
    // patch two families BY NAME - tray-hinged-slit -> 'lock', burger-clamshell-lock -> 'slot' - with a size test
    // (`segments <= 2`) on the second one. Anything outside those two names, and any piece inside them that the
    // name-specific grouping missed (a piece that lands outside the blank, or one with three segments), left the engine
    // undeclared, and the outline check counted it as a piece nobody owns and refused the family.
    // The rule below has no family name and no size in it. Cut paths are grouped into pieces by shared endpoints; the
    // piece carrying the most cut length is the outline and keeps no feature; every other piece that lies entirely
    // INSIDE the outline's bounding box is a feature of the blank, named by its own shape:
    //   closed                     -> 'opening'  (a window or a hole in the board)
    //   open, 1 or 2 segments      -> 'slot'     (a straight nick or slit)
    //   open, 3 or more segments   -> 'lock'     (an ear or tongue that hooks into a receiving slit)
    // A piece that is not inside the outline's bounding box is deliberately NOT declared: it is geometry the builder
    // put outside the blank, and the outline check must keep refusing it. Declaring it would hide a real defect.
    {
      const cutIdx = result.paths.map((q, i) => (q.type === 'cut' ? i : -1)).filter((i) => i >= 0);
      if (cutIdx.length > 1) {
        const parent = new Map<number, number>();
        const find = (a: number): number => {
          const q = parent.get(a);
          if (q === undefined || q === a) { parent.set(a, a); return a; }
          const r = find(q);
          parent.set(a, r);
          return r;
        };
        const union = (a: number, b: number) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
        for (const i of cutIdx) parent.set(i, i);
        const endKey = (x: number, y: number) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
        const firstAtEnd = new Map<string, number>();
        const lengthOf = (i: number) => {
          let L = 0;
          for (const sg of result.paths[i].segments) {
            if (sg.kind === 'arc') { L += Math.abs((sg.endAngleDeg - sg.startAngleDeg) * Math.PI / 180) * sg.r; continue; }
            if (sg.p1 && sg.p2) L += Math.hypot(sg.p2.x - sg.p1.x, sg.p2.y - sg.p1.y);
          }
          return L;
        };
        for (const i of cutIdx) {
          for (const sg of result.paths[i].segments) {
            for (const q of [sg.p1, sg.p2]) {
              if (!q) continue;
              const k = endKey(q.x, q.y);
              const prev = firstAtEnd.get(k);
              if (prev === undefined) firstAtEnd.set(k, i);
              else union(prev, i);
            }
          }
        }
        const pieceLength = new Map<number, number>();
        for (const i of cutIdx) { const r = find(i); pieceLength.set(r, (pieceLength.get(r) ?? 0) + lengthOf(i)); }
        // THE OUTLINE IS THE LONGEST PIECE, so that is the one left untagged: the verifier measures the outline by the
        // length of its segments, not by the area it encloses, and the two disagree on a cup's curved blank and on a
        // tray whose lid is wide but short. Matching the verifier's own measure here keeps the declaration and the
        // check talking about the same piece.
        let mainRoot = find(cutIdx[0]);
        for (const r of pieceLength.keys()) if ((pieceLength.get(r) ?? 0) > (pieceLength.get(mainRoot) ?? 0)) mainRoot = r;
        // The outline's bounding box, measured from its own points.
        let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
        for (const i of cutIdx) {
          if (find(i) !== mainRoot) continue;
          for (const sg of result.paths[i].segments) for (const q of [sg.p1, sg.p2]) {
            if (!q) continue;
            bx0 = Math.min(bx0, q.x); bx1 = Math.max(bx1, q.x);
            by0 = Math.min(by0, q.y); by1 = Math.max(by1, q.y);
          }
        }
        const EPS = 0.001;
        const pieces = new Map<number, number[]>();
        for (const i of cutIdx) {
          if (find(i) === mainRoot) continue;
          const r = find(i);
          const list = pieces.get(r) ?? [];
          list.push(i);
          pieces.set(r, list);
        }
        for (const list of pieces.values()) {
          let inside = true, closed = true, segments = 0;
          for (const i of list) {
            const path = result.paths[i];
            if (path.part && path.part !== 'box') inside = false; // a declared second blank is not a feature of this one
            segments += path.segments.length;
            const first = path.segments[0];
            const last = path.segments[path.segments.length - 1];
            const a = first?.p1, b = last?.p2;
            if (!a || !b || endKey(a.x, a.y) !== endKey(b.x, b.y)) closed = false;
            for (const sg of path.segments) for (const q of [sg.p1, sg.p2]) {
              if (!q) continue;
              if (q.x < bx0 - EPS || q.x > bx1 + EPS || q.y < by0 - EPS || q.y > by1 + EPS) inside = false;
            }
          }
          if (!inside) continue;
          const feature = closed ? 'opening' : segments <= 2 ? 'slot' : 'lock';
          for (const i of list) result.paths[i] = { ...result.paths[i], feature };
        }
      }
    }
    if (ctx.lockPairs.length > 0) result.lockPairs = ctx.lockPairs;
    // A family that declares no halves says what closes it instead, in one of two statements, so criterion 3 reads a
    // declared gap or a declared absence rather than silence (lockStatements.ts).
    else {
      const statement = lockStatementFor(raw as unknown as Record<string, unknown>);
      if (statement) result.lockStatement = statement;
    }
    result.resolved = {
      ...result.resolved,
      burgerRimFlare: result.resolved.burgerRimFlare ?? ctx.runtimeMeta.burgerRimFlare,
      burgerAlpha1Deg: result.resolved.burgerAlpha1Deg ?? ctx.runtimeMeta.burgerAlpha1Deg,
      burgerAlpha2Deg: result.resolved.burgerAlpha2Deg ?? ctx.runtimeMeta.burgerAlpha2Deg,
      burgerHingeX: result.resolved.burgerHingeX ?? ctx.runtimeMeta.burgerHingeX,
      burgerTongueSlitDepth: result.resolved.burgerTongueSlitDepth ?? ctx.runtimeMeta.burgerTongueSlitDepth,
      burgerTongueBarb: result.resolved.burgerTongueBarb ?? ctx.runtimeMeta.burgerTongueBarb,
      hasSideGlueFlap: result.resolved.hasSideGlueFlap ?? ctx.runtimeMeta.hasSideGlueFlap,
      sideGlueMarkCount:
        result.resolved.sideGlueMarkCount !== undefined
          ? result.resolved.sideGlueMarkCount
          : ctx.runtimeMeta.sideGlueMarkCount,
      glueMarkReport: result.resolved.glueMarkReport ?? ctx.runtimeMeta.glueMarkReport,
      heelGlueMarks: result.resolved.heelGlueMarks ?? ctx.runtimeMeta.heelGlueMarks,
      usedParams: result.resolved.usedParams ?? ctx.runtimeMeta.usedParams,
      clampedParams: result.resolved.clampedParams ?? ctx.runtimeMeta.clampedParams,
      fieldNotes: result.resolved.fieldNotes ?? ctx.runtimeMeta.fieldNotes,
    };
    // Named crossings a family's own source drawing produces, carried from the handler that draws them.
    const exp = (ctx.runtimeMeta as unknown as Record<string, unknown>).expectedCreaseEndsOnCut;
    if (Array.isArray(exp) && exp.length > 0) {
      (result as unknown as Record<string, unknown>).expectedCreaseEndsOnCut = exp;
    }
    const expOpen = (ctx.runtimeMeta as unknown as Record<string, unknown>).expectedOpenCreaseEnds;
    if (Array.isArray(expOpen) && expOpen.length > 0) {
      (result as unknown as Record<string, unknown>).expectedOpenCreaseEnds = expOpen;
    }
  }
  // ONE ORIGIN, defined once (main, 2026-12-14 13:48): every drawing's datum is the lower-left corner of its own blank, so the
  // renderer, the exporter and every check read the same numbers as his file does. Applied before verification, so a finding's
  // x and y are in the same frame as the drawing it is about.
  //
  // PARKED 2026-12-14 13:53: the call is switched off until the four checks it moves have been brought over to his coordinates.
  // Measured with it on, on the raised-back at A 300 B 200 H 40 d 0.5: every one of his sixteen vertical lines and fifteen of his
  // sixteen horizontal lines match to 0.00 mm, with one horizontal line of his at y 336.00 absent from ours. With it on these
  // four fail, and each needs its own answer rather than a widened tolerance: raisedBackFolds (expects the pre-normalisation x),
  // raisedBackCornerMatchesNet ("missing 20" corner pieces), raisedBackFoldPlan (raised back reads 40.00 above the floor, expected
  // 78.50) and geometryGate (the relief-gap 12 scenario). The fold-plan one is not an origin expectation and must be understood
  // before this is switched on again.
  // result = normaliseToBlankOrigin(result);
  // NO DRAWING CONTAINS A NON-FINITE VERTEX (2026-12-17). A NaN coordinate is not a shape: it survives every
  // comparison (NaN > x is false, NaN < x is false), it serialises to null, and it silently shrinks the measured
  // extent, so a blank with 239 mm of it missing still looks like a blank. Measured cause of the day: a caller
  // that did not merge DEFAULT_PARAMS left optional crash terms undefined and the emitter produced NaN from them.
  // The check lives here, at the one place every family's drawing passes through, rather than in each caller.
  {
    // NAME THE VERTEX, NOT JUST THE COUNT (main, 2026-12-26): "the count alone tells me nothing, the name tells me
    // everything". Each bad vertex is reported as component[index] segment-kind end=value, so the reader can go
    // straight to the component that produced it instead of hunting through the family's geometry.
    const bad: string[] = [];
    const paths = (result.paths ?? []) as any[];
    for (let pi = 0; pi < paths.length; pi++) {
      const pth = paths[pi];
      const segs = (pth?.segments ?? []) as any[];
      for (let i = 0; i < segs.length; i++) {
        const sg = segs[i];
        for (const end of ['p1', 'p2'] as const) {
          const q = sg?.[end];
          if (!q) continue;
          if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) {
            const tags = Object.keys(pth ?? {})
              .filter((k) => k !== 'type' && k !== 'segments' && (typeof pth[k] === 'string' || typeof pth[k] === 'number'))
              .map((k) => `${k}=${String(pth[k])}`)
              .join(',');
            bad.push(`#${pi} ${pth?.type ?? 'path'}${tags ? `(${tags})` : ''}[${i}] ${sg?.kind ?? ''} ${end} = ${JSON.stringify(q)}`);
          }
        }
      }
    }
    if (bad.length > 0) {
      throw new Error(
        `the drawing contains ${bad.length} vertex/vertices with no finite coordinate: ${bad.slice(0, 40).join(' | ')}; a non-finite point is not a shape, so nothing is drawn`
      );
    }
  }
  // CUT STOP AT A CREASE — REMOVED FROM THE BUILD PATH (main, 2026-12-24, from Esko ArtiosCAD).
  // Proven material-neutral before removal with tools/_rasterArea.ts: identical covered intervals on every scanline in
  // all 29 families, area difference 0.000 mm2 (tolerance 0.01). The 2 mm stop was what CREATED the verifier's
  // warnings - breaks of 1.53 and 1.63 mm in crash-lock's piece boundaries, a 146 mm edge left unattached, the outline
  // split - and what split whole flaps into three (top-b140200 4410.0 + 2 x 432.2 instead of one 5274.4). The knife
  // reaches the crease; the crease is shortened instead, and only on the output copy (src/engine/outputCutback.ts).
  // applyCutStopAtCrease and DEFAULT_CUT_STOP_MM stay for a tool-layer caller that asks for the stop by name; nothing
  // in the build path calls them. Removed, not left dead.
  // CREASE CUTBACK (Esko E7, 0.05 mm): a crease that dies into a knife stops short of it. Applied here - after every
  // family's drawing is complete and BEFORE the verifier reads it - so the checks, the screen, the DXF and the PDF all
  // measure the geometry that will actually be cut. 0 turns the rule off and gives the old drawing back.
  // HIS FILE IS NOT OURS TO SHORTEN. An imported blank is drawn from the geometry the file carries, so the rule applies
  // to what we emit, not to what his file already states (2026-12-20). Imported drawings are left exactly as read.
  if (raw.boxType !== 'custom-imported') {
    const mm = raw.creaseCutbackMM ?? DEFAULT_CREASE_CUTBACK_MM;
    const cut = applyCreaseCutback((result.paths ?? []) as PolyPath[], mm);
    if (cut.shortened > 0 || cut.tooShort > 0) {
      result.paths = cut.paths;
      result.bounds = measurePathsBounds(result.paths);
      result.creaseCutback = { mm, shortened: cut.shortened, tooShort: cut.tooShort };
    }
  }
  // BRIDGES (EngView H1/H4, Esko E3): a drawing of their own. The knife is not touched - the bridge paths are added
  // beside it, so CUT and CREASE stay exactly what they were. Both numbers start at 0, which adds nothing at all.
  if (raw.boxType !== 'custom-imported') {
    const bw = raw.bridgeWidthMM ?? 0;
    const bs = raw.bridgeSpacingMM ?? 0;
    if (bw > 0 && bs > 0) {
      const br = bridgePaths((result.paths ?? []) as PolyPath[], bw, bs);
      if (br.paths.length) {
        result.paths.push(...br.paths);
        result.bridges = { widthMM: bw, spacingMM: bs, count: br.count, skipped: br.skipped };
      }
    }
  }
  // THE BLEED OUTLINE IS COMPUTED HERE, ONCE (2026-12-20). It used to exist only inside the canvas, so the drawing on
  // screen could show a bleed the exported file had no way to carry. Attached to the result, the canvas and the DXF
  // read the same rings and cannot disagree. Off when showBleed is off, and it never touches a knife or a crease.
  {
    const c = raw as unknown as Record<string, unknown> & { resolved?: { isCorrugated?: boolean } };
    if (raw.showBleed) {
      const mm =
        c.bleedAuto !== false
          ? (result as unknown as { resolved?: { isCorrugated?: boolean } }).resolved?.isCorrugated
            ? 5.0
            : 2.0
          : Math.max(0.5, Math.min(15, Number(raw.bleedOffsetMM ?? 2.0)));
      try {
        const rings = computeCleanOuterBleedRings(result, mm, !!raw.includeGlueInBleed, !!(raw as any).excludeBaseFromBleed, raw);
        if (rings.length) result.bleed = { mm, rings };
      } catch {
        // A bleed that cannot be built is a display and export detail, never a reason to fail a drawing.
      }
    }
  }
  result.verification = verifyDieLineGeometry(result, {
    noCrease: isFoldFreeFamily(raw.boxType),
    // Only the named places a family's own source drawing produces, carried on the result by the handler that draws
    // them. Absent, every crossing is a failure exactly as before.
    expectedCreaseEndsOnCut: (result as unknown as { expectedCreaseEndsOnCut?: Array<{ x: number; y: number; source: string }> })
      .expectedCreaseEndsOnCut,
    expectedOpenCreaseEnds: (result as unknown as { expectedOpenCreaseEnds?: Array<{ x: number; y: number; source: string }> })
      .expectedOpenCreaseEnds,
  });
  // A family whose own production drawing produces a class of finding has that class reported as a warning: the
  // drawing convention is talking, not a defect. Anything our drawing adds stays a stop. Ruling, 2026-12-10.
  // The key is the drawing, not the type: the burger family carries nine closures and two of them are his own
  // reference files, so a count measured on his side-slot drawing must not license the same finding in a hook-lock
  // box, and vice versa.
  // NICKS (Marbach M5, Esko E1) ARE APPLIED AFTER THE CHECKS, on purpose. A nick is a break in the knife by definition,
  // so the verifier would read every one of them as an open contour and the badge would go red on a correct die. The
  // checks describe the DESIGN; the nick is a die-making break the diemaker grinds. 0 cuts nothing at all.
  if (raw.boxType !== 'custom-imported') {
    const nw = raw.nickWidthMM ?? 0;
    const ns = raw.nickSpacingMM ?? 0;
    if (nw > 0 && ns > 0) {
      const nk = applyNicks((result.paths ?? []) as PolyPath[], nw, ns);
      if (nk.count > 0) {
        result.paths = nk.paths;
        result.nicks = { widthMM: nw, spacingMM: ns, count: nk.count, skipped: nk.skipped };
      }
    }
  }

  calibrateVerificationAgainstReference(result.verification, referenceCalibrationKey(raw, result));
  return result;
}

// =========================================================================
// CLEAN OUTER-ONLY SILHOUETTE & MERGED BLEED ENGINE (v4.0 Parity)
// Guarantees ONE clean exterior bleed outline (+offsetMM) per disjoint piece
// with ZERO internal lines crossing inside the box or overlapping slits.
// =========================================================================

function computeSignedArea2D(ring: Array<[number, number]>): number {
  let area = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += ring[i][0] * ring[j][1] - ring[j][0] * ring[i][1];
  }
  return area * 0.5;
}

function segIntersect2DBleed(
  a1: [number, number],
  a2: [number, number],
  b1: [number, number],
  b2: [number, number]
): { t: number; u: number; x: number; y: number } | null {
  const rX = a2[0] - a1[0];
  const rY = a2[1] - a1[1];
  const sX = b2[0] - b1[0];
  const sY = b2[1] - b1[1];
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-8) return null;
  const qpX = b1[0] - a1[0];
  const qpY = b1[1] - a1[1];
  const t = (qpX * sY - qpY * sX) / denom;
  const u = (qpX * rY - qpY * rX) / denom;
  if (t > 1e-4 && t < 1.0 - 1e-4 && u > 1e-4 && u < 1.0 - 1e-4) {
    return { t, u, x: a1[0] + t * rX, y: a1[1] + t * rY };
  }
  return null;
}

function pruneSelfIntersectionsOuterRing(ring: Array<[number, number]>): Array<[number, number]> {
  if (ring.length < 4) return ring;
  let pts: Array<[number, number]> = ring.map((p) => [p[0], p[1]]);
  for (let pass = 0; pass < 24; pass++) {
    let found = false;
    const n = pts.length;
    if (n < 4) break;
    for (let a = 0; a < n && !found; a++) {
      const aNext = (a + 1) % n;
      for (let b = a + 2; b < n; b++) {
        const bNext = (b + 1) % n;
        if (bNext === a) continue;
        const hit = segIntersect2DBleed(pts[a], pts[aNext], pts[b], pts[bNext]);
        if (hit) {
          const loop1: Array<[number, number]> = [[hit.x, hit.y]];
          for (let k = aNext; k !== bNext; k = (k + 1) % n) loop1.push(pts[k]);
          const loop2: Array<[number, number]> = [[hit.x, hit.y]];
          for (let k = bNext; k !== aNext; k = (k + 1) % n) loop2.push(pts[k]);
          const area1 = Math.abs(computeSignedArea2D(loop1));
          const area2 = Math.abs(computeSignedArea2D(loop2));
          pts = area1 >= area2 ? loop1 : loop2;
          found = true;
          break;
        }
      }
    }
    if (!found) break;
  }
  return pts;
}

function offsetClosedPolygonOutward(
  ring: Array<[number, number]>,
  offsetMM: number
): Array<[number, number]> {
  if (ring.length < 3 || offsetMM <= 0.05) return ring;
  const ccw: Array<[number, number]> =
    computeSignedArea2D(ring) < 0 ? [...ring].reverse() : [...ring];
  const clean: Array<[number, number]> = [];
  for (let i = 0; i < ccw.length; i++) {
    const prevP = clean.length > 0 ? clean[clean.length - 1] : ccw[ccw.length - 1];
    const dx = ccw[i][0] - prevP[0];
    const dy = ccw[i][1] - prevP[1];
    if (dx * dx + dy * dy > 1e-4) clean.push(ccw[i]);
  }
  const n = clean.length;
  if (n < 3) return clean;
  const out: Array<[number, number]> = [];
  const miterLimit = 2.6;
  for (let i = 0; i < n; i++) {
    const pPrev = clean[(i - 1 + n) % n];
    const pCur = clean[i];
    const pNext = clean[(i + 1) % n];
    const e1x = pCur[0] - pPrev[0];
    const e1y = pCur[1] - pPrev[1];
    const l1 = Math.hypot(e1x, e1y);
    const e2x = pNext[0] - pCur[0];
    const e2y = pNext[1] - pCur[1];
    const l2 = Math.hypot(e2x, e2y);
    if (l1 < 1e-6 || l2 < 1e-6) continue;

    const n1x = e1y / l1;
    const n1y = -e1x / l1;
    const n2x = e2y / l2;
    const n2y = -e2x / l2;
    const cross = (e1x / l1) * (e2y / l2) - (e1y / l1) * (e2x / l2);
    const bx = n1x + n2x;
    const by = n1y + n2y;
    const bLen = Math.hypot(bx, by);
    if (bLen < 1e-5) {
      out.push([pCur[0] + n1x * offsetMM, pCur[1] + n1y * offsetMM]);
      out.push([pCur[0] + n2x * offsetMM, pCur[1] + n2y * offsetMM]);
    } else {
      const ux = bx / bLen;
      const uy = by / bLen;
      const denom = ux * n1x + uy * n1y;
      let mDist = Math.abs(denom) > 0.1 ? offsetMM / denom : offsetMM * miterLimit;
      if (cross < 0 && mDist > offsetMM * miterLimit) {
        out.push([pCur[0] + n1x * offsetMM, pCur[1] + n1y * offsetMM]);
        out.push([pCur[0] + n2x * offsetMM, pCur[1] + n2y * offsetMM]);
      } else {
        if (Math.abs(mDist) > offsetMM * miterLimit) {
          mDist = (mDist >= 0 ? 1 : -1) * offsetMM * miterLimit;
        }
        out.push([pCur[0] + ux * mDist, pCur[1] + uy * mDist]);
      }
    }
  }
  return pruneSelfIntersectionsOuterRing(out);
}

function extractOuterBoundaryPolygon(
  cutSegs: Array<[[number, number], [number, number]]>,
  bounds: { minX: number; maxX: number; minY: number; maxY: number; width: number; height: number }
): Array<[number, number]> | null {
  if (cutSegs.length < 3) return null;
  const snapTol2 = 0.25 * 0.25;
  const verts: Array<{ x: number; y: number; adj: number[] }> = [];
  const findOrAddVert = (p: [number, number]): number => {
    for (let i = 0; i < verts.length; i++) {
      const dx = verts[i].x - p[0];
      const dy = verts[i].y - p[1];
      if (dx * dx + dy * dy <= snapTol2) return i;
    }
    verts.push({ x: p[0], y: p[1], adj: [] });
    return verts.length - 1;
  };
  const addUndirectedEdge = (u: number, v: number) => {
    if (u === v) return;
    if (verts[u].adj.includes(v)) return;
    verts[u].adj.push(v);
    verts[v].adj.push(u);
  };

  const rawPairs: Array<[number, number]> = [];
  for (let i = 0; i < cutSegs.length; i++) {
    const u0 = findOrAddVert(cutSegs[i][0]);
    const v0 = findOrAddVert(cutSegs[i][1]);
    if (u0 !== v0) rawPairs.push([u0, v0]);
  }

  const splitTol = 0.30;
  for (let i = 0; i < rawPairs.length; i++) {
    const [aIdx, bIdx] = rawPairs[i];
    const ax = verts[aIdx].x;
    const ay = verts[aIdx].y;
    const bx = verts[bIdx].x;
    const by = verts[bIdx].y;
    const abx = bx - ax;
    const aby = by - ay;
    const abLen2 = abx * abx + aby * aby;
    if (abLen2 < 1e-6) continue;
    const minX = Math.min(ax, bx) - splitTol;
    const maxX = Math.max(ax, bx) + splitTol;
    const minY = Math.min(ay, by) - splitTol;
    const maxY = Math.max(ay, by) + splitTol;
    const mids: Array<{ idx: number; t: number }> = [];
    for (let j = 0; j < verts.length; j++) {
      if (j === aIdx || j === bIdx) continue;
      const px = verts[j].x;
      const py = verts[j].y;
      if (px < minX || px > maxX || py < minY || py > maxY) continue;
      const t = ((px - ax) * abx + (py - ay) * aby) / abLen2;
      if (t <= 0.01 || t >= 0.99) continue;
      const projX = ax + t * abx;
      const projY = ay + t * aby;
      if ((px - projX) * (px - projX) + (py - projY) * (py - projY) <= splitTol * splitTol) {
        mids.push({ idx: j, t });
      }
    }
    if (mids.length === 0) {
      addUndirectedEdge(aIdx, bIdx);
    } else {
      mids.sort((m1, m2) => m1.t - m2.t);
      let curV = aIdx;
      for (const m of mids) {
        addUndirectedEdge(curV, m.idx);
        curV = m.idx;
      }
      addUndirectedEdge(curV, bIdx);
    }
  }

  // Bridge tiny open degree-1 gaps (<= 4.6 mm) caused by corner reliefs or slot clearances
  const deg1: number[] = [];
  for (let i = 0; i < verts.length; i++) {
    if (verts[i].adj.length === 1) deg1.push(i);
  }
  if (deg1.length >= 2) {
    const used = new Set<number>();
    for (let i = 0; i < deg1.length; i++) {
      const u = deg1[i];
      if (used.has(u) || verts[u].adj.length !== 1) continue;
      let bestV = -1;
      let bestD2 = 4.6 * 4.6;
      for (let j = i + 1; j < deg1.length; j++) {
        const v = deg1[j];
        if (used.has(v) || verts[v].adj.length !== 1) continue;
        const dx = verts[u].x - verts[v].x;
        const dy = verts[u].y - verts[v].y;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestD2 && d2 > 1e-6) {
          bestD2 = d2;
          bestV = v;
        }
      }
      if (bestV !== -1) {
        addUndirectedEdge(u, bestV);
        used.add(u);
        used.add(bestV);
      }
    }
  }

  // Select largest connected component (by bbox area) so stray internal cutouts (vents, slots) never hijack startIdx
  const compId = new Array<number>(verts.length).fill(-1);
  let bestComp = -1;
  let bestCompArea = -1;
  let nextComp = 0;
  for (let i = 0; i < verts.length; i++) {
    if (compId[i] !== -1 || verts[i].adj.length < 2) continue;
    const cid = nextComp++;
    const stack = [i];
    compId[i] = cid;
    let cMinX = 1e9, cMaxX = -1e9, cMinY = 1e9, cMaxY = -1e9;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      const cv = verts[cur];
      if (cv.x < cMinX) cMinX = cv.x;
      if (cv.x > cMaxX) cMaxX = cv.x;
      if (cv.y < cMinY) cMinY = cv.y;
      if (cv.y > cMaxY) cMaxY = cv.y;
      for (const nb of cv.adj) {
        if (compId[nb] === -1) {
          compId[nb] = cid;
          stack.push(nb);
        }
      }
    }
    const cArea = Math.max(0, cMaxX - cMinX) * Math.max(0, cMaxY - cMinY);
    if (cArea > bestCompArea) {
      bestCompArea = cArea;
      bestComp = cid;
    }
  }
  if (bestComp === -1) return null;

  let startIdx = -1;
  for (let i = 0; i < verts.length; i++) {
    if (compId[i] !== bestComp || verts[i].adj.length < 2) continue;
    if (
      startIdx === -1 ||
      verts[i].y < verts[startIdx].y - 1e-4 ||
      (Math.abs(verts[i].y - verts[startIdx].y) <= 1e-4 && verts[i].x < verts[startIdx].x)
    ) {
      startIdx = i;
    }
  }
  if (startIdx === -1) return null;

  let firstNext = -1;
  let bestAng = 1e9;
  const sv = verts[startIdx];
  for (const cand of sv.adj) {
    const nb = verts[cand];
    let ang = Math.atan2(nb.y - sv.y, nb.x - sv.x);
    if (ang < -1e-6) ang += 2 * Math.PI;
    if (ang < bestAng) {
      bestAng = ang;
      firstNext = cand;
    }
  }
  if (firstNext === -1) return null;

  const ring: Array<[number, number]> = [[sv.x, sv.y]];
  let prevIdx = startIdx;
  let curIdx = firstNext;
  const maxSteps = Math.min(4000, verts.length * 4 + 20);
  for (let step = 0; step < maxSteps; step++) {
    if (curIdx === startIdx) break;
    const cv = verts[curIdx];
    ring.push([cv.x, cv.y]);
    if (cv.adj.length === 0) return null;
    let nextIdx: number;
    if (cv.adj.length === 1) {
      nextIdx = cv.adj[0];
    } else {
      const inAng = Math.atan2(verts[prevIdx].y - cv.y, verts[prevIdx].x - cv.x);
      let bestNext = -1;
      let bestDelta = 1e9;
      for (const cand of cv.adj) {
        if (cand === prevIdx && cv.adj.length > 1) continue;
        const candAng = Math.atan2(verts[cand].y - cv.y, verts[cand].x - cv.x);
        let delta = inAng - candAng;
        while (delta <= 1e-6) delta += 2 * Math.PI;
        while (delta > 2 * Math.PI + 1e-6) delta -= 2 * Math.PI;
        if (delta < bestDelta) {
          bestDelta = delta;
          bestNext = cand;
        }
      }
      nextIdx = bestNext === -1 ? prevIdx : bestNext;
    }
    prevIdx = curIdx;
    curIdx = nextIdx;
  }

  if (curIdx !== startIdx || ring.length < 4) return null;
  let rMinX = 1e9;
  let rMaxX = -1e9;
  let rMinY = 1e9;
  let rMaxY = -1e9;
  for (const p of ring) {
    if (p[0] < rMinX) rMinX = p[0];
    if (p[0] > rMaxX) rMaxX = p[0];
    if (p[1] < rMinY) rMinY = p[1];
    if (p[1] > rMaxY) rMaxY = p[1];
  }
  if (rMaxX - rMinX < bounds.width * 0.65 || rMaxY - rMinY < bounds.height * 0.65) return null;
  return ring;
}

function buildTightEnvelopeFallback(
  cutSegs: Array<[[number, number], [number, number]]>,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  bins = 100
): Array<[number, number]> {
  const nBins = Math.max(40, Math.min(180, bins));
  const minX = bounds.minX;
  const spanX = Math.max(1.0, bounds.maxX - bounds.minX);
  const stepX = spanX / nBins;
  const yMinArr = new Array<number>(nBins + 1).fill(1e9);
  const yMaxArr = new Array<number>(nBins + 1).fill(-1e9);
  for (const seg of cutSegs) {
    const [x1, y1] = seg[0];
    const [x2, y2] = seg[1];
    const b0 = Math.max(0, Math.min(nBins, Math.floor((Math.min(x1, x2) - minX) / stepX)));
    const b1 = Math.max(0, Math.min(nBins, Math.ceil((Math.max(x1, x2) - minX) / stepX)));
    for (let bi = b0; bi <= b1; bi++) {
      const xm = minX + bi * stepX;
      if (Math.abs(x2 - x1) < 1e-5) {
        yMinArr[bi] = Math.min(yMinArr[bi], Math.min(y1, y2));
        yMaxArr[bi] = Math.max(yMaxArr[bi], Math.max(y1, y2));
      } else {
        const t = Math.max(0, Math.min(1, (xm - x1) / (x2 - x1)));
        const ym = y1 + t * (y2 - y1);
        if (ym < yMinArr[bi]) yMinArr[bi] = ym;
        if (ym > yMaxArr[bi]) yMaxArr[bi] = ym;
      }
    }
  }
  const ring: Array<[number, number]> = [];
  for (let bi = 0; bi <= nBins; bi++) {
    if (yMinArr[bi] < 1e8) ring.push([minX + bi * stepX, yMinArr[bi]]);
  }
  for (let bi = nBins; bi >= 0; bi--) {
    if (yMaxArr[bi] > -1e8) ring.push([minX + bi * stepX, yMaxArr[bi]]);
  }
  return ring.length >= 4
    ? ring
    : [
        [bounds.minX, bounds.minY],
        [bounds.maxX, bounds.minY],
        [bounds.maxX, bounds.maxY],
        [bounds.minX, bounds.maxY],
      ];
}

/** Which box types can leave the base out of the bleed, and where the base cut line sits (restored 2026-12-17 from the Dec 12
 *  build, verbatim; Mido's "Excl. Base" control). */
export function supportsExcludeBaseBleed(boxType: string, params: any): boolean {
  const t = String(boxType ?? '');
  if (['crash-lock', 'snap-lock', 'tuck-end', 'seal-end', 'simple-carton', 'display-box', 'paper-bag', 'bag-evf93020', 'fries-packet'].includes(t)) return true;
  if (t === 'basic') {
    const bot = params && params.basicBottomClosure != null ? params.basicBottomClosure : 'tuck';
    return bot !== 'open';
  }
  return false;
}

export function bleedBaseCutY(boxType: string, params: any): number | null {
  if (!supportsExcludeBaseBleed(boxType, params)) return null;
  const t = String(boxType ?? '');
  if (t === 'bag-evf93020') {
    const B = Math.max(20, params && Number.isFinite(params.B) ? params.B : 100);
    const pw1 = Math.max(B / 2, params && Number.isFinite(params.PW1) ? params.PW1 : B * 0.5 + 10);
    return pw1 + B / 2;
  }
  return 0;
}

export function computeCleanOuterBleedRings(
  computed: ComputedDieLine,
  offsetMM = 2.0,
  includeGlueInBleed = false,
  excludeBase = false,
  params: any = null
): Array<Array<[number, number]>> {
  const off = Math.max(0.5, offsetMM);
  const cutSegs: Array<[[number, number], [number, number]]> = [];

  for (const poly of computed.paths) {
    // the bleed follows the knife, so a cut-crease is part of it, exactly like a cut
    const includeCut = cutsLikeKnife(poly.type) && (includeGlueInBleed || !poly.isGlueFlap);
    const includeHinge = !includeGlueInBleed && foldsLikeCrease(poly.type) && !!poly.isGlueHinge;
    if (!includeCut && !includeHinge) continue;
    for (const seg of poly.segments) {
      if (seg.kind === 'line') {
        const dx = seg.p2.x - seg.p1.x;
        const dy = seg.p2.y - seg.p1.y;
        if (dx * dx + dy * dy > 1e-6) {
          cutSegs.push([
            [seg.p1.x, seg.p1.y],
            [seg.p2.x, seg.p2.y],
          ]);
        }
      } else {
        let delta = seg.ccw
          ? seg.endAngleDeg - seg.startAngleDeg
          : seg.startAngleDeg - seg.endAngleDeg;
        while (delta <= 0) delta += 360;
        const n = Math.max(6, Math.min(28, Math.ceil((seg.r * (delta * DEG2RAD)) / 2.5)));
        let prevX = seg.cx + seg.r * Math.cos(seg.startAngleDeg * DEG2RAD);
        let prevY = seg.cy + seg.r * Math.sin(seg.startAngleDeg * DEG2RAD);
        for (let k = 1; k <= n; k++) {
          const deg = seg.ccw
            ? seg.startAngleDeg + (delta * k) / n
            : seg.startAngleDeg - (delta * k) / n;
          const nx = seg.cx + seg.r * Math.cos(deg * DEG2RAD);
          const ny = seg.cy + seg.r * Math.sin(deg * DEG2RAD);
          cutSegs.push([
            [prevX, prevY],
            [nx, ny],
          ]);
          prevX = nx;
          prevY = ny;
        }
      }
    }
  }
  if (cutSegs.length === 0) return [];

  // EXCL. BASE: the bleed stops at the base cut line, so the base's own knife does not get a bleed outline. Restored verbatim
  // from the Dec 12 build; the line is closed across the cut so the ring stays a ring.
  const boxTypeForBleed = params && params.boxType ? String(params.boxType) : null;
  const cutY = excludeBase && boxTypeForBleed ? bleedBaseCutY(boxTypeForBleed, params) : null;
  if (cutY !== null) {
    const eps = 1e-3;
    const clipped: Array<[[number, number], [number, number]]> = [];
    const cutXs: number[] = [];
    for (const seg of cutSegs) {
      const [x1, y1] = seg[0];
      const [x2, y2] = seg[1];
      const above1 = y1 >= cutY - eps;
      const above2 = y2 >= cutY - eps;
      if (!above1 && !above2) continue;
      if (above1 && above2) {
        if (Math.abs(y1 - cutY) <= 0.02) cutXs.push(x1);
        if (Math.abs(y2 - cutY) <= 0.02) cutXs.push(x2);
        clipped.push(seg);
      } else {
        const dy = y2 - y1;
        if (Math.abs(dy) < 1e-9) continue;
        const frac = (cutY - y1) / dy;
        const ix = x1 + frac * (x2 - x1);
        cutXs.push(ix);
        if (above1) {
          const dx = ix - x1, dd = cutY - y1;
          if (dx * dx + dd * dd > 1e-6) clipped.push([[x1, y1], [ix, cutY]]);
        } else {
          const dx = x2 - ix, dd = y2 - cutY;
          if (dx * dx + dd * dd > 1e-6) clipped.push([[ix, cutY], [x2, y2]]);
        }
      }
    }
    if (clipped.length > 0 && cutXs.length >= 2) {
      cutXs.sort((a, b) => a - b);
      const uniq = [cutXs[0]];
      for (let i = 1; i < cutXs.length; i++) if (cutXs[i] - uniq[uniq.length - 1] > 0.15) uniq.push(cutXs[i]);
      for (let i = 0; i < uniq.length - 1; i++) if (uniq[i + 1] - uniq[i] > 1e-3) clipped.push([[uniq[i], cutY], [uniq[i + 1], cutY]]);
      cutSegs.length = 0;
      cutSegs.push(...clipped);
    }
  }

  // Split into horizontally disjoint islands (e.g. 2-Piece Base + Lid or Sleeve + Tray)
  const segBounds = cutSegs.map((s, idx) => ({
    idx,
    x0: Math.min(s[0][0], s[1][0]),
    x1: Math.max(s[0][0], s[1][0]),
    y0: Math.min(s[0][1], s[1][1]),
    y1: Math.max(s[0][1], s[1][1]),
  }));
  segBounds.sort((a, b) => a.x0 - b.x0);
  const groups: Array<{
    segs: Array<[[number, number], [number, number]]>;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }> = [];
  for (const sb of segBounds) {
    const last = groups[groups.length - 1];
    if (!last || sb.x0 > last.maxX + 3.0) {
      groups.push({ segs: [cutSegs[sb.idx]], minX: sb.x0, maxX: sb.x1, minY: sb.y0, maxY: sb.y1 });
    } else {
      last.segs.push(cutSegs[sb.idx]);
      if (sb.x1 > last.maxX) last.maxX = sb.x1;
      if (sb.y0 < last.minY) last.minY = sb.y0;
      if (sb.y1 > last.maxY) last.maxY = sb.y1;
    }
  }

  const rings: Array<Array<[number, number]>> = [];
  for (const grp of groups) {
    const b = {
      minX: grp.minX,
      maxX: grp.maxX,
      minY: grp.minY,
      maxY: grp.maxY,
      width: grp.maxX - grp.minX,
      height: grp.maxY - grp.minY,
    };
    const outer = extractOuterBoundaryPolygon(grp.segs, b) ?? buildTightEnvelopeFallback(grp.segs, b, 100);
    const offsetRing = offsetClosedPolygonOutward(outer, off);
    if (offsetRing.length >= 3) rings.push(offsetRing);
  }
  return rings;
}

// ============================================================================
// LOCKING TAB & SLOT STRUCTURAL PARAMETERS + FEFCO/ECMA RESET LOCK
// ============================================================================

export interface LockParameterSpec {
  id: string;
  key: keyof DieLineParams;
  label: string;
  fefcoStandardFormula: string;
  description: string;
}

export const LOCKING_TAB_PARAMETER_SPECS: LockParameterSpec[] = [
  {
    id: 'LTW',
    key: 'tuckLockWidth',
    label: 'Tuck Lock Tongue Width (W)',
    fefcoStandardFormula: 'W = clamp(20 mm, 0.18 × A, 0.35 × A)',
    description: 'Width of the male center/double locking tongue on the tuck flap.',
  },
  {
    id: 'TLH',
    key: 'TTH',
    label: 'Tuck Lock Tongue Height (H)',
    fefcoStandardFormula: 'H = W - 5 mm (ECMA A20.20.03.01)',
    description: 'Vertical projection height of the male locking tab.',
  },
  {
    id: 'TLN',
    key: 'TCR2',
    label: 'Locking Neck Undercut Radius (R_n)',
    fefcoStandardFormula: 'R_n = 0.25 × W (5.0 mm standard)',
    description: 'Quarter-circle relief notch radius at the base of the locking tongue.',
  },
  {
    id: 'SLO',
    key: 'SLO',
    label: 'Friction Slit Offset (SLO)',
    fefcoStandardFormula: 'SLO = max(1.0 mm, d)',
    description: 'Vertical offset of the dust-flap locking slit from the main score line.',
  },
  {
    id: 'SLD',
    key: 'SLD',
    label: 'Friction Slit Depth (SLD)',
    fefcoStandardFormula: 'SLD = max(1.5 mm, 1.5 × d)',
    description: 'Hook engagement depth of the side friction slit on tuck-end flaps.',
  },
  {
    id: 'SLL',
    key: 'SLL',
    label: 'Friction Slit Length (SLL)',
    fefcoStandardFormula: 'SLL = 0.20 × B (min 8.0 mm)',
    description: 'Horizontal length of each tuck-end ear retention slit.',
  },
  {
    id: 'TEC',
    key: 'TEC',
    label: 'Tuck Ear Lateral Clearance (TEC)',
    fefcoStandardFormula: 'TEC = d (1× board caliper)',
    description: 'Side clearance between tuck ear shoulder and dust flap crease.',
  },
  {
    id: 'CRG',
    key: 'crashRightGap',
    label: 'Crash-Lock Throat Slot Gap',
    fefcoStandardFormula: 'Gap = max(2.0 mm, 2 × d)',
    description: 'Single-knife relief throat clearance between locking hook and dust shoulder.',
  },
  {
    id: 'BLD',
    key: 'burgerLockDepth',
    label: 'Clamshell / Burger Lock Slot Depth',
    fefcoStandardFormula: 'LockDepth = 8.0 mm (Slot Mouth = Neck + 1.5×d, Corner Gap >= 3.0 mm)',
    description: 'Engagement depth and self-locking T-catch / hook slot clearance for clamshell lids.',
  },
  {
    id: 'TWL',
    key: 'trayWallTabWidth',
    label: 'Roll-Over Tray Lock Tab & Slot Width',
    fefcoStandardFormula: 'Tab W = 30 mm, Slot W = Tab W + d, Slot Depth = 1.5 × d',
    description: 'Male rollover locking tab width paired with female base retention slot.',
  },
];

/**
 * Forces all locking tab & locking slot geometry parameters to adhere strictly
 * to standard FEFCO / ECMA specifications for the current box dimensions (A, B, H, d).
 */
export function resetLockToFefcoEcmaStandard(params: DieLineParams): DieLineParams {
  const A = Math.max(15, params.A);
  const B = Math.max(15, params.B);
  const d = Math.max(0.2, params.d);

  // Standard ECMA Tuck Lock width: 20 mm nominal, clamped proportionally to panel A
  const stdLockW = Math.round(Math.max(14, Math.min(32, A >= 70 ? 20 : A * 0.28)) * 2) / 2;
  const stdLockH = Math.max(8, stdLockW - 5);
  const stdNotchR = Math.round(stdLockW * 0.25 * 10) / 10;

  // Standard Slit Offset / Depth / Length per FEFCO 0211 / 0215
  const stdSLO = Math.round(Math.max(1.0, d) * 10) / 10;
  const stdSLD = Math.round(Math.max(1.5, d * 1.5) * 10) / 10;
  const stdSLL = Math.round(Math.max(8.0, Math.min(B * 0.25, 14.0)) * 10) / 10;
  const stdTEC = Math.round(Math.max(0.5, d) * 100) / 100;

  // Standard Crash-Lock Bottom Hook & Throat Gap
  const stdSNT = Math.round(Math.max(8.0, Math.min(14.0, B * 0.14)) * 2) / 2;
  const stdCrashGap = Math.round(Math.max(2.0, d * 2.0) * 10) / 10;

  return {
    ...params,
    // Tuck-End Locking Tab & Slits (ECMA A20.20.03.01)
    tuckLockStyle: 'standard-tuck-lock',
    tuckLockWidth: stdLockW,
    tuckLockHeightAuto: true,
    TTH: stdLockH,
    tuckLockNotchAuto: true,
    TCR2: stdNotchR,
    SLO: stdSLO,
    SLD: stdSLD,
    SLLAuto: true,
    SLL: stdSLL,
    TEC: stdTEC,

    // Crash-Lock Bottom Hook & Slot Throat (ECMA A30 / FEFCO 0711)
    SNT: stdSNT,
    CB: 4.0,
    ExtAuto: true,
    Ext: stdSNT,
    CLPA: 87,
    CLFA: 70,
    crashSideRightAngle: 45,
    crashRightGap: stdCrashGap,
    crashRightZAP: 6.0,
    crashRightVAPAuto: true,
    crashRightVAP: 4.0,
    STEPs: 0, // off by default; his stepped shelf is an option he turns on, never the default

    // Snap-Lock 1-2-3 Bottom Hook & Slot (FEFCO 0217)
    snapLockStyle: 'standard',
    snapTongueWidthAuto: true,
    snapHookDropAuto: true,
    snapHookAngle: 66,
    snapCornerRadius: 6,

    // Clamshell / Burger & Roll-Over Tray Locking Slots
    burgerLockDepth: 8.0,
    burgerWallAngle: 12,
    trayWallLockCount: 2,
    trayWallLockCountB: 2,
    trayWallLockMargin: 20,
    trayWallTabWidth: Math.round(Math.max(16, Math.min(35, A * 0.22))),
    // HIS RULE (C-132): the tongue passes the board by 2.00 mm and never goes under his 3.00 mm minimum - board 3.00 gives
    // 5.00, his corrugated number, and board 0.50 gives 2.50 floored to 3.00, his duplex number.
    trayWallTabHeight: tongueHeight(d).height,
    trayWallTabTaper: 1.0,
    trayLCI: 15,
    trayFPHAuto: true,
  };
}





/**
 * ONE OUTPUT PER PART (2026-12-16, C-126). His rule: the insert is a separate production item - its own material, its own
 * count, its own imposition - so an export must be able to carry the box alone, the insert alone, or both as separate
 * outputs, and each output has to be complete on its own rather than a page with the other part left blank.
 *
 * The drawing carries every part in one path list, tagged (PolyPath.part); this returns the same drawing with only the
 * requested parts, measured again so the page, trim and bleed boxes are that part's own extent and not the box's.
 */
export function partsOf(
  computed: ComputedDieLine,
  parts: DieLinePart[]
): ComputedDieLine {
  const keep = new Set<DieLinePart>(parts);
  const paths = computed.paths.filter((p) => keep.has(p.part ?? 'box'));
  const out: ComputedDieLine = { ...computed, paths };
  out.bounds = measurePathsBounds(paths);
  return out;
}
