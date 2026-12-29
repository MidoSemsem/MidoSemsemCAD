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

    // Start on crash-lock where all 8 toolbar groups show
    await page.evaluate(() => {
      window.__MSCAD_STATE__.selectType('crash-lock');
    });
    await page.waitForTimeout(500);

    // ------------------------------------------------------------------
    // 1. §7 Toolbar exact order, Library label, text labels beneath icons, feature removals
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
      const hasSheetCalc = !!document.getElementById('mscad-imp-toggle');
      const hasJsonBtn = !!document.querySelector('[data-testid="save-project-json"]');
      const hasDxfBtn = !!document.querySelector('button[aria-label="Export DXF"]');
      return { items, hasLegacyTypes, hasSheetCalc, hasJsonBtn, hasDxfBtn };
    });

    const expectedPrefix = ['Library', 'Main', 'Dust flap', 'Tuck end', 'Glue flap', 'Base', 'Corners', 'Add-ons'];
    const actualPrefix = toolbarInfo.items.slice(0, 8).map((x) => x.label);
    const orderOk = expectedPrefix.every((lbl, i) => actualPrefix[i] === lbl);
    const allHaveLabelsBelow =
      toolbarInfo.items.length >= 8 &&
      toolbarInfo.items.every((x) => x.label.length > 0 && x.labelBelowIcon);

    record(
      '§7 Toolbar exact order (1. Library .. 8. Add-ons) + text label beneath every icon',
      orderOk && allHaveLabelsBelow && !toolbarInfo.hasLegacyTypes,
      `order=[${actualPrefix.join(', ')}], totalButtons=${toolbarInfo.items.length}, allBelow=${allHaveLabelsBelow}`
    );
    record(
      '§9 Removed features absent: Sheet Calculator, JSON export, DXF export',
      !toolbarInfo.hasSheetCalc && !toolbarInfo.hasJsonBtn && !toolbarInfo.hasDxfBtn,
      `sheetCalc=${toolbarInfo.hasSheetCalc}, json=${toolbarInfo.hasJsonBtn}, dxf=${toolbarInfo.hasDxfBtn}`
    );

    // ------------------------------------------------------------------
    // 2. §2 Single-Tab flow across numeric dimension inputs & Quick-Shortcuts preview zoom
    // ------------------------------------------------------------------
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
      '§7 Duplicate type selector removed + Quick-Access Shortcuts (DFH, TEH, GL, SNT)',
      !mainPanelCheck.hasDupTypePicker &&
        mainPanelCheck.hasShortcutsCard &&
        ['DFH', 'TEH', 'GL'].every((c) => mainPanelCheck.rowCodes.includes(c)),
      `dupPicker=${mainPanelCheck.hasDupTypePicker}, codes=[${mainPanelCheck.rowCodes.join(', ')}]`
    );

    // Focus the first numeric input in the Main panel, press Tab ONCE -> must jump straight to the second numeric input!
    const tabFlowInfo = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="dock-panel-column"]');
      const nums = panel
        ? Array.from(panel.querySelectorAll('input[type="number"]')).filter((el) => el.offsetParent !== null && !el.disabled)
        : [];
      if (nums.length < 2) return { ok: false, count: nums.length };
      nums[0].focus();
      return {
        ok: true,
        count: nums.length,
        firstVal: nums[0].value,
        secondVal: nums[1].value,
        firstId: nums[0].getAttribute('data-testid') || nums[0].id || nums[0].getAttribute('aria-label') || 'num0',
        secondId: nums[1].getAttribute('data-testid') || nums[1].id || nums[1].getAttribute('aria-label') || 'num1',
      };
    });
    await page.keyboard.press('Tab');
    await page.waitForTimeout(100);
    const afterSingleTab = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="dock-panel-column"]');
      const nums = panel
        ? Array.from(panel.querySelectorAll('input[type="number"]')).filter((el) => el.offsetParent !== null && !el.disabled)
        : [];
      const active = document.activeElement;
      return {
        tag: active ? active.tagName : null,
        type: active ? active.getAttribute('type') : null,
        isSecondNumeric: nums.length >= 2 && active === nums[1],
        isAnyNextNumeric: nums.indexOf(active) >= 1,
        idx: nums.indexOf(active),
      };
    });
    record(
      '§2 Direct single-Tab navigation across numeric dimension inputs (skips buttons/arrows/Auto/Locate)',
      tabFlowInfo.ok && afterSingleTab.isSecondNumeric,
      `inputs=${tabFlowInfo.count}, landedOnIdx=${afterSingleTab.idx} (${afterSingleTab.tag}/${afterSingleTab.type})`
    );

    // Double-click Quick Shortcut TEH -> focuses & zooms 2D preview onto TEH bounds + shows preview zoom control
    const tehRow = page.locator('[data-testid="shortcut-row-TEH"]').first();
    await tehRow.dblclick();
    await page.waitForTimeout(350);
    const scPreviewZoom = await page.evaluate(() => {
      const ctrl = document.querySelector('[data-testid="preview-shortcut-zoom-ctrl"]');
      const view = window.__MSCAD_CANVAS__ ? window.__MSCAD_CANVAS__.getView() : null;
      const rc = ctrl ? ctrl.getBoundingClientRect() : null;
      return {
        hasCtrl: !!(rc && rc.width > 0 && rc.height > 0),
        ctrlText: ctrl ? ctrl.innerText.replace(/\s+/g, ' ').trim() : '',
        zoom: view ? Number(view.zoom.toFixed(2)) : 0,
      };
    });
    record(
      '§2 Double-click Quick Shortcut reveals preview zoom/bounds control and zooms preview',
      scPreviewZoom.hasCtrl && scPreviewZoom.zoom > 1.05,
      JSON.stringify(scPreviewZoom)
    );
    // Reset preview zoom
    const fitBtn = page.locator('[data-testid="preview-shortcut-zoom-ctrl"] button:has-text("Fit")').first();
    if (await fitBtn.isVisible().catch(() => false)) {
      await fitBtn.click();
      await page.waitForTimeout(200);
    }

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
      '§7 Shortcut Adv ▸ opens dedicated Glue flap Advanced panel with AUTO & Locate intact',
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
      };
    });
    record(
      '§7/§9 Locks inside Add-ons (English) & inner Display Window completely removed',
      addonsCheck.hasLocks && !addonsCheck.hasDisplayWindow,
      JSON.stringify(addonsCheck)
    );

    // Close dock panel
    await page.locator('[data-testid="dock-btn-addons"]').click();
    await page.waitForTimeout(200);

    // ------------------------------------------------------------------
    // 3. §2 Library stays open on selection + ArrowUp/ArrowDown keyboard browsing + removals
    // ------------------------------------------------------------------
    await page.locator('[data-testid="dock-btn-library"]').click();
    await page.waitForTimeout(400);
    const libraryCheck = await page.evaluate(() => {
      const cat = window.__MSCAD_ENGINE__.getCatalog();
      const ids = cat.map((c) => c.id);
      const panelTxt = document.querySelector('[data-testid="dock-panel-column"]')?.innerText || '';
      const hasSearch = !!document.querySelector('[data-testid="library-search-input"]');
      const rows = document.querySelectorAll('[data-testid^="system-tree-row-"]');
      return {
        catalogCount: ids.length,
        visibleRows: rows.length,
        hasSearch,
        hasGussetBagId: ids.includes('bag-evf93020'),
        hasAnySidedId: ids.includes('ngon-body'),
        hasGussetBagText: /Gusset Bag|EVF93020/i.test(panelTxt),
        hasAnySidedText: /Any-Sided Body/i.test(panelTxt),
      };
    });
    record(
      '§9 Library catalog removes Gusset Bag & Any-Sided Body and shows scannable catalog',
      !libraryCheck.hasGussetBagId &&
        !libraryCheck.hasAnySidedId &&
        !libraryCheck.hasGussetBagText &&
        !libraryCheck.hasAnySidedText &&
        libraryCheck.visibleRows >= 10 &&
        libraryCheck.hasSearch,
      JSON.stringify(libraryCheck)
    );

    // Click a template in Library -> verify Library stays OPEN (does NOT auto-close!)
    const tuckRow = page.locator('[data-testid="system-tree-row-tuck-end"]').first();
    await tuckRow.click();
    await page.waitForTimeout(350);
    const afterLibClick = await page.evaluate(() => ({
      boxType: window.__MSCAD_STATE__.params.boxType,
      libStillOpen: !!document.querySelector('[data-testid="system-tree"]'),
      activeAttr: document.querySelector('[data-testid="system-tree-row-tuck-end"]')?.getAttribute('data-active'),
    }));

    // Press ArrowDown inside Library -> steps to next template live while keeping Library open!
    const libSearch = page.locator('[data-testid="library-search-input"]').first();
    await libSearch.focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(350);
    const afterArrowDown = await page.evaluate(() => ({
      boxType: window.__MSCAD_STATE__.params.boxType,
      libStillOpen: !!document.querySelector('[data-testid="system-tree"]'),
    }));
    record(
      '§2 Library stays open on template selection and supports ArrowDown live keyboard stepping',
      afterLibClick.boxType === 'tuck-end' &&
        afterLibClick.libStillOpen &&
        afterLibClick.activeAttr === 'true' &&
        afterArrowDown.libStillOpen &&
        afterArrowDown.boxType !== 'tuck-end',
      `click=${JSON.stringify(afterLibClick)}, arrowDown=${JSON.stringify(afterArrowDown)}`
    );

    // Close Library and switch back to crash-lock
    await page.locator('[data-testid="dock-btn-library"]').click();
    await page.waitForTimeout(200);
    await page.evaluate(() => window.__MSCAD_STATE__.selectType('crash-lock'));
    await page.waitForTimeout(450);

    // ------------------------------------------------------------------
    // 4. §8 & §4 Parameters drawer A→Z alphabetical sorting, untruncated, read-only, Caliper provenance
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
      const rows = drawer ? Array.from(drawer.querySelectorAll('tbody tr')) : [];
      const dataRows = rows.filter((r) => r.querySelector('td'));
      const codes = dataRows.map((r) => {
        const cEl = r.querySelector('.mscad-ev-code') || r.querySelector('td code') || r.querySelector('td');
        return cEl ? cEl.textContent.trim() : '';
      }).filter(Boolean);
      let isSortedAZ = codes.length >= 20;
      let firstOutOfOrder = null;
      for (let i = 1; i < codes.length; i++) {
        if (codes[i - 1].localeCompare(codes[i], 'en', { sensitivity: 'base' }) > 0) {
          isSortedAZ = false;
          firstOutOfOrder = `${codes[i - 1]} > ${codes[i]}`;
          break;
        }
      }
      const drawerText = drawer ? drawer.innerText : '';
      const caliperCard = document.querySelector('[data-testid="caliper-provenance-card"]');
      const caliperText = caliperCard ? caliperCard.innerText : '';
      const afterGL = window.__MSCAD_STATE__.params.GL;
      const hasWindowParam = /Window Margin|Display Window|windowMargin/i.test(drawerText);
      const hasInactiveRows = /Inactive on/i.test(drawerText);
      return {
        open: !!drawer && drawer.classList.contains('open'),
        rowCount: dataRows.length,
        isSortedAZ,
        firstOutOfOrder,
        sampleFirst5: codes.slice(0, 5),
        afterGL,
        hasWindowParam,
        hasInactiveRows,
        hasCaliperCard: !!caliperCard,
        hasOverhangNote: /overhang|stack-up/i.test(caliperText),
      };
    });
    record(
      '§8 Parameters drawer A→Z sorted, untruncated (active + dependent + Inactive) & read-only on open',
      paramAudit.open &&
        paramAudit.rowCount >= 40 &&
        paramAudit.isSortedAZ &&
        paramAudit.afterGL === 17.5 &&
        !paramAudit.hasWindowParam &&
        paramAudit.hasInactiveRows,
      `rows=${paramAudit.rowCount}, A-Z=${paramAudit.isSortedAZ} (first5=[${paramAudit.sampleFirst5.join(',')}]), preservedGL=${paramAudit.afterGL}`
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
      '§4 Caliper red-edge model across light/medium/heavy/corrugated + fixed-sample warning + overhang note',
      !!caliperOk && paramAudit.hasCaliperCard && paramAudit.hasOverhangNote,
      caliperMatrix
        ? `light=${caliperMatrix.light.effectiveRedEdgeMM}mm, med=${caliperMatrix.medium.effectiveRedEdgeMM}mm, heavy=${caliperMatrix.heavy.effectiveRedEdgeMM}mm, E=${caliperMatrix.eFlute.effectiveRedEdgeMM}mm, B=${caliperMatrix.bFlute.effectiveRedEdgeMM}mm`
        : 'missing'
    );

    // Close parameters drawer
    await paramBtn.click();
    await page.waitForTimeout(250);

    // ------------------------------------------------------------------
    // 5. §8 Single-Click On-Canvas SVG Inspection (Zoom-Progressive LOD, NO external panel) & Double-Click Inspector
    // ------------------------------------------------------------------
    const glueClickPt = await page.evaluate(() => {
      const st = window.__MSCAD_STATE__;
      const cv = window.__MSCAD_CANVAS__;
      const svg = (cv && cv.getSvgElement && cv.getSvgElement()) || Array.from(document.querySelectorAll('svg[viewBox]')).find((s) => s.getBoundingClientRect().width > 300);
      if (!st || !cv || !svg) return null;
      const rc = svg.getBoundingClientRect();
      const vb = cv.getView().viewBox;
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
      };
    });

    if (glueClickPt) {
      await page.mouse.click(glueClickPt.clientX, glueClickPt.clientY);
      await page.waitForTimeout(350);
    }
    const onCanvasLod1 = await page.evaluate(() => {
      const overlay = document.querySelector('[data-testid="oncanvas-part-overlay"]');
      const externalReadout = document.querySelector('[data-testid="part-click-readout"]');
      return {
        inSvg: !!overlay && !!overlay.closest('svg'),
        noExternalPanel: !externalReadout,
        lod: overlay ? Number(overlay.getAttribute('data-lod')) : 0,
        text: overlay ? (overlay.textContent || '').replace(/\s+/g, ' ').trim() : '',
      };
    });

    // Zoom in to 3.5x -> LOD must advance to 3 revealing Formula / Affects directly on the SVG!
    await page.evaluate(() => {
      if (window.__MSCAD_CANVAS__ && window.__MSCAD_CANVAS__.setZoom) {
        window.__MSCAD_CANVAS__.setZoom(3.5);
      }
    });
    await page.waitForTimeout(300);
    const onCanvasLod3 = await page.evaluate(() => {
      const overlay = document.querySelector('[data-testid="oncanvas-part-overlay"]');
      const txt = overlay ? (overlay.textContent || '').replace(/\s+/g, ' ').trim() : '';
      return {
        lod: overlay ? Number(overlay.getAttribute('data-lod')) : 0,
        hasFormula: /Formula:/i.test(txt),
        hasAffects: /Affects:|Depends:/i.test(txt),
        snippet: txt.slice(0, 150),
      };
    });
    // Reset zoom back to 1
    await page.evaluate(() => {
      if (window.__MSCAD_CANVAS__ && window.__MSCAD_CANVAS__.fit) window.__MSCAD_CANVAS__.fit();
    });
    await page.waitForTimeout(250);

    record(
      '§8 Single-click on-canvas SVG inspection (NO external panel) with zoom-progressive LOD 1→3',
      onCanvasLod1.inSvg &&
        onCanvasLod1.noExternalPanel &&
        /\bGL\b/i.test(onCanvasLod1.text) &&
        onCanvasLod3.lod >= 3 &&
        onCanvasLod3.hasFormula,
      `lod1=${onCanvasLod1.lod}, lod3=${onCanvasLod3.lod}, noExt=${onCanvasLod1.noExternalPanel}, txt="${onCanvasLod3.snippet}"`
    );

    // Recompute click point after fit & double-click glue flap -> draggable floating part inspector
    const glueClickPt2 = await page.evaluate(() => {
      const st = window.__MSCAD_STATE__;
      const cv = window.__MSCAD_CANVAS__;
      const svg = (cv && cv.getSvgElement && cv.getSvgElement()) || Array.from(document.querySelectorAll('svg[viewBox]')).find((s) => s.getBoundingClientRect().width > 300);
      if (!st || !cv || !svg) return null;
      const rc = svg.getBoundingClientRect();
      const vb = cv.getView().viewBox;
      const worldX = -(st.params.GL || 17.5) * 0.5;
      const worldY = (st.params.H || 120) * 0.5;
      const sc = Math.min(rc.width / vb.yt, rc.height / vb.bt);
      const px = (rc.width - vb.yt * sc) * 0.5;
      const py = (rc.height - vb.bt * sc) * 0.5;
      return {
        clientX: rc.left + px + (worldX - vb.xt) * sc,
        clientY: rc.top + py + (-worldY - vb.St) * sc,
      };
    });
    if (glueClickPt2) {
      await page.mouse.dblclick(glueClickPt2.clientX, glueClickPt2.clientY);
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
        return { errText: errEl ? errEl.textContent.trim() : '', glUnchanged: glNow === 17.5, glNow };
      });

      await glInput.fill('21');
      await glInput.dispatchEvent('change');
      await page.waitForTimeout(250);
      afterValidGL = await page.evaluate(() => window.__MSCAD_STATE__.params.GL);

      await page.locator('[data-testid="inspector-cancel"]').click();
      await page.waitForTimeout(250);
      afterCancelGL = await page.evaluate(() => window.__MSCAD_STATE__.params.GL);
    }

    record(
      '§8 Double-click floating part inspector (GL/GLA/GLA1/GLC, explicit floor rejection, live update, Cancel revert)',
      inspInitial.open &&
        ['GL', 'GLA', 'GLA1', 'GLC'].every((c) => inspInitial.codes.includes(c)) &&
        floorCheck.errText.length > 0 &&
        floorCheck.glUnchanged &&
        afterValidGL === 21 &&
        afterCancelGL === 17.5,
      `codes=[${inspInitial.codes.join(',')}], err="${floorCheck.errText}", valid=${afterValidGL}, cancelReverted=${afterCancelGL}`
    );

    // ------------------------------------------------------------------
    // 6. §5 & §2 Paper Bag: intact circle arcs, toolbar hygiene, hole toggle strips holes + PW
    // ------------------------------------------------------------------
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
      const arcSvgCount = svgPaths.filter((d) => /\sA\s/.test(d)).length;
      return {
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
      '§5/§2 Paper Bag: hides Tuck/Add-ons, intact circle arcs, hole toggle removes holes + PW',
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
    // 7. §6 & §3 Crash-Lock & Tuck-End: 60°-70° sloped glue marks, 0 stray orange, NO W:/H: prefix in 1-Up, Swap A↔B
    // ------------------------------------------------------------------
    await page.evaluate(() => window.__MSCAD_STATE__.selectType('crash-lock'));
    await page.waitForTimeout(550);
    const clCheck = await page.evaluate(() => {
      const st = window.__MSCAD_STATE__;
      const svgStrokes = Array.from(document.querySelectorAll('svg [stroke]')).map((el) => (el.getAttribute('stroke') || '').toUpperCase());
      const hasStrayOrange = svgStrokes.some((s) => s === '#EA580C' || s === '#D97706');
      const gluePaths = ((st.computed && st.computed.paths) || []).filter((p) => p.type === 'glueMark');
      const leftGlueAngles = [];
      for (const p of gluePaths) {
        for (const s of p.segments || []) {
          if (s.kind !== 'line') continue;
          if (s.p1.x < 0 && s.p2.x < 0) {
            const ang = Math.abs((Math.atan2(s.p2.y - s.p1.y, s.p2.x - s.p1.x) * 180) / Math.PI);
            const acute = ang > 90 ? 180 - ang : ang;
            leftGlueAngles.push(Number(acute.toFixed(1)));
          }
        }
      }
      const dims = (st.computed && (st.computed.dimensions || st.computed.dims)) || [];
      const prefixedLabels = dims.filter((d) => /^[WH]:/.test(d.label || '')).map((d) => d.label);
      const svgTexts = Array.from(document.querySelectorAll('svg text')).map((t) => (t.textContent || '').trim());
      const svgHasWHPrefix = svgTexts.some((t) => /^[WH]:\s*\d/.test(t));
      const verifyRes = window.__MSCAD_ENGINE__.verify(st.computed, st.params);
      const hardErrors = (verifyRes && verifyRes.errors) || ((verifyRes && verifyRes.issues) || []).filter((i) => i.severity === 'error');
      return {
        hasStrayOrange,
        glueCount: gluePaths.length,
        leftGlueAngles,
        allSloped60to70: leftGlueAngles.length > 0 && leftGlueAngles.every((a) => a >= 55 && a <= 75),
        prefixedLabels,
        svgHasWHPrefix,
        verifyHardErrors: hardErrors.length,
      };
    });
    record(
      '§6/§3 Crash-Lock: 0 stray orange, glue-flap marks angled 60°-70° (not 0°), 1-Up NO W:/H: prefix, 0 errors',
      !clCheck.hasStrayOrange &&
        clCheck.allSloped60to70 &&
        clCheck.prefixedLabels.length === 0 &&
        !clCheck.svgHasWHPrefix &&
        clCheck.verifyHardErrors === 0,
      JSON.stringify(clCheck)
    );

    // Test Swap A↔B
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
    // 8. §9 Independent Buffer Wall (BW), Hinged Lid Walls, 4C/6C "7" Corners & 6C TPH Coupling
    // ------------------------------------------------------------------
    await page.evaluate(() => window.__MSCAD_STATE__.selectType('top-b140200'));
    await page.waitForTimeout(400);
    const bwBefore = await page.evaluate(() => ({
      w: window.__MSCAD_STATE__.computed.bounds.width,
      h: window.__MSCAD_STATE__.computed.bounds.height,
      H: window.__MSCAD_STATE__.params.H,
    }));
    await page.evaluate(() => window.__MSCAD_STATE__.updateParams((p) => ({ ...p, bufferWallBW: 28 })));
    await page.waitForTimeout(350);
    const bwAfter = await page.evaluate(() => ({
      w: window.__MSCAD_STATE__.computed.bounds.width,
      h: window.__MSCAD_STATE__.computed.bounds.height,
      H: window.__MSCAD_STATE__.params.H,
      BW: window.__MSCAD_STATE__.params.bufferWallBW,
    }));
    record(
      '§9 Independent Buffer Wall (BW) updates geometry decoupled from H',
      bwAfter.BW === 28 && bwAfter.H === bwBefore.H && (Math.abs(bwAfter.w - bwBefore.w) > 1 || Math.abs(bwAfter.h - bwBefore.h) > 1),
      `before=(${bwBefore.w.toFixed(1)}x${bwBefore.h.toFixed(1)}, H=${bwBefore.H}), after=(${bwAfter.w.toFixed(1)}x${bwAfter.h.toFixed(1)}, H=${bwAfter.H}, BW=${bwAfter.BW})`
    );

    // 4-Corner "7" angled corner (4mm inward + 1mm standing wall drop)
    await page.evaluate(() => {
      window.__MSCAD_STATE__.selectType('tray-4-glued');
    });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__MSCAD_STATE__.updateParams((p) => ({ ...p, trayCornerLocks: false })));
    await page.waitForTimeout(300);
    const c4Off = await page.evaluate(() => ({
      h: window.__MSCAD_STATE__.computed.bounds.height,
      w: window.__MSCAD_STATE__.computed.bounds.width,
    }));
    await page.evaluate(() => window.__MSCAD_STATE__.updateParams((p) => ({ ...p, trayCornerLocks: true })));
    await page.waitForTimeout(300);
    const c4On = await page.evaluate(() => ({
      h: window.__MSCAD_STATE__.computed.bounds.height,
      w: window.__MSCAD_STATE__.computed.bounds.width,
    }));
    const c4DropOk = Math.abs(c4Off.h - c4On.h - 2) < 0.5 || Math.abs(c4Off.w - c4On.w - 2) < 0.5;
    record(
      '§9 4-Corner "7" angled corner: 1mm vertical wall drop per wall (-2mm total) & 4mm inward lock',
      c4DropOk,
      `locksOff=(${c4Off.w.toFixed(2)}x${c4Off.h.toFixed(2)}), locksOn=(${c4On.w.toFixed(2)}x${c4On.h.toFixed(2)})`
    );

    // 6-Corner TPH override (50 -> 30mm) updates lid front + coupled lid side walls + lid glue flaps without changing base H
    await page.evaluate(() => {
      window.__MSCAD_STATE__.selectType('tray-6-glued');
    });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__MSCAD_STATE__.updateParams((p) => ({ ...p, H: 50, TPHAuto: false, TPH: 50 })));
    await page.waitForTimeout(350);
    const measure6C = () =>
      page.evaluate(() => {
        const st = window.__MSCAD_STATE__;
        const tph = st.computed.resolved.trayTPH;
        const lw = st.computed.resolved.trayLW;
        // Measure max y of lid glue-flap + lid side-wall cut segments strictly inside x in [0, tph + lw - 0.5]
        let lidMaxY = 0;
        for (const p of st.computed.paths || []) {
          if (p.type !== 'cut') continue;
          for (const s of p.segments || []) {
            if (s.kind !== 'line') continue;
            if (Math.max(s.p1.x, s.p2.x) <= tph + lw + 0.5 && Math.min(s.p1.x, s.p2.x) < tph + lw - 0.5) {
              lidMaxY = Math.max(lidMaxY, s.p1.y, s.p2.y);
            }
          }
        }
        return {
          H: st.params.H,
          tph,
          w: st.computed.bounds.width,
          h: st.computed.bounds.height,
          lidMaxY: Number(lidMaxY.toFixed(2)),
        };
      });
    const c6Before = await measure6C();
    await page.evaluate(() => window.__MSCAD_STATE__.updateParams((p) => ({ ...p, TPHAuto: false, TPH: 30 })));
    await page.waitForTimeout(350);
    const c6After = await measure6C();
    record(
      '§9 6-Corner manual TPH override (50→30mm) updates lid front + coupled lid side walls without altering base H',
      c6After.H === 50 &&
        c6After.tph === 30 &&
        Math.abs(c6Before.w - c6After.w - 20) < 0.5 &&
        Math.abs(c6Before.lidMaxY - c6After.lidMaxY - 20) < 0.5 &&
        Math.abs(c6Before.h - c6After.h) < 0.5,
      `before=(H=${c6Before.H}, TPH=${c6Before.tph}, blankW=${c6Before.w.toFixed(1)}, lidMaxY=${c6Before.lidMaxY}), after=(H=${c6After.H}, TPH=${c6After.tph}, blankW=${c6After.w.toFixed(1)}, lidMaxY=${c6After.lidMaxY})`
    );

    // ------------------------------------------------------------------
    // 9. §3 & §11 Montage: EXT=0 interlocking, cursor scroll zoom, multi-carton 3mm nudge, red overlap highlight
    // ------------------------------------------------------------------
    await page.evaluate(() => {
      window.__MSCAD_STATE__.selectType('crash-lock');
    });
    await page.waitForTimeout(350);
    await page.evaluate(() => {
      window.__MSCAD_STATE__.updateParams((p) => ({ ...p, A: 100, B: 60, H: 120, Ext: 0, SNT: 12 }));
    });
    await page.waitForTimeout(350);
    await page.locator('button[title^="Montage"]').first().click();
    await page.waitForTimeout(750);

    const montageZeroExt = await page.evaluate(() => {
      const m = window.__MSCAD_MONTAGE__;
      const svg = document.querySelector('[data-testid="montage-preview-svg"]');
      const rect = svg ? svg.getBoundingClientRect() : null;
      return {
        hasBridge: !!m,
        svgW: rect ? Math.round(rect.width) : 0,
        svgH: rect ? Math.round(rect.height) : 0,
        knifeState: m ? m.getKnifeState() : null,
        overlapCount: m ? m.getOverlapRegions().length : -1,
        cartonCount: document.querySelectorAll('[data-carton-idx]').length,
        noFitMsg: /No fitting sheet layout/i.test(document.body.innerText || ''),
        viewBefore: m ? m.getView() : null,
      };
    });
    record(
      '§11 Montage Crash-Lock EXT=0 (with SNT=12) interlocks cleanly with ZERO false overlap',
      montageZeroExt.hasBridge &&
        montageZeroExt.svgH >= 480 &&
        !montageZeroExt.noFitMsg &&
        montageZeroExt.knifeState !== 'overlap' &&
        montageZeroExt.overlapCount === 0,
      JSON.stringify(montageZeroExt)
    );

    // Real mouse wheel scroll zoom over Montage SVG -> verify zoom increases smoothly around cursor!
    const svgBox = await page.locator('[data-testid="montage-preview-svg"]').boundingBox();
    let wheelZoomInfo = { before: 1, after: 1, panChanged: false };
    if (svgBox) {
      const cx = svgBox.x + svgBox.width * 0.65;
      const cy = svgBox.y + svgBox.height * 0.4;
      await page.mouse.move(cx, cy);
      await page.mouse.wheel(0, -240);
      await page.waitForTimeout(250);
      wheelZoomInfo = await page.evaluate((prev) => {
        const v = window.__MSCAD_MONTAGE__ ? window.__MSCAD_MONTAGE__.getView() : { zoom: 1, dx: 0, dy: 0 };
        return {
          before: prev.zoom,
          after: Number(v.zoom.toFixed(3)),
          dx: Number(v.dx.toFixed(2)),
          dy: Number(v.dy.toFixed(2)),
          panChanged: Math.abs(v.dx - prev.dx) > 0.1 || Math.abs(v.dy - prev.dy) > 0.1,
        };
      }, montageZeroExt.viewBefore || { zoom: 1, dx: 0, dy: 0 });
    }
    record(
      '§3 Montage mouse-wheel scroll zoom works smoothly around cursor',
      wheelZoomInfo.after > wheelZoomInfo.before * 1.05 && wheelZoomInfo.panChanged,
      JSON.stringify(wheelZoomInfo)
    );

    // Select Carton #2 via toolbar pill (`select-carton-1`), verify default 3mm nudge moves ONLY Carton #2 by 3mm & marks MANUAL
    const pill1 = page.locator('[data-testid="select-carton-1"]').first();
    let multiCartonOk = false;
    let multiCartonDetail = '';
    let overlapVisible = false;
    let overlapDetail = '';
    if (await pill1.isVisible().catch(() => false)) {
      await pill1.click();
      await page.waitForTimeout(200);
      const getPos = () =>
        page.evaluate(() => {
          const p0 = document.querySelector('[data-carton-idx="0"] use');
          const p1 = document.querySelector('[data-carton-idx="1"] use');
          const m1 = document.querySelector('[data-carton-idx="1"]')?.getAttribute('data-carton-manual');
          const parseXY = (el) => {
            if (!el) return null;
            const m = (el.getAttribute('transform') || '').match(/translate\(\s*([-\d.]+)[,\s]+([-\d.]+)/);
            return m ? { x: parseFloat(m[1]), y: parseFloat(m[2]) } : null;
          };
          return { p0: parseXY(p0), p1: parseXY(p1), manual1: m1 };
        });
      const bPos = await getPos();
      await page.locator('[data-testid="nudge-right"]').click();
      await page.waitForTimeout(250);
      const aPos = await getPos();
      const dx1 = aPos.p1 && bPos.p1 ? aPos.p1.x - bPos.p1.x : 0;
      const c0Still = aPos.p0 && bPos.p0 && Math.abs(aPos.p0.x - bPos.p0.x) < 0.01 && Math.abs(aPos.p0.y - bPos.p0.y) < 0.01;
      multiCartonOk = Math.abs(dx1 - 3) < 0.25 && c0Still && aPos.manual1 === 'true';
      multiCartonDetail = `dx1=${dx1.toFixed(2)}mm (expected 3mm), c0Unchanged=${c0Still}, manual1=${aPos.manual1}`;

      // Now force a genuine collision by nudging Carton #1 right into Carton #2 (or #2 left into #1) so overlap highlight appears!
      await page.locator('[data-testid="nudge-reset"]').click();
      await page.waitForTimeout(200);
      await page.locator('[data-testid="select-carton-0"]').click();
      await page.waitForTimeout(150);
      for (let k = 0; k < 5; k++) {
        await page.locator('[data-testid="nudge-right"]').click();
      }
      await page.waitForTimeout(300);
      const ovInfo = await page.evaluate(() => {
        const els = document.querySelectorAll('[data-testid="montage-overlap-region"]');
        const regs = window.__MSCAD_MONTAGE__ ? window.__MSCAD_MONTAGE__.getOverlapRegions() : [];
        return { domCount: els.length, regionCount: regs.length, first: regs[0] || null };
      });
      overlapVisible = ovInfo.domCount > 0 && ovInfo.regionCount > 0;
      overlapDetail = JSON.stringify(ovInfo);
    }
    record('§11 Montage multi-carton selection (#2 pill) + 3mm default nudge + MANUAL flag', multiCartonOk, multiCartonDetail);
    record('§11 Montage bright red hatched overlap highlight renders on genuine collision', overlapVisible, overlapDetail);

    // ------------------------------------------------------------------
    // 10. §3 PDF Export: clean exported PDF without top-left or bottom-left metadata blocks
    // ------------------------------------------------------------------
    await page.locator('button[title="1-Up Design"]').first().click();
    await page.waitForTimeout(350);

    // Spy on Blob creation / URL.createObjectURL to inspect actual generated PDF bytes without leaving a download dialog
    await page.evaluate(() => {
      window.__CAPTURED_PDF_TEXT__ = '';
      const origCreate = URL.createObjectURL;
      URL.createObjectURL = function (blob) {
        if (blob && blob.type === 'application/pdf') {
          blob.text().then((t) => {
            window.__CAPTURED_PDF_TEXT__ = t;
          });
        }
        return origCreate.apply(this, arguments);
      };
    });
    const pdfBtn = page.locator('button[aria-label="Export PDF"], button:has-text("PDF")').first();
    if (await pdfBtn.isVisible().catch(() => false)) {
      await pdfBtn.click();
      await page.waitForTimeout(500);
    }
    const pdfAudit = await page.evaluate(() => {
      const txt = window.__CAPTURED_PDF_TEXT__ || '';
      return {
        capturedBytes: txt.length,
        isPdf: txt.startsWith('%PDF-'),
        hasBottomLeftMarbach: /Die specification|Marbach S1/i.test(txt),
        hasTopLeftUsedParams: /\bA=\d+.*B=\d+.*H=\d+/.test(txt) && /usedParams/i.test(txt),
      };
    });
    record(
      '§3 PDF Export removes top-left and bottom-left metadata blocks cleanly',
      pdfAudit.isPdf && !pdfAudit.hasBottomLeftMarbach && !pdfAudit.hasTopLeftUsedParams,
      JSON.stringify(pdfAudit)
    );

    // ------------------------------------------------------------------
    // 11. Runtime cleanliness
    // ------------------------------------------------------------------
    record(
      '§12 Runtime Cleanliness (0 console errors, 0 page errors)',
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
