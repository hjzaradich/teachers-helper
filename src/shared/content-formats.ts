import { z } from 'zod';

// The shapes of the teaching content that ships with the app or comes back from Claude.
// Starter content, the Claude hand-off and the lab kit all use these, so a change here is a change to all three.

const line = (max: number) => z.string().trim().min(1).max(max);
const text = (max: number) => z.string().trim().max(max);

export const LAB_UNITS = ['each', 'g', 'mL', 'cm', 'drop', 'tsp', 'tbsp', 'cup'] as const;

const procedureSchema = z.strictObject({
  /** What students read first. Says what is asked of them at this level. */
  intro: line(4000),
  /** Numbered by the app, so the text holds no numbers. Empty where students write their own. */
  steps: z.array(line(1000)).max(40),
});

const dataTableSchema = z
  .strictObject({
    title: line(200),
    columns: z.array(line(120)).min(1).max(10),
    /** One text for each column. An empty text is a cell students fill in. */
    rows: z.array(z.array(text(200))).min(1).max(40),
  })
  .refine((table) => table.rows.every((row) => row.length === table.columns.length), {
    message: 'Every row needs one cell for each column',
  });

export const labContentSchema = z.strictObject({
  title: line(200),
  /** A topic such as "Enzymes". The teacher chooses which of her own units it goes in. */
  topic: line(100),
  drivingQuestion: line(500),
  /** One or two sentences on what students do. */
  summary: line(1000),
  periods: z
    .strictObject({ min: z.int().min(1).max(20), max: z.int().min(1).max(20) })
    .refine((periods) => periods.min <= periods.max, { message: 'min cannot be more than max' }),
  studentsPerGroup: z.int().min(1).max(10),
  /** An estimate in US dollars of what one group uses up, or null if it is not known. */
  costPerGroup: z.number().min(0).max(1000).nullable(),
  /** Things that are used again, such as a balance. `perGroup` can be a fraction if groups share. */
  equipment: z
    .array(z.strictObject({ name: line(200), perGroup: z.number().positive().max(100), note: text(500) }))
    .max(40),
  /** Things that are used up. */
  materials: z
    .array(
      z.strictObject({
        name: line(200),
        amount: z.number().positive().max(100_000),
        /** "each" is for whole things, which the app rounds up when it scales. */
        unit: z.enum(LAB_UNITS),
        /** What the amount is for: one group, one class section, or the whole run however many sections. */
        per: z.enum(['group', 'section', 'run']),
        /** True if its Safety Data Sheet must be read. */
        sds: z.boolean(),
        note: text(500),
      }),
    )
    .max(60),
  /** The same lab at three inquiry levels. */
  procedures: z.strictObject({
    /** Students follow written steps. Needs at least one step. */
    full: procedureSchema.refine((procedure) => procedure.steps.length > 0, { message: 'Needs at least one step' }),
    /** Students get the question and plan the procedure themselves. */
    questionOnly: procedureSchema,
    /** Students choose their own question within the topic and design the whole investigation. */
    studentDesigned: procedureSchema,
  }),
  /** Printed with the full procedure. At the other two levels students draw their own. */
  dataTables: z.array(dataTableSchema).min(1).max(4),
  analysisQuestions: z.array(z.strictObject({ question: line(1000), answer: text(2000) })).min(1).max(20),
  teacherNotes: text(10_000),
  /** `precaution` is printed on the student handout at every level. */
  hazards: z.array(z.strictObject({ hazard: line(500), precaution: line(1000) })).max(30),
  /** `daysBefore` is counted in calendar days before the lab: 0 is the day itself. */
  prepSteps: z.array(z.strictObject({ text: line(500), daysBefore: z.int().min(0).max(60) })).max(40),
});

export type LabContent = z.infer<typeof labContentSchema>;

const keySchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60);

/** A starter lab file. `key` never changes once shipped, so that a lab is added to her data only once. */
export const starterLabSchema = z.strictObject({ key: keySchema, lab: labContentSchema });
export type StarterLab = z.infer<typeof starterLabSchema>;

export const repeatRuleSchema = z.discriminatedUnion('kind', [
  /** 0 is Sunday. */
  z.strictObject({ kind: z.literal('weekly'), weekday: z.int().min(0).max(6) }),
  /** In a month without that day, the last day of the month. */
  z.strictObject({ kind: z.literal('monthly'), day: z.int().min(1).max(31) }),
  /** On the first day of each grading period. */
  z.strictObject({ kind: z.literal('grading-period') }),
  z.strictObject({ kind: z.literal('year-start') }),
  z.strictObject({ kind: z.literal('year-end') }),
  z.strictObject({ kind: z.literal('manual') }),
]);
export type RepeatRule = z.infer<typeof repeatRuleSchema>;

export const starterChecklistSchema = z.strictObject({
  key: keySchema,
  title: line(200),
  repeat: repeatRuleSchema,
  items: z.array(line(500)).min(1).max(100),
});
export type StarterChecklist = z.infer<typeof starterChecklistSchema>;

/** The questions of the school setup checklist, in the order they are shown. Answers are stored under these. */
export const SCHOOL_QUESTION_KEYS = [
  'gradebook',
  'learning-platform',
  'approval-and-ai-policy',
  'roster-export',
  'bell-schedule',
  'calendar',
  'grading-categories',
  'turning-in-work',
  'standards',
  'copier-scan',
  'family-contact',
  'conference-dates',
  'lab-safety',
  'prep-room',
] as const;

export const schoolQuestionSchema = z.strictObject({
  key: z.enum(SCHOOL_QUESTION_KEYS),
  question: line(300),
  why: line(1000),
  /** What the answer will switch on in a later build. */
  switchesOn: line(500),
});
export type SchoolQuestion = z.infer<typeof schoolQuestionSchema>;
