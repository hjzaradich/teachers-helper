import { z } from 'zod';

// The shapes of the drafts that come back from Claude, apart from labs, which are in content-formats.ts.
// The skill's checker holds Claude to the same limits. It does not know `pattern` or `propertyNames`,
// so keep `.regex` and `z.record` out of this file.

const line = (max: number) => z.string().trim().min(1).max(max);
const text = (max: number) => z.string().trim().max(max);

const rubricLevelSchema = z.strictObject({
  points: z.int().min(0).max(100),
  /** What work at this level looks like, in words a student understands. */
  description: line(1000),
});

const rubricCriterionSchema = z.strictObject({
  name: line(200),
  /** Multiplies the points of the chosen level. */
  weight: z.number().positive().max(100),
  /** Number keys choose a level while she scores, so there are few. Sort by points before use. */
  levels: z.array(rubricLevelSchema).min(2).max(6),
  /** The words of the directions this criterion rests on, or empty if Claude added it. For the review only. */
  basis: text(500),
});

export const rubricDraftSchema = z.strictObject({
  title: line(200),
  criteria: z.array(rubricCriterionSchema).min(1).max(12),
});
export type RubricDraft = z.infer<typeof rubricDraftSchema>;

export const SEGMENT_KINDS = ['hook', 'teach', 'activity', 'discussion', 'practice', 'check-in', 'wrap-up'] as const;

const segmentSchema = z.strictObject({
  minutes: z.int().min(1).max(300),
  kind: z.enum(SEGMENT_KINDS),
  title: line(200),
  teacherDoes: line(2000),
  studentsDo: line(2000),
  /** What is needed for it: one of her own materials by its title, or a thing such as mini whiteboards. */
  uses: z.array(line(200)).max(15),
  /** Questions to ask in this part of the lesson. */
  checkIns: z
    .array(
      z.strictObject({
        question: line(1000),
        answer: line(2000),
        /** The topic label she ticked that this question brings out, or empty. */
        misconception: text(200),
      }),
    )
    .max(8),
});

export const lessonOutlineSchema = z.strictObject({
  title: line(200),
  topic: line(200),
  /** Two or three sentences on how the lesson goes. */
  summary: line(1000),
  /** What students can do by the end. */
  objectives: z.array(line(300)).min(1).max(8),
  days: z
    .array(z.strictObject({ title: line(200), segments: z.array(segmentSchema).min(1).max(15) }))
    .min(1)
    .max(10),
});
export type LessonOutline = z.infer<typeof lessonOutlineSchema>;

/** Every slide has the same fields, because the checker's rules cannot follow a choice of shapes. */
const slideSchema = z.strictObject({
  kind: z.enum(['title', 'content', 'question']),
  title: line(120),
  bullets: z.array(line(200)).max(6),
  /** None or one. */
  tables: z
    .array(
      z
        .strictObject({
          columns: z.array(line(60)).min(2).max(5),
          rows: z.array(z.array(text(120))).min(1).max(7),
        })
        .refine((table) => table.rows.every((row) => row.length === table.columns.length), {
          message: 'Every row needs one cell for each column',
        }),
    )
    .max(1),
  /** A picture or diagram the teacher could add, in words, or empty. */
  pictureIdea: text(500),
  /** For a question. It belongs in the speaker notes, never on the slide. */
  answer: text(2000),
  /** Speaker notes. */
  notes: text(3000),
});

export const slideDeckSchema = z.strictObject({
  title: line(200),
  slides: z.array(slideSchema).min(1).max(40),
});
export type SlideDeck = z.infer<typeof slideDeckSchema>;

export const questionSetSchema = z.strictObject({
  title: line(200),
  /** Questions that open a lesson. */
  hooks: z
    .array(
      z.strictObject({
        question: line(500),
        /** How to run it in the first minutes of class. */
        howToUse: line(1000),
        /** What students may say, and where the biology goes from there. */
        listenFor: line(1500),
      }),
    )
    .max(20),
  checkIns: z
    .array(
      z.strictObject({
        question: line(1000),
        /** Empty for an open question. Otherwise `answer` is one of these, word for word. */
        choices: z.array(line(300)).max(5),
        answer: line(1000),
        /** Why it is right, and what a wrong answer shows. */
        explanation: line(1500),
      }),
    )
    .max(30),
});
export type QuestionSet = z.infer<typeof questionSetSchema>;
