// A lab as one page of Markdown, for the export. It holds everything in the lab and reads well as plain text too.
import type { LabContent } from '../../../shared/content-formats';
import type { Lab, LabRun } from '../../../shared/contract/labs';
import { localDate } from '../../../shared/dates';
import {
  amountText,
  costText,
  daysBeforeText,
  DRAFT_NOTE,
  groupsText,
  isWritten,
  LEVELS,
  longDate,
  PER_TEXT,
  perGroupText,
  periodsText,
  SAFETY_STEPS,
  SDS_NOTE,
  sectionsText,
  spareText,
  writtenPrepSteps,
} from '../../../shared/labs/words';
import { safetySteps } from '../../content';

/** Two labs can have the same file name. What is empty is left out, with its heading. */
export function labMarkdown(lab: Lab): { fileName: string; text: string } {
  const { content } = lab;
  const blocks = [
    ...(lab.verified ? [] : [DRAFT_NOTE]),
    `# ${heading(content.title)}`,
    ...paragraphs(content.drivingQuestion, content.summary),
    ...bullets(facts(content)),
    ...part('Safety check', safetyCheck(lab)),
    ...part('Hazards', bullets(content.hazards.map(hazardText))),
    ...part('Materials', bullets(content.materials.map(materialText))),
    ...part('Equipment', bullets(content.equipment.map(equipmentText))),
    ...part('Prep steps', bullets(prepTexts(content))),
    ...part('Procedures', procedures(content)),
    ...part('Data tables', content.dataTables.flatMap(dataTable)),
    ...part('Analysis questions', questions(content)),
    ...part('Teacher notes', paragraphs(content.teacherNotes)),
    ...part('Planned dates', bullets(lab.runs.map(runText))),
  ];
  return page(content.title, blocks);
}

/** For a lab whose text is damaged. `stored` is that text. */
export function unreadableLab(title: string, stored: string): { fileName: string; text: string } {
  // Longer than any row of backticks in the text, so that none of them ends it.
  const fence = '`'.repeat(Math.max(2, ...(stored.match(/`+/g) ?? []).map(({ length }) => length)) + 1);
  return page(title, [
    'This lab could not be read, so this page holds its text as it is stored.',
    `# ${heading(title)}`,
    `${fence}\n${stored}\n${fence}`,
  ]);
}

function page(title: string, blocks: string[]): { fileName: string; text: string } {
  const apart = blocks.flatMap((block, i) =>
    // Two lists with nothing between them would be read as one.
    block.startsWith('- ') && /^- /m.test(blocks[i - 1] ?? '') ? ['<!-- -->', block] : [block],
  );
  return { fileName: `${fileBase(title)}.md`, text: `${apart.join('\n\n')}\n` };
}

const facts = ({ topic, periods, studentsPerGroup, costPerGroup }: LabContent): string[] => [
  ...(isWritten(topic) ? [`Topic: ${topic}`] : []),
  `Time: ${periodsText(periods)}`,
  `Students per group: ${studentsPerGroup}`,
  ...(costPerGroup === null ? [] : [`Cost per group: ${costText(costPerGroup)}`]),
];

function safetyCheck({ safety }: Lab): string[] {
  const complete = SAFETY_STEPS.every((step) => safety[step]);
  const steps = safetySteps.map(({ key, title }) => {
    const time = safety[key];
    return `${title}: ${time ? `done on ${longDate(localDate(new Date(time)))}` : 'not done yet'}`;
  });
  return [`The safety check is ${complete ? 'complete' : 'not complete'}.`, ...bullets(steps)];
}

const hazardText = ({ hazard, precaution }: LabContent['hazards'][number]): string =>
  written(hazard, isWritten(precaution) && `What students do: ${precaution}`);

const materialText = (item: LabContent['materials'][number]): string =>
  written(`${named(item.name)}: ${amountText(item)} ${PER_TEXT[item.per]}`, item.sds && SDS_NOTE, item.note);

const equipmentText = ({ name, perGroup, note }: LabContent['equipment'][number]): string =>
  written(`${named(name)}: ${perGroupText(perGroup)}`, note);

/** The first to be done comes first. */
const prepTexts = (lab: LabContent): string[] =>
  writtenPrepSteps(lab)
    .sort((a, b) => b.daysBefore - a.daysBefore)
    .map(({ text, daysBefore }) => `${daysBeforeText(daysBefore)}: ${text}`);

const procedures = (lab: LabContent): string[] =>
  LEVELS.flatMap(({ level, label }) => {
    const { intro, steps } = lab.procedures[level];
    return part(label, [...paragraphs(intro), ...numbered(steps)], 3);
  });

/** Numbered as on the handout, so an answer without a question comes after the list. */
function questions({ analysisQuestions }: LabContent): string[] {
  const asked = analysisQuestions.filter(({ question }) => isWritten(question));
  const unasked = analysisQuestions.filter(({ question, answer }) => !isWritten(question) && isWritten(answer));
  return [
    ...numbered(asked.map(({ question, answer }) => written(question, isWritten(answer) && `Answer: ${answer}`))),
    ...paragraphs(...unasked.map(({ answer }) => `An answer that has no question yet: ${answer}`)),
  ];
}

function dataTable({ title, columns, rows }: LabContent['dataTables'][number]): string[] {
  const named = isWritten(title) ? [`### ${heading(title)}`] : [];
  return [columns, ...rows].flat().some(isWritten) ? [...named, table([columns, ...rows])] : named;
}

const runText = ({ date, sections, groupsPerSection, sparePercent }: LabRun): string =>
  `${longDate(date)}: ${sectionsText(sections)}, ${groupsText(groupsPerSection)}, ${spareText(sparePercent)}`;

const named = (name: string): string => (isWritten(name) ? name.trim() : 'No name yet');

/** Those that say something, each on a line of its own. */
const written = (...texts: (string | false)[]): string => texts.filter((text) => text && isWritten(text)).join('\n');

// From here on: Markdown. Each of these takes texts as they were typed.

/** A heading with what is under it, or nothing at all. */
const part = (title: string, content: string[], level: 2 | 3 = 2): string[] =>
  content.length > 0 ? [`${'#'.repeat(level)} ${title}`, ...content] : [];

const paragraphs = (...texts: string[]): string[] => texts.filter(isWritten).map(typed);

const bullets = (texts: string[]): string[] => list(texts, () => '- ');

const numbered = (texts: string[]): string[] => list(texts, (i) => `${i + 1}. `);

function list(texts: string[], marker: (i: number) => string): string[] {
  const items = texts.filter(isWritten).map((text, i) => {
    // Lines that are not as far in as the text of the item would end the list.
    const indent = ' '.repeat(marker(i).length);
    return marker(i) + typed(text).replace(/\n(?=[^\n])/g, `\n${indent}`);
  });
  return items.length > 0 ? [items.join('\n')] : [];
}

/** The first row holds the headings. The columns line up in plain text too. */
function table(rows: string[][]): string {
  const cells = rows.map((row) =>
    row.map((cell) => linesOf(cell).map(escaped).join(' <br> ').replaceAll('|', '\\|')),
  );
  const widths = cells[0]!.map((_, column) => Math.max(3, ...cells.map((row) => row[column]!.length)));
  const [head, ...body] = cells.map((row) => `| ${row.map((cell, i) => cell.padEnd(widths[i]!)).join(' | ')} |`);
  return [head, `| ${widths.map((width) => '-'.repeat(width)).join(' | ')} |`, ...body].join('\n');
}

/** On one line. A # at the end would be taken for the end of the heading. */
const heading = (text: string): string => escaped(linesOf(text).join(' ')).replace(/(?<=^| )#+$/, '\\$&');

/** A line that is meant as an item of a list. One with nothing but marks is not. */
const LIST_ITEM = /^-\s+(.*[^-:|\s].*)$/;

/**
 * Keeps the lines, the empty lines between them, and lists with "- ", also one inside another.
 * Two spaces at the end of a line are a line break.
 */
function typed(text: string): string {
  let out = '';
  // How far in she typed each list item that the line before is part of, the outermost first.
  const items: number[] = [];
  let emptyBefore = false;
  for (const raw of rawLinesOf(text)) {
    const line = raw.trim();
    if (!line) {
      emptyBefore = true;
      continue;
    }
    const indent = /^\s*/.exec(raw)![0].replaceAll('\t', '    ').length;
    const depthBefore = items.length;
    while (items.length > 0 && items.at(-1)! >= indent) items.pop();
    const [, item] = LIST_ITEM.exec(line) ?? [];
    // Without an empty line, a line after a list would be read as part of its last item.
    const apart = emptyBefore || (item === undefined && items.length < depthBefore);
    if (out) out += apart ? '\n\n' : item === undefined ? '  \n' : '\n';
    out += '  '.repeat(items.length) + (item === undefined ? escapedLine(line) : `- ${escapedLine(item)}`);
    if (item !== undefined) items.push(indent);
    emptyBefore = false;
  }
  return out;
}

const rawLinesOf = (text: string): string[] =>
  text
    .replaceAll('\0', '')
    .trim()
    .split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/);

const linesOf = (text: string): string[] => rawLinesOf(text).map((line) => line.trim());

/** What only has a meaning at the start of a line: headings, lists, quotes, rules, and the line under a heading or in a table. */
const LINE_START = /^(?:#{1,6}(?=\s|$)|[-+*](?=\s|$)|>|=+$|[-:|\s]*-[-:|\s]*$|[*_][*_\s]*$)/;

const escapedLine = (line: string): string =>
  LINE_START.test(line) && !escaped(line).startsWith('\\')
    ? `\\${escaped(line)}`
    : escaped(line).replace(/^(\d{1,9})(?=[.)](?:\s|$))/, '$1\\');

/** Puts a backslash only where Markdown would see something else than she typed, to keep it readable as plain text. */
function escaped(line: string): string {
  return line
    .replace(/[\\`[]|<(?=[a-z/!?]|\S*@)|&(?=#?\w+;)|\*+|_+|~+/gi, (found, at: number) => {
      const before = line.slice(0, at);
      const after = line.slice(at + found.length);
      const asTyped =
        (/[*_]/.test(found) && /(?:^|\s)$/.test(before) && /^(?:\s|$)/.test(after)) ||
        (found.startsWith('_') && /[\p{L}\p{N}]$/u.test(before) && /^[\p{L}\p{N}]/u.test(after)) ||
        // About, as in "~5 mL". Only one that ends a word can strike something out, and three start a block of code.
        (/^~~?$/.test(found) && /(?:^|\s)$/.test(before));
      return asTyped ? found : found.replace(/./g, '\\$&');
    });
}

// Without the ending and the number that one of two equal names gets. File systems allow 255, but Windows
// limits the whole path too, and she may choose a folder deep inside others.
const MAX_NAME_BYTES = 100;

// What Windows keeps for itself, also with something after a dot.
const RESERVED = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i;

/** A title without what a Mac or Windows refuses in a file name. */
function fileBase(title: string): string {
  const clean = title
    // Also halves of characters and ones that do not exist, which a Mac can refuse.
    .replace(/[\p{Cc}\p{Cs}\p{Cn}/\\:*?"<>|]+/gu, ' ')
    .replace(/\s+/g, ' ')
    // A dot in front hides the file, and Windows drops one at the end.
    .replace(/^[. ]+|[. ]+$/g, '');
  const safe = RESERVED.test(clean) ? `Lab ${clean}` : clean;
  let name = '';
  // By whole characters as she sees them, so that an accent or emoji is not cut in two.
  for (const { segment } of new Intl.Segmenter().segment(safe)) {
    if (Buffer.byteLength(name + segment) > MAX_NAME_BYTES) break;
    name += segment;
  }
  return name.replace(/[. ]+$/, '') || 'Lab';
}
