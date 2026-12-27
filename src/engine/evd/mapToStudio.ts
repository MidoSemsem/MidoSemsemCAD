/**
 * From an identified library record to an editable Studio type.
 *
 * The identification says which published template the file is. This says whether we can build that design, and with
 * what numbers. Two answers only, and the page must say which one it got:
 *
 *   buildable   we have a builder for this design, here are its parameters taken from the file's own table
 *   no-builder  we can read the dimensions, we cannot build the model; the type is named, not faked
 *
 * Reading the file's table is not a straight copy, and the reasons are recorded in `notes` rather than hidden:
 *
 * 1. The table repeats names. A file's parameter list is dumped per component, so `L` appears four times with different
 *    meanings (the face, the side's expression, a zero). The first occurrence in the main table is the one that counts.
 * 2. A dimension is sometimes carried under another parameter's name: on the raised-back file the side is written
 *    `L = W` and the raised back is written `PH = FH`. So a dimension is found by its expression when the name is not
 *    the one we expect, never by position.
 * 3. Our fields have our names. FH becomes raisedBackGussetLength, TPH raisedBackLipWidth, CSW raisedBackChamferWidth.
 * 4. Derived values are not copied: H1, PH, PH1 and the layer sums are what our builder computes from H, d and LSC, so
 *    copying them in would give two sources for one number.
 */
import type { IndexRecord } from './templateIndex';

export interface FileParamValue {
  name: string;
  formula: string;
  value: number | null;
}

export interface Mapping {
  /** The Studio type this record is built as, or null when we have no builder for it. */
  boxType: string | null;
  /** Our field values, ready for computeDieLine. */
  params: Record<string, number | string | boolean>;
  /** What the mapping had to do that was not a straight copy, one line each. */
  notes: string[];
  /** Dimensions read from the file, for the refusal path where there is no model to build. */
  dimensions: { L: number | null; W: number | null; H: number | null };
}

/** Which Studio builder reproduces which published design. Only designs we have actually built belong here. */
export const BUILDERS: Record<string, string> = {
  EVF41041: 'raised-back-tray',
};

const firstByName = (params: FileParamValue[], name: string) => params.find((p) => p.name.toUpperCase() === name.toUpperCase()) ?? null;
/** The first parameter whose expression is this name, for a dimension carried under another parameter's name. */
const firstByExpr = (params: FileParamValue[], name: string) => params.find((p) => p.formula.replace(/\s+/g, '').toUpperCase() === name.toUpperCase()) ?? null;
const num = (p: FileParamValue | null): number | null => (p && typeof p.value === 'number' && Number.isFinite(p.value) && p.value !== 0 ? p.value : null);

export function mapToStudio(code: string, params: FileParamValue[]): Mapping {
  const notes: string[] = [];
  const boxType = BUILDERS[code] ?? null;

  // L is the face; W is the side, which this file carries as a parameter named L whose expression is W.
  const lParam = firstByName(params, 'L');
  const L = num(lParam);
  const wDirect = firstByName(params, 'W');
  const wByExpr = firstByExpr(params, 'W');
  const W = num(wDirect) ?? num(wByExpr);
  if (!wDirect && wByExpr) notes.push(`the side is carried as "${wByExpr.name} = ${wByExpr.formula}" rather than as W, so it was found by its expression`);
  const H = num(firstByName(params, 'H'));

  if (!boxType) {
    return { boxType: null, params: {}, notes: [`no Studio builder for ${code} yet`], dimensions: { L, W, H } };
  }

/**
 * A VALUE THAT CAME OUT OF A FILE IS CUSTOMIZED, NOT DERIVED (main, 2026-12-21, his model).
 *
 * When an EVD's number lands in a field that also has an auto formula, the field must show Customized with Auto off, so
 * the drawing uses the file's number and not our formula's. Pressing Auto in the panel switches the flag back on and the
 * engine derives the number again for the family in use. Anything the file did not carry is left alone: a field we
 * derived is still ours to derive.
 */
const AUTO_FLAG_FOR: Record<string, string> = {
  PH: 'PHAuto',
  TER: 'TERAuto',
  DFC: 'DFCAuto',
  DFH: 'DFHAuto',
  TTH: 'tuckLockHeightAuto',
  SLL: 'SLLAuto',
  Ext: 'ExtAuto',
  trayDxFB2: 'trayDxFB2Auto',
  trayFPH: 'trayFPHAuto',
  rscFlap: 'rscFlapAuto',
  rscSlotGap: 'rscSlotGapAuto',
  basicFlapStep: 'basicFlapStepAuto',
  trayLidAllowance: 'trayLidAllowanceAuto',
  trayLidHeight: 'trayLidHeightAuto',
  trayMailerFlapLen: 'trayMailerFlapAuto',
  trayMailerSideFlapW: 'trayMailerSideFlapAuto',
  trayMailerClosingFlapH: 'trayMailerClosingFlapAuto',
  trayBaseOverhang: 'trayBaseOverhangAuto',
  carryHandleTopH: 'carryHandleHeightAuto',
  carryHandleGableH: 'carryHandleGableAuto',
  snapTongueWidth: 'snapTongueWidthAuto',
  snapHookDrop: 'snapHookDropAuto',
  snap45Corners: 'snap45CornersAuto',
  snap45Size: 'snap45SizeAuto',
  trayDoubleCrease: 'trayDoubleCreaseAuto',
  bagPW1: 'bagPW1Auto',
  bagGL: 'bagGLAuto',
  bagDist: 'bagDistAuto',
};
function customized(out: Record<string, number | string | boolean>, notes: string[]): Record<string, number | string | boolean> {
  const switched: string[] = [];
  for (const key of Object.keys(out)) {
    const flag = AUTO_FLAG_FOR[key];
    if (flag && out[flag] === undefined) {
      out[flag] = false;
      switched.push(flag);
    }
  }
  if (switched.length > 0) {
    notes.push(
      `the file's values are Customized, so ${switched.join(', ')} ${switched.length === 1 ? 'is' : 'are'} off - the drawing uses the file's number, and Auto in the panel restores our formula for the family in use`
    );
  }
  return out;
}

  if (boxType === 'raised-back-tray') {
    const out: Record<string, number | string | boolean> = { boxType };
    if (L !== null) out.A = L;
    if (W !== null) out.B = W;
    if (H !== null) out.H = H;
    const d = num(firstByName(params, 'd'));
    if (d !== null) out.d = d;

    const fh = num(firstByName(params, 'FH')) ?? num(firstByExpr(params, 'FH'));
    if (fh !== null) {
      out.raisedBackGussetLength = fh;
      const carrier = firstByName(params, 'FH') ? 'FH' : firstByExpr(params, 'FH')?.name;
      notes.push(`the raised back is carried as "${carrier} = FH" and becomes our raisedBackGussetLength ${fh}`);
    }
    const tph = num(firstByName(params, 'TPH'));
    if (tph !== null) { out.raisedBackLipWidth = tph; notes.push(`TPH ${tph} becomes our raisedBackLipWidth`); }
    const dxT2 = num(firstByName(params, 'DxT2'));
    if (dxT2 !== null) { out.raisedBackDxT2 = dxT2; notes.push(`DxT2 ${dxT2} becomes our raisedBackDxT2`); }
    const dyT2 = num(firstByName(params, 'DyT2'));
    if (dyT2 !== null) { out.raisedBackDyT2 = dyT2; notes.push(`DyT2 ${dyT2} becomes our raisedBackDyT2`); }
    const csw = num(firstByName(params, 'CSW'));
    if (csw !== null) { out.raisedBackChamferWidth = csw; notes.push(`CSW ${csw} becomes our raisedBackChamferWidth`); }

    notes.push('H1, PH, PH1 and the layer sums are not copied: our builder derives them from H, d and LSC, and two sources for one number is how a model stops agreeing with itself');
    const repeated = params.length - new Set(params.map((p) => p.name.toUpperCase())).size;
    if (repeated > 0) notes.push(`the file's table repeats ${repeated} parameter names across its components; the first occurrence in the main table is the one used, never a later one by position`);
    return { boxType, params: customized(out, notes), notes, dimensions: { L, W, H } };
  }

  return { boxType: null, params: {}, notes: [`${boxType} has no mapping written yet`], dimensions: { L, W, H } };
}
