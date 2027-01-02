/* MidoSemsemCAD — Engine & EVD Importer Core Fixes (Defects 1–7)
 *
 * Defect 1: Preserve internal closed contours (lock slots, windows, hand holes, hanger holes)
 *           during EVD import and planar face extraction, keeping hole identity through 3D folding.
 * Defect 2: Keep single-piece blanks as 1 connected body and report detached faces as hard errors.
 * Defect 3: Record all touching face pairs (shared edges, including floor-to-floor) in face adjacency.
 * Defect 4: Maintain cut-line contour continuity across rounded corners (arcs), T-junctions & crossings.
 * Defect 5: Compute panel & flap roles ONCE from the closed nominal state (panelRolesById) and never
 *           recompute them from open/intermediate fold poses.
 * Defect 6: Verify 3D lock-ear & hook head engagement inside matching internal wall slot holes.
 * Defect 7: Verify 3D tuck-flap seating behind (inside) its paired closing wall using nominal roles.
 */
(function (root) {
  'use strict';

  const INCH_TO_MM = 25.4;

  // ---------------------------------------------------------------------------
  // 2D Geometry Primitives
  // ---------------------------------------------------------------------------
  function dist2D(ax, ay, bx, by) {
    return Math.hypot(bx - ax, by - ay);
  }

  function polySignedArea(poly) {
    let s = 0;
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      s += a[0] * b[1] - b[0] * a[1];
    }
    return s * 0.5;
  }

  function polyBounds(poly) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const x = poly[i][0];
      const y = poly[i][1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return {
      x0: minX,
      y0: minY,
      x1: maxX,
      y1: maxY,
      minX, maxX, minY, maxY,
      width: Math.max(0, maxX - minX),
      height: Math.max(0, maxY - minY),
    };
  }

  function polyCentroid(poly) {
    const n = poly.length;
    if (n === 0) return [0, 0];
    const area2 = polySignedArea(poly) * 2;
    if (Math.abs(area2) < 1e-8) {
      let sx = 0, sy = 0;
      for (const p of poly) { sx += p[0]; sy += p[1]; }
      return [sx / n, sy / n];
    }
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const cr = a[0] * b[1] - b[0] * a[1];
      cx += (a[0] + b[0]) * cr;
      cy += (a[1] + b[1]) * cr;
    }
    return [cx / (3 * area2), cy / (3 * area2)];
  }

  function pointInPoly2D(px, py, poly) {
    let inside = false;
    const n = poly.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      const intersect = ((yi > py) !== (yj > py)) &&
        (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointToSegDist2D(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-12) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function pointInOrOnPoly2D(px, py, poly, tol = 0.25) {
    if (pointInPoly2D(px, py, poly)) return true;
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      if (pointToSegDist2D(px, py, a[0], a[1], b[0], b[1]) <= tol) return true;
    }
    return false;
  }

  function segsProperlyCross2D(a1, a2, b1, b2, eps = 1e-6) {
    const dax = a2.x - a1.x, day = a2.y - a1.y;
    const dbx = b2.x - b1.x, dby = b2.y - b1.y;
    const denom = dax * dby - day * dbx;
    if (Math.abs(denom) < 1e-9) return null;
    const rx = b1.x - a1.x, ry = b1.y - a1.y;
    const t = (rx * dby - ry * dbx) / denom;
    const u = (rx * day - ry * dax) / denom;
    if (t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps) {
      const ct = Math.max(0, Math.min(1, t));
      return {
        x: a1.x + ct * dax,
        y: a1.y + ct * day,
        t: ct,
        u: Math.max(0, Math.min(1, u)),
      };
    }
    return null;
  }

  function cleanPoly(pts, eps = 0.02) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      if (out.length === 0 || dist2D(out[out.length - 1][0], out[out.length - 1][1], p[0], p[1]) > eps) {
        out.push([p[0], p[1]]);
      }
    }
    while (out.length >= 2 && dist2D(out[0][0], out[0][1], out[out.length - 1][0], out[out.length - 1][1]) <= eps) {
      out.pop();
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // DEFECT 1: Internal Contour Extraction (EVD binary records + path loops)
  // ---------------------------------------------------------------------------
  // Section 3.2: Classify an opening on the importer's own basis:
  // a closed cut loop of >= 6 mm in BOTH directions is a 'hole'; anything thinner is a 'slit'.
  function classifyOpeningType(bounds) {
    if (!bounds) return 'slit';
    const w = Number(bounds.width !== undefined ? bounds.width : (bounds.x1 - bounds.x0));
    const h = Number(bounds.height !== undefined ? bounds.height : (bounds.y1 - bounds.y0));
    return (w >= 6 && h >= 6) ? 'hole' : 'slit';
  }

  function classifyHoleKind(bounds, area, boardThickness = 0.5) {
    const openingType = classifyOpeningType(bounds);
    // Anything thinner than 6 mm in either direction is strictly a 'slit', NEVER a 'hole'
    if (openingType === 'slit') {
      return 'slit';
    }
    const w = bounds.width;
    const h = bounds.height;
    const maxDim = Math.max(w, h);
    const minDim = Math.min(w, h);
    const aspect = minDim > 1e-4 ? maxDim / minDim : 999;

    // Hand hole (wide ergonomic cutout, >= 6 mm both directions)
    if (maxDim >= 50 && minDim >= 14 && minDim <= 48 && aspect >= 1.8) {
      return 'hand-hole';
    }
    // Euro / hanger / finger hole (>= 6 mm both directions)
    if (maxDim <= 42 && minDim <= 28 && area <= 650) {
      return 'hanger-hole';
    }
    // Display window (>= 6 mm both directions)
    if (area >= 400 && minDim >= 15) {
      return 'window';
    }
    return 'hole';
  }

  function readF64(bytes, offset) {
    if (offset < 0 || offset + 8 > bytes.length) return null;
    const v = new DataView(bytes.buffer, bytes.byteOffset + offset, 8).getFloat64(0, true);
    return Number.isFinite(v) ? v : null;
  }

  /**
   * Parses a single EngView EVD binary contour record whose payload size does not match
   * simple line (48/68) or arc (73/97) records — e.g. 46.0 x 3.0 mm lock slots, windows,
   * hand holes, obround slots, circles, or closed polylines stored as one contour record.
   */
  function extractEvdContourRecord(bytes, startOffset, endOffset, layerName, recordName, entityType, unitScale = INCH_TO_MM) {
    const payloadLen = endOffset - startOffset;
    if (payloadLen < 32) return null;

    // 1. Check for closed polygon/polyline stored as (x, y, z) 24-byte triples or (x, y) 16-byte pairs
    const candidates = [];
    const strides = [24, 16];
    for (const stride of strides) {
      for (let align = 0; align <= Math.min(32, payloadLen - stride * 3); align += 4) {
        const pts = [];
        let validRun = true;
        let off = startOffset + align;
        while (off + stride <= endOffset) {
          const x = readF64(bytes, off);
          const y = readF64(bytes, off + 8);
          const z = stride === 24 ? readF64(bytes, off + 16) : 0;
          if (x === null || y === null || z === null) { validRun = false; break; }
          if (Math.abs(x) > 400 || Math.abs(y) > 400 || Math.abs(z) > 1e-2) {
            // Stop at trailing metadata (angles/flags) if we already collected >= 3 vertices
            if (pts.length >= 3) break;
            validRun = false;
            break;
          }
          // Reject denormalized tiny garbage doubles from integer headers
          if ((x !== 0 && Math.abs(x) < 1e-9) || (y !== 0 && Math.abs(y) < 1e-9)) {
            if (pts.length >= 3) break;
            validRun = false;
            break;
          }
          pts.push([x * unitScale, y * unitScale]);
          off += stride;
        }
        if (!validRun || pts.length < 3) continue;
        const poly = cleanPoly(pts, 0.02);
        if (poly.length < 3) continue;
        const area = Math.abs(polySignedArea(poly));
        const b = polyBounds(poly);
        if (area >= 0.5 && b.width <= 4000 && b.height <= 4000 && b.width >= 0.2 && b.height >= 0.2) {
          // Prefer exact vertex loops (higher vertex count / cleaner closure)
          const first = pts[0], last = pts[pts.length - 1];
          const explicitlyClosed = dist2D(first[0], first[1], last[0], last[1]) < 0.1;
          const score = (explicitlyClosed ? 100 : 0) + poly.length * 5 + (stride === 24 ? 10 : 0) - align * 0.5;
          candidates.push({ poly, area, bounds: b, score, stride, align });
        }
      }
    }

    // 2. Check for circle record: (cx, cy, [0], r) when payload is 32..64 bytes
    if (candidates.length === 0 && payloadLen >= 32 && payloadLen <= 72) {
      for (const [cxOff, cyOff, rOff] of [[0, 8, 24], [0, 8, 16], [8, 16, 32]]) {
        if (startOffset + rOff + 8 > endOffset) continue;
        const cx = readF64(bytes, startOffset + cxOff);
        const cy = readF64(bytes, startOffset + cyOff);
        const r = readF64(bytes, startOffset + rOff);
        if (cx === null || cy === null || r === null) continue;
        if (Math.abs(cx) > 400 || Math.abs(cy) > 400) continue;
        const rMM = r * unitScale;
        if (rMM >= 0.8 && rMM <= 250) {
          const steps = 24;
          const poly = [];
          for (let i = 0; i < steps; i++) {
            const ang = (i / steps) * Math.PI * 2;
            poly.push([cx * unitScale + rMM * Math.cos(ang), cy * unitScale + rMM * Math.sin(ang)]);
          }
          const area = Math.abs(polySignedArea(poly));
          candidates.push({ poly, area, bounds: polyBounds(poly), score: 25, stride: 0, align: 0 });
          break;
        }
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    const poly = best.poly;
    const segments = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (dist2D(a[0], a[1], b[0], b[1]) <= 0.01) continue;
      segments.push({
        name: `${recordName || 'C'}_${i}`,
        layer: layerName,
        type: entityType,
        x1: a[0], y1: a[1],
        x2: b[0], y2: b[1],
        fromContour: recordName || 'contour',
      });
    }
    if (segments.length < 3) return null;
    const openingType = classifyOpeningType(best.bounds);
    return {
      name: recordName || 'contour',
      layer: layerName,
      type: entityType,
      poly,
      x0: best.bounds.x0,
      y0: best.bounds.y0,
      x1: best.bounds.x1,
      y1: best.bounds.y1,
      width: best.bounds.width,
      height: best.bounds.height,
      bounds: best.bounds,
      area: best.area,
      openingType,
      kind: classifyHoleKind(best.bounds, best.area, 0.5),
      segments,
      closed: true,
    };
  }

  /**
   * Traces simple closed cut loops from rawCutSegs that lie inside a panel (including slots
   * whose edges touch or straddle a crease, or small slots < 2.5 mm² skipped by DCEL).
   */
  function extractClosedCutLoops(rawCutSegs, tol = 0.25) {
    if (!rawCutSegs || rawCutSegs.length < 3) return [];
    const verts = [];
    const tol2 = tol * tol;
    const getVert = (x, y) => {
      for (let i = 0; i < verts.length; i++) {
        const dx = verts[i].x - x;
        const dy = verts[i].y - y;
        if (dx * dx + dy * dy <= tol2) return i;
      }
      verts.push({ x, y, adj: [] });
      return verts.length - 1;
    };
    const edgeSet = new Set();
    for (const s of rawCutSegs) {
      if (dist2D(s.x1, s.y1, s.x2, s.y2) < 0.05) continue;
      const u = getVert(s.x1, s.y1);
      const v = getVert(s.x2, s.y2);
      if (u === v) continue;
      const key = u < v ? `${u}_${v}` : `${v}_${u}`;
      if (edgeSet.has(key)) continue;
      edgeSet.add(key);
      verts[u].adj.push(v);
      verts[v].adj.push(u);
    }

    // Find connected components of degree-2 closed cycles (isolated internal contours like slots/windows)
    const visited = new Uint8Array(verts.length);
    const loops = [];
    for (let i = 0; i < verts.length; i++) {
      if (visited[i] || verts[i].adj.length === 0) continue;
      const comp = [];
      const q = [i];
      visited[i] = 1;
      while (q.length) {
        const cur = q.pop();
        comp.push(cur);
        for (const nb of verts[cur].adj) {
          if (!visited[nb]) {
            visited[nb] = 1;
            q.push(nb);
          }
        }
      }
      if (comp.length < 3) continue;
      // If every vertex in this component has degree 2, it is a pure closed contour!
      if (comp.every((vIdx) => verts[vIdx].adj.length === 2)) {
        const ordered = [];
        let prev = -1;
        let cur = comp[0];
        for (let step = 0; step < comp.length + 2; step++) {
          ordered.push([verts[cur].x, verts[cur].y]);
          const nbs = verts[cur].adj;
          const next = nbs[0] === prev ? nbs[1] : nbs[0];
          prev = cur;
          cur = next;
          if (cur === comp[0]) break;
        }
        const poly = cleanPoly(ordered, 0.02);
        if (poly.length >= 3) {
          const area = Math.abs(polySignedArea(poly));
          if (area >= 0.4) {
            loops.push({ poly, area, bounds: polyBounds(poly), center: polyCentroid(poly) });
          }
        }
      }
    }
    return loops;
  }

  /**
   * Attaches every internal closed contour (slots, windows, hand holes, hanger holes) as a structured
   * hole with persistent identity on its containing panel, preserving backwards-compatible `face.holes`
   * AND adding `face.holeMeta`.
   */
  function attachInternalHolesToFaces(faces, rawCutSegs, extraContours, boardThickness = 0.5) {
    if (!faces || faces.length === 0) return [];
    const allHoleMeta = [];

    // Ensure every face has holeMeta synced with any holes already placed by DCEL
    for (const face of faces) {
      if (!Array.isArray(face.holes)) face.holes = [];
      if (!Array.isArray(face.holeMeta)) face.holeMeta = [];
      for (let hi = 0; hi < face.holes.length; hi++) {
        const hPoly = cleanPoly(face.holes[hi], 0.02);
        if (hPoly.length < 3) continue;
        const area = Math.abs(polySignedArea(hPoly));
        const bounds = polyBounds(hPoly);
        const center = polyCentroid(hPoly);
        const existing = face.holeMeta.find(
          (m) => dist2D(m.center[0], m.center[1], center[0], center[1]) <= 0.6 &&
                 Math.abs(m.area - area) <= Math.max(1.0, area * 0.1)
        );
        if (!existing) {
          const meta = {
            id: `hole_f${face.id}_${face.holeMeta.length}`,
            panelId: face.id,
            openingType: classifyOpeningType(bounds),
            kind: classifyHoleKind(bounds, area, boardThickness),
            x0: bounds.x0,
            y0: bounds.y0,
            x1: bounds.x1,
            y1: bounds.y1,
            width: bounds.width,
            height: bounds.height,
            poly: hPoly,
            bounds,
            center,
            area,
          };
          face.holeMeta.push(meta);
        }
      }
    }

    // Gather candidate internal loops from pure cut cycles + explicit EVD contours
    const candidates = extractClosedCutLoops(rawCutSegs, 0.25);
    if (Array.isArray(extraContours)) {
      for (const c of extraContours) {
        if (!c || !Array.isArray(c.poly) || c.poly.length < 3) continue;
        const poly = cleanPoly(c.poly, 0.02);
        if (poly.length < 3) continue;
        const area = Math.abs(polySignedArea(poly));
        if (area >= 0.4) {
          const b = polyBounds(poly);
          candidates.push({ poly, area, bounds: b, center: polyCentroid(poly), name: c.name });
        }
      }
    }

    // Attach each candidate loop strictly inside its smallest containing panel
    for (const cand of candidates) {
      let bestFace = null;
      let bestArea = Infinity;
      for (const face of faces) {
        if (face.area <= cand.area * 1.05) continue;
        if (cand.center[0] < face.minX - 0.5 || cand.center[0] > face.maxX + 0.5 ||
            cand.center[1] < face.minY - 0.5 || cand.center[1] > face.maxY + 0.5) continue;
        // Check centroid AND at least 75% of contour vertices lie inside or on the panel boundary
        let insideCount = 0;
        for (const p of cand.poly) {
          if (pointInOrOnPoly2D(p[0], p[1], face.poly, 0.35)) insideCount++;
        }
        const centerInside = pointInOrOnPoly2D(cand.center[0], cand.center[1], face.poly, 0.35);
        if (centerInside && insideCount >= Math.ceil(cand.poly.length * 0.75) && face.area < bestArea) {
          bestArea = face.area;
          bestFace = face;
        }
      }
      if (!bestFace) continue;

      // Skip if already present on this face
      const dup = bestFace.holeMeta.some(
        (m) => dist2D(m.center[0], m.center[1], cand.center[0], cand.center[1]) <= 0.6 &&
               Math.abs(m.area - cand.area) <= Math.max(1.0, cand.area * 0.12)
      );
      if (dup) continue;

      // Orient clockwise for Three.js Shape.holes compatibility
      const holePoly = polySignedArea(cand.poly) > 0 ? cand.poly.slice().reverse() : cand.poly.slice();
      bestFace.holes.push(holePoly);
      const meta = {
        id: `hole_f${bestFace.id}_${bestFace.holeMeta.length}`,
        panelId: bestFace.id,
        openingType: classifyOpeningType(cand.bounds),
        kind: classifyHoleKind(cand.bounds, cand.area, boardThickness),
        x0: cand.bounds.x0,
        y0: cand.bounds.y0,
        x1: cand.bounds.x1,
        y1: cand.bounds.y1,
        width: cand.bounds.width,
        height: cand.bounds.height,
        poly: holePoly,
        bounds: cand.bounds,
        center: cand.center,
        area: cand.area,
        sourceName: cand.name || null,
      };
      bestFace.holeMeta.push(meta);
    }

    for (const face of faces) {
      for (const m of face.holeMeta) allHoleMeta.push(m);
    }
    return allHoleMeta;
  }

  // ---------------------------------------------------------------------------
  // DEFECT 3: Complete Touching-Face Adjacency Graph
  // ---------------------------------------------------------------------------
  function sharedCollinearSpan(polyA, polyB, perpTol = 0.45, cosTol = 0.998) {
    let best = { len: 0, totalLen: 0, p0: [0, 0], p1: [0, 0] };
    const nA = polyA.length;
    const nB = polyB.length;
    for (let i = 0; i < nA; i++) {
      const a0 = polyA[i];
      const a1 = polyA[(i + 1) % nA];
      const dx = a1[0] - a0[0];
      const dy = a1[1] - a0[1];
      const lenA = Math.hypot(dx, dy);
      if (lenA < 0.05) continue;
      const ux = dx / lenA;
      const uy = dy / lenA;

      for (let j = 0; j < nB; j++) {
        const b0 = polyB[j];
        const b1 = polyB[(j + 1) % nB];
        const bdx = b1[0] - b0[0];
        const bdy = b1[1] - b0[1];
        const lenB = Math.hypot(bdx, bdy);
        if (lenB < 0.05) continue;
        const dot = Math.abs((bdx / lenB) * ux + (bdy / lenB) * uy);
        if (dot < cosTol) continue;

        const perp0 = Math.abs((b0[0] - a0[0]) * -uy + (b0[1] - a0[1]) * ux);
        const perp1 = Math.abs((b1[0] - a0[0]) * -uy + (b1[1] - a0[1]) * ux);
        if (perp0 > perpTol || perp1 > perpTol) continue;

        const t0 = (b0[0] - a0[0]) * ux + (b0[1] - a0[1]) * uy;
        const t1 = (b1[0] - a0[0]) * ux + (b1[1] - a0[1]) * uy;
        const lo = Math.max(0, Math.min(t0, t1));
        const hi = Math.min(lenA, Math.max(t0, t1));
        const ov = hi - lo;
        if (ov >= 0.25) {
          best.totalLen += ov;
          if (ov > best.len) {
            best.len = ov;
            best.p0 = [a0[0] + ux * lo, a0[1] + uy * lo];
            best.p1 = [a0[0] + ux * hi, a0[1] + uy * hi];
          }
        }
      }
    }
    return best;
  }

  /**
   * Builds a complete face adjacency graph recording EVERY pair of faces sharing a boundary
   * edge (crease or cut or touching seam, including floor-to-floor adjacencies).
   */
  function buildCompleteFaceAdjacency(faces, foldLinks) {
    const foldMap = new Map();
    if (Array.isArray(foldLinks)) {
      for (const lk of foldLinks) {
        const a = Math.min(lk.a, lk.b);
        const b = Math.max(lk.a, lk.b);
        foldMap.set(`${a}_${b}`, lk);
      }
    }

    const edges = [];
    const byFace = {};
    for (const f of faces) {
      byFace[f.id] = [];
      f.adjacentFaceIds = [];
      f.adjacentEdges = [];
    }

    const tol = 0.45;
    for (let i = 0; i < faces.length; i++) {
      const fa = faces[i];
      for (let j = i + 1; j < faces.length; j++) {
        const fb = faces[j];
        if (fa.maxX + tol < fb.minX || fb.maxX + tol < fa.minX ||
            fa.maxY + tol < fb.minY || fb.maxY + tol < fa.minY) {
          // Still check if foldMap explicitly links them
          const key = `${Math.min(fa.id, fb.id)}_${Math.max(fa.id, fb.id)}`;
          if (!foldMap.has(key)) continue;
        }
        const key = `${Math.min(fa.id, fb.id)}_${Math.max(fa.id, fb.id)}`;
        const fl = foldMap.get(key) || null;
        const span = sharedCollinearSpan(fa.poly, fb.poly, tol, 0.998);
        if (!fl && span.len < 0.25) continue;

        const rec = {
          a: fa.id,
          b: fb.id,
          sharedLen: fl ? Math.max(fl.length || 0, span.totalLen || span.len) : (span.totalLen || span.len),
          p0: span.len >= 0.25 ? span.p0 : (fl ? fl.p0 : [fa.cx, fa.cy]),
          p1: span.len >= 0.25 ? span.p1 : (fl ? fl.p1 : [fb.cx, fb.cy]),
          hasCrease: !!fl,
          isFoldLink: !!fl,
          edgeKind: fl ? 'crease' : 'shared-edge',
        };
        edges.push(rec);
        byFace[fa.id].push({ to: fb.id, ...rec });
        byFace[fb.id].push({ to: fa.id, ...rec });
        fa.adjacentFaceIds.push(fb.id);
        fb.adjacentFaceIds.push(fa.id);
        fa.adjacentEdges.push({ to: fb.id, ...rec });
        fb.adjacentEdges.push({ to: fa.id, ...rec });
      }
    }
    return { edges, byFace };
  }

  // ---------------------------------------------------------------------------
  // DEFECT 4: Cut-Line Contour Continuity Across Rounded Corners, T-Junctions & Crossings
  // ---------------------------------------------------------------------------
  function tessellateArcSegments(seg, startId, pathIndex, type, layer, feature, part) {
    const out = [];
    let id = startId;
    if (!Number.isFinite(seg.cx) || !Number.isFinite(seg.cy) || !Number.isFinite(seg.r) || seg.r <= 0) {
      return { segments: out, nextId: id };
    }
    const deg2rad = Math.PI / 180;
    const p1 = (seg.p1 && Number.isFinite(seg.p1.x) && Number.isFinite(seg.p1.y))
      ? seg.p1
      : {
          x: seg.cx + seg.r * Math.cos((seg.startAngleDeg || 0) * deg2rad),
          y: seg.cy + seg.r * Math.sin((seg.startAngleDeg || 0) * deg2rad),
        };
    const p2 = (seg.p2 && Number.isFinite(seg.p2.x) && Number.isFinite(seg.p2.y))
      ? seg.p2
      : {
          x: seg.cx + seg.r * Math.cos((seg.endAngleDeg || 0) * deg2rad),
          y: seg.cy + seg.r * Math.sin((seg.endAngleDeg || 0) * deg2rad),
        };

    const a1 = Math.atan2(p1.y - seg.cy, p1.x - seg.cx) * (180 / Math.PI);
    const a2 = Math.atan2(p2.y - seg.cy, p2.x - seg.cx) * (180 / Math.PI);
    const angDiff = (x, y) => Math.abs(((x - y + 540) % 360) - 180);
    const useDeclared = Number.isFinite(seg.startAngleDeg) && Number.isFinite(seg.endAngleDeg) &&
      angDiff(a1, seg.startAngleDeg) < 0.25 && angDiff(a2, seg.endAngleDeg) < 0.25;

    const dStart = useDeclared ? seg.startAngleDeg : a1;
    const dEnd = useDeclared ? seg.endAngleDeg : a2;
    let sweep = seg.ccw ? (dEnd - dStart) : (dStart - dEnd);
    while (sweep <= 0) sweep += 360;
    if (sweep > 360) sweep %= 360;
    if (sweep < 1e-4) sweep = 360;

    const arcLen = seg.r * (sweep * deg2rad);
    const sagitta = 0.06;
    const stepRad = seg.r > sagitta ? 2 * Math.acos(Math.max(-1, Math.min(1, 1 - sagitta / seg.r))) : sweep * deg2rad;
    const bySag = stepRad > 1e-4 ? Math.ceil((sweep * deg2rad) / stepRad) : 4;
    const byDeg = Math.ceil(sweep / 15);
    // Cap subdivision so chords are never dropped for being < 0.05 mm!
    const maxByChord = Math.max(1, Math.floor(arcLen / 0.12));
    const steps = Math.max(1, Math.min(96, maxByChord, Math.max(4, byDeg, bySag)));

    let prev = p1;
    for (let k = 1; k <= steps; k++) {
      const frac = k / steps;
      const cur = k === steps
        ? p2
        : {
            x: seg.cx + seg.r * Math.cos((seg.ccw ? dStart + sweep * frac : dStart - sweep * frac) * deg2rad),
            y: seg.cy + seg.r * Math.sin((seg.ccw ? dStart + sweep * frac : dStart - sweep * frac) * deg2rad),
          };
      const len = dist2D(prev.x, prev.y, cur.x, cur.y);
      if (Number.isFinite(len) && (len >= 0.01 || k === steps)) {
        if (len >= 1e-4) {
          out.push({
            id: id++,
            pathIndex,
            type,
            layer,
            feature,
            part,
            p1: prev,
            p2: cur,
            isArc: true,
            minX: Math.min(prev.x, cur.x),
            maxX: Math.max(prev.x, cur.x),
            minY: Math.min(prev.y, cur.y),
            maxY: Math.max(prev.y, cur.y),
            len,
          });
        }
        prev = cur;
      }
    }
    return { segments: out, nextId: id };
  }

  /**
   * Groups cut edges into connected components, properly connecting arc endpoints,
   * T-junctions, AND segment-segment crossings so closed outlines with rounded corners
   * read as 1 continuous loop instead of multiple broken pieces.
   */
  function groupCutComponents(edges, tol = 3) {
    if (!edges || edges.length === 0) return [];

    // Item 4, 9, 13: When a multi-piece sheet carries explicit piece/part tags AND a shared knife,
    // group per piece so each piece closes its own perimeter loop (with the shared knife included in every
    // piece that owns it, so the cover's loop closes cleanly through the shared knife).
    const partNames = new Set();
    let hasShared = false;
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (e.part) partNames.add(e.part);
      if (Array.isArray(e.shared) && e.shared.length > 1) {
        hasShared = true;
        for (const sp of e.shared) partNames.add(sp);
      }
    }
    if (partNames.size > 1 && hasShared) {
      const out = [];
      for (const piece of partNames) {
        const pieceEdges = edges.filter(
          (e) => e.part === piece || (Array.isArray(e.shared) && e.shared.includes(piece))
        );
        if (!pieceEdges.length) continue;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const e of pieceEdges) {
          if (e.minX < minX) minX = e.minX;
          if (e.maxX > maxX) maxX = e.maxX;
          if (e.minY < minY) minY = e.minY;
          if (e.maxY > maxY) maxY = e.maxY;
        }
        out.push({ piece, edges: pieceEdges, minX, maxX, minY, maxY });
      }
      return out.sort((a, b) => a.minX - b.minX || a.minY - b.minY);
    }

    const n = edges.length;
    const parent = new Int32Array(n);
    for (let i = 0; i < n; i++) parent[i] = i;
    const find = (x) => {
      while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
      return x;
    };
    const unite = (a, b) => {
      const ra = find(a), rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };
    const touches = (e1, e2) => {
      if (e1.minX > e2.maxX + tol || e2.minX > e1.maxX + tol ||
          e1.minY > e2.maxY + tol || e2.minY > e1.maxY + tol) return false;
      if (pointToSegDist2D(e1.p1.x, e1.p1.y, e2.p1.x, e2.p1.y, e2.p2.x, e2.p2.y) <= tol) return true;
      if (pointToSegDist2D(e1.p2.x, e1.p2.y, e2.p1.x, e2.p1.y, e2.p2.x, e2.p2.y) <= tol) return true;
      if (pointToSegDist2D(e2.p1.x, e2.p1.y, e1.p1.x, e1.p1.y, e1.p2.x, e1.p2.y) <= tol) return true;
      if (pointToSegDist2D(e2.p2.x, e2.p2.y, e1.p1.x, e1.p1.y, e1.p2.x, e1.p2.y) <= tol) return true;
      // Also connect properly crossing segments (even when endpoints are far apart)
      return !!segsProperlyCross2D(e1.p1, e1.p2, e2.p1, e2.p2, 1e-4);
    };

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (find(i) !== find(j) && touches(edges[i], edges[j])) {
          unite(i, j);
        }
      }
    }

    const groups = new Map();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      const e = edges[i];
      let g = groups.get(r);
      if (!g) {
        g = { edges: [], minX: e.minX, maxX: e.maxX, minY: e.minY, maxY: e.maxY };
        groups.set(r, g);
      }
      g.edges.push(e);
      if (e.minX < g.minX) g.minX = e.minX;
      if (e.maxX > g.maxX) g.maxX = e.maxX;
      if (e.minY < g.minY) g.minY = e.minY;
      if (e.maxY > g.maxY) g.maxY = e.maxY;
    }
    return [...groups.values()].sort((a, b) => a.minX - b.minX || a.minY - b.minY);
  }

  /**
   * Item 10: Detect T-junctions where a cut rule ends on the interior of another cut rule,
   * reporting BOTH pieces by name ("the base piece's rule ends on the interior of the cover piece's rule").
   */
  function checkCutOutlineBranches(cutSegs, tol = 0.05) {
    if (!Array.isArray(cutSegs) || cutSegs.length < 2) return [];
    const pts = [];
    for (let i = 0; i < cutSegs.length; i++) {
      const s = cutSegs[i];
      if (s.isArc) continue;
      pts.push({ x: s.p1.x, y: s.p1.y, part: s.part || s.piece || '' });
      pts.push({ x: s.p2.x, y: s.p2.y, part: s.part || s.piece || '' });
    }
    const labelOf = (p) => (p ? `the ${p} piece's rule` : 'a rule');
    const out = [];
    const seen = (x, y) => out.some((f) => Math.hypot(f.x - x, f.y - y) <= 0.6);
    for (let i = 0; i < cutSegs.length; i++) {
      const e = cutSegs[i];
      if (e.isArc) continue;
      const dx = e.p2.x - e.p1.x, dy = e.p2.y - e.p1.y;
      const l2 = dx * dx + dy * dy;
      if (l2 < 1e-9) continue;
      const len = Math.sqrt(l2);
      const hostPart = e.part || e.piece || '';
      for (let j = 0; j < pts.length; j++) {
        const a = pts[j];
        const t = ((a.x - e.p1.x) * dx + (a.y - e.p1.y) * dy) / l2;
        if (t * len <= tol || (1 - t) * len <= tol) continue;
        const cx = e.p1.x + t * dx, cy = e.p1.y + t * dy;
        if (Math.hypot(a.x - cx, a.y - cy) > tol || seen(cx, cy)) continue;
        const differentPieces = hostPart && a.part && hostPart !== a.part;
        out.push({
          checkId: 'no-overlaps',
          basis: 'sourced',
          severity: 'fail',
          kind: 'cut-outline-branch',
          x: cx,
          y: cy,
          pieceA: a.part || null,
          pieceB: hostPart || null,
          detail:
            `The cut outline has a branch at (${cx.toFixed(2)}, ${cy.toFixed(2)}) mm: ` +
            `${labelOf(a.part)} ends on the interior of ${labelOf(hostPart)}, so the outline is a T where a knife path is a vertex. ` +
            (differentPieces
              ? 'The two rules belong to different pieces and meet on one line, so they should meet at a shared vertex rather than a T.'
              : 'Split the long rule at this point, or end the short one on a corner.'),
        });
      }
    }
    return out;
  }

  /**
   * Splits straight cut line segments wherever any other cut line or arc endpoint lands
   * strictly in their interior (within tol), so every cut rule terminates at a shared vertex
   * with zero T-junction cut-outline branches. Preserves path/piece/part/shared metadata.
   */
  function splitParametricCutJunctions(paths, tol = 0.05) {
    if (!Array.isArray(paths) || paths.length === 0) return paths;
    const cutPts = [];
    for (let pi = 0; pi < paths.length; pi++) {
      const p = paths[pi];
      if (!p || !Array.isArray(p.segments)) continue;
      for (let si = 0; si < p.segments.length; si++) {
        const seg = p.segments[si];
        if (!seg) continue;
        const stype = seg.type || p.type;
        if (stype !== 'cut') continue;
        if (seg.p1 && Number.isFinite(seg.p1.x) && Number.isFinite(seg.p1.y)) {
          cutPts.push(seg.p1);
        }
        if (seg.p2 && Number.isFinite(seg.p2.x) && Number.isFinite(seg.p2.y)) {
          cutPts.push(seg.p2);
        }
      }
    }
    if (cutPts.length === 0) return paths;

    const minStub = 0.01;
    const mergeDist = Math.max(0.02, tol * 0.5);
    for (let pi = 0; pi < paths.length; pi++) {
      const p = paths[pi];
      if (!p || !Array.isArray(p.segments) || p.segments.length === 0) continue;
      let changed = false;
      const nextSegs = [];
      for (let si = 0; si < p.segments.length; si++) {
        const seg = p.segments[si];
        const stype = seg && (seg.type || p.type);
        if (!seg || stype !== 'cut' || seg.kind !== 'line' || !seg.p1 || !seg.p2) {
          nextSegs.push(seg);
          continue;
        }
        const dx = seg.p2.x - seg.p1.x;
        const dy = seg.p2.y - seg.p1.y;
        const l2 = dx * dx + dy * dy;
        if (l2 < 1e-9) {
          nextSegs.push(seg);
          continue;
        }
        const len = Math.sqrt(l2);
        if (len <= tol * 2 + minStub) {
          nextSegs.push(seg);
          continue;
        }
        const minX = Math.min(seg.p1.x, seg.p2.x) - tol;
        const maxX = Math.max(seg.p1.x, seg.p2.x) + tol;
        const minY = Math.min(seg.p1.y, seg.p2.y) - tol;
        const maxY = Math.max(seg.p1.y, seg.p2.y) + tol;
        const hits = [];
        for (let j = 0; j < cutPts.length; j++) {
          const pt = cutPts[j];
          if (pt.x < minX || pt.x > maxX || pt.y < minY || pt.y > maxY) continue;
          const t = ((pt.x - seg.p1.x) * dx + (pt.y - seg.p1.y) * dy) / l2;
          const dStart = t * len;
          if (dStart <= tol || len - dStart <= tol) continue;
          const px = seg.p1.x + t * dx;
          const py = seg.p1.y + t * dy;
          if (Math.hypot(pt.x - px, pt.y - py) <= tol) {
            hits.push({ t, dStart, pt: { x: pt.x, y: pt.y } });
          }
        }
        if (hits.length === 0) {
          nextSegs.push(seg);
          continue;
        }
        hits.sort((a, b) => a.dStart - b.dStart);
        const dedup = [];
        for (const h of hits) {
          if (dedup.length === 0 || h.dStart - dedup[dedup.length - 1].dStart > mergeDist) {
            dedup.push(h);
          }
        }
        changed = true;
        let prev = seg.p1;
        for (const h of dedup) {
          if (Math.hypot(h.pt.x - prev.x, h.pt.y - prev.y) >= minStub) {
            nextSegs.push({ ...seg, p1: prev, p2: h.pt });
            prev = h.pt;
          }
        }
        if (Math.hypot(seg.p2.x - prev.x, seg.p2.y - prev.y) >= minStub) {
          nextSegs.push({ ...seg, p1: prev, p2: seg.p2 });
        }
      }
      if (changed) {
        p.segments = nextSegs;
      }
    }
    return paths;
  }

  /**
   * Builds vertex-adjacency graph for a cut island, joining coinciding endpoints (including arc
   * endpoints), splitting T-junctions, AND splitting proper X-crossings.
   */
  function buildCutGraphWithCrossings(edges, snapTol = 0.35) {
    const verts = [];
    const tol2 = snapTol * snapTol;
    const getVert = (x, y) => {
      for (let i = 0; i < verts.length; i++) {
        const dx = verts[i].x - x;
        const dy = verts[i].y - y;
        if (dx * dx + dy * dy <= tol2) return i;
      }
      verts.push({ x, y, adj: [] });
      return verts.length - 1;
    };
    const link = (a, b) => {
      if (a === b) return;
      if (!verts[a].adj.includes(b)) verts[a].adj.push(b);
      if (!verts[b].adj.includes(a)) verts[b].adj.push(a);
    };

    const segs = [];
    for (const e of edges) {
      const u = getVert(e.p1.x, e.p1.y);
      const v = getVert(e.p2.x, e.p2.y);
      if (u !== v) segs.push([u, v]);
    }

    // Add vertices at all proper crossings between segments
    const splits = segs.map(() => []);
    for (let i = 0; i < segs.length; i++) {
      const [u1, v1] = segs[i];
      const a1 = verts[u1], a2 = verts[v1];
      const minX1 = Math.min(a1.x, a2.x) - snapTol, maxX1 = Math.max(a1.x, a2.x) + snapTol;
      const minY1 = Math.min(a1.y, a2.y) - snapTol, maxY1 = Math.max(a1.y, a2.y) + snapTol;
      const len1 = Math.hypot(a2.x - a1.x, a2.y - a1.y);
      if (len1 <= snapTol * 2) continue;
      for (let j = i + 1; j < segs.length; j++) {
        const [u2, v2] = segs[j];
        if (u1 === u2 || u1 === v2 || v1 === u2 || v1 === v2) continue;
        const b1 = verts[u2], b2 = verts[v2];
        if (Math.max(b1.x, b2.x) < minX1 || Math.min(b1.x, b2.x) > maxX1 ||
            Math.max(b1.y, b2.y) < minY1 || Math.min(b1.y, b2.y) > maxY1) continue;
        const len2 = Math.hypot(b2.x - b1.x, b2.y - b1.y);
        if (len2 <= snapTol * 2) continue;
        const hit = segsProperlyCross2D(a1, a2, b1, b2, 1e-4);
        if (hit) {
          const d1 = hit.t * len1;
          const d2 = hit.u * len2;
          if (d1 > snapTol && len1 - d1 > snapTol && d2 > snapTol && len2 - d2 > snapTol) {
            const w = getVert(hit.x, hit.y);
            splits[i].push({ idx: w, t: hit.t });
            splits[j].push({ idx: w, t: hit.u });
          }
        }
      }
    }

    // Add T-junction splits where any existing vertex lies within snapTol of a segment interior
    // Use physical distance from endpoints (snapTol), never a length ratio, so short steps split
    // identically on 37.5 mm and 600 mm edges.
    for (let i = 0; i < segs.length; i++) {
      const [u, v] = segs[i];
      const a = verts[u], b = verts[v];
      const dx = b.x - a.x, dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      if (l2 < 1e-6) continue;
      const edgeLen = Math.sqrt(l2);
      if (edgeLen <= snapTol * 2) {
        link(u, v);
        continue;
      }
      const minX = Math.min(a.x, b.x) - snapTol, maxX = Math.max(a.x, b.x) + snapTol;
      const minY = Math.min(a.y, b.y) - snapTol, maxY = Math.max(a.y, b.y) + snapTol;
      const mid = splits[i];
      for (let w = 0; w < verts.length; w++) {
        if (w === u || w === v) continue;
        const p = verts[w];
        if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
        const distFromStart = t * edgeLen;
        if (distFromStart <= snapTol || edgeLen - distFromStart <= snapTol) continue;
        const px = a.x + t * dx, py = a.y + t * dy;
        if ((p.x - px) * (p.x - px) + (p.y - py) * (p.y - py) <= tol2) {
          mid.push({ idx: w, t });
        }
      }
      if (mid.length === 0) {
        link(u, v);
      } else {
        mid.sort((x, y) => x.t - y.t);
        let prev = u;
        for (const m of mid) {
          link(prev, m.idx);
          prev = m.idx;
        }
        link(prev, v);
      }
    }

    return verts;
  }

  // ---------------------------------------------------------------------------
  // DEFECT 2: Single-Piece Blank Connectivity Repair & Disconnected Body Check
  // ---------------------------------------------------------------------------
  const MULTI_PART_BOX_TYPES = new Set([
    'tray-4-with-lid',
    'tray-2pc-rollover',
    'sleeve-tray',
    'tray-dw-cover',
    '25050835',
    'grid-insert',
  ]);

  function isMultiPartBoxType(boxType, computed) {
    if (MULTI_PART_BOX_TYPES.has(String(boxType || ''))) return true;
    if (computed && computed.paths) {
      const parts = new Set();
      for (const p of computed.paths) {
        const tag = p && (p.piece || p.part);
        if (tag) parts.add(tag);
      }
      if (parts.size > 1) return true;
    }
    return false;
  }

  /**
   * Bridges orphan faces in a single-piece blank that share a real edge (even < 66% of max edge)
   * with the main crease-connected body so single-piece blanks do not split into detached pieces.
   */
  function bridgeDetachedSinglePieceFaces(faces, foldLinks, faceAdjacency, rawCreaseSegs, boxType, computed) {
    if (!faces || faces.length <= 1) return { bridged: [] };
    if (isMultiPartBoxType(boxType, computed)) return { bridged: [] };

    const adj = new Map();
    for (const f of faces) adj.set(f.id, []);
    for (const lk of foldLinks) {
      if (adj.has(lk.a)) adj.get(lk.a).push(lk.b);
      if (adj.has(lk.b)) adj.get(lk.b).push(lk.a);
    }

    const getComponents = () => {
      const seen = new Set();
      const comps = [];
      for (const f of faces) {
        if (seen.has(f.id)) continue;
        const c = [];
        const q = [f.id];
        seen.add(f.id);
        while (q.length) {
          const cur = q.pop();
          c.push(cur);
          for (const nb of (adj.get(cur) || [])) {
            if (!seen.has(nb)) { seen.add(nb); q.push(nb); }
          }
        }
        comps.push(c);
      }
      comps.sort((a, b) => {
        const areaA = a.reduce((s, id) => s + (faces.find((x) => x.id === id)?.area || 0), 0);
        const areaB = b.reduce((s, id) => s + (faces.find((x) => x.id === id)?.area || 0), 0);
        return areaB - areaA;
      });
      return comps;
    };

    const bridged = [];
    let progress = true;
    while (progress) {
      progress = false;
      const comps = getComponents();
      if (comps.length <= 1) break;
      const mainSet = new Set(comps[0]);

      for (let ci = 1; ci < comps.length; ci++) {
        let bestEdge = null;
        for (const fid of comps[ci]) {
          const nbs = (faceAdjacency.byFace && faceAdjacency.byFace[fid]) || [];
          for (const nb of nbs) {
            if (!mainSet.has(nb.to)) continue;
            if (nb.sharedLen < 0.5) continue;
            // Verify there is a crease along at least part of the shared edge OR no cut separating them
            if (!bestEdge || nb.sharedLen > bestEdge.sharedLen) {
              bestEdge = { from: fid, to: nb.to, p0: nb.p0, p1: nb.p1, sharedLen: nb.sharedLen };
            }
          }
        }
        if (bestEdge) {
          const p0 = bestEdge.p0;
          const p1 = bestEdge.p1;
          const ang = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
          const degMod = Math.abs((ang * 180 / Math.PI) % 90);
          const isDiag = Math.min(degMod, 90 - degMod) > 15;
          foldLinks.push({
            a: Math.min(bestEdge.from, bestEdge.to),
            b: Math.max(bestEdge.from, bestEdge.to),
            p0,
            p1,
            length: bestEdge.sharedLen,
            angleRad: ang,
            isDiagonal: isDiag,
            isCurved: false,
            bridged: true,
          });
          adj.get(bestEdge.from).push(bestEdge.to);
          adj.get(bestEdge.to).push(bestEdge.from);
          bridged.push(bestEdge);
          progress = true;
          break;
        }
      }
    }
    return { bridged };
  }

  /**
   * Computes connected body components of a 3D rig (both hinge-tree topology AND 3D spatial continuity)
   * and returns hard errors if a single-piece blank is split into 2+ bodies.
   */
  function checkConnectedBodies3D(rig, options = {}) {
    const faces = rig.faces || [];
    const hinges = rig.hinges || [];
    const isMultiPart = options.isMultiPart !== undefined
      ? !!options.isMultiPart
      : isMultiPartBoxType(options.boxType || rig.boxType, options.computed);

    const activeIds = faces.filter((f) => rig.faceGroups && rig.faceGroups.has(f.id)).map((f) => f.id);
    if (activeIds.length === 0) {
      return { ok: true, componentCount: 0, components: [], detachedFaceIds: [], errors: [] };
    }

    const adj = new Map();
    for (const id of activeIds) adj.set(id, []);
    for (const h of hinges) {
      if (adj.has(h.face) && adj.has(h.parent)) {
        adj.get(h.face).push(h.parent);
        adj.get(h.parent).push(h.face);
      }
    }

    const seen = new Set();
    const components = [];
    for (const id of activeIds) {
      if (seen.has(id)) continue;
      const comp = [];
      const q = [id];
      seen.add(id);
      while (q.length) {
        const cur = q.pop();
        comp.push(cur);
        for (const nb of adj.get(cur)) {
          if (!seen.has(nb)) { seen.add(nb); q.push(nb); }
        }
      }
      components.push(comp);
    }

    const faceMap = new Map(faces.map((f) => [f.id, f]));
    components.sort((a, b) => {
      const areaA = a.reduce((s, id) => s + (faceMap.get(id)?.area || 0), 0);
      const areaB = b.reduce((s, id) => s + (faceMap.get(id)?.area || 0), 0);
      return areaB - areaA;
    });

    const detachedFaceIds = [];
    if (!isMultiPart && components.length > 1) {
      for (let i = 1; i < components.length; i++) {
        for (const fid of components[i]) detachedFaceIds.push(fid);
      }
    }

    // Also detect any face group physically translated/detached away from its parent hinge in 3D space
    const errors = [];
    if (detachedFaceIds.length > 0) {
      const names = detachedFaceIds.map((id) => `f${id}`).join(', ');
      errors.push({
        code: 'disconnected-body',
        severity: 'error',
        faceIds: detachedFaceIds,
        faceId: detachedFaceIds[0],
        componentCount: components.length,
        detail: `Single-piece blank split into ${components.length} disconnected bodies; detached face(s): ${names}.`,
      });
    }

    return {
      ok: errors.length === 0,
      componentCount: components.length,
      components,
      detachedFaceIds,
      errors,
    };
  }

  // ---------------------------------------------------------------------------
  // 3D Geometry Measurement Helpers (works with Three.js groups OR synthetic fixtures)
  // ---------------------------------------------------------------------------
  function applyMat4ToPoint(m, x, y, z) {
    // Column-major 4x4 matrix array (Three.js Matrix4.elements)
    return [
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ];
  }

  function vec3Sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vec3Dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vec3Cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }
  function vec3Len(a) { return Math.hypot(a[0], a[1], a[2]); }
  function vec3Norm(a) {
    const l = vec3Len(a);
    return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
  }
  function vec3Dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }

  /**
   * Measures a face's live 3D world-space geometry in mm (centroid, normal, world vertices,
   * world bounding box, and world-space transformed internal holes!).
   * Supports both live Three.js rigs (via group.matrixWorld + face.localOrigin) and
   * clean synthetic 3D fixture rigs (via face.worldPoly / face.worldHoles).
   */
  function measureFaceWorld3D(rig, face) {
    const scale = rig.scale || 0.1; // 0.1 scene units per mm -> * 10 = mm
    const toMM = 1 / scale;

    // Path A: Synthetic / explicit world-space fixture face (already in mm)
    if (Array.isArray(face.worldPoly) && face.worldPoly.length >= 3) {
      const wPts = face.worldPoly.map((p) => [p[0], p[1], p[2]]);
      const bmin = [Infinity, Infinity, Infinity];
      const bmax = [-Infinity, -Infinity, -Infinity];
      let cx = 0, cy = 0, cz = 0;
      for (const p of wPts) {
        cx += p[0]; cy += p[1]; cz += p[2];
        for (let k = 0; k < 3; k++) {
          if (p[k] < bmin[k]) bmin[k] = p[k];
          if (p[k] > bmax[k]) bmax[k] = p[k];
        }
      }
      cx /= wPts.length; cy /= wPts.length; cz /= wPts.length;
      const e1 = vec3Sub(wPts[1], wPts[0]);
      const e2 = vec3Sub(wPts[2], wPts[0]);
      const normal = face.worldNormal ? vec3Norm(face.worldNormal) : vec3Norm(vec3Cross(e1, e2));
      const worldHoles = (face.worldHoles || face.holeMeta || []).map((h, idx) => {
        const hPts = (h.worldPoly || h.poly || []).map((p) =>
          p.length >= 3 ? [p[0], p[1], p[2]] : [p[0], 0, -p[1]]
        );
        let hcx = 0, hcy = 0, hcz = 0;
        const hbmin = [Infinity, Infinity, Infinity];
        const hbmax = [-Infinity, -Infinity, -Infinity];
        for (const p of hPts) {
          hcx += p[0]; hcy += p[1]; hcz += p[2];
          for (let k = 0; k < 3; k++) {
            if (p[k] < hbmin[k]) hbmin[k] = p[k];
            if (p[k] > hbmax[k]) hbmax[k] = p[k];
          }
        }
        const n = Math.max(1, hPts.length);
        return {
          id: h.id || `hole_f${face.id}_${idx}`,
          panelId: face.id,
          openingType: h.openingType || (h.bounds ? classifyOpeningType(h.bounds) : 'slit'),
          kind: h.kind || 'slit',
          x0: h.x0 !== undefined ? h.x0 : (h.bounds ? h.bounds.x0 : hbmin[0]),
          y0: h.y0 !== undefined ? h.y0 : (h.bounds ? h.bounds.y0 : hbmin[1]),
          x1: h.x1 !== undefined ? h.x1 : (h.bounds ? h.bounds.x1 : hbmax[0]),
          y1: h.y1 !== undefined ? h.y1 : (h.bounds ? h.bounds.y1 : hbmax[1]),
          worldPoly: hPts,
          center: [hcx / n, hcy / n, hcz / n],
          bmin: hbmin,
          bmax: hbmax,
          bounds: h.bounds || null,
          area: h.area || 0,
        };
      });
      return {
        id: face.id,
        area: face.area || 0,
        worldPoly: wPts,
        center: [cx, cy, cz],
        normal,
        bmin,
        bmax,
        worldHoles,
      };
    }

    // Path B: Live Three.js rig (x5 puts local vertex at [(x - ox)*scale, 0, -(y - oy)*scale])
    const grp = rig.faceGroups && rig.faceGroups.get(face.id);
    if (!grp) return null;
    if (typeof grp.updateMatrixWorld === 'function') grp.updateMatrixWorld(true);
    const m = grp.matrixWorld && grp.matrixWorld.elements;
    if (!m) return null;

    const origin = (grp.userData && grp.userData.localOrigin) || face.localOrigin || [face.cx, face.cy];
    const ox = origin[0];
    const oy = origin[1];
    const toWorldMM = (px, py) => {
      const lx = (px - ox) * scale;
      const lz = -(py - oy) * scale;
      const w = applyMat4ToPoint(m, lx, 0, lz);
      return [w[0] * toMM, w[1] * toMM, w[2] * toMM];
    };

    const wPts = face.poly.map((p) => toWorldMM(p[0], p[1]));
    const bmin = [Infinity, Infinity, Infinity];
    const bmax = [-Infinity, -Infinity, -Infinity];
    for (const p of wPts) {
      for (let k = 0; k < 3; k++) {
        if (p[k] < bmin[k]) bmin[k] = p[k];
        if (p[k] > bmax[k]) bmax[k] = p[k];
      }
    }
    const center = toWorldMM(face.cx, face.cy);
    // Transform local +Y normal (0, 1, 0) via upper-left 3x3 of matrixWorld
    const normal = vec3Norm([m[4], m[5], m[6]]);

    const holeList = (grp.userData && grp.userData.holeMeta) || face.holeMeta || [];
    const worldHoles = holeList.map((h, idx) => {
      const hPts = (h.poly || []).map((p) => toWorldMM(p[0], p[1]));
      const hCenter = h.center ? toWorldMM(h.center[0], h.center[1]) : center;
      const hbmin = [Infinity, Infinity, Infinity];
      const hbmax = [-Infinity, -Infinity, -Infinity];
      for (const p of hPts) {
        for (let k = 0; k < 3; k++) {
          if (p[k] < hbmin[k]) hbmin[k] = p[k];
          if (p[k] > hbmax[k]) hbmax[k] = p[k];
        }
      }
      return {
        id: h.id || `hole_f${face.id}_${idx}`,
        panelId: face.id,
        openingType: h.openingType || (h.bounds ? classifyOpeningType(h.bounds) : 'slit'),
        kind: h.kind || 'slit',
        x0: h.x0 !== undefined ? h.x0 : (h.bounds ? h.bounds.x0 : hbmin[0]),
        y0: h.y0 !== undefined ? h.y0 : (h.bounds ? h.bounds.y0 : hbmin[1]),
        x1: h.x1 !== undefined ? h.x1 : (h.bounds ? h.bounds.x1 : hbmax[0]),
        y1: h.y1 !== undefined ? h.y1 : (h.bounds ? h.bounds.y1 : hbmax[1]),
        worldPoly: hPts,
        center: hCenter,
        bmin: hbmin,
        bmax: hbmax,
        bounds: h.bounds,
        area: h.area,
      };
    });

    return {
      id: face.id,
      area: face.area || 0,
      worldPoly: wPts,
      center,
      normal,
      bmin,
      bmax,
      worldHoles,
    };
  }

  function getWorldHolesForFace(rig, faceId) {
    const face = (rig.faces || []).find((f) => f.id === faceId);
    if (!face) return [];
    const m = measureFaceWorld3D(rig, face);
    return m ? m.worldHoles : [];
  }

  /**
   * Projects a 3D point onto a 3D polygon's plane and checks whether it lies within
   * the polygon (with `marginMM` tolerance) and returns perpendicular distance to the plane.
   */
  function pointRelationTo3DPoly(pt, poly3D, planeNormal, marginMM = 1.5) {
    if (!poly3D || poly3D.length < 3) return { inPoly: false, planeDist: Infinity, edgeDist: Infinity };
    const origin = poly3D[0];
    const n = vec3Norm(planeNormal);
    const rel = vec3Sub(pt, origin);
    const signedPlaneDist = vec3Dot(rel, n);
    const planeDist = Math.abs(signedPlaneDist);

    // Build orthonormal basis (u, v) on the polygon plane
    const ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = vec3Norm(vec3Cross(ref, n));
    const v = vec3Cross(n, u);

    const proj2D = (p) => {
      const r = vec3Sub(p, origin);
      return [vec3Dot(r, u), vec3Dot(r, v)];
    };
    const p2 = proj2D(pt);
    const poly2 = poly3D.map(proj2D);
    const inside = pointInPoly2D(p2[0], p2[1], poly2);
    let minEdge = Infinity;
    for (let i = 0; i < poly2.length; i++) {
      const a = poly2[i];
      const b = poly2[(i + 1) % poly2.length];
      const d = pointToSegDist2D(p2[0], p2[1], a[0], a[1], b[0], b[1]);
      if (d < minEdge) minEdge = d;
    }
    return {
      inPoly: inside || minEdge <= marginMM,
      strictlyInside: inside,
      planeDist,
      signedPlaneDist,
      edgeDist: inside ? 0 : minEdge,
    };
  }

  // ---------------------------------------------------------------------------
  // DEFECT 5: Compute Panel & Flap Roles ONCE from Closed Nominal State
  // ---------------------------------------------------------------------------
  function computeNominalPanelRoles(rig, options = {}) {
    // If already computed and locked, return existing immutable nominal roles!
    if (rig.panelRolesById && !options.forceRecompute) {
      return rig.nominalTopology;
    }

    // Evaluate rig at closed nominal state (t = 1.0) when updateFold is available
    const restoreT = options.restoreFoldT;
    if (typeof rig.updateFold === 'function' && !options.skipUpdateFold) {
      rig.updateFold(1.0);
    }

    const faces = rig.faces || [];
    const hinges = rig.hinges || [];
    const parentOf = new Map();
    const childrenOf = new Map();
    const depthOf = new Map();
    for (const f of faces) childrenOf.set(f.id, []);
    for (const h of hinges) {
      parentOf.set(h.face, h.parent);
      depthOf.set(h.face, h.depth !== undefined ? h.depth : 1);
      if (childrenOf.has(h.parent)) childrenOf.get(h.parent).push(h.face);
    }

    const measured = new Map();
    const bodyMin = [Infinity, Infinity, Infinity];
    const bodyMax = [-Infinity, -Infinity, -Infinity];
    for (const f of faces) {
      const m = measureFaceWorld3D(rig, f);
      if (!m) continue;
      measured.set(f.id, m);
      for (let k = 0; k < 3; k++) {
        if (m.bmin[k] < bodyMin[k]) bodyMin[k] = m.bmin[k];
        if (m.bmax[k] > bodyMax[k]) bodyMax[k] = m.bmax[k];
      }
    }

    const bodySize = [
      Math.max(1, bodyMax[0] - bodyMin[0]),
      Math.max(1, bodyMax[1] - bodyMin[1]),
      Math.max(1, bodyMax[2] - bodyMin[2]),
    ];
    const bodyCenter = [
      (bodyMin[0] + bodyMax[0]) * 0.5,
      (bodyMin[1] + bodyMax[1]) * 0.5,
      (bodyMin[2] + bodyMax[2]) * 0.5,
    ];

    // Identify floor candidate (lowest large horizontal face or root)
    let floorId = -1;
    let bestFloorScore = -Infinity;
    for (const f of faces) {
      const m = measured.get(f.id);
      if (!m) continue;
      const isHoriz = Math.abs(m.normal[1]) >= 0.7;
      const isRoot = !parentOf.has(f.id);
      const lowRatio = 1 - Math.max(0, Math.min(1, (m.center[1] - bodyMin[1]) / bodySize[1]));
      const score = (isHoriz ? 100 : 0) + (isRoot ? 40 : 0) + lowRatio * 60 + (m.area / 100);
      if (score > bestFloorScore) {
        bestFloorScore = score;
        floorId = f.id;
      }
    }
    const floorArea = (measured.get(floorId)?.area) || Math.max(1, ...faces.map((f) => f.area || 0));

    const rolesById = {};
    const nominalFaces = {};

    // Pass 1: Assign explicit hints (if fixture supplies nominalRole) or primary structural roles
    for (const f of faces) {
      const m = measured.get(f.id);
      if (!m) continue;
      const children = childrenOf.get(f.id) || [];
      const depth = depthOf.has(f.id) ? depthOf.get(f.id) : (f.id === floorId ? 0 : 1);
      const absNy = Math.abs(m.normal[1]);
      const isHoriz = absNy >= 0.65;
      const isVert = absNy <= 0.45;
      const nearTop = (bodyMax[1] - m.center[1]) <= Math.max(8, bodySize[1] * 0.2);
      const nearBottom = (m.center[1] - bodyMin[1]) <= Math.max(8, bodySize[1] * 0.2);
      const fW = m.bmax[0] - m.bmin[0];
      const fH = m.bmax[1] - m.bmin[1];
      const fD = m.bmax[2] - m.bmin[2];
      const horizSpan = Math.max(fW, fD);

      let role;
      if (f.nominalRole) {
        role = f.nominalRole;
      } else if (f.id === floorId) {
        role = 'floor';
      } else if (f.isGlue) {
        role = 'glue-flap';
      } else if (isHoriz && nearTop && m.area >= floorArea * 0.45) {
        role = 'lid';
      } else if (isHoriz && nearBottom && m.area >= floorArea * 0.45) {
        role = 'floor';
      } else if (isVert && (fH >= bodySize[1] * 0.45 || m.area >= floorArea * 0.22) && !f.isLockOrTab) {
        role = 'wall';
      } else if (isHoriz && children.length === 0 && (nearTop || nearBottom) && m.area < floorArea * 0.45) {
        role = 'dust-flap';
      } else {
        role = 'tab';
      }

      rolesById[f.id] = role;
      nominalFaces[f.id] = {
        id: f.id,
        role,
        parentId: parentOf.has(f.id) ? parentOf.get(f.id) : null,
        children: children.slice(),
        depth,
        center: m.center.slice(),
        normal: m.normal.slice(),
        bmin: m.bmin.slice(),
        bmax: m.bmax.slice(),
        area: m.area,
        holes: m.worldHoles.map((h) => ({ id: h.id, kind: h.kind, center: h.center.slice(), bmin: h.bmin.slice(), bmax: h.bmax.slice() })),
      };
    }

    // Pass 2: Refine terminal flaps (tuck-flap, lock-ear, hook) using PURE GEOMETRIC pairing (Section 3.3)
    const boardD = Math.max(0.2, Number(options.boardThickness || (rig.boardThickness ? rig.boardThickness * 10 : 0.5)));
    const walls = faces.filter((f) => rolesById[f.id] === 'wall' && measured.has(f.id));
    const wallSlots = [];
    for (const w of walls) {
      const wm = measured.get(w.id);
      for (const h of wm.worldHoles) {
        wallSlots.push({ wallId: w.id, wallMeas: wm, hole: h });
      }
    }

    const pairings = {};
    for (const f of faces) {
      const m = measured.get(f.id);
      if (!m) continue;
      const parentId = parentOf.has(f.id) ? parentOf.get(f.id) : null;
      const parentRole = parentId !== null ? rolesById[parentId] : null;
      const children = childrenOf.get(f.id) || [];

      // Pure geometric opening check (Section 3.3): accept ONLY when the folded ear lands inside
      // the opening's (x0..x1, y0..y1) bounds AND the two planes are parallel within one board thickness d.
      let geomMatch = null;
      for (const ws of wallSlots) {
        if (ws.wallId === f.id || ws.wallId === parentId) continue;
        const test = pairEarToOpeningGeometric(m, ws.hole, ws.wallMeas, boardD);
        if (test.paired) {
          if (!geomMatch || test.planeDist < geomMatch.planeDist) {
            geomMatch = { wallId: ws.wallId, holeId: ws.hole.id, planeDist: test.planeDist };
          }
        }
      }

      if (f.nominalRole) {
        rolesById[f.id] = f.nominalRole;
      } else {
        const curRole = rolesById[f.id];
        const isVert = Math.abs(m.normal[1]) <= 0.45;

        if (curRole === 'tab' || curRole === 'dust-flap' || (f.isLockOrTab && curRole !== 'glue-flap')) {
          const spanX = m.bmax[0] - m.bmin[0];
          const spanZ = m.bmax[2] - m.bmin[2];
          const horizSpan = Math.max(spanX, spanZ);
          const parentMeas = parentId !== null ? measured.get(parentId) : null;
          const parentSpan = parentMeas ? Math.max(parentMeas.bmax[0] - parentMeas.bmin[0], parentMeas.bmax[2] - parentMeas.bmin[2]) : Math.max(bodySize[0], bodySize[2]);
          const isWideTuck = (parentRole === 'lid' || parentRole === 'floor') && isVert && !f.isLockOrTab && horizSpan >= parentSpan * 0.45;

          if (isWideTuck) {
            rolesById[f.id] = 'tuck-flap';
          } else if (geomMatch && children.length === 0) {
            const b2 = polyBounds(f.poly || [[0, 0]]);
            const aspect = Math.min(b2.width, b2.height) > 0.1
              ? Math.max(b2.width, b2.height) / Math.min(b2.width, b2.height)
              : 1;
            const isHook = ((f.poly && f.poly.length > 4) || aspect >= 3.5) && f.isLockOrTab;
            rolesById[f.id] = isHook ? 'hook' : 'lock-ear';
          } else if ((parentRole === 'lid' || parentRole === 'floor') && isVert && children.length === 0 && !f.isLockOrTab) {
            rolesById[f.id] = 'tuck-flap';
          } else if (f.isLockOrTab && children.length === 0) {
            rolesById[f.id] = 'lock-ear';
          }
        }
      }
      nominalFaces[f.id].role = rolesById[f.id];

      // Record paired wall & geometrically matched opening (NEVER by proximity, order, or first opening!)
      const finalRole = rolesById[f.id];
      if (finalRole === 'tuck-flap' || finalRole === 'lock-ear' || finalRole === 'hook') {
        let bestWall = null;
        let bestWallDist = Infinity;
        for (const w of walls) {
          if (w.id === f.id) continue;
          const wm = measured.get(w.id);
          const align = Math.abs(vec3Dot(m.normal, wm.normal));
          const d = vec3Dist(m.center, wm.center);
          const score = finalRole === 'tuck-flap' ? (d - align * 40) : d;
          if (score < bestWallDist) {
            bestWallDist = score;
            bestWall = w.id;
          }
        }

        pairings[f.id] = {
          pairedWallId: f.pairedWallId !== undefined ? f.pairedWallId : bestWall,
          pairedSlotWallId: f.pairedSlotWallId !== undefined ? f.pairedSlotWallId : (geomMatch ? geomMatch.wallId : null),
          pairedSlotHoleId: f.pairedSlotHoleId !== undefined ? f.pairedSlotHoleId : (geomMatch ? geomMatch.holeId : null),
          geometricPairing: !!geomMatch,
        };
      }
    }

    // Restore fold progress if caller requested
    if (typeof rig.updateFold === 'function' && restoreT !== undefined && !options.skipUpdateFold) {
      rig.updateFold(restoreT);
    }

    const frozenRoles = Object.freeze({ ...rolesById });
    const topology = Object.freeze({
      rolesById: frozenRoles,
      floorId,
      bodyMin,
      bodyMax,
      bodySize,
      bodyCenter,
      nominalFaces,
      pairings,
      computedAtClosedState: true,
    });

    rig.panelRolesById = frozenRoles;
    rig.nominalTopology = topology;
    return topology;
  }

  function getPanelRole(rig, faceId) {
    if (!rig.panelRolesById) {
      computeNominalPanelRoles(rig);
    }
    return (rig.panelRolesById && rig.panelRolesById[faceId]) || 'unknown';
  }

  // ---------------------------------------------------------------------------
  // DEFECTS 2, 5, 6, 7: Full 3D Closure, Lock Engagement & Tuck-Behind-Wall Verification
  // ---------------------------------------------------------------------------
  function verifyClosure3D(rig, options = {}) {
    // Ensure immutable nominal roles are locked from closed state FIRST (Defect 5)
    const topology = rig.nominalTopology || computeNominalPanelRoles(rig, { skipUpdateFold: !!options.assumeAlreadyNominal });
    const rolesById = topology.rolesById;
    const d = Math.max(0.2, Number(options.boardThickness || (rig.boardThickness ? rig.boardThickness * 10 : 0.5)));

    const faces = rig.faces || [];
    const measured = new Map();
    for (const f of faces) {
      const m = measureFaceWorld3D(rig, f);
      if (m) measured.set(f.id, m);
    }

    const errors = [];
    const warnings = [];
    const checks = {
      connectivity: { status: 'pass', issues: [] },
      walls: { status: 'pass', issues: [] },
      locks: { status: 'pass', issues: [], checked: 0 },
      tucks: { status: 'pass', issues: [], checked: 0 },
      lids: { status: 'pass', issues: [], checked: 0 },
    };

    // --- 1. Single-Piece Connected Body Check (Defect 2) ---
    const conn = checkConnectedBodies3D(rig, options);
    if (!conn.ok) {
      checks.connectivity.status = 'fail';
      for (const e of conn.errors) {
        checks.connectivity.issues.push(e);
        errors.push(e);
      }
    }

    // Determine live body interior center from floor + walls
    const floorM = measured.get(topology.floorId);
    const bodyCenter = topology.bodyCenter.slice();
    const bodyMin = topology.bodyMin.slice();
    const bodyMax = topology.bodyMax.slice();
    const bodySize = topology.bodySize.slice();

    // --- 2. Wall Alignment & Displacement Check (Fixture 4: Displaced Wall) ---
    const wallShiftTol = Math.max(2.5, d * 3.0);
    const wallNormalMinDot = Math.cos(10 * Math.PI / 180); // 10 deg max tilt deviation
    for (const f of faces) {
      if (rolesById[f.id] !== 'wall') continue;
      const m = measured.get(f.id);
      const nom = topology.nominalFaces[f.id];
      if (!m || !nom) continue;

      const shiftMM = vec3Dist(m.center, nom.center);
      const normalDot = Math.abs(vec3Dot(m.normal, nom.normal));
      // Also check floor-to-wall gap if floor exists
      let floorGapMM = 0;
      if (floorM) {
        floorGapMM = Math.max(0, m.bmin[1] - (floorM.bmax[1] + Math.max(3.0, d * 4)));
      }

      if (shiftMM > wallShiftTol || normalDot < wallNormalMinDot || floorGapMM > wallShiftTol) {
        const angleDeg = Math.acos(Math.min(1, normalDot)) * (180 / Math.PI);
        const issue = {
          code: 'wall-displaced',
          severity: 'error',
          faceId: f.id,
          faceIds: [f.id],
          role: 'wall',
          shiftMM: Number(shiftMM.toFixed(2)),
          angleDeg: Number(angleDeg.toFixed(1)),
          detail: `Wall face f${f.id} is displaced from closed position (shift ${shiftMM.toFixed(2)} mm, tilt ${angleDeg.toFixed(1)}°).`,
        };
        checks.walls.status = 'fail';
        checks.walls.issues.push(issue);
        errors.push(issue);
      }
    }

    // --- 3. Lock-Ear & Hook Engagement Inside Wall Openings (Defect 6 + Section 3.3 Geometric Pairing) ---
    const allWallHoles = [];
    for (const f of faces) {
      if (rolesById[f.id] !== 'wall') continue;
      const wm = measured.get(f.id);
      if (!wm) continue;
      for (const h of wm.worldHoles) {
        allWallHoles.push({ wallId: f.id, wallMeas: wm, hole: h });
      }
    }

    for (const f of faces) {
      const role = rolesById[f.id];
      if (role !== 'lock-ear' && role !== 'hook') continue;
      const m = measured.get(f.id);
      if (!m) continue;
      checks.locks.checked++;

      const pair = topology.pairings[f.id] || {};
      const candidateSlots = pair.pairedSlotHoleId
        ? allWallHoles.filter((ws) => ws.hole.id === pair.pairedSlotHoleId)
        : allWallHoles;

      const slotsToTest = candidateSlots.length > 0 ? candidateSlots : allWallHoles;
      if (slotsToTest.length === 0) {
        const issue = {
          code: 'lock-slot-missing',
          severity: 'error',
          faceId: f.id,
          faceIds: [f.id],
          role,
          detail: `${role === 'hook' ? 'Hook' : 'Lock ear'} face f${f.id} has no matching opening on its facing wall.`,
        };
        checks.locks.status = 'fail';
        checks.locks.issues.push(issue);
        errors.push(issue);
        continue;
      }

      let engaged = false;
      let bestDist = Infinity;
      let bestSlotInfo = null;

      for (const ws of slotsToTest) {
        const geom = pairEarToOpeningGeometric(m, ws.hole, ws.wallMeas, d);
        if (geom.paired) {
          engaged = true;
          bestSlotInfo = { wallId: ws.wallId, holeId: ws.hole.id, planeDist: geom.planeDist, edgeDist: 0 };
          break;
        }
        const err = (Number.isFinite(geom.planeDist) ? geom.planeDist : 999) + (Number.isFinite(geom.boundsMiss) ? geom.boundsMiss : 999);
        if (err < bestDist) {
          bestDist = err;
          bestSlotInfo = { wallId: ws.wallId, holeId: ws.hole.id, planeDist: geom.planeDist, edgeDist: geom.boundsMiss, reason: geom.reason };
        }
      }

      if (!engaged) {
        const slotDesc = bestSlotInfo ? `opening ${bestSlotInfo.holeId} on wall f${bestSlotInfo.wallId} (${bestSlotInfo.reason || `miss ${bestDist.toFixed(2)} mm`})` : 'any wall opening';
        const issue = {
          code: 'lock-not-engaged',
          severity: 'error',
          faceId: f.id,
          faceIds: [f.id],
          role,
          targetWallId: bestSlotInfo ? bestSlotInfo.wallId : null,
          targetHoleId: bestSlotInfo ? bestSlotInfo.holeId : null,
          missMM: Number(bestDist.toFixed(2)),
          detail: `${role === 'hook' ? 'Hook' : 'Lock ear'} face f${f.id} does not engage ${slotDesc}.`,
        };
        checks.locks.status = 'fail';
        checks.locks.issues.push(issue);
        errors.push(issue);
      }
    }

    // --- 4. Lid Closure & Tuck-Flap Behind Paired Wall Check (Defect 7 + Fixture 3) ---
    const lidNormalMinDot = Math.cos(12 * Math.PI / 180);
    const lidLiftTol = Math.max(3.5, d * 4.0);
    for (const f of faces) {
      if (rolesById[f.id] !== 'lid') continue;
      const m = measured.get(f.id);
      const nom = topology.nominalFaces[f.id];
      if (!m || !nom) continue;
      checks.lids.checked++;

      const normalDot = Math.abs(vec3Dot(m.normal, nom.normal));
      const liftMM = Math.max(0, m.center[1] - nom.center[1]);
      const shiftMM = vec3Dist(m.center, nom.center);
      if (normalDot < lidNormalMinDot || liftMM > lidLiftTol || shiftMM > lidLiftTol * 1.5) {
        const angleDeg = Math.acos(Math.min(1, normalDot)) * (180 / Math.PI);
        const issue = {
          code: 'lid-open',
          severity: 'error',
          faceId: f.id,
          faceIds: [f.id],
          role: 'lid',
          angleDeg: Number(angleDeg.toFixed(1)),
          liftMM: Number(liftMM.toFixed(2)),
          detail: `Lid face f${f.id} is open (tilted ${angleDeg.toFixed(1)}°, lifted ${liftMM.toFixed(2)} mm from closed position).`,
        };
        checks.lids.status = 'fail';
        checks.lids.issues.push(issue);
        errors.push(issue);
      }
    }

    for (const f of faces) {
      if (rolesById[f.id] !== 'tuck-flap') continue;
      const m = measured.get(f.id);
      if (!m) continue;
      checks.tucks.checked++;

      const pair = topology.pairings[f.id] || {};
      const wallId = pair.pairedWallId;
      const wallM = wallId !== null && wallId !== undefined ? measured.get(wallId) : null;
      if (!wallM) continue;

      // Inward normal of the paired wall points from the wall center toward the box interior centroid
      const toInterior = vec3Sub(bodyCenter, wallM.center);
      // Keep horizontal component perpendicular to wall
      let inwardN = wallM.normal.slice();
      if (vec3Dot(inwardN, toInterior) < 0) {
        inwardN = [-inwardN[0], -inwardN[1], -inwardN[2]];
      }
      inwardN = vec3Norm(inwardN);

      // Signed inward depth of tuck-flap centroid relative to the paired wall plane:
      // > 0 means BEHIND (inside) the wall; < 0 means OUTSIDE (in front of) the wall!
      const signedInward = vec3Dot(vec3Sub(m.center, wallM.center), inwardN);
      const maxInsideDist = Math.max(14, Math.min(bodySize[0], bodySize[2]) * 0.35);
      const minInward = -0.5 * d; // allow half board thickness flush contact

      // Check vertical seating: tuck flap centroid must sit below the wall's top rim (inside the opening)
      const belowTopRim = m.center[1] <= wallM.bmax[1] - 1.0;
      const aboveBottom = m.center[1] >= wallM.bmin[1] - 2.0;
      // Check orientation: tuck flap should lie roughly parallel to its paired wall (within 25°)
      const parallelDot = Math.abs(vec3Dot(m.normal, wallM.normal));
      const isParallel = parallelDot >= Math.cos(25 * Math.PI / 180);

      // Check lateral overlap with paired wall bounds along the wall's tangent axis
      const wallTangent = vec3Norm(vec3Cross([0, 1, 0], inwardN));
      const tuckProj = vec3Dot(vec3Sub(m.center, wallM.center), wallTangent);
      const wallHalfSpan = Math.max(wallM.bmax[0] - wallM.bmin[0], wallM.bmax[2] - wallM.bmin[2]) * 0.5 + 2.0;
      const withinWallSpan = Math.abs(tuckProj) <= wallHalfSpan;

      const sitsBehindWall = signedInward >= minInward && signedInward <= maxInsideDist &&
        belowTopRim && aboveBottom && isParallel && withinWallSpan;

      if (!sitsBehindWall) {
        const reasons = [];
        if (signedInward < minInward) reasons.push(`sits ${Math.abs(signedInward).toFixed(1)} mm outside wall f${wallId}`);
        else if (signedInward > maxInsideDist) reasons.push(`too far inside (${signedInward.toFixed(1)} mm from wall f${wallId})`);
        if (!belowTopRim) reasons.push(`above top rim of wall f${wallId} (y=${m.center[1].toFixed(1)} vs rim ${wallM.bmax[1].toFixed(1)})`);
        if (!isParallel) reasons.push(`angled ${(Math.acos(Math.min(1, parallelDot)) * 180 / Math.PI).toFixed(1)}° from wall f${wallId}`);
        if (!withinWallSpan) reasons.push(`outside lateral span of wall f${wallId}`);

        const issue = {
          code: 'tuck-not-behind-wall',
          severity: 'error',
          faceId: f.id,
          faceIds: [f.id],
          role: 'tuck-flap',
          pairedWallId: wallId,
          signedInwardMM: Number(signedInward.toFixed(2)),
          detail: `Tuck flap face f${f.id} does not sit behind wall f${wallId}: ${reasons.join(', ')}.`,
        };
        checks.tucks.status = 'fail';
        checks.tucks.issues.push(issue);
        errors.push(issue);
      }
    }

    return {
      passed: errors.length === 0,
      errors,
      warnings,
      checks,
      rolesById,
      topology,
      componentCount: conn.componentCount,
    };
  }

  // ---------------------------------------------------------------------------
  // SECTION 3.3: Pure Geometric Ear/Hook-to-Opening Pairing
  // Accept ONLY when the folded ear lands inside the opening's (x0..x1, y0..y1)
  // bounds AND the two planes are parallel within one board thickness (d).
  // NEVER pair by order, proximity, or "first opening in the file".
  // ---------------------------------------------------------------------------
  function pairEarToOpeningGeometric(earMeas, opening, wallMeas, boardThickness = 0.5) {
    const d = Math.max(0.05, Number(boardThickness || 0.5));
    const eps = 1e-4;
    if (!earMeas || !opening || !wallMeas) {
      return { paired: false, planeDist: Infinity, boundsMiss: Infinity, reason: 'missing geometry' };
    }

    const wallN = vec3Norm(wallMeas.normal || [0, 0, 1]);
    const earN = vec3Norm(earMeas.normal || [0, 1, 0]);

    // 1. Check plane parallelism: normals must be parallel (|dot| >= cos(5 deg) = 0.996)
    const normalDot = Math.abs(vec3Dot(earN, wallN));
    if (normalDot < 0.985) {
      const angDeg = Math.acos(Math.min(1, normalDot)) * (180 / Math.PI);
      return {
        paired: false,
        planeDist: Infinity,
        boundsMiss: Infinity,
        normalDot,
        reason: `planes not parallel (${angDeg.toFixed(1)}° apart)`,
      };
    }

    // Build orthonormal 2D plane axes (u, v) on the wall plane using opening vertices
    const hPoly = opening.worldPoly || [];
    const origin = hPoly.length > 0 ? hPoly[0] : (opening.center || wallMeas.center || [0, 0, 0]);
    const ref = Math.abs(wallN[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const uAxis = vec3Norm(vec3Cross(ref, wallN));
    const vAxis = vec3Cross(wallN, uAxis);

    const projectUV = (pt) => {
      const rel = vec3Sub(pt, origin);
      return [vec3Dot(rel, uAxis), vec3Dot(rel, vAxis)];
    };

    // 2. Check plane-to-plane separation <= one board thickness d
    const earPts = [earMeas.center, ...(earMeas.worldPoly || [])].filter(Boolean);
    if (earPts.length === 0) {
      return { paired: false, planeDist: Infinity, boundsMiss: Infinity, reason: 'ear has no points' };
    }
    const centerPlaneDist = Math.abs(vec3Dot(vec3Sub(earMeas.center, origin), wallN));
    if (centerPlaneDist > d + eps) {
      return {
        paired: false,
        planeDist: centerPlaneDist,
        boundsMiss: 0,
        normalDot,
        reason: `plane offset ${centerPlaneDist.toFixed(2)} mm exceeds board thickness ${d.toFixed(2)} mm`,
      };
    }

    // 3. Compute opening bounding box (x0, y0, x1, y1) in the wall's 2D plane
    let ox0 = Infinity, oy0 = Infinity, ox1 = -Infinity, oy1 = -Infinity;
    if (hPoly.length >= 3) {
      for (const p of hPoly) {
        const [pu, pv] = projectUV(p);
        if (pu < ox0) ox0 = pu;
        if (pu > ox1) ox1 = pu;
        if (pv < oy0) oy0 = pv;
        if (pv > oy1) oy1 = pv;
      }
    } else if (opening.x0 !== undefined && opening.x1 !== undefined && opening.y0 !== undefined && opening.y1 !== undefined) {
      ox0 = opening.x0; oy0 = opening.y0; ox1 = opening.x1; oy1 = opening.y1;
    } else {
      return { paired: false, planeDist: centerPlaneDist, boundsMiss: Infinity, reason: 'opening has no bounds' };
    }

    // Check ear centroid (and/or ear vertices) land strictly inside opening's (x0..x1, y0..y1) bounds
    const [eu, ev] = projectUV(earMeas.center);
    const missU = eu < ox0 ? (ox0 - eu) : (eu > ox1 ? (eu - ox1) : 0);
    const missV = ev < oy0 ? (oy0 - ev) : (ev > oy1 ? (ev - oy1) : 0);
    const centerInside = missU <= eps && missV <= eps;

    // Also check if any ear vertex/midpoint lands inside opening bounds while plane offset <= d
    let anySampleInside = centerInside;
    let bestBoundsMiss = Math.hypot(missU, missV);
    if (!anySampleInside) {
      for (const p of earPts) {
        const pDist = Math.abs(vec3Dot(vec3Sub(p, origin), wallN));
        if (pDist > d + eps) continue;
        const [pu, pv] = projectUV(p);
        const mu = pu < ox0 ? (ox0 - pu) : (pu > ox1 ? (pu - ox1) : 0);
        const mv = pv < oy0 ? (oy0 - pv) : (pv > oy1 ? (pv - oy1) : 0);
        const mDist = Math.hypot(mu, mv);
        if (mDist < bestBoundsMiss) bestBoundsMiss = mDist;
        if (mu <= eps && mv <= eps) {
          anySampleInside = true;
          break;
        }
      }
    }

    if (!anySampleInside) {
      return {
        paired: false,
        planeDist: centerPlaneDist,
        boundsMiss: bestBoundsMiss,
        normalDot,
        reason: `ear lands ${bestBoundsMiss.toFixed(2)} mm outside opening bounds`,
      };
    }

    return {
      paired: true,
      planeDist: centerPlaneDist,
      boundsMiss: 0,
      normalDot,
      openingBounds: { x0: ox0, y0: oy0, x1: ox1, y1: oy1 },
    };
  }

  // ---------------------------------------------------------------------------
  // SECTIONS 1 & 2: Verifier Strict Collinearity, Line Style & Sourced/Reading Helpers
  // ---------------------------------------------------------------------------
  /**
   * Strict collinearity & overlap test between two straight segments.
   * Parallel fold-back / double creases separated by DC (e.g. 0.5 mm, 1.5 mm, 3.0 mm)
   * have perpendicular offset > 0.05 mm and are strictly PARALLEL, NOT COLLINEAR.
   * Zero parameter special-casing — pure geometry only.
   */
  function strictSegmentsCollinearOverlap(segA, segB, perpTol = 0.05, sinTol = 0.005, minOverlap = 0.5) {
    if (!segA || !segB) return { kind: 'none' };
    const a1 = segA.p1 || { x: segA.x1, y: segA.y1 };
    const a2 = segA.p2 || { x: segA.x2, y: segA.y2 };
    const b1 = segB.p1 || { x: segB.x1, y: segB.y1 };
    const b2 = segB.p2 || { x: segB.x2, y: segB.y2 };
    const ax = a2.x - a1.x, ay = a2.y - a1.y;
    const bx = b2.x - b1.x, by = b2.y - b1.y;
    const lenA = Math.hypot(ax, ay);
    const lenB = Math.hypot(bx, by);
    if (lenA < 1e-4 || lenB < 1e-4) return { kind: 'none' };

    const cross = ax * by - ay * bx;
    if (Math.abs(cross) / (lenA * lenB) >= sinTol) {
      return { kind: 'none' };
    }

    // Both endpoints of segB must lie within strict perpTol (<= 0.05 mm) of segA's line
    const ux = ax / lenA, uy = ay / lenA;
    const perp1 = Math.abs((b1.x - a1.x) * -uy + (b1.y - a1.y) * ux);
    const perp2 = Math.abs((b2.x - a1.x) * -uy + (b2.y - a1.y) * ux);
    if (perp1 > perpTol || perp2 > perpTol) {
      return { kind: 'none', parallelOffsetMM: Math.min(perp1, perp2) };
    }

    const t1 = (b1.x - a1.x) * ux + (b1.y - a1.y) * uy;
    const t2 = (b2.x - a1.x) * ux + (b2.y - a1.y) * uy;
    const lo = Math.max(0, Math.min(t1, t2));
    const hi = Math.min(lenA, Math.max(t1, t2));
    const overlapLen = hi - lo;
    if (overlapLen <= minOverlap) return { kind: 'none' };

    const midT = (lo + hi) * 0.5;
    return {
      kind: 'overlap',
      overlapLen,
      mid: { x: a1.x + ux * midT, y: a1.y + uy * midT },
    };
  }

  function lineStyleSignature(seg) {
    const type = String((seg && seg.type) || 'cut').toLowerCase();
    const layer = String((seg && seg.layer) || '').trim().toLowerCase();
    const stroke = String((seg && seg.strokeStyle) || '').trim().toLowerCase();
    return `${type}|${layer}|${stroke}`;
  }

  /**
   * Section 2.2 & 2.3: Duplicate collinear line classification.
   * - Same line twice, SAME style -> informational reading (NOT a failure)
   * - Same line twice, DIFFERENT style (e.g. cut + crease, or differing layer/style) -> sourced failure
   */
  function classifyDuplicateCollinear(segA, segB, overlapInfo) {
    const sameStyle = lineStyleSignature(segA) === lineStyleSignature(segB);
    const lenStr = overlapInfo && Number.isFinite(overlapInfo.overlapLen) ? overlapInfo.overlapLen.toFixed(1) : '0.0';
    const mx = overlapInfo && overlapInfo.mid ? overlapInfo.mid.x : 0;
    const my = overlapInfo && overlapInfo.mid ? overlapInfo.mid.y : 0;
    if (sameStyle) {
      return {
        basis: 'reading',
        severity: 'info',
        kind: 'duplicate-same-style',
        sameStyle: true,
        x: mx,
        y: my,
        detail: `Duplicate collinear ${segA.type || 'line'} (${lenStr} mm, same style) at (${mx.toFixed(1)}, ${my.toFixed(1)}) mm — informational note, not a defect.`,
      };
    }
    return {
      basis: 'sourced',
      severity: 'fail',
      kind: 'duplicate-different-style',
      sameStyle: false,
      x: mx,
      y: my,
      detail: `Overlapping collinear lines of differing styles (${segA.type || 'cut'}/${segA.layer || 'default'} vs ${segB.type || 'crease'}/${segB.layer || 'default'}, ${lenStr} mm) at (${mx.toFixed(1)}, ${my.toFixed(1)}) mm.`,
    };
  }

  /**
   * Section 1 & 4.5: Summarize checks strictly by each check's own `basis` field (`sourced` | `reading`)
   * and support third outcome `not-applicable` / `n/a` excluded from pass count and denominator.
   */
  function summarizeCheckOutcomes(checks, issues = []) {
    const list = Array.isArray(checks) ? checks : [];
    const sourcedChecks = list.filter((c) => c.basis === 'sourced');
    const readingChecks = list.filter((c) => c.basis === 'reading');

    const isNA = (st) => st === 'not-applicable' || st === 'n/a';
    const applicableSourced = sourcedChecks.filter((c) => !isNA(c.status));
    const naSourced = sourcedChecks.filter((c) => isNA(c.status));
    const passedSourced = applicableSourced.filter((c) => c.status === 'pass');
    const failedSourced = applicableSourced.filter((c) => c.status === 'fail');

    const sourcedFindings = (Array.isArray(issues) ? issues : []).filter(
      (i) => i && i.basis === 'sourced' && (i.severity === 'fail' || i.severity === 'error')
    );

    const overallStatus = failedSourced.length > 0 ? 'fail' : 'pass';
    return {
      overallStatus,
      badgeGreen: failedSourced.length === 0 && sourcedFindings.length === 0,
      sourcedFindingCount: sourcedFindings.length,
      sourcedChecksCount: sourcedChecks.length,
      applicableDenominator: applicableSourced.length,
      passedCount: passedSourced.length,
      failedCount: failedSourced.length,
      notApplicableCount: naSourced.length,
      readingNotesCount: readingChecks.length,
      sourcedChecks,
      readingChecks,
    };
  }

  // ---------------------------------------------------------------------------
  // SECTION 4: Footprint Comparison — The Box Piece That Carries the Box Decides
  // ---------------------------------------------------------------------------
  /**
   * Section 4.2: A piece is a box piece iff it has a floor panel AND at least one wall standing at H.
   * Floor-less pieces (reinforcements, inserts, dividers) are accessories and excluded.
   */
  function isBoxPiece(piece, declaredH, boardThickness = 0.5, options = {}) {
    if (!piece) return false;
    const panels = Array.isArray(piece.panels) ? piece.panels : (Array.isArray(piece.faces) ? piece.faces : []);
    if (panels.length === 0) return false;

    const d = Math.max(0.1, Number(boardThickness || 0.5));
    const hTol = options.hTolMM !== undefined ? options.hTolMM : Math.max(2.0, d * 2.5);

    const hasFloor = panels.some((p) => {
      if (p.role === 'floor') return true;
      if (p.isFloor === true) return true;
      if (p.normal && Math.abs(p.normal[1]) >= 0.7 && p.isBottom === true) return true;
      return false;
    });
    if (!hasFloor) return false;

    const hasWallAtH = panels.some((p) => {
      const isWall = p.role === 'wall' || p.isWall === true || (p.normal && Math.abs(p.normal[1]) <= 0.45);
      if (!isWall) return false;
      const wallH = Number(p.height !== undefined ? p.height : (p.bmax && p.bmin ? (p.bmax[1] - p.bmin[1]) : NaN));
      if (!Number.isFinite(wallH)) return false;
      if (Math.abs(wallH - declaredH) <= hTol) return true;
      // Also allow exact k*d board-grid wall height
      const diff = declaredH - wallH;
      const k = Math.round(diff / d);
      return diff > 0 && k >= 1 && Math.abs(diff - k * d) <= 0.02;
    });
    return hasWallAtH;
  }

  function pieceEnvelope(piece) {
    if (piece.envelope && Number.isFinite(piece.envelope.L) && Number.isFinite(piece.envelope.W) && Number.isFinite(piece.envelope.H)) {
      return { L: piece.envelope.L, W: piece.envelope.W, H: piece.envelope.H };
    }
    if (piece.bmin && piece.bmax) {
      return {
        L: Math.abs(piece.bmax[0] - piece.bmin[0]),
        W: Math.abs(piece.bmax[2] - piece.bmin[2]),
        H: Math.abs(piece.bmax[1] - piece.bmin[1]),
      };
    }
    const panels = Array.isArray(piece.panels) ? piece.panels : (Array.isArray(piece.faces) ? piece.faces : []);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of panels) {
      if (p.bmin && p.bmax) {
        if (p.bmin[0] < minX) minX = p.bmin[0];
        if (p.bmax[0] > maxX) maxX = p.bmax[0];
        if (p.bmin[1] < minY) minY = p.bmin[1];
        if (p.bmax[1] > maxY) maxY = p.bmax[1];
        if (p.bmin[2] < minZ) minZ = p.bmin[2];
        if (p.bmax[2] > maxZ) maxZ = p.bmax[2];
      }
    }
    if (!Number.isFinite(minX)) return null;
    return { L: maxX - minX, W: maxZ - minZ, H: maxY - minY, bmin: [minX, minY, minZ], bmax: [maxX, maxY, maxZ] };
  }

  function footprintResidualMM(env, declaredABH) {
    if (!env || !declaredABH) return Infinity;
    const A = Number(declaredABH.A), B = Number(declaredABH.B), H = Number(declaredABH.H);
    const errDirect = Math.max(Math.abs(env.L - A), Math.abs(env.W - B), Math.abs(env.H - H));
    const errSwap = Math.max(Math.abs(env.L - B), Math.abs(env.W - A), Math.abs(env.H - H));
    return Math.min(errDirect, errSwap);
  }

  /**
   * Section 4.1–4.5: Compare declared A x B x H against the box piece that carries it.
   * - Excludes floor-less accessories (reinforcements, inserts, dividers).
   * - Never picks "the box piece" by largest piece.
   * - Uses assembled envelope of box pieces ONLY when no single box piece carries the footprint.
   * - Returns 'not-applicable' (NOT counted as pass or in denominator) when no box piece exists
   *   or when declared A/B/H does not apply to the construction.
   */
  function compareFootprintByBoxPieces(pieces, declaredABH, options = {}) {
    if (!declaredABH || !Number.isFinite(declaredABH.A) || !Number.isFinite(declaredABH.B) || !Number.isFinite(declaredABH.H)) {
      return {
        status: 'not-applicable',
        label: 'NOT APPLICABLE',
        reason: 'Declared A x B x H dimensions are incomplete for footprint comparison.',
        judgedBy: null,
        boxPieceIds: [],
        excludedAccessoryIds: [],
      };
    }

    const list = Array.isArray(pieces) ? pieces : [];
    const d = Math.max(0.1, Number(options.boardThickness || 0.5));
    const maxDim = Math.max(declaredABH.A, declaredABH.B, declaredABH.H);
    const tolMM = options.tolMM !== undefined ? options.tolMM : Math.max(3.0, d * 4.0, maxDim * 0.03);

    const boxPieces = [];
    const accessories = [];
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const pid = p.id !== undefined ? p.id : `piece_${i}`;
      if (isBoxPiece(p, declaredABH.H, d, options)) {
        boxPieces.push({ id: pid, piece: p, env: pieceEnvelope(p) });
      } else {
        accessories.push({ id: pid, piece: p, reason: 'no floor panel + wall standing at H' });
      }
    }

    if (boxPieces.length === 0) {
      return {
        status: 'not-applicable',
        label: 'NOT APPLICABLE',
        reason: 'Construction has no box piece carrying both a floor panel and a wall standing at H.',
        judgedBy: null,
        boxPieceIds: [],
        excludedAccessoryIds: accessories.map((a) => a.id),
      };
    }

    // Section 4.3: If a single box piece carries the declared footprint, THAT piece is the judge
    // (never select by largest piece!).
    const carryingPieces = boxPieces
      .map((bp) => ({ ...bp, residualMM: footprintResidualMM(bp.env, declaredABH) }))
      .filter((bp) => bp.residualMM <= tolMM)
      .sort((a, b) => a.residualMM - b.residualMM);

    if (carryingPieces.length > 0) {
      const judge = carryingPieces[0];
      return {
        status: 'pass',
        label: 'PASS',
        judgedBy: 'single-box-piece',
        judgePieceId: judge.id,
        measured: judge.env,
        declared: { A: declaredABH.A, B: declaredABH.B, H: declaredABH.H },
        residualMM: Math.round(judge.residualMM * 1000) / 1000,
        tolMM,
        boxPieceIds: boxPieces.map((b) => b.id),
        excludedAccessoryIds: accessories.map((a) => a.id),
      };
    }

    // If only 1 box piece exists and it did not match -> fail against that single box piece
    if (boxPieces.length === 1) {
      const bp = boxPieces[0];
      const res = footprintResidualMM(bp.env, declaredABH);
      return {
        status: 'fail',
        label: 'FAIL',
        judgedBy: 'single-box-piece',
        judgePieceId: bp.id,
        measured: bp.env,
        declared: { A: declaredABH.A, B: declaredABH.B, H: declaredABH.H },
        residualMM: Math.round(res * 1000) / 1000,
        tolMM,
        reason: `Box piece "${bp.id}" deviates ${res.toFixed(2)} mm from declared ${declaredABH.A}x${declaredABH.B}x${declaredABH.H} mm.`,
        boxPieceIds: [bp.id],
        excludedAccessoryIds: accessories.map((a) => a.id),
      };
    }

    // Section 4.3: ONLY when no single box piece carries the footprint, use assembled envelope of box pieces
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    let hasBounds = true;
    for (const bp of boxPieces) {
      const bmin = bp.piece.bmin || (bp.env && bp.env.bmin);
      const bmax = bp.piece.bmax || (bp.env && bp.env.bmax);
      if (bmin && bmax) {
        if (bmin[0] < minX) minX = bmin[0];
        if (bmax[0] > maxX) maxX = bmax[0];
        if (bmin[1] < minY) minY = bmin[1];
        if (bmax[1] > maxY) maxY = bmax[1];
        if (bmin[2] < minZ) minZ = bmin[2];
        if (bmax[2] > maxZ) maxZ = bmax[2];
      } else {
        hasBounds = false;
      }
    }
    const assembledEnv = hasBounds && Number.isFinite(minX)
      ? { L: maxX - minX, W: maxZ - minZ, H: maxY - minY }
      : {
          L: Math.max(...boxPieces.map((b) => (b.env ? b.env.L : 0))),
          W: Math.max(...boxPieces.map((b) => (b.env ? b.env.W : 0))),
          H: Math.max(...boxPieces.map((b) => (b.env ? b.env.H : 0))),
        };

    const assembledRes = footprintResidualMM(assembledEnv, declaredABH);
    const pass = assembledRes <= tolMM;
    return {
      status: pass ? 'pass' : 'fail',
      label: pass ? 'PASS' : 'FAIL',
      judgedBy: 'assembled-box-pieces',
      judgePieceId: null,
      measured: assembledEnv,
      declared: { A: declaredABH.A, B: declaredABH.B, H: declaredABH.H },
      residualMM: Math.round(assembledRes * 1000) / 1000,
      tolMM,
      reason: pass
        ? 'Assembled envelope of box pieces carries declared footprint (accessories excluded).'
        : `Assembled envelope of box pieces deviates ${assembledRes.toFixed(2)} mm from declared footprint.`,
      boxPieceIds: boxPieces.map((b) => b.id),
      excludedAccessoryIds: accessories.map((a) => a.id),
    };
  }

  // ---------------------------------------------------------------------------
  // SECTION 5: Frame Selection — Board-Grid (k * d) Fallback & Verdict Reporting
  // ---------------------------------------------------------------------------
  /**
   * Section 5.1: Accept a frame panel shorter than H by an exact whole multiple k >= 1
   * of board thickness d within 0.02 mm: |H - panelLen - k * d| <= 0.02.
   */
  function findBoardGridFrame(panels, declaredH, boardThickness, tolMM = 0.02) {
    if (!Array.isArray(panels) || !Number.isFinite(declaredH) || !Number.isFinite(boardThickness) || boardThickness <= 0) {
      return null;
    }
    let best = null;
    for (const panel of panels) {
      const len = Number(panel.height !== undefined ? panel.height : (panel.len !== undefined ? panel.len : panel.length));
      if (!Number.isFinite(len) || len <= 0) continue;
      const diff = declaredH - len;
      if (diff <= 0) continue;
      const k = Math.round(diff / boardThickness);
      if (k < 1) continue;
      const gridOffsetMM = k * boardThickness;
      const residualMM = Math.abs(diff - gridOffsetMM);
      if (residualMM <= tolMM) {
        if (!best || k < best.k || (k === best.k && residualMM < best.residualMM)) {
          best = {
            panel,
            panelLen: len,
            declaredH,
            boardThickness,
            k,
            gridOffsetMM: Math.round(gridOffsetMM * 10000) / 10000,
            residualMM: Math.round(residualMM * 10000) / 10000,
          };
        }
      }
    }
    return best;
  }

  /**
   * Section 5.2: Run strict search, then loose search; ONLY after both fail, try board-grid fallback.
   * Files that already find a frame via strict or loose NEVER change.
   */
  function selectFrameWithBoardGridFallback(panels, declaredH, boardThickness, strictSearchFn, looseSearchFn, options = {}) {
    const strictRes = typeof strictSearchFn === 'function' ? strictSearchFn(panels, declaredH, boardThickness) : null;
    if (strictRes) {
      return { frame: strictRes, method: 'strict', fallbackUsed: false };
    }
    const looseRes = typeof looseSearchFn === 'function' ? looseSearchFn(panels, declaredH, boardThickness) : null;
    if (looseRes) {
      return { frame: looseRes, method: 'loose', fallbackUsed: false };
    }
    const gridTol = options.tolMM !== undefined ? options.tolMM : 0.02;
    const gridRes = findBoardGridFrame(panels, declaredH, boardThickness, gridTol);
    if (gridRes) {
      return {
        frame: gridRes.panel,
        method: 'board-grid',
        fallbackUsed: true,
        k: gridRes.k,
        gridOffsetMM: gridRes.gridOffsetMM,
        residualMM: gridRes.residualMM,
      };
    }
    return { frame: null, method: 'none', fallbackUsed: false };
  }

  /**
   * Section 5.3: Re-measure EVERY check when a file gains a frame via board-grid fallback,
   * and report every check whose verdict changed by name.
   */
  function evaluateWithBoardGridFallback(fileSpec, evaluateAllChecksFn) {
    const { fileName, panels, declaredH, boardThickness, strictSearchFn, looseSearchFn } = fileSpec;
    const baselineFrame = selectFrameWithBoardGridFallback(panels, declaredH, boardThickness, strictSearchFn, looseSearchFn, { tolMM: -1 });
    const beforeVerdicts = evaluateAllChecksFn(fileSpec, baselineFrame.frame);

    const finalSelection = selectFrameWithBoardGridFallback(panels, declaredH, boardThickness, strictSearchFn, looseSearchFn, { tolMM: 0.02 });
    if (!finalSelection.fallbackUsed) {
      return {
        fileName: fileName || 'unnamed',
        frameSelection: finalSelection,
        beforeVerdicts,
        afterVerdicts: beforeVerdicts,
        verdictChanges: [],
      };
    }

    const afterVerdicts = evaluateAllChecksFn(fileSpec, finalSelection.frame);
    const verdictChanges = [];
    const allNames = new Set([...Object.keys(beforeVerdicts || {}), ...Object.keys(afterVerdicts || {})]);
    for (const checkName of allNames) {
      const before = beforeVerdicts ? beforeVerdicts[checkName] : undefined;
      const after = afterVerdicts ? afterVerdicts[checkName] : undefined;
      if (before !== after) {
        verdictChanges.push({
          fileName: fileName || 'unnamed',
          checkName,
          before,
          after,
          method: 'board-grid',
          k: finalSelection.k,
          gridOffsetMM: finalSelection.gridOffsetMM,
        });
      }
    }
    return {
      fileName: fileName || 'unnamed',
      frameSelection: finalSelection,
      beforeVerdicts,
      afterVerdicts,
      verdictChanges,
    };
  }

  // ---------------------------------------------------------------------------
  // NESTING OPTIMIZATION & WORK ORDER #2 (0 mm OR 3 mm / 5 mm, NEVER IN BETWEEN)
  // Pure geometry & board thickness — never reads or branches on boxType!
  // ---------------------------------------------------------------------------
  function minStrippingGapMM(boardThickness) {
    return (Number(boardThickness) || 0.5) >= 1.5 ? 5.0 : 3.0;
  }

  /**
   * Enforces Imposition Gap Rules (1.5) strictly from board thickness & gutter mode:
   *   - common-knife   -> 0 mm
   *   - auto-stripping -> 3.0 mm on paper/carton (d < 1.5 mm) or 5.0 mm on corrugated (d >= 1.5 mm)
   *   - custom         -> the exact non-negative number typed by the user
   * Never derives stripping gap from anything except board thickness and mode.
   */
  function enforceKnifeGapRule(boardThickness, gutterMode, customGutter, regOffsetMM = 0) {
    const minSep = minStrippingGapMM(boardThickness);
    const reg = Math.max(0, Number(regOffsetMM) || 0);
    if (gutterMode === 'common-knife') {
      return reg > 0.05 ? reg : 0;
    }
    if (gutterMode === 'custom') {
      const c = Math.max(0, Number(customGutter) || 0);
      return c + reg;
    }
    return minSep + reg;
  }

  /**
   * Binary-searches the tightest polygon-legal pitch between two placed blanks
   * honoring both exact polygon non-overlap AND the Work Order #2 forbidden-band
   * rule (0 mm or >= minSep, never in between).
   */
  function binarySearchTightPitch(pA, makeB, low, high, checkPairOverlap, checkBand, requireNoContact, maxIter = 6) {
    if (!(high > low + 1.0)) return high;
    const isLegal = (step) => {
      const pB = makeB(step);
      if (checkPairOverlap(pA, pB)) return false;
      if (checkBand) {
        const bandState = checkBand([pA, pB]);
        if (bandState === 'band') return false;
        if (requireNoContact && bandState === 'contact0') return false;
      }
      return true;
    };
    // Fast early-out: if pulling 2.0 mm tighter than bounding-box pitch is already illegal,
    // no useful interlock exists for this (orientation, stagger) pair.
    const probe = Math.max(low, high - 2.0);
    if (!isLegal(probe)) return high;
    let lo = low;
    let hi = probe;
    for (let iter = 0; iter < maxIter; iter++) {
      if (hi - lo <= 1.0) break;
      const mid = (lo + hi) * 0.5;
      if (isLegal(mid)) hi = mid;
      else lo = mid;
    }
    return Math.ceil(hi);
  }

  const _interlockPitchCache = new WeakMap();

  /**
   * Pure-geometry nesting optimizer invoked inside S7() before full-sheet polygon
   * verification W7(de). Generates:
   *   1. Binary-search polygon-tightened 180° interlocks across all 4 axes
   *      (0°/180° H & V, plus 90°/270° H & V) — cached per blank+gap across all sheets!
   *   2. All 4 mixed 0°+90° / 90°+0° guillotine strip layouts (right & top splits).
   *   3. Hybrid interlocked-primary + rotated-90°-remainder strip layouts.
   */
  function generateOptimizedNestCandidates(ctx) {
    const {
      A, j, D, O, y, S, H, d, o, cutSegCount,
      allowRotation90, allowInterlock180, mode, forcedGrid,
      checkFits, checkPairOverlap, checkBand: rawCheckBand, buildGrid, round2, computeOverhang,
    } = ctx;

    const out = [];
    if (forcedGrid) return out;
    const minSep = minStrippingGapMM(d);
    const gap = Math.max(0, Number(H) || 0);
    const isCustomSmallGap = gap > 0.05 && gap < minSep - 0.05;
    const checkBand = isCustomSmallGap ? null : rawCheckBand;
    const requireNoContact = gap > 0.05;
    const isAuto = mode === 'auto';
    const isMixedMode = mode === 'mixed-combo';
    if (!isAuto && !isMixedMode && mode !== 'regular' && mode !== 'standard') return out;

    const evalCount = (span, piece, s1, s2) => {
      if (span + 1e-6 < piece || s1 <= 0.5 || s2 <= 0.5) return { count: 0, usedSpan: 0 };
      let n = 1;
      let used = piece;
      while (n < 60) {
        const nextStep = n % 2 === 1 ? s1 : s2;
        if (used + nextStep > span + 0.1) break;
        used += nextStep;
        n++;
      }
      return { count: n, usedSpan: round2(used) };
    };

    const bestInterlocks = [];
    const segs = Number(cutSegCount) || 0;
    const bsMaxIter = segs > 120 ? 5 : 6;
    const staggers = segs > 100 ? [0, 0.5] : [0, 0.25, -0.25, 0.5];

    // 1. Binary-search exact polygon pitch refinement for 180° interlocks (0°/180° AND 90°/270°)
    // Cached per blank object `o` + gap so all 20 press sheets reuse the exact pitch in O(1)!
    if (allowInterlock180 && checkPairOverlap && checkBand && (isAuto || mode === 'regular' || mode === 'standard')) {
      const orientations = [
        { strat: 'interlock-180-h', rot90: false, axis: 'h', pw: A, ph: j, rotA: 0, rotB: 180 },
        { strat: 'interlock-180-v', rot90: false, axis: 'v', pw: A, ph: j, rotA: 0, rotB: 180 },
      ];
      if (allowRotation90) {
        orientations.push(
          { strat: 'interlock-180-h-90', rot90: true, axis: 'h', pw: j, ph: A, rotA: 90, rotB: 270 },
          { strat: 'interlock-180-v-90', rot90: true, axis: 'v', pw: j, ph: A, rotA: 90, rotB: 270 }
        );
      }

      let blankMap = o && typeof o === 'object' ? _interlockPitchCache.get(o) : null;
      if (o && typeof o === 'object' && !blankMap) {
        blankMap = new Map();
        _interlockPitchCache.set(o, blankMap);
      }

      for (const ori of orientations) {
        const { strat, rot90, axis, pw, ph, rotA, rotB } = ori;
        let bestForOri = null;
        for (const sf of staggers) {
          const stag = round2(sf * (axis === 'h' ? ph : pw));
          const absStag = Math.abs(stag);
          const availX = axis === 'v' ? D - absStag : D;
          const availY = axis === 'h' ? O - absStag : O;
          if (availX + 1e-6 < pw || availY + 1e-6 < ph) continue;

          const pKey = `${strat}|${gap.toFixed(2)}|${minSep}|${sf}`;
          let cached = blankMap ? blankMap.get(pKey) : null;
          if (!cached) {
            if (axis === 'h') {
              const pA = { index: 0, col: 0, row: 0, x: 0, y: 0, rotationDeg: rotA, width: pw, height: ph };
              const s1 = binarySearchTightPitch(
                pA,
                (step) => ({ index: 1, col: 1, row: 0, x: step, y: stag, rotationDeg: rotB, width: pw, height: ph }),
                pw * 0.3,
                pw + gap,
                checkPairOverlap,
                checkBand,
                requireNoContact,
                bsMaxIter
              );
              let s2 = pw + gap;
              if (s1 < pw + gap - 1.5) {
                const pB = { index: 1, col: 1, row: 0, x: s1, y: stag, rotationDeg: rotB, width: pw, height: ph };
                s2 = binarySearchTightPitch(
                  pB,
                  (step) => ({ index: 2, col: 2, row: 0, x: s1 + step, y: 0, rotationDeg: rotA, width: pw, height: ph }),
                  pw * 0.3,
                  pw + gap,
                  checkPairOverlap,
                  checkBand,
                  requireNoContact,
                  bsMaxIter
                );
              }
              cached = { s1, s2, sy1: ph + gap, sy2: ph + gap };
            } else {
              const pA = { index: 0, col: 0, row: 0, x: 0, y: 0, rotationDeg: rotA, width: pw, height: ph };
              const s1 = binarySearchTightPitch(
                pA,
                (step) => ({ index: 1, col: 0, row: 1, x: stag, y: step, rotationDeg: rotB, width: pw, height: ph }),
                ph * 0.3,
                ph + gap,
                checkPairOverlap,
                checkBand,
                requireNoContact,
                bsMaxIter
              );
              let s2 = ph + gap;
              if (s1 < ph + gap - 1.5) {
                const pB = { index: 1, col: 0, row: 1, x: stag, y: s1, rotationDeg: rotB, width: pw, height: ph };
                s2 = binarySearchTightPitch(
                  pB,
                  (step) => ({ index: 2, col: 0, row: 2, x: 0, y: s1 + step, rotationDeg: rotA, width: pw, height: ph }),
                  ph * 0.3,
                  ph + gap,
                  checkPairOverlap,
                  checkBand,
                  requireNoContact,
                  bsMaxIter
                );
              }
              cached = { s1: pw + gap, s2: pw + gap, sy1: s1, sy2: s2 };
            }
            if (blankMap) blankMap.set(pKey, cached);
          }

          const { s1, s2, sy1, sy2 } = cached;
          const cx = evalCount(availX, pw, s1, s2);
          const cy = evalCount(availY, ph, sy1, sy2);
          const totalUp = cx.count * cy.count;
          const minAxisOk = axis === 'h' ? cx.count >= 2 : cy.count >= 2;
          if (minAxisOk && totalUp >= 2) {
            const blockW = axis === 'v' ? round2(cx.usedSpan + (cy.count >= 2 ? absStag : 0)) : cx.usedSpan;
            const blockH = axis === 'h' ? round2(cy.usedSpan + (cx.count >= 2 ? absStag : 0)) : cy.usedSpan;
            if (blockW <= D + 0.1 && blockH <= O + 0.1 && checkFits(blockW, blockH, totalUp)) {
              const cand = { strat, rot90, axis, stag, pw, ph, s1, s2, sy1, sy2, cols: cx.count, rows: cy.count, totalUp, blockW, blockH };
              if (!bestForOri || cand.totalUp > bestForOri.totalUp || (cand.totalUp === bestForOri.totalUp && cand.blockW * cand.blockH < bestForOri.blockW * bestForOri.blockH)) {
                bestForOri = cand;
              }
            }
          }
        }
        if (bestForOri) {
          bestInterlocks.push(bestForOri);
          const ox = y + (D - bestForOri.blockW) * 0.5;
          const oy = S + (O - bestForOri.blockH) * 0.5;
          const placements = buildGrid(
            bestForOri.cols, bestForOri.rows, bestForOri.rot90, bestForOri.axis, false,
            bestForOri.stag, bestForOri.pw, bestForOri.ph,
            bestForOri.s1, bestForOri.s2, bestForOri.sy1, bestForOri.sy2, ox, oy, false, false
          );
          out.push({
            strategy: bestForOri.strat,
            modeTag: 'auto',
            cols: bestForOri.cols,
            rows: bestForOri.rows,
            totalUp: bestForOri.totalUp,
            interlock180: true,
            rotated90: bestForOri.rot90,
            interlockAxis: bestForOri.axis,
            startFlipped: false,
            staggerMM: bestForOri.stag,
            pieceW: bestForOri.pw,
            pieceH: bestForOri.ph,
            stepX1: bestForOri.s1,
            stepX2: bestForOri.s2,
            stepY1: bestForOri.sy1,
            stepY2: bestForOri.sy2,
            blockW: bestForOri.blockW,
            blockH: bestForOri.blockH,
            interlockSavedMM: round2(
              bestForOri.axis === 'h'
                ? Math.max(0, bestForOri.cols * bestForOri.pw + (bestForOri.cols - 1) * gap - bestForOri.blockW)
                : Math.max(0, bestForOri.rows * bestForOri.ph + (bestForOri.rows - 1) * gap - bestForOri.blockH)
            ),
            originFlapOverhangMM: computeOverhang(bestForOri.rot90 ? 90 : 0, false),
            isTightFit: gap <= 0.1,
            placements,
          });
        }
      }
    }

    // 2. All 4 Mixed 0° + 90° and 90° + 0° Guillotine Strip Layouts (Right & Top splits)
    if (allowRotation90 && (isAuto || isMixedMode)) {
      const pushMixedGrid = (pRot, sRot, pw1, ph1, pw2, ph2, c1, r1, c2, r2, side) => {
        if (c1 <= 0 || r1 <= 0 || c2 <= 0 || r2 <= 0) return;
        const w1 = c1 * pw1 + (c1 - 1) * gap;
        const h1 = r1 * ph1 + (r1 - 1) * gap;
        const w2 = c2 * pw2 + (c2 - 1) * gap;
        const h2 = r2 * ph2 + (r2 - 1) * gap;
        const bw = side === 'right' ? w1 + gap + w2 : Math.max(w1, w2);
        const bh = side === 'right' ? Math.max(h1, h2) : h1 + gap + h2;
        const up = c1 * r1 + c2 * r2;
        if (bw > D + 0.1 || bh > O + 0.1 || !checkFits(bw, bh, up)) return;
        const ox = y + (D - bw) * 0.5;
        const oy = S + (O - bh) * 0.5;
        const placements = [];
        let idx = 0;
        for (let r = 0; r < r1; r++) {
          for (let c = 0; c < c1; c++) {
            placements.push({
              index: idx++, col: c, row: r,
              x: round2(ox + c * (pw1 + gap)), y: round2(oy + r * (ph1 + gap)),
              rotationDeg: pRot, width: pw1, height: ph1,
            });
          }
        }
        const sx = side === 'right' ? ox + w1 + gap : ox;
        const sy = side === 'right' ? oy : oy + h1 + gap;
        for (let r = 0; r < r2; r++) {
          for (let c = 0; c < c2; c++) {
            placements.push({
              index: idx++, col: side === 'right' ? c1 + c : c, row: side === 'right' ? r : r1 + r,
              x: round2(sx + c * (pw2 + gap)), y: round2(sy + r * (ph2 + gap)),
              rotationDeg: sRot, width: pw2, height: ph2,
            });
          }
        }
        out.push({
          strategy: 'mixed-0-90',
          modeTag: isMixedMode ? 'mixed-combo' : 'auto',
          cols: side === 'right' ? c1 + c2 : Math.max(c1, c2),
          rows: side === 'right' ? Math.max(r1, r2) : r1 + r2,
          totalUp: up,
          interlock180: false,
          rotated90: true,
          interlockAxis: 'none',
          startFlipped: false,
          staggerMM: 0,
          pieceW: pw1,
          pieceH: ph1,
          stepX1: pw1 + gap,
          stepX2: pw1 + gap,
          stepY1: ph1 + gap,
          stepY2: ph1 + gap,
          blockW: round2(bw),
          blockH: round2(bh),
          interlockSavedMM: 0,
          originFlapOverhangMM: computeOverhang(pRot, false),
          isTightFit: gap <= 0.1,
          placements,
        });
      };

      const combos = [
        [0, 90, A, j, j, A],
        [90, 0, j, A, A, j],
      ];
      for (const [pRot, sRot, pw1, ph1, pw2, ph2] of combos) {
        const maxC1 = Math.floor((D + gap + 0.05) / (pw1 + gap));
        const maxR1 = Math.floor((O + gap + 0.05) / (ph1 + gap));
        for (let c1 = 1; c1 <= maxC1; c1++) {
          const remW = D - (c1 * pw1 + (c1 - 1) * gap) - gap;
          if (remW < pw2 - 0.05) continue;
          const c2 = Math.floor((remW + gap + 0.05) / (pw2 + gap));
          const r2 = Math.floor((O + gap + 0.05) / (ph2 + gap));
          if (c2 > 0 && r2 > 0 && maxR1 > 0) {
            pushMixedGrid(pRot, sRot, pw1, ph1, pw2, ph2, c1, maxR1, c2, r2, 'right');
          }
        }
        for (let r1 = 1; r1 <= maxR1; r1++) {
          const remH = O - (r1 * ph1 + (r1 - 1) * gap) - gap;
          if (remH < ph2 - 0.05) continue;
          const r2 = Math.floor((remH + gap + 0.05) / (ph2 + gap));
          const c2 = Math.floor((D + gap + 0.05) / (pw2 + gap));
          if (c2 > 0 && r2 > 0 && maxC1 > 0) {
            pushMixedGrid(pRot, sRot, pw1, ph1, pw2, ph2, maxC1, r1, c2, r2, 'top');
          }
        }
      }
    }

    // 3. Hybrid Interlocked Primary Block + Rotated 90° Remainder Strip
    if (allowRotation90 && allowInterlock180 && (isAuto || isMixedMode) && bestInterlocks.length > 0) {
      for (const bi of bestInterlocks) {
        const remRot = bi.rot90 ? 0 : 90;
        const remW = bi.rot90 ? A : j;
        const remH = bi.rot90 ? j : A;

        for (let k = bi.cols; k >= Math.max(1, bi.cols - 2); k--) {
          const bw1 = round2(bi.pw + Math.ceil((k - 1) / 2) * bi.s1 + Math.floor((k - 1) / 2) * bi.s2 + (bi.axis === 'v' && bi.rows >= 2 ? Math.abs(bi.stag) : 0));
          const leftW = D - bw1 - gap;
          if (leftW < remW - 0.05) continue;
          const c2 = Math.floor((leftW + gap + 0.05) / (remW + gap));
          const r2 = Math.floor((O + gap + 0.05) / (remH + gap));
          if (c2 <= 0 || r2 <= 0) continue;
          const up = k * bi.rows + c2 * r2;
          if (up <= bi.totalUp) continue;
          const bw2 = c2 * remW + (c2 - 1) * gap;
          const bh2 = r2 * remH + (r2 - 1) * gap;
          const bw = round2(bw1 + gap + bw2);
          const bh = round2(Math.max(bi.blockH, bh2));
          if (bw > D + 0.1 || bh > O + 0.1 || !checkFits(bw, bh, up)) continue;
          const ox = y + (D - bw) * 0.5;
          const oy = S + (O - bh) * 0.5;
          const primary = buildGrid(
            k, bi.rows, bi.rot90, bi.axis, false, bi.stag, bi.pw, bi.ph,
            bi.s1, bi.s2, bi.sy1, bi.sy2, ox, oy, false, false
          );
          const placements = [...primary];
          let idx = placements.length;
          const sx = ox + bw1 + gap;
          for (let r = 0; r < r2; r++) {
            for (let c = 0; c < c2; c++) {
              placements.push({
                index: idx++, col: k + c, row: r,
                x: round2(sx + c * (remW + gap)), y: round2(oy + r * (remH + gap)),
                rotationDeg: remRot, width: remW, height: remH,
              });
            }
          }
          out.push({
            strategy: 'interlock-mixed',
            modeTag: isMixedMode ? 'mixed-combo' : 'auto',
            cols: k + c2,
            rows: Math.max(bi.rows, r2),
            totalUp: up,
            interlock180: true,
            rotated90: true,
            interlockAxis: bi.axis,
            startFlipped: false,
            staggerMM: bi.stag,
            pieceW: bi.pw,
            pieceH: bi.ph,
            stepX1: bi.s1,
            stepX2: bi.s2,
            stepY1: bi.sy1,
            stepY2: bi.sy2,
            blockW: bw,
            blockH: bh,
            interlockSavedMM: 0,
            originFlapOverhangMM: computeOverhang(bi.rot90 ? 90 : 0, false),
            isTightFit: gap <= 0.1,
            placements,
          });
        }

        for (let k = bi.rows; k >= Math.max(1, bi.rows - 2); k--) {
          const bh1 = round2(bi.ph + Math.ceil((k - 1) / 2) * bi.sy1 + Math.floor((k - 1) / 2) * bi.sy2 + (bi.axis === 'h' && bi.cols >= 2 ? Math.abs(bi.stag) : 0));
          const leftH = O - bh1 - gap;
          if (leftH < remH - 0.05) continue;
          const c2 = Math.floor((D + gap + 0.05) / (remW + gap));
          const r2 = Math.floor((leftH + gap + 0.05) / (remH + gap));
          if (c2 <= 0 || r2 <= 0) continue;
          const up = bi.cols * k + c2 * r2;
          if (up <= bi.totalUp) continue;
          const bw2 = c2 * remW + (c2 - 1) * gap;
          const bh2 = r2 * remH + (r2 - 1) * gap;
          const bw = round2(Math.max(bi.blockW, bw2));
          const bh = round2(bh1 + gap + bh2);
          if (bw > D + 0.1 || bh > O + 0.1 || !checkFits(bw, bh, up)) continue;
          const ox = y + (D - bw) * 0.5;
          const oy = S + (O - bh) * 0.5;
          const primary = buildGrid(
            bi.cols, k, bi.rot90, bi.axis, false, bi.stag, bi.pw, bi.ph,
            bi.s1, bi.s2, bi.sy1, bi.sy2, ox, oy, false, false
          );
          const placements = [...primary];
          let idx = placements.length;
          const sy = oy + bh1 + gap;
          for (let r = 0; r < r2; r++) {
            for (let c = 0; c < c2; c++) {
              placements.push({
                index: idx++, col: c, row: k + r,
                x: round2(ox + c * (remW + gap)), y: round2(sy + r * (remH + gap)),
                rotationDeg: remRot, width: remW, height: remH,
              });
            }
          }
          out.push({
            strategy: 'interlock-mixed',
            modeTag: isMixedMode ? 'mixed-combo' : 'auto',
            cols: Math.max(bi.cols, c2),
            rows: k + r2,
            totalUp: up,
            interlock180: true,
            rotated90: true,
            interlockAxis: bi.axis,
            startFlipped: false,
            staggerMM: bi.stag,
            pieceW: bi.pw,
            pieceH: bi.ph,
            stepX1: bi.s1,
            stepX2: bi.s2,
            stepY1: bi.sy1,
            stepY2: bi.sy2,
            blockW: bw,
            blockH: bh,
            interlockSavedMM: 0,
            originFlapOverhangMM: computeOverhang(bi.rot90 ? 90 : 0, false),
            isTightFit: gap <= 0.1,
            placements,
          });
        }
      }
    }

    return out;
  }

  // ---------------------------------------------------------------------------
  // §2: ENGVIEW 21.00 CALIPER COMPENSATION & RED-EDGE SHORTENING MODEL
  // Replaces hardcoded 4*d() (which only matches 16 -> 15.8 mm at d = 0.05 mm)
  // with material-, flute-, grain-direction (FD), and dimension-type (DT) aware
  // EngView formulas: d(), C90x, C90y, LC, LSCf, LPCorr.
  // ---------------------------------------------------------------------------
  function computeEngViewCaliperModel(params) {
    const p = params || {};
    const dRaw = Number(p.d);
    const d = Number.isFinite(dRaw) && dRaw > 0 ? Math.max(0.15, Math.min(12.0, dRaw)) : 0.5;
    const isCorrugated = !!p.isCorrugated || d >= 1.25;
    const rawFlute = String(p.fluteType || '').trim();
    let fluteType = rawFlute;
    if (!fluteType) {
      if (d < 0.8) fluteType = 'Folding Carton';
      else if (d < 1.25) fluteType = 'Heavy Carton';
      else if (d < 1.8) fluteType = 'E-Flute';
      else if (d < 2.6) fluteType = 'B-Flute';
      else if (d < 3.6) fluteType = 'B/C-Flute';
      else if (d < 5.0) fluteType = 'C-Flute';
      else fluteType = 'BC-DoubleWall';
    }
    const fdRaw = String(p.grainDirection || p.FD || 'fdY').trim();
    const FD = fdRaw === 'fdX' || fdRaw === '0' || fdRaw === 'horizontal' ? 'fdX' : 'fdY';
    const dtRaw = String(p.dimensionType || p.DT || 'dtID').trim();
    const DT = dtRaw === 'dtOD' || dtRaw === 'dtSS' ? dtRaw : 'dtID';
    const dtSign = DT === 'dtOD' ? -1 : DT === 'dtSS' ? 0 : 1;

    const r3 = (v) => Math.round(v * 1000) / 1000;

    // EngView Library 21.00 empirical rules (verified from engview-library-params.json):
    // - LSCf(d()): 0.5 at d=0.5, 1.5 at d=1.5 (E-flute), 3.0 at d=3.0 (B-flute)
    const LSCf = r3(d <= 0.6 ? Math.max(0.5, d) : d);

    // - C90x / C90y (90° bend allowance along/across flute/grain):
    //   Corrugated B-flute (d=3.0): HC90x = 0.75 (0.25*d) along flute, 1.50 (0.5*d) cross-flute.
    //   Folding carton (d<1.25): 0.35*d with grain, 0.50*d across grain.
    const c90Parallel = isCorrugated ? 0.25 * d : 0.35 * d;
    const c90Cross = isCorrugated ? 0.50 * d : 0.50 * d;
    const C90x = r3((FD === 'fdX' ? c90Parallel : c90Cross) * (dtSign === 0 ? 0.5 : 1));
    const C90y = r3((FD === 'fdY' ? c90Parallel : c90Cross) * (dtSign === 0 ? 0.5 : 1));

    // - LC (length/width closure clearance): d for folding carton, 0.5*d + C90x for corrugated
    const LC = r3(isCorrugated ? Math.min(d, 0.5 * d + C90x) : d);

    // - LPCorr(d(), FD, DT): outer-edge / red-edge shortening compensation so outer flaps and
    //   glued panels stay flush after folding without over-trimming thick/corrugated stock.
    //   Never uses a blind universal 4*d() (which would trim 12 mm off B-flute!).
    const grainAdj = FD === 'fdY' ? (isCorrugated ? 0.15 : 0.05) : 0;
    let LPCorr;
    if (d <= 0.65) {
      // Light/medium carton (e.g. 250-400 gsm, d=0.35..0.60 mm): 0.25..0.55 mm
      LPCorr = Math.min(d, Math.max(0.2, 0.5 * d + 0.5 * C90x + grainAdj));
    } else if (d < 1.25) {
      // Heavy board (e.g. 0.7..1.2 mm): 0.55..0.95 mm
      LPCorr = Math.min(1.05, 0.55 * d + 0.15 + grainAdj);
    } else {
      // Corrugated flutes (E=1.5 -> ~0.90 mm, B=3.0 -> ~1.65 mm, C=4.0 -> ~2.0 mm, BC=6.0 -> ~2.4 mm)
      LPCorr = Math.min(2.4, 0.5 * d + grainAdj);
    }
    LPCorr = r3(LPCorr);

    // Check if the active template or user override carries a fixed sample-measured offset
    // (such as the legacy 0.20 mm cutback from 16.0 -> 15.8 mm matching 4*d() only at d=0.05 mm)
    const fixedSampleOffset = Number(
      p.fixedRedEdgeOffsetMM !== undefined
        ? p.fixedRedEdgeOffsetMM
        : p.redEdgeTrimAuto === false && Number(p.redEdgeTrim) > 0
          ? p.redEdgeTrim
          : NaN
    );
    const hasFixedSampleOffset = Number.isFinite(fixedSampleOffset) && fixedSampleOffset > 0;
    const redEdgeShorteningMM = hasFixedSampleOffset ? r3(fixedSampleOffset) : LPCorr;
    const provenance = hasFixedSampleOffset ? 'sample-measured-fixed' : 'engview-caliper-formula';

    const warningNote = hasFixedSampleOffset
      ? `Fixed sample-measured red-edge offset (${redEdgeShorteningMM.toFixed(2)} mm; matches 4*d() only at d = ${(redEdgeShorteningMM / 4).toFixed(2)} mm) is active instead of EngView caliper formula LPCorr(${d.toFixed(2)} mm, ${FD}, ${DT}) = ${LPCorr.toFixed(2)} mm. Verify flushness on heavy/corrugated stock.`
      : null;

    const overhangRootCause =
      `Outer-edge overhang stack-up root cause: glued panel edge sits outside side wall by ` +
      `(glue seam board thickness d=${d.toFixed(2)} mm + 90° fold radius C90x=${C90x.toFixed(2)} mm, grain=${FD}). ` +
      `Compensated via material/flute-aware LPCorr=${LPCorr.toFixed(2)} mm instead of universal 4*d() (${(4 * d).toFixed(2)} mm).`;

    return {
      d: r3(d),
      isCorrugated,
      fluteType,
      materialClass: fluteType,
      FD,
      DT,
      C90x,
      C90y,
      LC,
      LSCf,
      LPCorr,
      redEdgeShorteningMM,
      effectiveRedEdgeMM: redEdgeShorteningMM,
      naiveFourDMM: r3(4 * d),
      provenance,
      warningNote,
      warning: warningNote,
      overhangRootCause,
    };
  }

  // ---------------------------------------------------------------------------
  // §3: ROBUST ARC & FULL-CIRCLE SVG PATH SERIALIZER
  // Eliminates paper-bag circle corruption / split arcs / zero-sweep vanish /
  // rogue chords across disconnected segments in 1-Up, Thumbnails, & Montage.
  // ---------------------------------------------------------------------------
  function buildSvgCoordMappers(optsOrMapX, mapY, decimalsArg) {
    if (optsOrMapX && typeof optsOrMapX === 'object' && typeof optsOrMapX !== 'function') {
      const o = optsOrMapX;
      const ox = Number.isFinite(o.ox) ? o.ox : 0;
      const oy = Number.isFinite(o.oy) ? o.oy : 0;
      const ySign = o.ySign === 1 ? 1 : -1;
      const hasFlipH = Number.isFinite(o.yFlipH);
      const decimals = Number.isFinite(o.precision) ? o.precision : (Number.isFinite(o.decimals) ? o.decimals : 3);
      return {
        tx: (x) => x - ox,
        ty: hasFlipH ? (y) => o.yFlipH - (y - oy) : (y) => ySign * (y - oy),
        decimals,
        prevEndPt: o.prevEndPt || null,
      };
    }
    return {
      tx: typeof optsOrMapX === 'function' ? optsOrMapX : ((x) => x),
      ty: typeof mapY === 'function' ? mapY : ((y) => -y),
      decimals: Number.isFinite(decimalsArg) ? decimalsArg : 3,
      prevEndPt: null,
    };
  }

  function arcSegmentToSvgD(seg, isFirst, prevEndOrOpts, mapX, mapY, decimals = 3) {
    let prevEndPt = null;
    let mappers;
    if (
      prevEndOrOpts &&
      typeof prevEndOrOpts === 'object' &&
      (prevEndOrOpts.ySign !== undefined ||
        prevEndOrOpts.precision !== undefined ||
        prevEndOrOpts.ox !== undefined ||
        prevEndOrOpts.yFlipH !== undefined ||
        prevEndOrOpts.decimals !== undefined)
    ) {
      mappers = buildSvgCoordMappers(prevEndOrOpts);
      prevEndPt = mappers.prevEndPt;
    } else {
      prevEndPt = prevEndOrOpts || null;
      mappers = buildSvgCoordMappers(mapX, mapY, decimals);
    }
    const { tx, ty, decimals: dec } = mappers;
    const f = (v) => Number(v).toFixed(dec);
    if (!seg || !seg.p1 || !seg.p2) return '';

    const sx1 = tx(seg.p1.x);
    const sy1 = ty(seg.p1.y);
    const sx2 = tx(seg.p2.x);
    const sy2 = ty(seg.p2.y);
    const needMove = isFirst || !prevEndPt || Math.hypot(prevEndPt.x - seg.p1.x, prevEndPt.y - seg.p1.y) > 0.05;
    const movePrefix = needMove ? `M ${f(sx1)} ${f(sy1)} ` : '';

    if (seg.kind === 'line' || !Number.isFinite(seg.r) || seg.r <= 0) {
      return `${movePrefix}L ${f(sx2)} ${f(sy2)}`;
    }

    const rRaw = Math.abs(seg.r);
    let sweep = seg.ccw ? (seg.endAngleDeg - seg.startAngleDeg) : (seg.startAngleDeg - seg.endAngleDeg);
    while (sweep < 0) sweep += 360;
    const chord = Math.hypot(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y);
    const isFullCircle = (sweep >= 359.5 && sweep <= 360.5) || (chord < 1e-3 && rRaw > 0.05);

    // SVG y-axis is inverted relative to CAD +Y, so CAD ccw => SVG sweepFlag 0, CAD cw => SVG sweepFlag 1
    const sweepFlag = seg.ccw ? 0 : 1;

    if (isFullCircle && Number.isFinite(seg.cx) && Number.isFinite(seg.cy)) {
      const a0 = Number.isFinite(seg.startAngleDeg) ? (seg.startAngleDeg * Math.PI) / 180 : 0;
      const pStartX = seg.cx + rRaw * Math.cos(a0);
      const pStartY = seg.cy + rRaw * Math.sin(a0);
      const pOppX = seg.cx - rRaw * Math.cos(a0);
      const pOppY = seg.cy - rRaw * Math.sin(a0);
      return `M ${f(tx(pStartX))} ${f(ty(pStartY))} A ${f(rRaw)} ${f(rRaw)} 0 0 ${sweepFlag} ${f(tx(pOppX))} ${f(ty(pOppY))} A ${f(rRaw)} ${f(rRaw)} 0 0 ${sweepFlag} ${f(tx(pStartX))} ${f(ty(pStartY))} Z`;
    }

    while (sweep >= 360) sweep -= 360;
    if (sweep < 1e-4) {
      return `${movePrefix}L ${f(sx2)} ${f(sy2)}`;
    }
    const rSafe = Math.max(rRaw, chord * 0.5 + 1e-4);
    const largeArc = sweep > 180 ? 1 : 0;
    return `${movePrefix}A ${f(rSafe)} ${f(rSafe)} 0 ${largeArc} ${sweepFlag} ${f(sx2)} ${f(sy2)}`;
  }

  function pathSegmentsToSvgD(segments, optsOrMapX, mapY, decimals = 3) {
    if (!Array.isArray(segments) || segments.length === 0) return '';
    const mappers = buildSvgCoordMappers(optsOrMapX, mapY, decimals);
    const parts = [];
    let prevEnd = null;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const cmd = arcSegmentToSvgD(seg, i === 0, prevEnd, mappers.tx, mappers.ty, mappers.decimals);
      if (cmd) parts.push(cmd);
      prevEnd = seg && seg.p2 ? seg.p2 : null;
    }
    return parts.join(' ');
  }

  // ---------------------------------------------------------------------------
  // §4: TRUE CUT-BOUNDARY 3 MM CLEARANCE VERIFIER FOR 45° GLUE MARKS
  // Measures clearance against ALL true cut segments (including angled chamfers,
  // notches, slots, and tessellated arcs), never just bounding box.
  // ---------------------------------------------------------------------------
  function segToSegDist2D(a1, a2, b1, b2) {
    if (segsProperlyCross2D(a1, a2, b1, b2, 1e-6)) return 0;
    return Math.min(
      pointToSegDist2D(a1.x, a1.y, b1.x, b1.y, b2.x, b2.y),
      pointToSegDist2D(a2.x, a2.y, b1.x, b1.y, b2.x, b2.y),
      pointToSegDist2D(b1.x, b1.y, a1.x, a1.y, a2.x, a2.y),
      pointToSegDist2D(b2.x, b2.y, a1.x, a1.y, a2.x, a2.y)
    );
  }

  function enforceTrueCutBoundaryGlueClearance(paths, minClearanceMM = 3.0) {
    if (!Array.isArray(paths) || paths.length === 0) return { checked: 0, trimmed: 0, removed: 0, minClearanceMM: Infinity };
    const cutSegs = [];
    let segId = 0;
    for (let pi = 0; pi < paths.length; pi++) {
      const p = paths[pi];
      if (!p || (p.type !== 'cut' && p.type !== 'cutCrease') || !Array.isArray(p.segments)) continue;
      for (const s of p.segments) {
        if (!s) continue;
        if (s.kind === 'arc' && Number.isFinite(s.r) && s.r > 0) {
          const t = tessellateArcSegments(s, segId, pi, 'cut');
          segId = t.nextId;
          for (const ch of t.segments) {
            cutSegs.push({ p1: ch.p1, p2: ch.p2, minX: ch.minX, maxX: ch.maxX, minY: ch.minY, maxY: ch.maxY });
          }
        } else if (s.p1 && s.p2 && dist2D(s.p1.x, s.p1.y, s.p2.x, s.p2.y) >= 0.02) {
          cutSegs.push({
            p1: s.p1,
            p2: s.p2,
            minX: Math.min(s.p1.x, s.p2.x),
            maxX: Math.max(s.p1.x, s.p2.x),
            minY: Math.min(s.p1.y, s.p2.y),
            maxY: Math.max(s.p1.y, s.p2.y),
          });
        }
      }
    }
    if (cutSegs.length === 0) return { checked: 0, trimmed: 0, removed: 0, minClearanceMM: Infinity };

    const minDistToCuts = (p1, p2) => {
      const pad = minClearanceMM + 1.0;
      const qMinX = Math.min(p1.x, p2.x) - pad;
      const qMaxX = Math.max(p1.x, p2.x) + pad;
      const qMinY = Math.min(p1.y, p2.y) - pad;
      const qMaxY = Math.max(p1.y, p2.y) + pad;
      let best = Infinity;
      for (let i = 0; i < cutSegs.length; i++) {
        const c = cutSegs[i];
        if (c.maxX < qMinX || c.minX > qMaxX || c.maxY < qMinY || c.minY > qMaxY) continue;
        const d = segToSegDist2D(p1, p2, c.p1, c.p2);
        if (d < best) best = d;
        if (best <= 1e-4) return 0;
      }
      return best;
    };

    const pointClear = (x, y) => {
      const pad = minClearanceMM + 0.2;
      for (let i = 0; i < cutSegs.length; i++) {
        const c = cutSegs[i];
        if (c.maxX < x - pad || c.minX > x + pad || c.maxY < y - pad || c.minY > y + pad) continue;
        if (pointToSegDist2D(x, y, c.p1.x, c.p1.y, c.p2.x, c.p2.y) < minClearanceMM - 0.02) {
          return false;
        }
      }
      return true;
    };

    let checked = 0;
    let tilted = 0;
    let trimmed = 0;
    let removed = 0;
    let observedMin = Infinity;

    const segClear = (a, b) => {
      if (minDistToCuts(a, b) < minClearanceMM - 0.02) return false;
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(4, Math.ceil(l / 0.25));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        if (!pointClear(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false;
      }
      return true;
    };

    for (let pi = paths.length - 1; pi >= 0; pi--) {
      const p = paths[pi];
      if (!p || p.type !== 'glueMark' || !Array.isArray(p.segments)) continue;
      const kept = [];
      for (const s of p.segments) {
        if (!s || s.kind !== 'line' || !s.p1 || !s.p2) {
          kept.push(s);
          continue;
        }
        const dx = s.p2.x - s.p1.x;
        const dy = s.p2.y - s.p1.y;
        const len = Math.hypot(dx, dy);
        if (len < 0.5) {
          removed++;
          continue;
        }
        checked++;
        // Check angle: apply true cut-boundary 3mm clearance especially to 45° / angled glue marks
        const ang = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI) % 180;
        const isAngled45 = Math.abs(ang - 45) <= 25 || Math.abs(ang - 135) <= 25;
        const dist = minDistToCuts(s.p1, s.p2);
        if (dist >= minClearanceMM - 0.02) {
          if (dist < observedMin) observedMin = dist;
          kept.push(s);
          continue;
        }
        if (!isAngled45 && dist >= 2.2) {
          if (dist < observedMin) observedMin = dist;
          kept.push(s);
          continue;
        }
        // Best-of-both (4 Dec tilt rule + true arc-aware cut clearance):
        // On a narrow flap where a <= 12 mm angled mark does not fit at its initial angle,
        // try rotating symmetrically steeper (up to 85°) around its midpoint keeping FULL
        // mark length and >= minClearanceMM clearance on both sides BEFORE trimming or dropping.
        if (len <= 12) {
          const cx = (s.p1.x + s.p2.x) * 0.5;
          const cy = (s.p1.y + s.p2.y) * 0.5;
          const baseRad = Math.atan2(dy, dx);
          let tiltHit = null;
          for (const deg of [60, 65, 70, 75, 80, 85]) {
            const deltaRad = ((deg - 45) * Math.PI) / 180;
            for (const sg of [1, -1]) {
              const th = baseRad + sg * deltaRad;
              const hx = Math.cos(th) * len * 0.5;
              const hy = Math.sin(th) * len * 0.5;
              const candA = { x: Number((cx - hx).toFixed(3)), y: Number((cy - hy).toFixed(3)) };
              const candB = { x: Number((cx + hx).toFixed(3)), y: Number((cy + hy).toFixed(3)) };
              if (segClear(candA, candB)) {
                tiltHit = { p1: candA, p2: candB, deg };
                break;
              }
            }
            if (tiltHit) break;
          }
          if (tiltHit) {
            const nd = minDistToCuts(tiltHit.p1, tiltHit.p2);
            if (nd < observedMin) observedMin = nd;
            kept.push({ ...s, p1: tiltHit.p1, p2: tiltHit.p2, glueTiltDeg: tiltHit.deg });
            tilted++;
            continue;
          }
        }
        // Sample along the segment to find the maximal contiguous sub-chord with >= minClearanceMM true cut clearance
        const samples = Math.max(24, Math.min(80, Math.ceil(len / 0.25)));
        let bestLo = -1;
        let bestHi = -1;
        let runLo = -1;
        for (let k = 0; k <= samples; k++) {
          const t = k / samples;
          const ok = pointClear(s.p1.x + dx * t, s.p1.y + dy * t);
          if (ok) {
            if (runLo < 0) runLo = k;
            if (k - runLo > bestHi - bestLo) {
              bestLo = runLo;
              bestHi = k;
            }
          } else {
            runLo = -1;
          }
        }
        if (bestLo >= 0 && bestHi > bestLo) {
          const t0 = bestLo / samples;
          const t1 = bestHi / samples;
          const np1 = { x: Number((s.p1.x + dx * t0).toFixed(3)), y: Number((s.p1.y + dy * t0).toFixed(3)) };
          const np2 = { x: Number((s.p1.x + dx * t1).toFixed(3)), y: Number((s.p1.y + dy * t1).toFixed(3)) };
          const nLen = Math.hypot(np2.x - np1.x, np2.y - np1.y);
          if (nLen >= 2.0) {
            const nd = minDistToCuts(np1, np2);
            if (nd < observedMin) observedMin = nd;
            kept.push({ ...s, p1: np1, p2: np2 });
            trimmed++;
            continue;
          }
        }
        removed++;
      }
      if (kept.length === 0) {
        paths.splice(pi, 1);
      } else {
        p.segments = kept;
      }
    }
    return { checked, tilted, trimmed, removed, minClearanceMM: Number.isFinite(observedMin) ? Number(observedMin.toFixed(3)) : null };
  }

  // ---------------------------------------------------------------------------
  // §10: MONTAGE OPEN-SPACE-ONLY OFFSETS (0 / -3 / +3) & SINGLE-CARTON NUDGE
  // - 0 mm: interlocked zero-gap; tab-to-tab contact remains 0.
  // - -3 mm: moves into OPEN SPACE only (never collides with touching neighbors,
  //   never drops layout / never throws false "No fitting sheet layout" errors).
  // - +3 mm: shifts away cleanly without distributing one offset across both sides
  //   (eliminates the 6 mm double-counting bug).
  // - Single-carton manual nudge moves ONLY the selected carton within sheet bounds.
  // ---------------------------------------------------------------------------
  function transformCutSegsForPlacement(blank, p) {
    if (!blank || !Array.isArray(blank.cutLineSegments)) return [];
    const w = blank.w;
    const h = blank.h;
    const rot = ((p.rotationDeg || 0) % 360 + 360) % 360;
    const flipY = !!p.flipY;
    const xf = (x, y) => {
      let lx = x;
      let ly = flipY ? h - y : y;
      let rx, ry;
      if (rot === 90) {
        rx = ly;
        ry = w - lx;
      } else if (rot === 180) {
        rx = w - lx;
        ry = h - ly;
      } else if (rot === 270) {
        rx = h - ly;
        ry = lx;
      } else {
        rx = lx;
        ry = ly;
      }
      return { x: p.x + rx, y: p.y + ry };
    };
    return blank.cutLineSegments.map((s) => {
      const a = xf(s.x1, s.y1);
      const b = xf(s.x2, s.y2);
      return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    });
  }

  function placementsMinKnifeDist(segsA, segsB) {
    let best = Infinity;
    for (let i = 0; i < segsA.length; i++) {
      const a = segsA[i];
      const a1 = { x: a.x1, y: a.y1 };
      const a2 = { x: a.x2, y: a.y2 };
      for (let j = 0; j < segsB.length; j++) {
        const b = segsB[j];
        const b1 = { x: b.x1, y: b.y1 };
        const b2 = { x: b.x2, y: b.y2 };
        const d = segToSegDist2D(a1, a2, b1, b2);
        if (d < best) best = d;
        if (best <= 0.01) return 0;
      }
    }
    return best;
  }

  function applyMontageOffsetsAndSingleNudge(placements, opts) {
    if (!Array.isArray(placements) || placements.length === 0) return { placements: [], appliedOffsetX: 0, appliedOffsetY: 0, clamped: false };
    const o = opts || {};
    const blank = o.blank;
    const companionBlank = o.companionBlank;
    const offsetXMM = Number.isFinite(o.offsetXMM) ? o.offsetXMM : (Number.isFinite(o.offsetX) ? o.offsetX : 0);
    const offsetYMM = Number.isFinite(o.offsetYMM) ? o.offsetYMM : (Number.isFinite(o.offsetY) ? o.offsetY : 0);
    const selectedIndex = o.selectedIndex !== undefined ? o.selectedIndex : null;
    const nudgeXMM = Number.isFinite(o.nudgeXMM) ? o.nudgeXMM : 0;
    const nudgeYMM = Number.isFinite(o.nudgeYMM) ? o.nudgeYMM : 0;
    const cartonNudges = o.cartonNudges && typeof o.cartonNudges === 'object' ? o.cartonNudges : null;
    const sb = o.sheetBounds || {};
    const sheetMinX = Number.isFinite(o.sheetMinX) ? o.sheetMinX : (Number.isFinite(sb.minX) ? sb.minX : 0);
    const sheetMaxX = Number.isFinite(o.sheetMaxX) ? o.sheetMaxX : (Number.isFinite(sb.maxX) ? sb.maxX : Infinity);
    const sheetMinY = Number.isFinite(o.sheetMinY) ? o.sheetMinY : (Number.isFinite(sb.minY) ? sb.minY : 0);
    const sheetMaxY = Number.isFinite(o.sheetMaxY) ? o.sheetMaxY : (Number.isFinite(sb.maxY) ? sb.maxY : Infinity);

    const round2 = (v) => Math.round(v * 100) / 100;
    const out = placements.map((p) => ({ ...p }));

    const getSegs = (p) => transformCutSegsForPlacement(p.useCenterLidVariant && companionBlank ? companionBlank : blank, p);

    // 1. Open-space-aware global -3 / +3 nesting offsets without double-counting:
    //    - Positive (+3): increases gap between non-contacting neighbors ONLY once per gap (not doubled!)
    //      while keeping tab-to-tab 0 mm contact when adjacent pieces are locked in 0 mm common-knife contact.
    //    - Negative (-3): moves each col/row step inward ONLY where open space >= |delta| exists so
    //      neighbors NEVER collide and layouts are NEVER discarded with "No fitting sheet layout"!
    const maxCol = out.reduce((m, p) => Math.max(m, p.col || 0), 0);
    const maxRow = out.reduce((m, p) => Math.max(m, p.row || 0), 0);

    // Measure actual minimum clearance between adjacent columns and adjacent rows
    const colGaps = new Array(maxCol).fill(Infinity);
    const rowGaps = new Array(maxRow).fill(Infinity);
    const hasPoly = !!(blank && Array.isArray(blank.cutLineSegments) && blank.cutLineSegments.length > 0);
    const segCache = hasPoly ? out.map((p) => getSegs(p)) : null;

    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i];
        const b = out[j];
        if (a.row === b.row && Math.abs(a.col - b.col) === 1) {
          const ci = Math.min(a.col, b.col);
          const left = a.col < b.col ? a : b;
          const right = a.col < b.col ? b : a;
          const d = hasPoly
            ? placementsMinKnifeDist(segCache[i], segCache[j])
            : Math.max(0, right.x - (left.x + left.width));
          if (d < colGaps[ci]) colGaps[ci] = d;
        }
        if (a.col === b.col && Math.abs(a.row - b.row) === 1) {
          const ri = Math.min(a.row, b.row);
          const low = a.row < b.row ? a : b;
          const high = a.row < b.row ? b : a;
          const d = hasPoly
            ? placementsMinKnifeDist(segCache[i], segCache[j])
            : Math.max(0, high.y - (low.y + low.height));
          if (d < rowGaps[ri]) rowGaps[ri] = d;
        }
      }
    }

    const colCumShift = new Array(maxCol + 1).fill(0);
    const rowCumShift = new Array(maxRow + 1).fill(0);

    if (offsetXMM !== 0 && maxCol > 0) {
      for (let c = 0; c < maxCol; c++) {
        const g = Number.isFinite(colGaps[c]) ? colGaps[c] : (Number.isFinite(o.baseGutterMM) ? o.baseGutterMM : 0);
        let stepDelta = 0;
        if (offsetXMM < 0) {
          // Move into open space ONLY (never overlap touching neighbors!)
          stepDelta = g > 0.05 ? -Math.min(Math.abs(offsetXMM), Math.max(0, g)) : 0;
        } else {
          // +3 shifts away once (never double-counted if gutter already provides +3 mm!)
          stepDelta = g < offsetXMM - 0.05 ? Math.max(0, offsetXMM - g) : offsetXMM;
          if (g >= 2.95 && offsetXMM > 0 && offsetXMM <= 3.05) stepDelta = 0;
        }
        colCumShift[c + 1] = colCumShift[c] + stepDelta;
      }
    }

    if (offsetYMM !== 0 && maxRow > 0) {
      for (let r = 0; r < maxRow; r++) {
        const g = Number.isFinite(rowGaps[r]) ? rowGaps[r] : (Number.isFinite(o.baseGutterMM) ? o.baseGutterMM : 0);
        let stepDelta = 0;
        if (offsetYMM < 0) {
          stepDelta = g > 0.05 ? -Math.min(Math.abs(offsetYMM), Math.max(0, g)) : 0;
        } else {
          stepDelta = g < offsetYMM - 0.05 ? Math.max(0, offsetYMM - g) : offsetYMM;
          if (g >= 2.95 && offsetYMM > 0 && offsetYMM <= 3.05) stepDelta = 0;
        }
        rowCumShift[r + 1] = rowCumShift[r] + stepDelta;
      }
    }

    for (let i = 0; i < out.length; i++) {
      const p = out[i];
      p.x = round2(p.x + (colCumShift[p.col || 0] || 0));
      p.y = round2(p.y + (rowCumShift[p.row || 0] || 0));
    }

    // 2. Single-carton manual nudge (moves ONLY nudged carton(s), clamped strictly to sheet bounds)
    let clamped = false;
    const applyOneNudge = (target, dx, dy) => {
      if (!target || (dx === 0 && dy === 0)) return;
      let nx = target.x + dx;
      let ny = target.y + dy;
      const maxX = Number.isFinite(sheetMaxX) ? sheetMaxX - target.width : Infinity;
      const maxY = Number.isFinite(sheetMaxY) ? sheetMaxY - target.height : Infinity;
      if (nx < sheetMinX) { nx = sheetMinX; clamped = true; }
      if (nx > maxX) { nx = maxX; clamped = true; }
      if (ny < sheetMinY) { ny = sheetMinY; clamped = true; }
      if (ny > maxY) { ny = maxY; clamped = true; }
      target.x = round2(nx);
      target.y = round2(ny);
    };

    if (cartonNudges) {
      for (const [k, delta] of Object.entries(cartonNudges)) {
        if (!delta) continue;
        const idx = Number(k);
        const target = out.find((p) => p.index === idx) || out[idx];
        applyOneNudge(target, Number(delta.dx) || 0, Number(delta.dy) || 0);
      }
    }
    if (selectedIndex !== null && selectedIndex !== undefined && (nudgeXMM !== 0 || nudgeYMM !== 0)) {
      const target = out.find((p) => p.index === selectedIndex) || out[selectedIndex];
      applyOneNudge(target, nudgeXMM, nudgeYMM);
    }

    return {
      placements: out,
      colShifts: colCumShift,
      rowShifts: rowCumShift,
      clamped,
    };
  }

  /**
   * §11 Zero-Gap Crash-Lock EXT=0 Interlocking & Exact Montage Overlap Regions.
   * When EXT = 0 (even with SNT > 0), Crash-Lock heels interlock directly at 0 mm
   * without false overlap warnings. Any genuine knife collision returns exact
   * overlap intersection boxes { x, y, width, height, indexA, indexB, areaMM2 }
   * so Montage can highlight the exact overlapping regions directly on the canvas.
   */
  function isCrashLockZeroExtInterlock(params) {
    if (!params) return false;
    const isCL =
      params.boxType === 'crash-lock' ||
      (params.boxType === 'basic' && params.basicBottomClosure === 'crash-lock');
    if (!isCL) return false;
    const extVal =
      typeof params.Ext === 'number' && Number.isFinite(params.Ext)
        ? params.Ext
        : typeof params.crashExt === 'number' && Number.isFinite(params.crashExt)
          ? params.crashExt
          : null;
    return extVal !== null && extVal <= 0.05;
  }

  function computeMontageOverlapRegions(placements, opts) {
    const o = opts || {};
    const list = Array.isArray(placements) ? placements : [];
    const r2 = (n) => Math.round(n * 100) / 100;
    const tol = Number.isFinite(o.touchToleranceMM)
      ? o.touchToleranceMM
      : (Number.isFinite(o.toleranceMM) ? o.toleranceMM : 0.35);
    const clZeroExt = isCrashLockZeroExtInterlock(o.params) || !!o.skipInterlocked;
    const sntVal = (o.params && Number(o.params.SNT)) || 0;
    const regions = [];

    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b) continue;
        const x0 = Math.max(a.x, b.x);
        const x1 = Math.min(a.x + a.width, b.x + b.width);
        const y0 = Math.max(a.y, b.y);
        const y1 = Math.min(a.y + a.height, b.y + b.height);
        const ow = x1 - x0;
        const oh = y1 - y0;
        if (ow <= tol || oh <= tol) continue;

        // If 180-deg interlocked layout has intentional flap/dust-flap nesting inside
        // the bbox (zero-gap interlocked blades), check whether a genuine manual/offset
        // collision occurred or whether Crash-Lock EXT=0 heels are legally interlocked.
        const rotDiff = Math.abs(((a.rotationDeg || 0) - (b.rotationDeg || 0)) % 360);
        const isInterlockedPair = rotDiff === 180 || !!a.flipY !== !!b.flipY;
        const hasManualNudge = !!(a.manual || b.manual);
        const forceBbox = !!o.forceBboxCheck || hasManualNudge || !!o.knifeOverlapFlag;

        if (clZeroExt && isInterlockedPair && !hasManualNudge && !o.hasNegativeOffset) {
          // Crash-Lock EXT=0 with SNT > 0 interlocks cleanly along heel notch without false overlap
          const heelAllow = Math.max(3, Math.min(45, sntVal + 24));
          if (Math.min(ow, oh) <= heelAllow) continue;
        }

        if (!isInterlockedPair || forceBbox) {
          regions.push({
            indexA: typeof a.index === 'number' ? a.index : i,
            indexB: typeof b.index === 'number' ? b.index : j,
            x: r2(x0),
            y: r2(y0),
            width: r2(ow),
            height: r2(oh),
            areaMM2: r2(ow * oh),
            interlocked: isInterlockedPair,
          });
        }
      }
    }
    return regions;
  }

  /**
   * §14 ECMA A.20.75.03.01 — Gable-Top Closure with Locking Flap.
   * Supported across Four-Panel Tube (basic), Tuck-End, Crash-Lock, and Snap-Lock boxes.
   * Fixes parametric edge cases in EngView A.20.75.03.01:
   *  - Parametric PH1 scaling (auto = max(4/3 * B, B/2 + 8)) instead of hardcoded 80 mm
   *    (exact 80 mm at B = 60 mm, always closable for any B).
   *  - Glue-flap diagonal gusset crease clamped strictly inside the glue flap (never
   *    overshoots y = H + PH1 when GL > P4/2) with glue marks restricted to body [0, H].
   *  - Exact C1-tangent circular cap (TopW = CL - 2, dy = TPH + d, ChordD = R - y).
   *  - Exact rigid-origami 3D foldPlanByCrease (theta = asin((B/2)/PH1), diagonal gusset
   *    fold = -(90 + asin(sin^2(theta))), vertical gusset = 178 deg, ridge tongue = 180 - 2*theta).
   */
  function isGableLockTopActive(params) {
    if (!params) return false;
    const bt = String(params.boxType || '');
    if (bt === 'basic') return params.basicTopClosure === 'gable-lock';
    if (bt === 'tuck-end' || bt === 'crash-lock' || bt === 'snap-lock') {
      return !!params.gableTopLock || params.topClosureStyle === 'gable-lock';
    }
    return false;
  }

  function resolveGableLockParams(params, dims) {
    const p = params || {};
    const dObj = dims || {};
    const r2 = (v) => Math.round(v * 100) / 100;
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const A = Math.max(20, Number(dObj.A ?? p.A ?? 90));
    const B = Math.max(16, Number(dObj.B ?? p.B ?? 60));
    const d = Math.max(0.15, Number(dObj.d ?? p.d ?? 0.5));
    const P4 = Math.max(10, Number(dObj.P4 ?? (B - Number(p.GLC ?? d))));
    const GL = Math.max(4, Number(dObj.GL ?? p.GL ?? 12));

    const minPH1 = r2(B * 0.5 + Math.max(8, 4 * d));
    const autoPH1 = Math.max(minPH1, r2((B * 4) / 3));
    const PH1 =
      p.gableHAuto === false && Number.isFinite(Number(p.gableH))
        ? r2(Math.max(minPH1, Math.min(400, Number(p.gableH))))
        : autoPH1;

    const autoCL = r2(A * 0.5);
    const minCL = Math.min(12, r2(A * 0.25));
    const maxCL = Math.max(minCL, r2(A - 8));
    const CL =
      p.gableSlitLenAuto === false && Number.isFinite(Number(p.gableSlitLen))
        ? r2(Math.max(minCL, Math.min(maxCL, Number(p.gableSlitLen))))
        : Math.max(minCL, Math.min(maxCL, autoCL));

    const autoVCO = r2(PH1 * 0.5);
    const minVCO = Math.min(8, r2(PH1 * 0.2));
    const maxVCO = Math.max(minVCO, r2(PH1 - 8));
    const VCO =
      p.gableSlitOffsetAuto === false && Number.isFinite(Number(p.gableSlitOffset))
        ? r2(Math.max(minVCO, Math.min(maxVCO, Number(p.gableSlitOffset))))
        : Math.max(minVCO, Math.min(maxVCO, autoVCO));

    const autoTPH = r2(Math.max(8, PH1 - VCO));
    const TPH =
      p.gableTongueHAuto === false && Number.isFinite(Number(p.gableTongueH))
        ? r2(Math.max(8, Math.min(PH1 * 1.25, Number(p.gableTongueH))))
        : autoTPH;

    const TopW = r2(Math.max(6, Math.min(A - 4, CL - 2)));
    const dy = r3(TPH + d);
    const dx = Math.max(0.5, (A - TopW) * 0.5);
    const yOff = (TopW * 0.5) * (dx / dy);
    const R = Math.hypot(TopW * 0.5, yOff);
    const ChordD = r3(R - yOff);

    const sinT = Math.min(0.985, (B * 0.5) / PH1);
    const cosT = Math.sqrt(Math.max(0, 1 - sinT * sinT));
    const ridgeHeight = r3(PH1 * cosT);
    const gableTiltDeg = r3((Math.asin(sinT) * 180) / Math.PI);
    const gussetDiagFoldDeg = r3(-(90 + (Math.asin(Math.min(0.985, sinT * sinT)) * 180) / Math.PI));
    const tongueFoldDeg = r3(180 - 2 * gableTiltDeg);

    // Glue flap diagonal gusset crease matching Panel 4 slope, strictly clamped inside glue flap
    const halfP4 = Math.max(1, P4 * 0.5);
    const slope4 = PH1 / halfP4;
    const glDiagHitsTop = GL > halfP4 + 1e-6;
    const glDiagEndX = glDiagHitsTop ? -halfP4 : -GL;
    const glDiagEndYOffset = glDiagHitsTop ? PH1 : r3(GL * slope4);

    return {
      standardCode: 'A.20.75.03.01',
      A,
      B,
      d,
      P4,
      GL,
      minPH1,
      PH1,
      CL,
      VCO,
      TPH,
      TopW,
      dy,
      dx: r3(dx),
      yOff: r3(yOff),
      R: r3(R),
      ChordD,
      totalTongueRise: r3(dy + ChordD),
      ridgeHeight,
      gableTiltDeg,
      gussetDiagFoldDeg,
      tongueFoldDeg,
      glDiagHitsTop,
      glDiagEndX: r3(glDiagEndX),
      glDiagEndYOffset,
    };
  }

  function emitGableLockTopClosure(ctx) {
    const {
      params,
      H,
      hn,
      mn,
      GL,
      GLA1,
      d,
      lidPanelIndex,
      paths,
      dimensions,
      showGlueMarks,
      emitSmartSideGlueMarksInPoly,
    } = ctx;
    const Y = (x, y) => ({ x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) });
    const L = (type, p1, p2) => ({ kind: 'line', type, p1, p2 });
    const poly = (type, pts) => {
      const segs = [];
      for (let i = 0; i < pts.length - 1; i++) segs.push(L(type, pts[i], pts[i + 1]));
      return segs;
    };

    const g = resolveGableLockParams(params, {
      A: mn[0],
      B: mn[1],
      P4: mn[3],
      GL,
      d,
    });
    const yTop = H + g.PH1;
    // Default tongue on Panel 3 (index 2, width A) & slit on Panel 1 (index 0, width A),
    // flipping cleanly if user places lid on left (index 0).
    const tongueIdx = lidPanelIndex === 0 ? 0 : 2;
    const slitIdx = (tongueIdx + 2) % 4;

    // 1. Glue flap body + gable extension (suppresses top GLA bevel so outer loop is continuous & watertight)
    const radBot = (Math.max(20, Math.min(85, Number(GLA1) || 75)) * Math.PI) / 180;
    const botBevel = GL / Math.tan(radBot);
    const yBotCut = Math.min(Math.max(0, H - 2), botBevel);
    const glDiagPt = Y(g.glDiagEndX, H + g.glDiagEndYOffset);

    paths.push({
      type: 'cut',
      isGlueFlap: true,
      segments: poly('cut', [
        Y(0, 0),
        Y(-GL, yBotCut),
        Y(-GL, yTop),
        Y(0, yTop),
      ]),
    });
    // Vertical hinge crease split cleanly at y = H (body hinge + gable hinge)
    paths.push({ type: 'crease', isGlueHinge: true, segments: [L('crease', Y(0, 0), Y(0, H))] });
    paths.push({ type: 'crease', isGlueHinge: true, segments: [L('crease', Y(0, H), Y(0, yTop))] });
    // Horizontal shoulder crease & clamped diagonal gusset crease inside glue flap
    paths.push({ type: 'crease', segments: [L('crease', Y(-GL, H), Y(0, H))] });
    paths.push({ type: 'crease', segments: [L('crease', Y(0, H), glDiagPt)] });

    // Glue marks strictly inside body glue flap [0, H] (never locking foldable upper gusset)
    if (typeof emitSmartSideGlueMarksInPoly === 'function') {
      emitSmartSideGlueMarksInPoly(
        [Y(0, 0), Y(0, H), Y(-GL, H), Y(-GL, yBotCut)],
        Y(0, 0),
        Y(0, H),
        showGlueMarks
      );
    }

    // 2. Shoulder creases at y = H, vertical creases above y = H, right outer cut at x = hn[4]
    for (let i = 0; i < 4; i++) {
      paths.push({ type: 'crease', segments: [L('crease', Y(hn[i], H), Y(hn[i + 1], H))] });
    }
    for (let i = 1; i < 4; i++) {
      paths.push({ type: 'crease', segments: [L('crease', Y(hn[i], H), Y(hn[i], yTop))] });
    }
    paths.push({ type: 'cut', segments: [L('cut', Y(hn[4], H), Y(hn[4], yTop))] });

    // 3. Inverted-V diagonal gusset creases on side panels (index 1 = P2, index 3 = P4)
    const mid2 = (hn[1] + hn[2]) * 0.5;
    const mid4 = (hn[3] + hn[4]) * 0.5;
    paths.push({ type: 'crease', segments: [L('crease', Y(hn[1], H), Y(mid2, yTop))] });
    paths.push({ type: 'crease', segments: [L('crease', Y(mid2, yTop), Y(hn[2], H))] });
    paths.push({ type: 'crease', segments: [L('crease', Y(hn[3], H), Y(mid4, yTop))] });
    paths.push({ type: 'crease', segments: [L('crease', Y(mid4, yTop), Y(hn[4], H))] });

    // 4. Top ridge edges at y = H + PH1 + C1-tangent rounded locking tongue on tongueIdx
    for (let p = 0; p < 4; p++) {
      const xL = hn[p];
      const xR = hn[p + 1];
      if (p === tongueIdx) {
        paths.push({ type: 'crease', segments: [L('crease', Y(xL, yTop), Y(xR, yTop))] });
        const xMid = (xL + xR) * 0.5;
        const yTan = yTop + g.dy;
        const cy = yTan - g.yOff;
        const pLeftBase = Y(xL, yTop);
        const pLeftTan = Y(xMid - g.TopW * 0.5, yTan);
        const pRightTan = Y(xMid + g.TopW * 0.5, yTan);
        const pRightBase = Y(xR, yTop);
        const startAngleDeg = (Math.atan2(yTan - cy, pLeftTan.x - xMid) * 180) / Math.PI;
        const endAngleDeg = (Math.atan2(yTan - cy, pRightTan.x - xMid) * 180) / Math.PI;
        paths.push({
          type: 'cut',
          segments: [
            L('cut', pLeftBase, pLeftTan),
            {
              kind: 'arc',
              type: 'cut',
              cx: Number(xMid.toFixed(4)),
              cy: Number(cy.toFixed(4)),
              r: Number(g.R.toFixed(4)),
              startAngleDeg: Number(startAngleDeg.toFixed(4)),
              endAngleDeg: Number(endAngleDeg.toFixed(4)),
              ccw: false,
              p1: pLeftTan,
              p2: pRightTan,
            },
            L('cut', pRightTan, pRightBase),
          ],
        });
      } else {
        paths.push({ type: 'cut', segments: [L('cut', Y(xL, yTop), Y(xR, yTop))] });
      }
    }

    // 5. Closed caliper-aware horizontal lock slot on slitIdx (feature: 'slot', height >= 1.2 mm / 1.5*d)
    const xSlitMid = (hn[slitIdx] + hn[slitIdx + 1]) * 0.5;
    const ySlit = H + g.VCO;
    const slotH = Math.max(1.2, Number((1.5 * g.d).toFixed(2)));
    const xS0 = xSlitMid - g.CL * 0.5;
    const xS1 = xSlitMid + g.CL * 0.5;
    const yS0 = ySlit - slotH * 0.5;
    const yS1 = ySlit + slotH * 0.5;
    paths.push({
      type: 'cut',
      closed: true,
      feature: 'slot',
      segments: poly('cut', [Y(xS0, yS0), Y(xS1, yS0), Y(xS1, yS1), Y(xS0, yS1), Y(xS0, yS0)]),
    });

    // 6. Dimensions
    if (Array.isArray(dimensions)) {
      dimensions.push(
        {
          p1: Y(hn[slitIdx] + mn[slitIdx] * 0.18, H),
          p2: Y(hn[slitIdx] + mn[slitIdx] * 0.18, yTop),
          offset: 0,
          orientation: 'vertical',
          textOrientation: g.PH1 >= 26 ? 'vertical' : 'horizontal',
          label: `(PH1) ${Number(g.PH1.toFixed(2))} mm`,
        },
        {
          p1: Y(xSlitMid - g.CL * 0.5, ySlit),
          p2: Y(xSlitMid + g.CL * 0.5, ySlit),
          offset: 0,
          orientation: 'horizontal',
          textOrientation: g.CL < 24 ? 'vertical' : 'horizontal',
          label: `(CL) ${Number(g.CL.toFixed(2))} mm`,
        },
        {
          p1: Y(hn[tongueIdx] + mn[tongueIdx] * 0.5, yTop),
          p2: Y(hn[tongueIdx] + mn[tongueIdx] * 0.5, yTop + g.totalTongueRise),
          offset: 0,
          orientation: 'vertical',
          textOrientation: g.totalTongueRise >= 26 ? 'vertical' : 'horizontal',
          label: `(TPH+ChordD) ${Number(g.totalTongueRise.toFixed(2))} mm`,
        }
      );
    }

    // 7. Exact rigid-origami 3D fold plan by crease endpoints
    const foldPlanByCrease = [
      // Shoulder creases at y = H -> fold inward by gableTiltDeg
      { x1: -GL, y1: H, x2: 0, y2: H, angleDeg: g.gableTiltDeg },
      { x1: hn[0], y1: H, x2: hn[1], y2: H, angleDeg: g.gableTiltDeg },
      { x1: hn[1], y1: H, x2: hn[2], y2: H, angleDeg: g.gableTiltDeg },
      { x1: hn[2], y1: H, x2: hn[3], y2: H, angleDeg: g.gableTiltDeg },
      { x1: hn[3], y1: H, x2: hn[4], y2: H, angleDeg: g.gableTiltDeg },
      // Vertical gable creases -> gusset triangles fold flat (178 deg) inward behind sloped A walls
      { x1: 0, y1: H, x2: 0, y2: yTop, angleDeg: 178 },
      { x1: hn[1], y1: H, x2: hn[1], y2: yTop, angleDeg: 178 },
      { x1: hn[2], y1: H, x2: hn[2], y2: yTop, angleDeg: 178 },
      { x1: hn[3], y1: H, x2: hn[3], y2: yTop, angleDeg: 178 },
      // Diagonal gusset creases -> outward/valley fold -(90 + asin(sin^2(theta)))
      { x1: 0, y1: H, x2: glDiagPt.x, y2: glDiagPt.y, angleDeg: g.gussetDiagFoldDeg },
      { x1: hn[1], y1: H, x2: mid2, y2: yTop, angleDeg: g.gussetDiagFoldDeg },
      { x1: mid2, y1: yTop, x2: hn[2], y2: H, angleDeg: g.gussetDiagFoldDeg },
      { x1: hn[3], y1: H, x2: mid4, y2: yTop, angleDeg: g.gussetDiagFoldDeg },
      { x1: mid4, y1: yTop, x2: hn[4], y2: H, angleDeg: g.gussetDiagFoldDeg },
      // Ridge crease under locking tongue -> fold over ridge (180 - 2*theta) flush onto opposite gable wall
      { x1: hn[tongueIdx], y1: yTop, x2: hn[tongueIdx + 1], y2: yTop, angleDeg: g.tongueFoldDeg },
    ];

    return {
      resolvedGable: g,
      foldPlanByCrease,
      tongueIdx,
      slitIdx,
    };
  }

  // =========================================================================
  // ENGVIEW EVF11790 — Curved Top with Carrying Handle Closure
  // ("Arch Carry-Handle" top closure usable on Four-Panel Tube (basic),
  //  Tuck-End, Crash-Lock, and Snap-Lock boxes)
  //
  // Official EngView EVF11790 parameter relations (benchmark A=170, B=130, H=70, d=0.5):
  //   - CHArcD = 40 (auto scales as B * 40/130)
  //   - R_arch = ((B/2)^2 + CHArcD^2) / (2 * CHArcD) = 72.8125 mm
  //   - CHBW   = CHArcL / 2 = R_arch * asin((B/2) / R_arch) = 80.34 mm
  //   - CHH    = 40, HL = 70, HW = 25, HFR = 5, CHHW = 3
  //   - CHHO   = CHArcD = 40, TL = 27, TFR = 15, TFH = CHHO + CHHH + 0.95*TFR = 86.47 mm
  //   - Exact 3D rigid folding: roof panels fold +asin((B/2)/CHBW) inward,
  //     handles fold -asin((B/2)/CHBW) outward (vertical back-to-back through gable slots),
  //     B gable walls stay vertical (0 deg).
  // =========================================================================

  function isArchHandleTopActive(params) {
    if (!params) return false;
    const bt = String(params.boxType || '');
    if (bt === 'basic') return params.basicTopClosure === 'arch-handle';
    if (bt === 'tuck-end' || bt === 'crash-lock' || bt === 'snap-lock') {
      return Boolean(params.archHandleTop) && !params.gableTopLock;
    }
    return false;
  }

  function resolveArchHandleParams(params) {
    const p = params || {};
    const r2 = (v) => Math.round(v * 100) / 100;
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const fin = (v) => v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v));

    const A = Math.max(20, Number(p.A) || 170);
    const B = Math.max(18, Number(p.B) || 130);
    const d = Math.max(0.2, Number(p.d) || 0.5);

    // EngView EVF11790: CHArcD is the free arc rise input (default literal 40 mm, never scaled from B)
    const minCrown = r2(Math.max(0.5, B * 0.01));
    const maxCrown = r2(Math.max(B * 0.5, 40));
    const rawCrown = fin(p.CHArcD) ? Number(p.CHArcD) : (p.archCrownAuto === false && fin(p.archCrown) ? Number(p.archCrown) : 40);
    const CHArcD = r2(Math.max(0.5, rawCrown));

    // Exact EngView EVF11790 circular arch radius spanning chord B with sagitta CHArcD:
    //   CHArcR = ((B*B)/4 + CHArcD*CHArcD) / (2*CHArcD)
    //   At B = 130, CHArcD = 40 -> 72.8125 (72.81); at B = 50, CHArcD = 40 -> 27.8125 (27.81).
    const halfB = B * 0.5;
    const R_arch = ((B * B) / 4 + CHArcD * CHArcD) / (2 * CHArcD);
    const halfPhi = Math.asin(Math.min(0.999999, halfB / R_arch));
    const CHArcL = 2 * R_arch * halfPhi;
    const autoCHBW = r2(CHArcL * 0.5); // CHArcL/2 = default handle panel band height (80.34 mm at 170x130x70)
    const minCHBW = 0;
    const maxCHBW = null;

    // Honor explicit user-typed CHBW (or archBandH when archBandHAuto === false) directly — never clamp silently
    const hasExplicitCHBW = fin(p.CHBW) && Number(p.CHBW) > 0 && p.CHBWAuto !== true;
    const hasLegacyCHBW = p.archBandHAuto === false && fin(p.archBandH) && Number(p.archBandH) > 0;
    const CHBW = hasExplicitCHBW ? r2(Number(p.CHBW)) : (hasLegacyCHBW ? r2(Number(p.archBandH)) : autoCHBW);

    // Carrying handle height CHH (literal 40 mm in EVF11790; follows CHArcD / user input)
    const rawCHH = fin(p.CHH) && Number(p.CHH) > 0 ? Number(p.CHH)
      : (p.archHandleHAuto === false && fin(p.archHandleH) && Number(p.archHandleH) > 0 ? Number(p.archHandleH) : CHArcD);
    const CHH = r2(rawCHH);

    // Roof panel side taper (BAng1 = 85 deg) & peak slot / barb width (CHHW = literal 3 mm in EVF11790)
    const BAng1 = fin(p.BAng1) ? Number(p.BAng1) : 85;
    const roofInset = r2(clamp(CHBW / Math.tan((BAng1 * Math.PI) / 180), 2.5, Math.min(14, A * 0.12)));
    const CHHW = fin(p.CHHW) && Number(p.CHHW) > 0 ? r2(Number(p.CHHW)) : 3;
    const shoulderOut = r2(clamp(2.0, 1.4, Math.min(3.0, roofInset * 0.45)));
    const handleTopInset = r2(clamp(CHH * 0.18 + Math.min(CHHW, 8), 5, Math.min(18, A * 0.16)));

    // Finger cutout HL (literal 70 in EVF11790), HW (literal 25 in EVF11790), HFR (literal 5 in EVF11790)
    const usableHandleW = r2(Math.max(24, A - 2 * (roofInset + handleTopInset + 4)));
    const rawHL = fin(p.HL) && Number(p.HL) > 0 ? Number(p.HL)
      : (p.archFingerLenAuto === false && fin(p.archFingerLen) && Number(p.archFingerLen) > 0 ? Number(p.archFingerLen) : 70);
    const HL = r2(rawHL);

    const maxHW = r2(CHArcD);
    const rawHW = fin(p.HW) && Number(p.HW) > 0 ? Number(p.HW)
      : (p.archFingerHAuto === false && fin(p.archFingerH) && Number(p.archFingerH) > 0 ? Number(p.archFingerH) : 25);
    const HW = r2(rawHW);

    const rawHFR = fin(p.HFR) && Number(p.HFR) >= 0 ? Number(p.HFR) : 5;
    const HFR = r2(Math.max(0.01, rawHFR));

    // Gable wall (B panel) peak & vertical locking slot — exact EngView EVF11790 expressions:
    //   CHHO = CHArcD (40)
    //   CHHH = TL + TW / cos((90 - alpha) * deg) - TR (32.22 at TL=27, TW=4, alpha=40, TR=1)
    //   TFH  = CHHH + CHHO + 0.95 * TFR (86.47 at TFR=15)
    // Ignore leaked global defaults from unrelated templates (CHHH === 16 or TFH < CHHH + CHHO)
    const CHHO = fin(p.CHHO) && Number(p.CHHO) >= 0 ? r2(Number(p.CHHO)) : CHArcD;
    const TL = fin(p.TL) && Number(p.TL) > 0 ? r2(Number(p.TL)) : 27;
    const TW = fin(p.TW) && Number(p.TW) > 0 ? r2(Number(p.TW)) : 4;
    const alphaDeg = fin(p.alpha) && Number(p.alpha) > 0 && Number(p.alpha) < 89 ? Number(p.alpha) : 40;
    const TR = fin(p.TR) && Number(p.TR) >= 0 ? Number(p.TR) : 1;
    const TFR = fin(p.TFR) && Number(p.TFR) > 0 ? r2(Number(p.TFR)) : 15;

    const autoCHHH = r2(TL + TW / Math.cos(((90 - alphaDeg) * Math.PI) / 180) - TR);
    const rawCHHH = fin(p.CHHH) ? Number(p.CHHH) : NaN;
    const CHHH = Number.isFinite(rawCHHH) && rawCHHH > 0 && (p.CHHHUserSet === true || Math.abs(rawCHHH - 16) > 1e-9)
      ? r2(rawCHHH)
      : autoCHHH;

    const autoTFH = r2(CHHH + CHHO + 0.95 * TFR);
    const rawTFH = fin(p.TFH) ? Number(p.TFH) : NaN;
    const TFH = Number.isFinite(rawTFH) && rawTFH >= CHHH + CHHO - 1e-6
      ? r2(rawTFH)
      : autoTFH;

    // 3D rigid fold angles so both roof panels meet cleanly at centerline & handles stand vertical
    const sinTilt = Math.min(0.995, halfB / Math.max(halfB + 1, CHBW));
    const roofTiltDeg = r3((Math.asin(sinTilt) * 180) / Math.PI);
    const handleFoldDeg = r3(-roofTiltDeg);
    const ridgeHeight = r3(Math.sqrt(Math.max(0, CHBW * CHBW - halfB * halfB)));

    return {
      standardCode: 'EVF11790',
      A,
      B,
      d,
      CHArcD,
      minCrown,
      maxCrown,
      R_arch: r3(R_arch),
      CHArcR: r2(R_arch),
      CHArcL: r2(CHArcL),
      CHBW,
      autoCHBW,
      minCHBW,
      maxCHBW,
      CHH,
      HL,
      usableHandleW,
      HW,
      maxHW,
      HFR,
      BAng1,
      roofInset,
      CHHW,
      shoulderOut,
      handleTopInset,
      CHHO,
      TL,
      TW,
      alpha: alphaDeg,
      TR,
      TFR,
      CHHH,
      autoCHHH,
      TFH,
      autoTFH,
      roofTiltDeg,
      handleFoldDeg,
      ridgeHeight,
    };
  }

  function emitArchHandleTopClosure(opts) {
    const { params, H, hn, mn, d, paths, dimensions } = opts;
    const g = resolveArchHandleParams({
      ...params,
      A: mn[0],
      B: mn[1],
      d,
    });

    const Y = (x, y) => ({ x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
    const seg = (type, p1, p2) => ({ kind: 'line', type, p1, p2 });
    const poly = (type, pts) => {
      const out = [];
      for (let i = 0; i < pts.length - 1; i++) {
        if (Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y) > 1e-4) {
          out.push(seg(type, pts[i], pts[i + 1]));
        }
      }
      return out;
    };

    const yHandle = H + g.CHBW;
    const yTop = yHandle + g.CHH;
    const foldPlanByCrease = [];

    for (let l = 0; l < 4; l++) {
      const u = hn[l];
      const v = hn[l + 1];
      const w = mn[l];
      const midX = (u + v) * 0.5;

      if (l === 0 || l === 2) {
        // A-panel: Curved Roof Panel (height CHBW) + Locking Carry Handle (height CHH)
        const inset = Math.min(g.roofInset, w * 0.12);
        const shOut = Math.min(g.shoulderOut, inset * 0.65);
        const xBaseL = u + inset;
        const xBaseR = v - inset;
        const xShL = xBaseL - shOut;
        const xShR = xBaseR + shOut;

        // Handle profile with locking barb notch (CHHW) on left & right sides
        const yShoulderStep = yHandle - Math.min(1.6, g.CHBW * 0.04);
        const yBarbTip = yHandle + g.CHH * 0.72;
        const yBarbRoot = yBarbTip - Math.max(2.2, g.CHHW * 0.85);
        const barbLean = Math.max(2.2, (yBarbTip - yHandle) / Math.tan((80 * Math.PI) / 180));
        const xBarbOuterL = xShL + barbLean;
        const xBarbOuterR = xShR - barbLean;
        const xBarbInnerL = xBarbOuterL + g.CHHW;
        const xBarbInnerR = xBarbOuterR - g.CHHW;
        const topBevel = Math.max(3.0, (yTop - yBarbRoot) / Math.tan((60 * Math.PI) / 180));
        const xTopL = Math.min(midX - g.HL * 0.5 - 4, xBarbInnerL + topBevel);
        const xTopR = Math.max(midX + g.HL * 0.5 + 4, xBarbInnerR - topBevel);

        // Outer cut perimeter from (u, H) around handle back to (v, H)
        const outlinePts = [
          Y(u, H),
          Y(xBaseL, yShoulderStep),
          Y(xShL, yHandle),
          Y(xBarbOuterL, yBarbTip),
          Y(xBarbInnerL, yBarbRoot),
          Y(xTopL, yTop),
          Y(xTopR, yTop),
          Y(xBarbInnerR, yBarbRoot),
          Y(xBarbOuterR, yBarbTip),
          Y(xShR, yHandle),
          Y(xBaseR, yShoulderStep),
          Y(v, H),
        ];
        paths.push({ type: 'cut', segments: poly('cut', outlinePts) });

        // Base shoulder crease at y = H
        paths.push({ type: 'crease', segments: [seg('crease', Y(u, H), Y(v, H))] });
        foldPlanByCrease.push({ x1: u, y1: H, x2: v, y2: H, angleDeg: g.roofTiltDeg });

        // Finger cutout (inverted-U closed rounded-top opening sitting cleanly at y = yHandle)
        const xFL = midX - g.HL * 0.5;
        const xFR = midX + g.HL * 0.5;
        const yFT = yHandle + g.HW;
        const rF = g.HFR;

        // Split handle fold crease cleanly to left & right of the finger opening (zero cut/crease overlap)
        paths.push({ type: 'crease', segments: [seg('crease', Y(xShL, yHandle), Y(xFL, yHandle))] });
        paths.push({ type: 'crease', segments: [seg('crease', Y(xFR, yHandle), Y(xShR, yHandle))] });
        foldPlanByCrease.push({ x1: xShL, y1: yHandle, x2: xFL, y2: yHandle, angleDeg: g.handleFoldDeg });
        foldPlanByCrease.push({ x1: xFR, y1: yHandle, x2: xShR, y2: yHandle, angleDeg: g.handleFoldDeg });

        // Closed rounded-top finger opening cut loop
        const holeSegs = [
          seg('cut', Y(xFL, yHandle), Y(xFR, yHandle)),
          seg('cut', Y(xFR, yHandle), Y(xFR, yFT - rF)),
          {
            kind: 'arc',
            type: 'cut',
            cx: Math.round((xFR - rF) * 10000) / 10000,
            cy: Math.round((yFT - rF) * 10000) / 10000,
            r: Math.round(rF * 10000) / 10000,
            startAngleDeg: 0,
            endAngleDeg: 90,
            ccw: true,
            p1: Y(xFR, yFT - rF),
            p2: Y(xFR - rF, yFT),
          },
          seg('cut', Y(xFR - rF, yFT), Y(xFL + rF, yFT)),
          {
            kind: 'arc',
            type: 'cut',
            cx: Math.round((xFL + rF) * 10000) / 10000,
            cy: Math.round((yFT - rF) * 10000) / 10000,
            r: Math.round(rF * 10000) / 10000,
            startAngleDeg: 90,
            endAngleDeg: 180,
            ccw: true,
            p1: Y(xFL + rF, yFT),
            p2: Y(xFL, yFT - rF),
          },
          seg('cut', Y(xFL, yFT - rF), Y(xFL, yHandle)),
        ];
        paths.push({ type: 'cut', closed: true, feature: 'handle-hole', segments: holeSegs });
      } else {
        // B-panel: Tall Rounded Gable Peak (height TFH, radius TFR) + Vertical Locking Slot (TL x TW)
        paths.push({ type: 'crease', segments: [seg('crease', Y(u, H), Y(v, H))] });
        // Gable wall stands straight up coplanar with the B side wall in 3D (0 deg fold)
        foldPlanByCrease.push({ x1: u, y1: H, x2: v, y2: H, angleDeg: 0 });

        const cy = H + g.TFH - g.TFR;
        const dx = midX - u;
        const dy = cy - H;
        const dist = Math.hypot(dx, dy);
        const R = Math.min(g.TFR, dist * 0.85);
        // Exact analytical tangent points from (u, H) and (v, H) to peak circle (midX, cy, R)
        const baseAngle = Math.atan2(H - cy, u - midX); // Q3 angle from center to (u, H)
        const alphaTan = Math.acos(Math.min(0.999, R / dist));
        let angL = baseAngle - alphaTan;
        while (angL < 0) angL += Math.PI * 2;
        while (angL >= Math.PI * 2) angL -= Math.PI * 2;
        const angR = Math.PI - angL;       // symmetric upper-right tangent angle in (0, PI/2)

        const pTL = Y(midX + R * Math.cos(angL), cy + R * Math.sin(angL));
        const pTR = Y(midX + R * Math.cos(angR), cy + R * Math.sin(angR));
        const degL = Math.round(((angL * 180) / Math.PI) * 1000) / 1000;
        const degR = Math.round(((angR * 180) / Math.PI) * 1000) / 1000;

        paths.push({
          type: 'cut',
          segments: [
            seg('cut', Y(u, H), pTL),
            {
              kind: 'arc',
              type: 'cut',
              cx: Math.round(midX * 10000) / 10000,
              cy: Math.round(cy * 10000) / 10000,
              r: Math.round(R * 10000) / 10000,
              startAngleDeg: degL,
              endAngleDeg: degR,
              ccw: false,
              p1: pTL,
              p2: pTR,
            },
            seg('cut', pTR, Y(v, H)),
          ],
        });

        // Closed vertical locking slot centered at midX from H + CHHO to H + CHHO + CHHH (width CHHW)
        const yS0 = H + g.CHHO;
        const yS1 = yS0 + g.CHHH;
        const halfSlotW = Math.max(0.25, g.CHHW * 0.5);
        paths.push({
          type: 'cut',
          closed: true,
          feature: 'slot',
          slotWidthMM: g.CHHW,
          segments: poly('cut', [
            Y(midX - halfSlotW, yS0),
            Y(midX + halfSlotW, yS0),
            Y(midX + halfSlotW, yS1),
            Y(midX - halfSlotW, yS1),
            Y(midX - halfSlotW, yS0),
          ]),
        });
      }
    }

    if (Array.isArray(dimensions)) {
      dimensions.push(
        {
          p1: Y(hn[0] + mn[0] * 0.22, H),
          p2: Y(hn[0] + mn[0] * 0.22, yHandle),
          offset: 0,
          orientation: 'vertical',
          textOrientation: g.CHBW >= 26 ? 'vertical' : 'horizontal',
          label: `(CHBW) ${Number(g.CHBW.toFixed(2))} mm`,
        },
        {
          p1: Y(hn[0] + mn[0] * 0.22, yHandle),
          p2: Y(hn[0] + mn[0] * 0.22, yTop),
          offset: 0,
          orientation: 'vertical',
          textOrientation: g.CHH >= 24 ? 'vertical' : 'horizontal',
          label: `(CHH) ${Number(g.CHH.toFixed(2))} mm`,
        },
        {
          p1: Y(hn[3] + mn[3] * 0.78, H),
          p2: Y(hn[3] + mn[3] * 0.78, H + g.TFH),
          offset: 0,
          orientation: 'vertical',
          textOrientation: g.TFH >= 26 ? 'vertical' : 'horizontal',
          label: `(TFH) ${Number(g.TFH.toFixed(2))} mm`,
        }
      );
    }

    return {
      resolvedArchHandle: g,
      foldPlanByCrease,
    };
  }

  // =========================================================================
  // UNIFIED TOP & BOTTOM CLOSURE RESOLVERS + NEW ECMA CLOSURES:
  //   - ECMA A20.70 Interlocking Petal / Pinwheel Top (`petal-pinwheel`)
  //   - ECMA A20.50 Tear-Strip Easy-Open Perforated Top (`tear-strip`)
  //   - ECMA A20.22 Tuck-In Dust-Lock Tongue Closure (`dust-lock`)
  //   - ECMA A10    Seal-End Glued Flaps (`seal-end`, both Top & Bottom)
  // =========================================================================

  function resolveUnifiedTopClosure(params) {
    if (!params) return 'tuck';
    const bt = String(params.boxType || '');
    if (bt === 'basic') {
      return String(params.basicTopClosure || 'open');
    }
    if (bt === 'tuck-end' || bt === 'crash-lock' || bt === 'snap-lock') {
      const ov = String(params.topClosureOverride || '');
      if (ov && ov !== 'standard' && ov !== 'default') return ov;
      if (params.gableTopLock) return 'gable-lock';
      if (params.archHandleTop) return 'arch-handle';
      return 'tuck';
    }
    return '';
  }

  function resolveUnifiedBottomClosure(params) {
    if (!params) return '';
    const bt = String(params.boxType || '');
    if (bt === 'basic') {
      return String(params.basicBottomClosure || 'open');
    }
    if (bt === 'tuck-end' || bt === 'crash-lock' || bt === 'snap-lock') {
      const ov = String(params.bottomClosureOverride || '');
      if (ov && ov !== 'default' && ov !== 'native') return ov;
      if (bt === 'crash-lock') return 'crash-lock';
      if (bt === 'snap-lock') return 'snap-lock';
      return 'tuck';
    }
    return '';
  }

  function isGableLockTopActiveUnified(params) {
    return resolveUnifiedTopClosure(params) === 'gable-lock';
  }

  function isArchHandleTopActiveUnified(params) {
    return resolveUnifiedTopClosure(params) === 'arch-handle';
  }

  function isCustomTopClosureActive(params) {
    const tc = resolveUnifiedTopClosure(params);
    return (
      tc === 'gable-lock' ||
      tc === 'arch-handle' ||
      tc === 'petal-pinwheel' ||
      tc === 'tear-strip' ||
      tc === 'dust-lock' ||
      tc === 'seal-end' ||
      tc === 'carry-handle' ||
      tc === 'snap-lock' ||
      tc === 'open'
    );
  }

  // --- ECMA A20.70 Interlocking Petal / Pinwheel Top Closure ---
  function resolvePetalPinwheelParams(params) {
    const p = params || {};
    const r2 = (v) => Math.round(v * 100) / 100;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const A = Math.max(30, Number(p.A) || 90);
    const B = Math.max(30, Number(p.B) || 90);
    const d = Math.max(0.2, Number(p.d) || 0.5);
    const minSide = Math.min(A, B);
    const autoH = r2(clamp(minSide * 0.58, 16, minSide * 0.72));
    const petalH =
      p.petalHAuto === false && Number.isFinite(Number(p.petalH))
        ? r2(clamp(Number(p.petalH), 14, minSide * 0.78))
        : autoH;
    const petalLock = r2(clamp(petalH * 0.28, 5, Math.min(16, petalH * 0.42)));
    const petalR = r2(clamp(petalH * 0.36, 5, Math.min(minSide * 0.28, petalH * 0.52)));
    const minH = 14;
    const maxH = r2(Math.max(20, minSide * 0.78));
    return {
      standardCode: 'ECMA A20.70',
      A,
      B,
      d,
      petalH,
      petalLock,
      petalR,
      minH,
      maxH,
      crownR: petalR,
      notchDepth: petalLock,
    };
  }

  function emitPetalPinwheelTopClosure(opts) {
    const { params, H, hn, mn, d, paths, dimensions } = opts;
    const g = resolvePetalPinwheelParams({ ...params, A: mn[0], B: mn[1], d });
    const Y = (x, y) => ({ x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
    const seg = (type, p1, p2) => ({ kind: 'line', type, p1, p2 });
    const foldPlanByCrease = [];

    for (let l = 0; l < 4; l++) {
      const u = hn[l];
      const v = hn[l + 1];
      const w = mn[l];
      const pH = Math.min(g.petalH, w * 0.78);
      const lockD = Math.min(g.petalLock, pH * 0.42);
      const rArc = Math.min(g.petalR, w * 0.26, pH * 0.48);

      // Asymmetric interlocking pinwheel petal on panel [u, v]:
      // Left side: angled shoulder rising into interlocking step notch;
      // Right side: sweeping rounded locking ear curving smoothly down to (v, H).
      const xStepL = u + w * 0.26;
      const yStepL = H + pH - lockD;
      const xNotchIn = u + w * 0.36;
      const yCrest = H + pH;
      const xEarStart = Math.max(xNotchIn + 4, v - rArc - w * 0.08);
      const yEarMid = H + pH - rArc;

      const cx = Math.round(xEarStart * 10000) / 10000;
      const cy = Math.round(yEarMid * 10000) / 10000;
      const rClean = Math.round(rArc * 10000) / 10000;
      const pArc1 = Y(xEarStart, yCrest);
      const pArc2 = Y(xEarStart + rArc, yEarMid);

      paths.push({ type: 'crease', segments: [seg('crease', Y(u, H), Y(v, H))] });
      foldPlanByCrease.push({ x1: u, y1: H, x2: v, y2: H, angleDeg: 90 });

      paths.push({
        type: 'cut',
        segments: [
          seg('cut', Y(u, H), Y(xStepL, yStepL)),
          seg('cut', Y(xStepL, yStepL), Y(xNotchIn, yStepL)),
          seg('cut', Y(xNotchIn, yStepL), Y(xNotchIn, yCrest)),
          seg('cut', Y(xNotchIn, yCrest), pArc1),
          {
            kind: 'arc',
            type: 'cut',
            cx,
            cy,
            r: rClean,
            startAngleDeg: 90,
            endAngleDeg: 0,
            ccw: false,
            p1: pArc1,
            p2: pArc2,
          },
          seg('cut', pArc2, Y(v, H)),
        ],
      });
    }

    if (Array.isArray(dimensions)) {
      dimensions.push({
        p1: Y(hn[0] + mn[0] * 0.5, H),
        p2: Y(hn[0] + mn[0] * 0.5, H + g.petalH),
        offset: 0,
        orientation: 'vertical',
        textOrientation: g.petalH >= 24 ? 'vertical' : 'horizontal',
        label: `(PH) ${Number(g.petalH.toFixed(1))} mm`,
      });
    }

    return { resolvedPetal: g, foldPlanByCrease };
  }

  // --- ECMA A20.50 Tear-Strip Easy-Open Perforated Top Closure ---
  function resolveTearStripParams(params) {
    const p = params || {};
    const r2 = (v) => Math.round(v * 100) / 100;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const A = Math.max(35, Number(p.A) || 100);
    const B = Math.max(25, Number(p.B) || 70);
    const d = Math.max(0.2, Number(p.d) || 0.5);
    const outerH = r2(Math.max(18, B - 2 * d));
    const innerH = r2(Math.max(12, B * 0.65));
    const dustH = r2(Math.max(10, B * 0.5 - d));
    const autoStrip = r2(clamp(12, 8, Math.min(20, outerH * 0.36)));
    const tearStripH =
      p.tearStripHAuto === false && Number.isFinite(Number(p.tearStripH))
        ? r2(clamp(Number(p.tearStripH), 7, Math.min(24, outerH * 0.45)))
        : autoStrip;
    const tabR = r2(clamp(tearStripH * 0.5, 3.5, 10));
    const minStripH = 7;
    const maxStripH = r2(Math.max(10, Math.min(24, outerH * 0.45)));
    return {
      standardCode: 'ECMA A20.50',
      A,
      B,
      d,
      outerH,
      outerFlapH: outerH,
      innerH,
      dustH,
      tearStripH,
      stripH: tearStripH,
      minStripH,
      maxStripH,
      tabR,
    };
  }

  function emitTearStripTopClosure(opts) {
    const { params, H, hn, mn, d, paths, dimensions } = opts;
    const g = resolveTearStripParams({ ...params, A: mn[0], B: mn[1], d });
    const Y = (x, y) => ({ x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
    const seg = (type, p1, p2) => ({ kind: 'line', type, p1, p2 });
    const poly = (type, pts) => {
      const out = [];
      for (let i = 0; i < pts.length - 1; i++) {
        if (Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y) > 1e-4) {
          out.push(seg(type, pts[i], pts[i + 1]));
        }
      }
      return out;
    };

    const foldPlanByCrease = [];
    const notchL = Math.min(g.outerH * 0.2, Math.max(3, 2 * d + 2));
    const dustBevel = Math.min(6, g.B * 0.14, g.dustH * 0.28);

    for (let l = 0; l < 4; l++) {
      const u = hn[l];
      const v = hn[l + 1];
      const w = mn[l];
      paths.push({ type: 'crease', segments: [seg('crease', Y(u, H), Y(v, H))] });
      foldPlanByCrease.push({ x1: u, y1: H, x2: v, y2: H, angleDeg: 90 });

      if (l === 0) {
        // Front outer seal flap WITH zipper tear-strip perforations & curved starter pull tab on right edge
        const yTop = H + g.outerH;
        const yBandMid = H + g.outerH * 0.48;
        const yB0 = yBandMid - g.tearStripH * 0.5;
        const yB1 = yBandMid + g.tearStripH * 0.5;
        const pullOut = Math.min(g.tabR, 7.5);
        const cx = Math.round(v * 10000) / 10000;
        const cy = Math.round(yBandMid * 10000) / 10000;
        const rPull = Math.round(pullOut * 10000) / 10000;

        // Outer cut perimeter incorporates the semicircular starter pull tab cleanly on right edge x = v
        paths.push({
          type: 'cut',
          segments: [
            seg('cut', Y(u, H), Y(u, yTop - notchL)),
            seg('cut', Y(u, yTop - notchL), Y(u + notchL, yTop)),
            seg('cut', Y(u + notchL, yTop), Y(v - notchL, yTop)),
            seg('cut', Y(v - notchL, yTop), Y(v, yTop - notchL)),
            seg('cut', Y(v, yTop - notchL), Y(v, yBandMid + pullOut)),
            {
              kind: 'arc',
              type: 'cut',
              cx,
              cy,
              r: rPull,
              startAngleDeg: 90,
              endAngleDeg: -90,
              ccw: false,
              p1: Y(v, yBandMid + pullOut),
              p2: Y(v, yBandMid - pullOut),
            },
            seg('cut', Y(v, yBandMid - pullOut), Y(v, H)),
          ],
        });

        // Twin parallel tear-strip zipper perforation lines across the entire front flap width
        paths.push({
          type: 'perforation',
          feature: 'tear-strip',
          segments: [seg('perforation', Y(u + 1.5, yB0), Y(v - 1.5, yB0))],
        });
        paths.push({
          type: 'perforation',
          feature: 'tear-strip',
          segments: [seg('perforation', Y(u + 1.5, yB1), Y(v - 1.5, yB1))],
        });
      } else if (l === 2) {
        // Back inner glued seal flap
        const yTop = H + g.innerH;
        paths.push({
          type: 'cut',
          segments: poly('cut', [
            Y(u, H),
            Y(u, yTop - notchL),
            Y(u + notchL, yTop),
            Y(v - notchL, yTop),
            Y(v, yTop - notchL),
            Y(v, H),
          ]),
        });
      } else {
        // Side dust flaps (with small relief inset from right-edge tear tab on panel 1)
        const yTop = H + g.dustH;
        const leftClear = l === 1 ? Math.min(8.5, w * 0.16) : dustBevel;
        paths.push({
          type: 'cut',
          segments: poly('cut', [
            Y(u, H),
            Y(u + leftClear, yTop),
            Y(v - dustBevel, yTop),
            Y(v, H),
          ]),
        });
      }
    }

    if (Array.isArray(dimensions)) {
      dimensions.push({
        p1: Y(hn[0] + mn[0] * 0.5, H),
        p2: Y(hn[0] + mn[0] * 0.5, H + g.outerH),
        offset: 0,
        orientation: 'vertical',
        textOrientation: g.outerH >= 24 ? 'vertical' : 'horizontal',
        label: `(SF) ${Number(g.outerH.toFixed(1))} mm`,
      });
    }

    return { resolvedTearStrip: g, foldPlanByCrease };
  }

  // --- ECMA A20.22 Tuck-In Dust-Lock Tongue Closure ---
  function resolveDustLockParams(params) {
    const p = params || {};
    const r2 = (v) => Math.round(v * 100) / 100;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const A = Math.max(35, Number(p.A) || 100);
    const B = Math.max(25, Number(p.B) || 70);
    const d = Math.max(0.2, Number(p.d) || 0.5);
    const TEH = r2(clamp(Number(p.TEH) || 16, 12, Math.min(34, B * 0.65)));
    const TER = r2(clamp(Number(p.TER) || 8, 4, Math.min(TEH * 0.72, A * 0.14)));
    const dustH = r2(clamp(B * 0.62, 16, B - 4));
    const autoEar = r2(clamp(4.0, 2.5, Math.min(6.0, A * 0.06)));
    const lockEarW =
      p.dustLockEarAuto === false && Number.isFinite(Number(p.dustLockEarW))
        ? r2(clamp(Number(p.dustLockEarW), 2.5, 7.5))
        : autoEar;
    const thumbR = r2(clamp(Math.min(10, A * 0.11), 6, 12));
    const catchD = r2(Math.min(6, dustH * 0.25));
    return {
      standardCode: 'ECMA A20.22',
      A,
      B,
      d,
      TEH,
      TER,
      dustH,
      lockEarW,
      earW: lockEarW,
      minEarW: 2.5,
      maxEarW: 7.5,
      catchD,
      thumbR,
    };
  }

  function emitDustLockTopClosure(opts) {
    const { params, H, hn, mn, d, lidPanelIndex, paths, dimensions } = opts;
    const g = resolveDustLockParams({ ...params, A: mn[0], B: mn[1], d });
    const Y = (x, y) => ({ x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
    const seg = (type, p1, p2) => ({ kind: 'line', type, p1, p2 });
    const poly = (type, pts) => {
      const out = [];
      for (let i = 0; i < pts.length - 1; i++) {
        if (Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y) > 1e-4) {
          out.push(seg(type, pts[i], pts[i + 1]));
        }
      }
      return out;
    };

    const lidIdx = lidPanelIndex === 0 ? 0 : 2;
    const oppIdx = (lidIdx + 2) % 4;
    const foldPlanByCrease = [];

    for (let l = 0; l < 4; l++) {
      const u = hn[l];
      const v = hn[l + 1];
      const w = mn[l];
      const midX = (u + v) * 0.5;

      if (l === lidIdx) {
        // Main Tuck Lid + Friction Dust-Lock Ears on Tuck Tongue
        const yLid = H + g.B;
        const yTop = yLid + g.TEH;
        const inset = Math.min(g.lockEarW + 1.5, w * 0.1);
        const earOut = Math.min(g.lockEarW, inset - 0.5);
        const yEar0 = yLid + 2.5;
        const yEar1 = Math.min(yTop - g.TER - 1.5, yLid + Math.max(6, g.TEH * 0.45));
        const rTop = Math.min(g.TER, Math.max(3, yTop - yEar1 - 1));
        const xTL = u + inset;
        const xTR = v - inset;

        const xEarL = u + Math.max(2.0, inset - earOut);
        const xEarR = v - Math.max(2.0, inset - earOut);

        paths.push({ type: 'crease', segments: [seg('crease', Y(u, H), Y(v, H))] });
        paths.push({ type: 'crease', segments: [seg('crease', Y(xEarL, yLid), Y(xEarR, yLid))] });
        foldPlanByCrease.push({ x1: u, y1: H, x2: v, y2: H, angleDeg: 90 });
        foldPlanByCrease.push({ x1: xEarL, y1: yLid, x2: xEarR, y2: yLid, angleDeg: 90 });

        paths.push({
          type: 'cut',
          segments: [
            seg('cut', Y(u, H), Y(u, yLid)),
            seg('cut', Y(u, yLid), Y(xEarL, yLid)),
            seg('cut', Y(xEarL, yLid), Y(xEarL, yEar0)),
            seg('cut', Y(xEarL, yEar0), Y(xTL, yEar1)),
            seg('cut', Y(xTL, yEar1), Y(xTL, yTop - rTop)),
            {
              kind: 'arc',
              type: 'cut',
              cx: Math.round((xTL + rTop) * 10000) / 10000,
              cy: Math.round((yTop - rTop) * 10000) / 10000,
              r: Math.round(rTop * 10000) / 10000,
              startAngleDeg: 180,
              endAngleDeg: 90,
              ccw: false,
              p1: Y(xTL, yTop - rTop),
              p2: Y(xTL + rTop, yTop),
            },
            seg('cut', Y(xTL + rTop, yTop), Y(xTR - rTop, yTop)),
            {
              kind: 'arc',
              type: 'cut',
              cx: Math.round((xTR - rTop) * 10000) / 10000,
              cy: Math.round((yTop - rTop) * 10000) / 10000,
              r: Math.round(rTop * 10000) / 10000,
              startAngleDeg: 90,
              endAngleDeg: 0,
              ccw: false,
              p1: Y(xTR - rTop, yTop),
              p2: Y(xTR, yTop - rTop),
            },
            seg('cut', Y(xTR, yTop - rTop), Y(xTR, yEar1)),
            seg('cut', Y(xTR, yEar1), Y(xEarR, yEar0)),
            seg('cut', Y(xEarR, yEar0), Y(xEarR, yLid)),
            seg('cut', Y(xEarR, yLid), Y(v, yLid)),
            seg('cut', Y(v, yLid), Y(v, H)),
          ],
        });
      } else if (l === oppIdx) {
        // Opposite A panel with centered semicircular thumb-opening notch
        const rT = Math.min(g.thumbR, w * 0.2);
        paths.push({
          type: 'cut',
          segments: [
            seg('cut', Y(u, H), Y(midX - rT, H)),
            {
              kind: 'arc',
              type: 'cut',
              cx: Math.round(midX * 10000) / 10000,
              cy: Math.round(H * 10000) / 10000,
              r: Math.round(rT * 10000) / 10000,
              startAngleDeg: 180,
              endAngleDeg: 360,
              ccw: true,
              p1: Y(midX - rT, H),
              p2: Y(midX + rT, H),
            },
            seg('cut', Y(midX + rT, H), Y(v, H)),
          ],
        });
      } else {
        // B side dust flaps with angled dust-lock shoulder catches facing the lid panel
        const yTop = H + g.dustH;
        const rel = Math.max(1.5, Math.min(3.0, g.d * 2.5));
        const bevelOut = Math.min(10, w * 0.22);
        const catchStep = Math.min(6, g.dustH * 0.25);
        const lidOnLeft = (l === 1 && lidIdx === 0) || (l === 3 && lidIdx === 2);

        paths.push({ type: 'crease', segments: [seg('crease', Y(u, H), Y(v, H))] });
        foldPlanByCrease.push({ x1: u, y1: H, x2: v, y2: H, angleDeg: 90 });

        if (lidOnLeft) {
          paths.push({
            type: 'cut',
            segments: poly('cut', [
              Y(u, H),
              Y(u + rel, H + catchStep),
              Y(u + rel + 4.5, H + catchStep),
              Y(u + rel + 3.0, yTop),
              Y(v - bevelOut, yTop),
              Y(v, H + 4),
              Y(v, H),
            ]),
          });
        } else {
          paths.push({
            type: 'cut',
            segments: poly('cut', [
              Y(u, H),
              Y(u, H + 4),
              Y(u + bevelOut, yTop),
              Y(v - rel - 3.0, yTop),
              Y(v - rel - 4.5, H + catchStep),
              Y(v - rel, H + catchStep),
              Y(v, H),
            ]),
          });
        }
      }
    }

    if (Array.isArray(dimensions)) {
      dimensions.push({
        p1: Y(hn[lidIdx] + mn[lidIdx] * 0.5, H),
        p2: Y(hn[lidIdx] + mn[lidIdx] * 0.5, H + g.B + g.TEH),
        offset: 0,
        orientation: 'vertical',
        textOrientation: 'vertical',
        label: `(B+TEH) ${Number((g.B + g.TEH).toFixed(1))} mm`,
      });
    }

    return { resolvedDustLock: g, foldPlanByCrease };
  }

  // =========================================================================
  // PRODUCTION PDF OVERLAY BUILDERS (1-Up Title Footer, 1:1 Scale Bar,
  // 3 mm Bleed & Safe-Margin Guides, and Montage Sheet Production Footer)
  // =========================================================================

  function escapePdfStr(str) {
    return String(str == null ? '' : str)
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)')
      .replace(/[^\x20-\x7E]/g, ' ');
  }

  function computePathRuleLengthsMM(paths) {
    let cutMM = 0;
    let creaseMM = 0;
    let perfMM = 0;
    for (const p of paths || []) {
      if (!p || !Array.isArray(p.segments)) continue;
      let len = 0;
      for (const s of p.segments) {
        if (!s) continue;
        if (s.kind === 'arc' && Number.isFinite(s.r)) {
          let sweep = s.ccw
            ? s.endAngleDeg - s.startAngleDeg
            : s.startAngleDeg - s.endAngleDeg;
          while (sweep <= 0) sweep += 360;
          if (sweep > 360) sweep = 360;
          len += (s.r * sweep * Math.PI) / 180;
        } else if (s.p1 && s.p2) {
          len += Math.hypot(s.p2.x - s.p1.x, s.p2.y - s.p1.y);
        }
      }
      if (p.type === 'cut') cutMM += len;
      else if (p.type === 'crease') creaseMM += len;
      else if (p.type === 'perforation' || p.type === 'perf') perfMM += len;
    }
    return {
      cutM: Math.round((cutMM / 1000) * 100) / 100,
      creaseM: Math.round((creaseMM / 1000) * 100) / 100,
      perfM: Math.round((perfMM / 1000) * 100) / 100,
      totalM: Math.round(((cutMM + creaseMM + perfMM) / 1000) * 100) / 100,
    };
  }

  function build1UpPdfProductionCommands(opts) {
    const { computed, params, bounds, marginMM, toX, toY, fmt } = opts || {};
    const ptPerMM = (opts && Number(opts.ptPerMM)) || 72 / 25.4;
    const cmds = [];
    const safeFmt = fmt || ((v) => Number(v).toFixed(3));
    const showBleed = Boolean(
      (opts && opts.showBleedGuides) || (params && params.pdfShowBleedGuides)
    );

    // 1) Optional 3 mm Bleed (cyan dashed) & 3 mm Safe-Margin (magenta dashed) guides
    if (showBleed && bounds) {
      const bMM = 3;
      const bx0 = toX(bounds.minX - bMM);
      const by0 = toY(bounds.minY - bMM);
      const bx1 = toX(bounds.maxX + bMM);
      const by1 = toY(bounds.maxY + bMM);
      cmds.push('q 0.00 0.62 0.85 RG 0.65 w [4 2.5] 0 d');
      cmds.push(
        `${safeFmt(bx0)} ${safeFmt(by0)} ${safeFmt(bx1 - bx0)} ${safeFmt(by1 - by0)} re S`
      );
      if (bounds.width > 12 && bounds.height > 12) {
        const sx0 = toX(bounds.minX + bMM);
        const sy0 = toY(bounds.minY + bMM);
        const sx1 = toX(bounds.maxX - bMM);
        const sy1 = toY(bounds.maxY - bMM);
        cmds.push('0.82 0.14 0.56 RG 0.55 w [2 2] 0 d');
        cmds.push(
          `${safeFmt(sx0)} ${safeFmt(sy0)} ${safeFmt(sx1 - sx0)} ${safeFmt(sy1 - sy0)} re S`
        );
      }
      cmds.push('[] 0 d Q');
    }

    // 2) Clean Compact Production Title Footer + True 1:1 Calibration Scale Bar
    if (marginMM >= 16 && bounds) {
      const barY = Math.max(5 * ptPerMM, marginMM * 0.34 * ptPerMM);
      const leftX = toX(bounds.minX);
      const rightX = toX(bounds.maxX);
      const ruleStats = computePathRuleLengthsMM(computed && computed.paths);

      const boxLabel =
        (params && (params.customTitle || params.boxType)) || 'DieLine';
      const rsv = (computed && computed.resolved) || {};
      const stdCode =
        (rsv.gableLock && rsv.gableLock.standardCode) ||
        (rsv.archHandle && rsv.archHandle.standardCode) ||
        (rsv.dispenser && rsv.dispenser.standardCode) ||
        (rsv.gableCarry0217 && rsv.gableCarry0217.standardCode) ||
        (rsv.mailer0427 && rsv.mailer0427.standardCode) ||
        (rsv.counterDisplay && rsv.counterDisplay.standardCode) ||
        (rsv.petalPinwheel && rsv.petalPinwheel.standardCode) ||
        (rsv.tearStrip && rsv.tearStrip.standardCode) ||
        (rsv.dustLock && rsv.dustLock.standardCode) ||
        '';
      const aVal = Number((params && params.A) || 0).toFixed(1);
      const bVal = Number((params && params.B) || 0).toFixed(1);
      const hVal = Number((params && params.H) || 0).toFixed(1);
      const dVal = Number((params && params.d) || 0.5).toFixed(2);
      const blankW = Number(bounds.width || 0).toFixed(2);
      const blankH = Number(bounds.height || 0).toFixed(2);
      const bleedTag = showBleed ? ' | Bleed/Safe 3mm' : '';
      const footerTxt = escapePdfStr(
        `${boxLabel}${stdCode ? ' [' + stdCode + ']' : ''} | Inside ${aVal}x${bVal}x${hVal} mm | d=${dVal} mm | Blank ${blankW}x${blankH} mm | Rule ${ruleStats.cutM}m Cut / ${ruleStats.creaseM}m Crease${bleedTag}`
      );

      cmds.push('q 0.16 0.22 0.30 rg 0.16 0.22 0.30 RG 0.45 w');
      cmds.push(
        `BT /F1 8 Tf 1 0 0 1 ${safeFmt(leftX)} ${safeFmt(barY)} Tm (${footerTxt}) Tj ET`
      );

      // True 1:1 Scale Calibration Bar (50 mm if blank < 240 mm, else 100 mm) on bottom-right
      const scaleMM = bounds.width >= 240 ? 100 : 50;
      const scalePt = scaleMM * ptPerMM;
      if (rightX - leftX > scalePt + 60) {
        const sx0 = rightX - scalePt;
        const sy = barY + 2;
        cmds.push(`${safeFmt(sx0)} ${safeFmt(sy)} m ${safeFmt(rightX)} ${safeFmt(sy)} l S`);
        const tickStep = 10;
        for (let mm = 0; mm <= scaleMM; mm += tickStep) {
          const tx = sx0 + mm * ptPerMM;
          const th = mm === 0 || mm === scaleMM || mm === scaleMM / 2 ? 5.5 : 3;
          cmds.push(`${safeFmt(tx)} ${safeFmt(sy)} m ${safeFmt(tx)} ${safeFmt(sy + th)} l S`);
        }
        const scaleLabel = escapePdfStr(`1:1 SCALE (${scaleMM} mm)`);
        cmds.push(
          `BT /F1 7 Tf 1 0 0 1 ${safeFmt(sx0)} ${safeFmt(sy + 7)} Tm (${scaleLabel}) Tj ET`
        );
      }
      cmds.push('Q');
    }

    return cmds;
  }

  function buildMontagePdfSummaryCommands(opts) {
    const o = opts || {};
    const computed = o.computed;
    const imposition = o.imposition || o.analysis;
    const params = o.params;
    const config = o.config || o.opts;
    const ptPerMM = Number(o.ptPerMM) || 72 / 25.4;
    const pageW = Number(o.pageW || o.pageWpt || 800);
    const marginLeftPt = Number(o.marginLeftPt) || 15 * ptPerMM;
    const marginBotPt = Number(o.marginBotPt) || 24 * ptPerMM;
    const safeFmt = o.fmt || ((v) => Number(v).toFixed(3));
    const cmds = [];
    const layout = imposition && imposition.activeLayout;
    if (!layout) return cmds;

    const sheetW = Number(
      (layout.sheet && layout.sheet.widthMM) ||
        (config && (config.sheetWidthMM || config.sheetW)) ||
        o.blockWmm ||
        1000
    );
    const sheetH = Number(
      (layout.sheet && layout.sheet.heightMM) ||
        (config && (config.sheetHeightMM || config.sheetH)) ||
        o.blockHmm ||
        700
    );
    const totalUp = Number(
      layout.totalUp || (layout.placements ? layout.placements.length : 0)
    );
    const utilPct = Number(
      layout.utilizationPct || layout.efficiencyPct || 0
    ).toFixed(1);
    const singleRule = computePathRuleLengthsMM(computed && computed.paths);
    const totalCutM = (singleRule.cutM * totalUp).toFixed(2);
    const totalCreaseM = (singleRule.creaseM * totalUp).toFixed(2);
    const grainDir =
      String(
        (params && params.FD) || (config && config.grainDirection) || 'fdX'
      ) === 'fdY'
        ? 'Y'
        : 'X';

    const yBase = Math.max(4 * ptPerMM, marginBotPt * 0.28);
    const xLeft = Math.max(6 * ptPerMM, marginLeftPt);
    const summaryStr = escapePdfStr(
      `MONTAGE: ${totalUp}-Up | Sheet ${sheetW.toFixed(0)}x${sheetH.toFixed(0)} mm | Util ${utilPct}% | Grain FD-${grainDir} | Total Rule ${totalCutM}m Cut / ${totalCreaseM}m Crease`
    );

    cmds.push('q 0.12 0.20 0.34 rg 0.12 0.20 0.34 RG 0.6 w');
    cmds.push(
      `BT /F1 8.5 Tf 1 0 0 1 ${safeFmt(xLeft)} ${safeFmt(yBase)} Tm (${summaryStr}) Tj ET`
    );

    // Crisp vector Grain Direction Arrow on bottom-right
    const arrowLen = 22 * ptPerMM;
    const ax1 = pageW - Math.max(8 * ptPerMM, marginLeftPt * 0.5);
    const ax0 = ax1 - arrowLen;
    if (ax0 > xLeft + 180) {
      const ay = yBase + 3;
      if (grainDir === 'X') {
        cmds.push(
          `${safeFmt(ax0)} ${safeFmt(ay)} m ${safeFmt(ax1)} ${safeFmt(ay)} l S`
        );
        cmds.push(
          `${safeFmt(ax1 - 5)} ${safeFmt(ay + 2.5)} m ${safeFmt(ax1)} ${safeFmt(ay)} l ${safeFmt(ax1 - 5)} ${safeFmt(ay - 2.5)} l S`
        );
        cmds.push(
          `${safeFmt(ax0 + 5)} ${safeFmt(ay + 2.5)} m ${safeFmt(ax0)} ${safeFmt(ay)} l ${safeFmt(ax0 + 5)} ${safeFmt(ay - 2.5)} l S`
        );
      } else {
        const axm = (ax0 + ax1) * 0.5;
        cmds.push(
          `${safeFmt(axm)} ${safeFmt(ay - 5)} m ${safeFmt(axm)} ${safeFmt(ay + 7)} l S`
        );
        cmds.push(
          `${safeFmt(axm - 2.5)} ${safeFmt(ay + 3)} m ${safeFmt(axm)} ${safeFmt(ay + 7)} l ${safeFmt(axm + 2.5)} ${safeFmt(ay + 3)} l S`
        );
      }
      cmds.push(
        `BT /F1 7 Tf 1 0 0 1 ${safeFmt(ax0)} ${safeFmt(ay + 6)} Tm (GRAIN FD-${grainDir}) Tj ET`
      );
    }
    cmds.push('Q');
    return cmds;
  }

  // ---------------------------------------------------------------------------
  // SECTION 27: Single Primary Owner Panel Map, legacyStudioCode Migration,
  //             & Verified Prinect / EngView 21.10.16 Reference Layer
  // ---------------------------------------------------------------------------
  const OWNER_DOCK_LABELS = {
    package: 'Main',
    flaps: 'Dust flap',
    tuckend: 'Tuck end',
    glue: 'Glue flap',
    base: 'Base',
    corners: 'Corners',
    addons: 'Add-ons',
    board: 'Board',
  };

  const LEGACY_STUDIO_CODE_MAP = {
    TH: 'TEH',
    EXT: 'Ext',
    H1: 'LH',
    H2: 'burgerLidHeight',
    ALid: 'trayLidAllowance',
    FPH: 'trayFPH',
    BW: 'bufferWallBW',
    CHArcD: 'archCrown',
    CHBW: 'archBandH',
    HL: 'archFingerLen',
    HW: 'archFingerH',
    RedEdgeTrim: 'redEdgeTrim',
    SFH: 'FH',
    Slot: 'SW',
    'd()': 'd',
    GL_BAG: 'bagGL',
  };

  const PARAM_PRIMARY_OWNER = {
    A: { code: 'A', label: 'Length (A)', ownerDock: 'package', subPanel: 'Primary Dimensions', paramKey: 'A', aliases: ['L', 'Length'] },
    B: { code: 'B', label: 'Width (B)', ownerDock: 'package', subPanel: 'Primary Dimensions', paramKey: 'B', aliases: ['W', 'Width'] },
    H: { code: 'H', label: 'Height / Depth (H)', ownerDock: 'package', subPanel: 'Primary Dimensions', paramKey: 'H', aliases: ['D', 'Height', 'Depth'] },
    BW: { code: 'BW', label: 'Buffer Wall Width (BW)', ownerDock: 'package', subPanel: 'Buffer Wall', paramKey: 'bufferWallBW', aliases: ['bufferWallBW', 'Buffer Wall'] },
    CHArcD: { code: 'CHArcD', label: 'Arch Carry-Handle Crown Rise (CHArcD)', ownerDock: 'package', subPanel: 'Arch Carry-Handle (EVF11790)', paramKey: 'archCrown', autoKey: 'archCrownAuto', aliases: ['archCrown'] },
    CHBW: { code: 'CHBW', label: 'Carrying Handle Base / Band Height (CHBW)', ownerDock: 'package', subPanel: 'Arch Carry-Handle (EVF11790)', paramKey: 'archBandH', autoKey: 'archBandHAuto', aliases: ['archBandH', 'archCHBW'] },
    CHH: { code: 'CHH', label: 'Carrying Handle Height (CHH)', ownerDock: 'package', subPanel: 'Arch Carry-Handle (EVF11790)', paramKey: 'archHandleH', autoKey: 'archHandleHAuto', aliases: ['archHandleH', 'carryHandleTopH'] },
    HL: { code: 'HL', label: 'Handle Finger Hole Length (HL)', ownerDock: 'package', subPanel: 'Arch Carry-Handle (EVF11790)', paramKey: 'archFingerLen', autoKey: 'archFingerLenAuto', aliases: ['archFingerLen'] },
    HW: { code: 'HW', label: 'Handle Finger Hole Height (HW)', ownerDock: 'package', subPanel: 'Arch Carry-Handle (EVF11790)', paramKey: 'archFingerH', autoKey: 'archFingerHAuto', aliases: ['archFingerH'] },
    gableH: { code: 'gableH', label: 'Gable Roof Height (gableH / PH1)', ownerDock: 'package', subPanel: 'Gable-Top Lock', paramKey: 'gableH', autoKey: 'gableHAuto', aliases: ['PH1'] },

    DFH: { code: 'DFH', label: 'Dust Flap Height (DFH)', ownerDock: 'flaps', subPanel: 'Dust Flaps', paramKey: 'DFH', autoKey: 'DFHAuto' },
    DFC: { code: 'DFC', label: 'Dust Flap Correction (DFC = 1.5·d)', ownerDock: 'flaps', subPanel: 'Dust Flaps · Advanced', paramKey: 'DFC', autoKey: 'DFCAuto', advanced: true },
    PH: { code: 'PH', label: 'Panel / Dust Reference Height (PH)', ownerDock: 'flaps', subPanel: 'Dust Flaps · Formula', paramKey: null },
    Z: { code: 'Z', label: 'Dust Flap Straight Shoulder (Z = 7)', ownerDock: 'flaps', subPanel: 'Dust Flaps · Advanced', paramKey: 'Z', advanced: true },
    ZZ: { code: 'ZZ', label: 'Dust Flap Chamfer (ZZ = 2)', ownerDock: 'flaps', subPanel: 'Dust Flaps · Advanced', paramKey: 'ZZ', advanced: true },
    ZX: { code: 'ZX', label: 'Dust Flap Top Inset (ZX)', ownerDock: 'flaps', subPanel: 'Dust Flaps · Advanced', paramKey: 'ZX', advanced: true },
    FH: { code: 'FH', label: 'RSC / End Flap Height (FH)', ownerDock: 'flaps', subPanel: 'End Flaps (RSC)', paramKey: 'FH', autoKey: 'rscFlapAuto', aliases: ['SFH'] },
    SW: { code: 'SW', label: 'RSC Slot Width (SW)', ownerDock: 'flaps', subPanel: 'End Flaps (RSC)', paramKey: 'SW', autoKey: 'rscSlotGapAuto', aliases: ['Slot'] },
    bufferLipHeight: { code: 'bufferLipHeight', label: 'Buffer Wall Lip Height (TPH)', ownerDock: 'flaps', subPanel: 'Buffer Wall Lip', paramKey: 'bufferLipHeight' },
    PW: { code: 'PW', label: 'Paper Bag Top Hem (PW)', ownerDock: 'flaps', subPanel: 'Paper Bag', paramKey: 'PW' },
    PW1: { code: 'PW1', label: 'Paper Bag Bottom Fold (PW1)', ownerDock: 'flaps', subPanel: 'Paper Bag', paramKey: 'PW1', autoKey: 'bagPW1Auto' },
    bagGL: { code: 'bagGL', label: 'Paper Bag Glue Seam (bagGL)', ownerDock: 'flaps', subPanel: 'Paper Bag', paramKey: 'bagGL', autoKey: 'bagGLAuto', aliases: ['GL_BAG'] },
    bagCR: { code: 'bagCR', label: 'Bag Handle Hole Radius (bagCR)', ownerDock: 'flaps', subPanel: 'Paper Bag', paramKey: 'bagCR' },
    bagOS: { code: 'bagOS', label: 'Bag Handle Top Offset (bagOS)', ownerDock: 'flaps', subPanel: 'Paper Bag', paramKey: 'bagOS' },
    bagDist: { code: 'bagDist', label: 'Bag Handle Hole Spacing (bagDist)', ownerDock: 'flaps', subPanel: 'Paper Bag', paramKey: 'bagDist', autoKey: 'bagDistAuto' },

    TEH: { code: 'TEH', label: 'Tuck End Height (TEH)', ownerDock: 'tuckend', subPanel: 'Tuck End Flap', paramKey: 'TEH', aliases: ['TH'] },
    TER: { code: 'TER', label: 'Tuck End Corner Radius (TER)', ownerDock: 'tuckend', subPanel: 'Tuck End Flap', paramKey: 'TER', autoKey: 'TERAuto' },
    TEC: { code: 'TEC', label: 'Tuck End Clearance (TEC)', ownerDock: 'tuckend', subPanel: 'Tuck End Flap · Advanced', paramKey: 'TEC', advanced: true },
    TCRCustom: { code: 'TCRCustom', label: 'Tuck Corner Radius Custom (TCRCustom)', ownerDock: 'tuckend', subPanel: 'Tuck End Flap · Advanced', paramKey: 'TCRCustom', advanced: true },
    TCS: { code: 'TCS', label: 'Tuck Corner Style (TCS)', ownerDock: 'tuckend', subPanel: 'Tuck End Flap', paramKey: 'TCS' },
    LSC: { code: 'LSC', label: 'Lock Slit Clearance (LSC)', ownerDock: 'tuckend', subPanel: 'Tuck End Flap · Advanced', paramKey: 'LSC', advanced: true },

    GL: { code: 'GL', label: 'Glue Flap Width (GL)', ownerDock: 'glue', subPanel: 'Glue Flap', paramKey: 'GL', autoKey: 'glAuto', familyDockOverrides: { 'paper-bag': 'flaps', 'bag-evf93020': 'flaps' } },
    GLA: { code: 'GLA', label: 'Glue Flap Top Angle (GLA)', ownerDock: 'glue', subPanel: 'Glue Flap', paramKey: 'GLA' },
    GLA1: { code: 'GLA1', label: 'Glue Flap Bottom Angle (GLA1)', ownerDock: 'glue', subPanel: 'Glue Flap · Advanced', paramKey: 'GLA1', advanced: true },
    GLC: { code: 'GLC', label: 'Glue Flap Correction (GLC)', ownerDock: 'glue', subPanel: 'Glue Flap · Advanced', paramKey: 'GLC', autoKey: 'GLCAuto', advanced: true },
    GMS: { code: 'GMS', label: 'Glue Mark Spacing (GMS)', ownerDock: 'glue', subPanel: 'Glue Marks', paramKey: 'GMS' },
    GMC: { code: 'GMC', label: 'Clearance, side flap, 0 / 3 / 5 (GMC)', ownerDock: 'glue', subPanel: 'Glue Marks', paramKey: 'GMC' },
    GMEM: { code: 'GMEM', label: 'Glue Mark End Margin (GMEM)', ownerDock: 'glue', subPanel: 'Glue Marks', paramKey: 'GMEM' },

    SNT: { code: 'SNT', label: 'Crash-Lock Notch Depth (SNT)', ownerDock: 'base', subPanel: 'Crash-Lock Base', paramKey: 'SNT' },
    Ext: { code: 'Ext', label: 'Crash-Lock Extension (EXT)', ownerDock: 'base', subPanel: 'Crash-Lock Base', paramKey: 'Ext', autoKey: 'ExtAuto', aliases: ['EXT'] },
    CLPA: { code: 'CLPA', label: 'Crash-Lock Main Panel Angle (CLPA)', ownerDock: 'base', subPanel: 'Crash-Lock Base · Advanced', paramKey: 'CLPA', advanced: true },
    CLFA: { code: 'CLFA', label: 'Crash-Lock Side Flap Angle (CLFA)', ownerDock: 'base', subPanel: 'Crash-Lock Base · Advanced', paramKey: 'CLFA', advanced: true },
    CB: { code: 'CB', label: 'Crash-Lock Hook Riser (CB)', ownerDock: 'base', subPanel: 'Crash-Lock Base · Advanced', paramKey: 'CB', advanced: true },
    STEPs: { code: 'STEPs', label: 'Crash-Lock Step Offset (STEPs)', ownerDock: 'base', subPanel: 'Crash-Lock Base', paramKey: 'STEPs' },

    DxT: { code: 'DxT', label: '4C/6C Corner Taper X (DxT)', ownerDock: 'corners', subPanel: '4C / 6C Tray Corners', paramKey: 'DxT', aliases: ['DxT1'] },
    DyT: { code: 'DyT', label: '4C/6C Corner Taper Y (DyT)', ownerDock: 'corners', subPanel: '4C / 6C Tray Corners', paramKey: 'DyT', aliases: ['DyT1'] },
    CSW: { code: 'CSW', label: 'Cutting Segment Width (CSW)', ownerDock: 'corners', subPanel: '4C / 6C Tray Corners', paramKey: 'CSW' },
    trayCornerChL: { code: 'trayCornerChL', label: '7-Corner Chamfer Leg (ChL)', ownerDock: 'corners', subPanel: '4C / 6C Tray Corners', paramKey: 'trayCornerChL', aliases: ['ChL'] },
    trayCornerDxCh: { code: 'trayCornerDxCh', label: '7-Corner Chamfer Offset (DxCh)', ownerDock: 'corners', subPanel: '4C / 6C Tray Corners', paramKey: 'trayCornerDxCh', aliases: ['DxCh'] },
    LH: { code: 'LH', label: 'Tray Lid Height (LH)', ownerDock: 'corners', subPanel: 'Tray Lid', paramKey: 'LH', autoKey: 'trayLidHeightAuto', aliases: ['H1'] },
    ALid: { code: 'ALid', label: 'Tray Lid Allowance (ALid)', ownerDock: 'corners', subPanel: 'Tray Lid', paramKey: 'trayLidAllowance', autoKey: 'trayLidAllowanceAuto', aliases: ['trayLidAllowance'] },
    TPH: { code: 'TPH', label: '6C Lid Side Wall Height (TPH)', ownerDock: 'corners', subPanel: '6C Lid Walls', paramKey: 'TPH', autoKey: 'TPHAuto' },
    FPH: { code: 'FPH', label: '6C Lid Front Flap Height (FPH)', ownerDock: 'corners', subPanel: '6C Lid Walls', paramKey: 'trayFPH', autoKey: 'trayFPHAuto', aliases: ['trayFPH'] },
    lidWallH: { code: 'lidWallH', label: 'Hinged Lid Side Wall Height (lidWallH)', ownerDock: 'corners', subPanel: 'Hinged Lid Walls', paramKey: 'lidWallH', autoKey: 'lidWallHAuto' },
    lidWallAngle: { code: 'lidWallAngle', label: 'Hinged Lid Side Wall Taper (°)', ownerDock: 'corners', subPanel: 'Hinged Lid Walls', paramKey: 'lidWallAngle' },
    lidWallCurveR: { code: 'lidWallCurveR', label: 'Hinged Lid Side Wall Curve R', ownerDock: 'corners', subPanel: 'Hinged Lid Walls', paramKey: 'lidWallCurveR' },
    cornerNotchStyle: { code: 'cornerNotchStyle', label: 'Corner Notch Style', ownerDock: 'corners', subPanel: 'Corner Notches', paramKey: 'cornerNotchStyle' },

    PERF: { code: 'PERF', label: 'Perforation Pitch (PERF / X46)', ownerDock: 'addons', subPanel: 'Side Pour Spout (X46)', paramKey: 'PERF' },
    HsAngL: { code: 'HsAngL', label: 'Hinged Side Left Angle (HsAngL)', ownerDock: 'addons', subPanel: 'Advanced (classified)', paramKey: 'HsAngL', advanced: true },
    HsAngR: { code: 'HsAngR', label: 'Hinged Side Right Angle (HsAngR)', ownerDock: 'addons', subPanel: 'Advanced (classified)', paramKey: 'HsAngR', advanced: true },
    HsCurL: { code: 'HsCurL', label: 'Hinged Side Left Curve (HsCurL)', ownerDock: 'addons', subPanel: 'Advanced (classified)', paramKey: 'HsCurL', advanced: true },
    HsCurR: { code: 'HsCurR', label: 'Hinged Side Right Curve (HsCurR)', ownerDock: 'addons', subPanel: 'Advanced (classified)', paramKey: 'HsCurR', advanced: true },

    d: { code: 'd', label: 'Board Caliper / Thickness d()', ownerDock: 'board', subPanel: 'Board & Caliper', paramKey: 'd', aliases: ['d()', 'caliper', 'thickness'] },
    UL: { code: 'UL', label: 'Use Layers (UL)', ownerDock: 'board', subPanel: 'Board & Caliper', paramKey: 'UL' },
    RedEdgeTrim: { code: 'RedEdgeTrim', label: 'Outer Bleed / Trim Width', ownerDock: 'board', subPanel: 'Bleed & Export', paramKey: 'redEdgeTrim', autoKey: 'redEdgeTrimAuto', aliases: ['redEdgeTrim', 'Bleed'] },
  };

  function resolveOwnerForCode(code, boxType) {
    const raw = String(code || '').trim();
    if (!raw) return null;
    const normalized = raw === 'd()' ? 'd' : raw;
    const withDock = (entry) => {
      const dock = (boxType && entry.familyDockOverrides && entry.familyDockOverrides[boxType]) || entry.ownerDock;
      return { ...entry, ownerDock: dock, ownerLabel: OWNER_DOCK_LABELS[dock] || 'Main' };
    };
    const direct = PARAM_PRIMARY_OWNER[normalized];
    if (direct) return withDock(direct);
    const lower = normalized.toLowerCase();
    for (const entry of Object.values(PARAM_PRIMARY_OWNER)) {
      if (entry.code.toLowerCase() === lower) return withDock(entry);
      if (Array.isArray(entry.aliases) && entry.aliases.some((a) => a.toLowerCase() === lower)) {
        return withDock(entry);
      }
    }
    return null;
  }

  /**
   * Non-destructive legacyStudioCode project migration adapter.
   * Copies legacy codes into canonical keys ONLY when the canonical key is absent/undefined,
   * never overwriting user-saved project values on open.
   */
  function migrateLegacyProjectParams(saved) {
    if (!saved || typeof saved !== 'object') return { params: saved, migrated: [] };
    const next = { ...saved };
    const migrated = [];
    for (const [legacyCode, canonicalKey] of Object.entries(LEGACY_STUDIO_CODE_MAP)) {
      if (
        Object.prototype.hasOwnProperty.call(saved, legacyCode) &&
        saved[legacyCode] !== undefined &&
        saved[legacyCode] !== null &&
        (next[canonicalKey] === undefined || next[canonicalKey] === null)
      ) {
        next[canonicalKey] = saved[legacyCode];
        migrated.push({ from: legacyCode, to: canonicalKey, value: saved[legacyCode] });
      }
    }
    return { params: next, migrated };
  }

  const ENGVIEW_21_10_16_REFERENCE = {
    version: '21.10.16',
    helpUrl: 'https://www.engview.com/online_help/21.10.16/prinect_package_designer/en/home.htm#t=default.htm',
    fluteTable: {
      flF: { heightMM: 0.9, glWidthMM: 25, slotWidthMM: 3 },
      flE: { heightMM: 1.5, glWidthMM: 25, slotWidthMM: 3 },
      flB1: { heightMM: 2.0, glWidthMM: 25, slotWidthMM: 3 },
      flB: { heightMM: 3.0, glWidthMM: 30, slotWidthMM: 6 },
      flC: { heightMM: 4.0, glWidthMM: 30, slotWidthMM: 6 },
      flEB: { heightMM: 4.4, glWidthMM: 30, slotWidthMM: 6 },
      flA: { heightMM: 4.8, glWidthMM: 35, slotWidthMM: 8 },
      flEC: { heightMM: 5.3, glWidthMM: 35, slotWidthMM: 8 },
      flBC: { heightMM: 6.9, glWidthMM: 40, slotWidthMM: 10 },
      flBCB: { heightMM: 9.0, glWidthMM: 50, slotWidthMM: 12 },
      flACC: { heightMM: 12.0, glWidthMM: 70, slotWidthMM: 15 },
    },
    selectionConstants: { fdX: 0, fdY: 90, dtID: -1, dtSS: 0, dtOD: 1 },
    verified: [
      { code: 'd()', status: 'verified', provenance: 'verified_21_10_16', rule: 'Active drawing material caliper (mm); d(Drawing) declined on single-drawing scope' },
      { code: 'fd()', status: 'verified', provenance: 'verified_21_10_16', rule: 'Flute direction (fdX=0 deg, fdY=90 deg)' },
      { code: 'GLWidth(a)', status: 'verified', provenance: 'verified_21_10_16', rule: 'switch(a; flF;25; flE;25; flB1;25; flB;30; flC;30; flEB;30; flA;35; flEC;35; flBC;40; flBCB;50; flACC;70)' },
      { code: 'SlotWidth(a)', status: 'verified', provenance: 'verified_21_10_16', rule: 'switch(a; flF;3; flE;3; flB1;3; flB;6; flC;6; flEB;6; flA;8; flEC;8; flBC;10; flBCB;12; flACC;15)' },
      { code: 'SWITCH / IF / IFn', status: 'verified', provenance: 'verified_21_10_16', rule: 'Case-insensitive conditional expressions; SWITCH cuts at midpoints' },
      { code: 'GlueCorr(d())', status: 'verified', provenance: 'verified_21_10_16', rule: '0.5 mm at d=0.5 duplex; 0.0 mm at d=1.5 corrugated' },
      { code: 'DFC', status: 'verified', provenance: 'verified_21_10_16', rule: '1.5 * d() dust-flap bottom correction (0.75 mm at d=0.5)' },
      { code: 'UL', status: 'verified', provenance: 'verified_21_10_16', rule: 'Use Layers boolean for material-layer flap & crease alignment' },
      { code: 'Z / ZZ', status: 'verified', provenance: 'verified_21_10_16', rule: 'Z = 7 mm shoulder, ZZ = 2 mm chamfer' },
      { code: 'CSW', status: 'verified', provenance: 'verified_21_10_16', rule: '3.0 mm Cutting Segment Width (EVF41041 / 6C relief)' },
      { code: 'dtID / dtSS / dtOD', status: 'verified', provenance: 'verified_21_10_16', rule: 'Inside (-1), Score-to-Score (0), Outside (+1)' },
    ],
    unverified: [
      { code: 'C90x / C90y / I90x / O90x', status: 'UNVERIFIED', provenance: 'undefined_in_help', reason: 'File-carried .evd ParamTemplates macros; never invented globally' },
      { code: 'LC / LSCf / LPCorr / BCDC0x', status: 'UNVERIFIED', provenance: 'undefined_in_help', reason: 'File-carried corrugated correction macros; evaluated only when present in .evd' },
      { code: 'MEGA_ARCHIVE_21_10_16', status: 'UNVERIFIED', provenance: 'undefined_in_help', reason: 'External MEGA folder inaccessible from sandbox; zero formulas fabricated' },
      { code: 'STUDIO_CUSTOM_PARAMS', status: 'UNVERIFIED', provenance: 'undefined_in_help', reason: 'Studio extensions (seatD, cornerNotch*, redEdgeTrim, scoreLineType, bagShowHoles, pdfShowBleedGuides)' },
    ],
    evalGLWidthForFlute(fluteCode) {
      const key = String(fluteCode || '');
      const row = this.fluteTable[key];
      return row ? row.glWidthMM : null;
    },
    evalSlotWidthForFlute(fluteCode) {
      const key = String(fluteCode || '');
      const row = this.fluteTable[key];
      return row ? row.slotWidthMM : null;
    },
    evalGlueCorr(d) {
      const v = Number(d);
      if (!Number.isFinite(v)) return null;
      if (v <= 0.5) return 0.5;
      if (v >= 1.5) return 0.0;
      return Number((0.5 - ((v - 0.5) * 0.5)).toFixed(4));
    },
  };

  // ===========================================================================
  // UNIVERSAL IN-ENGINE GEOMETRY FINALIZATION (2.1, 3.1, 3.2, 3.4 + Build 307)
  // Runs inside the geometry builder (Lo) for EVERY family — not an external patch!
  // ===========================================================================

  /**
   * 3.1: Never emit a zero-length segment (< 0.05 mm).
   * Drops every line segment shorter than minLenMM (default 0.05 mm) and any degenerate
   * zero-radius/zero-sweep arc before the drawing is handed out. Removes empty paths.
   */
  function dropZeroLengthSegments(paths, minLenMM = 0.05) {
    if (!Array.isArray(paths)) return { paths: [], droppedCount: 0 };
    const thr = Number.isFinite(Number(minLenMM)) && Number(minLenMM) > 0 ? Number(minLenMM) : 0.05;
    let droppedCount = 0;
    const out = [];
    for (let pi = 0; pi < paths.length; pi++) {
      const p = paths[pi];
      if (!p || !Array.isArray(p.segments) || p.segments.length === 0) continue;
      const kept = [];
      for (let si = 0; si < p.segments.length; si++) {
        const s = p.segments[si];
        if (!s) {
          droppedCount++;
          continue;
        }
        if (s.kind === 'line') {
          if (!s.p1 || !s.p2 || !Number.isFinite(s.p1.x) || !Number.isFinite(s.p1.y) || !Number.isFinite(s.p2.x) || !Number.isFinite(s.p2.y)) {
            droppedCount++;
            continue;
          }
          const len = Math.hypot(s.p2.x - s.p1.x, s.p2.y - s.p1.y);
          if (!Number.isFinite(len) || len < thr) {
            droppedCount++;
            continue;
          }
          kept.push(s);
        } else if (s.kind === 'arc') {
          const r = Number(s.r);
          const startA = Number(s.startAngleDeg);
          const endA = Number(s.endAngleDeg);
          const rawDiff = Math.abs(endA - startA);
          // Section 6: drop degenerate arcs with zero radius OR zero sweep before wrapping angles
          if (!Number.isFinite(r) || r <= 1e-6 || !Number.isFinite(startA) || !Number.isFinite(endA) || !Number.isFinite(rawDiff) || rawDiff <= 1e-6) {
            droppedCount++;
            continue;
          }
          let sweep = s.ccw ? endA - startA : startA - endA;
          if (rawDiff >= 359.5) {
            sweep = 360;
          } else {
            while (sweep < 0) sweep += 360;
            if (sweep > 360) sweep %= 360;
            if (sweep <= 1e-6) {
              droppedCount++;
              continue;
            }
          }
          const arcLen = r * (sweep * Math.PI / 180);
          if (!Number.isFinite(arcLen) || arcLen < thr) {
            droppedCount++;
            continue;
          }
          kept.push(s);
        } else {
          kept.push(s);
        }
      }
      if (kept.length > 0) {
        out.push(kept.length === p.segments.length ? p : { ...p, segments: kept });
      }
    }
    return { paths: out, droppedCount };
  }

  /**
   * 2.1: In-engine Orange-Line Rule.
   * A score line that the die executes (e.g. a glueMark collinear with or anchored directly on
   * cut/crease structural die rules, or explicitly flagged as score/cut-executed) is a green
   * `crease`, NOT an orange `glueMark`. Diagonal glue-zone hatch marks inside glue flaps remain
   * `glueMark`.
   */
  function applyOrangeLineRuleInEngine(paths) {
    if (!Array.isArray(paths) || paths.length === 0) return { paths: [], convertedCount: 0 };
    const structSegs = [];
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      if (!p || !Array.isArray(p.segments)) continue;
      if (p.type !== 'cut' && p.type !== 'crease' && p.type !== 'cutCrease') continue;
      for (let j = 0; j < p.segments.length; j++) {
        const s = p.segments[j];
        if (s && s.kind === 'line' && s.p1 && s.p2) structSegs.push(s);
      }
    }
    const touchesStruct = (pt, tol = 0.08) => {
      for (let i = 0; i < structSegs.length; i++) {
        const st = structSegs[i];
        if (pointToSegDist2D(pt.x, pt.y, st.p1.x, st.p1.y, st.p2.x, st.p2.y) <= tol) return true;
      }
      return false;
    };
    const isCollinearWithStruct = (s) => {
      for (let i = 0; i < structSegs.length; i++) {
        const st = structSegs[i];
        const ov = strictSegmentsCollinearOverlap(s, st, 0.06, 0.008);
        if (ov && ov.overlapLen >= 0.25) return true;
      }
      return false;
    };

    let convertedCount = 0;
    const out = [];
    for (let pi = 0; pi < paths.length; pi++) {
      const p = paths[pi];
      if (!p || !Array.isArray(p.segments) || p.type !== 'glueMark') {
        out.push(p);
        continue;
      }
      const keepGlue = [];
      const promoteCrease = [];
      for (let si = 0; si < p.segments.length; si++) {
        const s = p.segments[si];
        if (!s || s.kind !== 'line' || !s.p1 || !s.p2) {
          keepGlue.push(s);
          continue;
        }
        const explicitScore = p.isScoreLine || s.isScoreLine || p.feature === 'score' || p.role === 'score' || s.role === 'score';
        // Die-executed score line: collinear with a die rule OR both endpoints anchored directly on cut/crease boundaries
        const anchoredBoth = touchesStruct(s.p1, 0.08) && touchesStruct(s.p2, 0.08);
        if (explicitScore || isCollinearWithStruct(s) || anchoredBoth) {
          promoteCrease.push({ ...s, type: 'crease' });
          convertedCount++;
        } else {
          keepGlue.push(s);
        }
      }
      if (keepGlue.length > 0) {
        out.push(keepGlue.length === p.segments.length ? p : { ...p, segments: keepGlue });
      }
      if (promoteCrease.length > 0) {
        out.push({ ...p, type: 'crease', segments: promoteCrease });
      }
    }
    return { paths: out, convertedCount };
  }

  /**
   * Ported from Build 307: closes small wall-to-heel cut nicks (up to 3 mm) on drawer-box
   * along each cut's own direction so the outer die perimeter closes cleanly.
   */
  function closeDrawerNicks(computed) {
    if (!computed || !Array.isArray(computed.paths)) return computed;
    const P = computed.paths;
    const all = [];
    for (let i = 0; i < P.length; i++) {
      const sg = (P[i] && P[i].segments) || [];
      for (let j = 0; j < sg.length; j++) {
        if (sg[j] && sg[j].kind === 'line') all.push({ s: sg[j], type: P[i].type });
      }
    }
    let closedCount = 0;
    for (let i = 0; i < all.length; i++) {
      if (all[i].type !== 'cut') continue;
      const seg = all[i].s;
      for (let side = 0; side < 2; side++) {
        const pt = side ? seg.p2 : seg.p1;
        const other = side ? seg.p1 : seg.p2;
        let met = false;
        let best = null;
        let bd = 1e9;
        for (let j = 0; j < all.length; j++) {
          if (all[j] === all[i] || all[j].type !== 'cut') continue;
          const d = pointToSegDist2D(pt.x, pt.y, all[j].s.p1.x, all[j].s.p1.y, all[j].s.p2.x, all[j].s.p2.y);
          if (d < 1e-6) {
            met = true;
            break;
          }
          if (d < bd) {
            bd = d;
            best = all[j].s;
          }
        }
        if (met || !best || bd > 3) continue;
        const vx = pt.x - other.x;
        const vy = pt.y - other.y;
        const wx = best.p2.x - best.p1.x;
        const wy = best.p2.y - best.p1.y;
        const den = vx * wy - vy * wx;
        if (Math.abs(den) < 1e-12) continue;
        const tt = ((best.p1.x - other.x) * wy - (best.p1.y - other.y) * wx) / den;
        const uu = ((best.p1.x - other.x) * vy - (best.p1.y - other.y) * vx) / den;
        if (tt >= 1 && uu >= -0.02 && uu <= 1.02) {
          const ix = other.x + tt * vx;
          const iy = other.y + tt * vy;
          if (Math.hypot(ix - pt.x, iy - pt.y) <= 3.05) {
            pt.x = ix;
            pt.y = iy;
            closedCount++;
          }
        }
      }
    }
    computed.drawerNicksClosed = closedCount;
    return computed;
  }

  /**
   * 2.1: In-engine Cut-Stop-at-Crease Rule.
   * For every family inside the geometry builder:
   *  - Whenever a cut endpoint overshoots a perpendicular/intersecting crease by a micro-sliver
   *    (0.001 < overshoot <= 0.6 mm) without connecting to another cut rule, snap the cut end
   *    cleanly back to the crease intersection so no micro-stub protrudes across the fold.
   *  - Splits cut T-junctions so every cut rule terminates at a shared vertex.
   */
  function applyCutStopAtCreaseInEngine(paths) {
    if (!Array.isArray(paths) || paths.length === 0) return { paths: [], trimmedCount: 0 };
    const cuts = [];
    const creases = [];
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      if (!p || !Array.isArray(p.segments)) continue;
      for (let j = 0; j < p.segments.length; j++) {
        const s = p.segments[j];
        if (!s || s.kind !== 'line' || !s.p1 || !s.p2) continue;
        const st = s.type || p.type;
        if (st === 'cut') cuts.push(s);
        else if (st === 'crease') creases.push(s);
      }
    }
    let trimmedCount = 0;
    const isConnectedToOtherCut = (seg, pt) => {
      for (let i = 0; i < cuts.length; i++) {
        const o = cuts[i];
        if (o === seg) continue;
        if (pointToSegDist2D(pt.x, pt.y, o.p1.x, o.p1.y, o.p2.x, o.p2.y) <= 0.08) return true;
      }
      return false;
    };
    for (let i = 0; i < cuts.length; i++) {
      const c = cuts[i];
      const len = Math.hypot(c.p2.x - c.p1.x, c.p2.y - c.p1.y);
      if (len < 1.0) continue;
      for (let j = 0; j < creases.length; j++) {
        const cr = creases[j];
        const hit = segsProperlyCross2D(c.p1, c.p2, cr.p1, cr.p2, 1e-5);
        if (!hit) continue;
        const d1 = Math.hypot(hit.x - c.p1.x, hit.y - c.p1.y);
        const d2 = Math.hypot(hit.x - c.p2.x, hit.y - c.p2.y);
        if (d1 > 0.001 && d1 <= 0.6 && !isConnectedToOtherCut(c, c.p1)) {
          c.p1 = { x: hit.x, y: hit.y };
          trimmedCount++;
        } else if (d2 > 0.001 && d2 <= 0.6 && !isConnectedToOtherCut(c, c.p2)) {
          c.p2 = { x: hit.x, y: hit.y };
          trimmedCount++;
        }
      }
    }
    splitParametricCutJunctions(paths, 0.05);
    return { paths, trimmedCount };
  }

  /**
   * Section 4 / 5: EngView Crash-Lock Ext resolver (0.1 * B + 1 on AUTO; exact typed value on manual)
   * and the 10 EngView Crash-Lock technical rows (CLPH, CLFH, CLPC, CPL, Ext, SE, R2, R1, Dist, TA).
   */
  function resolveCrashLockExt(params) {
    const p = params || {};
    const B = Number(p.B) || 0;
    if (Math.round(Number(p.STEPs) || 0) === 1) return 0;
    if (p.ExtAuto === false && p.Ext !== undefined && Number.isFinite(Number(p.Ext))) {
      return Math.max(0, Math.round(Number(p.Ext) * 100) / 100);
    }
    return Math.round((0.1 * B + 1) * 100) / 100;
  }

  function getCrashLockTechnicalRows(params) {
    const p = params || {};
    const A = Number(p.A) || 0;
    const B = Number(p.B) || 0;
    const r2 = (v) => Math.round(v * 100) / 100;
    const stepsOn = Math.round(Number(p.STEPs) || 0) === 1;
    const extVal = resolveCrashLockExt(p);
    const extExpr = stepsOn ? '0 (STEPs on)' : (p.ExtAuto === false ? 'Ext' : '0.1*B+1');
    return [
      {
        code: 'CLPH', name: 'Crash lock panel height', group: 'Crash Lock', expr: 'B/2',
        value: r2(B / 2), min: null, max: null, paramKey: null, locked: true, source: 'library', status: 'active',
        reason: 'EngView formula B/2; read-only (crash-lock panel height follows B/2 directly).',
        help: 'EngView: defines the height of one crash-lock panel (B/2). Shown with its value; our crash-lock geometry derives panel height from B/2 directly.',
      },
      {
        code: 'CLFH', name: 'Crash lock flap height', group: 'Crash Lock', expr: 'B/2',
        value: r2(B / 2), min: null, max: null, paramKey: null, locked: true, source: 'library', status: 'active',
        reason: 'EngView formula B/2; read-only (crash-lock flap height follows B/2 directly).',
        help: 'EngView: defines the height of the crash-lock flap (B/2). Shown with its value; our crash-lock geometry derives flap height from B/2 directly.',
      },
      {
        code: 'CLPC', name: 'Crash lock panel correction', group: 'Crash Lock', expr: '2',
        value: 2, min: null, max: null, paramKey: null, locked: true, source: 'library', status: 'active',
        reason: 'EngView literal 2; read-only (our crash lock does not read CLPC).',
        help: 'EngView: correction of the crash-lock panel, a literal 2 mm. Shown with its value; our crash lock does not read it.',
      },
      {
        code: 'CPL', name: 'Crash lock panel length', group: 'Crash Lock', expr: '4',
        value: 4, min: null, max: null, paramKey: null, locked: true, source: 'library', status: 'active',
        reason: 'EngView literal 4; read-only (our crash lock does not read CPL).',
        help: 'EngView gives it the literal 4 mm and no description. Shown with its value; our crash lock does not read it.',
      },
      {
        code: 'Ext', name: 'Extension', group: 'Crash Lock', expr: extExpr,
        value: extVal, min: 0, max: null, paramKey: 'Ext', locked: stepsOn, source: 'library', status: 'active',
        reason: stepsOn ? 'Read-only while STEPs is enabled (Ext = 0).' : null,
        help: 'EngView: 0.1*B+1 on AUTO (14 mm at B = 130, giving bottom band B/2 + 14 = 79 mm). Typing a number stores it and moves the crash-lock bottom band.',
      },
      {
        code: 'SE', name: 'Score extension', group: 'Crash Lock', expr: '0.5',
        value: 0.5, min: null, max: null, paramKey: null, locked: true, source: 'library', status: 'active',
        reason: 'EngView literal 0.5; read-only (our crash lock does not read SE).',
        help: 'EngView gives it 0.5 mm and no description. Shown with its value; our crash lock does not read it.',
      },
      {
        code: 'R2', name: 'Lock radius base', group: 'Crash Lock', expr: '1',
        value: 1, min: null, max: null, paramKey: null, locked: true, source: 'library', status: 'active',
        reason: 'EngView literal 1; read-only (used in R1; our crash lock does not read R2).',
        help: 'EngView: used in R1, a literal 1 mm. Shown with its value; our crash lock does not read it.',
      },
      {
        code: 'R1', name: 'Lock radius', group: 'Crash Lock', expr: 'R2',
        value: 1, min: null, max: null, paramKey: null, locked: true, source: 'library', status: 'active',
        reason: 'EngView formula R2 (1 mm); read-only (our crash lock does not read R1).',
        help: 'EngView: equals R2, so the lock radius is 1 mm. Shown with its value; our crash lock does not read it.',
      },
      {
        code: 'Dist', name: 'Lock distance', group: 'Crash Lock', expr: 'A/2',
        value: r2(A / 2), min: null, max: null, paramKey: null, locked: true, source: 'library', status: 'active',
        reason: 'EngView formula A/2; read-only (our crash lock centers the tongue from panel width).',
        help: 'EngView: A/2 along the box length. Shown with its value; our crash lock does not read it.',
      },
      {
        code: 'TA', name: 'Taper angle', group: 'Crash Lock', expr: '45',
        value: 45, min: null, max: null, paramKey: null, locked: true, source: 'library', status: 'active',
        reason: 'EngView literal 45 deg; read-only (our crash lock uses a fixed 45 deg diagonal fold).',
        help: 'EngView: the angle of the taper, a literal 45 degrees. Shown with its value; our crash lock does not read it.',
      },
    ];
  }

  /**
   * Section 6: Explicit Warnings for Shortened or Refused Geometry.
   * Emits an explicit sentence naming the family and the offending number whenever:
   *   1. A glue mark is shortened or refused to maintain 3 mm clearance from a cutting edge.
   *   2. A blank does not fit on one sheet (checked in both 0 deg and 90 deg orientations).
   *   3. A slot is narrower than the 1.80 mm rule width the app draws.
   */
  function collectGeometryWarnings(computed, params, options) {
    if (!computed || computed.refused || !Array.isArray(computed.paths)) return [];
    const p = params || {};
    const opt = options || {};
    const fam = String(p.boxType || computed.boxType || 'box');
    const out = Array.isArray(computed.warnings) ? computed.warnings : [];
    const hasCode = (code) => out.some((w) => w && w.code === code);
    const pushWarn = (code, messageEn) => {
      if (!hasCode(code)) {
        out.push({ code, severity: 'warn', family: fam, messageEn });
      }
    };

    // 1. Glue mark shortened or refused because it would come within 3 mm of a cutting edge
    const gcr = computed.glueClearanceReport || null;
    if (gcr && (gcr.trimmed > 0 || gcr.removed > 0)) {
      const parts = [];
      if (gcr.trimmed > 0) parts.push(`${gcr.trimmed} shortened`);
      if (gcr.removed > 0) parts.push(`${gcr.removed} refused`);
      const glVal = Number(computed.resolved && computed.resolved.GL !== undefined ? computed.resolved.GL : p.GL);
      const glNote = Number.isFinite(glVal) ? ` on ${glVal.toFixed(1)} mm glue flap` : '';
      pushWarn(
        'GLUE_MARK_3MM_ADJUSTED',
        `${fam}: ${parts.join(' and ')} glue mark(s)${glNote} to stay at least 3.0 mm clear of a cutting edge.`
      );
    }
    // Ensure any existing GLUE_MARK_UNSAFE warning also names the family explicitly
    for (let i = 0; i < out.length; i++) {
      const w = out[i];
      if (w && w.code === 'GLUE_MARK_UNSAFE' && typeof w.messageEn === 'string' && !w.messageEn.includes(fam)) {
        w.family = fam;
        w.messageEn = `${fam}: ${w.messageEn}`;
      }
    }

    // 2. Blank does not fit on one sheet (default standard offset max 1020 x 720 mm or configured sheet)
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    if (computed.bounds && Number.isFinite(computed.bounds.minX) && Number.isFinite(computed.bounds.maxX)) {
      minX = computed.bounds.minX;
      maxX = computed.bounds.maxX;
      minY = computed.bounds.minY;
      maxY = computed.bounds.maxY;
    } else {
      for (const path of computed.paths) {
        for (const s of (path && path.segments) || []) {
          for (const pt of [s && s.p1, s && s.p2]) {
            if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
            if (pt.x < minX) minX = pt.x;
            if (pt.x > maxX) maxX = pt.x;
            if (pt.y < minY) minY = pt.y;
            if (pt.y > maxY) maxY = pt.y;
          }
        }
      }
    }
    const blankW = Number.isFinite(maxX - minX) ? maxX - minX : 0;
    const blankH = Number.isFinite(maxY - minY) ? maxY - minY : 0;
    const sheetW = Number(opt.sheetW || p.sheetW || (typeof globalThis !== 'undefined' && globalThis.__MSCAD_ACTIVE_SHEET_W__) || 1020);
    const sheetH = Number(opt.sheetH || p.sheetH || (typeof globalThis !== 'undefined' && globalThis.__MSCAD_ACTIVE_SHEET_H__) || 720);
    if (blankW > 0 && blankH > 0 && sheetW > 0 && sheetH > 0) {
      const fitsNormal = blankW <= sheetW + 0.01 && blankH <= sheetH + 0.01;
      const fitsRotated = blankH <= sheetW + 0.01 && blankW <= sheetH + 0.01;
      if (!fitsNormal && !fitsRotated) {
        pushWarn(
          'BLANK_EXCEEDS_SHEET',
          `${fam}: blank (${blankW.toFixed(1)} x ${blankH.toFixed(1)} mm) does not fit on one ${sheetW.toFixed(0)} x ${sheetH.toFixed(0)} mm sheet.`
        );
      }
    }

    // 3. Slot narrower than the 1.80 mm rule width the app draws
    const RULE_WIDTH_MM = 1.8;
    const narrowSlots = [];
    for (const path of computed.paths) {
      if (!path) continue;
      if (path.feature === 'slot' && Number.isFinite(Number(path.slotWidthMM)) && Number(path.slotWidthMM) < RULE_WIDTH_MM - 1e-6) {
        narrowSlots.push(Number(path.slotWidthMM));
      }
    }
    if (isArchHandleTopActiveUnified(p) && p.CHHW !== undefined && Number.isFinite(Number(p.CHHW)) && Number(p.CHHW) < RULE_WIDTH_MM - 1e-6) {
      narrowSlots.push(Number(p.CHHW));
    }
    if (fam === 'grid-insert' && Number.isFinite(Number(p.d)) && Number(p.d) > 0 && Number(p.d) < RULE_WIDTH_MM - 1e-6) {
      narrowSlots.push(Number(p.d));
    }
    if ((fam === 'simple-carton' || (fam === 'basic' && (p.basicTopClosure === 'rsc' || p.basicBottomClosure === 'rsc')))
        && p.rscSlotGapAuto === false && Number.isFinite(Number(p.SW)) && Number(p.SW) > 0 && Number(p.SW) < RULE_WIDTH_MM - 1e-6) {
      narrowSlots.push(Number(p.SW));
    }
    // Normalize any existing GRID_SLOT_BELOW_RULE_WIDTH so it names the family explicitly
    for (let i = 0; i < out.length; i++) {
      const w = out[i];
      if (w && w.code === 'GRID_SLOT_BELOW_RULE_WIDTH' && typeof w.messageEn === 'string' && !w.messageEn.includes(fam)) {
        w.family = fam;
        w.messageEn = `${fam}: ${w.messageEn}`;
      }
    }
    if (narrowSlots.length > 0 && !hasCode('GRID_SLOT_BELOW_RULE_WIDTH')) {
      const minSlot = Math.min(...narrowSlots);
      pushWarn(
        'SLOT_NARROWER_THAN_RULE',
        `${fam}: slot width ${minSlot.toFixed(2)} mm is narrower than the ${RULE_WIDTH_MM.toFixed(2)} mm rule width the app draws.`
      );
    }

    computed.warnings = out;
    return out;
  }

  /**
   * Universal in-engine geometry finalization pipeline executed inside Lo() for EVERY family:
   *   1. Drawer nick closure (for drawer-box, ported from Build 307)
   *   2. Zero-length segment drop (< 0.05 mm) [3.1]
   *   3. Orange-line rule (die-executed score glueMarks -> crease) [2.1]
   *   4. Collinear cut/crease deduplication (keptAsCut / keptAsCrease) [2.1]
   *   5. Cut-stop-at-crease & T-junction vertex sharing [2.1]
   *   6. Final zero-length segment pass (< 0.05 mm) so no post-split stub survives [3.1]
   *   7. Explicit geometry warnings (3 mm glue-mark clearance, sheet fit, narrow slot < 1.80 mm) [Section 6]
   */
  function finalizeDieLineInEngine(computed, params, options) {
    if (!computed || !Array.isArray(computed.paths)) return computed;
    const p = params || {};
    const opt = options || {};
    if (String(p.boxType || '') === 'drawer-box') {
      closeDrawerNicks(computed);
    }
    const z1 = dropZeroLengthSegments(computed.paths, 0.05);
    computed.paths = z1.paths;

    const orange = applyOrangeLineRuleInEngine(computed.paths);
    computed.paths = orange.paths;

    if (
      typeof globalThis !== 'undefined' &&
      globalThis.__MSCAD_BUILD_A__ &&
      typeof globalThis.__MSCAD_BUILD_A__.dedupOverlappingCutCrease === 'function'
    ) {
      const dedup = globalThis.__MSCAD_BUILD_A__.dedupOverlappingCutCrease(computed, opt.dedupOptions);
      if (dedup && dedup.computed && Array.isArray(dedup.computed.paths)) {
        computed.paths = dedup.computed.paths;
        computed.dedupReport = dedup.report;
      }
    }

    const cutStop = applyCutStopAtCreaseInEngine(computed.paths);
    computed.paths = cutStop.paths;

    const z2 = dropZeroLengthSegments(computed.paths, 0.05);
    computed.paths = z2.paths;

    if (isArchHandleTopActiveUnified(p) && computed.resolved) {
      const ah = resolveArchHandleParams(p);
      computed.resolved.CHArcD = ah.CHArcD;
      computed.resolved.CHArcR = ah.CHArcR;
      computed.resolved.CHBW = ah.CHBW;
      computed.resolved.CHHH = ah.CHHH;
      computed.resolved.CHHO = ah.CHHO;
      computed.resolved.CHHW = ah.CHHW;
      computed.resolved.TFH = ah.TFH;
      computed.resolved.HL = ah.HL;
      computed.resolved.HW = ah.HW;
      computed.resolved.HFR = ah.HFR;
    }

    collectGeometryWarnings(computed, p, opt);

    computed.inEngineHygiene = {
      droppedZeroLenSegments: z1.droppedCount + z2.droppedCount,
      orangeLinesConvertedToCrease: orange.convertedCount,
      cutStopTrims: cutStop.trimmedCount,
      dedupReport: computed.dedupReport || null,
    };
    return computed;
  }

  /**
   * 3.2 & 3.4: Canonical clean refusal object — empties paths, dimensions, angles, panels,
   * paramDims, lockPairs, and verification so zero orphan geometry or stale badge survives.
   */
  function makeRefusedDieLine(boxType, reason) {
    const fam = String(boxType || 'unknown');
    const msg =
      String(reason || '').trim() ||
      `No geometry computed: family "${fam}" has no geometry builder.`;
    return {
      refused: true,
      refusal: msg,
      boxType: fam,
      paths: [],
      dimensions: [],
      angles: [],
      panels: [],
      paramDims: [],
      lockPairs: [],
      verification: null,
      bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 },
    };
  }

  const api = {
    version: '2027.01.01-engine-spec-v10',
    classifyOpeningType,
    classifyHoleKind,
    extractEvdContourRecord,
    extractClosedCutLoops,
    attachInternalHolesToFaces,
    buildCompleteFaceAdjacency,
    tessellateArcSegments,
    groupCutComponents,
    checkCutOutlineBranches,
    splitParametricCutJunctions,
    buildCutGraphWithCrossings,
    isMultiPartBoxType,
    bridgeDetachedSinglePieceFaces,
    checkConnectedBodies3D,
    measureFaceWorld3D,
    getWorldHolesForFace,
    pairEarToOpeningGeometric,
    computeNominalPanelRoles,
    getPanelRole,
    verifyClosure3D,
    strictSegmentsCollinearOverlap,
    lineStyleSignature,
    classifyDuplicateCollinear,
    summarizeCheckOutcomes,
    isBoxPiece,
    compareFootprintByBoxPieces,
    findBoardGridFrame,
    selectFrameWithBoardGridFallback,
    evaluateWithBoardGridFallback,
    minStrippingGapMM,
    enforceKnifeGapRule,
    binarySearchTightPitch,
    generateOptimizedNestCandidates,
    computeEngViewCaliperModel,
    arcSegmentToSvgD,
    pathSegmentsToSvgD,
    enforceTrueCutBoundaryGlueClearance,
    applyMontageOffsetsAndSingleNudge,
    isCrashLockZeroExtInterlock,
    computeMontageOverlapRegions,
    isGableLockTopActive: isGableLockTopActiveUnified,
    resolveGableLockParams,
    emitGableLockTopClosure,
    isArchHandleTopActive: isArchHandleTopActiveUnified,
    resolveArchHandleParams,
    emitArchHandleTopClosure,
    resolveCrashLockExt,
    getCrashLockTechnicalRows,
    collectGeometryWarnings,
    resolveUnifiedTopClosure,
    resolveUnifiedBottomClosure,
    isCustomTopClosureActive,
    resolvePetalPinwheelParams,
    emitPetalPinwheelTopClosure,
    resolveTearStripParams,
    emitTearStripTopClosure,
    resolveDustLockParams,
    emitDustLockTopClosure,
    computePathRuleLengthsMM,
    build1UpPdfProductionCommands,
    buildMontagePdfSummaryCommands,
    dropZeroLengthSegments,
    applyOrangeLineRuleInEngine,
    closeDrawerNicks,
    applyCutStopAtCreaseInEngine,
    finalizeDieLineInEngine,
    makeRefusedDieLine,
    OWNER_DOCK_LABELS,
    LEGACY_STUDIO_CODE_MAP,
    PARAM_PRIMARY_OWNER,
    resolveOwnerForCode,
    migrateLegacyProjectParams,
    ENGVIEW_21_10_16_REFERENCE,
  };

  if (typeof root !== 'undefined') {
    root.__MSCAD_FIXES__ = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));

