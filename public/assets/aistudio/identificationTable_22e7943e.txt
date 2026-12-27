/**
 * The parameter rows the viewer shows beside an identified drawing: the file's own table next to the published one.
 *
 * Two rules decide the shape of this, both learned the hard way.
 *
 * A stored zero is not a dimension (C-002). Every dimension in his files reads 0 - A, B, H, L, Wss - because the
 * value double is read by scanning bytes, so a 0 here means "the reader did not get a number", not "the file says
 * zero". A row carries `valueKnown: false` for it and the page prints a dash, never 0.00 mm.
 *
 * And a value is never evidence of identity. The identification rests on the code or the name; the rows are there so
 * a person can see what the file says against what the library publishes, not to add a second proof that the code was
 * right. So a row records how the two expressions relate and nothing scores it.
 */
/**
 * The published table for one record. The compact index carries parameter names only; the expressions and the
 * published values come from the library export, so this is typed structurally rather than against IndexRecord.
 */
export interface PublishedTable {
  params?: Array<{ n: string; e?: string; v?: number | null }>;
}

export interface FileParam {
  name: string;
  /** The expression as the file writes it, when it writes one. */
  formula?: string;
  /** The value the reader got. Zero or null means it did not get a number, not that the file says zero. */
  value: number | null;
}

export type RowRelation = 'same-expression' | 'edited-in-file' | 'file-only' | 'index-only';

export interface ParameterRow {
  name: string;
  /** The file's expression, as written. */
  fileExpression: string;
  /** The file's value, or null when the reader got no number. */
  fileValue: number | null;
  /** False when the stored value is 0 or missing: printed as a dash, never as a measurement. */
  valueKnown: boolean;
  /** The published expression and value for the same parameter name. */
  indexExpression: string;
  indexValue: number | null;
  relation: RowRelation;
  /** One short line saying what the row shows, when it needs saying. */
  note?: string;
}

const squash = (s: string) => String(s ?? '').replace(/\s+/g, '');

export function parameterRows(fileParams: FileParam[], record: PublishedTable | null): ParameterRow[] {
  const published = new Map<string, { e: string; v: number | null }>();
  for (const p of record?.params ?? []) {
    published.set(String(p.n).toUpperCase(), { e: String(p.e ?? ''), v: typeof p.v === 'number' ? p.v : null });
  }
  const rows: ParameterRow[] = [];
  const seen = new Set<string>();
  for (const p of fileParams) {
    const key = String(p.name).toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const pub = published.get(key);
    const fileExpression = String(p.formula ?? '');
    const known = typeof p.value === 'number' && Number.isFinite(p.value) && p.value !== 0;
    if (!pub) {
      rows.push({
        name: p.name, fileExpression, fileValue: known ? (p.value as number) : null, valueKnown: known,
        indexExpression: '', indexValue: null, relation: 'file-only',
        note: 'this parameter is not in the published table',
      });
      continue;
    }
    const same = squash(fileExpression) === squash(pub.e);
    rows.push({
      name: p.name, fileExpression, fileValue: known ? (p.value as number) : null, valueKnown: known,
      indexExpression: pub.e, indexValue: pub.v, relation: same ? 'same-expression' : 'edited-in-file',
      ...(known ? {} : { note: 'the reader got no value for this parameter; the expression is what the file states' }),
    });
  }
  for (const [key, pub] of published) {
    if (seen.has(key)) continue;
    const rec = (record?.params ?? []).find((q) => String(q.n).toUpperCase() === key);
    rows.push({
      name: rec?.n ?? key, fileExpression: '', fileValue: null, valueKnown: false,
      indexExpression: pub.e, indexValue: pub.v, relation: 'index-only',
      note: 'published, but this file does not carry it',
    });
  }
  return rows;
}

/** Counts for the line above the table, so the shape of the comparison is visible before the rows are read. */
export function parameterRowSummary(rows: ParameterRow[]): { same: number; edited: number; fileOnly: number; indexOnly: number; noValue: number } {
  return {
    same: rows.filter((r) => r.relation === 'same-expression').length,
    edited: rows.filter((r) => r.relation === 'edited-in-file').length,
    fileOnly: rows.filter((r) => r.relation === 'file-only').length,
    indexOnly: rows.filter((r) => r.relation === 'index-only').length,
    noValue: rows.filter((r) => !r.valueKnown).length,
  };
}
