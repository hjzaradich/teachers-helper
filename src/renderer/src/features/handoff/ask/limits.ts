import { toNumber } from '../../../../../shared/labs/draft';

// What a field of a form can hold. The main process has the same limits in the input schemas of the jobs and refuses
// what is beyond them. They are written out here because nothing of the main process reaches a window.

export type Limit =
  | { max: number; needed: boolean }
  /** A number. `optional` means that she may leave it empty. */
  | { from: number; to: number; whole: boolean; optional?: boolean };

export const LAB_LIMITS = {
  unit: { max: 200, needed: true },
  idea: { max: 2000, needed: true },
  classMinutes: { from: 10, to: 300, whole: true },
  periods: { from: 1, to: 20, whole: true },
  groupsPerSection: { from: 1, to: 30, whole: true },
  studentsPerGroup: { from: 1, to: 10, whole: true },
  budgetPerGroup: { from: 0, to: 1000, whole: false, optional: true },
  notes: { max: 2000, needed: false },
} satisfies Record<string, Limit>;

export const EQUIPMENT_LIMITS = { things: 100, name: { max: 200, needed: true } };

export const OUTLINE_LIMITS = {
  unit: { max: 200, needed: false },
  topic: { max: 500, needed: true },
  classMinutes: { from: 10, to: 300, whole: true },
  days: { from: 1, to: 10, whole: true },
  notes: { max: 2000, needed: false },
} satisfies Record<string, Limit>;

export const QUESTION_LIMITS = {
  // One of these two is enough, which the form sees to.
  unit: { max: 200, needed: false },
  topic: { max: 500, needed: false },
  hooks: { from: 0, to: 20, whole: true },
  checkIns: { from: 0, to: 30, whole: true },
  notes: { max: 2000, needed: false },
} satisfies Record<string, Limit>;

export const SLIDE_LIMITS = {
  maxSlides: { from: 3, to: 40, whole: true, optional: true },
  notes: { max: 2000, needed: false },
} satisfies Record<string, Limit>;

/** `directions` are needed only if they are not in a file, which the form sees to. */
export const RUBRIC_LIMITS = {
  assignment: { max: 200, needed: true },
  directions: { max: 50_000, needed: false },
  levelsPerCriterion: { from: 2, to: 6, whole: true },
  totalPoints: { from: 1, to: 1000, whole: true, optional: true },
  notes: { max: 2000, needed: false },
} satisfies Record<string, Limit>;

/** A file with the directions goes as text up to this many characters, and otherwise as it is, up to this size. */
export const DIRECTIONS_FILE = { characters: 50_000, megabytes: 20 };

/** How many topics of the comment bank can be ticked. */
export const MAX_TOPICS = 20;

/** How many files, and how many characters of their text. The main process holds each and all of them to these. */
export const FILE_LIMITS = { files: 20, each: 20_000, together: 100_000 };

export const inWords = (n: number) => n.toLocaleString('en-US');

/** Goes beside the field. */
export const limitText = (limit: Limit): string =>
  'max' in limit ? `Up to ${inWords(limit.max)} characters.` : `${inWords(limit.from)} to ${inWords(limit.to)}.`;

/** What is wrong with what she typed, to follow the name of the field, or null. */
export function problemWith(typed: string, limit: Limit): string | null {
  const text = typed.trim();
  if ('max' in limit) {
    if (text === '') return limit.needed ? 'cannot be empty' : null;
    return text.length > limit.max ? `is too long. Keep it to ${inWords(limit.max)} characters` : null;
  }
  const { from, to, whole, optional } = limit;
  if (text === '' && optional) return null;
  const n = toNumber(text);
  if (n >= from && n <= to && (!whole || Number.isInteger(n))) return null;
  return `needs to be a ${whole ? 'whole ' : ''}number from ${inWords(from)} to ${inWords(to)}${optional ? ', or empty' : ''}`;
}

/** The field that keeps a request from being added. */
export interface FieldProblem {
  field: string;
  /** To follow its name. */
  text: string;
}

/** The first field that is not right, in the order of `limits`. */
export function firstProblem<F extends string>(typed: Record<NoInfer<F>, string>, limits: Record<F, Limit>): FieldProblem | null {
  for (const field of Object.keys(limits) as F[]) {
    const text = problemWith(typed[field], limits[field]);
    if (text !== null) return { field, text };
  }
  return null;
}
