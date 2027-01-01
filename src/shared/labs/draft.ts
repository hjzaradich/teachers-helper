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
    periods: { min: toText(lab.periods.min), max: toText(lab.periods.max) },
    studentsPerGroup: toText(lab.studentsPerGroup),
    costPerGroup: lab.costPerGroup === null ? '' : toText(lab.costPerGroup),
    equipment: lab.equipment.map((item) => ({ ...item, perGroup: toText(item.perGroup) })),
    materials: lab.materials.map((item) => ({ ...item, amount: toText(item.amount) })),
    prepSteps: lab.prepSteps.map((step) => ({ ...step, daysBefore: toText(step.daysBefore) })),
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

// String() would write a very small number as "5e-7".
const toText = (n: number) => n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });

// Commas only where thousands have them: "0,125" is not 125.
const PLAIN_NUMBER = /^-?((\d+|[1-9]\d{0,2}(,\d{3})+)(\.\d*)?|\.\d+)$/;

/** NaN for what is not a plain number, such as "1e3" or nothing at all. */
export function toNumber(text: string): number {
  const typed = text.trim();
  return PLAIN_NUMBER.test(typed) ? Number(typed.replaceAll(',', '')) : NaN;
}

/** The first field that keeps what she typed from being saved. */
export interface Problem {
  /** Where the field is, as in "materials.0.amount". */
  path: string;
  /** What is wrong with it, to follow its name. */
  text: string;
}

export function problemIn(lab: LabContent): Problem | null {
  const problem = firstProblem(labRecordSchema, lab);
  return problem?.path === 'periods' ? { path: 'periods.min', text: 'cannot be more than the most' } : problem;
}

export function firstProblem(schema: z.ZodType, value: unknown): Problem | null {
  const issue = schema.safeParse(value).error?.issues[0];
  return issue ? { path: issue.path.join('.'), text: whatIsWrong(issue) } : null;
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
