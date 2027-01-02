// Everything about one student as a page of Markdown, for the export.
import type { Student, TimelineEntry } from '../../../shared/contract/people';
import { longDate } from '../../../shared/labs/words';
import type { ContactMethod } from '../../../shared/people/types';
import type { Db } from '../../vault/db';
import { bullets, heading, page, typed } from '../../vault/export-all-markdown';
import { getStudent } from '../people/classes';
import { timeline } from '../people/timeline';

const METHOD_WORDS: Record<ContactMethod, string> = {
  phone: 'Phone',
  email: 'Email',
  'in-person': 'In person',
  message: 'Message',
  other: 'Other',
};

interface ChosenLevel {
  criterion: string;
  /** Null, like `description`, while no level is chosen. */
  points: number | null;
  description: string | null;
  outOf: number;
}

type Score = Extract<TimelineEntry, { kind: 'score' }> & { levels: ChosenLevel[] };
type Entry = Exclude<TimelineEntry, { kind: 'score' }> | Score;

/** What the page needs from the database. */
export interface StudentRecord {
  student: Student;
  /** The classes that the student is not in any more. */
  left: { name: string; day: string }[];
  entries: Entry[];
}

export function studentRecord(db: Db, id: string): StudentRecord {
  return {
    student: getStudent(db, id),
    left: db.all<{ name: string; day: string }>(
      `SELECT class.name, left_on AS day FROM enrolment JOIN class ON class.id = class_id
       WHERE student_id = ? AND left_on IS NOT NULL ORDER BY class.position, class.rowid`,
      [id],
    ),
    entries: timeline(db, id).map((entry) =>
      entry.kind === 'score' ? { ...entry, levels: levelsOf(db, entry.assignmentId, id) } : entry,
    ),
  };
}

/** Empty if no criterion has a level yet. */
function levelsOf(db: Db, assignmentId: string, studentId: string): ChosenLevel[] {
  const levels = db.all<ChosenLevel>(
    `SELECT criterion.name AS criterion, level.points, level.description,
       (SELECT max(points) FROM level WHERE criterion_id = criterion.id) AS outOf
     FROM rubric JOIN criterion ON criterion.rubric_id = rubric.id
     LEFT JOIN criterion_score ON criterion_score.criterion_id = criterion.id AND criterion_score.student_id = ?
     LEFT JOIN level ON level.id = criterion_score.level_id
     WHERE rubric.assignment_id = ? ORDER BY criterion.position, criterion.rowid`,
    [studentId, assignmentId],
  );
  return levels.some(({ points }) => points !== null) ? levels : [];
}

/** `fileOf` gives the place of a sample in the export, or null if its file could not be read. */
export function studentMarkdown({ student, left, entries }: StudentRecord, fileOf: (sampleId: string) => string | null): string {
  const { name, preferredName, pronunciation, code, classes, practice } = student;
  return page([
    ...(practice ? ['Practice class: these students are made up.'] : []),
    `# ${heading(name)}`,
    bullets([
      ...(preferredName ? [`Preferred name: ${preferredName}`] : []),
      ...(pronunciation ? [`Pronunciation: ${pronunciation}`] : []),
      `Code: ${code}`,
      ...(classes.length > 0 ? [`${classes.length > 1 ? 'Classes' : 'Class'}: ${classes.map((c) => c.name).join(', ')}`] : []),
      ...left.map((c) => `Left: ${c.name}, on ${longDate(c.day)}`),
    ]),
    ...(entries.length > 0 ? entries.flatMap((entry) => entryBlocks(entry, fileOf)) : ['Nothing has been recorded yet.']),
  ]);
}

function entryBlocks(entry: Entry, fileOf: (sampleId: string) => string | null): string[] {
  const about = (day: string, ...words: (string | null | undefined)[]) =>
    `## ${heading(`${longDate(day)}: ${words.filter(Boolean).join(', ')}`)}`;
  switch (entry.kind) {
    case 'note': {
      const { day, tag, text } = entry.note;
      return [about(day, 'Note', tag?.name), typed(text)];
    }
    case 'contact': {
      const { day, method, topic, outcome } = entry.contact;
      return [
        about(day, 'Family contact', method && METHOD_WORDS[method]),
        typed(topic),
        ...(outcome ? [typed(`Outcome: ${outcome}`)] : []),
      ];
    }
    case 'sample': {
      const { id, day, title } = entry.sample;
      const file = fileOf(id);
      return [
        about(day, 'Work sample'),
        typed(title),
        file === null ? 'The file could not be read, so it is not in this export.' : typed(`File: ${file}`),
      ];
    }
    case 'score':
      return [about(entry.day, `Score for ${entry.title}`), bullets(scoreLines(entry))];
  }
}

const STATUS_WORDS = { open: 'Scoring not finished', scored: null, missing: 'Missing', excused: 'Excused' };

function scoreLines({ final, percent, status, late, levels, comments }: Score): string[] {
  return [
    final ? 'Final' : 'Not final yet',
    percent !== null && `${percent}%`,
    STATUS_WORDS[status],
    late && 'Late',
    ...levels.map(({ criterion, points, description, outOf }) =>
      points === null ? `${criterion}: no level chosen` : `${criterion}: ${points} of ${outOf} points. ${description}`,
    ),
    ...comments.map(({ criterion, text }) => `${criterion ? `Comment on ${criterion}` : 'Comment'}: ${text}`),
  ].filter((line) => typeof line === 'string');
}
