// A rubric in the editor, where numbers are still what she typed.
import { z } from 'zod';
import type { Rubric, RubricDraft, RubricEdit, RubricInput } from '../contract/grading';
import { RUBRIC_LIMITS } from './rubric';

/** For the number fields, which are kept as typed. */
export const NUMBER_LENGTH = 20;

const id = z.string().nullable();
const typed = (max: number) => z.string().max(max);

const draftSchema = z.strictObject({
  title: typed(RUBRIC_LIMITS.title),
  criteria: z
    .array(
      z.strictObject({
        id,
        name: typed(RUBRIC_LIMITS.name),
        weight: typed(NUMBER_LENGTH),
        levels: z
          .array(z.strictObject({ id, points: typed(NUMBER_LENGTH), description: typed(RUBRIC_LIMITS.description) }))
          .max(50),
      }),
    )
    .max(50),
});

export const rubricEditSchema: z.ZodType<RubricEdit> = z.strictObject({ draft: draftSchema, from: draftSchema });

export const blankLevel = (points = ''): RubricDraft['criteria'][number]['levels'][number] => ({
  id: null,
  points,
  description: '',
});

export const blankCriterion = (): RubricDraft['criteria'][number] => ({
  id: null,
  name: '',
  weight: '1',
  levels: ['4', '3', '2', '1'].map(blankLevel),
});

export const blankDraft = (): RubricDraft => ({ title: '', criteria: [blankCriterion()] });

export const toDraft = ({ title, criteria }: Omit<Rubric, 'id' | 'draft'>): RubricDraft => ({
  title,
  criteria: criteria.map(({ id, name, weight, levels }) => ({
    id,
    name,
    weight: String(weight),
    levels: levels.map(({ id, points, description }) => ({ id, points: String(points), description })),
  })),
});

// Number() would also take '', '0x2' and '1e1'.
const numberOf = (text: string) => (/^(\d+(\.\d*)?|\.\d+)$/.test(text.trim()) ? Number(text) : Number.NaN);

/** A number that cannot be read is NaN, which `problemIn` says where to find. */
export const fromDraft = (rubricId: string | null, { title, criteria }: RubricDraft): RubricInput => ({
  id: rubricId,
  title,
  criteria: criteria.map(({ id, name, weight, levels }) => ({
    id,
    name,
    weight: numberOf(weight),
    levels: levels.map(({ id, points, description }) => ({ id, points: numberOf(points), description })),
  })),
});

export const sameDraft = (a: RubricDraft, b: RubricDraft): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The saved rubric with the words that she typed, for when only the wording may change any more. */
export function ontoWording(saved: RubricDraft, typed: RubricDraft): RubricDraft {
  return {
    title: typed.title,
    criteria: saved.criteria.map((criterion) => {
      const its = typed.criteria.find(({ id }) => id === criterion.id);
      return {
        ...criterion,
        name: its?.name ?? criterion.name,
        levels: criterion.levels.map((level) => ({
          ...level,
          description: its?.levels.find(({ id }) => id === level.id)?.description ?? level.description,
        })),
      };
    }),
  };
}

const COPY = ' (copy)';

/** Another rubric of her own with the same content. */
export const copyOf = ({ title, criteria }: Rubric): RubricInput => ({
  id: null,
  title: title.slice(0, RUBRIC_LIMITS.title - COPY.length).trimEnd() + COPY,
  criteria: criteria.map(({ name, weight, levels }) => ({
    id: null,
    name,
    weight,
    levels: levels.map(({ points, description }) => ({ id: null, points, description })),
  })),
});
