#!/usr/bin/env node
/**
 * Compiles the 25 MB EngView Standards Library CSV (87,884 parameter rows across 2,673 designs)
 * into a compact, string-interned JSON database at public/data/engview-library-params.json.
 */
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const CSV_PATH = path.join(ROOT, 'public', 'assets', 'aistudio', 'library-site-parameters_c04b0f62.csv');
const OUT_DIR = path.join(ROOT, 'public', 'data');
const OUT_PATH = path.join(OUT_DIR, 'engview-library-params.json');

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQ = false;
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
  }
  out.push(cur);
  return out;
}

function makeInterner() {
  const map = new Map();
  const list = [];
  return {
    intern(s) {
      const k = s || '';
      let idx = map.get(k);
      if (idx === undefined) {
        idx = list.length;
        map.set(k, idx);
        list.push(k);
      }
      return idx;
    },
    list,
  };
}

const raw = fs.readFileSync(CSV_PATH, 'utf8');
const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);

const families = makeInterner();
const groups = makeInterner();
const units = makeInterner();
const descs = makeInterner();

const designs = {};
let totalRows = 0;
let formulaRows = 0;
let boundedRows = 0;

for (let i = 1; i < lines.length; i++) {
  const cols = parseCsvLine(lines[i]);
  if (cols.length < 11) continue;
  const [family, code, designName, group, param, expr, valStr, minStr, maxStr, unit, desc] = cols;
  if (!code || !param) continue;

  let entry = designs[code];
  if (!entry) {
    entry = {
      f: families.intern(family),
      n: designName,
      p: [],
    };
    designs[code] = entry;
  }

  const val = valStr !== '' && Number.isFinite(Number(valStr)) ? Number(valStr) : null;
  const minV = minStr !== '' && Number.isFinite(Number(minStr)) ? Number(minStr) : null;
  const maxV = maxStr !== '' && Number.isFinite(Number(maxStr)) ? Number(maxStr) : null;

  if (expr && expr.trim() && Number.isNaN(Number(expr))) formulaRows++;
  if (minV !== null || maxV !== null) boundedRows++;
  totalRows++;

  // Compact tuple: [name, expr, value, min, max, groupIdx, unitIdx, descIdx]
  entry.p.push([
    param,
    expr,
    val,
    minV,
    maxV,
    groups.intern(group),
    units.intern(unit),
    descs.intern(desc),
  ]);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const payload = {
  version: 1,
  stats: {
    designCount: Object.keys(designs).length,
    familyCount: families.list.length,
    totalRows,
    formulaRows,
    boundedRows,
  },
  families: families.list,
  groups: groups.list,
  units: units.list,
  descs: descs.list,
  designs,
};

fs.writeFileSync(OUT_PATH, JSON.stringify(payload));
const outSize = fs.statSync(OUT_PATH).size;
console.log(
  `Saved ${OUT_PATH}: ${payload.stats.designCount} designs, ${payload.stats.familyCount} families, ` +
    `${totalRows} rows (${formulaRows} formulas, ${boundedRows} with min/max) -> ${(outSize / 1024 / 1024).toFixed(2)} MB`
);
