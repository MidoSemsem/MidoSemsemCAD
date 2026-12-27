/**
 * Reference calibration: which findings a family's own production drawing also produces.
 *
 * Mido's .evd for a family is the file that goes to the factory, so it is the calibration reference for that
 * family, not a rough sketch. When his drawing produces a class of finding too, that class is a property of how
 * the drawing convention works, not a defect our engine introduced - so it is reported as a warning he can read
 * and dismiss instead of stopping the export. Anything our drawing produces that his does not stays a stop.
 *
 * No threshold moves here. The checks still measure exactly what they measured; this only says what to do with a
 * finding whose class the reference file also has, and only up to the number of them the reference file has. One
 * more than his drawing produces stays a stop, so the gate still catches anything we add later.
 */
import type { GeometryVerificationIssue, GeometryVerificationReport } from '../../types/dieline';

export interface ReferenceCalibration {
  /** The file this was measured from, named so the number can be re-measured. */
  reference: string;
  measuredAt: string;
  /** Finding classes the reference drawing also produces. */
  sharedKinds: GeometryVerificationIssue['kind'][];
  /** How many of each the reference produces, so the record carries the measurement and not just the verdict. */
  counts: Partial<Record<GeometryVerificationIssue['kind'], number>>;
  /**
   * What the panel says instead of the default sentence, per class. The default calls the finding "the drawing
   * convention talking", which is right for a shape's own habit and wrong for a fault in his master: Mido's words on
   * 2026-12-22 were "draw the correct one", so a doubled knife line in his 21062004 must read as a fault in his file
   * that we replay faithfully, never as a convention we endorse. Keys are the same classes as `counts`.
   */
  notes?: Partial<Record<GeometryVerificationIssue['kind'], string>>;
}

export const REFERENCE_CALIBRATIONS: Record<string, ReferenceCalibration> = {
  'raised-back-tray': {
    reference:
      "Mido's own Evf41041 drawing, raised-back-489x387-ffe97fae.evd, the file he sends to the factory",
    measuredAt: '2026-12-10',
    // Re-derived on 2026-12-10 after the knife under every fold was removed from this family. His drawing produces
    // 20 cut-cut overlaps, 4 cut-cut crossings and 20 cut-crease overlaps, and every one of them comes from the same
    // thing: his model writes the boundary of every panel on the Cutting layer, so all twenty of his folds also
    // carry a knife. Our drawing no longer does that, and it now produces none of those three classes at all. They
    // stay in sharedKinds with a count of zero on purpose: zero means the first instance is a stop, so this table
    // cannot license the knife-under-the-fold coming back. The bridge and vgap counts are his own and are what our
    // drawing still shares with him at the corner relief.
    sharedKinds: [
      'cut-cut-overlap',
      'cut-cut-crossing',
      'cut-crease-overlap',
      'dieboard-tight-bridge',
      'dieboard-tight-vgap',
    ],
    counts: {
      'cut-cut-overlap': 0,
      'cut-cut-crossing': 0,
      'cut-crease-overlap': 0,
      // Re-measured 2026-12-16 straight from his .evd (tools/_hisRB.ts): 8 knife bridges in his own paths, every one
      // 1.00 mm over 17.5 mm, at four corners with two overlapping rule pairs each, plus 20 sub-3 mm gaps, tightest
      // 0.50 mm. The count stays 4 because that is how many the verifier reports on our drawing: it de-duplicates
      // findings within 2.5 mm, so its four are his four corners. Raising the count to his 8 would license four
      // bridges in places he never drew one.
      'dieboard-tight-bridge': 4,
      'dieboard-tight-vgap': 4,
    },
    // THE 1.00 mm IS HIS OWN DxPT, NOT A COLLAPSE (measured 2026-12-22). His table row 15 is DxPT = 2*d(), which is
    // 1.00 mm at the default 0.50 board, and the drawn gap follows that parameter exactly: d 0.5 gives 1.00, d 0.8 gives
    // 1.60, d 1.0 gives 2.00, d 1.5 gives 3.00 and the warning clears. A gap that doubles with the board is his parameter
    // being drawn, not something we lose on the way. It is still under the 1.8 mm bridge and 3 mm stripping limits, which
    // is why it stays visible, but the number is his and the sentence should say so in his own terms.
    notes: {
      'dieboard-tight-bridge':
        ' This bridge is your DxPT, 2 x board thickness, which your own table gives as 1.00 mm on a 0.50 board. It is drawn exactly as your parameter says. The 1.8 mm is our own number, not published by Marbach, Esko or Heidelberg, so this line reports the measurement and asks for no change.',
      'dieboard-tight-vgap':
        ' This gap is your DxPT, 2 x board thickness, which your own table gives as 1.00 mm on a 0.50 board. It is drawn exactly as your parameter says. The 3 mm is our own number, not published by Marbach, Esko or Heidelberg, so this line reports the measurement and asks for no change.',
    },
  },
  // The two burger entries below are different from the raised-back tray above: there, his drawing was the
  // calibration for geometry we generate ourselves. Here his drawing IS the geometry, so the calibration is the
  // drawing measured against itself, and every count in it is a finding on his own file rather than on ours.
  //
  // Measured 2026-12-12 by reading his PDF as his own paths (66 paths / 93 segments, and 75 paths / 134 segments)
  // and running the verifier on that: the same kinds and the same counts as our template produces. Then measured
  // again with the template at A/B from 60x60 to 300x400: the counts do not move at all, because the template moves
  // his geometry and adds nothing. That is what makes the count-bounded rule safe here - the first finding beyond
  // his own is a stop, and a real edit that crosses two knives will be the first finding beyond his own.
  'burger-arched-front': {
    reference:
      "Mido's reference 21042800-8d63e763.pdf, the drawing this type is built from, read as his own 66 paths / 93 segments",
    measuredAt: '2026-12-12',
    // His file still produces this one; our drawing no longer does, because tools/_genmasters.ts removes the two
    // R 6.00 arcs whose free end it was (C-221). The count stays his own measurement: the gate licenses up to one,
    // and we now produce none.
    sharedKinds: ['open-outer-endpoint'],
    counts: { 'open-outer-endpoint': 1 },
  },
  'burger-hook-window': {
    reference:
      "Mido's reference 21062004-6173e7f4.pdf, the drawing this type is built from, read as his own 75 paths / 134 segments",
    measuredAt: '2026-12-12, re-measured 2026-12-17',
    // RE-MEASURED 2026-12-17 (tools/scratch/c237-hisKinds.ts: his 21062004 read as his own paths and run through
    // the verifier). The 2026-12-12 record named cut-cut-overlap 4. The verifier now reports those same four doubled
    // lines - (386.00, 41.13), (386.00, 154.00), (216.50, 274.00), (216.50, 10.00) - as part-duplicate-line, because
    // C-129's part-contact check names a doubled line by its own class. His file produces no cut-cut-overlap at all
    // under the current verifier, so that count is 0 and the class stays listed: zero means the first instance is a
    // stop, so the record cannot license a real cut-on-cut overlap we might add later. Our template produces the
    // same two classes at the same four coordinates and nothing else, at four sizes (referenceTemplates.check.ts).
    sharedKinds: ['part-duplicate-line', 'crease-crosses-cut', 'cut-cut-overlap'],
    counts: { 'part-duplicate-line': 4, 'crease-crosses-cut': 4, 'cut-cut-overlap': 0 },
    // A DOUBLED KNIFE IS A FAULT IN HIS MASTER, NOT A CONVENTION (2026-12-22, his words: "draw the correct one"). The
    // downgrade stays so his file is never refused for drawing what it says; the sentence must not tell him his fault
    // is a house style. The coordinates are his own segments, measured 2026-12-22: 8/13/15 are all
    // (49.00, 238.00)->(49.00, 46.00), 38/49 are both (216.50, 274.00)->(229.00, 238.00), 93/104 are both
    // (216.50, 10.00)->(229.00, 46.00), and 21/26 and 22/27 are two collinear rules overlapping 84 mm at x = 386.00.
    notes: {
      'part-duplicate-line':
        ' Your master 21062004 repeats this line: two of its segments carry the same coordinates, so the knife would cut twice along it. We replay your drawing exactly as it is, and this note is here so the repeat is visible - correct it in the master and it disappears from this list.',
    },
  },
};

/**
 * Downgrade the findings this family's reference drawing also produces to warnings, and bring each check's status
 * down with them so the panel and the banner agree with the issue list.
 */
export function calibrateVerificationAgainstReference(
  report: GeometryVerificationReport,
  boxType: string | undefined
): void {
  const cal = boxType ? REFERENCE_CALIBRATIONS[boxType] : undefined;
  if (!cal) return;
  // Bounded by count, not by class. A class being calibrated does not mean every future instance of it in this
  // family is harmless: his drawing produces twenty of these and no more, so the first twenty are his convention
  // and the twenty-first is something we added in a place he never had. Order is fixed (kind, then position) so
  // the same drawing always downgrades the same findings.
  const used: Partial<Record<GeometryVerificationIssue['kind'], number>> = {};
  // Findings of a calibrated kind that the verifier already emits as a warning (a knife bridge is always one)
  // have nothing to downgrade, but they still need the same sentence: a bridge of his own convention read as our
  // defect is exactly the misreading this table exists to stop. Counted separately so this path can never spend
  // the downgrade budget above and let a real fail through.
  const noted: Partial<Record<GeometryVerificationIssue['kind'], number>> = {};
  const ordered = [...report.issues].sort(
    (a, b) => String(a.kind).localeCompare(String(b.kind)) || a.x - b.x || a.y - b.y
  );
  const referenceNote = (kind: GeometryVerificationIssue['kind'], seen: number, limit: number) =>
    cal.notes?.[kind] ??
    ` His own drawing for this family produces the same class of finding (${seen + 1} of the ${limit} it has), so this is the drawing convention talking, not a defect this file adds.`;
  for (const issue of ordered) {
    if (!cal.sharedKinds.includes(issue.kind)) continue;
    const limit = cal.counts[issue.kind] ?? 0;
    if (limit === 0) continue;
    if (issue.severity === 'fail') {
      const seen = used[issue.kind] ?? 0;
      if (seen >= limit) continue;
      used[issue.kind] = seen + 1;
      issue.severity = 'warn';
      issue.detail = `${issue.detail}${referenceNote(issue.kind, seen, limit)}`;
    } else {
      const seen = noted[issue.kind] ?? 0;
      if (seen >= limit) continue;
      noted[issue.kind] = seen + 1;
      issue.detail = `${issue.detail}${referenceNote(issue.kind, seen, limit)}`;
    }
  }
  for (const check of report.checks) {
    if (check.status !== 'fail') continue;
    const stillFailing = report.issues.some((i) => i.checkId === check.id && i.severity === 'fail');
    if (!stillFailing) {
      check.status = 'warn';
      check.metric = `${check.metric} · shared with his drawing`;
    }
  }
  report.overallStatus = report.checks.some((c) => c.status === 'fail')
    ? 'fail'
    : report.checks.some((c) => c.status === 'warn')
      ? 'warn'
      : 'pass';
}
