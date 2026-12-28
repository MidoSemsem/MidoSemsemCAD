/**
 * MidoSemsemCAD EVD / EVR Runtime Engine Bridge (Work Order Items 3, 4, 5)
 *
 * - Item 3: Reads EVERY stream in an .evd / .evr OLE2 container via fflate (unzlibSync + inflateSync fallback),
 *           not only the main drawing stream.
 * - Item 4: Reads the library drawing list, component list, and parameter tables by name, formula, and value,
 *           with the FIRST occurrence of a name declaring its value.
 * - Item 5: Assembles every component drawing into the main drawing using that component's own 2D placement
 *           transform (Transform/Placement stream, component Axes Pt-1/L-2/L-3 frame, or main-drawing placement frame).
 */
(function initMscadEvdEngine(root) {
  'use strict';

  const INCH_TO_MM = 25.4;

  function u32(b, o) {
    if (!b || o < 0 || o + 4 > b.length) return 0;
    return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  }

  function f64(b, o) {
    if (!b || o < 0 || o + 8 > b.length) return null;
    const v = new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, true);
    return Number.isFinite(v) ? v : null;
  }

  /** Decompress a stream with fflate (zlib first, raw deflate fallback). */
  function inflateStream(bytes, fallbackUnzlib) {
    const fflateLib = root && root.fflate;
    if (fflateLib) {
      if (typeof fflateLib.unzlibSync === 'function') {
        try {
          return fflateLib.unzlibSync(bytes);
        } catch (_e) {
          if (typeof fflateLib.inflateSync === 'function') {
            return fflateLib.inflateSync(bytes);
          }
        }
      } else if (typeof fflateLib.inflateSync === 'function') {
        return fflateLib.inflateSync(bytes);
      }
    }
    if (typeof fallbackUnzlib === 'function') {
      return fallbackUnzlib(bytes);
    }
    throw new Error('fflate decompressor is unavailable');
  }

  /** Item 4: Deduplicate parameter records so the FIRST occurrence of each name declares its value. */
  function dedupeFirstNameWins(rawParams) {
    const list = Array.isArray(rawParams) ? rawParams : [];
    const seen = new Map();
    const params = [];
    const declaredValues = {};
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p || !p.name) continue;
      const key = String(p.name).trim().toUpperCase();
      if (!key) continue;
      if (!seen.has(key)) {
        seen.set(key, p);
        params.push(p);
        declaredValues[key] = {
          name: String(p.name),
          formula: String(p.formula != null ? p.formula : p.expression != null ? p.expression : ''),
          value: typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : null,
        };
      }
    }
    return { params, rawParams: list, declaredValues };
  }

  /** Enhance a library table object (from gl / _l) with first-name-declares-value semantics. */
  function normalizeLibraryTable(table) {
    if (!table) return table;
    const { params, rawParams, declaredValues } = dedupeFirstNameWins(table.params || []);
    return {
      ...table,
      params,
      rawParams,
      declaredValues,
      parsedCount: rawParams.length,
    };
  }

  const KIND_BY_CODE = {
    17: 'main',
    10: '3d',
    18: 'base',
    19: 'component',
    20: 'variant',
  };

  /**
   * Item 3: Read EVERY stream in the OLE2 container via fflate, parse EVERY ZContents drawing stream
   * at any depth, and pick the primary drawing while returning allStreams, allDrawings, and componentDrawings.
   */
  function readAllStreamsAndPickPrimary(
    oleStreams,
    byPath,
    material,
    parseDrawingStream,
    readDrawingType,
    fallbackUnzlib,
    opts,
    warnings
  ) {
    const allStreams = [];
    const allDrawings = [];
    const parsedByPath = new Map();

    for (let i = 0; i < oleStreams.length; i++) {
      const s = oleStreams[i];
      const depth = s.path.split('/').length;
      const isZ = s.name === 'ZContents';
      if (!isZ) {
        allStreams.push({
          path: s.path,
          name: s.name,
          size: s.size,
          depth,
          isZContents: false,
          inflatedSize: null,
        });
        continue;
      }
      let inflated;
      try {
        inflated = inflateStream(s.bytes, fallbackUnzlib);
      } catch (_e) {
        allStreams.push({
          path: s.path,
          name: s.name,
          size: s.size,
          depth,
          isZContents: true,
          inflatedSize: null,
        });
        if (warnings) warnings.push('Stream ' + s.path + ' could not be inflated and was skipped.');
        continue;
      }
      allStreams.push({
        path: s.path,
        name: s.name,
        size: s.size,
        depth,
        isZContents: true,
        inflatedSize: inflated.length,
      });

      let drawing;
      try {
        drawing = parseDrawingStream(inflated, material);
      } catch (_e) {
        if (warnings) warnings.push('Stream ' + s.path + ' could not be parsed and was skipped.');
        continue;
      }

      const parentPath = s.path.replace(/\/ZContents$/, '');
      const dtStream = byPath.get(parentPath + '/DrawingType');
      const dtBytes = dtStream ? dtStream.bytes : undefined;
      const kindCode = dtBytes && dtBytes.length >= 4 ? u32(dtBytes, 0) : -1;
      let drawingKind = KIND_BY_CODE[kindCode] || 'unknown';
      if (drawingKind === 'unknown' && /MMCompTemplatesStg/i.test(s.path)) {
        drawingKind = 'component';
      }
      const drawingName = (typeof readDrawingType === 'function' ? readDrawingType(dtBytes) : '') || parentPath.split('/').pop() || s.path;
      const geom = (drawing.entities || []).filter(function (e) { return e.type !== 'other'; });
      const summary = {
        streamPath: s.path,
        parentPath,
        drawingName,
        drawingKind,
        kindCode,
        depth,
        entityCount: geom.length,
        arcCount: (drawing.arcs || []).length,
        paramCount: (drawing.params || []).length,
        entities: geom,
        arcs: drawing.arcs || [],
        params: drawing.params || [],
      };
      allDrawings.push(summary);
      parsedByPath.set(s.path, { stream: s, drawing, summary, inflated });
    }

    let best = null;
    if (opts && opts.streamPath) {
      const hit = parsedByPath.get(opts.streamPath);
      if (hit) best = { stream: hit.stream, drawing: hit.drawing };
    } else {
      let bestScore = -1;
      for (const entry of parsedByPath.values()) {
        const geomCount = entry.summary.entityCount + entry.summary.arcCount;
        if (geomCount === 0 && entry.summary.paramCount === 0) continue;
        const isMain = entry.summary.drawingKind === 'main';
        const isComp =
          entry.summary.drawingKind === 'component' ||
          entry.summary.drawingKind === 'variant' ||
          /MMCompTemplatesStg/i.test(entry.stream.path);
        const isTopLevel = entry.summary.depth <= 3;
        const tier =
          isMain && geomCount > 0 ? 4 :
          !isComp && isTopLevel && geomCount > 0 ? 3 :
          !isComp && geomCount > 0 ? 2 :
          geomCount > 0 ? 1 : 0;
        const score = tier * 1e7 + geomCount * 100 + entry.summary.paramCount;
        if (score > bestScore) {
          bestScore = score;
          best = { stream: entry.stream, drawing: entry.drawing };
        }
      }
    }

    // Merged-child upgrade when a child stream holds the pre-merged version of the same box
    if (best) {
      const parentPath = best.stream.path.replace(/\/ZContents$/, '');
      const boxOf = function (d) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const e of d.entities || []) {
          if (e.type === 'other') continue;
          if (e.x1 < minX) minX = e.x1;
          if (e.x2 < minX) minX = e.x2;
          if (e.x1 > maxX) maxX = e.x1;
          if (e.x2 > maxX) maxX = e.x2;
          if (e.y1 < minY) minY = e.y1;
          if (e.y2 < minY) minY = e.y2;
          if (e.y1 > maxY) maxY = e.y1;
          if (e.y2 > maxY) maxY = e.y2;
        }
        return { minX, minY, maxX, maxY };
      };
      const parentBox = boxOf(best.drawing);
      const parentGeomCount = (best.drawing.entities || []).filter(function (e) { return e.type !== 'other'; }).length;
      if (Number.isFinite(parentBox.minX) && parentGeomCount > 0) {
        let chosen = null;
        for (const entry of parsedByPath.values()) {
          if (entry.stream.path === best.stream.path) continue;
          if (!entry.stream.path.startsWith(parentPath + '/')) continue;
          const geom = (entry.drawing.entities || []).filter(function (e) { return e.type !== 'other'; });
          if (!geom.length || geom.length >= parentGeomCount) continue;
          if (!geom.every(function (e) { return e.type === 'cut' || e.type === 'crease' || e.type === 'perf'; })) continue;
          const b = boxOf(entry.drawing);
          const sameBox =
            Math.abs(b.minX - parentBox.minX) <= 1 &&
            Math.abs(b.maxX - parentBox.maxX) <= 1 &&
            Math.abs(b.minY - parentBox.minY) <= 1 &&
            Math.abs(b.maxY - parentBox.maxY) <= 1;
          if (!sameBox) continue;
          if (!chosen || geom.length > (chosen.drawing.entities || []).filter(function (e) { return e.type !== 'other'; }).length) {
            chosen = { stream: entry.stream, drawing: entry.drawing };
          }
        }
        if (chosen) best = chosen;
      }
    }

    const bestPath = best ? best.stream.path : '';
    const componentDrawings = allDrawings.filter(function (d) {
      return (
        d.streamPath !== bestPath &&
        (d.drawingKind === 'component' || d.drawingKind === 'variant' || /MMCompTemplatesStg/i.test(d.streamPath))
      );
    });

    return {
      best,
      allStreams,
      allDrawings,
      componentDrawings,
    };
  }

  // ============================================================================
  // Item 5: Component Placement Transforms & Assembly into Main Drawing
  // ============================================================================

  function identityTransform2D(source) {
    return { tx: 0, ty: 0, xx: 1, xy: 0, yx: 0, yy: 1, angleDeg: 0, mirrored: false, source: source || 'identity' };
  }

  function unitVec(dx, dy, fallbackX, fallbackY) {
    const len = Math.hypot(dx, dy);
    if (!Number.isFinite(len) || len < 1e-9) return { x: fallbackX, y: fallbackY };
    return { x: dx / len, y: dy / len };
  }

  function extractPlacementFrames(shapes) {
    const axes = (shapes || []).filter(function (s) {
      return String(s.layer || '').toLowerCase() === 'axes';
    });
    const origins = axes.filter(function (s) {
      return (s.kind === 'point2' || s.kind === 'point3') && /^Pt-?1\b/i.test(String(s.name || ''));
    });
    const xLines = axes.filter(function (s) {
      return s.kind === 'line' && /^L-?2\b/i.test(String(s.name || ''));
    });
    const yLines = axes.filter(function (s) {
      return s.kind === 'line' && /^L-?3\b/i.test(String(s.name || ''));
    });
    const count = Math.max(origins.length, xLines.length, yLines.length);
    const frames = [];
    for (let i = 0; i < count; i++) {
      const pt = origins[i] || null;
      const xl = xLines[i] || null;
      const yl = yLines[i] || null;
      const origin = pt
        ? { x: pt.x1, y: pt.y1 }
        : xl
          ? { x: xl.x1, y: xl.y1 }
          : yl
            ? { x: yl.x1, y: yl.y1 }
            : { x: 0, y: 0 };
      const xAxis = xl ? unitVec(xl.x2 - xl.x1, xl.y2 - xl.y1, 1, 0) : { x: 1, y: 0 };
      const yAxis = yl
        ? unitVec(yl.x2 - yl.x1, yl.y2 - yl.y1, -xAxis.y, xAxis.x)
        : { x: -xAxis.y, y: xAxis.x };
      frames.push({ origin, xAxis, yAxis });
    }
    return frames;
  }

  function isNonIdentityFrame(f) {
    return (
      Math.hypot(f.origin.x, f.origin.y) > 1e-4 ||
      Math.hypot(f.xAxis.x - 1, f.xAxis.y) > 1e-4 ||
      Math.hypot(f.yAxis.x, f.yAxis.y - 1) > 1e-4
    );
  }

  function buildFrameTransform(target, local, source) {
    const src = local || { origin: { x: 0, y: 0 }, xAxis: { x: 1, y: 0 }, yAxis: { x: 0, y: 1 } };
    const detSrc = src.xAxis.x * src.yAxis.y - src.xAxis.y * src.yAxis.x;
    const invDet = Math.abs(detSrc) > 1e-9 ? 1 / detSrc : 1;
    const ixx = src.yAxis.y * invDet;
    const ixy = -src.xAxis.y * invDet;
    const iyx = -src.yAxis.x * invDet;
    const iyy = src.xAxis.x * invDet;

    const xx = target.xAxis.x * ixx + target.yAxis.x * ixy;
    const yx = target.xAxis.x * iyx + target.yAxis.x * iyy;
    const xy = target.xAxis.y * ixx + target.yAxis.y * ixy;
    const yy = target.xAxis.y * iyx + target.yAxis.y * iyy;
    const tx = target.origin.x - (xx * src.origin.x + yx * src.origin.y);
    const ty = target.origin.y - (xy * src.origin.x + yy * src.origin.y);
    const det = xx * yy - xy * yx;
    const angleDeg = Math.round(((Math.atan2(xy, xx) * 180) / Math.PI) * 1e4) / 1e4;
    return { tx, ty, xx, xy, yx, yy, angleDeg, mirrored: det < 0, source: source || 'axes-frame' };
  }

  function parseTransformStream(bytes) {
    if (!bytes || bytes.length < 48) return null;
    const doubles = [];
    for (let o = 0; o + 8 <= bytes.length && doubles.length < 16; o += 8) {
      const v = f64(bytes, o);
      if (v === null) return null;
      doubles.push(v);
    }
    let xx, xy, yx, yy, tx, ty;
    if (doubles.length >= 16) {
      const rowMajor =
        Math.abs(doubles[12]) < 1e-9 &&
        Math.abs(doubles[13]) < 1e-9 &&
        (Math.abs(doubles[3]) > 1e-9 || Math.abs(doubles[7]) > 1e-9);
      if (rowMajor) {
        xx = doubles[0]; yx = doubles[1]; tx = doubles[3] * INCH_TO_MM;
        xy = doubles[4]; yy = doubles[5]; ty = doubles[7] * INCH_TO_MM;
      } else {
        xx = doubles[0]; xy = doubles[1];
        yx = doubles[4]; yy = doubles[5];
        tx = doubles[12] * INCH_TO_MM; ty = doubles[13] * INCH_TO_MM;
      }
    } else if (doubles.length >= 6) {
      xx = doubles[0]; xy = doubles[1]; yx = doubles[2]; yy = doubles[3];
      tx = doubles[4] * INCH_TO_MM; ty = doubles[5] * INCH_TO_MM;
    } else {
      return null;
    }
    const det = xx * yy - xy * yx;
    if (Math.abs(det) < 1e-6 || Math.abs(det) > 1e6) return null;
    const angleDeg = Math.round(((Math.atan2(xy, xx) * 180) / Math.PI) * 1e4) / 1e4;
    return { tx, ty, xx, xy, yx, yy, angleDeg, mirrored: det < 0, source: 'transform-stream' };
  }

  function transformPoint2D(x, y, t) {
    return {
      x: t.tx + t.xx * x + t.yx * y,
      y: t.ty + t.xy * x + t.yy * y,
    };
  }

  function transformEvdShape(shape, t) {
    const p1 = transformPoint2D(shape.x1, shape.y1, t);
    const p2 = transformPoint2D(shape.x2, shape.y2, t);
    let cx = shape.cx;
    let cy = shape.cy;
    let radius = shape.radius;
    if (shape.cx !== null && shape.cx !== undefined && shape.cy !== null && shape.cy !== undefined) {
      const c = transformPoint2D(shape.cx, shape.cy, t);
      cx = c.x;
      cy = c.y;
      if (shape.radius !== null && shape.radius !== undefined) {
        const scale = Math.hypot(t.xx, t.xy);
        radius = shape.radius * (Number.isFinite(scale) && scale > 1e-6 ? scale : 1);
      }
    }
    return {
      ...shape,
      x1: p1.x,
      y1: p1.y,
      x2: p2.x,
      y2: p2.y,
      cx,
      cy,
      radius,
      mirrored: !!t.mirrored,
    };
  }

  function isDrawingShape(s) {
    if (!s || (s.kind !== 'line' && s.kind !== 'arc')) return false;
    return /^(cutting|creasing|cutcrease|perforating|perf|halfcut|slot cutting|wheel cutting|wheel creasing)$/i.test(
      String(s.layer || '').trim()
    );
  }

  function shapeDedupKey(s) {
    const q = function (v) { return (Math.round(v * 100) / 100).toFixed(2); };
    const a = q(s.x1) + ',' + q(s.y1);
    const b = q(s.x2) + ',' + q(s.y2);
    // Keep arc direction so two 180-degree halves of a closed circular hole do not collide!
    const ends = s.kind === 'arc' ? a + '>' + b : (a <= b ? a + '>' + b : b + '>' + a);
    const arcPart =
      s.kind === 'arc' && s.cx != null && s.cy != null && s.radius != null
        ? '|' + q(s.cx) + ',' + q(s.cy) + ',' + q(s.radius)
        : '';
    return String(s.layer || '').toLowerCase() + '|' + s.kind + '|' + ends + arcPart;
  }

  function assembleEvdComponents(oleStreams, readEvdGeometry, lib, fallbackUnzlib) {
    const geoMap = new Map();
    const streamByPath = new Map();
    for (let i = 0; i < oleStreams.length; i++) {
      const s = oleStreams[i];
      streamByPath.set(s.path, s);
      if (s.name !== 'ZContents') continue;
      let buf;
      try {
        buf = inflateStream(s.bytes, fallbackUnzlib);
      } catch (_e) {
        continue;
      }
      try {
        geoMap.set(s.path, readEvdGeometry(buf, s.path));
      } catch (_e) {
        continue;
      }
    }
    if (geoMap.size === 0) return null;

    let mainPath = lib && lib.mainDrawing ? lib.mainDrawing.path + '/ZContents' : '';
    if (!mainPath || !geoMap.has(mainPath)) {
      let bestPath = '';
      let bestScore = -1;
      for (const [path, info] of geoMap.entries()) {
        const isComp = /MMCompTemplatesStg/i.test(path);
        const count = (info.shapes || []).filter(isDrawingShape).length;
        const score = (isComp ? 0 : 1e6) + count;
        if (score > bestScore) {
          bestScore = score;
          bestPath = path;
        }
      }
      mainPath = bestPath;
    }

    const mainGeo = geoMap.get(mainPath);
    if (!mainGeo) return null;

    // Check if EngView stored a pre-merged child stream under mainPath (Item 1 & Item 14)
    const mergedChild = findMergedChildStream(geoMap, mainPath);
    const effectiveMainGeo = mergedChild ? mergedChild.info : mainGeo;
    const effectiveMainPath = mergedChild ? mergedChild.path : mainPath;

    const mainDrawingName =
      (lib && lib.mainDrawing && lib.mainDrawing.name) || mainPath.replace(/\/ZContents$/, '');
    const mainShapes = (effectiveMainGeo.shapes || []).filter(isDrawingShape).map(function (s) {
      return { ...s, piece: s.piece || 'main' };
    });
    const mainFrames = extractPlacementFrames(mainGeo.shapes || []);
    const parentPlacementFrames = mainFrames.filter(isNonIdentityFrame);

    const componentPaths = [];
    const seenComp = new Set([mainPath, effectiveMainPath]);
    if (lib && Array.isArray(lib.components)) {
      for (const c of lib.components) {
        const p = c.path + '/ZContents';
        if (geoMap.has(p) && !seenComp.has(p)) {
          seenComp.add(p);
          componentPaths.push({ path: p, name: c.name });
        }
      }
    }
    for (const path of geoMap.keys()) {
      if (seenComp.has(path)) continue;
      if (/MMCompTemplatesStg/i.test(path)) {
        seenComp.add(path);
        componentPaths.push({ path, name: path.replace(/\/ZContents$/, '').split('/').pop() || path });
      }
    }

    const assembledShapes = mainShapes.slice();
    const seenKeys = new Set(mainShapes.map(shapeDedupKey));
    const components = [];

    for (let idx = 0; idx < componentPaths.length; idx++) {
      const comp = componentPaths[idx];
      const compGeo = geoMap.get(comp.path);
      if (!compGeo) continue;
      const localShapes = (compGeo.shapes || []).filter(isDrawingShape);
      const parentStorage = comp.path.replace(/\/ZContents$/, '');
      const txStreamObj =
        streamByPath.get(parentStorage + '/Transform') ||
        streamByPath.get(parentStorage + '/Placement');
      const compFrames = extractPlacementFrames(compGeo.shapes || []);
      const compFirstFrame = compFrames[0] || null;

      let transform;
      const parsedStreamTx = parseTransformStream(txStreamObj ? txStreamObj.bytes : undefined);
      if (parsedStreamTx) {
        transform = parsedStreamTx;
      } else if (compFirstFrame && isNonIdentityFrame(compFirstFrame)) {
        transform = buildFrameTransform(compFirstFrame, null, 'axes-frame');
      } else if (parentPlacementFrames[idx]) {
        transform = buildFrameTransform(parentPlacementFrames[idx], compFirstFrame, 'parent-frame');
      } else {
        transform = identityTransform2D('identity');
      }

      const compPiece = comp.name || ('component-' + (idx + 1));
      const transformedShapes = localShapes.map(function (s) {
        const ts = transformEvdShape(s, transform);
        ts.piece = compPiece;
        return ts;
      });
      let addedCount = 0;
      const addedShapes = [];
      for (let k = 0; k < transformedShapes.length; k++) {
        const ts = transformedShapes[k];
        const key = shapeDedupKey(ts);
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          assembledShapes.push(ts);
          addedShapes.push(ts);
          addedCount++;
        }
      }
      components.push({
        streamPath: comp.path,
        name: comp.name,
        transform,
        localShapes,
        transformedShapes,
        addedShapes,
        addedCount,
      });
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < assembledShapes.length; i++) {
      const s = assembledShapes[i];
      if (s.x1 < minX) minX = s.x1;
      if (s.x2 < minX) minX = s.x2;
      if (s.x1 > maxX) maxX = s.x1;
      if (s.x2 > maxX) maxX = s.x2;
      if (s.y1 < minY) minY = s.y1;
      if (s.y2 < minY) minY = s.y2;
      if (s.y1 > maxY) maxY = s.y1;
      if (s.y2 > maxY) maxY = s.y2;
    }

    return {
      mainStreamPath: effectiveMainPath,
      mainDrawingName,
      mainShapes,
      components,
      assembledShapes,
      usedMergedChild: !!mergedChild,
      minX: Number.isFinite(minX) ? minX : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0,
      maxY: Number.isFinite(maxY) ? maxY : 0,
      warnings: [],
    };
  }

  /** Item 1 & Item 14: Select EngView's merged child stream while preserving standalone parent creases. */
  function findMergedChildStream(geoMap, parentPath) {
    const parent = geoMap.get(parentPath);
    if (!parent) return null;
    const prefix = parentPath.replace(/\/ZContents$/, '/');
    const DRAWING_LAYERS = new Set(['Cutting', 'Creasing', 'CutCrease']);
    let best = null;
    for (const [path, info] of geoMap.entries()) {
      if (path === parentPath || !path.startsWith(prefix)) continue;
      if (!info.shapes || !info.shapes.length) continue;
      if (!info.shapes.every(function (s) { return DRAWING_LAYERS.has(s.layer); })) continue;
      const sameBox =
        Math.abs(info.minX - parent.minX) <= 1.0 && Math.abs(info.maxX - parent.maxX) <= 1.0 &&
        Math.abs(info.minY - parent.minY) <= 1.0 && Math.abs(info.maxY - parent.maxY) <= 1.0;
      if (!sameBox) continue;
      if (info.shapes.length >= parent.shapes.length) continue;
      if (!best || info.shapes.length > best.info.shapes.length) best = { path, info };
    }
    if (!best) return null;
    const lk = function (s) {
      return [
        Math.min(s.x1, s.x2).toFixed(2), Math.min(s.y1, s.y2).toFixed(2),
        Math.max(s.x1, s.x2).toFixed(2), Math.max(s.y1, s.y2).toFixed(2),
      ].join('|');
    };
    const childCreases = new Set();
    for (const s of best.info.shapes) {
      if (s.kind === 'line' && s.layer === 'Creasing') childCreases.add(lk(s));
    }
    const extraCreases = [];
    for (const s of (parent.shapes || [])) {
      if (s.kind !== 'line' || s.layer !== 'Creasing') continue;
      if (Math.hypot(s.x2 - s.x1, s.y2 - s.y1) < 0.5) continue;
      const inBox =
        s.x1 >= best.info.minX - 0.5 && s.x1 <= best.info.maxX + 0.5 &&
        s.x2 >= best.info.minX - 0.5 && s.x2 <= best.info.maxX + 0.5 &&
        s.y1 >= best.info.minY - 0.5 && s.y1 <= best.info.maxY + 0.5 &&
        s.y2 >= best.info.minY - 0.5 && s.y2 <= best.info.maxY + 0.5;
      if (!inBox) continue;
      const k = lk(s);
      if (!childCreases.has(k)) {
        childCreases.add(k);
        extraCreases.push(s);
      }
    }
    if (extraCreases.length > 0) {
      return { path: best.path, info: { ...best.info, shapes: best.info.shapes.concat(extraCreases) } };
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // Items 1, 2, 3, 4, 14, 15, 16: Arc rules, Feature-on-edge projection,
  // R-rule (fillet & extension replaces base), shared-knife vertex splitting,
  // and clean EngView merge (zero internal boundaries, zero duplicates).
  // ---------------------------------------------------------------------------

  function pointOnEdgeAtY(edge, y) {
    const dy = edge.y2 - edge.y1;
    if (Math.abs(dy) < 1e-6) return null;
    const minY = Math.min(edge.y1, edge.y2) - 0.05;
    const maxY = Math.max(edge.y1, edge.y2) + 0.05;
    if (y < minY || y > maxY) return null;
    const t = Math.max(0, Math.min(1, (y - edge.y1) / dy));
    return { x: edge.x1 + t * (edge.x2 - edge.x1), y: edge.y1 + t * dy };
  }

  function pointOnEdgeAtX(edge, x) {
    const dx = edge.x2 - edge.x1;
    if (Math.abs(dx) < 1e-6) return null;
    const minX = Math.min(edge.x1, edge.x2) - 0.05;
    const maxX = Math.max(edge.x1, edge.x2) + 0.05;
    if (x < minX || x > maxX) return null;
    const t = Math.max(0, Math.min(1, (x - edge.x1) / dx));
    return { x: edge.x1 + t * dx, y: edge.y1 + t * (edge.y2 - edge.y1) };
  }

  function distToSeg(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
    if (l2 < 1e-12) return Math.hypot(px - ax, py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2));
    return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
  }

  function sideOfLine(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
    return l < 1e-12 ? 0 : ((px - ax) * dy - (py - ay) * dx) / l;
  }

  function insideTri(qx, qy, ax, ay, bx, by, cx, cy, inset) {
    const a = sideOfLine(qx, qy, ax, ay, bx, by);
    const b = sideOfLine(qx, qy, bx, by, cx, cy);
    const c = sideOfLine(qx, qy, cx, cy, ax, ay);
    return (a >= -inset && b >= -inset && c >= -inset) || (a <= inset && b <= inset && c <= inset);
  }

  /** Item 3: Snap feature arc endpoints onto actual leaned straight edges at landing height. */
  function snapFeatureEndsToLeaningEdges(lines, arcs, maxSnapMM) {
    const tol = maxSnapMM == null ? 1.0 : maxSnapMM;
    const cutLines = lines.filter(function (l) { return l.type !== 'crease'; });
    if (!cutLines.length || !arcs.length) return arcs;
    return arcs.map(function (a) {
      if (a.type === 'crease') return a;
      const x1 = a.p1 ? a.p1.x : a.x1;
      const y1 = a.p1 ? a.p1.y : a.y1;
      const x2 = a.p3 ? a.p3.x : (a.p2 ? a.p2.x : a.x2);
      const y2 = a.p3 ? a.p3.y : (a.p2 ? a.p2.y : a.y2);
      const snapEnd = function (ex, ey) {
        let best = null;
        for (let i = 0; i < cutLines.length; i++) {
          const ln = cutLines[i];
          const dx = ln.x2 - ln.x1, dy = ln.y2 - ln.y1;
          const cand = Math.abs(dy) >= Math.abs(dx) ? pointOnEdgeAtY(ln, ey) : pointOnEdgeAtX(ln, ex);
          if (!cand) continue;
          const d = Math.hypot(cand.x - ex, cand.y - ey);
          if (d > 0.002 && d <= tol && (!best || d < best.dist)) {
            best = { x: cand.x, y: cand.y, dist: d };
          }
        }
        return best ? { x: best.x, y: best.y } : { x: ex, y: ey };
      };
      const sp1 = snapEnd(x1, y1);
      const sp2 = snapEnd(x2, y2);
      if (sp1.x === x1 && sp1.y === y1 && sp2.x === x2 && sp2.y === y2) return a;
      let cx = a.cx, cy = a.cy, r = a.r != null ? a.r : a.radius;
      if (Number.isFinite(cx) && Number.isFinite(cy)) {
        const mx = (sp1.x + sp2.x) / 2, my = (sp1.y + sp2.y) / 2;
        const cdx = sp2.x - sp1.x, cdy = sp2.y - sp1.y, cl = Math.hypot(cdx, cdy);
        if (cl > 1e-6) {
          const nx = -cdy / cl, ny = cdx / cl;
          const proj = (cx - mx) * nx + (cy - my) * ny;
          cx = mx + proj * nx;
          cy = my + proj * ny;
          r = Math.hypot(sp1.x - cx, sp1.y - cy);
        }
      }
      return {
        ...a,
        p1: sp1,
        p3: sp2,
        x1: sp1.x, y1: sp1.y,
        x2: sp2.x, y2: sp2.y,
        cx, cy, r, radius: r,
      };
    });
  }

  /** Item 1: Check if arc centre sits on its chord. */
  function isCenterOnChord(arc) {
    const x1 = arc.p1 ? arc.p1.x : arc.x1;
    const y1 = arc.p1 ? arc.p1.y : arc.y1;
    const x2 = arc.p3 ? arc.p3.x : (arc.p2 ? arc.p2.x : arc.x2);
    const y2 = arc.p3 ? arc.p3.y : (arc.p2 ? arc.p2.y : arc.y2);
    const cx = arc.cx, cy = arc.cy;
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return false;
    const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy);
    if (l < 1e-6) return false;
    const perp = Math.abs((cx - x1) * dy - (cy - y1) * dx) / l;
    if (perp > 0.01) return false;
    const t = ((cx - x1) * dx + (cy - y1) * dy) / (l * l);
    return t >= -0.01 && t <= 1.01;
  }

  /** Item 1: Check if both ends of an arc sit on an outer edge of the sheet box. */
  function isArcOnSheetEdge(arc, box, tol) {
    const t = tol == null ? 0.05 : tol;
    const x1 = arc.p1 ? arc.p1.x : arc.x1;
    const y1 = arc.p1 ? arc.p1.y : arc.y1;
    const x2 = arc.p3 ? arc.p3.x : (arc.p2 ? arc.p2.x : arc.x2);
    const y2 = arc.p3 ? arc.p3.y : (arc.p2 ? arc.p2.y : arc.y2);
    return (
      (Math.abs(x1 - box.minX) <= t && Math.abs(x2 - box.minX) <= t) ||
      (Math.abs(x1 - box.maxX) <= t && Math.abs(x2 - box.maxX) <= t) ||
      (Math.abs(y1 - box.minY) <= t && Math.abs(y2 - box.minY) <= t) ||
      (Math.abs(y1 - box.maxY) <= t && Math.abs(y2 - box.maxY) <= t)
    );
  }

  /** Item 1: Direct a sheet-edge arc so it curves INTO the blank material (recess). */
  function arcDrawCcwIntoMaterial(arc, box) {
    const x1 = arc.p1 ? arc.p1.x : arc.x1;
    const y1 = arc.p1 ? arc.p1.y : arc.y1;
    const x2 = arc.p3 ? arc.p3.x : (arc.p2 ? arc.p2.x : arc.x2);
    const y2 = arc.p3 ? arc.p3.y : (arc.p2 ? arc.p2.y : arc.y2);
    const cx = arc.cx, cy = arc.cy, r = arc.r != null ? arc.r : arc.radius;
    const a1 = Math.atan2(y1 - cy, x1 - cx);
    const a2 = Math.atan2(y2 - cy, x2 - cx);
    const minorCcw = ((a2 - a1 + Math.PI * 4) % (Math.PI * 2)) <= Math.PI;
    const tol = 0.05;
    const onLeft = Math.abs(x1 - box.minX) <= tol && Math.abs(x2 - box.minX) <= tol;
    const onRight = Math.abs(x1 - box.maxX) <= tol && Math.abs(x2 - box.maxX) <= tol;
    const onBottom = Math.abs(y1 - box.minY) <= tol && Math.abs(y2 - box.minY) <= tol;
    const onTop = Math.abs(y1 - box.maxY) <= tol && Math.abs(y2 - box.maxY) <= tol;
    if (!(onLeft || onRight || onBottom || onTop)) return minorCcw;
    const midX = (x1 + x2) / 2, midY = (y1 + y2) / 2;
    let ccwSweep = ((a2 - a1) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    if (ccwSweep < 1e-6) ccwSweep = Math.PI;
    const ccwMidAngle = a1 + ccwSweep / 2;
    const ccwMidX = cx + r * Math.cos(ccwMidAngle);
    const ccwMidY = cy + r * Math.sin(ccwMidAngle);
    return onLeft ? ccwMidX > midX : onRight ? ccwMidX < midX : onBottom ? ccwMidY > midY : ccwMidY < midY;
  }

  function hasCirclePartnerArc(a, allArcs) {
    const ax1 = a.p1 ? a.p1.x : a.x1, ay1 = a.p1 ? a.p1.y : a.y1;
    const ax2 = a.p3 ? a.p3.x : a.x2, ay2 = a.p3 ? a.p3.y : a.y2;
    const ar = a.r != null ? a.r : a.radius;
    for (let i = 0; i < allArcs.length; i++) {
      const o = allArcs[i];
      if (o === a) continue;
      const or = o.r != null ? o.r : o.radius;
      if (Math.hypot(o.cx - a.cx, o.cy - a.cy) > 0.05 || Math.abs(or - ar) > 0.05) continue;
      const ox1 = o.p1 ? o.p1.x : o.x1, oy1 = o.p1 ? o.p1.y : o.y1;
      const ox2 = o.p3 ? o.p3.x : o.x2, oy2 = o.p3 ? o.p3.y : o.y2;
      if (Math.hypot(ox1 - ax2, oy1 - ay2) <= 0.05 && Math.hypot(ox2 - ax1, oy2 - ay1) <= 0.05) return true;
    }
    return false;
  }

  /**
   * Item 1 (R rule): Trim straight base rules back to corner arcs/fillets, drop corner slivers,
   * split bulge lines, and strip any base line lying under an edit/extension.
   */
  function applyRRuleTrim(lines, arcs) {
    const ON_RULE_TOL = 0.02;
    const OFF_END_TOL = 0.05;
    const TANGENT_TOL_DEG = 5;
    const CORNER_ARC_MAX_DEV_DEG = 45;
    const MAX_APEX_RADII = 12;
    const SLIVER_INSET = 0.05;
    const OVERSHOOT_TOL = 0.5;
    const MIN_RULE_MM = 0.01;
    const BULGE_MIN_MM = 0.01;

    const work = lines.map(function (src) {
      return { src, ax: src.x1, ay: src.y1, bx: src.x2, by: src.y2, lo: 0, hi: 1, trimmed: false, dropped: false, cuts: [] };
    });
    let arcsTrimmed = 0;

    for (let ai = 0; ai < arcs.length; ai++) {
      const arc = arcs[ai];
      const r = arc.r != null ? arc.r : arc.radius;
      if (!(r > MIN_RULE_MM)) continue;
      const p1 = arc.p1 || { x: arc.x1, y: arc.y1 };
      const p3 = arc.p3 || { x: arc.x2, y: arc.y2 };
      const ends = [p1, p3];
      if (Math.hypot(p3.x - p1.x, p3.y - p1.y) < MIN_RULE_MM) continue;

      const hosts = [];
      let failed = false;
      for (let ei = 0; ei < 2; ei++) {
        const end = ends[ei];
        const hits = [];
        for (let i = 0; i < work.length; i++) {
          const w = work[i];
          if (w.src.type !== arc.type) continue;
          if (distToSeg(end.x, end.y, w.ax, w.ay, w.bx, w.by) > ON_RULE_TOL) continue;
          if (Math.hypot(end.x - w.ax, end.y - w.ay) <= OFF_END_TOL) continue;
          if (Math.hypot(end.x - w.bx, end.y - w.by) <= OFF_END_TOL) continue;
          hits.push(i);
        }
        if (hits.length !== 1) { failed = true; break; }
        hosts.push(hits[0]);
      }
      if (failed) continue;

      if (hosts[0] === hosts[1]) {
        const w = work[hosts[0]];
        const wLen = Math.hypot(w.bx - w.ax, w.by - w.ay);
        const t1 = ((p1.x - w.ax) * (w.bx - w.ax) + (p1.y - w.ay) * (w.by - w.ay)) / (wLen * wLen);
        const t2 = ((p3.x - w.ax) * (w.bx - w.ax) + (p3.y - w.ay) * (w.by - w.ay)) / (wLen * wLen);
        const cutLo = Math.max(0, Math.min(t1, t2));
        const cutHi = Math.min(1, Math.max(t1, t2));
        const a1b = Math.atan2(p1.y - arc.cy, p1.x - arc.cx);
        const a2b = Math.atan2(p3.y - arc.cy, p3.x - arc.cx);
        let sweep = arc.ccw === false ? a1b - a2b : a2b - a1b;
        while (sweep < 0) sweep += 2 * Math.PI;
        while (sweep >= 2 * Math.PI) sweep -= 2 * Math.PI;
        if (sweep > Math.PI + 1e-6) continue;
        const midA = a1b + (arc.ccw === false ? -sweep / 2 : sweep / 2);
        const stand = distToSeg(arc.cx + r * Math.cos(midA), arc.cy + r * Math.sin(midA), w.ax, w.ay, w.bx, w.by);
        if (stand <= BULGE_MIN_MM || cutHi - cutLo <= 1e-9) continue;
        w.cuts.push({ lo: cutLo, hi: cutHi });
        w.trimmed = true;
        arcsTrimmed++;
        continue;
      }

      const A = work[hosts[0]], B = work[hosts[1]];
      let maxDev = 0, measurable = true;
      for (let k = 0; k < 2; k++) {
        const w = k === 0 ? A : B, end = ends[k];
        const rLen = Math.hypot(end.x - arc.cx, end.y - arc.cy);
        const lLen = Math.hypot(w.bx - w.ax, w.by - w.ay);
        if (rLen < MIN_RULE_MM || lLen < MIN_RULE_MM) { measurable = false; break; }
        const cos = Math.min(1, Math.abs(((end.x - arc.cx) / rLen) * ((w.bx - w.ax) / lLen) + ((end.y - arc.cy) / rLen) * ((w.by - w.ay) / lLen)));
        maxDev = Math.max(maxDev, 90 - (Math.acos(cos) * 180) / Math.PI);
      }
      if (!measurable || maxDev > CORNER_ARC_MAX_DEV_DEG) continue;

      const a1 = Math.atan2(p1.y - arc.cy, p1.x - arc.cx);
      const a2 = Math.atan2(p3.y - arc.cy, p3.x - arc.cx);
      let drawnSweep = arc.ccw ? a2 - a1 : a1 - a2;
      while (drawnSweep < 0) drawnSweep += 2 * Math.PI;
      while (drawnSweep >= 2 * Math.PI) drawnSweep -= 2 * Math.PI;
      if (drawnSweep > Math.PI + 1e-6) continue;

      const d1x = A.bx - A.ax, d1y = A.by - A.ay, d2x = B.bx - B.ax, d2y = B.by - B.ay;
      const denom = d1x * d2y - d1y * d2x;
      if (Math.abs(denom) < 1e-9) continue;
      const tInt = ((B.ax - A.ax) * d2y - (B.ay - A.ay) * d2x) / denom;
      const px = A.ax + tInt * d1x, py = A.ay + tInt * d1y;
      if (Math.hypot(px - arc.cx, py - arc.cy) > MAX_APEX_RADII * r) continue;

      const plan = [];
      let bad = false;
      for (let k = 0; k < 2; k++) {
        const w = k === 0 ? A : B, end = ends[k];
        const wLen = Math.hypot(w.bx - w.ax, w.by - w.ay);
        const tEnd = ((end.x - w.ax) * (w.bx - w.ax) + (end.y - w.ay) * (w.by - w.ay)) / (wLen * wLen);
        const towardStart = (w.ax - end.x) * (px - end.x) + (w.ay - end.y) * (py - end.y) > 0;
        const towardEnd = (w.bx - end.x) * (px - end.x) + (w.by - end.y) * (py - end.y) > 0;
        if (towardStart === towardEnd) { bad = true; break; }
        const cutEnd = towardStart ? { x: w.ax, y: w.ay } : { x: w.bx, y: w.by };
        if (Math.hypot(cutEnd.x - end.x, cutEnd.y - end.y) > Math.hypot(px - end.x, py - end.y) + OVERSHOOT_TOL) {
          bad = true; break;
        }
        plan.push({ w, wi: hosts[k], t: Math.max(0, Math.min(1, tEnd)), keepStart: !towardStart });
      }
      if (bad) continue;

      for (let k = 0; k < plan.length; k++) {
        const st = plan[k];
        if (st.keepStart) st.w.hi = Math.min(st.w.hi, st.t);
        else st.w.lo = Math.max(st.w.lo, st.t);
        st.w.trimmed = true;
      }
      const touched = new Set(plan.map(function (st) { return st.wi; }));
      for (let i = 0; i < work.length; i++) {
        const w = work[i];
        if (touched.has(i) || w.dropped || w.src.type !== arc.type) continue;
        const checkPt = function (qx, qy) {
          if (!insideTri(qx, qy, px, py, p1.x, p1.y, p3.x, p3.y, SLIVER_INSET)) return false;
          return maxDev > TANGENT_TOL_DEG ? true : Math.hypot(qx - arc.cx, qy - arc.cy) > r + SLIVER_INSET;
        };
        if (checkPt(w.ax, w.ay) && checkPt(w.bx, w.by)) w.dropped = true;
      }
      arcsTrimmed++;
    }

    const trimmedOut = [];
    let linesTrimmed = 0;
    for (let i = 0; i < work.length; i++) {
      const w = work[i];
      if (w.dropped) continue;
      if (!w.trimmed) { trimmedOut.push(w.src); continue; }
      linesTrimmed++;
      const dx = w.bx - w.ax, dy = w.by - w.ay;
      let spans = [{ lo: w.lo, hi: w.hi }];
      for (let ci = 0; ci < w.cuts.length; ci++) {
        const cut = w.cuts[ci];
        const next = [];
        for (let si = 0; si < spans.length; si++) {
          const sp = spans[si];
          if (cut.lo > sp.lo + 1e-6) next.push({ lo: sp.lo, hi: Math.min(cut.lo, sp.hi) });
          if (cut.hi < sp.hi - 1e-6) next.push({ lo: Math.max(cut.hi, sp.lo), hi: sp.hi });
        }
        spans = next;
      }
      for (let si = 0; si < spans.length; si++) {
        const sp = spans[si];
        const x1 = w.ax + dx * sp.lo, y1 = w.ay + dy * sp.lo;
        const x2 = w.ax + dx * sp.hi, y2 = w.ay + dy * sp.hi;
        if (Math.hypot(x2 - x1, y2 - y1) > MIN_RULE_MM) {
          trimmedOut.push({ ...w.src, x1, y1, x2, y2 });
        }
      }
    }

    // Extension replaces side: strip any base line span overlapped by a collinear same-type edit/extension
    const noBaseUnderEdit = [];
    let baseLinesStripped = 0;
    for (let i = 0; i < trimmedOut.length; i++) {
      const a = trimmedOut[i];
      const adx = a.x2 - a.x1, ady = a.y2 - a.y1, aLen = Math.hypot(adx, ady);
      if (aLen < 1e-6) continue;
      const ux = adx / aLen, uy = ady / aLen;
      const cuts = [];
      for (let j = 0; j < trimmedOut.length; j++) {
        if (i === j) continue;
        const b = trimmedOut[j];
        if (b.type !== a.type) continue;
        const bLen = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
        if (bLen >= aLen - 0.05 || bLen < 1e-6) continue;
        const d1 = Math.abs((b.x1 - a.x1) * uy - (b.y1 - a.y1) * ux);
        const d2 = Math.abs((b.x2 - a.x1) * uy - (b.y2 - a.y1) * ux);
        if (d1 > 0.05 || d2 > 0.05) continue;
        const t1 = ((b.x1 - a.x1) * ux + (b.y1 - a.y1) * uy) / aLen;
        const t2 = ((b.x2 - a.x1) * ux + (b.y2 - a.y1) * uy) / aLen;
        const lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(1, Math.max(t1, t2));
        if (hi - lo > 1e-4) cuts.push([lo, hi]);
      }
      if (!cuts.length) { noBaseUnderEdit.push(a); continue; }
      baseLinesStripped++;
      let spans = [[0, 1]];
      for (let ci = 0; ci < cuts.length; ci++) {
        const lo = cuts[ci][0], hi = cuts[ci][1];
        const next = [];
        for (let si = 0; si < spans.length; si++) {
          const s0 = spans[si][0], s1 = spans[si][1];
          if (lo > s0 + 1e-5) next.push([s0, Math.min(lo, s1)]);
          if (hi < s1 - 1e-5) next.push([Math.max(hi, s0), s1]);
        }
        spans = next;
      }
      for (let si = 0; si < spans.length; si++) {
        const nx1 = a.x1 + adx * spans[si][0], ny1 = a.y1 + ady * spans[si][0];
        const nx2 = a.x1 + adx * spans[si][1], ny2 = a.y1 + ady * spans[si][1];
        if (Math.hypot(nx2 - nx1, ny2 - ny1) > 0.05) {
          noBaseUnderEdit.push({ ...a, x1: nx1, y1: ny1, x2: nx2, y2: ny2 });
        }
      }
    }
    return { lines: noBaseUnderEdit, arcsTrimmed, linesTrimmed, baseLinesStripped };
  }

  /**
   * Items 1, 2, 14, 15, 16: Full clean pipeline for imported EVD/EVR geometry:
   *  1. Snap floating feature ends onto leaned edges (Item 3)
   *  2. Arc rules: sheet-edge arcs curve INTO material; unpaired chord-center arcs -> straight run (Item 1)
   *  3. R rule: curve replaces corner & extension replaces side (Item 1)
   *  4. Split every cut at shared vertices (T-junctions + X-crossings) & snap 0.015 mm cracks (Items 2, 15, 16)
   *  5. Merge to zero duplicates & zero internal cut boundaries while preserving all standalone creases (Items 1, 14)
   */
  function finalizeImportedEvdGeometry(rawLines, rawArcs, boxOverride) {
    const lines0 = (rawLines || []).map(function (l) { return { ...l, piece: l.piece || 'main' }; });
    const arcs0 = (rawArcs || []).map(function (a) { return { ...a, piece: a.piece || 'main' }; });

    // Step 1: Snap feature ends onto actual leaned edges (Item 3)
    const snappedArcs = snapFeatureEndsToLeaningEdges(lines0, arcs0, 1.0);

    // Compute blank box
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < lines0.length; i++) {
      const l = lines0[i];
      minX = Math.min(minX, l.x1, l.x2); maxX = Math.max(maxX, l.x1, l.x2);
      minY = Math.min(minY, l.y1, l.y2); maxY = Math.max(maxY, l.y1, l.y2);
    }
    for (let i = 0; i < snappedArcs.length; i++) {
      const a = snappedArcs[i];
      const p1 = a.p1 || { x: a.x1, y: a.y1 }, p3 = a.p3 || { x: a.x2, y: a.y2 };
      minX = Math.min(minX, p1.x, p3.x); maxX = Math.max(maxX, p1.x, p3.x);
      minY = Math.min(minY, p1.y, p3.y); maxY = Math.max(maxY, p1.y, p3.y);
    }
    const box = boxOverride || {
      minX: Number.isFinite(minX) ? minX : 0, minY: Number.isFinite(minY) ? minY : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0, maxY: Number.isFinite(maxY) ? maxY : 0,
    };

    // Step 2: Arc rules (Item 1)
    const linesAfterArcs = lines0.slice();
    const keptArcs = [];
    let straightRunArcs = 0;
    let edgeInwardArcs = 0;
    for (let i = 0; i < snappedArcs.length; i++) {
      const a = snappedArcs[i];
      const p1 = a.p1 || { x: a.x1, y: a.y1 };
      const p3 = a.p3 || { x: a.x2, y: a.y2 };
      if (isArcOnSheetEdge(a, box, 0.05)) {
        const ccw = arcDrawCcwIntoMaterial(a, box);
        if (ccw !== a.ccw) edgeInwardArcs++;
        keptArcs.push({ ...a, ccw });
      } else if (isCenterOnChord(a) && !hasCirclePartnerArc(a, snappedArcs)) {
        straightRunArcs++;
        linesAfterArcs.push({
          name: a.name || '',
          layer: a.layer || 'Cutting',
          type: a.type || 'cut',
          piece: a.piece || 'main',
          x1: p1.x, y1: p1.y, x2: p3.x, y2: p3.y,
        });
      } else {
        keptArcs.push(a);
      }
    }

    // Step 3: R rule (Item 1)
    const rRes = applyRRuleTrim(linesAfterArcs, keptArcs);

    // Step 4: Split every cut rule at shared points (T-junctions + X-crossings) & snap 0.015 mm cracks (Items 2, 15, 16)
    const cuts = rRes.lines.filter(function (l) { return l.type !== 'crease' && l.type !== 'perf'; });
    const creasesAndPerfs = rRes.lines.filter(function (l) { return l.type === 'crease' || l.type === 'perf'; });
    const endpoints = [];
    for (let i = 0; i < cuts.length; i++) {
      endpoints.push({ x: cuts[i].x1, y: cuts[i].y1 }, { x: cuts[i].x2, y: cuts[i].y2 });
    }
    for (let i = 0; i < keptArcs.length; i++) {
      if (keptArcs[i].type === 'crease') continue;
      const p1 = keptArcs[i].p1 || { x: keptArcs[i].x1, y: keptArcs[i].y1 };
      const p3 = keptArcs[i].p3 || { x: keptArcs[i].x2, y: keptArcs[i].y2 };
      endpoints.push(p1, p3);
    }

    const tTol = 0.05, snapTol = 0.015;
    const splits = cuts.map(function () { return [0, 1]; });
    for (let i = 0; i < cuts.length; i++) {
      const a = cuts[i];
      const dx = a.x2 - a.x1, dy = a.y2 - a.y1, l2 = dx * dx + dy * dy;
      if (l2 < 1e-8) continue;
      const len = Math.sqrt(l2);
      for (let ei = 0; ei < endpoints.length; ei++) {
        const pt = endpoints[ei];
        const t = ((pt.x - a.x1) * dx + (pt.y - a.y1) * dy) / l2;
        if (t * len <= tTol || (1 - t) * len <= tTol) continue;
        const px = a.x1 + t * dx, py = a.y1 + t * dy;
        if (Math.hypot(pt.x - px, pt.y - py) <= tTol) splits[i].push(t);
      }
    }
    for (let i = 0; i < cuts.length; i++) {
      const a = cuts[i], adx = a.x2 - a.x1, ady = a.y2 - a.y1, aLen = Math.hypot(adx, ady);
      if (aLen < 1e-4) continue;
      for (let j = i + 1; j < cuts.length; j++) {
        const b = cuts[j], bdx = b.x2 - b.x1, bdy = b.y2 - b.y1, bLen = Math.hypot(bdx, bdy);
        if (bLen < 1e-4) continue;
        const denom = adx * bdy - ady * bdx;
        if (Math.abs(denom) <= 1e-7 * aLen * bLen) continue;
        const t = ((b.x1 - a.x1) * bdy - (b.y1 - a.y1) * bdx) / denom;
        const u = ((b.x1 - a.x1) * ady - (b.y1 - a.y1) * adx) / denom;
        const ea = tTol / aLen, eb = tTol / bLen;
        if (t > ea && t < 1 - ea && u > eb && u < 1 - eb) {
          splits[i].push(t);
          splits[j].push(u);
        }
      }
    }

    const canonVerts = [];
    const snapPt = function (x, y) {
      for (let i = 0; i < canonVerts.length; i++) {
        if (Math.hypot(canonVerts[i].x - x, canonVerts[i].y - y) <= snapTol) return canonVerts[i];
      }
      const v = { x, y };
      canonVerts.push(v);
      return v;
    };

    const splitCuts = [];
    let cutSplits = 0;
    for (let i = 0; i < cuts.length; i++) {
      const a = cuts[i];
      const ts = splits[i].sort(function (p, q) { return p - q; });
      const uniq = [ts[0]];
      for (let k = 1; k < ts.length; k++) if (ts[k] - uniq[uniq.length - 1] > 1e-5) uniq.push(ts[k]);
      if (uniq.length > 2) cutSplits += uniq.length - 2;
      for (let k = 0; k + 1 < uniq.length; k++) {
        const p1 = snapPt(a.x1 + (a.x2 - a.x1) * uniq[k], a.y1 + (a.y2 - a.y1) * uniq[k]);
        const p2 = snapPt(a.x1 + (a.x2 - a.x1) * uniq[k + 1], a.y1 + (a.y2 - a.y1) * uniq[k + 1]);
        if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 0.05) {
          splitCuts.push({ ...a, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
        }
      }
    }

    // Step 5: Merge to zero duplicates & zero internal cut boundaries (Items 1, 9, 14)
    const segKey = function (l) {
      const a = l.x1.toFixed(2) + ',' + l.y1.toFixed(2);
      const b = l.x2.toFixed(2) + ',' + l.y2.toFixed(2);
      return a <= b ? a + '|' + b : b + '|' + a;
    };
    const creaseSet = new Set();
    const finalCreases = [];
    for (let i = 0; i < creasesAndPerfs.length; i++) {
      const c = creasesAndPerfs[i];
      const k = c.type + '|' + segKey(c);
      if (creaseSet.has(k)) continue;
      creaseSet.add(k);
      if (c.type === 'crease') creaseSet.add('CR|' + segKey(c));
      finalCreases.push(c);
    }

    const cutMap = new Map();
    const finalCuts = [];
    let droppedDuplicates = 0;
    let droppedInternalBoundaries = 0;
    for (let i = 0; i < splitCuts.length; i++) {
      const c = splitCuts[i];
      const sk = segKey(c);
      if (creaseSet.has('CR|' + sk)) {
        droppedInternalBoundaries++;
        continue;
      }
      const existing = cutMap.get(sk);
      if (existing) {
        droppedDuplicates++;
        if (c.piece && existing.piece && c.piece !== existing.piece) {
          const sh = new Set(existing.shared || [existing.piece]);
          sh.add(c.piece);
          existing.shared = Array.from(sh);
        }
        continue;
      }
      cutMap.set(sk, c);
      finalCuts.push(c);
    }

    // Deduplicate arcs while preserving direction for two-half circular holes
    const arcSeen = new Set();
    const finalArcs = [];
    for (let i = 0; i < keptArcs.length; i++) {
      const a = keptArcs[i];
      const p1 = a.p1 || { x: a.x1, y: a.y1 };
      const p3 = a.p3 || { x: a.x2, y: a.y2 };
      const ak = [a.type, Number(a.cx).toFixed(2), Number(a.cy).toFixed(2), p1.x.toFixed(2), p1.y.toFixed(2), p3.x.toFixed(2), p3.y.toFixed(2)].join('|');
      if (arcSeen.has(ak)) continue;
      arcSeen.add(ak);
      finalArcs.push(a);
    }

    const report = {
      chordArcsFlattened: straightRunArcs,
      straightRunArcs,
      edgeInwardArcs,
      arcsTrimmed: rRes.arcsTrimmed,
      linesTrimmed: rRes.linesTrimmed,
      baseLinesStripped: rRes.baseLinesStripped,
      cutSplits,
      droppedDuplicates,
      internalCutsRemoved: droppedInternalBoundaries,
      droppedInternalBoundaries,
      creaseCount: finalCreases.length,
      cutCount: finalCuts.length,
    };

    return {
      lines: finalCuts.concat(finalCreases),
      arcs: finalArcs,
      report,
      stats: report,
    };
  }

  /** Item 4: Populate namedParams map with FIRST name declaring the value. */
  function extractNamedParamsFirstWins(evdInfo, lib) {
    const out = {};
    const seen = new Set();
    const record = function (name, value) {
      if (!name) return;
      const key = String(name).trim().toUpperCase();
      if (!key || seen.has(key)) return;
      if (typeof value === 'number' && Number.isFinite(value)) {
        seen.add(key);
        out[String(name).trim()] = value;
      }
    };
    if (lib && lib.mainDrawing && lib.mainDrawing.table && Array.isArray(lib.mainDrawing.table.params)) {
      for (const p of lib.mainDrawing.table.params) record(p.name, p.value);
    }
    if (evdInfo && Array.isArray(evdInfo.params)) {
      for (const p of evdInfo.params) record(p.name, p.value);
    }
    return out;
  }

  const api = {
    inflateStream,
    dedupeFirstNameWins,
    normalizeLibraryTable,
    readAllStreamsAndPickPrimary,
    extractPlacementFrames,
    buildFrameTransform,
    parseTransformStream,
    transformPoint2D,
    transformEvdShape,
    assembleEvdComponents,
    findMergedChildStream,
    pointOnEdgeAtY,
    pointOnEdgeAtX,
    snapFeatureEndsToLeaningEdges,
    isCenterOnChord,
    isArcOnSheetEdge,
    arcDrawCcwIntoMaterial,
    applyRRuleTrim,
    finalizeImportedEvdGeometry,
    extractNamedParamsFirstWins,
  };

  root.__MSCAD_EVD__ = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
