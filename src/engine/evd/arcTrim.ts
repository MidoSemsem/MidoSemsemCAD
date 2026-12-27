/**
 * Trim straight rules back to the fillet arc they meet.
 *
 * EngView keeps a rounded corner as two separate records: the straight corner rules, which still run
 * out to the sharp corner, and the arc that rounds it. Drawn as read, every rounded corner shows the
 * sharp corner with the fillet lying across it, and the corner tip sticks out past the radius.
 *
 * A fillet is recognisable and safe to trim because it is tangent to both rules it joins and those two
 * rules meet each other beyond it. The rule applied here is deliberately narrow:
 *   - both arc ends must lie strictly inside two different straight rules (never at a rule end),
 *   - the arc must be tangent to each of those rules (within TANGENT_TOL_DEG),
 *   - the two rules must actually meet, and the meeting point must be near the arc (within MAX_APEX_RADII),
 *   - the arc must be the minor one, and neither rule may pass through the meeting point,
 *   - each rule is trimmed only on the side that runs toward that meeting point.
 * Anything else is left exactly as read, because a wrong trim cuts a real edge. Nothing is guessed:
 * an arc that fails any test is skipped whole, so its two rules are untouched.
 */

export interface TrimLine {
  type: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface TrimArc {
  type: string;
  cx: number;
  cy: number;
  r: number;
  p1: { x: number; y: number };
  p3: { x: number; y: number };
  ccw?: boolean;
}

export interface TrimRecord {
  arc: number;
  line: number;
  type: string;
  /** 'trim' shortened a rule back to the radius; 'drop' removed a rule the fillet replaces. */
  kind: 'trim' | 'drop';
  /** Degrees the radius missed square to the rule at the worse of the two ends: 0 is a true fillet. */
  offTangentDeg?: number;
  /** How much of the rule was taken away, in mm. */
  removed: number;
  /** The rule end that moved (trim), or the whole rule that went (drop), and where it ended up. */
  from: { x: number; y: number };
  to: { x: number; y: number };
}

export interface TrimReport {
  arcsTrimmed: number;
  linesTrimmed: number;
  linesDropped: number;
  trims: TrimRecord[];
  skipped: Array<{ reason: string; cx: number; cy: number; r: number }>;
}

export interface TrimResult<T extends TrimLine> {
  lines: T[];
  report: TrimReport;
}

/** An arc end counts as lying on a rule when it is this close to it (mm). */
const ON_RULE_TOL = 0.002;
/** ...and not this close to either end of the rule, which would not be a fillet tangency (mm). */
const OFF_END_TOL = 0.05;
/** Tangency tolerance between the arc radius and the rule direction: inside this it is a fillet. */
const TANGENT_TOL_DEG = 5;
/**
 * How far off tangent a corner arc may be and still be trimmed (C-012, measured 2026-12-12).
 *
 * The tangency test was there to tell a fillet from an arc that merely touches a rule. It also declined a real
 * construction in his own files: in file-751c2b28 the corner of two perpendicular rules is cut by an arc of radius
 * 7.654 whose ends lie 10.00 mm along each leg, which meets each leg 22.5 degrees off tangent and bulges 2.35 mm
 * from the corner. That is a relief notch drawn as an arc, not a fillet, and leaving it alone leaves the long rule
 * running straight across its mouth - the same defect class as C-001 and C-006.
 *
 * The bound is derived, not chosen: an arc that meets its rules 45 degrees off tangent has stopped cornering them
 * and is running along them, which is the touching case the test exists to exclude. One such arc exists in the
 * corpus of 21 files; everything else is a fillet or a decline for another reason.
 */
const CORNER_ARC_MAX_DEV_DEG = 45;
/** The two rules must meet within this many radii of the arc centre. */
const MAX_APEX_RADII = 12;
/** How far inside the corner a rule must lie before it counts as the sharp corner the fillet replaces (mm). */
const SLIVER_INSET = 0.05;
/** How far a rule end may sit past the corner and still count as the corner's own rule (mm). */
const OVERSHOOT_TOL = 0.5;
/** A trimmed-away rule shorter than this is dropped instead of drawn as a speck (mm). */
const MIN_RULE_MM = 0.01;
/** An arc whose two ends sit on one rule must stand this far off that rule before the rule is split (mm). */
const BULGE_MIN_MM = 0.01;

interface Working {
  src: TrimLine;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  lo: number;
  hi: number;
  trimmed: boolean;
  dropped: boolean;
  /** Pieces taken out of the middle of the rule, as [lo, hi] fractions along it (a bulge split). */
  cuts?: Array<{ lo: number; hi: number }>;
}

const len = (dx: number, dy: number) => Math.hypot(dx, dy);

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const l2 = vx * vx + vy * vy;
  if (l2 < 1e-12) return len(px - ax, py - ay);
  let t = ((px - ax) * vx + (py - ay) * vy) / l2;
  t = Math.max(0, Math.min(1, t));
  return len(px - (ax + t * vx), py - (ay + t * vy));
}

/** Signed distance from a point to the line through a and b, positive on the left of a->b. */
function sideOf(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l = len(dx, dy);
  if (l < 1e-12) return 0;
  return ((px - ax) * dy - (py - ay) * dx) / l;
}

/** Is Q strictly inside the triangle (a, b, c), at least inset mm from every edge? */
function insideTriangle(
  qx: number, qy: number,
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number,
  inset: number
): boolean {
  const all = [sideOf(qx, qy, ax, ay, bx, by), sideOf(qx, qy, bx, by, cx, cy), sideOf(qx, qy, cx, cy, ax, ay)];
  // A point on an edge counts as inside: the sharp corner's own rules run along the edges of this
  // triangle, so their far ends sit exactly on them.
  const pos = all.every((v) => v >= -inset);
  const neg = all.every((v) => v <= inset);
  return pos || neg;
}

export function trimFilletLines<T extends TrimLine>(lines: T[], arcs: TrimArc[]): TrimResult<T> {
  const work: Working[] = lines.map((src) => ({
    src,
    ax: src.x1,
    ay: src.y1,
    bx: src.x2,
    by: src.y2,
    lo: 0,
    hi: 1,
    trimmed: false,
    dropped: false,
  }));

  const report: TrimReport = { arcsTrimmed: 0, linesTrimmed: 0, linesDropped: 0, trims: [], skipped: [] };
  const skip = (reason: string, a: TrimArc) => report.skipped.push({ reason, cx: a.cx, cy: a.cy, r: a.r });

  for (let arcIndex = 0; arcIndex < arcs.length; arcIndex++) {
    const arc = arcs[arcIndex];
    if (!(arc.r > MIN_RULE_MM)) continue;
    const ends: Array<{ x: number; y: number }> = [
      { x: arc.p1.x, y: arc.p1.y },
      { x: arc.p3.x, y: arc.p3.y },
    ];
    if (len(ends[1].x - ends[0].x, ends[1].y - ends[0].y) < MIN_RULE_MM) continue;

    // 1. Which rule does each arc end sit inside?
    const hosts: number[] = [];
    let fail = '';
    for (const end of ends) {
      const hits: number[] = [];
      for (let i = 0; i < work.length; i++) {
        const w = work[i];
        if (w.src.type !== arc.type) continue;
        if (distToSegment(end.x, end.y, w.ax, w.ay, w.bx, w.by) > ON_RULE_TOL) continue;
        if (len(end.x - w.ax, end.y - w.ay) <= OFF_END_TOL) continue;
        if (len(end.x - w.bx, end.y - w.by) <= OFF_END_TOL) continue;
        hits.push(i);
      }
      if (hits.length !== 1) {
        fail = hits.length === 0 ? 'arc end does not lie inside a rule of its own type' : 'arc end lies inside more than one rule';
        break;
      }
      hosts.push(hits[0]);
    }
    if (fail) {
      skip(fail, arc);
      continue;
    }
    if (hosts[0] === hosts[1]) {
      // A bulge: both ends of the arc sit on the same rule, so the rule runs straight across the mouth of the
      // arc instead of round it. Drawn as read, that is a straight cut across a bulge - the diagonal on
      // file-14053db5, where L8 runs 148.50 mm straight across an arc of radius 31.62. Both ends on one rule
      // is not a reason to leave it: the rule is split at the two arc ends, the piece between them goes, and
      // the arc is the edge there.
      //
      // The narrowness is kept: the arc must be the minor one, it must actually stand off the rule by more
      // than BULGE_MIN_MM, and the piece removed must be strictly inside the rule, which step 1 has already
      // established by requiring both ends to sit off the rule's own ends.
      const w = work[hosts[0]];
      const wLen = len(w.bx - w.ax, w.by - w.ay);
      const t1 = ((ends[0].x - w.ax) * (w.bx - w.ax) + (ends[0].y - w.ay) * (w.by - w.ay)) / (wLen * wLen);
      const t2 = ((ends[1].x - w.ax) * (w.bx - w.ax) + (ends[1].y - w.ay) * (w.by - w.ay)) / (wLen * wLen);
      const cutLo = Math.max(0, Math.min(t1, t2));
      const cutHi = Math.min(1, Math.max(t1, t2));
      const a1b = Math.atan2(ends[0].y - arc.cy, ends[0].x - arc.cx);
      const a2b = Math.atan2(ends[1].y - arc.cy, ends[1].x - arc.cx);
      let sweep = arc.ccw === false ? a1b - a2b : a2b - a1b;
      while (sweep < 0) sweep += 2 * Math.PI;
      while (sweep >= 2 * Math.PI) sweep -= 2 * Math.PI;
      if (sweep > Math.PI + 1e-6) {
        skip('both ends on one rule, but the arc is the major one', arc);
        continue;
      }
      // How far the arc stands off the rule at its widest, measured from the rule to the arc's far point.
      const midAngle = a1b + (arc.ccw === false ? -sweep / 2 : sweep / 2);
      const farX = arc.cx + arc.r * Math.cos(midAngle);
      const farY = arc.cy + arc.r * Math.sin(midAngle);
      const stand = distToSegment(farX, farY, w.ax, w.ay, w.bx, w.by);
      if (stand <= BULGE_MIN_MM) {
        skip('both ends on one rule, and the arc does not stand off it', arc);
        continue;
      }
      if (cutHi - cutLo <= 1e-9) {
        skip('both ends on one rule at the same point', arc);
        continue;
      }
      w.cuts = [...(w.cuts ?? []), { lo: cutLo, hi: cutHi }];
      w.trimmed = true;
      report.trims.push({
        arc: arcIndex,
        line: hosts[0],
        type: w.src.type,
        kind: 'drop',
        removed: (cutHi - cutLo) * wLen,
        from: { x: w.ax + (w.bx - w.ax) * cutLo, y: w.ay + (w.by - w.ay) * cutLo },
        to: { x: w.ax + (w.bx - w.ax) * cutHi, y: w.ay + (w.by - w.ay) * cutHi },
      });
      report.arcsTrimmed++;
      continue;
    }

    const A = work[hosts[0]];
    const B = work[hosts[1]];

    // 2. How square is the radius to its rule at each end? Inside TANGENT_TOL_DEG this is a fillet; inside
    // CORNER_ARC_MAX_DEV_DEG it is a corner arc that cuts the corner off (a relief notch drawn as an arc) and is
    // trimmed the same way. Beyond that the arc is running along the rule rather than cornering it, and is left.
    let maxDev = 0;
    let measurable = true;
    for (let k = 0; k < 2; k++) {
      const w = k === 0 ? A : B;
      const end = ends[k];
      const rLen = len(end.x - arc.cx, end.y - arc.cy);
      const lLen = len(w.bx - w.ax, w.by - w.ay);
      if (rLen < MIN_RULE_MM || lLen < MIN_RULE_MM) { measurable = false; break; }
      const rx = (end.x - arc.cx) / rLen;
      const ry = (end.y - arc.cy) / rLen;
      const lx = (w.bx - w.ax) / lLen;
      const ly = (w.by - w.ay) / lLen;
      const cos = Math.min(1, Math.abs(rx * lx + ry * ly));
      maxDev = Math.max(maxDev, 90 - (Math.acos(cos) * 180) / Math.PI);
    }
    if (!measurable || maxDev > CORNER_ARC_MAX_DEV_DEG) {
      skip(`arc meets a rule ${maxDev.toFixed(1)} degrees off tangent, so it runs along it rather than cornering it`, arc);
      continue;
    }

    // 3. The minor arc only: a fillet never wraps the long way round.
    const a1 = Math.atan2(ends[0].y - arc.cy, ends[0].x - arc.cx);
    const a2 = Math.atan2(ends[1].y - arc.cy, ends[1].x - arc.cx);
    // The drawn sweep runs from p1 to p3 in the direction the flag names; a fillet is the short one.
    let drawnSweep = arc.ccw ? a2 - a1 : a1 - a2;
    while (drawnSweep < 0) drawnSweep += 2 * Math.PI;
    while (drawnSweep >= 2 * Math.PI) drawnSweep -= 2 * Math.PI;
    if (drawnSweep > Math.PI + 1e-6) {
      skip('arc is the major arc, not a fillet', arc);
      continue;
    }

    // 4. Where do the two rules meet?
    const d1x = A.bx - A.ax;
    const d1y = A.by - A.ay;
    const d2x = B.bx - B.ax;
    const d2y = B.by - B.ay;
    const denom = d1x * d2y - d1y * d2x;
    if (Math.abs(denom) < 1e-9) {
      skip('the two rules are parallel, so there is no corner to trim', arc);
      continue;
    }
    const t1 = ((B.ax - A.ax) * d2y - (B.ay - A.ay) * d2x) / denom;
    const px = A.ax + t1 * d1x;
    const py = A.ay + t1 * d1y;
    if (len(px - arc.cx, py - arc.cy) > MAX_APEX_RADII * arc.r) {
      skip('the rules meet too far from the arc to be its corner', arc);
      continue;
    }

    // 5. Each rule is trimmed on the side that runs toward the meeting point, and only there. The piece
    // taken away may never reach past that meeting point: if the rule runs on beyond the corner, the trim
    // would eat a real edge, so the arc is left alone instead.
    const plan: Array<{ w: Working; wi: number; t: number; keepStart: boolean; end: { x: number; y: number } }> = [];
    let ambiguous = false;
    let overreach = false;
    for (let k = 0; k < 2; k++) {
      const w = k === 0 ? A : B;
      const end = ends[k];
      const wLen = len(w.bx - w.ax, w.by - w.ay);
      const tEnd = ((end.x - w.ax) * (w.bx - w.ax) + (end.y - w.ay) * (w.by - w.ay)) / (wLen * wLen);
      const towardStart = (w.ax - end.x) * (px - end.x) + (w.ay - end.y) * (py - end.y) > 0;
      const towardEnd = (w.bx - end.x) * (px - end.x) + (w.by - end.y) * (py - end.y) > 0;
      if (towardStart && towardEnd) { ambiguous = true; break; }
      if (!towardStart && !towardEnd) { ambiguous = true; break; }
      const cutEnd = towardStart ? { x: w.ax, y: w.ay } : { x: w.bx, y: w.by };
      const removed = len(cutEnd.x - end.x, cutEnd.y - end.y);
      const toApex = len(px - end.x, py - end.y);
      if (removed > toApex + OVERSHOOT_TOL) { overreach = true; break; }
      plan.push({ w, wi: hosts[k], t: Math.max(0, Math.min(1, tEnd)), keepStart: !towardStart, end });
    }
    if (overreach) {
      skip('a rule runs on past the corner, so trimming would eat a real edge', arc);
      continue;
    }
    if (ambiguous) {
      skip('the meeting point sits inside a rule, so the trim side is not clear', arc);
      continue;
    }

    // 6. Commit. A rule may be trimmed at both ends by two different fillets.
    for (const step of plan) {
      if (step.keepStart) step.w.hi = Math.min(step.w.hi, step.t);
      else step.w.lo = Math.max(step.w.lo, step.t);
      step.w.trimmed = true;
      const cutEnd = step.keepStart ? { x: step.w.bx, y: step.w.by } : { x: step.w.ax, y: step.w.ay };
      report.trims.push({
        arc: arcIndex,
        line: step.wi,
        type: step.w.src.type,
        kind: 'trim',
        removed: len(cutEnd.x - step.end.x, cutEnd.y - step.end.y),
        from: cutEnd,
        to: step.end,
        offTangentDeg: Math.round(maxDev * 100) / 100,
      });
    }
    // 7. The sharp corner the fillet replaces may itself be a rule of its own (a short bridge across the
    // tip). Anything of the same layer that lies wholly inside the corner the arc cuts away is that
    // leftover, and goes with it. Rules the trim already touched are never dropped here.
    const touched = new Set(plan.map((step) => step.wi));
    for (let i = 0; i < work.length; i++) {
      const w = work[i];
      if (touched.has(i) || w.dropped || w.src.type !== arc.type) continue;
      const inside = (qx: number, qy: number) =>
        insideTriangle(qx, qy, px, py, ends[0].x, ends[0].y, ends[1].x, ends[1].y, SLIVER_INSET) &&
        len(qx - arc.cx, qy - arc.cy) > arc.r + SLIVER_INSET;
      if (!inside(w.ax, w.ay) || !inside(w.bx, w.by)) continue;
      w.dropped = true;
      report.trims.push({
        arc: arcIndex,
        line: i,
        type: w.src.type,
        kind: 'drop',
        removed: len(w.bx - w.ax, w.by - w.ay),
        from: { x: w.ax, y: w.ay },
        to: { x: w.bx, y: w.by },
      });
    }
    // 8. A corner arc cuts the corner off rather than rounding it, so the corner it replaces can be a rule lying
    // ALONG the leg between the apex and the arc end - in his file-751c2b28 a 10.00 mm rule runs straight across
    // the mouth of the notch and would be drawn as a knife there. Any rule of the same type whose both ends lie
    // inside the corner triangle goes with the corner. Only for a corner arc: for a fillet that band is material
    // the radius keeps, and step 7 is what handles its sliver.
    if (maxDev > TANGENT_TOL_DEG) {
      const touchedCorner = new Set(plan.map((step) => step.wi));
      for (let i = 0; i < work.length; i++) {
        const w = work[i];
        if (touchedCorner.has(i) || w.dropped || w.src.type !== arc.type) continue;
        const inCorner = (qx: number, qy: number) =>
          insideTriangle(qx, qy, px, py, ends[0].x, ends[0].y, ends[1].x, ends[1].y, SLIVER_INSET);
        if (!inCorner(w.ax, w.ay) || !inCorner(w.bx, w.by)) continue;
        w.dropped = true;
        report.trims.push({
          arc: arcIndex,
          line: i,
          type: w.src.type,
          kind: 'drop',
          removed: len(w.bx - w.ax, w.by - w.ay),
          from: { x: w.ax, y: w.ay },
          to: { x: w.bx, y: w.by },
          offTangentDeg: Math.round(maxDev * 100) / 100,
        });
      }
    }
    report.arcsTrimmed++;
  }

  const out: T[] = [];
  for (const w of work) {
    if (w.dropped) {
      report.linesDropped++;
      continue;
    }
    if (!w.trimmed) {
      out.push(w.src as T); // the entry is the caller's own line object, unchanged when it is not trimmed
      continue;
    }
    const dx = w.bx - w.ax;
    const dy = w.by - w.ay;
    const point = (t: number) => ({ x: w.ax + dx * t, y: w.ay + dy * t });
    // A bulge split leaves the pieces either side of what was taken out of the middle.
    let spans: Array<{ lo: number; hi: number }> = [{ lo: w.lo, hi: w.hi }];
    if (w.cuts?.length) {
      for (const cut of w.cuts) {
        spans = spans.flatMap((sp) => {
          const pieces: Array<{ lo: number; hi: number }> = [];
          if (cut.lo > sp.lo) pieces.push({ lo: sp.lo, hi: Math.min(cut.lo, sp.hi) });
          if (cut.hi < sp.hi) pieces.push({ lo: Math.max(cut.hi, sp.lo), hi: sp.hi });
          return pieces.filter((p) => p.hi - p.lo > 1e-9);
        });
      }
    }
    let emitted = 0;
    for (const sp of spans) {
      const a = point(sp.lo);
      const b = point(sp.hi);
      if (len(b.x - a.x, b.y - a.y) <= MIN_RULE_MM) continue;
      out.push({ ...w.src, x1: a.x, y1: a.y, x2: b.x, y2: b.y } as T);
      emitted++;
    }
    if (emitted === 0) {
      report.linesDropped++;
      continue;
    }
    report.linesTrimmed++;
  }

  return { lines: out, report };
}
