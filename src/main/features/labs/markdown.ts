// A lab as one page of Markdown, for the export. It holds everything in the lab and reads well as plain text too.
import type { LabContent } from '../../../shared/content-formats';
import type { Lab, LabRun } from '../../../shared/contract/labs';
import { localDate } from '../../../shared/dates';
import {
  amountText,
  askedQuestions,
  costText,
  daysBeforeText,
  DRAFT_NOTE,
  groupsText,
  isWritten,
  LEVELS,
  longDate,
  named,
  PER_TEXT,
  perGroupText,
  periodsText,
  SAFETY_STEPS,
  SDS_NOTE,
  sectionsText,
  spareText,
  UNASKED_LABEL,
  unaskedAnswers,
  writtenPrepSteps,
} from '../../../shared/labs/words';
import { safetySteps } from '../../content';
import { bullets, heading, numbered, pageOf, paragraphs, part, table } from '../../markdown-text';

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

const page = (title: string, blocks: string[]): { fileName: string; text: string } => ({
  fileName: `${fileBase(title)}.md`,
  text: pageOf(blocks),
});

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

const prepTexts = (lab: LabContent): string[] =>
  writtenPrepSteps(lab).map(({ text, daysBefore }) => `${daysBeforeText(daysBefore)}: ${text}`);

const procedures = (lab: LabContent): string[] =>
  LEVELS.flatMap(({ level, label }) => {
    const { intro, steps } = lab.procedures[level];
    return part(label, [...paragraphs(intro), ...numbered(steps)], 3);
  });

const questions = (lab: LabContent): string[] => [
  ...numbered(
    askedQuestions(lab).map(({ question, answer }) => written(question, isWritten(answer) && `Answer: ${answer}`)),
  ),
  ...paragraphs(...unaskedAnswers(lab).map((answer) => `${UNASKED_LABEL} ${answer}`)),
];

function dataTable({ title, columns, rows }: LabContent['dataTables'][number]): string[] {
  const name = isWritten(title) ? [`### ${heading(title)}`] : [];
  return [columns, ...rows].flat().some(isWritten) ? [...name, table([columns, ...rows])] : name;
}

const runText = ({ date, sections, groupsPerSection, sparePercent }: LabRun): string =>
  `${longDate(date)}: ${sectionsText(sections)}, ${groupsText(groupsPerSection)}, ${spareText(sparePercent)}`;

/** Those that say something, each on a line of its own. */
const written = (...texts: (string | false)[]): string => texts.filter((text) => text && isWritten(text)).join('\n');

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
