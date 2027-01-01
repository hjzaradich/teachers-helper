// Outlines and question sets on paper and as Markdown. Each of these takes a draft she has approved.
import type { LessonOutline, QuestionSet } from '../../../shared/draft-formats';
import { SEGMENT_WORDS, startTimes } from '../../../shared/plans/words';
import { html, lines, type SafeHtml } from '../../printing/html';
import type { PrintDoc } from '../../printing/printer';

type Day = LessonOutline['days'][number];
type Segment = Day['segments'][number];
type CheckIn = QuestionSet['checkIns'][number];

/** Everything the segments use, each thing once, as it was first written. */
function toPrepare({ days }: LessonOutline): string[] {
  const found = new Map<string, string>();
  for (const name of days.flatMap((day) => day.segments).flatMap((segment) => segment.uses)) {
    const key = name.toLowerCase();
    if (!found.has(key)) found.set(key, name);
  }
  return [...found.values()];
}

/** The choice with its letter. */
const lettered = (choice: string, i: number): string => `${String.fromCharCode(65 + i)}. ${choice}`;

/** With the letter of the choice it is. An answer that is not one of them stands as it is. */
function answerText({ choices, answer }: CheckIn): string {
  const at = choices.indexOf(answer);
  return at < 0 ? answer : lettered(answer, at);
}

// On paper.

/** Keeps the line breaks that were typed. Nothing else may stand between the tags. */
const asTyped = (text: string): SafeHtml => html`<span style="white-space: pre-line">${text}</span>`;

/** Claude often puts the number in the title itself. */
const dayName = (title: string, index: number): string =>
  /^day\s*\d/i.test(title) ? title : `Day ${index + 1}: ${title}`;

/**
 * One row, so that it stays on one page where it fits. What is said and done has the whole width: side by
 * side in columns, the longest one leaves the others mostly empty and a day runs to many more pages.
 */
function segmentRow(segment: Segment, start: number): SafeHtml {
  return html`<tr>
    <td>Minute ${start}<br>${segment.minutes} min<br>${SEGMENT_WORDS[segment.kind]}</td>
    <td>
      <p><strong>${segment.title}</strong></p>
      <p><strong>You do:</strong> ${asTyped(segment.teacherDoes)}</p>
      <p><strong>Students do:</strong> ${asTyped(segment.studentsDo)}</p>
      ${segment.uses.length > 0 ? html`<p><strong>Needed:</strong> ${segment.uses.join(', ')}</p>` : ''}
      ${segment.checkIns.map(
        ({ question, answer, misconception }) => html`<p>
          <strong>Check-in:</strong> ${asTyped(question)}<br><strong>Answer:</strong> ${asTyped(answer)}
          ${misconception ? html`<br><em>Brings out: ${misconception}</em>` : ''}</p>`,
      )}
    </td>
  </tr>`;
}

function dayPage({ title, segments }: Day, index: number): SafeHtml {
  const starts = startTimes(segments);
  // The day is in the headings of the table, so that it is repeated on a second page.
  return html`<section style="${index > 0 ? 'break-before: page' : ''}">
    <table style="table-layout: fixed; font-size: 10pt">
      <colgroup><col style="width: 14%"><col></colgroup>
      <thead>
        <tr><th colspan="2" style="font-size: 13pt">${dayName(title, index)}</th></tr>
        <tr><th>Time</th><th>What happens</th></tr>
      </thead>
      <tbody>${segments.map((segment, i) => segmentRow(segment, starts[i]!))}</tbody>
    </table>
  </section>`;
}

export function outlineDoc(outline: LessonOutline): PrintDoc {
  const needed = toPrepare(outline);
  return {
    title: outline.title,
    body: html`
      <h1>${outline.title}</h1>
      <p>Topic: ${outline.topic}</p>
      <p>${asTyped(outline.summary)}</p>
      <h2>Students will be able to</h2>
      <ul>${outline.objectives.map((objective) => html`<li>${objective}</li>`)}</ul>
      ${needed.length > 0 ? html`<h2>To prepare</h2><ul class="ticks" style="columns: 2">${needed.map((name) => html`<li>${name}</li>`)}</ul>` : ''}
      ${outline.days.map(dayPage)}`,
  };
}

/** Without answers, nothing on the page says or hints what is right, so it can go to students. */
export function questionsDoc(set: QuestionSet, { answers }: { answers: boolean }): PrintDoc {
  const hooks = set.hooks.map(
    ({ question, howToUse, listenFor }) => html`<li>
      <div style="break-inside: avoid">${asTyped(question)}
        ${answers
          ? html`<p><strong>How to run it:</strong> ${asTyped(howToUse)}<br><strong>Listen for:</strong> ${asTyped(listenFor)}</p>`
          : lines(3)}
      </div></li>`,
  );
  const checkIns = set.checkIns.map(
    (checkIn) => html`<li>
      <div style="break-inside: avoid">${asTyped(checkIn.question)}
        ${checkIn.choices.length > 0
          ? html`<ol type="A">${checkIn.choices.map((choice) => html`<li>${choice}</li>`)}</ol>`
          : answers
            ? ''
            : lines(3)}
        ${answers
          ? html`<p><strong>Answer:</strong> ${asTyped(answerText(checkIn))}<br><strong>Why:</strong> ${asTyped(checkIn.explanation)}</p>`
          : ''}
      </div></li>`,
  );
  return {
    // Two copies of a set are two files.
    title: answers ? `${set.title} (answers)` : set.title,
    body: html`
      ${answers ? html`<p class="notice">Your copy, with answers. Do not hand it out.</p>` : ''}
      <h1>${set.title}</h1>
      ${answers ? '' : html`<p>Name: ____________________</p>`}
      ${hooks.length > 0 ? html`<h2>Opening questions</h2><ol class="steps">${hooks}</ol>` : ''}
      ${checkIns.length > 0 ? html`<h2>Check-in questions</h2><ol class="steps">${checkIns}</ol>` : ''}`,
  };
}

// As Markdown. It reads well as plain text too.

export function outlineMarkdown(outline: LessonOutline): string {
  const days = outline.days.flatMap(({ title, segments }, index) => {
    const starts = startTimes(segments);
    return [
      `## ${heading(dayName(title, index))}`,
      ...segments.flatMap((segment, i) => [
        `### ${heading(`Minute ${starts[i]}: ${segment.title}`)}`,
        typed(`${SEGMENT_WORDS[segment.kind]}, ${segment.minutes} min`),
        typed(`You do: ${segment.teacherDoes}`),
        typed(`Students do: ${segment.studentsDo}`),
        ...(segment.uses.length > 0 ? [typed(`Needed: ${segment.uses.join(', ')}`)] : []),
        ...segment.checkIns.map(({ question, answer, misconception }) =>
          typed(
            [`Check-in: ${question}`, `Answer: ${answer}`, misconception && `Brings out: ${misconception}`]
              .filter(Boolean)
              .join('\n'),
          ),
        ),
      ]),
    ];
  });
  return page([
    `# ${heading(outline.title)}`,
    typed(`Topic: ${outline.topic}`),
    typed(outline.summary),
    ...part('Students will be able to', list(outline.objectives)),
    ...part('To prepare', list(toPrepare(outline))),
    ...days,
  ]);
}

/** The teacher's copy, with the answers. */
export function questionsMarkdown(set: QuestionSet): string {
  const hooks = set.hooks.flatMap(({ question, howToUse, listenFor }, i) => [
    `### ${heading(`Opening question ${i + 1}`)}`,
    typed(question),
    typed(`How to run it: ${howToUse}`),
    typed(`Listen for: ${listenFor}`),
  ]);
  const checkIns = set.checkIns.flatMap((checkIn, i) => [
    `### ${heading(`Check-in ${i + 1}`)}`,
    typed(checkIn.question),
    ...list(checkIn.choices.map(lettered)),
    typed(`Answer: ${answerText(checkIn)}`),
    typed(`Why: ${checkIn.explanation}`),
  ]);
  return page([
    `# ${heading(set.title)}`,
    ...part('Opening questions', hooks),
    ...part('Check-in questions', checkIns),
  ]);
}

const page = (blocks: string[]): string => `${blocks.join('\n\n')}\n`;

/** A heading with what is under it, or nothing at all. */
const part = (title: string, content: string[]): string[] => (content.length > 0 ? [`## ${title}`, ...content] : []);

// Lines that are not as far in as the text of the item would end the list.
const list = (items: string[]): string[] =>
  items.length > 0 ? [items.map((item) => `- ${typed(item).replace(/\n(?=[^\n])/g, '\n  ')}`).join('\n')] : [];

// The escaping follows the Markdown export of labs.

/** On one line. A # at the end would be taken for the end of the heading. */
const heading = (text: string): string => escaped(linesOf(text).join(' ')).replace(/(?<=^| )#+$/, '\\$&');

/** Keeps the lines and the empty lines between them. Two spaces at the end of a line are a line break. */
const typed = (text: string): string =>
  linesOf(text)
    .map(escapedLine)
    .join('  \n')
    .replace(/ {2}\n(?: {2}\n)+/g, '\n\n');

const linesOf = (text: string): string[] =>
  text
    .replaceAll('\0', '')
    .trim()
    .split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/)
    .map((line) => line.trim());

/** What only has a meaning at the start of a line: headings, lists, quotes, rules, and the line under a heading or in a table. */
const LINE_START = /^(?:#{1,6}(?=\s|$)|[-+*](?=\s|$)|>|=+$|[-:|\s]*-[-:|\s]*$|[*_][*_\s]*$)/;

const escapedLine = (line: string): string =>
  LINE_START.test(line) && !escaped(line).startsWith('\\')
    ? `\\${escaped(line)}`
    : escaped(line).replace(/^(\d{1,9})(?=[.)](?:\s|$))/, '$1\\');

/** Puts a backslash only where Markdown would see something else than was typed, to keep it readable as plain text. */
function escaped(line: string): string {
  return line.replace(/[\\`[]|<(?=[a-z/!?]|\S*@)|&(?=#?\w+;)|\*+|_+|~+/gi, (found, at: number) => {
    const before = line.slice(0, at);
    const after = line.slice(at + found.length);
    const plain =
      (/[*_]/.test(found) && /(?:^|\s)$/.test(before) && /^(?:\s|$)/.test(after)) ||
      (found.startsWith('_') && /[\p{L}\p{N}]$/u.test(before) && /^[\p{L}\p{N}]/u.test(after)) ||
      // About, as in "~5 mL". Only one that ends a word can strike something out, and three start a block of code.
      (/^~~?$/.test(found) && /(?:^|\s)$/.test(before));
    return plain ? found : found.replace(/./g, '\\$&');
  });
}
