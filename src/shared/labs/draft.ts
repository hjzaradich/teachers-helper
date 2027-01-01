// A lab as it is while she types. Numbers are kept as text, so that a field can be empty or half typed.
import type { z } from 'zod';
import type { LabContent } from '../content-formats';
import { labRecordSchema } from '../lab-record';

type Typed<T> = T extends number | null
  ? string
  : T extends string | boolean
    ? T
    : T extends (infer Item)[]
      ? Typed<Item>[]
      : { [Key in keyof T]: Typed<T[Key]> };

export type LabDraft = Typed<LabContent>;

export function toDraft(lab: LabContent): LabDraft {
  return {
    ...lab,
    periods: { min: String(lab.periods.min), max: String(lab.periods.max) },
    studentsPerGroup: String(lab.studentsPerGroup),
    costPerGroup: lab.costPerGroup === null ? '' : String(lab.costPerGroup),
    equipment: lab.equipment.map((item) => ({ ...item, perGroup: String(item.perGroup) })),
    materials: lab.materials.map((item) => ({ ...item, amount: String(item.amount) })),
    prepSteps: lab.prepSteps.map((step) => ({ ...step, daysBefore: String(step.daysBefore) })),
  };
}

/** What is not a number becomes NaN, which `problemIn` finds. */
export function fromDraft(draft: LabDraft): LabContent {
  return {
    ...draft,
    periods: { min: toNumber(draft.periods.min), max: toNumber(draft.periods.max) },
    studentsPerGroup: toNumber(draft.studentsPerGroup),
    costPerGroup: draft.costPerGroup.trim() === '' ? null : toNumber(draft.costPerGroup),
    equipment: draft.equipment.map((item) => ({ ...item, perGroup: toNumber(item.perGroup) })),
    materials: draft.materials.map((item) => ({ ...item, amount: toNumber(item.amount) })),
    prepSteps: draft.prepSteps.map((step) => ({ ...step, daysBefore: toNumber(step.daysBefore) })),
  };
}

// Number('') is 0.
const toNumber = (text: string) => (text.trim() === '' ? NaN : Number(text));

/** The first field that keeps a lab from being saved. */
export interface Problem {
  /** Where the field is, as in "materials.0.amount". */
  path: string;
  /** What is wrong with it, to follow its name. */
  text: string;
}

export function problemIn(lab: LabContent): Problem | null {
  const issue = labRecordSchema.safeParse(lab).error?.issues[0];
  if (!issue) return null;
  const path = issue.path.join('.');
  if (path === 'periods') return { path: 'periods.min', text: 'cannot be more than the most' };
  return { path, text: whatIsWrong(issue) };
}

function whatIsWrong(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case 'invalid_type':
      return issue.expected === 'int' ? 'needs to be a whole number' : 'needs to be a number';
    case 'too_small':
      if (issue.origin === 'string') return 'cannot be empty';
      return issue.inclusive ? `has to be ${issue.minimum} or more` : `has to be more than ${issue.minimum}`;
    case 'too_big':
      if (issue.origin === 'string') return `is too long. Keep it to ${inWords(issue.maximum)} characters`;
      return `cannot be more than ${inWords(issue.maximum)}`;
    default:
      return 'is not right';
  }
}

const inWords = (n: number | bigint) => n.toLocaleString('en-US');
