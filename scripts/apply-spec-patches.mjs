#!/usr/bin/env node
import { execSync } from 'child_process';
import crypto from 'crypto';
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
// 1. GEOMETRY ENGINE (Original box-building system preserved; non-destructive fixes only)
// ============================================================================

// Item 11: Draw simple-carton on 0.5 mm board instead of refusing it
patchExact(
  'Item 11: Allow simple-carton on 0.5 mm board (isCorrugatedStyle sr() returns false)',
  `function sr(e,t){return e===\`simple-carton\`}`,
  `function sr(e,t){return!1}`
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
  'for(let e of qe){if(e.basis!==`sourced`)continue;if(o[e.id]>0)continue;if((t!=null&&t.noCrease)||(a.length===0&&e.id===`crease-association`)){e.status=`not-applicable`,e.summary=`Not applicable: this family is fold-free (no creases in its flat).`,e.metric=`NOT APPLICABLE`;continue}let msMsg=`Not evaluated: this check compared nothing (0 comparisons), so it verified nothing. A blind check is not a clean one.`;e.status=`not-evaluated`,e.issues=[...e.issues,{x:0,y:0,detail:msMsg}],e.summary=msMsg,e.metric=`0 comparisons · NOT VERIFIED`}\n' +
  'let msSourced=qe.filter(e=>e.basis===`sourced`),msApp=msSourced.filter(e=>e.status!==`not-applicable`&&e.status!==`n/a`),msPass=msApp.filter(e=>e.status===`pass`).length,msFail=msApp.filter(e=>e.status===`fail`||e.status===`not-evaluated`).length,msSourcedIssues=s.filter(e=>e.basis===`sourced`&&(e.severity===`fail`||e.severity===`error`)),Qe=msFail>0?`fail`:`pass`,$e=msApp.length>0?Math.round(msPass*100/msApp.length):100;return{overallStatus:Qe,sourcedFailCount:msFail,sourcedFindingCount:msSourcedIssues.length,applicableSourcedCount:msApp.length,notApplicableCount:msSourced.length-msApp.length,readingNoteCount:qe.filter(e=>e.basis===`reading`).reduce((acc,c)=>acc+(c.issues?c.issues.length:0),0),scorePct:$e,'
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

// Item #31: Placeholder for single version-timestamp-commitHash stamped at build end (Section 26.7)
patchExact(
  'Spec #31: Prepare build version constant for single version-timestamp-hash stamp',
  'dC=`1.1.98.288`;',
  'dC=(typeof window<`u`&&window.__MSCAD_BUILD_VERSION__&&window.__MSCAD_BUILD_VERSION__!==`__BUILD_VERSION__`)?window.__MSCAD_BUILD_VERSION__:`__MSCAD_EMBEDDED_VERSION__`;'
);

// Sections 1.2, 1.4, 2.3, 3.3 & Merge: Clean Inspector badge — explicit refusal/stale guards + 3 states:
// "Geometry OK" (green), amber "Not verified (n findings)" when unverified, red naming proven defect (NEVER Geometry OK on refusal or stale!)
patchExact(
  'Sections 1.2/1.4/2.3/3.3: Verify badge with refusal/stale guards + Geometry OK / Not verified (n findings) / red proven defect',
  'e.verification&&(()=>{let t=e.verification,n=t.checks.filter(e=>e.status===`pass`).length,r=t.checks.filter(e=>e.status===`n/a`).length,i=t.checks.length,a=$e.length+cm(e).length,o=a>0?`fail`:t.overallStatus;return(0,Z.jsxs)(`button`,{type:`button`,onClick:()=>{V(e=>!e),U(null)},title:`Post-computation die-line geometry verification (outer loop closure, crease anchoring, zero overlapping rules). This is the geometry only - a box that carries a press fault or an unresolved closure is refused at export and is not production-approved here.`,className:`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${B?o===`pass`?`bg-emerald-600 text-white border-emerald-600`:o===`warn`?`bg-amber-500 text-white border-amber-500`:`bg-rose-600 text-white border-rose-600`:o===`pass`?`bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100`:o===`warn`?`bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100`:`bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100`}`,children:[o===`pass`?(0,Z.jsx)(Pe,{className:`w-3.5 h-3.5`}):(0,Z.jsx)(ze,{className:`w-3.5 h-3.5`}),(0,Z.jsx)(`span`,{children:o===`pass`?`Geometry ${n}/${i} checks${r>0?` · ${r} n/a`:``}`:a>0?`Not verified (${a} finding${a===1?``:`s`})`:(()=>{let e=t.checks.filter(e=>e.status===`fail`).length,n=t.issues.length;return`Verify (${e} of ${i} checks, ${n} finding${n===1?``:`s`})`})()})]})})()',
  '(e.refused?(0,Z.jsxs)(`button`,{type:`button`,disabled:!0,"data-testid":`verify-badge`,"data-badge-state":`refused`,title:String(e.refusal||`No geometry was computed for this family.`),className:`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border whitespace-nowrap bg-rose-50 text-rose-800 border-rose-300 cursor-default`,children:[(0,Z.jsx)(ze,{className:`w-3.5 h-3.5`}),(0,Z.jsx)(`span`,{children:`Refused — no geometry`})]}):staleD?(0,Z.jsxs)(`button`,{type:`button`,disabled:!0,"data-testid":`verify-badge`,"data-badge-state":`stale`,title:`Parameters changed since this drawing was computed; this badge cannot vouch for the current screen.`,className:`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border whitespace-nowrap bg-amber-50 text-amber-800 border-amber-300 cursor-default`,children:[(0,Z.jsx)(ze,{className:`w-3.5 h-3.5`}),(0,Z.jsx)(`span`,{children:`Not verified - drawing is stale`})]}):e.verification&&(()=>{let t=e.verification,msSourcedIssues=t.issues.filter(x=>x.basis===`sourced`&&(x.severity===`fail`||x.severity===`error`)),msErrs=$e.filter(x=>x.severity===`error`||x.severity===`critical`),msCm=cm(e),msCount=msSourcedIssues.length+msErrs.length+msCm.length,msUnverified=t.checks.filter(c=>c.basis===`sourced`&&c.status===`not-evaluated`).length,msFailedChecks=t.checks.filter(c=>c.basis===`sourced`&&c.status===`fail`),msProvenFail=msCount>0||msFailedChecks.length>0,msDefectName=msFailedChecks[0]?msFailedChecks[0].title:msSourcedIssues[0]?String(msSourcedIssues[0].kind||msSourcedIssues[0].checkId):msErrs[0]?String(msErrs[0].code||`defect`):msCm[0]?String(msCm[0].kind||`defect`):`geometry defect`,o=msProvenFail?`fail`:msUnverified>0?`warn`:`pass`;return(0,Z.jsxs)(`button`,{type:`button`,"data-testid":`verify-badge`,"data-badge-state":o,"data-sourced-findings":msCount,onClick:()=>{V(e=>!e),U(null)},title:o===`pass`?`Geometry OK — every applicable sourced manufacturing check passed.`:o===`warn`?`Not verified (${msUnverified} finding${msUnverified===1?``:`s`}) — one or more checks could not measure and cannot read as a pass.`:`Proven defect: ${msDefectName} (${msCount||msFailedChecks.length} finding${(msCount||msFailedChecks.length)===1?``:`s`}).`,className:`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${B?o===`pass`?`bg-emerald-600 text-white border-emerald-600`:o===`warn`?`bg-amber-500 text-white border-amber-500`:`bg-rose-600 text-white border-rose-600`:o===`pass`?`bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100`:o===`warn`?`bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100`:`bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100`}`,children:[o===`pass`?(0,Z.jsx)(Pe,{className:`w-3.5 h-3.5`}):(0,Z.jsx)(ze,{className:`w-3.5 h-3.5`}),(0,Z.jsx)(`span`,{children:o===`pass`?`Geometry OK`:o===`warn`?`Not verified (${msUnverified} finding${msUnverified===1?``:`s`})`:`Defect: ${msDefectName}`})]})})())'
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

// Work Order #21: List EVERY buildable family (all 31 families pass d=0.5 & d=1.5; nothing buildable is hidden!)

// ============================================================================
// 4. IMPOSITION & MONTAGE (Work Order #2 + Nesting Optimization + Decoupled Forme)
// ============================================================================

// Work Order #2 & Final Sentence: Pure board-thickness knife gap rule (0 mm OR 3 mm carton / 5 mm corrugated — nothing in between, zero boxType coupling!)
patchExact(
  'Work Order #2 (f7): decoupled knife gap rule (0 mm common-knife, 3/5 mm stripping, exact custom value with zero silent floor)',
  'function f7(e,t){let n;n=t.gutterMode===`common-knife`?d7(e):t.gutterMode===`custom`?Math.max(0,t.customGutter):l7(e);let r=e.boxType===`burger-clamshell-lock`||e.boxType===`burger-clamshell-glued`||e.boxType===`fries-packet`,i=u7(t);return r&&t.gutterMode!==`custom`?n:Math.max(0,n+i)}',
  'function f7(e,t){if(globalThis.__MSCAD_FIXES__)return globalThis.__MSCAD_FIXES__.enforceKnifeGapRule(e.d,t.gutterMode,t.customGutter,u7(t));let m=(Number(e.d)||.5)>=1.5?5:3,r=u7(t);return t.gutterMode===`common-knife`?(r>.05?r:0):t.gutterMode===`custom`?Math.max(0,Number(t.customGutter)||0)+r:m+r}'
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

// Items #36 & #37 & §3 Montage Scroll Zoom: real SVG ref + non-passive wheel zoom around cursor + drag pan + dblclick fit + overlap hatch pattern + __MSCAD_MONTAGE__ bridge
patchExact(
  'Spec #36/#37/§3: Montage real SVG ref, cursor wheel zoom, drag pan, nudge step (3 mm), and live bridge state',
  `let[y,b]=p9(),x=e.boxType===`,
  `let[y,b]=p9(),mSvgEl=(0,R.useRef)(null),mVbRef=(0,R.useRef)({p:0,m:0,h:1e3,g:700}),[mZ,sMZ]=(0,R.useState)({k:1,dx:0,dy:0}),[mNudgeStep,setMNudgeStep]=(0,R.useState)(3),mDrag=(0,R.useRef)(null),mZRef=(0,R.useRef)(mZ);mZRef.current=mZ;(0,R.useEffect)(()=>{let el=mSvgEl.current;if(!el)return;let onW=ev=>{ev.preventDefault();let rc=el.getBoundingClientRect();if(!(rc.width>0&&rc.height>0))return;let vb=mVbRef.current,prev=mZRef.current,ow=vb.h/prev.k,oh=vb.g/prev.k,sc=Math.min(rc.width/ow,rc.height/oh),rw=ow*sc,rh=oh*sc,px=(rc.width-rw)*.5,py=(rc.height-rh)*.5,fx=Math.max(0,Math.min(1,(ev.clientX-rc.left-px)/rw)),fy=Math.max(0,Math.min(1,(ev.clientY-rc.top-py)/rh)),fac=ev.deltaY<0?1.16:1/1.16,nk=Math.max(1,Math.min(16,prev.k*fac));if(nk<=1.01){sMZ({k:1,dx:0,dy:0});return}let nw=vb.h/nk,nh=vb.g/nk;sMZ({k:nk,dx:prev.dx+fx*(ow-nw),dy:prev.dy+fy*(oh-nh)})};el.addEventListener(\`wheel\`,onW,{passive:!1});return()=>el.removeEventListener(\`wheel\`,onW)},[]);let x=e.boxType===`
);
patchExact(
  'Spec #36/#37/§3: Montage SVG interactive viewBox, cursor wheel zoom, drag pan, dblclick fit, non-scaling stroke & overlap hatch pattern',
  `return(0,Z.jsxs)(\`svg\`,{ref:b,viewBox:\`\${p} \${m} \${h} \${g}\`,style:{width:\`100%\`,height:\`100%\`,maxHeight:\`430px\`},className:\`bg-white rounded-lg border border-slate-200 shadow-xs\`,children:[(0,Z.jsxs)(\`defs\`,{children:[(0,Z.jsxs)(\`g\`,{id:\`imposed-one-up-blank\`,children:[te.cut.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#dc2626\`,strokeWidth:1.05*v},\`ct-\${t}\`)),te.crease.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#16a34a\`,strokeWidth:.85*v},\`cr-\${t}\`)),te.glue.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#f59e0b\`,strokeWidth:.85*v},\`gl-\${t}\`))]}),ne&&(0,Z.jsxs)(\`g\`,{id:\`imposed-center-lid-blank\`,children:[ne.cut.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#dc2626\`,strokeWidth:1.05*v},\`cct-\${t}\`)),ne.crease.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#16a34a\`,strokeWidth:.85*v},\`ccr-\${t}\`)),ne.glue.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#f59e0b\`,strokeWidth:.85*v},\`cgl-\${t}\`))]})]}),`,
  `mVbRef.current={p,m,h,g};let zW=h/mZ.k,zH=g/mZ.k,zX=p+mZ.dx,zY=m+mZ.dy,zV=v/mZ.k,msLiveOverlaps=(N.overlapRegions&&N.overlapRegions.length>0)?N.overlapRegions:(globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.computeMontageOverlapRegions===\`function\`?globalThis.__MSCAD_FIXES__.computeMontageOverlapRegions(N.placements,{params:e,knifeOverlapFlag:N.knifeState===\`overlap\`,hasNegativeOffset:(Number(n.flapOffsetXMM)||0)<0||(Number(n.flapOffsetMM)||0)<0}):[]);typeof window<\`u\`&&(window.__MSCAD_MONTAGE__={getView:()=>({zoom:mZ.k,dx:mZ.dx,dy:mZ.dy,viewBox:{x:zX,y:zY,w:zW,h:zH},baseViewBox:{p,m,h,g}}),resetZoom:()=>sMZ({k:1,dx:0,dy:0}),getSelectedCarton:()=>msSelIdx,getOverlapRegions:()=>msLiveOverlaps,getPlacements:()=>N.placements,getKnifeState:()=>N.knifeState});return(0,Z.jsxs)(\`svg\`,{ref:el=>{mSvgEl.current=el;typeof b===\`function\`&&b(el)},viewBox:\`\${zX.toFixed(2)} \${zY.toFixed(2)} \${zW.toFixed(2)} \${zH.toFixed(2)}\`,style:{width:\`100%\`,height:\`100%\`,minHeight:\`420px\`,cursor:mDrag.current?\`grabbing\`:\`grab\`},className:\`bg-white rounded-lg border border-slate-200 shadow-xs select-none\`,onMouseDown:ev=>{if(ev.button!==0)return;mDrag.current={cx:ev.clientX,cy:ev.clientY,dx:mZ.dx,dy:mZ.dy}},onMouseMove:ev=>{if(!mDrag.current||!mSvgEl.current)return;let rc=mSvgEl.current.getBoundingClientRect();if(!(rc.width>0&&rc.height>0))return;let sc=Math.min(rc.width/(h/mZ.k),rc.height/(g/mZ.k));if(!(sc>0))return;let dx=(ev.clientX-mDrag.current.cx)/sc,dy=(ev.clientY-mDrag.current.cy)/sc;sMZ(prev=>({...prev,dx:mDrag.current.dx-dx,dy:mDrag.current.dy-dy}))},onMouseUp:()=>{mDrag.current=null},onMouseLeave:()=>{mDrag.current=null},onDoubleClick:()=>{mDrag.current=null;sMZ({k:1,dx:0,dy:0})},children:[(0,Z.jsxs)(\`defs\`,{children:[(0,Z.jsx)(\`pattern\`,{id:\`ms-overlap-hatch\`,width:6*v,height:6*v,patternUnits:\`userSpaceOnUse\`,patternTransform:\`rotate(45)\`,children:(0,Z.jsx)(\`line\`,{x1:0,y1:0,x2:0,y2:6*v,stroke:\`#dc2626\`,strokeWidth:2.2*v,strokeOpacity:.72})}),(0,Z.jsxs)(\`g\`,{id:\`imposed-one-up-blank\`,children:[te.cut.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#dc2626\`,strokeWidth:1.05*zV,vectorEffect:\`non-scaling-stroke\`},\`ct-\${t}\`)),te.crease.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#16a34a\`,strokeWidth:.85*zV,vectorEffect:\`non-scaling-stroke\`},\`cr-\${t}\`)),te.glue.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#f59e0b\`,strokeWidth:.85*zV,vectorEffect:\`non-scaling-stroke\`},\`gl-\${t}\`))]}),ne&&(0,Z.jsxs)(\`g\`,{id:\`imposed-center-lid-blank\`,children:[ne.cut.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#dc2626\`,strokeWidth:1.05*zV,vectorEffect:\`non-scaling-stroke\`},\`cct-\${t}\`)),ne.crease.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#16a34a\`,strokeWidth:.85*zV,vectorEffect:\`non-scaling-stroke\`},\`ccr-\${t}\`)),ne.glue.map((e,t)=>(0,Z.jsx)(\`path\`,{d:e,fill:\`none\`,stroke:\`#f59e0b\`,strokeWidth:.85*zV,vectorEffect:\`non-scaling-stroke\`},\`cgl-\${t}\`))]})]}),`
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
  'UI Bridge: expose MidoSemsemCAD engine, rig, EVD/EVR multi-stream reader, library & component assembler on window.__MSCAD_ENGINE__',
  `dC=(typeof window<\`u\`&&window.__MSCAD_BUILD_VERSION__&&window.__MSCAD_BUILD_VERSION__!==\`__BUILD_VERSION__\`)?window.__MSCAD_BUILD_VERSION__:\`__MSCAD_EMBEDDED_VERSION__\`;`,
  `dC=(typeof window<\`u\`&&window.__MSCAD_BUILD_VERSION__&&window.__MSCAD_BUILD_VERSION__!==\`__BUILD_VERSION__\`)?window.__MSCAD_BUILD_VERSION__:\`__MSCAD_EMBEDDED_VERSION__\`;typeof window<\`u\`&&(window.__MSCAD_ENGINE__={getCatalog:()=>fn,getAllCatalog:()=>dn,categories:ln,categoryOrder:un,defaults:gr,compute:Lo,verify:oo,paramMeta:ct,paramSpecs:ot,impose:G7,imposeSingleSheet:S7,imposeMetrics:C7,standardSheets:K5,defaultImpositionConfig:q5,defaultCostConfig:J7,effectiveGutter:f7,extractFaces:b5,buildRig3D:E5,importEvd:id,importCadFile:Xd,parseEvdBinary:Jc,readEvdLibrary:yl,readEvdGeometry:Kl,readAllEvdGeometry:ql,readOleStreams:Rc,assembleEvdComponents:b=>globalThis.__MSCAD_EVD__&&Pc(b)?globalThis.__MSCAD_EVD__.assembleEvdComponents(Rc(b),Kl,yl(b),Ts):null,listEvdDrawings:b=>Pc(b)?Rc(b).filter(s=>s.name===\`ZContents\`).map(s=>Jc(b,{streamPath:s.path})).filter(Boolean):[],verifyClosure3D:(rig,opts)=>globalThis.__MSCAD_FIXES__?globalThis.__MSCAD_FIXES__.verifyClosure3D(rig,opts):{passed:!0,errors:[],warnings:[]},paramOwnership:globalThis.__MSCAD_FIXES__?globalThis.__MSCAD_FIXES__.PARAM_PRIMARY_OWNER:null,engView211016:globalThis.__MSCAD_FIXES__?globalThis.__MSCAD_FIXES__.ENGVIEW_21_10_16_REFERENCE:null,fixes:globalThis.__MSCAD_FIXES__,evd:globalThis.__MSCAD_EVD__});`
);

// Also hook active React state (`f`, `at`, `mt`, `I`, `L`, `z`, `B`, `Ge`, `Ke`) onto window.__MSCAD_STATE__
patchExact(
  'UI Bridge: expose live React params/imposition/computed state for Quick Dim Strip, EngView Table & Imposition Calculator',
  `(0,R.useSyncExternalStore)(B9,V9,V9);`,
  `(0,R.useSyncExternalStore)(B9,V9,V9);(0,R.useEffect)(()=>{typeof window<\`u\`&&(window.__MSCAD_STATE__={params:f,updateParams:at,selectType:id=>at(()=>bn(id,f,{resetDimensions:!0})),computed:mt,activeTab:I,setActiveTab:L,activeDock:z,setActiveDock:B,impositionConfig:Ge,setImpositionConfig:Ke},window.dispatchEvent(new CustomEvent(\`mscad:state\`)))},[f,mt,I,z,Ge]);`
);

// Exact Toolbar Order (§5): 1. Library, 2. Main, 3. Dust flap, 4. Tuck end, 5. Glue flap, 6. Base, 7. Corners, 8. Add-ons (Locks inside), then Layers, Board, Expand, Help — text labels beneath every icon
patchExact(
  'UI (§5): Exact toolbar order starting with 1. Library through 8. Add-ons + text labels beneath every icon',
  `dn=[{id:\`package\`,label:\`Main (EngView)\`,Icon:Se},{id:\`flaps\`,label:\`Flaps (EngView)\`,Icon:_e},{id:\`glue\`,label:\`Glue Flap (EngView)\`,Icon:ce},{id:\`locks\`,label:\`Locking System (EngView)\`,Icon:ve},{id:\`tuckend\`,label:\`Tuck End (EngView)\`,Icon:ae},{id:\`layers\`,label:\`Layers (EngView)\`,Icon:_e},{id:\`board\`,label:\`Board & Bleed\`,Icon:Oe}]`,
  `dn=[{id:\`library\`,label:\`Library\`,Icon:U},{id:\`package\`,label:\`Main\`,Icon:Se},{id:\`flaps\`,label:\`Dust flap\`,Icon:_e},{id:\`tuckend\`,label:\`Tuck end\`,Icon:ae},{id:\`glue\`,label:\`Glue flap\`,Icon:ce},{id:\`base\`,label:\`Base\`,Icon:ve},{id:\`corners\`,label:\`Corners\`,Icon:ce},{id:\`addons\`,label:\`Add-ons\`,Icon:ve},{id:\`layers\`,label:\`Layers\`,Icon:_e},{id:\`board\`,label:\`Board\`,Icon:Oe}]`
);
patchExact(
  'UI (§5): Keep Library & Main always visible and map Base/Corners/Add-ons visibility cleanly per family (hiding irrelevant Tuck end/Add-ons on bags)',
  `if(typeof window<\`u\`&&new URLSearchParams(window.location.search).get(\`allgroups\`)===\`1\`||!un||e===\`package\`)return!0;let t=un[e];return t===void 0||t.length>0`,
  `if(typeof window<\`u\`&&new URLSearchParams(window.location.search).get(\`allgroups\`)===\`1\`||!un||e===\`library\`||e===\`package\`)return!0;let msIsBag=f.boxType===\`paper-bag\`||f.boxType===\`bag-evf93020\`;if(msIsBag&&(e===\`tuckend\`||e===\`glue\`||e===\`addons\`||e===\`base\`||e===\`corners\`))return!1;if(e===\`base\`)return f.boxType===\`crash-lock\`||f.boxType===\`snap-lock\`||f.boxType===\`basic\`||f.boxType===\`seal-end\`||f.boxType===\`simple-carton\`;if(e===\`corners\`)return![\`paper-cup\`,\`grid-insert\`,\`paper-bag\`,\`bag-evf93020\`,\`25050835\`,\`pillow-box\`,\`truncated-pyramid\`,\`pyramid-box\`].includes(f.boxType);if(e===\`addons\`)return!msIsBag&&((un.locks&&un.locks.length>0)||!!mt.resolved.tuckLockSupported||[\`seal-end\`,\`tuck-end\`,\`crash-lock\`,\`snap-lock\`,\`basic\`,\`simple-carton\`].includes(f.boxType));let t=un[e];return t===void 0||t.length>0`
);
patchExact(
  'UI (§5): Remove duplicate bottom Library button from dock rail (Library is item #1 at top)',
  `[[\`library\`,\`Library\`,U],[\`help\`,\`Help\`,ie]].map`,
  `[[\`help\`,\`Help\`,ie]].map`
);
patchExact(
  'UI (§5): Widen dock rail slightly so text labels beneath every toolbar icon render cleanly without clipping',
  `className:\`shrink-0 w-11 flex flex-col items-center gap-1 rounded-lg bg-slate-900 border border-slate-800 py-1.5 sticky top-2 self-start max-h-[calc(100vh-1rem)] overflow-y-auto\`,"data-testid":\`dock-rail\``,
  `className:\`shrink-0 w-[62px] flex flex-col items-center gap-1 rounded-lg bg-slate-900 border border-slate-800 py-1.5 sticky top-2 self-start max-h-[calc(100vh-1rem)] overflow-y-auto\`,"data-testid":\`dock-rail\``
);
patchExact(
  'UI (§5): Render clean readable label text directly beneath every toolbar icon',
  `className:\`\${cn(z===e)} !h-auto !w-9 flex-col gap-0 py-1 relative\``,
  `className:\`\${cn(z===e)} !h-auto !w-[54px] flex-col gap-0.5 py-1.5 px-0.5 relative\``
);
patchExact(
  'UI (§2 & §7): Render Library catalog as the single package-type selector and keep it OPEN after selection for rapid browsing',
  `te?(0,Z.jsxs)(\`div\`,{className:\`max-h-full overflow-y-auto overflow-x-hidden rounded-xl border border-slate-200 bg-white shadow-lg\`,`,
  `te===\`library\`?(0,Z.jsxs)(\`div\`,{className:\`max-h-full overflow-y-auto overflow-x-hidden rounded-xl border border-slate-200 bg-white shadow-xl\`,"data-testid":\`dock-panel-floating\`,children:[(0,Z.jsxs)(\`div\`,{className:\`flex items-center justify-between rounded-t-xl bg-slate-900 px-2.5 py-1.5 text-white\`,"data-testid":\`dock-panel-head\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-xs font-semibold text-white\`,children:\`Library — Box Templates\`}),(0,Z.jsx)(\`button\`,{type:\`button\`,onClick:()=>B(null),title:\`Close\`,"aria-label":\`Close panel\`,"data-testid":\`dock-float-close\`,className:\`h-5 w-5 inline-flex items-center justify-center rounded text-slate-300 hover:bg-slate-700 hover:text-white\`,children:(0,Z.jsx)(Ue,{className:\`w-3.5 h-3.5\`})})]}),(0,Z.jsx)(\`div\`,{className:\`p-2\`,children:(0,Z.jsx)(mh,{activeId:f.boxType,onOpen:e=>{at(()=>bn(e,f,{resetDimensions:!0}))}})})]}):te?(0,Z.jsxs)(\`div\`,{className:\`max-h-full overflow-y-auto overflow-x-hidden rounded-xl border border-slate-200 bg-white shadow-xl\`,`
);
patchExact(
  'UI (§2): Upgrade Library catalog (mh) with expanded visual cards, live search, active highlight, and ArrowUp/ArrowDown keyboard stepping with immediate live preview',
  `function mh({onOpen:e}){let[t,n]=(0,R.useState)(()=>Object.fromEntries(un.map(e=>[e,!1])));return(0,Z.jsxs)(\`div\`,{className:\`rounded-lg border border-slate-200 bg-white p-2 text-[12px] text-slate-700\`,"data-testid":\`system-tree\`,children:[(0,Z.jsxs)(\`div\`,{className:\`mb-1.5 flex items-center justify-between\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-semibold uppercase tracking-wider text-slate-600\`,children:\`System packages\`}),(0,Z.jsxs)(\`span\`,{className:\`text-[10px] font-mono text-slate-400\`,children:[\`(\`,dn.length,\`)\`]})]}),un.map(r=>{let i=dn.filter(e=>e.category===r);if(i.length===0)return null;let a=t[r]!==!1;return(0,Z.jsxs)(\`div\`,{className:\`mb-1\`,children:[(0,Z.jsxs)(\`button\`,{type:\`button\`,"data-testid":\`system-tree-branch-\${r}\`,onClick:()=>n(e=>({...e,[r]:!a})),className:\`flex w-full items-center gap-1 rounded px-1 py-0.5 text-left font-semibold text-slate-800 hover:bg-slate-100\`,children:[a?(0,Z.jsx)(G,{className:\`h-3 w-3\`}):(0,Z.jsx)(te,{className:\`h-3 w-3\`}),(0,Z.jsx)(\`span\`,{className:\`truncate\`,children:ln[r]}),(0,Z.jsx)(\`span\`,{className:\`ml-auto text-[10px] font-mono text-slate-400\`,children:i.length})]}),a&&(0,Z.jsx)(\`div\`,{className:\`ml-3 border-l border-slate-200 pl-1\`,children:i.map(t=>(0,Z.jsxs)(\`button\`,{type:\`button\`,"data-testid":\`system-tree-row-\${t.id}\`,onClick:()=>e(String(t.id)),className:\`flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-slate-700 hover:bg-sky-50\`,children:[(0,Z.jsx)(Se,{className:\`h-3 w-3 text-slate-400\`}),(0,Z.jsx)(\`span\`,{className:\`truncate\`,children:t.label})]},t.id))})]},r)})]})}`,
  `function mh({onOpen:e,activeId:msAct}){let[t,n]=(0,R.useState)(()=>Object.fromEntries(un.map(e=>[e,!0]))),[msQ,setMsQ]=(0,R.useState)(\`\`),msBoxRef=(0,R.useRef)(null),msCur=msAct||(typeof window<\`u\`&&window.__MSCAD_STATE__&&window.__MSCAD_STATE__.params?window.__MSCAD_STATE__.params.boxType:\`\`),msFiltered=un.flatMap(r=>fn.filter(item=>item.category===r&&(!msQ.trim()||(\`\${item.label} \${item.shortLabel||''} \${item.standardCode||''} \${item.id} \${ln[r]||''}\`).toLowerCase().includes(msQ.trim().toLowerCase())))),msOnKey=ev=>{if(ev.key!==\`ArrowDown\`&&ev.key!==\`ArrowUp\`)return;if(msFiltered.length===0)return;ev.preventDefault();let idx=msFiltered.findIndex(x=>String(x.id)===String(msCur)),nxt=ev.key===\`ArrowDown\`?(idx<0?0:(idx+1)%msFiltered.length):(idx<=0?msFiltered.length-1:idx-1),pick=msFiltered[nxt];if(pick){e(String(pick.id));setTimeout(()=>{let el=msBoxRef.current&&msBoxRef.current.querySelector(\`[data-testid="system-tree-row-\${pick.id}"]\`);el&&el.scrollIntoView&&el.scrollIntoView({block:\`nearest\`})},0)}};return(0,Z.jsxs)(\`div\`,{ref:msBoxRef,tabIndex:0,onKeyDown:msOnKey,className:\`rounded-lg border border-slate-200 bg-white p-2 text-[12px] text-slate-700 outline-none\`,"data-testid":\`system-tree\`,children:[(0,Z.jsxs)(\`div\`,{className:\`mb-1.5 flex items-center justify-between gap-1\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-semibold uppercase tracking-wider text-slate-600\`,children:\`Templates\`}),(0,Z.jsxs)(\`span\`,{className:\`text-[10px] font-mono text-slate-400\`,children:[\`↑/↓ browse · \`,msFiltered.length,\`/\`,fn.length]})]}),(0,Z.jsx)(\`input\`,{type:\`search\`,value:msQ,onChange:ev=>setMsQ(ev.target.value),onKeyDown:msOnKey,placeholder:\`Search box or standard code…\`,"data-testid":\`library-search-input\`,className:\`mb-2 w-full rounded border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] text-slate-800 focus:bg-white focus:border-sky-500 outline-none\`}),un.map(r=>{let i=msFiltered.filter(item=>item.category===r);if(i.length===0)return null;let a=msQ.trim().length>0||t[r]!==!1;return(0,Z.jsxs)(\`div\`,{className:\`mb-1.5\`,children:[(0,Z.jsxs)(\`button\`,{type:\`button\`,tabIndex:-1,"data-testid":\`system-tree-branch-\${r}\`,onClick:()=>n(prev=>({...prev,[r]:!a})),className:\`flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[11px] font-semibold text-slate-800 bg-slate-50 hover:bg-slate-100\`,children:[a?(0,Z.jsx)(G,{className:\`h-3 w-3\`}):(0,Z.jsx)(te,{className:\`h-3 w-3\`}),(0,Z.jsx)(\`span\`,{className:\`truncate\`,children:ln[r]}),(0,Z.jsx)(\`span\`,{className:\`ml-auto text-[10px] font-mono text-slate-400\`,children:i.length})]}),a&&(0,Z.jsx)(\`div\`,{className:\`mt-0.5 ml-1.5 border-l border-slate-200 pl-1.5 space-y-0.5\`,children:i.map(item=>{let isAct=String(item.id)===String(msCur);return(0,Z.jsxs)(\`button\`,{type:\`button\`,"data-testid":\`system-tree-row-\${item.id}\`,"data-active":isAct?\`true\`:\`false\`,onClick:()=>e(String(item.id)),className:\`flex w-full items-center justify-between gap-1.5 rounded px-1.5 py-1 text-left transition-colors \${isAct?\`bg-sky-600 text-white font-semibold shadow-xs\`:\`text-slate-700 hover:bg-sky-50\`}\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center gap-1.5 min-w-0\`,children:[(0,Z.jsx)(Se,{className:\`h-3 w-3 shrink-0 \${isAct?\`text-sky-100\`:\`text-slate-400\`}\`}),(0,Z.jsx)(\`span\`,{className:\`truncate text-[11.5px]\`,children:item.label})]}),item.standardCode&&(0,Z.jsx)(\`span\`,{className:\`shrink-0 rounded px-1 py-0.5 text-[9px] font-mono \${isAct?\`bg-sky-700 text-sky-100\`:\`bg-slate-100 text-slate-500\`}\`,children:item.standardCode})]},item.id)})})]},r)})]})}`
);
patchExact(
  'UI: Make dock-panel-column float cleanly over workspace without reflowing CAD canvas',
  `className:\`flex-1 min-h-0 p-4 flex flex-row gap-3.5 items-stretch w-full\`,children:[fn,te&&(0,Z.jsx)(\`div\`,{className:\`shrink-0 min-h-0 overflow-y-auto overflow-x-hidden w-[280px]\`,"data-testid":\`dock-panel-column\`,`,
  `className:\`relative flex-1 min-h-0 p-2.5 flex flex-row gap-2.5 items-stretch w-full\`,children:[fn,te&&(0,Z.jsx)(\`div\`,{className:\`absolute left-[72px] top-2.5 bottom-2.5 z-30 min-h-0 overflow-y-auto overflow-x-hidden w-[304px] pointer-events-auto\`,"data-testid":\`dock-panel-column\`,"data-active-dock":te,`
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
(0,R.useEffect)(()=>{typeof window<\`u\`&&(window.dispatchEvent(new CustomEvent(\`mscad:canvas-view\`,{detail:{zoom:Ee,pan:ke,viewBox:{xt,St,yt,bt}}})))},[Ee,ke,xt,St,yt,bt]),
(0,R.useEffect)(()=>{let zoomToBounds=b=>{if(!b||!Number.isFinite(b.minX)||!Number.isFinite(b.maxX)||!Number.isFinite(b.minY)||!Number.isFinite(b.maxY))return;let bw=Math.max(12,b.maxX-b.minX),bh=Math.max(12,b.maxY-b.minY),fw=Math.max(20,rt.width+80),fh=Math.max(20,rt.height+80),nz=Math.max(1.2,Math.min(7.5,Math.min(fw/(bw*2.1),fh/(bh*2.1)))),el=msSvgRef.current||M.current,rc=el?el.getBoundingClientRect():null,cx=(b.minX+b.maxX)*.5,cy=(b.minY+b.maxY)*.5,bcx=(rt.minX+rt.maxX)*.5,bcy=(rt.minY+rt.maxY)*.5;Oe(nz);if(rc&&rc.width>0&&rc.height>0){let sc=Math.min(rc.width/(fw/nz),rc.height/(fh/nz));Ae({x:(bcx-cx)*sc,y:(cy-bcy)*sc})}};typeof window<\`u\`&&(window.__MSCAD_CANVAS__={getView:()=>({zoom:msZoomRef.current,pan:msPanRef.current,viewBox:msVbRef.current}),getSvgElement:()=>msSvgRef.current,zoomIn:()=>Oe(z=>Math.min(12,z*1.2)),zoomOut:()=>Oe(z=>Math.max(.25,z/1.2)),setZoom:z=>Oe(Math.max(.25,Math.min(12,z))),zoomToBounds,fit:qe,setPan:(x,y)=>Ae({x,y}),screenToWorld,getMeasureState:()=>{let pts=msMeasRef.current.pts,d=pts.length===2?Math.hypot(pts[1].x-pts[0].x,pts[1].y-pts[0].y):null;return{active:msMeasRef.current.mode,points:pts,distanceMM:d}},toggleMeasure:()=>setMsMeasMode(p=>{if(p){setMsMeasPts([]);setMsMeasHover(null)}return!p}),clearMeasure:()=>{setMsMeasPts([]);setMsMeasHover(null)}})},[qe,screenToWorld,rt]);
let Et=e=>{e.preventDefault();let t=e.deltaY<0?1.12:1/1.12;Oe(e=>Math.max(.25,Math.min(12,e*t)))},msTS=e=>{if(e.touches.length===1){let t=e.touches[0];msTouch.current={mode:\`pan\`,x:t.clientX,y:t.clientY,panX:ke.x,panY:ke.y}}else if(e.touches.length>=2){let a=e.touches[0],b=e.touches[1];msTouch.current={mode:\`pinch\`,dist:Math.max(1,Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY)),midX:(a.clientX+b.clientX)/2,midY:(a.clientY+b.clientY)/2,zoom:Ee,panX:ke.x,panY:ke.y}}},msTM=e=>{let st=msTouch.current;if(!st)return;if(st.mode===\`pan\`&&e.touches.length===1){e.preventDefault();let t=e.touches[0];Ae({x:st.panX+(t.clientX-st.x),y:st.panY+(t.clientY-st.y)})}else if(e.touches.length>=2){e.preventDefault();let a=e.touches[0],b=e.touches[1],d=Math.max(1,Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY)),mx=(a.clientX+b.clientX)/2,my=(a.clientY+b.clientY)/2;if(st.mode!==\`pinch\`){msTouch.current={mode:\`pinch\`,dist:d,midX:mx,midY:my,zoom:Ee,panX:ke.x,panY:ke.y};return}Oe(Math.max(.25,Math.min(12,st.zoom*(d/st.dist)))),Ae({x:st.panX+(mx-st.midX),y:st.panY+(my-st.midY)})}},msTE=e=>{if(e.touches.length===0)msTouch.current=null;else if(e.touches.length===1){let t=e.touches[0];msTouch.current={mode:\`pan\`,x:t.clientX,y:t.clientY,panX:msPanRef.current.x,panY:msPanRef.current.y}}},Dt=e=>{e.button===0&&(Me(!0),Ne.current={x:e.clientX,y:e.clientY,panX:ke.x,panY:ke.y})},Ot=e=>{if(je){Ae({x:Ne.current.panX+(e.clientX-Ne.current.x),y:Ne.current.panY+(e.clientY-Ne.current.y)})}else if(msMeasMode&&msMeasPts.length===1){let pt=screenToWorld(e.clientX,e.clientY);pt&&setMsMeasHover(pt)}},kt=n=>{if(je){let r=Math.hypot(n.clientX-Ne.current.x,n.clientY-Ne.current.y);if(Me(!1),r<5){let pt=screenToWorld(n.clientX,n.clientY);if(pt){if(msMeasMode){setMsMeasPts(prev=>prev.length===1?[prev[0],pt]:[pt]);setMsMeasHover(null)}else{let o=Vg(pt.x,pt.y,t,e);ve(o);typeof window<\`u\`&&window.dispatchEvent(new CustomEvent(\`mscad:part-click\`,{detail:{hit:o,worldPt:pt,clientX:n.clientX,clientY:n.clientY,boxType:t.boxType}}))}}}}},msDbl=n=>{let pt=screenToWorld(n.clientX,n.clientY);if(!pt||msMeasMode)return;let o=Vg(pt.x,pt.y,t,e);o&&ve(o);typeof window<\`u\`&&window.dispatchEvent(new CustomEvent(\`mscad:part-dblclick\`,{detail:{hit:o,worldPt:pt,clientX:n.clientX,clientY:n.clientY,boxType:t.boxType}}))},At=()=>Me(!1)`
);

patchExact(
  '2D Canvas: bind double-click inspector, touch handlers, touch-action:none, crosshair cursor in measure mode, and mobile-friendly min-height',
  `ref:M,onWheel:Et,onMouseDown:Dt,onMouseMove:Ot,onMouseUp:kt,onMouseLeave:At,className:\`relative flex-1 min-h-[520px] select-none overflow-hidden \${je?\`cursor-grabbing\`:\`cursor-grab\`} \${jt.canvasBg}\``,
  `ref:M,onMouseDown:Dt,onMouseMove:Ot,onMouseUp:kt,onDoubleClick:msDbl,onMouseLeave:At,onTouchStart:msTS,onTouchMove:msTM,onTouchEnd:msTE,onTouchCancel:msTE,style:{touchAction:\`none\`},className:\`relative flex-1 min-h-[200px] sm:min-h-[520px] select-none overflow-hidden \${msMeasMode?\`cursor-crosshair\`:je?\`cursor-grabbing\`:\`cursor-grab\`} \${jt.canvasBg}\``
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

// ============================================================================
// 9. NESTING OPTIMIZATION & WORK ORDER #2/#3 CLOSURE
// ============================================================================

// (Work Order #3 lip bevel clamp consolidated into Items 9 & 10 raised-back-tray patch above)

// Nesting Optimization #1: Register interlock-mixed strategy label in m7
patchExact(
  'Nesting (m7): add interlock-mixed display label',
  `"mixed-0-90":\`Mixed Combo (0° + 90°)\`};`,
  `"mixed-0-90":\`Mixed Combo (0° + 90°)\`,"interlock-mixed":\`Interlock + 90° Strip\`};`
);

// Nesting Optimization #2 (Work Order #2): Make le() forbidden-band guard board-thickness aware (3 mm carton / 5 mm corrugated)
patchExact(
  'Nesting / Work Order #2 (le): board-aware forbidden-band check (0 mm or >= 3 mm carton / 5 mm corrugated)',
  `if(c>.02&&l>.02||c>3.4||l>3.4)continue;let u=1/0;for(let e of a(t)){for(let t of a(n)){let n=ce(e.x1,e.y1,e.x2,e.y2,t.x1,t.y1,t.x2,t.y2);if(n<u&&(u=n),u<=r)break}if(u<=r)break}if(u>r&&u<2.9)return\`band\`;`,
  `let msMinB=(Number(s.d)||.5)>=1.5?4.9:2.9;if(c>.02&&l>.02||c>msMinB+.5||l>msMinB+.5)continue;let u=1/0;for(let e of a(t)){for(let t of a(n)){let n=ce(e.x1,e.y1,e.x2,e.y2,t.x1,t.y1,t.x2,t.y2);if(n<u&&(u=n),u<=r)break}if(u<=r)break}if(u>r&&u<msMinB)return\`band\`;`
);

// Nesting Optimization #3: Keep raw bin-envelope stagger sweep lean, add interlock-180-h-90, and invoke polygon-tightened nesting optimizer!
patchExact(
  'Nesting (S7 auto): add interlock-180-h-90 and invoke polygon-tightened nesting optimizer',
  `if(z===\`auto\`&&!ee){let e=[0,-.18,.18,-.34,.34],t=_e([...e.map(e=>e*j),...ge(M,j,H)]),n=_e([...e.map(e=>e*A),...ge(N,A,H)]),r=Math.max(A+H,A+H+0),i=Math.max(j+H,j+H+0);for(let e of t){let{dx1:t,dx2:n}=i7(M,A,j,H,e);q(\`interlock-180-h\`,!1,\`h\`,!1,e,A,j,Math.max(A*.25,t+0),n,i,i),q(\`interlock-180-h\`,!1,\`h\`,!0,e,A,j,n,Math.max(A*.25,t+0),i,i)}for(let e of n){let{dx1:t,dx2:n}=i7(N,j,A,H,e);q(\`interlock-180-v\`,!1,\`v\`,!1,e,A,j,r,r,Math.max(0,t+0),n)}if(l.allowRotation90)for(let e of t){let{dx1:t,dx2:n}=i7(M,A,j,H,-e);q(\`interlock-180-v-90\`,!0,\`v\`,!1,e,j,A,i,i,t,n),q(\`interlock-180-v-90\`,!0,\`v\`,!0,e,j,A,i,i,n,t)}}`,
  `if(z===\`auto\`&&!ee){let e=[0,-.18,.18,-.34,.34],t=_e([...e.map(e=>e*j),...ge(M,j,H)]),n=_e([...e.map(e=>e*A),...ge(N,A,H)]),r=Math.max(A+H,A+H+0),i=Math.max(j+H,j+H+0);for(let e of t){let{dx1:t,dx2:n}=i7(M,A,j,H,e);q(\`interlock-180-h\`,!1,\`h\`,!1,e,A,j,Math.max(A*.25,t+0),n,i,i),q(\`interlock-180-h\`,!1,\`h\`,!0,e,A,j,n,Math.max(A*.25,t+0),i,i)}for(let e of n){let{dx1:t,dx2:n}=i7(N,j,A,H,e);q(\`interlock-180-v\`,!1,\`v\`,!1,e,A,j,r,r,Math.max(0,t+0),n)}if(l.allowRotation90){for(let e of t){let{dx1:t,dx2:n}=i7(M,A,j,H,-e);q(\`interlock-180-v-90\`,!0,\`v\`,!1,e,j,A,i,i,t,n),q(\`interlock-180-v-90\`,!0,\`v\`,!0,e,j,A,i,i,n,t)}for(let e of n){let{dx1:t,dx2:n}=i7(N,j,A,H,-e);q(\`interlock-180-h-90\`,!0,\`h\`,!1,e,j,A,t,n,r,r)}}}if(globalThis.__MSCAD_FIXES__&&!p){let msOpt=globalThis.__MSCAD_FIXES__.generateOptimizedNestCandidates({A,j,D,O,y,S,H,d:s.d,o,cutSegCount:E7?E7.cut.length:0,allowRotation90:l.allowRotation90,allowInterlock180:l.allowInterlock180,mode:z,forcedGrid:p,checkFits:k,checkPairOverlap:(a,b)=>E7?!!V7(a,b):!1,checkBand:pls=>le(pls,null,!1),buildGrid:ue,round2:$,computeOverhang:(rot,fl)=>y7(rot,fl,o)});for(let c of msOpt)de.push(c)}`
);

// Nesting Optimization #4: STOP deleting 90°/270° interlocks & mixed-0-90 candidates in auto mode!
patchExact(
  'Nesting (S7): preserve 90°/270° interlocks and mixed 0°+90° / hybrid layouts in auto mode',
  `for(let e=de.length-1;e>=0;e--){let t=de[e],n=p&&t.blockH>t.blockW+.5?90:0;(z!==\`t-interlock\`||l.tOrientation!==\`lying\`||!B.symmetricT||B.no180)&&t.placements.some(e=>(e.rotationDeg+n)%360==270)&&de.splice(e,1)}if(!L)for(let e=de.length-1;e>=0;e--)de[e].strategy===\`mixed-0-90\`&&de.splice(e,1);`,
  `if(z===\`t-interlock\`&&l.tOrientation!==\`lying\`)for(let e=de.length-1;e>=0;e--){let t=de[e],n=p&&t.blockH>t.blockW+.5?90:0;(!B.symmetricT||B.no180)&&t.placements.some(e=>(e.rotationDeg+n)%360==270)&&de.splice(e,1)}if(!L&&z!==\`auto\`)for(let e=de.length-1;e>=0;e--)(de[e].strategy===\`mixed-0-90\`||de[e].strategy===\`interlock-mixed\`)&&de.splice(e,1);`
);

// Nesting Optimization #5 (Work Order #2): Enforce forbidden-band check across ALL candidates (including uniform grids), never falling back to a band sliver when a clean layout exists!
patchExact(
  'Nesting / Work Order #2 (S7 winner selection): enforce 0 mm or >= 3/5 mm across every candidate with no 8-item cap or uniform-grid bypass',
  `let we=Ce[0],Te=e=>{let t=e.placements;if(t.length===0)return!0;let n=t[0].rotationDeg;return!t.some(e=>e.rotationDeg!==n||e.flipY||e.useCenterLidVariant)},Ee=0;for(let e of Ce){if(Te(e)||le(e.placements,e.useCenterCompanion?d==null?null:d:null,!1)!==\`band\`){we=e;break}if(++Ee>=8)break}`,
  `let we=Ce[0];for(let e of Ce){if(le(e.placements,e.useCenterCompanion?d==null?null:d:null,!1)!==\`band\`){we=e;break}}`
);

// Nesting Performance #6 (W7): Deduplicate + sort-first branch-and-bound polygon gate so dominated low-N-Up candidates never burn O(M^2) checks
patchExact(
  'Nesting Performance (W7): deduplicate and sort-first branch-and-bound overlap gate',
  `function W7(e){if(E7)for(let n=e.length-1;n>=0;n--){if(e[n].knifeLevel)continue;let r=U7(e[n].placements);if(k7&&k7.checked++,r){if(k7){var t;k7.rejected++,k7.reasons[r]=((t=k7.reasons[r])==null?0:t)+1}e.splice(n,1)}}}`,
  `function W7(e){if(!E7||e.length===0)return;let s=new Set;for(let n=e.length-1;n>=0;n--){let c=e[n],k=\`\${c.strategy}|\${c.modeTag}|\${c.totalUp}|\${c.cols}x\${c.rows}|\${Math.round(c.blockW*2)}|\${Math.round(c.blockH*2)}|\${Math.round((c.staggerMM||0)*2)}|\${+!!c.useCenterCompanion}\`;s.has(k)?e.splice(n,1):s.add(k)}e.sort((a,b)=>b.totalUp-a.totalUp||a.blockW*a.blockH-b.blockW*b.blockH);let bestUp=-1,cleanAtBest=0,kept=[];for(let n=0;n<e.length;n++){let c=e[n];if(c.knifeLevel){kept.push(c);continue}let isUni=c.strategy===\`uniform-0\`||c.strategy===\`uniform-90\`;if(bestUp>0&&c.modeTag===\`auto\`&&!isUni){if(c.totalUp<bestUp&&cleanAtBest>=2)continue;if(c.totalUp===bestUp&&cleanAtBest>=4)continue}let r=U7(c.placements);if(k7&&k7.checked++,r){if(k7){var t;k7.rejected++,k7.reasons[r]=((t=k7.reasons[r])==null?0:t)+1}}else{kept.push(c);if(c.modeTag===\`auto\`){if(c.totalUp>bestUp)bestUp=c.totalUp,cleanAtBest=1;else if(c.totalUp===bestUp)cleanAtBest++}}}e.length=0;for(let c of kept)e.push(c)}`
);

// Decoupled Forme #7 (l7 & G7): Remove remaining boxType branches from forme spacing/penetration
patchExact(
  'Decoupled Forme (l7): base recommended gutter purely on board thickness (no boxType overrides)',
  `function l7(e){let t=e.boxType;return t===\`burger-clamshell-lock\`||t===\`burger-clamshell-glued\`||t===\`fries-packet\`?3:0}`,
  `function l7(e){return(Number(e.d)||.5)>=1.5?5:3}`
);
patchExact(
  'Decoupled Forme (G7): remove paper-cup boxType special-case (W7 enforces exact polygon non-overlap on every blank)',
  `let a=typeof performance<\`u\`?performance.now():Date.now(),o=n7(e);t.boxType===\`paper-cup\`&&(o.strictNoPenetration=!0);`,
  `let a=typeof performance<\`u\`?performance.now():Date.now(),o=n7(e);`
);

// ============================================================================
// 10. WORK ORDER ITEMS 3, 4, 5 & LIVE IMPORT BUTTON FOR .EVD / .EVR
// ============================================================================

// Item 4 (Hc): First name declares the value — never overwrite a first record that already states a formula or finite numeric value
patchExact(
  'Work Order #4 (Hc): enforce first-name-declares-value in drawing parameter table',
  `let C=new Map;for(let e of b){var w,T;let t=e.name.toUpperCase(),n=C.get(t);n?String((w=n.formula)==null?\`\`:w).trim()===\`\`&&String((T=e.formula)==null?\`\`:T).trim()!==\`\`&&C.set(t,e):C.set(t,e)}`,
  `let C=new Map;for(let e of b){var w,T;let t=e.name.toUpperCase(),n=C.get(t);if(!n){C.set(t,e);continue}let nHasV=n.value!==null&&Number.isFinite(n.value),nHasF=String((w=n.formula)==null?\`\`:w).trim()!==\`\`;if(!nHasF&&!nHasV&&(String((T=e.formula)==null?\`\`:T).trim()!==\`\`||e.value!==null))C.set(t,e)}`
);

// Item 3 + Item 5 (Jc): Read EVERY stream via fflate (not only depth-3 main drawing), attach allStreams/allDrawings/componentDrawings/library, and assemble every component with its own transform
patchExact(
  'Work Order #3 (Jc): read every stream in the container via fflate instead of only depth-3 ZContents',
  `u=o.filter(e=>e.name===\`ZContents\`&&e.path.split(\`/\`).length===3&&(!(t!=null&&t.streamPath)||e.path===t.streamPath)),d=null;for(let e of u){let t;try{t=Ts(e.bytes)}catch(t){a.push(\`Stream \${e.path} could not be inflated and was skipped.\`);continue}let n=Hc(t,l),r=n.entities.filter(e=>e.type!==\`other\`).length;r===0?a.push(\`Stream \${e.path} carries no cut or crease entities and was skipped.\`):(!d||r>d.drawing.entities.filter(e=>e.type!==\`other\`).length)&&(d={stream:e,drawing:n})}if(!d)return null;`,
  `msEvdBridge=globalThis.__MSCAD_EVD__,msAllRes=msEvdBridge?msEvdBridge.readAllStreamsAndPickPrimary(o,s,l,Hc,qc,Ts,t,a):null,d=msAllRes?msAllRes.best:null;if(!msAllRes){let u=o.filter(e=>e.name===\`ZContents\`&&(!(t!=null&&t.streamPath)||e.path===t.streamPath));for(let e of u){let r;try{r=Ts(e.bytes)}catch(_){a.push(\`Stream \${e.path} could not be inflated and was skipped.\`);continue}let n=Hc(r,l),c=n.entities.filter(e=>e.type!==\`other\`).length;c===0?a.push(\`Stream \${e.path} carries no cut or crease entities and was skipped.\`):(!d||c>d.drawing.entities.filter(e=>e.type!==\`other\`).length)&&(d={stream:e,drawing:n})}}if(!d)return null;`
);

patchExact(
  'Work Order #3/#4/#5 (Jc): assemble every component into main drawing with its own transform and attach allStreams/allDrawings/library',
  `let m=d.drawing,h=m.entities.filter(e=>e.type!==\`other\`),g=Dc(m.entities,m.arcs);`,
  `let m=d.drawing,h=m.entities.filter(e=>e.type!==\`other\`),msLib=null,msAssembled=null;if(globalThis.__MSCAD_EVD__&&!(t&&t.streamPath)){try{msLib=yl(e)}catch(_){msLib=null}try{msAssembled=globalThis.__MSCAD_EVD__.assembleEvdComponents(o,Kl,msLib,Ts)}catch(_){msAssembled=null}if(msAssembled&&msAssembled.components.length>0){for(let mc of msAssembled.components){for(let ms of mc.addedShapes||[]){let mt=/creas/i.test(ms.layer)?\`crease\`:/perf/i.test(ms.layer)?\`perf\`:\`cut\`;if(ms.kind===\`line\`){let ent={name:ms.name,layer:ms.layer,type:mt,x1:ms.x1,y1:ms.y1,x2:ms.x2,y2:ms.y2};h.push(ent),m.entities.push(ent)}else if(ms.kind===\`arc\`&&ms.cx!=null&&ms.cy!=null&&ms.radius>0.05){let a1=Math.atan2(ms.y1-ms.cy,ms.x1-ms.cx),a2=Math.atan2(ms.y2-ms.cy,ms.x2-ms.cx),sw=a2-a1;for(;sw<=-Math.PI;)sw+=2*Math.PI;for(;sw>Math.PI;)sw-=2*Math.PI;let ccw=ms.mirrored?!(sw>0):sw>0,am=a1+sw/2;m.arcs.push({name:ms.name,layer:ms.layer,type:mt,p1:{x:ms.x1,y:ms.y1},p2:{x:ms.cx+ms.radius*Math.cos(am),y:ms.cy+ms.radius*Math.sin(am)},p3:{x:ms.x2,y:ms.y2},cx:ms.cx,cy:ms.cy,r:ms.radius,ccw})}}}}}let g=Dc(m.entities,m.arcs);`
);

patchExact(
  'Work Order #3/#4/#5 (Jc return): expose allStreams, allDrawings, componentDrawings, library, and assembledComponents',
  `return{application:j,drawingName:p,drawingStreamPath:d.stream.path,streamCount:o.length,`,
  `return{application:j,drawingName:p,drawingStreamPath:d.stream.path,streamCount:o.length,allStreams:msAllRes?msAllRes.allStreams:[],allDrawings:msAllRes?msAllRes.allDrawings:[],componentDrawings:msAllRes?msAllRes.componentDrawings:[],library:msLib,assembledComponents:msAssembled?msAssembled.components.map(c=>({streamPath:c.streamPath,name:c.name,transform:c.transform,localCount:c.localShapes.length,addedCount:c.addedCount})):[],`
);

// Item 3 + Item 4 (Yc): readComponentTables across all component depths with fflate and correct .formula field
patchExact(
  'Work Order #3/#4 (Yc): read component tables across all component depths and read formula field',
  `if(e.name!==\`ZContents\`||e.path.split(\`/\`).length!==4)continue;let t;try{t=Ts(e.bytes)}catch(e){continue}let s;try{s=Hc(t)}catch(e){continue}let c=e.path.replace(/\\/ZContents$/,\`\`);r.push({streamPath:e.path,name:(i=qc((a=n.get(\`\${c}/DrawingType\`))==null?void 0:a.bytes))==null?null:i,params:((o=s.params)==null?[]:o).map(e=>{var t,n;return{name:String(e.name),expression:String((t=e.expression)==null?\`\`:t),value:Number((n=e.value)==null?0:n)}})})`,
  `if(e.name!==\`ZContents\`)continue;let c=e.path.replace(/\\/ZContents$/,\`\`),dtB=(a=n.get(\`\${c}/DrawingType\`))==null?void 0:a.bytes,kCode=dtB&&dtB.length>=4?(dtB[0]|dtB[1]<<8|dtB[2]<<16|dtB[3]<<24)>>>0:-1;if(!(e.path.split(\`/\`).length>=4||kCode===19||kCode===20||/MMCompTemplatesStg/i.test(e.path)))continue;let t;try{t=globalThis.__MSCAD_EVD__?globalThis.__MSCAD_EVD__.inflateStream(e.bytes,Ts):Ts(e.bytes)}catch(e){continue}let s;try{s=Hc(t)}catch(e){continue}r.push({streamPath:e.path,name:(i=qc(dtB))==null?null:i,params:((o=s.params)==null?[]:o).map(e=>{var t,n;return{name:String(e.name),expression:String((t=e.formula!=null?e.formula:e.expression)==null?\`\`:t),value:Number((n=e.value)==null?0:n)}})})`
);

// Item 4 (gl & _l & yl): First name declares value in library tables, fflate decompression, and full component classification
patchExact(
  'Work Order #4 (gl): enforce first-name-declares-value on main library parameter table',
  `return i.length!==r.count&&n.push(\`declared \${r.count} records, parsed \${i.length}\`),{streamPath:t,declaredCount:r.count,parsedCount:i.length,params:i,problems:n}}`,
  `i.length!==r.count&&n.push(\`declared \${r.count} records, parsed \${i.length}\`);let msT={streamPath:t,declaredCount:r.count,parsedCount:i.length,params:i,problems:n};return globalThis.__MSCAD_EVD__?globalThis.__MSCAD_EVD__.normalizeLibraryTable(msT):msT}`
);

patchExact(
  'Work Order #4 (_l): enforce first-name-declares-value on component library parameter table',
  `return o!==null&&i.length!==o&&r.push(\`declared \${o} records, parsed \${i.length}\`),{streamPath:t,declaredCount:o,parsedCount:i.length,params:i,problems:r}}`,
  `o!==null&&i.length!==o&&r.push(\`declared \${o} records, parsed \${i.length}\`);let msT={streamPath:t,declaredCount:o,parsedCount:i.length,params:i,problems:r};return globalThis.__MSCAD_EVD__?globalThis.__MSCAD_EVD__.normalizeLibraryTable(msT):msT}`
);

patchExact(
  'Work Order #3/#4 (yl): inflate via fflate, classify MMCompTemplatesStg components, and report distinct declared param counts',
  `try{i=Ts(e.bytes)}catch(e){a.push(\`Drawing \${t} could not be inflated and was skipped.\`);continue}let o=(u=El[r.kind])==null?\`unknown\`:u,`,
  `try{i=globalThis.__MSCAD_EVD__?globalThis.__MSCAD_EVD__.inflateStream(e.bytes,Ts):Ts(e.bytes)}catch(e){a.push(\`Drawing \${t} could not be inflated and was skipped.\`);continue}let o=(u=El[r.kind])==null?\`unknown\`:u;o===\`unknown\`&&/MMCompTemplatesStg/i.test(t)&&(o=\`component\`);let `
);

patchExact(
  'Work Order #4 (yl): include all non-main components and count deduplicated first-name params',
  `let y=c.filter(e=>e.kind===\`component\`||e.kind===\`variant\`),b=(t=m==null||(n=m.table)==null?void 0:n.parsedCount)==null?0:t,x=0;for(let e of y)x+=(r=(i=e.table)==null?void 0:i.parsedCount)==null?0:r;return{drawings:c,mainDrawing:m,components:y,paramCount:b,componentParamCount:x,warnings:a}}`,
  `let y=c.filter(e=>e!==m&&(e.kind===\`component\`||e.kind===\`variant\`||/MMCompTemplatesStg/i.test(e.path))),b=(t=m==null||(n=m.table)==null?void 0:n.params.length)==null?0:t,x=0;for(let e of y)x+=(r=(i=e.table)==null?void 0:i.params.length)==null?0:r;return{drawings:c,mainDrawing:m,components:y,paramCount:b,componentParamCount:x,warnings:a}}`
);

// Item 5 (Kl & ql): Support 48-byte LINE3_PAYLOAD (short cuts & component Axes L-2/L-3) and fflate inflate in geometry reader
patchExact(
  'Work Order #5 (Kl): read 48-byte 3D two-point line records (short cuts & component Axes lines) in geometry reader',
  `let T=x.end;if(S===Zl){var h;`,
  `let T=x.end;if(S===48){var h48;let t=Wl(e,T),n=Wl(e,T+8),r=Wl(e,T+24),i=Wl(e,T+32);if(t===null||n===null||r===null||i===null)continue;let f=Math.abs(r-t)<1e-12&&Math.abs(i-n)<1e-12;f&&l++,a.push({name:x.text,layer:C,kind:\`line\`,payload:S,x1:t*Jl,y1:n*Jl,x2:r*Jl,y2:i*Jl,cx:null,cy:null,radius:null,geometryAgrees:!0,zeroLength:f,trailingByte:null}),o[w].line=((h48=o[w].line)==null?0:h48)+1}else if(S===Zl){var h;`
);

patchExact(
  'Work Order #3 (ql): decompress every ZContents stream via fflate in container geometry reader',
  `function ql(e){let t=new Map;for(let n of Rc(e)){if(n.name!==\`ZContents\`)continue;let e;try{e=Ts(n.bytes)}catch(e){continue}t.set(n.path,Kl(e,n.path))}return t}`,
  `function ql(e){let t=new Map;for(let n of Rc(e)){if(n.name!==\`ZContents\`)continue;let r;try{r=globalThis.__MSCAD_EVD__?globalThis.__MSCAD_EVD__.inflateStream(n.bytes,Ts):Ts(n.bytes)}catch(_){continue}t.set(n.path,Kl(r,n.path))}return t}`
);

// Item 4 + Item 5 (id): Populate namedParams with first-name-declares-value and report multi-stream/component assembly in textHints
patchExact(
  'Work Order #4/#5 (id): populate namedParams with first-name-declares-value and include stream/component diagnostics in textHints',
  `i.push(\`EngView/Prinect container: \${t.application}\`),i.push(\`Drawing: \${t.drawingName||\`(no name)\`} in \${t.drawingStreamPath}\`),`,
  `(globalThis.__MSCAD_EVD__&&Object.assign(r,globalThis.__MSCAD_EVD__.extractNamedParamsFirstWins(t,t.library))),i.push(\`EngView/Prinect container: \${t.application}\`),i.push(\`Drawing: \${t.drawingName||\`(no name)\`} in \${t.drawingStreamPath} (\${t.streamCount} streams, \${(t.allDrawings||[]).length} drawing(s), \${(t.assembledComponents||[]).length} component(s))\`),`
);

// Live Import Button (.evd + .evr): Recognize any OLE2 container carrying ZContents in vu()
patchExact(
  'Import .evd/.evr (vu): recognize OLE2 containers containing ZContents in addition to EVStream/ParamTemplates',
  `return[...e].some(e=>/^EVStream/.test(e)||/^(LargeObjectsStg|MMCompTemplatesStg|ParamTemplates)/.test(e))?_u(t,n,e):`,
  `return[...e].some(e=>/^EVStream/.test(e)||/^(ZContents|DrawingType|LargeObjectsStg|MMCompTemplatesStg|ParamTemplates)/.test(e))?_u(t,n,e):`
);

// Live Import Button (.evd + .evr): Remove Lite-build refusal in single-file & batch import handlers
patchExact(
  'Import .evd/.evr (an): unlock single-file .evd / .evr / .evb / .evc / .edx import instead of showing Lite-build refusal',
  `let an=async(e,t=!1)=>{var n,r;if(/\\.(evd|evr|evb|evc|edx)$/i.test(e.name)){rt(fh);return}if(!t&&/\\.(png|jpe?g|webp)$/i.test(e.name)){L(e);return}`,
  `let an=async(e,t=!1)=>{var n,r;if(!t&&/\\.(png|jpe?g|webp)$/i.test(e.name)){L(e);return}`
);

patchExact(
  'Import .evd/.evr ($t): unlock batch import for .evd / .evr / .evb / .evc / .edx files',
  `let t=[];if(Array.from(e).filter(e=>/\\.(evd|evr|evb|evc|edx)$/i.test(e.name)).length>0)rt(fh);else{rt(null);`,
  `let t=[];{rt(null);`
);

// Live Import Button (.evd + .evr): Update file picker accept attributes and dropzone copy
patchExact(
  'Import .evd/.evr (file input): accept .evd and .evr in primary Import file picker',
  `accept:\`.pdf,.dxf,.ai,.eps,.svg,.png,.jpg,.jpeg,.webp\``,
  `accept:\`.evd,.evr,.evb,.evc,.edx,.pdf,.dxf,.ai,.eps,.svg,.png,.jpg,.jpeg,.webp\``
);

patchExact(
  'Import .evd/.evr (dropzone text): advertise EVD / EVR support in Import modal dropzone',
  `Drop a PDF, PNG/JPG/WEBP image, SVG, DXF, AI, or EPS file here, or click to browse`,
  `Drop an EngView EVD/EVR, PDF, DXF, SVG, AI, EPS, or PNG/JPG/WEBP file here, or click to browse`
);

patchExact(
  'Import .evd/.evr (batch input): accept .evd and .evr in batch type importer',
  `accept:\`.dxf,.svg,.pdf\``,
  `accept:\`.evd,.evr,.dxf,.svg,.pdf\``
);

// Live Import Button (.evd + .evr): Treat .evr/.evb/.evc/.edx identically to .evd in cn & importedSource
patchExact(
  'Import .evd/.evr (cn): treat .evr/.evb/.evc/.edx format same as .evd in Import modal state',
  `cn=!(!Vt||String(Vt.format).toLowerCase()!==\`evd\`||sn||be===\`parametric\`&&Lt)`,
  `cn=!(!Vt||!/^(evd|evr|evb|evc|edx)$/i.test(String(Vt.format))||sn||be===\`parametric\`&&Lt)`
);

patchExact(
  'Import .evd/.evr (importedSource): persist original binary payload for .evr as well as .evd',
  `importedSource:G&&/\\.evd$/i.test(G.name)&&G.bytes?{fileName:G.name,evdBase64:dh(new Uint8Array(G.bytes))}:void 0,`,
  `importedSource:G&&/\\.(evd|evr|evb|evc|edx)$/i.test(G.name)&&G.bytes?{fileName:G.name,evdBase64:dh(new Uint8Array(G.bytes))}:void 0,`
);

// ===========================================================================
// SECTION 11: EVD Geometry Finalizer, Piece Tagging, 25050835 Two-Piece Tray,
//             Shared-Knife Closure, Named-Piece T-Junction Reporting, & Export
// ===========================================================================

// 11.1 (Hc): Recover standalone non-L\d+ Creasing/Cutting line records (Item 14: keep all 18 creases)
patchExact(
  'Item 14 (Hc): recover standalone Creasing/Cutting 48+ byte 2D line records when name is not L\\d+',
  `else if(S>=24){let msC=globalThis.__MSCAD_FIXES__&&S>=32?globalThis.__MSCAD_FIXES__.extractEvdContourRecord(e,x.end,b,C,x.text,Bc(C),Zc):null;if(msC){msContours.push(msC);for(let seg of msC.segments)r.push(seg)}else{var y;o++,s[String(S)]=((y=s[String(S)])==null?0:y)+1,T(x.text)}}`,
  `else if(S>=24){let msC=globalThis.__MSCAD_FIXES__&&S>=32?globalThis.__MSCAD_FIXES__.extractEvdContourRecord(e,x.end,b,C,x.text,Bc(C),Zc):null;if(msC){msContours.push(msC);for(let seg of msC.segments)r.push(seg)}else{let msRec=!1;if(S>=48&&S!==el&&S!==tl&&(Bc(C)===\`crease\`||Bc(C)===\`cut\`)){let q=[];for(let k=0;k<6;k++){let v=Vc(e,x.end+8*k);if(v===null)break;q.push(v)}if(q.length===6&&Math.abs(q[2])<1e-6&&Math.abs(q[5])<1e-6){let dx=(q[3]-q[0])*Zc,dy=(q[4]-q[1])*Zc,ln=Math.hypot(dx,dy);if(ln>=.2&&ln<=5e3){r.push({name:x.text,layer:C,type:Bc(C),x1:q[0]*Zc,y1:q[1]*Zc,x2:q[3]*Zc,y2:q[4]*Zc});msRec=!0}}}if(!msRec){var y;o++,s[String(S)]=((y=s[String(S)])==null?0:y)+1,T(x.text)}}}`
);

// 11.2 (id): Wire finalizeImportedEvdGeometry (Items 1, 2, 3, 4, 15, 16) + carry piece/part/shared on every emitted path
patchExact(
  'Items 1-4/15-16 (id): run EVD arc/R/leaning-edge/merge/shared-knife finalizer and carry piece/part on every emitted path',
  `v=jl(t.entities,t.arcs);v.report.linesTrimmed>0&&t.warnings.push(\`\${v.report.arcsTrimmed} rounded corner(s) are stored as a corner rule plus the arc that rounds it: the rule is drawn up to the radius, so no sharp corner shows through a rounded one.\`);let y=0;for(let e of v.lines){let t=e.type===\`crease\`?\`crease\`:e.type===\`perf\`?\`perf\`:\`cut\`,n=Iu(e.x1+m,e.y1+h),r=Iu(e.x2+m,e.y2+h);if(Math.hypot(r.x-n.x,r.y-n.y)<=.01)continue;let i=_(t,n.x,n.y,r.x,r.y);g.has(i)?y++:(g.add(i),a.push({type:t,segments:[Ru(t,n,r)]}))}y>0&&t.warnings.push(\`\${y} rule(s) are stored twice in this file with identical geometry and are drawn once, so the validator is not shown a rule crossing itself.\`);for(let e of t.arcs){if(e.type===\`other\`||!(e.r>.05))continue;let t=e.type===\`crease\`?\`crease\`:e.type===\`perf\`?\`perf\`:\`cut\`,n=Math.atan2(e.p1.y-e.cy,e.p1.x-e.cx)*180/Math.PI,r=Math.atan2(e.p3.y-e.cy,e.p3.x-e.cx)*180/Math.PI;a.push({type:t,segments:[Wu(t,e.cx+m,e.cy+h,e.r,n,r,e.ccw)]})}`,
  `msFin=globalThis.__MSCAD_EVD__&&typeof globalThis.__MSCAD_EVD__.finalizeImportedEvdGeometry===\`function\`?globalThis.__MSCAD_EVD__.finalizeImportedEvdGeometry(t.entities,t.arcs,{minX:t.minX,minY:t.minY,maxX:t.minX+t.fileBlankWidthMM,maxY:t.minY+t.fileBlankHeightMM}):null,v=msFin?{lines:msFin.lines,arcs:msFin.arcs,report:msFin.report}:Object.assign(jl(t.entities,t.arcs),{arcs:t.arcs});v.report.linesTrimmed>0&&t.warnings.push(\`\${v.report.arcsTrimmed} rounded corner(s) are stored as a corner rule plus the arc that rounds it: the rule is drawn up to the radius, so no sharp corner shows through a rounded one.\`);let y=0;for(let e of v.lines){let t=e.type===\`crease\`?\`crease\`:e.type===\`perf\`?\`perf\`:\`cut\`,n=Iu(e.x1+m,e.y1+h),r=Iu(e.x2+m,e.y2+h);if(Math.hypot(r.x-n.x,r.y-n.y)<=.01)continue;let i=_(t,n.x,n.y,r.x,r.y);if(g.has(i))y++;else{g.add(i);let pObj={type:t,piece:e.piece||\`main\`,part:e.piece||\`main\`,segments:[Ru(t,n,r)]};if(Array.isArray(e.shared)&&e.shared.length)pObj.shared=e.shared.slice();a.push(pObj)}}y>0&&t.warnings.push(\`\${y} rule(s) are stored twice in this file with identical geometry and are drawn once, so the validator is not shown a rule crossing itself.\`);for(let e of (v.arcs||t.arcs)){if(e.type===\`other\`||!(e.r>.05))continue;let t=e.type===\`crease\`?\`crease\`:e.type===\`perf\`?\`perf\`:\`cut\`,n=Math.atan2(e.p1.y-e.cy,e.p1.x-e.cx)*180/Math.PI,r=Math.atan2(e.p3.y-e.cy,e.p3.x-e.cx)*180/Math.PI;a.push({type:t,piece:e.piece||\`main\`,part:e.piece||\`main\`,segments:[Wu(t,e.cx+m,e.cy+h,e.r,n,r,e.ccw)]})}`
);

// 11.3 (Hi): Preserve piece/part on BOTH line and arc paths emitted from parametric masters (Item 4)
patchExact(
  'Item 4 (Hi): preserve piece and part metadata on both line and arc paths',
  `for(let n of e.segments){let i=a(n.x1,n.y1),o=a(n.x2,n.y2);if(n.kind===\`line\`)r.push({type:n.type,closed:!1,segments:[{kind:\`line\`,type:n.type,p1:i,p2:o}]});else{var d,f,p,m;let a=zi(e,t,(d=n.cx)==null?n.x1:d,(f=n.cy)==null?n.y1:f),s=Math.atan2(i.y-a.y,i.x-a.x)*180/Math.PI,c=Math.atan2(o.y-a.y,o.x-a.x)*180/Math.PI;r.push({type:n.type,closed:!1,segments:[{kind:\`arc\`,type:n.type,cx:a.x,cy:a.y,r:(p=n.r)==null?Math.hypot(i.x-a.x,i.y-a.y):p,startAngleDeg:s,endAngleDeg:c,ccw:(m=n.ccw)==null||m,p1:i,p2:o}]})}}`,
  `for(let n of e.segments){let i=a(n.x1,n.y1),o=a(n.x2,n.y2),pc=n.piece||n.part||\`main\`;if(n.kind===\`line\`)r.push({type:n.type,piece:pc,part:pc,closed:!1,segments:[{kind:\`line\`,type:n.type,p1:i,p2:o}]});else{var d,f,p,m;let a=zi(e,t,(d=n.cx)==null?n.x1:d,(f=n.cy)==null?n.y1:f),s=Math.atan2(i.y-a.y,i.x-a.x)*180/Math.PI,c=Math.atan2(o.y-a.y,o.x-a.x)*180/Math.PI;r.push({type:n.type,piece:pc,part:pc,closed:!1,segments:[{kind:\`arc\`,type:n.type,cx:a.x,cy:a.y,r:(p=n.r)==null?Math.hypot(i.x-a.x,i.y-a.y):p,startAngleDeg:s,endAngleDeg:c,ccw:(m=n.ccw)==null||m,p1:i,p2:o}]})}}`
);

// 11.4 (ct & um): Declare seatD parameter metadata as chosen (not derived) and applied to 25050835 only (Item 8)
patchExact(
  'Item 8 (ct): register seatD parameter as chosen (not derived) for 25050835 only',
  `{kind:\`parameter\`,code:\`wallAngle\`,name:\`Clamshell Wall Draft / Flare Angle\`,nameSource:\`ours\`,unit:\`°\`,group:\`\`,defaultExpr:null,min:null,max:null,boundSource:null,why:null,families:[]}].map(e=>[e.code,e]))`,
  `{kind:\`parameter\`,code:\`wallAngle\`,name:\`Clamshell Wall Draft / Flare Angle\`,nameSource:\`ours\`,unit:\`°\`,group:\`\`,defaultExpr:null,min:null,max:null,boundSource:null,why:null,families:[]},{kind:\`parameter\`,code:\`seatD\`,name:\`Cover Seat Depth Above Base Rim (chosen, not derived)\`,nameSource:\`ours\`,basis:\`chosen\`,derived:!1,unit:\`mm\`,group:\`25050835 Seating\`,defaultExpr:\`0.5\`,defaultValue:.5,min:{value:0},max:{value:10},boundSource:\`chosen\`,why:\`Chosen seating clearance (0.5 mm = one board thickness above base rim, leaving 2.50 mm of base showing below the 38 mm cover wall). Not derived from an EngView table; applies to 25050835 only.\`,families:[\`25050835\`]}].map(e=>[e.code,e]))`
);

patchExact(
  'Item 8 (um): register seatD in DXF header parameter dictionary',
  `{code:\`APPENDIX\`,name:\`THE FUNCTIONS THE DEFAULT EXPRESSIONS CALL\`,also:[],group:\`—\`,unit:\`—\`,defaultExpr:\`\`,formulas:[],dependsOn:[],branches:[],boxTypes:0,part:2}],dm=Object.fromEntries(um.map(e=>[e.code,e]))`,
  `{code:\`seatD\`,name:\`Cover Seat Depth Above Base Rim (chosen, not derived; 25050835 only)\`,also:[],group:\`25050835\`,unit:\`mm\`,defaultExpr:\`0.5\`,formulas:[],dependsOn:[],branches:[],boxTypes:1,part:2},{code:\`APPENDIX\`,name:\`THE FUNCTIONS THE DEFAULT EXPRESSIONS CALL\`,also:[],group:\`—\`,unit:\`—\`,defaultExpr:\`\`,formulas:[],dependsOn:[],branches:[],boxTypes:0,part:2}],dm=Object.fromEntries(um.map(e=>[e.code,e]))`
);

// 11.5 (fn[] catalog + bn + ma handler): Register 25050835 two-piece tray template (Items 7, 8, 9, 11, 12 + Orange Line Fix)
patchExact(
  'Item 7 (fn): add 25050835 two-piece tray to template catalog',
  `raisedBackChamferWidth:3}},{id:\`top-b140200d\`,`,
  `raisedBackChamferWidth:3}},{id:\`25050835\`,label:\`Two-Piece Tray (25050835)\`,shortLabel:\`25050835 Two-Piece\`,standardCode:\`25050835\`,category:\`trays-mailers\`,supportsCorrugated:!1,filePrefix:\`TwoPieceTray25050835\`,description:\`Two-piece tray drawing both pieces side by side on one 693.00 x 447.99 mm sheet: base 170 x 270 x 40 (40 mm walls, 49 mm flaps) and cover 175 x 275 (38 mm walls, 47 mm flaps), sharing one central knife at 0 mm with corner mitres, stepped wall ends, 16 edge score lines (crease/perf), and no window or hand notch.\`,defaultParams:{creaseEndRelief:0,boxType:\`25050835\`,A:170,B:270,H:40,d:.5,seatD:.5,isCorrugated:!1,GLC:.5,GLCAuto:!0,LSC:.5,TEC:.5,DFC:.75,scoreLineType:\`crease\`,showThumbNotch:!1,showGlueMarks:!0}},{id:\`top-b140200d\`,`
);

patchExact(
  'Item 7 (bn): preserve 25050835 default 170x270x40 + seatD=0.5 dimensions when switching templates',
  `else{let e=yn(s.id);if(e){`,
  `else if(s.id===\`25050835\`)vn(s.id,l.A,l.B,l.H);else{let e=yn(s.id);if(e){`
);

patchExact(
  'Item 7 (ma): register 25050835 handler on box registry',
  `var ma=new Xe;jr(ma),Fr(ma),oi(ma),li(ma),Ti(ma),Ai(ma),Ni(ma),Fi(ma),$i(ma),aa(ma),pa(ma);`,
  `var ma=new Xe;jr(ma),Fr(ma),oi(ma),li(ma),Ti(ma),Ai(ma),Ni(ma),Fi(ma),$i(ma),aa(ma),pa(ma);ma.register(\`25050835\`,{family:\`tray\`,label:\`Two-Piece Tray (25050835)\`},(e,t)=>{if(!globalThis.__MSCAD_25050835__)throw Error(\`25050835 module not loaded\`);let res=globalThis.__MSCAD_25050835__.build25050835(t);for(let p of res.paths)e.paths.push(p);let out=e.finalizeResult(res.panels,res.dims);if(out&&out.resolved){out.resolved.usedParams=Object.assign(out.resolved.usedParams||{},res.usedParams);out.resolved.seatMeta=res.seatMeta;out.resolved.trayLidH=res.usedParams.coverWall;out.resolved.pieceLoops=res.loops;out.resolved.glueCount=res.glueCount;out.resolved.scoreLineType=res.scoreLineType;out.resolved.scoreCount=res.scoreCount;out.resolved.sharedKnifeX=res.sharedKnifeX}return out});`
);

// 11.6 (E5): Fold 25050835 as tray + reversibly seat cover over base using seatD=0.5 (chosen, 25050835 only) (Item 8)
patchExact(
  'Item 8 (E5): enable tray wall folding for 25050835',
  `j=T===\`raised-back-tray\`||T===\`tray-4-glued\``,
  `j=T===\`25050835\`||T===\`raised-back-tray\`||T===\`tray-4-glued\``
);

patchExact(
  'Item 8 (E5): seat 25050835 cover upside-down centered on base with seatD=0.5 mm clearance (2.50 mm base showing below)',
  `else if(T===\`paper-bag\`)r.group.rotation.z=Math.PI,N=[n.group,r.group];`,
  `else if(T===\`25050835\`){let baseM=n.rootFace.area<=r.rootFace.area?n:r,coverM=baseM===n?r:n,seatDMM=Number.isFinite(Number(e.seatD))?Number(e.seatD):.5,baseWallMM=Number((t.resolved&&t.resolved.usedParams&&t.resolved.usedParams.baseWall)||e.H||40),seatY=(baseWallMM+seatDMM)*d,fromPos=coverM.group.position.clone(),toPos=new Q(baseM.group.position.x,seatY,baseM.group.position.z);C.push({group:coverM.group,from:fromPos,to:toPos,rotFrom:new ev(0,0,0),rotTo:new ev(Math.PI,0,0),startT:.62,endT:.96})}else if(T===\`paper-bag\`)r.group.rotation.z=Math.PI,N=[n.group,r.group];`
);

// 11.7 (Qa & Jo): Carry piece/part and shared[] metadata through validation segments and per-part export filtering (Items 4, 9, 13)
patchExact(
  'Items 4/9 (Qa): propagate piece/part and shared[] tags into validator segments',
  `let t=[],n=0,r=(e,r,i,a,o,s)=>{if(e.kind===\`line\`){let c=Ja(e.p1,e.p2);if(!Number.isFinite(c)||c<.05)return;t.push({id:n++,pathIndex:i,type:r,layer:a,feature:o,part:s,p1:e.p1,p2:e.p2,isArc:!1,minX:Math.min(e.p1.x,e.p2.x),maxX:Math.max(e.p1.x,e.p2.x),minY:Math.min(e.p1.y,e.p2.y),maxY:Math.max(e.p1.y,e.p2.y),len:c});return}if(globalThis.__MSCAD_FIXES__){let res=globalThis.__MSCAD_FIXES__.tessellateArcSegments(e,n,i,r,a,o,s);n=res.nextId;for(let sg of res.segments)t.push(sg);return}`,
  `let t=[],n=0,r=(e,r,i,a,o,s,sh)=>{if(e.kind===\`line\`){let c=Ja(e.p1,e.p2);if(!Number.isFinite(c)||c<.05)return;let seg={id:n++,pathIndex:i,type:r,layer:a,feature:o,part:s,piece:s,p1:e.p1,p2:e.p2,isArc:!1,minX:Math.min(e.p1.x,e.p2.x),maxX:Math.max(e.p1.x,e.p2.x),minY:Math.min(e.p1.y,e.p2.y),maxY:Math.max(e.p1.y,e.p2.y),len:c};if(Array.isArray(sh)&&sh.length)seg.shared=sh.slice();t.push(seg);return}if(globalThis.__MSCAD_FIXES__){let res=globalThis.__MSCAD_FIXES__.tessellateArcSegments(e,n,i,r,a,o,s);n=res.nextId;for(let sg of res.segments){sg.piece=s;if(Array.isArray(sh)&&sh.length)sg.shared=sh.slice();t.push(sg)}return}`
);

patchExact(
  'Items 4/9 (Qa loop): pass piece||part and shared[] when flattening paths to segments',
  `for(let e of n.segments)r(e,i,t,n.layer,n.feature,n.part)`,
  `for(let e of n.segments)r(e,i,t,n.layer,n.feature,n.piece||n.part,e.shared||n.shared)`
);

patchExact(
  'Items 4/9/13 (Jo): include shared-knife paths when filtering a sheet by piece/part for export',
  `function Jo(e,t){let n=new Set(t),r=e.paths.filter(e=>{var t;return n.has((t=e.part)==null?\`box\`:t)}),i={...e,paths:r};return i.bounds=wr(r),i}`,
  `function Jo(e,t){let n=new Set(t),r=e.paths.filter(e=>{var t;if(Array.isArray(e.shared)&&e.shared.some(p=>n.has(p)))return!0;return n.has((t=e.piece||e.part)==null?\`box\`:t)}),i={...e,paths:r};return i.bounds=wr(r),i}`
);

// 11.8 (oo): Report T-junction cut branches with both pieces named (Item 10)
patchExact(
  'Item 10 (oo): check for T-junction cut branches and name both pieces in every finding',
  `o[\`crease-association\`]=F+I;let Ue=L>0?\`fail\`:\`pass\`,We=se>0||ce>0?\`fail\`:\`pass\`,`,
  `o[\`crease-association\`]=F+I;let msBr=globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.checkCutOutlineBranches===\`function\`?globalThis.__MSCAD_FIXES__.checkCutOutlineBranches(i):[];for(let bf of msBr)s.push(bf);let Ue=L>0?\`fail\`:\`pass\`,We=se>0||ce>0||msBr.length>0?\`fail\`:\`pass\`,`
);

// 11.9 (window.__MSCAD_ENGINE__): Expose exportDxf and tray25050835 for automated gate verification
patchExact(
  'Item 13/24 (window.__MSCAD_ENGINE__): expose exportDxf and tray25050835 module on engine global',
  `fixes:globalThis.__MSCAD_FIXES__,evd:globalThis.__MSCAD_EVD__});`,
  `exportDxf:pm,tray25050835:globalThis.__MSCAD_25050835__,fixes:globalThis.__MSCAD_FIXES__,evd:globalThis.__MSCAD_EVD__});`
);

// ============================================================================
// SECTION 12: Catalog Cleanup & Verifier Reporting (Original Box Builders Intact)
// ============================================================================

// 12.2: Gusset Bag (bag-evf93020) legacy handler alignment (removed from active catalog in Section 20.2a)
patchExact(
  'Section 12.2a (fn): align bag-evf93020 defaults with Paper Bag (auto PW1/bagGL and glue marks)',
  `{id:\`bag-evf93020\`,label:\`Gusset Paper Bag\`,shortLabel:\`Gusset Bag\`,standardCode:\`EVF93020\`,category:\`foodservice-bags\`,supportsCorrugated:!1,filePrefix:\`BagEVF93020\`,description:\`Gusset paper bag flat blank: glue flap, front panel A, gusset B (two halves), top hem PW, bottom fold flap PW1 with 45 deg gusset diagonals. Flat only; handle holes left out.\`,defaultParams:{boxType:\`bag-evf93020\`,A:250,B:100,H:300,d:.5,isCorrugated:!1,PW:40,bagPW1Auto:!1,PW1:60,bagGLAuto:!1,bagGL:20,showThumbNotch:!1,showGlueMarks:!1}}`,
  `{id:\`bag-evf93020\`,label:\`Gusset Paper Bag\`,shortLabel:\`Gusset Bag\`,standardCode:\`EVF93020\`,category:\`foodservice-bags\`,supportsCorrugated:!1,filePrefix:\`BagEVF93020\`,description:\`Half paper bag flat blank (EVF93020): glue flap with glue marks, front panel A, gusset B (two halves), top hem PW, body height H, and bottom fold flap PW1 with full 45° corner & gusset diagonals.\`,defaultParams:{boxType:\`bag-evf93020\`,A:250,B:100,H:300,d:.5,isCorrugated:!1,PW:40,bagPW1Auto:!0,PW1:60,bagGLAuto:!0,bagGL:30,showThumbNotch:!1,showGlueMarks:!0}}`
);

patchExact(
  'Section 12.2b ($r): make Gusset Bag exact half of Paper Bag with height PW1+H+PW, glue flap marks, and complete 45° bottom creases',
  `function $r(e,t){let{paths:n,finalizeResult:r}=e,i=Math.max(40,t.A),a=Math.max(20,t.B),o=Math.max(40,t.H),s=Math.max(10,t.PW),c=Math.max(a/2,t.PW1),l=Math.max(6,t.bagGL);if(l+i<c)throw Error(\`This bag's gusset is wider than the panel it folds from: the gusset half-width is \`+c.toFixed(1)+\` mm and the front panel plus the glue flap is \`+(l+i).toFixed(1)+\` mm, so the gusset's own crease would run off the edge of the blank and be cut by the edge knife. Measured: it draws cleanly while the gusset half-width is no more than the front plus the glue, and crosses the edge below that. That is a limit of our own outline - widen the front or narrow the gusset, and tell us the size you need if neither is possible.\`);let u=a/2,d=l+i+a,f=s+o+u+c,p=e=>n.push({type:\`cut\`,segments:_r(\`cut\`,e)}),m=(e,t,r,i)=>n.push({type:\`crease\`,segments:[X(\`crease\`,Y(e,t),Y(r,i))]});return p([Y(0,0),Y(d,0),Y(d,f),Y(0,f),Y(0,0)]),m(l,0,l,f),m(l+i,0,l+i,f),m(l+i+u,0,l+i+u,f),m(0,c,d,c),m(0,c+u,d,c+u),m(0,f-s,d,f-s),m(0,c+l,l+c,0),m(l+i-c,0,l+i+u,c+u),m(l+i+u,c+u,d,c),r([{index:0,label:\`Paper Bag with Gusset Sides (\${d.toFixed(0)}\\u00d7\${f.toFixed(0)})\`,role:\`open\`,x0:0,x1:d,width:d}],[{p1:Y(l,f*.55),p2:Y(l+i,f*.55),offset:0,orientation:\`horizontal\`,textOrientation:\`horizontal\`,label:\`(A) \${i.toFixed(1)} mm\`},{p1:Y(l+i,f*.55),p2:Y(l+i+a,f*.55),offset:0,orientation:\`horizontal\`,textOrientation:\`horizontal\`,label:\`(B) \${a.toFixed(1)} mm\`},{p1:Y(l+i*.5,c+u),p2:Y(l+i*.5,f-s),offset:0,orientation:\`vertical\`,textOrientation:\`vertical\`,label:\`(H) \${o.toFixed(1)} mm\`}])}`,
  `function $r(e,t){let{PW:pW,PW1:pW1,bagGL:bGL,paths:n,emitSmartSideGlueMarksInPoly:y,finalizeResult:r}=e,i=Math.max(40,t.A),a=Math.max(20,t.B),o=Math.max(40,t.H),s=Math.max(8,pW!=null?pW:t.PW),c=Math.max(a/2,pW1!=null?pW1:t.PW1),l=Math.max(6,bGL!=null?bGL:t.bagGL);if(l+i<c)throw Error(\`This bag's gusset is wider than the panel it folds from: the gusset half-width is \`+c.toFixed(1)+\` mm and the front panel plus the glue flap is \`+(l+i).toFixed(1)+\` mm, so the gusset's own crease would run off the edge of the blank and be cut by the edge knife. Measured: it draws cleanly while the gusset half-width is no more than the front plus the glue, and crosses the edge below that. That is a limit of our own outline - widen the front or narrow the gusset, and tell us the size you need if neither is possible.\`);let u=a/2,d=l+i+a,f=c+o+s,m=(e,t,r,i)=>n.push({type:\`crease\`,segments:[X(\`crease\`,Y(e,t),Y(r,i))]});n.push({type:\`cut\`,isGlueFlap:!0,segments:_r(\`cut\`,[Y(l,f),Y(0,f),Y(0,0),Y(l,0)])}),n.push({type:\`cut\`,segments:_r(\`cut\`,[Y(l,0),Y(d,0),Y(d,f),Y(l,f)])}),y([Y(l,c),Y(l,c+o),Y(0,c+o),Y(0,c)],Y(l,c),Y(l,c+o),t.showGlueMarks,Dt.GLUE_FLAP_MAX_MARKS_BAG+2),n.push({type:\`crease\`,isGlueHinge:!0,segments:[X(\`crease\`,Y(l,0),Y(l,f))]}),m(l+i,0,l+i,f),m(l+i+u,0,l+i+u,f),m(0,c,d,c),u<o&&m(0,c+u,d,c+u),m(0,c+o,d,c+o);let j=Math.min(l,o),M=Math.min(l,c),N=Math.min(c,i),P=Math.min(u,c);return m(l,c,l-j,c+j),m(l,c,l-M,c-M),m(l,c,l+N,c-N),m(l+i+u,c+u,l+i-N,c-N),m(l+i+u,c+u,d,c),m(l+i,c,l+i+u,c-P),m(d,c,l+i+u,c-P),r([{index:0,label:\`GL\`,role:\`glue\`,x0:0,x1:l,width:l},{index:1,label:\`A (\${i.toFixed(0)})\`,role:\`open\`,x0:l,x1:l+i,width:i},{index:2,label:\`B (\${a.toFixed(0)})\`,role:\`gusset\`,x0:l+i,x1:d,width:a}],[{p1:Y(0,c+o+s*.5),p2:Y(l,c+o+s*.5),offset:0,orientation:\`horizontal\`,textOrientation:\`horizontal\`,label:\`(GL) \${l.toFixed(1)} mm\`},{p1:Y(l,c+o*.5),p2:Y(l+i,c+o*.5),offset:0,orientation:\`horizontal\`,textOrientation:\`horizontal\`,label:\`(A) \${i.toFixed(1)} mm\`},{p1:Y(l+i,c+o*.5),p2:Y(l+i+a,c+o*.5),offset:0,orientation:\`horizontal\`,textOrientation:\`horizontal\`,label:\`(B) \${a.toFixed(1)} mm\`},{p1:Y(l+i*.65,c),p2:Y(l+i*.65,c+o),offset:0,orientation:\`vertical\`,textOrientation:\`vertical\`,label:\`(H) \${o.toFixed(1)} mm\`},{p1:Y(d-u*.5,c+o),p2:Y(d-u*.5,f),offset:0,orientation:\`vertical\`,textOrientation:\`vertical\`,label:\`(PW) \${s.toFixed(1)} mm\`},{p1:Y(d-u*.5,0),p2:Y(d-u*.5,c),offset:0,orientation:\`vertical\`,textOrientation:\`vertical\`,label:\`(PW1) \${c.toFixed(1)} mm\`}])}`
);

// 12.3c-f: Keep grid-insert 3D assembly & Param Map tooltip (original Pi 2D geometry preserved!)
patchExact(
  'Section 12.3c (E5): keep grid-insert upright on table (j flag) and assemble strips interlocking at 90 degrees in 3D',
  `j=T===\`25050835\`||T===\`raised-back-tray\`||T===\`tray-4-glued\``,
  `j=T===\`25050835\`||T===\`grid-insert\`||T===\`raised-back-tray\`||T===\`tray-4-glued\``
);

patchExact(
  'Section 12.3d (E5): 90-degree interlocking strip placement for grid-insert in 3D fold animation',
  `else if(T===\`paper-bag\`)r.group.rotation.z=Math.PI,N=[n.group,r.group];`,
  `else if(T===\`grid-insert\`){let lenA=Math.max(20,e.A)*d,lenB=Math.max(20,e.B)*d,stripH=Math.max(15,e.H!=null?e.H:(e.gridH!=null?e.gridH:40))*d,bStrips=M.filter(x=>x.minX<e.B+1).sort((a,b)=>a.minY-b.minY),aStrips=M.filter(x=>x.minX>=e.B+1).sort((a,b)=>a.minY-b.minY),nB=bStrips.length,nA=aStrips.length;for(let k=0;k<nB;k++){let st=bStrips[k],tx=((k+1)/(nB+1)-.5)*lenA;C.push({group:st.group,from:st.group.position.clone(),to:new Q(tx,stripH*.5,0),rotFrom:new ev(0,0,0),rotTo:new ev(Math.PI*.5,0,Math.PI*.5),startT:.15,endT:.92})}for(let k=0;k<nA;k++){let st=aStrips[k],tz=((k+1)/(nA+1)-.5)*lenB;C.push({group:st.group,from:st.group.position.clone(),to:new Q(0,stripH*.5,tz),rotFrom:new ev(0,0,0),rotTo:new ev(Math.PI*.5,0,0),startT:.15,endT:.92})}}else if(T===\`paper-bag\`)r.group.rotation.z=Math.PI,N=[n.group,r.group];`
);

patchExact(
  'Section 12.3e (E5): keep crease-less grid-insert strips in 3D component list so they render and interlock',
  `let l=s.map((e,t)=>({faces:e,area:c[t]})).filter(e=>e.faces.some(e=>n[e].length>0)||s.length===1);`,
  `let l=s.map((e,t)=>({faces:e,area:c[t]})).filter(e=>e.faces.some(e=>n[e].length>0)||s.length===1||T===\`grid-insert\`);`
);

patchExact(
  'Section 12.3f (Param Map): identify grid-insert as Cross-Partition Divider and include bag-evf93020 with paper-bag',
  `if(l===\`paper-bag\`){`,
  `if(l===\`grid-insert\`){let pn=(i=r.panels.find(p=>e>=p.x0-2&&e<=p.x1+2))==null?r.panels[0]:i,slotW=Number(((n.gridBoardT??n.d)+.2).toFixed(2)),s=pn?{minX:pn.x0,maxX:pn.x1,minY:a.minY,maxY:a.maxY,width:pn.width,height:a.height}:a;return{componentId:\`divider-strip\`,title:\`Cross-Partition Divider (\${pn?pn.label:\`Strips\`})\`,subtitle:\`A = \${n.A} mm, B = \${n.B} mm, H = \${n.H} mm, Slot = \${slotW} mm, Board d = \${n.d} mm\`,primaryParamIds:[\`A\`,\`B\`,\`H\`,\`d\`],parameters:c([\`A\`,\`B\`,\`H\`,\`d\`]),highlightBounds:s,highlightPathIndices:Bg(r,s,e,t),anchorPoint:{x:e,y:t}}}if(l===\`paper-bag\`||l===\`bag-evf93020\`){`
);

// 12.5: Explicitly gate retired families (octagon-tray & tray-6-double-lid) in dn with disabledReason while keeping handlers alive for saved projects
patchExact(
  'Section 12.5a (dn): gate octagon-tray with disabled:true and documented disabledReason (keep handler alive for existing projects)',
  `,{id:\`octagon-tray\`,label:\`Octagonal Tray\`,shortLabel:\`Octagon\`,standardCode:\`\`,category:\`trays-mailers\`,supportsCorrugated:!0,filePrefix:\`OctagonTray\`,`,
  `,{id:\`octagon-tray\`,label:\`Octagonal Tray\`,shortLabel:\`Octagon\`,standardCode:\`\`,category:\`trays-mailers\`,disabled:!0,disabledReason:\`Mido, 2026-12-24: off the shelf. Disabled, not deleted — handler stays alive for existing projects.\`,supportsCorrugated:!0,filePrefix:\`OctagonTray\`,`
);

patchExact(
  'Section 12.5b (dn): gate tray-6-double-lid with disabled:true and documented 1.94° sharp-tip defect reason (keep handler alive)',
  `,{id:\`tray-6-double-lid\`,label:\`Roll-Over Mailer Box\`,shortLabel:\`Mailer / Pizza\`,standardCode:\`FEFCO 0427\`,category:\`trays-mailers\`,supportsCorrugated:!0,filePrefix:\`MailerDoubleWall\`,`,
  `,{id:\`tray-6-double-lid\`,label:\`Roll-Over Mailer Box\`,shortLabel:\`Mailer / Pizza\`,standardCode:\`FEFCO 0427\`,category:\`trays-mailers\`,disabled:!0,disabledReason:\`Mido, 2026-12-24: off the shelf (1.94° sharp-tip defect in four ear corners). Disabled, not deleted — handler stays alive for existing projects.\`,supportsCorrugated:!0,filePrefix:\`MailerDoubleWall\`,`
);

// 12.6c: Verifier conflict reporting summary
patchExact(
  'Section 12.6c (oo): count cut-outline branch findings in no-overlaps metric and summary',
  `summary:We===\`pass\`?\`No cut-cut crossings or collinear differing-style overlaps across \${i.length+a.length} segments.\`:\`Detected \${ce} cut-cut crossing(s) and \${se} collinear differing-style overlap(s).\`,metric:ce+se===0?\`0 conflicts\`:\`\${ce+se} conflict(s)\`,issues:oe}`,
  `summary:We===\`pass\`?\`No cut-cut crossings, collinear differing-style overlaps, or cut branches across \${i.length+a.length} segments.\`:\`Detected \${ce} cut-cut crossing(s), \${se} collinear differing-style overlap(s)\${msBr.length>0?\`, and \${msBr.length} cut-outline branch(es)\`:\`\`}.\`,metric:ce+se+msBr.length===0?\`0 conflicts\`:\`\${ce+se+msBr.length} conflict(s)\`,issues:oe}`
);

// ============================================================================
// SECTION 13: Parametric Corner Notch Options & 12 Fixed EngView Box Templates
// ============================================================================

// 13.1 (gr): Add parametric corner notch, pour-spout, EngView missing params (bufferWallBW, lidWall*, bagShowHoles), & extended template defaults (NO inner window)
patchExact(
  'Section 13.1 (gr): add parametric corner notch, pour spout, bagShowHoles, bufferWallBW, lidWall*, and extended template defaults',
  `gr={boxType:\`crash-lock\`,tuckStyle:\`reverse\`,A:100,B:70,H:150,d:.5,`,
  `gr={boxType:\`crash-lock\`,tuckStyle:\`reverse\`,A:100,B:70,H:150,d:.5,cornerNotchStyle:\`auto\`,cornerNotchAuto:!0,cornerNotchSize:3,cornerNotchAngle:45,showPourSpout:!1,ngonSides:6,ngonDxPT:20.28,ngonEndFlap:0,ngonOtherEndFlap:0,PERF:3,bagShowHoles:!0,bufferWallBW:15,lidWallHAuto:!0,lidWallH:0,lidWallAngle:0,lidWallCurveR:0,`
);

// 13.2 (ct): Register universal options & EngView extended parameter metadata (NO inner window)
patchExact(
  'Section 13.2 (ct): register cornerNotch, pour-spout, bagShowHoles, bufferWallBW, lidWall*, and ngon params in paramMeta',
  `families:[\`25050835\`]}].map(e=>[e.code,e]))`,
  `families:[\`25050835\`]},{kind:\`parameter\`,code:\`cornerNotchSize\`,name:\`Parametric Corner Notch Depth / Radius\`,nameSource:\`ours\`,unit:\`mm\`,group:\`Corner Notches\`,defaultExpr:\`max(2, 3*d+1)\`,defaultValue:3,min:{value:1},max:{value:20},boundSource:\`caliper\`,why:\`Parametric relief notch depth/radius at folding corners for easier folding and zero board-crush.\`,families:[]},{kind:\`parameter\`,code:\`cornerNotchAngle\`,name:\`Parametric Corner Notch Relief Angle\`,nameSource:\`ours\`,unit:\`°\`,group:\`Corner Notches\`,defaultExpr:\`45\`,defaultValue:45,min:{value:20},max:{value:70},boundSource:\`standard\`,why:\`Controls corner relief bevel/V-notch angle (default 45°).\`,families:[]},{kind:\`parameter\`,code:\`bufferWallBW\`,name:\`Buffer Wall Width (BW)\`,nameSource:\`engview\`,unit:\`mm\`,group:\`Buffer Wall\`,defaultExpr:\`15\`,defaultValue:15,min:{value:5},max:{value:120},boundSource:\`engview\`,why:\`Independent EngView Buffer Wall width (BW), decoupled from box height H.\`,families:[\`top-b140200\`,\`top-b140200d\`,\`tray-1-rollover\`,\`tray-2pc-rollover\`]},{kind:\`parameter\`,code:\`lidWallH\`,name:\`Lid Side Wall Height\`,nameSource:\`engview\`,unit:\`mm\`,group:\`Lid Side Walls\`,defaultExpr:\`H\`,defaultValue:0,min:{value:8},max:{value:200},boundSource:\`engview\`,why:\`EngView height control for both hinged lid side walls.\`,families:[\`tray-hinged-slit\`]},{kind:\`parameter\`,code:\`lidWallAngle\`,name:\`Lid Side Wall Taper Angle\`,nameSource:\`engview\`,unit:\`°\`,group:\`Lid Side Walls\`,defaultExpr:\`0\`,defaultValue:0,min:{value:0},max:{value:35},boundSource:\`engview\`,why:\`EngView taper angle for smooth, kink-free lid side walls.\`,families:[\`tray-hinged-slit\`]},{kind:\`parameter\`,code:\`lidWallCurveR\`,name:\`Lid Side Wall Curve Radius\`,nameSource:\`engview\`,unit:\`mm\`,group:\`Lid Side Walls\`,defaultExpr:\`8\`,defaultValue:0,min:{value:0},max:{value:60},boundSource:\`engview\`,why:\`EngView corner curve radius for smooth, kink-free lid side walls.\`,families:[\`tray-hinged-slit\`]},{kind:\`parameter\`,code:\`bagShowHoles\`,name:\`Bag Handle Holes & PW Hem\`,nameSource:\`engview\`,unit:\`bool\`,group:\`Paper Bag\`,defaultExpr:\`true\`,defaultValue:1,min:{value:0},max:{value:1},boundSource:\`standard\`,why:\`Toggles paper bag handle holes and top hem panel PW (turning off removes both holes and PW segment/equation).\`,families:[\`paper-bag\`]},{kind:\`parameter\`,code:\`PERF\`,name:\`Perforation Pitch (ECMA X46 Pour Spout)\`,nameSource:\`engview\`,unit:\`mm\`,group:\`X46\`,defaultExpr:\`3\`,defaultValue:3,min:{value:1.5},max:{value:8},boundSource:\`standard\`,why:\`Cut/tie perforation pitch for ECMA A10.10.04.04.46 side pour-out spout.\`,families:[\`seal-end\`,\`tuck-end\`,\`crash-lock\`,\`snap-lock\`,\`basic\`,\`simple-carton\`]}].map(e=>[e.code,e]))`
);

// 13.3 (dn catalog, bn defaults preservation, ma handler registration): Wire extended templates
patchExact(
  'Section 13.3a (dn): append unique parametric extended templates to template catalog',
  `bagDistAuto:!0,bagDist:100,showThumbNotch:!1,showGlueMarks:!0}}],fn=dn,`,
  `bagDistAuto:!0,bagDist:100,showThumbNotch:!1,showGlueMarks:!0}},...(globalThis.__MSCAD_EXTENDED__?globalThis.__MSCAD_EXTENDED__.NEW_CATALOG_ENTRIES:[])],fn=dn,`
);

patchExact(
  'Section 13.3b (bn): preserve default A/B/H dimensions for all extended templates when switching types',
  `else if(s.id===\`25050835\`)vn(s.id,l.A,l.B,l.H);else{`,
  `else if(s.id===\`25050835\`||(globalThis.__MSCAD_EXTENDED__&&globalThis.__MSCAD_EXTENDED__.NEW_BOX_IDS.includes(s.id)))vn(s.id,l.A,l.B,l.H);else{`
);

patchExact(
  'Section 13.3c (ma): register all extended box handlers on box registry',
  `out.resolved.sharedKnifeX=res.sharedKnifeX}return out});`,
  `out.resolved.sharedKnifeX=res.sharedKnifeX}return out});globalThis.__MSCAD_EXTENDED__&&globalThis.__MSCAD_EXTENDED__.registerAll(ma);`
);

// 13.4 (Lo): Apply optional parametric corner notches (auto = untouched original box), and X46 pour spout post-part-tagging (NO inner window)
patchExact(
  'Section 13.4a (Lo): apply optional parametric corner notch options only when user explicitly selects non-auto style',
  `if(n=ma.dispatch(e.boxType,t,e),n.bounds=wr(n.paths),`,
  `if(n=ma.dispatch(e.boxType,t,e),globalThis.__MSCAD_EXTENDED__&&typeof globalThis.__MSCAD_EXTENDED__.applyParametricCornerNotches===\`function\`&&e.cornerNotchStyle&&e.cornerNotchStyle!==\`auto\`&&globalThis.__MSCAD_EXTENDED__.applyParametricCornerNotches(n.paths,e),n.bounds=wr(n.paths),`
);

patchExact(
  'Section 13.4b (Lo): apply X46 pour spout after part-tagging (inner display window completely removed per §7)',
  `for(let t of e)n.paths[t]={...n.paths[t],feature:o}}}}if(t.lockPairs.length>0)`,
  `for(let t of e)n.paths[t]={...n.paths[t],feature:o}}}}if(globalThis.__MSCAD_EXTENDED__){typeof globalThis.__MSCAD_EXTENDED__.applyUniversalPourSpout===\`function\`&&globalThis.__MSCAD_EXTENDED__.applyUniversalPourSpout(n,e,b5);n.bounds=wr(n.paths)}if(t.lockPairs.length>0)`
);

// 13.6 (Add-ons & Corners UI dock): ECMA X46 Pour Spout (Add-ons) and Corner Notches (Corners) — Display Window & removed-box UI removed
patchExact(
  'Section 13.6 (UI): add X46 Pour Spout (Add-ons) and Corner Notches (Corners)',
  `checked:e.singleKnifeDustSeamAuto!==!1,onChange:e=>n(t=>({...t,singleKnifeDustSeamAuto:e.target.checked})),className:\`rounded border-slate-300 text-sky-600 focus:ring-sky-500\`})]})]})]})]}),(hr||On||Jn)&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`glue\`,`,
  `checked:e.singleKnifeDustSeamAuto!==!1,onChange:e=>n(t=>({...t,singleKnifeDustSeamAuto:e.target.checked})),className:\`rounded border-slate-300 text-sky-600 focus:ring-sky-500\`})]})]})]})]}),[\`seal-end\`,\`tuck-end\`,\`crash-lock\`,\`snap-lock\`,\`basic\`,\`simple-carton\`].includes(e.boxType)&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`addons\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`addons\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-xs font-semibold text-slate-800\`,children:\`Side Pour Spout (X46)\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,checked:!!e.showPourSpout,onChange:ev=>n(t=>({...t,showPourSpout:ev.target.checked})),className:\`rounded border-slate-300 text-sky-600 focus:ring-sky-500\`})]}),e.showPourSpout&&(0,Z.jsx)(\`div\`,{className:\`px-2.5 py-2\`,children:(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsx)(\`span\`,{className:\`block mb-0.5\`,children:\`X46 Perf Pitch (mm)\`}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:.5,min:1.5,max:8,value:e.PERF??3,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(t=>({...t,PERF:Math.max(1.5,Math.min(8,v))}))},className:\`w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono text-slate-800\`})]})})]}),![\`paper-cup\`,\`grid-insert\`,\`paper-bag\`,\`bag-evf93020\`,\`25050835\`].includes(e.boxType)&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`corners\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`corners\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-xs font-semibold text-slate-800\`,children:\`Corner Notches\`}),(0,Z.jsx)(\`button\`,{type:\`button\`,onClick:()=>n(t=>({...t,cornerNotchStyle:\`auto\`,cornerNotchAuto:!0,cornerNotchSize:3,cornerNotchAngle:45})),className:\`px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-100\`,children:\`Reset\`})]}),(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-2 space-y-2\`,children:[(0,Z.jsxs)(\`label\`,{className:\`block text-[11px] font-medium text-slate-700\`,children:[(0,Z.jsx)(\`span\`,{className:\`block mb-1\`,children:\`Notch Style (Folding Relief)\`}),(0,Z.jsxs)(\`select\`,{value:e.cornerNotchStyle||\`auto\`,onChange:ev=>n(t=>({...t,cornerNotchStyle:ev.target.value})),className:\`w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-sky-500 focus:outline-none\`,children:[(0,Z.jsx)(\`option\`,{value:\`auto\`,children:\`Auto (Box Standard)\`}),(0,Z.jsx)(\`option\`,{value:\`v-notch\`,children:\`V-Notch (Relief Cut)\`}),(0,Z.jsx)(\`option\`,{value:\`chamfer\`,children:\`Chamfer (45° Bevel)\`}),(0,Z.jsx)(\`option\`,{value:\`rounded\`,children:\`Rounded (Fillet Relief)\`}),(0,Z.jsx)(\`option\`,{value:\`square\`,children:\`Square Step Cutout\`})]})]}),e.cornerNotchStyle&&e.cornerNotchStyle!==\`auto\`&&(0,Z.jsxs)(Z.Fragment,{children:[(0,Z.jsxs)(\`label\`,{className:\`flex items-center justify-between text-[11px] text-slate-600 cursor-pointer\`,children:[(0,Z.jsx)(\`span\`,{children:\`Auto Size from Caliper (d)\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,checked:e.cornerNotchAuto!==!1,onChange:ev=>n(t=>({...t,cornerNotchAuto:ev.target.checked})),className:\`rounded border-slate-300 text-sky-600 focus:ring-sky-500\`})]}),(0,Z.jsxs)(\`div\`,{className:\`grid grid-cols-2 gap-2\`,children:[(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsx)(\`span\`,{className:\`block mb-0.5\`,children:\`Size (mm)\`}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:.5,min:1,max:20,value:e.cornerNotchAuto!==!1?(globalThis.__MSCAD_EXTENDED__?globalThis.__MSCAD_EXTENDED__.resolveCornerNotch(e).size:3):(e.cornerNotchSize??3),onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(t=>({...t,cornerNotchAuto:!1,cornerNotchSize:Math.max(1,Math.min(20,v))}))},className:\`w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsx)(\`span\`,{className:\`block mb-0.5\`,children:\`Angle (°)\`}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:5,min:20,max:70,value:e.cornerNotchAngle??45,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(t=>({...t,cornerNotchAngle:Math.max(20,Math.min(70,v))}))},className:\`w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono text-slate-800\`})]})]})]})]})]}),(hr||On||Jn)&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`glue\`,`
);

// 13.7 (window.__MSCAD_ENGINE__): Expose extended box library on global engine object
patchExact(
  'Section 13.7 (window.__MSCAD_ENGINE__): expose extended box library & corner notch engine',
  `tray25050835:globalThis.__MSCAD_25050835__,fixes:globalThis.__MSCAD_FIXES__,evd:globalThis.__MSCAD_EVD__});`,
  `tray25050835:globalThis.__MSCAD_25050835__,extended:globalThis.__MSCAD_EXTENDED__,fixes:globalThis.__MSCAD_FIXES__,evd:globalThis.__MSCAD_EVD__});`
);

// ============================================================================
// SECTION 14: Removed per 2.2 (Zero factory die stamp & zero corner registration crosshairs on Montage)
// ============================================================================

// ============================================================================
// SECTION 17: 4-Corner & 6-Corner Glued Corner Relief (3 mm / 4 mm / 3 mm 45° Pocket)
//   - Restores original 4C/6C lid allowances & LG/layer system from app.orig.js
//   - Applies exact 3 mm (flap 45°) / 4 mm (wall 45° to diagonal crease) / 3 mm (90° step)
//     glued corner relief pocket on all 4 corners of 4C (emitFourCornerTray) and all 6
//     glued corners of 6C (Br: 2 lid corners + 4 base corners)
// ============================================================================

// 17.1 (emitFourCornerTray): Exact 3mm / 4mm / 3mm 45° glued corner relief pocket on 4C (tray-4-glued & tray-4-with-lid)
patchExact(
  'Section 17.1 (emitFourCornerTray): apply exact 3mm/4mm/3mm 45° corner relief pocket on 4C glued trays',
  `let g=u&&Wa,_=g?tt:0,v=i+_,y=Math.min(v,r*.5),b=(e,t)=>{let n=e+t*i,o=a?da:0,s=o,c=r-o,l=e+t*o;if(a?(Io.push({type:\`cut\`,segments:_r(\`cut\`,[h(e,r),h(l,c),h(n,c)])}),Io.push({type:\`cut\`,segments:_r(\`cut\`,[h(e,0),h(l,s),h(n,s)])})):(Io.push({type:\`cut\`,segments:[X(\`cut\`,h(e,r),h(n,r-Sa))]}),Io.push({type:\`cut\`,segments:[X(\`cut\`,h(e,0),h(n,Sa))]})),g){let e=a?s:Sa,i=a?c:r-Sa,o=Math.min(5,_*.35,(i-e)*.12),l=n+t*_;Io.push({type:\`crease\`,segments:[X(\`crease\`,h(n,e),h(n,i))]}),Io.push({type:\`cut\`,segments:_r(\`cut\`,[h(n,e),h(l,e+o),h(l,i-o),h(n,i)])})}else{let e=a?s:Sa,t=a?c:r-Sa;Io.push({type:\`cut\`,segments:[X(\`cut\`,h(n,e),h(n,t))]})}Io.push({type:\`crease\`,segments:[X(\`crease\`,h(l,c),h(e+t*y,r-y))]}),Io.push({type:\`crease\`,segments:[X(\`crease\`,h(l,s),h(e+t*y,y))]})};b(0,-1),b(n,1);let x=(n,o,c,l)=>{let u=c+l*i;if(a){let e=Math.min(p,r*.46),t=n+o*e,i=n+o*ba,a=n+o*ga,s=n+o*Math.min(m,e-1.5),d=Math.min(3,Math.max(1,ga*.65)),f=n+o*Math.max(ga+.5,Math.min(m,e-1.5)-d),g=c-l*da;Io.push({type:\`crease\`,segments:[X(\`crease\`,h(n,c),h(n,u))]}),Io.push({type:\`cut\`,segments:_r(\`cut\`,[h(n,u),h(i,u-l*ba),h(t,u-l*Ca),h(t,g)])}),Io.push({type:\`cut\`,segments:_r(\`cut\`,[h(s,g),h(f,c+l*ga),h(a,c+l*ga),h(n,c)])})}else{let a=Math.min(aa,i*.24),d=Math.min(i,r*.48),f=oa===\`taper-15\`?Math.min((i-2*a)*.28,Math.max(0,d-a)*Math.tan(Ot.TRAY_4C_FLAP_TAPER_DEG*Yn)):0,p=c+l*a,m=u-l*a,g=n+o*d,_=n+o*a;Io.push({type:\`crease\`,isGlueHinge:!0,segments:[X(\`crease\`,h(n,c),h(n,u))]}),Io.push({type:\`cut\`,isGlueFlap:!0,feature:\`corner\`,segments:_r(\`cut\`,[h(n,u),h(_,m),h(g,m),h(g,p+l*f),h(_,p),h(n,c)]).map(t=>t.p1.x===t.p2.x&&Math.abs(t.p1.x-(e+n))<1e-9?{...t,feature:\`boundary\`}:t)}),Jo(e+n,e+g,t+m,t+p,t+p+l*f,\`x\`,s)}};`,
  `let g=u&&Wa,_=g?tt:0,v=i+_,y=Math.min(v,r*.5),msS2=Math.SQRT1_2,msSc=Math.min(1,i/10,r/20),msD4=4*msS2*msSc,msD3=3*msS2*msSc,msD7=7*msS2*msSc,msD1=msS2*msSc,b=(e,t)=>{let n=e+t*i,o=a?da:0,s=o,c=r-o,l=e+t*o;if(a?(Io.push({type:\`cut\`,segments:_r(\`cut\`,[h(e,r),h(l,c),h(n,c)])}),Io.push({type:\`cut\`,segments:_r(\`cut\`,[h(e,0),h(l,s),h(n,s)])})):(Io.push({type:\`cut\`,segments:_r(\`cut\`,[h(e,r),h(e+t*msD4,r-msD4),h(e+t*msD7,r-msD1),h(n,r-msD1)])}),Io.push({type:\`cut\`,segments:_r(\`cut\`,[h(e,0),h(e+t*msD4,msD4),h(e+t*msD7,msD1),h(n,msD1)])})),g){let e=a?s:msD1,i=a?c:r-msD1,o=Math.min(5,_*.35,(i-e)*.12),l=n+t*_;Io.push({type:\`crease\`,segments:[X(\`crease\`,h(n,e),h(n,i))]}),Io.push({type:\`cut\`,segments:_r(\`cut\`,[h(n,e),h(l,e+o),h(l,i-o),h(n,i)])})}else{let e=a?s:msD1,t=a?c:r-msD1;Io.push({type:\`cut\`,segments:[X(\`cut\`,h(n,e),h(n,t))]})}Io.push({type:\`crease\`,segments:[X(\`crease\`,a?h(l,c):h(e+t*msD4,r-msD4),h(e+t*y,r-y))]}),Io.push({type:\`crease\`,segments:[X(\`crease\`,a?h(l,s):h(e+t*msD4,msD4),h(e+t*y,y))]})};b(0,-1),b(n,1);let x=(n,o,c,l)=>{let u=c+l*i;if(a){let e=Math.min(p,r*.46),t=n+o*e,i=n+o*ba,a=n+o*ga,s=n+o*Math.min(m,e-1.5),d=Math.min(3,Math.max(1,ga*.65)),f=n+o*Math.max(ga+.5,Math.min(m,e-1.5)-d),g=c-l*da;Io.push({type:\`crease\`,segments:[X(\`crease\`,h(n,c),h(n,u))]}),Io.push({type:\`cut\`,segments:_r(\`cut\`,[h(n,u),h(i,u-l*ba),h(t,u-l*Ca),h(t,g)])}),Io.push({type:\`cut\`,segments:_r(\`cut\`,[h(s,g),h(f,c+l*ga),h(a,c+l*ga),h(n,c)])})}else{let a=Math.min(aa,i*.24),q=msD3,d=Math.min(i,r*.48),f=oa===\`taper-15\`?Math.min((i-a-q)*.28,Math.max(0,d-q)*Math.tan(Ot.TRAY_4C_FLAP_TAPER_DEG*Yn)):0,p=c+l*q,m=u-l*a,g=n+o*d,_=n+o*a,qx=n+o*q;Io.push({type:\`crease\`,isGlueHinge:!0,segments:[X(\`crease\`,h(n,c),h(n,u))]}),Io.push({type:\`cut\`,isGlueFlap:!0,feature:\`corner\`,segments:_r(\`cut\`,[h(n,u),h(_,m),h(g,m),h(g,p+l*f),h(qx,p),h(n,c)]).map(t=>t.p1.x===t.p2.x&&Math.abs(t.p1.x-(e+n))<1e-9?{...t,feature:\`boundary\`}:t)}),Jo(e+n,e+g,t+m,t+p,t+p+l*f,\`x\`,s)}};`
);

// 17.2 (Br — tray-6-glued): Exact 3mm / 4mm / 3mm 45° glued corner relief pocket on ALL 6 glued corners + unified rel6 3.0 mm floor (matching trayHandlers.ts:786)
patchExact(
  'Section 17.2 (Br tray-6-glued): apply exact 3mm/4mm/3mm 45° corner relief pocket + unified rel6 3.0 mm floor on all 6 glued corners',
  `let ie=(e,t)=>{let n=e+t*G,i=c||s?o:b,a=Math.max(4,i-G),l=c?S:b,d=n+t*a,f=e+t*i,p=e+t*l,m=Math.min(g,i*.24,o*.24),h=Math.min(g,a*.24,v*.24),O=_===\`taper-15\`?Math.min((o-2*m)*.28,Math.max(0,i-m)*Math.tan(Ot.TRAY_4C_FLAP_TAPER_DEG*Yn)):0,k=_===\`taper-15\`?Math.min((v-2*h)*.28,Math.max(0,a-h)*Math.tan(Ot.TRAY_4C_FLAP_TAPER_DEG*Yn)):0,A=Math.min(w,a*.35),j=Math.min(w,l*.35),L=Math.min(T,l*.35),z=n+t*h,B=e+t*m,H=e+t*L,K=e+t*C,te=e+t*W,ne=Math.min(3,Math.max(1,C*.65)),re=e+t*Math.max(C+.5,W-ne),ie=j*.5,ae=A*.5;F.push({type:\`crease\`,isGlueHinge:!0,segments:[X(\`crease\`,Y(U[0],n),Y(U[1],n))]}),F.push({type:\`cut\`,isGlueFlap:!0,segments:_r(\`cut\`,[Y(U[0],n),Y(U[0]+h,z),Y(U[0]+h,d),Y(U[1]-h-k,d),Y(U[1]-h,z),Y(U[1],n)])}),I(n,d,U[0]+h,U[1]-h,U[1]-h-k,\`y\`,P),F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[1],n),Y(U[2],n))]});let oe=d,se=Y(U[1]+ae,n+t*ae);F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[1],n),se,Y(U[1],n+t*A),Y(U[1],oe),Y(U[2],oe),Y(U[2],e)])});let ce=Math.min(Math.abs(oe-n),y);if(F.push({type:\`crease\`,segments:[X(\`crease\`,se,Y(U[1]+ce,oe))]}),c){F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[2],e),Y(U[3],e))]});let t=U[3]+x;F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[2],e),Y(U[2]+T,H),Y(U[2]+E,p),Y(t,p)])}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(t,te),Y(U[3]-C,re),Y(U[3]-C,K),Y(U[3],e)])})}else F.push({type:\`crease\`,isGlueHinge:!0,segments:[X(\`crease\`,Y(U[2],e),Y(U[3],e))]}),F.push({type:\`cut\`,isGlueFlap:!0,segments:_r(\`cut\`,[Y(U[2],e),Y(U[2]+m,B),Y(U[2]+m,f),Y(U[3]-m-O,f),Y(U[3]-m,B),Y(U[3],e)])}),I(e,f,U[2]+m,U[3]-m,U[3]-m-O,\`y\`,N);let le=M?r:0,ue=Math.min(i+le,V*.5),de=e+t*ue;if(s)R(U[3],e,1,0,0,t,V,i,x,!1,u,!1,\`trayWallLockCountB\`);else if(c){let n=U[3]+W,r=n+D,i=U[4]-W,a=i-D,o=Math.min(ee,Math.max(.6,D*.35));if(F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[3],e),Y(n,e))]}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(n,e),Y(n+o,e-t*o),Y(r-o,e-t*o),Y(r,e)])}),F.push({type:\`crease\`,segments:[X(\`crease\`,Y(r,e),Y(a,e))]}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(a,e),Y(a+o,e-t*o),Y(i-o,e-t*o),Y(i,e)])}),F.push({type:\`crease\`,segments:[X(\`crease\`,Y(i,e),Y(U[4],e))]}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[3],e),Y(U[3]+x,e+t*x),Y(U[3]+x,f)])}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[4]-x,f),Y(U[4]-x,e+t*x),Y(U[4],e)])}),M){let e=Math.min(5,le*.35,V*.12),n=U[3]+x,r=U[4]-x;F.push({type:\`crease\`,segments:[X(\`crease\`,Y(n,f),Y(r,f))]}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(n,f),Y(n+e,f+t*le),Y(r-e,f+t*le),Y(r,f)])})}else F.push({type:\`cut\`,segments:[X(\`cut\`,Y(U[3]+x,f),Y(U[4]-x,f))]});F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[3]+x,e+t*x),Y(U[3]+ue,de))]}),F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[4]-x,e+t*x),Y(U[4]-ue,de))]})}else{F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[3],e),Y(U[4],e))]});let n=Y(U[3]+ie,e+t*ie),r=Y(U[4]-ie,e+t*ie);if(F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[3],e),n,Y(U[3],e+t*j),Y(U[3],f)])}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[4],f),Y(U[4],e+t*j),r,Y(U[4],e)])}),M){let e=Math.min(5,le*.35,V*.12);F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[3],f),Y(U[4],f))]}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[3],f),Y(U[3]+e,f+t*le),Y(U[4]-e,f+t*le),Y(U[4],f)])})}else F.push({type:\`cut\`,segments:[X(\`cut\`,Y(U[3],f),Y(U[4],f))]});F.push({type:\`crease\`,segments:[X(\`crease\`,n,Y(U[3]+ue,de))]}),F.push({type:\`crease\`,segments:[X(\`crease\`,r,Y(U[4]-ue,de))]})}if(c){F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[4],e),Y(U[5],e))]});let t=U[4]-x;F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[4],e),Y(U[4]+C,K),Y(U[4]+C,re),Y(t,te)])}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(t,p),Y(U[5]-E,p),Y(U[5]-T,H),Y(U[5],e)])})}else F.push({type:\`crease\`,isGlueHinge:!0,segments:[X(\`crease\`,Y(U[4],e),Y(U[5],e))]}),F.push({type:\`cut\`,isGlueFlap:!0,segments:_r(\`cut\`,[Y(U[4],e),Y(U[4]+m,B),Y(U[4]+m+O,f),Y(U[5]-m,f),Y(U[5]-m,B),Y(U[5],e)])}),I(e,f,U[5]-m,U[4]+m,U[4]+m+O,\`y\`,N)};`,
  `let ie=(e,t)=>{let n=e+t*G,i=c||s?o:b,a=Math.max(4,i-G),l=c?S:b,d=n+t*a,f=e+t*i,p=e+t*l,m=(i>=10&&o>=10)?Math.min(g,Math.max(3,Math.min(i*.3,o*.3))):Math.min(g,i*.24,o*.24),h=(a>=10&&v>=10)?Math.min(g,Math.max(3,Math.min(a*.3,v*.3))):Math.min(g,a*.24,v*.24),msS2=Math.SQRT1_2,scL=Math.min(1,a/10,v/10,y/10),d4L=4*msS2*scL,d3L=3*msS2*scL,d7L=7*msS2*scL,d1L=msS2*scL,scB=Math.min(1,i/10,o/10,V/20),d4B=4*msS2*scB,d3B=3*msS2*scB,d7B=7*msS2*scB,d1B=msS2*scB,qB=s?m:d3B,O=_===\`taper-15\`?Math.min((o-m-qB)*.28,Math.max(0,i-qB)*Math.tan(Ot.TRAY_4C_FLAP_TAPER_DEG*Yn)):0,k=_===\`taper-15\`?Math.min((v-h-d3L)*.28,Math.max(0,a-d3L)*Math.tan(Ot.TRAY_4C_FLAP_TAPER_DEG*Yn)):0,L=Math.min(T,l*.35),z=n+t*h,B=e+t*m,qyL=n+t*d3L,qyB=e+t*qB,H=e+t*L,K=e+t*C,te=e+t*W,ne=Math.min(3,Math.max(1,C*.65)),re=e+t*Math.max(C+.5,W-ne);F.push({type:\`crease\`,isGlueHinge:!0,segments:[X(\`crease\`,Y(U[0],n),Y(U[1],n))]}),F.push({type:\`cut\`,isGlueFlap:!0,segments:_r(\`cut\`,[Y(U[0],n),Y(U[0]+h,z),Y(U[0]+h,d),Y(U[1]-d3L-k,d),Y(U[1]-d3L,qyL),Y(U[1],n)])}),I(n,d,U[0]+h,U[1]-d3L,U[1]-d3L-k,\`y\`,P),F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[1],n),Y(U[2],n))]});let oe=d,se=Y(U[1]+d4L,n+t*d4L);F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[1],n),se,Y(U[1]+d1L,n+t*d7L),Y(U[1]+d1L,oe),Y(U[2],oe),Y(U[2],e)])});let ce=Math.min(Math.abs(oe-n),y);if(F.push({type:\`crease\`,segments:[X(\`crease\`,se,Y(U[1]+ce,n+t*ce))]}),c){F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[2],e),Y(U[3],e))]});let t=U[3]+x;F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[2],e),Y(U[2]+T,H),Y(U[2]+E,p),Y(t,p)])}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(t,te),Y(U[3]-C,re),Y(U[3]-C,K),Y(U[3],e)])})}else F.push({type:\`crease\`,isGlueHinge:!0,segments:[X(\`crease\`,Y(U[2],e),Y(U[3],e))]}),F.push({type:\`cut\`,isGlueFlap:!0,segments:_r(\`cut\`,[Y(U[2],e),Y(U[2]+m,B),Y(U[2]+m,f),Y(U[3]-qB-O,f),Y(U[3]-qB,qyB),Y(U[3],e)])}),I(e,f,U[2]+m,U[3]-qB,U[3]-qB-O,\`y\`,N);let le=M?r:0,ue=Math.min(i+le,V*.5),de=e+t*ue;if(s)R(U[3],e,1,0,0,t,V,i,x,!1,u,!1,\`trayWallLockCountB\`);else if(c){let n=U[3]+W,r=n+D,i=U[4]-W,a=i-D,o=Math.min(ee,Math.max(.6,D*.35));if(F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[3],e),Y(n,e))]}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(n,e),Y(n+o,e-t*o),Y(r-o,e-t*o),Y(r,e)])}),F.push({type:\`crease\`,segments:[X(\`crease\`,Y(r,e),Y(a,e))]}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(a,e),Y(a+o,e-t*o),Y(i-o,e-t*o),Y(i,e)])}),F.push({type:\`crease\`,segments:[X(\`crease\`,Y(i,e),Y(U[4],e))]}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[3],e),Y(U[3]+x,e+t*x),Y(U[3]+x,f)])}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[4]-x,f),Y(U[4]-x,e+t*x),Y(U[4],e)])}),M){let e=Math.min(5,le*.35,V*.12),n=U[3]+x,r=U[4]-x;F.push({type:\`crease\`,segments:[X(\`crease\`,Y(n,f),Y(r,f))]}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(n,f),Y(n+e,f+t*le),Y(r-e,f+t*le),Y(r,f)])})}else F.push({type:\`cut\`,segments:[X(\`cut\`,Y(U[3]+x,f),Y(U[4]-x,f))]});F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[3]+x,e+t*x),Y(U[3]+ue,de))]}),F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[4]-x,e+t*x),Y(U[4]-ue,de))]})}else{F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[3],e),Y(U[4],e))]});let n=Y(U[3]+d4B,e+t*d4B),r=Y(U[4]-d4B,e+t*d4B);if(F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[3],e),n,Y(U[3]+d1B,e+t*d7B),Y(U[3]+d1B,f)])}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[4]-d1B,f),Y(U[4]-d1B,e+t*d7B),r,Y(U[4],e)])}),M){let e=Math.min(5,le*.35,V*.12),x0=U[3]+d1B,x1=U[4]-d1B;F.push({type:\`crease\`,segments:[X(\`crease\`,Y(x0,f),Y(x1,f))]}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(x0,f),Y(x0+e,f+t*le),Y(x1-e,f+t*le),Y(x1,f)])})}else F.push({type:\`cut\`,segments:[X(\`cut\`,Y(U[3]+d1B,f),Y(U[4]-d1B,f))]});F.push({type:\`crease\`,segments:[X(\`crease\`,n,Y(U[3]+ue,de))]}),F.push({type:\`crease\`,segments:[X(\`crease\`,r,Y(U[4]-ue,de))]})}if(c){F.push({type:\`crease\`,segments:[X(\`crease\`,Y(U[4],e),Y(U[5],e))]});let t=U[4]-x;F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(U[4],e),Y(U[4]+C,K),Y(U[4]+C,re),Y(t,te)])}),F.push({type:\`cut\`,segments:_r(\`cut\`,[Y(t,p),Y(U[5]-E,p),Y(U[5]-T,H),Y(U[5],e)])})}else F.push({type:\`crease\`,isGlueHinge:!0,segments:[X(\`crease\`,Y(U[4],e),Y(U[5],e))]}),F.push({type:\`cut\`,isGlueFlap:!0,segments:_r(\`cut\`,[Y(U[4],e),Y(U[4]+qB,qyB),Y(U[4]+qB+O,f),Y(U[5]-m,f),Y(U[5]-m,B),Y(U[5],e)])}),I(e,f,U[5]-m,U[4]+qB,U[4]+qB+O,\`y\`,N)};`
);

// 17.3 (UI 4C / 6C Flaps dock): Expose DxT1 (CSW) + approved "7" corner ChL (trayCornerChL) & DxCh (trayCornerDxCh)
patchExact(
  'Section 17.3 (UI 4C/6C Flaps): expose DxT1 corner flap outer bevel and trayCornerChL / trayCornerDxCh controls',
  `children:[(0,Z.jsx)(\`option\`,{value:\`taper-15\`,children:\`Standard (45° Relief + Straight/8.5°)\`}),(0,Z.jsx)(\`option\`,{value:\`square-0\`,children:\`Square (45° Relief + Both 90° Vertical)\`})]})]})`,
  `children:[(0,Z.jsx)(\`option\`,{value:\`taper-15\`,children:\`Standard (45° Relief + Straight/8.5°)\`}),(0,Z.jsx)(\`option\`,{value:\`square-0\`,children:\`Square (45° Relief + Both 90° Vertical)\`})]})]}),(0,Z.jsx)(wS,{code:lt.DxT1,label:\`Flap Corner Taper\`,value:e.CSW??(e.boxType===\`tray-6-glued\`?3:4),min:1,max:15,step:.5,onReset:()=>yn([\`CSW\`]),onValueChange:v=>n(t=>({...t,CSW:J(Math.max(1,v))})),paramKey:\`CSW\`,onAnimate:r}),(0,Z.jsx)(wS,{code:\`ChL\`,label:\`"7" Corner Length (ChL)\`,value:Number(e.trayCornerChL)>0?Number(e.trayCornerChL):4,min:.5,max:15,step:.5,onReset:()=>n(t=>({...t,trayCornerChL:4})),onValueChange:v=>n(t=>({...t,trayCornerChL:J(Math.max(.5,v))})),paramKey:\`trayCornerChL\`,onAnimate:r}),(0,Z.jsx)(wS,{code:\`DxCh\`,label:\`"7" Corner Across (DxCh)\`,value:Number(e.trayCornerDxCh)>0?Number(e.trayCornerDxCh):4,min:.5,max:15,step:.5,onReset:()=>n(t=>({...t,trayCornerDxCh:4})),onValueChange:v=>n(t=>({...t,trayCornerDxCh:J(Math.max(.5,v))})),paramKey:\`trayCornerDxCh\`,onAnimate:r})`
);

// ============================================================================
// SECTION 18: §2 Caliper Model, §3 Arcs/Circles (Paper Bag), §4 Crash-Lock & Glue Marks
// ============================================================================

// 18.1 (§2 & §4): Attach material/flute/grain-aware EngView caliper model + enforce true cut-boundary 3mm glue clearance in Lo()
patchExact(
  'Section 18.1 (Lo): attach EngView caliper model and enforce true cut-boundary 3mm glue-mark clearance',
  `if(globalThis.__MSCAD_EXTENDED__){typeof globalThis.__MSCAD_EXTENDED__.applyUniversalPourSpout===\`function\`&&globalThis.__MSCAD_EXTENDED__.applyUniversalPourSpout(n,e,b5);n.bounds=wr(n.paths)}`,
  `if(globalThis.__MSCAD_EXTENDED__){typeof globalThis.__MSCAD_EXTENDED__.applyUniversalPourSpout===\`function\`&&globalThis.__MSCAD_EXTENDED__.applyUniversalPourSpout(n,e,b5)}if(globalThis.__MSCAD_FIXES__){typeof globalThis.__MSCAD_FIXES__.enforceTrueCutBoundaryGlueClearance===\`function\`&&globalThis.__MSCAD_FIXES__.enforceTrueCutBoundaryGlueClearance(n.paths,3);if(typeof globalThis.__MSCAD_FIXES__.computeEngViewCaliperModel===\`function\`&&n.resolved){n.resolved.caliperModel=globalThis.__MSCAD_FIXES__.computeEngViewCaliperModel(e)}}n.bounds=wr(n.paths);`
);

// 18.2 (§3): Fix full-circle & general arc SVG/PDF rendering (Wg, oh, m9, Ia, Vm) so circles never corrupt/split/vanish
patchExact(
  'Section 18.2a (Wg): route 2D canvas arc SVG builder through full-circle-safe arcSegmentToSvgD',
  `function Wg(e,t){let n=-e.p1.y,r=-e.p2.y,i=t?\`M \${e.p1.x.toFixed(3)} \${n.toFixed(3)} \`:\`\`;if(e.kind===\`line\`)return\`\${i}L \${e.p2.x.toFixed(3)} \${r.toFixed(3)}\`;let a=+!e.ccw,o=e.ccw?e.endAngleDeg-e.startAngleDeg:e.startAngleDeg-e.endAngleDeg;for(;o<0;)o+=360;for(;o>=360;)o-=360;let s=+(o>180);return\`\${i}A \${e.r.toFixed(3)} \${e.r.toFixed(3)} 0 \${s} \${a} \${e.p2.x.toFixed(3)} \${r.toFixed(3)}\`}`,
  `function Wg(e,t){if(globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.arcSegmentToSvgD===\`function\`)return globalThis.__MSCAD_FIXES__.arcSegmentToSvgD(e,t,{ySign:-1,precision:3});let n=-e.p1.y,r=-e.p2.y,i=t?\`M \${e.p1.x.toFixed(3)} \${n.toFixed(3)} \`:\`\`;if(e.kind===\`line\`)return\`\${i}L \${e.p2.x.toFixed(3)} \${r.toFixed(3)}\`;let a=+!e.ccw,o=e.ccw?e.endAngleDeg-e.startAngleDeg:e.startAngleDeg-e.endAngleDeg;for(;o<0;)o+=360;for(;o>=360;)o-=360;let s=+(o>180);return\`\${i}A \${e.r.toFixed(3)} \${e.r.toFixed(3)} 0 \${s} \${a} \${e.p2.x.toFixed(3)} \${r.toFixed(3)}\`}`
);
patchExact(
  'Section 18.2b (oh): route thumbnail/preview arc SVG builder through full-circle-safe arcSegmentToSvgD',
  `function oh(e,t){let n=-e.p1.y,r=-e.p2.y,i=t?\`M \${e.p1.x.toFixed(2)} \${n.toFixed(2)} \`:\`\`;if(e.kind===\`line\`)return\`\${i}L \${e.p2.x.toFixed(2)} \${r.toFixed(2)}\`;let a=+!e.ccw,o=e.ccw?e.endAngleDeg-e.startAngleDeg:e.startAngleDeg-e.endAngleDeg;for(;o<0;)o+=360;for(;o>=360;)o-=360;let s=+(o>180);return\`\${i}A \${e.r.toFixed(2)} \${e.r.toFixed(2)} 0 \${s} \${a} \${e.p2.x.toFixed(2)} \${r.toFixed(2)}\`}`,
  `function oh(e,t){if(globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.arcSegmentToSvgD===\`function\`)return globalThis.__MSCAD_FIXES__.arcSegmentToSvgD(e,t,{ySign:-1,precision:2});let n=-e.p1.y,r=-e.p2.y,i=t?\`M \${e.p1.x.toFixed(2)} \${n.toFixed(2)} \`:\`\`;if(e.kind===\`line\`)return\`\${i}L \${e.p2.x.toFixed(2)} \${r.toFixed(2)}\`;let a=+!e.ccw,o=e.ccw?e.endAngleDeg-e.startAngleDeg:e.startAngleDeg-e.endAngleDeg;for(;o<0;)o+=360;for(;o>=360;)o-=360;let s=+(o>180);return\`\${i}A \${e.r.toFixed(2)} \${e.r.toFixed(2)} 0 \${s} \${a} \${e.p2.x.toFixed(2)} \${r.toFixed(2)}\`}`
);
patchExact(
  'Section 18.2c (m9): route Montage arc SVG builder through full-circle-safe arcSegmentToSvgD',
  `function m9(e,t,n,r,i){let a=e.p1.x-t,o=r-(e.p1.y-n),s=e.p2.x-t,c=r-(e.p2.y-n),l=i?\`M \${a.toFixed(3)} \${o.toFixed(3)} \`:\`\`;if(e.kind===\`line\`)return\`\${l}L \${s.toFixed(3)} \${c.toFixed(3)}\`;let u=+!e.ccw,d=e.ccw?e.endAngleDeg-e.startAngleDeg:e.startAngleDeg-e.endAngleDeg;for(;d<0;)d+=360;let f=+(d>180);return\`\${l}A \${e.r.toFixed(3)} \${e.r.toFixed(3)} 0 \${f} \${u} \${s.toFixed(3)} \${c.toFixed(3)}\`}`,
  `function m9(e,t,n,r,i){if(globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.arcSegmentToSvgD===\`function\`)return globalThis.__MSCAD_FIXES__.arcSegmentToSvgD(e,i,{ox:t,oy:n,yFlipH:r,ySign:-1,precision:3});let a=e.p1.x-t,o=r-(e.p1.y-n),s=e.p2.x-t,c=r-(e.p2.y-n),l=i?\`M \${a.toFixed(3)} \${o.toFixed(3)} \`:\`\`;if(e.kind===\`line\`)return\`\${l}L \${s.toFixed(3)} \${c.toFixed(3)}\`;let u=+!e.ccw,d=e.ccw?e.endAngleDeg-e.startAngleDeg:e.startAngleDeg-e.endAngleDeg;for(;d<0;)d+=360;let f=+(d>180);return\`\${l}A \${e.r.toFixed(3)} \${e.r.toFixed(3)} 0 \${f} \${u} \${s.toFixed(3)} \${c.toFixed(3)}\`}`
);
patchExact(
  'Section 18.2d (Gg path builder): use pathSegmentsToSvgD so disconnected segments emit M cleanly without rogue chords',
  `let n=e.segments.map((e,t)=>Wg(e,t===0)).join(\` \`);return(0,Z.jsx)(\`path\`,{d:n},\`cut-\${t}\`)`,
  `let n=globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.pathSegmentsToSvgD===\`function\`?globalThis.__MSCAD_FIXES__.pathSegmentsToSvgD(e.segments,{ySign:-1,precision:3}):e.segments.map((e,t)=>Wg(e,t===0)).join(\` \`);return(0,Z.jsx)(\`path\`,{d:n},\`cut-\${t}\`)`
);
patchExact(
  'Section 18.2e (Ia): use 0.05mm endpoint continuity tolerance so circular arc pairs never split apart',
  `function Ia(e,t=.01){`,
  `function Ia(e,t=.05){`
);
patchExact(
  'Section 18.2f (Vm): preserve exact 360-degree full circles in 1-Up & Montage PDF Bezier export',
  `if(e.ccw)for(;a<=0;)a+=Math.PI*2;else for(;a>=0;)a-=Math.PI*2;`,
  `if(Math.abs(e.endAngleDeg-e.startAngleDeg)>=359.5){a=e.ccw?Math.PI*2:-Math.PI*2}else{if(e.ccw){while(a<=0)a+=Math.PI*2}else{while(a>=0)a-=Math.PI*2}}`,
  { all: true }
);

// 18.3 (§4): Shorten Crash-Lock heel glue marks by an additional 1.0 mm (0.5 mm inset per end)
patchExact(
  'Section 18.3 (as): shorten Crash-Lock heel glue marks by an additional 1.0 mm (0.5 mm each end)',
  `for(let e of K)Io.push({type:\`glueMark\`,segments:[X(\`glueMark\`,Y(e.p0[0],e.p0[1]),Y(e.p1[0],e.p1[1]))]});`,
  `for(let e of K){let clen=Math.hypot(e.p1[0]-e.p0[0],e.p1[1]-e.p0[1]),trim=clen>3.5?.5:Math.max(0,(clen-2.5)*.5),ux=clen>1e-6?(e.p1[0]-e.p0[0])/clen:0,uy=clen>1e-6?(e.p1[1]-e.p0[1])/clen:0;Io.push({type:\`glueMark\`,segments:[X(\`glueMark\`,Y(e.p0[0]+ux*trim,e.p0[1]+uy*trim),Y(e.p1[0]-ux*trim,e.p1[1]-uy*trim))]});}`
);

// 18.4 (§6): Angle glue-flap glue marks to 65° (within 60°–70°) so Crash-Lock, Tuck-End, and similar boxes have sloped marks filling the glue flap cleanly (3 mm true cut-boundary inset)
patchExact(
  'Section 18.4 (Yo): angle glue-flap glue marks to 65 deg (60-70 deg) to slope and fill glue flap cleanly',
  `r=e?[45,50,55,60,65,70,75,80,85]:[45,35,25,15,0],i=e?[1]:k;for(let s of t){O=x*s;for(let t=0;t<r.length;t++){let s=r[t],l=s*Yn,u=Math.cos(l),d=Math.sin(l),f=-y*u+h*d,p=-b*u+g*d;for(let t=0;t<i.length;t++){let r=S*i[t],l=e?3:Math.min(13.5,Math.max(3.6,r/Math.max(.5,u)));`,
  `r=[65,60,70,55,45],i=e?[1]:k;for(let s of t){O=x*s;for(let t=0;t<r.length;t++){let s=r[t],l=s*Yn,u=Math.cos(l),d=Math.sin(l),f=-y*u+h*d,p=-b*u+g*d;for(let t=0;t<i.length;t++){let r=S*i[t],l=e?3.6:Math.min(18,Math.max(4,r/Math.max(.35,u)));`
);

// 18.5 (§4): Remove stray orange guide/artifact lines (#EA580C / #D97706) from the 2D drawing
patchExact(
  'Section 18.5 (Gg): remove stray orange angle guide lines from Crash-Lock 2D canvas drawing',
  `t.boxType===\`crash-lock\`&&e.panels.length>=2&&(()=>{var n,r,i,a;let o=e.panels[0],s=e.panels[1],c=Math.max(24,Math.min(70,t.B*.65)),l=((n=t.CLPA)==null?87:n)*Math.PI/180,u=((r=t.CLFA)==null?70:r)*Math.PI/180,d=o.x0+c*Math.cos(l),f=c*Math.sin(l),p=s.x0+c*Math.cos(u),m=c*Math.sin(u);return(0,Z.jsxs)(\`g\`,{children:[(0,Z.jsx)(\`line\`,{x1:o.x0,y1:0,x2:d,y2:f,stroke:\`#EA580C\`,strokeWidth:1.35*wt,strokeDasharray:\`\${4*wt} \${2*wt}\`}),(0,Z.jsx)(\`text\`,{x:d+3*wt,y:f,fill:\`#EA580C\`,fontSize:8.5*wt,fontFamily:\`JetBrains Mono, monospace\`,fontWeight:\`700\`,children:\`Main \${((i=t.CLPA)==null?87:i).toFixed(0)}° (85–89°)\`}),(0,Z.jsx)(\`line\`,{x1:s.x0,y1:0,x2:p,y2:m,stroke:\`#D97706\`,strokeWidth:1.35*wt,strokeDasharray:\`\${4*wt} \${2*wt}\`}),(0,Z.jsx)(\`text\`,{x:p+3*wt,y:m,fill:\`#D97706\`,fontSize:8.5*wt,fontFamily:\`JetBrains Mono, monospace\`,fontWeight:\`700\`,children:\`Side \${((a=t.CLFA)==null?70:a).toFixed(0)}° (65–75°)\`})]})})()`,
  `null`
);

// ============================================================================
// SECTION 19: §5 DS Dock Grouping (Base/Corners/Add-ons), Duplicate Removal, Bag Icon Hygiene
// ============================================================================

// 19.1 (DS wt): Map Base, Corners, and Add-ons (placing Locks inside Add-ons with English naming)
patchExact(
  'Section 19.1 (DS wt): map base, corners, and addons (containing Locks) cleanly',
  `wt=e=>Ct||o===e||o===\`package\`&&ln,`,
  `wt=e=>Ct||o===e||(o===\`addons\`&&e===\`locks\`)||(o===\`corners\`&&e===\`corners\`)||(o===\`base\`&&e===\`base\`)||o===\`package\`&&ln,`
);

// 19.2 (DS Crash Lock card): Assign Crash Lock base card to data-dock-group:"base" so Base toolbar icon controls base structure
patchExact(
  'Section 19.2 (DS): move Crash Lock structural card to Base toolbar group (Locks remain inside Add-ons)',
  `rr&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`locks\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`locks\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-xs font-semibold text-slate-800\`,children:\`Crash Lock\`})`,
  `rr&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`base\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`base\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-xs font-semibold text-slate-800\`,children:\`Crash-Lock Base\`})`
);

// 19.3 (DS): Remove duplicate Package Type selector inside Dimensions panel (1. Library in toolbar is the single entry point)
patchExact(
  'Section 19.3 (DS): remove duplicate type-picker-toggle selector from Dimensions panel (Library is single entry point)',
  `(0,Z.jsxs)(\`button\`,{type:\`button\`,"data-testid":\`type-picker-toggle\`,onMouseEnter:e=>gn({x:e.clientX,y:e.clientY}),onMouseMove:e=>gn({x:e.clientX,y:e.clientY}),onMouseLeave:()=>gn(null),onClick:()=>f==null?void 0:f(),"aria-expanded":d,"aria-label":\`Open the package-type list\`,className:\`flex items-center gap-1.5 min-w-0 rounded px-1 py-0.5 -mx-1 hover:bg-slate-100\`,children:[(0,Z.jsx)(\`h2\`,{className:` + '`text-[11px] font-semibold uppercase tracking-wider text-slate-600`' + `,children:` + '`Package Type`' + `}),(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-medium text-slate-800 truncate\`,"data-testid":\`type-picker-current\`,children:(()=>{var t,n,r;let i=e.evfModel?Cn(e.evfModel):null;if(i)return(t=i.label)==null?e.evfModel:t;let a=pn[mn(e.boxType)];return(n=(r=a==null?void 0:a.label)==null?a==null?void 0:a.name:r)==null?e.boxType:n})()}),d?(0,Z.jsx)(G,{className:\`w-3 h-3 text-slate-500\`}):(0,Z.jsx)(te,{className:\`w-3 h-3 text-slate-500\`})]})`,
  `(0,Z.jsxs)(\`div\`,{className:\`flex items-center gap-1.5 min-w-0\`,"data-testid":\`active-template-badge\`,children:[(0,Z.jsx)(\`h2\`,{className:\`text-[11px] font-semibold uppercase tracking-wider text-slate-500\`,children:\`Active\`}),(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-semibold text-slate-800 truncate\`,"data-testid":\`type-picker-current\`,children:(()=>{var t,n,r;let i=e.evfModel?Cn(e.evfModel):null;if(i)return(t=i.label)==null?e.evfModel:t;let a=pn[mn(e.boxType)];return(n=(r=a==null?void 0:a.label)==null?a==null?void 0:a.name:r)==null?e.boxType:n})()})]})`
);

// 19.4 (OS): Clean paper-bag dock visibility so irrelevant Tuck end / Add-ons / Locks never show on bags
patchExact(
  'Section 19.4 (OS): clear irrelevant tuckend and locks groups on paper-bag',
  `locks:[\`PW\`,\`PW1\`,\`switch:PW1 = C + 10 Auto\`,\`GL\`,\`switch:GL = C / 3 Auto\`,\`bagCR\`,\`bagOS\`,\`bagDist\`,\`switch:bagDist = A / 3 Auto\`,\`switch:Glue Marks on GL Seam\`],package:[\`A\`,\`B\`,\`H\`],tuckend:[\`PW\`,\`PW1\`,\`switch:PW1 = C + 10 Auto\`,\`GL\`,\`switch:GL = C / 3 Auto\`,\`bagCR\`,\`bagOS\`,\`bagDist\`,\`switch:bagDist = A / 3 Auto\`,\`switch:Glue Marks on GL Seam\`]}`,
  `locks:[],package:[\`A\`,\`B\`,\`H\`],tuckend:[]}`
);

// ============================================================================
// SECTION 20: §7 Missing Params & Window Removal, §8 Bag Consolidation, §9 Dim Clarity
// ============================================================================

// 20.1 (§7): Completely remove inner display window (Ir, Lr, and DS windowCut UI)
patchExact(
  'Section 20.1a (Ir): neutralize inner window cutter completely',
  `function Ir(e,t,n,r,i,a){let o=n.w-2*a,s=n.h-2*a;`,
  `function Ir(){return!1}function _Ir_removed(e,t,n,r,i,a){let o=n.w-2*a,s=n.h-2*a;`
);
patchExact(
  'Section 20.1b (Lr): neutralize inner window warning completely',
  `function Lr(e,t){var n,r;let i=Number((n=e.windowW)==null?0:n),`,
  `function Lr(){return}function _Lr_removed(e,t){var n,r;let i=Number((n=e.windowW)==null?0:n),`
);
patchExact(
  'Section 20.1c (DS): completely remove inner windowCut UI controls',
  `(e.boxType===\`tray-4-glued\`||e.boxType===\`tray-4-with-lid\`)&&(0,Z.jsxs)(\`div\`,{className:\`mt-1 space-y-1 border-t border-slate-200 pt-1\`,children:[(0,Z.jsx)(Z.Fragment,{}),e.windowCut&&`,
  `!1&&(e.boxType===\`tray-4-glued\`||e.boxType===\`tray-4-with-lid\`)&&(0,Z.jsxs)(\`div\`,{className:\`mt-1 space-y-1 border-t border-slate-200 pt-1\`,children:[(0,Z.jsx)(Z.Fragment,{}),e.windowCut&&`
);

// 20.2a: Kept bag-evf93020 active as separate family from paper-bag (Merge 3.6)

// 20.2b (§8 & §3): paper-bag (Pr) with bagShowHoles toggle (default enabled; off removes holes AND PW top hem & PW dim/equation) + closed full circles
patchExact(
  'Section 20.2b (Pr): bagShowHoles toggle strips handle holes AND PW hem/crease/notch when disabled, and marks handle circles closed',
  `x=s>12?Math.max(6,s-1):s,S=[0,d,d+r,d+r+s,d+r+2*s,d+2*r+2*s,d+2*r+3*s,d+2*r+3*s+x],C=-u,w=a+l,`,
  `msBagHoles=t.bagShowHoles!==!1,msEffPW=msBagHoles?l:0,x=s>12?Math.max(6,s-1):s,S=[0,d,d+r,d+r+s,d+r+2*s,d+2*r+2*s,d+2*r+3*s,d+2*r+3*s+x],C=-u,w=a+msEffPW,`
);
patchExact(
  'Section 20.2c (Pr): skip top hem crease and PW notch when bagShowHoles is disabled',
  `v(S[1],S[2],w,l*.45),y([Y(S[1],0),Y(S[1],a),Y(S[0],a),Y(S[0],0)],Y(S[1],0),Y(S[1],a),t.showGlueMarks,Dt.GLUE_FLAP_MAX_MARKS_BAG+2);for(let e=1;e<=O;e++)h.push({type:\`crease\`,isGlueHinge:e===1,segments:[X(\`crease\`,Y(S[e],C),Y(S[e],w))]});h.push({type:\`crease\`,segments:[X(\`crease\`,Y(S[0],a),Y(S[D],a))]}),`,
  `msBagHoles?v(S[1],S[2],w,msEffPW*.45):h.push({type:\`cut\`,segments:[X(\`cut\`,Y(S[1],w),Y(S[2],w))]}),y([Y(S[1],0),Y(S[1],a),Y(S[0],a),Y(S[0],0)],Y(S[1],0),Y(S[1],a),t.showGlueMarks,Dt.GLUE_FLAP_MAX_MARKS_BAG+2);for(let e=1;e<=O;e++)h.push({type:\`crease\`,isGlueHinge:e===1,segments:[X(\`crease\`,Y(S[e],C),Y(S[e],w))]});msBagHoles&&h.push({type:\`crease\`,segments:[X(\`crease\`,Y(S[0],a),Y(S[D],a))]}),`
);
patchExact(
  'Section 20.2d (Pr): emit intact closed full-circle handle holes only when bagShowHoles is enabled',
  `let L=(e,t,n)=>{let r=Y(e+n,t),i=Y(e-n,t);h.push({type:\`cut\`,segments:[{kind:` + '`arc`' + `,type:\`cut\`,cx:e,cy:t,r:n,startAngleDeg:0,endAngleDeg:180,ccw:!0,p1:r,p2:i},{kind:\`arc\`,type:\`cut\`,cx:e,cy:t,r:n,startAngleDeg:180,endAngleDeg:360,ccw:!0,p1:i,p2:r}]})},R=m+f,z=[(S[1]+S[2])*.5-p*.5,(S[1]+S[2])*.5+p*.5,...E?[]:[(S[4]+S[5])*.5-p*.5,(S[4]+S[5])*.5+p*.5]];for(let e of z)L(e,a+R,f),a-R>s+f&&L(e,a-R,f);`,
  `let L=(e,t,n)=>{let r=Y(e+n,t),i=Y(e-n,t);h.push({type:\`cut\`,closed:!0,feature:\`handle-hole\`,segments:[{kind:\`arc\`,type:\`cut\`,cx:e,cy:t,r:n,startAngleDeg:0,endAngleDeg:180,ccw:!0,p1:r,p2:i},{kind:\`arc\`,type:\`cut\`,cx:e,cy:t,r:n,startAngleDeg:180,endAngleDeg:360,ccw:!0,p1:i,p2:r}]})},R=m+f,z=[(S[1]+S[2])*.5-p*.5,(S[1]+S[2])*.5+p*.5,...E?[]:[(S[4]+S[5])*.5-p*.5,(S[4]+S[5])*.5+p*.5]];if(msBagHoles){for(let e of z)L(e,a+R,f),a-R>s+f&&L(e,a-R,f)}`
);
patchExact(
  'Section 20.2e (Pr): omit PW dimension line/equation when bagShowHoles is disabled',
  `{p1:Y(S[3]+s*.5,a),p2:Y(S[3]+s*.5,w),offset:0,orientation:\`vertical\`,textOrientation:l>=24?\`vertical\`:\`horizontal\`,label:\`(PW) \${Number(l.toFixed(2))} mm\`},`,
  `...(msBagHoles?[{p1:Y(S[3]+s*.5,a),p2:Y(S[3]+s*.5,w),offset:0,orientation:\`vertical\`,textOrientation:msEffPW>=24?\`vertical\`:\`horizontal\`,label:\`(PW) \${Number(msEffPW.toFixed(2))} mm\`}]:[]),`
);

// 20.2f: Kept tri-tray-lid active in catalog (Merge 2.2)

// 20.3c (DS): Add independent Buffer Wall (BW) input right under H for buffer-wall & rollover tray boxes
patchExact(
  'Section 20.3c (DS): add independent Buffer Wall (BW) input right under H for buffer-wall & rollover tray boxes',
  `Bn&&(0,Z.jsx)(\`p\`,{className:\`text-[10px] leading-snug text-slate-500 -mt-0.5\`,`,
  `[\`top-b140200\`,\`top-b140200d\`,\`tray-1-rollover\`,\`tray-2pc-rollover\`].includes(e.boxType)&&(0,Z.jsx)(wS,{code:\`BW\`,label:\`Buffer Wall (Independent)\`,value:e.bufferWallBW??15,min:5,max:120,step:.5,onReset:()=>n(t=>({...t,bufferWallBW:15})),onValueChange:v=>n(t=>({...t,bufferWallBW:Math.max(5,Math.min(120,Number(v)||15))})),isAnimating:i===\`BW\`,onAnimate:r}),Bn&&(0,Z.jsx)(\`p\`,{className:\`text-[10px] leading-snug text-slate-500 -mt-0.5\`,`
);

// 20.3e (DS): Restore full direct control over TEH (no silent clamping floor/ceiling lock)
patchExact(
  'Section 20.3e (DS): restore full user control over TEH (remove overly restrictive tuckEndHeight clamp)',
  `label:\`Tuck Height\`,value:e.TEH,min:5,bound:ES(en(ut.tuckEndHeight,e),St(\`TEH\`)),step:.5,isAnimating:i===\`TEH\`,onAnimate:r,onValueChange:e=>Tn(\`TEH\`,e)`,
  `label:\`Tuck Height\`,value:e.TEH,min:5,max:Math.max(120,e.B*1.5),step:.5,isAnimating:i===\`TEH\`,onAnimate:r,onValueChange:v=>n(t=>({...t,TEH:Math.max(5,Number(v)||5)}))`
);

// 20.5 (§3): Clean PDF Export — remove unnecessary top-left (usedParams) and bottom-left (Die specification Marbach S1/S3) metadata blocks
patchExact(
  'Section 20.5a (Um): remove bottom-left Die specification (Marbach S1/S3) block from PDF export',
  `if(s>0){let e=[\`Die specification (Marbach S1/S3)\`,\`Cutting knife: 23.80 mm\`,\`Creasing rule: 2 pt = 0.71 mm, height 23.20 mm\`,\`Rail channel width: 0.80 - 6.00 mm\`,\`Die board: 18 mm plywood, 13-ply beech\`];e.forEach((t,n)=>{let r=6+(e.length-1-n)*8,i=t.replace(/\\\\/g,\`\\\\\\\\\`).replace(/\\(/g,\`\\\\(\`).replace(/\\)/g,\`\\\\)\`);f.push(\`BT /F1 6.5 Tf 1 0 0 1 6 \${r.toFixed(2)} Tm (\${i}) Tj ET\`)})}`,
  ``
);
patchExact(
  'Section 20.5b (Um): remove top-left usedParams metadata list from PDF export',
  `{var _;let t=(_=e.resolved.usedParams)==null?{}:_,n=Object.entries(t).filter(([,e])=>typeof e==\`number\`&&Number.isFinite(e)).slice(0,18),r=l-6;for(let[e,t]of n){let n=dm[e],i=(n==null?void 0:n.unit)===\`°\`||/angle|deg/i.test(e)?\`deg\`:\`mm\`,a=zm(\`\${e===\`d\`?\`d()\`:e} \${n?n.name:\`\${e} (our name)\`} = \${Number(t.toFixed(2))} \${i}\`);f.push(\`BT /F1 4.2 Tf 1 0 0 1 4 \${Bm(r)} Tm (\${a}) Tj ET\`),r-=5.2}}`,
  ``
);

// 20.6 (§9): Remove JSON export and DXF export buttons from header toolbar (keep PDF & .mscad Save/Open)
patchExact(
  'Section 20.6a (Header): remove JSON export button',
  `,(0,Z.jsxs)(\`button\`,{type:\`button\`,onClick:nt,"aria-label":\`Download project JSON\`,title:\`Download project as JSON: the same content as the .mscad save, with a .json name\`,className:\`\${en} text-slate-700 bg-white border-slate-200 hover:bg-slate-100\`,"data-testid":\`save-project-json\`,children:[(0,Z.jsx)(q,{className:\`w-3.5 h-3.5\`}),(0,Z.jsx)(\`span\`,{children:\`JSON\`})]})`,
  ``
);
patchExact(
  'Section 20.6b (Header): remove DXF export button',
  `,(0,Z.jsxs)(\`button\`,{type:\`button\`,onClick:Ft(Xt),"aria-label":\`Export DXF\`,title:Et?\`Export DXF: this build is stopped, and clicking says why\`:\`Export DXF: cut, crease, perforation and glue marks on separate layers, millimetres, for EngView or any CAD\`,className:\`\${en} text-slate-700 bg-white border-slate-200 hover:bg-slate-100\`,children:[(0,Z.jsx)(q,{className:\`w-3.5 h-3.5\`}),(0,Z.jsx)(\`span\`,{children:\`DXF\`})]})`,
  ``
);

// 20.7c (Lo): Honor manual 6-Corner TPH override cleanly without changing base H
patchExact(
  'Section 20.7c (Lo): honor manual 6-Corner TPH override cleanly without changing base H',
  `sa=Wr?Math.max(6,ht-Vi):Math.max(8,ht),`,
  `sa=(e.TPHAuto===!1&&typeof e.TPH==\`number\`&&e.TPH>=6)?Math.min(ht,e.TPH):Wr?Math.max(6,ht-Vi):Math.max(8,ht),`
);

// ============================================================================
// SECTION 21: §11 Montage Offsets (0 / -3 / +3), EXT=0 Interlocking, Multi-Carton 3mm Nudges & Overlap Highlighting
// ============================================================================

// 21.1 (S7): Smooth -3 / 0 / +3, single-carton manual nudges, zero-gap EXT=0 Crash-Lock interlocking, and exact overlapRegions
patchExact(
  'Section 21.1a0 (S7): alias outer config and sheet dimensions before inner loops can shadow r/i/l',
  `function S7(e,t,n,r,i,a,o,s,c,l,u,d,f,p){var m,h,g,_;`,
  `function S7(e,t,n,r,i,a,o,s,c,l,u,d,f,p){var m,h,g,_;let msCfg=l,msSheetW=r,msSheetH=i;`
);
patchExact(
  'Section 21.1a (S7): preserve exact flapOffsetMM / flapOffsetXMM values without destructive snapping',
  `ne=e=>{if(!Number.isFinite(e))return 0;let t=Math.round(e*10)/10;return t<=0?t:t<1.5?0:3},re=ne(K),ie=ne(te),`,
  `ne=e=>{if(!Number.isFinite(e))return 0;return Math.round(e*10)/10},re=ne(K),ie=ne(te),`
);
patchExact(
  'Section 21.1b (S7): route placement offsets & single-carton manual nudges (marking manual:true, bounded cleanly to sheet)',
  `let u=t.placements.filter(e=>e.col<c&&e.row<l).map(e=>({...e,x:e.x+e.col*ie,y:e.y+e.row*re}));if(u.length===0){de.splice(e,1);continue}let f=Math.min(...u.map(e=>e.x)),m=Math.max(...u.map(e=>e.x+e.width)),h=Math.min(...u.map(e=>e.y)),g=Math.max(...u.map(e=>e.y+e.height));if(!p&&(m-f>D+.1||g-h>O+.1)){de.splice(e,1);continue}let _=(i+a)/2-(f+m)/2,v=(o+s)/2-(h+g)/2;u=u.map((e,t)=>({...e,index:t,x:$(e.x+_),y:$(e.y+v)})),`,
  `let msSB={minX:y,maxX:Math.min(msSheetW,C)-b,minY:S,maxY:Math.min(msSheetH,w)-x},msAdj=globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.applyMontageOffsetsAndSingleNudge===\`function\`?globalThis.__MSCAD_FIXES__.applyMontageOffsetsAndSingleNudge(t.placements.filter(e=>e.col<c&&e.row<l),{offsetX:ie,offsetY:re,baseGutterMM:oe,sheetBounds:msSB}):null;let u=msAdj?msAdj.placements:t.placements.filter(e=>e.col<c&&e.row<l).map(e=>({...e,x:e.x+e.col*ie,y:e.y+e.row*re}));if(u.length===0){de.splice(e,1);continue}let f=Math.min(...u.map(e=>e.x)),m=Math.max(...u.map(e=>e.x+e.width)),h=Math.min(...u.map(e=>e.y)),g=Math.max(...u.map(e=>e.y+e.height));if(!p&&ie>0&&re>0&&(m-f>D+.5||g-h>O+.5)){let scaleFit=!1;if(scaleFit){de.splice(e,1);continue}}let _=(i+a)/2-(f+m)/2,v=(o+s)/2-(h+g)/2;u=u.map((e,t)=>{let nx=e.x+_,ny=e.y+v,cn=msCfg&&msCfg.cartonNudges&&msCfg.cartonNudges[t],isMan=!!(cn&&((Number(cn.dx)||0)!==0||(Number(cn.dy)||0)!==0));if(isMan){nx=Math.max(0,Math.min(msSheetW-e.width,nx+(Number(cn.dx)||0)));ny=Math.max(0,Math.min(msSheetH-e.height,ny+(Number(cn.dy)||0)))}return{...e,index:t,x:$(nx),y:$(ny),manual:isMan,nudgeDx:isMan?Number(cn.dx)||0:0,nudgeDy:isMan?Number(cn.dy)||0:0}}),`
);
patchExact(
  'Section 21.1c (S7): also apply single-carton manual nudges even when global ie/re offsets are 0',
  `if(ie!==0||re!==0){`,
  `if(ie!==0||re!==0||(msCfg&&msCfg.cartonNudges&&Object.keys(msCfg.cartonNudges).length>0)){`
);
patchExact(
  'Section 21.1d (S7): interlock Crash-Lock EXT=0 (even with SNT>0) cleanly without false overlap error, and compute exact overlapRegions',
  `knifeState:we.knifeLevel===\`overlap\`?\`overlap\`:le(Ie,we.useCenterCompanion?d==null?null:d:null,!0),knifeWarning:we.knifeLevel?{level:we.knifeLevel,message:(we.knifeLevel===\`overlap\`?\`Knife lines overlap\`:\`Knives are between 0 and 3 mm apart (allowed: exactly 0 or at least 3 mm)\`)+\` (\${[re===0?\`\`:` + '`Up/Down ${re>0?`+`:``}${re} mm`' + `,ie===0?\`\`:` + '`Left/Right ${ie>0?`+`:``}${ie} mm`' + `].filter(Boolean).join(\`, \`)}). Applied as requested; set the offset back to 0 to clear.\`}:void 0,placements:Ie`,
  `...(()=>{let msHasNudge=!!(msCfg&&msCfg.cartonNudges&&Object.values(msCfg.cartonNudges).some(v=>v&&((Number(v.dx)||0)!==0||(Number(v.dy)||0)!==0))),msCLZero=!!(globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.isCrashLockZeroExtInterlock===\`function\`&&globalThis.__MSCAD_FIXES__.isCrashLockZeroExtInterlock(s)&&ie===0&&re===0&&!msHasNudge),msBaseState=we.knifeLevel===\`overlap\`?\`overlap\`:le(Ie,we.useCenterCompanion?d==null?null:d:null,!0),msOvRegs=globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.computeMontageOverlapRegions===\`function\`?globalThis.__MSCAD_FIXES__.computeMontageOverlapRegions(Ie,{params:s,knifeOverlapFlag:msBaseState===\`overlap\`&&!msCLZero,hasNegativeOffset:ie<0||re<0}):[],msFinalState=msCLZero?\`ok\`:(msOvRegs.length>0?\`overlap\`:msBaseState),msWarn=msCLZero?void 0:(msOvRegs.length>0?{level:\`overlap\`,message:\`Knife lines overlap in \${msOvRegs.length} region\${msOvRegs.length>1?\`s\`:\`\`}\`}:we.knifeLevel?{level:we.knifeLevel,message:(we.knifeLevel===\`overlap\`?\`Knife lines overlap\`:\`Knives are between 0 and 3 mm apart (allowed: exactly 0 or at least 3 mm)\`)+\` (\${[re===0?\`\`:\`Up/Down \${re>0?\`+\`:\`\`}\${re} mm\`,ie===0?\`\`:\`Left/Right \${ie>0?\`+\`:\`\`}\${ie} mm\`].filter(Boolean).join(\`, \`)}). Applied as requested; set the offset back to 0 to clear.\`}:void 0);return{knifeState:msFinalState,knifeWarning:msWarn,overlapRegions:msOvRegs,interlockZeroExt:msCLZero,placements:Ie}})()`
);

// 21.2 (Montage UI v9): Multi-carton selection pills (#1 #2 #3...), 3 mm default manual nudge, MANUAL badge, and red overlap region highlights
patchExact(
  'Section 21.2a (v9 state): add selectedCartonIdx and single-carton manual nudge handler',
  `let[y,b]=p9(),`,
  `let[y,b]=p9(),msCfgRef=n,msSetCfg=r,msSelIdx=typeof n.selectedCartonIdx==\`number\`?n.selectedCartonIdx:0,msNudgeSingle=(dx,dy)=>{r(prev=>{let cur=(prev.cartonNudges&&prev.cartonNudges[msSelIdx])||{dx:0,dy:0};return{...prev,selectedCartonIdx:msSelIdx,cartonNudges:{...(prev.cartonNudges||{}),[msSelIdx]:{dx:Number((cur.dx+dx).toFixed(2)),dy:Number((cur.dy+dy).toFixed(2))}}}})},`
);
patchExact(
  'Section 21.2b (v9 Up/Down & Left/Right): un-invert controls, add -3/0/+3 presets, multi-carton selector pills (#1 #2 #3...) & 3 mm default single-carton nudge pad',
  `title:\`Nudge pieces up/down closer together (any negative value - completely free, the program never clamps, blocks or auto-fixes it) or to the fixed +3 mm state. 0 = touching.\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-medium text-slate-600\`,children:\`Up/Down:\`}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:.5,value:typeof n.flapOffsetMM==\`number\`?n.flapOffsetMM:n.flapGap3mm?3:0,onChange:e=>{let t=parseFloat(e.target.value);r(e=>{let n=Number.isFinite(t)?t:0,r=n<=0?Math.round(n*10)/10:n<1.5?0:3;return{...e,flapOffsetMM:r,flapGap3mm:r===3}})},className:\`w-16 px-1 py-0.5 text-right font-mono text-[11px] bg-white border border-slate-200 rounded\`})]}),(0,Z.jsxs)(\`div\`,{className:\`flex items-center gap-1 border rounded-lg px-2 py-0.5 \${P&&((m=n.flapOffsetXMM)==null?0:m)!==0?P.level===\`overlap\`?\`bg-rose-50 border-rose-400\`:\`bg-amber-50 border-amber-400\`:\`bg-slate-50 border-slate-200\`}\`,title:\`Nudge pieces left/right closer together (any negative value - completely free, the program never clamps, blocks or auto-fixes it) or to the fixed +3 mm state. 0 = touching.\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-medium text-slate-600\`,children:\`Left/Right:\`}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:.5,value:typeof n.flapOffsetXMM==\`number\`?n.flapOffsetXMM:0,onChange:e=>{let t=parseFloat(e.target.value);r(e=>{let n=Number.isFinite(t)?t:0,r=n<=0?Math.round(n*10)/10:n<1.5?0:3;return{...e,flapOffsetXMM:r}})},className:\`w-16 px-1 py-0.5 text-right font-mono text-[11px] bg-white border border-slate-200 rounded\`})]})`,
  `title:\`Vertical nesting offset: -3 mm shifts into open space only (no collision), 0 = interlocked contact, +3 mm adds single 3 mm gap (never double-counted).\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-medium text-slate-600\`,children:\`Nest Y:\`}),[-3,0,3].map(v=>(0,Z.jsx)(\`button\`,{type:\`button\`,"data-testid":\`montage-y-\${v}\`,onClick:()=>r(prev=>({...prev,flapOffsetMM:v,flapGap3mm:v===3})),className:\`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold \${(typeof n.flapOffsetMM==\`number\`?n.flapOffsetMM:0)===v?\`bg-sky-600 text-white\`:\`bg-white text-slate-700 border border-slate-200 hover:bg-slate-100\`}\`,children:v>0?\`+\${v}\`:String(v)},v)),(0,Z.jsx)(\`input\`,{type:\`number\`,step:.5,"data-testid":\`montage-offset-y\`,value:typeof n.flapOffsetMM==\`number\`?n.flapOffsetMM:0,onChange:e=>{let t=parseFloat(e.target.value);r(prev=>({...prev,flapOffsetMM:Number.isFinite(t)?Math.round(t*10)/10:0,flapGap3mm:t===3}))},className:\`w-14 px-1 py-0.5 text-right font-mono text-[11px] bg-white border border-slate-200 rounded\`})]}),(0,Z.jsxs)(\`div\`,{className:\`flex items-center gap-1 border rounded-lg px-2 py-0.5 \${P&&((m=n.flapOffsetXMM)==null?0:m)!==0?P.level===\`overlap\`?\`bg-rose-50 border-rose-400\`:\`bg-amber-50 border-amber-400\`:\`bg-slate-50 border-slate-200\`}\`,title:\`Horizontal nesting offset: -3 mm shifts into open space only, 0 = interlocked contact, +3 mm adds single 3 mm gap.\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-medium text-slate-600\`,children:\`Nest X:\`}),[-3,0,3].map(v=>(0,Z.jsx)(\`button\`,{type:\`button\`,"data-testid":\`montage-x-\${v}\`,onClick:()=>r(prev=>({...prev,flapOffsetXMM:v})),className:\`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold \${(typeof n.flapOffsetXMM==\`number\`?n.flapOffsetXMM:0)===v?\`bg-sky-600 text-white\`:\`bg-white text-slate-700 border border-slate-200 hover:bg-slate-100\`}\`,children:v>0?\`+\${v}\`:String(v)},v)),(0,Z.jsx)(\`input\`,{type:\`number\`,step:.5,"data-testid":\`montage-offset-x\`,value:typeof n.flapOffsetXMM==\`number\`?n.flapOffsetXMM:0,onChange:e=>{let t=parseFloat(e.target.value);r(prev=>({...prev,flapOffsetXMM:Number.isFinite(t)?Math.round(t*10)/10:0}))},className:\`w-14 px-1 py-0.5 text-right font-mono text-[11px] bg-white border border-slate-200 rounded\`})]}),(0,Z.jsxs)(\`div\`,{className:\`flex flex-wrap items-center gap-1 border border-sky-200 bg-sky-50/70 rounded-lg px-2 py-0.5\`,"data-testid":\`montage-single-nudge\`,title:\`Select any carton (#1, #2, #3...) on the sheet or here, then nudge ONLY that carton by \${mNudgeStep} mm.\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[10.5px] font-semibold text-sky-900\`,children:\`Carton:\`}),(N&&N.placements?N.placements.slice(0,12):[]).map(pl=>{let isSel=msSelIdx===pl.index,isMan=!!(n.cartonNudges&&n.cartonNudges[pl.index]&&((Number(n.cartonNudges[pl.index].dx)||0)!==0||(Number(n.cartonNudges[pl.index].dy)||0)!==0));return(0,Z.jsx)(\`button\`,{type:\`button\`,"data-testid":\`select-carton-\${pl.index}\`,onClick:()=>r(prev=>({...prev,selectedCartonIdx:pl.index})),className:\`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border \${isSel?\`bg-sky-600 text-white border-sky-700\`:isMan?\`bg-amber-100 text-amber-900 border-amber-400\`:\`bg-white text-slate-700 border-slate-200 hover:bg-sky-100\`}\`,children:\`#\${pl.index+1}\${isMan?\`*\`:\`\`}\`},pl.index)}),(0,Z.jsx)(\`button\`,{type:\`button\`,"data-testid":\`nudge-step-toggle\`,onClick:()=>setMNudgeStep(s=>s===3?1:3),className:\`px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-mono font-bold\`,title:\`Toggle single-carton nudge step (3 mm / 1 mm)\`,children:\`\${mNudgeStep}mm\`}),(0,Z.jsx)(\`button\`,{type:\`button\`,"data-testid":\`nudge-left\`,onClick:()=>msNudgeSingle(-mNudgeStep,0),className:\`px-1.5 py-0.5 rounded bg-white border border-sky-200 text-[11px] font-bold hover:bg-sky-100\`,title:\`Move selected carton left (-\${mNudgeStep} mm)\`,children:\`←\`}),(0,Z.jsx)(\`button\`,{type:\`button\`,"data-testid":\`nudge-right\`,onClick:()=>msNudgeSingle(mNudgeStep,0),className:\`px-1.5 py-0.5 rounded bg-white border border-sky-200 text-[11px] font-bold hover:bg-sky-100\`,title:\`Move selected carton right (+\${mNudgeStep} mm)\`,children:\`→\`}),(0,Z.jsx)(\`button\`,{type:\`button\`,"data-testid":\`nudge-up\`,onClick:()=>msNudgeSingle(0,mNudgeStep),className:\`px-1.5 py-0.5 rounded bg-white border border-sky-200 text-[11px] font-bold hover:bg-sky-100\`,title:\`Move selected carton up (+\${mNudgeStep} mm)\`,children:\`↑\`}),(0,Z.jsx)(\`button\`,{type:\`button\`,"data-testid":\`nudge-down\`,onClick:()=>msNudgeSingle(0,-mNudgeStep),className:\`px-1.5 py-0.5 rounded bg-white border border-sky-200 text-[11px] font-bold hover:bg-sky-100\`,title:\`Move selected carton down (-\${mNudgeStep} mm)\`,children:\`↓\`}),(0,Z.jsx)(\`button\`,{type:\`button\`,"data-testid":\`nudge-reset\`,onClick:()=>r(prev=>({...prev,cartonNudges:{}})),className:\`px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] text-slate-600 hover:bg-slate-100\`,title:\`Reset manual carton nudges\`,children:\`Reset\`})]})`
);

// 21.2c (v9 Preview Container): Expand Montage preview to fill entire gray container with smooth wheel zoom & drag pan + clickable carton selection
patchExact(
  'Section 21.2c (v9 preview container): expand Montage preview canvas to fill entire gray container with zoom & pan',
  `ate-100/80 overflow-auto flex items-center justify-center p-3 min-h-[340px]`,
  `ate-100/80 overflow-hidden flex-1 flex items-stretch justify-stretch p-0 min-h-[540px] relative select-none`
);
patchExact(
  'Section 21.2d (v9 SVG): expand Montage SVG to fill 100% of the gray container with data-testid and full-bleed framing',
  `style:{width:\`100%\`,height:\`100%\`,minHeight:\`420px\`,cursor:mDrag.current?\`grabbing\`:\`grab\`},className:\`bg-white rounded-lg border border-slate-200 shadow-xs select-none\`,`,
  `"data-testid":\`montage-preview-svg\`,style:{width:\`100%\`,height:\`100%\`,minHeight:\`540px\`,cursor:mDrag.current?\`grabbing\`:\`grab\`},className:\`block w-full h-full flex-1 bg-white select-none\`,`
);
patchExact(
  'Section 21.2e (v9 clickable cartons + MANUAL badge): make each carton selectable on canvas with outline & MANUAL badge when nudged',
  `(0,Z.jsx)(\`g\`,{children:(0,Z.jsx)(\`use\`,{href:n?\`#imposed-center-lid-blank\`:\`#imposed-one-up-blank\`,transform:i})},\`inst-\${e.index}\`)`,
  `(()=>{let isSel=msSelIdx===e.index,cn=msCfgRef.cartonNudges&&msCfgRef.cartonNudges[e.index],isMan=!!(e.manual||(cn&&((Number(cn.dx)||0)!==0||(Number(cn.dy)||0)!==0)));return(0,Z.jsxs)(\`g\`,{onClick:ev=>{ev.stopPropagation();msSetCfg(prev=>({...prev,selectedCartonIdx:e.index}))},style:{cursor:\`pointer\`},"data-carton-idx":e.index,"data-carton-manual":isMan?\`true\`:\`false\`,children:[(0,Z.jsx)(\`rect\`,{x:e.x,y:u-(e.y+e.height),width:e.width,height:e.height,fill:isSel?\`rgba(14,165,233,0.10)\`:isMan?\`rgba(245,158,11,0.08)\`:\`transparent\`,stroke:isSel?\`#0284c7\`:isMan?\`#d97706\`:\`none\`,strokeWidth:(isSel?1.8:1.2)*zV,strokeDasharray:\`\${4*zV} \${2*zV}\`}),(0,Z.jsx)(\`use\`,{href:n?\`#imposed-center-lid-blank\`:\`#imposed-one-up-blank\`,transform:i}),(isSel||isMan)&&(0,Z.jsxs)(\`g\`,{className:\`pointer-events-none\`,children:[(0,Z.jsx)(\`rect\`,{x:e.x+3*zV,y:u-(e.y+e.height)+3*zV,width:(isMan?54:24)*zV,height:13*zV,rx:2.5*zV,fill:isMan?\`#b45309\`:\`#0284c7\`,fillOpacity:.92}),(0,Z.jsx)(\`text\`,{x:e.x+(isMan?30:15)*zV,y:u-(e.y+e.height)+12*zV,textAnchor:\`middle\`,fill:\`#ffffff\`,fontSize:8*zV,fontFamily:\`JetBrains Mono, monospace\`,fontWeight:\`700\`,children:isMan?\`#\${e.index+1} MANUAL\`:\`#\${e.index+1}\`})]})]},\`inst-\${e.index}\`)})()`
);
patchExact(
  'Section 21.2f (v9 exact overlap region highlight overlay): highlight exact overlapping knife regions in bright red hatch directly on the Montage SVG',
  `}),E&&(0,Z.jsxs)(\`g\`,{className:\`pointer-events-none\`,children:[(()=>{let e=Math.min(j-16*v,-14*v),`,
  `}),msLiveOverlaps.length>0&&(0,Z.jsx)(\`g\`,{className:\`pointer-events-none\`,"data-testid":\`montage-overlap-layer\`,children:msLiveOverlaps.map((ov,oi)=>(0,Z.jsxs)(\`g\`,{"data-testid":\`montage-overlap-region\`,children:[(0,Z.jsx)(\`rect\`,{x:ov.x,y:u-(ov.y+ov.height),width:Math.max(2,ov.width),height:Math.max(2,ov.height),fill:\`rgba(220,38,38,0.24)\`,stroke:\`#dc2626\`,strokeWidth:1.8*zV}),(0,Z.jsx)(\`rect\`,{x:ov.x,y:u-(ov.y+ov.height),width:Math.max(2,ov.width),height:Math.max(2,ov.height),fill:\`url(#ms-overlap-hatch)\`}),(0,Z.jsx)(\`text\`,{x:ov.x+ov.width*.5,y:u-(ov.y+ov.height*.5)+3*zV,textAnchor:\`middle\`,fill:\`#991b1b\`,fontSize:8.5*zV,fontFamily:\`JetBrains Mono, monospace\`,fontWeight:\`800\`,children:\`OVERLAP \${ov.width.toFixed(1)}×\${ov.height.toFixed(1)}mm\`})]},\`ov-\${oi}\`))}),E&&(0,Z.jsxs)(\`g\`,{className:\`pointer-events-none\`,children:[(()=>{let e=Math.min(j-16*v,-14*v),`
);

// ============================================================================
// SECTION 22: Best-of-Both Engineering Audit & Formula Unification
//   22.1 (Lo): Call splitParametricCutJunctions(n.paths, 0.05) right after dispatch so all
//              parametric cut T-junctions split at shared vertices (0 cut-outline-branch fails).
//   22.2 (Or): Fix GLC = d at every board thickness (stop decaying GLC to 0 on corrugated).
//   22.3 (Ur): Fix tray-2pc-rollover lid placement from actual measured baseMaxX/lidMinX + gapMM.
//   22.4 (Pi): Fix grid-insert divider count (N-1 dividers, interior slots 1..count, keep closed
//              U-slot polygons, add strip/rule/cell warnings).
//   22.5 (Mi): Fix raised-back-tray corner bevel by integrating chamfer cleanly into R polygon
//              and removing stray overlapping U cuts.
//   22.6 (Xn): Fix seal-end outer flap crease (t = e, a = t + n*(i + c)) and caliper-aware notch.
//   22.7 (Hr): Tag corrugated diamond lock slots with feature:'slot' so outline-connectivity passes.
//   22.8 (dn/gr): Remove hardcoded burgerLidHeight:42 so clamshell scales with H; align DFC=0.75.
//   22.9 (4C/6C): Scale glued corner relief pocket by 3 + 2*d (exact 3/4/3 at d=0.5, grows on corr).
//   22.10 (Lo): Apply flat-size wall-fold bend allowance (H + d) on tuck-end/snap-lock/crash-lock
//               while keeping resolved.H equal to nominal inside height H.
// ============================================================================

// 22.1 (Lo): Split parametric cut T-junctions right after dispatch + corner notches
patchExact(
  'Section 22.1 (Lo): call splitParametricCutJunctions(n.paths, 0.05) after dispatch to eliminate cut-outline-branch T-junctions',
  `if(n=ma.dispatch(e.boxType,t,e),globalThis.__MSCAD_EXTENDED__&&typeof globalThis.__MSCAD_EXTENDED__.applyParametricCornerNotches===\`function\`&&e.cornerNotchStyle&&e.cornerNotchStyle!==\`auto\`&&globalThis.__MSCAD_EXTENDED__.applyParametricCornerNotches(n.paths,e),n.bounds=wr(n.paths),`,
  `if(n=ma.dispatch(e.boxType,t,e),globalThis.__MSCAD_EXTENDED__&&typeof globalThis.__MSCAD_EXTENDED__.applyParametricCornerNotches===\`function\`&&e.cornerNotchStyle&&e.cornerNotchStyle!==\`auto\`&&globalThis.__MSCAD_EXTENDED__.applyParametricCornerNotches(n.paths,e),globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.splitParametricCutJunctions===\`function\`&&globalThis.__MSCAD_FIXES__.splitParametricCutJunctions(n.paths,.05),n.bounds=wr(n.paths),`
);

// 22.2 (Or): EngView 21.00 GlueCorr(d()) = 0.5 duplex / 0.0 corrugated when GLCAuto !== false (reconciles 1.5 mm corrugated width delta)
patchExact(
  'Section 22.2 (Or): EngView 21.00 GlueCorr(d()) — 0.5 mm duplex / 0.0 mm corrugated when GLCAuto is enabled',
  `let Nt=Math.max(0,e.GLC===.5&&Qe>.5?kt(Qe):e.GLC),Pt=Math.max(0,e.LSC===.5&&Qe>.5?Qe:e.LSC),`,
  `let Nt=Math.max(0,e.GLCAuto!==!1&&e.GLC===.5&&Qe>.5?kt(Qe):e.GLC),Pt=Math.max(0,e.LSC===.5&&Qe>.5?Qe:e.LSC),`
);

// 22.3 (Ur): Measure actual baseMaxX and lidMinX for tray-2pc-rollover so lid never overlaps base
patchExact(
  'Section 22.3 (Ur): place tray-2pc-rollover lid from measured baseMaxX/lidMinX + stripping gap (zero overlap)',
  `S=r!==\`lid-only\`,C=r!==\`base-only\`,w=Math.max(8,Math.round(3*n+6)),T=S?g+_+w+v:0,E=S?(h-b)*.5:0;if(S&&x(0,0,g,h,_,s,t.showThumbNotch),C){let e=f.length;x(T,E,y,b,v,s,!1);for(let t=e;t<f.length;t++)f[t].part=\`lid\`}`,
  `S=r!==\`lid-only\`,C=r!==\`base-only\`,w=Math.max(3,Number.isFinite(Number(t.twoPieceGap))?Number(t.twoPieceGap):Math.max(8,Math.round(3*n+6))),T=0,E=S?(h-b)*.5:0;if(S&&x(0,0,g,h,_,s,t.showThumbNotch),C){let msBaseMaxX=-1/0;if(S){for(let p of f)for(let sg of p.segments||[]){if(sg.p1&&sg.p1.x>msBaseMaxX)msBaseMaxX=sg.p1.x;if(sg.p2&&sg.p2.x>msBaseMaxX)msBaseMaxX=sg.p2.x}}let e=f.length;x(0,E,y,b,v,s,!1);let msLidMinX=1/0;for(let k=e;k<f.length;k++)for(let sg of f[k].segments||[]){if(sg.p1&&sg.p1.x<msLidMinX)msLidMinX=sg.p1.x;if(sg.p2&&sg.p2.x<msLidMinX)msLidMinX=sg.p2.x}T=S&&Number.isFinite(msBaseMaxX)&&Number.isFinite(msLidMinX)?Number((msBaseMaxX-msLidMinX+w).toFixed(3)):0;if(T!==0){for(let k=e;k<f.length;k++)for(let sg of f[k].segments||[]){if(sg.p1)sg.p1={x:Number((sg.p1.x+T).toFixed(3)),y:sg.p1.y};if(sg.p2)sg.p2={x:Number((sg.p2.x+T).toFixed(3)),y:sg.p2.y};if(Number.isFinite(sg.cx))sg.cx=Number((sg.cx+T).toFixed(3))}}for(let k=e;k<f.length;k++)f[k].part=\`lid\`}`
);

// 22.4 (Pi): Fix grid-insert N-1 dividers, interior slots 1..count, keep closed U-slot polygons & add practical warnings
patchExact(
  'Section 22.4 (Pi): use N-1 dividers and interior slots 1..count for grid-insert while preserving closed U-slot polygons',
  `_=Math.max(1,Math.min(12,Math.round((o=t.gridCellsA)==null?3:o))),v=Math.max(1,Math.min(12,Math.round((s=t.gridCellsB)==null?2:s))),y=Math.max(6,(c=t.gridPartGap)==null?10:c),b=p/_,x=m/v,S=Number((g+.2).toFixed(2)),C=Number((h/2).toFixed(2)),w=_+1,T=v+1,E=(e,t,n)=>{let r=[];for(let n=0;n<e;n++)r.push(n*t);return r.filter(e=>e<=n+1e-6)},D=E(T,x,m),O=E(w,b,p),k=(e,t)=>e<=S/2+3?\`notch-start\`:t-e<=S/2+3?\`notch-end\`:\`slot\`,A=(e,t)=>{let n=[],r=!1,i=!1;for(let a of e){let e=k(a,t);e===\`notch-start\`?r=!0:e===\`notch-end\`?i=!0:n.push(a)}return{slots:n,notchStart:r,notchEnd:i}},j=A(D,m),M=A(O,p),N=D.filter(e=>k(e,m)===\`slot\`&&(e-S/2<3||m-e-S/2<3));N.length&&d.push({code:\`GRID_SLOT_TOO_CLOSE_TO_END\`,messageEn:\`\${N.length} slot(s) sat within 3 mm of a strip end and were not cut.\`});`,
  `_=Math.max(2,Math.min(12,Math.round((o=t.gridCellsA)==null?3:o))),v=Math.max(2,Math.min(12,Math.round((s=t.gridCellsB)==null?2:s))),y=Math.max(6,(c=t.gridPartGap)==null?10:c),b=p/_,x=m/v,S=Number((g+.2).toFixed(2)),C=Number((h/2).toFixed(2)),w=_-1,T=v-1,E=(e,t,n)=>{let r=[];for(let i=1;i<=e;i++)r.push(i*t);return r.filter(e=>e<=n+1e-6)},D=E(T,x,m),O=E(w,b,p),k=(e,t)=>e<=S/2+3?\`notch-start\`:t-e<=S/2+3?\`notch-end\`:\`slot\`,A=(e,t)=>{let n=[],r=!1,i=!1;for(let a of e){let e=k(a,t);e===\`notch-start\`?r=!0:e===\`notch-end\`?i=!0:n.push(a)}return{slots:n,notchStart:r,notchEnd:i}},j=A(D,m),M=A(O,p),N=D.filter(e=>k(e,m)===\`slot\`&&(e-S/2<3||m-e-S/2<3));Math.abs(g-l)>1e-9&&d.push({code:\`GRID_STRIP_BOARD_MISMATCH\`,messageEn:\`Slots are cut for a \${g.toFixed(2)} mm strip (gridBoardT) while board thickness d is \${l.toFixed(2)} mm (slot = \${S.toFixed(2)} mm).\`});S<1.8&&d.push({code:\`GRID_SLOT_BELOW_RULE_WIDTH\`,messageEn:\`Slot width \${S.toFixed(2)} mm is narrower than 1.80 mm rule width (laser/rotary cut or thicker board recommended).\`});(Math.round(Number(t.gridCellsA==null?3:t.gridCellsA))<2||Math.round(Number(t.gridCellsB==null?2:t.gridCellsB))<2)&&d.push({code:\`GRID_CELLS_BELOW_TWO\`,messageEn:\`A cross-partition grid insert needs at least 2 cells per axis (N-1 dividers); clamped to 2.\`});N.length&&d.push({code:\`GRID_SLOT_TOO_CLOSE_TO_END\`,messageEn:\`\${N.length} slot(s) sat within 3 mm of a strip end and were not cut.\`});`
);

// 22.5 (Mi): Fold corner chamfer cleanly into raised-back-tray R polygon, close top side-lip bevel symmetrically, and remove stray overlapping U cuts
patchExact(
  'Section 22.5a (Mi): close top bevel symmetrically on raised-back-tray side lip panels so outer loop is watertight',
  `[[-v-b-y,N],[-v-j-y,N],[-v-y,0],[-v-y,_-N],[-v-j-y,_-N],[-v-b-y,_-N]],[[g+v+b+y,N],[g+v+j+y,N],[g+v+y,0],[g+v+y,_-N],[g+v+j+y,_-N],[g+v+b+y,_-N]]`,
  `[[-v-b-y,N],[-v-j-y,N],[-v-y,0],[-v-y,_],[-v-j-y,_-N],[-v-b-y,_-N]],[[g+v+b+y,N],[g+v+j+y,N],[g+v+y,0],[g+v+y,_],[g+v+j+y,_-N],[g+v+b+y,_-N]]`
);
patchExact(
  'Section 22.5b (Mi): fold corner chamfer cleanly into raised-back-tray corner polygons (eliminates overlapping stray cuts)',
  `R=(e,t,n=!1)=>{let r=t=>e(t),i=e=>t(e);return[n?[[r(y-D),i(-(w+T))],[r(y),i(-(w+T))],[r(y),i(-w)],[r(y-O),i(-(w+k))],[r(y-D),i(-(w+k))]]:[[r(y),i(-(w+T))],[r(y-5),i(-(w+T))],[r(y-D),i(-(w+T))],[r(y-D),i(-(w+k))],[r(y-O),i(-(w+k))],[r(y),i(-w)]],[[r(-D+5),i(0)],[r(0),i(0)],[r(0),i(-w)],[r(y),i(-w)],...n?[[r(-O),i(-w)],[r(-D+M),i(-w)]]:[[r(-O),i(-(w-k))],[r(-D+M),i(-(w-k))]],[r(-D+M),i(-(w-k))],[r(-D+M),i(-(w-k))],[r(-D+M),i(-(w-k))],[r(-D+M),i(-A)],[r(-D+M),i(0)],[r(-v-y),i(0)]]]},z=e=>e,B=e=>g-e,V=e=>e,H=e=>_-e,U=(e,t)=>{let n=t=>e(t),r=e=>t(e);return[[[n(-v-y),r(0)],[n(-v-y-A),r(-A)]],[[n(-v-y-A),r(-A)],[n(-D+M),r(-A)]],[[n(-v-y-j),r(N)],[n(-v-y),r(0)]]]},`,
  `R=(e,t,n=!1)=>{let r=t=>e(t),i=e=>t(e),msCh=Math.min(A,Math.max(0,D-M-(v+y)));return[n?[[r(y-D),i(-(w+T))],[r(y),i(-(w+T))],[r(y),i(-w)],[r(y-O),i(-(w+k))],[r(y-D),i(-(w+k))]]:[[r(y),i(-(w+T))],[r(y-5),i(-(w+T))],[r(y-D),i(-(w+T))],[r(y-D),i(-(w+k))],[r(y-O),i(-(w+k))],[r(y),i(-w)]],[[r(-v-y),i(0)],[r(0),i(0)],[r(0),i(-w)],[r(y),i(-w)],[r(-O),i(-(w-k))],[r(-D+M),i(-(w-k))],[r(-D+M),i(-A)],...(msCh>1e-6?[[r(-D+M),i(-msCh)],[r(-v-y-msCh),i(-msCh)]]:[[r(-D+M),i(0)]]),[r(-v-y),i(0)]]]},z=e=>e,B=e=>g-e,V=e=>e,H=e=>_-e,U=()=>[],`
);

// 22.6 (Xn): Fix seal-end outer flap crease (t = e, a = t + n*(i + c)) and caliper-aware corner notch
patchExact(
  'Section 22.6 (Xn): align seal-end outer flap crease to panel boundary and use caliper-aware corner notch rule',
  `Xn=(e,n,r)=>{let i=Math.max(10,J(An-2*a)),o=Math.max(8,J(An*.65)),s=Math.max(6,J(An*.5-a)),c=Math.max(.5,a),l=Math.min(2.5,i*.12),u=Math.min(6,An*.14,s*.28);for(let d=0;d<4;d++){let f=hn[d],p=hn[d+1],m=mn[d];if(d===0){let t=e+n*c,a=t+n*i;vn.push({type:\`crease\`,segments:[X(\`crease\`,Y(f,t),Y(p,t))]}),vn.push({type:\`cut\`,segments:_r(\`cut\`,[Y(f,e),Y(f,a-n*l),Y(f+l,a),Y(p-l,a),Y(p,a-n*l),Y(p,e)])}),r&&yn.push({p1:Y(f+m*.5,t),p2:Y(f+m*.5,a),offset:0,orientation:\`vertical\`,textOrientation:i>=24?\`vertical\`:\`horizontal\`,label:\`(SF) \${i.toFixed(1)} mm\`})}`,
  `Xn=(e,n,r)=>{let i=Math.max(10,J(An-2*a)),o=Math.max(8,J(An*.65)),s=Math.max(6,J(An*.5-a)),c=Math.max(.5,a),msRawL=J(j||a>=1.5?Math.min(10,Math.max(3,2*a)):Math.min(6,Math.max(2,3*a+1))),l=msRawL,u=Math.min(6,An*.14,s*.28);l>i*.5&&(l=J(i*.5),pn.push({code:\`SEAL_NOTCH_WIDER_THAN_THE_FLAP\`,messageEn:\`Seal flap corner notch (\${msRawL} mm at d=\${a} mm) clamped to \${l} mm to fit \${J(i)} mm flap depth.\`}));for(let d=0;d<4;d++){let f=hn[d],p=hn[d+1],m=mn[d];if(d===0){let t=e,a=t+n*(i+c);vn.push({type:\`crease\`,segments:[X(\`crease\`,Y(f,t),Y(p,t))]}),vn.push({type:\`cut\`,segments:_r(\`cut\`,[Y(f,e),Y(f,a-n*l),Y(f+l,a),Y(p-l,a),Y(p,a-n*l),Y(p,e)])}),r&&yn.push({p1:Y(f+m*.5,t),p2:Y(f+m*.5,a),offset:0,orientation:\`vertical\`,textOrientation:i>=24?\`vertical\`:\`horizontal\`,label:\`(SF) \${i.toFixed(1)} mm\`})}`
);

// 22.7 (Hr): Tag closed corrugated diamond lock slots with feature:'slot' so outline-connectivity passes on d >= 1.5
patchExact(
  'Section 22.7 (Hr): tag corrugated diamond lock slots on tray-hinged-slit with feature:"slot"',
  `let l=[Y(a,e-s/2),Y(o,e-s/2),Y(o+W,e),Y(o,e+s/2),Y(a,e+s/2),Y(a-W,e),Y(a,e-s/2)];g.push({type:\`cut\`,closed:!0,segments:_r(\`cut\`,l)})`,
  `let l=[Y(a,e-s/2),Y(o,e-s/2),Y(o+W,e),Y(o,e+s/2),Y(a,e+s/2),Y(a-W,e),Y(a,e-s/2)];g.push({type:\`cut\`,closed:!0,feature:\`slot\`,segments:_r(\`cut\`,l)})`
);

// 22.8a (dn): Remove hardcoded burgerLidHeight:42 from burger-clamshell-lock so lid/base scale proportionally with H
patchExact(
  'Section 22.8a (dn): remove hardcoded burgerLidHeight:42 on burger-clamshell-lock so base/lid scale proportionally with H',
  `burgerStyle:\`front-hook-lock\`,A:120,B:120,H:80,burgerLidHeight:42,d:.5,`,
  `burgerStyle:\`front-hook-lock\`,A:120,B:120,H:80,d:.5,`
);

// 22.8b (gr): Align stored default DFC with computed 1.5 * d = 0.75 mm at d = 0.5 mm
patchExact(
  'Section 22.8b (gr): align default DFC to 0.75 mm (1.5 * d at d = 0.5 mm)',
  `ZX:Dt.DUST_TOP_INSET_ZX_MM,DFC:1,singleKnifeDustSeamAuto:!0,`,
  `ZX:Dt.DUST_TOP_INSET_ZX_MM,DFC:.75,singleKnifeDustSeamAuto:!0,`
);

// 22.9a (emitFourCornerTray 4C): Approved "7" corner parameterized by trayCornerChL / trayCornerDxCh (default 4 mm / 4x4 legs at d=0.5)
patchExact(
  'Section 22.9a (emitFourCornerTray): parameterize 4C "7" corner pocket with trayCornerChL/trayCornerDxCh (default 4 mm)',
  `msS2=Math.SQRT1_2,msSc=Math.min(1,i/10,r/20),msD4=4*msS2*msSc,msD3=3*msS2*msSc,msD7=7*msS2*msSc,msD1=msS2*msSc,`,
  `msS2=Math.SQRT1_2,msUserChL=Number(e.trayCornerChL)>0?Number(e.trayCornerChL):4,msUserDxCh=Number(e.trayCornerDxCh)>0?Number(e.trayCornerDxCh):4,msC4=Math.max(1,msUserChL+(Qe>.5?2*(Qe-.5):0)),msC3=Math.max(.5,Math.min(msC4-.5,msUserDxCh-1+(Qe>.5?2*(Qe-.5):0))),msSc=Math.min(1,i/(msC4+msC3+3),r/20),msD4=msC4*msS2*msSc,msD3=msC3*msS2*msSc,msD7=(msC4+msC3)*msS2*msSc,msD1=(msC4-msC3)*msS2*msSc,`
);

// 22.9b (Br 6C): Capture unshadowed board thickness msBoardD & trayCornerChL/DxCh before ie()
patchExact(
  'Section 22.9b0 (Br): capture outer board thickness msBoardD & trayCornerChL/DxCh before ie() shadows n',
  `F.push({type:\`cut\`,segments:[X(\`cut\`,Y(U[5],0),Y(U[5],B))]});let ie=(e,t)=>{`,
  `F.push({type:\`cut\`,segments:[X(\`cut\`,Y(U[5],0),Y(U[5],B))]});let msBoardD=n,msChL6=Number(t.trayCornerChL)>0?Number(t.trayCornerChL):4,msDxCh6=Number(t.trayCornerDxCh)>0?Number(t.trayCornerDxCh):4,ie=(e,t)=>{`
);
patchExact(
  'Section 22.9b (Br): parameterize 6C "7" corner pocket with trayCornerChL/trayCornerDxCh (default 4 mm)',
  `msS2=Math.SQRT1_2,scL=Math.min(1,a/10,v/10,y/10),d4L=4*msS2*scL,d3L=3*msS2*scL,d7L=7*msS2*scL,d1L=msS2*scL,scB=Math.min(1,i/10,o/10,V/20),d4B=4*msS2*scB,d3B=3*msS2*scB,d7B=7*msS2*scB,d1B=msS2*scB,`,
  `msS2=Math.SQRT1_2,msC4=Math.max(1,msChL6+(msBoardD>.5?2*(msBoardD-.5):0)),msC3=Math.max(.5,Math.min(msC4-.5,msDxCh6-1+(msBoardD>.5?2*(msBoardD-.5):0))),scL=Math.min(1,a/(msC4+msC3+3),v/10,y/10),d4L=msC4*msS2*scL,d3L=msC3*msS2*scL,d7L=(msC4+msC3)*msS2*scL,d1L=(msC4-msC3)*msS2*scL,scB=Math.min(1,i/(msC4+msC3+3),o/10,V/20),d4B=msC4*msS2*scB,d3B=msC3*msS2*scB,d7B=(msC4+msC3)*msS2*scB,d1B=(msC4-msC3)*msS2*scB,`
);

// 22.10 (Lo): Apply flat-size wall-fold bend allowance (H + d) for tuck-end, snap-lock, crash-lock while preserving nominal resolved.H
patchExact(
  'Section 22.10a (Lo): apply flat-size wall-fold bend allowance (H + d) for tuck-end, snap-lock, crash-lock',
  `function Lo(e){let t=Io[String(e.boxType)];if(t)throw Error(t);let n;`,
  `function Lo(e){let t=Io[String(e.boxType)];if(t)throw Error(t);let msOrigH=Number(e.H),msWF=(e.boxType===\`tuck-end\`||e.boxType===\`snap-lock\`||e.boxType===\`crash-lock\`)&&Number.isFinite(msOrigH)&&Number.isFinite(Number(e.d))&&Number(e.d)>0;if(msWF)e={...e,H:msOrigH+Number(e.d)};let n;`
);
patchExact(
  'Section 22.10b (Lo): record wallFold metadata and restore nominal inside height resolved.H',
  `n.bounds=wr(n.paths);if(t.lockPairs.length>0)n.lockPairs=t.lockPairs;else{let t=So(e);t&&(n.lockStatement=t)}n.resolved={...n.resolved,`,
  `n.bounds=wr(n.paths);if(msWF){n.wallFold={family:String(e.boxType),delta:Number(e.d)};if(n.resolved&&Number.isFinite(Number(n.resolved.H)))n.resolved.H=msOrigH}if(t.lockPairs.length>0)n.lockPairs=t.lockPairs;else{let t=So(e);t&&(n.lockStatement=t)}n.resolved={...n.resolved,`
);

// ============================================================================
// SECTION 23: ECMA A.20.75.03.01 — Gable-Top Closure with Locking Flap
//   Available on Four-Panel Tube (basic), Tuck-End, Crash-Lock, and Snap-Lock.
//   Fixes EngView A.20.75.03.01 edge cases:
//     - Parametric PH1 scaling (auto = max(4/3*B, B/2+8)) so any width B closes.
//     - Glue-flap gusset crease clamped inside glue flap & glue marks confined to [0, H].
//     - Exact C1-tangent circular cap (TopW = CL - 2, dy = TPH + d, ChordD = R - y).
//     - Exact rigid-origami 3D foldPlanByCrease (zero gusset/tongue protrusion or gap).
// ============================================================================

// 23.1 (gr): Add default parameters for ECMA A.20.75.03.01 Gable-Top Lock closure
patchExact(
  'Section 23.1 (gr): add default parameters for ECMA A.20.75.03.01 gable-top lock closure',
  `carryHandleHeightAuto:!0,TFH:31.5,carryHandleTopH:26,CHHH:16,carryHandleGableAuto:!0,carryHandleGableH:33.5,`,
  `carryHandleHeightAuto:!0,TFH:31.5,carryHandleTopH:26,CHHH:16,carryHandleGableAuto:!0,carryHandleGableH:33.5,gableTopLock:!1,gableHAuto:!0,gableH:80,gableSlitLenAuto:!0,gableSlitLen:45,gableSlitOffsetAuto:!0,gableSlitOffset:40,gableTongueHAuto:!0,gableTongueH:40,`
);

// 23.2 (Or): Suppress conflicting tuck-flap hanger & tuck-lock when Gable-Top Lock is active
patchExact(
  'Section 23.2 (Or): suppress conflicting hanger and tuck-lock when gable-top lock is active',
  `ka=e.showHanger&&Oa,Aa=ar(e.boxType,$e,Gt),ja=Aa.length>0&&!(e.boxType===\`tray-hinged-slit\`&&!Gi),Ma=ja&&!!e.showTuckLock&&!ka,`,
  `msGableOn=!!(globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.isGableLockTopActive(e)),ka=e.showHanger&&Oa&&!msGableOn,Aa=ar(e.boxType,$e,Gt),ja=Aa.length>0&&!(e.boxType===\`tray-hinged-slit\`&&!Gi)&&!msGableOn,Ma=ja&&!!e.showTuckLock&&!ka,`
);

// 23.3a (ki): Destructure emitSmartSideGlueMarksInPoly and branch glue flap cleanly when gable-lock is active
patchExact(
  'Section 23.3a (ki): suppress standard top GLA bevel when gable-lock top closure owns glue-flap extension',
  `emitNotchedHorizEdge:xn,emitFlapGlueMarks:Sn,emitSideGlueFlap:Cn,emitCrashLockHeelGlueMarks:wn,buildFilletedMixedSegments:Tn,emitHangerHeader:En,emitUniversalTuckLockCrease:Dn,emitUniversalTuckLockTabEdge:On}=e,kn=m,An=h,jn=se/Math.tan(ce*Yn),Mn=se/Math.tan(le*Yn),Nn=g-jn,Pn=Math.min(Nn-2,Mn),Fn=Y(0,g),In=Y(-se,Nn),Ln=Y(-se,Pn),Rn=Y(0,0);Cn(0,0,g,se,ce,le,t.showGlueMarks),yn.push({p1:Y(-se,g*.35),p2:Y(0,g*.35),offset:0,orientation:\`horizontal\`,textOrientation:se<26?\`vertical\`:\`horizontal\`,label:\`(GL) \${Number(se.toFixed(2))} mm\`}),bn.push({vertex:Fn,startDeg:vr(Fn,In),endDeg:270,radius:Math.min(18,se*1.4),label:\`GLA \${ce.toFixed(2)}°\`,targetDeg:ce,measuredDeg:yr(Fn,Y(0,0),In)}),bn.push({vertex:Rn,startDeg:90,endDeg:vr(Rn,Ln),radius:Math.min(18,se*1.4),label:\`GLA1 \${le.toFixed(2)}°\`,targetDeg:le,measuredDeg:yr(Rn,Y(0,g),Ln)});`,
  `emitNotchedHorizEdge:xn,emitFlapGlueMarks:Sn,emitSmartSideGlueMarksInPoly:msGLMarks,emitSideGlueFlap:Cn,emitCrashLockHeelGlueMarks:wn,buildFilletedMixedSegments:Tn,emitHangerHeader:En,emitUniversalTuckLockCrease:Dn,emitUniversalTuckLockTabEdge:On}=e,kn=m,An=h,jn=se/Math.tan(ce*Yn),Mn=se/Math.tan(le*Yn),Nn=g-jn,Pn=Math.min(Nn-2,Mn),Fn=Y(0,g),In=Y(-se,Nn),Ln=Y(-se,Pn),Rn=Y(0,0),msGableActive=!!(globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.isGableLockTopActive(t)),msGableRes=null;if(!msGableActive){Cn(0,0,g,se,ce,le,t.showGlueMarks),bn.push({vertex:Fn,startDeg:vr(Fn,In),endDeg:270,radius:Math.min(18,se*1.4),label:\`GLA \${ce.toFixed(2)}°\`,targetDeg:ce,measuredDeg:yr(Fn,Y(0,0),In)})}yn.push({p1:Y(-se,g*.35),p2:Y(0,g*.35),offset:0,orientation:\`horizontal\`,textOrientation:se<26?\`vertical\`:\`horizontal\`,label:\`(GL) \${Number(se.toFixed(2))} mm\`}),bn.push({vertex:Rn,startDeg:90,endDeg:vr(Rn,Ln),radius:Math.min(18,se*1.4),label:\`GLA1 \${le.toFixed(2)}°\`,targetDeg:le,measuredDeg:yr(Rn,Y(0,g),Ln)});`
);

// 23.3b (ki): Register gable-lock in Zn and dispatch for basic, tuck-end, crash-lock, and snap-lock
patchExact(
  'Section 23.3b (ki): dispatch ECMA A.20.75.03.01 gable-lock top closure on basic, tuck-end, crash-lock, and snap-lock',
  `Zn={tuck:()=>Bn(g,1,w,!0),rsc:()=>Vn(g,1,!0),"stepped-flaps":()=>Hn(g,1,!0),"tapered-flaps":()=>Un(g,1,!0),"carry-handle":()=>Wn(g,1,!0),"snap-lock":()=>Gn(g,1),open:()=>{vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[0],g),Y(hn[2],g))]}),xn(hn[2],hn[3],g,g*.42),vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[3],g),Y(hn[4],g))]})}};((n={basic:()=>{var e;return((e=Zn[T])==null?Zn.open:e)()},"simple-carton":()=>Vn(g,1,!0),"seal-end":()=>Xn(g,1,!0)}[t.boxType])==null?(()=>Bn(g,1,w,!0)):n)();`,
  `Zn={tuck:()=>Bn(g,1,w,!0),rsc:()=>Vn(g,1,!0),"stepped-flaps":()=>Hn(g,1,!0),"tapered-flaps":()=>Un(g,1,!0),"carry-handle":()=>Wn(g,1,!0),"gable-lock":()=>{msGableRes=globalThis.__MSCAD_FIXES__.emitGableLockTopClosure({params:t,H:g,hn,mn,GL:se,GLA1:le,d:a,lidPanelIndex:w,paths:vn,dimensions:yn,showGlueMarks:t.showGlueMarks,emitSmartSideGlueMarksInPoly:msGLMarks})},"snap-lock":()=>Gn(g,1),open:()=>{vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[0],g),Y(hn[2],g))]}),xn(hn[2],hn[3],g,g*.42),vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[3],g),Y(hn[4],g))]})}};((n={basic:()=>{var e;return((e=Zn[T])==null?Zn.open:e)()},"simple-carton":()=>Vn(g,1,!0),"seal-end":()=>Xn(g,1,!0)}[t.boxType])==null?(()=>msGableActive?Zn[\`gable-lock\`]():Bn(g,1,w,!0)):n)();`
);

// 23.3c (ki): Attach resolvedGable and exact rigid-origami 3D foldPlanByCrease onto returned resolved metadata
patchExact(
  'Section 23.3c (ki): attach gableLock resolved formulas and 3D foldPlanByCrease on return',
  `return{resolved:{PH:M,DFH:K,DFC:ae,GL:se,trayWallLockMargin:20,`,
  `return{resolved:{...(msGableRes?{gableLock:msGableRes.resolvedGable,foldPlanByCrease:msGableRes.foldPlanByCrease}:{}),PH:M,DFH:K,DFC:ae,GL:se,trayWallLockMargin:20,`
);

// 23.4a (DS UI): Add Gable-Top Lock (A.20.75.03.01) option to Four-panel tube (basic) Top Closure dropdown
patchExact(
  'Section 23.4a (DS): add Gable-Top Lock (A.20.75.03.01) to basic Top Closure dropdown',
  `(0,Z.jsx)(\`option\`,{value:\`carry-handle\`,children:\`Carry-Handle End\`}),(0,Z.jsx)(\`option\`,{value:\`snap-lock\`,children:\`Snap-Lock (1-2-3)\`})`,
  `(0,Z.jsx)(\`option\`,{value:\`carry-handle\`,children:\`Carry-Handle End\`}),(0,Z.jsx)(\`option\`,{value:\`gable-lock\`,children:\`Gable-Top Lock (A.20.75.03.01)\`}),(0,Z.jsx)(\`option\`,{value:\`snap-lock\`,children:\`Snap-Lock (1-2-3)\`})`
);

// 23.4b (DS UI): Add Top Closure selector (Standard Tuck-End vs Gable-Top Lock A.20.75.03.01) for tuck-end, crash-lock, snap-lock
patchExact(
  'Section 23.4b (DS): add Top Closure selector for tuck-end, crash-lock, and snap-lock boxes',
  `children:\`Straight Tuck\`})]}),e.boxType===\`basic\`&&(0,Z.jsxs)(\`div\`,{className:\`space-y-1.5 pt-1\`,`,
  `children:\`Straight Tuck\`})]}),[\`tuck-end\`,\`crash-lock\`,\`snap-lock\`].includes(e.boxType)&&(0,Z.jsxs)(\`div\`,{className:\`pt-1\`,children:[(0,Z.jsx)(\`label\`,{className:\`block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5\`,children:\`Top Closure\`}),(0,Z.jsxs)(\`select\`,{"aria-label":\`Top Closure Style\`,value:e.gableTopLock?\`gable-lock\`:\`standard\`,onChange:ev=>{let v=ev.target.value;n(t=>({...t,gableTopLock:v===\`gable-lock\`}))},className:\`w-full px-2 py-1 text-[11px] font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer\`,children:[(0,Z.jsx)(\`option\`,{value:\`standard\`,children:\`Standard Tuck-End\`}),(0,Z.jsx)(\`option\`,{value:\`gable-lock\`,children:\`Gable-Top Lock (A.20.75.03.01)\`})]})]}),e.boxType===\`basic\`&&(0,Z.jsxs)(\`div\`,{className:\`space-y-1.5 pt-1\`,`
);

// 23.4c (DS UI): Add interactive ECMA A.20.75.03.01 Gable-Top Lock parameter card directly in Main panel below Top Closure selector
patchExact(
  'Section 23.4c (DS): add interactive Gable-Top Lock (A.20.75.03.01) parameters card in Main panel',
  `children:\`Straight Tuck\`})]})]})]})]}),(0,Z.jsxs)(\`div\`,{className:\`pt-3 border-t`,
  `children:\`Straight Tuck\`})]})]})]}),!!(globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.isGableLockTopActive(e))&&(()=>{let gl=(t.resolved&&t.resolved.gableLock)||globalThis.__MSCAD_FIXES__.resolveGableLockParams(e);return(0,Z.jsxs)(\`div\`,{className:\`mt-1.5 border border-sky-200 bg-sky-50/40 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1 bg-sky-50 border-b border-sky-200/80 flex items-center justify-between\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-semibold text-slate-800\`,children:\`Gable-Top Lock (A.20.75.03.01)\`}),(0,Z.jsxs)(\`span\`,{className:\`text-[10px] font-mono text-sky-700\`,children:[\`PH1 \`,gl.PH1.toFixed(1),\` mm\`]})]}),(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1.5 space-y-1.5\`,children:[(0,Z.jsxs)(\`div\`,{className:\`grid grid-cols-2 gap-1.5\`,children:[(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsx)(\`span\`,{children:\`Gable H (PH1)\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto PH1\`,checked:e.gableHAuto!==!1,onChange:ev=>n(p=>({...p,gableHAuto:ev.target.checked,gableH:gl.PH1})),className:\`rounded border-slate-300 text-sky-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:1,min:gl.minPH1,max:400,value:e.gableHAuto===!1?(e.gableH??gl.PH1):gl.PH1,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,gableHAuto:!1,gableH:Math.max(gl.minPH1,Math.min(400,v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsx)(\`span\`,{children:\`Slit Len (CL)\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto CL = A/2\`,checked:e.gableSlitLenAuto!==!1,onChange:ev=>n(p=>({...p,gableSlitLenAuto:ev.target.checked,gableSlitLen:gl.CL})),className:\`rounded border-slate-300 text-sky-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:.5,min:10,max:Math.max(12,e.A-8),value:e.gableSlitLenAuto===!1?(e.gableSlitLen??gl.CL):gl.CL,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,gableSlitLenAuto:!1,gableSlitLen:Math.max(10,Math.min(Math.max(12,p.A-8),v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsx)(\`span\`,{children:\`Slit Offset (VCO)\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto VCO = PH1/2\`,checked:e.gableSlitOffsetAuto!==!1,onChange:ev=>n(p=>({...p,gableSlitOffsetAuto:ev.target.checked,gableSlitOffset:gl.VCO})),className:\`rounded border-slate-300 text-sky-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:.5,min:8,max:Math.max(10,gl.PH1-8),value:e.gableSlitOffsetAuto===!1?(e.gableSlitOffset??gl.VCO):gl.VCO,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,gableSlitOffsetAuto:!1,gableSlitOffset:Math.max(8,Math.min(Math.max(10,gl.PH1-8),v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsx)(\`span\`,{children:\`Tongue H (TPH)\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto TPH = PH1 - VCO\`,checked:e.gableTongueHAuto!==!1,onChange:ev=>n(p=>({...p,gableTongueHAuto:ev.target.checked,gableTongueH:gl.TPH})),className:\`rounded border-slate-300 text-sky-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:.5,min:8,max:Math.round(gl.PH1*1.25),value:e.gableTongueHAuto===!1?(e.gableTongueH??gl.TPH):gl.TPH,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,gableTongueHAuto:!1,gableTongueH:Math.max(8,Math.min(Math.round(gl.PH1*1.25),v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]})]}),(0,Z.jsxs)(\`div\`,{className:\`grid grid-cols-3 gap-1 pt-1 border-t border-sky-200/60 text-[10px] font-mono text-slate-600\`,children:[(0,Z.jsxs)(\`span\`,{children:[\`TopW \`,gl.TopW.toFixed(1)]}),(0,Z.jsxs)(\`span\`,{children:[\`ChordD \`,gl.ChordD.toFixed(2)]}),(0,Z.jsxs)(\`span\`,{children:[\`Ridge \`,gl.ridgeHeight.toFixed(1)]})]})]})]})})()]}),(0,Z.jsxs)(\`div\`,{className:\`pt-3 border-t`
);

// ============================================================================
// SECTION 24: ENGVIEW EVF11790 (Arch Carry-Handle Top Closure)
//             & ENGVIEW EVF12080 (Dispenser with Tapered Top)
// ============================================================================

// 24.1 (gr): Add default parameters for EVF11790 Arch Carry-Handle & EVF12080 Tapered Dispenser
patchExact(
  'Section 24.1 (gr): add default parameters for EVF11790 arch carry-handle (including editable CHBW) and EVF12080 tapered dispenser',
  `gableTopLock:!1,gableHAuto:!0,gableH:80,gableSlitLenAuto:!0,gableSlitLen:45,gableSlitOffsetAuto:!0,gableSlitOffset:40,gableTongueHAuto:!0,gableTongueH:40,`,
  `gableTopLock:!1,gableHAuto:!0,gableH:80,gableSlitLenAuto:!0,gableSlitLen:45,gableSlitOffsetAuto:!0,gableSlitOffset:40,gableTongueHAuto:!0,gableTongueH:40,archHandleTop:!1,archCrownAuto:!0,archCrown:40,archBandHAuto:!0,archBandH:80.34,archHandleHAuto:!0,archHandleH:40,archFingerLenAuto:!0,archFingerLen:70,archFingerHAuto:!0,archFingerH:25,dispenserFrontHAuto:!0,dispenserFrontH:210,dispenserHopperHAuto:!0,dispenserHopperH:105,dispenserTiltDeg:50,`
);

// 24.2 (Or): Suppress conflicting hanger & tuck-lock when EVF11790 Arch Carry-Handle is active
patchExact(
  'Section 24.2 (Or): suppress conflicting hanger and tuck-lock when EVF11790 arch carry-handle is active',
  `msGableOn=!!(globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.isGableLockTopActive(e)),`,
  `msGableOn=!!(globalThis.__MSCAD_FIXES__&&(globalThis.__MSCAD_FIXES__.isGableLockTopActive(e)||globalThis.__MSCAD_FIXES__.isArchHandleTopActive(e))),`
);

// 24.3a (ki): Track msArchActive / msArchRes alongside gable-lock
patchExact(
  'Section 24.3a (ki): initialize EVF11790 arch carry-handle state variables',
  `msGableActive=!!(globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.isGableLockTopActive(t)),msGableRes=null;`,
  `msGableActive=!!(globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.isGableLockTopActive(t)),msGableRes=null,msArchActive=!!(globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.isArchHandleTopActive(t)),msArchRes=null;`
);

// 24.3b (ki): Register arch-handle in Zn and dispatch across basic, tuck-end, crash-lock, and snap-lock
patchExact(
  'Section 24.3b (ki): dispatch EVF11790 arch carry-handle closure on basic, tuck-end, crash-lock, and snap-lock',
  `"gable-lock":()=>{msGableRes=globalThis.__MSCAD_FIXES__.emitGableLockTopClosure({params:t,H:g,hn,mn,GL:se,GLA1:le,d:a,lidPanelIndex:w,paths:vn,dimensions:yn,showGlueMarks:t.showGlueMarks,emitSmartSideGlueMarksInPoly:msGLMarks})},"snap-lock":()=>Gn(g,1),open:()=>{vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[0],g),Y(hn[2],g))]}),xn(hn[2],hn[3],g,g*.42),vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[3],g),Y(hn[4],g))]})}};((n={basic:()=>{var e;return((e=Zn[T])==null?Zn.open:e)()},"simple-carton":()=>Vn(g,1,!0),"seal-end":()=>Xn(g,1,!0)}[t.boxType])==null?(()=>msGableActive?Zn[\`gable-lock\`]():Bn(g,1,w,!0)):n)();`,
  `"gable-lock":()=>{msGableRes=globalThis.__MSCAD_FIXES__.emitGableLockTopClosure({params:t,H:g,hn,mn,GL:se,GLA1:le,d:a,lidPanelIndex:w,paths:vn,dimensions:yn,showGlueMarks:t.showGlueMarks,emitSmartSideGlueMarksInPoly:msGLMarks})},"arch-handle":()=>{msArchRes=globalThis.__MSCAD_FIXES__.emitArchHandleTopClosure({params:t,H:g,hn,mn,d:a,paths:vn,dimensions:yn})},"snap-lock":()=>Gn(g,1),open:()=>{vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[0],g),Y(hn[2],g))]}),xn(hn[2],hn[3],g,g*.42),vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[3],g),Y(hn[4],g))]})}};((n={basic:()=>{var e;return((e=Zn[T])==null?Zn.open:e)()},"simple-carton":()=>Vn(g,1,!0),"seal-end":()=>Xn(g,1,!0)}[t.boxType])==null?(()=>msGableActive?Zn[\`gable-lock\`]():msArchActive?Zn[\`arch-handle\`]():Bn(g,1,w,!0)):n)();`
);

// 24.3c (ki): Attach archHandle resolved formulas and 3D foldPlanByCrease on return
patchExact(
  'Section 24.3c (ki): attach EVF11790 archHandle resolved formulas and 3D foldPlanByCrease on return',
  `...(msGableRes?{gableLock:msGableRes.resolvedGable,foldPlanByCrease:msGableRes.foldPlanByCrease}:{}),`,
  `...(msGableRes?{gableLock:msGableRes.resolvedGable,foldPlanByCrease:msGableRes.foldPlanByCrease}:{}),...(msArchRes?{archHandle:msArchRes.resolvedArchHandle,foldPlanByCrease:msArchRes.foldPlanByCrease}:{}),`
);

// 24.4a (DS UI): Add Arch Carry-Handle (EVF11790) to Four-Panel Tube (basic) Top Closure dropdown
patchExact(
  'Section 24.4a (DS): add Arch Carry-Handle (EVF11790) to basic Top Closure dropdown',
  `(0,Z.jsx)(\`option\`,{value:\`gable-lock\`,children:\`Gable-Top Lock (A.20.75.03.01)\`}),(0,Z.jsx)(\`option\`,{value:\`snap-lock\`,children:\`Snap-Lock (1-2-3)\`})`,
  `(0,Z.jsx)(\`option\`,{value:\`gable-lock\`,children:\`Gable-Top Lock (A.20.75.03.01)\`}),(0,Z.jsx)(\`option\`,{value:\`arch-handle\`,children:\`Arch Carry-Handle (EVF11790)\`}),(0,Z.jsx)(\`option\`,{value:\`snap-lock\`,children:\`Snap-Lock (1-2-3)\`})`
);

// 24.4b (DS UI): Add Arch Carry-Handle (EVF11790) to Tuck-End, Crash-Lock, and Snap-Lock Top Closure Style selector
patchExact(
  'Section 24.4b (DS): add Arch Carry-Handle (EVF11790) to tuck-end, crash-lock, and snap-lock Top Closure Style selector',
  `{"aria-label":\`Top Closure Style\`,value:e.gableTopLock?\`gable-lock\`:\`standard\`,onChange:ev=>{let v=ev.target.value;n(t=>({...t,gableTopLock:v===\`gable-lock\`}))},className:\`w-full px-2 py-1 text-[11px] font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer\`,children:[(0,Z.jsx)(\`option\`,{value:\`standard\`,children:\`Standard Tuck-End\`}),(0,Z.jsx)(\`option\`,{value:\`gable-lock\`,children:\`Gable-Top Lock (A.20.75.03.01)\`})]}`,
  `{"aria-label":\`Top Closure Style\`,value:e.gableTopLock?\`gable-lock\`:e.archHandleTop?\`arch-handle\`:\`standard\`,onChange:ev=>{let v=ev.target.value;n(t=>({...t,gableTopLock:v===\`gable-lock\`,archHandleTop:v===\`arch-handle\`}))},className:\`w-full px-2 py-1 text-[11px] font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer\`,children:[(0,Z.jsx)(\`option\`,{value:\`standard\`,children:\`Standard Tuck-End\`}),(0,Z.jsx)(\`option\`,{value:\`gable-lock\`,children:\`Gable-Top Lock (A.20.75.03.01)\`}),(0,Z.jsx)(\`option\`,{value:\`arch-handle\`,children:\`Arch Carry-Handle (EVF11790)\`})]}`
);

// 24.4c (DS UI): Add interactive EVF11790 Arch Carry-Handle & EVF12080 Dispenser parameter cards in Main panel
patchExact(
  'Section 24.4c (DS): add interactive EVF11790 Arch Carry-Handle (with editable CHBW & HL) and EVF12080 Dispenser parameter cards in Main panel',
  `(0,Z.jsxs)(\`span\`,{children:[\`Ridge \`,gl.ridgeHeight.toFixed(1)]})]})]})]})})()]}),(0,Z.jsxs)(\`div\`,{className:\`pt-3 border-t`,
  `(0,Z.jsxs)(\`span\`,{children:[\`Ridge \`,gl.ridgeHeight.toFixed(1)]})]})]})]})})(),!!(globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.isArchHandleTopActive(e))&&(()=>{let ah=(t.resolved&&t.resolved.archHandle)||globalThis.__MSCAD_FIXES__.resolveArchHandleParams(e);return(0,Z.jsxs)(\`div\`,{"data-testid":\`arch-handle-card\`,className:\`mt-1.5 border border-emerald-200 bg-emerald-50/40 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1 bg-emerald-50 border-b border-emerald-200/80 flex items-center justify-between\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-semibold text-slate-800\`,children:\`Arch Carry-Handle (EVF11790)\`}),(0,Z.jsxs)(\`span\`,{className:\`text-[10px] font-mono text-emerald-700\`,children:[\`TFH \`,ah.TFH.toFixed(1),\` mm\`]})]}),(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1.5 space-y-1.5\`,children:[(0,Z.jsxs)(\`div\`,{className:\`grid grid-cols-2 gap-1.5\`,children:[(0,Z.jsxs)(\`label\`,{"data-param-code":\`CHArcD\`,className:\`block text-[10px] font-medium text-slate-600\`,title:\`CHArcD · Provenance: active · Bounds: \${ah.minCrown}–\${ah.maxCrown} mm (EngView EVF11790)\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsxs)(\`span\`,{children:[\`Arch Rise (\`,(0,Z.jsx)(\`span\`,{className:\`font-mono\`,children:\`CHArcD\`}),\`)\`]}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto CHArcD\`,checked:e.archCrownAuto!==!1,onChange:ev=>n(p=>({...p,archCrownAuto:ev.target.checked,archCrown:ah.CHArcD})),className:\`rounded border-slate-300 text-emerald-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,"aria-label":\`Param CHArcD\`,"data-param-code":\`CHArcD\`,"data-bound-source":\`EngView EVF11790\`,step:1,min:ah.minCrown,max:ah.maxCrown,value:e.archCrownAuto===!1?(e.archCrown??ah.CHArcD):ah.CHArcD,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,archCrownAuto:!1,archCrown:Math.max(ah.minCrown,Math.min(ah.maxCrown,v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`label\`,{"data-param-code":\`CHBW\`,className:\`block text-[10px] font-medium text-slate-600\`,title:\`CHBW · Provenance: active · Bounds: \${ah.minCHBW??20}–\${ah.maxCHBW??240} mm (EngView EVF11790)\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsxs)(\`span\`,{children:[\`Band H (\`,(0,Z.jsx)(\`span\`,{className:\`font-mono\`,children:\`CHBW\`}),\`)\`]}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto CHBW\`,checked:e.archBandHAuto!==!1,onChange:ev=>n(p=>({...p,archBandHAuto:ev.target.checked,archBandH:ah.autoCHBW??ah.CHBW,CHBW:ah.autoCHBW??ah.CHBW})),className:\`rounded border-slate-300 text-emerald-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,"aria-label":\`Param CHBW\`,"data-param-code":\`CHBW\`,"data-bound-source":\`EngView EVF11790\`,step:.5,min:ah.minCHBW??20,max:ah.maxCHBW??240,value:e.archBandHAuto===!1?(e.archBandH??e.CHBW??ah.CHBW):ah.CHBW,onChange:ev=>{let v=parseFloat(ev.target.value);if(Number.isFinite(v)){let c=Math.max(ah.minCHBW??20,Math.min(ah.maxCHBW??240,v));n(p=>({...p,archBandHAuto:!1,archBandH:c,CHBW:c}))}},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`label\`,{"data-param-code":\`CHH\`,className:\`block text-[10px] font-medium text-slate-600\`,title:\`CHH · Provenance: active · Bounds: 18–85 mm (EngView EVF11790)\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsxs)(\`span\`,{children:[\`Handle H (\`,(0,Z.jsx)(\`span\`,{className:\`font-mono\`,children:\`CHH\`}),\`)\`]}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto CHH\`,checked:e.archHandleHAuto!==!1,onChange:ev=>n(p=>({...p,archHandleHAuto:ev.target.checked,archHandleH:ah.CHH})),className:\`rounded border-slate-300 text-emerald-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,"aria-label":\`Param CHH\`,"data-param-code":\`CHH\`,"data-bound-source":\`EngView EVF11790\`,step:1,min:18,max:85,value:e.archHandleHAuto===!1?(e.archHandleH??ah.CHH):ah.CHH,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,archHandleHAuto:!1,archHandleH:Math.max(18,Math.min(85,v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`label\`,{"data-param-code":\`HL\`,className:\`block text-[10px] font-medium text-slate-600\`,title:\`HL · Provenance: active · Bounds: 16–\${Math.max(24,e.A-24)} mm (EngView EVF11790)\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsxs)(\`span\`,{children:[\`Finger W (\`,(0,Z.jsx)(\`span\`,{className:\`font-mono\`,children:\`HL\`}),\`)\`]}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto HL\`,checked:e.archFingerLenAuto!==!1,onChange:ev=>n(p=>({...p,archFingerLenAuto:ev.target.checked,archFingerLen:ah.HL,HL:ah.HL})),className:\`rounded border-slate-300 text-emerald-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,"aria-label":\`Param HL\`,"data-param-code":\`HL\`,"data-bound-source":\`EngView EVF11790\`,step:1,min:16,max:Math.max(24,e.A-24),value:e.archFingerLenAuto===!1?(e.archFingerLen??e.HL??ah.HL):ah.HL,onChange:ev=>{let v=parseFloat(ev.target.value);if(Number.isFinite(v)){let c=Math.max(16,Math.min(Math.max(24,e.A-24),v));n(p=>({...p,archFingerLenAuto:!1,archFingerLen:c,HL:c}))}},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`label\`,{"data-param-code":\`HW\`,className:\`block text-[10px] font-medium text-slate-600 col-span-2\`,title:\`HW · Provenance: active · Bounds: 10–\${Math.max(14,ah.CHH-7)} mm (EngView EVF11790)\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsxs)(\`span\`,{children:[\`Finger H (\`,(0,Z.jsx)(\`span\`,{className:\`font-mono\`,children:\`HW\`}),\`)\`]}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto HW\`,checked:e.archFingerHAuto!==!1,onChange:ev=>n(p=>({...p,archFingerHAuto:ev.target.checked,archFingerH:ah.HW,HW:ah.HW})),className:\`rounded border-slate-300 text-emerald-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,"aria-label":\`Param HW\`,"data-param-code":\`HW\`,"data-bound-source":\`EngView EVF11790\`,step:1,min:10,max:Math.max(14,ah.CHH-7),value:e.archFingerHAuto===!1?(e.archFingerH??e.HW??ah.HW):ah.HW,onChange:ev=>{let v=parseFloat(ev.target.value);if(Number.isFinite(v)){let c=Math.max(10,Math.min(Math.max(14,ah.CHH-7),v));n(p=>({...p,archFingerHAuto:!1,archFingerH:c,HW:c}))}},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]})]}),(0,Z.jsxs)(\`div\`,{className:\`grid grid-cols-3 gap-1 pt-1 border-t border-emerald-200/60 text-[10px] font-mono text-slate-600\`,children:[(0,Z.jsxs)(\`span\`,{children:[\`CHBW \`,ah.CHBW.toFixed(2)]}),(0,Z.jsxs)(\`span\`,{children:[\`Slot \`,ah.TL.toFixed(0),\`×\`,ah.TW.toFixed(1)]}),(0,Z.jsxs)(\`span\`,{children:[\`Ridge \`,ah.ridgeHeight.toFixed(1)]})]})]})]})})(),e.boxType===\`dispenser-tapered-top\`&&(()=>{let dp=(t.resolved&&t.resolved.dispenser)||{H1:Math.round(e.H*.75),DrH:Math.round(e.H*.375),LH:Math.hypot(e.B,e.H*.25)-e.d,alphaDeg:61.7,cheekW:Math.round(e.H*.375*.7),hopperTiltDeg:e.dispenserTiltDeg||50};return(0,Z.jsxs)(\`div\`,{className:\`mt-1.5 border border-indigo-200 bg-indigo-50/40 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1 bg-indigo-50 border-b border-indigo-200/80 flex items-center justify-between\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-semibold text-slate-800\`,children:\`Tapered Dispenser (EVF12080)\`}),(0,Z.jsxs)(\`span\`,{className:\`text-[10px] font-mono text-indigo-700\`,children:[\`α \`,Number(dp.alphaDeg).toFixed(1),\`°\`]})]}),(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1.5 space-y-1.5\`,children:[(0,Z.jsxs)(\`div\`,{className:\`grid grid-cols-3 gap-1.5\`,children:[(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsx)(\`span\`,{children:\`Front H1\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto H1 = 0.75*H\`,checked:e.dispenserFrontHAuto!==!1,onChange:ev=>n(p=>({...p,dispenserFrontHAuto:ev.target.checked,dispenserFrontH:dp.H1})),className:\`rounded border-slate-300 text-indigo-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:2,min:Math.round(e.H*.45),max:Math.round(e.H-15),value:e.dispenserFrontHAuto===!1?(e.dispenserFrontH??dp.H1):dp.H1,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,dispenserFrontHAuto:!1,dispenserFrontH:Math.max(Math.round(p.H*.45),Math.min(Math.round(p.H-15),v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsx)(\`span\`,{children:\`Bin DrH\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto DrH = H1/2\`,checked:e.dispenserHopperHAuto!==!1,onChange:ev=>n(p=>({...p,dispenserHopperHAuto:ev.target.checked,dispenserHopperH:dp.DrH})),className:\`rounded border-slate-300 text-indigo-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:2,min:30,max:Math.round(dp.H1*.65),value:e.dispenserHopperHAuto===!1?(e.dispenserHopperH??dp.DrH):dp.DrH,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,dispenserHopperHAuto:!1,dispenserHopperH:Math.max(30,Math.min(Math.round(dp.H1*.65),v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsx)(\`span\`,{className:\`block mb-0.5\`,children:\`3D Tilt (°)\`}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:5,min:20,max:88,value:e.dispenserTiltDeg??50,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,dispenserTiltDeg:Math.max(20,Math.min(88,v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]})]}),(0,Z.jsxs)(\`div\`,{className:\`grid grid-cols-3 gap-1 pt-1 border-t border-indigo-200/60 text-[10px] font-mono text-slate-600\`,children:[(0,Z.jsxs)(\`span\`,{children:[\`LH \`,Number(dp.LH).toFixed(1)]}),(0,Z.jsxs)(\`span\`,{children:[\`Cheek \`,Number(dp.cheekW).toFixed(1)]}),(0,Z.jsxs)(\`span\`,{children:[\`H1 \`,Number(dp.H1).toFixed(0)]})]})]})]})})()]}),(0,Z.jsxs)(\`div\`,{className:\`pt-3 border-t`
);

// ============================================================================
// SECTION 25: Unified Mix-and-Match Top & Bottom Closures,
//             New ECMA Closures (Seal-End, Petal Pinwheel A20.70,
//             Tear-Strip A20.50, Dust-Lock A20.22),
//             and Production 1-Up & Montage PDF Deliverables
// ============================================================================

// 25.1 (gr): Add default parameters for unified closures, new closures, PDQ display, and 1-Up PDF bleed guides
patchExact(
  'Section 25.1 (gr): add default parameters for unified Top/Bottom closures, Petal/Tear-Strip/Dust-Lock, PDQ Display, and 1-Up PDF bleed guides',
  `dispenserFrontHAuto:!0,dispenserFrontH:210,dispenserHopperHAuto:!0,dispenserHopperH:105,dispenserTiltDeg:50,`,
  `dispenserFrontHAuto:!0,dispenserFrontH:210,dispenserHopperHAuto:!0,dispenserHopperH:105,dispenserTiltDeg:50,topClosureOverride:\`standard\`,bottomClosureOverride:\`default\`,petalHAuto:!0,petalH:52,tearStripHAuto:!0,tearStripH:12,dustLockEarAuto:!0,dustLockEarW:4,pdfShowBleedGuides:!1,displayFrontH:48,headerH:96,`
);

// 25.2 (Or): Suppress conflicting hanger & tuck-lock whenever any custom top closure is active
patchExact(
  'Section 25.2 (Or): suppress conflicting hanger and tuck-lock for all custom top closures',
  `msGableOn=!!(globalThis.__MSCAD_FIXES__&&(globalThis.__MSCAD_FIXES__.isGableLockTopActive(e)||globalThis.__MSCAD_FIXES__.isArchHandleTopActive(e))),`,
  `msGableOn=!!(globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.isCustomTopClosureActive===\`function\`?globalThis.__MSCAD_FIXES__.isCustomTopClosureActive(e):(globalThis.__MSCAD_FIXES__&&(globalThis.__MSCAD_FIXES__.isGableLockTopActive(e)||globalThis.__MSCAD_FIXES__.isArchHandleTopActive(e)))),`
);

// 25.3a (ki): Initialize state holders for Petal Pinwheel, Tear-Strip, and Dust-Lock closures
patchExact(
  'Section 25.3a (ki): initialize Petal Pinwheel, Tear-Strip, and Dust-Lock closure result holders',
  `msArchActive=!!(globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.isArchHandleTopActive(t)),msArchRes=null;`,
  `msArchActive=!!(globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.isArchHandleTopActive(t)),msArchRes=null,msPetalRes=null,msTearRes=null,msDustLockRes=null;`
);

// 25.3b (ki): Register seal-end, petal-pinwheel, tear-strip, dust-lock in Zn and seal-end in er, with unified Top & Bottom closure dispatch across basic, tuck-end, crash-lock, snap-lock
patchExact(
  'Section 25.3b (ki): wire unified Top & Bottom closures (Seal-End, Petal Pinwheel, Tear-Strip, Dust-Lock) across basic, tuck-end, crash-lock, and snap-lock',
  `"arch-handle":()=>{msArchRes=globalThis.__MSCAD_FIXES__.emitArchHandleTopClosure({params:t,H:g,hn,mn,d:a,paths:vn,dimensions:yn})},"snap-lock":()=>Gn(g,1),open:()=>{vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[0],g),Y(hn[2],g))]}),xn(hn[2],hn[3],g,g*.42),vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[3],g),Y(hn[4],g))]})}};((n={basic:()=>{var e;return((e=Zn[T])==null?Zn.open:e)()},"simple-carton":()=>Vn(g,1,!0),"seal-end":()=>Xn(g,1,!0)}[t.boxType])==null?(()=>msGableActive?Zn[\`gable-lock\`]():msArchActive?Zn[\`arch-handle\`]():Bn(g,1,w,!0)):n)();let Qn=T!==\`stepped-flaps\`&&T!==\`tapered-flaps\`&&T!==\`rsc\`&&T!==\`tuck\`,er={tuck:()=>Bn(0,-1,D,Qn),"crash-lock":()=>Jn(),"snap-lock":()=>Gn(0,-1),rsc:()=>Vn(0,-1,Qn),"stepped-flaps":()=>Hn(0,-1,Qn),"tapered-flaps":()=>Un(0,-1,Qn),open:()=>{vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[0],0),Y(hn[4],0))]})}};((r={basic:()=>{var e;return((e=er[E])==null?er.open:e)()},"simple-carton":()=>Vn(0,-1,!1),"seal-end":()=>Xn(0,-1,!1),"tuck-end":()=>Bn(0,-1,D,!1),"snap-lock":()=>Gn(0,-1)}[t.boxType])==null?(()=>Jn()):r)()`,
  `"arch-handle":()=>{msArchRes=globalThis.__MSCAD_FIXES__.emitArchHandleTopClosure({params:t,H:g,hn,mn,d:a,paths:vn,dimensions:yn})},"seal-end":()=>Xn(g,1,!0),"petal-pinwheel":()=>{msPetalRes=globalThis.__MSCAD_FIXES__.emitPetalPinwheelTopClosure({params:t,H:g,hn,mn,d:a,paths:vn,dimensions:yn})},"tear-strip":()=>{msTearRes=globalThis.__MSCAD_FIXES__.emitTearStripTopClosure({params:t,H:g,hn,mn,d:a,lidPanelIndex:w,paths:vn,dimensions:yn})},"dust-lock":()=>{msDustLockRes=globalThis.__MSCAD_FIXES__.emitDustLockTopClosure({params:t,H:g,hn,mn,d:a,lidPanelIndex:w,TEH:P,DFH:K,paths:vn,dimensions:yn})},"snap-lock":()=>Gn(g,1),open:()=>{vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[0],g),Y(hn[2],g))]}),xn(hn[2],hn[3],g,g*.42),vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[3],g),Y(hn[4],g))]})}};let msTopKey=globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.resolveUnifiedTopClosure===\`function\`?globalThis.__MSCAD_FIXES__.resolveUnifiedTopClosure(t):(t.boxType===\`basic\`?T:msGableActive?\`gable-lock\`:msArchActive?\`arch-handle\`:\`tuck\`);((n={"simple-carton":()=>Vn(g,1,!0),"seal-end":()=>Xn(g,1,!0)}[t.boxType])==null?(()=>((Zn[msTopKey])==null?Zn.tuck:Zn[msTopKey])()):n)();let Qn=msTopKey!==\`stepped-flaps\`&&msTopKey!==\`tapered-flaps\`&&msTopKey!==\`rsc\`&&msTopKey!==\`tuck\`&&msTopKey!==\`seal-end\`&&msTopKey!==\`dust-lock\`,er={tuck:()=>Bn(0,-1,D,Qn),"crash-lock":()=>Jn(),"snap-lock":()=>Gn(0,-1),"seal-end":()=>Xn(0,-1,Qn),rsc:()=>Vn(0,-1,Qn),"stepped-flaps":()=>Hn(0,-1,Qn),"tapered-flaps":()=>Un(0,-1,Qn),open:()=>{vn.push({type:\`cut\`,segments:[X(\`cut\`,Y(hn[0],0),Y(hn[4],0))]})}};let msBotKey=globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.resolveUnifiedBottomClosure===\`function\`?globalThis.__MSCAD_FIXES__.resolveUnifiedBottomClosure(t):(t.boxType===\`basic\`?E:t.boxType===\`tuck-end\`?\`tuck\`:t.boxType===\`snap-lock\`?\`snap-lock\`:\`crash-lock\`);((r={"simple-carton":()=>Vn(0,-1,!1),"seal-end":()=>Xn(0,-1,!1)}[t.boxType])==null?(()=>((er[msBotKey])==null?er.open:er[msBotKey])()):r)()`
);

// 25.3c (ki): Attach Petal Pinwheel, Tear-Strip, and Dust-Lock resolved metadata and 3D fold plans
patchExact(
  'Section 25.3c (ki): attach Petal Pinwheel, Tear-Strip, and Dust-Lock resolved formulas and 3D foldPlanByCrease',
  `...(msArchRes?{archHandle:msArchRes.resolvedArchHandle,foldPlanByCrease:msArchRes.foldPlanByCrease}:{}),`,
  `...(msArchRes?{archHandle:msArchRes.resolvedArchHandle,foldPlanByCrease:msArchRes.foldPlanByCrease}:{}),...(msPetalRes?{petalPinwheel:msPetalRes.resolvedPetal,foldPlanByCrease:msPetalRes.foldPlanByCrease}:{}),...(msTearRes?{tearStrip:msTearRes.resolvedTearStrip,foldPlanByCrease:msTearRes.foldPlanByCrease}:{}),...(msDustLockRes?{dustLock:msDustLockRes.resolvedDustLock,foldPlanByCrease:msDustLockRes.foldPlanByCrease}:{}),`
);

// 25.4a (DS UI): Add new closures to Four-Panel Tube (basic) Top & Bottom Closure dropdowns
patchExact(
  'Section 25.4a1 (DS): add Seal-End, Dust-Lock, Petal Pinwheel, and Tear-Strip to basic Top Closure dropdown',
  `(0,Z.jsx)(\`option\`,{value:\`arch-handle\`,children:\`Arch Carry-Handle (EVF11790)\`}),(0,Z.jsx)(\`option\`,{value:\`snap-lock\`,children:\`Snap-Lock (1-2-3)\`})`,
  `(0,Z.jsx)(\`option\`,{value:\`seal-end\`,children:\`Seal-End Glued (ECMA A10)\`}),(0,Z.jsx)(\`option\`,{value:\`dust-lock\`,children:\`Tuck-In Dust-Lock (A20.22)\`}),(0,Z.jsx)(\`option\`,{value:\`petal-pinwheel\`,children:\`Petal Pinwheel (ECMA A20.70)\`}),(0,Z.jsx)(\`option\`,{value:\`tear-strip\`,children:\`Tear-Strip Easy-Open (A20.50)\`}),(0,Z.jsx)(\`option\`,{value:\`arch-handle\`,children:\`Arch Carry-Handle (EVF11790)\`}),(0,Z.jsx)(\`option\`,{value:\`snap-lock\`,children:\`Snap-Lock (1-2-3)\`})`
);
patchExact(
  'Section 25.4a2 (DS): add Seal-End Glued to basic Bottom Closure dropdown',
  `(0,Z.jsx)(\`option\`,{value:\`snap-lock\`,children:\`Snap-Lock (1-2-3)\`}),(0,Z.jsx)(\`option\`,{value:\`rsc\`,children:\`Carton Flaps (RSC)\`})`,
  `(0,Z.jsx)(\`option\`,{value:\`snap-lock\`,children:\`Snap-Lock (1-2-3)\`}),(0,Z.jsx)(\`option\`,{value:\`seal-end\`,children:\`Seal-End Glued (ECMA A10)\`}),(0,Z.jsx)(\`option\`,{value:\`rsc\`,children:\`Carton Flaps (RSC)\`})`
);

// 25.4b (DS UI): Upgrade tuck-end, crash-lock, and snap-lock closure selector into unified 2-column Top + Bottom closure switcher
patchExact(
  'Section 25.4b (DS): upgrade tuck-end, crash-lock, and snap-lock to unified Top & Bottom closure switcher',
  `[\`tuck-end\`,\`crash-lock\`,\`snap-lock\`].includes(e.boxType)&&(0,Z.jsxs)(\`div\`,{className:\`pt-1\`,children:[(0,Z.jsx)(\`label\`,{className:\`block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5\`,children:\`Top Closure\`}),(0,Z.jsxs)(\`select\`,{"aria-label":\`Top Closure Style\`,value:e.gableTopLock?\`gable-lock\`:e.archHandleTop?\`arch-handle\`:\`standard\`,onChange:ev=>{let v=ev.target.value;n(t=>({...t,gableTopLock:v===\`gable-lock\`,archHandleTop:v===\`arch-handle\`}))},className:\`w-full px-2 py-1 text-[11px] font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer\`,children:[(0,Z.jsx)(\`option\`,{value:\`standard\`,children:\`Standard Tuck-End\`}),(0,Z.jsx)(\`option\`,{value:\`gable-lock\`,children:\`Gable-Top Lock (A.20.75.03.01)\`}),(0,Z.jsx)(\`option\`,{value:\`arch-handle\`,children:\`Arch Carry-Handle (EVF11790)\`})]})]})`,
  `[\`tuck-end\`,\`crash-lock\`,\`snap-lock\`].includes(e.boxType)&&(0,Z.jsxs)(\`div\`,{className:\`grid grid-cols-2 gap-1.5 pt-1\`,children:[(0,Z.jsxs)(\`div\`,{children:[(0,Z.jsx)(\`label\`,{className:\`block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5\`,children:\`Top Closure\`}),(0,Z.jsxs)(\`select\`,{"aria-label":\`Top Closure Style\`,value:(()=>{let k=globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.resolveUnifiedTopClosure?globalThis.__MSCAD_FIXES__.resolveUnifiedTopClosure(e):(e.gableTopLock?\`gable-lock\`:e.archHandleTop?\`arch-handle\`:\`tuck\`);return k===\`tuck\`?\`standard\`:k})(),onChange:ev=>{let v=ev.target.value;n(t=>({...t,topClosureOverride:v,gableTopLock:v===\`gable-lock\`,archHandleTop:v===\`arch-handle\`}))},className:\`w-full px-2 py-1 text-[11px] font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer\`,children:[(0,Z.jsx)(\`option\`,{value:\`standard\`,children:\`Standard Tuck-End\`}),(0,Z.jsx)(\`option\`,{value:\`seal-end\`,children:\`Seal-End Glued (A10)\`}),(0,Z.jsx)(\`option\`,{value:\`dust-lock\`,children:\`Dust-Lock Tongue (A20.22)\`}),(0,Z.jsx)(\`option\`,{value:\`petal-pinwheel\`,children:\`Petal Pinwheel (A20.70)\`}),(0,Z.jsx)(\`option\`,{value:\`tear-strip\`,children:\`Tear-Strip Open (A20.50)\`}),(0,Z.jsx)(\`option\`,{value:\`gable-lock\`,children:\`Gable-Top Lock (A.20.75)\`}),(0,Z.jsx)(\`option\`,{value:\`arch-handle\`,children:\`Arch Handle (EVF11790)\`}),(0,Z.jsx)(\`option\`,{value:\`carry-handle\`,children:\`Carry-Handle End\`}),(0,Z.jsx)(\`option\`,{value:\`snap-lock\`,children:\`Snap-Lock (1-2-3)\`}),(0,Z.jsx)(\`option\`,{value:\`open\`,children:\`Open Edge\`})]})]}),(0,Z.jsxs)(\`div\`,{children:[(0,Z.jsx)(\`label\`,{className:\`block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5\`,children:\`Bottom Closure\`}),(0,Z.jsxs)(\`select\`,{"aria-label":\`Bottom Closure Style\`,value:e.bottomClosureOverride||\`default\`,onChange:ev=>{let v=ev.target.value;n(t=>{let glA1=t.GLA1,eff=v===\`default\`?(t.boxType===\`crash-lock\`?\`crash-lock\`:t.boxType===\`snap-lock\`?\`snap-lock\`:\`tuck\`):v;return eff===\`crash-lock\`&&Math.abs(glA1-75)<.01?glA1=45:eff!==\`crash-lock\`&&Math.abs(glA1-45)<.01&&(glA1=75),{...t,bottomClosureOverride:v,GLA1:glA1}})},className:\`w-full px-2 py-1 text-[11px] font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer\`,children:[(0,Z.jsx)(\`option\`,{value:\`default\`,children:\`Native Default\`}),(0,Z.jsx)(\`option\`,{value:\`tuck\`,children:\`Tuck-End + Dust\`}),(0,Z.jsx)(\`option\`,{value:\`crash-lock\`,children:\`Crash-Lock Bottom\`}),(0,Z.jsx)(\`option\`,{value:\`snap-lock\`,children:\`Snap-Lock (1-2-3)\`}),(0,Z.jsx)(\`option\`,{value:\`seal-end\`,children:\`Seal-End Glued (A10)\`}),(0,Z.jsx)(\`option\`,{value:\`open\`,children:\`Open Edge\`})]})]})]})`
);

// 25.4c (DS UI): Add contextual parameter cards for Petal Pinwheel, Tear-Strip, Dust-Lock, PDQ Display + 1-Up PDF 3 mm Bleed & Safe-Margin toggle
patchExact(
  'Section 25.4c (DS): add interactive cards for Petal Pinwheel, Tear-Strip, Dust-Lock, Counter Display, and 1-Up PDF bleed/safe guide toggle',
  `(0,Z.jsxs)(\`span\`,{children:[\`H1 \`,Number(dp.H1).toFixed(0)]})]})]})]})})()]}),(0,Z.jsxs)(\`div\`,{className:\`pt-3 border-t`,
  `(0,Z.jsxs)(\`span\`,{children:[\`H1 \`,Number(dp.H1).toFixed(0)]})]})]})]})})(),(()=>{let tk=globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.resolveUnifiedTopClosure?globalThis.__MSCAD_FIXES__.resolveUnifiedTopClosure(e):\`standard\`;return tk===\`petal-pinwheel\`&&(()=>{let pt=(t.resolved&&t.resolved.petalPinwheel)||globalThis.__MSCAD_FIXES__.resolvePetalPinwheelParams(e);return(0,Z.jsxs)(\`div\`,{className:\`mt-1.5 border border-violet-200 bg-violet-50/40 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1 bg-violet-50 border-b border-violet-200/80 flex items-center justify-between\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-semibold text-slate-800\`,children:\`Petal Pinwheel (ECMA A20.70)\`}),(0,Z.jsxs)(\`span\`,{className:\`text-[10px] font-mono text-violet-700\`,children:[\`H \`,pt.petalH.toFixed(1),\` mm\`]})]}),(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1.5 grid grid-cols-2 gap-1.5 items-end\`,children:[(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsx)(\`span\`,{children:\`Petal Height\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto Petal Height\`,checked:e.petalHAuto!==!1,onChange:ev=>n(p=>({...p,petalHAuto:ev.target.checked,petalH:pt.petalH})),className:\`rounded border-slate-300 text-violet-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:1,min:pt.minH,max:pt.maxH,value:e.petalHAuto===!1?(e.petalH??pt.petalH):pt.petalH,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,petalHAuto:!1,petalH:Math.max(pt.minH,Math.min(pt.maxH,v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`div\`,{className:\`text-[10px] font-mono text-slate-600 pb-1\`,children:[\`Crown R \`,pt.crownR.toFixed(1),\` · Notch \`,pt.notchDepth.toFixed(1)]})]})]})})()})(),(()=>{let tk=globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.resolveUnifiedTopClosure?globalThis.__MSCAD_FIXES__.resolveUnifiedTopClosure(e):\`standard\`;return tk===\`tear-strip\`&&(()=>{let ts=(t.resolved&&t.resolved.tearStrip)||globalThis.__MSCAD_FIXES__.resolveTearStripParams(e);return(0,Z.jsxs)(\`div\`,{className:\`mt-1.5 border border-fuchsia-200 bg-fuchsia-50/40 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1 bg-fuchsia-50 border-b border-fuchsia-200/80 flex items-center justify-between\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-semibold text-slate-800\`,children:\`Tear-Strip Easy-Open (A20.50)\`}),(0,Z.jsxs)(\`span\`,{className:\`text-[10px] font-mono text-fuchsia-700\`,children:[\`Strip \`,ts.stripH.toFixed(1),\` mm\`]})]}),(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1.5 grid grid-cols-2 gap-1.5 items-end\`,children:[(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsx)(\`span\`,{children:\`Strip Height\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto Strip Height\`,checked:e.tearStripHAuto!==!1,onChange:ev=>n(p=>({...p,tearStripHAuto:ev.target.checked,tearStripH:ts.stripH})),className:\`rounded border-slate-300 text-fuchsia-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:1,min:ts.minStripH,max:ts.maxStripH,value:e.tearStripHAuto===!1?(e.tearStripH??ts.stripH):ts.stripH,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,tearStripHAuto:!1,tearStripH:Math.max(ts.minStripH,Math.min(ts.maxStripH,v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`div\`,{className:\`text-[10px] font-mono text-slate-600 pb-1\`,children:[\`Tab R \`,ts.tabR.toFixed(1),\` · Flap \`,ts.outerFlapH.toFixed(1)]})]})]})})()})(),(()=>{let tk=globalThis.__MSCAD_FIXES__&&globalThis.__MSCAD_FIXES__.resolveUnifiedTopClosure?globalThis.__MSCAD_FIXES__.resolveUnifiedTopClosure(e):\`standard\`;return tk===\`dust-lock\`&&(()=>{let dl=(t.resolved&&t.resolved.dustLock)||globalThis.__MSCAD_FIXES__.resolveDustLockParams(e);return(0,Z.jsxs)(\`div\`,{className:\`mt-1.5 border border-amber-200 bg-amber-50/40 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1 bg-amber-50 border-b border-amber-200/80 flex items-center justify-between\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-semibold text-slate-800\`,children:\`Dust-Lock Tongue (A20.22)\`}),(0,Z.jsxs)(\`span\`,{className:\`text-[10px] font-mono text-amber-700\`,children:[\`Ear \`,dl.earW.toFixed(1),\` mm\`]})]}),(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1.5 grid grid-cols-2 gap-1.5 items-end\`,children:[(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsxs)(\`span\`,{className:\`flex items-center justify-between mb-0.5\`,children:[(0,Z.jsx)(\`span\`,{children:\`Lock Ear W\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,title:\`Auto Ear Width\`,checked:e.dustLockEarAuto!==!1,onChange:ev=>n(p=>({...p,dustLockEarAuto:ev.target.checked,dustLockEarW:dl.earW})),className:\`rounded border-slate-300 text-amber-600\`})]}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:.5,min:dl.minEarW,max:dl.maxEarW,value:e.dustLockEarAuto===!1?(e.dustLockEarW??dl.earW):dl.earW,onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,dustLockEarAuto:!1,dustLockEarW:Math.max(dl.minEarW,Math.min(dl.maxEarW,v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`div\`,{className:\`text-[10px] font-mono text-slate-600 pb-1\`,children:[\`TEH \`,dl.TEH.toFixed(1),\` · Catch \`,dl.catchD.toFixed(1)]})]})]})})()})(),e.boxType===\`counter-display-box\`&&(0,Z.jsxs)(\`div\`,{className:\`mt-1.5 border border-teal-200 bg-teal-50/40 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1 bg-teal-50 border-b border-teal-200/80 flex items-center justify-between\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-semibold text-slate-800\`,children:\`PDQ Display Header (FEFCO 0451)\`}),(0,Z.jsx)(\`span\`,{className:\`text-[10px] font-mono text-teal-700\`,children:\`POS Tray\`})]}),(0,Z.jsxs)(\`div\`,{className:\`px-2 py-1.5 grid grid-cols-2 gap-1.5\`,children:[(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsx)(\`span\`,{className:\`block mb-0.5\`,children:\`Front Lip H\`}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:2,min:24,max:Math.max(30,Math.round(e.H*.72)),value:e.displayFrontH??Math.round(e.H*.4),onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,displayFrontH:Math.max(24,Math.min(Math.round(p.H*.72),v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]}),(0,Z.jsxs)(\`label\`,{className:\`block text-[10px] font-medium text-slate-600\`,children:[(0,Z.jsx)(\`span\`,{className:\`block mb-0.5\`,children:\`POS Header H\`}),(0,Z.jsx)(\`input\`,{type:\`number\`,step:4,min:35,max:220,value:e.headerH??Math.round(e.H*.8),onChange:ev=>{let v=parseFloat(ev.target.value);Number.isFinite(v)&&n(p=>({...p,headerH:Math.max(35,Math.min(220,v))}))},className:\`w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-mono text-slate-800\`})]})]})]}),(0,Z.jsxs)(\`label\`,{className:\`mt-2 flex items-center justify-between gap-2 px-2 py-1.5 rounded-md border border-slate-200/80 bg-slate-50/70 hover:bg-slate-100/70 cursor-pointer\`,title:\`Include optional 3 mm cyan Bleed & 3 mm magenta Safe-Margin vector guide frames on exported 1-Up PDF\`,children:[(0,Z.jsx)(\`span\`,{className:\`text-[11px] font-medium text-slate-700\`,children:\`1-Up PDF: 3 mm Bleed & Safe Guides\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,"aria-label":\`1-Up PDF 3 mm Bleed and Safe Guides\`,checked:!!e.pdfShowBleedGuides,onChange:ev=>n(p=>({...p,pdfShowBleedGuides:ev.target.checked})),className:\`rounded border-slate-300 text-sky-600\`})]})]}),(0,Z.jsxs)(\`div\`,{className:\`pt-3 border-t`
);

// 25.5a (Um 1-Up PDF Exporter): Append compact production title footer, true 1:1 scale bar, and optional 3 mm bleed/safe guide layer
patchExact(
  'Section 25.5a (Um): add compact production title footer, true 1:1 calibration scale bar, and optional 3 mm bleed/safe guides to 1-Up PDF',
  `let h=s===0?[0,0,c,l]:[u(i.minX),d(i.minY),u(i.maxX),d(i.maxY)],g=s===0?[0,0,c,l]:[u(i.minX-3),d(i.minY-3),u(i.maxX+3),d(i.maxY+3)];`,
  `if(s>=18&&globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.build1UpPdfProductionCommands===\`function\`){let msPdfCmds=globalThis.__MSCAD_FIXES__.build1UpPdfProductionCommands({computed:e,params:t,bounds:i,marginMM:s,pageWpt:c,pageHpt:l,toX:u,toY:d,showBleedGuides:!!(t&&t.pdfShowBleedGuides||(n&&n.showBleedGuides))});for(let cmd of msPdfCmds)f.push(cmd)}let h=s===0?[0,0,c,l]:[u(i.minX),d(i.minY),u(i.maxX),d(i.maxY)],g=s===0?[0,0,c,l]:[u(i.minX-3),d(i.minY-3),u(i.maxX+3),d(i.maxY+3)];`
);

// 25.5b (l9 Montage PDF Exporter): Kept strictly clean per 2.2 & Build 307 SC() — drawing (/OC1 Forma_Imposition) + dimensions (/OC2 Dimensions) ONLY (no die stamp, no crosshairs, no extra summary footer)

// ============================================================================
// SECTION 26: BUILD A + BUILD B UNIFIED PRODUCTION MERGE (ENGVIEW 21.00 AUTHORITY)
//   26.1 (gr): Add GLCAuto, trayCornerChL, trayCornerDxCh, cornerFlapReliefMM, topLockStyle, scoreLineType, ngonClosure defaults
//   26.2 (dn): Rename raised-back-tray -> "Double Wall Tray with Foot-Lock", update crash-lock & 4C/6C/sleeve-tray defaults, append 15 Build A families
//   26.3 (bn, ma, ct, __MSCAD_ENGINE__): Preserve Build A defaults, register all 15 handlers, add 13 extra registry entries, update GMC description
//   26.4 (Lo): In-engine duplicate cut/crease collinear deduplication (keptAsCut / keptAsCrease)
//   26.5 (Or): Reconcile glAuto (10/12 sentinel), explicit cornerFlapReliefMM (3 on 6C / 4 on 4C), and tray-6-glued trayLW = B + d (EngView D20.40.00.55)
//   26.6 (Hygiene): Replace stray "Glue marks >= 5 mm" -> "3 mm" and standardize resolveImposeGapsES3 strictly to 0 / 3 / 5
//   26.7 (Versioning): Compute & stamp one matching version-timestamp-commitHash into unpacked/app.js (dC) and unpacked/build-meta.json
// ============================================================================

// 26.1 (gr): Merged Build A defaults
patchExact(
  'Section 26.1 (gr): add GLCAuto, trayCornerChL, trayCornerDxCh, cornerFlapReliefMM, topLockStyle, scoreLineType, ngonClosure defaults',
  `pdfShowBleedGuides:!1,displayFrontH:48,headerH:96,`,
  `pdfShowBleedGuides:!1,displayFrontH:48,headerH:96,GLCAuto:!0,trayCornerChL:4,trayCornerDxCh:4,cornerFlapReliefMM:4,topLockStyle:\`none\`,scoreLineType:\`crease\`,ngonClosure:\`open\`,`
);

// 26.2 (dn): Catalog updates (raised-back-tray label, crash-lock defaults, 4C/6C/sleeve-tray relief & "7" corner, + 15 Build A active families)
patchExact(
  'Section 26.2a (dn): rename raised-back-tray label to Double Wall Tray with Foot-Lock',
  `{id:\`raised-back-tray\`,label:\`Raised-Back Tray\`,shortLabel:\`Raised Back\`,`,
  `{id:\`raised-back-tray\`,label:\`Double Wall Tray with Foot-Lock\`,shortLabel:\`Double Wall Foot-Lock\`,`
);
patchExact(
  'Section 26.2b (dn): port Build A crash-lock defaults (GLCAuto:true, DFC:0.75, GL:10, PERF:3, topLockStyle:"none", showPourSpout:false)',
  `defaultParams:{boxType:\`crash-lock\`,A:100,B:70,H:150,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,GL:12,GLA:75,GLA1:45,UL:!0,TEH:12,lidPosition:\`left\`,showThumbNotch:!1,showGlueMarks:!0,diagCutCrease:!0}`,
  `defaultParams:{boxType:\`crash-lock\`,A:100,B:70,H:150,d:.5,isCorrugated:!1,GLC:.5,GLCAuto:!0,LSC:.5,TEC:.5,DFC:.75,GL:10,PERF:3,GLA:75,GLA1:45,UL:!0,TEH:12,lidPosition:\`left\`,topLockStyle:\`none\`,showPourSpout:!1,showThumbNotch:!1,showGlueMarks:!0,diagCutCrease:!0}`
);
patchExact(
  'Section 26.2c (dn): set explicit cornerFlapReliefMM:4 and "7" corner defaults on tray-4-glued',
  `defaultParams:{boxType:\`tray-4-glued\`,A:285,B:160,H:30,UL:!0,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,`,
  `defaultParams:{boxType:\`tray-4-glued\`,A:285,B:160,H:30,UL:!0,d:.5,isCorrugated:!1,GLC:.5,GLCAuto:!0,LSC:.5,TEC:.5,DFC:.75,cornerFlapReliefMM:4,trayCornerChL:4,trayCornerDxCh:4,`
);
patchExact(
  'Section 26.2d (dn): set explicit cornerFlapReliefMM:3 and "7" corner defaults on tray-6-glued',
  `defaultParams:{boxType:\`tray-6-glued\`,A:180,B:120,H:30,UL:!1,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,`,
  `defaultParams:{boxType:\`tray-6-glued\`,A:180,B:120,H:30,UL:!1,d:.5,isCorrugated:!1,GLC:.5,GLCAuto:!0,LSC:.5,TEC:.5,DFC:.75,cornerFlapReliefMM:3,trayCornerChL:4,trayCornerDxCh:4,`
);
patchExact(
  'Section 26.2e (dn): set explicit cornerFlapReliefMM:4 and "7" corner defaults on tray-4-with-lid',
  `defaultParams:{boxType:\`tray-4-with-lid\`,A:285,B:160,H:30,UL:!0,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,`,
  `defaultParams:{boxType:\`tray-4-with-lid\`,A:285,B:160,H:30,UL:!0,d:.5,isCorrugated:!1,GLC:.5,GLCAuto:!0,LSC:.5,TEC:.5,DFC:.75,cornerFlapReliefMM:4,trayCornerChL:4,trayCornerDxCh:4,`
);
patchExact(
  'Section 26.2f (dn): set explicit cornerFlapReliefMM:4 and "7" corner defaults on sleeve-tray',
  `defaultParams:{boxType:\`sleeve-tray\`,A:140,B:90,H:35,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,GL:12,`,
  `defaultParams:{boxType:\`sleeve-tray\`,A:140,B:90,H:35,d:.5,isCorrugated:!1,GLC:.5,GLCAuto:!0,LSC:.5,TEC:.5,DFC:.75,GL:10,cornerFlapReliefMM:4,trayCornerChL:4,trayCornerDxCh:4,`
);
patchExact(
  'Section 26.2g (dn/fn): append all 15 Build A active box families into template catalog and filter disabled families from active fn',
  `...(globalThis.__MSCAD_EXTENDED__?globalThis.__MSCAD_EXTENDED__.NEW_CATALOG_ENTRIES:[])],fn=dn,`,
  `...(globalThis.__MSCAD_EXTENDED__?globalThis.__MSCAD_EXTENDED__.NEW_CATALOG_ENTRIES:[]),...(globalThis.__MSCAD_BUILD_A__?globalThis.__MSCAD_BUILD_A__.CATALOG_ENTRIES:[])],fn=dn.filter(e=>!e.disabled),`
);

// 26.3 (bn, ma, ct, __MSCAD_ENGINE__): Preserve defaults, register handlers, add 13 registry codes, update GMC wording
patchExact(
  'Section 26.3a (bn): preserve default A/B/H dimensions when switching to any of the 15 Build A families',
  `else if(s.id===\`25050835\`||(globalThis.__MSCAD_EXTENDED__&&globalThis.__MSCAD_EXTENDED__.NEW_BOX_IDS.includes(s.id)))vn(s.id,l.A,l.B,l.H);else{`,
  `else if(s.id===\`25050835\`||(globalThis.__MSCAD_EXTENDED__&&globalThis.__MSCAD_EXTENDED__.NEW_BOX_IDS.includes(s.id))||(globalThis.__MSCAD_BUILD_A__&&globalThis.__MSCAD_BUILD_A__.BOX_IDS.includes(s.id)))vn(s.id,l.A,l.B,l.H);else{`
);
patchExact(
  'Section 26.3b (ma): register all 15 Build A active family handlers on box registry',
  `globalThis.__MSCAD_EXTENDED__&&globalThis.__MSCAD_EXTENDED__.registerAll(ma);`,
  `globalThis.__MSCAD_EXTENDED__&&globalThis.__MSCAD_EXTENDED__.registerAll(ma);globalThis.__MSCAD_BUILD_A__&&globalThis.__MSCAD_BUILD_A__.registerAll(ma);`
);
patchExact(
  'Section 26.3c (ct): append Build A 13 extra registry codes to paramMeta',
  `families:[\`seal-end\`,\`tuck-end\`,\`crash-lock\`,\`snap-lock\`,\`basic\`,\`simple-carton\`]}].map(e=>[e.code,e]))`,
  `families:[\`seal-end\`,\`tuck-end\`,\`crash-lock\`,\`snap-lock\`,\`basic\`,\`simple-carton\`]},...(globalThis.__MSCAD_BUILD_A__?globalThis.__MSCAD_BUILD_A__.EXTRA_REGISTRY_ENTRIES:[])].map(e=>[e.code,e]))`
);
patchExact(
  'Section 26.3d (ct): standardize GMC description to "Clearance, side flap, 0 / 3 / 5"',
  `{kind:\`parameter\`,code:\`GMC\`,name:\`Clearance (side flap, ≥3)\`,nameSource:\`ours\`,unit:\`mm\`,group:\`\`,defaultExpr:null,min:null,max:null,boundSource:null,why:null,families:[]}`,
  `{kind:\`parameter\`,code:\`GMC\`,name:\`Clearance, side flap, 0 / 3 / 5\`,nameSource:\`ours\`,unit:\`mm\`,group:\`\`,defaultExpr:null,min:{value:0},max:{value:5},boundSource:\`standard\`,why:\`Allowed side-flap / imposition clearance values: 0 mm (common-knife), 3 mm (duplex), or 5 mm (corrugated).\`,families:[]}`
);
patchExact(
  'Section 26.3e (window.__MSCAD_ENGINE__): expose buildA module on global engine object',
  `extended:globalThis.__MSCAD_EXTENDED__,fixes:globalThis.__MSCAD_FIXES__,evd:globalThis.__MSCAD_EVD__});`,
  `extended:globalThis.__MSCAD_EXTENDED__,buildA:globalThis.__MSCAD_BUILD_A__,fixes:globalThis.__MSCAD_FIXES__,evd:globalThis.__MSCAD_EVD__});`
);

// 26.4 (Lo): Universal in-engine geometry pipeline (2.1 + 3.1 + Build 307 _closeDrawerNicks):
// runs zero-length segment drop (<0.05 mm), orange-line rule, collinear cut/crease dedup, cut-stop-at-crease, and drawer nick closure inside Lo() for EVERY family
patchExact(
  'Section 26.4 (Lo): run universal in-engine finalization (0.05mm drop, orange-line, dedup, cut-stop, drawer nicks) for EVERY family',
  `globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.splitParametricCutJunctions===\`function\`&&globalThis.__MSCAD_FIXES__.splitParametricCutJunctions(n.paths,.05),n.bounds=wr(n.paths),`,
  `globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.finalizeDieLineInEngine===\`function\`?globalThis.__MSCAD_FIXES__.finalizeDieLineInEngine(n,e):(globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.splitParametricCutJunctions===\`function\`&&globalThis.__MSCAD_FIXES__.splitParametricCutJunctions(n.paths,.05)),n.bounds=wr(n.paths),`
);

// 26.5 (Or): Reconcile glAuto 10/12 sentinel, explicit cornerFlapReliefMM (3 on 6C / 4 on 4C), and tray-6-glued trayLW = B + d
patchExact(
  'Section 26.5a (Or): treat both GL=12 and GL=10 as auto sentinel so crash-lock switches cleanly to 15 mm on corrugated',
  `zn=e.GL===void 0||Number.isFinite(Number(e.GL))&&Math.abs(Number(e.GL)-Dt.GLUE_FLAP_DEFAULT_WIDTH_MM)<1e-9,`,
  `zn=e.GL===void 0||Number.isFinite(Number(e.GL))&&(Math.abs(Number(e.GL)-Dt.GLUE_FLAP_DEFAULT_WIDTH_MM)<1e-9||Math.abs(Number(e.GL)-Dt.GLUE_FLAP_DUPLEX_MM)<1e-9),`
);
patchExact(
  'Section 26.5b (Or): honor explicit cornerFlapReliefMM per family (3 on 6C / 4 on 4C) and EngView trayLW = B + d on tray-6-glued',
  `aa=e.CSW!==void 0&&Number.isFinite(Number(e.CSW))?Math.max(0,Number(e.CSW)):Ot.TRAY_4C_CORNER_SEGMENT_MM,oa=e.cornerFlapAngleAuto===!1&&e.cornerFlapAngleMode===\`taper-15\`?\`taper-15\`:\`square-0\`,sa=(e.TPHAuto===!1&&typeof e.TPH==\`number\`&&e.TPH>=6)?Math.min(ht,e.TPH):Wr?Math.max(6,ht-Vi):Math.max(8,ht),ca=ia+Vi,`,
  `aa=e.CSW!==void 0&&Number.isFinite(Number(e.CSW))?Math.max(0,Number(e.CSW)):e.cornerFlapReliefMM!==void 0&&Number.isFinite(Number(e.cornerFlapReliefMM))?Math.max(0,Number(e.cornerFlapReliefMM)):(e.boxType===\`tray-4-glued\`||e.boxType===\`tray-4-with-lid\`||e.boxType===\`sleeve-tray\`)?4:Ot.TRAY_4C_CORNER_SEGMENT_MM,oa=e.cornerFlapAngleAuto===!1&&e.cornerFlapAngleMode===\`taper-15\`?\`taper-15\`:\`square-0\`,sa=(e.TPHAuto===!1&&typeof e.TPH==\`number\`&&e.TPH>=6)?Math.min(ht,e.TPH):Wr?Math.max(6,ht-Vi):Math.max(8,ht),ca=e.boxType===\`tray-6-glued\`?ia+Qe:ia+Vi,`
);

// 26.6 (Hygiene): Remove stray "Glue marks >= 5 mm" wording & standardize resolveImposeGapsES3 strictly to 0 / 3 / 5
patchExact(
  'Section 26.6a (Hygiene): standardize glue-mark clearance constraint wording to 3 mm (remove stray >= 5 mm)',
  `preservedConstraints:[\`Glue marks ≥ 5 mm from cut knives\`,`,
  `preservedConstraints:[\`Glue marks ≥ 3 mm clear of cut knives\`,`
);
patchExact(
  'Section 26.6b (resolveImposeGapsES3): derive gaps strictly from board thickness and mode (0 / 3 / 5 / exact custom, zero boxType coupling)',
  `function resolveImposeGapsES3(c, isBurger) {\n        var isCorr = !!c.isCorrugated, dVal = isCorr ? Math.max(1.5, c.corrugatedThickness || 1.5) : 0.5;\n        var baseGutter = 0.0;\n        if (c.imposeGutterMode === "auto-stripping") baseGutter = isCorr ? Math.max(8.0, roundHalf(3.0 * dVal)) : (isBurger ? 5.0 : 4.0);\n        else if (c.imposeGutterMode === "custom") baseGutter = Math.max(0.0, c.imposeCustomGutter || 0.0);\n        else if (isBurger) baseGutter = INDUSTRY_CONSTANTS.BURGER_MIN_GUTTER_MM;`,
  `function resolveImposeGapsES3(c) {\n        var dVal = Number(c.d || (c.isCorrugated ? (c.corrugatedThickness || 1.5) : 0.5)) || 0.5;\n        var isCorr = !!c.isCorrugated || dVal >= 1.5;\n        var baseGutter = 0.0;\n        if (c.imposeGutterMode === "auto-stripping") baseGutter = isCorr ? 5.0 : 3.0;\n        else if (c.imposeGutterMode === "custom") baseGutter = Math.max(0.0, Number(c.imposeCustomGutter) || 0.0);`
);

// ============================================================================
// SECTION 27: Single Primary Owner Panel Enforcement & Non-Destructive Legacy Code Adapter
// ============================================================================
// 27.1 (Lo): Non-destructive legacyStudioCode migration on open/compute (never overwrites user-saved canonical values)
patchExact(
  'Section 27.1 (Lo): apply non-destructive legacyStudioCode migration adapter before geometry evaluation',
  `function Lo(e){let t=Io[String(e.boxType)];if(t)throw Error(t);`,
  `function Lo(e){if(e&&globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.migrateLegacyProjectParams===\`function\`){let msMig=globalThis.__MSCAD_FIXES__.migrateLegacyProjectParams(e);if(msMig&&msMig.migrated&&msMig.migrated.length>0)e=msMig.params}let t=Io[String(e.boxType)];if(t)throw Error(t);`
);

// 27.2 (DS): Assign single Primary Owner Panel data-dock-group + wt(...) visibility guard to all 12 previously unguarded cards
patchExact(
  'Section 27.2a (DS): scope Advanced (classified) card strictly to Add-ons owner panel',
  `children:[pg().length>0&&(0,Z.jsxs)(\`div\`,{className:\`border border-slate-200 rounded-lg overflow-hidden\`,children:[(0,Z.jsx)(\`div\`,{className:\`px-2.5 py-1`,
  `children:[pg().length>0&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`addons\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`addons\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsx)(\`div\`,{className:\`px-2.5 py-1`
);
patchExact(
  'Section 27.2b (DS): scope Snap Lock Bottom card strictly to Base owner panel',
  `}),ar&&(0,Z.jsxs)(\`div\`,{className:\`border border-slate-200 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`,
  `}),ar&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`base\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`base\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`
);
patchExact(
  'Section 27.2c (DS): scope Simple Carton Flaps (RSC) card strictly to Dust flap (flaps) owner panel',
  `}),or&&(0,Z.jsxs)(\`div\`,{className:\`border border-slate-200 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`,
  `}),or&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`flaps\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`flaps\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`
);
patchExact(
  'Section 27.2d (DS): scope Carry Handle (Gable Top) card strictly to Main (package) owner panel so every carry-handle code has ONE owner',
  `}),mr&&(0,Z.jsxs)(\`div\`,{className:\`border border-slate-200 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`,
  `}),mr&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`package\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`package\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`
);
patchExact(
  'Section 27.2e (DS): scope Buffer Wall Lip Height (top-b140200) card strictly to Dust flap (flaps) owner panel',
  `}),e.boxType===\`top-b140200\`&&(0,Z.jsx)(\`div\`,{className:\`border border-slate-200 rounded-lg px-2.5 py-2\`,children:(0,Z.jsx)(wS,{code:lt.TPH,label:\`Lip Height`,
  `}),e.boxType===\`top-b140200\`&&(0,Z.jsx)(\`div\`,{"data-dock-group":\`flaps\`,className:\`border border-slate-200 rounded-lg px-2.5 py-2 \${wt(\`flaps\`)?\`\`:\`hidden\`}\`,children:(0,Z.jsx)(wS,{code:lt.TPH,label:\`Lip Height`
);
patchExact(
  'Section 27.2f (DS): scope 4C/6C Tray card strictly to Corners owner panel',
  `}),Vn&&(0,Z.jsxs)(\`div\`,{className:\`border border-slate-200 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`,
  `}),Vn&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`corners\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`corners\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`
);
patchExact(
  'Section 27.2g (DS): scope Paper Bag card strictly to Dust flap (flaps) owner panel (visible on bag rail)',
  `}),Jn&&(0,Z.jsxs)(\`div\`,{className:\`border border-slate-200 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`,
  `}),Jn&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`flaps\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`flaps\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`
);
patchExact(
  'Section 27.2h (DS): scope Paper Cup Fan card strictly to Dust flap (flaps) owner panel',
  `}),Dn&&(0,Z.jsxs)(\`div\`,{className:\`border border-slate-200 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`,
  `}),Dn&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`flaps\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`flaps\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`
);
patchExact(
  'Section 27.2i (DS): scope Fries Scoop Packet card strictly to Dust flap (flaps) owner panel',
  `}),On&&(0,Z.jsxs)(\`div\`,{className:\`border border-slate-200 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`,
  `}),On&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`flaps\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`flaps\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50/80 border-b border-slate-2`
);
patchExact(
  'Section 27.2j (DS): scope Imported CAD (Exact) card strictly to Board owner panel',
  `}),kn&&e.customImported&&(0,Z.jsxs)(\`div\`,{className:\`border border-sky-200 bg-sky-50/40 rounded-lg overflow-hidden\`,children:[(0,Z.jsxs)(\`div\`,{className:`,
  `}),kn&&e.customImported&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`board\`,className:\`border border-sky-200 bg-sky-50/40 rounded-lg overflow-hidden \${wt(\`board\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:`
);
patchExact(
  'Section 27.2k (DS): scope Display Box card strictly to Add-ons owner panel',
  `}),e.boxType===\`display-box\`&&(0,Z.jsxs)(\`div\`,{className:\`border border-slate-200 rounded-lg overflow-hidden\`,children:[(0,Z.jsx)(\`div\`,{className:\`px-2.5 py-1`,
  `}),e.boxType===\`display-box\`&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`addons\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`addons\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsx)(\`div\`,{className:\`px-2.5 py-1`
);
patchExact(
  'Section 27.2l (DS): tag Hanger Hole card with data-dock-group:"addons"',
  `}),nr&&(0,Z.jsxs)(\`div\`,{className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`locks\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50`,
  `}),nr&&(0,Z.jsxs)(\`div\`,{"data-dock-group":\`addons\`,className:\`border border-slate-200 rounded-lg overflow-hidden \${wt(\`locks\`)?\`\`:\`hidden\`}\`,children:[(0,Z.jsxs)(\`div\`,{className:\`px-2.5 py-1.5 bg-slate-50`
);

// ============================================================================
// SECTION 28: Settled Spec (1.5, 2.1-2.4, 3.1-3.4, 4.4) + Build 307 Merge
// ============================================================================

// 28.1 (2.4 / 4.4): Flat glue flap width — 10 mm duplex / 15 mm corrugated (never ratio-based, editable afterwards)
patchExact(
  'Section 28.1a (Dt): set GLUE_FLAP_DEFAULT_WIDTH_MM to flat 10 mm (duplex)',
  `GLUE_FLAP_DEFAULT_WIDTH_MM:12,`,
  `GLUE_FLAP_DEFAULT_WIDTH_MM:10,`
);
patchExact(
  'Section 28.1b (At): flat glue flap 10 mm duplex / 15 mm corrugated cartons; per-flute shipping ladder strictly for RSC corrugated shippers when flute is named',
  `function At(e,t,n){return t&&e>=1.5?Ct(n&&yt.includes(n)?n:Tt(e).flute):Dt.GLUE_FLAP_DEFAULT_WIDTH_MM}`,
  `function At(e,t,n,r){return r&&(t||e>=1.5)&&n&&yt.includes(n)?Ct(n):(t||e>=1.5?Dt.GLUE_FLAP_CORRUGATED_CARTON_MM:Dt.GLUE_FLAP_DUPLEX_MM)}`
);
patchExact(
  'Section 28.1c (dn): set flat GL:10 default on tuck-end, snap-lock, basic, seal-end',
  `boxType:\`tuck-end\`,tuckStyle:\`reverse\`,A:100,B:70,H:150,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,GL:12,`,
  `boxType:\`tuck-end\`,tuckStyle:\`reverse\`,A:100,B:70,H:150,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,GL:10,`
);
patchExact(
  'Section 28.1d (dn): set flat GL:10 default on snap-lock',
  `boxType:\`snap-lock\`,snapLockStyle:\`standard\`,A:100,B:70,H:150,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,GL:12,`,
  `boxType:\`snap-lock\`,snapLockStyle:\`standard\`,A:100,B:70,H:150,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,GL:10,`
);
patchExact(
  'Section 28.1e (dn): set flat GL:10 default on basic',
  `basicTopClosure:\`open\`,basicBottomClosure:\`open\`,A:100,B:70,H:150,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,GL:12,`,
  `basicTopClosure:\`open\`,basicBottomClosure:\`open\`,A:100,B:70,H:150,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,GL:10,`
);
patchExact(
  'Section 28.1f (dn): set flat GL:10 default on seal-end',
  `boxType:\`seal-end\`,A:120,B:55,H:180,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,GL:12,`,
  `boxType:\`seal-end\`,A:120,B:55,H:180,d:.5,isCorrugated:!1,GLC:.5,LSC:.5,TEC:.5,DFC:1,GL:10,`
);

// 28.2 (2.1 / 3.1): Run universal finalizeDieLineInEngine also on custom-imported branch inside Lo()
patchExact(
  'Section 28.2 (Lo): run finalizeDieLineInEngine on custom-imported drawings as well',
  `if(e.boxType===\`custom-imported\`&&e.customImported&&e.customImported.basePaths.length>0)n=ma.dispatch(\`custom-imported\`,null,e);`,
  `if(e.boxType===\`custom-imported\`&&e.customImported&&e.customImported.basePaths.length>0){n=ma.dispatch(\`custom-imported\`,null,e);globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.finalizeDieLineInEngine===\`function\`&&globalThis.__MSCAD_FIXES__.finalizeDieLineInEngine(n,e);n.bounds=wr(n.paths)}`
);

// 28.3 (3.2 / 3.3 / 3.4 + Build 307): Refusal wipe & explicit refusal banner in Gg (2D Canvas) + App refusal/stale props
patchExact(
  'Section 28.3a (Gg): accept refusal & staleDrawing props and wipe orphan paths/glueMarks/labels/dims/verification on refusal',
  `var Gg=({computed:e,params:t,onToggleDimensions:n,onToggleParamDims:r,onUpdateParams:i,lockedBounds:a=null,animatingInfo:o=null,overlayPaths:s=null,showOverlay:c=!1,onToggleOverlay:l,overlayFileName:u=null,sourceImage:d=null,staleNotice:f=null,reservedLeft:p=0,overlayPanel:m=null,overlayWidth:h=266})=>{var g,_,v,y;`,
  `var Gg=({computed:e,params:t,refusal:rf=null,staleDrawing:staleD=!1,onToggleDimensions:n,onToggleParamDims:r,onUpdateParams:i,lockedBounds:a=null,animatingInfo:o=null,overlayPaths:s=null,showOverlay:c=!1,onToggleOverlay:l,overlayFileName:u=null,sourceImage:d=null,staleNotice:f=null,reservedLeft:p=0,overlayPanel:m=null,overlayWidth:h=266})=>{var g,_,v,y;if(rf!=null||(e&&e.refused)){let _msg=String(rf!=null?rf:e.refusal);let _rf=Gg._rf;(_rf==null||_rf.msg!==_msg||_rf.src!==e)&&(Gg._rf={msg:_msg,src:e,view:{...(e||{}),refused:!0,refusal:_msg,paths:[],dimensions:[],angles:[],panels:[],paramDims:[],lockPairs:[],verification:null,bounds:{minX:0,maxX:0,minY:0,maxY:0,width:0,height:0}}}),e=Gg._rf.view}`
);
patchExact(
  'Section 28.3b (App -> Gg): pass refusal and staleDrawing props cleanly into Gg',
  `computed:mt,params:bt,staleNotice:(c=xt==null?dt.notice:xt)==null?void 0:c,`,
  `computed:mt,params:bt,refusal:pt,staleDrawing:pt==null&&gt.current!==null&&gt.current!==ht,staleNotice:(c=xt==null?dt.notice:xt)==null?void 0:c,`
);
patchExact(
  'Section 28.3c (Gg): render explicit refusal banner naming the family when geometry is refused (zero orphan canvas geometry)',
  `T&&(0,Z.jsx)(xh,{img:T,ctl:D,setCtl:A,bounds:rt,onClose:()=>{URL.revokeObjectURL(T.url),E(null)}}),(0,Z.jsxs)(\`svg\`,{ref:msSvgRef,width:\`100%\`,height:\`100%\`,viewBox:`,
  `T&&(0,Z.jsx)(xh,{img:T,ctl:D,setCtl:A,bounds:rt,onClose:()=>{URL.revokeObjectURL(T.url),E(null)}}),e.refused&&(0,Z.jsx)(\`div\`,{"data-testid":\`refusal-banner\`,className:\`absolute inset-0 z-20 flex items-center justify-center bg-slate-50/95 p-6 pointer-events-auto\`,children:(0,Z.jsxs)(\`div\`,{className:\`max-w-lg rounded-xl border border-rose-200 bg-white px-5 py-4 shadow-sm text-center space-y-2\`,children:[(0,Z.jsx)(\`div\`,{className:\`text-xs font-bold uppercase tracking-wider text-rose-700\`,children:\`No Geometry Computed\`}),(0,Z.jsx)(\`div\`,{className:\`text-sm font-semibold text-slate-900\`,children:\`Family: \${String((t&&t.boxType)||e.boxType||\`unknown\`)}\`}),(0,Z.jsx)(\`p\`,{className:\`text-xs text-slate-600 leading-relaxed\`,children:String(e.refusal||\`No geometry was computed for this family.\`)})]})}),(0,Z.jsxs)(\`svg\`,{ref:msSvgRef,width:\`100%\`,height:\`100%\`,viewBox:`
);

// 28.4 (window.__MSCAD_ENGINE__): expose computeWithRefusal for deterministic engine testing & refusal verification
patchExact(
  'Section 28.4 (window.__MSCAD_ENGINE__): expose computeWithRefusal returning structured refusal with empty geometry on missing builder',
  `extended:globalThis.__MSCAD_EXTENDED__,buildA:globalThis.__MSCAD_BUILD_A__,fixes:globalThis.__MSCAD_FIXES__,evd:globalThis.__MSCAD_EVD__});`,
  `computeWithRefusal:function(p){try{return Lo(p)}catch(err){return globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.makeRefusedDieLine===\`function\`?globalThis.__MSCAD_FIXES__.makeRefusedDieLine(p&&p.boxType,err instanceof Error?err.message:String(err)):{refused:!0,refusal:String(err&&err.message||err),paths:[],dimensions:[],angles:[],panels:[],paramDims:[],lockPairs:[],verification:null,bounds:{minX:0,maxX:0,minY:0,maxY:0,width:0,height:0}}}},extended:globalThis.__MSCAD_EXTENDED__,buildA:globalThis.__MSCAD_BUILD_A__,fixes:globalThis.__MSCAD_FIXES__,evd:globalThis.__MSCAD_EVD__});`
);

// ============================================================================
// SECTION 29: DEVELOPMENT PROMPT 2027-01-01 (SECTIONS 3, 4, 9)
// ============================================================================

// 29.1 (App - Section 3): Never keep a stale drawing when compute throws/refuses
patchExact(
  'Section 29.1 (App): wipe mt to structured refused empty geometry on compute throw instead of keeping stale ft.current drawing',
  `let pt=dt.refusal,mt=(n=dt.computed)==null?ft.current:n,`,
  `let pt=dt.refusal,mt=dt.computed!=null?dt.computed:{...(ft.current?{resolved:ft.current.resolved}:{resolved:{}}),refused:!0,refusal:pt||\`Compute error\`,boxType:ut.boxType,paths:[],dimensions:[],angles:[],panels:[],paramDims:[],lockPairs:[],warnings:[],verification:null,bounds:{minX:0,maxX:0,minY:0,maxY:0,width:0,height:0}},`
);

// 29.2 (Yf - Section 3): Short-circuit validation to blocked/fail when geometry is refused
patchExact(
  'Section 29.2 (Yf): block validation and report compute-error when computed geometry is refused',
  `function Yf(e,t,n={}){var r,i,a,o,s;`,
  `function Yf(e,t,n={}){var r,i,a,o,s;if(t&&t.refused)return{blocked:!0,boundViolations:[],skipped:[],geometryFailures:[{code:\`compute-error\`,severity:\`fail\`,detail:String(t.refusal||\`Compute error\`)}],reasons:[String(t.refusal||\`Compute error\`)],advisories:[]};`
);

// 29.3 (DS - Section 3): Surface compute error directly inside the parameter panel
patchExact(
  'Section 29.3 (DS): render visible panel-compute-error banner inside parameter panel when compute throws',
  `max-h-[calc(100vh-84px)] overflow-y-auto overflow-x-hidden\`,children:[fn&&(0,Z.jsxs)(\`div\`,{"data-testid":\`type-help-popup\`,`,
  `max-h-[calc(100vh-84px)] overflow-y-auto overflow-x-hidden\`,children:[c&&(0,Z.jsxs)(\`div\`,{"data-testid":\`panel-compute-error\`,role:\`alert\`,className:\`mx-2.5 mt-2 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-2 text-[11px] text-rose-900 space-y-0.5\`,children:[(0,Z.jsx)(\`div\`,{className:\`font-bold uppercase tracking-wider text-[10px] text-rose-700\`,children:\`Compute Error — No Geometry\`}),(0,Z.jsx)(\`div\`,{className:\`leading-snug\`,children:String(c)})]}),fn&&(0,Z.jsxs)(\`div\`,{"data-testid":\`type-help-popup\`,`
);

// 29.4 (Or - Section 4): Restrict per-flute shipping ladder strictly to RSC corrugated shippers when flute is named
patchExact(
  'Section 29.4 (Or): flat 10/15 mm glue flap for cartons; per-flute shipping ladder strictly for RSC corrugated shippers with named flute',
  `let Rn=rn?Dt.GLUE_FLAP_CORRUGATED_CARTON_MM:Dt.GLUE_FLAP_DUPLEX_MM,zn=e.GL===void 0||Number.isFinite(Number(e.GL))&&(Math.abs(Number(e.GL)-Dt.GLUE_FLAP_DEFAULT_WIDTH_MM)<1e-9||Math.abs(Number(e.GL)-Dt.GLUE_FLAP_DUPLEX_MM)<1e-9),Bn=e.glAuto===void 0?zn:e.glAuto!==!1,Vn=Math.max(4,Bn?Rn:Number((u=e.GL)==null?Rn:u)),Wn=rn&&Math.abs(Vn-Dt.GLUE_FLAP_CORRUGATED_WIDTH_MM)<1e-9&&Ln!==Vn;`,
  `let msIsRscNamedFlute=e.boxType===\`simple-carton\`&&rn&&yt.includes(Nn),Rn=msIsRscNamedFlute?Ln:(rn?Dt.GLUE_FLAP_CORRUGATED_CARTON_MM:Dt.GLUE_FLAP_DUPLEX_MM),zn=e.GL===void 0||Number.isFinite(Number(e.GL))&&(Math.abs(Number(e.GL)-Dt.GLUE_FLAP_DEFAULT_WIDTH_MM)<1e-9||Math.abs(Number(e.GL)-Dt.GLUE_FLAP_DUPLEX_MM)<1e-9),Bn=e.glAuto===void 0?zn:e.glAuto!==!1,Vn=Math.max(4,Bn?Rn:Number((u=e.GL)==null?Rn:u)),Wn=msIsRscNamedFlute&&Math.abs(Vn-Dt.GLUE_FLAP_CORRUGATED_WIDTH_MM)<1e-9&&Ln!==Vn;`
);

// 29.5 (DS - Section 4): Switching Duplex <-> Corrugated material updates GL cleanly to 10/15 mm and re-enables glAuto; typing overrides afterwards
patchExact(
  'Section 29.5a (DS): Duplex button sets GL=10 and glAuto=true on cartons',
  `isCorrugated:!1,d:.5,...e.boxType===\`simple-carton\`?{}:{GL:Dt.GLUE_FLAP_DEFAULT_WIDTH_MM},`,
  `isCorrugated:!1,d:.5,...e.boxType===\`simple-carton\`?{}:{GL:Dt.GLUE_FLAP_DUPLEX_MM,glAuto:!0},`
);
patchExact(
  'Section 29.5b (DS): Corrugated button sets GL=15 and glAuto=true on cartons',
  `isCorrugated:!0,corrugatedThickness:n,d:n,...e.boxType===\`simple-carton\`?{}:{GL:At(n,!0,e.fluteType)},`,
  `isCorrugated:!0,corrugatedThickness:n,d:n,...e.boxType===\`simple-carton\`?{}:{GL:At(n,!0,e.fluteType,!1),glAuto:!0},`
);
patchExact(
  'Section 29.5c (DS): Custom thickness input updates GL to 10/15 and glAuto=true when crossing material threshold',
  `...t?{corrugatedThickness:r}:{},...e.boxType===\`simple-carton\`?{}:{GL:At(r,t,e.fluteType)},`,
  `...t?{corrugatedThickness:r}:{},...e.boxType===\`simple-carton\`?{}:{GL:At(r,t,e.fluteType,!1),glAuto:!0},`
);
patchExact(
  'Section 29.5d (DS): Always render Board Material switcher (Duplex/Corrugated/Custom) when Board panel is active',
  `Zt(\`board\`)&&(0,Z.jsxs)(Z.Fragment,{children:[cr(e.boxType)&&!sr(e.boxType,e.trayMailerLidStyle)&&!kn?`,
  `(o===\`board\`||Zt(\`board\`))&&(0,Z.jsxs)(Z.Fragment,{children:[cr(e.boxType)&&!sr(e.boxType,e.trayMailerLidStyle)&&!kn?`
);

// ============================================================================
// SECTION 30: ENGVIEW 21.10 ALIGNMENT (1.1.98.317 PARITY + PRESERVE 10 STRENGTHS)
// ============================================================================

// 30.1 (Or - Section 4 & 5): Ext = 0.1*B + 1 on AUTO (79 mm bottom band at B=130),
// unclamp GLA/GLA1 from leaked 30/20..85 bounds, and honor user-typed CB in Or()
patchExact(
  'Section 30.1 (Or): Ext = 0.1*B+1 on AUTO, unclamp GLA/GLA1 to 1..89.9, honor user-typed CB',
  `let Jn=Math.max(30,Math.min(89.9,e.GLA)),Xn=Math.max(20,Math.min(85,e.GLA1)),Zn=Math.max(4,e.SNT),er=e.STEPs===1?0:e.ExtAuto?Zn:Math.max(0,e.Ext),tr=Dr(Zn,typeof e.crashVerticalLegMM==\`number\`&&Number.isFinite(Number(e.crashVerticalLegMM))?Number(e.crashVerticalLegMM):4),`,
  `let Jn=Math.max(1,Math.min(89.9,e.GLA)),Xn=Math.max(1,Math.min(89.9,e.GLA1)),Zn=Math.max(4,e.SNT),er=e.STEPs===1?0:e.ExtAuto?Math.round((.1*Ut+1)*100)/100:Math.max(0,e.Ext),tr=Dr(Zn,typeof e.crashVerticalLegMM==\`number\`&&Number.isFinite(Number(e.crashVerticalLegMM))?Number(e.crashVerticalLegMM):(Number.isFinite(Number(e.CB))&&Number(e.CB)>0?Number(e.CB):4)),`
);

// 30.2 (Or - Section 4 & 5): EVF11790 carrying-handle closure uses its own family expression GL = 12 on duplex auto
// (blank width 611.50 at 170x130x70 instead of 609.50) while preserving 10 mm duplex / 15 mm corrugated / RSC ladder / user-typed GL everywhere else
patchExact(
  'Section 30.2 (Or): apply EVF11790 family GL = 12 default on duplex auto without regressing other cartons or user-typed GL',
  `let msIsRscNamedFlute=e.boxType===\`simple-carton\`&&rn&&yt.includes(Nn),Rn=msIsRscNamedFlute?Ln:(rn?Dt.GLUE_FLAP_CORRUGATED_CARTON_MM:Dt.GLUE_FLAP_DUPLEX_MM),`,
  `let msIsRscNamedFlute=e.boxType===\`simple-carton\`&&rn&&yt.includes(Nn),msIsArchTop=!!(globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.isArchHandleTopActive===\`function\`&&globalThis.__MSCAD_FIXES__.isArchHandleTopActive(e)),Rn=msIsRscNamedFlute?Ln:(rn?Dt.GLUE_FLAP_CORRUGATED_CARTON_MM:(msIsArchTop?12:Dt.GLUE_FLAP_DUPLEX_MM)),`
);

// 30.3 (DS - Section 4): Base panel EXT display matches EngView Ext = 0.1*B + 1 on AUTO
patchExact(
  'Section 30.3 (DS): sync Base panel EXT auto display and checkbox with 0.1*B + 1 expression',
  `value:e.STEPs===1?0:e.ExtAuto?e.SNT:e.Ext,min:0,step:.5,disabled:e.STEPs===1,lockedReason:\`With STEPs there is no EXT: the stepped shelf takes the right side, so the extension is 0 mm. Untick STEPs to type it again.\`,panelNote:e.STEPs===1?\`Real ext = B/2 + 0.0 = \`+(((pe=e.B)==null?0:pe)/2).toFixed(1)+\` mm (STEPs on: no extension)\`:\`Real ext = B/2 + \${(e.ExtAuto?e.SNT:e.Ext).toFixed(1)} = \${(((me=e.B)==null?0:me)/2+(e.ExtAuto?e.SNT:e.Ext)).toFixed(1)} mm\`,isAnimating:i===\`EXT\`,onAnimate:r,onValueChange:e=>n(t=>({...t,ExtAuto:!1,Ext:Math.max(0,e)}))}),(0,Z.jsxs)(\`label\`,{className:\`flex items-center justify-between text-[11px] text-slate-500 cursor-pointer\`,children:[(0,Z.jsx)(\`span\`,{children:\`EXT = SNT Auto\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,checked:e.ExtAuto,onChange:e=>n(t=>({...t,ExtAuto:e.target.checked,Ext:e.target.checked?t.SNT:0})),`,
  `value:e.STEPs===1?0:e.ExtAuto?Math.round((.1*(Number(e.B)||0)+1)*100)/100:e.Ext,min:0,step:.5,disabled:e.STEPs===1,lockedReason:\`With STEPs there is no EXT: the stepped shelf takes the right side, so the extension is 0 mm. Untick STEPs to type it again.\`,panelNote:e.STEPs===1?\`Real ext = B/2 + 0.0 = \`+(((pe=e.B)==null?0:pe)/2).toFixed(1)+\` mm (STEPs on: no extension)\`:\`Real ext = B/2 + \${(e.ExtAuto?Math.round((.1*(Number(e.B)||0)+1)*100)/100:e.Ext).toFixed(1)} = \${(((me=e.B)==null?0:me)/2+(e.ExtAuto?Math.round((.1*(Number(e.B)||0)+1)*100)/100:e.Ext)).toFixed(1)} mm\`,isAnimating:i===\`EXT\`,onAnimate:r,onValueChange:e=>n(t=>({...t,ExtAuto:!1,Ext:Math.max(0,e)}))}),(0,Z.jsxs)(\`label\`,{className:\`flex items-center justify-between text-[11px] text-slate-500 cursor-pointer\`,children:[(0,Z.jsx)(\`span\`,{children:\`EXT = 0.1*B + 1 Auto\`}),(0,Z.jsx)(\`input\`,{type:\`checkbox\`,checked:e.ExtAuto,onChange:e=>n(t=>({...t,ExtAuto:e.target.checked,Ext:e.target.checked?Math.round((.1*(Number(t.B)||0)+1)*100)/100:0})),`
);

// 30.4 (Lo - Section 6): Save glueClearanceReport and run collectGeometryWarnings after final bounds are computed
patchExact(
  'Section 30.4 (Lo): capture glueClearanceReport and collect Section 6 explicit geometry warnings after wr(n.paths)',
  `if(globalThis.__MSCAD_FIXES__){typeof globalThis.__MSCAD_FIXES__.enforceTrueCutBoundaryGlueClearance===\`function\`&&globalThis.__MSCAD_FIXES__.enforceTrueCutBoundaryGlueClearance(n.paths,3);if(typeof globalThis.__MSCAD_FIXES__.computeEngViewCaliperModel===\`function\`&&n.resolved){n.resolved.caliperModel=globalThis.__MSCAD_FIXES__.computeEngViewCaliperModel(e)}}n.bounds=wr(n.paths);`,
  `if(globalThis.__MSCAD_FIXES__){if(typeof globalThis.__MSCAD_FIXES__.enforceTrueCutBoundaryGlueClearance===\`function\`){n.glueClearanceReport=globalThis.__MSCAD_FIXES__.enforceTrueCutBoundaryGlueClearance(n.paths,3)}if(typeof globalThis.__MSCAD_FIXES__.computeEngViewCaliperModel===\`function\`&&n.resolved){n.resolved.caliperModel=globalThis.__MSCAD_FIXES__.computeEngViewCaliperModel(e)}}n.bounds=wr(n.paths);if(globalThis.__MSCAD_FIXES__&&typeof globalThis.__MSCAD_FIXES__.collectGeometryWarnings===\`function\`){globalThis.__MSCAD_FIXES__.collectGeometryWarnings(n,e)}`
);

// 26.7 (Versioning - Section 9): Stamp ONE matching version-timestamp-commitHash into unpacked/app.js, window.__MSCAD_ENGINE__, and unpacked/build-meta.json
const pkgMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const baseVersion = String(pkgMeta.version || '1.1.98');
const now = new Date();
const pad2 = (n) => String(n).padStart(2, '0');
const timestamp = `${String(now.getFullYear()).slice(-2)}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}`;

let commitHash = '';
try {
  const gitHead = execSync('git rev-parse --short=8 HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
    .toString('utf8')
    .trim();
  if (/^[0-9a-f]{7,12}$/i.test(gitHead)) {
    commitHash = gitHead.toLowerCase();
  }
} catch {
  // Not inside a git checkout — fall back to deterministic hash of all runtime sources
}
if (!commitHash) {
  const hash = crypto.createHash('sha256').update(code);
  for (const rel of [
    'unpacked/engineFixes.js',
    'unpacked/studioUI.js',
    'unpacked/extendedBoxLibrary.js',
    'unpacked/buildAFamilies.js',
    'unpacked/tray25050835.js',
    'unpacked/evdEngine.js',
  ]) {
    const abs = path.join(ROOT, rel);
    if (fs.existsSync(abs)) hash.update(fs.readFileSync(abs, 'utf8'));
  }
  commitHash = hash.digest('hex').slice(0, 8);
}
const unifiedBuildVersion = `${baseVersion}-${timestamp}-${commitHash}`;

patchExact(
  `Section 26.7a (Versioning): stamp unified version-timestamp-commitHash (${unifiedBuildVersion}) into dC`,
  `\`__MSCAD_EMBEDDED_VERSION__\``,
  `\`${unifiedBuildVersion}\``
);
patchExact(
  `Section 26.7b (Versioning): expose buildVersion and commitHash on window.__MSCAD_ENGINE__`,
  `extended:globalThis.__MSCAD_EXTENDED__,buildA:globalThis.__MSCAD_BUILD_A__,fixes:globalThis.__MSCAD_FIXES__,evd:globalThis.__MSCAD_EVD__});`,
  `buildVersion:dC,commitHash:\`${commitHash}\`,extended:globalThis.__MSCAD_EXTENDED__,buildA:globalThis.__MSCAD_BUILD_A__,fixes:globalThis.__MSCAD_FIXES__,evd:globalThis.__MSCAD_EVD__});`
);

fs.writeFileSync(
  path.join(ROOT, 'unpacked', 'build-meta.json'),
  JSON.stringify(
    {
      version: baseVersion,
      timestamp,
      commitHash,
      buildVersion: unifiedBuildVersion,
    },
    null,
    2
  ) + '\n',
  'utf8'
);

fs.writeFileSync(TARGET_JS, code, 'utf8');
console.log(`\nSuccessfully applied ${applied} patches to unpacked/app.js (${code.length} bytes, build=${unifiedBuildVersion}).`);








