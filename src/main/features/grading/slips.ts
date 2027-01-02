// The feedback slips of one class: one for each student who is scored or missing.
import type { CommentUse, ScoreEntry, ScoreSheet } from '../../../shared/contract/grading';
import { fullNames } from '../../../shared/grading/full-names';
import { total, type Criterion } from '../../../shared/grading/percent';
import { longDate } from '../../../shared/labs/words';
import { PlainError } from '../../plain-error';
import { html, type SafeHtml } from '../../printing/html';
import type { PrintDoc } from '../../printing/printer';

type Sheet = ScoreSheet & { day: string };

/** The sheet must be a final one: see `finalSheet`. */
export function slips(sheet: Sheet): PrintDoc {
  const entries = sheet.entries.filter((e) => e.status === 'scored' || e.status === 'missing');
  if (entries.length === 0) throw new PlainError('No student in this class has a slip.');
  const nameOf = fullNames(sheet.entries.map((e) => e.student));
  return {
    title: `${sheet.title} - ${sheet.className} - feedback slips`,
    body: html`${entries.map((entry, i) => slip(sheet, entry, nameOf(entry.student), i === 0))}`,
  };
}

// Kept on one page where it fits on one. The dashed line is where to cut.
const WHOLE = 'break-inside: avoid; padding-bottom: 12pt';
const CUT = `${WHOLE}; padding-top: 12pt; border-top: 1pt dashed #000`;

function slip(sheet: Sheet, entry: ScoreEntry, name: string, first: boolean): SafeHtml {
  const { student, status, late, comments } = entry;
  const { criteria } = sheet.rubric;
  const missing = status === 'missing';
  const weighted = criteria.some((c) => c.weight !== 1);
  const on = (criterion: Criterion) => comments.filter((c) => c.criterionId === criterion.id);
  // Also what was said about a criterion that is no longer in the rubric.
  const overall = comments.filter((c) => !criteria.some((criterion) => criterion.id === c.criterionId));
  const sum = missing ? null : total(criteria, entry.levels);

  const part = (criterion: Criterion): SafeHtml => {
    if (missing && on(criterion).length === 0) return html``;
    const level = missing ? undefined : criterion.levels.find((l) => l.id === entry.levels[criterion.id]);
    return html`<div style="margin-bottom: 6pt">
      <p style="margin: 0"><strong>${criterion.name}</strong>${weighted && !missing ? ` (weight ${criterion.weight})` : null}${
        level ? `: ${level.points} ${level.points === 1 ? 'point' : 'points'}` : null
      }</p>
      ${level?.description ? html`<p style="margin: 0">${level.description}</p>` : null}
      ${on(criterion).map(said)}
    </div>`;
  };

  return html`<section style="${first ? WHOLE : CUT}">
    ${student.practice ? html`<p style="font-size: 9pt">Practice class: these students are made up.</p>` : null}
    <h2 style="margin-top: 0">${name}</h2>
    <p>${sheet.title} · ${sheet.className} · ${longDate(sheet.day)}</p>
    ${missing ? html`<p><strong>Missing</strong></p>` : null}
    ${late ? html`<p><strong>Late</strong></p>` : null}
    ${criteria.map(part)}
    ${overall.length > 0 ? html`<p style="margin: 0"><strong>Comments</strong></p>${overall.map(said)}` : null}
    ${sum ? html`<p style="margin: 8pt 0 0"><strong>Total: ${sum.points} of ${sum.outOf}, ${sum.percent}%</strong></p>` : null}
  </section>`;
}

// Nothing but the words inside, because the line breaks she typed are kept.
const said = ({ text }: CommentUse): SafeHtml =>
  html`<p style="margin: 2pt 0 0; padding-left: 8pt; border-left: 2pt solid #000; white-space: pre-wrap">${text}</p>`;
