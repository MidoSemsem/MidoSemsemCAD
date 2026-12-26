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
// 2. VERIFIER & VALIDATOR (2026-12-26 Sections 1 & 2 + Spec #26/#27)
// ============================================================================

// Section 2.2: Fix strict collinearity test in ao() (<= 0.05 mm perp offset on BOTH endpoints,
// sin < 0.005) so parallel fold-back / double creases at distance DC are strictly parallel, NOT collinear!
patchExact(
  'Section 2.2 (ao): strict collinearity test (perp <= 0.05 mm both ends) so parallel DC double creases are never collinear',
  `if(Math.abs(c)/(o*s)<qa){let i=n/o,a=r/o;if(Math.abs((t.p1.x-e.p1.x)*-a+(t.p1.y-e.p1.y)*i)>.2)return{kind:\`none\`};`,
  `if(Math.abs(c)/(o*s)<.005){let i=n/o,a=r/o;if(Math.abs((t.p1.x-e.p1.x)*-a+(t.p1.y-e.p1.y)*i)>.05||Math.abs((t.p2.x-e.p1.x)*-a+(t.p2.y-e.p1.y)*i)>.05)return{kind:\`none\`};`
);

// Section 2.4: Closed outer loop counts cut + crease segments as part of geometric boundary,
// and treats slit ends as intentional ends (not outer loop breaks).
patchExact(
  'Section 2.4 (oo closed-loop): include cut + crease segments in outer boundary closure & keep slit ends intentional',
  `let c=(()=>{let e=n.filter(e=>e.adj.length===1);if(r&&i<=.35)return{closed:!1,leftover:e,hinged:0};let t=(e,t)=>Math.hypot(e.x-t.x,e.y-t.y)<=.35,o=new Set;for(let n of a){let r=e.find(e=>t(n.p1,e)),i=e.find(e=>t(n.p2,e));r&&i&&r!==i&&(o.add(r),o.add(i))}let s=e.filter(e=>!o.has(e));return{closed:e.length>0&&s.length===0,leftover:s,hinged:o.size}})(),u=c.closed;`,
  `let c=(()=>{let e=n.filter(e=>e.adj.length===1);if(r&&i<=.35)return{closed:!1,leftover:e,hinged:0};let o=a.filter(s=>!(s.maxX<t.minX-.5||s.minX>t.maxX+.5||s.maxY<t.minY-.5||s.minY>t.maxY+.5));if(o.length>0){let cg=to([...t.edges,...o]),cr=ro(cg);if(cr.ring&&cr.closureErrorMM<=.35)return{closed:!0,leftover:[],hinged:e.length}}let k=(e,t)=>Math.hypot(e.x-t.x,e.y-t.y)<=.35,u=new Set;for(let n of a){let r=e.find(e=>k(n.p1,e)),i=e.find(e=>k(n.p2,e));r&&i&&r!==i&&(u.add(r),u.add(i))}let s=e.filter(e=>!u.has(e));return{closed:e.length>0&&s.length===0,leftover:s,hinged:u.size}})(),u=c.closed;`
);

// Section 2.2/2.3: Remove inline same-style doubled-knife failure inside outline-connectivity
// (duplicate lines are unified in the single duplicate rule in no-overlaps: same style = info, different style = fail)
patchExact(
  'Section 2.2/2.3 (oo outline-connectivity): remove duplicate same-style knife failure (unified in duplicate rule)',
  'if(h.length>0){j++;let e=`A cut segment lies along another cut edge with both its ends on it, so it is a doubled knife and not part of the outline: ${h.slice(0,6).map(e=>`${e.len.toFixed(1)} mm at (${((e.p1.x+e.p2.x)/2).toFixed(1)}, ${((e.p1.y+e.p2.y)/2).toFixed(1)})`).join(`; `)}${h.length>6?` and ${h.length-6} more`:``} on ${n}.`,t=h[0].p1;x.push({x:t.x,y:t.y,detail:e}),s.push({checkId:`outline-connectivity`,severity:`fail`,kind:`stray-segment`,x:t.x,y:t.y,detail:e})}',
  '/* Duplicate lines handled exclusively by unified duplicate rule (same style = reading info, differing style = sourced fail) */'
);

// Section 1.5: CREASE_RELIEF_TOL (Wa = 3.2) has NO source — keep 3.2 untouched, record as reading info only, NEVER fail!
patchExact(
  'Section 1.5 (oo crease-association): Wa=3.2 crease relief tolerance is reading-only (never fails a drawing)',
  'let P=[],F=0,I=0,L=0,R=0,z=0,B=[],',
  'let P=[],PRead=[],F=0,I=0,L=0,R=0,z=0,B=[],'
);
patchExact(
  'Section 1.5 (oo crease-association): route Wa=3.2 crease-end checks to reading info notes',
  'let t=`Crease end at (${e.x.toFixed(1)}, ${e.y.toFixed(1)}) mm stands open — the step stays open by design, recorded in ${n.source}.`;P.push({x:e.x,y:e.y,detail:t}),s.push({checkId:`crease-association`,severity:`warn`,kind:`crease-end-open-in-source`,x:e.x,y:e.y,detail:t})}}else if(I++,!c(`unassociated-crease-end`,e.x,e.y,1)){let t=`Crease end at (${e.x.toFixed(1)}, ${e.y.toFixed(1)}) mm is not anchored to any cut or crease line.`;P.push({x:e.x,y:e.y,detail:t}),s.push({checkId:`crease-association`,severity:`warn`,kind:`unassociated-crease-end`,x:e.x,y:e.y,detail:t})}}}',
  'let t=`Crease end at (${e.x.toFixed(1)}, ${e.y.toFixed(1)}) mm stands open — reading note (CREASE_RELIEF_TOL 3.2 mm), recorded in ${n.source}.`;PRead.push({x:e.x,y:e.y,detail:t}),s.push({checkId:`crease-relief-reading`,basis:`reading`,severity:`info`,kind:`crease-end-open-in-source`,x:e.x,y:e.y,detail:t})}}else if(I++,!c(`unassociated-crease-end`,e.x,e.y,1)){let t=`Crease end at (${e.x.toFixed(1)}, ${e.y.toFixed(1)}) mm exceeds CREASE_RELIEF_TOL (3.2 mm) — reading note only.`;PRead.push({x:e.x,y:e.y,detail:t}),s.push({checkId:`crease-relief-reading`,basis:`reading`,severity:`info`,kind:`unassociated-crease-end`,x:e.x,y:e.y,detail:t})}}}'
);

// Sections 2.1, 2.2, 2.3: Cut-through-crease = reading info only; Duplicate line = sourced fail ONLY when styles differ,
// reading info when styles match; merge & delete separate part-contact (Doubled Knife Line) check!
patchExact(
  'Sections 2.1/2.2/2.3 (oo no-overlaps): cut-through-crease info only + unified style-aware duplicate rule',
  'let oe=[],se=0,ce=0,le=0,ue=0,de=0,q=0;for(let e=0;e<i.length;e++){let t=i[e];for(let n=e+1;n<i.length;n++){let e=i[n];if(t.isArc&&e.isArc&&t.pathIndex===e.pathIndex&&Math.abs(t.id-e.id)<=1)continue;o[`no-overlaps`]++;let r=ao(t,e);if(r.kind===`overlap`){var fe,pe,me,he,ge,_e,ve,ye,be,xe,Se,Ce,we,Te,Ee,De,Oe,ke;let n=(e,t,n,r)=>Math.hypot(e-n,t-r)<.05,i=(fe=t.x1)==null?(pe=t.p1)==null?void 0:pe.x:fe,a=(me=t.y1)==null?(he=t.p1)==null?void 0:he.y:me,o=(ge=t.x2)==null?(_e=t.p2)==null?void 0:_e.x:ge,l=(ve=t.y2)==null?(ye=t.p2)==null?void 0:ye.y:ve,u=(be=e.x1)==null?(xe=e.p1)==null?void 0:xe.x:be,d=(Se=e.y1)==null?(Ce=e.p1)==null?void 0:Ce.y:Se,f=(we=e.x2)==null?(Te=e.p2)==null?void 0:Te.x:we,p=(Ee=e.y2)==null?(De=e.p2)==null?void 0:De.y:Ee,m=n(i,a,u,d)&&n(o,l,f,p),h=n(i,a,f,p)&&n(o,l,u,d);if(m||h){ue++;continue}if(((Oe=t.layer)==null?``:Oe)===((ke=e.layer)==null?``:ke)){le++;continue}if(!c(`cut-cut-overlap`,r.mid.x,r.mid.y,1.2)){var Ae,je;se++;let n=`Overlapping cut knives (${r.overlapLen.toFixed(1)} mm) at (${r.mid.x.toFixed(1)}, ${r.mid.y.toFixed(1)}) mm — two rules on one line from different layers (${(Ae=t.layer)==null?`unstated`:Ae} / ${(je=e.layer)==null?`unstated`:je}) — double-cut dieboard risk.`;oe.push({x:r.mid.x,y:r.mid.y,detail:n}),s.push({checkId:`no-overlaps`,severity:`fail`,kind:`cut-cut-overlap`,x:r.mid.x,y:r.mid.y,detail:n})}}else if(r.kind===`crossing`&&!c(`cut-cut-crossing`,r.pt.x,r.pt.y,1.2)){ce++;let e=`Crossing/intersecting cut knives at (${r.pt.x.toFixed(1)}, ${r.pt.y.toFixed(1)}) mm — die-cutting blade collision!`;oe.push({x:r.pt.x,y:r.pt.y,detail:e}),s.push({checkId:`no-overlaps`,severity:`fail`,kind:`cut-cut-crossing`,x:r.pt.x,y:r.pt.y,detail:e})}}}for(let e=0;e<i.length;e++){let n=i[e];for(let e=0;e<a.length;e++){let r=a[e];o[`no-overlaps`]++;let i=ao(n,r);if(i.kind===`overlap`)le++;else if(i.kind===`crossing`){var Me;let e=Math.hypot(i.pt.x-r.p1.x,i.pt.y-r.p1.y),a=Math.hypot(i.pt.x-r.p2.x,i.pt.y-r.p2.y),o=((Me=t==null?void 0:t.expectedCreaseEndsOnCut)==null?[]:Me).find(e=>Math.hypot(i.pt.x-e.x,i.pt.y-e.y)<=1),l=Math.min(e,a)<=.001;if(l&&!c(`crease-ends-on-cut`,i.pt.x,i.pt.y,1)){z++;let t=Math.min(e,a),n=`Crease ends on a cut at (${i.pt.x.toFixed(2)}, ${i.pt.y.toFixed(2)}) mm — the fold runs ${t.toFixed(3)} mm past the knife line. Note, not a defect${o?`: recorded in ${o.source}`:``}.`;B.push({x:i.pt.x,y:i.pt.y,detail:n}),oe.push({x:i.pt.x,y:i.pt.y,detail:n}),s.push({checkId:`no-overlaps`,severity:`warn`,kind:`crease-ends-on-cut`,x:i.pt.x,y:i.pt.y,detail:n})}else if(!l&&!c(`crease-crosses-cut`,i.pt.x,i.pt.y,1)){de++,R++;let t=E(n),r=Math.min(e,a),o=`Cut knife crosses a crease at (${i.pt.x.toFixed(1)}, ${i.pt.y.toFixed(1)}) mm — the blade passes through a fold line. The cut here is a ${t===`opening`?`closed opening inside a panel`:t===`slit`?`slit that separates nothing`:`knife line between two panels`}; the fold runs ${r.toFixed(2)} mm past it. [role:${t}]`;oe.push({x:i.pt.x,y:i.pt.y,detail:o}),s.push({checkId:`no-overlaps`,severity:`fail`,kind:`crease-crosses-cut`,x:i.pt.x,y:i.pt.y,detail:o})}}}}for(let e=0;e<a.length;e++){let t=a[e];for(let n=e+1;n<a.length;n++){let e=a[n];if(t.isArc&&e.isArc&&t.pathIndex===e.pathIndex&&Math.abs(t.id-e.id)<=1)continue;o[`no-overlaps`]++;let r=ao(t,e);if(r.kind===`overlap`&&!c(`crease-crease-overlap`,r.mid.x,r.mid.y,1.2)){q++;let e=`Duplicate overlapping crease rules (${r.overlapLen.toFixed(1)} mm) at (${r.mid.x.toFixed(1)}, ${r.mid.y.toFixed(1)}) mm.`;oe.push({x:r.mid.x,y:r.mid.y,detail:e}),s.push({checkId:`no-overlaps`,severity:`warn`,kind:`crease-crease-overlap`,x:r.mid.x,y:r.mid.y,detail:e})}}}',
  'let oe=[],dupSameNotes=[],cutCreaseCrossNotes=[],se=0,ce=0,le=0,ue=0,de=0,q=0,msStyle=sg=>`${String(sg.type||`cut`).toLowerCase()}|${String(sg.layer||``).trim().toLowerCase()}|${String(sg.strokeStyle||``).trim().toLowerCase()}`;for(let e=0;e<i.length;e++){let t=i[e];for(let n=e+1;n<i.length;n++){let e=i[n];if(t.isArc&&e.isArc&&t.pathIndex===e.pathIndex&&Math.abs(t.id-e.id)<=1)continue;o[`no-overlaps`]++;let r=ao(t,e);if(r.kind===`overlap`){if(msStyle(t)===msStyle(e)){ue++,le++;if(!c(`duplicate-same-style`,r.mid.x,r.mid.y,1.2)){let msg=`Duplicate collinear cut (${r.overlapLen.toFixed(1)} mm, same style) at (${r.mid.x.toFixed(1)}, ${r.mid.y.toFixed(1)}) mm — informational note, not a defect.`;dupSameNotes.push({x:r.mid.x,y:r.mid.y,detail:msg}),s.push({checkId:`duplicate-same-style-reading`,basis:`reading`,severity:`info`,kind:`duplicate-same-style`,x:r.mid.x,y:r.mid.y,detail:msg})}}else if(!c(`cut-cut-overlap`,r.mid.x,r.mid.y,1.2)){var Ae,je;se++;let n=`Overlapping collinear lines of differing styles (${r.overlapLen.toFixed(1)} mm) at (${r.mid.x.toFixed(1)}, ${r.mid.y.toFixed(1)}) mm (${(Ae=t.layer)==null?`default`:Ae} vs ${(je=e.layer)==null?`default`:je}).`;oe.push({x:r.mid.x,y:r.mid.y,detail:n}),s.push({checkId:`no-overlaps`,basis:`sourced`,severity:`fail`,kind:`cut-cut-overlap`,x:r.mid.x,y:r.mid.y,detail:n})}}else if(r.kind===`crossing`&&!c(`cut-cut-crossing`,r.pt.x,r.pt.y,1.2)){ce++;let e=`Crossing/intersecting cut knives at (${r.pt.x.toFixed(1)}, ${r.pt.y.toFixed(1)}) mm — die-cutting blade collision!`;oe.push({x:r.pt.x,y:r.pt.y,detail:e}),s.push({checkId:`no-overlaps`,basis:`sourced`,severity:`fail`,kind:`cut-cut-crossing`,x:r.pt.x,y:r.pt.y,detail:e})}}}for(let e=0;e<i.length;e++){let n=i[e];for(let e=0;e<a.length;e++){let r=a[e];o[`no-overlaps`]++;let i=ao(n,r);if(i.kind===`overlap`){if(!c(`cut-crease-overlap`,i.mid.x,i.mid.y,1.2)){se++;let msg=`Overlapping collinear lines of differing styles (cut + crease, ${i.overlapLen.toFixed(1)} mm) at (${i.mid.x.toFixed(1)}, ${i.mid.y.toFixed(1)}) mm.`;oe.push({x:i.mid.x,y:i.mid.y,detail:msg}),s.push({checkId:`no-overlaps`,basis:`sourced`,severity:`fail`,kind:`cut-crease-overlap`,x:i.mid.x,y:i.mid.y,detail:msg})}}else if(i.kind===`crossing`){var Me;let e=Math.hypot(i.pt.x-r.p1.x,i.pt.y-r.p1.y),a=Math.hypot(i.pt.x-r.p2.x,i.pt.y-r.p2.y),o=((Me=t==null?void 0:t.expectedCreaseEndsOnCut)==null?[]:Me).find(e=>Math.hypot(i.pt.x-e.x,i.pt.y-e.y)<=1),l=Math.min(e,a)<=.001;if(l&&!c(`crease-ends-on-cut`,i.pt.x,i.pt.y,1)){z++;let t=Math.min(e,a),n=`Crease ends on a cut at (${i.pt.x.toFixed(2)}, ${i.pt.y.toFixed(2)}) mm — note, not a defect${o?`: recorded in ${o.source}`:``}.`;B.push({x:i.pt.x,y:i.pt.y,detail:n}),cutCreaseCrossNotes.push({x:i.pt.x,y:i.pt.y,detail:n}),s.push({checkId:`cut-crosses-crease-reading`,basis:`reading`,severity:`info`,kind:`crease-ends-on-cut`,x:i.pt.x,y:i.pt.y,detail:n})}else if(!l&&!c(`cut-crosses-crease-info`,i.pt.x,i.pt.y,1)){de++,R++;let msg=`cut crosses crease - the die maker breaks the path at the crossing. (${i.pt.x.toFixed(1)}, ${i.pt.y.toFixed(1)}) mm`;cutCreaseCrossNotes.push({x:i.pt.x,y:i.pt.y,detail:msg}),s.push({checkId:`cut-crosses-crease-reading`,basis:`reading`,severity:`info`,kind:`cut-crosses-crease-info`,x:i.pt.x,y:i.pt.y,detail:msg})}}}}for(let e=0;e<a.length;e++){let t=a[e];for(let n=e+1;n<a.length;n++){let e=a[n];if(t.isArc&&e.isArc&&t.pathIndex===e.pathIndex&&Math.abs(t.id-e.id)<=1)continue;o[`no-overlaps`]++;let r=ao(t,e);if(r.kind===`overlap`){if(msStyle(t)===msStyle(e)){q++;if(!c(`duplicate-same-style`,r.mid.x,r.mid.y,1.2)){let msg=`Duplicate collinear crease (${r.overlapLen.toFixed(1)} mm, same style) at (${r.mid.x.toFixed(1)}, ${r.mid.y.toFixed(1)}) mm — informational note, not a defect.`;dupSameNotes.push({x:r.mid.x,y:r.mid.y,detail:msg}),s.push({checkId:`duplicate-same-style-reading`,basis:`reading`,severity:`info`,kind:`duplicate-same-style`,x:r.mid.x,y:r.mid.y,detail:msg})}}else if(!c(`crease-crease-overlap`,r.mid.x,r.mid.y,1.2)){se++;let msg=`Overlapping collinear creases of differing styles (${r.overlapLen.toFixed(1)} mm) at (${r.mid.x.toFixed(1)}, ${r.mid.y.toFixed(1)}) mm.`;oe.push({x:r.mid.x,y:r.mid.y,detail:msg}),s.push({checkId:`no-overlaps`,basis:`sourced`,severity:`fail`,kind:`crease-crease-overlap`,x:r.mid.x,y:r.mid.y,detail:msg})}}}}'
);

// Items #26 & #27: Tip = shared vertex with direction diff > 175 deg (< 5 deg interior angle),
// Remove arbitrary 26 deg / 16 deg corner limits, state 1.59 mm bend radius check (reading basis).
patchExact(
  'Spec #26/#27: tip classification (>175 deg direction diff, <5 deg interior) + reading basis',
  'if(m>8&&m<26&&h>=3&&(m<ze&&(ze=m),!c(`dieboard-acute-angle`,n.x,n.y,1.5))){Pe++;let e=`Sharp cut point of ${m.toFixed(1)}° at (${n.x.toFixed(1)}, ${n.y.toFixed(1)}) mm: two knife rules meet at a sharp point. This is a measurement, not a rule: no published figure we hold sets a minimum angle here, so nothing fails for it. If the point looks too tight to you, open the angle or round it.`;Ne.push({x:n.x,y:n.y,detail:e}),s.push({checkId:`dieboard-safety`,severity:`warn`,kind:`dieboard-acute-angle`,x:n.x,y:n.y,detail:e,angleDeg:Number(m.toFixed(1))})}',
  'if(m<5&&h>=3&&(m<ze&&(ze=m),!c(`dieboard-acute-angle`,n.x,n.y,1.5))){Pe++;let e=`Needle tip (${m.toFixed(1)}° interior, >175° direction reversal, below 1.59 mm bend radius) at (${n.x.toFixed(1)}, ${n.y.toFixed(1)}) mm.`;Ne.push({x:n.x,y:n.y,detail:e}),s.push({checkId:`dieboard-safety`,basis:`reading`,severity:`info`,kind:`dieboard-acute-angle`,x:n.x,y:n.y,detail:e,angleDeg:Number(m.toFixed(1))})}'
);

// Mark remaining dieboard-safety reading issues as basis: 'reading', severity: 'info'
patchExact(
  'Section 1.1/1.3 (oo dieboard-safety): mark bridge & vgap measurements as reading info',
  's.push({checkId:`dieboard-safety`,severity:`warn`,kind:`dieboard-tight-bridge`,x:a,y:o,detail:e,gapMM:Number(i.toFixed(2))})',
  's.push({checkId:`dieboard-safety`,basis:`reading`,severity:`info`,kind:`dieboard-tight-bridge`,x:a,y:o,detail:e,gapMM:Number(i.toFixed(2))})'
);
patchExact(
  'Section 1.1/1.3 (oo dieboard-safety): mark vgap measurement as reading info',
  's.push({checkId:`dieboard-safety`,kind:`dieboard-tight-vgap`,severity:`warn`,x:n,y:r,detail:e})',
  's.push({checkId:`dieboard-safety`,basis:`reading`,kind:`dieboard-tight-vgap`,severity:`info`,x:n,y:r,detail:e})'
);

// Sections 1.1-1.5, 2.1-2.4, 4.5: Every check declares its own basis ('sourced' | 'reading') with source comments,
// delete separate part-contact check, compute overallStatus & counts EXCLUSIVELY from sourced checks (excluding n/a from denominator).
patchExact(
  'Sections 1 & 2 (oo checks + overallStatus): declare basis on every check, delete part-contact, score sourced checks only',
  'let Ue=L>0?`fail`:I>0?`warn`:`pass`,We=se>0||ce>0||de>0?`fail`:q>0||z>0?`warn`:`pass`,Ge=Pe>0||Fe>0||Ie>0?`warn`:`pass`,Ke=Math.max(0,C.filter(e=>{var t;return((t=e.features)==null?[]:t).length===0}).length-M-k.size),qe=[{id:`closed-loop`,title:`Closed Outer Loop & Segment Sum`,status:b,summary:b===`pass`?`${f}/${u.length} piece perimeter loop(s) closed cleanly (ΣΔv ≤ ${p.toFixed(2)} mm)${h>0?` · ${h} internal slit end(s)`:``}.`:`Outer cut continuity defect: ${u.length-f} unclosed loop(s), ${m} open outer endpoint(s).`,metric:`${f}/${u.length} closed · err ${Number.isFinite(p)?p.toFixed(2):`∞`} mm`+(m>0?` · ${m} open end(s)`:``)+(d.length>0?` · ${d.length} issue(s)`:``)+(h>0?` · ${h} intentional slit end(s)`:``),issues:d},{id:`outline-connectivity`,title:`One Cut Outline · Every Other Piece Declared`,status:j>0?`fail`:`pass`,summary:j>0?`The cut outline is not one piece: ${j} refusal(s) across ${C.length} cut piece(s). ${C.map(D).join(`; `)}.`:`One outline per part across ${C.length} cut piece(s)${O>0?`, ${O} declared feature(s) inside it`:``}.`,metric:(j>0?`${j} refusal(s) · ${C.length} piece(s)`:`1 outline · ${C.length-1} feature(s)`)+(Ke>0?` · ${Ke} undeclared`:``),issues:x},{id:`crease-association`,title:`Crease-to-Cut Association`,status:Ue,summary:Ue===`pass`?`All ${F} crease endpoints anchored to cut boundaries or fold nodes with zero floating creases.`:`${L} floating crease group(s), ${I} unanchored end(s), ${R} cut-crossing(s).`,metric:`${F}/${F+I} anchored`,issues:P},{id:`no-overlaps`,title:`Zero Overlapping / Crossing Die Rules`,status:We,summary:We===`pass`?`No cut-on-cut crossings, collinear cut overlaps, cut-on-crease, or duplicate crease overlaps detected across ${i.length+a.length} segments.`:`Detected ${ce} cut-cut crossing(s), ${se} cut-cut overlap(s), 0 cut-crease overlap(s), ${de} cut-through-crease crossing(s), and ${q} duplicate crease overlap(s).`,metric:`${ce+se+0+de+q} conflict(s)${z>0?` · ${z} crease end(s) on a cut (note)`:``}`,issues:oe},{id:`dieboard-safety`,title:`Dieboard Knife Angles & Bridges (our numbers)`,status:Ge,summary:Ge===`pass`?`No cut point sharper than 26°, no knife bridge narrower than 1.8 mm and no sub-3 mm gap between two cut rules across ${Be.length} straight cut rules.`:`${Pe} sharp cut point(s)${Pe>0?` (tightest ${ze.toFixed(1)}°)`:``}, ${Fe} narrow knife bridge(s) and ${Ie} sub-3 mm gap(s) between cut rules${Ie>0?` (tightest ${Re.toFixed(2)} mm)`:``}: the rule tip pinches, the dieboard bridge snaps, or the waste sliver will not strip.`,metric:Ge===`pass`?`≥ 26° · bridges OK · no sub-3 mm gap`:`${Pe+Fe+Ie} alert(s)`,issues:Ne}],Je=Sa(n.paths);Je.findings=Je.findings.filter(e=>e.kind===`duplicate-line`),o[`part-contact`]=Je.compared;let Ye=Je.findings.filter(e=>e.severity===`error`).length,Xe=Je.findings.filter(e=>e.severity===`warning`).length,Ze=Ye>0?`fail`:Xe>0?`warn`:`pass`;for(let e of Je.findings)s.push({checkId:`part-contact`,severity:e.severity===`error`?`fail`:`warn`,kind:e.kind===`duplicate-line`?`part-duplicate-line`:e.kind===`curve-contact`?`part-curve-contact`:`part-contact`,x:e.at.x,y:e.at.y,detail:e.pair});qe.push({id:`part-contact`,title:`Doubled Knife Line (one cut written twice)`,status:Ze,summary:Ze===`pass`?`No cut or crease line is written twice across ${Je.compared} pair(s) compared. How close two separate parts may come is an imposition rule, checked where boxes are laid out on the forme.`:`${Ye+Xe} doubled line(s) across ${Je.compared} pair(s) compared: the same cut or crease written twice.`,metric:Ze===`pass`?`no doubles`:`${Ye+Xe} finding(s)`,issues:Je.findings.map(e=>({x:e.at.x,y:e.at.y,detail:e.pair}))});for(let e of qe){if(o[e.id]>0)continue;if(t!=null&&t.noCrease){e.status=`n/a`,e.summary=`Not applicable: this family is declared fold-free (no creases in its flat), so this check has nothing to compare. ${e.summary}`,e.metric=`not applicable`;continue}let n=`Not evaluated: this check compared nothing (0 comparisons), so it has verified nothing. A blind check is not a clean one.`;e.status=`n/a`,e.issues=[...e.issues,{x:0,y:0,detail:n}],e.summary=`${n} ${e.summary}`,e.metric=`0 comparisons · not evaluated`,s.push({checkId:e.id,severity:`warn`,kind:`check-not-evaluated`,x:0,y:0,detail:n})}let Qe=qe.some(e=>e.status===`fail`)?`fail`:qe.some(e=>e.status===`warn`)?`warn`:`pass`,$e=qe.reduce((e,t)=>e+(t.status===`pass`?100:t.status===`warn`?60:0),0);return{overallStatus:Qe,scorePct:Math.round($e/qe.length),',
  'let Ue=L>0?`fail`:`pass`,We=se>0||ce>0?`fail`:`pass`,Ge=`info`,Ke=Math.max(0,C.filter(e=>{var t;return((t=e.features)==null?[]:t).length===0}).length-M-k.size);\n' +
  'for(let iss of s){if(!iss.basis){iss.basis=(iss.checkId===`dieboard-safety`||iss.checkId===`crease-relief-reading`||iss.checkId===`cut-crosses-crease-reading`||iss.checkId===`duplicate-same-style-reading`)?`reading`:`sourced`}}\n' +
  'let qe=[\n' +
  '/* Sourced: Die-making outer blank rule (EngView/FEFCO dieboard perimeter must close continuously via cut+crease boundary; slit ends intentional). */\n' +
  '{id:`closed-loop`,basis:`sourced`,source:`EngView / FEFCO dieboard perimeter continuity rule`,title:`Closed Outer Loop (Cut + Crease)`,status:b,summary:b===`pass`?`${f}/${u.length} piece perimeter loop(s) closed cleanly (ΣΔv ≤ ${p.toFixed(2)} mm)${h>0?` · ${h} intentional slit end(s)`:``}.`:`Outer boundary defect: ${u.length-f} unclosed loop(s), ${m} open outer endpoint(s).`,metric:`${f}/${u.length} closed · err ${Number.isFinite(p)?p.toFixed(2):`∞`} mm`+(m>0?` · ${m} open end(s)`:``)+(h>0?` · ${h} slit end(s)`:``),issues:d},\n' +
  '/* Sourced: EngView/FEFCO single-blank rule (one continuous closed perimeter per declared part; internal cutouts tagged). */\n' +
  '{id:`outline-connectivity`,basis:`sourced`,source:`EngView / FEFCO single-blank outline rule`,title:`One Cut Outline · Every Other Piece Declared`,status:j>0?`fail`:`pass`,summary:j>0?`The cut outline is not one piece: ${j} refusal(s) across ${C.length} cut piece(s). ${C.map(D).join(`; `)}.`:`One outline per part across ${C.length} cut piece(s)${O>0?`, ${O} declared feature(s) inside it`:``}.`,metric:(j>0?`${j} refusal(s) · ${C.length} piece(s)`:`1 outline · ${C.length-1} feature(s)`)+(Ke>0?` · ${Ke} undeclared`:``),issues:x},\n' +
  '/* Sourced: Die-making creasing rule (every crease network must connect to a cut boundary; floating creases cannot register on press). */\n' +
  '{id:`crease-association`,basis:`sourced`,source:`Die-making creasing network anchor rule`,title:`Crease Network Connected to Cut Boundary`,status:Ue,summary:Ue===`pass`?`Zero floating crease components across ${a.length} crease segments.`:`${L} floating crease group(s) with no contact to any cut line.`,metric:L===0?`0 floating`:`${L} floating`,issues:P},\n' +
  '/* Sourced: Die-making blade rule (cut-on-cut blade crossings and collinear differing-style overlaps corrupt dieboard tooling). */\n' +
  '{id:`no-overlaps`,basis:`sourced`,source:`Die-making blade collision & differing-style duplicate rule`,title:`Zero Blade Crossings & Differing-Style Duplicates`,status:We,summary:We===`pass`?`No cut-cut crossings or collinear differing-style overlaps across ${i.length+a.length} segments.`:`Detected ${ce} cut-cut crossing(s) and ${se} collinear differing-style overlap(s).`,metric:ce+se===0?`0 conflicts`:`${ce+se} conflict(s)`,issues:oe},\n' +
  '/* Reading tolerance (no published source): CREASE_RELIEF_TOL = 3.2 mm — informational only, never fails a drawing. */\n' +
  '{id:`crease-relief-reading`,basis:`reading`,title:`Crease Relief Tolerance Reading (3.2 mm)`,status:`info`,summary:I===0?`All ${F} crease endpoints within 3.2 mm reading tolerance.`:`${I} crease end(s) beyond 3.2 mm reading tolerance (informational only; never fails).`,metric:`${F}/${F+I} within 3.2 mm`,issues:PRead},\n' +
  '/* Reading note (Section 2.1): Cut-through-crease crossing is NOT a defect — die maker breaks the path at the crossing. */\n' +
  '{id:`cut-crosses-crease-reading`,basis:`reading`,title:`Cut Crosses Crease (Informational)`,status:`info`,summary:de===0?`No cut-through-crease crossings in this flat.`:`${de} crossing(s): cut crosses crease - the die maker breaks the path at the crossing.`,metric:de===0?`none`:`${de} note(s)`,issues:cutCreaseCrossNotes},\n' +
  '/* Reading note (Section 2.2): Same-style duplicate collinear lines are informational, never a failure. */\n' +
  '{id:`duplicate-same-style-reading`,basis:`reading`,title:`Duplicate Collinear Lines · Same Style (Informational)`,status:`info`,summary:dupSameNotes.length===0?`No same-style collinear duplicate lines detected.`:`${dupSameNotes.length} same-style duplicate line(s) noted (informational only, not a defect).`,metric:dupSameNotes.length===0?`none`:`${dupSameNotes.length} note(s)`,issues:dupSameNotes},\n' +
  '/* Reading measurements: empirical dieboard knife tips (R >= 1.59 mm), bridges, and stripping gaps — informational only. */\n' +
  '{id:`dieboard-safety`,basis:`reading`,title:`Dieboard Knife Tips & Bridges (Reading)`,status:Ge,summary:Pe+Fe+Ie===0?`All shared-vertex tips clear 1.59 mm bend radius (>5°), bridges ≥ 1.8 mm, gaps ≥ 3 mm across ${Be.length} straight cut rules.`:`${Pe} needle tip(s), ${Fe} narrow bridge(s), ${Ie} sub-3 mm gap(s) — informational readings only.`,metric:Pe+Fe+Ie===0?`R ≥ 1.59 mm · OK`:`${Pe+Fe+Ie} note(s)`,issues:Ne}\n' +
  '];\n' +
  'for(let e of qe){if(e.basis!==`sourced`)continue;if(o[e.id]>0)continue;if((t!=null&&t.noCrease)||(a.length===0&&e.id===`crease-association`)){e.status=`not-applicable`,e.summary=`Not applicable: this family is fold-free (no creases in its flat).`,e.metric=`NOT APPLICABLE`;continue}}\n' +
  'let msSourced=qe.filter(e=>e.basis===`sourced`),msApp=msSourced.filter(e=>e.status!==`not-applicable`&&e.status!==`n/a`),msPass=msApp.filter(e=>e.status===`pass`).length,msFail=msApp.filter(e=>e.status===`fail`).length,msSourcedIssues=s.filter(e=>e.basis===`sourced`&&(e.severity===`fail`||e.severity===`error`)),Qe=msFail>0?`fail`:`pass`,$e=msApp.length>0?Math.round(msPass*100/msApp.length):100;return{overallStatus:Qe,sourcedFailCount:msFail,sourcedFindingCount:msSourcedIssues.length,applicableSourcedCount:msApp.length,notApplicableCount:msSourced.length-msApp.length,readingNoteCount:qe.filter(e=>e.basis===`reading`).reduce((acc,c)=>acc+(c.issues?c.issues.length:0),0),scorePct:$e,'
);

// Keep co() overallStatus strictly bound to sourced checks only
patchExact(
  'Section 1.2 (co): compute overallStatus strictly from sourced checks',
  'e.overallStatus=e.checks.some(e=>e.status===`fail`)?`fail`:e.checks.some(e=>e.status===`warn`)?`warn`:`pass`}',
  'e.overallStatus=e.checks.filter(c=>c.basis===`sourced`&&c.status!==`n/a`&&c.status!==`not-applicable`).some(c=>c.status===`fail`)?`fail`:`pass`}'
);

// Sections 1.2, 2.1, 2.2: Fix sm() & cm() export blocker so cut-through-crease and same-style duplicates NEVER fail or block export!
patchExact(
  'Sections 1.2/2.1/2.2 (sm/cm): export blocker checks ONLY sourced failures (never cut-through-crease or same-style duplicate)',
  'function cm(e){let t=sm(Va(e.paths).paths);try{var n;let l=oo(e),u=new Set([`cut-cut-overlap`,`cut-cut-crossing`,`crease-crosses-cut`,`cut-crease-overlap`,`cut-crease-crossing`]);for(let e of(n=l.issues)==null?[]:n){var r,i,a,o,s,c;if(String((r=e.severity)==null?`fail`:r)!==`fail`)continue;let n=String((i=e.kind)==null?``:i);if(!u.has(n))continue;let l={x:Number((a=e.x)==null?0:a),y:Number((o=e.y)==null?0:o)},d=n||String((s=e.checkId)==null?`finding`:s);t.push({kind:`verifier`,at:l,detail:`the geometry verifier confirms ${d} at (${l.x.toFixed(2)}, ${l.y.toFixed(2)}) mm: ${String((c=e.detail)==null?``:c).slice(0,140)}`})}}catch(e){}return t}',
  'function cm(e){let t=[];try{var n;let l=oo(e),u=new Set([`cut-cut-overlap`,`cut-cut-crossing`,`cut-crease-overlap`,`crease-crease-overlap`,`duplicate-different-style`]);for(let e of(n=l.issues)==null?[]:n){var r,i,a,o,s,c;if(e.basis!==`sourced`)continue;if(String((r=e.severity)==null?`fail`:r)!==`fail`)continue;let n=String((i=e.kind)==null?``:i);if(!u.has(n))continue;let l={x:Number((a=e.x)==null?0:a),y:Number((o=e.y)==null?0:o)},d=n||String((s=e.checkId)==null?`finding`:s);t.push({kind:`verifier`,at:l,detail:`sourced rule finding ${d} at (${l.x.toFixed(2)}, ${l.y.toFixed(2)}) mm: ${String((c=e.detail)==null?``:c).slice(0,140)}`})}}catch(e){}return t}'
);

// ============================================================================
// 3. UI & SCREEN RULES (Sections 1.2-1.4, 4.5, Spec #31-#35, Thin Glue Marks, #53/#54)
// ============================================================================

// Thin glue marks matching cut/crease stroke weight
patchExact(
  'UI: Glue marks same stroke weight as cut/crease lines (Tt = 1.5*wt)',
  'Tt=Math.max(1.74,1.45*wt)',
  'Tt=1.5*wt'
);

// Item #31: Dynamic version stamp from window.__MSCAD_BUILD_VERSION__ (package.json + build clock)
patchExact(
  'Spec #31: Dynamic build version stamp from server/package.json',
  'dC=`1.1.98.288`;',
  'dC=(typeof window<`u`&&window.__MSCAD_BUILD_VERSION__)||`1.1.98-dev`;'
);

// Sections 1.2, 1.4: Verify badge counts ONLY sourced findings; zero sourced findings -> GREEN badge even when reading notes exist!
patchExact(
  'Sections 1.2/1.4: Verify badge counts ONLY sourced findings (0 sourced = green even with reading notes)',
  'e.verification&&(()=>{let t=e.verification,n=t.checks.filter(e=>e.status===`pass`).length,r=t.checks.filter(e=>e.status===`n/a`).length,i=t.checks.length,a=$e.length+cm(e).length,o=a>0?`fail`:t.overallStatus;return(0,Z.jsxs)(`button`,{type:`button`,onClick:()=>{V(e=>!e),U(null)},title:`Post-computation die-line geometry verification (outer loop closure, crease anchoring, zero overlapping rules). This is the geometry only - a box that carries a press fault or an unresolved closure is refused at export and is not production-approved here.`,className:`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${B?o===`pass`?`bg-emerald-600 text-white border-emerald-600`:o===`warn`?`bg-amber-500 text-white border-amber-500`:`bg-rose-600 text-white border-rose-600`:o===`pass`?`bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100`:o===`warn`?`bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100`:`bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100`}`,children:[o===`pass`?(0,Z.jsx)(Pe,{className:`w-3.5 h-3.5`}):(0,Z.jsx)(ze,{className:`w-3.5 h-3.5`}),(0,Z.jsx)(`span`,{children:o===`pass`?`Geometry ${n}/${i} checks${r>0?` · ${r} n/a`:``}`:a>0?`Not verified (${a} finding${a===1?``:`s`})`:(()=>{let e=t.checks.filter(e=>e.status===`fail`).length,n=t.issues.length;return`Verify (${e} of ${i} checks, ${n} finding${n===1?``:`s`})`})()})]})})()',
  'e.verification&&(()=>{let t=e.verification,msSourcedFail=t.issues.filter(x=>x.basis===`sourced`&&(x.severity===`fail`||x.severity===`error`)).length,msErrs=$e.filter(x=>x.severity===`error`||x.severity===`critical`).length,msCount=msSourcedFail+msErrs+cm(e).length,o=msCount>0||t.overallStatus===`fail`?`fail`:`pass`;return(0,Z.jsxs)(`button`,{type:`button`,"data-testid":`verify-badge`,"data-sourced-findings":msCount,onClick:()=>{V(e=>!e),U(null)},title:`Geometry verification: badge counts sourced manufacturing rules only. Reading tolerances stay informational.`,className:`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${B?o===`pass`?`bg-emerald-600 text-white border-emerald-600`:`bg-rose-600 text-white border-rose-600`:o===`pass`?`bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100`:`bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100`}`,children:[o===`pass`?(0,Z.jsx)(Pe,{className:`w-3.5 h-3.5`}):(0,Z.jsx)(ze,{className:`w-3.5 h-3.5`}),(0,Z.jsx)(`span`,{children:o===`pass`?`Geometry OK`:`Verify (${msCount||1} finding${(msCount||1)===1?``:`s`})`})]})})()'
);

// Sections 1.3 & 4.5: Verification Suite Drawer separates Sourced Manufacturing Rules (excluding N/A from denominator)
// from Reading Notes (Informational section — never red, never counted in badge or pass/fail ratio).
patchExact(
  'Sections 1.3/4.5: Verification Suite drawer separates Sourced Rules from Informational Reading Notes',
  '=e.verification,n=t.checks.filter(e=>e.status===`pass`).length,r=t.checks.filter(e=>e.status===`n/a`).length;return(0,Z.jsxs)(`div`,{onMouseDown:e=>e.stopPropagation(),className:`absolute top-3 left-3 z-10 bg-white/95 border border-slate-200 rounded-lg shadow-md px-3 py-2.5 text-[11px] text-slate-700 max-w-md space-y-2`,children:[(0,Z.jsxs)(`div`,{className:`flex items-center justify-between gap-3`,children:[(0,Z.jsxs)(`span`,{className:`font-bold text-slate-900 flex items-center gap-1.5`,children:[t.overallStatus===`pass`?(0,Z.jsx)(Pe,{className:`w-3.5 h-3.5 text-emerald-600`}):(0,Z.jsx)(ze,{className:`w-3.5 h-3.5 ${t.overallStatus===`warn`?`text-amber-500`:`text-rose-600`}`}),(0,Z.jsx)(`span`,{children:`Geometry Verification Suite`})]}),(0,Z.jsxs)(`span`,{className:`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${t.overallStatus===`pass`?`bg-emerald-100 text-emerald-800`:t.overallStatus===`warn`?`bg-amber-100 text-amber-800`:`bg-rose-100 text-rose-800`}`,children:[n,`/`,t.checks.length,` `,t.overallStatus.toUpperCase(),r>0?` · ${r} N/A`:``]})]}),(0,Z.jsx)(`div`,{className:`space-y-1.5`,children:t.checks.map(e=>(0,Z.jsxs)(`div`,{className:`flex items-start justify-between gap-2 text-[10.5px]`,children:[(0,Z.jsxs)(`div`,{className:`min-w-0`,children:[(0,Z.jsx)(`div`,{className:`font-semibold text-slate-800`,children:e.title}),(0,Z.jsx)(`div`,{className:`text-[10px] text-slate-500 leading-snug`,children:e.summary})]}),(0,Z.jsx)(`span`,{className:`shrink-0 px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold ${e.status===`pass`?`bg-emerald-50 text-emerald-700 border border-emerald-200`:e.status===`n/a`?`bg-slate-100 text-slate-600 border border-slate-300`:e.status===`warn`?`bg-amber-50 text-amber-700 border border-amber-200`:`bg-rose-50 text-rose-700 border border-rose-200`}`,children:e.metric})]},e.id))}),',
  '=e.verification,msS=t.checks.filter(c=>c.basis===`sourced`),msR=t.checks.filter(c=>c.basis===`reading`),msApp=msS.filter(c=>c.status!==`n/a`&&c.status!==`not-applicable`),n=msApp.filter(c=>c.status===`pass`).length,r=msS.length-msApp.length;return(0,Z.jsxs)(`div`,{onMouseDown:e=>e.stopPropagation(),"data-testid":`verification-drawer`,className:`absolute top-3 left-3 z-10 bg-white/95 border border-slate-200 rounded-lg shadow-md px-3 py-2.5 text-[11px] text-slate-700 max-w-md max-h-[75vh] overflow-y-auto space-y-2`,children:[(0,Z.jsxs)(`div`,{className:`flex items-center justify-between gap-3`,children:[(0,Z.jsxs)(`span`,{className:`font-bold text-slate-900 flex items-center gap-1.5`,children:[t.overallStatus===`pass`?(0,Z.jsx)(Pe,{className:`w-3.5 h-3.5 text-emerald-600`}):(0,Z.jsx)(ze,{className:`w-3.5 h-3.5 text-rose-600`}),(0,Z.jsx)(`span`,{children:`Geometry Verification Suite`})]}),(0,Z.jsxs)(`span`,{className:`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${t.overallStatus===`pass`?`bg-emerald-100 text-emerald-800`:`bg-rose-100 text-rose-800`}`,children:[n,`/`,msApp.length,` `,t.overallStatus.toUpperCase(),r>0?` · ${r} NOT APPLICABLE`:``]})]}),(0,Z.jsx)(`div`,{className:`text-[9.5px] font-bold uppercase tracking-wider text-slate-500`,children:`Sourced Manufacturing Rules`}),(0,Z.jsx)(`div`,{className:`space-y-1.5`,children:msS.map(e=>(0,Z.jsxs)(`div`,{className:`flex items-start justify-between gap-2 text-[10.5px]`,children:[(0,Z.jsxs)(`div`,{className:`min-w-0`,children:[(0,Z.jsx)(`div`,{className:`font-semibold text-slate-800`,children:e.title}),(0,Z.jsx)(`div`,{className:`text-[10px] text-slate-500 leading-snug`,children:e.summary})]}),(0,Z.jsx)(`span`,{className:`shrink-0 px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold ${e.status===`pass`?`bg-emerald-50 text-emerald-700 border border-emerald-200`:e.status===`n/a`||e.status===`not-applicable`?`bg-slate-100 text-slate-600 border border-slate-300`:`bg-rose-50 text-rose-700 border border-rose-200`}`,children:e.metric})]},e.id))}),msR.length>0&&(0,Z.jsxs)(`div`,{className:`pt-2 border-t border-slate-200 space-y-1.5`,"data-testid":`reading-notes-section`,children:[(0,Z.jsx)(`div`,{className:`text-[9.5px] font-bold uppercase tracking-wider text-slate-500`,children:`Reading Notes (Informational · Not Counted)`}),msR.map(e=>(0,Z.jsxs)(`div`,{className:`flex items-start justify-between gap-2 text-[10.5px]`,children:[(0,Z.jsxs)(`div`,{className:`min-w-0`,children:[(0,Z.jsx)(`div`,{className:`font-medium text-slate-700`,children:e.title}),(0,Z.jsx)(`div`,{className:`text-[10px] text-slate-500 leading-snug`,children:e.summary})]}),(0,Z.jsx)(`span`,{className:`shrink-0 px-1.5 py-0.5 rounded font-mono text-[9.5px] font-medium bg-slate-100 text-slate-600 border border-slate-200`,children:e.metric})]},e.id))]}),'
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

// 2D CAD Canvas: SINGLE screenToWorld(clientX, clientY) conversion path + 2D Measurement Overlay (M shortcut, Esc clear, NO toolbar button!)
// + non-passive wheel zoom, 1-finger touch pan, 2-finger pinch zoom, mobile min-height, & __MSCAD_CANVAS__ bridge
patchExact(
  'Section 6 & 2D Canvas: single screenToWorld(clientX, clientY), M/Esc measurement overlay, wheel/touch zoom & pan',
  `Et=e=>{e.preventDefault();let t=e.deltaY<0?1.12:1/1.12;Oe(e=>Math.max(.25,Math.min(12,e*t)))},Dt=e=>{e.button===0&&(Me(!0),Ne.current={x:e.clientX,y:e.clientY,panX:ke.x,panY:ke.y})},Ot=e=>{je&&Ae({x:Ne.current.panX+(e.clientX-Ne.current.x),y:Ne.current.panY+(e.clientY-Ne.current.y)})},kt=n=>{if(je){let r=Math.hypot(n.clientX-Ne.current.x,n.clientY-Ne.current.y);if(Me(!1),r<5&&M.current){let r=M.current.getBoundingClientRect();if(r.width>0&&r.height>0){let i=(n.clientX-r.left)/r.width,a=(n.clientY-r.top)/r.height,o=Vg(xt+i*yt,-(St+a*bt),t,e);ve(o)}}}},At=()=>Me(!1)`,
  `msTouch=(0,R.useRef)(null),msSvgRef=(0,R.useRef)(null),msZoomRef=(0,R.useRef)(Ee),msPanRef=(0,R.useRef)(ke),msVbRef=(0,R.useRef)({xt,St,yt,bt}),[msMeasMode,setMsMeasMode]=(0,R.useState)(!1),[msMeasPts,setMsMeasPts]=(0,R.useState)([]),[msMeasHover,setMsMeasHover]=(0,R.useState)(null),msMeasRef=(0,R.useRef)({mode:!1,pts:[]});msZoomRef.current=Ee,msPanRef.current=ke,msVbRef.current={xt,St,yt,bt},msMeasRef.current={mode:msMeasMode,pts:msMeasPts};
/* Section 6.1: ONE single conversion function screenToWorld(clientX, clientY) from live SVG viewBox -> world mm. Every 2D canvas caller uses this function. */
let screenToWorld=(0,R.useCallback)((clientX,clientY)=>{let el=msSvgRef.current||M.current;if(!el)return null;let rc=el.getBoundingClientRect();if(!(rc.width>0&&rc.height>0))return null;let vb=msVbRef.current,sc=Math.min(rc.width/vb.yt,rc.height/vb.bt),rw=vb.yt*sc,rh=vb.bt*sc,px=(rc.width-rw)*.5,py=(rc.height-rh)*.5,svgX=vb.xt+(clientX-rc.left-px)/sc,svgY=vb.St+(clientY-rc.top-py)/sc;return{x:svgX,y:-svgY,svgX,svgY}},[]);
(0,R.useEffect)(()=>{let el=M.current;if(!el)return;let onW=ev=>{ev.preventDefault();let fac=ev.deltaY<0?1.12:1/1.12;Oe(z=>Math.max(.25,Math.min(12,z*fac)))};el.addEventListener(\`wheel\`,onW,{passive:!1});return()=>el.removeEventListener(\`wheel\`,onW)},[]),
(0,R.useEffect)(()=>{let onKey=ev=>{let tg=ev.target,tag=tg&&tg.tagName?tg.tagName.toUpperCase():\`\`;if(tag===\`INPUT\`||tag===\`TEXTAREA\`||tag===\`SELECT\`||(tg&&tg.isContentEditable))return;if(!ev.ctrlKey&&!ev.metaKey&&!ev.altKey&&(ev.key===\`m\`||ev.key===\`M\`)){ev.preventDefault();setMsMeasMode(prev=>{if(prev){setMsMeasPts([]);setMsMeasHover(null)}return!prev})}else if(ev.key===\`Escape\`){setMsMeasPts(prev=>{if(prev.length>0){setMsMeasHover(null);return[]}setMsMeasMode(!1);setMsMeasHover(null);return[]})}};window.addEventListener(\`keydown\`,onKey);return()=>window.removeEventListener(\`keydown\`,onKey)},[]),
(0,R.useEffect)(()=>{typeof window<\`u\`&&(window.__MSCAD_CANVAS__={getView:()=>({zoom:msZoomRef.current,pan:msPanRef.current,viewBox:msVbRef.current}),zoomIn:()=>Oe(z=>Math.min(12,z*1.2)),zoomOut:()=>Oe(z=>Math.max(.25,z/1.2)),setZoom:z=>Oe(Math.max(.25,Math.min(12,z))),fit:qe,setPan:(x,y)=>Ae({x,y}),screenToWorld,getMeasureState:()=>{let pts=msMeasRef.current.pts,d=pts.length===2?Math.hypot(pts[1].x-pts[0].x,pts[1].y-pts[0].y):null;return{active:msMeasRef.current.mode,points:pts,distanceMM:d}},toggleMeasure:()=>setMsMeasMode(p=>{if(p){setMsMeasPts([]);setMsMeasHover(null)}return!p}),clearMeasure:()=>{setMsMeasPts([]);setMsMeasHover(null)}})},[qe,screenToWorld]);
let Et=e=>{e.preventDefault();let t=e.deltaY<0?1.12:1/1.12;Oe(e=>Math.max(.25,Math.min(12,e*t)))},msTS=e=>{if(e.touches.length===1){let t=e.touches[0];msTouch.current={mode:\`pan\`,x:t.clientX,y:t.clientY,panX:ke.x,panY:ke.y}}else if(e.touches.length>=2){let a=e.touches[0],b=e.touches[1];msTouch.current={mode:\`pinch\`,dist:Math.max(1,Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY)),midX:(a.clientX+b.clientX)/2,midY:(a.clientY+b.clientY)/2,zoom:Ee,panX:ke.x,panY:ke.y}}},msTM=e=>{let st=msTouch.current;if(!st)return;if(st.mode===\`pan\`&&e.touches.length===1){e.preventDefault();let t=e.touches[0];Ae({x:st.panX+(t.clientX-st.x),y:st.panY+(t.clientY-st.y)})}else if(e.touches.length>=2){e.preventDefault();let a=e.touches[0],b=e.touches[1],d=Math.max(1,Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY)),mx=(a.clientX+b.clientX)/2,my=(a.clientY+b.clientY)/2;if(st.mode!==\`pinch\`){msTouch.current={mode:\`pinch\`,dist:d,midX:mx,midY:my,zoom:Ee,panX:ke.x,panY:ke.y};return}Oe(Math.max(.25,Math.min(12,st.zoom*(d/st.dist)))),Ae({x:st.panX+(mx-st.midX),y:st.panY+(my-st.midY)})}},msTE=e=>{if(e.touches.length===0)msTouch.current=null;else if(e.touches.length===1){let t=e.touches[0];msTouch.current={mode:\`pan\`,x:t.clientX,y:t.clientY,panX:msPanRef.current.x,panY:msPanRef.current.y}}},Dt=e=>{e.button===0&&(Me(!0),Ne.current={x:e.clientX,y:e.clientY,panX:ke.x,panY:ke.y})},Ot=e=>{if(je){Ae({x:Ne.current.panX+(e.clientX-Ne.current.x),y:Ne.current.panY+(e.clientY-Ne.current.y)})}else if(msMeasMode&&msMeasPts.length===1){let pt=screenToWorld(e.clientX,e.clientY);pt&&setMsMeasHover(pt)}},kt=n=>{if(je){let r=Math.hypot(n.clientX-Ne.current.x,n.clientY-Ne.current.y);if(Me(!1),r<5){let pt=screenToWorld(n.clientX,n.clientY);if(pt){if(msMeasMode){setMsMeasPts(prev=>prev.length===1?[prev[0],pt]:[pt]);setMsMeasHover(null)}else{let o=Vg(pt.x,pt.y,t,e);ve(o)}}}}},At=()=>Me(!1)`
);

patchExact(
  '2D Canvas: bind touch handlers, touch-action:none, crosshair cursor in measure mode, and mobile-friendly min-height',
  `ref:M,onWheel:Et,onMouseDown:Dt,onMouseMove:Ot,onMouseUp:kt,onMouseLeave:At,className:\`relative flex-1 min-h-[520px] select-none overflow-hidden \${je?\`cursor-grabbing\`:\`cursor-grab\`} \${jt.canvasBg}\``,
  `ref:M,onMouseDown:Dt,onMouseMove:Ot,onMouseUp:kt,onMouseLeave:At,onTouchStart:msTS,onTouchMove:msTM,onTouchEnd:msTE,onTouchCancel:msTE,style:{touchAction:\`none\`},className:\`relative flex-1 min-h-[200px] sm:min-h-[520px] select-none overflow-hidden \${msMeasMode?\`cursor-crosshair\`:je?\`cursor-grabbing\`:\`cursor-grab\`} \${jt.canvasBg}\``
);

patchExact(
  'Section 6.1: attach msSvgRef to live 2D SVG for single-path screenToWorld',
  `(0,Z.jsxs)(\`svg\`,{width:\`100%\`,height:\`100%\`,viewBox:\`\${xt} \${St} \${yt} \${bt}\`,className:\`absolute inset-0 block w-full h-full\`,children:[`,
  `(0,Z.jsxs)(\`svg\`,{ref:msSvgRef,width:\`100%\`,height:\`100%\`,viewBox:\`\${xt} \${St} \${yt} \${bt}\`,className:\`absolute inset-0 block w-full h-full\`,children:[`
);

patchExact(
  'Section 6.2/6.4: render 2D measurement line/distance inside SVG + compact canvas status line (no toolbar button)',
  `T&&D.show&&D.over&&(0,Z.jsx)(vh,{img:T,ctl:D,bounds:rt})]}),Se&&(0,Z.jsx)(Ug,`,
  `T&&D.show&&D.over&&(0,Z.jsx)(vh,{img:T,ctl:D,bounds:rt}),msMeasMode&&msMeasPts.length>=1&&(()=>{let p1=msMeasPts[0],p2=msMeasPts.length===2?msMeasPts[1]:msMeasHover;if(!p2)return(0,Z.jsxs)(\`g\`,{className:\`pointer-events-none\`,"data-testid":\`measure-svg-overlay\`,children:[(0,Z.jsx)(\`circle\`,{cx:p1.x,cy:-p1.y,r:4*wt,fill:\`#0284C7\`,stroke:\`#FFFFFF\`,strokeWidth:1.2*wt})]});let dx=p2.x-p1.x,dy=p2.y-p1.y,dist=Math.hypot(dx,dy),mx=(p1.x+p2.x)*.5,my=-(p1.y+p2.y)*.5,lbl=\`\${dist.toFixed(2)} mm\`,bw=Math.max(58,lbl.length*6.2+14)*wt,bh=16*wt,isLive=msMeasPts.length===1;return(0,Z.jsxs)(\`g\`,{className:\`pointer-events-none\`,"data-testid":\`measure-svg-overlay\`,children:[(0,Z.jsx)(\`line\`,{x1:p1.x,y1:-p1.y,x2:p2.x,y2:-p2.y,stroke:\`#0284C7\`,strokeWidth:1.8*wt,strokeDasharray:isLive?\`\${4*wt} \${3*wt}\`:void 0}),(0,Z.jsx)(\`circle\`,{cx:p1.x,cy:-p1.y,r:3.6*wt,fill:\`#0284C7\`,stroke:\`#FFFFFF\`,strokeWidth:1.2*wt}),(0,Z.jsx)(\`circle\`,{cx:p2.x,cy:-p2.y,r:3.6*wt,fill:isLive?\`#38BDF8\`:\`#0284C7\`,stroke:\`#FFFFFF\`,strokeWidth:1.2*wt}),(0,Z.jsx)(\`rect\`,{x:mx-bw*.5,y:my-bh-4*wt,width:bw,height:bh,rx:3*wt,fill:\`#0F172A\`,fillOpacity:.92,stroke:\`#38BDF8\`,strokeWidth:.9*wt}),(0,Z.jsx)(\`text\`,{x:mx,y:my-bh*.5-1*wt,textAnchor:\`middle\`,fill:\`#FFFFFF\`,fontSize:9.2*wt,fontFamily:\`JetBrains Mono, monospace\`,fontWeight:\`700\`,"data-testid":\`measure-distance-label\`,children:lbl})]})})()]}),msMeasMode&&(0,Z.jsx)(\`div\`,{onMouseDown:e=>e.stopPropagation(),"data-testid":\`measure-status-line\`,style:{backgroundColor:\`rgba(15, 23, 42, 0.92)\`,color:\`#FFFFFF\`,border:\`1px solid #38BDF8\`,right:\`12px\`,bottom:\`12px\`},className:\`absolute z-20 pointer-events-none rounded-md px-2.5 py-1 text-[11px] font-mono shadow-sm\`,children:msMeasPts.length===2?(()=>{let dx=msMeasPts[1].x-msMeasPts[0].x,dy=msMeasPts[1].y-msMeasPts[0].y,d=Math.hypot(dx,dy);return\`Measure ON (M) · \${d.toFixed(2)} mm (Δx \${Math.abs(dx).toFixed(2)}, Δy \${Math.abs(dy).toFixed(2)}) · Click for new · Esc to clear\`})():msMeasPts.length===1?\`Measure ON (M) · Click 2nd point · Esc to clear\`:\`Measure ON (M) · Click 1st point · Esc to clear\`}),Se&&(0,Z.jsx)(Ug,`
);

// ============================================================================
// 7. ENGINE & EVD IMPORTER FIXES (Defects 1–7 + Section 3.1 Opening Bounds)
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
  'Section 3.1 (EVD id): preserve all four opening coordinates (x0,y0,x1,y1) + area after origin shift',
  `detectedUnits:\`mm (EngView .evd, inches x 25.4)\`,unitScaleToMM:1,namedParams:r,textHints:i,detectedLayers:Array.from(o),evd:t,`,
  `detectedUnits:\`mm (EngView .evd, inches x 25.4)\`,unitScaleToMM:1,namedParams:r,textHints:i,detectedLayers:Array.from(o),evd:t,evdContours:(t.contours||[]).map(c=>{let sp=(c.poly||[]).map(p=>[p[0]+m,p[1]+h]),x0=(c.x0!==void 0?c.x0:(c.bounds?c.bounds.minX:0))+m,y0=(c.y0!==void 0?c.y0:(c.bounds?c.bounds.minY:0))+h,x1=(c.x1!==void 0?c.x1:(c.bounds?c.bounds.maxX:0))+m,y1=(c.y1!==void 0?c.y1:(c.bounds?c.bounds.maxY:0))+h;return{...c,poly:sp,x0,y0,x1,y1,bounds:{...(c.bounds||{}),x0,y0,x1,y1,minX:x0,minY:y0,maxX:x1,maxY:y1,width:x1-x0,height:y1-y0}}}),`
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

// ============================================================================
// 8. 2026-12-26 13:00 REVIEW & MERGE IMPROVEMENTS (Items 1, 2, 4, 5, 6)
// ============================================================================

// Item 1: Distance-based T-junction split in fallback to() and embedded graph builder (never normalized ratio)
patchExact(
  'Review #1 (to fallback): distance-based T-junction split using snapTol instead of 0.01/0.99 ratio',
  `let h=((a.x-r.x)*s+(a.y-r.y)*c)/l;if(h<=.01||h>=.99)continue;`,
  `let h=((a.x-r.x)*s+(a.y-r.y)*c)/l,msLen=Math.sqrt(l),msDist=h*msLen;if(msDist<=o||msLen-msDist<=o)continue;`
);
patchExact(
  'Review #1 (embedded graph builder): distance-based T-junction split using splitTol instead of 0.01/0.99 ratio',
  `var t = ((px - ax) * abx + (py - ay) * aby) / abLen2;\n                if (t <= 0.01 || t >= 0.99) continue;`,
  `var t = ((px - ax) * abx + (py - ay) * aby) / abLen2;\n                var abLen = Math.sqrt(abLen2), distAlong = t * abLen;\n                if (distAlong <= splitTol || abLen - distAlong <= splitTol) continue;`
);

// Item 2: Ensure sm() never emits knife-through-crease anywhere (while cm() keeps cut-crease-overlap as differing-style duplicate)
patchExact(
  'Review #2 (sm): stop emitting knife-through-crease in legacy helper sm()',
  `function sm(e){let t=nm(e),n=t.filter(e=>e.kind===\`cut\`),r=t.filter(e=>e.kind===\`crease\`),i=[];for(let e of n)for(let t of r){if(t.type!==\`line\`)continue;let n=t.x2-t.x1,r=t.y2-t.y1,a=n*n+r*r;if(!(a<1e-12)){if(e.type===\`line\`){let a=e.x2-e.x1,o=e.y2-e.y1,s=a*r-o*n;if(Math.abs(s)<1e-9)continue;let c=((t.x1-e.x1)*r-(t.y1-e.y1)*n)/s,l=((t.x1-e.x1)*o-(t.y1-e.y1)*a)/s;om(c)&&om(l)&&i.push({kind:\`knife-through-crease\`,at:{x:e.x1+c*a,y:e.y1+c*o},detail:\`a knife from (\${e.x1.toFixed(2)}, \${e.y1.toFixed(2)}) to (\${e.x2.toFixed(2)}, \${e.y2.toFixed(2)}) crosses the fold from (\${t.x1.toFixed(2)}, \${t.y1.toFixed(2)}) to (\${t.x2.toFixed(2)}, \${t.y2.toFixed(2)})\`})}else{let o=e.cx-t.x1,s=e.cy-t.y1,c=a,l=-2*(o*n+s*r),u=o*o+s*s-e.r*e.r,d=l*l-4*c*u;if(d<=0)continue;let f=Math.sqrt(d);for(let a of[(-l-f)/(2*c),(-l+f)/(2*c)]){if(!om(a))continue;let o=t.x1+a*n,s=t.y1+a*r;im(e,Math.atan2(s-e.cy,o-e.cx)*180/Math.PI)&&i.push({kind:\`knife-through-crease\`,at:{x:o,y:s},detail:\`a knife arc of radius \${e.r.toFixed(2)} crosses the fold from (\${t.x1.toFixed(2)}, \${t.y1.toFixed(2)}) to (\${t.x2.toFixed(2)}, \${t.y2.toFixed(2)})\`})}}}}`,
  `function sm(e){let t=nm(e),n=t.filter(e=>e.kind===\`cut\`),i=[];`
);

// Item 4 & 5: Information items must never judge the work (strip prescriptive text on reading notes;
// downgrade unsourced acute-angle & 1.8 mm bridge in CAD validator to severity:'info';
// hide Expected / Acceptable Range / Recommended Fix on info items and color chips strictly by severity)
patchExact(
  'Review #4 (oo dieboard-tight-bridge): remove prescriptive fix phrasing from reading measurement',
  `This is a measurement, not a rule: no published bridge width is held here, so nothing fails for it. If the bridge looks too thin to you, widen the gap or join the rules.`,
  `Informational measurement (no published bridge width source).`
);
patchExact(
  'Review #4 (oo dieboard-tight-vgap): remove prescriptive fix phrasing from reading measurement',
  `This is a measurement, not a rule: no published stripping width is held here, so nothing fails for it. If the sliver looks too thin to strip, widen the gap or join the two rules.`,
  `Informational measurement (no published stripping width source).`
);
patchExact(
  'Review #5 (CAD validator): unsourced acute angle & 1.8 mm bridge are severity:info (never warning)',
  `o.push({id:\`geom-dieboard-acute-\${e}\`,x:n,y:r,severity:t.severity===\`fail\`?\`error\`:\`warning\`,errorName:\`Sharp Dieboard Cut Point (Rule Pinch)\`,locationLabel:\`Cut corner at (\${n.toFixed(1)}, \${r.toFixed(1)}) mm\`,actualValue:\`Cut corner \${i}\`,expectedValue:\`Cut corners 26° or more (16° is the hard minimum)\`,paramName:\`Flap Taper / Corner Relief\`,currentParamValue:\`\${S.length} sharp point(s)\`,recommendedFix:\`Open the angle or round the point (corner radius) so the rule tip does not pinch and the 18 mm dieboard wood does not break out.\`,acceptableRange:\`Our number: cut corners 26° or more, 16° the hard minimum. Not published by Marbach, Esko or Heidelberg - the rule register of 2026-12-20 carries 34 rules and not one angle figure (register line 24).\`})}let C=v.issues.filter(e=>e.kind===\`dieboard-tight-bridge\`);for(let e=0;e<Math.min(C.length,8);e++){let t=C[e],n=Number.isFinite(t.x)?t.x:l,r=Number.isFinite(t.y)?t.y:u,i=typeof t.gapMM==\`number\`?\`\${t.gapMM.toFixed(2)} mm\`:\`under 1.8 mm\`;o.push({id:\`geom-dieboard-bridge-\${e}\`,x:n,y:r,severity:\`warning\`,errorName:\`Narrow Dieboard Knife Bridge\`,locationLabel:\`Parallel knife rules at (\${n.toFixed(1)}, \${r.toFixed(1)}) mm\`,actualValue:\`Bridge gap \${i}\`,expectedValue:\`1.8 mm or more between parallel cut rules\`,paramName:\`Flap / Slot Clearance\`,currentParamValue:\`\${C.length} tight bridge(s)\`,recommendedFix:\`Widen the gap between the two rules or join them into one rule; an 18 mm dieboard bridge narrower than 1.8 mm snaps under the stripping load.\`,acceptableRange:\`Our number: parallel knife bridges 1.8 mm or more on an 18 mm dieboard. Not published by Marbach, Esko or Heidelberg - none of the three publishes a default bridge width (rule register line 24).\`})}`,
  `o.push({id:\`geom-dieboard-acute-\${e}\`,x:n,y:r,severity:\`info\`,errorName:\`Sharp Dieboard Cut Point (Measurement)\`,locationLabel:\`Cut corner at (\${n.toFixed(1)}, \${r.toFixed(1)}) mm\`,actualValue:\`Cut corner \${i}\`,paramName:\`Flap Taper / Corner Relief\`,currentParamValue:\`\${S.length} reading(s)\`})}let C=v.issues.filter(e=>e.kind===\`dieboard-tight-bridge\`);for(let e=0;e<Math.min(C.length,8);e++){let t=C[e],n=Number.isFinite(t.x)?t.x:l,r=Number.isFinite(t.y)?t.y:u,i=typeof t.gapMM==\`number\`?\`\${t.gapMM.toFixed(2)} mm\`:\`under 1.8 mm\`;o.push({id:\`geom-dieboard-bridge-\${e}\`,x:n,y:r,severity:\`info\`,errorName:\`Dieboard Knife Bridge (Measurement)\`,locationLabel:\`Parallel knife rules at (\${n.toFixed(1)}, \${r.toFixed(1)}) mm\`,actualValue:\`Bridge gap \${i}\`,paramName:\`Flap / Slot Clearance\`,currentParamValue:\`\${C.length} reading(s)\`})}`
);
patchExact(
  'Review #4 (Display layer): chip colors follow severity (info=neutral slate) and info items never show Expected or Recommended Fix',
  `children:$e.map((e,t)=>{let n=(et==null?void 0:et.id)===e.id;return(0,Z.jsxs)(\`button\`,{type:\`button\`,onClick:()=>fe(e.id),className:\`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border transition-colors \${n?e.severity===\`error\`?\`bg-rose-600 text-white border-rose-600\`:\`bg-amber-500 text-white border-amber-500\`:e.severity===\`error\`?\`bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100\`:\`bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100\`}\`,children:[(0,Z.jsxs)(\`span\`,{children:[\`#\`,t+1]}),(0,Z.jsx)(\`span\`,{className:\`truncate max-w-[110px] font-sans font-semibold\`,children:e.paramName})]},e.id)})}),et&&(0,Z.jsxs)(\`div\`,{className:\`p-3 space-y-2\`,children:[(0,Z.jsxs)(\`div\`,{className:\`flex items-start justify-between gap-2\`,children:[(0,Z.jsxs)(\`div\`,{children:[(0,Z.jsx)(\`div\`,{className:\`font-bold text-slate-900 text-xs\`,children:et.errorName}),(0,Z.jsx)(\`div\`,{className:\`text-[10px] text-slate-500\`,children:et.locationLabel})]}),(0,Z.jsx)(\`span\`,{className:\`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold uppercase \${et.severity===\`error\`?\`bg-rose-100 text-rose-800\`:\`bg-amber-100 text-amber-800\`}\`,children:et.severity})]}),(0,Z.jsxs)(\`div\`,{className:\`grid grid-cols-2 gap-x-2 gap-y-1 bg-slate-50 border border-slate-100 rounded-lg p-2 text-[10.5px]\`,children:[(0,Z.jsxs)(\`div\`,{children:[(0,Z.jsx)(\`span\`,{className:\`text-slate-400 block text-[9.5px]\`,children:\`Actual\`}),(0,Z.jsx)(\`span\`,{className:\`font-mono font-semibold text-rose-700\`,children:et.actualValue})]}),(0,Z.jsxs)(\`div\`,{children:[(0,Z.jsx)(\`span\`,{className:\`text-slate-400 block text-[9.5px]\`,children:\`Expected\`}),(0,Z.jsx)(\`span\`,{className:\`font-mono font-semibold text-emerald-700\`,children:et.expectedValue})]}),(0,Z.jsxs)(\`div\`,{children:[(0,Z.jsx)(\`span\`,{className:\`text-slate-400 block text-[9.5px]\`,children:\`Parameter\`}),(0,Z.jsx)(\`span\`,{className:\`font-mono font-semibold text-slate-800\`,children:et.paramName})]}),(0,Z.jsxs)(\`div\`,{children:[(0,Z.jsx)(\`span\`,{className:\`text-slate-400 block text-[9.5px]\`,children:\`Current Value\`}),(0,Z.jsx)(\`span\`,{className:\`font-mono font-semibold text-slate-800\`,children:et.currentParamValue})]}),(0,Z.jsxs)(\`div\`,{className:\`col-span-2 pt-1 border-t border-slate-200/70\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-slate-400 block text-[9.5px]\`,children:\`Acceptable Range\`}),(0,Z.jsx)(\`span\`,{className:\`font-mono text-slate-700\`,children:et.acceptableRange})]}),(0,Z.jsxs)(\`div\`,{className:\`col-span-2 pt-1 border-t border-slate-200/70\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-slate-400 block text-[9.5px]\`,children:\`Recommended Fix\`}),(0,Z.jsx)(\`span\`,{className:\`text-slate-800 font-medium\`,children:et.recommendedFix})]})]})`,
  `children:$e.map((e,t)=>{let n=(et==null?void 0:et.id)===e.id,msIsErr=e.severity===\`error\`||e.severity===\`critical\`,msIsInfo=e.severity===\`info\`;return(0,Z.jsxs)(\`button\`,{type:\`button\`,"data-severity":e.severity,onClick:()=>fe(e.id),className:\`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border transition-colors \${n?msIsErr?\`bg-rose-600 text-white border-rose-600\`:msIsInfo?\`bg-slate-600 text-white border-slate-600\`:\`bg-amber-500 text-white border-amber-500\`:msIsErr?\`bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100\`:msIsInfo?\`bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200\`:\`bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100\`}\`,children:[(0,Z.jsxs)(\`span\`,{children:[\`#\`,t+1]}),(0,Z.jsx)(\`span\`,{className:\`truncate max-w-[110px] font-sans font-semibold\`,children:e.paramName})]},e.id)})}),et&&(()=>{let msIsInfo=et.severity===\`info\`,msIsErr=et.severity===\`error\`||et.severity===\`critical\`;return(0,Z.jsxs)(\`div\`,{className:\`p-3 space-y-2\`,"data-finding-severity":et.severity,children:[(0,Z.jsxs)(\`div\`,{className:\`flex items-start justify-between gap-2\`,children:[(0,Z.jsxs)(\`div\`,{children:[(0,Z.jsx)(\`div\`,{className:\`font-bold text-slate-900 text-xs\`,children:et.errorName}),(0,Z.jsx)(\`div\`,{className:\`text-[10px] text-slate-500\`,children:et.locationLabel})]}),(0,Z.jsx)(\`span\`,{className:\`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold uppercase \${msIsErr?\`bg-rose-100 text-rose-800\`:msIsInfo?\`bg-slate-100 text-slate-700\`:\`bg-amber-100 text-amber-800\`}\`,children:et.severity})]}),(0,Z.jsxs)(\`div\`,{className:\`grid grid-cols-2 gap-x-2 gap-y-1 bg-slate-50 border border-slate-100 rounded-lg p-2 text-[10.5px]\`,children:[(0,Z.jsxs)(\`div\`,{className:msIsInfo?\`col-span-2\`:\`\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-slate-400 block text-[9.5px]\`,children:msIsInfo?\`Measurement\`:\`Actual\`}),(0,Z.jsx)(\`span\`,{className:\`font-mono font-semibold \${msIsInfo?\`text-slate-800\`:\`text-rose-700\`}\`,children:et.actualValue})]}),!msIsInfo&&et.expectedValue&&(0,Z.jsxs)(\`div\`,{children:[(0,Z.jsx)(\`span\`,{className:\`text-slate-400 block text-[9.5px]\`,children:\`Expected\`}),(0,Z.jsx)(\`span\`,{className:\`font-mono font-semibold text-emerald-700\`,children:et.expectedValue})]}),(0,Z.jsxs)(\`div\`,{children:[(0,Z.jsx)(\`span\`,{className:\`text-slate-400 block text-[9.5px]\`,children:\`Parameter\`}),(0,Z.jsx)(\`span\`,{className:\`font-mono font-semibold text-slate-800\`,children:et.paramName})]}),(0,Z.jsxs)(\`div\`,{children:[(0,Z.jsx)(\`span\`,{className:\`text-slate-400 block text-[9.5px]\`,children:\`Current Value\`}),(0,Z.jsx)(\`span\`,{className:\`font-mono font-semibold text-slate-800\`,children:et.currentParamValue})]}),!msIsInfo&&et.acceptableRange&&(0,Z.jsxs)(\`div\`,{className:\`col-span-2 pt-1 border-t border-slate-200/70\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-slate-400 block text-[9.5px]\`,children:\`Acceptable Range\`}),(0,Z.jsx)(\`span\`,{className:\`font-mono text-slate-700\`,children:et.acceptableRange})]}),!msIsInfo&&et.recommendedFix&&(0,Z.jsxs)(\`div\`,{className:\`col-span-2 pt-1 border-t border-slate-200/70\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-slate-400 block text-[9.5px]\`,children:\`Recommended Fix\`}),(0,Z.jsx)(\`span\`,{className:\`text-slate-800 font-medium\`,children:et.recommendedFix})]})]})`
);
patchExact(
  'Review #4 (Display layer): close IIFE wrapper around et detail card',
  `children:[(0,Z.jsx)(He,{className:\`w-3 h-3\`}),(0,Z.jsx)(\`span\`,{children:\`Fix\`})]})]})]})]})]}),T&&`,
  `children:[(0,Z.jsx)(He,{className:\`w-3 h-3\`}),(0,Z.jsx)(\`span\`,{children:\`Fix\`})]})]})]})})()]})]}),T&&`
);

// Item 6: 2D preview header displays live box type + dimensions instead of static label
patchExact(
  'Review #6 (2D Header): show live box type and A x B x H dimensions instead of static Live 2D Flat Die-Line Preview',
  `(0,Z.jsx)(\`span\`,{children:\`Live 2D Flat Die-Line Preview\`})`,
  `(0,Z.jsx)(\`span\`,{"data-testid":\`preview-box-header\`,children:f.boxType===\`custom-imported\`?\`\${((f.customImported&&f.customImported.fileName)||\`Imported CAD\`).replace(/\\.[^.]+$/,\`\`)}\${f.A&&f.B?\` \${f.A} × \${f.B} × \${f.H} mm\`:\`\`}\`:\`\${Vt?(Vt.shortLabel||Vt.label):f.boxType} \${f.A} × \${f.B} × \${f.H} mm\`})`
);

fs.writeFileSync(TARGET_JS, code, 'utf8');
console.log(`\nSuccessfully applied ${applied} patches to unpacked/app.js (${code.length} bytes).`);


