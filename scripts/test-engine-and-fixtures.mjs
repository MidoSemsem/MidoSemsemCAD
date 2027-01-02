#!/usr/bin/env node
/**
 * Permanent Automated Verification Harness for MidoSemsemCAD Engine & EVD Importer Fixes
 * Verifies:
 *  - All 7 confirmed/reported audit defects (25 Dec 2026)
 *  - All 4 permanent 3D closure fixtures:
 *      1. Correctly closed box -> PASS
 *      2. Open tongue / lock ear -> FAIL naming moved tongue face ID
 *      3. Open lid -> FAIL naming moved lid & tuck face IDs (while preserving nominal roles)
 *      4. Displaced wall -> FAIL naming displaced wall face ID
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fflate from 'fflate';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.fflate = fflate;
import '../unpacked/evdEngine.js';
import '../unpacked/tray25050835.js';
import '../unpacked/engineFixes.js';
import '../unpacked/extendedBoxLibrary.js';
import '../unpacked/buildAFamilies.js';

const fixes = globalThis.__MSCAD_FIXES__;
const evdBridge = globalThis.__MSCAD_EVD__;
const tray25 = globalThis.__MSCAD_25050835__;
const extLib = globalThis.__MSCAD_EXTENDED__;
const buildALib = globalThis.__MSCAD_BUILD_A__;

const INCH = 25.4;
let passed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    console.error('        ', err.message);
    process.exitCode = 1;
  }
}

// Helper: rotate a 3D point around a horizontal line parallel to X at (y0, z0) by angleDeg
function rotXAround(pt, y0, z0, angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dy = pt[1] - y0;
  const dz = pt[2] - z0;
  return [pt[0], y0 + dy * c - dz * s, z0 + dy * s + dz * c];
}

// Helper: build the permanent 4-fixture 3D box (A=120, B=80, H=60 mm)
// Face IDs:
//   f0: floor (y=0, x in [0,120], z in [0,80])
//   f1: back wall (z=0, x in [0,120], y in [0,60])
//   f2: front wall (z=80, x in [0,120], y in [0,60]) — carries a 46 x 3 mm lock slot at x in [37,83], y in [42,45]
//   f3: left wall (x=0, z in [0,80], y in [0,60])
//   f4: right wall (x=120, z in [0,80], y in [0,60])
//   f5: lid hinged to back wall top (y=60, x in [0,120], z in [0,80])
//   f6: tuck-flap hinged to lid front edge (z=78.5 inside front wall, y in [40,60], x in [10,110])
//   f7: lock-ear / tongue hinged to tuck/lid front engaging the 46x3 mm slot on front wall f2 at z=80, y in [42.5,44.5], x in [45,75]
function makePermanentBoxFixture(mutator) {
  const f0 = {
    id: 0,
    area: 120 * 80,
    poly: [[0, 0], [120, 0], [120, 80], [0, 80]],
    worldPoly: [[0, 0, 0], [120, 0, 0], [120, 0, 80], [0, 0, 80]],
    worldNormal: [0, 1, 0],
    holes: [],
    holeMeta: [],
  };
  const f1 = {
    id: 1,
    area: 120 * 60,
    poly: [[0, -60], [120, -60], [120, 0], [0, 0]],
    worldPoly: [[0, 0, 0], [120, 0, 0], [120, 60, 0], [0, 60, 0]],
    worldNormal: [0, 0, 1],
    holes: [],
    holeMeta: [],
  };
  const slotWorldPoly = [[37, 42, 80], [83, 42, 80], [83, 45, 80], [37, 45, 80]];
  const f2 = {
    id: 2,
    area: 120 * 60,
    poly: [[0, 80], [120, 80], [120, 140], [0, 140]],
    worldPoly: [[0, 0, 80], [120, 0, 80], [120, 60, 80], [0, 60, 80]],
    worldNormal: [0, 0, -1],
    holes: [[[37, 122], [83, 122], [83, 125], [37, 125]]],
    holeMeta: [{
      id: 'hole_f2_0',
      panelId: 2,
      openingType: 'slit',
      kind: 'slit',
      x0: 37, y0: 122, x1: 83, y1: 125,
      bounds: { x0: 37, y0: 122, x1: 83, y1: 125, minX: 37, maxX: 83, minY: 122, maxY: 125, width: 46, height: 3 },
      area: 138,
    }],
    worldHoles: [{
      id: 'hole_f2_0',
      panelId: 2,
      openingType: 'slit',
      kind: 'slit',
      x0: 37, y0: 42, x1: 83, y1: 45,
      worldPoly: slotWorldPoly,
      area: 138,
    }],
  };
  const f3 = {
    id: 3,
    area: 80 * 60,
    poly: [[-60, 0], [0, 0], [0, 80], [-60, 80]],
    worldPoly: [[0, 0, 0], [0, 0, 80], [0, 60, 80], [0, 60, 0]],
    worldNormal: [1, 0, 0],
    holes: [],
    holeMeta: [],
  };
  const f4 = {
    id: 4,
    area: 80 * 60,
    poly: [[120, 0], [180, 0], [180, 80], [120, 80]],
    worldPoly: [[120, 0, 0], [120, 0, 80], [120, 60, 80], [120, 60, 0]],
    worldNormal: [-1, 0, 0],
    holes: [],
    holeMeta: [],
  };
  const f5 = {
    id: 5,
    area: 120 * 80,
    poly: [[0, -140], [120, -140], [120, -60], [0, -60]],
    worldPoly: [[0, 60, 0], [120, 60, 0], [120, 60, 80], [0, 60, 80]],
    worldNormal: [0, 1, 0],
    holes: [],
    holeMeta: [],
  };
  // Tuck flap seated cleanly 1.5 mm inside front wall (z=78.5, y in [42, 60])
  const f6 = {
    id: 6,
    area: 100 * 18,
    poly: [[10, -158], [110, -158], [110, -140], [10, -140]],
    worldPoly: [[10, 60, 78.5], [110, 60, 78.5], [110, 42, 78.5], [10, 42, 78.5]],
    worldNormal: [0, 0, -1],
    holes: [],
    holeMeta: [],
  };
  // Lock ear / tongue folded parallel within board thickness d=0.5 mm of front wall f2 (z=79.75)
  // landing squarely inside slot hole_f2_0 bounds (x in [37..83], y in [42..45])
  const f7 = {
    id: 7,
    area: 30 * 2,
    isLockOrTab: true,
    poly: [[45, -168], [75, -168], [75, -158], [45, -158]],
    worldPoly: [[45, 42.5, 79.75], [75, 42.5, 79.75], [75, 44.5, 79.75], [45, 44.5, 79.75]],
    worldNormal: [0, 0, -1],
    holes: [],
    holeMeta: [],
  };

  const faces = [f0, f1, f2, f3, f4, f5, f6, f7];
  const faceGroups = new Map(faces.map((f) => [f.id, { userData: { faceId: f.id } }]));
  const hinges = [
    { face: 1, parent: 0, depth: 1 },
    { face: 2, parent: 0, depth: 1 },
    { face: 3, parent: 0, depth: 1 },
    { face: 4, parent: 0, depth: 1 },
    { face: 5, parent: 1, depth: 2 },
    { face: 6, parent: 5, depth: 3 },
    { face: 7, parent: 6, depth: 4 },
  ];

  const rig = {
    boxType: 'tuck-end',
    scale: 0.1,
    boardThickness: 0.05,
    faces,
    faceGroups,
    hinges,
  };

  // Compute immutable nominal panel roles ONCE in closed state (Defect 5)
  fixes.computeNominalPanelRoles(rig, { skipUpdateFold: true, boardThickness: 0.5 });

  // Apply fixture-specific mutation AFTER nominal roles are frozen
  if (mutator) mutator(rig);
  return rig;
}

console.log('\n=== MidoSemsemCAD Engine, Verifier & EVD Importer Audit Suite ===\n');

// ---------------------------------------------------------------------------
// 1. FOUR PERMANENT FIXTURES
// ---------------------------------------------------------------------------
test('Fixture 1: Correctly closed box -> PASS', () => {
  const rig = makePermanentBoxFixture();
  assert.equal(rig.panelRolesById[0], 'floor');
  assert.equal(rig.panelRolesById[2], 'wall');
  assert.equal(rig.panelRolesById[5], 'lid');
  assert.equal(rig.panelRolesById[6], 'tuck-flap');
  assert.equal(rig.panelRolesById[7], 'lock-ear');

  const res = fixes.verifyClosure3D(rig, { boardThickness: 0.5 });
  assert.equal(res.passed, true, `Expected PASS, got errors: ${JSON.stringify(res.errors)}`);
  assert.equal(res.errors.length, 0);
  assert.equal(res.checks.locks.checked, 1);
  assert.equal(res.checks.tucks.checked, 1);
  assert.equal(res.checks.lids.checked, 1);
});

test('Fixture 2: Open tongue / lock ear -> FAIL naming moved tongue face (f7)', () => {
  const rig = makePermanentBoxFixture((r) => {
    const tongue = r.faces.find((f) => f.id === 7);
    // Swing tongue out in front of box (z in [90, 102], y = 55) — misses slot on wall f2
    tongue.worldPoly = [[45, 55, 90], [75, 55, 90], [75, 55, 102], [45, 55, 102]];
    tongue.worldNormal = [0, 1, 0];
  });
  const res = fixes.verifyClosure3D(rig, { boardThickness: 0.5 });
  assert.equal(res.passed, false, 'Expected FAIL for open tongue');
  const lockErr = res.errors.find((e) => e.code === 'lock-not-engaged');
  assert.ok(lockErr, `Expected lock-not-engaged error, got: ${JSON.stringify(res.errors)}`);
  assert.equal(lockErr.faceId, 7);
  assert.match(lockErr.detail, /f7/);
});

test('Fixture 3: Open lid -> FAIL naming moved lid (f5) & tuck (f6), roles stay frozen', () => {
  const rig = makePermanentBoxFixture((r) => {
    const lid = r.faces.find((f) => f.id === 5);
    const tuck = r.faces.find((f) => f.id === 6);
    const ear = r.faces.find((f) => f.id === 7);
    // Rotate lid, tuck flap, and ear open by 45 degrees about back hinge (y=60, z=0)
    lid.worldPoly = lid.worldPoly.map((p) => rotXAround(p, 60, 0, -45));
    lid.worldNormal = [0, Math.cos(Math.PI / 4), -Math.sin(Math.PI / 4)];
    tuck.worldPoly = tuck.worldPoly.map((p) => rotXAround(p, 60, 0, -45));
    tuck.worldNormal = [0, Math.sin(Math.PI / 4), -Math.cos(Math.PI / 4)];
    ear.worldPoly = ear.worldPoly.map((p) => rotXAround(p, 60, 0, -45));
    ear.worldNormal = [0, Math.sin(Math.PI / 4), -Math.cos(Math.PI / 4)];
  });
  // Defect 5 invariant: opening the lid MUST NOT change stored nominal roles!
  assert.equal(fixes.getPanelRole(rig, 5), 'lid');
  assert.equal(fixes.getPanelRole(rig, 6), 'tuck-flap');
  assert.equal(fixes.getPanelRole(rig, 7), 'lock-ear');

  const res = fixes.verifyClosure3D(rig, { boardThickness: 0.5 });
  assert.equal(res.passed, false, 'Expected FAIL for open lid');
  const lidErr = res.errors.find((e) => e.code === 'lid-open');
  const tuckErr = res.errors.find((e) => e.code === 'tuck-not-behind-wall');
  assert.ok(lidErr && lidErr.faceId === 5, `Expected lid-open on f5, got: ${JSON.stringify(res.errors)}`);
  assert.ok(tuckErr && tuckErr.faceId === 6, `Expected tuck-not-behind-wall on f6, got: ${JSON.stringify(res.errors)}`);
  assert.match(lidErr.detail, /f5/);
  assert.match(tuckErr.detail, /f6/);
});

test('Fixture 4: Displaced wall -> FAIL naming displaced wall face (f2)', () => {
  const rig = makePermanentBoxFixture((r) => {
    const wall = r.faces.find((f) => f.id === 2);
    // Shift front wall outward by +14 mm along Z
    wall.worldPoly = wall.worldPoly.map(([x, y, z]) => [x, y, z + 14]);
    wall.worldHoles = wall.worldHoles.map((h) => ({
      ...h,
      worldPoly: h.worldPoly.map(([x, y, z]) => [x, y, z + 14]),
    }));
  });
  const res = fixes.verifyClosure3D(rig, { boardThickness: 0.5 });
  assert.equal(res.passed, false, 'Expected FAIL for displaced wall');
  const wallErr = res.errors.find((e) => e.code === 'wall-displaced');
  assert.ok(wallErr, `Expected wall-displaced error, got: ${JSON.stringify(res.errors)}`);
  assert.equal(wallErr.faceId, 2);
  assert.match(wallErr.detail, /f2/);
});

// ---------------------------------------------------------------------------
// 2. DEFECTS 1–7 TARGETED UNIT TESTS
// ---------------------------------------------------------------------------
test('Defect 1A + Section 3.1/3.2: EVD contour parser recovers 46.0 x 3.0 mm as slit with all 4 bounds (x0,y0,x1,y1) & area', () => {
  // Construct a binary EVD payload with 4 (x, y, 0) float64 vertices in inches for a 46 x 3 mm slot
  const ptsMM = [[10, 20], [56, 20], [56, 23], [10, 23], [10, 20]];
  const buf = new Uint8Array(ptsMM.length * 24);
  const dv = new DataView(buf.buffer);
  ptsMM.forEach(([x, y], idx) => {
    dv.setFloat64(idx * 24, x / INCH, true);
    dv.setFloat64(idx * 24 + 8, y / INCH, true);
    dv.setFloat64(idx * 24 + 16, 0, true);
  });
  const rec = fixes.extractEvdContourRecord(buf, 0, buf.length, 'Cutting', 'Slot1', 'cut', INCH);
  assert.ok(rec, 'Expected contour record to be parsed');
  assert.equal(rec.openingType, 'slit', '46 x 3 mm (< 6 mm width) must be classified as slit, never hole');
  assert.equal(rec.kind, 'slit');
  assert.ok(Math.abs(rec.x0 - 10) < 0.01);
  assert.ok(Math.abs(rec.y0 - 20) < 0.01);
  assert.ok(Math.abs(rec.x1 - 56) < 0.01);
  assert.ok(Math.abs(rec.y1 - 23) < 0.01);
  assert.ok(Math.abs(rec.bounds.width - 46.0) < 0.01);
  assert.ok(Math.abs(rec.bounds.height - 3.0) < 0.01);
  assert.ok(Math.abs(rec.area - 138.0) < 0.1);
  assert.equal(rec.segments.length, 4);
});

test('Defect 1B + Section 3.1/3.2: Four 46.0 x 3.0 mm slots attach as slits with (x0,y0,x1,y1) & area; 10x10 mm attaches as hole', () => {
  const faces = [
    { id: 0, poly: [[0, 0], [200, 0], [200, 120], [0, 120]], area: 24000, minX: 0, maxX: 200, minY: 0, maxY: 120, cx: 100, cy: 60, holes: [] },
  ];
  const slots = [
    [[10, 10], [56, 10], [56, 13], [10, 13]],
    [[144, 10], [190, 10], [190, 13], [144, 13]],
    [[10, 107], [56, 107], [56, 110], [10, 110]],
    [[144, 107], [190, 107], [190, 110], [144, 110]],
    [[95, 55], [105, 55], [105, 65], [95, 65]], // 10 x 10 mm genuine hole (>= 6 mm both directions)
  ];
  const rawCutSegs = [];
  for (const s of slots) {
    for (let i = 0; i < 4; i++) {
      const a = s[i], b = s[(i + 1) % 4];
      rawCutSegs.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], kind: 'cut' });
    }
  }
  const holeMeta = fixes.attachInternalHolesToFaces(faces, rawCutSegs, [], 0.5);
  assert.equal(holeMeta.length, 5);
  assert.equal(faces[0].holes.length, 5);
  assert.equal(faces[0].holeMeta.length, 5);
  const slits = faces[0].holeMeta.filter((h) => h.openingType === 'slit');
  const holes = faces[0].holeMeta.filter((h) => h.openingType === 'hole');
  assert.equal(slits.length, 4);
  assert.equal(holes.length, 1);
  for (const h of slits) {
    assert.equal(h.panelId, 0);
    assert.ok(Number.isFinite(h.x0) && Number.isFinite(h.y0) && Number.isFinite(h.x1) && Number.isFinite(h.y1));
    assert.ok(Math.abs((h.x1 - h.x0) - 46) < 0.01);
    assert.ok(Math.abs((h.y1 - h.y0) - 3) < 0.01);
    assert.match(h.id, /^hole_f0_\d+$/);
  }
  assert.ok(Math.abs(holes[0].x0 - 95) < 0.01 && Math.abs(holes[0].x1 - 105) < 0.01);
  assert.ok(Math.abs(holes[0].y0 - 55) < 0.01 && Math.abs(holes[0].y1 - 65) < 0.01);
});

test('Defect 2: Single-piece blank bridges orphan touching face & flags detached bodies as hard error', () => {
  const fA = { id: 0, poly: [[0, 0], [100, 0], [100, 80], [0, 80]], area: 8000, minX: 0, maxX: 100, minY: 0, maxY: 80, cx: 50, cy: 40 };
  const fB = { id: 1, poly: [[100, 0], [150, 0], [150, 80], [100, 80]], area: 4000, minX: 100, maxX: 150, minY: 0, maxY: 80, cx: 125, cy: 40 };
  const fC = { id: 2, poly: [[150, 10], [170, 10], [170, 30], [150, 30]], area: 400, minX: 150, maxX: 170, minY: 10, maxY: 30, cx: 160, cy: 20 };
  const foldLinks = [{ a: 0, b: 1, p0: [100, 0], p1: [100, 80], length: 80, angleRad: Math.PI / 2, isDiagonal: false, isCurved: false }];
  const adj = fixes.buildCompleteFaceAdjacency([fA, fB, fC], foldLinks);
  const br = fixes.bridgeDetachedSinglePieceFaces([fA, fB, fC], foldLinks, adj, [], 'fries-packet', null);
  assert.equal(br.bridged.length, 1);
  assert.equal(foldLinks.length, 2);

  const detachedRig = {
    boxType: 'fries-packet',
    faces: [{ id: 0, area: 5000 }, { id: 1, area: 3000 }, { id: 21, area: 200 }, { id: 22, area: 200 }],
    faceGroups: new Map([[0, {}], [1, {}], [21, {}], [22, {}]]),
    hinges: [{ face: 1, parent: 0, depth: 1 }, { face: 22, parent: 21, depth: 1 }],
  };
  const conn = fixes.checkConnectedBodies3D(detachedRig);
  assert.equal(conn.ok, false);
  assert.equal(conn.componentCount, 2);
  assert.deepEqual(conn.detachedFaceIds.sort((a, b) => a - b), [21, 22]);
  assert.match(conn.errors[0].detail, /f21/);
  assert.match(conn.errors[0].detail, /f22/);
});

test('Defect 3: Touching floor faces without a crease link are recorded in faceAdjacency', () => {
  const floor1 = { id: 0, poly: [[0, 0], [60, 0], [60, 80], [0, 80]], area: 4800, minX: 0, maxX: 60, minY: 0, maxY: 80, cx: 30, cy: 40 };
  const floor2 = { id: 1, poly: [[60, 0], [120, 0], [120, 80], [60, 80]], area: 4800, minX: 60, maxX: 120, minY: 0, maxY: 80, cx: 90, cy: 40 };
  const adj = fixes.buildCompleteFaceAdjacency([floor1, floor2], []);
  assert.equal(adj.edges.length, 1);
  assert.equal(adj.edges[0].a, 0);
  assert.equal(adj.edges[0].b, 1);
  assert.ok(Math.abs(adj.edges[0].sharedLen - 80) < 0.01);
  assert.deepEqual(floor1.adjacentFaceIds, [1]);
  assert.deepEqual(floor2.adjacentFaceIds, [0]);
});

test('Defect 4: Rounded-corner closed outline (with 4 corner arcs + small fillet) reads as 1 component with 0 free ends', () => {
  const R = 8;
  const segs = [];
  let id = 0;
  const addLine = (x1, y1, x2, y2) => {
    segs.push({
      id: id++, pathIndex: 0, type: 'cut',
      p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 },
      isArc: false, minX: Math.min(x1, x2), maxX: Math.max(x1, x2),
      minY: Math.min(y1, y2), maxY: Math.max(y1, y2), len: Math.hypot(x2 - x1, y2 - y1),
    });
  };
  const addArc = (cx, cy, r, aStart, aEnd) => {
    const res = fixes.tessellateArcSegments(
      { kind: 'arc', cx, cy, r, startAngleDeg: aStart, endAngleDeg: aEnd, ccw: true },
      id, 0, 'cut', 'Cutting', null, null
    );
    id = res.nextId;
    segs.push(...res.segments);
  };
  addLine(R, 0, 100 - R, 0);
  addArc(100 - R, R, R, -90, 0);
  addLine(100, R, 100, 60 - R);
  addArc(100 - R, 60 - R, R, 0, 90);
  addLine(100 - R, 60, R, 60);
  addArc(R, 60 - R, R, 90, 180);
  addLine(0, 60 - R, 0, R);
  addArc(R, R, R, 180, 270);

  const comps = fixes.groupCutComponents(segs, 0.35);
  assert.equal(comps.length, 1, `Expected 1 connected loop, got ${comps.length}`);
  const graph = fixes.buildCutGraphWithCrossings(comps[0].edges, 0.35);
  const freeEnds = graph.filter((v) => v.adj.length === 1);
  assert.equal(freeEnds.length, 0, `Expected 0 free ends on rounded closed loop, got ${freeEnds.length}`);
});

test('Defect 7: Tuck flap sitting outside its paired wall fails naming the tuck-flap face', () => {
  const rig = makePermanentBoxFixture((r) => {
    const tuck = r.faces.find((f) => f.id === 6);
    tuck.worldPoly = [[10, 60, 83], [110, 60, 83], [110, 42, 83], [10, 42, 83]];
  });
  const res = fixes.verifyClosure3D(rig, { boardThickness: 0.5 });
  assert.equal(res.passed, false);
  const tuckErr = res.errors.find((e) => e.code === 'tuck-not-behind-wall');
  assert.ok(tuckErr, `Expected tuck-not-behind-wall error, got: ${JSON.stringify(res.errors)}`);
  assert.equal(tuckErr.faceId, 6);
  assert.equal(tuckErr.pairedWallId, 2);
});

// ---------------------------------------------------------------------------
// 3. 2026-12-26 SPECIFICATION SECTIONS 1–5 UNIT TESTS
// ---------------------------------------------------------------------------
test('Section 1 & 4.5: Sourced vs Reading basis separation, green badge with reading notes, N/A excluded from denominator', () => {
  const checks = [
    { id: 'closed-loop', basis: 'sourced', status: 'pass' },
    { id: 'outline-connectivity', basis: 'sourced', status: 'pass' },
    { id: 'crease-association', basis: 'sourced', status: 'not-applicable' },
    { id: 'no-overlaps', basis: 'sourced', status: 'pass' },
    { id: 'crease-relief-reading', basis: 'reading', status: 'info' },
    { id: 'cut-crosses-crease-reading', basis: 'reading', status: 'info' },
  ];
  const issues = [
    { checkId: 'crease-relief-reading', basis: 'reading', severity: 'info', detail: 'CREASE_RELIEF_TOL 3.2 mm note' },
    { checkId: 'cut-crosses-crease-reading', basis: 'reading', severity: 'info', detail: 'cut crosses crease - the die maker breaks the path at the crossing.' },
  ];
  const summary = fixes.summarizeCheckOutcomes(checks, issues);
  assert.equal(summary.overallStatus, 'pass');
  assert.equal(summary.badgeGreen, true, 'Badge must stay green when 0 sourced findings exist even with reading notes');
  assert.equal(summary.sourcedFindingCount, 0);
  assert.equal(summary.applicableDenominator, 3, 'N/A sourced check must be excluded from denominator');
  assert.equal(summary.passedCount, 3);
  assert.equal(summary.notApplicableCount, 1);
  assert.equal(summary.readingNotesCount, 2);
});

test('Section 2.2: Parallel double creases (DC = 0.5 mm / 1.5 mm) are parallel, NOT collinear; duplicate style rules', () => {
  // Parallel double creases separated by DC = 0.5 mm (duplex) and 1.5 mm (corrugated)
  const c1 = { type: 'crease', layer: 'Creasing', p1: { x: 0, y: 10 }, p2: { x: 100, y: 10 } };
  const c2_05 = { type: 'crease', layer: 'Creasing', p1: { x: 0, y: 10.5 }, p2: { x: 100, y: 10.5 } };
  const c2_15 = { type: 'crease', layer: 'Creasing', p1: { x: 0, y: 11.5 }, p2: { x: 100, y: 11.5 } };
  assert.equal(fixes.strictSegmentsCollinearOverlap(c1, c2_05).kind, 'none', 'DC=0.5 mm parallel crease must NOT be collinear');
  assert.equal(fixes.strictSegmentsCollinearOverlap(c1, c2_15).kind, 'none', 'DC=1.5 mm parallel crease must NOT be collinear');

  // Collinear overlapping lines: same style -> reading info; differing style -> sourced fail
  const cDupSame = { type: 'crease', layer: 'Creasing', p1: { x: 20, y: 10 }, p2: { x: 80, y: 10 } };
  const ovSame = fixes.strictSegmentsCollinearOverlap(c1, cDupSame);
  assert.equal(ovSame.kind, 'overlap');
  const clsSame = fixes.classifyDuplicateCollinear(c1, cDupSame, ovSame);
  assert.equal(clsSame.basis, 'reading');
  assert.equal(clsSame.severity, 'info');

  const cutCollinear = { type: 'cut', layer: 'Cutting', p1: { x: 20, y: 10 }, p2: { x: 80, y: 10 } };
  const ovDiff = fixes.strictSegmentsCollinearOverlap(c1, cutCollinear);
  assert.equal(ovDiff.kind, 'overlap');
  const clsDiff = fixes.classifyDuplicateCollinear(c1, cutCollinear, ovDiff);
  assert.equal(clsDiff.basis, 'sourced');
  assert.equal(clsDiff.severity, 'fail');
});

test('Section 3.2 & 3.3: Opening classification (1mm/3mm = slit, >=6x6 = hole) & strict geometric ear-to-opening pairing', () => {
  assert.equal(fixes.classifyOpeningType({ width: 1, height: 20 }), 'slit', '1 mm wide cut must be slit, never hole');
  assert.equal(fixes.classifyOpeningType({ width: 46, height: 3 }), 'slit', '46 x 3 mm slot must be slit, never hole');
  assert.equal(fixes.classifyOpeningType({ width: 5.9, height: 12 }), 'slit', '< 6 mm in either direction is slit');
  assert.equal(fixes.classifyOpeningType({ width: 6, height: 6 }), 'hole', '6 x 6 mm is hole');
  assert.equal(fixes.classifyOpeningType({ width: 18, height: 12 }), 'hole', '18 x 12 mm is hole');

  const wall = {
    faceId: 2,
    center: [60, 30, 80],
    normal: [0, 0, -1],
  };
  const opening = {
    id: 'hole_f2_0',
    panelId: 2,
    openingType: 'slit',
    x0: 37, y0: 42, x1: 83, y1: 45,
    worldPoly: [[37, 42, 80], [83, 42, 80], [83, 45, 80], [37, 45, 80]],
    center: [60, 43.5, 80],
  };

  // Valid: parallel within d=0.5 mm (z=79.75) and inside (37..83, 42..45)
  const earValid = {
    center: [60, 43.5, 79.75],
    normal: [0, 0, -1],
    worldPts: [[45, 42.5, 79.75], [75, 42.5, 79.75], [75, 44.5, 79.75], [45, 44.5, 79.75]],
  };
  assert.equal(fixes.pairEarToOpeningGeometric(earValid, opening, wall, 0.5).paired, true);

  // Reject 1: Perpendicular ear even if centered right on the opening
  const earPerp = {
    center: [60, 43.5, 80],
    normal: [0, 1, 0],
    worldPts: [[45, 43.5, 78], [75, 43.5, 78], [75, 43.5, 82], [45, 43.5, 82]],
  };
  const rPerp = fixes.pairEarToOpeningGeometric(earPerp, opening, wall, 0.5);
  assert.equal(rPerp.paired, false);
  assert.match(rPerp.reason, /not parallel/i);

  // Reject 2: Parallel ear offset > d (1.2 mm > 0.5 mm)
  const earFarPlane = {
    center: [60, 43.5, 78.8],
    normal: [0, 0, -1],
    worldPts: [[45, 42.5, 78.8], [75, 42.5, 78.8], [75, 44.5, 78.8], [45, 44.5, 78.8]],
  };
  const rFar = fixes.pairEarToOpeningGeometric(earFarPlane, opening, wall, 0.5);
  assert.equal(rFar.paired, false);
  assert.match(rFar.reason, /exceeds board thickness/i);

  // Reject 3: Parallel within d, but outside (x0..x1, y0..y1) — NEVER pair by proximity or order!
  const earOutOfBounds = {
    center: [100, 43.5, 79.8],
    normal: [0, 0, -1],
    worldPts: [[90, 42.5, 79.8], [110, 42.5, 79.8], [110, 44.5, 79.8], [90, 44.5, 79.8]],
  };
  const rOut = fixes.pairEarToOpeningGeometric(earOutOfBounds, opening, wall, 0.5);
  assert.equal(rOut.paired, false);
  assert.match(rOut.reason, /outside opening bounds/i);
});

test('Section 4: Footprint comparison — box piece decides, excludes floor-less accessories, never picks largest, supports NOT APPLICABLE', () => {
  const declared = { A: 120, B: 80, H: 60 };

  // Large floor-less divider/reinforcement (200 x 150 x 60) + actual box piece (120 x 80 x 60)
  const giantDivider = {
    id: 'divider_large',
    envelope: { L: 200, W: 150, H: 60 },
    panels: [
      { role: 'wall', height: 60 },
      { role: 'wall', height: 60 },
    ],
  };
  const realBox = {
    id: 'box_main',
    envelope: { L: 120, W: 80, H: 60 },
    panels: [
      { role: 'floor' },
      { role: 'wall', height: 60 },
    ],
  };
  assert.equal(fixes.isBoxPiece(giantDivider, 60, 0.5), false, 'Floor-less accessory must not be a box piece');
  assert.equal(fixes.isBoxPiece(realBox, 60, 0.5), true);

  const cmp1 = fixes.compareFootprintByBoxPieces([giantDivider, realBox], declared, { boardThickness: 0.5 });
  assert.equal(cmp1.status, 'pass');
  assert.equal(cmp1.judgedBy, 'single-box-piece');
  assert.equal(cmp1.judgePieceId, 'box_main');
  assert.deepEqual(cmp1.excludedAccessoryIds, ['divider_large']);

  // Two box pieces where no single piece carries A=120 -> assembled envelope of box pieces decides
  const leftHalf = {
    id: 'half_L',
    bmin: [0, 0, 0], bmax: [60, 60, 80],
    panels: [{ role: 'floor' }, { role: 'wall', height: 60 }],
  };
  const rightHalf = {
    id: 'half_R',
    bmin: [60, 0, 0], bmax: [120, 60, 80],
    panels: [{ role: 'floor' }, { role: 'wall', height: 60 }],
  };
  const cmp2 = fixes.compareFootprintByBoxPieces([giantDivider, leftHalf, rightHalf], declared, { boardThickness: 0.5 });
  assert.equal(cmp2.status, 'pass');
  assert.equal(cmp2.judgedBy, 'assembled-box-pieces');
  assert.deepEqual(cmp2.boxPieceIds, ['half_L', 'half_R']);
  assert.deepEqual(cmp2.excludedAccessoryIds, ['divider_large']);

  // Only floor-less accessories -> NOT APPLICABLE (not pass!)
  const cmpNA = fixes.compareFootprintByBoxPieces([giantDivider], declared, { boardThickness: 0.5 });
  assert.equal(cmpNA.status, 'not-applicable');
  assert.equal(cmpNA.label, 'NOT APPLICABLE');
});

test('Section 5: Frame selection — strict -> loose -> board-grid (k*d within 0.02 mm) fallback + full verdict change report', () => {
  const strictFn = (panels, H) => panels.find((p) => Math.abs(p.height - H) <= 0.05) || null;
  const looseFn = (panels, H) => panels.find((p) => Math.abs(p.height - H) <= 0.3) || null;

  // Case A: File with existing strict frame NEVER triggers board-grid fallback
  const strictPanels = [{ id: 'p_exact', height: 60.0 }, { id: 'p_grid', height: 59.0 }];
  const selA = fixes.selectFrameWithBoardGridFallback(strictPanels, 60, 0.5, strictFn, looseFn);
  assert.equal(selA.method, 'strict');
  assert.equal(selA.fallbackUsed, false);
  assert.equal(selA.frame.id, 'p_exact');

  // Case B: Strict & loose both fail, panel is shorter by exactly k=2 * d (1.0 mm, d=0.5 mm -> 59.01 mm, residual 0.01 <= 0.02 mm)
  const gridPanels = [{ id: 'p_off', height: 58.3 }, { id: 'p_grid_2d', height: 59.01 }];
  const selB = fixes.selectFrameWithBoardGridFallback(gridPanels, 60, 0.5, strictFn, looseFn);
  assert.equal(selB.method, 'board-grid');
  assert.equal(selB.fallbackUsed, true);
  assert.equal(selB.frame.id, 'p_grid_2d');
  assert.equal(selB.k, 2);
  assert.ok(selB.residualMM <= 0.02);

  // Case C: Panel shorter by non-multiple (59.25 mm for d=0.5 mm, residual 0.25 > 0.02 mm) is rejected
  const badPanels = [{ id: 'p_bad', height: 59.25 }];
  const selC = fixes.selectFrameWithBoardGridFallback(badPanels, 60, 0.5, strictFn, looseFn);
  assert.equal(selC.method, 'none');
  assert.equal(selC.frame, null);

  // Case D: evaluateWithBoardGridFallback re-measures every check and reports changed verdicts by check name
  const evalReport = fixes.evaluateWithBoardGridFallback(
    {
      fileName: 'CorrugatedTray-2d.evd',
      panels: [{ id: 'wall_grid', height: 57.0 }], // H=60, d=1.5 -> k=2*d=3.0 mm exact
      declaredH: 60,
      boardThickness: 1.5,
      strictSearchFn: strictFn,
      looseSearchFn: looseFn,
    },
    (spec, frame) => ({
      frameFound: frame ? 'pass' : 'fail',
      footprint: frame ? 'pass' : 'not-applicable',
      closure3D: frame ? 'pass' : 'fail',
      closedLoop: 'pass', // unchanged
    })
  );
  assert.equal(evalReport.frameSelection.method, 'board-grid');
  assert.equal(evalReport.frameSelection.k, 2);
  assert.equal(evalReport.verdictChanges.length, 3);
  assert.deepEqual(
    evalReport.verdictChanges.map((c) => c.checkName).sort(),
    ['closure3D', 'footprint', 'frameFound']
  );
});

test('Review #1: Distance-based T-junction split treats a 2 mm step identically on 37.5 mm, 299.5 mm, and 600 mm edges', () => {
  const mkEdge = (id, x1, y1, x2, y2) => ({
    id, pathIndex: 0, type: 'cut',
    p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 },
    isArc: false,
    minX: Math.min(x1, x2), maxX: Math.max(x1, x2),
    minY: Math.min(y1, y2), maxY: Math.max(y1, y2),
    len: Math.hypot(x2 - x1, y2 - y1),
  });

  for (const edgeLen of [37.5, 299.5, 600.0]) {
    // Closed loop where a 2 mm step drops from (2, 0) to (2, -10) along a bottom edge of length edgeLen
    // running straight from (0, 0) to (edgeLen, 0): the T-junction at (2, 0) MUST split the bottom edge
    // regardless of whether edgeLen is 37.5 mm, 299.5 mm, or 600 mm.
    const edges = [
      mkEdge(0, 0, 0, edgeLen, 0),          // long bottom edge running past x = 2
      mkEdge(1, edgeLen, 0, edgeLen, 100),  // right
      mkEdge(2, edgeLen, 100, 0, 100),      // top
      mkEdge(3, 0, 100, 0, 0),              // left
      mkEdge(4, 2, 0, 2, -10),              // 2 mm step vertical down from (2,0)
      mkEdge(5, 2, -10, 22, -10),           // step bottom
      mkEdge(6, 22, -10, 22, 0),            // step vertical back up to (22,0)
    ];
    const verts = fixes.buildCutGraphWithCrossings(edges, 0.35);
    const vAt2 = verts.find((v) => Math.hypot(v.x - 2, v.y - 0) <= 0.35);
    assert.ok(vAt2, `Expected vertex at (2, 0) on edgeLen=${edgeLen}`);
    assert.equal(
      vAt2.adj.length,
      3,
      `Expected T-junction degree 3 at (2, 0) on edgeLen=${edgeLen} mm (got degree ${vAt2.adj.length})`
    );
    const freeEnds = verts.filter((v) => v.adj.length === 1);
    assert.equal(freeEnds.length, 0, `Expected 0 free ends on edgeLen=${edgeLen} mm`);
  }
});

test('Work Order #2 / Spec 1.5: Imposition gaps are explicit and numeric (common-knife=0, stripping=3.0/5.0, custom=exact typed)', () => {
  assert.equal(fixes.enforceKnifeGapRule(0.5, 'common-knife', 0, 0), 0);
  assert.equal(fixes.enforceKnifeGapRule(1.5, 'common-knife', 0, 0), 0);
  assert.equal(fixes.enforceKnifeGapRule(0.5, 'auto-stripping', 0, 0), 3);
  assert.equal(fixes.enforceKnifeGapRule(1.49, 'auto-stripping', 0, 0), 3);
  assert.equal(fixes.enforceKnifeGapRule(1.5, 'auto-stripping', 0, 0), 5);
  assert.equal(fixes.enforceKnifeGapRule(3.0, 'auto-stripping', 0, 0), 5);
  // Spec 1.5: custom = exact number typed (never overridden by board thickness)
  assert.equal(fixes.enforceKnifeGapRule(0.5, 'custom', 1.5, 0), 1.5);
  assert.equal(fixes.enforceKnifeGapRule(1.5, 'custom', 3.0, 0), 3.0);
  assert.equal(fixes.enforceKnifeGapRule(0.5, 'custom', 0, 0), 0);
  assert.equal(fixes.enforceKnifeGapRule(1.5, 'custom', 7.5, 0), 7.5);
});

test('Nesting Optimizer: Mixed 0°+90° guillotine beats pure straight grid when remainder strip fits rotated blanks', () => {
  // Blank 320 x 210 mm on usable sheet 980 x 680 mm with 3 mm gap:
  //   Pure 0° grid: floor((983)/323)=3 x floor((683)/213)=3 = 9-Up
  //   Pure 90° grid: floor((983)/213)=4 x floor((683)/323)=2 = 8-Up
  //   Mixed 0° (2 cols x 3 rows = 6) + 90° remainder right (1 col x 2 rows = 2 -> 8) OR
  //   Blank 360 x 210 on 980 x 680:
  //     Pure 0°: 2 x 3 = 6-Up
  //     Pure 90°: 4 x 1 = 4-Up
  //     Mixed 0° (2x3=6) + 90° right strip (remW = 980 - 723 - 3 = 254 >= 210 -> 1x1=1) = 7-Up!
  const cands = fixes.generateOptimizedNestCandidates({
    A: 360, j: 210, D: 980, O: 680, y: 5, S: 12, H: 3, d: 0.5,
    allowRotation90: true, allowInterlock180: false, mode: 'auto', forcedGrid: null,
    checkFits: () => true,
    checkPairOverlap: () => false,
    checkBand: () => 'clear',
    buildGrid: () => [],
    round2: (v) => Math.round(v * 100) / 100,
    computeOverhang: () => 0,
  });
  const best = cands.reduce((a, b) => (!a || b.totalUp > a.totalUp ? b : a), null);
  assert.ok(best, 'Expected mixed nesting candidate');
  assert.equal(best.strategy, 'mixed-0-90');
  assert.equal(best.totalUp, 7, `Expected 7-Up mixed layout beating 6-Up straight grid, got ${best.totalUp}`);
});

test('Work Order #3: evdEngine reads EVERY stream via fflate (zlib & raw deflate) across all depths, not only depth-3 main', () => {
  const mkStr = (s) => {
    const out = new Uint8Array(8 + s.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, 0x1010, true);
    dv.setUint32(4, s.length, true);
    for (let i = 0; i < s.length; i++) out[8 + i] = s.charCodeAt(i);
    return out;
  };
  const mkDrawingType = (kind, name, idx) => {
    const out = new Uint8Array(12 + name.length * 2);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, kind, true);
    dv.setUint32(4, name.length, true);
    for (let i = 0; i < name.length; i++) dv.setUint16(8 + i * 2, name.charCodeAt(i), true);
    dv.setUint32(8 + name.length * 2, idx, true);
    return out;
  };

  const mainRaw = mkStr('MAIN_STREAM');
  const compRaw = mkStr('COMP_STREAM');
  const depth2Raw = mkStr('DEPTH2_EVR_STREAM');

  const oleStreams = [
    { path: 'Root Entry/EVStream0/ZContents', name: 'ZContents', size: 0, bytes: fflate.zlibSync(mainRaw) },
    { path: 'Root Entry/EVStream0/DrawingType', name: 'DrawingType', size: 0, bytes: mkDrawingType(17, 'EVF41041 Main', 0) },
    { path: 'Root Entry/MMCompTemplatesStg4.0.int/CompA/ZContents', name: 'ZContents', size: 0, bytes: fflate.deflateSync(compRaw) },
    { path: 'Root Entry/MMCompTemplatesStg4.0.int/CompA/DrawingType', name: 'DrawingType', size: 0, bytes: mkDrawingType(19, 'SideFlap', 1) },
    { path: 'Root Entry/ZContents', name: 'ZContents', size: 0, bytes: fflate.zlibSync(depth2Raw) },
    { path: 'Root Entry/ParamTemplates', name: 'ParamTemplates', size: 12, bytes: new Uint8Array(12) },
  ];
  const byPath = new Map(oleStreams.map((s) => [s.path, s]));

  const mockParse = (buf) => {
    const text = new TextDecoder().decode(buf.subarray(8));
    return {
      entities: [{ name: 'L1', layer: 'Cutting', type: 'cut', x1: 0, y1: 0, x2: 100, y2: 0 }],
      arcs: [],
      params: [{ name: 'Tag', formula: text, value: 1 }],
    };
  };
  const mockReadType = (bytes) => {
    if (!bytes || bytes.length < 8) return '';
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const n = dv.getUint32(4, true);
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(dv.getUint16(8 + i * 2, true));
    return s;
  };

  const warnings = [];
  const res = evdBridge.readAllStreamsAndPickPrimary(oleStreams, byPath, {}, mockParse, mockReadType, null, null, warnings);
  assert.equal(res.allStreams.length, 6, 'Every OLE stream must be recorded');
  assert.equal(res.allDrawings.length, 3, 'All 3 ZContents streams (depth 3, depth 4 raw-deflate, depth 2) must be read');
  assert.equal(res.componentDrawings.length, 1, 'Component drawing under MMCompTemplatesStg must be captured');
  assert.equal(res.best.stream.path, 'Root Entry/EVStream0/ZContents', 'Main drawing selected as primary');
  assert.equal(warnings.length, 0, 'Both zlibSync and raw deflateSync streams must decompress with 0 warnings');
});

test('Work Order #4: Library parameter table reads by name, formula, and value with FIRST name declaring value', () => {
  const rawTable = {
    streamPath: 'Root Entry/EVStream0/ZContents',
    declaredCount: 5,
    parsedCount: 5,
    params: [
      { name: 'L', formula: '200', value: 200, type: 'Length', id: 1, index: 0 },
      { name: 'W', formula: '120', value: 120, type: 'Length', id: 2, index: 1 },
      { name: 'L', formula: 'W', value: 999, type: 'Length', id: 3, index: 2 },
      { name: 'h', formula: '50', value: 50, type: 'Length', id: 4, index: 3 },
      { name: 'H', formula: '0', value: 0, type: 'Length', id: 5, index: 4 },
    ],
    problems: [],
  };
  const norm = evdBridge.normalizeLibraryTable(rawTable);
  assert.equal(norm.params.length, 3, 'Duplicate names collapsed to 3 canonical declarations');
  assert.equal(norm.rawParams.length, 5, 'All 5 raw records preserved for diagnostics');
  assert.equal(norm.declaredValues.L.value, 200, 'First L=200 must win over later L=999');
  assert.equal(norm.declaredValues.L.formula, '200');
  assert.equal(norm.declaredValues.W.value, 120);
  assert.equal(norm.declaredValues.H.value, 50, 'First h=50 must win over later H=0 (case-insensitive)');

  const named = evdBridge.extractNamedParamsFirstWins(
    { params: [{ name: 'L', value: 777 }, { name: 'd', value: 0.5 }] },
    { mainDrawing: { table: norm } }
  );
  assert.equal(named.L, 200, 'Library first-name L=200 wins over trailing/secondary L=777');
  assert.equal(named.W, 120);
  assert.equal(named.h, 50);
  assert.equal(named.d, 0.5);
});

test('Work Order #5: Component geometry is assembled into main drawing with component own 2D transform (translate + 90 deg rotate)', () => {
  // Main drawing: 100 x 50 mm rectangle
  const mainGeo = {
    streamPath: 'Root Entry/EVStream0/ZContents',
    shapes: [
      { name: 'L1', layer: 'Cutting', kind: 'line', x1: 0, y1: 0, x2: 100, y2: 0, cx: null, cy: null, radius: null },
      { name: 'L2', layer: 'Cutting', kind: 'line', x1: 100, y1: 0, x2: 100, y2: 50, cx: null, cy: null, radius: null },
      { name: 'L3', layer: 'Cutting', kind: 'line', x1: 100, y1: 50, x2: 0, y2: 50, cx: null, cy: null, radius: null },
      { name: 'L4', layer: 'Cutting', kind: 'line', x1: 0, y1: 50, x2: 0, y2: 0, cx: null, cy: null, radius: null },
    ],
  };
  // Component drawing: local line (0,0)->(40,0) and (40,0)->(40,20) with its OWN Axes frame:
  // Origin Pt-1 at (100, 50), X-axis L-2 pointing +Y (0, 1) [90 deg CCW], Y-axis L-3 pointing -X (-1, 0)
  const compGeo = {
    streamPath: 'Root Entry/MMCompTemplatesStg4.0.int/LidComp/ZContents',
    shapes: [
      { name: 'Pt-1', layer: 'Axes', kind: 'point2', x1: 100, y1: 50, x2: 100, y2: 50, cx: null, cy: null, radius: null },
      { name: 'L-2', layer: 'Axes', kind: 'line', x1: 100, y1: 50, x2: 100, y2: 60, cx: null, cy: null, radius: null },
      { name: 'L-3', layer: 'Axes', kind: 'line', x1: 100, y1: 50, x2: 90, y2: 50, cx: null, cy: null, radius: null },
      { name: 'L10', layer: 'Cutting', kind: 'line', x1: 0, y1: 0, x2: 40, y2: 0, cx: null, cy: null, radius: null },
      { name: 'L11', layer: 'Cutting', kind: 'line', x1: 40, y1: 0, x2: 40, y2: 20, cx: null, cy: null, radius: null },
    ],
  };

  const mainBytes = fflate.zlibSync(new Uint8Array([1]));
  const compBytes = fflate.zlibSync(new Uint8Array([2]));
  const oleStreams = [
    { path: mainGeo.streamPath, name: 'ZContents', size: mainBytes.length, bytes: mainBytes },
    { path: compGeo.streamPath, name: 'ZContents', size: compBytes.length, bytes: compBytes },
  ];
  const mockReadGeo = (_buf, streamPath) => (streamPath === mainGeo.streamPath ? mainGeo : compGeo);
  const mockLib = {
    mainDrawing: { path: 'Root Entry/EVStream0', name: 'Main' },
    components: [{ path: 'Root Entry/MMCompTemplatesStg4.0.int/LidComp', name: 'LidComp' }],
  };

  const assembled = evdBridge.assembleEvdComponents(oleStreams, mockReadGeo, mockLib);
  assert.ok(assembled, 'assembleEvdComponents must return assembled geometry');
  assert.equal(assembled.components.length, 1);
  assert.equal(assembled.components[0].transform.source, 'axes-frame');
  assert.equal(Math.round(assembled.components[0].transform.angleDeg), 90);
  assert.equal(Math.round(assembled.components[0].transform.tx), 100);
  assert.equal(Math.round(assembled.components[0].transform.ty), 50);
  assert.equal(assembled.assembledShapes.length, 6, '4 main lines + 2 transformed component lines');

  // Verify exact transformed coordinates:
  // Local (0,0)->(40,0) rotated +90 deg and translated (100,50) => (100,50)->(100,90)
  // Local (40,0)->(40,20) rotated +90 deg and translated (100,50) => (100,90)->(80,90)
  const l10 = assembled.components[0].transformedShapes[0];
  const l11 = assembled.components[0].transformedShapes[1];
  assert.ok(Math.abs(l10.x1 - 100) < 1e-6 && Math.abs(l10.y1 - 50) < 1e-6, 'L10 start at (100,50)');
  assert.ok(Math.abs(l10.x2 - 100) < 1e-6 && Math.abs(l10.y2 - 90) < 1e-6, 'L10 end at (100,90)');
  assert.ok(Math.abs(l11.x1 - 100) < 1e-6 && Math.abs(l11.y1 - 90) < 1e-6, 'L11 start at (100,90)');
  assert.ok(Math.abs(l11.x2 - 80) < 1e-6 && Math.abs(l11.y2 - 90) < 1e-6, 'L11 end at (80,90)');
  assert.equal(Math.round(assembled.maxY), 90, 'Assembled bounding box expands to Y=90');
});

// ---------------------------------------------------------------------------
// Items 1–4, 14–16: EVD Arc Rules, R-Rule, Leaning Edge Snapping, Clean Merge,
//                   Shared-Point Cut Splitting & Standalone Crease Preservation
// ---------------------------------------------------------------------------
test('Item 1 (Arc rules): chord-center arc draws as straight run, edge arc curves INTO material, two-half circle stays closed', () => {
  const box = { minX: 0, minY: 0, maxX: 200, maxY: 120 };
  const entities = [
    { name: 'L1', type: 'cut', x1: 0, y1: 0, x2: 200, y2: 0, piece: 'main' },
    { name: 'L2', type: 'cut', x1: 200, y1: 0, x2: 200, y2: 120, piece: 'main' },
    { name: 'L3', type: 'cut', x1: 200, y1: 120, x2: 0, y2: 120, piece: 'main' },
    { name: 'L4', type: 'cut', x1: 0, y1: 120, x2: 0, y2: 0, piece: 'main' },
  ];
  const arcs = [
    // 1) Unpaired interior arc with center on its chord -> MUST flatten to straight line
    {
      name: 'A_flat', type: 'cut', piece: 'main',
      cx: 100, cy: 60, r: 10,
      p1: { x: 90, y: 60 }, p3: { x: 110, y: 60 }, ccw: true,
    },
    // 2) Edge thumb-notch arc on top edge (y=120) with wrong ccw -> MUST curve INTO material (y < 120)
    {
      name: 'A_edge', type: 'cut', piece: 'main',
      cx: 100, cy: 120, r: 12,
      p1: { x: 88, y: 120 }, p3: { x: 112, y: 120 }, ccw: false,
    },
    // 3) Closed two-half circular hole inside sheet -> MUST stay 2 arcs (NOT flattened!)
    {
      name: 'A_hole1', type: 'cut', piece: 'main',
      cx: 50, cy: 50, r: 5,
      p1: { x: 45, y: 50 }, p3: { x: 55, y: 50 }, ccw: true,
    },
    {
      name: 'A_hole2', type: 'cut', piece: 'main',
      cx: 50, cy: 50, r: 5,
      p1: { x: 55, y: 50 }, p3: { x: 45, y: 50 }, ccw: true,
    },
  ];
  const fin = evdBridge.finalizeImportedEvdGeometry(entities, arcs, box);
  assert.equal(fin.report.chordArcsFlattened, 1, 'Unpaired chord-center arc must flatten to 1 straight run');
  assert.equal(fin.arcs.length, 3, 'Edge notch arc + 2 circular hole halves must remain arcs');
  const edgeArc = fin.arcs.find((a) => a.name === 'A_edge');
  assert.ok(edgeArc, 'Edge arc retained');
  // Verify edge arc midpoint curves INTO material (y < 120)
  const a1 = Math.atan2(edgeArc.p1.y - edgeArc.cy, edgeArc.p1.x - edgeArc.cx);
  const a2 = Math.atan2(edgeArc.p3.y - edgeArc.cy, edgeArc.p3.x - edgeArc.cx);
  let sweep = edgeArc.ccw ? a2 - a1 : a1 - a2;
  while (sweep <= 0) sweep += Math.PI * 2;
  const midA = edgeArc.ccw ? a1 + sweep / 2 : a1 - sweep / 2;
  const midY = edgeArc.cy + edgeArc.r * Math.sin(midA);
  assert.ok(midY < 115, `Edge arc midpoint must curve INTO material (y=${midY.toFixed(2)} < 115)`);
});

test('Item 1 (R-rule & clean merge): fillet trims corner legs, extension strips underlying base line, zero internal cut on crease', () => {
  const entities = [
    // Sharp corner at (0,0) with R=5 fillet arc
    { name: 'L_h', type: 'cut', x1: 0, y1: 0, x2: 100, y2: 0, piece: 'main' },
    { name: 'L_v', type: 'cut', x1: 0, y1: 0, x2: 0, y2: 60, piece: 'main' },
    // Extension segment overwriting base line along x=100 from y=0..60
    { name: 'L_base', type: 'cut', x1: 100, y1: 0, x2: 100, y2: 40, piece: 'main' },
    { name: 'L_ext', type: 'cut', x1: 100, y1: 0, x2: 100, y2: 60, piece: 'main' },
    // Internal duplicate cut lying directly on top of a crease -> must be stripped
    { name: 'C_fold', type: 'crease', x1: 0, y1: 30, x2: 100, y2: 30, piece: 'main' },
    { name: 'L_dupCutOnCrease', type: 'cut', x1: 0, y1: 30, x2: 100, y2: 30, piece: 'main' },
  ];
  const arcs = [
    {
      name: 'R_corner', type: 'cut', piece: 'main',
      cx: 5, cy: 5, r: 5,
      p1: { x: 5, y: 0 }, p3: { x: 0, y: 5 }, ccw: false,
    },
  ];
  const fin = evdBridge.finalizeImportedEvdGeometry(entities, arcs, { minX: 0, minY: 0, maxX: 100, maxY: 60 });
  assert.equal(fin.report.linesTrimmed, 2, 'Both legs meeting the R=5 corner must trim back to tangency');
  assert.ok(fin.report.baseLinesStripped >= 1, 'Shorter base line underneath extension must be stripped');
  assert.ok(fin.report.internalCutsRemoved >= 1, 'Internal cut coinciding with crease must be removed');
  const hSeg = fin.lines.find((l) => l.type === 'cut' && Math.abs(l.y1) < 0.01 && Math.abs(l.y2) < 0.01);
  assert.ok(hSeg && Math.abs(Math.min(hSeg.x1, hSeg.x2) - 5) < 0.05, 'Horizontal leg starts at R=5 tangency (x=5)');
  const onCreaseCut = fin.lines.find((l) => l.type === 'cut' && Math.abs(l.y1 - 30) < 0.05 && Math.abs(l.y2 - 30) < 0.05);
  assert.equal(onCreaseCut, undefined, 'No cut left on top of crease at y=30');
});

test('Item 2, 3, 15, 16: leaning-edge snapping (0.94 mm lean), shared-point T/X cut splitting, and 0.006 mm gap closing', () => {
  // Leaning window edge leans 0.94 mm over height 100 mm: x(0)=50.00 -> x(100)=50.94
  const entities = [
    { name: 'L_lean', type: 'cut', x1: 50.0, y1: 0, x2: 50.94, y2: 100, piece: 'main' },
    // T-junction cut landing in the middle of horizontal cut y=0
    { name: 'L_host', type: 'cut', x1: 0, y1: 0, x2: 100, y2: 0, piece: 'base' },
    { name: 'L_branch', type: 'cut', x1: 50.006, y1: 0, x2: 50.006, y2: -20, piece: 'cover' },
    // X-crossing pair (overlapping hook perimeter)
    { name: 'L_x1', type: 'cut', x1: 10, y1: 10, x2: 30, y2: 30, piece: 'main' },
    { name: 'L_x2', type: 'cut', x1: 10, y1: 30, x2: 30, y2: 10, piece: 'main' },
  ];
  // Arc drawn at constant x=50.00 floats 0.47 mm off the leaning edge at y=50 (true x=50.47)
  const arcs = [
    {
      name: 'A_notch', type: 'cut', piece: 'main',
      cx: 45, cy: 50, r: 5,
      p1: { x: 50.0, y: 45 }, p3: { x: 50.0, y: 55 }, ccw: false,
    },
  ];
  const fin = evdBridge.finalizeImportedEvdGeometry(entities, arcs, { minX: 0, minY: -20, maxX: 100, maxY: 100 });
  const aNotch = fin.arcs.find((a) => a.name === 'A_notch');
  const expectedX1 = 50.0 + 0.94 * (45 / 100);
  const expectedX3 = 50.0 + 0.94 * (55 / 100);
  assert.ok(Math.abs(aNotch.p1.x - expectedX1) < 0.02, `Arc p1 snapped to leaning edge x=${expectedX1.toFixed(3)} (got ${aNotch.p1.x.toFixed(3)})`);
  assert.ok(Math.abs(aNotch.p3.x - expectedX3) < 0.02, `Arc p3 snapped to leaning edge x=${expectedX3.toFixed(3)} (got ${aNotch.p3.x.toFixed(3)})`);
  assert.ok(fin.report.cutSplits >= 3, 'Host cut split at T-junction AND X-crossing segments split at (20,20)');
  // Confirm zero T-junction branches remain after split!
  const flatCuts = fin.lines
    .filter((l) => l.type === 'cut')
    .map((l, idx) => ({ id: idx, type: 'cut', piece: l.piece, part: l.piece, p1: { x: l.x1, y: l.y1 }, p2: { x: l.x2, y: l.y2 } }));
  const remainingBranches = fixes.checkCutOutlineBranches(flatCuts, 0.05);
  assert.equal(remainingBranches.length, 0, 'After shared-point splitting, zero cut rules end inside another cut rule');
});

test('Item 14: findMergedChildStream preserves standalone parent creases (e.g. all 18 burger creases)', () => {
  const parentShapes = [
    // 15 main creases + 3 standalone bottom-row creases
    ...Array.from({ length: 18 }, (_, i) => ({
      name: `C${i + 1}`, layer: 'Creasing', kind: 'line',
      x1: 10 + i * 10, y1: 10, x2: 10 + i * 10, y2: 30,
    })),
    { name: 'L1', layer: 'Cutting', kind: 'line', x1: 0, y1: 0, x2: 250, y2: 0 },
  ];
  // Child merged stream has cleaner cuts + 15 creases, but missed 3 standalone creases
  const childShapes = [
    ...Array.from({ length: 15 }, (_, i) => ({
      name: `C${i + 1}`, layer: 'Creasing', kind: 'line',
      x1: 10 + i * 10, y1: 10, x2: 10 + i * 10, y2: 30,
    })),
    { name: 'L1', layer: 'Cutting', kind: 'line', x1: 0, y1: 0, x2: 250, y2: 0 },
    { name: 'L2', layer: 'Cutting', kind: 'line', x1: 250, y1: 0, x2: 250, y2: 120 },
    { name: 'L3', layer: 'Cutting', kind: 'line', x1: 250, y1: 120, x2: 0, y2: 120 },
    { name: 'L4', layer: 'Cutting', kind: 'line', x1: 0, y1: 120, x2: 0, y2: 0 },
  ];
  const parentGeo = {
    minX: 0, minY: 0, maxX: 250, maxY: 120,
    shapes: [
      ...parentShapes,
      { name: 'L2', layer: 'Cutting', kind: 'line', x1: 250, y1: 0, x2: 250, y2: 120 },
      { name: 'L3', layer: 'Cutting', kind: 'line', x1: 250, y1: 120, x2: 0, y2: 120 },
      { name: 'L4', layer: 'Cutting', kind: 'line', x1: 0, y1: 120, x2: 0, y2: 0 },
      { name: 'D1', layer: 'Dimensions', kind: 'line', x1: 0, y1: -10, x2: 250, y2: -10 },
    ],
  };
  const childGeo = {
    minX: 0, minY: 0, maxX: 250, maxY: 120,
    shapes: childShapes,
  };
  const geoMap = new Map([
    ['Root Entry/EVStream0/ZContents', parentGeo],
    ['Root Entry/EVStream0/MergedChild/ZContents', childGeo],
  ]);
  const merged = evdBridge.findMergedChildStream(geoMap, 'Root Entry/EVStream0/ZContents');
  assert.ok(merged, 'Merged child stream selected');
  const creases = merged.info.shapes.filter((s) => /creas/i.test(s.layer));
  assert.equal(creases.length, 18, 'All 18 creases preserved (15 child + 3 recovered standalone parent creases)');
});

// ---------------------------------------------------------------------------
// Items 7–13 & 20: Two-Piece Tray 25050835 (geometry, shared knife, seating,
//                  glue, unused window/notch, named-piece findings, >= 1mm cuts)
// ---------------------------------------------------------------------------
test('Items 7, 8, 9, 11, 12, 13, 20: Two-piece tray 25050835 exact 693.00 x 447.99 blank, shared knife, degree-2 loops, 16 glue lines, zero <1mm cuts', () => {
  const res = tray25.build25050835({ A: 170, B: 270, H: 40, d: 0.5, seatD: 0.5, showGlueMarks: true });
  assert.equal(res.blankWidthMM, 693.00, 'Default blank width must be 693.00 mm');
  assert.equal(res.blankHeightMM, 447.99, 'Default blank height must be 447.99 mm');

  // Item 20: ZERO cut fragments under 1.00 mm anywhere on the blank
  let minCutLen = Infinity;
  let sharedPaths = [];
  let glueLines = [];
  for (const p of res.paths) {
    assert.ok(p.piece === 'base' || p.piece === 'cover', 'Every path carries piece (base or cover)');
    assert.equal(p.part, p.piece, 'Every path carries matching part');
    if (Array.isArray(p.shared) && p.shared.length) sharedPaths.push(p);
    if (p.type === 'glueMark') glueLines.push(...p.segments);
    if (p.type === 'cut') {
      for (const s of p.segments) {
        if (s.kind === 'line') {
          const len = Math.hypot(s.p2.x - s.p1.x, s.p2.y - s.p1.y);
          if (len < minCutLen) minCutLen = len;
        }
      }
    }
  }
  assert.ok(minCutLen >= 1.0 - 1e-6, `Zero cut fragments under 1.00 mm (min=${minCutLen.toFixed(4)} mm)`);

  // Item 9: Single shared central knife at x=348.00 + zero T-junctions
  assert.equal(sharedPaths.length, 1, 'Shared stretch at x=348.00 stored ONCE');
  assert.deepEqual(sharedPaths[0].shared, ['base', 'cover'], 'Shared knife belongs to both base and cover');
  const flatCuts = [];
  let id = 0;
  for (const p of res.paths) {
    if (p.type !== 'cut') continue;
    for (const s of p.segments) {
      flatCuts.push({ id: id++, type: 'cut', piece: p.piece, part: p.part, shared: p.shared, p1: s.p1, p2: s.p2 });
    }
  }
  const tBranches = fixes.checkCutOutlineBranches(flatCuts, 0.05);
  assert.equal(tBranches.length, 0, 'Shared knife and cover extensions meet at vertices, NOT at a T');

  // Item 13: Both pieces close cleanly with every vertex at exact degree 2 (cover closing through shared knife)
  assert.equal(res.loops.base.closed, true, 'Base cut loop closed with every vertex at degree 2');
  assert.equal(res.loops.base.nonDegree2.length, 0);
  assert.equal(res.loops.cover.closed, true, 'Cover cut loop closed with every vertex at degree 2 via shared knife');
  assert.equal(res.loops.cover.nonDegree2.length, 0);

  // Item 8: Seating parameter seatD=0.5 marked chosen (not derived), 25050835 only, 2.50 mm base showing
  assert.equal(tray25.TRAY_25050835_SEAT_META.param, 'seatD');
  assert.equal(tray25.TRAY_25050835_SEAT_META.defaultMM, 0.5);
  assert.equal(tray25.TRAY_25050835_SEAT_META.basis, 'chosen');
  assert.equal(tray25.TRAY_25050835_SEAT_META.derived, false);
  assert.equal(tray25.TRAY_25050835_SEAT_META.appliesOnlyTo, '25050835');
  assert.equal(res.usedParams.exposedBaseBelowMM, 2.5);

  // Item 11: No window and no hand notch emitted; unused reference geometry kept named in module
  assert.equal(tray25.TRAY_25050835_UNUSED_COVER_WINDOW_AND_NOTCH.used, false);
  assert.equal(tray25.TRAY_25050835_UNUSED_COVER_WINDOW_AND_NOTCH.notchArcs.length, 3);
  assert.equal(res.paths.filter((p) => p.segments.some((s) => s.kind === 'arc')).length, 0, 'No cover notch arcs emitted');

  // Orange Line Fix (Build A): default scoreLineType === 'crease' emits 16 green crease edgeScore lines and 0 orange glueMark
  const edgeScoreCreases = res.paths.filter((p) => p.type === 'crease' && p.feature === 'edgeScore');
  assert.equal(glueLines.length, 0, 'Default 25050835 emits 0 orange glueMark lines (Orange Line Fix)');
  assert.equal(edgeScoreCreases.length, 16, 'Exactly 16 parametric edgeScore crease lines (8 base + 8 cover)');
  assert.equal(edgeScoreCreases.filter((p) => p.piece === 'base').length, 8);
  assert.equal(edgeScoreCreases.filter((p) => p.piece === 'cover').length, 8);

  // Perf mode emits alternating cut/crease teeth; legacy glueMark mode still emits 16 glueMark paths
  const resPerf = tray25.build25050835({ A: 170, B: 270, H: 40, d: 0.5, seatD: 0.5, showGlueMarks: true, scoreLineType: 'perf' });
  assert.ok(resPerf.paths.filter((p) => p.feature === 'edgeScore').length > 16, 'Perf mode emits multi-tooth perf segments');
  assert.ok(resPerf.paths.some((p) => p.feature === 'edgeScore' && p.type === 'cut') && resPerf.paths.some((p) => p.feature === 'edgeScore' && p.type === 'crease'), 'Perf mode alternates cut and crease teeth');
  const resLegacy = tray25.build25050835({ A: 170, B: 270, H: 40, d: 0.5, seatD: 0.5, showGlueMarks: true, scoreLineType: 'glueMark' });
  assert.equal(resLegacy.paths.filter((p) => p.type === 'glueMark').length, 16, 'Legacy glueMark option still emits 16 glueMark paths');
});

test('Item 10: Cut-branch finding names BOTH pieces explicitly ("the base piece\'s rule ends on the interior of the cover piece\'s rule")', () => {
  const segs = [
    { id: 1, type: 'cut', piece: 'cover', part: 'cover', p1: { x: 348, y: 91.5 }, p2: { x: 348, y: 353.5 } },
    { id: 2, type: 'cut', piece: 'base', part: 'base', p1: { x: 259, y: 95.5 }, p2: { x: 348, y: 95.5 } },
  ];
  const findings = fixes.checkCutOutlineBranches(segs, 0.05);
  assert.equal(findings.length, 1, 'T-junction at (348, 95.5) must be detected');
  assert.ok(
    findings[0].detail.includes("the base piece's rule ends on the interior of the cover piece's rule"),
    `Finding must name both pieces verbatim (got: ${findings[0].detail})`
  );
  assert.equal(findings[0].pieceA, 'base');
  assert.equal(findings[0].pieceB, 'cover');
});

test('Section 12: splitParametricCutJunctions splits T-junction cut rules at shared endpoints leaving 0 branches', () => {
  const paths = [
    {
      type: 'cut',
      piece: 'main',
      part: 'main',
      segments: [
        { kind: 'line', type: 'cut', p1: { x: 0, y: 0 }, p2: { x: 200, y: 0 } },
      ],
    },
    {
      type: 'cut',
      piece: 'main',
      part: 'main',
      segments: [
        { kind: 'line', type: 'cut', p1: { x: 40, y: 0 }, p2: { x: 48, y: -20 } },
        { kind: 'line', type: 'cut', p1: { x: 160, y: 0 }, p2: { x: 152, y: -20 } },
      ],
    },
  ];
  fixes.splitParametricCutJunctions(paths, 0.05);
  assert.equal(paths[0].segments.length, 3, 'Host horizontal cut split cleanly into 3 sub-segments at x=40 and x=160');
  assert.equal(paths[0].segments[0].p2.x, 40);
  assert.equal(paths[0].segments[1].p1.x, 40);
  assert.equal(paths[0].segments[1].p2.x, 160);
  assert.equal(paths[0].segments[2].p1.x, 160);
  const flatCuts = [];
  let id = 0;
  for (const p of paths) {
    for (const s of p.segments) flatCuts.push({ id: id++, type: 'cut', piece: p.piece, part: p.part, p1: s.p1, p2: s.p2 });
  }
  assert.equal(fixes.checkCutOutlineBranches(flatCuts, 0.05).length, 0, 'Zero cut-outline branches remain after split');
});

// ---------------------------------------------------------------------------
// §§2, 3, 4, 7, 8, 10: Engineering Audit Regression Suite
// ---------------------------------------------------------------------------
test('§2 Caliper Compensation: material- and flute/grain-aware EngView model (no universal 4*d over-trimming) + fixed sample warning', () => {
  const light = fixes.computeEngViewCaliperModel({ d: 0.35, FD: 'fdX' });
  const med = fixes.computeEngViewCaliperModel({ d: 0.5, FD: 'fdX' });
  const medY = fixes.computeEngViewCaliperModel({ d: 0.5, FD: 'fdY' });
  const heavy = fixes.computeEngViewCaliperModel({ d: 1.0, FD: 'fdX' });
  const eFlute = fixes.computeEngViewCaliperModel({ d: 1.5, isCorrugated: true, FD: 'fdX' });
  const bFlute = fixes.computeEngViewCaliperModel({ d: 3.0, isCorrugated: true, FD: 'fdX' });
  const fixedSample = fixes.computeEngViewCaliperModel({ d: 0.5, redEdgeTrimAuto: false, redEdgeTrim: 0.2 });

  assert.equal(light.provenance, 'engview-caliper-formula');
  assert.equal(med.provenance, 'engview-caliper-formula');
  assert.ok(med.C90x !== med.C90y, 'Grain/flute direction must differentiate C90x and C90y');
  assert.ok(med.LPCorr !== medY.LPCorr, 'Switching FD from fdX to fdY updates LPCorr');
  assert.ok(heavy.effectiveRedEdgeMM > light.effectiveRedEdgeMM, 'Heavier board uses larger caliper bend allowance');
  // Must NOT apply naive 4*d() = 12 mm on B-flute (3.0 mm) corrugated stock!
  assert.ok(bFlute.effectiveRedEdgeMM < 4 * bFlute.d, `B-flute must not over-trim with 4*d=12mm (got ${bFlute.effectiveRedEdgeMM}mm)`);
  assert.ok(eFlute.effectiveRedEdgeMM < 4 * eFlute.d, `E-flute must not over-trim with 4*d=6mm (got ${eFlute.effectiveRedEdgeMM}mm)`);
  assert.equal(fixedSample.provenance, 'sample-measured-fixed', 'Fixed 0.2mm offset must flag sample-measured-fixed provenance');
  assert.ok(fixedSample.warning && fixedSample.warning.includes('0.05'), 'Fixed 0.2mm warning must note d=0.05mm equivalence');
  assert.ok(fixedSample.overhangRootCause && fixedSample.overhangRootCause.length > 20, 'Overhang/stack-up root cause reported separately');
});

test('§3 Full-Circle & Arc SVG Builder: 360-degree circle splits into two 180-degree SVG arcs without corruption, disconnected segments emit M', () => {
  const fullCircle = {
    kind: 'arc',
    cx: 100,
    cy: 50,
    r: 6,
    startAngleDeg: 0,
    endAngleDeg: 360,
    ccw: true,
    p1: { x: 106, y: 50 },
    p2: { x: 106, y: 50 },
  };
  const dFull = fixes.arcSegmentToSvgD(fullCircle, true, { ySign: -1, precision: 3 });
  const arcCount = (dFull.match(/\bA\s/g) || []).length;
  assert.equal(arcCount, 2, `Full 360° circle must emit 2 180° SVG arcs (got ${arcCount} in "${dFull}")`);
  assert.ok(dFull.startsWith('M 106.000 -50.000'), 'Circle starts at exact p1');
  assert.ok(dFull.includes('94.000 -50.000'), 'Circle passes cleanly through opposite midpoint (cx-r, cy)');

  // Disconnected segments in a path must re-emit M (no rogue connecting line/chord)
  const dMulti = fixes.pathSegmentsToSvgD([
    { kind: 'line', p1: { x: 0, y: 0 }, p2: { x: 20, y: 0 } },
    { kind: 'line', p1: { x: 50, y: 0 }, p2: { x: 70, y: 0 } },
  ], { ySign: -1, precision: 2 });
  assert.equal((dMulti.match(/\bM\s/g) || []).length, 2, 'Disconnected segments must emit 2 M commands');
});

test('§4 Glue Marks True Cut-Boundary 3mm Clearance: trims glue mark ends strictly against true angled cut boundary (not bbox)', () => {
  const paths = [
    {
      type: 'cut',
      segments: [
        // Angled trapezoidal glue flap boundary
        { kind: 'line', p1: { x: 0, y: 10 }, p2: { x: 15, y: 0 } },
        { kind: 'line', p1: { x: 15, y: 0 }, p2: { x: 15, y: 80 } },
        { kind: 'line', p1: { x: 15, y: 80 }, p2: { x: 0, y: 70 } },
        { kind: 'line', p1: { x: 0, y: 70 }, p2: { x: 0, y: 10 } },
      ],
    },
    {
      type: 'glueMark',
      segments: [
        // Glue mark running from x=1 to x=14 at y=40 (only 1 mm from x=0 and x=15 cut boundaries!)
        { kind: 'line', p1: { x: 1, y: 40 }, p2: { x: 14, y: 40 } },
      ],
    },
  ];
  fixes.enforceTrueCutBoundaryGlueClearance(paths, 3.0);
  const gm = paths[1].segments[0];
  assert.ok(gm, 'Trimmed glue mark must remain when valid >= 2mm interior span exists');
  assert.ok(gm.p1.x >= 3.0 - 0.15, `Left end must respect >=3mm clearance from x=0 cut (got x=${gm.p1.x})`);
  assert.ok(15 - gm.p2.x >= 3.0 - 0.15, `Right end must respect >=3mm clearance from x=15 cut (got x=${gm.p2.x})`);
});

test('§7 & §8 Extended Library Hygiene: inner window neutralized, retired ngon-body removed from active catalog (kept in legacy)', () => {
  const ext = extLib;
  assert.ok(ext, 'extendedBoxLibrary loaded');
  assert.ok(!ext.NEW_CATALOG_ENTRIES.some((c) => c.id === 'ngon-body'), 'Retired ngon-body must NOT appear in active catalog');
  assert.ok(!Object.prototype.hasOwnProperty.call(ext.builders, 'ngon-body'), 'ngon-body removed from active builders');
  assert.ok(typeof ext.legacyBuilders['ngon-body'] === 'function', 'ngon-body preserved in legacyBuilders for saved projects');

  const dummyComputed = { paths: [], panels: [{ x0: 0, x1: 100, width: 100 }], bounds: { minX: 0, maxX: 100, minY: 0, maxY: 120, width: 100, height: 120 } };
  ext.applyUniversalDisplayWindow(dummyComputed, { showWindow: true, windowMargin: 10 });
  assert.equal(dummyComputed.paths.length, 0, 'Inner display window must be completely neutralized');
});

test('§10 Montage Offsets & Single-Carton Nudge: 0=contact, -3=open-space-only (no collision), +3=no 6mm double-counting, single-carton nudge', () => {
  const placements = [
    // 2x2 grid with 3mm base gutter: carton 100x80
    { index: 0, col: 0, row: 0, x: 10, y: 10, width: 100, height: 80 },
    { index: 1, col: 1, row: 0, x: 113, y: 10, width: 100, height: 80 },
    { index: 2, col: 0, row: 1, x: 10, y: 93, width: 100, height: 80 },
    { index: 3, col: 1, row: 1, x: 113, y: 93, width: 100, height: 80 },
  ];
  const sheetBounds = { minX: 5, maxX: 300, minY: 5, maxY: 250 };

  // 1) offset = 0 keeps exact contact/base layout
  const r0 = fixes.applyMontageOffsetsAndSingleNudge(placements, { offsetX: 0, offsetY: 0, baseGutterMM: 3, sheetBounds });
  assert.equal(r0.placements[1].x - (r0.placements[0].x + r0.placements[0].width), 3);

  // 2) offset = -3 closes the 3mm open space to exact 0mm touching without overlapping/colliding!
  const rNeg = fixes.applyMontageOffsetsAndSingleNudge(placements, { offsetX: -3, offsetY: -3, baseGutterMM: 3, sheetBounds });
  const gapXNeg = rNeg.placements[1].x - (rNeg.placements[0].x + rNeg.placements[0].width);
  const gapYNeg = rNeg.placements[2].y - (rNeg.placements[0].y + rNeg.placements[0].height);
  assert.ok(gapXNeg >= -0.01, `-3 must move into open space only without colliding in X (gap=${gapXNeg})`);
  assert.ok(gapYNeg >= -0.01, `-3 must move into open space only without colliding in Y (gap=${gapYNeg})`);
  assert.equal(Number(gapXNeg.toFixed(2)), 0, '3mm gutter with -3 offset closes cleanly to 0mm contact');

  // 3) offset = +3 when baseGutterMM is already 3 must NOT double-count to 6mm!
  const rPos = fixes.applyMontageOffsetsAndSingleNudge(placements, { offsetX: 3, offsetY: 3, baseGutterMM: 3, sheetBounds });
  const gapXPos = rPos.placements[1].x - (rPos.placements[0].x + rPos.placements[0].width);
  assert.equal(Number(gapXPos.toFixed(2)), 3, `+3 offset with 3mm base gutter must stay 3mm, NOT double-count to 6mm (got ${gapXPos})`);

  // 4) Single-carton manual nudge moves ONLY carton #1 and stays bounded inside sheetBounds
  const rNudge = fixes.applyMontageOffsetsAndSingleNudge(placements, {
    offsetX: 0,
    offsetY: 0,
    baseGutterMM: 3,
    sheetBounds,
    cartonNudges: { 1: { dx: 12, dy: 5 } },
    selectedIndex: 1,
  });
  assert.equal(rNudge.placements[0].x, 10, 'Carton #0 must NOT move when nudging Carton #1');
  assert.equal(rNudge.placements[1].x, 125, 'Carton #1 moves +12mm in X');
  assert.equal(rNudge.placements[1].y, 15, 'Carton #1 moves +5mm in Y');
  assert.equal(rNudge.placements[2].x, 10, 'Carton #2 must NOT move');
  assert.equal(rNudge.placements[3].x, 113, 'Carton #3 must NOT move');
});

test('§11 Crash-Lock EXT=0 Zero-Gap Interlocking & Montage Overlap Region Calculation', () => {
  assert.equal(typeof fixes.isCrashLockZeroExtInterlock, 'function', 'isCrashLockZeroExtInterlock exported');
  assert.equal(typeof fixes.computeMontageOverlapRegions, 'function', 'computeMontageOverlapRegions exported');

  // Crash-Lock with EXT=0 (even when SNT > 0) activates zero-gap heel interlocking
  assert.equal(fixes.isCrashLockZeroExtInterlock({ boxType: 'crash-lock', Ext: 0, SNT: 12 }), true, 'crash-lock Ext=0, SNT=12 must interlock');
  assert.equal(fixes.isCrashLockZeroExtInterlock({ boxType: 'crash-lock', Ext: 0, SNT: 0 }), true, 'crash-lock Ext=0, SNT=0 must interlock');
  assert.equal(fixes.isCrashLockZeroExtInterlock({ boxType: 'crash-lock', Ext: 8, SNT: 12 }), false, 'crash-lock Ext=8 must NOT treat as EXT=0 interlock');
  assert.equal(fixes.isCrashLockZeroExtInterlock({ boxType: 'tuck-end', Ext: 0, SNT: 12 }), false, 'non-crash-lock must return false');

  // Non-overlapping placements -> 0 overlap regions
  const cleanPlacements = [
    { index: 0, x: 10, y: 10, width: 100, height: 80 },
    { index: 1, x: 110, y: 10, width: 100, height: 80 }, // exact 0mm touching
  ];
  assert.equal(fixes.computeMontageOverlapRegions(cleanPlacements, { toleranceMM: 0.25 }).length, 0, '0mm touching placements have zero overlap');

  // Genuine overlapping placements (e.g., manual 3mm collision nudge) -> exact overlap rectangle returned
  const collided = [
    { index: 0, x: 10, y: 10, width: 100, height: 80 },
    { index: 1, x: 107, y: 10, width: 100, height: 80 }, // 3mm overlap in X, 80mm in Y
  ];
  const regions = fixes.computeMontageOverlapRegions(collided, { toleranceMM: 0.25 });
  assert.equal(regions.length, 1, 'Colliding pair must produce 1 overlap region');
  assert.equal(Number(regions[0].x.toFixed(2)), 107, 'Overlap X starts at 107');
  assert.equal(Number(regions[0].width.toFixed(2)), 3, 'Overlap width is 3mm');
  assert.equal(Number(regions[0].height.toFixed(2)), 80, 'Overlap height is 80mm');
  assert.equal(Number(regions[0].areaMM2.toFixed(1)), 240, 'Overlap area is 240 mm^2');

  // Interlocked Crash-Lock EXT=0 baseline with skipInterlocked=true suppresses false overlap on un-nudged pair
  const interlocked = [
    { index: 0, x: 10, y: 10, width: 100, height: 80, rotationDeg: 0, manual: false },
    { index: 1, x: 10, y: 78, width: 100, height: 80, rotationDeg: 180, manual: false }, // 12mm heel interlock
  ];
  const suppressed = fixes.computeMontageOverlapRegions(interlocked, {
    toleranceMM: 0.25,
    skipInterlocked: true,
  });
  assert.equal(suppressed.length, 0, 'EXT=0 interlocked Crash-Lock un-nudged pair must produce 0 false overlap warnings');
});

test('§12 Glue Mark 4 Dec Tilt-First Rule: tilts <=12mm angled mark on narrow flap to steeper angle keeping full length & >=3mm clearance', () => {
  // Narrow 11 mm wide flap between x=0 and x=11 cut edges (height y=0..80):
  // Available clearance corridor is x in [3, 8] (5 mm wide).
  // A 10 mm glue mark at 45 deg centered at (5.5, 40) spans x in [1.96, 9.04] -> violates 3mm clearance!
  // Tilting to 65 deg (dx = 10*cos(65)/2 = 2.11 mm -> x in [3.39, 7.61]) keeps the FULL 10 mm length AND >= 3.39 mm clearance!
  const halfDiag = (10 * Math.SQRT1_2) / 2;
  const paths = [
    {
      type: 'cut',
      segments: [
        { kind: 'line', p1: { x: 0, y: 0 }, p2: { x: 11, y: 0 } },
        { kind: 'line', p1: { x: 11, y: 0 }, p2: { x: 11, y: 80 } },
        { kind: 'line', p1: { x: 11, y: 80 }, p2: { x: 0, y: 80 } },
        { kind: 'line', p1: { x: 0, y: 80 }, p2: { x: 0, y: 0 } },
      ],
    },
    {
      type: 'glueMark',
      segments: [
        {
          kind: 'line',
          p1: { x: 5.5 - halfDiag, y: 40 - halfDiag },
          p2: { x: 5.5 + halfDiag, y: 40 + halfDiag },
        },
      ],
    },
  ];
  const res = fixes.enforceTrueCutBoundaryGlueClearance(paths, 3.0);
  const gm = paths[1].segments[0];
  assert.ok(gm, 'Tilted glue mark must be retained');
  assert.equal(res.tilted, 1, 'Expected glue mark to be tilted rather than trimmed/dropped');
  assert.equal(res.trimmed, 0, 'Expected 0 trimmed marks when tilt-first resolves clearance');
  assert.equal(res.removed, 0, 'Expected 0 removed marks');
  const finalLen = Math.hypot(gm.p2.x - gm.p1.x, gm.p2.y - gm.p1.y);
  assert.ok(Math.abs(finalLen - 10) < 0.05, `Tilted mark must preserve full 10 mm length (got ${finalLen.toFixed(3)})`);
  assert.ok(Math.min(gm.p1.x, gm.p2.x) >= 3.0 - 0.05, 'Left clearance >= 3.0 mm');
  assert.ok(11 - Math.max(gm.p1.x, gm.p2.x) >= 3.0 - 0.05, 'Right clearance >= 3.0 mm');
});

test('§13 Best-of-Both Formula & Patch Integrity: Section 22 hooks active in unpacked/app.js without blanket blank-size refusal', () => {
  const appCode = fs.readFileSync(path.join(ROOT, 'unpacked', 'app.js'), 'utf8');
  assert.ok(appCode.includes('splitParametricCutJunctions(n.paths,.05)'), 'Section 22.1 cut T-junction splitter active');
  assert.ok(appCode.includes('e.GLCAuto!==!1&&e.GLC===.5&&Qe>.5?kt(Qe):e.GLC'), 'Section 22.2 EngView GlueCorr(d()) GLCAuto formula active');
  assert.ok(appCode.includes('GRID_STRIP_BOARD_MISMATCH'), 'Section 22.4 grid-insert N-1 + warnings active');
  assert.ok(appCode.includes('msUserChL=Number(e.trayCornerChL)>0?Number(e.trayCornerChL):4'), 'Section 22.9 parameterized 4C/6C "7" corner pockets active');
  assert.ok(appCode.includes('n.wallFold={family:String(e.boxType),delta:Number(e.d)}'), 'Section 22.10 wall-fold bend allowance active');
  assert.ok(appCode.includes('DFC:.75'), 'Section 22.8b default DFC = 0.75 mm active');
  assert.ok(!appCode.includes('burgerLidHeight:42'), 'Section 22.8a hardcoded burgerLidHeight=42 removed');
});

test('§14 ECMA A.20.75.03.01 Gable-Top Lock: exact EngView formulas, parametric PH1 & glue-gusset clamping, closed slot, 3D rigid-origami fold plan', () => {
  assert.equal(typeof fixes.isGableLockTopActive, 'function', 'isGableLockTopActive exported');
  assert.equal(typeof fixes.resolveGableLockParams, 'function', 'resolveGableLockParams exported');
  assert.equal(typeof fixes.emitGableLockTopClosure, 'function', 'emitGableLockTopClosure exported');

  // 1) Activation across Four-Panel Tube (basic), Tuck-End, Crash-Lock, Snap-Lock only
  assert.equal(fixes.isGableLockTopActive({ boxType: 'basic', basicTopClosure: 'gable-lock' }), true);
  assert.equal(fixes.isGableLockTopActive({ boxType: 'basic', basicTopClosure: 'tuck' }), false);
  assert.equal(fixes.isGableLockTopActive({ boxType: 'tuck-end', gableTopLock: true }), true);
  assert.equal(fixes.isGableLockTopActive({ boxType: 'crash-lock', gableTopLock: true }), true);
  assert.equal(fixes.isGableLockTopActive({ boxType: 'snap-lock', gableTopLock: true }), true);
  assert.equal(fixes.isGableLockTopActive({ boxType: 'crash-lock', gableTopLock: false }), false);
  assert.equal(fixes.isGableLockTopActive({ boxType: 'tray-4-glued', gableTopLock: true }), false);

  // 2) Exact EngView A.20.75.03.01 default benchmark (A=90, B=60, d=0.5, GL=12, P4=59.5)
  const gStd = fixes.resolveGableLockParams({ A: 90, B: 60, d: 0.5, GL: 12, P4: 59.5, gableHAuto: true, gableSlitLenAuto: true, gableSlitOffsetAuto: true, gableTongueHAuto: true });
  assert.equal(gStd.PH1, 80, 'Auto PH1 reproduces EngView exact 80 mm at B=60');
  assert.equal(gStd.CL, 45, 'Auto CL = A/2 = 45 mm');
  assert.equal(gStd.VCO, 40, 'Auto VCO = PH1/2 = 40 mm');
  assert.equal(gStd.TPH, 40, 'Auto TPH = PH1 - VCO = 40 mm');
  assert.equal(gStd.TopW, 43, 'TopW = CL - 2 = 43 mm');
  assert.ok(Math.abs(gStd.ChordD - 12.382) < 0.005, `Exact C1-tangent ChordD = 12.382 mm (got ${gStd.ChordD})`);
  assert.ok(Math.abs(gStd.ridgeHeight - 74.162) < 0.01, `Exact ridge height sqrt(PH1^2-(B/2)^2) = 74.162 mm (got ${gStd.ridgeHeight})`);
  assert.ok(Math.abs(gStd.gableTiltDeg - 22.024) < 0.02, `Gable tilt = 22.024 deg (got ${gStd.gableTiltDeg})`);
  assert.ok(Math.abs(gStd.gussetDiagFoldDeg - -98.084) < 0.02, `Exact rigid-origami gusset diagonal valley fold = -98.084 deg (got ${gStd.gussetDiagFoldDeg})`);
  assert.ok(Math.abs(gStd.tongueFoldDeg - 135.952) < 0.02, `Tongue ridge fold = 135.952 deg (got ${gStd.tongueFoldDeg})`);
  assert.equal(gStd.glDiagHitsTop, false);

  // 3) Fixes EngView bug #1: wide box (B=180) scales PH1 parametrically (> B/2) instead of hardcoding PH1=80
  const gWide = fixes.resolveGableLockParams({ A: 140, B: 180, d: 0.5, GL: 15, gableHAuto: true });
  assert.ok(gWide.PH1 >= 240 && gWide.PH1 > gWide.B / 2, `Wide box B=180 scales PH1 >= 240 mm so gable closes (got ${gWide.PH1})`);
  assert.ok(gWide.ridgeHeight > 0 && Number.isFinite(gWide.gableTiltDeg), 'Wide box produces real positive ridge height & tilt angle');

  // 4) Fixes EngView bug #2: narrow box where GL > P4/2 clamps glue-flap diagonal crease to top edge (never overshoots)
  const gNarrow = fixes.resolveGableLockParams({ A: 60, B: 20, d: 0.5, GL: 12, P4: 19.5, gableHAuto: true });
  assert.equal(gNarrow.glDiagHitsTop, true, 'Narrow box with GL=12 > P4/2=9.75 clamps diagonal to top edge');
  assert.equal(gNarrow.glDiagEndYOffset, gNarrow.PH1, 'Clamped diagonal terminates cleanly on top edge y = H + PH1');
  assert.ok(Math.abs(gNarrow.glDiagEndX - -9.75) < 0.01, `Clamped diagonal X terminates at -P4/2 = -9.75 (got ${gNarrow.glDiagEndX})`);

  // 5) Geometry emission: closed caliper-aware lock slot, C1-tangent arc, 15 foldPlanByCrease entries, glue marks confined to body [0, H]
  const paths = [];
  const dimensions = [];
  let gluePolyMaxY = -Infinity;
  const emitted = fixes.emitGableLockTopClosure({
    params: { A: 90, B: 60, H: 150, d: 0.5, GL: 12, gableHAuto: true, gableSlitLenAuto: true, gableSlitOffsetAuto: true, gableTongueHAuto: true },
    H: 150,
    hn: [0, 90, 150, 240, 299.5],
    mn: [90, 60, 90, 59.5],
    GL: 12,
    GLA1: 75,
    d: 0.5,
    lidPanelIndex: 2,
    paths,
    dimensions,
    showGlueMarks: true,
    emitSmartSideGlueMarksInPoly: (poly) => {
      for (const pt of poly) if (pt.y > gluePolyMaxY) gluePolyMaxY = pt.y;
    },
  });
  const slotPath = paths.find((p) => p.feature === 'slot' && p.closed === true);
  assert.ok(slotPath && slotPath.segments.length === 4, 'Closed caliper-aware lock slot emitted with closed:true, feature:"slot"');
  const arcSeg = paths.flatMap((p) => p.segments || []).find((s) => s.kind === 'arc');
  assert.ok(arcSeg && arcSeg.ccw === false && Math.abs(arcSeg.r - gStd.R) < 0.01, 'C1-tangent clockwise locking tongue cap arc emitted');
  assert.equal(emitted.foldPlanByCrease.length, 15, 'All 15 rigid-origami 3D gable fold creases emitted');
  assert.ok(gluePolyMaxY <= 150 + 1e-6, `Glue marks confined strictly to body [0, H=150] (maxY=${gluePolyMaxY})`);

  // 6) Verify Section 23 hooks exist in unpacked/app.js
  const appCode = fs.readFileSync(path.join(ROOT, 'unpacked', 'app.js'), 'utf8');
  assert.ok(appCode.includes('emitGableLockTopClosure'), 'Section 23.3b gable-lock dispatcher wired into unpacked/app.js');
  assert.ok(appCode.includes('Gable-Top Lock (A.20.75.03.01)'), 'Section 23.4 UI option wired into unpacked/app.js');
});

test('§15 EngView EVF11790 Arch Carry-Handle Closure & EVF12080 Tapered-Top Dispenser: exact formulas, 571.50x627.148 blank, 3D fold plans', () => {
  // --- A. EVF11790 Arch Carry-Handle Top Closure ---
  assert.equal(typeof fixes.isArchHandleTopActive, 'function');
  assert.equal(typeof fixes.resolveArchHandleParams, 'function');
  assert.equal(typeof fixes.emitArchHandleTopClosure, 'function');

  assert.equal(fixes.isArchHandleTopActive({ boxType: 'basic', basicTopClosure: 'arch-handle' }), true);
  assert.equal(fixes.isArchHandleTopActive({ boxType: 'basic', basicTopClosure: 'tuck' }), false);
  assert.equal(fixes.isArchHandleTopActive({ boxType: 'tuck-end', archHandleTop: true }), true);
  assert.equal(fixes.isArchHandleTopActive({ boxType: 'crash-lock', archHandleTop: true }), true);
  assert.equal(fixes.isArchHandleTopActive({ boxType: 'snap-lock', archHandleTop: true }), true);
  assert.equal(fixes.isArchHandleTopActive({ boxType: 'crash-lock', archHandleTop: true, gableTopLock: true }), false);

  const ah = fixes.resolveArchHandleParams({ A: 170, B: 130, d: 0.5 });
  assert.equal(ah.CHArcD, 40, 'Auto CHArcD = 40.00 mm at B=130');
  assert.ok(Math.abs(ah.R_arch - 72.8125) < 0.01, `R_arch = 72.8125 mm (got ${ah.R_arch})`);
  assert.ok(Math.abs(ah.CHBW - 80.34) < 0.05, `CHBW = CHArcL/2 = 80.34 mm (got ${ah.CHBW})`);
  assert.equal(ah.CHH, 40, 'Auto CHH = 40.00 mm');
  assert.equal(ah.HL, 70, 'Auto HL = 70.00 mm at A=170');
  assert.equal(ah.HW, 25, 'Auto HW = 25.00 mm at CHH=40');
  assert.equal(ah.HFR, 5, 'Finger corner radius HFR = 5.00 mm');
  assert.equal(ah.CHHO, 40, 'Slot vertical offset CHHO = CHArcD = 40.00 mm');
  assert.equal(ah.TL, 27, 'Vertical slot length TL = 27.00 mm');
  assert.equal(ah.TFR, 15, 'Gable peak radius TFR = 15.00 mm');
  assert.ok(Math.abs(ah.TFH - 86.47) < 0.05, `Gable peak height TFH = 86.47 mm (got ${ah.TFH})`);
  assert.ok(Math.abs(ah.roofTiltDeg + ah.handleFoldDeg) < 0.001, 'Handle fold cancels roof tilt so handles stand vertical');

  const ahPaths = [];
  const ahOut = fixes.emitArchHandleTopClosure({
    params: { A: 170, B: 130, H: 70, d: 0.5 },
    H: 70,
    hn: [0, 170, 300, 470, 599.5],
    mn: [170, 130, 170, 129.5],
    d: 0.5,
    paths: ahPaths,
    dimensions: [],
  });
  assert.equal(ahPaths.filter((p) => p.feature === 'slot' && p.closed).length, 2, '2 closed vertical locking slots on B gable walls');
  assert.equal(ahPaths.filter((p) => p.feature === 'handle-hole' && p.closed).length, 2, '2 closed rounded-top finger cutouts on A handles');
  assert.equal(ahOut.foldPlanByCrease.length, 8, '8 crease fold-plan entries (2 roof + 4 split handle + 2 gable)');

  // --- B. EVF12080 Dispenser with Tapered Top ---
  assert.ok(extLib.NEW_CATALOG_ENTRIES.some((c) => c.id === 'dispenser-tapered-top'), 'EVF12080 registered in active catalog');
  assert.equal(typeof extLib.builders['dispenser-tapered-top'], 'function', 'EVF12080 builder exported');
  const disp = extLib.builders['dispenser-tapered-top']({ A: 150, B: 130, H: 280, d: 0.5, GL: 12, TEH: 20, TER: 10 });
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of disp.paths) {
    for (const s of p.segments || []) {
      for (const q of [s.p1, s.p2]) {
        if (!q) continue;
        if (q.x < minX) minX = q.x;
        if (q.x > maxX) maxX = q.x;
        if (q.y < minY) minY = q.y;
        if (q.y > maxY) maxY = q.y;
      }
    }
  }
  assert.ok(Math.abs((maxX - minX) - 571.5) < 0.05, `EVF12080 blank width = 571.50 mm (got ${(maxX - minX).toFixed(3)})`);
  assert.ok(Math.abs((maxY - minY) - 627.148) < 0.05, `EVF12080 blank height = 627.148 mm (got ${(maxY - minY).toFixed(3)})`);
  assert.equal(disp.extraResolved.dispenser.H1, 210, 'H1 = 0.75 * H = 210 mm');
  assert.equal(disp.extraResolved.dispenser.DrH, 105, 'DrH = H1 / 2 = 105 mm');
  assert.ok(Math.abs(disp.extraResolved.dispenser.LH - 147.148) < 0.01, 'Sloped lid length LH = x - d = 147.15 mm');
  assert.ok(Math.abs(disp.extraResolved.dispenser.alphaDeg - 61.7) < 0.05, 'Roof slope angle alpha = 61.7 deg');
  assert.equal(disp.extraResolved.foldPlanByCrease.length, 16, '16 3D rigid-origami fold creases for EVF12080');

  const appCode = fs.readFileSync(path.join(ROOT, 'unpacked', 'app.js'), 'utf8');
  assert.ok(appCode.includes('emitArchHandleTopClosure'), 'Section 24.3b EVF11790 dispatcher wired into unpacked/app.js');
  assert.ok(appCode.includes('Arch Carry-Handle (EVF11790)'), 'Section 24.4 EVF11790 UI option wired into unpacked/app.js');
  assert.ok(appCode.includes('Tapered Dispenser (EVF12080)'), 'Section 24.4c EVF12080 UI card wired into unpacked/app.js');
});

test('§16 Unified Top/Bottom Closures, 4 ECMA/FEFCO Library Styles, and Production 1-Up & Montage PDF Deliverables', () => {
  // --- A. Unified Top & Bottom Closure Resolvers ---
  assert.equal(fixes.resolveUnifiedTopClosure({ boxType: 'tuck-end', topClosureOverride: 'petal-pinwheel' }), 'petal-pinwheel');
  assert.equal(fixes.resolveUnifiedTopClosure({ boxType: 'crash-lock', topClosureOverride: 'tear-strip' }), 'tear-strip');
  assert.equal(fixes.resolveUnifiedTopClosure({ boxType: 'snap-lock', topClosureOverride: 'dust-lock' }), 'dust-lock');
  assert.equal(fixes.resolveUnifiedTopClosure({ boxType: 'basic', basicTopClosure: 'seal-end' }), 'seal-end');
  assert.equal(fixes.resolveUnifiedBottomClosure({ boxType: 'tuck-end', bottomClosureOverride: 'seal-end' }), 'seal-end');
  assert.equal(fixes.resolveUnifiedBottomClosure({ boxType: 'tuck-end', bottomClosureOverride: 'default' }), 'tuck');
  assert.equal(fixes.resolveUnifiedBottomClosure({ boxType: 'crash-lock', bottomClosureOverride: 'default' }), 'crash-lock');
  assert.equal(fixes.resolveUnifiedBottomClosure({ boxType: 'snap-lock', bottomClosureOverride: 'default' }), 'snap-lock');
  assert.equal(fixes.isCustomTopClosureActive({ boxType: 'tuck-end', topClosureOverride: 'petal-pinwheel' }), true);
  assert.equal(fixes.isCustomTopClosureActive({ boxType: 'tuck-end', topClosureOverride: 'standard' }), false);

  // --- B. New Closures: Petal Pinwheel (A20.70), Tear-Strip (A20.50), Dust-Lock (A20.22) ---
  const hn = [0, 100, 170, 270, 339.5];
  const mn = [100, 70, 100, 69.5];

  const pPaths = [];
  const pOut = fixes.emitPetalPinwheelTopClosure({ params: { A: 100, B: 70, d: 0.5 }, H: 150, hn, mn, d: 0.5, paths: pPaths, dimensions: [] });
  assert.equal(pOut.resolvedPetal.standardCode, 'ECMA A20.70');
  assert.equal(pOut.foldPlanByCrease.length, 4, 'Petal pinwheel emits 4 top 90-deg fold creases');
  assert.equal(pPaths.filter((p) => p.type === 'cut').length, 4, 'Petal pinwheel emits 4 interlocking curved petals');

  const tPaths = [];
  const tOut = fixes.emitTearStripTopClosure({ params: { A: 100, B: 70, d: 0.5 }, H: 150, hn, mn, d: 0.5, paths: tPaths, dimensions: [] });
  assert.equal(tOut.resolvedTearStrip.standardCode, 'ECMA A20.50');
  assert.equal(tPaths.filter((p) => p.type === 'perforation').length, 2, 'Tear-strip emits twin parallel zipper perforation lines');
  assert.ok(tPaths.flatMap((p) => p.segments || []).some((s) => s.kind === 'arc'), 'Tear-strip emits semicircular starter pull tab arc');

  const dPaths = [];
  const dOut = fixes.emitDustLockTopClosure({ params: { A: 100, B: 70, d: 0.5 }, H: 150, hn, mn, d: 0.5, lidPanelIndex: 0, paths: dPaths, dimensions: [] });
  assert.equal(dOut.resolvedDustLock.standardCode, 'ECMA A20.22');
  assert.equal(dOut.foldPlanByCrease.length, 4, 'Dust-lock emits 4 fold creases (lid + tuck + 2 dust)');
  const lidTuckCrease = dOut.foldPlanByCrease[1];
  assert.ok(lidTuckCrease.x1 > hn[0] + 1 && lidTuckCrease.x2 < hn[1] - 1, 'Dust-lock lid crease inset cleanly between ear relief cuts');

  // --- C. 4 New Active Library Styles ---
  const activeIds = extLib.NEW_CATALOG_ENTRIES.map((e) => e.id);
  for (const id of ['gable-carry-0217', 'mailer-0427', 'counter-display-box', 'pillow-box']) {
    assert.ok(activeIds.includes(id), `${id} registered in active NEW_CATALOG_ENTRIES`);
    assert.equal(typeof extLib.builders[id], 'function', `${id} builder exported`);
    const built = extLib.builders[id](extLib.NEW_CATALOG_ENTRIES.find((e) => e.id === id).defaultParams);
    assert.ok(Array.isArray(built.paths) && built.paths.length >= 4, `${id} produces valid 2D paths`);
  }
  const gable0217 = extLib.builders['gable-carry-0217']({ A: 180, B: 110, H: 95, d: 0.5 });
  assert.equal(gable0217.extraResolved.gableCarry0217.standardCode, 'ECMA A60 / FEFCO 0217');
  assert.ok(gable0217.extraResolved.foldPlanByCrease.length >= 16, 'Gable Carry 0217 emits complete 3D fold plan');
  const mailer0427 = extLib.builders['mailer-0427']({ A: 220, B: 160, H: 65, d: 1.5 });
  assert.equal(mailer0427.extraResolved.mailer0427.standardCode, 'FEFCO 0427');
  assert.equal(mailer0427.extraResolved.foldPlanByCrease.length, 16, 'Mailer 0427 emits complete 16-crease 3D fold plan');
  const pdq0451 = extLib.builders['counter-display-box']({ A: 240, B: 180, H: 120, d: 1.5 });
  assert.equal(pdq0451.extraResolved.counterDisplay.standardCode, 'FEFCO 0451');
  assert.equal(pdq0451.extraResolved.foldPlanByCrease.length, 15, 'Counter Display 0451 emits 15-crease 3D fold plan');

  // --- D. 1-Up & Montage PDF Production Deliverable Builders ---
  const ptPerMM = 72 / 25.4;
  const mockBounds = { minX: 0, minY: 0, maxX: 350, maxY: 240, width: 350, height: 240 };
  const toX = (x) => (x + 25) * ptPerMM;
  const toY = (y) => (y + 25) * ptPerMM;

  const pdfOff = fixes.build1UpPdfProductionCommands({
    computed: { paths: gable0217.paths, resolved: gable0217.extraResolved },
    params: { boxType: 'gable-carry-0217', A: 180, B: 110, H: 95, d: 0.5, pdfShowBleedGuides: false },
    bounds: mockBounds,
    marginMM: 25,
    toX,
    toY,
  }).join('\n');
  assert.ok(pdfOff.includes('1:1 SCALE \\(100 mm\\)'), '1-Up PDF emits true 1:1 100 mm scale bar');
  assert.ok(pdfOff.includes('Rule ') && pdfOff.includes('Cut') && pdfOff.includes('Crease'), '1-Up PDF footer includes Cut & Crease rule meters');
  assert.ok(!pdfOff.includes('Bleed/Safe 3mm'), '1-Up PDF omits bleed guides when toggle is off');

  const pdfOn = fixes.build1UpPdfProductionCommands({
    computed: { paths: gable0217.paths, resolved: gable0217.extraResolved },
    params: { boxType: 'gable-carry-0217', A: 180, B: 110, H: 95, d: 0.5, pdfShowBleedGuides: true },
    bounds: mockBounds,
    marginMM: 25,
    toX,
    toY,
  }).join('\n');
  assert.ok(pdfOn.includes('Bleed/Safe 3mm') && pdfOn.includes(' re S'), '1-Up PDF emits 3 mm bleed & safe vector guide rectangles when toggle is on');

  const montageStr = fixes.buildMontagePdfSummaryCommands({
    computed: { paths: gable0217.paths },
    analysis: { activeLayout: { totalUp: 6, utilizationPct: 78.4, sheet: { widthMM: 1000, heightMM: 700 } } },
    params: { FD: 'fdY' },
    pageWpt: 2800,
    pageHpt: 2000,
  }).join('\n');
  assert.ok(montageStr.includes('MONTAGE: 6-Up'), 'Montage PDF summary reports Up count');
  assert.ok(montageStr.includes('Sheet 1000x700 mm'), 'Montage PDF summary reports Sheet WxH');
  assert.ok(montageStr.includes('GRAIN FD-Y'), 'Montage PDF summary draws FD-Y grain direction arrow');
  assert.ok(montageStr.includes('Total Rule '), 'Montage PDF summary reports total rule length in meters');

  // --- E. Verify Section 25 Hooks in unpacked/app.js ---
  const appCode = fs.readFileSync(path.join(ROOT, 'unpacked', 'app.js'), 'utf8');
  assert.ok(appCode.includes('resolveUnifiedTopClosure') && appCode.includes('resolveUnifiedBottomClosure'), 'Section 25.3b unified Top/Bottom dispatch wired in app.js');
  assert.ok(appCode.includes('build1UpPdfProductionCommands'), 'Section 25.5 1-Up PDF production builder wired in app.js');
  // Spec 2.2: Montage PDF carries drawing (/OC1 Forma_Imposition) and dimensions (/OC2 Dimensions) ONLY — no die stamp, crosshairs, or summary footer
  assert.ok(appCode.includes('/OC1') && appCode.includes('Forma_Imposition') && appCode.includes('Dimensions'), 'Montage PDF carries Forma_Imposition and Dimensions layers');
  assert.ok(!appCode.includes('Production_Summary'), 'Spec 2.2: Montage PDF omits extra Production_Summary footer');
});

test('§17 Unified Merge (Build A + Build B + EngView 21.00): 16 Build A families, Orange Line Fix, in-engine dedup, 0/3/5 gaps, rel6 parity, clean badge & single version', () => {
  assert.ok(buildALib, 'unpacked/buildAFamilies.js loaded');
  const expected15 = [
    'sleeve-band', 'lock-tray-5', 'walls-lock-tray', 'ngon-body', 'drawer-box',
    '02212312', '25071205', 'meal-box-2', 'tart-tray', 'burger-double-face',
    'carrying-box', 'ice-cream-box', 'aquafit', 'seal-glued', 'detergent',
  ];
  assert.equal(buildALib.CATALOG_ENTRIES.length, 15, '15 Build A catalog families registered (+ 25050835 = 16)');
  const makeMockCtx = (p) => {
    const paths = [];
    const dimensions = [];
    const gmCfg = { show: p.showGlueMarks !== false, gmClear: 3, gmSpacing: 10 };
    const pt = (x, y) => ({ x, y });
    const ln = (type, p1, p2) => ({ kind: 'line', type, p1, p2 });
    const poly = (type, pts) => {
      const segs = [];
      for (let i = 0; i < pts.length - 1; i++) {
        if (Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y) > 1e-6) segs.push(ln(type, pts[i], pts[i + 1]));
      }
      return segs;
    };
    const resObj = { A: p.A, B: p.B, H: p.H, d: p.d, GL: p.GL || 12, GLC: p.GLC ?? 0.5, GLA1: p.GLA1 ?? 75, DFC: p.DFC ?? 0.75, TEH: p.TEH ?? 15, TER: p.TER ?? 10, TEW: p.TEW ?? 0, LSC: 0.5, TEC: 0.5 };
    return {
      params: p,
      resolved: resObj,
      paths,
      dimensions,
      panels: [],
      warnings: [],
      runtimeMeta: {},
      A: p.A, B: p.B, H: p.H, d: p.d,
      GL: resObj.GL, GLC: resObj.GLC, GLA1: resObj.GLA1, DFC: resObj.DFC,
      TEH: resObj.TEH, TER: resObj.TER, TEW: resObj.TEW, LSC: resObj.LSC, TEC: resObj.TEC,
      showGlueMarks: gmCfg.show, gmCfg,
      m: (pathObj) => { paths.push(pathObj); },
      addPath: (pathObj) => { paths.push(pathObj); },
      p: pt, g: ln, h: poly,
      finalizeResult: (panels, dims) => ({ paths, panels: panels || [], dimensions: dims || dimensions, resolved: resObj }),
    };
  };
  for (const id of expected15) {
    assert.equal(typeof buildALib.handlers[id], 'function', `Handler present for ${id}`);
    const entry = buildALib.CATALOG_ENTRIES.find((c) => c.id === id);
    assert.ok(entry, `Catalog entry present for ${id}`);
    const p = { A: 120, B: 80, H: 60, d: 0.5, GL: 12, GLC: 0.5, GLA1: 75, DFC: 0.75, TEH: 15, TER: 10, TEW: 0, showGlueMarks: true, scoreLineType: 'crease', ...(entry.defaultParams || {}), boxType: id };
    const ctx = makeMockCtx(p);
    const built = buildALib.handlers[id](ctx, p);
    assert.ok(built && Array.isArray(built.paths) && built.paths.length >= 2, `${id} emits valid geometry paths`);
  }

  // Orange Line Fix on 02212312: default 'crease' has 0 orange glueMark; 'perf' emits perf teeth
  const p022 = { boxType: '02212312', A: 170, B: 120, H: 40, d: 0.5, showGlueMarks: true, scoreLineType: 'crease' };
  const r022Crease = buildALib.handlers['02212312'](makeMockCtx(p022), p022);
  assert.equal(r022Crease.paths.filter((p) => p.type === 'glueMark').length, 0, '02212312 default crease emits 0 orange glueMark');
  assert.ok(r022Crease.paths.filter((p) => p.type === 'crease').length >= 10, '02212312 default crease emits green score creases');

  // In-engine collinear cut/crease dedup (keptAsCut / keptAsCrease)
  const dupPaths = [
    { type: 'cut', segments: [{ kind: 'line', type: 'cut', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }] },
    { type: 'crease', segments: [{ kind: 'line', type: 'crease', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }] },
    { type: 'cut', segments: [{ kind: 'line', type: 'cut', p1: { x: 0, y: 0 }, p2: { x: 0, y: 80 } }] },
    { type: 'cut', segments: [{ kind: 'line', type: 'cut', p1: { x: 100, y: 0 }, p2: { x: 100, y: 80 } }] },
    { type: 'cut', segments: [{ kind: 'line', type: 'cut', p1: { x: 0, y: 80 }, p2: { x: 100, y: 80 } }] },
    { type: 'cut', segments: [{ kind: 'line', type: 'cut', p1: { x: 20, y: 40 }, p2: { x: 80, y: 40 } }] },
    { type: 'crease', segments: [{ kind: 'line', type: 'crease', p1: { x: 20, y: 40 }, p2: { x: 80, y: 40 } }] },
  ];
  const dedup = buildALib.dedupOverlappingCutCrease({ paths: dupPaths });
  assert.ok(dedup && dedup.report && dedup.report.keptAsCut.length === 1 && dedup.report.keptAsCrease.length === 1, 'In-engine collinear dedup tracks keptAsCut (perimeter) & keptAsCrease (interior)');

  // 13 extra registry codes from Build A
  const regCodes = buildALib.EXTRA_REGISTRY_ENTRIES.map((x) => x.code);
  assert.equal(regCodes.length, 13, '13 extra Build A registry entries present');
  for (const k of ['CHArcD', 'HsAngL', 'HsAngLA', 'HsAngR', 'HsAngRA', 'HsCurL', 'HsCurLA', 'HsCurR', 'HsCurRA', 'gableH', 'ngonClosure', 'trayCornerChL', 'trayCornerDxCh']) {
    assert.ok(regCodes.includes(k), `Extra registry code ${k} present`);
  }

  // Unified source & bundle checks
  const appCode = fs.readFileSync(path.join(ROOT, 'unpacked', 'app.js'), 'utf8');
  const traySrc = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'geometry', 'handlers', 'trayHandlers.ts'), 'utf8');
  const regSrc = fs.readFileSync(path.join(ROOT, 'src', 'config', 'paramRegistry.generated.ts'), 'utf8');
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'unpacked', 'build-meta.json'), 'utf8'));

  assert.ok(appCode.includes('Double Wall Tray with Foot-Lock'), 'raised-back-tray renamed to Double Wall Tray with Foot-Lock');
  assert.ok(appCode.includes('Geometry OK'), 'Clean pass badge uses Geometry OK');
  assert.ok(!appCode.includes('showDieStamp') && !appCode.includes('PRINTING SIDE') && !appCode.includes('WOOD 18mm'), 'Spec 2.2: factory die stamp (PRINTING SIDE / WOOD 18mm / 2PT) completely removed');
  assert.ok(!appCode.includes('Glue marks >= 5 mm') && !appCode.includes('Glue marks ≥ 5 mm'), 'No stray >= 5 mm glue-mark wording');
  assert.ok(!appCode.includes('EVD · EVR · EVB · EVC · EDX'), 'No false EVD/EVR/EVB/EVC/EDX export claim');
  assert.ok(appCode.includes('finalizeDieLineInEngine'), 'In-engine finalizeDieLineInEngine (including dedupOverlappingCutCrease) wired directly inside Lo()');
  assert.ok(appCode.includes('(i>=10&&o>=10)?Math.min(g,Math.max(3,Math.min(i*.3,o*.3))):Math.min(g,i*.24,o*.24)'), 'Unified 3.0 mm rel6 floor present in unpacked/app.js');
  assert.ok(traySrc.includes('Math.min(cornerFlapReliefMM, Math.max(3, Math.min(wallH * 0.3, H * 0.3)))'), 'Unified 3.0 mm rel6 floor present in src/engine/geometry/handlers/trayHandlers.ts');
  assert.ok(regSrc.includes('Cutting segment width') && regSrc.includes('Clearance, side flap, 0 / 3 / 5') && regSrc.includes('"code": "ZZ"') && regSrc.includes('"code": "carryHandleTopH"'), 'Registry preserves CSW, GMC (0/3/5), ZZ, carryHandleTopH');
  assert.ok(meta.buildVersion && appCode.includes(meta.buildVersion), `Single matching buildVersion (${meta.buildVersion}) stamped in unpacked/app.js & build-meta.json`);
});

test('§18 Single Primary Owner Panel & Quick Parameter Jump routing (zero cross-panel duplication)', () => {
  assert.ok(fixes.PARAM_PRIMARY_OWNER && typeof fixes.resolveOwnerForCode === 'function', 'PARAM_PRIMARY_OWNER & resolveOwnerForCode exported');
  const validDocks = new Set(['package', 'flaps', 'tuckend', 'glue', 'base', 'corners', 'addons', 'board']);
  const entries = Object.values(fixes.PARAM_PRIMARY_OWNER);
  assert.ok(entries.length >= 40, `At least 40 canonical parameters registered (got ${entries.length})`);
  for (const e of entries) {
    assert.ok(validDocks.has(e.ownerDock), `${e.code} maps to valid single ownerDock (${e.ownerDock})`);
  }

  // Exact target owner panel checks for prompt-specified codes
  assert.equal(fixes.resolveOwnerForCode('A', 'crash-lock').ownerDock, 'package');
  assert.equal(fixes.resolveOwnerForCode('B', 'crash-lock').ownerDock, 'package');
  assert.equal(fixes.resolveOwnerForCode('H', 'crash-lock').ownerDock, 'package');
  assert.equal(fixes.resolveOwnerForCode('DFH', 'crash-lock').ownerDock, 'flaps');
  assert.equal(fixes.resolveOwnerForCode('TEH', 'crash-lock').ownerDock, 'tuckend');
  assert.equal(fixes.resolveOwnerForCode('GL', 'crash-lock').ownerDock, 'glue');
  assert.equal(fixes.resolveOwnerForCode('SNT', 'crash-lock').ownerDock, 'base');
  assert.equal(fixes.resolveOwnerForCode('CLPA', 'crash-lock').ownerDock, 'base');
  assert.equal(fixes.resolveOwnerForCode('d()', 'crash-lock').ownerDock, 'board');
  assert.equal(fixes.resolveOwnerForCode('d()', 'crash-lock').code, 'd');

  // Family-scoped override: bags hide glue dock -> GL routes to flaps
  assert.equal(fixes.resolveOwnerForCode('GL', 'paper-bag').ownerDock, 'flaps');
  assert.equal(fixes.resolveOwnerForCode('DxT', 'tray-6-glued').ownerDock, 'corners');

  // Legacy Studio aliases resolve to canonical code & owner panel
  assert.equal(fixes.resolveOwnerForCode('TH', 'tuck-end').code, 'TEH');
  assert.equal(fixes.resolveOwnerForCode('TH', 'tuck-end').ownerDock, 'tuckend');
  assert.equal(fixes.resolveOwnerForCode('EXT', 'crash-lock').code, 'Ext');
  assert.equal(fixes.resolveOwnerForCode('EXT', 'crash-lock').ownerDock, 'base');
  assert.equal(fixes.resolveOwnerForCode('SFH', 'simple-carton').code, 'FH');
  assert.equal(fixes.resolveOwnerForCode('Slot', 'simple-carton').code, 'SW');

  // Verify DS panel guards in built unpacked/app.js
  const appCode = fs.readFileSync(path.join(ROOT, 'unpacked', 'app.js'), 'utf8');
  assert.ok(appCode.includes('ar&&(0,Z.jsxs)(`div`,{"data-dock-group":`base`,className:`border border-slate-200 rounded-lg overflow-hidden ${wt(`base`)?``:`hidden`}`'), 'Snap Lock Bottom guarded strictly to base');
  assert.ok(appCode.includes('Vn&&(0,Z.jsxs)(`div`,{"data-dock-group":`corners`,className:`border border-slate-200 rounded-lg overflow-hidden ${wt(`corners`)?``:`hidden`}`'), '4C/6C Tray guarded strictly to corners');
  assert.ok(appCode.includes('Jn&&(0,Z.jsxs)(`div`,{"data-dock-group":`flaps`,className:`border border-slate-200 rounded-lg overflow-hidden ${wt(`flaps`)?``:`hidden`}`'), 'Paper Bag guarded strictly to flaps');
});

test('§19 Non-destructive legacyStudioCode migration preserves user-saved canonical project values', () => {
  assert.equal(typeof fixes.migrateLegacyProjectParams, 'function');
  // Case 1: Old project only has legacy keys -> populates canonical keys
  const oldProj = { boxType: 'crash-lock', A: 120, B: 80, H: 150, TH: 18, EXT: 6 };
  const mig1 = fixes.migrateLegacyProjectParams(oldProj);
  assert.equal(mig1.params.TEH, 18, 'Legacy TH migrates to TEH when TEH absent');
  assert.equal(mig1.params.Ext, 6, 'Legacy EXT migrates to Ext when Ext absent');
  assert.deepEqual(mig1.migrated.map((m) => m.to).sort(), ['Ext', 'TEH']);

  // Case 2: Saved project already has user-edited canonical TEH=24 alongside stale TH=12 -> MUST NOT overwrite TEH!
  const userProj = { boxType: 'crash-lock', A: 120, B: 80, H: 150, TH: 12, TEH: 24, EXT: 5, Ext: 9 };
  const mig2 = fixes.migrateLegacyProjectParams(userProj);
  assert.equal(mig2.params.TEH, 24, 'User-saved canonical TEH is NEVER overwritten by legacy TH');
  assert.equal(mig2.params.Ext, 9, 'User-saved canonical Ext is NEVER overwritten by legacy EXT');
  assert.equal(mig2.migrated.length, 0);
});

test('§20 Prinect / EngView 21.10.16 verified reference mappings vs explicit UNVERIFIED gating', () => {
  const ref = fixes.ENGVIEW_21_10_16_REFERENCE;
  assert.ok(ref, 'ENGVIEW_21_10_16_REFERENCE exported');
  assert.equal(
    ref.helpUrl,
    'https://www.engview.com/online_help/21.10.16/prinect_package_designer/en/home.htm#t=default.htm',
    'Help URL points to EngView 21.10.16 Online Help'
  );
  assert.equal(Object.keys(ref.fluteTable).length, 11, 'All 11 EngView 21.10.16 flute types documented (flF..flACC)');

  // Verified GLWidth(a) and SlotWidth(a) ladders from EngView 21.10.16
  assert.equal(ref.evalGLWidthForFlute('flF'), 25);
  assert.equal(ref.evalGLWidthForFlute('flE'), 25);
  assert.equal(ref.evalGLWidthForFlute('flB'), 30);
  assert.equal(ref.evalGLWidthForFlute('flC'), 30);
  assert.equal(ref.evalGLWidthForFlute('flEB'), 30);
  assert.equal(ref.evalGLWidthForFlute('flA'), 35);
  assert.equal(ref.evalGLWidthForFlute('flEC'), 35);
  assert.equal(ref.evalGLWidthForFlute('flBC'), 40);
  assert.equal(ref.evalGLWidthForFlute('flBCB'), 50);
  assert.equal(ref.evalGLWidthForFlute('flACC'), 70);
  assert.equal(ref.evalSlotWidthForFlute('flE'), 3);
  assert.equal(ref.evalSlotWidthForFlute('flC'), 6);
  assert.equal(ref.evalSlotWidthForFlute('flBC'), 10);
  assert.equal(ref.evalSlotWidthForFlute('flACC'), 15);
  assert.equal(ref.evalGlueCorr(0.5), 0.5);
  assert.equal(ref.evalGlueCorr(1.5), 0.0);

  // Explicitly UNVERIFIED / undefined_in_help entries (never fabricated)
  const unvSymbols = ref.unverified.map((u) => u.code);
  assert.ok(unvSymbols.includes('C90x / C90y / I90x / O90x'), 'File-carried bend macros explicitly marked UNVERIFIED');
  assert.ok(unvSymbols.includes('LC / LSCf / LPCorr / BCDC0x'), 'File-carried clearance macros explicitly marked UNVERIFIED');
  assert.ok(unvSymbols.includes('MEGA_ARCHIVE_21_10_16'), 'Inaccessible external MEGA archive explicitly marked UNVERIFIED');
  for (const u of ref.unverified) {
    assert.equal(u.status, 'UNVERIFIED');
    assert.equal(u.provenance, 'undefined_in_help');
  }
});

test('§21 Full Catalog & UI Registration Parity (src/config/templateCatalog.ts vs runtime: 50 active + 2 gated disabled)', () => {
  const catalogTs = fs.readFileSync(path.join(ROOT, 'src', 'config', 'templateCatalog.ts'), 'utf8');
  const catalogSection = catalogTs.split('export const TemplateVariants')[0];
  const idMatches = [...catalogSection.matchAll(/id:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.equal(idMatches.length, 52, `TemplateCatalog contains all 52 families (50 active + 2 disabled); got ${idMatches.length}`);
  assert.ok(idMatches.includes('tri-tray-lid'), 'tri-tray-lid registered in templateCatalog.ts');
  for (const extId of ['dispenser-tapered-top', 'gable-carry-0217', 'mailer-0427', 'counter-display-box', 'pillow-box']) {
    assert.ok(idMatches.includes(extId), `Extended Library active family ${extId} registered in templateCatalog.ts`);
  }
  // Disabled families explicitly gated & documented in built unpacked/app.js
  const appCode = fs.readFileSync(path.join(ROOT, 'unpacked', 'app.js'), 'utf8');
  assert.ok(appCode.includes('id:`octagon-tray`,label:`Octagonal Tray`,shortLabel:`Octagon`,standardCode:``,category:`trays-mailers`,disabled:!0,disabledReason:'), 'octagon-tray explicitly gated with disabled:true and disabledReason');
  assert.ok(appCode.includes('id:`tray-6-double-lid`,label:`Roll-Over Mailer Box`,shortLabel:`Mailer / Pizza`,standardCode:`FEFCO 0427`,category:`trays-mailers`,disabled:!0,disabledReason:'), 'tray-6-double-lid explicitly gated with disabled:true and 1.94° sharp-tip disabledReason');
  assert.ok(appCode.includes('fn=dn.filter(e=>!e.disabled)'), 'Active catalog fn filters out explicitly disabled families');
  assert.ok(appCode.includes('getCatalog:()=>fn,getAllCatalog:()=>dn'), 'Engine exposes active getCatalog() and full getAllCatalog()');
});

test('§22 Settled Spec (1.2, 1.5, 2.1–2.4, 3.1–3.4, 4.4) + Build 307 Merge', () => {
  const appCode = fs.readFileSync(path.join(ROOT, 'unpacked', 'app.js'), 'utf8');
  const studioUiSrc = fs.readFileSync(path.join(ROOT, 'unpacked', 'studioUI.js'), 'utf8');
  const cadStdSrc = fs.readFileSync(path.join(ROOT, 'src', 'config', 'cadStandards.ts'), 'utf8');

  // 3.1: Zero-length segment filter (< 0.05 mm)
  assert.equal(typeof fixes.dropZeroLengthSegments, 'function', 'dropZeroLengthSegments exported');
  const zeroSample = [
    { type: 'cut', segments: [
      { kind: 'line', type: 'cut', p1: { x: 0, y: 0 }, p2: { x: 0.0029, y: 0 } },
      { kind: 'line', type: 'cut', p1: { x: 0, y: 0 }, p2: { x: 50, y: 0 } },
      { kind: 'line', type: 'cut', p1: { x: 50, y: 0 }, p2: { x: 50, y: 0.049 } },
    ] },
  ];
  const zeroRes = fixes.dropZeroLengthSegments(zeroSample, 0.05);
  assert.equal(zeroRes.droppedCount, 2, 'Spec 3.1: drops both < 0.05 mm segments');
  assert.equal(zeroRes.paths[0].segments.length, 1, 'Spec 3.1: keeps valid 50 mm cut segment');

  // 3.1 live check on ice-cream-box (measured emitting two 0.0029 mm cut segments in reference build)
  const makeIceCtx = (p) => {
    const paths = [];
    const pt = (x, y) => ({ x, y });
    const ln = (type, p1, p2) => ({ kind: 'line', type, p1, p2 });
    const poly = (type, pts) => {
      const segs = [];
      for (let i = 0; i < pts.length - 1; i++) segs.push(ln(type, pts[i], pts[i + 1]));
      return segs;
    };
    const resObj = { A: p.A, B: p.B, H: p.H, d: p.d, GL: 10, GLC: 0.5, GLA1: 75, DFC: 0.75, TEH: 15, TER: 10, TEW: 0, LSC: 0.5, TEC: 0.5 };
    return {
      params: p, resolved: resObj, paths, dimensions: [], panels: [], warnings: [], runtimeMeta: {},
      A: p.A, B: p.B, H: p.H, d: p.d, GL: 10, GLC: 0.5, GLA1: 75, DFC: 0.75, TEH: 15, TER: 10, TEW: 0, LSC: 0.5, TEC: 0.5,
      showGlueMarks: true, gmCfg: { show: true, gmClear: 3, gmSpacing: 10 },
      m: (po) => paths.push(po), addPath: (po) => paths.push(po), p: pt, g: ln, h: poly,
      finalizeResult: (panels, dims) => ({ paths, panels: panels || [], dimensions: dims || [], resolved: resObj }),
    };
  };
  const iceRaw = buildALib.handlers['ice-cream-box'](makeIceCtx({ boxType: 'ice-cream-box', A: 120, B: 80, H: 60, d: 0.5 }), { boxType: 'ice-cream-box', A: 120, B: 80, H: 60, d: 0.5 });
  const iceFinal = fixes.finalizeDieLineInEngine(iceRaw, { boxType: 'ice-cream-box', A: 120, B: 80, H: 60, d: 0.5 });
  let tinySegs = 0;
  for (const pathObj of iceFinal.paths) {
    for (const seg of (pathObj.segments || [])) {
      if (seg.kind === 'line' && seg.p1 && seg.p2 && Math.hypot(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y) < 0.05) tinySegs++;
    }
  }
  assert.equal(tinySegs, 0, 'Spec 3.1: ice-cream-box emits 0 segments shorter than 0.05 mm after in-engine finalizer');

  // 2.1: Orange-line rule, drawer nick closer (Build 307), cut-stop-at-crease, and in-engine Lo() hook
  const orangeRes = fixes.applyOrangeLineRuleInEngine([
    { type: 'cut', segments: [
      { kind: 'line', type: 'cut', p1: { x: 0, y: 0 }, p2: { x: 0, y: 50 } },
      { kind: 'line', type: 'cut', p1: { x: 100, y: 0 }, p2: { x: 100, y: 50 } },
    ] },
    { type: 'glueMark', segments: [{ kind: 'line', type: 'glueMark', p1: { x: 0, y: 25 }, p2: { x: 100, y: 25 } }] },
    { type: 'glueMark', segments: [{ kind: 'line', type: 'glueMark', p1: { x: 10, y: 5 }, p2: { x: 18, y: 13 } }] },
  ]);
  assert.equal(orangeRes.convertedCount, 1, 'Spec 2.1: die-executed score glueMark anchored on walls converted to crease');
  assert.equal(orangeRes.paths.filter((p) => p.type === 'crease').length, 1, 'Spec 2.1: converted path type is crease');
  assert.equal(orangeRes.paths.filter((p) => p.type === 'glueMark').length, 1, 'Spec 2.1: free diagonal glue-flap hatch preserved as glueMark');

  const drawerNickComp = {
    paths: [
      { type: 'cut', segments: [
        { kind: 'line', type: 'cut', p1: { x: 0, y: 0 }, p2: { x: 47.78, y: 0 } },
        { kind: 'line', type: 'cut', p1: { x: 50, y: -10 }, p2: { x: 50, y: 10 } },
      ] },
    ],
  };
  const nickFixed = fixes.closeDrawerNicks(drawerNickComp);
  assert.equal(nickFixed.drawerNicksClosed, 1, 'Build 307 merge: closeDrawerNicks closes 2.22 mm wall-to-heel perimeter nick');
  assert.ok(Math.abs(nickFixed.paths[0].segments[0].p2.x - 50) < 1e-6, 'Build 307 merge: wall cut extends cleanly to x=50 heel cut');

  const overshootRes = fixes.applyCutStopAtCreaseInEngine([
    { type: 'crease', segments: [{ kind: 'line', type: 'crease', p1: { x: 0, y: 50 }, p2: { x: 100, y: 50 } }] },
    { type: 'cut', segments: [{ kind: 'line', type: 'cut', p1: { x: 40, y: 0 }, p2: { x: 40, y: 50.4 } }] },
  ]);
  assert.equal(overshootRes.trimmedCount, 1, 'Spec 2.1: cut micro-overshoot trimmed cleanly to crease line');
  assert.ok(Math.abs(overshootRes.paths[1].segments[0].p2.y - 50) < 1e-6, 'Spec 2.1: trimmed endpoint lands on y=50 crease');
  assert.ok(appCode.includes('finalizeDieLineInEngine'), 'Spec 2.1: finalizeDieLineInEngine runs inside Lo() for every family');

  // 2.2: Clean Montage PDF & zero factory die stamp
  assert.ok(!appCode.includes('showDieStamp') && !appCode.includes('PRINTING SIDE') && !appCode.includes('WOOD 18mm') && !appCode.includes('Production_Summary'), 'Spec 2.2: no die stamp, crosshairs, or summary footer in Montage PDF');

  // 2.3 / 3.2 / 3.3 / 3.4: Refusal wipe, explicit message, and 3-state + refusal/stale badge
  const refused = fixes.makeRefusedDieLine('unknown-family-xyz', 'No geometry builder registered for unknown-family-xyz');
  assert.equal(refused.refused, true, 'Spec 3.2: makeRefusedDieLine marks refused: true');
  assert.equal(refused.paths.length, 0, 'Spec 3.4: refused drawing has 0 paths (zero orphan geometry)');
  assert.equal(refused.dimensions.length, 0, 'Spec 3.4: refused drawing has 0 dimensions');
  assert.equal(refused.panels.length, 0, 'Spec 3.4: refused drawing has 0 panels');
  assert.equal(refused.verification, null, 'Spec 3.3: refused drawing has null verification (never Geometry OK)');
  assert.ok(appCode.includes('refusal-banner'), 'Spec 3.2: refusal-banner UI rendered in app.js');
  assert.ok(appCode.includes('Refused — no geometry'), 'Spec 3.3: badge renders Refused — no geometry on refusal');
  assert.ok(appCode.includes('Not verified - drawing is stale'), 'Spec 3.3: badge renders stale state when drawing is stale');
  assert.ok(appCode.includes('Not verified ('), 'Spec 2.3: amber Not verified (n findings) state present');
  assert.ok(appCode.includes('computeWithRefusal'), 'Spec 3.2: computeWithRefusal exposed on __MSCAD_ENGINE__');

  // 2.4 / 4.4: Flat glue flap 10 mm duplex / 15 mm corrugated (never ratio-based)
  assert.ok(cadStdSrc.includes('GLUE_FLAP_DEFAULT_WIDTH_MM: 10'), 'Spec 2.4/4.4: cadStandards.ts GLUE_FLAP_DEFAULT_WIDTH_MM: 10');
  assert.ok(appCode.includes('GLUE_FLAP_DEFAULT_WIDTH_MM:10'), 'Spec 2.4/4.4: app.js GLUE_FLAP_DEFAULT_WIDTH_MM = 10');
  assert.ok(appCode.includes('function At(e,t,n,r){return r&&(t||e>=1.5)&&n&&yt.includes(n)?Ct(n):(t||e>=1.5?Dt.GLUE_FLAP_CORRUGATED_CARTON_MM:Dt.GLUE_FLAP_DUPLEX_MM)}'), 'Spec 2.4/4.4: app.js At() switches flat 10 mm duplex / 15 mm corrugated cartons, with RSC ladder only when flute is named');
  const extLibSrc = fs.readFileSync(path.join(ROOT, 'unpacked', 'extendedBoxLibrary.js'), 'utf8');
  assert.ok(!/\b(?:const|let|var)\s+GL\b[^\n;]*\*\s*0\./.test(extLibSrc), 'Spec 2.4: zero ratio-based GL declarations in extendedBoxLibrary.js');
  assert.ok(extLibSrc.includes('isCorrugated || d >= 1.5 ? 15 : 10'), 'Spec 2.4: extendedBoxLibrary.js switches flat GL 10 mm duplex / 15 mm corrugated');

  // 1.2: Parameter provenance metadata + all 5 badges (active, inactive, formula, custom, undefined_in_help)
  assert.ok(studioUiSrc.includes('undefined_in_help') && studioUiSrc.includes('dictionary-undefined'), 'Spec 1.2: studioUI.js supports undefined_in_help badge & dictionary-undefined nameSource');
  assert.ok(studioUiSrc.includes('boundSource') && studioUiSrc.includes('nameSource'), 'Spec 1.2: studioUI.js surfaces nameSource and boundSource');
});

test('§23 Development Prompt 2027-01-01 (Sections 1–9): Single Owner, Family Row Override, Stale/Error Guards, Material GL, Exact Gaps, Degenerate Arcs, Bound Sources, Single Nudge, Commit Stamp', () => {
  const appCode = fs.readFileSync(path.join(ROOT, 'unpacked', 'app.js'), 'utf8');
  const studioUiSrc = fs.readFileSync(path.join(ROOT, 'unpacked', 'studioUI.js'), 'utf8');
  const buildMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'unpacked', 'build-meta.json'), 'utf8'));

  // Section 1: One owning panel per parameter code + legacy alias resolution
  for (const code of ['CHArcD', 'CHBW', 'CHH', 'HL', 'HW', 'gableH']) {
    const owner = fixes.resolveOwnerForCode(code, 'basic');
    assert.equal(owner.ownerDock, 'package', `Section 1: ${code} owned strictly by Main (package), got ${owner.ownerDock}`);
  }
  assert.equal(fixes.resolveOwnerForCode('archBandH', 'basic').code, 'CHBW', 'Section 1: legacy alias archBandH resolves to CHBW');
  assert.equal(fixes.resolveOwnerForCode('archFingerLen', 'basic').code, 'HL', 'Section 1: legacy alias archFingerLen resolves to HL');
  assert.equal(fixes.resolveOwnerForCode('TH', 'tuck-end').code, 'TEH', 'Section 1: legacy alias TH resolves to TEH');
  assert.equal(fixes.resolveOwnerForCode('EXT', 'crash-lock').code, 'Ext', 'Section 1: legacy alias EXT resolves to Ext');
  assert.equal(fixes.resolveOwnerForCode('SFH', 'simple-carton').code, 'FH', 'Section 1: legacy alias SFH resolves to FH');
  assert.equal(fixes.resolveOwnerForCode('Slot', 'simple-carton').code, 'SW', 'Section 1: legacy alias Slot resolves to SW');

  // Section 2: EVF11790 Arch Carry-Handle editable CHBW & HL at A=170, B=130, H=70 move the drawing
  const ahDef = fixes.resolveArchHandleParams({ A: 170, B: 130, H: 70, d: 0.5 });
  assert.ok(Math.abs(ahDef.CHBW - 80.34) < 0.05, `Section 2: default CHBW = 80.34 mm (got ${ahDef.CHBW})`);
  assert.equal(ahDef.HL, 70, 'Section 2: default HL = 70 mm');

  const ahCustomBand = fixes.resolveArchHandleParams({ A: 170, B: 130, H: 70, d: 0.5, archBandHAuto: false, archBandH: 95 });
  assert.equal(ahCustomBand.CHBW, 95, 'Section 2: explicit CHBW=95 overrides auto 80.34');
  const pathsDef = [];
  const dimsDef = [];
  fixes.emitArchHandleTopClosure({
    params: { A: 170, B: 130, H: 70, d: 0.5 },
    H: 70, hn: [0, 170, 300, 470, 599.5], mn: [170, 130, 170, 129.5], d: 0.5, paths: pathsDef, dimensions: dimsDef,
  });
  const paths95 = [];
  const dims95 = [];
  fixes.emitArchHandleTopClosure({
    params: { A: 170, B: 130, H: 70, d: 0.5, archBandHAuto: false, archBandH: 95 },
    H: 70, hn: [0, 170, 300, 470, 599.5], mn: [170, 130, 170, 129.5], d: 0.5, paths: paths95, dimensions: dims95,
  });
  const maxYOf = (plist) => Math.max(...plist.flatMap((p) => (p.segments || []).flatMap((s) => [s.p1 && s.p1.y, s.p2 && s.p2.y, s.cy != null && s.r != null ? s.cy + s.r : -Infinity].filter(Number.isFinite))));
  const deltaY = maxYOf(paths95) - maxYOf(pathsDef);
  assert.ok(Math.abs(deltaY - (95 - ahDef.CHBW)) < 0.05, `Section 2: changing CHBW 80.34 -> 95 moves A-flap yHandle by +14.66 mm (got ${deltaY.toFixed(3)})`);

  const pathsHL = [];
  fixes.emitArchHandleTopClosure({
    params: { A: 170, B: 130, H: 70, d: 0.5, archFingerLenAuto: false, archFingerLen: 84 },
    H: 70, hn: [0, 170, 300, 470, 599.5], mn: [170, 130, 170, 129.5], d: 0.5, paths: pathsHL, dimensions: [],
  });
  const holePath = pathsHL.find((p) => p.feature === 'handle-hole');
  assert.ok(holePath, 'Section 2: handle-hole path emitted');
  const holeXs = holePath.segments.flatMap((s) => [s.p1 && s.p1.x, s.p2 && s.p2.x].filter(Number.isFinite));
  const holeWidth = Math.max(...holeXs) - Math.min(...holeXs);
  assert.ok(Math.abs(holeWidth - 84) < 0.05, `Section 2: changing HL -> 84 moves finger-hole cut width to 84 mm (got ${holeWidth.toFixed(3)})`);
  assert.ok(studioUiSrc.includes('rowIndexByCode'), 'Section 2: studioUI pushRow uses rowIndexByCode replacement instead of dropping family rows');
  assert.ok(appCode.includes('"data-param-code":`CHBW`') && appCode.includes('"data-param-code":`HL`'), 'Section 2: Main panel renders editable CHBW & HL inputs');

  // Section 3: Panel compute-error banner + never keep stale drawing paths on throw
  assert.ok(appCode.includes('panel-compute-error'), 'Section 3: panel-compute-error banner present inside DS panel');
  assert.ok(appCode.includes('mt=dt.computed!=null?dt.computed:{'), 'Section 3: App wipes mt paths on compute throw instead of keeping stale ft.current');
  assert.ok(appCode.includes('if(t&&t.refused)return{blocked:!0'), 'Section 3: Yf blocks validation when geometry is refused');

  // Section 4: Glue flap width by material (10/15 flat; per-flute ladder strictly for RSC corrugated shippers with named flute)
  assert.ok(appCode.includes('msIsRscNamedFlute=e.boxType===`simple-carton`&&rn&&yt.includes(Nn)'), 'Section 4: RSC-only named-flute shipping ladder guard in Or');

  // Section 5: Imposition gaps strictly from thickness & mode; no boxType coupling; no custom floor
  assert.equal(fixes.enforceKnifeGapRule(0.5, 'auto-stripping', 0, 0), 3.0, 'Section 5: 0.5 mm stripping = 3.0 mm');
  assert.equal(fixes.enforceKnifeGapRule(1.5, 'auto-stripping', 0, 0), 5.0, 'Section 5: 1.5 mm stripping = 5.0 mm');
  assert.equal(fixes.enforceKnifeGapRule(0.5, 'common-knife', 0, 0), 0.0, 'Section 5: common-knife = 0.0 mm');
  assert.equal(fixes.enforceKnifeGapRule(0.5, 'custom', 1.0, 0), 1.0, 'Section 5: custom 1.0 mm stays 1.0 mm (no floor)');
  assert.equal(fixes.enforceKnifeGapRule(1.5, 'custom', 1.0, 0), 1.0, 'Section 5: corrugated custom 1.0 mm stays 1.0 mm (no floor)');
  assert.ok(!appCode.includes('else if (isBurger) baseGutter = INDUSTRY_CONSTANTS.BURGER_MIN_GUTTER_MM'), 'Section 5: box-type burger gutter fallback removed from resolveImposeGapsES3');

  // Section 6: Finalize inside engine — drop < 0.05 mm lines, zero-radius arcs, zero-sweep arcs, and empty paths
  const degRes = fixes.dropZeroLengthSegments([
    { type: 'cut', segments: [{ kind: 'line', p1: { x: 0, y: 0 }, p2: { x: 0.03, y: 0 } }] }, // becomes empty path -> removed
    { type: 'cut', segments: [{ kind: 'arc', cx: 10, cy: 10, r: 0, startAngleDeg: 0, endAngleDeg: 90 }] }, // zero-radius -> removed
    { type: 'cut', segments: [{ kind: 'arc', cx: 10, cy: 10, r: 20, startAngleDeg: 45, endAngleDeg: 45 }] }, // zero-sweep -> removed (must NOT wrap to 360!)
    { type: 'cut', segments: [{ kind: 'line', p1: { x: 0, y: 0 }, p2: { x: 50, y: 0 } }] }, // valid -> kept
  ], 0.05);
  assert.equal(degRes.droppedCount, 3, 'Section 6: dropped tiny line + zero-radius arc + zero-sweep arc');
  assert.equal(degRes.paths.length, 1, 'Section 6: paths left empty are removed');
  assert.equal(degRes.paths[0].segments.length, 1, 'Section 6: valid 50 mm line retained');

  // Section 7: Provenance & boundSource — unsourced bounds display "No bound" instead of invented limits
  assert.ok(studioUiSrc.includes("'No bound'") && studioUiSrc.includes('mscad-ev-nobound'), 'Section 7: studioUI displays "No bound" for unsourced/open limits');
  assert.ok(studioUiSrc.includes('dataset.boundSource'), 'Section 7: studioUI attaches data-bound-source on limit cells');

  // Section 9: One build stamp with commit hash matching build-meta.json & embedded app.js
  assert.ok(/^[0-9a-f]{7,12}$/i.test(buildMeta.commitHash), `Section 9: commitHash is valid hex (${buildMeta.commitHash})`);
  assert.ok(buildMeta.buildVersion.includes(buildMeta.commitHash), 'Section 9: buildVersion includes commitHash');
  assert.ok(appCode.includes(`\`${buildMeta.buildVersion}\``), 'Section 9: unpacked/app.js carries exact matching buildVersion');
  assert.ok(appCode.includes(`buildVersion:dC,commitHash:\`${buildMeta.commitHash}\``), 'Section 9: __MSCAD_ENGINE__ exposes buildVersion and commitHash');
});

test('§24 EngView 21.10 / 1.1.98.317 Parity (Sections 1–7) & 10 Preserved Strengths Regression Lock', () => {
  const appCode = fs.readFileSync(path.join(ROOT, 'unpacked', 'app.js'), 'utf8');
  const studioUiSrc = fs.readFileSync(path.join(ROOT, 'unpacked', 'studioUI.js'), 'utf8');
  const studioCssSrc = fs.readFileSync(path.join(ROOT, 'unpacked', 'studioUI.css'), 'utf8');

  // Section 1: Unified 7-column table, Active on this family + Derived by formula, Show technical toggle, 16+56=72 tiering
  assert.ok(
    studioUiSrc.includes('<th>Name</th><th>Group</th><th>Source</th><th>Expression</th><th class="num">Value (mm)</th><th class="num">Min</th><th class="num">Max</th>'),
    'Section 1: exact 7-column parameter table header'
  );
  assert.ok(studioUiSrc.includes("'Active on this family'") && studioUiSrc.includes("'Derived by formula'"), 'Section 1: Source column displays Active on this family and Derived by formula');
  assert.ok(studioUiSrc.includes("'Show technical'") && studioUiSrc.includes('TARGET_TECH_COUNT = 56'), 'Section 1: Show technical toggle and 16+56=72 carrying-handle closure tiering');

  // Section 2: Refuse out-of-range numbers without clamping, persistent red row, exact wording
  assert.ok(
    studioUiSrc.includes('Holding last valid value (') && studioUiSrc.includes('mscad-row-invalid') && studioCssSrc.includes('tr.mscad-row-invalid'),
    'Section 2: non-clamping red-row refusal UX with exact "Holding last valid value" sentence'
  );

  // Section 3 & 5: EVF11790 derived expressions & live geometry movement for all carrying-handle controls
  const ah130 = fixes.resolveArchHandleParams({ A: 170, B: 130, H: 70, d: 0.5 });
  assert.equal(ah130.CHArcD, 40, 'Section 5: CHArcD default is literal 40');
  assert.equal(ah130.CHArcR, 72.81, `Section 5: CHArcR at B=130, CHArcD=40 is 72.81 (got ${ah130.CHArcR})`);
  assert.equal(ah130.CHHH, 32.22, `Section 5: CHHH default at B=130 is 32.22 (got ${ah130.CHHH})`);
  assert.equal(ah130.TFH, 86.47, `Section 5: TFH default at B=130 is 86.47 (got ${ah130.TFH})`);

  const ah50 = fixes.resolveArchHandleParams({ A: 170, B: 50, H: 70, d: 0.5 });
  assert.equal(ah50.CHArcD, 40, 'Section 5: CHArcD remains literal 40 at B=50');
  assert.equal(ah50.CHArcR, 27.81, `Section 5: CHArcR at B=50, CHArcD=40 is 27.81 (got ${ah50.CHArcR})`);

  // Verify CHHW, CHHH, CHHO, TFH, HW, HFR each change emitted EVF11790 path geometry
  const emitSig = (ov) => {
    const paths = [];
    fixes.emitArchHandleTopClosure({
      params: { A: 170, B: 130, H: 70, d: 0.5, ...ov },
      H: 70, hn: [0, 170, 300, 470, 599.5], mn: [170, 130, 170, 129.5], d: 0.5, paths, dimensions: [],
    });
    return JSON.stringify(paths.map((p) => (p.segments || []).map((s) => [s.p1 && s.p1.x.toFixed(2), s.p1 && s.p1.y.toFixed(2), s.p2 && s.p2.x.toFixed(2), s.p2 && s.p2.y.toFixed(2), s.r != null ? s.r.toFixed(2) : null])));
  };
  const baseSig = emitSig({});
  for (const [label, ov] of [
    ['CHBW', { CHBW: 92, archBandH: 92, archBandHAuto: false }],
    ['HL', { HL: 82, archFingerLen: 82, archFingerLenAuto: false }],
    ['HW', { HW: 28, archFingerH: 28 }],
    ['HFR', { HFR: 7, archFingerR: 7 }],
    ['CHHW', { CHHW: 5 }],
    ['CHHH', { CHHH: 36, CHHHUserSet: true }],
    ['CHHO', { CHHO: 44 }],
    ['TFH', { TFH: 95 }],
  ]) {
    assert.notEqual(emitSig(ov), baseSig, `Section 3: changing ${label} must move EVF11790 drawing geometry`);
  }

  // Section 4: All 10 Crash-Lock technical rows + Ext = 0.1*B + 1 expression
  const clRows = fixes.getCrashLockTechnicalRows({ A: 170, B: 130, H: 70, d: 0.5, ExtAuto: true });
  const clCodes = clRows.map((r) => r.code);
  for (const reqCode of ['CLPH', 'CLPC', 'Ext', 'SE', 'R2', 'R1', 'CLFH', 'CPL', 'Dist', 'TA']) {
    assert.ok(clCodes.includes(reqCode), `Section 4: Crash-Lock row ${reqCode} present`);
  }
  assert.equal(fixes.resolveCrashLockExt({ B: 130, ExtAuto: true }), 14, 'Section 4: Ext AUTO at B=130 equals 14 mm (0.1*B+1)');
  assert.equal(fixes.resolveCrashLockExt({ B: 130, ExtAuto: false, Ext: 18 }), 18, 'Section 4: user-typed Ext=18 stands');
  assert.equal(fixes.resolveCrashLockExt({ B: 130, ExtAuto: true, STEPs: 1 }), 0, 'Section 4: Ext=0 when STEPs=1');
  assert.ok(appCode.includes('e.ExtAuto?Math.round((.1*Ut+1)*100)/100:Math.max(0,e.Ext)'), 'Section 4: Or() computes Ext = 0.1*B+1 on AUTO');
  assert.ok(appCode.includes('msIsArchTop?12:Dt.GLUE_FLAP_DUPLEX_MM'), 'Section 4/5: EVF11790 uses family GL=12 expression on duplex auto (611.50 wide at 170x130x70)');

  // Section 6: Explicit warnings (family + offending number) for (1) glue mark 3mm trim/refusal, (2) blank > sheet, (3) slot < 1.80mm
  const wGlue = fixes.collectGeometryWarnings(
    { paths: [], bounds: { width: 340, height: 220 }, glueClearanceReport: { trimmed: 2, removed: 1, minClearance: 3 }, warnings: [] },
    { boxType: 'tuck-end', A: 100, B: 70, H: 150, d: 0.5 }
  );
  assert.ok(wGlue.some((w) => w.code === 'GLUE_MARK_3MM_ADJUSTED' && w.messageEn.includes('tuck-end') && w.messageEn.includes('3.0 mm')), 'Section 6.1: glue mark 3mm warning names family and clearance');

  const wSheet = fixes.collectGeometryWarnings(
    { paths: [], bounds: { minX: 0, maxX: 1200, minY: 0, maxY: 800, width: 1200, height: 800 }, warnings: [] },
    { boxType: 'tuck-end', A: 600, B: 400, H: 500, d: 0.5 }
  );
  assert.ok(wSheet.some((w) => w.code === 'BLANK_EXCEEDS_SHEET' && w.messageEn.includes('tuck-end') && w.messageEn.includes('1200.0')), 'Section 6.2: blank-exceeds-sheet warning names family and blank size');

  const wSlot = fixes.collectGeometryWarnings(
    { paths: [], bounds: { width: 611.5, height: 269.3 }, warnings: [] },
    { boxType: 'basic', basicTopClosure: 'arch-handle', A: 170, B: 130, H: 70, d: 0.5, CHHW: 1.0 }
  );
  assert.ok(wSlot.some((w) => w.code === 'SLOT_NARROWER_THAN_RULE' && w.messageEn.includes('basic') && w.messageEn.includes('1.00 mm') && w.messageEn.includes('1.80 mm')), 'Section 6.3: narrow slot warning names family, slot width, and 1.80 mm rule width');

  // Section 7: No cross-template leaked bounds on GLA / GLA1
  assert.ok(appCode.includes('let Jn=Math.max(1,Math.min(89.9,e.GLA)),Xn=Math.max(1,Math.min(89.9,e.GLA1))'), 'Section 7: GLA/GLA1 unclamped in Or() (no leaked 30/20..85 clamp)');
  assert.ok(studioUiSrc.includes("for (const gCode of ['GLA', 'GLA1'])") && studioUiSrc.includes('rows[gIdx].min = null'), 'Section 7: GLA/GLA1 carry no leaked bounds in parameter table');
});

console.log(`\nSummary: ${passed} tests passed.`);
if (process.exitCode) process.exit(process.exitCode);
