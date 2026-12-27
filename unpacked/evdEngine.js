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
    const ends = a <= b ? a + '>' + b : b + '>' + a;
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

    const mainDrawingName =
      (lib && lib.mainDrawing && lib.mainDrawing.name) || mainPath.replace(/\/ZContents$/, '');
    const mainShapes = (mainGeo.shapes || []).filter(isDrawingShape);
    const mainFrames = extractPlacementFrames(mainGeo.shapes || []);
    const parentPlacementFrames = mainFrames.filter(isNonIdentityFrame);

    const componentPaths = [];
    const seenComp = new Set([mainPath]);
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

      const transformedShapes = localShapes.map(function (s) {
        return transformEvdShape(s, transform);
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
      mainStreamPath: mainPath,
      mainDrawingName,
      mainShapes,
      components,
      assembledShapes,
      minX: Number.isFinite(minX) ? minX : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0,
      maxY: Number.isFinite(maxY) ? maxY : 0,
      warnings: [],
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
    extractNamedParamsFirstWins,
  };

  root.__MSCAD_EVD__ = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
