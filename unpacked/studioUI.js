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
    'https://www.engview.com/online_help/21.10.16/prinect_package_designer/en/home.htm#t=default.htm';

  // Drawer & UI state
  let evOpen = false;
  let evGroupFilter = 'All';
  let evProvFilter = 'all';
  let evSearch = '';
  let selectedHelpCode = null;
  let evErrorNote = null;

  // 2D Single-click On-Canvas SVG Inspection, Quick-Shortcut Preview Control & Double-click Floating Inspector state
  let onCanvasInspect = null; // { code, partLabel, value, unit, expr, angleLabel, clearanceLabel, dependsOn, affects, tier, zoneId, bounds, worldPt, located }
  let shortcutPreviewFocus = null; // { code, key, label, bounds }
  let shortcutZoomCtrlEl = null;
  let floatingInspector = null; // { zoneId, title, codes, x, y, snapshot, errorMsg }
  let inspectorEl = null;
  let bagToggleWrapEl = null;
  let scoreLineRowEl = null;
  let shortcutsEl = null;
  let paramJumpEl = null;
  let jumpInputEl = null;
  let jumpResultsEl = null;
  let jumpBreadcrumbEl = null;
  let libraryDisabledEl = null;
  let lastJumpState = null; // { code, canonicalCode, matchedAlias, ownerDock, ownerLabel, subPanel, provenance, provenanceLabel, engViewStatus, label, value, boxType }
  let jumpHighlightTimer = null;

  // Material-switch safety & structural advisory state
  const manualEdits = new Set(); // tracks user-edited dependent keys (GL, DFC, GLC, LSC, TEC)
  let pendingMaterialSwitch = null; // { targetD, targetCorrugated }
  let dismissedAdvisoryKey = null;

  let quickStripEl = null;
  let evDrawerEl = null;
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
      TPH: 'TPH',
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
      CHArcD: 'archCrown',
      CHBW:
        window.__MSCAD_FIXES__ &&
        typeof window.__MSCAD_FIXES__.isArchHandleTopActive === 'function' &&
        window.__MSCAD_FIXES__.isArchHandleTopActive(params)
          ? 'archBandH'
          : 'TFH',
      CHH:
        window.__MSCAD_FIXES__ &&
        typeof window.__MSCAD_FIXES__.isArchHandleTopActive === 'function' &&
        window.__MSCAD_FIXES__.isArchHandleTopActive(params)
          ? 'archHandleH'
          : 'carryHandleTopH',
      HL: 'archFingerLen',
      HW: 'archFingerH',
      HsAngL: 'HsAngL',
      HsAngR: 'HsAngR',
      HsCurL: 'HsCurL',
      HsCurR: 'HsCurR',
      gableH: 'gableH',
      trayCornerChL: 'trayCornerChL',
      trayCornerDxCh: 'trayCornerDxCh',
      PERF: 'PERF',
    };
    const mapped = directMap[code];
    if (mapped) {
      if (Object.prototype.hasOwnProperty.call(params, mapped)) {
        return mapped;
      }
      if (
        ['archCrown', 'archBandH', 'archHandleH', 'archFingerLen', 'archFingerH'].includes(mapped) &&
        window.__MSCAD_FIXES__ &&
        typeof window.__MSCAD_FIXES__.isArchHandleTopActive === 'function' &&
        window.__MSCAD_FIXES__.isArchHandleTopActive(params)
      ) {
        return mapped;
      }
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
    let source = null;

    if (code === 'A') {
      const floor = boxType === 'burger-arched-front' ? 105 : 20;
      min = min === null ? floor : Math.max(min, floor);
      max = max === null ? 2000 : max;
      source = 'EngView 21.10';
    } else if (code === 'B') {
      const floor = boxType === 'burger-arched-front' ? 105 : 18;
      min = min === null ? floor : Math.max(min, floor);
      max = max === null ? 2000 : max;
      source = 'EngView 21.10';
    } else if (code === 'H') {
      min = min === null ? 15 : Math.max(min, 15);
      max = max === null ? 2000 : max;
      source = 'EngView 21.10';
    } else if (code === 'd') {
      min = 0.2;
      max = 8;
      source = 'EngView 21.10';
    } else if (code === 'RedEdgeTrim' || code === 'redEdgeTrim') {
      min = 0;
      max = 3;
      source = 'prepress-standard';
    } else if (code === 'GL' || code === 'bagGL') {
      min = Math.max(4, min === null ? 4 : min);
      max = max === null ? 60 : max;
      source = 'EngView workshop';
    } else if (code === 'GLA' || code === 'GLA1') {
      min = min === null ? 0 : Math.max(0, min);
      max = max === null ? 45 : max;
      source = 'ECMA / FEFCO';
    } else if (code === 'TEH' || code === 'TH') {
      min = min === null ? 5 : Math.max(5, min);
      max = max === null ? 180 : max;
      source = 'ECMA A20.20';
    } else if (code === 'TER' || code === 'TCRCustom') {
      min = min === null ? 1 : Math.max(1, min);
      max = max === null ? 60 : max;
      source = 'ECMA A20.20';
    } else if (code === 'DFH') {
      min = min === null ? 4 : Math.max(4, min);
      max = max === null ? 250 : max;
      source = 'EngView 21.10';
    } else if (code === 'SNT') {
      min = min === null ? 3 : Math.max(3, min);
      max = max === null ? 40 : max;
      source = 'ECMA A60.20';
    } else if (code === 'Ext' || code === 'EXT') {
      min = min === null ? 0 : Math.max(0, min);
      max = max === null ? 60 : max;
      source = 'ECMA A60.20';
    } else if (code === 'CLPA') {
      min = 80;
      max = 89.5;
      source = 'ECMA A60.20';
    } else if (code === 'CLFA') {
      min = 55;
      max = 80;
      source = 'ECMA A60.20';
    } else if (code === 'BW' || code === 'bufferWallBW') {
      min = 5;
      max = 120;
      source = 'ECMA B14.02';
    } else if (code === 'lidWallH') {
      min = 8;
      max = 200;
      source = 'EngView 21.10';
    } else if (code === 'lidWallAngle') {
      min = 0;
      max = 35;
      source = 'EngView 21.10';
    } else if (code === 'lidWallCurveR') {
      min = 0;
      max = 60;
      source = 'EngView 21.10';
    } else if (code === 'DxT' || code === 'DyT') {
      min = 0;
      max = 20;
      source = 'EngView EVF41041';
    } else if (code === 'CSW') {
      min = 1;
      max = 25;
      source = 'EngView EVF41041';
    } else if (code === 'LH' || code === 'FPH' || code === 'trayFPH' || code === 'TPH') {
      min = 6;
      max = 200;
      source = 'EngView 21.10';
    } else if (code === 'ALid' || code === 'trayLidAllowance') {
      min = -10;
      max = 25;
      source = 'EngView 21.10';
    } else if (code === 'PW') {
      min = 0;
      max = 120;
      source = 'EngView EVF93020';
    } else if (code === 'PW1') {
      min = 15;
      max = 220;
      source = 'EngView EVF93020';
    } else if (code === 'bagCR') {
      min = 2;
      max = 25;
      source = 'EngView EVF93020';
    } else if (code === 'bagOS') {
      min = 4;
      max = 80;
      source = 'EngView EVF93020';
    } else if (code === 'bagDist') {
      min = 20;
      max = 400;
      source = 'EngView EVF93020';
    } else if (code === 'DFC' || code === 'GLC' || code === 'LSC' || code === 'TEC') {
      min = min === null ? 0 : Math.max(0, min);
      max = max === null ? 15 : max;
      source = 'EngView 21.10';
    } else if (code === 'trayRollRimWidth' || code === 'trayRollFlangeWidth' || code === 'trayRollEarDepth') {
      min = 4;
      max = 80;
      source = 'FEFCO 0427';
    } else if (code === 'trayCornerChL' || code === 'trayCornerDxCh') {
      min = 0.5;
      max = 15;
      source = 'workshop-standard';
    } else if (code === 'HsAngL' || code === 'HsAngR') {
      min = 10;
      max = 85;
      source = 'EngView 21.10';
    } else if (code === 'HsCurL' || code === 'HsCurR') {
      min = 2;
      max = 60;
      source = 'EngView 21.10';
    } else if (code === 'CHArcD') {
      min = min === null ? 8 : min;
      max = max === null ? 200 : max;
      source = 'EngView EVF11790';
    } else if (code === 'CHBW') {
      min = min === null ? 12 : min;
      max = max === null ? 260 : max;
      source = 'EngView EVF11790';
    } else if (code === 'CHH') {
      min = min === null ? 18 : min;
      max = max === null ? 85 : max;
      source = 'EngView EVF11790';
    } else if (code === 'HL') {
      min = min === null ? 16 : min;
      max = max === null ? 260 : max;
      source = 'EngView EVF11790';
    } else if (code === 'HW') {
      min = min === null ? 10 : min;
      max = max === null ? 75 : max;
      source = 'EngView EVF11790';
    } else if (code === 'gableH') {
      min = 12;
      max = 400;
      source = 'ECMA A.20.75';
    }
    return { min, max, source };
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
          if (prev.boxType !== 'simple-carton') {
            next.GL = nextCorr ? 15 : 10;
            next.glAuto = true;
          }
          next.DFC = Number((1.5 * value).toFixed(2));
          next.GLC = nextCorr ? 0 : value;
          next.GLCAuto = true;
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
      if (key === 'GLC') next.GLCAuto = false;
      if (key === 'DFH') next.DFHAuto = false;
      if (key === 'DFC') next.DFCAuto = false;
      if (key === 'TER') next.TERAuto = false;
      if (key === 'SLL') next.SLLAuto = false;
      if (key === 'Ext') next.ExtAuto = false;
      if (key === 'LH') next.trayLidHeightAuto = false;
      if (key === 'FH') next.rscFlapAuto = false;
      if (key === 'SW') next.rscSlotGapAuto = false;
      if (key === 'trayFPH') next.trayFPHAuto = false;
      if (key === 'TPH') next.TPHAuto = false;
      if (key === 'trayLidAllowance') next.trayLidAllowanceAuto = false;
      if (key === 'redEdgeTrim') next.redEdgeTrimAuto = false;
      if (key === 'lidWallH') next.lidWallHAuto = false;
      if (key === 'PW1') next.bagPW1Auto = false;
      if (key === 'bagGL') next.bagGLAuto = false;
      if (key === 'bagDist') next.bagDistAuto = false;
      if (key === 'archCrown') next.archCrownAuto = false;
      if (key === 'archBandH') {
        next.archBandHAuto = false;
        next.CHBW = value;
      }
      if (key === 'archHandleH') next.archHandleHAuto = false;
      if (key === 'archFingerLen') {
        next.archFingerLenAuto = false;
        next.HL = value;
      }
      if (key === 'archFingerH') {
        next.archFingerHAuto = false;
        next.HW = value;
      }
      if (key === 'TFH') next.carryHandleHeightAuto = false;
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
    const rowIndexByCode = new Map();

    function classifyProvenance(code, m, isActiveOnFamily, isFormulaLocked) {
      const nameSource =
        m && (m.nameSource === 'dictionary' || m.nameSource === 'dictionary-undefined' || m.nameSource === 'ours')
          ? m.nameSource
          : !m || !m.name
            ? 'dictionary-undefined'
            : 'ours';
      const isUndefinedInHelp = nameSource === 'dictionary-undefined' || !m || !m.name;
      const isCustom =
        !isUndefinedInHelp &&
        (nameSource === 'ours' ||
          m.boundSource === 'chosen' ||
          /^(bufferWallBW|lidWallH|lidWallAngle|lidWallCurveR|bagShowHoles|displayFrontH|headerH|redEdgeTrim|seatD|cornerNotch|pourSpout)/i.test(code));
      if (!isActiveOnFamily) {
        return {
          provenance: 'inactive',
          provenanceLabel: 'inactive',
          nameSource,
          isCustom,
        };
      }
      if (isUndefinedInHelp) {
        return {
          provenance: 'undefined_in_help',
          provenanceLabel: 'undefined_in_help',
          nameSource,
          isCustom: true,
        };
      }
      if (isCustom) {
        return {
          provenance: 'custom',
          provenanceLabel: 'custom',
          nameSource,
          isCustom: true,
        };
      }
      if (isFormulaLocked) {
        return {
          provenance: 'formula',
          provenanceLabel: 'formula',
          nameSource,
          isCustom: false,
        };
      }
      return {
        provenance: 'active',
        provenanceLabel: 'active',
        nameSource,
        isCustom: false,
      };
    }

    function pushRow(code, group, expr, val, min, max, help, locked = false, activeOnFamily = true, familiesList = null, explicitBoundSource = null) {
      if (!code) return;
      const existingIdx = rowIndexByCode.get(code);
      // Section 2: a family's own active row ALWAYS replaces any earlier generic/other-family row for the exact same EngView code.
      // Only skip if an inactive fallback tries to overwrite an already-registered row.
      if (existingIdx !== undefined && !activeOnFamily) return;

      const m = meta[code] || {};
      const bounds = getSafeBounds(code, boxType, min, max);
      const paramKey = locked || !activeOnFamily ? null : resolveEditableParamKey(code, p);
      const prov = classifyProvenance(code, m, activeOnFamily, locked || !paramKey);
      const rel = PARAM_PROVENANCE_META[code] || { dependsOn: [], affects: [], tier: locked ? 'formula' : paramKey ? 'measured' : 'unbound' };
      const unit = m.unit || (/ang|deg|clpa|clfa|gla/i.test(code) ? '°' : /^(UL|STEPs|show|bagShow)/i.test(code) ? 'bool' : 'mm');
      // Section 7: a bound with no source is NOT shown as a limit.
      const rawBoundSource = explicitBoundSource || m.boundSource || bounds.source || null;
      const hasBoundSource = Boolean(rawBoundSource && rawBoundSource !== 'unbounded' && rawBoundSource !== 'none');
      const finalMin = hasBoundSource ? bounds.min : null;
      const finalMax = hasBoundSource ? bounds.max : null;
      const boundSource = hasBoundSource ? rawBoundSource : null;
      const why =
        help ||
        m.why ||
        (prov.nameSource === 'dictionary-undefined'
          ? `${code}: meaning is not defined in the help dictionary (undefined_in_help).`
          : `${code} (${m.name || 'parameter'}) — ${activeOnFamily ? `active on ${boxType}` : `inactive on ${boxType}`}.`);
      const rowObj = {
        code,
        name: m.name || (prov.nameSource === 'dictionary-undefined' ? `${code} (undefined in help)` : code),
        nameSource: prov.nameSource,
        unit,
        group: group || m.group || (activeOnFamily ? 'Main' : 'Other Families'),
        defaultExpr: expr || m.defaultExpr || code,
        expr: expr || m.defaultExpr || code,
        value: val,
        min: finalMin,
        max: finalMax,
        boundSource,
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
        why,
        help: `${why} [source: ${prov.nameSource} · unit: ${unit} · bounds: ${boundSource || 'no sourced limit'}]`,
      };
      if (existingIdx !== undefined) {
        rows[existingIdx] = rowObj;
      } else {
        rowIndexByCode.set(code, rows.length);
        rows.push(rowObj);
      }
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
    if (['tray-4-glued', 'tray-4-with-lid', 'tray-6-glued', 'tray-6-double-lid', 'sleeve-tray'].includes(boxType)) {
      pushRow('DxT', 'Corners', 'DxT', Number(p.DxT ?? 2), 0, 20, '4C/6C Horizontal Corner Taper Relief (EngView DxT).');
      pushRow('DyT', 'Corners', 'DyT = DxT', Number(p.DyT ?? 2), 0, 20, '4C/6C Vertical Corner Taper Relief (EngView DyT).');
      pushRow('CSW', 'Corners', 'DxT1', Number(p.CSW ?? (boxType === 'tray-6-glued' ? 3 : 4)), 1, 25, 'Cutting segment width (4C/6C corner flap relief: 3 mm on 6C, 4 mm on 4C).');
      pushRow('trayCornerChL', 'Corners', 'ChL', Number(p.trayCornerChL) > 0 ? Number(p.trayCornerChL) : 4, 0.5, 15, 'Approved "7" corner chamfer leg length along the edge (default 4 mm).');
      pushRow('trayCornerDxCh', 'Corners', 'DxCh', Number(p.trayCornerDxCh) > 0 ? Number(p.trayCornerDxCh) : 4, 0.5, 15, 'Approved "7" corner chamfer leg across the edge (default 4 mm).');
      pushRow('LH', 'Lid', p.trayLidHeightAuto ? 'Auto(H)' : 'LH', Number(res.trayLidH ?? p.LH ?? p.H), 6, 200, '4C/6C Lid Wall Height (LH).');
      pushRow('ALid', 'Lid', p.trayLidAllowanceAuto ? 'Auto(2*d / 4*d)' : 'ALid', Number(p.trayLidAllowance ?? 2 * (p.d || 0.5)), -10, 25, '4C/6C Lid-Over-Base Caliper Allowance.');
      pushRow('FPH', 'Flaps', p.trayFPHAuto ? 'Auto(H, B)' : 'FPH', Number(p.trayFPH ?? 20), 6, 200, '6C Lid Front Flap Height (FPH).');
      if (boxType === 'tray-6-glued' || boxType === 'tray-6-double-lid') {
        pushRow('TPH', 'Lid', p.TPHAuto === false ? 'TPH (manual)' : 'Auto(H - ALid)', Number(p.TPHAuto === false && typeof p.TPH === 'number' ? p.TPH : (res.trayTPH ?? p.H)), 6, Number(p.H) || 200, '6-Corner Lid Front & Side Wall Height (TPH) — couples lid side walls & lid glue flap without altering base H.');
      }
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

    // Section 2: Arch Carry-Handle (EVF11790) family's own editable rows (exact EngView codes: CHArcD, CHBW, CHH, HL, HW)
    const archActive =
      window.__MSCAD_FIXES__ &&
      typeof window.__MSCAD_FIXES__.isArchHandleTopActive === 'function' &&
      window.__MSCAD_FIXES__.isArchHandleTopActive(p);
    if (archActive && typeof window.__MSCAD_FIXES__.resolveArchHandleParams === 'function') {
      const ah = (res && res.archHandle) || window.__MSCAD_FIXES__.resolveArchHandleParams(p);
      pushRow('CHArcD', 'Main', p.archCrownAuto === false ? 'CHArcD' : 'Auto(B*40/130)', ah.CHArcD, ah.minCrown, ah.maxCrown, 'EVF11790 curved top arch crown rise above chord B.', false, true, [boxType], 'EngView EVF11790');
      pushRow('CHBW', 'Main', p.archBandHAuto === false ? 'CHBW' : 'CHArcL / 2', ah.CHBW, ah.minCHBW, ah.maxCHBW, 'EVF11790 carrying handle base / A-flap band height (CHBW). Editing moves the A-flap band height directly.', false, true, [boxType], 'EngView EVF11790');
      pushRow('CHH', 'Main', p.archHandleHAuto === false ? 'CHH' : 'Auto(B*40/130)', ah.CHH, 18, 85, 'EVF11790 carrying handle grip height above band crease.', false, true, [boxType], 'EngView EVF11790');
      pushRow('HL', 'Main', p.archFingerLenAuto === false ? 'HL' : 'Auto(A*70/170)', ah.HL, 16, ah.usableHandleW || Math.max(24, Number(p.A || 170) - 24), 'EVF11790 handle finger cutout length (HL). Editing moves the finger hole width directly.', false, true, [boxType], 'EngView EVF11790');
      pushRow('HW', 'Main', p.archFingerHAuto === false ? 'HW' : 'Auto(CHH*25/40)', ah.HW, 10, ah.maxHW || Math.max(12, ah.CHH - 8), 'EVF11790 handle finger cutout height (HW).', false, true, [boxType], 'EngView EVF11790');
    }

    // All family specs from EngView engine.paramSpecs[boxType]
    for (const sp of specs) {
      if (isBag && p.bagShowHoles === false && (sp.code === 'PW' || sp.code === 'bagCR' || sp.code === 'bagOS' || sp.code === 'bagDist')) {
        continue;
      }
      // Keep EVF11790 active editable rows authoritative when arch-handle closure is active
      if (archActive && ['CHArcD', 'CHBW', 'CHH', 'HL', 'HW'].includes(sp.code)) {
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
        true,
        null,
        sp.boundSource || (minVal !== null || maxVal !== null ? 'EngView family spec' : null)
      );
    }

    // ZERO TRUNCATION (§6): Include EVERY remaining parameter in engine.paramMeta — explicitly badged Active or Inactive on <boxType>
    // Section 1: Skip legacy Studio alias keys whose canonical EngView code already exists so aliases never create a second field.
    const metaKeys = Object.keys(meta || {});
    const resolveOwner =
      window.__MSCAD_FIXES__ && typeof window.__MSCAD_FIXES__.resolveOwnerForCode === 'function'
        ? window.__MSCAD_FIXES__.resolveOwnerForCode
        : null;
    for (const code of metaKeys) {
      if (rowIndexByCode.has(code)) continue;
      if (/^window/i.test(code)) continue; // Inner window completely removed per §7
      if (resolveOwner) {
        const owner = resolveOwner(code, boxType);
        if (owner && owner.code !== code && rowIndexByCode.has(owner.code)) continue;
      }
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
        fams,
        m.boundSource || null
      );
    }

    // §8 Alphabetical A→Z sorting by parameter code for instant lookup (e.g., A ... DFH ... GL ... TEH ...)
    rows.sort((a, b) => a.code.localeCompare(b.code, 'en', { sensitivity: 'base' }));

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
      evBtn.tabIndex = -1;
      evBtn.className = 'mscad-qbtn mscad-qbtn-ev';
      evBtn.id = 'mscad-ev-toggle';
      evBtn.setAttribute('data-testid', 'parameters-drawer-toggle');
      evBtn.textContent = 'Parameters';
      evBtn.title = 'Open full A→Z EngView 21.10.16 Parameters Table (Active, Formula, Inactive, Caliper)';
      evBtn.addEventListener('click', () => {
        evOpen = !evOpen;
        syncDrawers();
      });
      quickStripEl.appendChild(evBtn);

      // Quick Parameter Jump / Search (outside dock-panel-column so single-Tab numeric flow inside panels stays clean)
      paramJumpEl = document.createElement('div');
      paramJumpEl.id = 'mscad-param-jump';
      paramJumpEl.setAttribute('data-testid', 'param-jump-wrap');

      jumpInputEl = document.createElement('input');
      jumpInputEl.type = 'search';
      jumpInputEl.className = 'mscad-pj-input';
      jumpInputEl.setAttribute('data-testid', 'param-jump-input');
      jumpInputEl.setAttribute('aria-label', 'Jump to parameter by code or name');
      jumpInputEl.setAttribute('autocomplete', 'off');
      jumpInputEl.placeholder = 'Jump: A, DFH, TEH, GL, SNT, d()';

      const kbdHint = document.createElement('span');
      kbdHint.className = 'mscad-pj-kbd';
      kbdHint.textContent = '/';

      jumpResultsEl = document.createElement('div');
      jumpResultsEl.id = 'mscad-jump-results';
      jumpResultsEl.className = 'mscad-pj-results';
      jumpResultsEl.setAttribute('data-testid', 'param-jump-results');
      jumpResultsEl.setAttribute('role', 'listbox');

      let activeResultIdx = 0;
      const refreshJumpDropdown = (openIfEmpty = false) => {
        const q = jumpInputEl.value.trim();
        const items = getJumpCandidates(q);
        activeResultIdx = 0;
        if (!items.length || (!openIfEmpty && !q)) {
          jumpResultsEl.classList.remove('open');
          jumpResultsEl.innerHTML = '';
          return;
        }
        jumpResultsEl.innerHTML = '';
        items.forEach((it, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.tabIndex = -1;
          btn.className = 'mscad-pj-item' + (idx === 0 ? ' active' : '');
          btn.setAttribute('data-testid', `param-jump-option-${it.code}`);
          btn.dataset.jumpCode = it.code;
          btn.innerHTML = `
            <span class="mscad-pj-left">
              <span class="mscad-pj-top">
                <span class="mscad-pj-code">${it.displayCode}</span>
                ${it.matchedAlias ? `<span class="mscad-pj-alias">alias ${it.matchedAlias}</span>` : ''}
                ${it.valueText !== '—' ? `<span class="mscad-pj-alias">${it.valueText}</span>` : ''}
              </span>
              <span class="mscad-pj-name">${it.label}</span>
            </span>
            <span class="mscad-pj-right">
              <span class="mscad-pj-owner">${it.ownerLabel}</span>
              <span class="mscad-pj-badges">
                <span class="mscad-pj-prov ${it.provenance}">${it.provenanceLabel}</span>
                ${it.engViewStatus === 'UNVERIFIED' ? `<span class="mscad-pj-prov unverified">UNVERIFIED</span>` : ''}
              </span>
            </span>
          `;
          btn.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            jumpToParameter(it.code, it.matchedAlias || null);
            jumpResultsEl.classList.remove('open');
            jumpInputEl.value = '';
          });
          jumpResultsEl.appendChild(btn);
        });
        jumpResultsEl.classList.add('open');
      };

      jumpInputEl.addEventListener('focus', () => refreshJumpDropdown(true));
      jumpInputEl.addEventListener('input', () => refreshJumpDropdown(true));
      jumpInputEl.addEventListener('blur', () => {
        window.setTimeout(() => {
          if (jumpResultsEl) jumpResultsEl.classList.remove('open');
        }, 140);
      });
      jumpInputEl.addEventListener('keydown', (ev) => {
        const opts = jumpResultsEl ? Array.from(jumpResultsEl.querySelectorAll('.mscad-pj-item')) : [];
        if (ev.key === 'ArrowDown' && opts.length) {
          ev.preventDefault();
          activeResultIdx = (activeResultIdx + 1) % opts.length;
          opts.forEach((o, i) => o.classList.toggle('active', i === activeResultIdx));
          opts[activeResultIdx].scrollIntoView({ block: 'nearest' });
        } else if (ev.key === 'ArrowUp' && opts.length) {
          ev.preventDefault();
          activeResultIdx = (activeResultIdx - 1 + opts.length) % opts.length;
          opts.forEach((o, i) => o.classList.toggle('active', i === activeResultIdx));
          opts[activeResultIdx].scrollIntoView({ block: 'nearest' });
        } else if (ev.key === 'Enter') {
          ev.preventDefault();
          const chosen = opts[activeResultIdx];
          const codeToJump = chosen ? chosen.dataset.jumpCode : jumpInputEl.value.trim();
          if (codeToJump) {
            jumpToParameter(codeToJump);
            jumpResultsEl.classList.remove('open');
            jumpInputEl.value = '';
            jumpInputEl.blur();
          }
        } else if (ev.key === 'Escape') {
          jumpResultsEl.classList.remove('open');
          jumpInputEl.blur();
        }
      });

      paramJumpEl.appendChild(jumpInputEl);
      paramJumpEl.appendChild(kbdHint);
      paramJumpEl.appendChild(jumpResultsEl);
      quickStripEl.appendChild(paramJumpEl);

      const firstChild = headerRow.firstElementChild;
      if (firstChild && firstChild.nextSibling) {
        headerRow.insertBefore(quickStripEl, firstChild.nextSibling);
      } else {
        headerRow.appendChild(quickStripEl);
      }
    }
  }

  // ==========================================================================
  // 4. INLINE-EDITABLE ENGVIEW 21.10.16 PARAMETER TABLE DRAWER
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
    title.textContent = 'EngView 21.10.16 Parameter Table';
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
    helpLink.textContent = 'EngView 21.10.16 Help ↗';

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
      sub.textContent = `${item ? item.label : st.params.boxType} · ${allRows.length} total A→Z (${activeCount} active, ${inactiveCount} inactive — zero truncation)`;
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
        undefined_in_help: allRows.filter((r) => r.provenance === 'undefined_in_help').length,
        inactive: allRows.filter((r) => r.provenance === 'inactive').length,
      };
      const pItems = [
        { id: 'all', label: `All (${counts.all})` },
        { id: 'active', label: `active (${counts.active})` },
        { id: 'formula', label: `formula (${counts.formula})` },
        { id: 'custom', label: `custom (${counts.custom})` },
        { id: 'undefined_in_help', label: `undefined_in_help (${counts.undefined_in_help})` },
        { id: 'inactive', label: `inactive (${counts.inactive})` },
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
      tr.dataset.nameSource = r.nameSource || 'ours';
      tr.dataset.boundSource = r.boundSource || 'unbounded';
      tr.title = `${r.code} (${r.name}) · source: ${r.nameSource} · unit: ${r.unit} · bounds: ${r.boundSource || 'no sourced limit'} · ${r.why}`;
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
      provBadge.title = `Provenance: ${r.provenance} · nameSource: ${r.nameSource} · boundSource: ${r.boundSource || 'no sourced limit'}`;
      tdGrp.appendChild(provBadge);
      const grpEl = document.createElement('span');
      grpEl.className = 'mscad-ev-grp';
      grpEl.style.marginLeft = '4px';
      grpEl.textContent = `${r.group} · ${r.nameSource}`;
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
      tdMin.dataset.boundSource = r.boundSource || '';
      if (r.boundSource && r.min !== null) {
        tdMin.textContent = fmt(r.min);
        tdMin.title = `Min limit: ${fmt(r.min)} ${r.unit} · Bound source: ${r.boundSource}`;
      } else {
        tdMin.textContent = '—';
        tdMin.title = 'No sourced minimum limit';
      }

      const tdMax = document.createElement('td');
      tdMax.className = 'mono num';
      tdMax.dataset.boundSource = r.boundSource || '';
      if (r.boundSource && r.max !== null) {
        tdMax.textContent = fmt(r.max);
        tdMax.title = `Max limit: ${fmt(r.max)} ${r.unit} · Bound source: ${r.boundSource}`;
      } else {
        tdMax.textContent = '—';
        tdMax.title = 'No sourced maximum limit';
      }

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
          const boundSummary = r.boundSource
            ? `Bounds: ${fmt(r.min)}..${fmt(r.max)} ${r.unit} (source: ${r.boundSource})`
            : 'Bounds: none (no sourced limit)';
          span.textContent = `${r.why} · Provenance: ${r.provenanceLabel} (${r.nameSource}) · ${boundSummary} · ${r.locked ? '[Computed by EngView rule]' : '[Editable inline]'}`;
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
  // 6. §5 DIMENSIONS QUICK-ACCESS SHORTCUTS (Family-Scoped, Synced w/ Locate & Advanced)
  // ==========================================================================
  function getShortcutSpecsForFamily(p, res) {
    const bt = String((p && p.boxType) || '');
    const out = [];
    if (bt === 'paper-bag' || bt === 'bag-evf93020') {
      if (p.bagShowHoles !== false) {
        out.push({ code: 'PW', key: 'PW', label: 'Top Hem (PW)', dock: 'flaps', val: p.PW ?? 40 });
        out.push({ code: 'bagCR', key: 'bagCR', label: 'Handle Hole R', dock: 'flaps', val: p.bagCR ?? 6 });
        out.push({ code: 'bagDist', key: 'bagDist', label: 'Handle Spacing', dock: 'flaps', val: p.bagDist ?? Math.round((p.A || 240) / 3) });
      }
      out.push({ code: 'PW1', key: 'PW1', label: 'Bottom Fold (PW1)', dock: 'flaps', val: res.PW1 ?? p.PW1 ?? 60 });
      out.push({ code: 'bagGL', key: 'bagGL', label: 'Glue Seam (GL)', dock: 'flaps', val: res.bagGL ?? p.bagGL ?? 20 });
      return out;
    }
    if (['tray-4-glued', 'tray-4-with-lid', 'tray-6-glued', 'tray-6-double-lid', 'sleeve-tray'].includes(bt)) {
      out.push({ code: 'DxT', key: 'DxT', label: '4C/6C Corner Taper', dock: 'corners', val: p.DxT ?? 2 });
      out.push({ code: 'CSW', key: 'CSW', label: 'Cutting Segment Width', dock: 'corners', val: p.CSW ?? (bt === 'tray-6-glued' ? 3 : 4) });
      out.push({ code: 'LH', key: 'LH', label: 'Lid Height (LH)', dock: 'corners', val: res.trayLidH ?? p.LH ?? p.H });
      out.push({ code: 'ALid', key: 'trayLidAllowance', label: 'Lid Clearance', dock: 'corners', val: p.trayLidAllowance ?? Number((2 * (p.d || 0.5)).toFixed(2)) });
      if (bt === 'tray-6-glued' || bt === 'tray-6-double-lid') {
        out.push({ code: 'TPH', key: 'TPH', label: '6C Lid Wall (TPH)', dock: 'corners', val: p.TPHAuto === false && typeof p.TPH === 'number' ? p.TPH : (res.trayTPH ?? p.H) });
        out.push({ code: 'FPH', key: 'trayFPH', label: 'Lid Front Flap', dock: 'corners', val: p.trayFPH ?? 20 });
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
    // Standard folding cartons — every chip jumps directly to its single Primary Owner Panel (no duplicate inputs)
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

  function computePartBoundsForCode(code, computed, params) {
    const b = (computed && computed.bounds) || { minX: 0, maxX: 200, minY: 0, maxY: 160, width: 200, height: 160 };
    const p = params || {};
    const panels = (computed && computed.panels) || [];
    const res = (computed && computed.resolved) || {};
    const A = Number(p.A) || 100;
    const B = Number(p.B) || 60;
    const H = Number(p.H) || 120;
    const GL = Number(res.GL ?? p.GL ?? 15);
    const DFH = Number(res.DFH ?? p.DFH ?? 24);
    const TEH = Number(p.TEH ?? 15);

    if (['GL', 'GLA', 'GLA1', 'GLC', 'bagGL'].includes(code)) {
      const p0 = panels[0];
      const x0 = p0 ? p0.x0 - GL : b.minX;
      const x1 = p0 ? p0.x0 : b.minX + GL;
      return { minX: x0, maxX: x1, minY: 0, maxY: H, width: Math.abs(x1 - x0), height: H };
    }
    if (['DFH', 'DFC', 'Z', 'ZZ', 'PH'].includes(code)) {
      const p1 = panels[1] || { x0: 0, x1: B };
      return { minX: p1.x0, maxX: p1.x1, minY: H, maxY: H + DFH, width: Math.abs(p1.x1 - p1.x0), height: DFH };
    }
    if (['TEH', 'TER', 'TEC', 'LSC'].includes(code)) {
      const p0 = panels[0] || { x0: 0, x1: A };
      return { minX: p0.x0, maxX: p0.x1, minY: H + B, maxY: H + B + TEH, width: Math.abs(p0.x1 - p0.x0), height: TEH };
    }
    if (['SNT', 'Ext', 'EXT', 'CLPA', 'CLFA'].includes(code)) {
      return { minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: Math.min(0, b.maxY), width: b.width, height: Math.max(15, -b.minY) };
    }
    if (['DxT', 'DyT', 'CSW', 'LH', 'ALid', 'FPH', 'TPH'].includes(code)) {
      const cw = Math.max(24, b.width * 0.42);
      const ch = Math.max(24, b.height * 0.36);
      return { minX: b.minX, maxX: b.minX + cw, minY: b.maxY - ch, maxY: b.maxY, width: cw, height: ch };
    }
    if (['PW', 'bagCR', 'bagOS', 'bagDist'].includes(code)) {
      const pw = Math.max(18, Number(p.PW) || 40);
      return { minX: b.minX, maxX: b.maxX, minY: b.maxY - pw - 10, maxY: b.maxY, width: b.width, height: pw + 10 };
    }
    return { minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY, width: b.width, height: b.height };
  }

  function buildOnCanvasPayload(code, label, hit, worldPt) {
    const st = window.__MSCAD_STATE__;
    if (!st || !st.params) return null;
    const p = st.params;
    const res = (st.computed && st.computed.resolved) || {};
    const key = resolveEditableParamKey(code, p);
    const val = key && p[key] !== undefined ? p[key] : res[code];
    const rel = PARAM_PROVENANCE_META[code] || { dependsOn: [], affects: [], tier: key ? 'measured' : 'formula' };
    const bounds = computePartBoundsForCode(code, st.computed, p);

    let angleLabel = '';
    if (['GL', 'GLA', 'GLA1', 'GLC'].includes(code)) angleLabel = `GLA ${fmt(p.GLA ?? 15)}° / GLA1 ${fmt(p.GLA1 ?? 15)}°`;
    else if (['SNT', 'Ext', 'CLPA', 'CLFA'].includes(code)) angleLabel = `Main ${fmt(p.CLPA ?? 87)}° / Side ${fmt(p.CLFA ?? 70)}°`;
    else if (['lidWallH', 'lidWallAngle', 'lidWallCurveR'].includes(code)) angleLabel = `Taper ${fmt(p.lidWallAngle ?? 0)}° · R ${fmt(p.lidWallCurveR ?? 0)} mm`;
    else if (['DxT', 'DyT', 'CSW'].includes(code)) angleLabel = `DxT ${fmt(p.DxT ?? 2)} / Bevel ${fmt(p.CSW ?? 3)} mm`;
    else angleLabel = `90° Orthogonal`;

    let clearanceLabel = '';
    if (['GL', 'GLA', 'GLA1', 'GLC'].includes(code)) clearanceLabel = `GLC = ${fmt(p.GLC ?? p.d)} mm · Marks 65° (3mm inset)`;
    else if (['DFH', 'DFC', 'Z', 'ZZ'].includes(code)) clearanceLabel = `DFC = ${fmt(res.DFC ?? 1.5 * (p.d || 0.5))} mm · Z=7 / ZZ=2`;
    else if (['TEH', 'TER', 'TEC', 'LSC'].includes(code)) clearanceLabel = `TEC = ${fmt(p.TEC ?? p.d)} mm · TER = ${fmt(res.TER ?? p.TER ?? 8)} mm`;
    else clearanceLabel = `d() = ${fmt(p.d)} mm`;

    const eng = window.__MSCAD_ENGINE__;
    const m = (eng && eng.paramMeta && eng.paramMeta[code]) || {};
    const expr = m.defaultExpr || (code === 'DFC' ? '1.5 * d()' : code === 'PH' ? 'B - 1.5' : `${code} = ${fmt(val)}`);

    return {
      code,
      partLabel: label || (hit && hit.title) || code,
      value: val,
      unit: /Angle|GLA|CLPA|CLFA/i.test(code) ? '°' : 'mm',
      expr,
      angleLabel,
      clearanceLabel,
      dependsOn: rel.dependsOn,
      affects: rel.affects,
      tier: hit || key ? rel.tier : 'unbound',
      zoneId: inferZoneForCode(code),
      bounds,
      worldPt: worldPt || { x: (bounds.minX + bounds.maxX) * 0.5, y: (bounds.minY + bounds.maxY) * 0.5 },
      located: true,
    };
  }

  function locateParamOnCanvas(code, label) {
    onCanvasInspect = buildOnCanvasPayload(code, label, null, null);
    renderOnCanvasPartOverlay();
  }

  function renderShortcutZoomControl() {
    if (!shortcutPreviewFocus) {
      if (shortcutZoomCtrlEl) shortcutZoomCtrlEl.style.display = 'none';
      return;
    }
    const st = window.__MSCAD_STATE__;
    if (!st || !st.params) return;
    const p = st.params;
    const res = (st.computed && st.computed.resolved) || {};
    const sp = shortcutPreviewFocus;
    const key = resolveEditableParamKey(sp.code, p);
    const val = key && p[key] !== undefined ? p[key] : res[sp.code];
    const bounds = computePartBoundsForCode(sp.code, st.computed, p);
    sp.bounds = bounds;
    const view = window.__MSCAD_CANVAS__ && window.__MSCAD_CANVAS__.getView ? window.__MSCAD_CANVAS__.getView() : { zoom: 1 };

    if (!shortcutZoomCtrlEl || !document.body.contains(shortcutZoomCtrlEl)) {
      shortcutZoomCtrlEl = document.createElement('div');
      shortcutZoomCtrlEl.id = 'mscad-shortcut-zoom-ctrl';
      shortcutZoomCtrlEl.setAttribute('data-testid', 'preview-shortcut-zoom-ctrl');
      document.body.appendChild(shortcutZoomCtrlEl);
    }
    shortcutZoomCtrlEl.style.display = 'flex';
    shortcutZoomCtrlEl.innerHTML = `
      <span class="mscad-sz-badge">${sp.code}</span>
      <span class="mscad-sz-meta"><strong>${fmt(val)} mm</strong> · Bounds ${fmt(bounds.width, 1)}×${fmt(bounds.height, 1)} mm · Zoom <strong>${fmt(view.zoom, 2)}×</strong></span>
      <button type="button" tabindex="-1" class="mscad-sz-btn" data-sz="out" title="Zoom out">−</button>
      <button type="button" tabindex="-1" class="mscad-sz-btn" data-sz="in" title="Zoom in">+</button>
      <button type="button" tabindex="-1" class="mscad-sz-btn" data-sz="refocus" title="Refocus part bounds">Focus</button>
      <button type="button" tabindex="-1" class="mscad-sz-btn" data-sz="fit" title="Fit whole blank">Fit</button>
      <button type="button" tabindex="-1" class="mscad-sz-btn close" data-sz="close" aria-label="Close preview focus">×</button>
    `;
    shortcutZoomCtrlEl.querySelector('[data-sz="out"]').addEventListener('click', () => {
      window.__MSCAD_CANVAS__ && window.__MSCAD_CANVAS__.zoomOut && window.__MSCAD_CANVAS__.zoomOut();
    });
    shortcutZoomCtrlEl.querySelector('[data-sz="in"]').addEventListener('click', () => {
      window.__MSCAD_CANVAS__ && window.__MSCAD_CANVAS__.zoomIn && window.__MSCAD_CANVAS__.zoomIn();
    });
    shortcutZoomCtrlEl.querySelector('[data-sz="refocus"]').addEventListener('click', () => {
      window.__MSCAD_CANVAS__ && window.__MSCAD_CANVAS__.zoomToBounds && window.__MSCAD_CANVAS__.zoomToBounds(sp.bounds);
    });
    shortcutZoomCtrlEl.querySelector('[data-sz="fit"]').addEventListener('click', () => {
      window.__MSCAD_CANVAS__ && window.__MSCAD_CANVAS__.fit && window.__MSCAD_CANVAS__.fit();
    });
    shortcutZoomCtrlEl.querySelector('[data-sz="close"]').addEventListener('click', () => {
      shortcutPreviewFocus = null;
      renderShortcutZoomControl();
    });
  }

  function focusShortcutInPreview(code, label, key) {
    const st = window.__MSCAD_STATE__;
    if (!st || !st.params) return;
    const bounds = computePartBoundsForCode(code, st.computed, st.params);
    shortcutPreviewFocus = { code, label, key, bounds };
    if (window.__MSCAD_CANVAS__ && typeof window.__MSCAD_CANVAS__.zoomToBounds === 'function') {
      window.__MSCAD_CANVAS__.zoomToBounds(bounds);
    }
    onCanvasInspect = buildOnCanvasPayload(code, label, null, null);
    renderOnCanvasPartOverlay();
    renderShortcutZoomControl();
  }

  // §2 Single-Tab direct input flow: remove secondary side buttons/arrows/Auto/Locate/Adv from Tab order
  function enforceSingleTabFlow() {
    const containers = [
      document.querySelector('[data-testid="dock-panel-column"]'),
      document.getElementById('mscad-dim-shortcuts'),
      document.getElementById('mscad-quick-strip'),
    ];
    for (const root of containers) {
      if (!root) continue;
      // Only skip non-numeric secondary controls inside parameter panels (keep Library search/rows untouched)
      if (root.getAttribute && root.getAttribute('data-active-dock') === 'library') continue;
      const secondary = root.querySelectorAll('button, input[type="checkbox"], a');
      for (const el of secondary) {
        if (el.getAttribute('tabindex') !== '-1') {
          el.setAttribute('tabindex', '-1');
        }
      }
    }
  }

  // ==========================================================================
  // 6B. QUICK PARAMETER JUMP, SINGLE-OWNER PANEL ROUTING & BREADCRUMB
  // ==========================================================================
  function getEngView211016Status(code) {
    const ref = window.__MSCAD_FIXES__ && window.__MSCAD_FIXES__.ENGVIEW_21_10_16_REFERENCE;
    if (!ref) return null;
    const c = String(code || '').trim();
    const unverifiedCodes = new Set(['C90x', 'C90y', 'I90x', 'O90x', 'LC', 'LSCf', 'LPCorr', 'BCDC0x']);
    if (unverifiedCodes.has(c)) return 'UNVERIFIED';
    const verifiedCodes = new Set(['d', 'd()', 'FD', 'fd()', 'GL', 'SW', 'GLC', 'DFC', 'UL', 'Z', 'ZZ', 'CSW']);
    if (verifiedCodes.has(c)) return 'VERIFIED_21_10_16';
    return null;
  }

  function getOwnerForCode(rawCode, boxType) {
    const fixes = window.__MSCAD_FIXES__;
    if (fixes && typeof fixes.resolveOwnerForCode === 'function') {
      const r = fixes.resolveOwnerForCode(rawCode, boxType);
      if (r) return r;
    }
    const labels = (fixes && fixes.OWNER_DOCK_LABELS) || {
      package: 'Main',
      flaps: 'Dust flap',
      tuckend: 'Tuck end',
      glue: 'Glue flap',
      base: 'Base',
      corners: 'Corners',
      addons: 'Add-ons',
      board: 'Board',
    };
    const c = String(rawCode || '').trim();
    const dock = /^d(\(\))?$/i.test(c) ? 'board' : 'package';
    return {
      code: c === 'd()' ? 'd' : c,
      label: c,
      ownerDock: dock,
      ownerLabel: labels[dock] || 'Main',
      subPanel: labels[dock] || 'Main',
      paramKey: c === 'd()' ? 'd' : c,
      matchedAlias: c === 'd()' ? 'd()' : null,
    };
  }

  function getJumpCandidates(query) {
    const st = window.__MSCAD_STATE__;
    const eng = window.__MSCAD_ENGINE__;
    const fixes = window.__MSCAD_FIXES__;
    if (!st || !st.params) return [];
    const bt = String(st.params.boxType || '');
    const q = String(query || '').trim().toLowerCase();
    const evRows = getEngViewRows(st, eng);
    const evByCode = new Map(evRows.map((r) => [r.code.toLowerCase(), r]));
    const owners = (fixes && fixes.PARAM_PRIMARY_OWNER) || {};
    const dockLabels = (fixes && fixes.OWNER_DOCK_LABELS) || {
      package: 'Main',
      flaps: 'Dust flap',
      tuckend: 'Tuck end',
      glue: 'Glue flap',
      base: 'Base',
      corners: 'Corners',
      addons: 'Add-ons',
      board: 'Board',
    };

    const seen = new Set();
    const candidates = [];

    const addCandidate = (code, entry, evRow) => {
      const key = String(code || '').toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);

      const resolved = getOwnerForCode(code, bt);
      const ownerDock = (resolved && resolved.ownerDock) || (entry && entry.ownerDock) || 'package';
      const ownerLabel = dockLabels[ownerDock] || 'Main';
      const aliases = (entry && entry.aliases) || [];
      let matchedAlias = null;
      let score = 0;

      if (!q) {
        // Default fast-access list: core codes first
        const pinned = ['A', 'B', 'H', 'DFH', 'TEH', 'GL', 'SNT', 'CLPA', 'd'];
        const pIdx = pinned.indexOf(code);
        score = pIdx >= 0 ? 1000 - pIdx * 20 : (evRow && evRow.activeOnFamily ? 200 : 50);
      } else {
        const lc = code.toLowerCase();
        const labelLow = String((entry && entry.label) || (evRow && evRow.name) || code).toLowerCase();
        if (lc === q || (code === 'd' && q === 'd()')) {
          score = 1000;
          if (code === 'd' && q === 'd()') matchedAlias = 'd()';
        } else {
          const exactAlias = aliases.find((a) => String(a).toLowerCase() === q);
          if (exactAlias) {
            score = 950;
            matchedAlias = exactAlias;
          } else if (lc.startsWith(q)) {
            score = 800;
          } else {
            const prefAlias = aliases.find((a) => String(a).toLowerCase().startsWith(q));
            if (prefAlias) {
              score = 720;
              matchedAlias = prefAlias;
            } else if (lc.includes(q)) {
              score = 520;
            } else if (labelLow.includes(q) || ownerLabel.toLowerCase().includes(q)) {
              score = 400;
            } else {
              return;
            }
          }
        }
        if (evRow && evRow.activeOnFamily) score += 80;
      }

      const rawVal = evRow ? evRow.value : (entry && entry.paramKey ? st.params[entry.paramKey] : undefined);
      const unit = /angle|gla|clpa|clfa/i.test(code) ? '°' : 'mm';
      const valueText = rawVal !== null && rawVal !== undefined && Number.isFinite(Number(rawVal))
        ? `${fmt(Number(rawVal))} ${unit}`
        : '—';

      const prov = evRow ? evRow.provenance : 'active';
      const provLabel = evRow
        ? (evRow.provenance === 'active'
          ? 'Active'
          : evRow.provenance === 'formula'
            ? 'Formula'
            : evRow.provenance === 'custom'
              ? 'Custom'
              : 'Inactive')
        : 'Active';

      candidates.push({
        code,
        displayCode: code === 'd' ? 'd()' : code,
        label: (entry && entry.label) || (evRow && evRow.name) || code,
        ownerDock,
        ownerLabel,
        subPanel: (entry && entry.subPanel) || ownerLabel,
        provenance: prov,
        provenanceLabel: provLabel,
        engViewStatus: getEngView211016Status(code),
        matchedAlias,
        valueText,
        score,
      });
    };

    for (const [code, entry] of Object.entries(owners)) {
      addCandidate(code, entry, evByCode.get(code.toLowerCase()));
    }
    for (const r of evRows) {
      addCandidate(r.code, owners[r.code] || null, r);
    }

    candidates.sort((a, b) => b.score - a.score || a.code.localeCompare(b.code, 'en', { sensitivity: 'base' }));
    return candidates.slice(0, 14);
  }

  function findVisibleRowForCode(panelCol, canonicalCode, paramKey) {
    if (!panelCol) return null;
    const isVisible = (el) => {
      if (!el) return false;
      if (el.closest('.hidden')) return false;
      const cs = window.getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden';
    };

    // 1. Board thickness d / d()
    if (canonicalCode === 'd' || canonicalCode === 'd()') {
      const thInp = panelCol.querySelector('[data-testid="custom-thickness"]');
      if (thInp && isVisible(thInp)) {
        return { row: thInp.closest('div') || thInp, input: thInp };
      }
    }

    // 2. Direct wS aria-label match ("Param A", "Param DFH", "Param TEH", "Param GL", "Param SNT", etc.)
    const tryCodes = Array.from(new Set([
      canonicalCode,
      paramKey,
      canonicalCode === 'Ext' ? 'EXT' : null,
      canonicalCode === 'CLPA' ? 'AngA' : null,
      canonicalCode === 'CLFA' ? 'AngBL' : null,
      canonicalCode === 'trayLidAllowance' ? 'ALid' : null,
      canonicalCode === 'trayFPH' ? 'FPH' : null,
      canonicalCode === 'bufferWallBW' ? 'BW' : null,
    ].filter(Boolean)));

    for (const c of tryCodes) {
      const inp = panelCol.querySelector(`input[aria-label="Param ${c}"]`);
      if (inp && isVisible(inp)) {
        return { row: inp.closest('div.py-1') || inp.closest('div.flex') || inp.parentElement, input: inp };
      }
    }

    // 3. Scan visible inputs & mono code badges inside the active dock
    const inputs = Array.from(panelCol.querySelectorAll('input[type="number"], select')).filter(isVisible);
    for (const inp of inputs) {
      const aria = String(inp.getAttribute('aria-label') || '');
      const tid = String(inp.getAttribute('data-testid') || '');
      if (tryCodes.some((c) => aria.toLowerCase().includes(c.toLowerCase()) || tid.toLowerCase() === c.toLowerCase())) {
        return { row: inp.closest('div.py-1') || inp.closest('div.flex') || inp.parentElement, input: inp };
      }
    }

    const spans = Array.from(panelCol.querySelectorAll('span.font-mono, label span')).filter(isVisible);
    for (const sp of spans) {
      const txt = String(sp.textContent || '').trim();
      if (tryCodes.some((c) => txt.toLowerCase() === c.toLowerCase())) {
        const row = sp.closest('div.py-1') || sp.closest('label') || sp.closest('div.border') || sp.parentElement;
        const inp = row ? row.querySelector('input:not([type="checkbox"])') : null;
        return { row, input: inp && isVisible(inp) ? inp : null };
      }
    }
    return null;
  }

  function highlightRowInActiveDock(canonicalCode, paramKey, ownerDock, retryAfterExpand = true) {
    const panelCol = document.querySelector('[data-testid="dock-panel-column"]');
    if (!panelCol) return false;

    for (const prev of panelCol.querySelectorAll('[data-param-jump-highlight="true"]')) {
      prev.removeAttribute('data-param-jump-highlight');
      prev.classList.remove('mscad-jump-highlight');
    }

    let found = findVisibleRowForCode(panelCol, canonicalCode, paramKey);

    // If not yet visible, expand any collapsed "Details" sub-panel inside the visible owning dock once
    if (!found && retryAfterExpand) {
      const detailBtns = Array.from(panelCol.querySelectorAll('button')).filter((b) => {
        if (b.closest('.hidden')) return false;
        const t = String(b.textContent || '').trim();
        return t === 'Details' || t === 'Advanced';
      });
      if (detailBtns.length) {
        detailBtns.forEach((b) => b.click());
        window.setTimeout(() => {
          highlightRowInActiveDock(canonicalCode, paramKey, ownerDock, false);
        }, 45);
        return false;
      }
    }

    let targetEl = found ? found.row : null;
    if (!targetEl) {
      // Fallback: highlight the visible owning group card so the user sees the exact owner panel
      const cards = Array.from(panelCol.querySelectorAll(`[data-dock-group="${ownerDock}"], [data-testid="system-panel"] > div, aside > div`))
        .filter((el) => !el.classList.contains('hidden') && !el.closest('.hidden') && el.id !== 'mscad-jump-breadcrumb');
      targetEl = cards[0] || panelCol.querySelector('[data-testid="dock-panel-floating"]');
    }

    if (targetEl) {
      targetEl.setAttribute('data-param-jump-highlight', 'true');
      targetEl.classList.add('mscad-jump-highlight');
      if (typeof targetEl.scrollIntoView === 'function') {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      if (found && found.input && typeof found.input.focus === 'function') {
        found.input.focus({ preventScroll: true });
      }
      if (jumpHighlightTimer) window.clearTimeout(jumpHighlightTimer);
      jumpHighlightTimer = window.setTimeout(() => {
        if (targetEl) targetEl.classList.remove('mscad-jump-highlight');
      }, 2400);
      return true;
    }
    return false;
  }

  function renderJumpBreadcrumb() {
    const st = window.__MSCAD_STATE__;
    const panelCol = document.querySelector('[data-testid="dock-panel-column"]');
    if (!panelCol || !st || !lastJumpState) {
      if (jumpBreadcrumbEl) jumpBreadcrumbEl.classList.remove('open');
      return;
    }
    const host =
      panelCol.querySelector('[data-testid="dock-panel-floating"] > div:last-child') ||
      panelCol.querySelector('aside') ||
      panelCol.querySelector('[data-testid="system-panel"]');
    if (!host) return;

    if (!jumpBreadcrumbEl || !host.contains(jumpBreadcrumbEl)) {
      const existing = document.getElementById('mscad-jump-breadcrumb');
      if (existing) existing.remove();
      jumpBreadcrumbEl = document.createElement('div');
      jumpBreadcrumbEl.id = 'mscad-jump-breadcrumb';
      jumpBreadcrumbEl.setAttribute('data-testid', 'param-jump-breadcrumb');
      host.insertBefore(jumpBreadcrumbEl, host.firstChild);
    }

    if (st.activeDock !== lastJumpState.ownerDock) {
      jumpBreadcrumbEl.classList.remove('open');
      return;
    }

    const j = lastJumpState;
    jumpBreadcrumbEl.classList.add('open');
    jumpBreadcrumbEl.innerHTML = `
      <span class="mscad-jb-trail">
        <span>${j.boxType}</span>
        <span class="mscad-jb-sep">›</span>
        <strong>${j.ownerLabel}</strong>
        <span class="mscad-jb-sep">›</span>
        <span class="mscad-jb-code">${j.canonicalCode === 'd' ? 'd()' : j.canonicalCode}</span>
        <span class="mscad-pj-prov ${j.provenance}">${j.provenanceLabel}</span>
        ${j.engViewStatus === 'UNVERIFIED' ? `<span class="mscad-pj-prov unverified">UNVERIFIED</span>` : ''}
      </span>
      <span class="mscad-jb-actions">
        <button type="button" tabindex="-1" class="mscad-jb-btn" data-jb="locate" title="Locate on 2D canvas">Locate</button>
        <button type="button" tabindex="-1" class="mscad-jb-btn" data-jb="table" title="Open EngView 21.10.16 Parameter Table">Table</button>
        <button type="button" tabindex="-1" class="mscad-jb-btn" data-jb="clear" aria-label="Clear breadcrumb">×</button>
      </span>
    `;
    jumpBreadcrumbEl.querySelector('[data-jb="locate"]').addEventListener('click', () => {
      locateParamOnCanvas(j.canonicalCode, j.label);
    });
    jumpBreadcrumbEl.querySelector('[data-jb="table"]').addEventListener('click', () => {
      evOpen = true;
      evSearch = j.canonicalCode.toLowerCase();
      syncDrawers();
    });
    jumpBreadcrumbEl.querySelector('[data-jb="clear"]').addEventListener('click', () => {
      lastJumpState = null;
      jumpBreadcrumbEl.classList.remove('open');
    });
  }

  function jumpToParameter(rawCode, explicitAlias = null) {
    const st = window.__MSCAD_STATE__;
    const eng = window.__MSCAD_ENGINE__;
    if (!st || !st.params) return null;
    const bt = String(st.params.boxType || '');
    const resolved = getOwnerForCode(rawCode, bt);
    const canonicalCode = resolved ? resolved.code : String(rawCode || '').trim();
    const ownerDock = (resolved && resolved.ownerDock) || 'package';
    const ownerLabel = (resolved && resolved.ownerLabel) || 'Main';
    const evRows = getEngViewRows(st, eng);
    const evRow = evRows.find((r) => r.code.toLowerCase() === canonicalCode.toLowerCase());
    const provenance = evRow ? evRow.provenance : 'active';
    const provenanceLabel = evRow
      ? (evRow.provenance === 'active'
        ? 'Active'
        : evRow.provenance === 'formula'
          ? 'Formula'
          : evRow.provenance === 'custom'
            ? 'Custom'
            : 'Inactive')
      : 'Active';

    lastJumpState = {
      code: String(rawCode || canonicalCode),
      canonicalCode,
      matchedAlias: explicitAlias || (resolved && resolved.matchedAlias) || null,
      ownerDock,
      ownerLabel,
      subPanel: (resolved && resolved.subPanel) || ownerLabel,
      provenance,
      provenanceLabel,
      engViewStatus: getEngView211016Status(canonicalCode),
      label: (resolved && resolved.label) || (evRow && evRow.name) || canonicalCode,
      value: evRow ? evRow.value : (resolved && resolved.paramKey ? st.params[resolved.paramKey] : null),
      boxType: bt,
    };

    if (typeof st.setActiveDock === 'function') {
      st.setActiveDock(ownerDock);
    }

    // Sync Locate immediately on 2D canvas
    locateParamOnCanvas(canonicalCode, lastJumpState.label);

    // After React updates the active dock, render breadcrumb & highlight/focus target row
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        renderJumpBreadcrumb();
        highlightRowInActiveDock(canonicalCode, resolved && resolved.paramKey, ownerDock, true);
        enforceSingleTabFlow();
      }, 45);
    });

    return lastJumpState;
  }

  // Strictly scoped to Main ('package') dock and rendered as read-only Quick Jump Chips (ZERO duplicate inputs across panels!)
  function syncDimensionsShortcuts() {
    const st = window.__MSCAD_STATE__;
    if (!st || !st.params) return;

    // Crucial overlap fix: hide immediately whenever activeDock !== 'package'
    if (st.activeDock !== 'package') {
      if (shortcutsEl) shortcutsEl.style.display = 'none';
      return;
    }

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
      shortcutsEl.setAttribute('data-dock-group', 'package');
      host.appendChild(shortcutsEl);
    }

    if (!specs.length) {
      shortcutsEl.style.display = 'none';
      return;
    }
    shortcutsEl.style.display = '';

    const fixes = window.__MSCAD_FIXES__;
    const dockLabels = (fixes && fixes.OWNER_DOCK_LABELS) || {
      package: 'Main',
      flaps: 'Dust flap',
      tuckend: 'Tuck end',
      glue: 'Glue flap',
      base: 'Base',
      corners: 'Corners',
      addons: 'Add-ons',
      board: 'Board',
    };

    const sig = `${st.params.boxType}:${specs.map((s) => `${s.code}=${fmt(s.val)}`).join(',')}:${st.params.bagShowHoles !== false}`;
    if (shortcutsEl.dataset.sig !== sig) {
      shortcutsEl.dataset.sig = sig;
      shortcutsEl.innerHTML = '';

      const hdr = document.createElement('div');
      hdr.className = 'mscad-sc-hdr';
      hdr.innerHTML = '<span>Quick Jump to Owner Panel</span><span class="mscad-sc-sub">Click to edit · 2× click to focus</span>';
      shortcutsEl.appendChild(hdr);

      const list = document.createElement('div');
      list.className = 'mscad-sc-chips';

      for (const sp of specs) {
        const owner = getOwnerForCode(sp.code, st.params.boxType);
        const ownerDock = (owner && owner.ownerDock) || sp.dock;
        const ownerLabel = dockLabels[ownerDock] || sp.dock;

        const chip = document.createElement('button');
        chip.type = 'button';
        chip.tabIndex = -1;
        chip.className = 'mscad-sc-chip';
        chip.dataset.shortcutCode = sp.code;
        chip.setAttribute('data-testid', `shortcut-row-${sp.code}`);
        chip.title = `Jump to ${sp.code} in ${ownerLabel} panel & Locate on 2D canvas (double-click to zoom)`;

        chip.innerHTML = `
          <span class="mscad-sc-chip-left">
            <span class="mscad-sc-code">${sp.code}</span>
            <span class="mscad-sc-lbl">${sp.label}</span>
          </span>
          <span class="mscad-sc-chip-left">
            <span class="mscad-sc-chip-val">${fmt(sp.val)} mm</span>
            <span class="mscad-sc-chip-owner">${ownerLabel} ▸</span>
          </span>
        `;

        chip.addEventListener('click', () => {
          jumpToParameter(sp.code);
        });
        chip.addEventListener('dblclick', (ev) => {
          ev.stopPropagation();
          focusShortcutInPreview(sp.code, sp.label, sp.key);
        });
        list.appendChild(chip);
      }
      shortcutsEl.appendChild(list);
    }
  }

  // Library transparency section: explicitly document retired/disabled families (never silently broken)
  function syncLibraryRetiredSection() {
    const st = window.__MSCAD_STATE__;
    const eng = window.__MSCAD_ENGINE__;
    if (!st || !eng || typeof eng.getAllCatalog !== 'function') return;

    if (st.activeDock !== 'library') {
      if (libraryDisabledEl && libraryDisabledEl.parentNode) {
        libraryDisabledEl.remove();
      }
      return;
    }

    const libHost =
      document.querySelector('[data-testid="dock-panel-column"][data-active-dock="library"] [data-testid="dock-panel-floating"] > div:last-child') ||
      document.querySelector('[data-testid="dock-panel-column"][data-active-dock="library"] aside');
    if (!libHost) return;

    const disabledItems = eng.getAllCatalog().filter((item) => item && item.disabled);
    if (!disabledItems.length) return;

    if (!libraryDisabledEl || !libHost.contains(libraryDisabledEl)) {
      const existing = document.getElementById('mscad-library-disabled');
      if (existing) existing.remove();
      libraryDisabledEl = document.createElement('details');
      libraryDisabledEl.id = 'mscad-library-disabled';
      libraryDisabledEl.setAttribute('data-testid', 'library-disabled-families');

      const summary = document.createElement('summary');
      summary.textContent = `Retired / Disabled Families (${disabledItems.length}) — gated, handlers kept for saved projects`;
      libraryDisabledEl.appendChild(summary);

      for (const item of disabledItems) {
        const card = document.createElement('div');
        card.className = 'mscad-lib-dis-item';
        card.setAttribute('data-testid', `library-disabled-row-${item.id}`);
        card.innerHTML = `
          <div class="mscad-lib-dis-head">
            <span>${item.label} <code style="font-size:10px;color:#64748b">(${item.id})</code></span>
            <span class="mscad-lib-dis-tag">Disabled</span>
          </div>
          <div class="mscad-lib-dis-reason">${item.disabledReason || 'Explicitly gated off the active shelf.'}</div>
        `;
        libraryDisabledEl.appendChild(card);
      }

      libHost.appendChild(libraryDisabledEl);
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
  // 7b. ORANGE LINE FIX: Score line selector (Crease vs Perforation) on 02212312 & 25050835
  // ==========================================================================
  function syncScoreLineRow() {
    const st = window.__MSCAD_STATE__;
    const strip = document.querySelector('[data-testid="display-strip"]');
    if (!strip || !st || !st.params) return;
    const isScoreFamily = st.params.boxType === '02212312' || st.params.boxType === '25050835';

    if (!isScoreFamily) {
      if (scoreLineRowEl && scoreLineRowEl.parentNode) {
        scoreLineRowEl.parentNode.removeChild(scoreLineRowEl);
      }
      return;
    }

    if (!scoreLineRowEl || !strip.contains(scoreLineRowEl)) {
      scoreLineRowEl = document.createElement('label');
      scoreLineRowEl.id = 'mscadScoreLineRow';
      scoreLineRowEl.className = 'mscad-bag-holes-toggle';
      scoreLineRowEl.setAttribute('data-testid', 'score-line-row');
      scoreLineRowEl.title = 'Edge score line style: Crease (green, default) or Perforation teeth';

      const lbl = document.createElement('span');
      lbl.textContent = 'Score line:';

      const sel = document.createElement('select');
      sel.id = 'mscad-score-line-select';
      sel.setAttribute('data-testid', 'score-line-select');
      sel.style.cssText = 'font-size:11px;border:1px solid #cbd5e1;border-radius:4px;padding:1px 4px;background:#fff;color:#0f172a;';

      const optCrease = document.createElement('option');
      optCrease.value = 'crease';
      optCrease.textContent = 'Crease (green)';
      const optPerf = document.createElement('option');
      optPerf.value = 'perf';
      optPerf.textContent = 'Perforation';
      sel.appendChild(optCrease);
      sel.appendChild(optPerf);

      sel.addEventListener('change', () => {
        const curSt = window.__MSCAD_STATE__;
        if (curSt && curSt.updateParams) {
          curSt.updateParams((prev) => ({ ...prev, scoreLineType: sel.value }));
        }
      });

      scoreLineRowEl.appendChild(lbl);
      scoreLineRowEl.appendChild(sel);
      strip.appendChild(scoreLineRowEl);
    }

    const sel = scoreLineRowEl.querySelector('#mscad-score-line-select');
    if (sel) sel.value = st.params.scoreLineType === 'perf' ? 'perf' : 'crease';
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

  // §8 ON-CANVAS Single-Click Inspection (NO external panel / NO side-by-side summary bar)
  // Renders measurements, angles, W×H, and bound EngView code directly inside the 2D CAD SVG with zoom-progressive LOD detail!
  function renderOnCanvasPartOverlay() {
    const svg =
      (window.__MSCAD_CANVAS__ && typeof window.__MSCAD_CANVAS__.getSvgElement === 'function'
        ? window.__MSCAD_CANVAS__.getSvgElement()
        : null) || document.querySelector('svg[viewBox]');

    const existing = document.getElementById('mscad-oncanvas-inspect');
    if (existing) existing.remove();

    // Ensure no legacy external panel exists
    const legacy = document.getElementById('mscad-part-readout');
    if (legacy) legacy.remove();

    if (!onCanvasInspect || !svg) return;

    const r = onCanvasInspect;
    const view = (window.__MSCAD_CANVAS__ && window.__MSCAD_CANVAS__.getView && window.__MSCAD_CANVAS__.getView()) || {
      zoom: 1,
      viewBox: { xt: 0, St: 0, yt: 500, bt: 400 },
    };
    const zoom = Number(view.zoom) || 1;
    const rc = svg.getBoundingClientRect();
    const vb = view.viewBox || { yt: 500, bt: 400 };
    const wt = rc.width > 0 ? Math.max(0.08, Math.min(2.8, vb.yt / rc.width)) : 0.6;

    // Progressive zoom LOD tier:
    // LOD 1 (zoom < 1.8): Code + value + part W×H + primary angle
    // LOD 2 (1.8 <= zoom < 3.0): + clearances & binding tier
    // LOD 3 (zoom >= 3.0): + EngView formula, Depends on / Affects, & double-click hint
    const lod = zoom >= 3.0 ? 3 : zoom >= 1.8 ? 2 : 1;

    const NS = 'http://www.w3.org/2000/svg';
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('id', 'mscad-oncanvas-inspect');
    g.setAttribute('data-testid', 'oncanvas-part-overlay');
    g.setAttribute('data-lod', String(lod));
    g.setAttribute('data-code', r.code);
    g.setAttribute('class', 'pointer-events-none');

    const b = r.bounds || { minX: r.worldPt.x - 20, maxX: r.worldPt.x + 20, minY: r.worldPt.y - 15, maxY: r.worldPt.y + 15, width: 40, height: 30 };
    const sx = b.minX;
    const sy = -b.maxY;
    const sw = Math.max(6, b.maxX - b.minX);
    const sh = Math.max(6, b.maxY - b.minY);
    const cx = sx + sw * 0.5;
    const cy = sy + sh * 0.5;

    const mk = (tag, attrs, text) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      if (text !== undefined) el.textContent = text;
      return el;
    };

    // 1. Highlighted part geometry frame directly on the blank
    g.appendChild(
      mk('rect', {
        x: sx.toFixed(2),
        y: sy.toFixed(2),
        width: sw.toFixed(2),
        height: sh.toFixed(2),
        fill: 'rgba(14, 165, 233, 0.11)',
        stroke: '#0284c7',
        'stroke-width': (1.6 * wt).toFixed(3),
        'stroke-dasharray': `${(5 * wt).toFixed(2)} ${(3 * wt).toFixed(2)}`,
      })
    );

    // 2. Inline width & height witness ticks on the part edges
    g.appendChild(
      mk('line', {
        x1: sx.toFixed(2),
        y1: (sy - 5 * wt).toFixed(2),
        x2: (sx + sw).toFixed(2),
        y2: (sy - 5 * wt).toFixed(2),
        stroke: '#0369a1',
        'stroke-width': (1.0 * wt).toFixed(3),
      })
    );
    g.appendChild(
      mk('line', {
        x1: (sx + sw + 5 * wt).toFixed(2),
        y1: sy.toFixed(2),
        x2: (sx + sw + 5 * wt).toFixed(2),
        y2: (sy + sh).toFixed(2),
        stroke: '#0369a1',
        'stroke-width': (1.0 * wt).toFixed(3),
      })
    );

    // 3. Progressive callout lines anchored directly at part center
    const lines = [
      `${r.code} = ${fmt(r.value)} ${r.unit || 'mm'} · ${r.partLabel}`,
      `${fmt(b.width, 1)} × ${fmt(b.height, 1)} mm · ${r.angleLabel || '90°'}`,
    ];
    if (lod >= 2) {
      lines.push(`${r.clearanceLabel || ''} · [${String(r.tier || 'measured').toUpperCase()}]`);
    }
    if (lod >= 3) {
      const deps = r.dependsOn && r.dependsOn.length ? r.dependsOn.join(', ') : 'Independent';
      const affs = r.affects && r.affects.length ? r.affects.slice(0, 3).join(', ') : 'Local geometry';
      lines.push(`Formula: ${r.expr} · Dep: ${deps}`);
      lines.push(`Affects: ${affs} · Double-click to edit`);
    }

    const fontSize = 9.5 * wt;
    const lineH = 12.5 * wt;
    const maxChars = Math.max(...lines.map((l) => l.length));
    const boxW = Math.max(120 * wt, maxChars * 5.6 * wt + 16 * wt);
    const boxH = lines.length * lineH + 10 * wt;
    const bx = cx - boxW * 0.5;
    const by = sy - boxH - 10 * wt;

    // Leader line from callout pill to part top-center
    g.appendChild(
      mk('line', {
        x1: cx.toFixed(2),
        y1: (by + boxH).toFixed(2),
        x2: cx.toFixed(2),
        y2: sy.toFixed(2),
        stroke: '#0284c7',
        'stroke-width': (1.1 * wt).toFixed(3),
      })
    );
    g.appendChild(
      mk('circle', {
        cx: cx.toFixed(2),
        cy: sy.toFixed(2),
        r: (2.8 * wt).toFixed(3),
        fill: '#0284c7',
        stroke: '#ffffff',
        'stroke-width': (1 * wt).toFixed(3),
      })
    );

    // Callout container inside SVG
    g.appendChild(
      mk('rect', {
        x: bx.toFixed(2),
        y: by.toFixed(2),
        width: boxW.toFixed(2),
        height: boxH.toFixed(2),
        rx: (4 * wt).toFixed(2),
        fill: 'rgba(15, 23, 42, 0.92)',
        stroke: '#38bdf8',
        'stroke-width': (1.1 * wt).toFixed(3),
      })
    );

    lines.forEach((txt, idx) => {
      g.appendChild(
        mk(
          'text',
          {
            x: (bx + 8 * wt).toFixed(2),
            y: (by + (idx + 1) * lineH + 1 * wt).toFixed(2),
            fill: idx === 0 ? '#38bdf8' : idx === 1 ? '#f8fafc' : '#cbd5e1',
            'font-size': (idx === 0 ? fontSize * 1.04 : fontSize * 0.92).toFixed(3),
            'font-family': 'JetBrains Mono, ui-monospace, monospace',
            'font-weight': idx === 0 ? '700' : '500',
          },
          txt
        )
      );
    });

    svg.appendChild(g);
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
    onCanvasInspect = buildOnCanvasPayload(code, (hit && hit.title) || spec.title, hit, d.worldPt);
    renderOnCanvasPartOverlay();
  });

  window.addEventListener('mscad:canvas-view', () => {
    if (onCanvasInspect) renderOnCanvasPartOverlay();
    if (shortcutPreviewFocus) renderShortcutZoomControl();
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
    openParametersDrawer: () => { evOpen = true; syncDrawers(); },
    closeParametersDrawer: () => { evOpen = false; syncDrawers(); },
    openPartInspector: (zoneId, x, y) => openFloatingInspector(zoneId, x, y),
    focusShortcutInPreview,
    jumpToParameter,
    getLastJumpBreadcrumb: () => lastJumpState,
    getOwnerForCode,
    getJumpCandidates,
    getOnCanvasInspect: () => onCanvasInspect,
    getEngViewRows: () => getEngViewRows(window.__MSCAD_STATE__, window.__MSCAD_ENGINE__),
  };

  function syncDrawers() {
    syncEvDrawer();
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
    renderJumpBreadcrumb();
    syncLibraryRetiredSection();
    syncBagHolesToggle();
    syncScoreLineRow();
    enforceSingleTabFlow();
    if (evOpen) syncEvDrawer();
    if (onCanvasInspect) {
      onCanvasInspect = buildOnCanvasPayload(onCanvasInspect.code, onCanvasInspect.partLabel, null, onCanvasInspect.worldPt);
      renderOnCanvasPartOverlay();
    }
    if (shortcutPreviewFocus) {
      renderShortcutZoomControl();
    }
    if (floatingInspector && (!inspectorEl || !inspectorEl.querySelector('input:focus'))) {
      renderFloatingInspector();
    }
  }

  window.addEventListener('mscad:state', syncUI);
  document.addEventListener('focusin', enforceSingleTabFlow);
  window.addEventListener('keydown', (ev) => {
    // Quick Parameter Jump shortcut: Ctrl+K / Cmd+K or '/' outside editable fields
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      if (jumpInputEl) {
        ev.preventDefault();
        jumpInputEl.focus();
        jumpInputEl.select();
      }
      return;
    }
    if (ev.key === '/' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && jumpInputEl) {
        ev.preventDefault();
        jumpInputEl.focus();
      }
      return;
    }
    if (ev.key === 'Escape') {
      if (jumpResultsEl && jumpResultsEl.classList.contains('open')) {
        jumpResultsEl.classList.remove('open');
      } else if (floatingInspector) {
        floatingInspector = null;
        renderFloatingInspector();
      } else if (shortcutPreviewFocus) {
        shortcutPreviewFocus = null;
        renderShortcutZoomControl();
      } else if (onCanvasInspect) {
        onCanvasInspect = null;
        renderOnCanvasPartOverlay();
      } else if (pendingMaterialSwitch) {
        pendingMaterialSwitch = null;
        syncSafetyBar();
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
