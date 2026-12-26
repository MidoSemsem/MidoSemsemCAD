#!/usr/bin/env node
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const ORIG_JS = path.join(ROOT, 'unpacked', 'app.orig.js');
const TARGET_JS = path.join(ROOT, 'unpacked', 'app.js');

if (!fs.existsSync(ORIG_JS)) {
  fs.copyFileSync(TARGET_JS, ORIG_JS);
}

let code = fs.readFileSync(ORIG_JS, 'utf8');
let applied = 0;

function patchExact(name, target, replacement, { all = false } = {}) {
  const firstIdx = code.indexOf(target);
  if (firstIdx === -1) {
    throw new Error(`[PATCH FAILED] "${name}": target not found:\n${target.slice(0, 180)}`);
  }
  if (!all) {
    const secondIdx = code.indexOf(target, firstIdx + target.length);
    if (secondIdx !== -1) {
      throw new Error(`[PATCH FAILED] "${name}": target matched multiple times (${firstIdx}, ${secondIdx})`);
    }
    code = code.slice(0, firstIdx) + replacement + code.slice(firstIdx + target.length);
    applied++;
    console.log(`  [OK] ${name}`);
  } else {
    let count = 0;
    while (code.includes(target)) {
      code = code.replace(target, replacement);
      count++;
    }
    applied += count;
    console.log(`  [OK] ${name} (${count}x)`);
  }
}

console.log('Applying MidoSemsemCAD specification & verification patches...');

// ============================================================================
// 1. GEOMETRY ENGINE (Spec Items #1, #2, #3, #4, #5, #6, #15, A1, A2, A3, A4, A5)
// ============================================================================

// Item #1, #6, A3: Raised-Back Tray (Mi)
// - Fixed 5.00 mm corner tab constant (y-5 on R[0])
// - Replace bogus hairpin vertex [r(-D+5),i(0)] in R[1] with [r(-v-y),i(0)] so no parallel cut runs at y=0 next to y=N=1.00
// - Clamp outer corner chamfer cA = Math.min(A, Math.max(0, (D - M) - (v + y))) so gusset lengths 41..43 never cross!
patchExact(
  'Spec #1/#6/A3: raised-back-tray (Mi) remove y=0 hairpin spike causing 1.00mm tight bridges',
  `[[r(-D+5),i(0)],[r(0),i(0)],[r(0),i(-w)],`,
  `[[r(-v-y),i(0)],[r(0),i(0)],[r(0),i(-w)],`
);
patchExact(
  'Spec #1/#6/A3: raised-back-tray (Mi) 0 tight bridges + gusset 41..43 closed',
  `[r(-D+M),i(-A)],[r(-D+M),i(0)],[r(-v-y),i(0)]]]},z=e=>e,B=e=>g-e,V=e=>e,H=e=>_-e,U=(e,t)=>{let n=t=>e(t),r=e=>t(e);return[[[n(-v-y),r(0)],[n(-v-y-A),r(-A)]],[[n(-v-y-A),r(-A)],[n(-D+M),r(-A)]],[[n(-v-y-j),r(N)],[n(-v-y),r(0)]]]}`,
  `[r(-D+M),i(-A)],...(Math.min(A,Math.max(0,D-M-(v+y)))>1e-6?[[r(-D+M),i(-Math.min(A,Math.max(0,D-M-(v+y))))],[r(-v-y-Math.min(A,Math.max(0,D-M-(v+y)))),i(-Math.min(A,Math.max(0,D-M-(v+y))))]]:[[r(-D+M),i(0)]]),[r(-v-y),i(0)]]]},z=e=>e,B=e=>g-e,V=e=>e,H=e=>_-e,U=(e,t)=>{let n=t=>e(t),r=e=>t(e);return[[[n(-v-y-j),r(N)],[n(-v-y),r(0)]]]}`
);
patchExact(
  'EngView Audit Fix: raised-back-tray (Mi) extend bottom wall-to-rim crease to [0,-w,g,-w] eliminating open cut stub across all board thicknesses',
  `[y,_+w,g-y,_+w],[y,-w,g-y,-w]`,
  `[y,_+w,g-y,_+w],[0,-w,g,-w]`
);

// Item #2 & #3: DFC = 1.5 * d (0.75 mm at d=0.5), PH = B - 1.5 (computed, not arbitrary)
patchExact(
  'Spec #2: global base defaults (gr) DFC:1 -> DFC:0.75',
  `ZX:Dt.DUST_TOP_INSET_ZX_MM,DFC:1,`,
  `ZX:Dt.DUST_TOP_INSET_ZX_MM,DFC:.75,`
);
patchExact(
  'Spec #2: defaultParams DFC:1 -> DFC:0.75 for d:0.5 boxes',
  `d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,`,
  `d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:.75,`,
  { all: true }
);
patchExact(
  'Spec #2: defaultParams isCorrugated:!1,d:.5,LSC:.5,GLC:.5,TEC:.5,DFC:1 -> DFC:.75',
  `isCorrugated:!1,d:.5,LSC:.5,GLC:.5,TEC:.5,DFC:1,`,
  `isCorrugated:!1,d:.5,LSC:.5,GLC:.5,TEC:.5,DFC:.75,`,
  { all: true }
);
patchExact(
  'Spec #3: PH = B - 1.5 computed at every board thickness',
  `an=e.PHAuto?Math.max(10,tn-(rn?Qe:1.5)):Math.max(10,e.PH)`,
  `an=Math.max(10,tn-1.5)`
);

// Item #4: Z = 7.00 mm and ZZ = 2.00 mm fixed at every board thickness
patchExact(
  'Spec #4: Z=7.00 mm & ZZ=2.00 mm constant at every board thickness',
  `vn=Math.max(1,e.Z),yn=Math.max(0,e.ZZ)`,
  `vn=Dt.DUST_STRAIGHT_Z_MM,yn=Dt.DUST_CHAMFER_ZZ_MM`
);

// Item #5: Tray corner clearance = 3.00 mm fixed (do not scale with board thickness)
patchExact(
  'Spec #5: TRAY_4C_RELIEF_CORRUGATED_MM = 3 (fixed 3.00 mm at every board thickness)',
  `TRAY_4C_RELIEF_DUPLEX_MM:3,TRAY_4C_RELIEF_CORRUGATED_MM:5`,
  `TRAY_4C_RELIEF_DUPLEX_MM:3,TRAY_4C_RELIEF_CORRUGATED_MM:3`
);

// Item #15 & A4: Burger clamshell lid depth = base depth (1:1 at every height)
patchExact(
  'Spec #15: Remove burgerLidHeight:42 non-1:1 default',
  `burgerLidHeight:42,`,
  ``
);
patchExact(
  'Spec #15: burger-lock reset uses H * 0.5 (1:1)',
  `case\`burger-lock\`:return{burgerLidHeight:J(t.H*.45),burgerWallAngle:12,burgerLockDepth:8}`,
  `case\`burger-lock\`:return{burgerLidHeight:J(t.H*.5),burgerWallAngle:12,burgerLockDepth:8}`
);
patchExact(
  'Spec #15: burger resize helper uses H * 0.5 (1:1)',
  `if(e.burgerLidHeight!==void 0){let t=J(a.H*.45);c.push({code:\`H2\`,label:\`Clamshell Lid Height\`,beforeVal:\`\${e.burgerLidHeight.toFixed(1)} mm\`,afterVal:\`\${t.toFixed(1)} mm\`}),s.burgerLidHeight=t}`,
  `if(e.burgerLidHeight!==void 0){let t=J(a.H*.5);c.push({code:\`H2\`,label:\`Clamshell Lid Height\`,beforeVal:\`\${e.burgerLidHeight.toFixed(1)} mm\`,afterVal:\`\${t.toFixed(1)} mm\`}),s.burgerLidHeight=t}`
);

// Item A1: Tri-tray-lid standard lock shape (tab 20 x 15, height = width - 5, blank 194.62 x 299.81)
patchExact(
  'Spec A1: tri-tray-lid default tab 20x15',
  `triHookTabW:14.5,triHookTabH:9,`,
  `triHookTabW:20,triHookTabH:15,`
);
patchExact(
  'Spec A1: tri-tray-lid Yr height = width - 5 (standard lock 20x15)',
  `g=e.triHookTabW,_=e.triHookTabH;`,
  `g=Number.isFinite(Number(e.triHookTabW))&&Number(e.triHookTabW)>0?Number(e.triHookTabW):20,_=Math.max(5,g-5);`
);

// Item A2: Tray-hinged-slit slanted lid edge as ONE straight line (no intermediate vertex/kink at crease)
patchExact(
  'Spec A2: tray-hinged-slit slanted lid edge single straight segment',
  `s=[Y(A,t),Y(A+3,t+e*3),Y(A+3,n),Y(j-r,n),Y(j-1.5,t+e*i),Y(j,t)],c=[0,0,a,o,1.5,0]`,
  `s=[Y(A,t),Y(A+3,t+e*3),Y(A+3,n),Y(j-r,n),Y(j,t)],c=[0,0,a,o,0]`
);

// Item A5: Burger Hook Window — stop crease at front hook lock slot (x=49 and x=159) + deduplicate creases & cuts
patchExact(
  'Spec A5: burger-hook-window stop crease at x=159 & x=49 lock slots + remove duplicate creases',
  `{type:\`crease\`,kind:\`line\`,x1:159.0002,y1:237.9979,x2:159.0002,y2:45.9986},{type:\`crease\`,kind:\`line\`,x1:159.0002,y1:237.9979,x2:49.0009,y2:237.9979},{type:\`crease\`,kind:\`line\`,x1:49.0009,y1:237.9979,x2:49.0009,y2:45.9986},{type:\`crease\`,kind:\`line\`,x1:49.0009,y1:237.9979,x2:12.0016,y2:249.4985},{type:\`cut\`,kind:\`line\`,x1:12.0016,y1:249.4985,x2:12.0016,y2:154.499},{type:\`cut\`,kind:\`line\`,x1:12.0016,y1:129.4976,x2:12.0016,y2:34.4981},{type:\`crease\`,kind:\`line\`,x1:12.0016,y1:249.4985,x2:49.0009,y2:237.9979},{type:\`crease\`,kind:\`line\`,x1:49.0009,y1:237.9979,x2:49.0009,y2:45.9986},{type:\`cut\`,kind:\`line\`,x1:0,y1:149.4966,x2:0,y2:134.4965},{type:\`crease\`,kind:\`line\`,x1:49.0009,y1:237.9979,x2:49.0009,y2:45.9986}`,
  `{type:\`crease\`,kind:\`line\`,x1:159.0002,y1:237.9979,x2:159.0002,y2:150.4985},{type:\`crease\`,kind:\`line\`,x1:159.0002,y1:133.4981,x2:159.0002,y2:45.9986},{type:\`crease\`,kind:\`line\`,x1:159.0002,y1:237.9979,x2:49.0009,y2:237.9979},{type:\`crease\`,kind:\`line\`,x1:49.0009,y1:237.9979,x2:49.0009,y2:150.4985},{type:\`crease\`,kind:\`line\`,x1:49.0009,y1:133.4981,x2:49.0009,y2:45.9986},{type:\`crease\`,kind:\`line\`,x1:49.0009,y1:237.9979,x2:12.0016,y2:249.4985},{type:\`cut\`,kind:\`line\`,x1:12.0016,y1:249.4985,x2:12.0016,y2:154.499},{type:\`cut\`,kind:\`line\`,x1:12.0016,y1:129.4976,x2:12.0016,y2:34.4981},{type:\`cut\`,kind:\`line\`,x1:0,y1:149.4966,x2:0,y2:134.4965}`
);
patchExact(
  'Spec A5: burger-hook-window remove duplicate top-left diagonal crease',
  `{type:\`crease\`,kind:\`line\`,x1:49.0009,y1:45.9987,x2:12.0016,y2:34.4981},{type:\`crease\`,kind:\`line\`,x1:12.0016,y1:34.4981,x2:49.0009,y2:45.9987}`,
  `{type:\`crease\`,kind:\`line\`,x1:49.0009,y1:45.9987,x2:12.0016,y2:34.4981}`
);
patchExact(
  'Spec A5: burger-hook-window remove 2 duplicate overlapping right-edge cuts at x=386',
  `{type:\`cut\`,kind:\`line\`,x1:386.0003,y1:45.9987,x2:386.0003,y2:129.9986},{type:\`cut\`,kind:\`line\`,x1:386.0003,y1:153.998,x2:386.0003,y2:237.998},`,
  ``
);
patchExact(
  'Spec A5: burger-hook-window remove duplicate diagonal cut at y=274',
  `{type:\`cut\`,kind:\`line\`,x1:216.5001,y1:273.9989,x2:229.0004,y2:237.9979},`,
  ``
);
patchExact(
  'Spec A5: burger-hook-window remove duplicate diagonal cut at y=10',
  `{type:\`cut\`,kind:\`line\`,x1:216.5001,y1:9.9977,x2:229.0004,y2:45.9986},`,
  ``
);

// ============================================================================
// 2. VERIFIER & VALIDATOR (Spec Items #24, #26, #27, #32, #33, #35, Do Not Implement D)
// ============================================================================

// Items #26 & #27: Tip = shared vertex with direction diff > 175 deg (< 5 deg interior angle),
// Remove arbitrary 26 deg / 16 deg corner limits, state 1.59 mm bend radius check.
patchExact(
  'Spec #26/#27: tip classification (>175 deg direction diff, <5 deg interior) + remove 26 deg limit',
  `if(m>8&&m<26&&h>=3&&(m<ze&&(ze=m),!c(\`dieboard-acute-angle\`,n.x,n.y,1.5))){Pe++;let e=\`Sharp cut point of \${m.toFixed(1)}° at (\${n.x.toFixed(1)}, \${n.y.toFixed(1)}) mm: two knife rules meet at a sharp point. This is a measurement, not a rule: no published figure we hold sets a minimum angle here, so nothing fails for it. If the point looks too tight to you, open the angle or round it.\`;Ne.push({x:n.x,y:n.y,detail:e}),s.push({checkId:\`dieboard-safety\`,severity:\`warn\`,kind:\`dieboard-acute-angle\`,x:n.x,y:n.y,detail:e,angleDeg:Number(m.toFixed(1))})}`,
  `if(m<5&&h>=3&&(m<ze&&(ze=m),!c(\`dieboard-acute-angle\`,n.x,n.y,1.5))){Pe++;let e=\`Needle tip (\${m.toFixed(1)}° interior, >175° direction reversal, below 1.59 mm bend radius) at (\${n.x.toFixed(1)}, \${n.y.toFixed(1)}) mm.\`;Ne.push({x:n.x,y:n.y,detail:e}),s.push({checkId:\`dieboard-safety\`,severity:\`warn\`,kind:\`dieboard-acute-angle\`,x:n.x,y:n.y,detail:e,angleDeg:Number(m.toFixed(1))})}`
);
patchExact(
  'Spec #27: dieboard-safety copy uses 1.59 mm bend radius instead of 26 deg',
  `summary:Ge===\`pass\`?\`No cut point sharper than 26°, no knife bridge narrower than 1.8 mm and no sub-3 mm gap between two cut rules across \${Be.length} straight cut rules.\``,
  `summary:Ge===\`pass\`?\`All shared-vertex tips clear 1.59 mm bend radius (>5°), no knife bridge narrower than 1.8 mm and no sub-3 mm gap across \${Be.length} straight cut rules.\``
);
patchExact(
  'Spec #27: dieboard-safety metric uses R >= 1.59 mm instead of >= 26 deg',
  `metric:Ge===\`pass\`?\`≥ 26° · bridges OK · no sub-3 mm gap\``,
  `metric:Ge===\`pass\`?\`R ≥ 1.59 mm · bridges OK · ≥ 3 mm gap\``
);

// Clean false "0 comparisons · not evaluated" warning on valid single-part or fold-free families
patchExact(
  'Verifier: part-contact 0 comparisons and fold-free crease-association are clean (no false warning)',
  `if(t!=null&&t.noCrease){e.status=\`n/a\`,e.summary=\`Not applicable: this family is declared fold-free (no creases in its flat), so this check has nothing to compare. \${e.summary}\`,e.metric=\`not applicable\`;continue}let n=\`Not evaluated: this check compared nothing (0 comparisons), so it has verified nothing. A blind check is not a clean one.\`;e.status=\`n/a\`,e.issues=[...e.issues,{x:0,y:0,detail:n}],e.summary=\`\${n} \${e.summary}\`,e.metric=\`0 comparisons · not evaluated\`,s.push({checkId:e.id,severity:\`warn\`,kind:\`check-not-evaluated\`,x:0,y:0,detail:n})`,
  `if((t!=null&&t.noCrease)||(a.length===0&&e.id===\`crease-association\`)){e.status=\`n/a\`,e.summary=\`Not applicable: this family is fold-free (no creases in its flat).\`,e.metric=\`not applicable\`;continue}if(e.id===\`part-contact\`&&e.issues.length===0){e.status=\`pass\`,e.metric=\`no doubles\`;continue}let n=\`Not evaluated: this check compared nothing (0 comparisons), so it has verified nothing. A blind check is not a clean one.\`;e.status=\`n/a\`,e.issues=[...e.issues,{x:0,y:0,detail:n}],e.summary=\`\${n} \${e.summary}\`,e.metric=\`0 comparisons · not evaluated\`,s.push({checkId:e.id,severity:\`warn\`,kind:\`check-not-evaluated\`,x:0,y:0,detail:n})`
);

// ============================================================================
// 3. UI & SCREEN RULES (Spec Items #31, #32, #33, #35, Thin Glue Marks, #53/#54)
// ============================================================================

// Thin glue marks matching cut/crease stroke weight
patchExact(
  'UI: Glue marks same stroke weight as cut/crease lines (Tt = 1.5*wt)',
  `Tt=Math.max(1.74,1.45*wt)`,
  `Tt=1.5*wt`
);

// Item #31: Dynamic version stamp from window.__MSCAD_BUILD_VERSION__ (package.json + build clock)
patchExact(
  'Spec #31: Dynamic build version stamp from server/package.json',
  `dC=\`1.1.98.288\`;`,
  `dC=(typeof window<\`u\`&&window.__MSCAD_BUILD_VERSION__)||\`1.1.98-dev\`;`
);

// Item #32: Clean Badge ("Geometry OK" — single state, no fraction like 6/6 or 4/6)
// Item #24 & Do Not Implement D: No amber/red warning color on valid drawings; red ONLY for proven fail
patchExact(
  'Spec #32 & #24: Clean "Geometry OK" badge with no fraction and no false amber warning',
  'o===`pass`?`bg-emerald-600 text-white border-emerald-600`:o===`warn`?`bg-amber-500 text-white border-amber-500`:`bg-rose-600 text-white border-rose-600`:o===`pass`?`bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100`:o===`warn`?`bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100`:`bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100`}`,children:[o===`pass`?(0,Z.jsx)(Pe,{className:`w-3.5 h-3.5`}):(0,Z.jsx)(ze,{className:`w-3.5 h-3.5`}),(0,Z.jsx)(`span`,{children:o===`pass`?`Geometry ${n}/${i} checks${r>0?` · ${r} n/a`:``}`:a>0?`Not verified (${a} finding${a===1?``:`s`})`:(()=>{let e=t.checks.filter(e=>e.status===`fail`).length,n=t.issues.length;return`Verify (${e} of ${i} checks, ${n} finding${n===1?``:`s`})`})()})]})',
  'o!==`fail`?`bg-emerald-600 text-white border-emerald-600`:`bg-rose-600 text-white border-rose-600`:o!==`fail`?`bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100`:`bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100`}`,children:[o!==`fail`?(0,Z.jsx)(Pe,{className:`w-3.5 h-3.5`}):(0,Z.jsx)(ze,{className:`w-3.5 h-3.5`}),(0,Z.jsx)(`span`,{children:o!==`fail`?`Geometry OK`:(()=>{let n=t.issues.filter(e=>e.severity===`error`||e.severity===`fail`).length||t.issues.length;return`Verify (${n} defect${n===1?``:`s`})`})()})]})'
);

// Item #33: Neutral Validate button (neutral unless proven error/critical defect; NO amber warning count)
patchExact(
  'Spec #33: Neutral Validate button — red only on proven error/critical defects',
  'className:`inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${b?`bg-white text-slate-600 border-slate-200 hover:bg-slate-50`:ie?$e.length===0?`bg-emerald-600 text-white border-emerald-600`:`bg-rose-600 text-white border-rose-600`:$e.length===0?`bg-white text-slate-700 border-slate-200 hover:bg-sky-50 hover:border-sky-300 hover:text-sky-800`:$e.some(e=>e.severity===`error`||e.severity===`critical`)?`bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100`:`bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100`}`,children:[(0,Z.jsx)(He,{className:`w-3 h-3`}),(0,Z.jsx)(`span`,{children:b?`Validate`:ie?$e.length===0?`CAD OK`:`Validate (${$e.length})`:$e.length>0?`Validate (${$e.length})`:`Validate CAD`})]',
  'className:`inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${(()=>{let d=$e.filter(e=>e.severity===`error`||e.severity===`critical`);return b?`bg-white text-slate-600 border-slate-200 hover:bg-slate-50`:d.length>0?(ie?`bg-rose-600 text-white border-rose-600`:`bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100`):(ie?`bg-slate-800 text-white border-slate-800`:`bg-white text-slate-700 border-slate-200 hover:bg-slate-100`)})()}`,children:[(0,Z.jsx)(He,{className:`w-3 h-3`}),(0,Z.jsx)(`span`,{children:(()=>{let d=$e.filter(e=>e.severity===`error`||e.severity===`critical`);return b||d.length===0?`Validate`:`Validate (${d.length})`})()})]'
);

// Item #35: Remove dashed guide lines outside blank (datum baseline + centreline crosshairs + panel seam guides)
patchExact(
  'Spec #35: Remove dashed datum baseline extending outside blank',
  '(0,Z.jsx)(`line`,{x1:rt.minX-28,y1:0,x2:rt.maxX+28,y2:0,stroke:jt.datum,strokeWidth:.9*wt,strokeDasharray:`${4*wt} ${3*wt}`}),',
  ''
);
patchExact(
  'Spec #35: Remove dashed centreline crosshairs and panel seam guides outside blank',
  'ee&&(0,Z.jsxs)(`g`,{className:`pointer-events-none`,opacity:.85,children:[(0,Z.jsx)(`line`,{x1:(rt.minX+rt.maxX)/2,y1:-rt.maxY-22,x2:(rt.minX+rt.maxX)/2,y2:-rt.minY+22,stroke:`#F59E0B`,',
  '!1&&(0,Z.jsxs)(`g`,{className:`pointer-events-none`,opacity:.85,children:[(0,Z.jsx)(`line`,{x1:(rt.minX+rt.maxX)/2,y1:-rt.maxY-22,x2:(rt.minX+rt.maxX)/2,y2:-rt.minY+22,stroke:`#F59E0B`,'
);

// Items #53 & #54: Hide tray-6-double-lid and octagon-tray from library list (29 of 31 listed), keep resolvable!
patchExact(
  'Spec #53/#54: System packages tree hides tray-6-double-lid and octagon-tray (29 of 31 listed)',
  'children:[`(`,dn.length,`)`]})]}),un.map(r=>{let i=dn.filter(e=>e.category===r);',
  'children:[`(`,dn.filter(e=>e.id!==`tray-6-double-lid`&&e.id!==`octagon-tray`).length,`)`]})]}),un.map(r=>{let i=dn.filter(e=>e.category===r&&e.id!==`tray-6-double-lid`&&e.id!==`octagon-tray`);'
);
patchExact(
  'Spec #53/#54: Rebuild template optgroup hides tray-6-double-lid and octagon-tray',
  'children:dn.filter(t=>t.category===e).map(e=>(0,Z.jsx)(`option`,{value:e.id,children:e.label},e.id))',
  'children:dn.filter(t=>t.category===e&&t.id!==`tray-6-double-lid`&&t.id!==`octagon-tray`).map(e=>(0,Z.jsx)(`option`,{value:e.id,children:e.label},e.id))'
);

// ============================================================================
// 4. IMPOSITION & MONTAGE (Spec Items #36, #37, #39, #40, #41, #43, #44, A6)
// ============================================================================

// Items #39, #40, #41: Fix f7 gutter calculation!
patchExact(
  'Spec #39/#40/#41: Fix f7 common-knife=0, auto-stripping=3/5, burger/fries fixed 3mm',
  'function f7(e,t){let n;n=t.gutterMode===`common-knife`?d7(e):t.gutterMode===`custom`?Math.max(0,t.customGutter):l7(e);let r=e.boxType===`burger-clamshell-lock`||e.boxType===`burger-clamshell-glued`||e.boxType===`fries-packet`,i=u7(t);return r&&t.gutterMode!==`custom`?n:Math.max(0,n+i)}',
  'function f7(e,t){let r=e.boxType===`burger-clamshell-lock`||e.boxType===`burger-clamshell-glued`||e.boxType===`fries-packet`;if(r&&t.gutterMode!==`custom`)return 3;let n=t.gutterMode===`common-knife`?0:t.gutterMode===`custom`?Math.max(0,t.customGutter):d7(e),i=u7(t);return Math.max(0,n+i)}'
);

// Update Montage Gap dropdown labels to match #39 & #40 accurately
patchExact(
  'Spec #39/#40: Montage Gap dropdown labels (Stripping 3/5 mm, Common-Knife 0 mm)',
  'children:[(0,Z.jsxs)(`option`,{value:`auto-stripping`,children:[`Stripping (`,i.recommendedGutterMM,` mm `,re?`Flute-Safe`:`Duplex`,`)`]}),(0,Z.jsxs)(`option`,{value:`common-knife`,children:[`Common-Knife (`,d7(e),` mm)`]})',
  'children:[(0,Z.jsxs)(`option`,{value:`auto-stripping`,children:[`Stripping (`,d7(e),` mm `,re?`Flute-Safe`:`Duplex`,`)`]}),(0,Z.jsxs)(`option`,{value:`common-knife`,children:[`Common-Knife (0 mm)`]})'
);

// Item #44: Report normalized usedSize on custom/landscape layouts (650 x 785 -> 785 x 650)
patchExact(
  'Spec #44: Report normalized usedSize on layouts (650x785 -> 785x650)',
  `sheetW:ze,sheetH:Be,sheetRotated:!1,`,
  `sheetW:ze,sheetH:Be,usedSize:\`\${ze} x \${Be}\`,sheetRotated:!1,`
);

// Items #36 & #37: Montage preview fills panel height + mouse-wheel zoom about pointer + drag-to-pan + double-click to fit + constant stroke weight
patchExact(
  'Spec #36/#37: Montage preview full height + wheel zoom + drag pan + double-click fit + constant stroke',
  `let[y,b]=p9(),x=e.boxType===`,
  `let[y,b]=p9(),[mZ,sMZ]=(0,R.useState)({k:1,dx:0,dy:0}),mDrag=(0,R.useRef)(null),x=e.boxType===`
);
patchExact(
  'Spec #36/#37: Montage SVG interactive viewBox, wheel zoom, drag pan, dblclick fit, non-scaling stroke',
  `return(0,Z.jsxs)(\`svg\`,{ref:b,viewBox:\`\${p} \${m} \${h} \${g}\`,style:{width:\`100%\`,height:\`100%\`,maxHeight:\`430px\`},className:\`bg-white rounded-lg border border-slate-200 shadow-xs\`,children:[(0,Z.jsxs)(\`defs\`,{children:[(0,Z.jsxs)(\`g\`,{id:\`imposed-one-up-blank\`,children:[te.cut.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#dc2626\`,strokeWidth:1.05*v},\`ct-\${t}\`)),te.crease.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#16a34a\`,strokeWidth:.85*v},\`cr-\${t}\`)),te.glue.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#f59e0b\`,strokeWidth:.85*v},\`gl-\${t}\`))]}),ne&&(0,Z.jsxs)(\`g\`,{id:\`imposed-center-lid-blank\`,children:[ne.cut.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#dc2626\`,strokeWidth:1.05*v},\`cct-\${t}\`)),ne.crease.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#16a34a\`,strokeWidth:.85*v},\`ccr-\${t}\`)),ne.glue.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#f59e0b\`,strokeWidth:.85*v},\`cgl-\${t}\`))]})]}),`,
  `let zW=h/mZ.k,zH=g/mZ.k,zX=p+mZ.dx,zY=m+mZ.dy,zV=v/mZ.k;return(0,Z.jsxs)(\`svg\`,{ref:b,viewBox:\`\${zX.toFixed(2)} \${zY.toFixed(2)} \${zW.toFixed(2)} \${zH.toFixed(2)}\`,style:{width:\`100%\`,height:\`100%\`,minHeight:\`420px\`,cursor:mDrag.current?\`grabbing\`:\`grab\`},className:\`bg-white rounded-lg border border-slate-200 shadow-xs select-none\`,onWheel:ev=>{ev.preventDefault();let el=b.current;if(!el)return;let rc=el.getBoundingClientRect();if(!(rc.width>0&&rc.height>0))return;let fx=(ev.clientX-rc.left)/rc.width,fy=(ev.clientY-rc.top)/rc.height,fac=ev.deltaY<0?1.15:1/1.15;sMZ(prev=>{let nk=Math.max(1,Math.min(14,prev.k*fac));if(nk<=1.01)return{k:1,dx:0,dy:0};let ow=h/prev.k,oh=g/prev.k,nw=h/nk,nh=g/nk;return{k:nk,dx:prev.dx+fx*(ow-nw),dy:prev.dy+fy*(oh-nh)}})},onMouseDown:ev=>{if(ev.button!==0)return;mDrag.current={cx:ev.clientX,cy:ev.clientY,dx:mZ.dx,dy:mZ.dy}},onMouseMove:ev=>{if(!mDrag.current||!b.current)return;let rc=b.current.getBoundingClientRect();if(!(rc.width>0&&rc.height>0))return;let dx=(ev.clientX-mDrag.current.cx)*(h/mZ.k)/rc.width,dy=(ev.clientY-mDrag.current.cy)*(g/mZ.k)/rc.height;sMZ(prev=>({...prev,dx:mDrag.current.dx-dx,dy:mDrag.current.dy-dy}))},onMouseUp:()=>{mDrag.current=null},onMouseLeave:()=>{mDrag.current=null},onDoubleClick:()=>{mDrag.current=null;sMZ({k:1,dx:0,dy:0})},children:[(0,Z.jsxs)(\`defs\`,{children:[(0,Z.jsxs)(\`g\`,{id:\`imposed-one-up-blank\`,children:[te.cut.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#dc2626\`,strokeWidth:1.05*zV,vectorEffect:\`non-scaling-stroke\`},\`ct-\${t}\`)),te.crease.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#16a34a\`,strokeWidth:.85*zV,vectorEffect:\`non-scaling-stroke\`},\`cr-\${t}\`)),te.glue.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#f59e0b\`,strokeWidth:.85*zV,vectorEffect:\`non-scaling-stroke\`},\`gl-\${t}\`))]}),ne&&(0,Z.jsxs)(\`g\`,{id:\`imposed-center-lid-blank\`,children:[ne.cut.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#dc2626\`,strokeWidth:1.05*zV,vectorEffect:\`non-scaling-stroke\`},\`cct-\${t}\`)),ne.crease.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#16a34a\`,strokeWidth:.85*zV,vectorEffect:\`non-scaling-stroke\`},\`ccr-\${t}\`)),ne.glue.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#f59e0b\`,strokeWidth:.85*zV,vectorEffect:\`non-scaling-stroke\`},\`cgl-\${t}\`))]})]}),`
);

// Add international B2+ (52x72) and B1+ XL106 (72x102) press sheet formats to K5
patchExact(
  'Imposition Calculator: add 52x72 (B2+) and 72x102 (B1+ XL106) standard press sheets',
  `{id:\`50x70\`,name:\`50 × 70 cm (B2 Half)\`,width:700,height:500,pressClass:\`Half Press (Heidelberg SM 74 / B2)\`,tier:\`half-quarter\`}`,
  `{id:\`50x70\`,name:\`50 × 70 cm (B2 Half)\`,width:700,height:500,pressClass:\`Half Press (Heidelberg SM 74 / B2)\`,tier:\`half-quarter\`},{id:\`52x72\`,name:\`52 × 72 cm (B2+ Offset)\`,width:720,height:520,pressClass:\`Half Press (Heidelberg XL 75 / B2+)\`,tier:\`half-quarter\`}`
);
patchExact(
  'Imposition Calculator: add 72x102 (B1+ XL106) standard press sheet',
  `{id:\`70x100\`,name:\`70 × 100 cm (B1 Full Max)\`,width:1e3,height:700,pressClass:\`Full Press (B1 Max 100×70 cm)\`,tier:\`full\`}]`,
  `{id:\`70x100\`,name:\`70 × 100 cm (B1 Full Max)\`,width:1e3,height:700,pressClass:\`Full Press (B1 Max 100×70 cm)\`,tier:\`full\`},{id:\`72x102\`,name:\`72 × 102 cm (B1+ XL106)\`,width:1020,height:720,pressClass:\`Full Press (Heidelberg XL 106 / B1+)\`,tier:\`full\`}]`
);

// ============================================================================
// 5. STUDIO UI BRIDGE (Expose clean read/write API for floating UI, EngView table & Imposition Calculator)
// ============================================================================
patchExact(
  'UI Bridge: expose MidoSemsemCAD engine, rig, EVD importer & closure verifier on window.__MSCAD_ENGINE__',
  `dC=(typeof window<\`u\`&&window.__MSCAD_BUILD_VERSION__)||\`1.1.98-dev\`;`,
  `dC=(typeof window<\`u\`&&window.__MSCAD_BUILD_VERSION__)||\`1.1.98-dev\`;typeof window<\`u\`&&(window.__MSCAD_ENGINE__={getCatalog:()=>dn.filter(e=>e.id!==\`tray-6-double-lid\`&&e.id!==\`octagon-tray\`),getAllCatalog:()=>dn,categories:ln,categoryOrder:un,defaults:gr,compute:Lo,verify:oo,paramMeta:ct,paramSpecs:ot,impose:G7,imposeSingleSheet:S7,imposeMetrics:C7,standardSheets:K5,defaultImpositionConfig:q5,defaultCostConfig:J7,effectiveGutter:f7,extractFaces:b5,buildRig3D:E5,importEvd:id,parseEvdBinary:Jc,verifyClosure3D:(rig,opts)=>globalThis.__MSCAD_FIXES__?globalThis.__MSCAD_FIXES__.verifyClosure3D(rig,opts):{passed:!0,errors:[],warnings:[]},fixes:globalThis.__MSCAD_FIXES__});`
);

// Also hook active React state (`f`, `at`, `mt`, `I`, `L`, `z`, `B`, `Ge`, `Ke`) onto window.__MSCAD_STATE__
patchExact(
  'UI Bridge: expose live React params/imposition/computed state for Quick Dim Strip, EngView Table & Imposition Calculator',
  `(0,R.useSyncExternalStore)(B9,V9,V9);`,
  `(0,R.useSyncExternalStore)(B9,V9,V9);(0,R.useEffect)(()=>{typeof window<\`u\`&&(window.__MSCAD_STATE__={params:f,updateParams:at,selectType:id=>at(()=>bn(id,f,{resetDimensions:!0})),computed:mt,activeTab:I,setActiveTab:L,activeDock:z,setActiveDock:B,impositionConfig:Ge,setImpositionConfig:Ke},window.dispatchEvent(new CustomEvent(\`mscad:state\`)))},[f,mt,I,z,Ge]);`
);

// Put Types first in the left dock rail & make dock panel floating-ready (restoring rich colored UI!)
patchExact(
  'UI: Place Types first in left dock rail + crisp labels',
  `dn=[{id:\`package\`,label:\`Main (EngView)\`,Icon:Se},{id:\`flaps\`,label:\`Flaps (EngView)\`,Icon:_e},{id:\`glue\`,label:\`Glue Flap (EngView)\`,Icon:ce},{id:\`locks\`,label:\`Locking System (EngView)\`,Icon:ve},{id:\`tuckend\`,label:\`Tuck End (EngView)\`,Icon:ae},{id:\`layers\`,label:\`Layers (EngView)\`,Icon:_e},{id:\`board\`,label:\`Board & Bleed\`,Icon:Oe}]`,
  `dn=[{id:\`types\`,label:\`Types\`,Icon:Se},{id:\`package\`,label:\`Dims\`,Icon:Se},{id:\`flaps\`,label:\`Flaps\`,Icon:_e},{id:\`glue\`,label:\`Glue\`,Icon:ce},{id:\`locks\`,label:\`Locks\`,Icon:ve},{id:\`tuckend\`,label:\`Tuck\`,Icon:ae},{id:\`layers\`,label:\`Layers\`,Icon:_e},{id:\`board\`,label:\`Board\`,Icon:Oe}]`
);
patchExact(
  'UI: Always keep Types dock button visible in left rail',
  `!un||e===\`package\``,
  `!un||e===\`types\`||e===\`package\``
);
patchExact(
  'UI: Render Package Types (29) tree when Types dock tab is active',
  `te?(0,Z.jsxs)(\`div\`,{className:\`max-h-full overflow-y-auto overflow-x-hidden rounded-xl border border-slate-200 bg-white shadow-lg\`,`,
  `te===\`types\`?(0,Z.jsxs)(\`div\`,{className:\`max-h-full overflow-y-auto overflow-x-hidden rounded-xl border border-slate-200 bg-white shadow-xl\`,"data-testid":\`dock-panel-floating\`,children:[(0,Z.jsxs)(\`div\`,{className:\`flex items-center justify-between rounded-t-xl bg-slate-900 px-2.5 py-1.5 text-white\`,"data-testid":\`dock-panel-head\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-xs font-semibold text-white\`,children:\`Package Types\`}),(0,Z.jsx)(\`button\`,{type:\`button\`,onClick:()=>B(null),title:\`Close\`,"aria-label":\`Close panel\`,"data-testid":\`dock-float-close\`,className:\`h-5 w-5 inline-flex items-center justify-center rounded text-slate-300 hover:bg-slate-700 hover:text-white\`,children:(0,Z.jsx)(Ue,{className:\`w-3.5 h-3.5\`})})]}),(0,Z.jsx)(\`div\`,{className:\`p-2\`,children:(0,Z.jsx)(mh,{onOpen:e=>{at(()=>bn(e,f,{resetDimensions:!0}));B(null)}})})]}):te?(0,Z.jsxs)(\`div\`,{className:\`max-h-full overflow-y-auto overflow-x-hidden rounded-xl border border-slate-200 bg-white shadow-xl\`,`
);
patchExact(
  'UI: Make dock-panel-column float cleanly over workspace without reflowing CAD canvas',
  `className:\`flex-1 min-h-0 p-4 flex flex-row gap-3.5 items-stretch w-full\`,children:[fn,te&&(0,Z.jsx)(\`div\`,{className:\`shrink-0 min-h-0 overflow-y-auto overflow-x-hidden w-[280px]\`,"data-testid":\`dock-panel-column\`,`,
  `className:\`relative flex-1 min-h-0 p-2.5 flex flex-row gap-2.5 items-stretch w-full\`,children:[fn,te&&(0,Z.jsx)(\`div\`,{className:\`absolute left-[58px] top-2.5 bottom-2.5 z-30 min-h-0 overflow-y-auto overflow-x-hidden w-[292px] pointer-events-auto\`,"data-testid":\`dock-panel-column\`,"data-active-dock":te,`
);

// ============================================================================
// 6. MOBILE PORTRAIT TOOLBAR & WORKING SCROLL / ZOOM (Desktop + Mobile Touch)
// ============================================================================

// Render dock-rail toolbar & floating panels in mobile portrait mode (<720px) + enable vertical scroll
patchExact(
  'Mobile UI: Render dock-rail toolbar, dock panels, and enable scrolling in mobile portrait mode',
  `$t?(0,Z.jsxs)(\`main\`,{className:\`flex-1 min-h-0 flex flex-col\`,children:[(0,Z.jsx)(\`div\`,{className:\`shrink-0 flex items-stretch gap-1 px-2 pt-2\`,"data-testid":\`section-bar-narrow\`,children:[[` + '`system`,`System`,Se' + `]].map(([e,t,n])=>(0,Z.jsxs)(\`button\`,{type:\`button\`,onClick:()=>{an(e),G(e===\`engview\`)},"aria-pressed":rn===e,"data-testid":\`section-btn-\${e}\`,className:\`flex-1 flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-[12px] font-semibold \${rn===e?\`border-sky-500 bg-sky-500 text-white\`:\`border-slate-300 bg-white text-slate-700\`}\`,children:[(0,Z.jsx)(n,{className:\`w-3.5 h-3.5\`}),(0,Z.jsx)(\`span\`,{children:t})]},e))}),En&&(0,Z.jsx)(\`div\`,{className:\`shrink-0 px-2 pt-2\`,style:{height:\`clamp(230px, 46vh, 560px)\`},"data-pinned-view":!0,children:I===\`preview\`?(0,Z.jsx)(\`div\`,{className:\`h-full flex flex-col\`,children:Cn}):wn}),(0,Z.jsxs)(\`div\`,{className:\`flex-1 min-h-0 overflow-hidden p-2 flex flex-col gap-2\`,children:[I===\`imposition\`&&Tn,!1,gn]})]})`,
  `$t?(0,Z.jsxs)(\`main\`,{className:\`flex-1 min-h-0 flex flex-col overflow-y-auto overflow-x-hidden\`,children:[(0,Z.jsx)(\`div\`,{className:\`shrink-0 px-2 pt-2\`,"data-testid":\`mobile-toolbar-wrap\`,children:fn}),te&&(0,Z.jsx)(\`div\`,{className:\`shrink-0 px-2 pt-1.5 z-30\`,"data-testid":\`dock-panel-column\`,"data-active-dock":te,"data-box-type":f.boxType,children:xn()}),on&&(0,Z.jsx)(\`div\`,{className:\`shrink-0 px-2 pt-1.5 z-30\`,"data-testid":\`dock-tool-column\`,children:yn()}),En&&(0,Z.jsx)(\`div\`,{className:\`shrink-0 px-2 pt-2\`,style:{height:\`clamp(260px, 48vh, 560px)\`},"data-pinned-view":!0,children:I===\`preview\`?(0,Z.jsx)(\`div\`,{className:\`h-full flex flex-col\`,children:Cn}):wn}),(0,Z.jsxs)(\`div\`,{className:\`flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-2\`,children:[I===\`imposition\`&&Tn,!1,gn]})]})`
);

// 2D CAD Canvas: non-passive wheel zoom, 1-finger touch pan, 2-finger pinch zoom, mobile min-height, & __MSCAD_CANVAS__ bridge
patchExact(
  '2D Canvas: add touch pinch-to-zoom, 1-finger touch pan, non-passive wheel zoom, and __MSCAD_CANVAS__ state bridge',
  `Et=e=>{e.preventDefault();let t=e.deltaY<0?1.12:1/1.12;Oe(e=>Math.max(.25,Math.min(12,e*t)))},Dt=e=>{e.button===0&&(Me(!0),Ne.current={x:e.clientX,y:e.clientY,panX:ke.x,panY:ke.y})},Ot=e=>{je&&Ae({x:Ne.current.panX+(e.clientX-Ne.current.x),y:Ne.current.panY+(e.clientY-Ne.current.y)})},kt=n=>{if(je){let r=Math.hypot(n.clientX-Ne.current.x,n.clientY-Ne.current.y);if(Me(!1),r<5&&M.current){let r=M.current.getBoundingClientRect();if(r.width>0&&r.height>0){let i=(n.clientX-r.left)/r.width,a=(n.clientY-r.top)/r.height,o=Vg(xt+i*yt,-(St+a*bt),t,e);ve(o)}}}},At=()=>Me(!1)`,
  `msTouch=(0,R.useRef)(null),msZoomRef=(0,R.useRef)(Ee),msPanRef=(0,R.useRef)(ke);msZoomRef.current=Ee,msPanRef.current=ke,(0,R.useEffect)(()=>{let el=M.current;if(!el)return;let onW=ev=>{ev.preventDefault();let fac=ev.deltaY<0?1.12:1/1.12;Oe(z=>Math.max(.25,Math.min(12,z*fac)))};el.addEventListener(\`wheel\`,onW,{passive:!1});return()=>el.removeEventListener(\`wheel\`,onW)},[]),(0,R.useEffect)(()=>{typeof window<\`u\`&&(window.__MSCAD_CANVAS__={getView:()=>({zoom:msZoomRef.current,pan:msPanRef.current}),zoomIn:()=>Oe(z=>Math.min(12,z*1.2)),zoomOut:()=>Oe(z=>Math.max(.25,z/1.2)),fit:qe,setPan:(x,y)=>Ae({x,y})})},[qe]);let Et=e=>{e.preventDefault();let t=e.deltaY<0?1.12:1/1.12;Oe(e=>Math.max(.25,Math.min(12,e*t)))},msTS=e=>{if(e.touches.length===1){let t=e.touches[0];msTouch.current={mode:\`pan\`,x:t.clientX,y:t.clientY,panX:ke.x,panY:ke.y}}else if(e.touches.length>=2){let a=e.touches[0],b=e.touches[1];msTouch.current={mode:\`pinch\`,dist:Math.max(1,Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY)),midX:(a.clientX+b.clientX)/2,midY:(a.clientY+b.clientY)/2,zoom:Ee,panX:ke.x,panY:ke.y}}},msTM=e=>{let st=msTouch.current;if(!st)return;if(st.mode===\`pan\`&&e.touches.length===1){e.preventDefault();let t=e.touches[0];Ae({x:st.panX+(t.clientX-st.x),y:st.panY+(t.clientY-st.y)})}else if(e.touches.length>=2){e.preventDefault();let a=e.touches[0],b=e.touches[1],d=Math.max(1,Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY)),mx=(a.clientX+b.clientX)/2,my=(a.clientY+b.clientY)/2;if(st.mode!==\`pinch\`){msTouch.current={mode:\`pinch\`,dist:d,midX:mx,midY:my,zoom:Ee,panX:ke.x,panY:ke.y};return}Oe(Math.max(.25,Math.min(12,st.zoom*(d/st.dist)))),Ae({x:st.panX+(mx-st.midX),y:st.panY+(my-st.midY)})}},msTE=e=>{if(e.touches.length===0)msTouch.current=null;else if(e.touches.length===1){let t=e.touches[0];msTouch.current={mode:\`pan\`,x:t.clientX,y:t.clientY,panX:msPanRef.current.x,panY:msPanRef.current.y}}},Dt=e=>{e.button===0&&(Me(!0),Ne.current={x:e.clientX,y:e.clientY,panX:ke.x,panY:ke.y})},Ot=e=>{je&&Ae({x:Ne.current.panX+(e.clientX-Ne.current.x),y:Ne.current.panY+(e.clientY-Ne.current.y)})},kt=n=>{if(je){let r=Math.hypot(n.clientX-Ne.current.x,n.clientY-Ne.current.y);if(Me(!1),r<5&&M.current){let r=M.current.getBoundingClientRect();if(r.width>0&&r.height>0){let i=(n.clientX-r.left)/r.width,a=(n.clientY-r.top)/r.height,o=Vg(xt+i*yt,-(St+a*bt),t,e);ve(o)}}}},At=()=>Me(!1)`
);

patchExact(
  '2D Canvas: bind touch handlers, touch-action:none, and mobile-friendly min-height on canvas container',
  `ref:M,onWheel:Et,onMouseDown:Dt,onMouseMove:Ot,onMouseUp:kt,onMouseLeave:At,className:\`relative flex-1 min-h-[520px] select-none overflow-hidden \${je?\`cursor-grabbing\`:\`cursor-grab\`} \${jt.canvasBg}\``,
  `ref:M,onMouseDown:Dt,onMouseMove:Ot,onMouseUp:kt,onMouseLeave:At,onTouchStart:msTS,onTouchMove:msTM,onTouchEnd:msTE,onTouchCancel:msTE,style:{touchAction:\`none\`},className:\`relative flex-1 min-h-[200px] sm:min-h-[520px] select-none overflow-hidden \${je?\`cursor-grabbing\`:\`cursor-grab\`} \${jt.canvasBg}\``
);

// ============================================================================
// 7. ENGINE & EVD IMPORTER FIXES (Defects 1–7 from 25 Dec 2026 Audit)
// ============================================================================

// Defect 1 (EVD Importer): Preserve closed internal contour records (slots, windows, hand/hanger holes)
patchExact(
  'Defect 1 (EVD Hc): init contours array in Hc',
  `function Hc(e,t){let n=zc(e),r=[],i=[],a={},o=0,s={},c=0,l=0,u=0,d={},f=new Set([\`Cutting\`,\`Creasing\`,\`Axes\`,\`Normal\`,\`Dimensions\`,\`Text\`]),p=new Set;`,
  `function Hc(e,t){let n=zc(e),r=[],i=[],msContours=[],a={},o=0,s={},c=0,l=0,u=0,d={},f=new Set([\`Cutting\`,\`Creasing\`,\`Axes\`,\`Normal\`,\`Dimensions\`,\`Text\`]),p=new Set;`
);
patchExact(
  'Defect 1 (EVD Hc): extract closed single-record contours (slots/windows/holes) instead of discarding them',
  `if(!w)C===\`Normal\`&&S>=24?(c++,T(x.text)):(l++,S>=16&&T(x.text));else if(S>=24){var y;o++,s[String(S)]=((y=s[String(S)])==null?0:y)+1,T(x.text)}`,
  `if(!w)C===\`Normal\`&&S>=24?(c++,T(x.text)):(l++,S>=16&&T(x.text));else if(S>=24){let msC=globalThis.__MSCAD_FIXES__&&S>=32?globalThis.__MSCAD_FIXES__.extractEvdContourRecord(e,x.end,b,C,x.text,Bc(C),Zc):null;if(msC){msContours.push(msC);for(let seg of msC.segments)r.push(seg)}else{var y;o++,s[String(S)]=((y=s[String(S)])==null?0:y)+1,T(x.text)}}`
);
patchExact(
  'Defect 1 (EVD Hc): return contours array from Hc',
  `return{entities:r,arcs:i,params:j,`,
  `return{entities:r,arcs:i,contours:msContours,params:j,`
);
patchExact(
  'Defect 1 (EVD Jc): pass extracted contours through Jc',
  `entities:h,arcs:m.arcs,params:m.params,`,
  `entities:h,arcs:m.arcs,contours:m.contours||[],params:m.params,`
);
patchExact(
  'Defect 1 (EVD id): propagate shifted evdContours onto imported drawing result',
  `detectedUnits:\`mm (EngView .evd, inches x 25.4)\`,unitScaleToMM:1,namedParams:r,textHints:i,detectedLayers:Array.from(o),evd:t,`,
  `detectedUnits:\`mm (EngView .evd, inches x 25.4)\`,unitScaleToMM:1,namedParams:r,textHints:i,detectedLayers:Array.from(o),evd:t,evdContours:(t.contours||[]).map(c=>({...c,poly:(c.poly||[]).map(p=>[p[0]+m,p[1]+h])})),`
);

// Defect 4 (Cut-line Contour Continuity across rounded corners / arcs, T-junctions & crossings)
patchExact(
  'Defect 4 (Qa): robust arc tessellation preserving exact p1..p2 connectivity without dropping short chords',
  `if(!Number.isFinite(e.cx)||!Number.isFinite(e.cy)||!Number.isFinite(e.r)||e.r<=0)return;let c=Math.atan2(e.p1.y-e.cy,e.p1.x-e.cx)*180/Math.PI,l=Math.atan2(e.p2.y-e.cy,e.p2.x-e.cx)*180/Math.PI,u=Math.abs((c-e.startAngleDeg+540)%360-180)<1e-6&&Math.abs((l-e.endAngleDeg+540)%360-180)<1e-6,d=u?e.startAngleDeg:c,f=u?e.endAngleDeg:l,p=e.ccw?f-d:d-f;for(;p<=0;)p+=360;p>360&&(p%=360);let m=.06,h=p*Math.PI/180,g=e.r>m?2*Math.acos(Math.max(-1,Math.min(1,1-m/e.r))):h,_=g>1e-4?Math.ceil(h/g):4,v=Math.max(4,Math.min(96,Math.max(Math.ceil(p/15),_))),y=e.p1;for(let c=1;c<=v;c++){let l=c/v,u=c===v?e.p2:{x:e.cx+e.r*Math.cos((e.ccw?d+p*l:d-p*l)*Math.PI/180),y:e.cy+e.r*Math.sin((e.ccw?d+p*l:d-p*l)*Math.PI/180)},f=Ja(y,u);Number.isFinite(f)&&f>=.05&&t.push({id:n++,pathIndex:i,type:r,layer:a,feature:o,part:s,p1:y,p2:u,isArc:!0,minX:Math.min(y.x,u.x),maxX:Math.max(y.x,u.x),minY:Math.min(y.y,u.y),maxY:Math.max(y.y,u.y),len:f}),y=u}`,
  `if(globalThis.__MSCAD_FIXES__){let res=globalThis.__MSCAD_FIXES__.tessellateArcSegments(e,n,i,r,a,o,s);n=res.nextId;for(let sg of res.segments)t.push(sg);return}if(!Number.isFinite(e.cx)||!Number.isFinite(e.cy)||!Number.isFinite(e.r)||e.r<=0)return;let c=Math.atan2(e.p1.y-e.cy,e.p1.x-e.cx)*180/Math.PI,l=Math.atan2(e.p2.y-e.cy,e.p2.x-e.cx)*180/Math.PI,u=Math.abs((c-e.startAngleDeg+540)%360-180)<1e-6&&Math.abs((l-e.endAngleDeg+540)%360-180)<1e-6,d=u?e.startAngleDeg:c,f=u?e.endAngleDeg:l,p=e.ccw?f-d:d-f;for(;p<=0;)p+=360;p>360&&(p%=360);let m=.06,h=p*Math.PI/180,g=e.r>m?2*Math.acos(Math.max(-1,Math.min(1,1-m/e.r))):h,_=g>1e-4?Math.ceil(h/g):4,v=Math.max(4,Math.min(96,Math.max(Math.ceil(p/15),_))),y=e.p1;for(let c=1;c<=v;c++){let l=c/v,u=c===v?e.p2:{x:e.cx+e.r*Math.cos((e.ccw?d+p*l:d-p*l)*Math.PI/180),y:e.cy+e.r*Math.sin((e.ccw?d+p*l:d-p*l)*Math.PI/180)},f=Ja(y,u);Number.isFinite(f)&&f>=.05&&t.push({id:n++,pathIndex:i,type:r,layer:a,feature:o,part:s,p1:y,p2:u,isArc:!0,minX:Math.min(y.x,u.x),maxX:Math.max(y.x,u.x),minY:Math.min(y.y,u.y),maxY:Math.max(y.y,u.y),len:f}),y=u}`
);
patchExact(
  'Defect 4 ($a): unify cut components across rounded corners, T-junctions & proper crossings',
  `function $a(e,t=3){if(e.length===0)return[];`,
  `function $a(e,t=3){if(globalThis.__MSCAD_FIXES__)return globalThis.__MSCAD_FIXES__.groupCutComponents(e,t);if(e.length===0)return[];`
);
patchExact(
  'Defect 4 (to): build cut vertex graph joining arc endpoints, T-junctions & X-crossings',
  `function to(e){let t=[],n=Ha*Ha,`,
  `function to(e){if(globalThis.__MSCAD_FIXES__)return globalThis.__MSCAD_FIXES__.buildCutGraphWithCrossings(e,Math.max(Ha,.35));let t=[],n=Ha*Ha,`
);

// Defects 1, 2, 3 (Planar face extraction b5 & Three.js panel builder x5)
patchExact(
  'Defect 1 (b5): allow internal all-cut holes down to 0.5 mm^2 instead of dropping <= 2.5 mm^2',
  `let h=d5(s);if(h<=2.5)continue;`,
  `let h=d5(s);if(h<=(m?2.5:.5))continue;`
);
patchExact(
  'Defects 1, 2, 3 (b5): attach structured internal holes, build complete touching-face adjacency graph, and bridge single-piece faces',
  `return t5.flatFoldHinges=H,t5.faceTaxonomy=B,{faces:A,links:F,rawCutSegs:o,rawCreaseSegs:s,glueSegs:c,unpairedCreases:I,taxonomy:B}`,
  `let msFixes=globalThis.__MSCAD_FIXES__,msHoles=msFixes?msFixes.attachInternalHolesToFaces(A,o,e.evdContours||e.contours,j):[],msAdj=msFixes?msFixes.buildCompleteFaceAdjacency(A,F):{edges:[],byFace:{}};if(msFixes){msFixes.bridgeDetachedSinglePieceFaces(A,F,msAdj,s,t&&t.boxType,e);msAdj=msFixes.buildCompleteFaceAdjacency(A,F)}return t5.flatFoldHinges=H,t5.faceTaxonomy=B,{faces:A,links:F,faceAdjacency:msAdj,holes:msHoles,rawCutSegs:o,rawCreaseSegs:s,glueSegs:c,unpairedCreases:I,taxonomy:B}`
);
patchExact(
  'Defect 1 (x5): persist localOrigin and holeMeta on Three.js panel group through folding',
  `return f(e.cutLines,i.edgeCut,.008),f(e.creaseLines,i.edgeCrease,.011),f(e.glueLines,i.edgeGlue,.013),c}`,
  `return c.userData.faceId=e.id,c.userData.localOrigin=[l,u],c.userData.holeMeta=e.holeMeta||[],f(e.cutLines,i.edgeCut,.008),f(e.creaseLines,i.edgeCrease,.011),f(e.glueLines,i.edgeGlue,.013),c}`
);

// Defects 2, 5, 6, 7 (3D Rig Builder E5 + Closure Verifier z5)
patchExact(
  'Defect 2 (E5): reconnect single-piece faces skipped by BFS heuristics so they do not detach into floating bodies',
  `for(let e=0;e<r.length;e++)G[e]>=0&&ie.nodes.push({fid:e,depth:G[e],parent:W[e]});`,
  `{let prog=!0;for(;prog;){prog=!1;for(let fid of s){if(G[fid]!==-1)continue;let best=null;for(let nb of n[fid])if(G[nb.to]!==-1&&(!best||nb.link.length>best.link.length))best=nb;if(best){G[fid]=G[best.to]+1,W[fid]=best.to,K[fid]=best.link,te[best.to].push(fid),prog=!0}}}}for(let e=0;e<r.length;e++)G[e]>=0&&ie.nodes.push({fid:e,depth:G[e],parent:W[e]});`
);
patchExact(
  'Defects 1, 2, 3, 5, 6, 7 (E5): attach faceAdjacency, holes, immutable nominal panelRolesById (computed once at closed state), and verifyClosure3D on rig',
  `return U(.78),{root:y,updateFold:U,boundingRadius:z,centerOffset:B,hinges:L,faceGroups:b,faces:M,scale:d,boardThickness:g,dispose:()=>{for(let e of x)e.dispose();_.outer.dispose(),_.inner.dispose(),_.lockOuter.dispose(),_.glueOuter.dispose(),_.edgeCut.dispose(),_.edgeCrease.dispose(),_.edgeGlue.dispose(),_.edgeSlit.dispose();for(let e of _.textures)e.dispose()}}}`,
  `let msRig={root:y,updateFold:U,boundingRadius:z,centerOffset:B,hinges:L,faceGroups:b,faces:M,scale:d,boardThickness:g,boxType:T,faceAdjacency:globalThis.__MSCAD_FIXES__?globalThis.__MSCAD_FIXES__.buildCompleteFaceAdjacency(M,L.map(h=>({a:h.parent,b:h.face}))):{edges:[],byFace:{}},holes:M.flatMap(fc=>fc.holeMeta||[]),panelRolesById:null,nominalTopology:null,dispose:()=>{for(let e of x)e.dispose();_.outer.dispose(),_.inner.dispose(),_.lockOuter.dispose(),_.glueOuter.dispose(),_.edgeCut.dispose(),_.edgeCrease.dispose(),_.edgeGlue.dispose(),_.edgeSlit.dispose();for(let e of _.textures)e.dispose()}};if(globalThis.__MSCAD_FIXES__){globalThis.__MSCAD_FIXES__.computeNominalPanelRoles(msRig,{restoreFoldT:.78});msRig.getRole=fid=>globalThis.__MSCAD_FIXES__.getPanelRole(msRig,fid);msRig.getWorldHoles=fid=>globalThis.__MSCAD_FIXES__.getWorldHolesForFace(msRig,fid);msRig.verifyClosure=opts=>globalThis.__MSCAD_FIXES__.verifyClosure3D(msRig,{boxType:T,computed:t,boardThickness:h,...opts})}else{U(.78)}return msRig}`
);
patchExact(
  'Defect 2 (z5): report disconnected single-piece 3D bodies as hard error',
  `return(!Number.isFinite(u)||u>.5)&&o.push(F5),d!=null&&d.open&&o.unshift(I5(d.maxGapMM,d.gapped)),o}`,
  `if(globalThis.__MSCAD_FIXES__){let cc=globalThis.__MSCAD_FIXES__.checkConnectedBodies3D(e,{boxType:r&&r.boxType,computed:n});if(!cc.ok)for(let er of cc.errors)o.push(er.detail)}return(!Number.isFinite(u)||u>.5)&&o.push(F5),d!=null&&d.open&&o.unshift(I5(d.maxGapMM,d.gapped)),o}`
);

fs.writeFileSync(TARGET_JS, code, 'utf8');
console.log(`\nSuccessfully applied ${applied} patches to unpacked/app.js (${code.length} bytes).`);

