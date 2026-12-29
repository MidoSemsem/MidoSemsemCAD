/**
 * MidoSemsemCAD Extended Parametric Box Library & Universal Options Engine
 *
 * Implements:
 *  1. Universal Parametric Options Engine (usable across ALL 40 catalog templates):
 *     - Parametric Corner Notches (`v-notch`, `chamfer`, `rounded`, `square`, `auto`)
 *     - Universal Display Window (`showWindow`, `windowMargin`, `windowCornerR`, `windowTarget`)
 *     - Universal ECMA X46 Side Pour-Out Spout (`showPourSpout`, `PERF`) for tube cartons
 *  2. 11 Truly Unique, Zero-Overlap, Standards-Calibrated Parametric Box Generators
 *     (ECMA / FEFCO / EngView 21.00 / Verified Factory Dies — zero duplicates with the 31 base templates):
 *       1. ngon-body            (ECMA C10 / EVF16107 N-Gon Prism — Tuck-End, Rosette, or Open Sleeve)
 *       2. truncated-pyramid    (ECMA C20 Parametric 3–8 Sided Truncated Pyramid Carton)
 *       3. pyramid-box          (ECMA C30 Parametric 3–8 Sided Pointed Pyramid Carton)
 *       4. carrying-box         (ECMA A60 + FEFCO 0217 / FAHMY_NS40_ZL Gable Crash-Lock)
 *       5. 25071205             (Factory 25071205 449×832 Hollow-Frame Clamshell)
 *       6. tapered-gift-bag     (Factory 25072601 Inward-Tapered Boutique Gift Bag)
 *       7. grano-flip-box       (Factory M Grano 620×403 4C Glued Flip-Top Tear-Open Box)
 *       8. counter-display-box  (FEFCO 0451 / PDQ Countertop Display Box + Header)
 *       9. tapered-food-tray    (ECMA D10.21 / EVF41020 Tapered Webbed Food Tray)
 *      10. pizza-box-0426       (FEFCO 0426 / 24122332 Beveled-Corner Hinged Pizza Box)
 *      11. pillow-box           (ECMA F / EVF50101 Curved Pillow Gift Box)
 */
(function (root) {
  'use strict';

  const r4 = (v) => Math.round(v * 10000) / 10000;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const pt = (x, y) => ({ x: r4(x), y: r4(y) });

  function lineSeg(type, p1, p2) {
    return { kind: 'line', type, p1: pt(p1.x, p1.y), p2: pt(p2.x, p2.y) };
  }

  function polySegments(type, pts) {
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-4) {
        out.push(lineSeg(type, a, b));
      }
    }
    return out;
  }

  function makePath(type, pts, extra) {
    const segs = polySegments(type, pts);
    const closed =
      pts.length >= 3 &&
      Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1e-3;
    const base = {
      type,
      closed,
      piece: (extra && extra.piece) || 'main',
      part: (extra && (extra.part || extra.piece)) || 'main',
      segments: segs,
    };
    if (extra) {
      if (extra.feature) base.feature = extra.feature;
      if (extra.isGlueFlap) base.isGlueFlap = true;
      if (extra.isGlueHinge) base.isGlueHinge = true;
      if (extra.layer) base.layer = extra.layer;
    }
    return base;
  }

  function makeCrease(x1, y1, x2, y2, piece) {
    const pc = piece || 'main';
    return {
      type: 'crease',
      closed: false,
      piece: pc,
      part: pc,
      segments: [lineSeg('crease', pt(x1, y1), pt(x2, y2))],
    };
  }

  function makePerf(x1, y1, x2, y2, piece, extra) {
    const pc = piece || 'main';
    return {
      type: 'perf',
      closed: false,
      piece: pc,
      part: pc,
      ...(extra && extra.feature ? { feature: extra.feature } : {}),
      segments: [lineSeg('perf', pt(x1, y1), pt(x2, y2))],
    };
  }

  function makeGlueMarks(paths, x0, x1, y0, y1, show, piece) {
    if (show === false) return;
    const pc = piece || 'main';
    const w = Math.abs(x1 - x0);
    const h = Math.abs(y1 - y0);
    if (w < 4 || h < 12) return;
    const minX = Math.min(x0, x1);
    const minY = Math.min(y0, y1);
    const marginY = Math.min(8, h * 0.12);
    const usableH = Math.max(4, h - 2 * marginY);
    const count = Math.max(2, Math.min(8, Math.floor(usableH / 22) + 1));
    const dashLen = Math.max(2.0, Math.min(w - 6.0, w * 0.52, 6.5));
    if (w < 6.5) return;
    const cx = minX + w * 0.5;
    for (let i = 0; i < count; i++) {
      const cy = minY + marginY + (count === 1 ? usableH * 0.5 : (i / (count - 1)) * usableH);
      const half = dashLen * 0.5;
      paths.push({
        type: 'glueMark',
        closed: false,
        piece: pc,
        part: pc,
        feature: 'glueMark',
        segments: [lineSeg('glueMark', pt(cx - half, cy), pt(cx + half, cy))],
      });
    }
  }

  function makeRoundedRectPts(x, y, w, h, rad, stepsPerCorner) {
    const r = clamp(rad, 0, Math.min(w, h) * 0.48);
    if (r < 0.2) {
      return [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h), pt(x, y)];
    }
    const n = stepsPerCorner || 6;
    const pts = [];
    const corners = [
      { cx: x + w - r, cy: y + r, a0: -Math.PI / 2, a1: 0 },
      { cx: x + w - r, cy: y + h - r, a0: 0, a1: Math.PI / 2 },
      { cx: x + r, cy: y + h - r, a0: Math.PI / 2, a1: Math.PI },
      { cx: x + r, cy: y + r, a0: Math.PI, a1: Math.PI * 1.5 },
    ];
    for (const c of corners) {
      for (let i = 0; i <= n; i++) {
        const a = c.a0 + (c.a1 - c.a0) * (i / n);
        pts.push(pt(c.cx + r * Math.cos(a), c.cy + r * Math.sin(a)));
      }
    }
    pts.push(pts[0]);
    return pts;
  }

  function rotPt(ox, oy, angRad, lx, ly) {
    const c = Math.cos(angRad);
    const s = Math.sin(angRad);
    return pt(ox + lx * c - ly * s, oy + lx * s + ly * c);
  }

  function makeCirclePts(cx, cy, r, steps) {
    const n = steps || 14;
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = (Math.PI * 2 * i) / n;
      out.push(pt(cx + r * Math.cos(a), cy + r * Math.sin(a)));
    }
    return out;
  }

  function arcPts(cx, cy, r, startDeg, endDeg, steps) {
    const n = Math.max(2, steps || 8);
    const sRad = (startDeg * Math.PI) / 180;
    const eRad = (endDeg * Math.PI) / 180;
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = sRad + ((eRad - sRad) * i) / n;
      out.push(pt(cx + r * Math.cos(a), cy + r * Math.sin(a)));
    }
    return out;
  }

  function dimH(x1, y, x2, offset, label, paramName) {
    return {
      p1: pt(x1, y),
      p2: pt(x2, y),
      offset,
      orientation: 'horizontal',
      textOrientation: 'horizontal',
      label,
      ...(paramName ? { paramName } : {}),
    };
  }

  function dimV(x, y1, y2, offset, label, paramName) {
    return {
      p1: pt(x, y1),
      p2: pt(x, y2),
      offset,
      orientation: 'vertical',
      textOrientation: 'vertical',
      label,
      ...(paramName ? { paramName } : {}),
    };
  }

  // =========================================================================
  // 1. UNIVERSAL PARAMETRIC OPTIONS ENGINE
  // =========================================================================

  const CORNER_NOTCH_STYLES = Object.freeze([
    { id: 'auto', label: 'Auto (Standard)' },
    { id: 'v-notch', label: 'V-Notch (Relief)' },
    { id: 'chamfer', label: 'Chamfer (Bevel)' },
    { id: 'rounded', label: 'Rounded (Fillet)' },
    { id: 'square', label: 'Square Cutout' },
  ]);

  const WINDOW_SKIP_TYPES = new Set([
    'paper-cup',
    'grid-insert',
    'fries-packet',
    'paper-bag',
    'bag-evf93020',
    'pillow-box',
    'tri-tray-lid',
    'burger-hook-window',
    'truncated-pyramid',
    'pyramid-box',
  ]);

  const POUR_SPOUT_TYPES = new Set([
    'seal-end',
    'tuck-end',
    'crash-lock',
    'snap-lock',
    'basic',
    'simple-carton',
  ]);

  function resolveCornerNotch(params) {
    const p = params || {};
    const style = typeof p.cornerNotchStyle === 'string' ? p.cornerNotchStyle : 'auto';
    const d = Math.max(0.25, Number.isFinite(Number(p.d)) ? Number(p.d) : 0.5);
    const auto = p.cornerNotchAuto !== false;
    const autoSize =
      p.isCorrugated || d >= 1.5
        ? clamp(Number((d * 2.0).toFixed(2)), 3.0, 10.0)
        : clamp(Number((d * 3.0 + 1.0).toFixed(2)), 2.0, 6.0);
    const rawSize = Number(p.cornerNotchSize);
    const size = auto || !Number.isFinite(rawSize) ? autoSize : clamp(rawSize, 1.0, 20.0);
    const rawAngle = Number(p.cornerNotchAngle);
    const angle = Number.isFinite(rawAngle) ? clamp(rawAngle, 20, 70) : 45;
    return {
      enabled: style !== 'auto' && style !== 'none',
      style,
      auto,
      size,
      angle,
      tanHalf: Math.tan(((90 - angle) * Math.PI) / 180),
    };
  }

  function buildCornerNotchReplacement(A, P, B, notch) {
    const vx1 = P.x - A.x;
    const vy1 = P.y - A.y;
    const L1 = Math.hypot(vx1, vy1);
    const vx2 = B.x - P.x;
    const vy2 = B.y - P.y;
    const L2 = Math.hypot(vx2, vy2);
    if (L1 < 4 || L2 < 4) return null;

    const u1x = vx1 / L1;
    const u1y = vy1 / L1;
    const u2x = vx2 / L2;
    const u2y = vy2 / L2;
    const dot = u1x * u2x + u1y * u2y;
    if (Math.abs(dot) > 0.12) return null;

    const maxS = Math.min(L1, L2) * 0.28;
    const s = Math.min(notch.size, maxS);
    if (s < 0.8) return null;

    const ratio = clamp(Math.tan((notch.angle * Math.PI) / 180), 0.4, 2.5);
    const s1 = Math.min(L1 * 0.28, s);
    const s2 = Math.min(L2 * 0.28, s * ratio);
    if (s1 < 0.8 || s2 < 0.8) return null;

    const Q1 = pt(P.x - u1x * s1, P.y - u1y * s1);
    const Q2 = pt(P.x + u2x * s2, P.y + u2y * s2);

    if (notch.style === 'chamfer') return [Q1, Q2];

    if (notch.style === 'square') {
      const inner = pt(P.x - u1x * s1 + u2x * s2, P.y - u1y * s1 + u2y * s2);
      return [Q1, inner, Q2];
    }

    if (notch.style === 'v-notch') {
      const dIn = Math.min(s1, s2) * 0.65;
      const apex = pt(
        (Q1.x + Q2.x) * 0.5 + (-u1x + u2x) * (dIn * 0.45),
        (Q1.y + Q2.y) * 0.5 + (-u1y + u2y) * (dIn * 0.45)
      );
      return [Q1, apex, Q2];
    }

    if (notch.style === 'rounded') {
      const r = Math.min(s1, s2);
      const R1 = pt(P.x - u1x * r, P.y - u1y * r);
      const R2 = pt(P.x + u2x * r, P.y + u2y * r);
      const cx = R1.x + u2x * r;
      const cy = R1.y + u2y * r;
      const a0 = Math.atan2(R1.y - cy, R1.x - cx);
      const a1 = Math.atan2(R2.y - cy, R2.x - cx);
      let da = a1 - a0;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const steps = 6;
      const out = [];
      for (let i = 0; i <= steps; i++) {
        const a = a0 + da * (i / steps);
        out.push(pt(cx + r * Math.cos(a), cy + r * Math.sin(a)));
      }
      return out;
    }

    return null;
  }

  function applyParametricCornerNotches(paths, params) {
    if (!Array.isArray(paths) || !params) return;
    const notch = resolveCornerNotch(params);
    if (!notch.enabled) return;
    const skipTypes = new Set([
      'paper-cup',
      'grid-insert',
      'paper-bag',
      'bag-evf93020',
      '25050835',
      'pillow-box',
      'truncated-pyramid',
      'pyramid-box',
    ]);
    if (skipTypes.has(params.boxType)) return;

    const creasePts = [];
    for (const path of paths) {
      if (!path || path.type !== 'crease' || !Array.isArray(path.segments)) continue;
      for (const s of path.segments) {
        if (s.p1) creasePts.push(s.p1);
        if (s.p2) creasePts.push(s.p2);
      }
    }
    const nearCrease = (p) => {
      for (let i = 0; i < creasePts.length; i++) {
        if (Math.hypot(creasePts[i].x - p.x, creasePts[i].y - p.y) < 1.5) return true;
      }
      return false;
    };

    const allowFeature = (f) => !f || f === 'corner';

    for (const path of paths) {
      if (!path || path.type !== 'cut' || !allowFeature(path.feature) || !Array.isArray(path.segments)) continue;
      if (path.segments.length < 2) continue;
      if (!path.segments.every((s) => s.kind === 'line' && s.p1 && s.p2)) continue;

      let contiguous = true;
      for (let i = 0; i < path.segments.length - 1; i++) {
        if (Math.hypot(path.segments[i].p2.x - path.segments[i + 1].p1.x, path.segments[i].p2.y - path.segments[i + 1].p1.y) > 0.05) {
          contiguous = false;
          break;
        }
      }
      if (!contiguous) continue;

      const pts = [path.segments[0].p1];
      for (const s of path.segments) pts.push(s.p2);
      const isClosed = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.05;

      let signedArea = 0;
      if (isClosed) {
        for (let i = 0; i < pts.length - 1; i++) {
          signedArea += pts[i].x * pts[i + 1].y - pts[i + 1].x * pts[i].y;
        }
      }

      const outPts = [];
      if (isClosed) {
        const ring = pts.slice(0, -1);
        const n = ring.length;
        for (let i = 0; i < n; i++) {
          const prev = ring[(i - 1 + n) % n];
          const curr = ring[i];
          const next = ring[(i + 1) % n];
          const cross = (curr.x - prev.x) * (next.y - curr.y) - (curr.y - prev.y) * (next.x - curr.x);
          const isConvex = signedArea >= 0 ? cross > 0 : cross < 0;
          if (isConvex && !nearCrease(curr)) {
            const rep = buildCornerNotchReplacement(prev, curr, next, notch);
            if (rep) {
              for (const rp of rep) outPts.push(rp);
              continue;
            }
          }
          outPts.push(curr);
        }
        if (outPts.length >= 3) outPts.push(outPts[0]);
      } else {
        outPts.push(pts[0]);
        for (let i = 1; i < pts.length - 1; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const next = pts[i + 1];
          if (!nearCrease(curr)) {
            const rep = buildCornerNotchReplacement(prev, curr, next, notch);
            if (rep) {
              for (const rp of rep) outPts.push(rp);
              continue;
            }
          }
          outPts.push(curr);
        }
        outPts.push(pts[pts.length - 1]);
      }

      if (outPts.length >= 2) {
        path.segments = polySegments('cut', outPts);
      }
    }

    const vKey = (p) => `${Math.round(p.x * 20)},${Math.round(p.y * 20)}`;
    const allCutDeg = new Map();
    for (const path of paths) {
      if (!path || path.type !== 'cut' || !Array.isArray(path.segments)) continue;
      for (const s of path.segments) {
        if (s.p1) allCutDeg.set(vKey(s.p1), (allCutDeg.get(vKey(s.p1)) || 0) + 1);
        if (s.p2) allCutDeg.set(vKey(s.p2), (allCutDeg.get(vKey(s.p2)) || 0) + 1);
      }
    }
    const openEnds = new Map();
    for (const path of paths) {
      if (!path || path.type !== 'cut' || !allowFeature(path.feature) || !Array.isArray(path.segments) || path.segments.length === 0) continue;
      if (!path.segments.every((s) => s.kind === 'line' && s.p1 && s.p2)) continue;
      const firstSeg = path.segments[0];
      const lastSeg = path.segments[path.segments.length - 1];
      if (Math.hypot(firstSeg.p1.x - lastSeg.p2.x, firstSeg.p1.y - lastSeg.p2.y) < 0.05) continue;
      const ks = vKey(firstSeg.p1);
      const ke = vKey(lastSeg.p2);
      if (!openEnds.has(ks)) openEnds.set(ks, []);
      openEnds.get(ks).push({ path, end: 'start' });
      if (!openEnds.has(ke)) openEnds.set(ke, []);
      openEnds.get(ke).push({ path, end: 'end' });
    }
    for (const [k, entries] of openEnds.entries()) {
      if (entries.length !== 2 || allCutDeg.get(k) !== 2) continue;
      const [eA, eB] = entries;
      if (eA.path === eB.path) continue;
      const segA = eA.end === 'start' ? eA.path.segments[0] : eA.path.segments[eA.path.segments.length - 1];
      const segB = eB.end === 'start' ? eB.path.segments[0] : eB.path.segments[eB.path.segments.length - 1];
      const P = eA.end === 'start' ? segA.p1 : segA.p2;
      const P2 = eB.end === 'start' ? segB.p1 : segB.p2;
      if (Math.hypot(P.x - P2.x, P.y - P2.y) > 0.05) continue;
      if (nearCrease(P)) continue;
      const A = eA.end === 'start' ? segA.p2 : segA.p1;
      const B = eB.end === 'start' ? segB.p2 : segB.p1;
      const rep = buildCornerNotchReplacement(A, P, B, notch);
      if (!rep || rep.length < 2) continue;
      const Q1 = rep[0];
      const Q2 = rep[rep.length - 1];
      if (Math.hypot(A.x - Q1.x, A.y - Q1.y) < 2 || Math.hypot(B.x - Q2.x, B.y - Q2.y) < 2) continue;
      if (eA.end === 'end') {
        segA.p2 = Q1;
        eA.path.segments.push(...polySegments('cut', rep));
      } else {
        segA.p1 = Q1;
        eA.path.segments.unshift(...polySegments('cut', rep.slice().reverse()));
      }
      if (eB.end === 'start') {
        segB.p1 = Q2;
      } else {
        segB.p2 = Q2;
      }
    }
  }

  // Helper: Find piece/part name owning a given 2D point by per-part union bounding box
  function detectPieceAtPoint(paths, cx, cy) {
    const partBoxes = new Map();
    for (const p of paths) {
      if (!p || p.type !== 'cut' || !Array.isArray(p.segments) || p.segments.length === 0) continue;
      const pc = p.part || p.piece || 'box';
      let box = partBoxes.get(pc);
      if (!box) {
        box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
        partBoxes.set(pc, box);
      }
      for (const s of p.segments) {
        if (s.p1) {
          if (s.p1.x < box.minX) box.minX = s.p1.x;
          if (s.p1.x > box.maxX) box.maxX = s.p1.x;
          if (s.p1.y < box.minY) box.minY = s.p1.y;
          if (s.p1.y > box.maxY) box.maxY = s.p1.y;
        }
        if (s.p2) {
          if (s.p2.x < box.minX) box.minX = s.p2.x;
          if (s.p2.x > box.maxX) box.maxX = s.p2.x;
          if (s.p2.y < box.minY) box.minY = s.p2.y;
          if (s.p2.y > box.maxY) box.maxY = s.p2.y;
        }
      }
    }
    let bestPiece = 'box';
    let bestArea = Infinity;
    for (const [pc, box] of partBoxes.entries()) {
      if (cx >= box.minX - 1 && cx <= box.maxX + 1 && cy >= box.minY - 1 && cy <= box.maxY + 1) {
        const area = (box.maxX - box.minX) * (box.maxY - box.minY);
        if (area < bestArea) {
          bestArea = area;
          bestPiece = pc;
        }
      }
    }
    return bestPiece;
  }

  // Helper: Check if an axis-aligned rectangle [x0..x1] x [y0..y1] stays strictly clear of all cut/crease/perf segments
  function isRectClearOfSegments(paths, x0, y0, x1, y1, pad) {
    const px0 = x0 - pad;
    const py0 = y0 - pad;
    const px1 = x1 + pad;
    const py1 = y1 + pad;
    for (const p of paths) {
      if (!p || (p.type !== 'cut' && p.type !== 'crease' && p.type !== 'perf') || !Array.isArray(p.segments)) continue;
      for (const s of p.segments) {
        if (!s.p1 || !s.p2) continue;
        const sx0 = Math.min(s.p1.x, s.p2.x);
        const sx1 = Math.max(s.p1.x, s.p2.x);
        const sy0 = Math.min(s.p1.y, s.p2.y);
        const sy1 = Math.max(s.p1.y, s.p2.y);
        if (sx1 < px0 || sx0 > px1 || sy1 < py0 || sy0 > py1) continue;
        // Sample segment at 8 points + endpoints for reliable AABB/segment intrusion check
        for (let i = 0; i <= 8; i++) {
          const t = i / 8;
          const qx = s.p1.x + (s.p2.x - s.p1.x) * t;
          const qy = s.p1.y + (s.p2.y - s.p1.y) * t;
          if (qx > px0 && qx < px1 && qy > py0 && qy < py1) return false;
        }
      }
    }
    return true;
  }

  /**
   * Universal Display Window Option (`showWindow`):
   * Cuts a clean rounded-rectangle die-cut display window on the primary Cover/Lid or Front panel
   * of ANY eligible folding carton, tray, 2-piece box, clamshell, or sleeve.
   * Automatically inherits piece/part metadata and becomes a real see-through hole in 3D view!
   */
  // Inner display window feature permanently removed per engineering specification (§7).
  function applyUniversalDisplayWindow() {
    return;
  }
  function _legacyUnusedDisplayWindowDisabled(result, params, extractFacesFn) {
    if (!result || !Array.isArray(result.paths) || !params || !params.showWindow) return;
    if (WINDOW_SKIP_TYPES.has(params.boxType)) return;
    if (typeof extractFacesFn !== 'function') return;

    let ex;
    try {
      ex = extractFacesFn(result, params);
    } catch (_e) {
      return;
    }
    if (!ex || !Array.isArray(ex.faces) || ex.faces.length === 0) return;

    const candidates = ex.faces
      .map((f) => {
        const w = f.maxX - f.minX;
        const h = f.maxY - f.minY;
        const fill = w > 1 && h > 1 ? (f.area || 0) / (w * h) : 0;
        return { f, w, h, fill, area: f.area || 0 };
      })
      .filter((c) => c.w >= 34 && c.h >= 34 && c.fill >= 0.78 && (!c.f.holes || c.f.holes.length === 0))
      .sort((a, b) => b.area - a.area);

    if (candidates.length === 0) return;

    const targetMode = params.windowTarget || 'auto';
    let ordered = candidates.slice();

    if (targetMode === 'auto' && (params.boxType === 'tray-6-double-lid' || params.boxType === 'pizza-box-0426')) {
      const topTwo = ordered.slice(0, 2);
      topTwo.sort((a, b) => b.f.minY - a.f.minY);
      ordered = [...topTwo, ...ordered.slice(2)];
    } else if (targetMode === 'back' && ordered.length >= 2) {
      ordered = [ordered[1], ordered[0], ...ordered.slice(2)];
    }

    const rawMargin = Number(params.windowMargin);
    const rawCornerR = Number(params.windowCornerR);

    for (const cand of ordered) {
      const { f, w, h } = cand;
      const defaultM = clamp(Math.min(w, h) * 0.17, 12, 24);
      const mBase = Number.isFinite(rawMargin) && rawMargin >= 8 ? rawMargin : defaultM;
      const bevelEst = cand.fill < 0.995 ? Math.sqrt(Math.max(0, (1 - cand.fill) * w * h)) + 6 : 0;
      const tryMargins = [mBase, Math.max(mBase, bevelEst), Math.max(mBase, Math.min(w, h) * 0.24)];

      for (const mTry of tryMargins) {
        const mx = clamp(mTry, 10, w * 0.38);
        const my = clamp(mTry, 10, h * 0.38);
        const winW = r4(w - 2 * mx);
        const winH = r4(h - 2 * my);
        if (winW < 18 || winH < 18) continue;

        const wx0 = r4(f.minX + mx);
        const wy0 = r4(f.minY + my);
        const wx1 = r4(wx0 + winW);
        const wy1 = r4(wy0 + winH);

        if (!isRectClearOfSegments(result.paths, wx0, wy0, wx1, wy1, 2.5)) continue;

        const winR = clamp(
          Number.isFinite(rawCornerR) ? rawCornerR : clamp(Math.min(winW, winH) * 0.14, 4, 12),
          0,
          Math.min(winW, winH) * 0.46
        );
        const piece = detectPieceAtPoint(result.paths, (wx0 + wx1) * 0.5, (wy0 + wy1) * 0.5);
        result.paths.push(
          makePath('cut', makeRoundedRectPts(wx0, wy0, winW, winH, winR, 6), {
            piece,
            part: piece,
            feature: 'window',
          })
        );
        return;
      }
    }
  }

  /**
   * Universal ECMA A10.10.04.04.46 (X46) Side Pour-Out Spout Option (`showPourSpout`):
   * Adds the authentic perforated U-arch side dispenser spout + bottom hinge + top tear-start perf
   * directly onto the Side B panel of ANY 4-panel tube folding carton
   * (`seal-end`, `tuck-end`, `crash-lock`, `snap-lock`, `basic`, `simple-carton`).
   */
  function applyUniversalPourSpout(result, params, extractFacesFn) {
    if (!result || !Array.isArray(result.paths) || !params || !params.showPourSpout) return;
    if (!POUR_SPOUT_TYPES.has(params.boxType)) return;
    if (typeof extractFacesFn !== 'function') return;

    let ex;
    try {
      ex = extractFacesFn(result, params);
    } catch (_e) {
      return;
    }
    if (!ex || !Array.isArray(ex.faces) || ex.faces.length === 0) return;

    const B = Math.max(18, Number(params.B) || 55);
    const H = Math.max(30, Number(params.H) || 150);

    // Find the first rectangular side gusset face matching B × H
    const sideFaces = ex.faces
      .map((f) => {
        const w = f.maxX - f.minX;
        const h = f.maxY - f.minY;
        const fill = w > 1 && h > 1 ? (f.area || 0) / (w * h) : 0;
        const score = Math.abs(w - B) + Math.abs(h - H);
        return { f, w, h, fill, score };
      })
      .filter((c) => c.fill >= 0.9 && Math.abs(c.w - B) <= Math.max(6, B * 0.14) && Math.abs(c.h - H) <= Math.max(8, H * 0.12))
      .sort((a, b) => a.f.minX - b.f.minX || a.score - b.score);

    if (sideFaces.length === 0) return;

    const { f, w, h } = sideFaces[0];
    // Official EngView ECMA X46 Reclosable Pour-Out Device:
    //   - DrO (top offset) ~ 15..22 mm, FlR (spout height) ~ H/5 (clamped to panel)
    //   - 45° retaining shoulder ears (TFA2 = 45°), semicircular top finger-pull thumb notch,
    //     and horizontal bottom hinge score line.
    const marginX = clamp(r4(w * 0.14), 5, 10);
    const spL = r4(f.minX + marginX);
    const spR = r4(f.maxX - marginX);
    const spW = r4(spR - spL);
    if (spW < 14 || h < 42) return;

    const spH = clamp(r4(Math.min(h * 0.22, w * 0.78)), 18, 44);
    const drO = clamp(r4(Math.min(h * 0.08, 18)), 7, 18);
    const spTopY = r4(f.maxY - drO);
    const spBotY = r4(spTopY - spH);
    const spMidX = r4((spL + spR) * 0.5);
    const earStep = clamp(r4(spW * 0.16), 3.0, 7.5);
    const earDrop = clamp(r4(spH * 0.34), 6.0, 14.0);
    const thumbR = clamp(r4(Math.min(spW * 0.22, 7.5)), 4.0, 7.5);
    const piece = detectPieceAtPoint(result.paths, spMidX, (spBotY + spTopY) * 0.5);

    // Left stepped retaining ear & vertical tear perf
    result.paths.push(makePerf(spL + earStep * 0.6, spBotY, spL, spBotY + earDrop, piece, { feature: 'pour-spout' }));
    result.paths.push(makePerf(spL, spBotY + earDrop, spL + earStep, spTopY - earStep, piece, { feature: 'pour-spout' }));
    result.paths.push(makePerf(spL + earStep, spTopY - earStep, spL + earStep * 1.4, spTopY, piece, { feature: 'pour-spout' }));
    // Top tear line with central inward semicircular finger-pull thumb cutout (X46 Thumb Cut)
    result.paths.push(makePerf(spL + earStep * 1.4, spTopY, spMidX - thumbR, spTopY, piece, { feature: 'pour-spout' }));
    const thumbArc = arcPts(spMidX, spTopY, thumbR, 180, 360, 8);
    result.paths.push(makePath('perf', thumbArc, { piece, part: piece, feature: 'pour-spout' }));
    result.paths.push(makePerf(spMidX + thumbR, spTopY, spR - earStep * 1.4, spTopY, piece, { feature: 'pour-spout' }));
    // Right stepped retaining ear & vertical tear perf
    result.paths.push(makePerf(spR - earStep * 1.4, spTopY, spR - earStep, spTopY - earStep, piece, { feature: 'pour-spout' }));
    result.paths.push(makePerf(spR - earStep, spTopY - earStep, spR, spBotY + earDrop, piece, { feature: 'pour-spout' }));
    result.paths.push(makePerf(spR, spBotY + earDrop, spR - earStep * 0.6, spBotY, piece, { feature: 'pour-spout' }));
    // Bottom horizontal fold/hinge score line
    result.paths.push(makePerf(spL + earStep * 0.6, spBotY, spR - earStep * 0.6, spBotY, piece, { feature: 'pour-spout' }));
  }

  // =========================================================================
  // HELPER: Universal Local Frame & ECMA Group C Polygonal Closure Builders
  // =========================================================================

  /**
   * Builds a CCW local coordinate mapper on an outline edge from P1 to P2.
   * lx runs 0..L from P1 toward P2; ly > 0 points OUTWARD (right of CCW vector P1->P2).
   */
  function makeEdgeFrame(P1, P2) {
    const dx = P2.x - P1.x;
    const dy = P2.y - P1.y;
    const L = Math.hypot(dx, dy);
    const ux = dx / (L || 1);
    const uy = dy / (L || 1);
    const nx = uy;
    const ny = -ux;
    return {
      L,
      map: (lx, ly) => pt(P1.x + lx * ux + ly * nx, P1.y + lx * uy + ly * ny),
    };
  }

  /**
   * Builds a beveled trapezoidal dust flap along edge P1->P2 (CCW traversal from P1 to P2).
   * Returns { pts (excluding P1 and P2), crease: [P1, P2] }.
   */
  function buildBeveledDustFlap(P1, P2, depth, bevelL, bevelR, relief) {
    const fr = makeEdgeFrame(P1, P2);
    const L = fr.L;
    const rl = clamp(relief ?? 1.5, 0.5, Math.min(3.5, L * 0.08));
    const h = Math.max(6, depth);
    const bL = clamp(bevelL, rl + 1.5, L * 0.44);
    const bR = clamp(bevelR, rl + 1.5, L * 0.44);
    const pts = [
      fr.map(rl, 0),
      fr.map(rl, Math.min(h * 0.22, 4.5)),
      fr.map(bL, h),
      fr.map(L - bR, h),
      fr.map(L - rl, Math.min(h * 0.22, 4.5)),
      fr.map(L - rl, 0),
    ];
    return { pts, creaseStart: fr.map(rl, 0), creaseEnd: fr.map(L - rl, 0) };
  }

  /**
   * Builds a rounded ECMA tuck-in tongue along edge T1->T2 (CCW traversal T1 -> tongue -> T2).
   * Matches EngView TEH, TER, and slight hinge relief / bevel.
   */
  function buildTuckTongueOnEdge(T1, T2, teh, bevelSide) {
    const fr = makeEdgeFrame(T1, T2);
    const L = fr.L;
    const h = clamp(teh, 8, Math.max(8, Math.min(24, L * 0.42)));
    const rl = clamp(bevelSide ?? 1.2, 0.6, Math.min(3.0, L * 0.06));
    const r = clamp(h * 0.58, 3.5, Math.min(h * 0.85, (L - 2 * rl) * 0.36));
    const taper = clamp(h * 0.14, 1.0, Math.min(3.5, (L - 2 * rl - 2 * r) * 0.3));
    const xL = rl + taper;
    const xR = L - rl - taper;
    const leftArc = [];
    const rightArc = [];
    const steps = 6;
    // Left rounded corner centered at (xL + r, h - r), angle 180° -> 90°
    for (let i = 0; i <= steps; i++) {
      const a = Math.PI - (Math.PI * 0.5 * i) / steps;
      leftArc.push(fr.map(xL + r + r * Math.cos(a), h - r + r * Math.sin(a)));
    }
    // Right rounded corner centered at (xR - r, h - r), angle 90° -> 0°
    for (let i = 0; i <= steps; i++) {
      const a = Math.PI * 0.5 - (Math.PI * 0.5 * i) / steps;
      rightArc.push(fr.map(xR - r + r * Math.cos(a), h - r + r * Math.sin(a)));
    }
    const pts = [
      fr.map(rl, 0),
      ...leftArc,
      ...rightArc,
      fr.map(L - rl, 0),
    ];
    return { pts, creaseStart: fr.map(rl, 0), creaseEnd: fr.map(L - rl, 0) };
  }

  /**
   * Builds an exact ECMA rectangular or regular N-gon tuck-in lid on edge P1->P2.
   * For N=4 rectangular lids, pass rectDepth > 0 (width = |P2-P1|, depth = rectDepth).
   * For N=6 EVF16107 elongated hexagons, pass customLocalVerts (array of [lx, ly] from V[0]=(0,0) to V[1]=(L,0)).
   * Returns { outlinePts (between P1 and P2), creases: [{p1, p2, angleDeg}] }.
   */
  function buildPolygonalTuckLid(P1, P2, N, opts) {
    const fr = makeEdgeFrame(P1, P2);
    const L = fr.L;
    const d = (opts && opts.d) || 0.5;
    const teh = (opts && opts.teh) || clamp(L * 0.28, 10, 18);
    const lidFoldDeg = (opts && opts.lidFoldDeg) || 90;
    const tongueFoldDeg = (opts && opts.tongueFoldDeg) || 90;
    const rl = clamp(Math.max(1.2, d * 1.5), 1.0, Math.min(2.5, L * 0.05));

    // Build CCW local polygon vertices V[0..N-1] with V[0]=(0,0), V[1]=(L,0), interior in ly > 0
    let V;
    if (opts && Array.isArray(opts.customLocalVerts) && opts.customLocalVerts.length >= 3) {
      V = opts.customLocalVerts.map(([lx, ly]) => ({ lx, ly }));
    } else if (N === 4 && opts && opts.rectDepth > 0) {
      const dep = Math.max(12, opts.rectDepth - d);
      V = [
        { lx: 0, ly: 0 },
        { lx: L, ly: 0 },
        { lx: L, ly: dep },
        { lx: 0, ly: dep },
      ];
    } else {
      // Exact regular N-gon with side length L (slightly inset by 0.5*d on free vertices for crisp fit)
      const ext = (Math.PI * 2) / N;
      V = [{ lx: 0, ly: 0 }, { lx: L, ly: 0 }];
      let x = L;
      let y = 0;
      let ang = 0;
      for (let i = 2; i < N; i++) {
        ang += ext;
        x += L * Math.cos(ang);
        y += L * Math.sin(ang);
        V.push({ lx: x, ly: y });
      }
      // Subtle board-caliper clearance shrink toward polygon centroid on free vertices (i=2..N-1)
      let cx = 0;
      let cy = 0;
      for (const v of V) {
        cx += v.lx;
        cy += v.ly;
      }
      cx /= N;
      cy /= N;
      const shrink = clamp(d * 0.65, 0.25, 1.5);
      for (let i = 2; i < N; i++) {
        const dx = V[i].lx - cx;
        const dy = V[i].ly - cy;
        const dist = Math.hypot(dx, dy) || 1;
        V[i].lx -= (dx / dist) * shrink;
        V[i].ly -= (dy / dist) * shrink;
      }
    }

    // Traversal around free polygon edges from V[0] -> V[N-1] -> V[N-2] -> ... -> V[2] -> V[1]
    const ring = [];
    ring.push({ lx: rl, ly: 0 });
    for (let i = N - 1; i >= 2; i--) ring.push(V[i]);
    ring.push({ lx: L - rl, ly: 0 });

    // Pick opposite edge in `ring` for the tuck-in tongue:
    // ring has N+1 points: idx 0 = V[0], idx 1 = V[N-1], ..., idx k = V[N-k], ..., idx N-1 = V[1]
    // For even N (4->edge 1-2, 6->edge 2-3, 8->edge 3-4): exact parallel opposite edge is idx = N/2 - 1 -> N/2!
    // For odd N (3->edge 1-2, 5->edge 2-3, 7->edge 3-4): top slanted opposite edge is idx = Math.floor(N/2) -> +1!
    const tEdgeIdx = N % 2 === 0 ? N / 2 - 1 : Math.floor(N / 2);

    const worldRing = ring.map((v) => fr.map(v.lx, v.ly));
    const outlinePts = [];
    const creases = [
      { p1: worldRing[0], p2: worldRing[worldRing.length - 1], angleDeg: lidFoldDeg },
    ];

    for (let i = 0; i < worldRing.length; i++) {
      outlinePts.push(worldRing[i]);
      if (i === tEdgeIdx && i + 1 < worldRing.length) {
        const T1 = worldRing[i];
        const T2 = worldRing[i + 1];
        const tongue = buildTuckTongueOnEdge(T1, T2, teh, rl);
        for (const tp of tongue.pts) outlinePts.push(tp);
        creases.push({ p1: tongue.creaseStart, p2: tongue.creaseEnd, angleDeg: tongueFoldDeg });
      }
    }

    return { outlinePts, creases };
  }

  /**
   * Builds an authentic ECMA C10.x0.90.90 Rosette interlocking petal on edge P1->P2.
   * Petal height matches polygon inradius LFH = L / (2 * tan(π/N)), with angled lock shoulder.
   */
  function buildRosettePetal(P1, P2, N) {
    const fr = makeEdgeFrame(P1, P2);
    const L = fr.L;
    const rl = clamp(L * 0.04, 1.2, 2.5);
    const inR = L / (2 * Math.tan(Math.PI / N));
    const lfh = clamp(inR * 0.96, L * 0.35, L * 1.45);
    const peakH = r4(lfh * 1.12);
    const shH = r4(lfh * 0.56);
    const hookX = r4(L * 0.68);
    const pts = [
      fr.map(rl, 0),
      fr.map(L * 0.42, peakH),
      fr.map(L * 0.56, peakH),
      fr.map(hookX, shH),
      fr.map(L - rl * 1.6, shH),
      fr.map(L - rl, 0),
    ];
    return { pts, creaseStart: fr.map(rl, 0), creaseEnd: fr.map(L - rl, 0) };
  }

  // =========================================================================
  // HELPER: Standard 4-Panel Tube Blank Params
  // =========================================================================
  function getTubeParams(params) {
    const A = Math.max(25, Number(params.A) || 80);
    const B = Math.max(18, Number(params.B) || 40);
    const H = Math.max(30, Number(params.H) || 120);
    const d = clamp(Number(params.d) || 0.5, 0.25, 6.0);
    const isCorr = !!params.isCorrugated || d >= 1.5;
    const defaultGL = isCorr
      ? Math.max(20, Math.round(d * 8 + 14))
      : clamp(Math.round(Math.min(18, Math.max(10, B * 0.28))), 10, 20);
    const GL = Number.isFinite(Number(params.GL)) && Number(params.GL) >= 6 ? Number(params.GL) : defaultGL;
    const B2 = Math.max(12, r4(B - d));
    const x0 = 0;
    const x1 = GL;
    const x2 = x1 + A;
    const x3 = x2 + B;
    const x4 = x3 + A;
    const x5 = x4 + B2;
    return { A, B, B2, H, d, isCorr, GL, xs: [x0, x1, x2, x3, x4, x5] };
  }

  // =========================================================================
  // TEMPLATE 1: ngon-body (ECMA C10 / EVF16107 Hexagonal & N-Gon Prism Carton)
  // Calibrated 1:1 to Official EngView 21.00 ECMA Group C:
  //   - C10.10.20.20 (3-sided), C10.30.20.20 (5-sided), C10.40.20.20 (6-sided),
  //     C10.50.10.10 (8-sided) Tuck-In Flap Closure
  //   - C10.x0.90.90 Self-Locking Rosette Closure
  //   - C10.x0.01.01 / EVF16107 Open-Ended Prism Body (incl. elongated DxPT hexagon)
  // =========================================================================
  function buildNgonBody(params) {
    const A = Math.max(30, Number(params.A) || 120);
    const B = Math.max(24, Number(params.B) || 104);
    const H = Math.max(20, Number(params.H) || 150);
    const d = clamp(Number(params.d) || 0.5, 0.25, 6.0);
    const isCorr = !!params.isCorrugated || d >= 1.5;
    const sides = clamp(Math.round(Number(params.ngonSides ?? params.sides ?? 6)), 3, 10);
    const closure =
      params.ngonClosure === 'open' || params.ngonClosure === 'rosette' || params.ngonClosure === 'tuck-end'
        ? params.ngonClosure
        : 'tuck-end';
    const tuckStyle = params.tuckStyle === 'straight' ? 'straight' : 'reverse';
    const GL = Number.isFinite(Number(params.GL)) && Number(params.GL) >= 6 ? Number(params.GL) : isCorr ? 25 : 14;
    const GLA = clamp(Number(params.GLA ?? 70), 30, 88);
    const GLA1 = clamp(Number(params.GLA1 ?? 70), 30, 88);
    const topFlap = closure === 'open' ? Math.max(0, Number(params.ngonEndFlap ?? 0)) : 0;
    const botFlap = closure === 'open' ? Math.max(0, Number(params.ngonOtherEndFlap ?? 0)) : 0;

    const widths = [];
    const foldAngles = [];
    let isHexEVF = false;
    let customHexVerts = null;

    const rawDxPT = Number(params.ngonDxPT);
    if (sides === 6 && Number.isFinite(rawDxPT) && rawDxPT > 0 && rawDxPT * 2 < A - 6) {
      isHexEVF = true;
      const halfB = B * 0.5;
      const verts = [
        [0, halfB],
        [rawDxPT, B],
        [A - rawDxPT, B],
        [A, halfB],
        [A - rawDxPT, 0],
        [rawDxPT, 0],
      ];
      for (let i = 0; i < 6; i++) {
        const p0 = verts[i];
        const p1 = verts[(i + 1) % 6];
        const p2 = verts[(i + 2) % 6];
        widths.push(r4(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])));
        let ang = (Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) - Math.atan2(p2[1] - p1[1], p2[0] - p1[0])) * (180 / Math.PI);
        while (ang < 0) ang += 360;
        while (ang >= 360) ang -= 360;
        foldAngles.push(r4(ang));
      }
      // Build local polygon verts attached to long flat side (edge 1->2, length A - 2*DxPT)
      const flatW = A - 2 * rawDxPT;
      customHexVerts = [
        [0, 0],
        [flatW, 0],
        [flatW + rawDxPT, halfB],
        [flatW, B],
        [0, B],
        [-rawDxPT, halfB],
      ];
    } else {
      // Exact EngView C10.40.20.20: B = inscribed circle diameter (ICD), side = ICD * tan(π/N)
      const flatD = Math.max(24, B);
      const sideW = r4(flatD * Math.tan(Math.PI / sides));
      const extAng = r4(360 / sides);
      for (let i = 0; i < sides; i++) {
        widths.push(sideW);
        foldAngles.push(extAng);
      }
    }

    // Panel X coordinates: xArr[i]..xArr[i+1] is Panel i (0..sides-1)
    const xArr = [GL];
    for (let i = 0; i < sides; i++) xArr.push(r4(xArr[i] + widths[i]));
    const totalW = xArr[sides];
    const yBody0 = botFlap;
    const yBody1 = botFlap + H;

    const bevelTop = Math.min(H * 0.28, GL / Math.tan((GLA * Math.PI) / 180));
    const bevelBot = Math.min(H * 0.28, GL / Math.tan((GLA1 * Math.PI) / 180));

    // Determine EngView C10 lid & dust-flap panel assignments (guaranteed zero 2D overhang collision!)
    const getLidAndDust = (isBottom) => {
      if (isHexEVF) {
        // Long flat panels are index 1 (top) and index 4 (bottom)
        const lidIdx = isBottom && tuckStyle === 'reverse' ? 4 : 1;
        const dustSet = new Set(lidIdx === 1 ? [3, 5] : [0, 2]);
        return { lidIdx, dustSet };
      }
      if (sides === 3) {
        // ECMA C10.10.20.20: tuck tongue faces Panel 2 on bottom (CCW L->R) & Panel 0 on top (CCW R->L);
        // leave the tuck-receiving wall open and put the beveled dust flap on the opposite wall!
        const lidIdx = 1;
        const dustSet = new Set(isBottom ? [0] : [2]);
        return { lidIdx, dustSet };
      }
      if (sides === 4) {
        const lidIdx = isBottom && tuckStyle === 'reverse' ? 3 : 1;
        const dustSet = new Set(lidIdx === 1 ? [0, 2] : [0, 2]);
        return { lidIdx, dustSet };
      }
      if (sides === 5) {
        const lidIdx = 2;
        const dustSet = new Set([0, 4]);
        return { lidIdx, dustSet };
      }
      if (sides === 6) {
        // Exact EngView C10.40.20.20: Top lid on panel 3 (Col 4), dust flaps on panels 1 & 5 (Col 2 & 6)!
        const lidIdx = isBottom && tuckStyle === 'reverse' ? 2 : 3;
        const dustSet = new Set(lidIdx === 3 ? [1, 5] : [0, 4]);
        return { lidIdx, dustSet };
      }
      // N = 7..10: leave overhang buffer around lidIdx
      const buf = sides >= 9 ? 2 : 1;
      const lidIdx = isBottom && tuckStyle === 'reverse' && sides >= 8 ? Math.floor(sides / 2) - 1 : Math.floor(sides / 2);
      const dustSet = new Set();
      if (lidIdx - (buf + 1) >= 0) dustSet.add(lidIdx - (buf + 1));
      if (lidIdx + (buf + 1) < sides) dustSet.add(lidIdx + (buf + 1));
      return { lidIdx, dustSet };
    };

    const botAssign = getLidAndDust(true);
    const topAssign = getLidAndDust(false);
    const extraCreases = [];
    const foldPlanByCrease = [];

    const outline = [pt(0, yBody0 + bevelBot), pt(GL, yBody0)];

    // Bottom edge (CCW left-to-right: panel 0 -> sides-1)
    if (closure === 'open') {
      if (botFlap > 0) {
        outline.push(pt(GL, 0), pt(totalW, 0), pt(totalW, yBody0));
      } else {
        outline.push(pt(totalW, yBody0));
      }
    } else if (closure === 'rosette') {
      for (let i = 0; i < sides; i++) {
        const P1 = pt(xArr[i], yBody0);
        const P2 = pt(xArr[i + 1], yBody0);
        const pet = buildRosettePetal(P1, P2, sides);
        for (const q of pet.pts) outline.push(q);
        outline.push(P2);
        extraCreases.push({ p1: pet.creaseStart, p2: pet.creaseEnd, angleDeg: 90 });
      }
    } else {
      // ECMA C10 Tuck-In Flap Closure (Bottom)
      for (let i = 0; i < sides; i++) {
        const P1 = pt(xArr[i], yBody0);
        const P2 = pt(xArr[i + 1], yBody0);
        const wI = widths[i];
        if (i === botAssign.lidIdx) {
          const teh = clamp(r4(Math.min(wI * 0.3, 18)), 10, 20);
          const lid = buildPolygonalTuckLid(P1, P2, sides, {
            d,
            teh,
            lidFoldDeg: 90,
            tongueFoldDeg: 90,
            customLocalVerts: isHexEVF ? customHexVerts : null,
          });
          for (const q of lid.outlinePts) outline.push(q);
          outline.push(P2);
          for (const c of lid.creases) extraCreases.push(c);
        } else if (botAssign.dustSet.has(i)) {
          const dfh = clamp(r4(Math.min(B * 0.44, wI * 0.78)), 14, 48);
          const bev = clamp(r4(dfh * Math.tan((18 * Math.PI) / 180)), 4, wI * 0.34);
          const df = buildBeveledDustFlap(P1, P2, dfh, bev, bev, 1.5);
          for (const q of df.pts) outline.push(q);
          outline.push(P2);
          extraCreases.push({ p1: df.creaseStart, p2: df.creaseEnd, angleDeg: 90 });
        } else {
          outline.push(P2);
        }
      }
    }

    // Right vertical edge
    outline.push(pt(totalW, yBody1));

    // Top edge (CCW right-to-left: panel sides-1 -> 0)
    if (closure === 'open') {
      if (topFlap > 0) {
        outline.push(pt(totalW, yBody1 + topFlap), pt(GL, yBody1 + topFlap), pt(GL, yBody1));
      } else {
        outline.push(pt(GL, yBody1));
      }
    } else if (closure === 'rosette') {
      for (let i = sides - 1; i >= 0; i--) {
        const P1 = pt(xArr[i + 1], yBody1);
        const P2 = pt(xArr[i], yBody1);
        const pet = buildRosettePetal(P1, P2, sides);
        for (const q of pet.pts) outline.push(q);
        outline.push(P2);
        extraCreases.push({ p1: pet.creaseStart, p2: pet.creaseEnd, angleDeg: 90 });
      }
    } else {
      // ECMA C10 Tuck-In Flap Closure (Top)
      for (let i = sides - 1; i >= 0; i--) {
        const P1 = pt(xArr[i + 1], yBody1);
        const P2 = pt(xArr[i], yBody1);
        const wI = widths[i];
        if (i === topAssign.lidIdx) {
          const teh = clamp(r4(Math.min(wI * 0.3, 18)), 10, 20);
          const lid = buildPolygonalTuckLid(P1, P2, sides, {
            d,
            teh,
            lidFoldDeg: 90,
            tongueFoldDeg: 90,
            customLocalVerts: isHexEVF ? customHexVerts : null,
          });
          for (const q of lid.outlinePts) outline.push(q);
          outline.push(P2);
          for (const c of lid.creases) extraCreases.push(c);
        } else if (topAssign.dustSet.has(i)) {
          const dfh = clamp(r4(Math.min(B * 0.44, wI * 0.78)), 14, 48);
          const bev = clamp(r4(dfh * Math.tan((18 * Math.PI) / 180)), 4, wI * 0.34);
          const df = buildBeveledDustFlap(P1, P2, dfh, bev, bev, 1.5);
          for (const q of df.pts) outline.push(q);
          outline.push(P2);
          extraCreases.push({ p1: df.creaseStart, p2: df.creaseEnd, angleDeg: 90 });
        } else {
          outline.push(P2);
        }
      }
    }

    outline.push(pt(0, yBody1 - bevelTop));
    outline.push(outline[0]);

    const paths = [makePath('cut', outline, { piece: 'body' })];

    // Vertical body creases + exact 3D fold angles
    paths.push(makeCrease(GL, yBody0, GL, yBody1, 'body'));
    foldPlanByCrease.push({ x1: GL, y1: yBody0, x2: GL, y2: yBody1, angleDeg: foldAngles[sides - 1] || 360 / sides });
    const panels = [{ index: 0, label: `GL (${GL.toFixed(1)})`, role: 'glue', x0: 0, x1: GL, width: GL }];

    for (let i = 0; i < sides; i++) {
      const cx = xArr[i];
      const nx = xArr[i + 1];
      panels.push({ index: i + 1, label: `Side ${i + 1} (${widths[i].toFixed(1)})`, role: 'side', x0: cx, x1: nx, width: widths[i] });
      if (i < sides - 1) {
        paths.push(makeCrease(nx, yBody0, nx, yBody1, 'body'));
        foldPlanByCrease.push({ x1: nx, y1: yBody0, x2: nx, y2: yBody1, angleDeg: foldAngles[i] || 360 / sides });
      }
    }

    if (closure === 'open') {
      if (botFlap > 0) paths.push(makeCrease(GL, yBody0, totalW, yBody0, 'body'));
      if (topFlap > 0) paths.push(makeCrease(GL, yBody1, totalW, yBody1, 'body'));
    } else {
      for (const c of extraCreases) {
        paths.push(makeCrease(c.p1.x, c.p1.y, c.p2.x, c.p2.y, 'body'));
        foldPlanByCrease.push({ x1: c.p1.x, y1: c.p1.y, x2: c.p2.x, y2: c.p2.y, angleDeg: c.angleDeg });
      }
    }

    makeGlueMarks(paths, 0, GL, yBody0 + bevelBot, yBody1 - bevelTop, params.showGlueMarks !== false, 'body');

    const dims = [
      dimH(0, yBody0, GL, -16, `GL ${GL.toFixed(1)}`, 'GL'),
      dimH(GL, yBody0, xArr[1], -16, `S1 ${widths[0].toFixed(1)}`),
      dimV(0, yBody0, yBody1, -18, `(H) ${H.toFixed(1)}`, 'H'),
    ];

    return {
      paths,
      panels,
      dims,
      extraResolved: {
        foldPlanByCrease,
        ngonSides: sides,
        ngonClosure: closure,
        ngonPerimeter: r4(totalW - GL),
        ngonHexMode: isHexEVF,
      },
    };
  }

  // =========================================================================
  // TEMPLATE 2: truncated-pyramid (ECMA C20 Parametric Truncated Pyramid Carton)
  // Calibrated 1:1 to Official EngView 21.00 ECMA C20:
  //   - C20.10.20.20 (3-sided), C20.20.20.20 (4-sided rectangular frustum),
  //     C20.30.20.20 (5-sided), C20.40.20.20 (6-sided), C20.50.10.10 (8-sided)
  //   - Exact rigid circular-arc fan unfolding from shared 3D virtual apex
  //   - Matching top & bottom tuck-in lids, dust flaps, tapered glue flap, and
  //     exact closed-form 3D dihedral fold angles!
  // =========================================================================
  function buildTruncatedPyramid(params) {
    const N = clamp(Math.round(Number(params.pyrSides ?? 4)), 3, 8);
    const A2 = Math.max(40, Number(params.A) || 130);
    const B2 = Math.max(36, Number(params.B) || 100);
    const H = Math.max(40, Number(params.H) || 150);
    const d = clamp(Number(params.d) || 0.5, 0.25, 4.5);
    const topRatio = clamp(Number(params.pyrTopRatio ?? 0.69), 0.45, 0.88);
    const GL = Number.isFinite(Number(params.GL)) && Number(params.GL) >= 8 ? Number(params.GL) : clamp(r4(A2 * 0.12), 12, 20);
    const tuckStyle = params.tuckStyle === 'straight' ? 'straight' : 'reverse';

    // Exact 3D frustum parameters & fan sector angles (EngView C20.20.20.20 equations!)
    const panelAngles = [];
    const baseWidths = [];
    const topWidths = [];
    let R_out, R_in, L_edge;
    let wallDihedralDeg = 90;
    let botLidFoldDeg = 90;
    let topLidFoldDeg = 90;
    let botDustFoldDeg = 90;
    let topDustFoldDeg = 90;
    const A1 = r4(A2 * topRatio);
    const B1 = r4(B2 * topRatio);

    if (N === 4) {
      // Exact EngView C20.20.20.20 Rectangular Frustum (B1 = B2 * A1 / A2)
      const dA = (A2 - A1) * 0.5;
      const dB = (B2 - B1) * 0.5;
      const hA = Math.hypot(H, dB); // EngView a1
      const hB = Math.hypot(H, dA); // EngView b1
      L_edge = Math.sqrt(H * H + dA * dA + dB * dB);
      R_out = L_edge / (1 - topRatio);
      R_in = R_out * topRatio;
      const dThetaA = 2 * Math.asin(Math.min(0.999, (A2 * 0.5) / R_out));
      const dThetaB = 2 * Math.asin(Math.min(0.999, (B2 * 0.5) / R_out));
      // Order: [Side B, Front A, Side B, Back A] (exact C20.20.20.20 layout!)
      panelAngles.push(dThetaB, dThetaA, dThetaB, dThetaA);
      baseWidths.push(B2, A2, B2, A2);
      topWidths.push(B1, A1, B1, A1);
      // Exact 3D dihedral fold angles
      const dotAB = clamp((dA * dB) / (hA * hB), -0.999, 0.999);
      wallDihedralDeg = r4((Math.acos(dotAB) * 180) / Math.PI);
      const tiltA = (Math.atan2(dB, H) * 180) / Math.PI;
      const tiltB = (Math.atan2(dA, H) * 180) / Math.PI;
      botLidFoldDeg = r4(90 + tiltA);
      topLidFoldDeg = r4(90 - tiltA);
      botDustFoldDeg = r4(90 + tiltB);
      topDustFoldDeg = r4(90 - tiltB);
    } else {
      // Regular N-sided frustum (base side = A2, top side = A1 = A2 * topRatio)
      const Rc2 = A2 / (2 * Math.sin(Math.PI / N));
      const Rc1 = Rc2 * topRatio;
      const Ri2 = A2 / (2 * Math.tan(Math.PI / N));
      const Ri1 = Ri2 * topRatio;
      const dr = Ri2 - Ri1;
      L_edge = Math.hypot(H, Rc2 - Rc1);
      R_out = L_edge / (1 - topRatio);
      R_in = R_out * topRatio;
      const dTheta = 2 * Math.asin(Math.min(0.999, (A2 * 0.5) / R_out));
      for (let i = 0; i < N; i++) {
        panelAngles.push(dTheta);
        baseWidths.push(A2);
        topWidths.push(A1);
      }
      const tiltRad = Math.atan2(dr, H);
      const tiltDeg = (tiltRad * 180) / Math.PI;
      const cT = Math.cos(tiltRad);
      const sT = Math.sin(tiltRad);
      const dotW = clamp(cT * cT * Math.cos((2 * Math.PI) / N) + sT * sT, -0.999, 0.999);
      wallDihedralDeg = r4((Math.acos(dotW) * 180) / Math.PI);
      botLidFoldDeg = r4(90 + tiltDeg);
      topLidFoldDeg = r4(90 - tiltDeg);
      botDustFoldDeg = botLidFoldDeg;
      topDustFoldDeg = topLidFoldDeg;
    }

    // Center the fan symmetrically around downward ray (-90° = -π/2) from virtual apex O = (0, R_out)
    const totalTheta = panelAngles.reduce((s, a) => s + a, 0);
    const thetas = [-Math.PI * 0.5 - totalTheta * 0.5];
    for (let i = 0; i < N; i++) thetas.push(thetas[i] + panelAngles[i]);

    const ox = 0;
    const oy = R_out;
    const polar = (r, th) => pt(ox + r * Math.cos(th), oy + r * Math.sin(th));

    // Panel vertices: botV[i] on R_out, topV[i] on R_in (i = 0..N)
    const botV = thetas.map((th) => polar(R_out, th));
    const topV = thetas.map((th) => polar(R_in, th));

    // Lid & dust-flap assignments (zero collision even on curved inner top arc!)
    const botLidIdx = N === 4 ? 1 : Math.floor(N / 2);
    const topLidIdx = N === 4 ? (tuckStyle === 'reverse' ? 3 : 1) : N === 6 && tuckStyle === 'reverse' ? 2 : Math.floor(N / 2);
    const makeDustSet = (lidIdx, isBottom) => {
      if (N === 3) return new Set(isBottom ? [0] : [2]);
      if (N === 4) return new Set([0, 2]);
      if (N === 5) return new Set([0, 4]);
      const set = new Set();
      if (lidIdx - 2 >= 0) set.add(lidIdx - 2);
      if (lidIdx + 2 < N) set.add(lidIdx + 2);
      return set;
    };
    const botDust = makeDustSet(botLidIdx, true);
    const topDust = makeDustSet(topLidIdx, false);

    // Tapered glue flap attached along left outer slant edge (topV[0] -> botV[0])
    const glFrame = makeEdgeFrame(topV[0], botV[0]);
    const glBevel = clamp(r4(GL * 0.65), 6, Math.min(18, L_edge * 0.25));
    const glTopPt = glFrame.map(glBevel, GL);
    const glBotPt = glFrame.map(L_edge - glBevel, GL);

    const outline = [glBotPt, botV[0]];
    const extraCreases = [];
    const foldPlanByCrease = [];

    // Bottom arc (CCW left-to-right: i = 0 .. N-1)
    for (let i = 0; i < N; i++) {
      const P1 = botV[i];
      const P2 = botV[i + 1];
      const wI = baseWidths[i];
      if (i === botLidIdx) {
        const teh = clamp(r4(Math.min(wI * 0.22, (N === 4 ? B2 : wI) * 0.24, 16)), 10, 18);
        const lid = buildPolygonalTuckLid(P1, P2, N, {
          d,
          teh,
          rectDepth: N === 4 ? B2 : 0,
          lidFoldDeg: botLidFoldDeg,
          tongueFoldDeg: topLidFoldDeg,
        });
        for (const q of lid.outlinePts) outline.push(q);
        outline.push(P2);
        for (const c of lid.creases) extraCreases.push(c);
      } else if (botDust.has(i)) {
        const dfh = clamp(r4(Math.min((N === 4 ? A2 : wI) * 0.44, wI * 0.68)), 14, 50);
        const bev = clamp(r4(dfh * Math.tan((16 * Math.PI) / 180)), 4, wI * 0.34);
        const df = buildBeveledDustFlap(P1, P2, dfh, bev, bev, 1.5);
        for (const q of df.pts) outline.push(q);
        outline.push(P2);
        extraCreases.push({ p1: df.creaseStart, p2: df.creaseEnd, angleDeg: botDustFoldDeg });
      } else {
        outline.push(P2);
      }
    }

    // Right slant edge up to topV[N]
    outline.push(topV[N]);

    // Top arc (CCW right-to-left: i = N-1 .. 0)
    // Extra clearance bevel on inner top flaps so converging curved arc NEVER self-intersects!
    const maxTopFanDeg = (Math.max(...panelAngles) * 180) / Math.PI;
    const topDustBevelDeg = clamp(maxTopFanDeg * 0.85 + 16, 20, 48);

    for (let i = N - 1; i >= 0; i--) {
      const P1 = topV[i + 1];
      const P2 = topV[i];
      const wI = topWidths[i];
      if (i === topLidIdx) {
        // Clamp rectangular/polygonal top depth safely inside inner arc R_in
        const safeDepth = N === 4 ? Math.min(B1, R_in * 0.82) : 0;
        const teh = clamp(r4(Math.min(wI * 0.22, (N === 4 ? safeDepth : wI) * 0.24, 14)), 8, 16);
        const lid = buildPolygonalTuckLid(P1, P2, N, {
          d,
          teh,
          rectDepth: safeDepth,
          lidFoldDeg: topLidFoldDeg,
          tongueFoldDeg: botLidFoldDeg,
        });
        for (const q of lid.outlinePts) outline.push(q);
        outline.push(P2);
        for (const c of lid.creases) extraCreases.push(c);
      } else if (topDust.has(i)) {
        const dfh = clamp(r4(Math.min((N === 4 ? A1 : wI) * 0.38, wI * 0.56, R_in * 0.32)), 10, 38);
        const bev = clamp(r4(dfh * Math.tan((topDustBevelDeg * Math.PI) / 180)), 4, wI * 0.38);
        const df = buildBeveledDustFlap(P1, P2, dfh, bev, bev, 1.5);
        for (const q of df.pts) outline.push(q);
        outline.push(P2);
        extraCreases.push({ p1: df.creaseStart, p2: df.creaseEnd, angleDeg: topDustFoldDeg });
      } else {
        outline.push(P2);
      }
    }

    outline.push(glTopPt, glBotPt);

    const paths = [makePath('cut', outline, { piece: 'frustum' })];

    // Glue hinge crease + all interior slant wall creases
    paths.push(makeCrease(topV[0].x, topV[0].y, botV[0].x, botV[0].y, 'frustum'));
    foldPlanByCrease.push({ x1: topV[0].x, y1: topV[0].y, x2: botV[0].x, y2: botV[0].y, angleDeg: wallDihedralDeg });
    for (let i = 1; i < N; i++) {
      paths.push(makeCrease(topV[i].x, topV[i].y, botV[i].x, botV[i].y, 'frustum'));
      foldPlanByCrease.push({ x1: topV[i].x, y1: topV[i].y, x2: botV[i].x, y2: botV[i].y, angleDeg: wallDihedralDeg });
    }

    for (const c of extraCreases) {
      paths.push(makeCrease(c.p1.x, c.p1.y, c.p2.x, c.p2.y, 'frustum'));
      foldPlanByCrease.push({ x1: c.p1.x, y1: c.p1.y, x2: c.p2.x, y2: c.p2.y, angleDeg: c.angleDeg });
    }

    // Slanted glue hatch marks along glue flap
    if (params.showGlueMarks !== false) {
      const nMarks = clamp(Math.floor(L_edge / 26), 3, 7);
      for (let i = 0; i < nMarks; i++) {
        const sPos = glBevel + 8 + ((L_edge - 2 * glBevel - 16) * i) / Math.max(1, nMarks - 1);
        paths.push({
          type: 'glueMark',
          closed: false,
          piece: 'frustum',
          part: 'frustum',
          feature: 'glueMark',
          segments: [lineSeg('glueMark', glFrame.map(sPos - 3, GL * 0.28), glFrame.map(sPos + 3, GL * 0.72))],
        });
      }
    }

    const panels = baseWidths.map((bw, i) => ({
      index: i,
      label: `Wall ${i + 1} (${bw.toFixed(0)}→${topWidths[i].toFixed(0)})`,
      role: i === botLidIdx ? 'front' : 'side',
      x0: Math.min(botV[i].x, botV[i + 1].x),
      x1: Math.max(botV[i].x, botV[i + 1].x),
      width: bw,
    }));

    const dims = [
      dimH(botV[botLidIdx].x, Math.min(botV[botLidIdx].y, botV[botLidIdx + 1].y), botV[botLidIdx + 1].x, -26, `(A2) ${A2.toFixed(1)}`, 'A'),
      dimH(topV[topLidIdx].x, Math.max(topV[topLidIdx].y, topV[topLidIdx + 1].y), topV[topLidIdx + 1].x, 22, `(A1) ${A1.toFixed(1)}`),
    ];

    return {
      paths,
      panels,
      dims,
      extraResolved: {
        foldPlanByCrease,
        pyrSides: N,
        pyrTopRatio: topRatio,
        A1,
        B1,
        wallDihedralDeg,
      },
    };
  }

  // =========================================================================
  // TEMPLATE 3: pyramid-box (ECMA C30 Parametric Pointed Pyramid Carton)
  // Calibrated 1:1 to Official EngView 21.00 ECMA C30:
  //   - C30.10.01.20 (3-sided), C30.20.20.01 (4-sided rectangular base),
  //     C30.30.01.20 (5-sided), C30.40.01.20 (6-sided), C30.50.01.10 (8-sided)
  //   - Exact rigid apex fan unfolding of N isosceles triangular side walls
  //   - Tapered side glue flap (starts below apex to prevent pinch), polygonal
  //     tuck-in base lid + beveled dust flaps, and exact 3D dihedral fold angles!
  // =========================================================================
  function buildPyramidBox(params) {
    const N = clamp(Math.round(Number(params.pyrSides ?? 4)), 3, 8);
    const A = Math.max(40, Number(params.A) || 90);
    const B = Math.max(36, Number(params.B) || 60);
    const H = Math.max(50, Number(params.H) || 150);
    const d = clamp(Number(params.d) || 0.5, 0.25, 4.0);
    const GL = Number.isFinite(Number(params.GL)) && Number(params.GL) >= 8 ? Number(params.GL) : clamp(r4(A * 0.14), 11, 18);

    const panelAngles = [];
    const baseWidths = [];
    let L_edge;
    let wallDihedralDeg = 90;
    let baseLidFoldDeg = 100;
    let baseDustFoldDeg = 100;

    if (N === 4) {
      // Exact EngView C30.20.20.01 equations: a1 = sqrt(H^2 + B^2/4), a2 = sqrt(H^2 + A^2/4)
      const a1 = Math.hypot(H, B * 0.5);
      const a2 = Math.hypot(H, A * 0.5);
      L_edge = Math.sqrt(H * H + (A * 0.5) ** 2 + (B * 0.5) ** 2);
      const dThetaA = 2 * Math.asin(Math.min(0.999, (A * 0.5) / L_edge));
      const dThetaB = 2 * Math.asin(Math.min(0.999, (B * 0.5) / L_edge));
      // Order: [Side B, Front A, Side B, Back A]
      panelAngles.push(dThetaB, dThetaA, dThetaB, dThetaA);
      baseWidths.push(B, A, B, A);
      const dotAB = clamp(((A * 0.5) * (B * 0.5)) / (a1 * a2), -0.999, 0.999);
      wallDihedralDeg = r4((Math.acos(dotAB) * 180) / Math.PI);
      baseLidFoldDeg = r4(90 + (Math.atan2(B * 0.5, H) * 180) / Math.PI);
      baseDustFoldDeg = r4(90 + (Math.atan2(A * 0.5, H) * 180) / Math.PI);
    } else {
      const Rc = A / (2 * Math.sin(Math.PI / N));
      const Ri = A / (2 * Math.tan(Math.PI / N));
      L_edge = Math.hypot(H, Rc);
      const dTheta = 2 * Math.asin(Math.min(0.999, (A * 0.5) / L_edge));
      for (let i = 0; i < N; i++) {
        panelAngles.push(dTheta);
        baseWidths.push(A);
      }
      const tiltRad = Math.atan2(Ri, H);
      const tiltDeg = (tiltRad * 180) / Math.PI;
      const cT = Math.cos(tiltRad);
      const sT = Math.sin(tiltRad);
      const dotW = clamp(cT * cT * Math.cos((2 * Math.PI) / N) + sT * sT, -0.999, 0.999);
      wallDihedralDeg = r4((Math.acos(dotW) * 180) / Math.PI);
      baseLidFoldDeg = r4(90 + tiltDeg);
      baseDustFoldDeg = baseLidFoldDeg;
    }

    const totalTheta = panelAngles.reduce((s, a) => s + a, 0);
    const thetas = [-Math.PI * 0.5 - totalTheta * 0.5];
    for (let i = 0; i < N; i++) thetas.push(thetas[i] + panelAngles[i]);

    const apex = pt(0, L_edge);
    const baseV = thetas.map((th) => pt(apex.x + L_edge * Math.cos(th), apex.y + L_edge * Math.sin(th)));

    const lidIdx = N === 4 ? 1 : Math.floor(N / 2);
    const dustSet = new Set();
    if (N === 3) {
      dustSet.add(0);
    } else if (N === 4) {
      dustSet.add(0);
      dustSet.add(2);
    } else if (N === 5) {
      dustSet.add(0);
      dustSet.add(4);
    } else {
      if (lidIdx - 2 >= 0) dustSet.add(lidIdx - 2);
      if (lidIdx + 2 < N) dustSet.add(lidIdx + 2);
    }

    // Tapered side glue flap along left edge (apex -> baseV[0]), starting cleanly below apex!
    const glFrame = makeEdgeFrame(apex, baseV[0]);
    const apexClear = clamp(r4(Math.max(12, GL * 1.15)), 12, Math.min(28, L_edge * 0.28));
    const glBevelTop = clamp(r4(GL * 0.95), 8, Math.min(20, (L_edge - apexClear) * 0.28));
    const glBevelBot = clamp(r4(GL * 0.65), 6, Math.min(16, (L_edge - apexClear) * 0.22));
    const glStartOnEdge = glFrame.map(apexClear, 0);
    const glTopOut = glFrame.map(apexClear + glBevelTop, GL);
    const glBotOut = glFrame.map(L_edge - glBevelBot, GL);

    const outline = [glBotOut, baseV[0]];
    const extraCreases = [];
    const foldPlanByCrease = [];

    // Base chords (CCW left-to-right: i = 0 .. N-1)
    for (let i = 0; i < N; i++) {
      const P1 = baseV[i];
      const P2 = baseV[i + 1];
      const wI = baseWidths[i];
      if (i === lidIdx) {
        const teh = clamp(r4(Math.min(wI * 0.22, (N === 4 ? B : wI) * 0.24, 15)), 10, 16);
        const lid = buildPolygonalTuckLid(P1, P2, N, {
          d,
          teh,
          rectDepth: N === 4 ? B : 0,
          lidFoldDeg: baseLidFoldDeg,
          tongueFoldDeg: baseLidFoldDeg,
        });
        for (const q of lid.outlinePts) outline.push(q);
        outline.push(P2);
        for (const c of lid.creases) extraCreases.push(c);
      } else if (dustSet.has(i)) {
        const dfh = clamp(r4(Math.min((N === 4 ? B : wI) * 0.52, wI * 0.66)), 14, 44);
        const bev = clamp(r4(dfh * Math.tan((16 * Math.PI) / 180)), 4, wI * 0.34);
        const df = buildBeveledDustFlap(P1, P2, dfh, bev, bev, 1.5);
        for (const q of df.pts) outline.push(q);
        outline.push(P2);
        extraCreases.push({ p1: df.creaseStart, p2: df.creaseEnd, angleDeg: baseDustFoldDeg });
      } else {
        outline.push(P2);
      }
    }

    // Close right edge back to apex, then down left edge to glue flap start
    outline.push(apex, glStartOnEdge, glTopOut, glBotOut);

    const paths = [makePath('cut', outline, { piece: 'pyramid' })];

    // Glue hinge crease (from glStartOnEdge to baseV[0]) + N-1 interior pyramid rib creases
    paths.push(makeCrease(glStartOnEdge.x, glStartOnEdge.y, baseV[0].x, baseV[0].y, 'pyramid'));
    foldPlanByCrease.push({ x1: glStartOnEdge.x, y1: glStartOnEdge.y, x2: baseV[0].x, y2: baseV[0].y, angleDeg: wallDihedralDeg });
    for (let i = 1; i < N; i++) {
      paths.push(makeCrease(apex.x, apex.y, baseV[i].x, baseV[i].y, 'pyramid'));
      foldPlanByCrease.push({ x1: apex.x, y1: apex.y, x2: baseV[i].x, y2: baseV[i].y, angleDeg: wallDihedralDeg });
    }

    for (const c of extraCreases) {
      paths.push(makeCrease(c.p1.x, c.p1.y, c.p2.x, c.p2.y, 'pyramid'));
      foldPlanByCrease.push({ x1: c.p1.x, y1: c.p1.y, x2: c.p2.x, y2: c.p2.y, angleDeg: c.angleDeg });
    }

    if (params.showGlueMarks !== false) {
      const span = L_edge - apexClear - glBevelTop - glBevelBot;
      const nMarks = clamp(Math.floor(span / 24), 3, 7);
      for (let i = 0; i < nMarks; i++) {
        const sPos = apexClear + glBevelTop + 6 + (Math.max(4, span - 12) * i) / Math.max(1, nMarks - 1);
        paths.push({
          type: 'glueMark',
          closed: false,
          piece: 'pyramid',
          part: 'pyramid',
          feature: 'glueMark',
          segments: [lineSeg('glueMark', glFrame.map(sPos - 3, GL * 0.28), glFrame.map(sPos + 3, GL * 0.72))],
        });
      }
    }

    const panels = baseWidths.map((bw, i) => ({
      index: i,
      label: `Face ${i + 1} (${bw.toFixed(0)})`,
      role: i === lidIdx ? 'front' : 'side',
      x0: Math.min(baseV[i].x, baseV[i + 1].x),
      x1: Math.max(baseV[i].x, baseV[i + 1].x),
      width: bw,
    }));

    const dims = [
      dimH(baseV[lidIdx].x, Math.min(baseV[lidIdx].y, baseV[lidIdx + 1].y), baseV[lidIdx + 1].x, -26, `(A) ${A.toFixed(1)}`, 'A'),
      dimV(apex.x, Math.min(...baseV.map((v) => v.y)), apex.y, Math.max(...baseV.map((v) => v.x)) + 20, `(L) ${L_edge.toFixed(1)}`, 'H'),
    ];

    return {
      paths,
      panels,
      dims,
      extraResolved: {
        foldPlanByCrease,
        pyrSides: N,
        slantEdge: r4(L_edge),
        wallDihedralDeg,
      },
    };
  }

  // =========================================================================
  // TEMPLATE 6: counter-display-box (FEFCO 0451 / PDQ Countertop Display + Header)
  // =========================================================================
  function buildCounterDisplayBox(params) {
    const A = Math.max(110, Number(params.A) || 240);
    const B = Math.max(90, Number(params.B) || 180);
    const H = Math.max(60, Number(params.H) || 120);
    const d = clamp(Number(params.d) || 1.5, 0.5, 4.0);

    const frontH = clamp(Number(params.displayFrontH) || Math.round(H * 0.4), 24, Math.round(H * 0.72));
    const headerH = clamp(Number(params.headerH) || Math.round(H * 0.8), 35, 220);
    const dc = r4(Math.max(2.5, d * 2.2));
    const rl = clamp(r4(Math.max(3.0, d * 2.2)), 3.0, 6.0);
    const frontIn = r4(Math.max(16, frontH - d));
    const rearIn = r4(Math.max(24, H - d));
    const tabW = clamp(r4(A * 0.24), 28, 72);
    const tabD = clamp(r4(Math.max(5.5, d * 3.5)), 5.5, 11);
    const sideTabW = clamp(r4(B * 0.22), 24, 54);
    const earW = clamp(r4(frontH * 0.75), 18, 38);
    const rearEarW = clamp(r4(H * 0.45), 22, 48);

    const yStep0 = r4(B * 0.3);
    const yStep1 = r4(B * 0.56);
    const yFrontOut = r4(-(frontH + dc + frontIn));
    const xSideOut = r4(H + dc + rearIn);
    const yBackTop = r4(B + H);
    const yHeaderTop = r4(yBackTop + headerH);
    const hdrR = clamp(r4(Math.min(headerH * 0.18, A * 0.08)), 8, 22);
    const midX = r4(A * 0.5);
    const rearMidY = r4((yStep1 + B) * 0.5);

    const hdrTopRight = arcPts(A - rl - hdrR, yHeaderTop - hdrR, hdrR, 0, 90, 5);
    const hdrTopLeft = arcPts(rl + hdrR, yHeaderTop - hdrR, hdrR, 90, 180, 5);

    const outline = [
      pt(rl, -frontH),
      pt(rl, -(frontH + dc)),
      pt(rl + 3, yFrontOut),
      pt(midX - tabW * 0.5, yFrontOut),
      pt(midX - tabW * 0.38, yFrontOut - tabD),
      pt(midX + tabW * 0.38, yFrontOut - tabD),
      pt(midX + tabW * 0.5, yFrontOut),
      pt(A - rl - 3, yFrontOut),
      pt(A - rl, -(frontH + dc)),
      pt(A - rl, -frontH),
      pt(A, -frontH + rl),
      pt(A, -earW),
      pt(A + frontH - rl, -earW),
      pt(A + frontH, 0),
      pt(A + frontH, yStep0),
      pt(A + H, yStep1),
      pt(A + H + dc, yStep1),
      pt(A + xSideOut, yStep1 + rl),
      pt(A + xSideOut, rearMidY - sideTabW * 0.5),
      pt(A + xSideOut + tabD, rearMidY - sideTabW * 0.38),
      pt(A + xSideOut + tabD, rearMidY + sideTabW * 0.38),
      pt(A + xSideOut, rearMidY + sideTabW * 0.5),
      pt(A + xSideOut, B - rl),
      pt(A + H + dc, B + rl),
      pt(A + H, B + rl),
      pt(A + H - rl, B + rearEarW),
      pt(A, B + rearEarW),
      pt(A, yBackTop),
      pt(A - rl, yBackTop),
      ...hdrTopRight,
      ...hdrTopLeft,
      pt(rl, yBackTop),
      pt(0, yBackTop),
      pt(0, B + rearEarW),
      pt(-H + rl, B + rearEarW),
      pt(-H, B + rl),
      pt(-(H + dc), B + rl),
      pt(-xSideOut, B - rl),
      pt(-xSideOut, rearMidY + sideTabW * 0.5),
      pt(-(xSideOut + tabD), rearMidY + sideTabW * 0.38),
      pt(-(xSideOut + tabD), rearMidY - sideTabW * 0.38),
      pt(-xSideOut, rearMidY - sideTabW * 0.5),
      pt(-xSideOut, yStep1 + rl),
      pt(-(H + dc), yStep1),
      pt(-H, yStep1),
      pt(-frontH, yStep0),
      pt(-frontH, 0),
      pt(-frontH + rl, -earW),
      pt(0, -earW),
      pt(0, -frontH + rl),
      pt(rl, -frontH),
    ];

    const paths = [makePath('cut', outline, { piece: 'display' })];

    paths.push(makeCrease(0, 0, A, 0, 'display'));
    paths.push(makeCrease(A, 0, A, B, 'display'));
    paths.push(makeCrease(A, B, 0, B, 'display'));
    paths.push(makeCrease(0, B, 0, 0, 'display'));

    paths.push(makeCrease(-frontH, 0, 0, 0, 'display'));
    paths.push(makeCrease(A, 0, A + frontH, 0, 'display'));
    paths.push(makeCrease(-H, B, 0, B, 'display'));
    paths.push(makeCrease(A, B, A + H, B, 'display'));

    paths.push(makeCrease(rl, -frontH, A - rl, -frontH, 'display'));
    paths.push(makeCrease(rl, -(frontH + dc), A - rl, -(frontH + dc), 'display'));

    paths.push(makeCrease(-H, yStep1, -H, B + rl, 'display'));
    paths.push(makeCrease(-(H + dc), yStep1, -(H + dc), B + rl, 'display'));
    paths.push(makeCrease(A + H, yStep1, A + H, B + rl, 'display'));
    paths.push(makeCrease(A + H + dc, yStep1, A + H + dc, B + rl, 'display'));

    paths.push(makeCrease(rl, yBackTop, A - rl, yBackTop, 'display'));

    const slotT = clamp(r4(Math.max(3.0, d * 2.2 + 1.0)), 3.0, 6.0);
    const fSlotW = r4(tabW + 2.0);
    const sSlotW = r4(sideTabW + 2.0);
    paths.push(makePath('cut', makeRoundedRectPts(midX - fSlotW * 0.5, 4.0, fSlotW, slotT, 1.4, 4), { piece: 'display', feature: 'lock-slot' }));
    paths.push(makePath('cut', makeRoundedRectPts(4.0, rearMidY - sSlotW * 0.5, slotT, sSlotW, 1.4, 4), { piece: 'display', feature: 'lock-slot' }));
    paths.push(makePath('cut', makeRoundedRectPts(A - 4.0 - slotT, rearMidY - sSlotW * 0.5, slotT, sSlotW, 1.4, 4), { piece: 'display', feature: 'lock-slot' }));

    const panels = [
      { index: 0, label: `Display Base (${A.toFixed(0)}×${B.toFixed(0)})`, role: 'base', x0: 0, x1: A, width: A },
      { index: 1, label: `Back + POS Header (${headerH.toFixed(0)})`, role: 'back', x0: 0, x1: A, width: A },
    ];
    const dims = [
      dimH(0, 0, A, yFrontOut - tabD - 16, `(A) ${A.toFixed(1)}`, 'A'),
      dimV(0, 0, B, -(xSideOut + tabD) - 16, `(B) ${B.toFixed(1)}`, 'B'),
      dimV(A, B, yBackTop, xSideOut + tabD + 16, `(H) ${H.toFixed(1)}`, 'H'),
    ];
    return { paths, panels, dims };
  }

  // =========================================================================
  // TEMPLATE 8: pizza-box-0426 (FEFCO 0426 / 24122332 Beveled-Corner Hinged Pizza Box)
  // Authentic international FEFCO 0426 standard:
  //   - Hexagonal base floor with true 45° beveled front corners & 45° corner walls
  //   - Single-piece rear hinge spine with optional steam vent holes (`showVentHoles`)
  //   - Matching 45° beveled hinged lid with tapered dust wings, front tuck flap,
  //     and optional front thumb notch (`showThumbNotch`)
  // =========================================================================
  function buildPizzaBox0426(params) {
    const A = Math.max(120, Number(params.A) || 260);
    const B = Math.max(120, Number(params.B) || 260);
    const H = Math.max(24, Number(params.H) || 45);
    const d = clamp(Number(params.d) || 1.5, 0.5, 4.5);

    const ch = clamp(r4(Math.min(A, B) * 0.14), 18, 48);
    const invS2 = Math.SQRT1_2;
    const hDiag = r4(H * invS2);
    const bTaper = clamp(r4(d * 1.6), 2.0, 4.0);
    const bTaperD = r4(bTaper * invS2);
    const rl = clamp(r4(Math.max(3.0, d * 2.2)), 3.0, 5.5);

    const earH = clamp(r4(H - rl - 4.0), 16, 48);
    const yLid0 = r4(B + H);
    const yLid1 = r4(yLid0 + B);
    const lidW = r4(Math.max(18, H - d));
    const wingTaper = clamp(r4(lidW * 0.36), 8, 22);
    const tuckH = r4(Math.max(20, H - d));
    const tuckTaper = clamp(r4(tuckH * 0.24), 6, 14);
    const midX = r4(A * 0.5);

    // Optional semicircular thumb notch on the front lid tuck flap
    const wantThumb = params.showThumbNotch !== false;
    const thumbR = clamp(r4(Math.min((A - 2 * ch) * 0.08, tuckH * 0.36)), 7, 13);
    const topTuckEdge = wantThumb
      ? [pt(midX + thumbR, yLid1 + tuckH), ...arcPts(midX, yLid1 + tuckH, thumbR, 0, -180, 10).slice(1)]
      : [];

    const outline = [
      // Front wall (between 45° beveled front floor corners)
      pt(ch, 0),
      pt(ch + bTaper, -H),
      pt(A - ch - bTaper, -H),
      pt(A - ch, 0),
      // Bottom-Right 45° beveled corner wall (diverges cleanly 45° from Front & Right walls!)
      pt(A - ch + hDiag - bTaperD, -hDiag + bTaperD),
      pt(A + hDiag - bTaperD, ch - hDiag - bTaperD),
      pt(A, ch),
      // Right Base Side Wall + Rear Corner Tuck Ear
      pt(A + H, ch + bTaper),
      pt(A + H, B),
      pt(A + H - rl, B + earH),
      pt(A + rl, B + earH),
      pt(A, B),
      // Rear Spine Right Edge up to Lid Hinge
      pt(A, yLid0),
      // Right Lid Tapered Side Wing (starts at yLid0 + rl, safely above rear corner ear!)
      pt(A, yLid0 + rl),
      pt(A + lidW, yLid0 + rl + 4),
      pt(A + lidW, yLid1 - ch - wingTaper),
      pt(A, yLid1 - ch),
      // Front-Right 45° Beveled Lid Edge
      pt(A - ch, yLid1),
      // Front Lid Tuck Flap (with optional semicircular thumb notch)
      pt(A - ch - tuckTaper, yLid1 + tuckH),
      ...topTuckEdge,
      pt(ch + tuckTaper, yLid1 + tuckH),
      pt(ch, yLid1),
      // Front-Left 45° Beveled Lid Edge
      pt(0, yLid1 - ch),
      // Left Lid Tapered Side Wing
      pt(-lidW, yLid1 - ch - wingTaper),
      pt(-lidW, yLid0 + rl + 4),
      pt(0, yLid0 + rl),
      pt(0, yLid0),
      // Rear Spine Left Edge back to Base Rear Corner
      pt(0, B),
      // Left Rear Corner Tuck Ear + Left Base Side Wall
      pt(-rl, B + earH),
      pt(-H + rl, B + earH),
      pt(-H, B),
      pt(-H, ch + bTaper),
      pt(0, ch),
      // Bottom-Left 45° beveled corner wall
      pt(-hDiag + bTaperD, ch - hDiag - bTaperD),
      pt(ch - hDiag + bTaperD, -hDiag + bTaperD),
      pt(ch, 0),
    ];

    const paths = [makePath('cut', outline, { piece: 'pizza' })];

    // Hexagonal Base Floor 6 fold creases
    paths.push(makeCrease(ch, 0, A - ch, 0, 'pizza'));
    paths.push(makeCrease(A - ch, 0, A, ch, 'pizza'));
    paths.push(makeCrease(A, ch, A, B, 'pizza'));
    paths.push(makeCrease(A, B, 0, B, 'pizza'));
    paths.push(makeCrease(0, B, 0, ch, 'pizza'));
    paths.push(makeCrease(0, ch, ch, 0, 'pizza'));

    // Rear corner ear hinge creases
    paths.push(makeCrease(-H, B, 0, B, 'pizza'));
    paths.push(makeCrease(A, B, A + H, B, 'pizza'));

    // Spine-to-Lid hinge crease
    paths.push(makeCrease(0, yLid0, A, yLid0, 'pizza'));

    // Lid Side Wing creases + Lid Front Tuck crease
    paths.push(makeCrease(0, yLid0 + rl, 0, yLid1 - ch, 'pizza'));
    paths.push(makeCrease(A, yLid0 + rl, A, yLid1 - ch, 'pizza'));
    paths.push(makeCrease(ch, yLid1, A - ch, yLid1, 'pizza'));

    // Optional pair of rear spine steam vent holes (classic FEFCO 0426 pizza ventilation)
    if (params.showVentHoles !== false) {
      const ventR = clamp(r4(Math.min(H * 0.17, 8)), 4.5, 8.5);
      const ventY = r4(B + H * 0.5);
      for (const vx of [r4(A * 0.25), r4(A * 0.75)]) {
        paths.push(makePath('cut', makeCirclePts(vx, ventY, ventR, 14), { piece: 'pizza', feature: 'vent-hole' }));
      }
    }

    const panels = [
      { index: 0, label: `Beveled Base (${A.toFixed(0)}×${B.toFixed(0)})`, role: 'base', x0: 0, x1: A, width: A },
      { index: 1, label: `Rear Spine (${H.toFixed(0)})`, role: 'back', x0: 0, x1: A, width: A },
      { index: 2, label: `Beveled Lid (${A.toFixed(0)}×${B.toFixed(0)})`, role: 'lid', x0: 0, x1: A, width: A },
    ];
    const dims = [
      dimH(0, 0, A, -H - 16, `(A) ${A.toFixed(1)}`, 'A'),
      dimV(0, 0, B, -H - 18, `(B) ${B.toFixed(1)}`, 'B'),
      dimV(A, B, yLid0, lidW + 18, `(H) ${H.toFixed(1)}`, 'H'),
    ];
    return { paths, panels, dims };
  }

  // =========================================================================
  // TEMPLATE 9: pillow-box (ECMA F / EVF50101 Curved Pillow Gift Box)
  // Authentic EngView EVF50101 / ECMA F Pillow Box:
  //   - Exact circular convex crescent end cuts + exact mirrored concave crescent fold creases
  //   - Tapered side glue seam with glue hatch marks
  //   - Optional semicircular thumb-pull notches on Back crescent flaps (`showThumbNotch`)
  // =========================================================================
  function buildPillowBox(params) {
    const A = Math.max(60, Number(params.A) || 140); // Pillow length (body height along Y)
    const B = Math.max(40, Number(params.B) || 90);  // Flat panel width
    const H = Math.max(16, Number(params.H) || 32);  // Folded pillow cushion thickness
    const GL = Number.isFinite(Number(params.GL)) && Number(params.GL) >= 8 ? Number(params.GL) : clamp(r4(B * 0.16), 12, 20);
    const gBevel = clamp(r4(GL * 0.45), 4, 10);

    // Crescent arc sagitta & exact circular radius R
    const sag = clamp(r4(H * 0.48), 8, Math.min(B * 0.32, A * 0.24));
    const R = (B * B * 0.25 + sag * sag) / (2 * sag);
    const thetaDeg = (Math.asin(Math.min(0.999, (B * 0.5) / R)) * 180) / Math.PI;
    const x0 = 0;
    const x1 = GL;
    const x2 = r4(GL + B);
    const x3 = r4(GL + 2 * B);
    const cx1 = r4((x1 + x2) * 0.5);
    const cx2 = r4((x2 + x3) * 0.5);

    const wantThumb = params.showThumbNotch !== false;
    const thumbR = clamp(r4(Math.min(B * 0.09, sag * 0.55)), 5.5, 10.5);

    // Helper: build outward bottom crescent on [xL..xR] (optionally spliced with center thumb notch)
    function bottomCutArc(cx, withThumb) {
      const cy = R - sag;
      if (!withThumb) return arcPts(cx, cy, R, 270 - thetaDeg, 270 + thetaDeg, 18);
      const dt = (Math.asin(Math.min(0.85, thumbR / R)) * 180) / Math.PI;
      const leftArc = arcPts(cx, cy, R, 270 - thetaDeg, 270 - dt, 8);
      const rightArc = arcPts(cx, cy, R, 270 + dt, 270 + thetaDeg, 8);
      const pL = leftArc[leftArc.length - 1];
      const pR = rightArc[0];
      const ncX = (pL.x + pR.x) * 0.5;
      const ncY = (pL.y + pR.y) * 0.5;
      const nr = Math.hypot(pR.x - pL.x, pR.y - pL.y) * 0.5;
      const notch = arcPts(ncX, ncY, nr, 180, 0, 8);
      return [...leftArc, ...notch.slice(1, -1), ...rightArc];
    }

    // Helper: build outward top crescent from xR -> xL (CCW outline)
    function topCutArc(cx, withThumb) {
      const cy = A - (R - sag);
      if (!withThumb) return arcPts(cx, cy, R, 90 - thetaDeg, 90 + thetaDeg, 18);
      const dt = (Math.asin(Math.min(0.85, thumbR / R)) * 180) / Math.PI;
      const rightArc = arcPts(cx, cy, R, 90 - thetaDeg, 90 - dt, 8);
      const leftArc = arcPts(cx, cy, R, 90 + dt, 90 + thetaDeg, 8);
      const pR = rightArc[rightArc.length - 1];
      const pL = leftArc[0];
      const ncX = (pL.x + pR.x) * 0.5;
      const ncY = (pL.y + pR.y) * 0.5;
      const nr = Math.hypot(pR.x - pL.x, pR.y - pL.y) * 0.5;
      const notch = arcPts(ncX, ncY, nr, 0, -180, 8);
      return [...rightArc, ...notch.slice(1, -1), ...leftArc];
    }

    const bot1 = bottomCutArc(cx1, false);
    const bot2 = bottomCutArc(cx2, wantThumb);
    const top2 = topCutArc(cx2, wantThumb);
    const top1 = topCutArc(cx1, false);

    // Ensure exact shared corner vertices at (x1,0), (x2,0), (x3,0), (x3,A), (x2,A), (x1,A)
    bot1[0] = pt(x1, 0);
    bot1[bot1.length - 1] = pt(x2, 0);
    bot2[0] = pt(x2, 0);
    bot2[bot2.length - 1] = pt(x3, 0);
    top2[0] = pt(x3, A);
    top2[top2.length - 1] = pt(x2, A);
    top1[0] = pt(x2, A);
    top1[top1.length - 1] = pt(x1, A);

    const outline = [
      pt(x0, gBevel),
      ...bot1,
      ...bot2.slice(1),
      ...top2,
      ...top1.slice(1),
      pt(x0, A - gBevel),
      pt(x0, gBevel),
    ];

    const paths = [makePath('cut', outline, { piece: 'pillow' })];

    // Vertical main creases (exact corner touch = 0.0000 mm)
    paths.push(makeCrease(x1, 0, x1, A, 'pillow'));
    paths.push(makeCrease(x2, 0, x2, A, 'pillow'));

    // 4 mirrored inward concave crescent fold creases (endpoints pinned to exact corner vertices!)
    for (const [xL, cx, xR] of [
      [x1, cx1, x2],
      [x2, cx2, x3],
    ]) {
      const cBot = arcPts(cx, -(R - sag), R, 90 + thetaDeg, 90 - thetaDeg, 16);
      cBot[0] = pt(xL, 0);
      cBot[cBot.length - 1] = pt(xR, 0);
      paths.push(makePath('crease', cBot, { piece: 'pillow' }));

      const cTop = arcPts(cx, A + (R - sag), R, 270 - thetaDeg, 270 + thetaDeg, 16);
      cTop[0] = pt(xL, A);
      cTop[cTop.length - 1] = pt(xR, A);
      paths.push(makePath('crease', cTop, { piece: 'pillow' }));
    }

    makeGlueMarks(paths, x0, x1, gBevel, A - gBevel, params.showGlueMarks !== false, 'pillow');

    const panels = [
      { index: 0, label: `GL (${GL.toFixed(1)})`, role: 'glue', x0, x1, width: GL },
      { index: 1, label: `Front Pillow (${B.toFixed(0)}×${A.toFixed(0)})`, role: 'face', x0: x1, x1: x2, width: B },
      { index: 2, label: `Back Pillow (${B.toFixed(0)}×${A.toFixed(0)})`, role: 'back', x0: x2, x1: x3, width: B },
    ];
    const dims = [
      dimH(x1, 0, x2, -sag - 14, `(B) ${B.toFixed(1)}`, 'B'),
      dimV(x1, 0, A, -GL - 16, `(A) ${A.toFixed(1)}`, 'A'),
    ];
    return { paths, panels, dims };
  }

  // =========================================================================
  // CATALOG METADATA & REGISTRY DISPATCH (11 Truly Unique, Zero-Overlap Templates)
  // =========================================================================

  const NEW_CATALOG_ENTRIES = [
    // Retired: ngon-body (Any-Sided Body) removed from active catalog per §8 (legacy saved-project fallback preserved in registerAll)
    {
      id: 'truncated-pyramid',
      label: 'Truncated Pyramid Tapered Carton',
      shortLabel: 'Truncated Pyramid (C20)',
      standardCode: 'ECMA C20.20.20.20',
      category: 'folding-cartons',
      supportsCorrugated: true,
      filePrefix: 'TruncatedPyramidC20',
      description: 'Official ECMA C20 truncated pyramid / tapered frustum carton (3 to 8 sides: C20.10–C20.50; default 4-sided C20.20.20.20) with exact circular-arc fan unfolding, parametric top taper ratio, matching top & bottom tuck-in lids, and exact 3D dihedral folding.',
      defaultParams: {
        boxType: 'truncated-pyramid',
        A: 130,
        B: 100,
        H: 150,
        d: 0.5,
        isCorrugated: false,
        pyrSides: 4,
        pyrTopRatio: 0.69,
        tuckStyle: 'straight',
        GL: 15,
        showThumbNotch: false,
        showGlueMarks: true,
      },
    },
    {
      id: 'pyramid-box',
      label: 'Pointed Pyramid Gift Carton',
      shortLabel: 'Pyramid Box (C30)',
      standardCode: 'ECMA C30.20.20.01',
      category: 'folding-cartons',
      supportsCorrugated: false,
      filePrefix: 'PyramidBoxC30',
      description: 'Official ECMA C30 pointed pyramid carton (3 to 8 sides: C30.10–C30.50; default 4-sided C30.20.20.01) with exact rigid apex fan unfolding, tapered side glue flap, polygonal tuck-in base closure, and exact 3D dihedral folding.',
      defaultParams: {
        boxType: 'pyramid-box',
        A: 90,
        B: 60,
        H: 150,
        d: 0.5,
        isCorrugated: false,
        pyrSides: 4,
        GL: 14,
        showThumbNotch: false,
        showGlueMarks: true,
      },
    },
    {
      id: 'counter-display-box',
      label: 'Countertop POS Display Box + Header',
      shortLabel: 'POS Counter Display',
      standardCode: 'FEFCO 0451 / PDQ Display',
      category: 'corrugated-retail',
      supportsCorrugated: true,
      filePrefix: 'CounterDisplayPOS',
      description: 'FEFCO 0451 retail countertop PDQ display tray featuring a low front display wall, stepped-slope double-wall rollover sides, three floor locking tabs/slots, and an integrated rounded POS display header.',
      defaultParams: { boxType: 'counter-display-box', A: 240, B: 180, H: 120, d: 1.5, displayFrontH: 48, headerH: 95, isCorrugated: true, showGlueMarks: false },
    },
    {
      id: 'pizza-box-0426',
      label: 'Beveled-Corner Hinged Pizza Box',
      shortLabel: 'Pizza Box 0426',
      standardCode: 'FEFCO 0426',
      category: 'corrugated-retail',
      supportsCorrugated: true,
      filePrefix: 'PizzaBox0426',
      description: 'International FEFCO 0426 corrugated pizza & flat bakery box with true 45° beveled front base corners and corner walls, rear spine with steam vent holes, matching beveled hinged lid, tapered dust wings, and front tuck with thumb notch.',
      defaultParams: { boxType: 'pizza-box-0426', A: 260, B: 260, H: 45, d: 1.5, isCorrugated: true, showThumbNotch: true, showVentHoles: true, showGlueMarks: false },
    },
    {
      id: 'pillow-box',
      label: 'Curved Pillow Gift Box',
      shortLabel: 'Pillow Box',
      standardCode: 'ECMA F / EVF50101',
      category: 'folding-cartons',
      supportsCorrugated: false,
      filePrefix: 'PillowBox',
      description: 'Classic ECMA F / EngView EVF50101 curved pillow gift box with exact circular convex crescent end cuts, mirrored concave crescent fold creases, tapered side glue seam, and optional thumb-pull notches.',
      defaultParams: { boxType: 'pillow-box', A: 140, B: 90, H: 32, d: 0.5, GL: 14, isCorrugated: false, showThumbNotch: true, showGlueMarks: true },
    },
  ];

  const BUILDERS = {
    'truncated-pyramid': buildTruncatedPyramid,
    'pyramid-box': buildPyramidBox,
    'counter-display-box': buildCounterDisplayBox,
    'pizza-box-0426': buildPizzaBox0426,
    'pillow-box': buildPillowBox,
  };

  const LEGACY_BUILDERS = {
    'ngon-body': buildNgonBody,
  };

  const NEW_BOX_IDS = Object.freeze(Object.keys(BUILDERS));

  function registerAll(registry) {
    if (!registry || typeof registry.register !== 'function') return;
    for (const entry of NEW_CATALOG_ENTRIES) {
      const builder = BUILDERS[entry.id];
      const family =
        entry.category === 'folding-cartons'
          ? 'carton'
          : entry.category === 'foodservice-bags'
          ? 'food-service'
          : 'tray';
      registry.register(entry.id, { family, label: entry.label }, (ctx, params) => {
        const res = builder(params);
        for (const p of res.paths) ctx.paths.push(p);
        const out = ctx.finalizeResult(res.panels, res.dims);
        if (out && out.resolved && res.extraResolved) {
          Object.assign(out.resolved, res.extraResolved);
        }
        return out;
      });
    }
    // Silent legacy registration so older saved projects opening retired templates still render safely
    for (const [legacyId, builder] of Object.entries(LEGACY_BUILDERS)) {
      registry.register(legacyId, { family: 'carton', label: legacyId, retired: true }, (ctx, params) => {
        const res = builder(params);
        for (const p of res.paths) ctx.paths.push(p);
        const out = ctx.finalizeResult(res.panels, res.dims);
        if (out && out.resolved && res.extraResolved) {
          Object.assign(out.resolved, res.extraResolved);
        }
        return out;
      });
    }
  }

  root.__MSCAD_EXTENDED__ = {
    CORNER_NOTCH_STYLES,
    WINDOW_SKIP_TYPES,
    POUR_SPOUT_TYPES,
    NEW_CATALOG_ENTRIES,
    NEW_BOX_IDS,
    resolveCornerNotch,
    applyParametricCornerNotches,
    applyUniversalDisplayWindow,
    applyUniversalPourSpout,
    registerAll,
    builders: BUILDERS,
    legacyBuilders: LEGACY_BUILDERS,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
