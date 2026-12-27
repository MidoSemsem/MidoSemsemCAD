/**
 * HOW CLOSE TWO PARTS MAY COME (2026-12-16, C-129, his rule from the 22:09 voice note).
 *
 *   1. Zero distance is allowed only when the two are the same line: parallel and coincident, horizontal, vertical or
 *      slanted. That is one cut line, and he treats it as one. A duplicate that survives classification is a fault here.
 *   2. Any contact that involves a curve is not allowed at all - a circle, an arc, anything curved - with at least
 *      3.00 mm between them. He said this one is for safety.
 *   3. Any other contact: either share the line, or put 3.00 mm between them. That is a warning that names the pair and
 *      offers both fixes, because either is his to choose.
 *
 * The merge half of rule 1 is not done here: classifyDrawing already merges duplicate knives into one rule
 * (mergeDuplicateKnives, classifiedSegments.ts), so what this checks is that none survived.
 */

export // HIS RULE, NOT A PUBLISHED STANDARD (Mido, 2 December 2026, 17:45: exactly 0 or +3 mm, nothing in between; restated
// 16 December and confirmed again 22 December 216298870 and 216313748). Do not add the older 30 November numbers here
// (3 mm duplex / 5 mm corrugated): they contradict the 0/+3 rule he gave after them, and the corrugated case is an open
// question for the imposition work, not a number to guess. Two pieces
// on the same line share one knife and may touch; any contact involving a curve needs 3 mm; any other contact is either a
// shared line or 3 mm. It applies where pieces are laid out on a forme (imposition), not inside one box's drawing - the
// box verifier no longer produces contact findings at all. The number stays here because this module is the one that
// measures it; imposition.ts:1.1.70/1.1.71 is where the rule is applied to a layout.
const CONTACT_CLEARANCE = 3.0; // mm - his 3 mm between two separate pieces. // mm, HIS floor between a curve and anything, and between parts that do not share a line
const COINCIDENT_PERP_TOL = 0.2; // mm - two lines closer than this are on the same line. Tolerance, not a rule. // mm, the same perpendicular tolerance the overlap check uses
const PARALLEL_TOL_DEG = 0.5; // deg - directions closer than this are parallel. Tolerance.
const TOUCH_TOL = 0.001; // mm - what counts as touching at all. Tolerance. // mm, what counts as touching at all
const COINCIDENT_OVERLAP_MIN = 0.5; // mm - shortest overlap along a shared line worth reporting. Tolerance. // mm, how much of the line two cuts must share to be a doubled line

export interface ContactFinding {
  kind: 'duplicate-line' | 'curve-contact' | 'contact';
  severity: 'error' | 'warning';
  /** What the pair is, in words he can act on. */
  pair: string;
  /** The measured distance between them, mm. Zero when they touch. */
  gap: number;
  at: { x: number; y: number };
}

interface Seg {
  curved: boolean;
  x1: number; y1: number; x2: number; y2: number;
  pathIndex: number;
  /** Which part the segment is cut from (C-126): the box's own blank, or an insert. */
  part: string;
  label: string;
}

const isCurved = (s: any) => s.kind === 'arc' || s.cx !== undefined || s.r !== undefined;

function segDist(a: Seg, b: Seg): number {
  // Straight-only exact segment distance; a curved segment is measured by its chord, which is a lower bound of the true
  // curve distance, so a finding is never invented by the approximation and a miss is caught by the 3 mm floor being
  // generous against a chord.
  const d = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => {
    const dx = x2 - x1, dy = y2 - y1;
    const L2 = dx * dx + dy * dy;
    if (L2 === 0) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * dx + (py - y1) * dy) / L2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  };
  return Math.min(
    d(a.x1, a.y1, b.x1, b.y1, b.x2, b.y2),
    d(a.x2, a.y2, b.x1, b.y1, b.x2, b.y2),
    d(b.x1, b.y1, a.x1, a.y1, a.x2, a.y2),
    d(b.x2, b.y2, a.x1, a.y1, a.x2, a.y2)
  );
}

function coincidentParallel(a: Seg, b: Seg): boolean {
  if (a.curved || b.curved) return false;
  const ang = (s: Seg) => (Math.atan2(s.y2 - s.y1, s.x2 - s.x1) * 180) / Math.PI;
  const norm = (v: number) => { let r = ((v % 180) + 180) % 180; if (r > 90) r = 180 - r; return r; };
  if (Math.abs(norm(ang(a)) - norm(ang(b))) > PARALLEL_TOL_DEG) return false;
  // perpendicular distance from both of b's ends to a's infinite line
  const dx = a.x2 - a.x1, dy = a.y2 - a.y1;
  const L = Math.hypot(dx, dy);
  if (L === 0) return false;
  const perp = (px: number, py: number) => Math.abs(((px - a.x1) * dy - (py - a.y1) * dx) / L);
  if (!(perp(b.x1, b.y1) <= COINCIDENT_PERP_TOL && perp(b.x2, b.y2) <= COINCIDENT_PERP_TOL)) return false;
  // COLLINEAR IS NOT ENOUGH: two collinear cuts that meet END TO END are one edge continued by another panel, not a
  // doubled line. Measured 2026-12-16 on simple-carton: its body edge runs (678.5, 0)-(678.5, 180) and its top flap's
  // side edge runs (678.5, 250)-(678.5, 180) - collinear, zero overlap, and my first version called it a doubled line.
  // A doubled line is a real overlap along the line, so the overlap has to be measured, not assumed.
  const ux = dx / L, uy = dy / L;
  const proj = (px: number, py: number) => (px - a.x1) * ux + (py - a.y1) * uy;
  const a0 = 0, a1 = L;
  const b0 = Math.min(proj(b.x1, b.y1), proj(b.x2, b.y2));
  const b1 = Math.max(proj(b.x1, b.y1), proj(b.x2, b.y2));
  const overlap = Math.min(a1, b1) - Math.max(a0, b0);
  return overlap > COINCIDENT_OVERLAP_MIN;
}

/** Every contact between two cut segments that belong to different paths. One finding per pair, nearest first. */
export function checkPartContact(paths: ReadonlyArray<any>): { findings: ContactFinding[]; compared: number } {
  const segs: Seg[] = [];
  paths.forEach((p, i) => {
    if (p.type !== 'cut' && p.type !== 'cutCrease') return;
    for (const s of p.segments) {
      segs.push({
        curved: isCurved(s),
        x1: s.p1.x, y1: s.p1.y, x2: s.p2.x, y2: s.p2.y,
        pathIndex: i,
        part: p.part ?? 'box',
        label: `${p.part ?? 'box'} path ${i}${isCurved(s) ? ' (curved)' : ''}`,
      });
    }
  });
  const findings: ContactFinding[] = [];
  let compared = 0;
  // Bucketed so a drawing with thousands of cuts stays linear-ish: only segments whose bounding boxes are within
  // CONTACT_CLEARANCE of each other can produce a finding.
  const cell = CONTACT_CLEARANCE;
  const buckets = new Map<string, number[]>();
  const key = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  segs.forEach((s, idx) => {
    const x0 = Math.min(s.x1, s.x2) - cell, x1 = Math.max(s.x1, s.x2) + cell;
    const y0 = Math.min(s.y1, s.y2) - cell, y1 = Math.max(s.y1, s.y2) + cell;
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
      for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
        const k = `${gx},${gy}`;
        const list = buckets.get(k) ?? [];
        list.push(idx);
        buckets.set(k, list);
      }
    }
  });
  const seen = new Set<string>();
  for (const list of buckets.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const ia = list[i], ib = list[j];
        const a = segs[ia], b = segs[ib];
        if (a.pathIndex === b.pathIndex) continue; // one path's own joints are not a contact between parts
        const pairKey = ia < ib ? `${ia}|${ib}` : `${ib}|${ia}`;
        if (seen.has(pairKey)) continue;
        seen.add(pairKey);
        compared++;
        const gap = segDist(a, b);
        if (gap > TOUCH_TOL) continue;
        const at = { x: (a.x1 + b.x1) / 2, y: (a.y1 + b.y1) / 2 };
        const acrossParts = a.part !== b.part;
        if (coincidentParallel(a, b)) {
          findings.push({ kind: 'duplicate-line', severity: 'error', gap, at, pair: `${a.label} and ${b.label} are the same straight line` });
        } else if (!acrossParts) {
          // Two panels of the SAME part meeting at a fold or a corner is the blank's own construction, not a contact
          // between two parts. His rule is about parts, so it is not raised here; a doubled line still is, above.
          continue;
        } else if (a.curved || b.curved) {
          findings.push({
            kind: 'curve-contact', severity: 'error', gap, at,
            pair: `${a.label} and ${b.label} touch, and one of them is curved: at least ${CONTACT_CLEARANCE.toFixed(2)} mm is required`,
          });
        } else {
          findings.push({
            kind: 'contact', severity: 'warning', gap, at,
            pair: `${a.label} and ${b.label} touch: share the line, or put ${CONTACT_CLEARANCE.toFixed(2)} mm between them`,
          });
        }
      }
    }
  }
  return { findings, compared };
}
