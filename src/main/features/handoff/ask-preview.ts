import type { z } from 'zod';
import type { HandoffInvoke } from '../../../shared/contract/handoff';
import { numberText } from '../../../shared/labs/words';
import { forClaude, type HandoffJob } from '../../handoff/formats';
import type { JOB_TYPES, JobTypeName } from '../../handoff/job-types';
import { TOO_LONG } from './ask-directions';
import { directionsFile } from './ask-materials';
import type { StoredJob } from './store';

// What goes to Claude, in words for her: a field that is on a form has the same name here. It is made from the job as it is kept, because that is what is sent.

type Preview = HandoffInvoke['handoff:preview'][1][number];
type Told = Preview['told'];
type Input<T extends JobTypeName> = z.infer<(typeof JOB_TYPES)[T]['input']>;

/** With a place for every field, so that one which is added to a job does not compile until it is told here too. */
type Tell = { [T in JobTypeName]: { [Field in keyof Input<T>]-?: (value: Input<T>[Field]) => Told } };

const NOT_SAID = 'not said';
const DIRECTIONS = 'Directions';
const ONLY_THE_BEGINNING = 'Only the beginning of this file goes to Claude.';

const row = (label: string, text: string): Told => [{ label, text: text.trim() === '' ? NOT_SAID : text }];
const text = (label: string) => (value: string) => row(label, value);
/** One on each line. */
const list = (label: string, none = NOT_SAID) => (values: string[]) => row(label, values.join('\n') || none);
const count = (label: string, none = NOT_SAID) => (value: number | null) => row(label, value === null ? none : numberText(value));

const idea = text('Idea');
const unit = text('Name of the unit');
const topic = text('Topic');
const notes = text('Anything else');
const classMinutes = count('Minutes in a class');

const TELL: Tell = {
  'lab-draft': {
    unit,
    idea,
    classMinutes,
    periods: count('Class periods'),
    groupsPerSection: count('Groups in a class'),
    studentsPerGroup: count('Students in a group'),
    equipment: list('Equipment you have'),
    budgetPerGroup: (value) => row('Most to spend on one group, in dollars', value === null ? NOT_SAID : dollars(value)),
    notes,
  },
  'rubric-draft': {
    assignment: text('Assignment'),
    directions: text(DIRECTIONS),
    levelsPerCriterion: count('Levels for each criterion'),
    totalPoints: count('Points in all'),
    notes,
  },
  'lesson-outline': {
    topic,
    unit,
    classMinutes,
    days: count('Days'),
    materials: (materials) =>
      materials.length === 0
        ? row('Files from this unit', 'none')
        : materials.flatMap((file) =>
            row(`Your file “${file.title}”`, file.complete ? file.text : `${ONLY_THE_BEGINNING}\n\n${file.text}`),
          ),
    misconceptions: list('Things students got wrong before', 'none'),
    notes,
  },
  'question-set': { unit, topic, hooks: count('Opening questions'), checkIns: count('Check-in questions'), notes },
  'slide-deck': {
    outline: tellOutline,
    day: (value) => row('Slides for', value === null ? 'all days' : `day ${value}`),
    maxSlides: count('Most slides'),
    notes,
  },
};

/** Every field of a job's input. One without words here, as from another version of the app, is shown as it is. */
export function toldTo(type: JobTypeName, input: HandoffJob['input']): Told {
  const tell = TELL[type] as Record<string, (value: unknown) => Told>;
  return Object.entries(input).flatMap(([field, value]) =>
    Object.hasOwn(tell, field) ? tell[field](value) : row(field, JSON.stringify(value)),
  );
}

export const previewOf = ({ id, type, ask, job, files }: StoredJob): Preview => ({
  jobId: id,
  title: job.title,
  told: toldTo(type, job.input).map((one) => (type === 'rubric-draft' && one.label === DIRECTIONS ? fromFile(ask, one) : one)),
  files: files.map(({ name }) => name),
  instructions: fixedPart(job),
});

const WHY_THE_FILE = {
  'no-text': 'The app cannot read any text in it: it may be a scan or a picture, or have a password.',
  'too-long': `It ${TOO_LONG}.`,
};

/** Says which file the directions are from, or are in. */
function fromFile(ask: StoredJob['ask'], directions: Told[number]): Told[number] {
  const file = directionsFile(ask);
  if (!file) return directions;
  if (file.as === 'text') return { ...directions, label: `${DIRECTIONS}, from your file “${file.name}”` };
  return { ...directions, text: `In your file “${file.name}”, which goes along as it is. ${WHY_THE_FILE[file.as]}` };
}

/** What goes along and is not hers: the same for every request of its kind, but for limits that follow from the form. */
const fixedPart = ({ instructions, outputSchema, outputRules }: HandoffJob): string =>
  [
    'How to do it\n',
    instructions,
    '\n\nAt the top of the request\n',
    forClaude('(the number of the request)'),
    '\n\nThe form that the answer must have\n',
    JSON.stringify(outputSchema, null, 2),
    '\n\nMore rules for the answer\n',
    JSON.stringify(outputRules, null, 2),
    '\n\nThe request also says what kind of draft it asks for and when you sent it, and it has numbers that tell requests apart. ' +
      'Beside it is a READ ME file with the steps for you.',
  ].join('\n');

const dollars = (amount: number): string =>
  `$${Number(amount.toFixed(2)) === amount ? amount.toFixed(2) : numberText(amount)}`;

function tellOutline(outline: Input<'slide-deck'>['outline']): Told {
  return [
    ...row('Lesson outline', outline.title),
    ...row('Topic', outline.topic),
    ...row('How the lesson goes', outline.summary),
    ...row('What students can do by the end', outline.objectives.join('\n')),
    ...outline.days.flatMap((day, i) =>
      row(
        // Many a title says it already.
        new RegExp(`^day ${i + 1}\\b`, 'i').test(day.title) ? day.title : `Day ${i + 1}: ${day.title}`,
        day.segments
          .map((part) =>
            [
              `${part.title} (${part.kind}, ${part.minutes} ${part.minutes === 1 ? 'minute' : 'minutes'})`,
              `You: ${part.teacherDoes}`,
              `Students: ${part.studentsDo}`,
              `Uses: ${part.uses.join(', ') || 'nothing'}`,
              ...part.checkIns.flatMap(({ question, answer, misconception }) => [
                `Question: ${question}`,
                `Answer: ${answer}`,
                ...(misconception ? [`About the wrong idea: ${misconception}`] : []),
              ]),
            ].join('\n'),
          )
          .join('\n\n'),
      ),
    ),
  ];
}
