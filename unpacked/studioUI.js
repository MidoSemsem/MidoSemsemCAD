/* MidoSemsemCAD Studio UI Enhancements:
 * 1. Quick Primary Dimensions Strip (A | B | H | GL | d) with strict red-flash bounds
 * 2. Inline-Editable EngView 21.10 6-Column Parameter Table (Name, Group, Expression, Value, Min, Max)
 *    with group filters, search, double-click explanations, and EngView 21.10 Online Help link
 * 3. Material-Switch Safety (asks before overwriting manually edited dependent parameters when
 *    switching Duplex <-> Corrugated) + Structural Rule one-click Fix advisories
 * 4. Press Sheet Imposition Calculator powered by the native polygon-nesting engine across
 *    all 18 standard press sheets + custom sheet, live multi-up SVG preview, die-maker specs & Apply
 */
(function () {
  'use strict';

  const ENGVIEW_HELP_URL =
    'https://www.engview.com/online_help/21.10/prinect_package_designer/en/home.htm#t=default.htm';

  // Drawer & UI state
  let evOpen = false;
  let evGroupFilter = 'All';
  let evSearch = '';
  let selectedHelpCode = null;
  let evErrorNote = null;

  let impOpen = false;
  let impState = {
    runQuantity: 5000,
    costPerSqm: 25,
    currency: 'EGP',
    gutterMode: 'auto-stripping',
    customGutter: 3,
    impositionMode: 'auto',
    tierFilter: 'all',
    customSheetW: 1000,
    customSheetH: 1400,
    includeCustom: false,
    selectedLayoutId: null,
  };
  let impCache = null;

  // Material-switch safety & structural advisory state
  const manualEdits = new Set(); // tracks user-edited dependent keys (GL, DFC, GLC, LSC, TEC)
  let pendingMaterialSwitch = null; // { targetD, targetCorrugated }
  let dismissedAdvisoryKey = null;

  let quickStripEl = null;
  let evDrawerEl = null;
  let impDrawerEl = null;
  let safetyBarEl = null;

  function fmt(v, digits = 2) {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return '—';
      return Number(v.toFixed(digits)).toString();
    }
    return String(v);
  }

  function fmtMoney(v, cur) {
    if (!Number.isFinite(v)) return '—';
    return `${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
  }

  // Maps EngView parameter codes to live React params keys when directly editable
  function resolveEditableParamKey(code, params) {
    if (!params) return null;
    const directMap = {
      A: 'A',
      B: 'B',
      H: 'H',
      d: 'd',
      GL: 'GL',
      DFH: 'DFH',
      TEH: 'TEH',
      TH: 'TEH',
      TER: 'TER',
      GLC: 'GLC',
      LSC: 'LSC',
      TEC: 'TEC',
      DFC: 'DFC',
      GLA: 'GLA',
      GLA1: 'GLA1',
      CB: 'CB',
      SNT: 'SNT',
      Ext: 'Ext',
      EXT: 'Ext',
      CLPA: 'CLPA',
      CLFA: 'CLFA',
      SLO: 'SLO',
      SLD: 'SLD',
      SLL: 'SLL',
      FH: 'FH',
      SW: 'SW',
      LH: 'LH',
      DH: 'DH',
      LG: 'LG',
      DxT: 'DxT',
      DyT: 'DyT',
      DxT1: 'DxT1',
      DyT1: 'DyT1',
      DxT2: 'DxT2',
      DyT2: 'DyT2',
      DxFT: 'DxFT',
      DxFB1: 'DxFB1',
      DxZY: 'DxZY',
      DyZY: 'DyZY',
      ZX: 'ZX',
      beta: 'beta',
      TTH: 'TTH',
      TCR2: 'TCR2',
      H2: 'burgerLidHeight',
      H1: 'LH',
      CSW: 'CSW',
      FPH: 'trayFPH',
      ALid: 'trayLidAllowance',
      RedEdgeTrim: 'redEdgeTrim',
    };
    const mapped = directMap[code];
    if (mapped && Object.prototype.hasOwnProperty.call(params, mapped)) {
      return mapped;
    }
    if (
      Object.prototype.hasOwnProperty.call(params, code) &&
      typeof params[code] === 'number'
    ) {
      return code;
    }
    return null;
  }

  function getSafeBounds(code, boxType, minVal, maxVal) {
    let min = Number.isFinite(minVal) ? minVal : null;
    let max = Number.isFinite(maxVal) ? maxVal : null;

    if (code === 'A') {
      const floor = boxType === 'burger-arched-front' ? 105 : 20;
      min = min === null ? floor : Math.max(min, floor);
      max = max === null ? 2000 : max;
    } else if (code === 'B') {
      const floor = boxType === 'burger-arched-front' ? 105 : 18;
      min = min === null ? floor : Math.max(min, floor);
      max = max === null ? 2000 : max;
    } else if (code === 'H') {
      min = min === null ? 15 : Math.max(min, 15);
      max = max === null ? 2000 : max;
    } else if (code === 'd') {
      min = 0.2;
      max = 8;
    } else if (code === 'RedEdgeTrim') {
      min = 0;
      max = 3;
    } else if (code === 'GL') {
      min = Math.max(4, min === null ? 4 : min);
      max = max === null ? 60 : max;
    } else if (code === 'DFC' || code === 'GLC' || code === 'LSC' || code === 'TEC') {
      min = min === null ? 0 : Math.max(0, min);
      max = max === null ? 15 : max;
    }
    return { min, max };
  }

  // Commit any parameter edit with Material-Switch Safety & Auto-flag clearing
  function commitParamChange(key, value, { forceMaterialApply = null } = {}) {
    const st = window.__MSCAD_STATE__;
    if (!st || !st.updateParams || !st.params) return;

    const prevD = Number(st.params.d) || 0.5;
    const prevCorr = prevD >= 1.5;

    if (key === 'd') {
      const nextCorr = value >= 1.5;
      if (
        prevCorr !== nextCorr &&
        manualEdits.size > 0 &&
        forceMaterialApply === null
      ) {
        pendingMaterialSwitch = {
          targetD: value,
          targetCorrugated: nextCorr,
          editedKeys: Array.from(manualEdits),
        };
        syncSafetyBar();
        return;
      }
      st.updateParams((prev) => {
        const next = { ...prev, d: value, isCorrugated: nextCorr };
        if (forceMaterialApply !== 'keep') {
          next.DFC = Number((1.5 * value).toFixed(2));
          next.GLC = value;
          next.LSC = value;
          next.TEC = value;
          if (forceMaterialApply === 'update') manualEdits.clear();
        }
        return next;
      });
      pendingMaterialSwitch = null;
      syncSafetyBar();
      return;
    }

    if (['GL', 'DFC', 'GLC', 'LSC', 'TEC'].includes(key)) {
      manualEdits.add(key);
    }

    st.updateParams((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'GL') next.glAuto = false;
      if (key === 'DFH') next.DFHAuto = false;
      if (key === 'DFC') next.DFCAuto = false;
      if (key === 'TER') next.TERAuto = false;
      if (key === 'SLL') next.SLLAuto = false;
      if (key === 'Ext') next.ExtAuto = false;
      if (key === 'LH') next.trayLidHeightAuto = false;
      if (key === 'FH') next.rscFlapAuto = false;
      if (key === 'SW') next.rscSlotGapAuto = false;
      if (key === 'trayFPH') next.trayFPHAuto = false;
      if (key === 'trayLidAllowance') next.trayLidAllowanceAuto = false;
      if (key === 'redEdgeTrim') next.redEdgeTrimAuto = false;
      if (key === 'DxT' || key === 'DyT') {
        next.DxT = value;
        next.DyT = value;
      }
      return next;
    });
  }

  // ==========================================================================
  // 1. ENGVIEW 21.10 PARAMETER TABLE ROWS
  // ==========================================================================
  function getEngViewRows(state, engine) {
    if (!state || !state.params || !engine) return [];
    const p = state.params;
    const res = (state.computed && state.computed.resolved) || {};
    const boxType = String(p.boxType || '');
    const specs = (engine.paramSpecs && engine.paramSpecs[boxType]) || [];
    const meta = engine.paramMeta || {};

    const rows = [];
    const seen = new Set();

    function pushRow(code, group, expr, val, min, max, help, locked = false) {
      if (!code || seen.has(code)) return;
      seen.add(code);
      const m = meta[code] || {};
      const bounds = getSafeBounds(code, boxType, min, max);
      const paramKey = locked ? null : resolveEditableParamKey(code, p);
      rows.push({
        code,
        name: m.name || code,
        group: group || m.group || 'Main',
        expr: expr || code,
        value: val,
        min: bounds.min,
        max: bounds.max,
        paramKey,
        locked: locked || !paramKey,
        help:
          help ||
          m.why ||
          `${code} (${m.name || 'parameter'}) governs the active ${boxType} structure.`,
      });
    }

    const minAB = boxType === 'burger-arched-front' ? 105 : 20;
    pushRow('A', 'Main', 'A', p.A, minAB, 2000, 'Primary box length (A). Changing A scales major panels and blank width.');
    pushRow('B', 'Main', 'B', p.B, boxType === 'burger-arched-front' ? 105 : 18, 2000, 'Primary box width (B). Drives side panels and computed dust flap height PH = B - 1.5.');
    pushRow('H', 'Main', 'H', p.H, 15, 2000, 'Box height (H). Governs wall height, spine, and vertical blank span.');
    pushRow('d', 'Board', 'd()', p.d, 0.5, 8, 'Board thickness (d). Duplex = 0.5 mm; Corrugated >= 1.5 mm. Drives DFC = 1.5 * d and stripping gap (3/5 mm).');

    if (res.GL !== undefined) {
      pushRow('GL', 'Glue Flap', 'GL', res.GL, 4, 60, 'Side glue flap width (GL). EngView workshop minimum is 4 mm for folder-gluer retention.');
    }
    if (res.DFC !== undefined) {
      pushRow('DFC', 'Flaps', '1.5 * d', res.DFC, 0.75, 12, 'Dust Flap Correction (DFC = 1.5 * board thickness). Computed edge correction, never a knife gap.');
    }
    if (res.PH !== undefined) {
      pushRow('PH', 'Flaps', 'B - 1.5', res.PH, 10, null, 'Computed Dust Flap / Tuck Panel Height (PH = B - 1.5). Locked to box depth so it never drifts.', true);
    }
    if (res.DFH !== undefined) {
      pushRow('DFH', 'Flaps', 'Auto(B, PH)', res.DFH, 4, res.maxDFH || null, 'Dust Flap Height (DFH) computed from box depth and closure geometry.');
    }
    pushRow('Z', 'Flaps', '7.00', 7, 7, 7, 'Dust flap straight shoulder depth (Z = 7.00 mm fixed at every board thickness).', true);
    pushRow('ZZ', 'Flaps', '2.00', 2, 2, 2, 'Dust flap chamfer depth (ZZ = 2.00 mm fixed at every board thickness).', true);

    for (const sp of specs) {
      let val = null;
      let exprTxt = sp.code;
      let minVal = null;
      let maxVal = null;
      try {
        if (sp.ours) val = sp.ours(p);
        else if (sp.expr && typeof sp.expr.fn === 'function') val = sp.expr.fn(p);
        else if (p[sp.code] !== undefined) val = p[sp.code];
        if (sp.expr && sp.expr.text) exprTxt = sp.expr.text;
        if (sp.min && typeof sp.min.fn === 'function') minVal = sp.min.fn(p);
        if (sp.max && typeof sp.max.fn === 'function') maxVal = sp.max.fn(p);
      } catch (_err) {
        // Ignore non-applicable expression for active size
      }
      const isStepLockedExt = (sp.code === 'Ext' || sp.code === 'EXT') && Number(p.STEPs) === 1;
      pushRow(
        sp.code,
        sp.group || 'Family',
        isStepLockedExt ? '0 (STEPs on)' : exprTxt,
        isStepLockedExt ? 0 : val,
        minVal,
        maxVal,
        sp.why || sp.oursNote,
        isStepLockedExt
      );
    }

    return rows;
  }

  // ==========================================================================
  // 2. MATERIAL-SWITCH SAFETY & STRUCTURAL ADVISORY BAR
  // ==========================================================================
  function ensureSafetyBar() {
    if (safetyBarEl && document.body.contains(safetyBarEl)) return;
    safetyBarEl = document.createElement('div');
    safetyBarEl.id = 'mscad-safety-bar';
    safetyBarEl.setAttribute('role', 'status');
    document.body.appendChild(safetyBarEl);
  }

  function syncSafetyBar() {
    ensureSafetyBar();
    if (!safetyBarEl) return;
    const st = window.__MSCAD_STATE__;
    const p = st && st.params;

    // Priority 1: Pending Material-Switch confirmation
    if (pendingMaterialSwitch) {
      const { targetD, targetCorrugated, editedKeys } = pendingMaterialSwitch;
      const modeName = targetCorrugated ? `Corrugated (${targetD} mm)` : `Duplex (${targetD} mm)`;
      safetyBarEl.className = 'open';
      safetyBarEl.innerHTML = '';

      const msg = document.createElement('div');
      msg.className = 'mscad-sb-msg';
      msg.innerHTML = `<strong>Material Switch Guard:</strong> Switching to ${modeName}. You manually edited <strong>${editedKeys.join(', ')}</strong>. Update dependent clearances for ${modeName} or keep your manual edits?`;

      const acts = document.createElement('div');
      acts.className = 'mscad-sb-actions';

      const btnUpdate = document.createElement('button');
      btnUpdate.type = 'button';
      btnUpdate.className = 'mscad-sb-primary';
      btnUpdate.textContent = `Update for ${targetCorrugated ? 'Corrugated' : 'Duplex'}`;
      btnUpdate.addEventListener('click', () => {
        commitParamChange('d', targetD, { forceMaterialApply: 'update' });
      });

      const btnKeep = document.createElement('button');
      btnKeep.type = 'button';
      btnKeep.className = 'mscad-sb-secondary';
      btnKeep.textContent = 'Keep Manual Edits';
      btnKeep.addEventListener('click', () => {
        commitParamChange('d', targetD, { forceMaterialApply: 'keep' });
      });

      const btnCancel = document.createElement('button');
      btnCancel.type = 'button';
      btnCancel.className = 'mscad-sb-secondary';
      btnCancel.textContent = 'Cancel';
      btnCancel.addEventListener('click', () => {
        pendingMaterialSwitch = null;
        syncSafetyBar();
        syncUI();
      });

      acts.appendChild(btnUpdate);
      acts.appendChild(btnKeep);
      acts.appendChild(btnCancel);
      safetyBarEl.appendChild(msg);
      safetyBarEl.appendChild(acts);
      return;
    }

    // Priority 2: Structural Rule Advisories (one-click Fix, never silent auto-mutation)
    if (p) {
      const isCrashOrSnap =
        p.boxType === 'crash-lock' ||
        p.boxType === 'snap-lock' ||
        (p.boxType === 'basic' && (p.basicBottomClosure === 'crash-lock' || p.basicBottomClosure === 'snap-lock'));

      if (isCrashOrSnap && Number(p.A) < Number(p.B)) {
        const key = `swap:${p.boxType}:${p.A}:${p.B}`;
        if (dismissedAdvisoryKey !== key) {
          safetyBarEl.className = 'open warn';
          safetyBarEl.innerHTML = '';
          const msg = document.createElement('div');
          msg.className = 'mscad-sb-msg';
          msg.innerHTML = `<strong>Structural Advisory:</strong> Length A (${fmt(p.A)} mm) is narrower than Width B (${fmt(p.B)} mm). EngView crash/snap lids fold cleanly on the wide side (A &ge; B).`;

          const acts = document.createElement('div');
          acts.className = 'mscad-sb-actions';

          const btnFix = document.createElement('button');
          btnFix.type = 'button';
          btnFix.className = 'mscad-sb-primary';
          btnFix.textContent = 'Fix: Swap A ↔ B';
          btnFix.addEventListener('click', () => {
            st.updateParams((prev) => ({ ...prev, A: prev.B, B: prev.A }));
          });

          const btnDismiss = document.createElement('button');
          btnDismiss.type = 'button';
          btnDismiss.className = 'mscad-sb-secondary';
          btnDismiss.textContent = 'Dismiss';
          btnDismiss.addEventListener('click', () => {
            dismissedAdvisoryKey = key;
            syncSafetyBar();
          });

          acts.appendChild(btnFix);
          acts.appendChild(btnDismiss);
          safetyBarEl.appendChild(msg);
          safetyBarEl.appendChild(acts);
          return;
        }
      }

      if ((p.boxType === 'paper-bag' || p.boxType === 'bag-evf93020') && Number(p.A) > 500) {
        const key = `bag:${p.boxType}:${p.A}`;
        if (dismissedAdvisoryKey !== key) {
          safetyBarEl.className = 'open warn';
          safetyBarEl.innerHTML = '';
          const msg = document.createElement('div');
          msg.className = 'mscad-sb-msg';
          msg.innerHTML = `<strong>Wide Paper Bag (> 50 cm):</strong> Bag width A = ${fmt(p.A)} mm exceeds standard 1-piece press sheet width. Consider splitting into a 2-piece half-bag or reducing A to 500 mm.`;

          const acts = document.createElement('div');
          acts.className = 'mscad-sb-actions';

          const btnFix = document.createElement('button');
          btnFix.type = 'button';
          btnFix.className = 'mscad-sb-primary';
          btnFix.textContent = 'Fix: Set A = 500 mm';
          btnFix.addEventListener('click', () => {
            st.updateParams((prev) => ({ ...prev, A: 500 }));
          });

          const btnDismiss = document.createElement('button');
          btnDismiss.type = 'button';
          btnDismiss.className = 'mscad-sb-secondary';
          btnDismiss.textContent = 'Keep Wide';
          btnDismiss.addEventListener('click', () => {
            dismissedAdvisoryKey = key;
            syncSafetyBar();
          });

          acts.appendChild(btnFix);
          acts.appendChild(btnDismiss);
          safetyBarEl.appendChild(msg);
          safetyBarEl.appendChild(acts);
          return;
        }
      }
    }

    safetyBarEl.className = '';
  }

  // ==========================================================================
  // 3. QUICK PRIMARY DIMENSIONS STRIP (Header Bar)
  // ==========================================================================
  function ensureQuickStrip() {
    const headerRow = document.querySelector('header > div:first-child');
    if (!headerRow) return;

    if (!quickStripEl || !document.body.contains(quickStripEl)) {
      quickStripEl = document.createElement('div');
      quickStripEl.id = 'mscad-quick-strip';
      quickStripEl.setAttribute('data-testid', 'quick-dim-strip');

      const fields = [
        { key: 'A', label: 'A', step: '1', title: 'Length A (mm)' },
        { key: 'B', label: 'B', step: '1', title: 'Width B (mm)' },
        { key: 'H', label: 'H', step: '1', title: 'Height H (mm)' },
        { key: 'GL', label: 'GL', step: '0.5', title: 'Glue Flap GL (mm)', hideMd: true },
        { key: 'd', label: 'd', step: '0.1', title: 'Board Thickness d (mm)', hideMd: true },
      ];

      for (const f of fields) {
        const wrap = document.createElement('label');
        wrap.className = 'mscad-qfield' + (f.hideMd ? ' mscad-qhide-md' : '');
        wrap.dataset.qdim = f.key;
        wrap.title = f.title;

        const lbl = document.createElement('span');
        lbl.textContent = f.label;

        const inp = document.createElement('input');
        inp.type = 'number';
        inp.step = f.step;
        inp.dataset.qkey = f.key;
        inp.setAttribute('aria-label', f.title);

        const commit = () => {
          const st = window.__MSCAD_STATE__;
          if (!st || !st.params) return;
          const v = parseFloat(inp.value);
          const { min, max } = getSafeBounds(f.key, st.params.boxType, null, null);
          if (!Number.isFinite(v) || (min !== null && v < min) || (max !== null && v > max)) {
            inp.classList.add('mscad-invalid');
            window.setTimeout(() => {
              inp.classList.remove('mscad-invalid');
              syncUI();
            }, 680);
            return;
          }
          inp.classList.remove('mscad-invalid');
          commitParamChange(f.key, v);
        };

        inp.addEventListener('change', commit);
        inp.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            commit();
            inp.blur();
          }
        });

        wrap.appendChild(lbl);
        wrap.appendChild(inp);
        quickStripEl.appendChild(wrap);
      }

      const sep = document.createElement('span');
      sep.className = 'mscad-qsep';
      quickStripEl.appendChild(sep);

      const evBtn = document.createElement('button');
      evBtn.type = 'button';
      evBtn.className = 'mscad-qbtn mscad-qbtn-ev';
      evBtn.id = 'mscad-ev-toggle';
      evBtn.textContent = 'EngView Table';
      evBtn.title = 'Open inline-editable EngView 21.10 6-column Parameter Table';
      evBtn.addEventListener('click', () => {
        evOpen = !evOpen;
        if (evOpen) impOpen = false;
        syncDrawers();
      });
      quickStripEl.appendChild(evBtn);

      const impBtn = document.createElement('button');
      impBtn.type = 'button';
      impBtn.className = 'mscad-qbtn mscad-qbtn-imp';
      impBtn.id = 'mscad-imp-toggle';
      impBtn.textContent = 'Sheet Calculator';
      impBtn.title = 'Compare & optimize multiple die-cut layouts across standard press sheets';
      impBtn.addEventListener('click', () => {
        impOpen = !impOpen;
        if (impOpen) {
          evOpen = false;
          impCache = null;
        }
        syncDrawers();
      });
      quickStripEl.appendChild(impBtn);

      const firstChild = headerRow.firstElementChild;
      if (firstChild && firstChild.nextSibling) {
        headerRow.insertBefore(quickStripEl, firstChild.nextSibling);
      } else {
        headerRow.appendChild(quickStripEl);
      }
    }
  }

  // ==========================================================================
  // 4. INLINE-EDITABLE ENGVIEW 21.10 PARAMETER TABLE DRAWER
  // ==========================================================================
  function ensureEvDrawer() {
    if (evDrawerEl && document.body.contains(evDrawerEl)) return;

    evDrawerEl = document.createElement('aside');
    evDrawerEl.id = 'mscad-engview-drawer';
    evDrawerEl.setAttribute('data-testid', 'engview-param-table');

    const head = document.createElement('div');
    head.className = 'mscad-ev-head';

    const titleWrap = document.createElement('div');
    const title = document.createElement('span');
    title.className = 'mscad-ev-title';
    title.textContent = 'EngView 21.10 Parameter Table';
    const sub = document.createElement('span');
    sub.className = 'mscad-ev-sub';
    sub.id = 'mscad-ev-subtitle';
    titleWrap.appendChild(title);
    titleWrap.appendChild(sub);

    const actions = document.createElement('div');
    actions.className = 'mscad-ev-actions';

    const helpLink = document.createElement('a');
    helpLink.className = 'mscad-ev-link';
    helpLink.href = ENGVIEW_HELP_URL;
    helpLink.target = '_blank';
    helpLink.rel = 'noopener noreferrer';
    helpLink.textContent = 'EngView 21.10 Help ↗';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'mscad-ev-close';
    closeBtn.setAttribute('aria-label', 'Close EngView Parameter Table');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      evOpen = false;
      syncDrawers();
    });

    actions.appendChild(helpLink);
    actions.appendChild(closeBtn);
    head.appendChild(titleWrap);
    head.appendChild(actions);

    const toolbar = document.createElement('div');
    toolbar.className = 'mscad-ev-toolbar';

    const tabsWrap = document.createElement('div');
    tabsWrap.className = 'mscad-ev-tabs';
    tabsWrap.id = 'mscad-ev-tabs';

    const searchInp = document.createElement('input');
    searchInp.type = 'search';
    searchInp.className = 'mscad-ev-search';
    searchInp.placeholder = 'Filter code or name...';
    searchInp.setAttribute('aria-label', 'Filter parameters');
    searchInp.addEventListener('input', () => {
      evSearch = searchInp.value.trim().toLowerCase();
      syncEvDrawer();
    });

    toolbar.appendChild(tabsWrap);
    toolbar.appendChild(searchInp);

    const body = document.createElement('div');
    body.className = 'mscad-ev-body';

    const table = document.createElement('table');
    table.className = 'mscad-ev-table';
    table.innerHTML =
      '<thead><tr><th>Name</th><th>Group</th><th>Expression</th><th class="num">Value (mm)</th><th class="num">Min</th><th class="num">Max</th></tr></thead><tbody id="mscad-ev-tbody"></tbody>';
    body.appendChild(table);

    const helpBox = document.createElement('div');
    helpBox.className = 'mscad-ev-help';
    helpBox.id = 'mscad-ev-help';
    helpBox.textContent = 'Edit any unlocked value inline (Enter to commit) or double-click a row for its EngView 21.10 formula and limits.';

    evDrawerEl.appendChild(head);
    evDrawerEl.appendChild(toolbar);
    evDrawerEl.appendChild(body);
    evDrawerEl.appendChild(helpBox);
    document.body.appendChild(evDrawerEl);
  }

  function syncEvDrawer() {
    ensureEvDrawer();
    const toggleBtn = document.getElementById('mscad-ev-toggle');
    if (toggleBtn) toggleBtn.classList.toggle('active', evOpen);
    if (!evDrawerEl) return;

    evDrawerEl.classList.toggle('open', evOpen);
    if (!evOpen) return;

    const st = window.__MSCAD_STATE__;
    const eng = window.__MSCAD_ENGINE__;
    const allRows = getEngViewRows(st, eng);

    const sub = document.getElementById('mscad-ev-subtitle');
    if (sub && st && st.params) {
      const cat = eng && eng.getAllCatalog ? eng.getAllCatalog() : [];
      const item = cat.find((x) => x.id === st.params.boxType);
      sub.textContent = item ? `${item.label} · ${allRows.length} parameters` : `${st.params.boxType}`;
    }

    // Group filter buttons
    const groups = ['All', ...Array.from(new Set(allRows.map((r) => r.group)))];
    if (!groups.includes(evGroupFilter)) evGroupFilter = 'All';
    const tabsWrap = document.getElementById('mscad-ev-tabs');
    if (tabsWrap) {
      tabsWrap.innerHTML = '';
      for (const g of groups) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mscad-ev-tab' + (evGroupFilter === g ? ' active' : '');
        b.textContent = g;
        b.addEventListener('click', () => {
          evGroupFilter = g;
          syncEvDrawer();
        });
        tabsWrap.appendChild(b);
      }
    }

    const rows = allRows.filter((r) => {
      if (evGroupFilter !== 'All' && r.group !== evGroupFilter) return false;
      if (evSearch) {
        const hay = `${r.code} ${r.name} ${r.group} ${r.expr}`.toLowerCase();
        if (!hay.includes(evSearch)) return false;
      }
      return true;
    });

    const tbody = document.getElementById('mscad-ev-tbody');
    const helpBox = document.getElementById('mscad-ev-help');
    if (!tbody) return;
    tbody.innerHTML = '';

    for (const r of rows) {
      const tr = document.createElement('tr');
      if (selectedHelpCode === r.code) tr.classList.add('selected');

      const tdName = document.createElement('td');
      const codeEl = document.createElement('span');
      codeEl.className = 'mscad-ev-code';
      codeEl.textContent = r.code;
      tdName.appendChild(codeEl);
      if (r.name && r.name !== r.code) {
        tdName.appendChild(document.createTextNode(r.name));
      }

      const tdGrp = document.createElement('td');
      const grpEl = document.createElement('span');
      grpEl.className = 'mscad-ev-grp';
      grpEl.textContent = r.group;
      tdGrp.appendChild(grpEl);

      const tdExpr = document.createElement('td');
      tdExpr.className = 'mono';
      tdExpr.textContent = r.expr;

      const tdVal = document.createElement('td');
      tdVal.className = 'num';
      if (!r.locked && r.paramKey && typeof r.value === 'number' && Number.isFinite(r.value)) {
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.className = 'mscad-ev-input';
        inp.step = r.code === 'd' || r.code === 'DFC' ? '0.1' : '0.5';
        inp.value = fmt(r.value);
        inp.setAttribute('aria-label', `${r.code} value`);
        inp.addEventListener('click', (ev) => ev.stopPropagation());
        const commitRow = () => {
          const nv = parseFloat(inp.value);
          const belowMin = r.min !== null && nv < r.min - 1e-6;
          const aboveMax = r.max !== null && nv > r.max + 1e-6;
          if (!Number.isFinite(nv) || belowMin || aboveMax) {
            inp.classList.add('mscad-invalid');
            evErrorNote = `${r.code} (${r.name}) rejected: value must be ${
              r.min !== null ? `>= ${fmt(r.min)}` : ''
            }${r.min !== null && r.max !== null ? ' and ' : ''}${
              r.max !== null ? `<= ${fmt(r.max)}` : ''
            } mm. Holding last valid value (${fmt(r.value)} mm).`;
            if (helpBox) {
              helpBox.className = 'mscad-ev-help error';
              helpBox.textContent = evErrorNote;
            }
            window.setTimeout(() => {
              inp.classList.remove('mscad-invalid');
              inp.value = fmt(r.value);
            }, 680);
            return;
          }
          evErrorNote = null;
          if (helpBox) helpBox.className = 'mscad-ev-help';
          if (Math.abs(nv - r.value) > 1e-6) {
            commitParamChange(r.paramKey, nv);
          }
        };
        inp.addEventListener('change', commitRow);
        inp.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            commitRow();
            inp.blur();
          }
        });
        tdVal.appendChild(inp);
      } else {
        const span = document.createElement('span');
        span.className = 'mscad-ev-computed';
        span.textContent = fmt(r.value);
        span.title = 'Derived automatically by EngView formula';
        tdVal.appendChild(span);
      }

      const tdMin = document.createElement('td');
      tdMin.className = 'mono num';
      tdMin.textContent = fmt(r.min);

      const tdMax = document.createElement('td');
      tdMax.className = 'mono num';
      tdMax.textContent = fmt(r.max);

      tr.appendChild(tdName);
      tr.appendChild(tdGrp);
      tr.appendChild(tdExpr);
      tr.appendChild(tdVal);
      tr.appendChild(tdMin);
      tr.appendChild(tdMax);

      const showHelp = () => {
        selectedHelpCode = r.code;
        evErrorNote = null;
        if (helpBox) {
          helpBox.className = 'mscad-ev-help';
          helpBox.innerHTML = '';
          const b = document.createElement('strong');
          b.textContent = `${r.code} (${r.name}) · ${r.group}: `;
          const span = document.createElement('span');
          span.textContent = `${r.help} ${r.locked ? '[Computed by EngView rule]' : '[Editable inline]'}`;
          helpBox.appendChild(b);
          helpBox.appendChild(span);
        }
        for (const rowEl of tbody.querySelectorAll('tr')) {
          rowEl.classList.toggle('selected', rowEl === tr);
        }
      };

      tr.addEventListener('click', showHelp);
      tr.addEventListener('dblclick', showHelp);
      tbody.appendChild(tr);
    }
  }

  // ==========================================================================
  // 5. PRESS SHEET IMPOSITION CALCULATOR (Multi-Sheet & Multi-Strategy Optimizer)
  // ==========================================================================
  function buildOneUpSvgPaths(computed) {
    if (!computed || !computed.paths || !computed.bounds) return { cut: '', crease: '', glue: '' };
    const b = computed.bounds;
    const ox = b.minX;
    const oy = b.minY;
    const h = b.height;
    const tx = (x) => (x - ox).toFixed(2);
    const ty = (y) => (h - (y - oy)).toFixed(2);

    const out = { cut: [], crease: [], glue: [] };
    for (const p of computed.paths) {
      const bucket =
        p.type === 'cut' || p.type === 'cut-crease' || p.type === 'perf'
          ? out.cut
          : p.type === 'crease'
            ? out.crease
            : p.type === 'glue'
              ? out.glue
              : null;
      if (!bucket) continue;
      for (const s of p.segments || []) {
        if (s.kind === 'line') {
          bucket.push(`M${tx(s.p1.x)},${ty(s.p1.y)}L${tx(s.p2.x)},${ty(s.p2.y)}`);
        } else if (s.kind === 'arc') {
          const sa = (s.startAngleDeg * Math.PI) / 180;
          const ea = (s.endAngleDeg * Math.PI) / 180;
          const x1 = s.cx + s.r * Math.cos(sa);
          const y1 = s.cy + s.r * Math.sin(sa);
          const x2 = s.cx + s.r * Math.cos(ea);
          const y2 = s.cy + s.r * Math.sin(ea);
          let da = s.ccw ? s.endAngleDeg - s.startAngleDeg : s.startAngleDeg - s.endAngleDeg;
          while (da < 0) da += 360;
          if (da === 0) da = 360;
          const large = da > 180 ? 1 : 0;
          const sweep = s.ccw ? 0 : 1; // inverted Y
          bucket.push(
            `M${tx(x1)},${ty(y1)}A${s.r.toFixed(2)},${s.r.toFixed(2)} 0 ${large} ${sweep} ${tx(x2)},${ty(y2)}`
          );
        }
      }
    }
    return {
      cut: out.cut.join(' '),
      crease: out.crease.join(' '),
      glue: out.glue.join(' '),
    };
  }

  function runImpositionCalculator() {
    const st = window.__MSCAD_STATE__;
    const eng = window.__MSCAD_ENGINE__;
    if (!st || !st.computed || !st.params || !eng || !eng.impose) return null;

    const p = st.params;
    const baseCfg = {
      ...(eng.defaultImpositionConfig || {}),
      layoutDriver: 'sheet',
      sheetMode: 'auto-best',
      gutterMode: impState.gutterMode,
      customGutter: Math.max(0, Number(impState.customGutter) || 0),
      impositionMode: impState.impositionMode,
      allowRotation90: true,
      allowInterlock180: true,
      allowAbsHeight: true,
      maxFormWidthMM: 1450,
      absFormHeightMM: 1050,
    };
    const costCfg = {
      costPerSqm: Math.max(0, Number(impState.costPerSqm) || 0),
      currency: impState.currency || 'EGP',
      runQuantity: Math.max(100, Math.round(Number(impState.runQuantity) || 1000)),
    };

    const result = eng.impose(st.computed, p, baseCfg, costCfg);
    let options = Array.isArray(result.optimalOptions) ? result.optimalOptions.slice() : [];

    // Optionally evaluate custom press sheet alongside all 18 standard sheets
    if (impState.includeCustom) {
      const cw = Math.max(200, Math.min(2000, Number(impState.customSheetW) || 1000));
      const ch = Math.max(200, Math.min(2000, Number(impState.customSheetH) || 1400));
      const customRes = eng.impose(
        st.computed,
        p,
        { ...baseCfg, sheetMode: 'custom', customSheetW: cw, customSheetH: ch },
        costCfg
      );
      if (customRes && customRes.activeLayout && customRes.activeLayout.totalUp > 0) {
        options.unshift({
          ...customRes.activeLayout,
          id: `custom_${cw}x${ch}`,
          tierLabel: 'Custom Sheet',
          isCustom: true,
        });
      }
    }

    // Filter by sheet tier if requested
    if (impState.tierFilter === 'full') {
      options = options.filter((o) => o.sheetTier === 'full' || o.isCustom);
    } else if (impState.tierFilter === 'half-quarter') {
      options = options.filter((o) => o.sheetTier !== 'full' || o.isCustom);
    }

    // Compute straight-grid baseline per sheet so operator sees real nesting gain (+N Up vs grid)
    const gridBaselineBySheet = new Map();
    if (impState.impositionMode !== 'pattern') {
      try {
        const gridRes = eng.impose(st.computed, p, { ...baseCfg, impositionMode: 'pattern', allowInterlock180: false }, costCfg);
        for (const g of (gridRes && gridRes.optimalOptions) || []) {
          gridBaselineBySheet.set(g.id, g.totalUp);
        }
      } catch (_e) {
        // optional baseline
      }
    }

    // Enrich each option with exact gross sheets, cost per 1,000, and nesting gain vs straight grid
    const effGutter = result.effectiveGutterMM || 0;
    const spoilagePct = baseCfg.spoilagePct || 3;
    const enriched = options.map((opt) => {
      const netSheets = Math.ceil(costCfg.runQuantity / Math.max(1, opt.totalUp));
      const makeready = Math.max(25, Math.ceil((spoilagePct / 100) * netSheets));
      const grossSheets = netSheets + makeready;
      const sheetSqm = (opt.sheetW * opt.sheetH) / 1e6;
      const costPerSheet = sheetSqm * costCfg.costPerSqm;
      const costPer1000 = (costPerSheet / Math.max(1, opt.totalUp)) * 1000;
      const totalRunCost = grossSheets * costPerSheet;
      const oneUpCut = (result.oneUp && result.oneUp.cutRuleM) || 0;
      const oneUpCrease = (result.oneUp && result.oneUp.creaseRuleM) || 0;
      const oneUpGlue = (result.oneUp && result.oneUp.glueMarkRuleM) || 0;
      const totalRuleM = Number(((oneUpCut + oneUpCrease + oneUpGlue) * opt.totalUp).toFixed(2));
      const gridUp = gridBaselineBySheet.get(opt.id);
      const nestGainUp = typeof gridUp === 'number' ? opt.totalUp - gridUp : 0;
      return {
        ...opt,
        netSheets,
        makeready,
        grossSheets,
        costPerSheet,
        costPer1000,
        totalRunCost,
        totalRuleM,
        nestGainUp,
      };
    });

    if (!impState.selectedLayoutId || !enriched.some((x) => x.id === impState.selectedLayoutId)) {
      impState.selectedLayoutId = enriched[0] ? enriched[0].id : null;
    }

    return {
      result,
      options: enriched,
      effGutter,
      baseCfg,
      costCfg,
      oneUpPaths: buildOneUpSvgPaths(st.computed),
      oneUpBounds: st.computed.bounds,
      centerPaths: result.centerLidComputed ? buildOneUpSvgPaths(result.centerLidComputed) : null,
      centerBounds: result.centerLidComputed ? result.centerLidComputed.bounds : null,
    };
  }

  function placementSvgTransform(pl, sheetH, bw, bh) {
    const o = pl.x;
    const s = sheetH - (pl.y + pl.height);
    if (pl.flipY) {
      switch (pl.rotationDeg) {
        case 0:
          return `translate(${o.toFixed(2)}, ${(s + bh).toFixed(2)}) scale(1, -1)`;
        case 90:
          return `matrix(0, -1, -1, 0, ${(o + bh).toFixed(2)}, ${(s + bw).toFixed(2)})`;
        case 180:
          return `translate(${(o + bw).toFixed(2)}, ${s.toFixed(2)}) scale(-1, 1)`;
        case 270:
          return `matrix(0, 1, 1, 0, ${o.toFixed(2)}, ${s.toFixed(2)})`;
      }
    }
    switch (pl.rotationDeg) {
      case 180:
        return `translate(${(o + bw).toFixed(2)}, ${(s + bh).toFixed(2)}) rotate(180)`;
      case 90:
        return `translate(${o.toFixed(2)}, ${(s + bw).toFixed(2)}) rotate(-90)`;
      case 270:
        return `translate(${(o + bh).toFixed(2)}, ${s.toFixed(2)}) rotate(90)`;
      default:
        return `translate(${o.toFixed(2)}, ${s.toFixed(2)})`;
    }
  }

  function ensureImpDrawer() {
    if (impDrawerEl && document.body.contains(impDrawerEl)) return;

    impDrawerEl = document.createElement('aside');
    impDrawerEl.id = 'mscad-impose-drawer';
    impDrawerEl.setAttribute('data-testid', 'sheet-imposition-calculator');

    const head = document.createElement('div');
    head.className = 'mscad-imp-head';

    const titleWrap = document.createElement('div');
    const title = document.createElement('span');
    title.className = 'mscad-ev-title';
    title.textContent = 'Press Sheet Imposition Calculator';
    const sub = document.createElement('span');
    sub.className = 'mscad-ev-sub';
    sub.id = 'mscad-imp-subtitle';
    titleWrap.appendChild(title);
    titleWrap.appendChild(sub);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'mscad-ev-close';
    closeBtn.setAttribute('aria-label', 'Close Sheet Imposition Calculator');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      impOpen = false;
      syncDrawers();
    });

    head.appendChild(titleWrap);
    head.appendChild(closeBtn);

    // Controls strip
    const ctrls = document.createElement('div');
    ctrls.className = 'mscad-imp-controls';
    ctrls.innerHTML = `
      <label class="mscad-imp-ctrl">Run Qty
        <input id="mscad-imp-qty" type="number" min="100" step="500" value="${impState.runQuantity}" style="width:78px">
      </label>
      <label class="mscad-imp-ctrl">Board / m²
        <input id="mscad-imp-cost" type="number" min="0" step="1" value="${impState.costPerSqm}" style="width:62px">
        <select id="mscad-imp-cur">
          <option value="EGP">EGP</option>
          <option value="USD">USD</option>
          <option value="EUR">EUR</option>
        </select>
      </label>
      <label class="mscad-imp-ctrl">Knife Gap
        <select id="mscad-imp-gutter">
          <option value="auto-stripping">Stripping (3/5 mm)</option>
          <option value="common-knife">Common-Knife (0 mm)</option>
          <option value="custom">Custom Gap</option>
        </select>
        <input id="mscad-imp-cgut" type="number" min="0" max="20" step="0.5" value="${impState.customGutter}" style="width:48px;display:none">
      </label>
      <label class="mscad-imp-ctrl">Strategy
        <select id="mscad-imp-mode">
          <option value="auto">Auto Best (All)</option>
          <option value="regular">180° Interlock</option>
          <option value="center">Center-Lid Pair</option>
          <option value="t-interlock">T / ⊥ Tight Nest</option>
          <option value="mixed-combo">Mixed 0° + 90°</option>
          <option value="pattern">Straight Grid</option>
        </select>
      </label>
      <label class="mscad-imp-ctrl">Press Tier
        <select id="mscad-imp-tier">
          <option value="all">All Standard Sheets</option>
          <option value="full">Full Press (B1 / RA1)</option>
          <option value="half-quarter">Half / Quarter (B2 / B3 / SRA3)</option>
        </select>
      </label>
      <label class="mscad-imp-ctrl">
        <input id="mscad-imp-usecustom" type="checkbox"> Custom Sheet
        <input id="mscad-imp-cw" type="number" min="200" max="2000" step="10" value="${impState.customSheetW}" style="width:58px" title="Sheet Width (mm)">×
        <input id="mscad-imp-ch" type="number" min="200" max="2000" step="10" value="${impState.customSheetH}" style="width:58px" title="Sheet Height (mm)">
      </label>
    `;

    // Main Split
    const split = document.createElement('div');
    split.className = 'mscad-imp-split';

    const listCol = document.createElement('div');
    listCol.className = 'mscad-imp-list';
    listCol.innerHTML = `
      <table class="mscad-imp-table">
        <thead>
          <tr>
            <th>Press Sheet & Layout</th>
            <th class="num">N-Up</th>
            <th class="num">Utilization</th>
            <th class="num">Waste</th>
            <th class="num">Gross Sheets</th>
            <th class="num">Cost / 1k</th>
          </tr>
        </thead>
        <tbody id="mscad-imp-tbody"></tbody>
      </table>
    `;

    const prevCol = document.createElement('div');
    prevCol.className = 'mscad-imp-preview';
    prevCol.innerHTML = `
      <div class="mscad-imp-kpis" id="mscad-imp-kpis"></div>
      <div class="mscad-imp-svgbox" id="mscad-imp-svgbox"></div>
      <div class="mscad-imp-specs" id="mscad-imp-specs"></div>
      <div class="mscad-imp-footer">
        <span id="mscad-imp-note" style="font-size:11px;color:#475569"></span>
        <button type="button" class="mscad-imp-apply" id="mscad-imp-apply">Apply to Montage View</button>
      </div>
    `;

    split.appendChild(listCol);
    split.appendChild(prevCol);

    impDrawerEl.appendChild(head);
    impDrawerEl.appendChild(ctrls);
    impDrawerEl.appendChild(split);
    document.body.appendChild(impDrawerEl);

    // Wire control events
    const recalc = () => {
      impCache = null;
      syncImpDrawer();
    };
    const qtyEl = document.getElementById('mscad-imp-qty');
    const costEl = document.getElementById('mscad-imp-cost');
    const curEl = document.getElementById('mscad-imp-cur');
    const gutEl = document.getElementById('mscad-imp-gutter');
    const cgutEl = document.getElementById('mscad-imp-cgut');
    const modeEl = document.getElementById('mscad-imp-mode');
    const tierEl = document.getElementById('mscad-imp-tier');
    const useCEl = document.getElementById('mscad-imp-usecustom');
    const cwEl = document.getElementById('mscad-imp-cw');
    const chEl = document.getElementById('mscad-imp-ch');

    qtyEl.addEventListener('change', () => { impState.runQuantity = Math.max(100, parseInt(qtyEl.value, 10) || 1000); recalc(); });
    costEl.addEventListener('change', () => { impState.costPerSqm = Math.max(0, parseFloat(costEl.value) || 0); recalc(); });
    curEl.addEventListener('change', () => { impState.currency = curEl.value; recalc(); });
    gutEl.addEventListener('change', () => {
      impState.gutterMode = gutEl.value;
      cgutEl.style.display = gutEl.value === 'custom' ? '' : 'none';
      recalc();
    });
    cgutEl.addEventListener('change', () => { impState.customGutter = Math.max(0, parseFloat(cgutEl.value) || 0); recalc(); });
    modeEl.addEventListener('change', () => { impState.impositionMode = modeEl.value; recalc(); });
    tierEl.addEventListener('change', () => { impState.tierFilter = tierEl.value; recalc(); });
    useCEl.addEventListener('change', () => { impState.includeCustom = useCEl.checked; recalc(); });
    cwEl.addEventListener('change', () => { impState.customSheetW = Math.max(200, parseFloat(cwEl.value) || 1000); if (impState.includeCustom) recalc(); });
    chEl.addEventListener('change', () => { impState.customSheetH = Math.max(200, parseFloat(chEl.value) || 1400); if (impState.includeCustom) recalc(); });

    document.getElementById('mscad-imp-apply').addEventListener('click', () => {
      const st = window.__MSCAD_STATE__;
      if (!st || !st.setImpositionConfig || !impCache) return;
      const sel = impCache.options.find((x) => x.id === impState.selectedLayoutId) || impCache.options[0];
      if (!sel) return;
      st.setImpositionConfig((prev) => ({
        ...prev,
        layoutDriver: 'sheet',
        sheetMode: sel.isCustom ? 'custom' : 'selected',
        selectedSheetId: sel.isCustom ? prev.selectedSheetId : sel.id,
        customSheetW: sel.isCustom ? sel.sheetW : prev.customSheetW,
        customSheetH: sel.isCustom ? sel.sheetH : prev.customSheetH,
        gutterMode: impState.gutterMode,
        customGutter: impState.customGutter,
        impositionMode: impState.impositionMode,
        allowAbsHeight: sel.sheetH > 700 ? true : prev.allowAbsHeight,
      }));
      if (st.setActiveTab) st.setActiveTab('imposition');
      impOpen = false;
      syncDrawers();
    });
  }

  function renderImpositionPreviewSvg(layout, oneUpPaths, oneUpBounds, centerPaths, centerBounds, cfg) {
    if (!layout || !oneUpBounds) return '';
    const W = layout.sheetW;
    const H = layout.sheetH;
    const pad = Math.max(W, H) * 0.045;
    const mGrip = (cfg && cfg.marginGripper) || 12;
    const mSide = (cfg && cfg.marginLeft) || 5;
    const mTop = (cfg && cfg.marginTop) || 5;

    const placementsMarkup = (layout.placements || [])
      .map((pl) => {
        const useCenter = !!(pl.useCenterLidVariant && centerPaths && centerBounds);
        const b = useCenter ? centerBounds : oneUpBounds;
        const tf = placementSvgTransform(pl, H, b.width, b.height);
        return `<use href="${useCenter ? '#mscad-calc-center' : '#mscad-calc-oneup'}" transform="${tf}"/>`;
      })
      .join('');

    return `
      <svg viewBox="${(-pad).toFixed(1)} ${(-pad).toFixed(1)} ${(W + 2 * pad).toFixed(1)} ${(H + 2 * pad).toFixed(1)}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <g id="mscad-calc-oneup">
            ${oneUpPaths.cut ? `<path d="${oneUpPaths.cut}" fill="none" stroke="#dc2626" stroke-width="1.15" vector-effect="non-scaling-stroke"/>` : ''}
            ${oneUpPaths.crease ? `<path d="${oneUpPaths.crease}" fill="none" stroke="#16a34a" stroke-width="0.9" vector-effect="non-scaling-stroke"/>` : ''}
            ${oneUpPaths.glue ? `<path d="${oneUpPaths.glue}" fill="none" stroke="#f59e0b" stroke-width="0.9" vector-effect="non-scaling-stroke"/>` : ''}
          </g>
          ${centerPaths ? `
          <g id="mscad-calc-center">
            ${centerPaths.cut ? `<path d="${centerPaths.cut}" fill="none" stroke="#dc2626" stroke-width="1.15" vector-effect="non-scaling-stroke"/>` : ''}
            ${centerPaths.crease ? `<path d="${centerPaths.crease}" fill="none" stroke="#16a34a" stroke-width="0.9" vector-effect="non-scaling-stroke"/>` : ''}
            ${centerPaths.glue ? `<path d="${centerPaths.glue}" fill="none" stroke="#f59e0b" stroke-width="0.9" vector-effect="non-scaling-stroke"/>` : ''}
          </g>` : ''}
        </defs>
        <rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff" stroke="#334155" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
        <rect x="0" y="${(H - mGrip).toFixed(1)}" width="${W}" height="${mGrip}" fill="rgba(245, 158, 11, 0.16)" stroke="none"/>
        <rect x="${mSide}" y="${mTop}" width="${Math.max(0, W - 2 * mSide)}" height="${Math.max(0, H - mGrip - mTop)}" fill="none" stroke="#94a3b8" stroke-dasharray="6 4" stroke-width="0.8" vector-effect="non-scaling-stroke"/>
        ${placementsMarkup}
        <text x="${(W / 2).toFixed(1)}" y="${(-pad * 0.28).toFixed(1)}" text-anchor="middle" font-size="${Math.max(14, W * 0.022).toFixed(1)}" font-family="ui-monospace, monospace" font-weight="700" fill="#0f172a">${W} × ${H} mm · ${layout.totalUp}-Up (${layout.cols}×${layout.rows})</text>
        <text x="${(W / 2).toFixed(1)}" y="${(H - mGrip * 0.26).toFixed(1)}" text-anchor="middle" font-size="${Math.max(10, mGrip * 0.72).toFixed(1)}" font-family="ui-sans-serif, sans-serif" font-weight="600" fill="#b45309">GRIPPER MARGIN (${mGrip} mm)</text>
      </svg>
    `;
  }

  function syncImpDrawer() {
    ensureImpDrawer();
    const toggleBtn = document.getElementById('mscad-imp-toggle');
    if (toggleBtn) toggleBtn.classList.toggle('active', impOpen);
    if (!impDrawerEl) return;

    impDrawerEl.classList.toggle('open', impOpen);
    if (!impOpen) return;

    if (!impCache) {
      impCache = runImpositionCalculator();
    }
    if (!impCache) return;

    const { result, options, effGutter, baseCfg, costCfg, oneUpPaths, oneUpBounds, centerPaths, centerBounds } = impCache;
    const sub = document.getElementById('mscad-imp-subtitle');
    if (sub && oneUpBounds) {
      sub.textContent = `1-Up Blank: ${fmt(oneUpBounds.width)} × ${fmt(oneUpBounds.height)} mm · Knife Gap: ${fmt(effGutter)} mm · ${options.length} press layouts ranked`;
    }

    const tbody = document.getElementById('mscad-imp-tbody');
    tbody.innerHTML = '';

    for (const opt of options) {
      const tr = document.createElement('tr');
      if (opt.id === impState.selectedLayoutId) tr.classList.add('selected');

      const util = Number(opt.bboxUtilizationPct || opt.trueUtilizationPct || 0);
      const utilCls = util >= 75 ? 'good' : util >= 58 ? 'mid' : 'low';
      const isStar = String(opt.tierLabel || '').startsWith('★');
      const gainBadge = opt.nestGainUp > 0 ? ` <span style="color:#059669;font-weight:700">(+${opt.nestGainUp} vs grid)</span>` : '';

      tr.innerHTML = `
        <td>
          <span class="mscad-imp-sheetname">${isStar ? `<span class="mscad-imp-best">${opt.tierLabel}</span>` : ''}${opt.sheetName}</span>
          <span class="mscad-imp-sheetmeta">${opt.strategyLabel}${gainBadge} · ${opt.sheetW}×${opt.sheetH} mm</span>
        </td>
        <td class="num"><strong>${opt.totalUp}-Up</strong><br><span class="mscad-imp-sheetmeta">${opt.cols}×${opt.rows}</span></td>
        <td class="num">
          <div class="mscad-util-wrap">
            <span class="mscad-util-bar"><span class="mscad-util-fill ${utilCls}" style="width:${Math.min(100, Math.max(4, util))}%"></span></span>
            <span>${fmt(util, 1)}%</span>
          </div>
          <div class="mscad-imp-sheetmeta">Net ${fmt(opt.trueUtilizationPct, 1)}%</div>
        </td>
        <td class="num">${fmt(opt.totalWastePct, 1)}%</td>
        <td class="num"><strong>${opt.grossSheets.toLocaleString('en-US')}</strong><br><span class="mscad-imp-sheetmeta">${opt.netSheets}+${opt.makeready}</span></td>
        <td class="num">${fmtMoney(opt.costPer1000, costCfg.currency)}</td>
      `;

      tr.addEventListener('click', () => {
        impState.selectedLayoutId = opt.id;
        syncImpDrawer();
      });
      tbody.appendChild(tr);
    }

    const sel = options.find((x) => x.id === impState.selectedLayoutId) || options[0];
    const kpisEl = document.getElementById('mscad-imp-kpis');
    const svgBox = document.getElementById('mscad-imp-svgbox');
    const specsEl = document.getElementById('mscad-imp-specs');
    const noteEl = document.getElementById('mscad-imp-note');

    if (!sel) {
      kpisEl.innerHTML = '';
      svgBox.innerHTML = '<div style="color:#64748b;font-size:12px">No overlap-free layout fits the selected press sheet tier. Enable Custom Sheet or switch to Full Press.</div>';
      specsEl.innerHTML = '';
      noteEl.textContent = '';
      return;
    }

    const eng = window.__MSCAD_ENGINE__;
    const st = window.__MSCAD_STATE__;
    const det =
      eng && eng.imposeMetrics && result.oneUp
        ? eng.imposeMetrics(
            sel,
            {
              w: oneUpBounds.width,
              h: oneUpBounds.height,
              netAreaMM2: (result.oneUp.netBlankAreaCm2 || 0) * 100,
              oneUp: result.oneUp,
            },
            st.params,
            effGutter,
            baseCfg,
            costCfg
          )
        : { rules: result.rules, waste: result.waste };

    const rules = det.rules || {};
    kpisEl.innerHTML = `
      <div class="mscad-imp-kpi"><span class="mscad-imp-kpi-lbl">Output / Sheet</span><span class="mscad-imp-kpi-val">${sel.totalUp}-Up (${sel.cols}×${sel.rows})</span></div>
      <div class="mscad-imp-kpi"><span class="mscad-imp-kpi-lbl">BBox / Net Util</span><span class="mscad-imp-kpi-val">${fmt(sel.bboxUtilizationPct, 1)}% / ${fmt(sel.trueUtilizationPct, 1)}%</span></div>
      <div class="mscad-imp-kpi"><span class="mscad-imp-kpi-lbl">Gross Sheets (${costCfg.runQuantity.toLocaleString()})</span><span class="mscad-imp-kpi-val">${sel.grossSheets.toLocaleString()}</span></div>
      <div class="mscad-imp-kpi"><span class="mscad-imp-kpi-lbl">Total Board Cost</span><span class="mscad-imp-kpi-val">${fmtMoney(sel.totalRunCost, costCfg.currency)}</span></div>
    `;

    svgBox.innerHTML = renderImpositionPreviewSvg(sel, oneUpPaths, oneUpBounds, centerPaths, centerBounds, baseCfg);

    specsEl.innerHTML = `
      <div><strong>Cut Rule:</strong> ${rules.cutRuleSpec || '2 pt (0.71 mm) CB'} · ${fmt(rules.totalCutRuleM || 0)} m</div>
      <div><strong>Crease Rule:</strong> ${rules.creaseRuleSpec || 'Round-Top'} · ${fmt(rules.totalCreaseRuleM || 0)} m</div>
      <div><strong>Grand Total Rule:</strong> ${fmt(rules.grandTotalRuleM || sel.totalRuleM)} m ${rules.sharedKnifeSavedM > 0 ? `(saved ${fmt(rules.sharedKnifeSavedM)} m)` : ''}</div>
      <div><strong>Matrix / Nicks:</strong> ${fmt(rules.matrixChannelWidthMM || 1.5)} mm ch · ${rules.totalNicks || sel.totalUp * 4} nicks</div>
      <div><strong>Forma Block:</strong> ${fmt(sel.blockW)} × ${fmt(sel.blockH)} mm (Min sheet ${sel.minSheetW}×${sel.minSheetH})</div>
      <div><strong>Unit Board Cost:</strong> ${fmtMoney(sel.costPer1000, costCfg.currency)} / 1,000 pcs</div>
    `;

    noteEl.textContent = `${sel.pressClass} · Knife status: ${sel.knifeState === 'overlap' ? 'Check spacing' : 'Clean polygon-verified'}`;
  }

  function syncDrawers() {
    syncEvDrawer();
    syncImpDrawer();
  }

  function syncUI() {
    ensureQuickStrip();
    const st = window.__MSCAD_STATE__;
    if (quickStripEl && st && st.params) {
      const res = (st.computed && st.computed.resolved) || {};
      const inputs = quickStripEl.querySelectorAll('input[data-qkey]');
      for (const inp of inputs) {
        if (document.activeElement === inp) continue;
        const k = inp.dataset.qkey;
        const val = k === 'GL' && res.GL !== undefined ? res.GL : st.params[k];
        if (val !== undefined && val !== null && Number.isFinite(Number(val))) {
          inp.value = String(Number(Number(val).toFixed(2)));
        }
      }
    }
    syncSafetyBar();
    if (evOpen) syncEvDrawer();
    if (impOpen) {
      impCache = null;
      syncImpDrawer();
    }
  }

  window.addEventListener('mscad:state', syncUI);
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (pendingMaterialSwitch) {
        pendingMaterialSwitch = null;
        syncSafetyBar();
      } else if (impOpen) {
        impOpen = false;
        syncDrawers();
      } else if (evOpen) {
        evOpen = false;
        syncDrawers();
      } else if (window.__MSCAD_STATE__ && window.__MSCAD_STATE__.activeDock) {
        window.__MSCAD_STATE__.setActiveDock(null);
      }
    }
  });

  // Poll briefly until React mounts header & state bridge
  let bootTicks = 0;
  const bootTimer = window.setInterval(() => {
    syncUI();
    bootTicks++;
    if (quickStripEl && window.__MSCAD_STATE__) {
      window.clearInterval(bootTimer);
    } else if (bootTicks > 60) {
      window.clearInterval(bootTimer);
    }
  }, 150);
})();
