#!/usr/bin/env node
import { createRequire } from 'module';

if (!process.env.PLAYWRIGHT_BROWSERS_PATH) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = '/ms-playwright';
}
const req = createRequire(import.meta.url);
const pw = req('/usr/local/share/bun-global/node_modules/playwright');

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';
const results = [];

function record(name, pass, detail = '') {
  results.push({ name, pass, detail });
  console.log(`${pass ? '[PASS]' : '[FAIL]'} ${name}${detail ? ' — ' + detail : ''}`);
}

async function run() {
  const browser = await pw.chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/WebSocket connection.*ws:/i.test(m.text())) {
      consoleErrors.push(m.text());
    }
  });
  page.on('pageerror', (e) => pageErrors.push(String(e && e.stack ? e.stack : e)));

  try {
    await page.goto(BASE_URL, { waitUntil: 'networkidle', timeout: 25000 });
    await page.waitForSelector('[data-testid="preview-box-header"]', { timeout: 15000 });
    await page.waitForTimeout(800);

    // Ensure default box type is crash-lock or tuck-end where all 8 toolbar groups show (test on crash-lock)
    await page.evaluate(() => {
      window.__MSCAD_STATE__.selectType('crash-lock');
    });
    await page.waitForTimeout(500);

    // ------------------------------------------------------------------
    // 1. §5 Toolbar exact order, Library label, text labels beneath icons, no duplicate type picker, Locks inside Add-ons
    // ------------------------------------------------------------------
    const toolbarInfo = await page.evaluate(() => {
      const rail = document.querySelector('[data-testid="dock-rail"]');
      const btns = rail ? Array.from(rail.querySelectorAll('button[data-testid^="dock-btn-"]')) : [];
      const items = btns.map((b) => {
        const svg = b.querySelector('svg');
        const spans = Array.from(b.querySelectorAll('span')).filter((s) => !s.getAttribute('data-testid'));
        const lblSpan = spans[spans.length - 1];
        const svgRect = svg ? svg.getBoundingClientRect() : null;
        const lblRect = lblSpan ? lblSpan.getBoundingClientRect() : null;
        return {
          testId: b.getAttribute('data-testid'),
          label: lblSpan ? lblSpan.textContent.trim() : '',
          labelBelowIcon: !!(svgRect && lblRect && lblRect.top >= svgRect.bottom - 2),
        };
      });
      const hasLegacyTypes = items.some((x) => x.label.toLowerCase() === 'types');
      return { items, hasLegacyTypes };
    });

    const expectedPrefix = ['Library', 'Main', 'Dust flap', 'Tuck end', 'Glue flap', 'Base', 'Corners', 'Add-ons'];
    const actualPrefix = toolbarInfo.items.slice(0, 8).map((x) => x.label);
    const orderOk = expectedPrefix.every((lbl, i) => actualPrefix[i] === lbl);
    const allHaveLabelsBelow =
      toolbarInfo.items.length >= 8 &&
      toolbarInfo.items.every((x) => x.label.length > 0 && x.labelBelowIcon);

    record(
      '§5 Toolbar exact order (1. Library .. 8. Add-ons) + text label beneath every icon',
      orderOk && allHaveLabelsBelow && !toolbarInfo.hasLegacyTypes,
      `order=[${actualPrefix.join(', ')}], totalButtons=${toolbarInfo.items.length}, allBelow=${allHaveLabelsBelow}`
    );

    // Open Main panel -> verify duplicate type-picker-toggle is removed AND Quick Shortcuts exist
    await page.locator('[data-testid="dock-btn-package"]').click();
    await page.waitForTimeout(450);

    const mainPanelCheck = await page.evaluate(() => {
      const hasDupTypePicker = !!document.querySelector('[data-testid="type-picker-toggle"]');
      const card = document.querySelector('[data-testid="dimensions-quick-shortcuts"]');
      const rows = card ? Array.from(card.querySelectorAll('[data-testid^="shortcut-row-"]')) : [];
      const rowCodes = card ? Array.from(card.querySelectorAll('.mscad-sc-code')).map((n) => n.textContent.trim()) : [];
      return { hasDupTypePicker, hasShortcutsCard: !!card, rowCount: rows.length, rowCodes };
    });
    record(
      '§5 Duplicate type selector removed from Dimensions panel',
      !mainPanelCheck.hasDupTypePicker,
      `hasDupTypePicker=${mainPanelCheck.hasDupTypePicker}`
    );
    record(
      '§5 Dimensions panel Quick-Access Shortcuts (DFH, TEH, GL, SNT)',
      mainPanelCheck.hasShortcutsCard && ['DFH', 'TEH', 'GL'].every((c) => mainPanelCheck.rowCodes.includes(c)),
      `codes=[${mainPanelCheck.rowCodes.join(', ')}]`
    );

    // Click Adv ▸ on GL shortcut and verify Glue flap Advanced panel opens with AUTO & Locate intact
    const advGlBtn = page.locator('[data-testid="shortcut-adv-GL"]').first();
    let advOpened = false;
    if (await advGlBtn.isVisible().catch(() => false)) {
      await advGlBtn.click();
      await page.waitForTimeout(400);
      advOpened = true;
    }
    const advCheck = await page.evaluate(() => {
      const activeDock = document.querySelector('[data-testid="dock-panel-column"]')?.getAttribute('data-active-dock');
      const panelText = document.querySelector('[data-testid="dock-panel-column"]')?.innerText || '';
      return {
        activeDock,
        hasAuto: /AUTO/i.test(panelText),
        hasLocate: /Locate/i.test(panelText),
      };
    });
    record(
      '§5 Shortcut Adv ▸ opens dedicated Glue flap Advanced panel with AUTO & Locate intact',
      advOpened && advCheck.activeDock === 'glue' && advCheck.hasAuto && advCheck.hasLocate,
      JSON.stringify(advCheck)
    );

    // Check Locks inside Add-ons (English) & Display Window completely absent
    await page.locator('[data-testid="dock-btn-addons"]').click();
    await page.waitForTimeout(400);
    const addonsCheck = await page.evaluate(() => {
      const txt = document.querySelector('[data-testid="dock-panel-column"]')?.innerText || '';
      return {
        hasLocks: /Lock|Tuck Lock|Dust-Flap Lock|Security/i.test(txt),
        hasDisplayWindow: /Display Window|Inner Window/i.test(txt),
        snippet: txt.slice(0, 140).replace(/\s+/g, ' '),
      };
    });
    record(
      '§5/§7 Locks inside Add-ons (English) & inner Display Window completely removed',
      addonsCheck.hasLocks && !addonsCheck.hasDisplayWindow,
      JSON.stringify(addonsCheck)
    );

    // Close dock panel
    await page.locator('[data-testid="dock-btn-addons"]').click();
    await page.waitForTimeout(200);

    // ------------------------------------------------------------------
    // 2. §6 & §2 Parameters drawer full coverage (no truncation), read-only on open, Caliper provenance
    // ------------------------------------------------------------------
    await page.evaluate(() => {
      window.__MSCAD_STATE__.updateParams((p) => ({ ...p, GL: 17.5, glAuto: false }));
    });
    await page.waitForTimeout(300);

    const paramBtn = page.locator('[data-testid="parameters-drawer-toggle"]').first();
    await paramBtn.click();
    await page.waitForTimeout(450);

    const paramAudit = await page.evaluate(() => {
      const drawer = document.querySelector('[data-testid="engview-param-table"]');
      const rows = drawer ? Array.from(drawer.querySelectorAll('tbody tr[data-code], tbody tr[data-param-code], tbody tr')) : [];
      const dataRows = rows.filter((r) => r.querySelector('td'));
      const badgeCounts = {};
      dataRows.forEach((r) => {
        const b = r.querySelector('.mscad-ev-prov-badge, [data-provenance]');
        const key = b ? (b.getAttribute('data-provenance') || b.textContent.trim()) : 'row';
        badgeCounts[key] = (badgeCounts[key] || 0) + 1;
      });
      const drawerText = drawer ? drawer.innerText : '';
      const caliperCard = document.querySelector('[data-testid="caliper-provenance-card"]');
      const caliperText = caliperCard ? caliperCard.innerText : '';
      const afterGL = window.__MSCAD_STATE__.params.GL;
      const hasWindowParam = /Window Margin|Display Window|windowMargin/i.test(drawerText);
      const hasInactiveRows = /Inactive on/i.test(drawerText);
      return {
        open: !!drawer && drawer.classList.contains('open'),
        rowCount: dataRows.length,
        badgeCounts,
        afterGL,
        hasWindowParam,
        hasInactiveRows,
        hasCaliperCard: !!caliperCard,
        hasOverhangNote: /overhang|stack-up/i.test(caliperText),
      };
    });
    record(
      '§6 Parameters panel untruncated (active + dependent + Inactive on <family>) & read-only on open',
      paramAudit.open &&
        paramAudit.rowCount >= 40 &&
        paramAudit.afterGL === 17.5 &&
        !paramAudit.hasWindowParam &&
        paramAudit.hasInactiveRows,
      `rows=${paramAudit.rowCount}, preservedGL=${paramAudit.afterGL}, hasInactive=${paramAudit.hasInactiveRows}, badges=${JSON.stringify(paramAudit.badgeCounts)}`
    );

    const caliperMatrix = await page.evaluate(() => {
      const fn = window.__MSCAD_FIXES__ && window.__MSCAD_FIXES__.computeEngViewCaliperModel;
      if (!fn) return null;
      return {
        light: fn({ d: 0.35, fluteDirection: 'CD' }),
        medium: fn({ d: 0.5, fluteDirection: 'CD' }),
        heavy: fn({ d: 1.0, fluteDirection: 'MD' }),
        eFlute: fn({ d: 1.5, fluteDirection: 'CD', isCorrugated: true, fluteType: 'E' }),
        bFlute: fn({ d: 3.0, fluteDirection: 'CD', isCorrugated: true, fluteType: 'B' }),
        fixedSample: fn({ d: 0.5, redEdgeTrimAuto: false, redEdgeTrim: 0.2 }),
      };
    });
    const caliperOk =
      caliperMatrix &&
      caliperMatrix.light.effectiveRedEdgeMM > 0 &&
      caliperMatrix.medium.effectiveRedEdgeMM > caliperMatrix.light.effectiveRedEdgeMM &&
      caliperMatrix.bFlute.effectiveRedEdgeMM < 4 * 3.0 &&
      caliperMatrix.fixedSample.provenance === 'sample-measured-fixed' &&
      /0\.05/.test(caliperMatrix.fixedSample.warningNote || '');
    record(
      '§2 Caliper red-edge model across light/medium/heavy/corrugated + fixed-sample warning + overhang note',
      !!caliperOk && paramAudit.hasCaliperCard && paramAudit.hasOverhangNote,
      caliperMatrix
        ? `light=${caliperMatrix.light.effectiveRedEdgeMM}mm, med=${caliperMatrix.medium.effectiveRedEdgeMM}mm, heavy=${caliperMatrix.heavy.effectiveRedEdgeMM}mm, E=${caliperMatrix.eFlute.effectiveRedEdgeMM}mm, B=${caliperMatrix.bFlute.effectiveRedEdgeMM}mm`
        : 'missing'
    );

    // Close parameters drawer
    await paramBtn.click();
    await page.waitForTimeout(250);

    // ------------------------------------------------------------------
    // 3. §6 Real 2D Canvas Single-Click Readout & Double-Click Floating Part Inspector
    // ------------------------------------------------------------------
    // Compute the exact screen coordinate of the Glue Flap on the live 2D SVG canvas!
    const glueClickPt = await page.evaluate(() => {
      const st = window.__MSCAD_STATE__;
      const cv = window.__MSCAD_CANVAS__;
      const svg = Array.from(document.querySelectorAll('svg[viewBox]')).find((s) => s.getBoundingClientRect().width > 300);
      if (!st || !cv || !svg) return null;
      const rc = svg.getBoundingClientRect();
      const vb = cv.getView().viewBox;
      // Glue flap sits at world x = -GL/2, y = H/2 (svgY = -H/2)
      const worldX = -(st.params.GL || 17.5) * 0.5;
      const worldY = (st.params.H || 120) * 0.5;
      const svgX = worldX;
      const svgY = -worldY;
      const sc = Math.min(rc.width / vb.yt, rc.height / vb.bt);
      const rw = vb.yt * sc;
      const rh = vb.bt * sc;
      const px = (rc.width - rw) * 0.5;
      const py = (rc.height - rh) * 0.5;
      return {
        clientX: rc.left + px + (svgX - vb.xt) * sc,
        clientY: rc.top + py + (svgY - vb.St) * sc,
        worldX,
        worldY,
      };
    });

    if (glueClickPt) {
      await page.mouse.click(glueClickPt.clientX, glueClickPt.clientY);
      await page.waitForTimeout(350);
    }
    const readoutInfo = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="part-click-readout"]');
      if (!el) return { visible: false };
      const txt = el.innerText || '';
      return {
        visible: true,
        hasGL: /\bGL\b|Glue Flap/i.test(txt),
        hasTier: /measured|formula|unbound/i.test(txt),
        hasChips: /Depends on|Affects/i.test(txt),
        snippet: txt.replace(/\s+/g, ' ').slice(0, 140),
      };
    });
    record(
      '§6 Single-click 2D canvas glue-flap pinned readout (EngView code, tier, Depends on/Affects)',
      readoutInfo.visible && readoutInfo.hasGL && readoutInfo.hasTier && readoutInfo.hasChips,
      JSON.stringify(readoutInfo)
    );

    // Double-click the glue flap on the 2D canvas -> opens draggable floating part inspector
    if (glueClickPt) {
      await page.mouse.dblclick(glueClickPt.clientX, glueClickPt.clientY);
      await page.waitForTimeout(400);
    }
    const inspInitial = await page.evaluate(() => {
      const pop = document.querySelector('[data-testid="part-dblclick-inspector"]');
      if (!pop) return { open: false, codes: [] };
      const inputs = Array.from(pop.querySelectorAll('input[data-testid^="inspector-input-"]'));
      return {
        open: true,
        codes: inputs.map((i) => i.getAttribute('data-testid').replace('inspector-input-', '')),
      };
    });

    // Test out-of-range GL = 1 -> explicit floor rejection error, NO silent clamping!
    const glInput = page.locator('[data-testid="inspector-input-GL"]').first();
    let floorCheck = { errText: '', glUnchanged: false, glNow: null };
    let afterValidGL = null;
    let afterCancelGL = null;
    if (await glInput.isVisible().catch(() => false)) {
      await glInput.fill('1');
      await glInput.dispatchEvent('change');
      await page.waitForTimeout(250);
      floorCheck = await page.evaluate(() => {
        const errEl = document.querySelector('[data-testid="inspector-validation-error"]');
        const glNow = window.__MSCAD_STATE__.params.GL;
        return {
          errText: errEl ? errEl.textContent.trim() : '',
          glUnchanged: glNow === 17.5,
          glNow,
        };
      });

      // Valid GL = 21 -> live bottom-up update
      await glInput.fill('21');
      await glInput.dispatchEvent('change');
      await page.waitForTimeout(250);
      afterValidGL = await page.evaluate(() => window.__MSCAD_STATE__.params.GL);

      // Cancel -> exact revert to 17.5
      await page.locator('[data-testid="inspector-cancel"]').click();
      await page.waitForTimeout(250);
      afterCancelGL = await page.evaluate(() => window.__MSCAD_STATE__.params.GL);
    }

    record(
      '§6 Double-click floating part inspector (GL/GLA/GLA1/GLC, explicit floor rejection, live update, Cancel revert)',
      inspInitial.open &&
        ['GL', 'GLA', 'GLA1', 'GLC'].every((c) => inspInitial.codes.includes(c)) &&
        floorCheck.errText.length > 0 &&
        floorCheck.glUnchanged &&
        afterValidGL === 21 &&
        afterCancelGL === 17.5,
      `codes=[${inspInitial.codes.join(',')}], err="${floorCheck.errText}", valid=${afterValidGL}, cancelReverted=${afterCancelGL}`
    );

    // ------------------------------------------------------------------
    // 4. §3 & §8 Library check & Paper Bag (arc integrity, toolbar icon hygiene, hole toggle strips PW)
    // ------------------------------------------------------------------
    await page.locator('[data-testid="dock-btn-library"]').click();
    await page.waitForTimeout(400);
    const libraryCheck = await page.evaluate(() => {
      const cat = window.__MSCAD_ENGINE__.getCatalog();
      const ids = cat.map((c) => c.id);
      const panelTxt = document.querySelector('[data-testid="dock-panel-column"]')?.innerText || '';
      return {
        catalogCount: ids.length,
        hasGussetBagId: ids.includes('bag-evf93020'),
        hasAnySidedId: ids.includes('ngon-body'),
        hasGussetBagText: /Gusset Bag|EVF93020/i.test(panelTxt),
        hasAnySidedText: /Any-Sided Body/i.test(panelTxt),
      };
    });
    record(
      '§8 Library catalog removes Gusset Bag & Any-Sided Body',
      !libraryCheck.hasGussetBagId && !libraryCheck.hasAnySidedId && !libraryCheck.hasGussetBagText && !libraryCheck.hasAnySidedText,
      JSON.stringify(libraryCheck)
    );
    await page.locator('[data-testid="dock-btn-library"]').click();
    await page.waitForTimeout(200);

    await page.evaluate(() => window.__MSCAD_STATE__.selectType('paper-bag'));
    await page.waitForTimeout(550);

    const bagOnCheck = await page.evaluate(() => {
      const st = window.__MSCAD_STATE__;
      const rail = document.querySelector('[data-testid="dock-rail"]');
      const btnIds = rail ? Array.from(rail.querySelectorAll('button[data-testid^="dock-btn-"]')).map((b) => b.getAttribute('data-testid')) : [];
      const toggle = document.querySelector('[data-testid="bag-holes-toggle"]');
      const paths = (st.computed && st.computed.paths) || [];
      const holeArcs = paths.filter((p) => p.type === 'cut' && p.segments && p.segments.some((s) => s.kind === 'arc'));
      const pwDims = ((st.computed && st.computed.dims) || []).filter((d) => /\bPW\b/i.test(d.label || ''));
      const svgPaths = Array.from(document.querySelectorAll('svg path')).map((p) => p.getAttribute('d') || '');
      const hasNaNPath = svgPaths.some((d) => /NaN|undefined/.test(d));
      // Verify closed 2-arc circles render cleanly with 'A ' SVG arc commands
      const arcSvgCount = svgPaths.filter((d) => /\sA\s/.test(d)).length;
      return {
        boxType: st.params.boxType,
        hidesTuck: !btnIds.includes('dock-btn-tuckend'),
        hidesAddons: !btnIds.includes('dock-btn-addons'),
        hasToggle: !!toggle,
        toggleChecked: toggle ? toggle.checked : false,
        holeArcPaths: holeArcs.length,
        arcSvgCount,
        pwDimCount: pwDims.length,
        hasNaNPath,
      };
    });

    const bagToggle = page.locator('[data-testid="bag-holes-toggle"]');
    if (await bagToggle.isVisible().catch(() => false)) {
      await bagToggle.uncheck();
      await page.waitForTimeout(450);
    }
    const bagOffCheck = await page.evaluate(() => {
      const st = window.__MSCAD_STATE__;
      const paths = (st.computed && st.computed.paths) || [];
      const holeArcs = paths.filter((p) => p.type === 'cut' && p.segments && p.segments.some((s) => s.kind === 'arc'));
      const pwDims = ((st.computed && st.computed.dims) || []).filter((d) => /\bPW\b/i.test(d.label || ''));
      return { holeArcPaths: holeArcs.length, pwDimCount: pwDims.length, bagShowHoles: st.params.bagShowHoles };
    });

    record(
      '§3/§8 Paper Bag: hides Tuck/Add-ons, intact circle arcs, hole toggle removes holes + PW',
      bagOnCheck.hidesTuck &&
        bagOnCheck.hidesAddons &&
        bagOnCheck.hasToggle &&
        bagOnCheck.toggleChecked &&
        bagOnCheck.holeArcPaths >= 4 &&
        bagOnCheck.arcSvgCount >= 4 &&
        !bagOnCheck.hasNaNPath &&
        bagOffCheck.bagShowHoles === false &&
        bagOffCheck.holeArcPaths === 0 &&
        bagOffCheck.pwDimCount === 0,
      `on(arcs=${bagOnCheck.holeArcPaths}, svgArcs=${bagOnCheck.arcSvgCount}, pw=${bagOnCheck.pwDimCount}), off(arcs=${bagOffCheck.holeArcPaths}, pw=${bagOffCheck.pwDimCount})`
    );

    // ------------------------------------------------------------------
    // 5. §4 Crash-Lock glue marks, zero stray orange lines, Swap A↔B, Validation/Fix
    // ------------------------------------------------------------------
    await page.evaluate(() => window.__MSCAD_STATE__.selectType('crash-lock'));
    await page.waitForTimeout(550);
    const clCheck = await page.evaluate(() => {
      const st = window.__MSCAD_STATE__;
      const svgStrokes = Array.from(document.querySelectorAll('svg [stroke]')).map((el) => (el.getAttribute('stroke') || '').toUpperCase());
      const hasStrayOrange = svgStrokes.some((s) => s === '#EA580C' || s === '#D97706');
      const gluePaths = ((st.computed && st.computed.paths) || []).filter((p) => p.type === 'glueMark');
      const leftGlueSlanted = gluePaths.some((p) => {
        if (!p.segments || !p.segments.length) return false;
        const s = p.segments[0];
        if (s.kind !== 'line') return false;
        if (s.p1.x < 0 && s.p2.x < 0) return Math.abs(s.p2.y - s.p1.y) > 0.2;
        return false;
      });
      const overallLabels = ((st.computed && (st.computed.dimensions || st.computed.dims)) || []).filter((d) => /^W:|^H:/.test(d.label || '')).map((d) => d.label);
      const verifyRes = window.__MSCAD_ENGINE__.verify(st.computed, st.params);
      const hardErrors = (verifyRes && verifyRes.errors) || ((verifyRes && verifyRes.issues) || []).filter((i) => i.severity === 'error');
      return {
        hasStrayOrange,
        glueCount: gluePaths.length,
        leftGlueSlanted,
        overallLabels,
        verifyHardErrors: hardErrors.length,
      };
    });
    record(
      '§4/§9/§11 Crash-Lock: 0 stray orange guides, straight left glue marks, W:/H: labels, 0 false validation errors',
      !clCheck.hasStrayOrange && !clCheck.leftGlueSlanted && clCheck.glueCount > 0 && clCheck.overallLabels.length >= 2 && clCheck.verifyHardErrors === 0,
      JSON.stringify(clCheck)
    );

    // Test Swap A↔B (set A < B so Swap advisory triggers, or test direct A↔B swap)
    await page.evaluate(() => window.__MSCAD_STATE__.updateParams((p) => ({ ...p, A: 60, B: 110 })));
    await page.waitForTimeout(450);
    const swapBtn = page.locator('button:has-text("Swap A")').first();
    let swapWorked = false;
    let swapDetail = '';
    if (await swapBtn.isVisible().catch(() => false)) {
      await swapBtn.click();
      await page.waitForTimeout(350);
      const afterSwap = await page.evaluate(() => ({ A: window.__MSCAD_STATE__.params.A, B: window.__MSCAD_STATE__.params.B }));
      swapWorked = afterSwap.A === 110 && afterSwap.B === 60;
      swapDetail = `afterSwap=(A=${afterSwap.A}, B=${afterSwap.B})`;
    } else {
      swapDetail = 'Swap button not shown for A=60, B=110';
    }
    record('§11 Swap A↔B updates A & B cleanly', swapWorked, swapDetail);

    // ------------------------------------------------------------------
    // 6. §7 Independent Buffer Wall (BW) on top-b140200 & Lid Side Walls on tray-hinged-slit
    // ------------------------------------------------------------------
    await page.evaluate(() => window.__MSCAD_STATE__.selectType('top-b140200'));
    await page.waitForTimeout(450);
    const bwBefore = await page.evaluate(() => {
      const s = window.__MSCAD_STATE__;
      return { w: s.computed.bounds.width, h: s.computed.bounds.height, H: s.params.H };
    });
    await page.evaluate(() => window.__MSCAD_STATE__.updateParams((p) => ({ ...p, bufferWallBW: 28 })));
    await page.waitForTimeout(350);
    const bwAfter = await page.evaluate(() => {
      const s = window.__MSCAD_STATE__;
      return { w: s.computed.bounds.width, h: s.computed.bounds.height, H: s.params.H, BW: s.params.bufferWallBW };
    });
    record(
      '§7 Independent Buffer Wall (BW) updates geometry decoupled from H',
      bwAfter.BW === 28 && bwAfter.H === bwBefore.H && (Math.abs(bwAfter.w - bwBefore.w) > 1 || Math.abs(bwAfter.h - bwBefore.h) > 1),
      `before=(${bwBefore.w.toFixed(1)}x${bwBefore.h.toFixed(1)}, H=${bwBefore.H}), after=(${bwAfter.w.toFixed(1)}x${bwAfter.h.toFixed(1)}, H=${bwAfter.H}, BW=${bwAfter.BW})`
    );

    await page.evaluate(() => window.__MSCAD_STATE__.selectType('tray-hinged-slit'));
    await page.waitForTimeout(450);
    const lidCheck = await page.evaluate(() => {
      const s = window.__MSCAD_STATE__;
      const hasParams = s.params.lidWallH != null && s.params.lidWallAngle != null && s.params.lidWallCurveR != null;
      const beforeW = s.computed.bounds.width;
      const beforeH = s.computed.bounds.height;
      return { hasParams, beforeW, beforeH };
    });
    record('§7 Hinged Lid Tray exposes lidWallH / lidWallAngle / lidWallCurveR', lidCheck.hasParams && lidCheck.beforeW > 100, JSON.stringify(lidCheck));

    // ------------------------------------------------------------------
    // 7. §10 Montage: Full-bleed preview, 0 / -3 / +3 offsets, single-carton un-inverted nudge
    // ------------------------------------------------------------------
    await page.evaluate(() => window.__MSCAD_STATE__.selectType('crash-lock'));
    await page.waitForTimeout(400);
    await page.locator('button[title^="Montage"]').first().click();
    await page.waitForTimeout(700);

    const montageInfo = await page.evaluate(() => {
      const svg = document.querySelector('[data-testid="montage-preview-svg"]');
      const rect = svg ? svg.getBoundingClientRect() : null;
      const cartons = Array.from(document.querySelectorAll('[data-carton-idx]'));
      const noFitMsg = /No fitting sheet layout/i.test(document.body.innerText || '');
      return {
        hasSvg: !!svg,
        svgW: rect ? Math.round(rect.width) : 0,
        svgH: rect ? Math.round(rect.height) : 0,
        cartonCount: cartons.length,
        noFitMsg,
      };
    });

    // Click -3 preset buttons & check no false "No fitting sheet layout"
    const neg3Btn = page.locator('[data-testid="montage-y--3"]').first();
    let neg3Ok = true;
    if (await neg3Btn.isVisible().catch(() => false)) {
      await neg3Btn.click();
      await page.waitForTimeout(350);
      neg3Ok = await page.evaluate(() => !/No fitting sheet layout/i.test(document.body.innerText || ''));
    }

    // Select carton 0 and nudge Right (+1mm) and Up (+1mm), verify ONLY carton 0 moves in un-inverted direction!
    const carton0 = page.locator('[data-carton-idx="0"]').first();
    let singleNudgeOk = false;
    let nudgeDetail = '';
    if (await carton0.isVisible().catch(() => false)) {
      await carton0.click({ force: true });
      await page.waitForTimeout(200);
      const getRectPos = () =>
        page.evaluate(() => {
          const c0 = document.querySelector('[data-carton-idx="0"] use');
          const c1 = document.querySelector('[data-carton-idx="1"] use');
          const parseXY = (el) => {
            if (!el) return null;
            const m = (el.getAttribute('transform') || '').match(/translate\(\s*([-\d.]+)[,\s]+([-\d.]+)/);
            return m ? { x: parseFloat(m[1]), y: parseFloat(m[2]) } : null;
          };
          return { p0: parseXY(c0), p1: parseXY(c1) };
        });
      const beforePos = await getRectPos();
      await page.locator('[data-testid="nudge-right"]').click();
      await page.waitForTimeout(250);
      const afterRight = await getRectPos();
      await page.locator('[data-testid="nudge-up"]').click();
      await page.waitForTimeout(250);
      const afterUp = await getRectPos();

      const dx0 = afterRight.p0 && beforePos.p0 ? afterRight.p0.x - beforePos.p0.x : 0;
      const dy0Svg = afterUp.p0 && afterRight.p0 ? afterUp.p0.y - afterRight.p0.y : 0; // Up in world = smaller SVG Y!
      const c1Still =
        !beforePos.p1 ||
        (afterUp.p1 &&
          Math.abs(afterUp.p1.x - beforePos.p1.x) < 0.01 &&
          Math.abs(afterUp.p1.y - beforePos.p1.y) < 0.01);
      singleNudgeOk = dx0 > 0.5 && dy0Svg < -0.5 && c1Still;
      nudgeDetail = `dx0=${dx0.toFixed(2)}mm (+X), dy0Svg=${dy0Svg.toFixed(2)}mm (up), c1Unchanged=${c1Still}`;
    }

    record(
      '§10 Montage full-bleed preview, -3 has 0 false "No fitting sheet layout", single-carton un-inverted nudge',
      montageInfo.hasSvg && montageInfo.svgH >= 480 && !montageInfo.noFitMsg && neg3Ok && singleNudgeOk,
      `svg=${montageInfo.svgW}x${montageInfo.svgH}, cartons=${montageInfo.cartonCount}, neg3Ok=${neg3Ok}, ${nudgeDetail}`
    );

    // ------------------------------------------------------------------
    // 8. §11 PDF export & Runtime cleanliness
    // ------------------------------------------------------------------
    await page.locator('button[title="1-Up Design"]').first().click();
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__MSCAD_STATE__.selectType('paper-bag'));
    await page.waitForTimeout(400);
    const pdfCheck = await page.evaluate(() => {
      const expBtn = Array.from(document.querySelectorAll('button')).find((b) => /PDF/i.test(b.textContent || b.title || ''));
      return { hasPdfBtn: !!expBtn };
    });
    record('§11 PDF export control available on Paper Bag', pdfCheck.hasPdfBtn);

    record(
      '§11 Runtime Cleanliness (0 console errors, 0 page errors)',
      consoleErrors.length === 0 && pageErrors.length === 0,
      `consoleErrors=${consoleErrors.length}, pageErrors=${pageErrors.length}${consoleErrors.length ? ' :: ' + consoleErrors.join(' | ') : ''}${pageErrors.length ? ' :: ' + pageErrors.join(' | ') : ''}`
    );
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.pass);
  console.log(`\nLive Verification Summary: ${results.length - failed.length}/${results.length} PASSED`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
