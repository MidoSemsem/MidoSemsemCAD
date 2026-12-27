/**
 * Identifying a file against the EngView Standards Library index.
 *
 * The index is 2,721 published templates. This module answers one question: which of them is this file, and how sure
 * are we? It answers in three states, and the words are the point:
 *
 *   Identified     the file's own code or name matches a record exactly (or after normalising the punctuation), so
 *                  the identification does not rest on a resemblance.
 *   Probable       the file carries no code, but its parameter names agree with a record's published table. Shown as
 *                  probable on the page, never as identified.
 *   Unidentified   neither, with the condition that failed named.
 *
 * The order is deliberate and it is the rule Mido's files taught: a code match decides first and is never overridden
 * by a parameter score. Measured on his own files, the parameter set alone puts EVC41110_1 above the EVC41105 his file
 * carries, and EVC61009 above the EVF41003 it carries. A score that can outrank a code is a nearest-neighbour engine
 * wearing a confident face.
 *
 * Shape is the third kind of evidence and it is not available yet: it needs a published drawing for the record, and
 * only a few of the 2,721 have one exported. Where it is missing the answer says so rather than leaning on the
 * parameters as if they were a shape.
 */

export interface IndexRecord {
  /** library code, e.g. EVC41105 */
  c: string;
  /** name, e.g. "EVC11001 Regular Tuck Lock - Snap Lock" */
  n: string;
  /** parameter names */
  p: string[];
  /** component names */
  k: string[];
  /** declared input count */
  i: number;
  /** dbId */
  d: number;
}

export interface FileEvidence {
  /** the drawing name the file itself carries */
  drawingName: string;
  /** the parameter names the file carries */
  paramNames: string[];
  /** component names, when a reader can supply them (today the EVD reader cannot) */
  componentNames?: string[];
}

export type IdentificationState = 'identified' | 'probable' | 'unidentified';

export interface Candidate {
  code: string;
  name: string;
  /** The library record's own id, so a duplicated design can be told apart from a single one. */
  dbId?: number;
  /** how this candidate was reached, in words */
  why: string;
  /** 0-1 parameter-name agreement, printed for every candidate */
  agreement: number;
}

export interface Identification {
  state: IdentificationState;
  candidate?: Candidate;
  /** every line of evidence, in the order it was considered */
  evidence: string[];
  /** for unidentified: which of the three conditions failed, in words */
  reason?: string;
  /** the closest few by parameter names, offered as a reading and never as an identification */
  nearest?: Candidate[];
}

const norm = (s: string) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Is the code a whole word inside the name? "FEFCO 0426" contains 0426; "10426" does not. */
const contained = (name: string, code: string) =>
  code.length > 0 && new RegExp(`(^|[^A-Za-z0-9])${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9])`, 'i').test(name);

/** Parameter-name agreement: shared names over the union, which punishes both a missing and an invented parameter. */
export function parameterAgreement(fileParams: string[], recordParams: string[]): number {
  const a = new Set(fileParams.map((s) => s.toUpperCase()));
  const b = new Set(recordParams.map((s) => s.toUpperCase()));
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const n of a) if (b.has(n)) inter++;
  return inter / (a.size + b.size - inter);
}

/** The agreement a record must reach before it may be offered as probable. */
export const PROBABLE_MIN_AGREEMENT = 0.6;

/**
 * Below this, an exact code match gets one caution line under it.
 *
 * The code is the file's own, so the identification stands and the line never calls it doubtful. What the line says is
 * the other half of the truth: the library's table is not this file's design. On file-a291be4d the code is EVF41003
 * exactly and 19% of the parameter names agree - 0 expressions identical, 55 parameters the record does not carry - so
 * "Identified: EVF41003" over that table is a name with no resemblance behind it, which reads as more than it is.
 */
export const AGREEMENT_CAUTION = 0.3;

export function identify(file: FileEvidence, index: IndexRecord[], indexNorm: string[]): Identification {
  const drawing = String(file.drawingName ?? '').trim();
  const evidence: string[] = [];
  const byNorm = norm(drawing);
  const nearest: Candidate[] = index
    .map((r, i) => ({ code: r.c, name: r.n, agreement: parameterAgreement(file.paramNames, r.p), why: '', i }))
    .sort((a, b) => b.agreement - a.agreement)
    .slice(0, 3)
    .map(({ code, name, agreement }) => ({ code, name, agreement, why: 'parameter names only' }));

  // 1. exact code or exact name, unstripped
  let hit = index.findIndex((r) => r.c && drawing.toUpperCase() === r.c.toUpperCase());
  if (hit >= 0) {
    evidence.push(`the file's drawing name "${drawing}" is the code ${index[hit].c} exactly`);
    return { state: 'identified', candidate: { code: index[hit].c, name: index[hit].n, why: 'code, exact', agreement: parameterAgreement(file.paramNames, index[hit].p) }, evidence, nearest };
  }
  hit = index.findIndex((r) => r.n && drawing.toUpperCase() === r.n.toUpperCase());
  if (hit >= 0) {
    evidence.push(`the file's drawing name "${drawing}" is the name of ${index[hit].c} exactly`);
    return { state: 'identified', candidate: { code: index[hit].c, name: index[hit].n, why: 'name, exact', agreement: parameterAgreement(file.paramNames, index[hit].p) }, evidence, nearest };
  }

  // 2. the same code once the punctuation is normalised - a fallback, not a peer
  const normHits = indexNorm.map((n, i) => (n && n === byNorm ? i : -1)).filter((i) => i >= 0);
  if (normHits.length === 1) {
    const r = index[normHits[0]];
    evidence.push(`the file's drawing name "${drawing}" normalises to ${byNorm}, which is ${r.c} normalised; no record carries that code unstripped, so this is the normalised reading`);
    return { state: 'identified', candidate: { code: r.c, name: r.n, why: 'code, normalised', agreement: parameterAgreement(file.paramNames, r.p) }, evidence, nearest };
  }
  if (normHits.length > 1) {
    // The same design published twice, e.g. the FEFCO 0800 pair. Reported as one design with both codes.
    const recs = normHits.map((i) => index[i]);
    evidence.push(`the file's drawing name "${drawing}" normalises to ${byNorm}, which ${recs.length} records share: ${recs.map((r) => r.c).join(', ')}`);
    return {
      state: 'identified',
      candidate: { code: recs.map((r) => r.c).join(' + '), name: recs.map((r) => r.n).join(' | '), why: `one design published ${recs.length} times, codes ${recs.map((r) => r.c).join(' and ')}`, agreement: parameterAgreement(file.paramNames, recs[0].p) },
      evidence,
      nearest,
    };
  }

  // 3. the code as a whole word inside the name ("FEFCO 0426")
  const wordHits = index.filter((r) => r.c && contained(drawing, r.c));
  if (wordHits.length === 1) {
    const r = wordHits[0];
    evidence.push(`the file's drawing name "${drawing}" carries ${r.c} as a whole word`);
    return { state: 'identified', candidate: { code: r.c, name: r.n, why: 'code inside the name', agreement: parameterAgreement(file.paramNames, r.p) }, evidence, nearest };
  }
  if (wordHits.length > 1) {
    evidence.push(`the file's drawing name "${drawing}" carries ${wordHits.length} codes as whole words: ${wordHits.map((r) => r.c).join(', ')}`);
    return {
      state: 'unidentified',
      evidence,
      reason: `the name carries more than one code (${wordHits.map((r) => r.c).join(', ')}), so the code does not decide`,
      nearest,
    };
  }

  evidence.push(`no record's code or name matches "${drawing}", unstripped or normalised, and no code appears in it as a whole word`);

  // 4. no code: the parameter table is the only evidence, and it may only reach "probable"
  const best = nearest[0];
  if (!file.paramNames.length) {
    evidence.push('the file carries no parameter table, so there is nothing to compare but the shape');
    return {
      state: 'unidentified',
      evidence,
      reason: 'condition 1 failed (no code or name match), condition 2 not available (no published drawing for this record to compare the shape against), condition 3 failed (the file carries no parameter table)',
      nearest,
    };
  }
  if (best && best.agreement >= PROBABLE_MIN_AGREEMENT) {
    evidence.push(`no code in the file; its parameter names agree with ${best.code} at ${(best.agreement * 100).toFixed(0)}% (${PROBABLE_MIN_AGREEMENT * 100}% needed)`);
    if (!file.componentNames?.length) evidence.push('the file carries no component names, so the agreement rests on parameter names alone and the answer is probable, not identified');
    return { state: 'probable', candidate: { ...best, why: 'parameter names only' }, evidence, nearest };
  }
  evidence.push(`no code in the file, and the best parameter agreement is ${best ? (best.agreement * 100).toFixed(0) : 0}% with ${best?.code ?? 'no record'}, below the ${PROBABLE_MIN_AGREEMENT * 100}% needed`);
  return {
    state: 'unidentified',
    evidence,
    reason: `condition 1 failed (no code or name match), condition 2 not available (no published drawing to compare the shape against), condition 3 failed (parameter names agree with ${best?.code ?? 'no record'} at ${best ? (best.agreement * 100).toFixed(0) : 0}%, below ${PROBABLE_MIN_AGREEMENT * 100}%)`,
    nearest,
  };
}

/**
 * The identification as one sentence a person reads on the page, in the three states and their own words.
 *
 * Two things this never does: it never calls a probable reading an identification, and it never picks between two
 * records that publish the same name. The FEFCO 0800 series is published twice in the index (48 names, 96 records);
 * that is one design under two codes, and the sentence says both rather than choosing by parameter score.
 */
export function describeIdentification(id: Identification, index: IndexRecord[]): string {
  if (id.state === 'unidentified') {
    return `Unidentified: ${id.reason ?? 'neither the file\'s code nor its parameter set matches a record'}.`;
  }
  const c = id.candidate!;
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const why =
    id.state === 'identified'
      ? `${c.why}; ${pct(c.agreement)} of the parameter names agree`
      : `no code and no name match; ${pct(c.agreement)} of the parameter names agree and there is no published drawing to compare`;
  // 48 designs in this library are published twice. Measured in the index: the duplicates carry the same name AND the
  // same code (0801 is two records), so this is one design recorded twice, not one design under two codes. The page
  // says which two records rather than choosing between them.
  const mine = index.find((r) => r.c === c.code && r.n === c.name);
  const twins = index.filter((r) => r.n && c.name && r.n.toUpperCase() === c.name.toUpperCase() && r !== mine);
  const both = twins.length
    ? ` Published twice in the library (records ${mine?.d ?? '?'} and ${twins[0].d}): one design, not two.`
    : '';
  // A record's name usually begins with its own code; printing both reads as a stutter.
  const name = c.name && c.name.toUpperCase().startsWith(c.code.toUpperCase()) ? c.name.slice(c.code.length).trim() : c.name;
  return `${id.state === 'identified' ? 'Identified' : 'Probable'}: ${c.code}${name ? ` ${name}` : ''} (${why}).${both}`;
}

/**
 * The caution line for an exact code match whose published table does not resemble the file, or null when there is
 * nothing to say. Kept separate from describeIdentification so the page can print it as its own line under the
 * identification, never in place of it.
 */
export function identificationCaution(id: Identification): string | null {
  if (id.state !== 'identified' || !id.candidate) return null;
  if (id.candidate.agreement >= AGREEMENT_CAUTION) return null;
  return `The code in the file is this record's code, but the parameter tables do not resemble each other: the library's table is not this file's design (${Math.round(id.candidate.agreement * 100)}% of the parameter names agree).`;
}
