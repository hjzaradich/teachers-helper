// What the lab kit prints. A lab can be half written: what is empty is left out, with its heading.
import type { LabContent } from '../../../shared/content-formats';
import type { InquiryLevel, Lab, LabRun } from '../../../shared/contract/labs';
import { addDays } from '../../../shared/dates';
import { equipmentFor, scaleMaterials } from '../../../shared/labs/scale';
import {
  amountText,
  daysBeforeText,
  DRAFT_NOTE,
  groupsText,
  LEVELS,
  longDate,
  ROUNDED_NOTE,
  SDS_NOTE,
  sectionsText,
  writtenPrepSteps,
} from '../../../shared/labs/words';
import { html, lines, type SafeHtml } from '../../printing/html';
import type { PrintDoc } from '../../printing/printer';

/** For students, so it never holds answers, teacher notes, notes on what to buy, or the cost. */
export function handout(lab: LabContent, level: InquiryLevel): PrintDoc {
  const precautions = lab.hazards.map(({ hazard, precaution }) => (isWritten(precaution) ? precaution : hazard));
  const questions = askedQuestions(lab).map(({ question }) => html`${typed(question)}${lines(3)}`);
  return {
    title: `${lab.title} - handout, ${LEVELS.find((each) => each.level === level)!.label.toLowerCase()}`,
    body: html`
      <p style="display: flex; gap: 6pt">
        Name <span style="flex: 2; border-bottom: 0.75pt solid #000"></span>
        Date <span style="flex: 1; border-bottom: 0.75pt solid #000"></span>
      </p>
      <h1>${lab.title}</h1>
      ${isWritten(lab.drivingQuestion) ? html`<p><strong>Question:</strong> ${typed(lab.drivingQuestion)}</p>` : null}
      ${whatToCollect(lab)}
      ${part('Stay safe', bullets(precautions))}
      ${part('What to do', [...paragraphs(lab.procedures[level].intro), ...steps(lab, level)])}
      ${level === 'full' ? part('Results', lab.dataTables.flatMap(tableToFill)) : ROOM_TO_PLAN}
      ${part('Questions', numbered(questions))}`,
  };
}

// Kept together, or the heading could end a page with a single line under it.
const ROOM_TO_PLAN = html`
  <div style="break-inside: avoid"><h2>Your plan</h2>${lines(12)}</div>
  <h2>Your data table</h2>
  <div class="draw"></div>`;

/** The one page of a lab that is printed before its safety check is done. */
export function teacherNotes({ content, verified }: Lab): PrintDoc {
  const answers = askedQuestions(content).map(
    ({ question, answer }) => html`<strong>${typed(question)}</strong><br>${typed(answer)}`,
  );
  const unasked = content.analysisQuestions.filter(({ question, answer }) => !isWritten(question) && isWritten(answer));
  return {
    title: `${content.title} - teacher notes`,
    body: html`
      ${verified ? null : html`<p class="notice">${DRAFT_NOTE}</p>`}
      <h1>${content.title}</h1>
      <p><strong>Teacher notes.</strong> The answers are in here, so this is not for students.</p>
      ${LEVELS.map(({ level, label }) =>
        part(level === 'full' ? 'Steps' : `Steps: ${label.toLowerCase()}`, steps(content, level)),
      )}
      ${part('Hazards', bullets(content.hazards.map(({ hazard, precaution }) => `${hazard}\n${precaution}`)))}
      ${part('Answers', [
        ...numbered(answers),
        ...unasked.map(({ answer }) => html`<p>An answer that has no question yet: ${typed(answer)}</p>`),
      ])}
      ${part('Notes', paragraphs(content.teacherNotes))}
      ${part('Prep steps', bullets(prepInOrder(content).map((step) => `${daysBeforeText(step.daysBefore)}: ${step.text}`)))}`,
  };
}

/** Dates are counted from the day of the run, also if that puts one in the past. */
export function prepSheet(lab: LabContent, run: LabRun): PrintDoc {
  const materials = scaleMaterials(lab, run).filter(({ name, note, sds }) => isWritten(name + note) || sds);
  const equipment = equipmentFor(lab, run.groupsPerSection).filter(({ name, note }) => isWritten(name + note));
  return {
    title: `${lab.title} - prep sheet, ${run.date}`,
    body: html`
      <h1>${lab.title}</h1>
      <p>
        <strong>Prep sheet for ${longDate(run.date)}</strong><br>
        ${sectionsText(run.sections)}, ${groupsText(run.groupsPerSection)}, ${run.sparePercent}% spare
      </p>
      ${part('Materials for all sections, with the spare', [
        ...tickTable(
          ['Material', 'Amount', 'Note'],
          materials.map(({ name, text, note, sds }) => [
            named(name),
            html`<span style="white-space: nowrap">${text}</span>`,
            html`${sds ? html`<strong>${SDS_NOTE}</strong> ` : null}${typed(note)}`,
          ]),
        ),
        ...(materials.length > 0 ? [html`<p>${ROUNDED_NOTE}</p>`] : []),
      ])}
      ${part(
        'Equipment, used again by each section',
        tickTable(
          ['Equipment', 'How many', 'Note'],
          equipment.map(({ name, count, note }) => [named(name), html`${count}`, typed(note)]),
        ),
      )}
      ${part(
        'Prep steps',
        tickTable(
          ['Day', 'What to do'],
          prepInOrder(lab).map(({ text, daysBefore }) => [
            html`${longDate(addDays(run.date, -daysBefore))}`,
            typed(text),
          ]),
        ),
      )}`,
  };
}

/**
 * Amounts only where they are for one group. What groups share is named without one: the number in the
 * lab is for the whole class, or a part of a thing. What is for the teacher is left out.
 */
function whatToCollect(lab: LabContent): SafeHtml {
  const items = [
    ...lab.materials.map((item) => ({ ...item, amount: item.per === 'group' ? amountText(item) : null })),
    ...lab.equipment.map((item) => ({
      ...item,
      amount: Number.isInteger(item.perGroup) ? String(item.perGroup) : null,
    })),
  ].filter(({ name, note }) => isWritten(name) && !/^for the teacher\b/i.test(note.trim()));
  const own = items.filter(({ amount }) => amount !== null).map(({ name, amount }) => `${name}: ${amount}`);
  const shared = items.filter(({ amount }) => amount === null).map(({ name }) => name);
  return html`
    ${part('Materials for one group', bullets(own, 2))}
    ${part('Shared by the class', bullets(shared, 2))}`;
}

const WIDE = 7;
const ROWS_TO_ADD = 5;

/** With smaller text if there are many columns. Without rows of its own it gets some to write in. */
function tableToFill({ title, columns, rows }: LabContent['dataTables'][number]): SafeHtml[] {
  if (![...columns, ...rows.flat()].some(isWritten)) return [];
  const filled = rows.length > 0 ? rows : Array.from({ length: ROWS_TO_ADD }, () => columns.map(() => ''));
  const table = html`
    <table class="fill">
      <thead><tr>${columns.map((column) => html`<th>${column}</th>`)}</tr></thead>
      <tbody>${filled.map((cells) => html`<tr>${cells.map((cell) => html`<td>${cell}</td>`)}</tr>`)}</tbody>
    </table>`;
  return [
    html`${isWritten(title) ? html`<h3>${title}</h3>` : null}
      ${columns.length >= WIDE ? html`<div style="font-size: 8pt">${table}</div>` : table}`,
  ];
}

const isWritten = (text: string): boolean => text.trim() !== '';

/** Keeps the lines she typed. */
const typed = (text: string): SafeHtml =>
  html`${text
    .trim()
    .split('\n')
    .map((line, i) => (i === 0 ? html`${line}` : html`<br>${line}`))}`;

const named = (name: string): SafeHtml => html`${isWritten(name) ? name : 'No name yet'}`;

/** One for each block of text between empty lines. */
const paragraphs = (text: string): SafeHtml[] =>
  text.split(/\n\s*\n/).filter(isWritten).map((block) => html`<p>${typed(block)}</p>`);

/** A heading with what is under it, or nothing at all. */
const part = (title: string, content: SafeHtml[]): SafeHtml =>
  content.length > 0 ? html`<h2>${title}</h2>${content}` : html``;

function bullets(texts: string[], columns: 1 | 2 = 1): SafeHtml[] {
  const items = texts.filter(isWritten).map((text) => html`<li>${typed(text)}</li>`);
  if (items.length === 0) return [];
  return [columns === 2 ? html`<ul style="columns: 2">${items}</ul>` : html`<ul>${items}</ul>`];
}

const numbered = (items: SafeHtml[]): SafeHtml[] =>
  items.length > 0 ? [html`<ol class="steps">${items.map((item) => html`<li>${item}</li>`)}</ol>`] : [];

const steps = (lab: LabContent, level: InquiryLevel): SafeHtml[] =>
  numbered(lab.procedures[level].steps.filter(isWritten).map(typed));

/** Numbered the same on the handout and in the teacher notes. */
const askedQuestions = (lab: LabContent) => lab.analysisQuestions.filter(({ question }) => isWritten(question));

const prepInOrder = (lab: LabContent) => writtenPrepSteps(lab).sort((a, b) => b.daysBefore - a.daysBefore);

/** A table with a box to tick in front of each row. */
function tickTable(columns: string[], rows: SafeHtml[][]): SafeHtml[] {
  if (rows.length === 0) return [];
  const body = rows.map(
    (cells) => html`<tr><td><span class="tick"></span></td>${cells.map((cell) => html`<td>${cell}</td>`)}</tr>`,
  );
  return [
    html`
      <table>
        <thead><tr><th>Done</th>${columns.map((column) => html`<th>${column}</th>`)}</tr></thead>
        <tbody>${body}</tbody>
      </table>`,
  ];
}
