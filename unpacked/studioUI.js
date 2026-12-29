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
  let evProvFilter = 'all';
  let evSearch = '';
  let selectedHelpCode = null;
  let evErrorNote = null;

  // 2D Single-click Pinned Readout & Double-click Draggable Floating Inspector state
  let pinnedReadout = null;
  let floatingInspector = null; // { zoneId, title, codes, x, y, snapshot, errorMsg }
  let readoutEl = null;
  let inspectorEl = null;
  let bagToggleWrapEl = null;
  let shortcutsEl = null;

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
      BW: 'bufferWallBW',
      bufferWallBW: 'bufferWallBW',
      bufferLipHeight: 'bufferLipHeight',
      lidWallH: 'lidWallH',
      lidWallAngle: 'lidWallAngle',
      lidWallCurveR: 'lidWallCurveR',
      PW: 'PW',
      PW1: 'PW1',
      bagGL: 'bagGL',
      bagCR: 'bagCR',
      bagOS: 'bagOS',
      bagDist: 'bagDist',
      TCRCustom: 'TCRCustom',
      trayRollRimWidth: 'trayRollRimWidth',
      trayRollFlangeWidth: 'trayRollFlangeWidth',
      trayRollEarDepth: 'trayRollEarDepth',
      displayFrontH: 'displayFrontH',
      headerH: 'headerH',
      pyrSides: 'pyrSides',
      pyrTopRatio: 'pyrTopRatio',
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
    } else if (code === 'RedEdgeTrim' || code === 'redEdgeTrim') {
      min = 0;
      max = 3;
    } else if (code === 'GL' || code === 'bagGL') {
      min = Math.max(4, min === null ? 4 : min);
      max = max === null ? 60 : max;
    } else if (code === 'GLA' || code === 'GLA1') {
      min = min === null ? 0 : Math.max(0, min);
      max = max === null ? 45 : max;
    } else if (code === 'TEH' || code === 'TH') {
      min = min === null ? 5 : Math.max(5, min);
      max = max === null ? 180 : max;
    } else if (code === 'TER' || code === 'TCRCustom') {
      min = min === null ? 1 : Math.max(1, min);
      max = max === null ? 60 : max;
    } else if (code === 'DFH') {
      min = min === null ? 4 : Math.max(4, min);
      max = max === null ? 250 : max;
    } else if (code === 'SNT') {
      min = min === null ? 3 : Math.max(3, min);
      max = max === null ? 40 : max;
    } else if (code === 'Ext' || code === 'EXT') {
      min = min === null ? 0 : Math.max(0, min);
      max = max === null ? 60 : max;
    } else if (code === 'CLPA') {
      min = 80;
      max = 89.5;
    } else if (code === 'CLFA') {
      min = 55;
      max = 80;
    } else if (code === 'BW' || code === 'bufferWallBW') {
      min = 5;
      max = 120;
    } else if (code === 'lidWallH') {
      min = 8;
      max = 200;
    } else if (code === 'lidWallAngle') {
      min = 0;
      max = 35;
    } else if (code === 'lidWallCurveR') {
      min = 0;
      max = 60;
    } else if (code === 'DxT' || code === 'DyT') {
      min = 0;
      max = 20;
    } else if (code === 'CSW') {
      min = 1;
      max = 25;
    } else if (code === 'LH' || code === 'FPH' || code === 'trayFPH') {
      min = 6;
      max = 200;
    } else if (code === 'ALid' || code === 'trayLidAllowance') {
      min = -10;
      max = 25;
    } else if (code === 'PW') {
      min = 0;
      max = 120;
    } else if (code === 'PW1') {
      min = 15;
      max = 220;
    } else if (code === 'bagCR') {
      min = 2;
      max = 25;
    } else if (code === 'bagOS') {
      min = 4;
      max = 80;
    } else if (code === 'bagDist') {
      min = 20;
      max = 400;
    } else if (code === 'DFC' || code === 'GLC' || code === 'LSC' || code === 'TEC') {
      min = min === null ? 0 : Math.max(0, min);
      max = max === null ? 15 : max;
    } else if (code === 'trayRollRimWidth' || code === 'trayRollFlangeWidth' || code === 'trayRollEarDepth') {
      min = 4;
      max = 80;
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
      if (key === 'lidWallH') next.lidWallHAuto = false;
      if (key === 'PW1') next.bagPW1Auto = false;
      if (key === 'bagGL') next.bagGLAuto = false;
      if (key === 'bagDist') next.bagDistAuto = false;
      if (key === 'DxT' || key === 'DyT') {
        next.DxT = value;
        next.DyT = value;
      }
      return next;
    });
  }

  // ==========================================================================
  // 1. ENGVIEW 21.10 PARAMETER TABLE ROWS (FULL COVERAGE — ZERO TRUNCATION)
  // ==========================================================================
  const PARAM_PROVENANCE_META = {
    A: { dependsOn: [], affects: ['B (if swapped)', 'Blank W', 'Panels', 'TEH', 'bagDist'], tier: 'measured' },
    B: { dependsOn: [], affects: ['PH', 'DFH', 'PW1', 'Blank H', 'Lid B'], tier: 'measured' },
    H: { dependsOn: [], affects: ['Side Walls', 'Glue Flap H', 'Blank H'], tier: 'measured' },
    d: { dependsOn: [], affects: ['DFC', 'GLC', 'LSC', 'TEC', 'C90x/C90y', 'ALid', 'RedEdge'], tier: 'measured' },
    GL: { dependsOn: ['A', 'B', 'd'], affects: ['Glue Flap Width', 'Glue Marks', 'Blank W'], tier: 'measured' },
    GLA: { dependsOn: ['GL'], affects: ['Glue Flap Top Taper'], tier: 'measured' },
    GLA1: { dependsOn: ['GL'], affects: ['Glue Flap Bottom Taper'], tier: 'measured' },
    GLC: { dependsOn: ['d'], affects: ['Glue Flap Clearance'], tier: 'formula' },
    DFH: { dependsOn: ['B', 'PH'], affects: ['Dust Flap Height', 'Closure Overlap'], tier: 'measured' },
    DFC: { dependsOn: ['d'], affects: ['Dust Flap Edge Correction (1.5·d)'], tier: 'formula' },
    PH: { dependsOn: ['B'], affects: ['DFH', 'Tuck Panel Depth'], tier: 'formula' },
    TEH: { dependsOn: ['B', 'A'], affects: ['Tuck Flap Insertion Depth', 'Blank H'], tier: 'measured' },
    TER: { dependsOn: ['TEH'], affects: ['Tuck Flap Corner Radius'], tier: 'measured' },
    TEC: { dependsOn: ['d'], affects: ['Tuck End Clearance'], tier: 'formula' },
    LSC: { dependsOn: ['d'], affects: ['Lock Slit Clearance'], tier: 'formula' },
    Z: { dependsOn: [], affects: ['Dust Flap Shoulder (7 mm)'], tier: 'formula' },
    ZZ: { dependsOn: [], affects: ['Dust Flap Chamfer (2 mm)'], tier: 'formula' },
    SNT: { dependsOn: ['A', 'B'], affects: ['Crash-Lock Slit/Notch Depth'], tier: 'measured' },
    Ext: { dependsOn: ['B', 'STEPs'], affects: ['Crash-Lock Bottom Extension'], tier: 'measured' },
    CLPA: { dependsOn: [], affects: ['Crash-Lock Main Flap Angle'], tier: 'measured' },
    CLFA: { dependsOn: [], affects: ['Crash-Lock Side Flap Angle'], tier: 'measured' },
    DxT: { dependsOn: ['H', 'd'], affects: ['4C/6C Horizontal Corner Taper'], tier: 'measured' },
    DyT: { dependsOn: ['H', 'd'], affects: ['4C/6C Vertical Corner Taper'], tier: 'measured' },
    CSW: { dependsOn: ['H'], affects: ['4C/6C Corner Flap Bevel (DxT1)'], tier: 'measured' },
    LH: { dependsOn: ['H', 'd'], affects: ['Lid Wall Height'], tier: 'measured' },
    ALid: { dependsOn: ['d'], affects: ['Lid-Over-Base Clearance'], tier: 'formula' },
    FPH: { dependsOn: ['B', 'H'], affects: ['6C Lid Front Flap Height'], tier: 'measured' },
    BW: { dependsOn: [], affects: ['Buffer Wall Width (independent of H)', 'DxTB1'], tier: 'measured' },
    lidWallH: { dependsOn: [], affects: ['Lid Side Wall Height'], tier: 'measured' },
    lidWallAngle: { dependsOn: [], affects: ['Lid Side Wall Taper Angle'], tier: 'measured' },
    lidWallCurveR: { dependsOn: ['lidWallH'], affects: ['Lid Side Wall Fillet Radius'], tier: 'measured' },
    PW: { dependsOn: ['bagShowHoles'], affects: ['Bag Top Hem Height', 'Handle Zone'], tier: 'measured' },
    PW1: { dependsOn: ['B'], affects: ['Bag Bottom Fold Flap (C + 10)'], tier: 'formula' },
    bagGL: { dependsOn: ['B'], affects: ['Bag Glue Seam Width'], tier: 'measured' },
    bagCR: { dependsOn: ['bagShowHoles'], affects: ['Bag Handle Hole Radius'], tier: 'measured' },
    bagOS: { dependsOn: ['PW', 'bagShowHoles'], affects: ['Bag Handle Top Offset'], tier: 'measured' },
    bagDist: { dependsOn: ['A', 'bagShowHoles'], affects: ['Bag Handle Hole Center Spacing'], tier: 'measured' },
  };

  function getEngViewRows(state, engine) {
    if (!state || !state.params || !engine) return [];
    const p = state.params;
    const res = (state.computed && state.computed.resolved) || {};
    const boxType = String(p.boxType || '');
    const specs = (engine.paramSpecs && engine.paramSpecs[boxType]) || [];
    const meta = engine.paramMeta || {};

    const rows = [];
    const seen = new Set();

    function classifyProvenance(code, m, isActiveOnFamily, isFormulaLocked) {
      const isCustom =
        !m ||
        m.nameSource === 'ours' ||
        m.boundSource === 'chosen' ||
        /^(bufferWallBW|lidWallH|lidWallAngle|lidWallCurveR|bagShowHoles|displayFrontH|headerH|redEdgeTrim|seatD|cornerNotch|pourSpout)/i.test(code);
      if (!isActiveOnFamily) {
        return {
          provenance: 'inactive',
          provenanceLabel: `Inactive on ${boxType}`,
          isCustom,
        };
      }
      if (isCustom) {
        return {
          provenance: 'custom',
          provenanceLabel: 'Custom / undefined_in_help',
          isCustom: true,
        };
      }
      if (isFormulaLocked) {
        return {
          provenance: 'formula',
          provenanceLabel: 'Formula-Driven',
          isCustom: false,
        };
      }
      return {
        provenance: 'active',
        provenanceLabel: 'Active',
        isCustom: false,
      };
    }

    function pushRow(code, group, expr, val, min, max, help, locked = false, activeOnFamily = true, familiesList = null) {
      if (!code || seen.has(code)) return;
      seen.add(code);
      const m = meta[code] || {};
      const bounds = getSafeBounds(code, boxType, min, max);
      const paramKey = locked || !activeOnFamily ? null : resolveEditableParamKey(code, p);
      const prov = classifyProvenance(code, m, activeOnFamily, locked || !paramKey);
      const rel = PARAM_PROVENANCE_META[code] || { dependsOn: [], affects: [], tier: locked ? 'formula' : paramKey ? 'measured' : 'unbound' };
      rows.push({
        code,
        name: m.name || code,
        group: group || m.group || (activeOnFamily ? 'Main' : 'Other Families'),
        expr: expr || m.defaultExpr || code,
        value: val,
        min: bounds.min,
        max: bounds.max,
        paramKey,
        locked: locked || !paramKey || !activeOnFamily,
        activeOnFamily,
        provenance: prov.provenance,
        provenanceLabel: prov.provenanceLabel,
        boxFamily: boxType,
        families: familiesList || m.families || [],
        dependsOn: rel.dependsOn,
        affects: rel.affects,
        bindingTier: rel.tier,
        help:
          help ||
          m.why ||
          `${code} (${m.name || 'parameter'}) — ${activeOnFamily ? `active on ${boxType}` : `inactive on ${boxType}`}.`,
      });
    }

    const minAB = boxType === 'burger-arched-front' ? 105 : 20;
    pushRow('A', 'Main', 'A', p.A, minAB, 2000, 'Primary box length (A). Scales major panels and blank width.');
    pushRow('B', 'Main', 'B', p.B, boxType === 'burger-arched-front' ? 105 : 18, 2000, 'Primary box width (B). Drives side panels and dust flap height PH = B - 1.5.');
    pushRow('H', 'Main', 'H', p.H, 15, 2000, 'Box height (H). Governs wall height, spine, and vertical blank span.');
    pushRow('d', 'Board', 'd()', p.d, 0.2, 8, 'Board caliper (d). Drives EngView C90x/C90y, DFC = 1.5*d, GLC/LSC/TEC, and red-edge shortening.');

    // Active caliper-driven EngView corrections
    const cal = (res && res.caliperModel) ||
      (window.__MSCAD_FIXES__ && typeof window.__MSCAD_FIXES__.computeEngViewCaliperModel === 'function'
        ? window.__MSCAD_FIXES__.computeEngViewCaliperModel(p)
        : null);
    if (cal) {
      pushRow('C90x', 'Board', 'C90x(d, FD)', cal.C90x, 0, 8, 'EngView 90° bend allowance along X grain/flute axis.', true);
      pushRow('C90y', 'Board', 'C90y(d, FD)', cal.C90y, 0, 8, 'EngView 90° bend allowance along Y cross-grain axis.', true);
      pushRow('LC', 'Board', 'LC(d)', cal.LC, 0, 8, 'EngView Lid Clearance derived from board thickness d().', true);
      pushRow('LSCf', 'Board', 'LSCf(d)', cal.LSCf, 0, 8, 'EngView Lock Slit Flap clearance compensation.', true);
      pushRow('LPCorr', 'Board', 'LPCorr(d, FD)', cal.LPCorr, 0, 8, 'EngView Lid Panel bend & flute correction.', true);
    }

    const isBag = boxType === 'paper-bag' || boxType === 'bag-evf93020';
    const isTray = /^(tray-|top-|raised-back|25050835|evf412|gusset-tray|tri-tray)/.test(boxType);
    const isCrash = boxType === 'crash-lock' || (boxType === 'basic' && p.basicBottomClosure === 'crash-lock');
    const isTuck = ['tuck-end', 'crash-lock', 'snap-lock', 'basic'].includes(boxType);

    if (!isBag && !isTray && res.GL !== undefined) {
      pushRow('GL', 'Glue Flap', 'GL', res.GL, 4, 60, 'Side glue flap width (GL). EngView workshop minimum is 4 mm.');
      pushRow('GLA', 'Glue Flap', 'GLA', Number(p.GLA ?? 15), 0, 45, 'Glue flap top bevel angle (°).');
      pushRow('GLA1', 'Glue Flap', 'GLA1', Number(p.GLA1 ?? 15), 0, 45, 'Glue flap bottom bevel angle (°).');
      pushRow('GLC', 'Glue Flap', 'd()', Number(p.GLC ?? p.d), 0, 15, 'Glue flap clearance (GLC).');
    }
    if (!isBag && res.DFC !== undefined) {
      pushRow('DFC', 'Flaps', '1.5 * d', res.DFC, 0, 15, 'Dust Flap Correction (DFC = 1.5 * d).');
    }
    if (!isBag && !isTray && res.PH !== undefined) {
      pushRow('PH', 'Flaps', 'B - 1.5', res.PH, 10, null, 'Computed Dust Flap / Tuck Panel Height (PH = B - 1.5).', true);
    }
    if (!isBag && !isTray && res.DFH !== undefined) {
      pushRow('DFH', 'Flaps', p.DFHAuto ? 'Auto(B, PH)' : 'DFH', res.DFH, 4, res.maxDFH || 250, 'Dust Flap Height (DFH).');
      pushRow('Z', 'Flaps', '7.00', 7, 7, 7, 'Dust flap straight shoulder depth (Z = 7.00 mm).', true);
      pushRow('ZZ', 'Flaps', '2.00', 2, 2, 2, 'Dust flap chamfer depth (ZZ = 2.00 mm).', true);
    }
    if (isTuck) {
      pushRow('TEH', 'Tuck End', 'TEH', Number(p.TEH ?? 15), 5, Math.max(120, Number(p.B || 60) * 1.5), 'Tuck End Flap Height (TEH) — full direct user control.');
      pushRow('TER', 'Tuck End', p.TERAuto ? 'Auto(TEH)' : 'TER', Number(res.TER ?? p.TER ?? 8), 1, 60, 'Tuck End Corner Radius (TER).');
      pushRow('TEC', 'Tuck End', 'd()', Number(p.TEC ?? p.d), 0, 15, 'Tuck End Clearance (TEC).');
      pushRow('LSC', 'Tuck End', 'd()', Number(p.LSC ?? p.d), 0, 15, 'Lock Slit Clearance (LSC).');
    }
    if (isCrash) {
      pushRow('SNT', 'Base', 'SNT', Number(p.SNT ?? 12), 3, 40, 'Crash-Lock Snap Notch Depth (SNT).');
      pushRow('Ext', 'Base', Number(p.STEPs) === 1 ? '0 (STEPs on)' : (p.ExtAuto ? 'Auto' : 'Ext'), Number(p.STEPs) === 1 ? 0 : Number(res.Ext ?? p.Ext ?? 0), 0, 60, 'Crash-Lock Bottom Extension (Ext).', Number(p.STEPs) === 1);
      pushRow('CLPA', 'Base', 'CLPA', Number(p.CLPA ?? 87), 80, 89.5, 'Crash-Lock Primary Flap Angle (85–89°).');
      pushRow('CLFA', 'Base', 'CLFA', Number(p.CLFA ?? 70), 55, 80, 'Crash-Lock Side Flap Angle (65–75°).');
    }

    // 4C / 6C & Tray-specific parameters (explicitly exposed per §§5, 6, 7)
    if (['tray-4-glued', 'tray-4-with-lid', 'tray-6-glued', 'tray-6-double-lid'].includes(boxType)) {
      pushRow('DxT', 'Corners', 'DxT', Number(p.DxT ?? 2), 0, 20, '4C/6C Horizontal Corner Taper Relief (EngView DxT).');
      pushRow('DyT', 'Corners', 'DyT = DxT', Number(p.DyT ?? 2), 0, 20, '4C/6C Vertical Corner Taper Relief (EngView DyT).');
      pushRow('CSW', 'Corners', 'DxT1', Number(p.CSW ?? 3), 1, 25, '4C/6C Corner Flap Bevel Width (EngView DxT1).');
      pushRow('LH', 'Lid', p.trayLidHeightAuto ? 'Auto(H)' : 'LH', Number(res.trayLidH ?? p.LH ?? p.H), 6, 200, '4C/6C Lid Wall Height (LH).');
      pushRow('ALid', 'Lid', p.trayLidAllowanceAuto ? 'Auto(2*d / 4*d)' : 'ALid', Number(p.trayLidAllowance ?? 2 * (p.d || 0.5)), -10, 25, '4C/6C Lid-Over-Base Caliper Allowance.');
      pushRow('FPH', 'Flaps', p.trayFPHAuto ? 'Auto(H, B)' : 'FPH', Number(p.trayFPH ?? 20), 6, 200, '6C Lid Front Flap Height (FPH).');
    }
    if (['top-b140200', 'top-b140200d', 'tray-1-rollover', 'tray-2pc-rollover'].includes(boxType)) {
      pushRow('BW', 'Buffer Wall', 'BW (independent)', Number(p.bufferWallBW ?? 15), 5, 120, 'Independent Buffer Wall width (decoupled from box height H).');
    }
    if (boxType === 'tray-hinged-slit') {
      pushRow('lidWallH', 'Lid Side Walls', p.lidWallHAuto === false ? 'lidWallH' : 'Auto(H)', p.lidWallHAuto === false && Number(p.lidWallH) > 0 ? Number(p.lidWallH) : Number(p.H), 8, 200, 'EngView Lid Side Wall Height (independent of base wall).');
      pushRow('lidWallAngle', 'Lid Side Walls', 'lidWallAngle (°)', Number(p.lidWallAngle ?? 0), 0, 35, 'EngView Lid Side Wall Taper Angle (0–35°).');
      pushRow('lidWallCurveR', 'Lid Side Walls', 'lidWallCurveR', Number(p.lidWallCurveR ?? 0), 0, 60, 'EngView Lid Side Wall Corner Fillet Radius (kink-free).');
    }
    if (['tray-1-rollover', 'tray-2pc-rollover', 'evf41201', 'evf41220', 'evf41260'].includes(boxType)) {
      pushRow('trayRollRimWidth', 'Tray', 'trayRollRimWidth', Number(p.trayRollRimWidth ?? 15), 4, 80, 'Roll-over tray top rim width.');
      pushRow('trayRollFlangeWidth', 'Tray', 'trayRollFlangeWidth', Number(p.trayRollFlangeWidth ?? 12), 4, 80, 'Roll-over tray inner flange width.');
      pushRow('trayRollEarDepth', 'Tray', 'trayRollEarDepth', Number(p.trayRollEarDepth ?? 18), 4, 80, 'Roll-over tray locking ear depth.');
    }
    if (isBag) {
      const holesOn = p.bagShowHoles !== false;
      if (holesOn) {
        pushRow('PW', 'Bag', 'PW', Number(p.PW ?? 40), 0, 120, 'Paper bag top turnover hem (removed when Handle Holes are disabled).');
        pushRow('bagCR', 'Handles', 'CR', Number(p.bagCR ?? 6), 2, 25, 'Carrying handle rope hole radius (EngView CR).');
        pushRow('bagOS', 'Handles', 'OS', Number(p.bagOS ?? 16), 4, 80, 'Carrying handle hole vertical offset from top crease.');
        pushRow('bagDist', 'Handles', p.bagDistAuto ? 'A / 3' : 'Dist', Number(p.bagDist ?? Math.round((p.A || 240) / 3)), 20, 400, 'Carrying handle hole center-to-center spacing.');
      } else {
        pushRow('PW', 'Bag', 'Removed (Holes Off)', 0, 0, 120, 'Top hem PW and its equation are removed while Handle Holes are disabled.', true, false);
      }
      pushRow('PW1', 'Bag', p.bagPW1Auto ? 'C + 10' : 'PW1', Number(res.PW1 ?? p.PW1 ?? 60), 15, 220, 'Paper bag bottom fold flap (PW1).');
      pushRow('bagGL', 'Glue Flap', p.bagGLAuto ? 'C / 3' : 'GL', Number(res.bagGL ?? p.bagGL ?? 20), 4, 60, 'Paper bag side seam glue flap width.');
    }

    // All family specs from EngView engine.paramSpecs[boxType]
    for (const sp of specs) {
      if (isBag && p.bagShowHoles === false && (sp.code === 'PW' || sp.code === 'bagCR' || sp.code === 'bagOS' || sp.code === 'bagDist')) {
        continue;
      }
      let val = null;
      let exprTxt = sp.code;
      let minVal = null;
      let maxVal = null;
      try {
        if (sp.ours) val = sp.ours(p);
        else if (sp.expr && typeof sp.expr.fn === 'function') val = sp.expr.fn(p);
        else if (p[sp.code] !== undefined) val = p[sp.code];
        if (sp.expr && sp.expr.text) exprTxt = typeof sp.expr.text === 'function' ? sp.expr.text(p) : sp.expr.text;
        if (sp.min && typeof sp.min.fn === 'function') minVal = sp.min.fn(p);
        if (sp.max && typeof sp.max.fn === 'function') maxVal = sp.max.fn(p);
      } catch (_err) {
        // Non-applicable expression for active size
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
        isStepLockedExt,
        true
      );
    }

    // ZERO TRUNCATION (§6): Include EVERY remaining parameter in engine.paramMeta — explicitly badged Active or Inactive on <boxType>
    const metaKeys = Object.keys(meta || {});
    for (const code of metaKeys) {
      if (seen.has(code)) continue;
      if (/^window/i.test(code)) continue; // Inner window completely removed per §7
      const m = meta[code];
      if (!m || m.kind !== 'parameter') continue;
      const fams = Array.isArray(m.families) ? m.families : [];
      const activeHere = fams.length === 0 ? Object.prototype.hasOwnProperty.call(p, code) : fams.includes(boxType);
      const rawVal = Object.prototype.hasOwnProperty.call(p, code)
        ? p[code]
        : m.defaultValue !== undefined
          ? m.defaultValue
          : null;
      const minV = m.min && typeof m.min.value === 'number' ? m.min.value : null;
      const maxV = m.max && typeof m.max.value === 'number' ? m.max.value : null;
      pushRow(
        code,
        activeHere ? (m.group || 'Family') : 'Inactive on Family',
        m.defaultExpr || code,
        rawVal,
        minV,
        maxV,
        m.why || `${code} (${m.name || 'parameter'})${fams.length ? ` — applies to: ${fams.slice(0, 4).join(', ')}${fams.length > 4 ? '…' : ''}` : ''}.`,
        !activeHere,
        activeHere,
        fams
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
      evBtn.setAttribute('data-testid', 'parameters-drawer-toggle');
      evBtn.textContent = 'Parameters';
      evBtn.title = 'Open full untruncated EngView 21.10 Parameters Table (Active, Formula, Inactive, Caliper)';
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

    const caliperCard = document.createElement('div');
    caliperCard.className = 'mscad-caliper-card';
    caliperCard.id = 'mscad-caliper-card';
    caliperCard.setAttribute('data-testid', 'caliper-provenance-card');

    const provBar = document.createElement('div');
    provBar.className = 'mscad-prov-bar';
    provBar.id = 'mscad-prov-bar';

    const toolbar = document.createElement('div');
    toolbar.className = 'mscad-ev-toolbar';

    const tabsWrap = document.createElement('div');
    tabsWrap.className = 'mscad-ev-tabs';
    tabsWrap.id = 'mscad-ev-tabs';

    const searchInp = document.createElement('input');
    searchInp.type = 'search';
    searchInp.className = 'mscad-ev-search';
    searchInp.placeholder = 'Filter code, provenance, or name...';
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
      '<thead><tr><th>Code &amp; Name</th><th>Provenance / Group</th><th>Expression</th><th class="num">Value (mm)</th><th class="num">Min</th><th class="num">Max</th></tr></thead><tbody id="mscad-ev-tbody"></tbody>';
    body.appendChild(table);

    const helpBox = document.createElement('div');
    helpBox.className = 'mscad-ev-help';
    helpBox.id = 'mscad-ev-help';
    helpBox.textContent = 'Full parameter coverage (zero truncation). Edit unlocked values inline (Enter to commit) or double-click any row for dependencies & EngView limits.';

    evDrawerEl.appendChild(head);
    evDrawerEl.appendChild(caliperCard);
    evDrawerEl.appendChild(provBar);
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
    const activeCount = allRows.filter((r) => r.activeOnFamily).length;
    const inactiveCount = allRows.length - activeCount;
    if (sub && st && st.params) {
      const cat = eng && eng.getAllCatalog ? eng.getAllCatalog() : [];
      const item = cat.find((x) => x.id === st.params.boxType);
      sub.textContent = `${item ? item.label : st.params.boxType} · ${allRows.length} total (${activeCount} active, ${inactiveCount} inactive on family — zero truncation)`;
    }

    // §2 Caliper Compensation & Provenance card
    const calEl = document.getElementById('mscad-caliper-card');
    if (calEl && st && st.params) {
      const cal = (st.computed && st.computed.resolved && st.computed.resolved.caliperModel) ||
        (window.__MSCAD_FIXES__ && typeof window.__MSCAD_FIXES__.computeEngViewCaliperModel === 'function'
          ? window.__MSCAD_FIXES__.computeEngViewCaliperModel(st.params)
          : null);
      if (cal) {
        const isFixed = cal.provenance === 'sample-measured-fixed';
        calEl.innerHTML = `
          <div class="mscad-cal-top">
            <span class="mscad-cal-title">EngView Caliper &amp; Red-Edge Model (${cal.materialClass})</span>
            <span class="mscad-cal-badge ${isFixed ? 'warn' : 'ok'}">${isFixed ? 'Sample-Measured Fixed Offset' : 'EngView Caliper Formula'}</span>
            <label class="mscad-cal-fd">FD:
              <select id="mscad-cal-fd-sel">
                <option value="fdX"${cal.FD === 'fdX' ? ' selected' : ''}>fdX (Cross-X)</option>
                <option value="fdY"${cal.FD === 'fdY' ? ' selected' : ''}>fdY (Cross-Y)</option>
              </select>
            </label>
          </div>
          <div class="mscad-cal-grid">
            <span><strong>d():</strong> ${fmt(cal.d)} mm</span>
            <span><strong>C90x:</strong> ${fmt(cal.C90x)} mm</span>
            <span><strong>C90y:</strong> ${fmt(cal.C90y)} mm</span>
            <span><strong>LC:</strong> ${fmt(cal.LC)} mm</span>
            <span><strong>LSCf:</strong> ${fmt(cal.LSCf)} mm</span>
            <span><strong>LPCorr:</strong> ${fmt(cal.LPCorr)} mm</span>
            <span><strong>DT:</strong> ${fmt(cal.DT)} mm</span>
            <span><strong>Red-Edge Trim:</strong> ${fmt(cal.effectiveRedEdgeMM)} mm</span>
          </div>
          ${cal.warning ? `<div class="mscad-cal-warn">${cal.warning}</div>` : ''}
          <div class="mscad-cal-root"><strong>Overhang / Stack-Up Root Cause:</strong> ${cal.overhangRootCause}</div>
        `;
        const fdSel = document.getElementById('mscad-cal-fd-sel');
        if (fdSel) {
          fdSel.addEventListener('change', () => {
            if (st.updateParams) {
              st.updateParams((prev) => ({ ...prev, FD: fdSel.value, fluteDirection: fdSel.value }));
            }
          });
        }
      }
    }

    // Provenance filter pills
    const provBar = document.getElementById('mscad-prov-bar');
    if (provBar) {
      const counts = {
        all: allRows.length,
        active: allRows.filter((r) => r.provenance === 'active').length,
        formula: allRows.filter((r) => r.provenance === 'formula').length,
        custom: allRows.filter((r) => r.provenance === 'custom').length,
        inactive: allRows.filter((r) => r.provenance === 'inactive').length,
      };
      const pItems = [
        { id: 'all', label: `All (${counts.all})` },
        { id: 'active', label: `Active (${counts.active})` },
        { id: 'formula', label: `Formula-Driven (${counts.formula})` },
        { id: 'custom', label: `Custom / Studio (${counts.custom})` },
        { id: 'inactive', label: `Inactive on ${st && st.params ? st.params.boxType : 'family'} (${counts.inactive})` },
      ];
      provBar.innerHTML = '';
      for (const pi of pItems) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mscad-prov-btn' + (evProvFilter === pi.id ? ' active' : '');
        b.dataset.provFilter = pi.id;
        b.textContent = pi.label;
        b.addEventListener('click', () => {
          evProvFilter = pi.id;
          syncEvDrawer();
        });
        provBar.appendChild(b);
      }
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
      if (evProvFilter !== 'all' && r.provenance !== evProvFilter) return false;
      if (evGroupFilter !== 'All' && r.group !== evGroupFilter) return false;
      if (evSearch) {
        const hay = `${r.code} ${r.name} ${r.group} ${r.expr} ${r.provenanceLabel} ${r.boxFamily}`.toLowerCase();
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
      tr.dataset.paramCode = r.code;
      tr.dataset.provenance = r.provenance;
      if (!r.activeOnFamily) tr.classList.add('mscad-ev-inactive-row');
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
      const provBadge = document.createElement('span');
      provBadge.className = `mscad-prov-badge prov-${r.provenance}`;
      provBadge.textContent = r.provenanceLabel;
      tdGrp.appendChild(provBadge);
      const grpEl = document.createElement('span');
      grpEl.className = 'mscad-ev-grp';
      grpEl.style.marginLeft = '4px';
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

  // ==========================================================================
  // 6. §5 DIMENSIONS QUICK-ACCESS SHORTCUTS (Family-Scoped, Synced w/ Locate & Advanced)
  // ==========================================================================
  function getShortcutSpecsForFamily(p, res) {
    const bt = String((p && p.boxType) || '');
    const out = [];
    if (bt === 'paper-bag') {
      if (p.bagShowHoles !== false) {
        out.push({ code: 'PW', key: 'PW', label: 'Top Hem (PW)', dock: 'glue', val: p.PW ?? 40 });
        out.push({ code: 'bagCR', key: 'bagCR', label: 'Handle Hole R', dock: 'glue', val: p.bagCR ?? 6 });
        out.push({ code: 'bagDist', key: 'bagDist', label: 'Handle Spacing', dock: 'glue', val: p.bagDist ?? Math.round((p.A || 240) / 3) });
      }
      out.push({ code: 'PW1', key: 'PW1', label: 'Bottom Fold (PW1)', dock: 'glue', val: res.PW1 ?? p.PW1 ?? 60 });
      out.push({ code: 'bagGL', key: 'bagGL', label: 'Glue Seam (GL)', dock: 'glue', val: res.bagGL ?? p.bagGL ?? 20 });
      return out;
    }
    if (['tray-4-glued', 'tray-4-with-lid', 'tray-6-glued', 'tray-6-double-lid'].includes(bt)) {
      out.push({ code: 'DxT', key: 'DxT', label: '4C/6C Corner Taper', dock: 'flaps', val: p.DxT ?? 2 });
      out.push({ code: 'CSW', key: 'CSW', label: 'Corner Flap Bevel', dock: 'flaps', val: p.CSW ?? 3 });
      out.push({ code: 'LH', key: 'LH', label: 'Lid Height (LH)', dock: 'flaps', val: res.trayLidH ?? p.LH ?? p.H });
      out.push({ code: 'ALid', key: 'trayLidAllowance', label: 'Lid Clearance', dock: 'flaps', val: p.trayLidAllowance ?? Number((2 * (p.d || 0.5)).toFixed(2)) });
      if (bt === 'tray-6-glued' || bt === 'tray-6-double-lid') {
        out.push({ code: 'FPH', key: 'trayFPH', label: 'Lid Front Flap', dock: 'flaps', val: p.trayFPH ?? 20 });
      }
      return out;
    }
    if (['top-b140200', 'top-b140200d', 'tray-1-rollover', 'tray-2pc-rollover', 'evf41201', 'evf41220', 'evf41260'].includes(bt)) {
      if (['top-b140200', 'top-b140200d', 'tray-1-rollover', 'tray-2pc-rollover'].includes(bt)) {
        out.push({ code: 'BW', key: 'bufferWallBW', label: 'Buffer Wall (BW)', dock: 'package', val: p.bufferWallBW ?? 15 });
      }
      if (['tray-1-rollover', 'tray-2pc-rollover', 'evf41201', 'evf41220', 'evf41260'].includes(bt)) {
        out.push({ code: 'trayRollRimWidth', key: 'trayRollRimWidth', label: 'Tray Rim Width', dock: 'flaps', val: p.trayRollRimWidth ?? 15 });
        out.push({ code: 'trayRollFlangeWidth', key: 'trayRollFlangeWidth', label: 'Inner Flange', dock: 'flaps', val: p.trayRollFlangeWidth ?? 12 });
        out.push({ code: 'trayRollEarDepth', key: 'trayRollEarDepth', label: 'Lock Ear Depth', dock: 'flaps', val: p.trayRollEarDepth ?? 18 });
      }
      return out;
    }
    if (bt === 'tray-hinged-slit') {
      out.push({ code: 'lidWallH', key: 'lidWallH', label: 'Lid Wall H', dock: 'flaps', val: p.lidWallHAuto === false && p.lidWallH > 0 ? p.lidWallH : p.H });
      out.push({ code: 'lidWallAngle', key: 'lidWallAngle', label: 'Lid Wall Angle °', dock: 'flaps', val: p.lidWallAngle ?? 0 });
      out.push({ code: 'lidWallCurveR', key: 'lidWallCurveR', label: 'Lid Wall Curve R', dock: 'flaps', val: p.lidWallCurveR ?? 0 });
      return out;
    }
    // Standard folding cartons
    if (res.DFH !== undefined || ['tuck-end', 'crash-lock', 'snap-lock', 'basic', 'seal-end'].includes(bt)) {
      out.push({ code: 'DFH', key: 'DFH', label: 'Dust Flap (DFH)', dock: 'flaps', val: res.DFH ?? p.DFH ?? 20 });
    }
    if (['tuck-end', 'crash-lock', 'snap-lock', 'basic'].includes(bt)) {
      out.push({ code: 'TEH', key: 'TEH', label: 'Tuck End (TEH)', dock: 'tuckend', val: p.TEH ?? 15 });
    }
    if (res.GL !== undefined || ['tuck-end', 'crash-lock', 'snap-lock', 'basic', 'seal-end', 'simple-carton'].includes(bt)) {
      out.push({ code: 'GL', key: 'GL', label: 'Glue Flap (GL)', dock: 'glue', val: res.GL ?? p.GL ?? 15 });
    }
    if (bt === 'crash-lock' || (bt === 'basic' && p.basicBottomClosure === 'crash-lock')) {
      out.push({ code: 'SNT', key: 'SNT', label: 'Crash Notch (SNT)', dock: 'base', val: p.SNT ?? 12 });
    }
    return out;
  }

  function locateParamOnCanvas(code, label) {
    const st = window.__MSCAD_STATE__;
    if (!st || !st.params) return;
    const p = st.params;
    const res = (st.computed && st.computed.resolved) || {};
    const key = resolveEditableParamKey(code, p);
    const val = key && p[key] !== undefined ? p[key] : res[code];
    const rel = PARAM_PROVENANCE_META[code] || { dependsOn: [], affects: [], tier: key ? 'measured' : 'formula' };
    pinnedReadout = {
      code,
      partLabel: label || code,
      value: val,
      unit: /Angle|GLA|CLPA|CLFA/i.test(code) ? '°' : 'mm',
      dependsOn: rel.dependsOn,
      affects: rel.affects,
      tier: rel.tier,
      zoneId: inferZoneForCode(code),
      located: true,
    };
    renderPinnedReadout();
  }

  function syncDimensionsShortcuts() {
    const st = window.__MSCAD_STATE__;
    if (!st || !st.params) return;
    const host =
      document.querySelector('[data-testid="dock-panel-column"][data-active-dock="package"] aside') ||
      document.querySelector('[data-testid="dock-panel-column"][data-active-dock="package"] [data-testid="system-panel"]') ||
      document.querySelector('[data-testid="dock-panel-column"] [data-dock-group="package"]');
    if (!host) return;
    const res = (st.computed && st.computed.resolved) || {};
    const specs = getShortcutSpecsForFamily(st.params, res);

    if (!shortcutsEl || !host.contains(shortcutsEl)) {
      const existing = host.querySelector('#mscad-dim-shortcuts');
      if (existing) existing.remove();
      shortcutsEl = document.createElement('div');
      shortcutsEl.id = 'mscad-dim-shortcuts';
      shortcutsEl.setAttribute('data-testid', 'dimensions-quick-shortcuts');
      host.appendChild(shortcutsEl);
    }

    if (!specs.length) {
      shortcutsEl.style.display = 'none';
      return;
    }
    shortcutsEl.style.display = '';
    const sig = `${st.params.boxType}:${specs.map((s) => s.code).join(',')}:${st.params.bagShowHoles !== false}`;
    if (shortcutsEl.dataset.sig !== sig) {
      shortcutsEl.dataset.sig = sig;
      shortcutsEl.innerHTML = '';

      const hdr = document.createElement('div');
      hdr.className = 'mscad-sc-hdr';
      hdr.innerHTML = '<span>Quick Shortcuts</span><span class="mscad-sc-sub">Advanced panels intact</span>';
      shortcutsEl.appendChild(hdr);

      const errBanner = document.createElement('div');
      errBanner.className = 'mscad-sc-err';
      errBanner.style.display = 'none';
      shortcutsEl.appendChild(errBanner);

      for (const sp of specs) {
        const row = document.createElement('div');
        row.className = 'mscad-sc-row';
        row.dataset.shortcutCode = sp.code;
        row.setAttribute('data-testid', `shortcut-row-${sp.code}`);

        const codeSpan = document.createElement('span');
        codeSpan.className = 'mscad-sc-code';
        codeSpan.textContent = sp.code;
        codeSpan.title = sp.label;

        const lblSpan = document.createElement('span');
        lblSpan.className = 'mscad-sc-lbl';
        lblSpan.textContent = sp.label;

        const inp = document.createElement('input');
        inp.type = 'number';
        inp.step = '0.5';
        inp.className = 'mscad-sc-inp';
        inp.dataset.scKey = sp.key;
        inp.dataset.scCode = sp.code;
        inp.value = fmt(sp.val);
        inp.setAttribute('aria-label', `${sp.label} quick input`);

        const commitSc = () => {
          const curSt = window.__MSCAD_STATE__;
          if (!curSt || !curSt.params) return;
          const nv = parseFloat(inp.value);
          const { min, max } = getSafeBounds(sp.code, curSt.params.boxType, null, null);
          if (!Number.isFinite(nv) || (min !== null && nv < min - 1e-6) || (max !== null && nv > max + 1e-6)) {
            inp.classList.add('mscad-invalid');
            errBanner.style.display = '';
            errBanner.textContent = `${sp.code} rejected: must be ${min !== null ? `>= ${fmt(min)}` : ''}${min !== null && max !== null ? ' and ' : ''}${max !== null ? `<= ${fmt(max)}` : ''} mm (no silent clamping).`;
            return;
          }
          inp.classList.remove('mscad-invalid');
          errBanner.style.display = 'none';
          commitParamChange(sp.key, nv);
        };
        inp.addEventListener('change', commitSc);
        inp.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            commitSc();
            inp.blur();
          }
        });

        const locBtn = document.createElement('button');
        locBtn.type = 'button';
        locBtn.className = 'mscad-sc-btn';
        locBtn.textContent = 'Locate';
        locBtn.title = `Locate & inspect ${sp.code}`;
        locBtn.addEventListener('click', () => locateParamOnCanvas(sp.code, sp.label));

        const advBtn = document.createElement('button');
        advBtn.type = 'button';
        advBtn.className = 'mscad-sc-btn adv';
        advBtn.setAttribute('data-testid', `shortcut-adv-${sp.code}`);
        advBtn.textContent = 'Adv ▸';
        advBtn.title = `Open dedicated Advanced panel (${sp.dock}) with AUTO toggles & dependencies`;
        advBtn.addEventListener('click', () => {
          const curSt = window.__MSCAD_STATE__;
          if (curSt && curSt.setActiveDock) curSt.setActiveDock(sp.dock);
        });

        row.appendChild(codeSpan);
        row.appendChild(lblSpan);
        row.appendChild(inp);
        row.appendChild(locBtn);
        row.appendChild(advBtn);
        shortcutsEl.appendChild(row);
      }
    } else {
      // Refresh displayed values without clobbering focused input
      for (const sp of specs) {
        const inp = shortcutsEl.querySelector(`input[data-sc-code="${sp.code}"]`);
        if (inp && document.activeElement !== inp && !inp.classList.contains('mscad-invalid')) {
          inp.value = fmt(sp.val);
        }
      }
    }
  }

  // ==========================================================================
  // 7. §8 PAPER BAG TOP DISPLAY-BAR TOGGLE (Handle Holes + PW Hem)
  // ==========================================================================
  function syncBagHolesToggle() {
    const st = window.__MSCAD_STATE__;
    const strip = document.querySelector('[data-testid="display-strip"]');
    if (!strip || !st || !st.params) return;
    const isBag = st.params.boxType === 'paper-bag';

    if (!isBag) {
      if (bagToggleWrapEl && bagToggleWrapEl.parentNode) {
        bagToggleWrapEl.parentNode.removeChild(bagToggleWrapEl);
      }
      return;
    }

    if (!bagToggleWrapEl || !strip.contains(bagToggleWrapEl)) {
      bagToggleWrapEl = document.createElement('label');
      bagToggleWrapEl.className = 'mscad-bag-holes-toggle';
      bagToggleWrapEl.setAttribute('data-testid', 'bag-holes-toggle-wrap');
      bagToggleWrapEl.title = 'Enable or delete Paper Bag carrying handle holes (unchecking also removes PW top hem & PW equation)';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.id = 'mscad-bag-holes-cb';
      cb.setAttribute('data-testid', 'bag-holes-toggle');
      cb.addEventListener('change', () => {
        const curSt = window.__MSCAD_STATE__;
        if (curSt && curSt.updateParams) {
          curSt.updateParams((prev) => ({ ...prev, bagShowHoles: cb.checked }));
        }
      });

      const txt = document.createElement('span');
      txt.textContent = 'Handle Holes + PW Hem';

      bagToggleWrapEl.appendChild(cb);
      bagToggleWrapEl.appendChild(txt);
      strip.appendChild(bagToggleWrapEl);
    }

    const cb = bagToggleWrapEl.querySelector('#mscad-bag-holes-cb');
    if (cb) cb.checked = st.params.bagShowHoles !== false;
  }

  // ==========================================================================
  // 8. §6 2D SINGLE-CLICK PINNED READOUT & DOUBLE-CLICK FLOATING PART INSPECTOR
  // ==========================================================================
  const PART_ZONES = {
    'glue-flap': {
      title: 'Glue Flap',
      codes: ['GL', 'GLA', 'GLA1', 'GLC'],
      autoMap: { GL: 'glAuto' },
      defaults: { GL: 15, GLA: 15, GLA1: 15, GLC: 0.5 },
    },
    'dust-flap': {
      title: 'Dust Flap',
      codes: ['DFH', 'DFC', 'Z', 'ZZ'],
      autoMap: { DFH: 'DFHAuto', DFC: 'DFCAuto' },
      defaults: { DFH: 20, DFC: 0.75 },
    },
    'tuck-end': {
      title: 'Tuck End Flap',
      codes: ['TEH', 'TER', 'TEC', 'LSC'],
      autoMap: { TER: 'TERAuto' },
      defaults: { TEH: 15, TER: 8, TEC: 0.5, LSC: 0.5 },
    },
    'crash-lock': {
      title: 'Crash-Lock Base',
      codes: ['SNT', 'Ext', 'CLPA', 'CLFA'],
      autoMap: { Ext: 'ExtAuto' },
      defaults: { SNT: 12, Ext: 0, CLPA: 87, CLFA: 70 },
    },
    '4c-6c-corner': {
      title: '4C / 6C Corners & Lid',
      codes: ['DxT', 'DyT', 'CSW', 'LH', 'ALid', 'FPH'],
      autoMap: { LH: 'trayLidHeightAuto', ALid: 'trayLidAllowanceAuto', FPH: 'trayFPHAuto' },
      defaults: { DxT: 2, DyT: 2, CSW: 3, LH: 30, trayLidAllowance: 1, trayFPH: 20 },
    },
    'lid-wall': {
      title: 'Lid Side Walls',
      codes: ['lidWallH', 'lidWallAngle', 'lidWallCurveR'],
      autoMap: { lidWallH: 'lidWallHAuto' },
      defaults: { lidWallH: 40, lidWallAngle: 0, lidWallCurveR: 0 },
    },
    'buffer-wall': {
      title: 'Buffer Wall',
      codes: ['BW', 'H'],
      autoMap: {},
      defaults: { bufferWallBW: 15 },
    },
    'bag-handle': {
      title: 'Paper Bag & Handles',
      codes: ['PW', 'PW1', 'bagGL', 'bagCR', 'bagOS', 'bagDist'],
      autoMap: { PW1: 'bagPW1Auto', bagGL: 'bagGLAuto', bagDist: 'bagDistAuto' },
      defaults: { PW: 40, PW1: 60, bagGL: 20, bagCR: 6, bagOS: 16, bagDist: 80 },
    },
    'main-panel': {
      title: 'Main Body Dimensions',
      codes: ['A', 'B', 'H', 'd'],
      autoMap: {},
      defaults: { A: 100, B: 60, H: 120, d: 0.5 },
    },
  };

  function inferZoneForCode(code) {
    if (['GL', 'GLA', 'GLA1', 'GLC'].includes(code)) return 'glue-flap';
    if (['DFH', 'DFC', 'Z', 'ZZ', 'PH'].includes(code)) return 'dust-flap';
    if (['TEH', 'TER', 'TEC', 'LSC', 'TCRCustom'].includes(code)) return 'tuck-end';
    if (['SNT', 'Ext', 'EXT', 'CLPA', 'CLFA'].includes(code)) return 'crash-lock';
    if (['DxT', 'DyT', 'CSW', 'LH', 'ALid', 'FPH', 'trayLidAllowance', 'trayFPH'].includes(code)) return '4c-6c-corner';
    if (['lidWallH', 'lidWallAngle', 'lidWallCurveR'].includes(code)) return 'lid-wall';
    if (['BW', 'bufferWallBW'].includes(code)) return 'buffer-wall';
    if (['PW', 'PW1', 'bagGL', 'bagCR', 'bagOS', 'bagDist'].includes(code)) return 'bag-handle';
    return 'main-panel';
  }

  function classifyHitToZone(hit, boxType) {
    const cid = String((hit && hit.componentId) || '').toLowerCase();
    const title = String((hit && hit.title) || '').toLowerCase();
    const prims = (hit && Array.isArray(hit.primaryParamIds) ? hit.primaryParamIds : []);
    if (boxType === 'paper-bag') return 'bag-handle';
    if (/glue/i.test(cid) || /glue/i.test(title) || prims.includes('GL')) return 'glue-flap';
    if (/dust/i.test(cid) || /dust/i.test(title) || prims.includes('DFH')) return 'dust-flap';
    if (/tuck/i.test(cid) || /tuck/i.test(title) || prims.includes('TEH')) return 'tuck-end';
    if (/crash|snap|bottom-lock/i.test(cid) || /crash/i.test(title) || prims.includes('SNT')) return 'crash-lock';
    if (boxType === 'tray-hinged-slit' && /lid|wall/i.test(title)) return 'lid-wall';
    if (['top-b140200', 'top-b140200d'].includes(boxType) && /buffer|wall/i.test(title)) return 'buffer-wall';
    if (['tray-4-glued', 'tray-4-with-lid', 'tray-6-glued', 'tray-6-double-lid'].includes(boxType) && /corner|lid|flap|wall/i.test(title)) return '4c-6c-corner';
    if (prims.length > 0) return inferZoneForCode(prims[0]);
    return 'main-panel';
  }

  function renderPinnedReadout() {
    if (!pinnedReadout) {
      if (readoutEl) readoutEl.classList.remove('open');
      return;
    }
    if (!readoutEl || !document.body.contains(readoutEl)) {
      readoutEl = document.createElement('div');
      readoutEl.id = 'mscad-part-readout';
      readoutEl.setAttribute('data-testid', 'part-click-readout');
      document.body.appendChild(readoutEl);
    }
    const r = pinnedReadout;
    readoutEl.className = 'open';
    const depChips = (r.dependsOn && r.dependsOn.length ? r.dependsOn : ['Independent'])
      .map((c) => `<span class="mscad-chip dep">${c}</span>`)
      .join('');
    const affChips = (r.affects && r.affects.length ? r.affects : ['Local geometry'])
      .map((c) => `<span class="mscad-chip aff">${c}</span>`)
      .join('');
    readoutEl.innerHTML = `
      <div class="mscad-ro-head">
        <span class="mscad-ro-code">${r.code}</span>
        <span class="mscad-ro-label">${r.partLabel}</span>
        <span class="mscad-tier tier-${r.tier}">${r.tier}</span>
        <button type="button" class="mscad-ro-close" aria-label="Close readout">×</button>
      </div>
      <div class="mscad-ro-val">
        <strong>${fmt(r.value)} ${r.unit || 'mm'}</strong>
        <span class="mscad-ro-sync">${r.located ? '● Locate synced' : ''}</span>
      </div>
      <div class="mscad-ro-chips">
        <div><span class="mscad-chip-lbl">Depends on:</span> ${depChips}</div>
        <div><span class="mscad-chip-lbl">Affects:</span> ${affChips}</div>
      </div>
      <div class="mscad-ro-foot">
        <button type="button" class="mscad-ro-inspect" data-testid="readout-open-inspector">Inspect Part (Double-Click)</button>
      </div>
    `;
    readoutEl.querySelector('.mscad-ro-close').addEventListener('click', () => {
      pinnedReadout = null;
      renderPinnedReadout();
    });
    readoutEl.querySelector('.mscad-ro-inspect').addEventListener('click', () => {
      openFloatingInspector(r.zoneId, window.innerWidth * 0.42, window.innerHeight * 0.28);
    });
  }

  function openFloatingInspector(zoneId, clientX, clientY) {
    const st = window.__MSCAD_STATE__;
    if (!st || !st.params) return;
    const spec = PART_ZONES[zoneId] || PART_ZONES['main-panel'];
    const p = st.params;

    // Filter out PW/handles when bag holes are disabled
    const activeCodes = spec.codes.filter((c) => {
      if (zoneId === 'bag-handle' && p.bagShowHoles === false && ['PW', 'bagCR', 'bagOS', 'bagDist'].includes(c)) {
        return false;
      }
      return true;
    });

    // Capture exact snapshot of touched keys + auto flags for clean Cancel revert
    const snapshot = {};
    for (const c of activeCodes) {
      const k = resolveEditableParamKey(c, p);
      if (k && Object.prototype.hasOwnProperty.call(p, k)) snapshot[k] = p[k];
      const autoK = spec.autoMap && spec.autoMap[c];
      if (autoK && Object.prototype.hasOwnProperty.call(p, autoK)) snapshot[autoK] = p[autoK];
    }
    if (zoneId === '4c-6c-corner') {
      snapshot.DxT = p.DxT;
      snapshot.DyT = p.DyT;
    }

    const x = Math.max(16, Math.min(window.innerWidth - 360, (clientX || 360) + 14));
    const y = Math.max(64, Math.min(window.innerHeight - 340, (clientY || 180) - 24));

    floatingInspector = {
      zoneId,
      title: spec.title,
      codes: activeCodes,
      autoMap: spec.autoMap || {},
      defaults: spec.defaults || {},
      x,
      y,
      snapshot,
      errorMsg: null,
    };
    renderFloatingInspector();
  }

  function renderFloatingInspector() {
    if (!floatingInspector) {
      if (inspectorEl) inspectorEl.classList.remove('open');
      return;
    }
    const st = window.__MSCAD_STATE__;
    if (!st || !st.params) return;
    const p = st.params;
    const res = (st.computed && st.computed.resolved) || {};
    const fi = floatingInspector;

    if (!inspectorEl || !document.body.contains(inspectorEl)) {
      inspectorEl = document.createElement('div');
      inspectorEl.id = 'mscad-part-inspector';
      inspectorEl.setAttribute('data-testid', 'part-dblclick-inspector');
      document.body.appendChild(inspectorEl);
    }

    inspectorEl.className = 'open';
    inspectorEl.style.left = `${fi.x}px`;
    inspectorEl.style.top = `${fi.y}px`;
    inspectorEl.innerHTML = '';

    // Draggable header
    const head = document.createElement('div');
    head.className = 'mscad-pi-head';
    head.setAttribute('data-testid', 'inspector-drag-handle');
    head.innerHTML = `<span class="mscad-pi-title">⠿ ${fi.title} Inspector</span><span class="mscad-pi-scope">${p.boxType}</span>`;

    const closeTop = document.createElement('button');
    closeTop.type = 'button';
    closeTop.className = 'mscad-pi-x';
    closeTop.textContent = '×';
    closeTop.setAttribute('aria-label', 'Close Part Inspector');
    closeTop.addEventListener('click', () => {
      floatingInspector = null;
      renderFloatingInspector();
    });
    head.appendChild(closeTop);

    // Drag logic
    head.addEventListener('mousedown', (ev) => {
      if (ev.target === closeTop) return;
      ev.preventDefault();
      const startX = ev.clientX;
      const startY = ev.clientY;
      const origX = fi.x;
      const origY = fi.y;
      const onMove = (me) => {
        fi.x = Math.max(8, Math.min(window.innerWidth - 340, origX + (me.clientX - startX)));
        fi.y = Math.max(52, Math.min(window.innerHeight - 120, origY + (me.clientY - startY)));
        if (inspectorEl) {
          inspectorEl.style.left = `${fi.x}px`;
          inspectorEl.style.top = `${fi.y}px`;
        }
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    const errBox = document.createElement('div');
    errBox.className = 'mscad-pi-err';
    errBox.setAttribute('data-testid', 'inspector-validation-error');
    if (fi.errorMsg) {
      errBox.textContent = fi.errorMsg;
      errBox.style.display = '';
    } else {
      errBox.style.display = 'none';
    }

    const body = document.createElement('div');
    body.className = 'mscad-pi-body';

    for (const code of fi.codes) {
      const key = resolveEditableParamKey(code, p);
      const isReadOnly = !key || code === 'Z' || code === 'ZZ';
      const curVal = code === 'Z' ? 7 : code === 'ZZ' ? 2 : (key && p[key] !== undefined ? p[key] : res[code]);
      const { min, max } = getSafeBounds(code, p.boxType, null, null);
      const autoKey = fi.autoMap[code];
      const isAutoOn = autoKey ? !!p[autoKey] : false;
      const unit = /Angle|GLA|CLPA|CLFA/i.test(code) ? '°' : 'mm';

      const row = document.createElement('div');
      row.className = 'mscad-pi-row';
      row.dataset.inspectorCode = code;

      const left = document.createElement('div');
      left.className = 'mscad-pi-left';
      left.innerHTML = `<span class="mscad-ev-code">${code}</span><span class="mscad-pi-bounds">${min !== null ? fmt(min) : '—'}..${max !== null ? fmt(max) : '—'} ${unit}</span>`;

      const right = document.createElement('div');
      right.className = 'mscad-pi-right';

      if (autoKey && Object.prototype.hasOwnProperty.call(p, autoKey)) {
        const autoLbl = document.createElement('label');
        autoLbl.className = 'mscad-pi-auto';
        const autoCb = document.createElement('input');
        autoCb.type = 'checkbox';
        autoCb.checked = isAutoOn;
        autoCb.setAttribute('data-testid', `inspector-auto-${code}`);
        autoCb.addEventListener('change', () => {
          st.updateParams((prev) => ({ ...prev, [autoKey]: autoCb.checked }));
        });
        autoLbl.appendChild(autoCb);
        autoLbl.appendChild(document.createTextNode('AUTO'));
        right.appendChild(autoLbl);
      }

      if (isReadOnly) {
        const ro = document.createElement('span');
        ro.className = 'mscad-ev-computed';
        ro.textContent = `${fmt(curVal)} ${unit}`;
        right.appendChild(ro);
      } else {
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.className = 'mscad-pi-inp';
        inp.step = code === 'd' || code === 'DFC' || code === 'GLC' || code === 'TEC' ? '0.1' : '0.5';
        inp.value = fmt(curVal);
        inp.setAttribute('data-testid', `inspector-input-${code}`);
        inp.setAttribute('aria-label', `${code} value (${unit})`);

        const commitField = () => {
          if (!floatingInspector || floatingInspector !== fi) return;
          const nv = parseFloat(inp.value);
          const below = min !== null && nv < min - 1e-6;
          const above = max !== null && nv > max + 1e-6;
          if (!Number.isFinite(nv) || below || above) {
            inp.classList.add('mscad-invalid');
            const reason = !Number.isFinite(nv)
              ? `${code} rejected: enter a valid numeric value.`
              : below
                ? `${code} rejected: ${fmt(nv)} ${unit} is below minimum floor ${fmt(min)} ${unit} (no silent clamping). Value unchanged.`
                : `${code} rejected: ${fmt(nv)} ${unit} exceeds maximum ceiling ${fmt(max)} ${unit} (no silent clamping). Value unchanged.`;
            fi.errorMsg = reason;
            errBox.textContent = reason;
            errBox.style.display = '';
            return;
          }
          inp.classList.remove('mscad-invalid');
          fi.errorMsg = null;
          errBox.style.display = 'none';
          commitParamChange(key, nv);
        };
        inp.addEventListener('change', commitField);
        inp.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            commitField();
          }
        });
        right.appendChild(inp);
      }

      row.appendChild(left);
      row.appendChild(right);
      body.appendChild(row);
    }

    const foot = document.createElement('div');
    foot.className = 'mscad-pi-foot';

    const btnCancel = document.createElement('button');
    btnCancel.type = 'button';
    btnCancel.className = 'mscad-pi-btn';
    btnCancel.setAttribute('data-testid', 'inspector-cancel');
    btnCancel.textContent = 'Cancel';
    btnCancel.addEventListener('mousedown', (ev) => ev.preventDefault());
    btnCancel.addEventListener('click', () => {
      const snap = fi.snapshot ? { ...fi.snapshot } : null;
      floatingInspector = null;
      renderFloatingInspector();
      const curSt = window.__MSCAD_STATE__;
      if (curSt && curSt.updateParams && snap) {
        curSt.updateParams((prev) => ({ ...prev, ...snap }));
      }
    });

    const btnReset = document.createElement('button');
    btnReset.type = 'button';
    btnReset.className = 'mscad-pi-btn';
    btnReset.setAttribute('data-testid', 'inspector-reset');
    btnReset.textContent = 'Reset';
    btnReset.addEventListener('mousedown', (ev) => ev.preventDefault());
    btnReset.addEventListener('click', () => {
      const curSt = window.__MSCAD_STATE__;
      if (curSt && curSt.updateParams) {
        const patch = { ...fi.defaults };
        for (const ak of Object.values(fi.autoMap || {})) {
          patch[ak] = true;
        }
        curSt.updateParams((prev) => ({ ...prev, ...patch }));
      }
      fi.errorMsg = null;
    });

    const btnClose = document.createElement('button');
    btnClose.type = 'button';
    btnClose.className = 'mscad-pi-btn primary';
    btnClose.setAttribute('data-testid', 'inspector-close');
    btnClose.textContent = 'Done';
    btnClose.addEventListener('mousedown', (ev) => ev.preventDefault());
    btnClose.addEventListener('click', () => {
      floatingInspector = null;
      renderFloatingInspector();
    });

    foot.appendChild(btnCancel);
    foot.appendChild(btnReset);
    foot.appendChild(btnClose);

    inspectorEl.appendChild(head);
    inspectorEl.appendChild(errBox);
    inspectorEl.appendChild(body);
    inspectorEl.appendChild(foot);
  }

  window.addEventListener('mscad:part-click', (ev) => {
    const d = (ev && ev.detail) || {};
    const st = window.__MSCAD_STATE__;
    if (!st || !st.params) return;
    const hit = d.hit;
    const zoneId = classifyHitToZone(hit, st.params.boxType);
    const spec = PART_ZONES[zoneId] || PART_ZONES['main-panel'];
    const code = (hit && hit.primaryParamIds && hit.primaryParamIds[0]) || spec.codes[0] || 'A';
    const key = resolveEditableParamKey(code, st.params);
    const res = (st.computed && st.computed.resolved) || {};
    const val = key && st.params[key] !== undefined ? st.params[key] : res[code];
    const rel = PARAM_PROVENANCE_META[code] || { dependsOn: [], affects: [], tier: key ? 'measured' : 'unbound' };
    pinnedReadout = {
      code,
      partLabel: (hit && hit.title) || spec.title,
      value: val,
      unit: /Angle|GLA|CLPA|CLFA/i.test(code) ? '°' : 'mm',
      dependsOn: rel.dependsOn,
      affects: rel.affects,
      tier: hit ? rel.tier : 'unbound',
      zoneId,
      located: !!hit,
    };
    renderPinnedReadout();
  });

  window.addEventListener('mscad:part-dblclick', (ev) => {
    const d = (ev && ev.detail) || {};
    const st = window.__MSCAD_STATE__;
    if (!st || !st.params) return;
    const zoneId = classifyHitToZone(d.hit, st.params.boxType);
    openFloatingInspector(zoneId, d.clientX, d.clientY);
  });

  // Expose helper for programmatic inspection / testing
  window.__MSCAD_STUDIO_UI__ = {
    openParametersDrawer: () => { evOpen = true; impOpen = false; syncDrawers(); },
    closeParametersDrawer: () => { evOpen = false; syncDrawers(); },
    openPartInspector: (zoneId, x, y) => openFloatingInspector(zoneId, x, y),
    getEngViewRows: () => getEngViewRows(window.__MSCAD_STATE__, window.__MSCAD_ENGINE__),
  };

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
    syncDimensionsShortcuts();
    syncBagHolesToggle();
    if (evOpen) syncEvDrawer();
    if (impOpen) {
      impCache = null;
      syncImpDrawer();
    }
    if (floatingInspector && (!inspectorEl || !inspectorEl.querySelector('input:focus'))) {
      renderFloatingInspector();
    }
  }

  window.addEventListener('mscad:state', syncUI);
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (floatingInspector) {
        floatingInspector = null;
        renderFloatingInspector();
      } else if (pinnedReadout) {
        pinnedReadout = null;
        renderPinnedReadout();
      } else if (pendingMaterialSwitch) {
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
