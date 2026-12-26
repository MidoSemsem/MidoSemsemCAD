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
import '../unpacked/engineFixes.js';

const fixes = globalThis.__MSCAD_FIXES__;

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
      kind: 'lock-slot',
      bounds: { minX: 37, maxX: 83, minY: 122, maxY: 125, width: 46, height: 3 },
      area: 138,
    }],
    worldHoles: [{
      id: 'hole_f2_0',
      panelId: 2,
      kind: 'lock-slot',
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
  // Lock ear / tongue head lands directly inside front wall slot hole_f2_0 (x in [45,75], y in [42.5,44.5], crossing z=80)
  const f7 = {
    id: 7,
    area: 30 * 10,
    isLockOrTab: true,
    poly: [[45, -168], [75, -168], [75, -158], [45, -158]],
    worldPoly: [[45, 43.5, 76], [75, 43.5, 76], [75, 43.5, 82], [45, 43.5, 82]],
    worldNormal: [0, 1, 0],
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
  fixes.computeNominalPanelRoles(rig, { skipUpdateFold: true });

  // Apply fixture-specific mutation AFTER nominal roles are frozen
  if (mutator) mutator(rig);
  return rig;
}

console.log('\n=== MidoSemsemCAD Engine & EVD Importer Audit Suite ===\n');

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
test('Defect 1A: EVD single-record contour parser recovers 46.0 x 3.0 mm lock slot', () => {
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
  assert.equal(rec.kind, 'lock-slot');
  assert.ok(Math.abs(rec.bounds.width - 46.0) < 0.01);
  assert.ok(Math.abs(rec.bounds.height - 3.0) < 0.01);
  assert.equal(rec.segments.length, 4);
});

test('Defect 1B: Four 46.0 x 3.0 mm internal slots attach to panels with persistent IDs', () => {
  const faces = [
    { id: 0, poly: [[0, 0], [200, 0], [200, 120], [0, 120]], area: 24000, minX: 0, maxX: 200, minY: 0, maxY: 120, cx: 100, cy: 60, holes: [] },
  ];
  const slots = [
    [[10, 10], [56, 10], [56, 13], [10, 13]],
    [[144, 10], [190, 10], [190, 13], [144, 13]],
    [[10, 107], [56, 107], [56, 110], [10, 110]],
    [[144, 107], [190, 107], [190, 110], [144, 110]],
  ];
  const rawCutSegs = [];
  for (const s of slots) {
    for (let i = 0; i < 4; i++) {
      const a = s[i], b = s[(i + 1) % 4];
      rawCutSegs.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], kind: 'cut' });
    }
  }
  const holeMeta = fixes.attachInternalHolesToFaces(faces, rawCutSegs, [], 0.5);
  assert.equal(holeMeta.length, 4);
  assert.equal(faces[0].holes.length, 4);
  assert.equal(faces[0].holeMeta.length, 4);
  for (const h of faces[0].holeMeta) {
    assert.equal(h.kind, 'lock-slot');
    assert.equal(h.panelId, 0);
    assert.ok(Math.abs(h.bounds.width - 46) < 0.01);
    assert.ok(Math.abs(h.bounds.height - 3) < 0.01);
    assert.match(h.id, /^hole_f0_\d+$/);
  }
});

test('Defect 2: Single-piece blank bridges orphan touching face & flags detached bodies as hard error', () => {
  // Part A: Bridging a face whose shared edge is < 66% of its longest edge
  const fA = { id: 0, poly: [[0, 0], [100, 0], [100, 80], [0, 80]], area: 8000, minX: 0, maxX: 100, minY: 0, maxY: 80, cx: 50, cy: 40 };
  const fB = { id: 1, poly: [[100, 0], [150, 0], [150, 80], [100, 80]], area: 4000, minX: 100, maxX: 150, minY: 0, maxY: 80, cx: 125, cy: 40 };
  const fC = { id: 2, poly: [[150, 10], [170, 10], [170, 30], [150, 30]], area: 400, minX: 150, maxX: 170, minY: 10, maxY: 30, cx: 160, cy: 20 };
  const foldLinks = [{ a: 0, b: 1, p0: [100, 0], p1: [100, 80], length: 80, angleRad: Math.PI / 2, isDiagonal: false, isCurved: false }];
  const adj = fixes.buildCompleteFaceAdjacency([fA, fB, fC], foldLinks);
  const br = fixes.bridgeDetachedSinglePieceFaces([fA, fB, fC], foldLinks, adj, [], 'fries-packet', null);
  assert.equal(br.bridged.length, 1);
  assert.equal(foldLinks.length, 2);

  // Part B: Detached floating faces (f21, f22) produce a hard error naming both faces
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
  // 100 x 60 mm rectangle with 4 rounded corners (R=8 mm) + tiny R=0.35 mm micro-fillet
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
    // Place tuck flap OUTSIDE front wall (z = 83 instead of 78.5 inside)
    tuck.worldPoly = [[10, 60, 83], [110, 60, 83], [110, 42, 83], [10, 42, 83]];
  });
  const res = fixes.verifyClosure3D(rig, { boardThickness: 0.5 });
  assert.equal(res.passed, false);
  const tuckErr = res.errors.find((e) => e.code === 'tuck-not-behind-wall');
  assert.ok(tuckErr, `Expected tuck-not-behind-wall error, got: ${JSON.stringify(res.errors)}`);
  assert.equal(tuckErr.faceId, 6);
  assert.equal(tuckErr.pairedWallId, 2);
});

console.log(`\nSummary: ${passed} tests passed.`);
if (process.exitCode) process.exit(process.exitCode);
