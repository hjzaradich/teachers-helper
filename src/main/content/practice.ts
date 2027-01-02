// The practice classes: made-up students, with scores and notes already in place. Nobody in them is real.
// Who is worth looking at, and for what, is in docs/practice-class.md.
import { z } from 'zod';
import { addDays } from '../../shared/dates';

const key = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const line = z.string().trim().min(1).max(500);

/** A school day counted back from the day the practice classes are loaded, so that they never look old. */
const daySchema = z.strictObject({
  /** 1 is the week before the one that today is in. Nothing is in the current week, which could be the future. */
  weeksAgo: z.int().min(1).max(20),
  /** 1 is Monday. */
  weekday: z.int().min(1).max(5),
});
const momentSchema = daySchema.extend({ time: z.string().regex(/^(0[7-9]|1[0-6]):[0-5]\d$/) });

const noteSchema = z.strictObject({
  when: momentSchema,
  tag: z.enum(['Lab skills', 'Participation', 'Praise', 'Concern']),
  text: line,
  /** Comments made while scoring are in the assignments, so "grading" is never a source here. */
  source: z.enum(['capture', 'seat', 'page']),
});

const studentSchema = z.strictObject({
  key,
  name: line,
  /** To sort by, where the last word of the name is not the surname. */
  sortName: line.optional(),
  preferredName: line,
  pronunciation: line.optional(),
  /** Counted from 0, with row 0 at the front. */
  seat: z.strictObject({ row: z.int().min(0), column: z.int().min(0) }).optional(),
  notes: z.array(noteSchema),
  contacts: z.array(
    z.strictObject({
      when: momentSchema,
      method: z.enum(['phone', 'email', 'in-person', 'message', 'other']),
      topic: line,
      outcome: line,
    }),
  ),
  /** Pictures in practice/samples. */
  samples: z.array(z.strictObject({ file: z.string().regex(/^[a-z-]+\.png$/), title: line, assignment: key.optional() })),
});

const entrySchema = z.strictObject({
  student: key,
  status: z.enum(['not-scored', 'scored', 'missing', 'excused']),
  late: z.boolean(),
  /** One for each criterion, in the rubric's order, or null where it is not scored yet. `status` is "scored"
   *  only when none is null. Empty if nothing is scored. */
  points: z.array(z.int().min(1).max(4).nullable()),
  comments: z.array(
    z.strictObject({
      /** Null for a comment on the whole piece of work. */
      criterion: line.nullable(),
      /** These two name one entry of comments.json. Both are null for a comment the teacher typed herself. */
      kind: z.enum(['praise', 'next-step', 'misconception']).nullable(),
      topic: line.nullable(),
      /** What she wrote or changed. Otherwise it is the entry's text with the preferred name filled in. */
      text: line.optional(),
    }),
  ),
});

const practiceClassSchema = z.strictObject({
  key,
  /** The class's name. */
  title: line,
  grid: z.strictObject({ rows: z.int().min(1), columns: z.int().min(1) }),
  keepApart: z.array(z.tuple([key, key])),
  students: z.array(studentSchema),
  assignments: z.array(
    z.strictObject({
      /** The same key in two classes is one assignment given to both, with one title, rubric and date. */
      key,
      title: line,
      /** A key in rubrics.json. */
      rubric: key,
      when: daySchema,
      /** Each class has its own. */
      state: z.enum(['draft', 'final']),
      /** One for each student, in the same order. */
      entries: z.array(entrySchema),
    }),
  ),
});
export type PracticeClass = z.infer<typeof practiceClassSchema>;

const files = import.meta.glob('./practice/*.json', { eager: true, import: 'default' });

export const practiceClasses: PracticeClass[] = z.array(practiceClassSchema).parse(Object.values(files));

/** When something in a practice class happened, if the classes are loaded on `today`. */
export function practiceTime(
  when: { weeksAgo: number; weekday: number; time?: string },
  today: string,
): { day: string; at: string } {
  const sinceMonday = (new Date(`${today}T12:00`).getDay() + 6) % 7;
  const day = addDays(today, when.weekday - 1 - sinceMonday - 7 * when.weeksAgo);
  // An assignment has a day and no time, so it gets the start of the school day.
  return { day, at: new Date(`${day}T${when.time ?? '08:00'}`).toISOString() };
}

// As text inside the program, so that they can be read in the packaged app, where there is no source folder.
const pictures = import.meta.glob<string>('./practice/samples/*.png', { eager: true, import: 'default', query: '?inline' });

/** One of the sample pictures. */
export function readSample(file: string): Buffer {
  const picture = pictures[`./practice/samples/${file}`];
  if (!picture) throw new Error(`There is no sample picture named ${file}`);
  return Buffer.from(picture.slice(picture.indexOf(',') + 1), 'base64');
}
