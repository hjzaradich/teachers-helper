// What she has typed in the lab editor and not saved yet.
import { z } from 'zod';
import { LAB_UNITS } from '../content-formats';
import type { LabEdit } from '../contract/labs';
import { isSame } from './changes';
import type { LabDraft } from './draft';

// Twice, as it was and as it is, a lab with every field at its limit has about a quarter of this.
const MAX_LENGTH = 5_000_000;

const typed = z.string();
const procedure = z.strictObject({ intro: typed, steps: z.array(typed) });

/** Holds texts to none of a lab's own limits, so that nothing she typed is too long or too unfinished. */
const draftSchema: z.ZodType<LabDraft> = z.strictObject({
  title: typed,
  topic: typed,
  drivingQuestion: typed,
  summary: typed,
  periods: z.strictObject({ min: typed, max: typed }),
  studentsPerGroup: typed,
  costPerGroup: typed,
  equipment: z.array(z.strictObject({ name: typed, perGroup: typed, note: typed })),
  materials: z.array(
    z.strictObject({
      name: typed,
      amount: typed,
      unit: z.enum(LAB_UNITS),
      per: z.enum(['group', 'section', 'run']),
      sds: z.boolean(),
      note: typed,
    }),
  ),
  procedures: z.strictObject({ full: procedure, questionOnly: procedure, studentDesigned: procedure }),
  dataTables: z.array(z.strictObject({ title: typed, columns: z.array(typed), rows: z.array(z.array(typed)) })),
  analysisQuestions: z.array(z.strictObject({ question: typed, answer: typed })),
  teacherNotes: typed,
  hazards: z.array(z.strictObject({ hazard: typed, precaution: typed })),
  prepSteps: z.array(z.strictObject({ text: typed, daysBefore: typed })),
});

export const labEditSchema: z.ZodType<LabEdit> = z
  .strictObject({ draft: draftSchema, pickedUnit: typed.nullable().optional(), from: draftSchema })
  .refine((edit) => JSON.stringify(edit).length <= MAX_LENGTH);

/** Spaces count: they are something she typed. */
export const sameDraft = (a: LabDraft, b: LabDraft): boolean => isSame(a, b, (one, other) => one === other);
