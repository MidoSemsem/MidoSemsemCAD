/**
 * A PARAMETER WHOSE VALUE IS A WORD FROM A CLOSED SET - one mechanism, not eleven special cases (main, 2026-12-19 00:23).
 *
 * Found three times in one night under three names: the flute type, the flute direction, and EdgeType, with the boolean set
 * behind them (UL, CrashLockTongue, GlueArea, UseGlueCuts, UseCreaseLine, UseRoundedSlot, UseWindows, UseHoles, UseBtmExt,
 * UseTopExt). They are the same class, so they get one declaration, one reader and one report.
 *
 * THE RULES, and each one exists because of a failure tonight:
 *  - A word parameter is declared ONCE, with its closed set and the internal ordinal each word maps to. The ordinal exists
 *    only inside the evaluator: it is never written back to a file and never shown as a number, because it is not a claim
 *    about any number EngView stores.
 *  - Its value is read from the file AS A WORD. An ABSENT value is empty and refuses - never defaulted, because a default
 *    word silently changes every number derived from it.
 *  - A word outside the set is a refusal that NAMES THE WORD, so he can tell us what it means. A word we do not know is not
 *    a value we can map.
 *  - One place reads them on import and reports, per file, how many were read and how many were refused. That report is the
 *    acceptance evidence: a file that opens with three empty settings says so instead of looking complete.
 *
 * MEASURED FROM THE CATALOGUE (2026-12-19 01:35), which is why the sets below are these and not guesses: of every parameter
 * whose expression is a word, UL says Yes 1501 / No 95, CrashLockTongue 45/2, GlueArea 25/4, UseGlueCuts 25/4,
 * UseCreaseLine 18, UseRoundedSlot 7/3, UseWindows 4, UseHoles 3/1, UseBtmExt 4, UseTopExt 4 - all booleans; Flat 341 and
 * Chamfer 17 are the only non-boolean pair, both values of EdgeType (and EdgeType1 says Flat 3).
 */

export type WordParamKind = 'boolean' | 'enum';

export interface WordParamDecl {
  /** The name as his tables write it. */
  name: string;
  kind: WordParamKind;
  /** Every word this parameter may take, lower-cased, and the ordinal the evaluator uses for it. */
  words: Record<string, number>;
}

const BOOLEAN_WORDS: Record<string, number> = { yes: 1, true: 1, no: 0, false: 0 };

export const WORD_PARAMS: Record<string, WordParamDecl> = {
  edgetype: { name: 'EdgeType', kind: 'enum', words: { flat: 0, chamfer: 1 } },
  edgetype1: { name: 'EdgeType1', kind: 'enum', words: { flat: 0, chamfer: 1 } },
  ul: { name: 'UL', kind: 'boolean', words: BOOLEAN_WORDS },
  crashlocktongue: { name: 'CrashLockTongue', kind: 'boolean', words: BOOLEAN_WORDS },
  gluearea: { name: 'GlueArea', kind: 'boolean', words: BOOLEAN_WORDS },
  usegluecuts: { name: 'UseGlueCuts', kind: 'boolean', words: BOOLEAN_WORDS },
  usecreaseline: { name: 'UseCreaseLine', kind: 'boolean', words: BOOLEAN_WORDS },
  useroundedslot: { name: 'UseRoundedSlot', kind: 'boolean', words: BOOLEAN_WORDS },
  usewindows: { name: 'UseWindows', kind: 'boolean', words: BOOLEAN_WORDS },
  useholes: { name: 'UseHoles', kind: 'boolean', words: BOOLEAN_WORDS },
  usebtmext: { name: 'UseBtmExt', kind: 'boolean', words: BOOLEAN_WORDS },
  usetopext: { name: 'UseTopExt', kind: 'boolean', words: BOOLEAN_WORDS },
  regular: { name: 'Regular', kind: 'boolean', words: BOOLEAN_WORDS },
};

/** The declaration for a name, case-insensitively, or null when the name is not a word parameter. */
export const wordParamFor = (name: string): WordParamDecl | null => WORD_PARAMS[name.trim().toLowerCase()] ?? null;

export type WordRead =
  | { ok: true; ordinal: number; word: string; parameter: string }
  | { ok: false; reason: 'empty'; parameter: string }
  | { ok: false; reason: 'unknown-word'; parameter: string; word: string };

/**
 * Read one word-valued parameter. Empty is a refusal, an unknown word is a refusal that names the word, and neither is ever
 * replaced by a default or by false.
 */
export function readWordParam(name: string, raw: unknown): WordRead {
  const decl = wordParamFor(name);
  const parameter = decl ? decl.name : name;
  if (raw === null || raw === undefined || String(raw).trim() === '') return { ok: false, reason: 'empty', parameter };
  const word = String(raw).trim();
  if (!decl) return { ok: false, reason: 'unknown-word', parameter, word };
  const ordinal = decl.words[word.toLowerCase()];
  if (ordinal === undefined) return { ok: false, reason: 'unknown-word', parameter, word };
  return { ok: true, ordinal, word, parameter };
}

/** What the evaluator asks when it meets a bare word in an expression: is this word a member of some closed set? */
export function ordinalForWord(word: string): number | undefined {
  const w = word.trim().toLowerCase();
  for (const decl of Object.values(WORD_PARAMS)) if (decl.words[w] !== undefined) return decl.words[w];
  return undefined;
}

export interface WordReport {
  read: Array<{ parameter: string; word: string }>;
  empty: string[];
  refused: Array<{ parameter: string; word: string }>;
}

/**
 * THE REPORT, per file (main, 2026-12-19 00:23). One place reads every declared word parameter out of a file's parameter
 * table and says what happened to each - which were read, which are empty, which carried a word we do not know. A file that
 * opens with three settings empty is visible here rather than looking complete.
 */
export function readFileWordSettings(params: Array<{ n?: string; e?: string; v?: unknown }>): WordReport {
  const report: WordReport = { read: [], empty: [], refused: [] };
  for (const p of params) {
    const name = String(p.n ?? '').trim();
    if (!wordParamFor(name)) continue;
    const raw = p.e !== undefined && String(p.e).trim() !== '' ? p.e : p.v;
    const r = readWordParam(name, raw);
    if (r.ok) report.read.push({ parameter: r.parameter, word: r.word });
    else if (r.reason === 'empty') report.empty.push(r.parameter);
    else report.refused.push({ parameter: r.parameter, word: r.word });
  }
  return report;
}
