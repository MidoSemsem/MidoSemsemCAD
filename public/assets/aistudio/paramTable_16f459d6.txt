/**
 * The parameter table, modelled on EngView's (Mido, Dec 10: "we work exactly like the EngView parameter table").
 *
 * One table per box type. One row per parameter. Columns, in his order:
 *   Name | Group | Expression | Value | Min | Max
 *
 * Three properties of his table this file is built to keep, because they are what the model is:
 *   1. Expression and Value are different columns. The Expression is what the operator writes (a number or a
 *      formula over other rows); the Value is what it resolves to. Both are on screen.
 *   2. Row order is the order he reads, not a dependency rule. His tables happen to be written so a formula only
 *      names rows above it, but that is his habit, not a property of the model: a Min or Max may name any row, and
 *      his raised-back table's FH Max is W/2 where W is above only by coincidence. Resolution therefore does not
 *      depend on where a row sits. Group is a column with a value per row, not a heading.
 *   3. "No bound" is a displayed state on each side. A row with no min and no max is normal: in his buffer-wall
 *      table sixteen rows of seventeen say "No bound" in both columns and one row carries both sides.
 *
 * A formula exists twice here: as text for the screen and as a function for the engine. That duplication is the
 * price of showing the formula, and `tools/checks/paramTable.check.ts` evaluates the text and compares it with the
 * function for every row, so the two cannot drift silently.
 */

import { B1402_608, B1402_612 } from './bufferWallProfiles';

export type TableSource = 'G' | 'M' | 'C' | 'E';

/** The profile the drawing uses for this family. Both buffer-wall models share P; their lips differ. */
const profileOf = (p: any) => (String(p.boxType) === 'top-b140200d' ? B1402_612 : B1402_608);

/** A cell in the Expression, Min or Max column: what is written, and how the engine gets its number. */
export interface TableExpr {
  /** What the operator sees. A formula (`H+d()`) or a number as typed (`300`). */
  text: (p: any) => string;
  /** What the engine uses. Must agree with the text; the check enforces it. */
  fn: (p: any) => number;
}

export interface TableRow {
  code: string;
  name?: string;
  group: string;
  /**
   * What the number is. Rows are not all lengths: his variant table carries WFA2, a flap angle in degrees with a
   * maximum of 90, so the unit travels with the row and every cell of it (value, Min, Max) shares it.
   */
  unit?: 'mm' | 'deg' | 'flag';
  expr: TableExpr;
  min?: TableExpr;
  max?: TableExpr;
  source?: TableSource;
  why?: string;
  /** Our engine's own value for the same quantity, where the two can be compared directly. */
  ours?: (p: any) => number;
  oursNote?: string;
}

export interface ResolvedCell {
  text: string;
  value: number;
}

export interface ResolvedRow {
  code: string;
  name: string;
  group: string;
  unit: 'mm' | 'deg' | 'flag';
  expression: string;
  value: number;
  min: ResolvedCell | null;
  max: ResolvedCell | null;
  source?: TableSource;
  why?: string;
}

const literal = (key: string, label?: string): TableExpr => ({
  text: (p) => String(p[key]),
  fn: (p) => Number(p[key]),
});

/**
 * A typed row: the cell shows the number the box holds, so a typed value and the table cannot disagree.
 * The code is carried so a missing value shows as the row's own name, never as "NaN": a cell reading NaN is a
 * cell someone can type over, and then the box is built on a number nobody chose (Mido, Dec 10).
 */
const typedRow = (code: string, read: (p: any) => number): TableExpr => ({
  text: (p) => { const v = read(p); return Number.isFinite(v) ? String(v) : code; },
  fn: read,
});


/** `H+d()`, `BW-UL*LSC-d()/2`, `LSCf(d())`, `300`, `Yes`. */
const formula = (text: string, fn: (p: any) => number): TableExpr => ({ text: () => text, fn });

// --------------------------------------------------------------------------------------------- expression evaluator
// Small on purpose: numbers, row names, + - * /, parentheses, and the two library functions his table uses.
// Anything it cannot parse throws rather than guessing, so a formula that drifts from the engine is caught here.
const TOKEN = /\d+(?:\.\d+)?|[A-Za-z_][A-Za-z0-9_]*|\+|-|\*|\/|\(|\)|,/g;

export function evalExpression(
  text: string,
  symbols: Record<string, number>,
  fns: Record<string, (args: number[]) => number>
): number {
  const src = text.trim();
  if (/^yes$/i.test(src)) return 1;
  if (/^no$/i.test(src)) return 0;
  const tokens = src.match(TOKEN) ?? [];
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];
  const fail = (why: string): never => {
    throw new Error(`cannot evaluate "${text}": ${why} at token ${i} (${tokens[i] ?? 'end'})`);
  };
  const atom = (): number => {
    const t = next();
    if (t === undefined) fail('unexpected end');
    if (t === '(') {
      const v = sum();
      if (next() !== ')') fail('missing )');
      return v;
    }
    if (t === '-') return -atom();
    if (/^\d/.test(t)) return Number(t);
    if (/^[A-Za-z_]/.test(t)) {
      if (peek() === '(') {
        next();
        const args: number[] = [];
        if (peek() !== ')') {
          for (;;) {
            args.push(sum());
            if (peek() === ',') { next(); continue; }
            break;
          }
        }
        if (next() !== ')') fail('missing ) after arguments');
        const f = fns[t];
        if (!f) fail(`unknown function ${t}`);
        return f(args);
      }
      if (!(t in symbols)) fail(`unknown name ${t}`);
      return symbols[t];
    }
    return fail(`unexpected ${t}`);
  };
  const product = (): number => {
    let v = atom();
    for (;;) {
      const t = peek();
      if (t === '*') { next(); v *= atom(); continue; }
      if (t === '/') { next(); v /= atom(); continue; }
      return v;
    }
  };
  const sum = (): number => {
    let v = product();
    for (;;) {
      const t = peek();
      if (t === '+') { next(); v += product(); continue; }
      if (t === '-') { next(); v -= product(); continue; }
      return v;
    }
  };
  const out = sum();
  if (i !== tokens.length) fail('trailing input');
  return out;
}

/** Library functions his expressions use. `d()` is board thickness; `LSCf(d())` is the layer score. */
export function tableFunctions(p: any): Record<string, (args: number[]) => number> {
  return {
    d: () => Number(p.d ?? 0),
    // His layer-score function of the board thickness. In this family the layer score equals d, and our LSC
    // parameter holds the same number; we have not established the general rule, so it reads our stored LSC.
    LSCf: () => Number(p.LSC ?? p.d ?? 0),
    // ELEMENTARY ARITHMETIC THE TABLE ALREADY USES (main, 2026-12-23: "the evaluator should be able to read the table, not
    // the table be rewritten to suit the evaluator"). min(A,B) is in one of our own bound expressions; adding it here means
    // the text stays as written instead of being flattened to a number nobody can check.
    min: (a) => Math.min(...a),
    max: (a) => Math.max(...a),
    // `band` is the buffer band P x H, not a free symbol: P is the profile's fold-over panel as a fraction of H, 0.49 in
    // both B14.02.00.00 profiles, measured off the library flat to +-0.7 mm (bufferWallProfiles.ts). Written as a function
    // so the family's own profile decides it, and so the expression in the table can name it.
    band: () => profileOf(p).P * Number(p.H ?? 0),
  };
}

/**
 * Resolve every row. Two passes, and neither of them cares where a row sits.
 *
 * Pass one resolves every value, so the symbol table is complete before any bound is read. Pass two resolves the
 * cells. A bound may name a row below it: his raised-back table bounds W by L and FH by W/2, and if his next table
 * writes the bound above the row it names, nothing here changes.
 */
export function resolveTable(rows: TableRow[], p: any): ResolvedRow[] {
  const values: Record<string, number> = {};
  for (const row of rows) values[row.code] = row.expr.fn(p);
  const cell = (e: TableExpr): ResolvedCell => ({ text: e.text(p), value: e.fn(p) });
  return rows.map((row) => ({
    code: row.code,
    name: row.name ?? row.code,
    group: row.group,
    unit: row.unit ?? 'mm',
    expression: row.expr.text(p),
    value: values[row.code],
    min: row.min ? cell(row.min) : null,
    max: row.max ? cell(row.max) : null,
    source: row.source,
    why: row.why,
  }));
}

/** The symbol table a row's text is evaluated against: every row's value, whatever the row order. */
export function tableSymbols(resolved: ResolvedRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of resolved) out[r.code] = r.value;
  return out;
}

/** "No bound" is a state, not an empty cell. */
export const NO_BOUND = 'No bound';

/**
 * Whether a value sits outside one of its bounds. A value EQUAL to its bound is normal, not a violation: his FR row
 * is `H` with `Max H`, so the default sits exactly on the ceiling and the table has to accept that. Only strictly
 * outside counts, and the tolerance is the same one the build gate uses.
 */
export function isOutside(value: number, cell: ResolvedCell | null, which: 'min' | 'max'): boolean {
  if (!cell) return false;
  return which === 'min' ? value < cell.value - 1e-9 : value > cell.value + 1e-9;
}

// ------------------------------------------------------------------------------- buffer-wall table (B14.02.00.00)
// The pilot: his own table for this family at A 300 B 200 H 30, row for row, including the one bound it carries.
// Rows with an `ours` entry are the ones where our engine already holds the same quantity, so the two can be
// compared; the check prints the difference instead of hiding it.
export const B1402_TABLE: TableRow[] = [
  { code: 'A', group: 'Main', expr: literal('A'), ours: (p) => p.A },
  { code: 'B', group: 'Main', expr: literal('B'), ours: (p) => p.B },
  { code: 'H', group: 'Main', expr: literal('H'), ours: (p) => p.H },
  {
    code: 'H1',
    group: 'Main',
    expr: formula('H+d()', (p) => p.H + p.d),
    ours: (p) => p.H + p.d,
    oursNote: 'our fold model uses H at the wall and adds the board thickness at the fold, the same quantity',
  },
  { code: 'UL', group: 'Main', expr: formula('Yes', () => 1) },
  { code: 'LSC', group: 'Layers', expr: formula('LSCf(d())', (p) => Number(p.LSC ?? p.d)) },
  {
    code: 'FH',
    group: 'Flap',
    expr: formula('H1+UL*LSC', (p) => p.H + p.d + 1 * Number(p.LSC ?? p.d)),
  },
  { code: 'BAng', group: 'Flap', expr: formula('75', () => 75) },
  {
    code: 'BW',
    group: 'Buffer Wall',
    expr: formula('15', () => 15),
    // Our buffer band is the fold-over panel P of the profile, a fraction of H, not a typed width.
    ours: (p) => (typeof p.bufferWallBW === 'number' && p.bufferWallBW > 0 ? p.bufferWallBW : profileOf(p).P * p.H),
    oursNote: 'typed BW since Dec 10; absent means the profile ratio 0.49 x H, which is what older projects carry',
  },
  {
    code: 'DxTB1',
    group: 'Buffer Wall',
    expr: formula('BW+d()', (p) => 15 + p.d),
    ours: (p) => (typeof p.bufferWallBW === 'number' && p.bufferWallBW > 0 ? p.bufferWallBW : profileOf(p).P * p.H) + p.d,
    oursNote: 'the same plus one board thickness, on our own band',
  },
  { code: 'PH', group: 'Panel', expr: formula('H-d()', (p) => p.H - p.d) },
  { code: 'PH1', group: 'Panel', expr: formula('H1-d()', (p) => p.H + p.d - p.d) },
  {
    code: 'DxPI',
    group: 'Panel',
    expr: formula('0', () => 0),
    min: formula('0', () => 0),
    // BW is this table's own row, and its value is the drawing's buffer band (typed bufferWallBW, else the profile
    // ratio) - not the literal 15 that his expression text happens to start from. Written as 15 - d this bound came
    // out one board thickness below BW - d: at d 0.5 it read 14.5 where BW - d is 15.0, a disagreement of exactly one
    // caliper between two rows of the same table. It reads the BW row now.
    // BW is HIS row, 15 mm, not our fold-over fraction of H (2026-12-17: the CSV said 13.5, we computed 13.2, and the whole
    // difference was BW 15 against P*H = 14.7). A typed bufferWallBW still wins, then his 15, and the fold-over fraction is
    // the last resort for a family whose table carries no BW.
    max: formula('BW-d()', (p) => (typeof (p as any).bufferWallBW === 'number' && (p as any).bufferWallBW > 0 ? (p as any).bufferWallBW : 15) - p.d),
    source: 'G',
    why: 'the panel inset cannot be wider than the buffer band less one board thickness, or it eats the fold. HIS ROW, NOT ENFORCED HERE: DxPI is one of the parameters his table publishes and our engine does not carry (see sharedContext: DxPI, DC and O90Y), so this bound is a document of his rule, not a limit the drawing can be refused by',
  },
  { code: 'DyPI', group: 'Panel', expr: formula('DxPI', () => 0) },
  { code: 'TW', group: 'Tongue', expr: formula('BW-UL*LSC-d()/2', (p) => 15 - 1 * Number(p.LSC ?? p.d) - p.d / 2) },
  {
    code: 'TPH',
    group: 'Trapezium',
    expr: formula('10', () => 10),
    ours: (p) => (typeof p.bufferLipHeight === 'number' && p.bufferLipHeight > 0 ? p.bufferLipHeight : profileOf(p).L * p.H),
    oursNote: 'typed TPH since Dec 10; absent means the profile ratio, 0.33 x H on 608 and 0.46 x H on 612',
  },
  { code: 'BAng1', group: 'Trapezium', expr: formula('45', () => 45) },
  {
    code: 'd',
    group: 'Material',
    expr: formula('d()', (p) => Number(p.d)), // 'board' was a label in the expression slot: d() is board thickness (tableFunctions)
    ours: (p) => Number(p.d),
    min: formula('0.5', () => 0.5),
    max: formula('8', () => 8),
    source: 'M',
    why: 'OUR CONVENTION, not a machine or vendor limit: the 0.5 mm floor is his material default from 2026-12-02 (1.5 mm on corrugated), and the 8 mm ceiling is this build software default whose own comment says it is not a machine fact. He can set his own in Machine limits.',
  },
  {
    code: 'buffer-wall-chamfer',
    group: 'Buffer Wall',
    // 'chamfer' was a label in the expression slot, so every table check that evaluated it failed (2026-12-23). The row is a
    // typed field: typedRow writes the number itself, which evaluates and is what the field shows.
    expr: typedRow('bufferWallChamfer', (p) => Number((p as any).bufferWallChamfer ?? 0)),
    // The band the chamfer has to clear is the drawing's own buffer band, P x H, on the same short side the two
    // chamfers are cut from. At 200 x 300 x 30 that leaves 100 - 1 - 14.70 = 84.30 mm. On a box tall enough that
    // P x H already reaches min(A,B)/2 - 1 (70 x 70 x 150 is one), the two chamfers meet before a chamfer is cut,
    // so the ceiling lands at or below zero - and a negative ceiling makes the field red for every value it can
    // hold, 0 included, which is a fault and not a limit. There the only value the geometry allows is 0, so the
    // ceiling is 0 and the field stays valid.
    max: formula('min(A,B)/2-1-band()', (p) => {
      const c = Math.min(Number(p.A ?? 0), Number(p.B ?? 0)) / 2 - 1 - profileOf(p).P * Number(p.H ?? 0);
      return c > 0 ? c : 0;
    }),
    source: 'M',
    why: 'OUR RULE, not his: the lip chamfer runs in from both ends of the side panel, so the two chamfers cannot together pass the shortest side less 1 mm and the buffer band P x H. Derived from that geometry, which is why the bound is half the shortest side minus one minus the band; where the band alone already uses up that half, no chamfer fits and the bound is 0.',
  },
  {
    code: 'buffer-wall-lip-612',
    group: 'Buffer Wall',
    expr: typedRow('bufferWallLip', (p) => Number((p as any).bufferWallLip ?? 0)),
    // The ceiling is a measured height, not an expression: the sentence that used to sit here could not be evaluated and is in
    // the `why` below, where it belongs.
    max: formula('216.848', (p) => 216.848),
    source: 'M',
    why: 'OUR RULE, not his: at this height the lip at each end of a wall closes up - the two ends of its cut edge meet on one line and the knife would cut the same line twice. The number is the measured height at which that coincidence happens, so it is a property of the geometry, not a typed limit.',
  },
];

// ------------------------------------------------------------------- raised-back tray (his table, Dec 10 11:00)
// A tray whose back wall stands at 1.5 x H and whose other three walls carry a turned-over rim. Eighteen rows, two
// of them bounded, and the bounds are the first ones that are not a single difference: W by L with no arithmetic,
// FH by a sum with a constant below and a division above. NOT REGISTERED: we do not have this box's type name yet,
// so no box type resolves to it. It is here so the model is proved against a real table before the family exists.
export const RAISED_BACK_TABLE: TableRow[] = [
  { code: 'L', group: 'Main', expr: typedRow('L', (p) => Number(p.A ?? p.L)), ours: (p) => p.A },
  {
    code: 'W',
    group: 'Main',
    expr: typedRow('W', (p) => Number(p.B ?? p.W)),
    ours: (p) => p.B,
    // L resolves through the same rule as the L row above: this family carries its length as A, not as L, so a bare
    // p.L was undefined and the ceiling silently vanished (measured 2026-12-17: table said 300, live returned no max).
    max: formula('L', (p) => Number(p.A ?? p.L)),
    source: 'G',
    why: 'his table bounds the depth by the length. The drawing does not show what the bound protects, so this is his stated bound, not a derived one.',
  },
  { code: 'H', group: 'Main', expr: typedRow('H', (p) => Number(p.H)), ours: (p) => p.H },
  { code: 'H1', group: 'Main', expr: formula('H-d()', (p) => p.H - p.d) },
  { code: 'UL', group: 'Main', unit: 'flag', expr: formula('Yes', (p) => (p.UL ? 1 : 0)) },
  { code: 'LSC', group: 'Layers', expr: formula('LSCf(d())', (p) => Number(p.LSC ?? p.d)) },
  {
    code: 'FH',
    group: 'Flaps',
    expr: formula('1.5*H', (p) => Number(p.raisedBackGussetLength ?? 1.5 * p.H)),
    ours: (p) => Number(p.raisedBackGussetLength ?? 1.5 * p.H),
    oursNote: 'the drawing reads the raised back height off its own parameter; the table reads the same parameter, so the two cannot disagree',
    // HIS ROW'S OWN MIN IS UNSET HERE, and the reason is a contradiction inside the row, not a gap in the tree.
    // The row states min H+UL*LSC+1 and max W/2. At this family's own defaults (H 150, B 70, UL 1, LSC 1.5) that is a
    // min of 151.50 against a max of 35.00 - no value satisfies both, so the field was red for every number it could
    // hold, which is a fault by his own law. The default FH is 35.00, which is the max, so the drawing has always used
    // a value the row's min forbids. I cannot derive the min from anything else in the tree: the two expressions are
    // the row's own and they disagree at this family's proportions, so the honest state is no floor until he says
    // which of the two the raised-back flap is actually bounded by. Measured 2026-12-22, tools/_fhcheck.ts.
    // BOTH ENDS STAY ON THE FIELD (main, 2026-12-23): "Both limits are real and both stay on the field. When the floor is
    // above the ceiling there is no legal value, and that is not a field that goes red on everything - it is a box that
    // cannot be made at that size. The build is refused, with the reason naming both numbers and saying the interval is
    // empty." Removing the min on 2026-12-22 bought a usable field at the price of a wrong box, so it is back, and the
    // empty interval is refused by tableBoundsFor's own contradiction message (C-168) instead of by deleting a limit.
    min: formula('H+UL*LSC+1', (p) => p.H + (p.UL ? 1 : 0) * Number(p.LSC ?? p.d) + 1),
    // The row is written in his symbols, and W is this app's B. Reading p.W returned undefined and the ceiling
    // silently became NaN, so the bound did not exist at all - found on the first run of tableBoundsFire.
    max: formula('W/2', (p) => Number(p.B ?? p.W) / 2),
    source: 'G',
    why: 'the raised back must stand above the rimmed walls by the board thickness plus his 1 mm allowance; the ceiling is his half-width bound, and no folding reason for it is established.',
  },
  {
    code: 'DxT2',
    group: 'Flaps',
    expr: typedRow('DxT2', (p) => Number(p.raisedBackDxT2 ?? 3)),
    ours: (p) => Number(p.raisedBackDxT2 ?? 3),
    oursNote: 'the x stand-off of each corner flap from the fold; his corner component carries it as its T2 offset',
    why: 'His file holds a corner component with DxT/DyT = 5.00 and DxT2/DyT2 = 3.00, and the main table passes T2 in. The drawing reads it since 12:49; before that the flaps took CSW, which is 3.00 at his size and would have stopped agreeing the moment CSW moved.',
  },
  {
    code: 'DyT2',
    group: 'Flaps',
    expr: typedRow('DyT2', (p) => Number(p.raisedBackDyT2 ?? 3)),
    ours: (p) => Number(p.raisedBackDyT2 ?? 3),
    oursNote: 'the y stand-off of each corner flap from the fold; his corner component carries it as its T2 offset',
    why: 'His file holds a corner component with DxT/DyT = 5.00 and DxT2/DyT2 = 3.00, and the main table passes T2 in. The drawing reads it since 12:49.',
  },
  {
    code: 'CSA',
    group: 'Flaps',
    unit: 'deg',
    expr: literal('CSA'),
    why: 'The angle of the corner chamfer, and a row with nothing behind it: every chamfer in the drawing is cut at a hardcoded 45 degrees. His file carries a chamfer component with CSA and CSW in its own table (CSA 60, CSW 15 there, 45 and 3.00 in the main table), so the row is real and governs a distinct piece. It is not wired because which leg CSW measures is not established from his file, and an angle wired on a guess would be wrong the first time it is not 45.',
  },
  // ONE KEY, HIS NAME (Mido, 2026-12-22 16:05): the field writes CSW and the drawings read CSW. raisedBackChamferWidth
  // stays readable as the older name the EVD importer writes, so a file saved before today still resolves.
  { code: 'CSW', group: 'Flaps', expr: typedRow('CSW', (p) => Number(p.CSW ?? p.raisedBackChamferWidth ?? 3)), ours: (p) => Number(p.CSW ?? p.raisedBackChamferWidth ?? 3) },
  { code: 'PH', group: 'Panels', expr: formula('H-d()', (p) => p.H - p.d), ours: (p) => p.H - p.d, oursNote: 'the drawing uses PH as the blank width of every wall panel' },
  { code: 'PH1', group: 'Panels', expr: formula('H1-d()', (p) => p.H - p.d - p.d) },
  { code: 'PC1', group: 'Panels', expr: formula('UL*LSC', (p) => (p.UL ? 1 : 0) * Number(p.LSC ?? p.d)) },
  {
    code: 'DxPT',
    group: 'Panels',
    expr: formula('2*d()', (p) => 2 * p.d),
    why: 'Mido, 2026-12-10 12:39: "it is a safety clearance that ought to be there" - the gap that keeps two adjacent panels from colliding when the box folds, which is why it is a multiple of board thickness. The drawing computes it inline as 2*d (e1); the row has no comparator of its own.',
  },
  {
    code: 'DyPT',
    group: 'Panels',
    expr: typedRow('DyPT', (p) => Number(p.raisedBackDyPT ?? 2)),
    ours: (p) => Number(p.raisedBackDyPT ?? 2),
    oursNote: 'the drawing reads the row and follows it; until 12:42 it drew CSW - 1, which is 2.00 only while CSW is 3.00',
    why: 'His flat dimensions it 2.00 beside DxPT at the same corner: the horizontal run of the 2 x 1 chamfer at the base corners of the side assembly.',
  },
  { code: 'TPH', group: 'Trapezium', expr: typedRow('TPH', (p) => Number(p.raisedBackLipWidth ?? 15)), ours: (p) => Number(p.raisedBackLipWidth ?? 15), oursNote: 'per-family row: it is not the buffer-wall tray lip, which means something else' },
  {
    code: 'BAng',
    group: 'Trapezium',
    unit: 'deg',
    expr: literal('BAng'),
    why: 'The angle of the side lip trapezium, drawn at a hardcoded 45 degrees with TPH as the run. His file carries a flap component with BAng 75 and BAng1 75 in its own table (45 in the main table), so the row governs a distinct piece and is not a second name for anything. Not wired for the same reason as CSA: the run that CSW or TPH measures at an angle other than 45 is not established.',
  },
  {
    code: 'd',
    group: 'Material',
    expr: formula('d()', (p) => Number(p.d)), // 'board' was a label in the expression slot: d() is board thickness (tableFunctions)
    ours: (p) => Number(p.d),
    min: formula('0.5', () => 0.5),
    max: formula('8', () => 8),
    source: 'M',
    why: 'OUR CONVENTION, not a machine or vendor limit: the 0.5 mm floor is his material default from 2026-12-02 (1.5 mm on corrugated), and the 8 mm ceiling is this build software default whose own comment says it is not a machine fact. He can set his own in Machine limits.',
  },
];

/** One table per box type. The wing variant shares this one until its own table is written. */

// ------------------------------------------------------------------------------- tray-4-with-lid (his weakest tray, 2026-12-17)
// Authored from BOUND-TABLE-2026-12-16-ddb7f405.csv, five rows carrying a numeric bound. A, B and H are the sidebar literals
// the field already enforced with no cited source - so they are marked OURS and print as our convention, not as his limit.
export const TRAY4_LID_TABLE: TableRow[] = [
  { code: 'A', group: 'Main', expr: literal('A'), ours: (p) => Number(p.A), min: formula('20', () => 20), source: 'M',
    why: 'OUR CONVENTION, not his: 20 mm is the sidebar literal this field has always enforced, with no cited source behind it.' },
  { code: 'B', group: 'Main', expr: literal('B'), ours: (p) => Number(p.B), min: formula('18', () => 18), source: 'M',
    why: 'OUR CONVENTION, not his: 18 mm is the sidebar literal this field has always enforced, with no cited source behind it.' },
  { code: 'H', group: 'Main', expr: literal('H'), ours: (p) => Number(p.H), min: formula('15', () => 15), source: 'M',
    why: 'OUR CONVENTION, not his: 15 mm is the sidebar literal this field has always enforced, with no cited source behind it.' },
  { code: 'd', group: 'Material', expr: formula('d()', (p) => Number(p.d)), // 'board' was a label in the expression slot: d() is board thickness (tableFunctions) ours: (p) => Number(p.d),
    min: formula('0.5', () => 0.5), max: formula('8', () => 8), source: 'M',
    why: 'OUR CONVENTION: the 0.5 mm floor is his material default (1.5 on corrugated); the 8 mm ceiling is this build software default and its own comment says it is not a machine fact.' },
  { code: 'DxFT', group: 'Flaps', expr: formula('lid allowance', (p) => Number((p as any).trayLidAllowance ?? 0)),
    min: formula('0', () => 0), max: formula('2*H', (p) => 2 * Number(p.H)), source: 'M',
    why: 'the lid allowance is split over two sides, so past twice the tray height the lid stops overlapping the wall. Derived from that geometry.' },
];

export const PARAM_TABLES: Record<string, TableRow[]> = {
  'top-b140200': B1402_TABLE,
  'top-b140200d': B1402_TABLE,
  'raised-back-tray': RAISED_BACK_TABLE,
  'tray-4-with-lid': TRAY4_LID_TABLE,
};
