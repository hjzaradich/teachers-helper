// A rubric draft as the fields of the rubric editor, and back. In the editor numbers are what she typed.
import type { RubricDraft as Typed } from '../../../../../shared/contract/grading';

export type TypedCriterion = Typed['criteria'][number] & {
  /** The words of the directions that it rests on, or empty if Claude added it. */
  basis: string;
};

export interface Fields {
  title: string;
  criteria: TypedCriterion[];
}

const partsOf = (value: unknown) => (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
const isNumberField = (value: unknown) => typeof value === 'number' || typeof value === 'string';

/** Null if the content, which can be anything, does not have the shape of a rubric. Numbers or text may be wrong. */
export function toFields(content: unknown): Fields | null {
  const { title, criteria } = partsOf(content);
  if (typeof title !== 'string' || !Array.isArray(criteria)) return null;
  const fits = criteria.every((criterion) => {
    const { name, weight, levels, basis } = partsOf(criterion);
    return (
      typeof name === 'string' &&
      typeof basis === 'string' &&
      isNumberField(weight) &&
      Array.isArray(levels) &&
      levels.every((level) => {
        const { points, description } = partsOf(level);
        return isNumberField(points) && typeof description === 'string';
      })
    );
  });
  if (!fits) return null;
  return {
    title,
    criteria: (criteria as TypedCriterion[]).map(({ name, weight, levels, basis }) => ({
      id: null,
      name,
      weight: String(weight),
      basis,
      levels: levels.map(({ points, description }) => ({ id: null, points: String(points), description })),
    })),
  };
}

/** The number in a field, or null. */
function read(text: string): number | null {
  const number = Number(text);
  // As the rubric editor reads it, or as a number is written that came in a draft, such as 1e-7.
  const written = /^(\d+(\.\d*)?|\.\d+)$/.test(text.trim()) || String(number) === text;
  return written && Number.isFinite(number) ? number : null;
}

/** What is stored. A number that cannot be read stays as the text she typed, so that nothing is lost. */
export const toContent = ({ title, criteria }: Fields) => ({
  title,
  criteria: criteria.map(({ name, weight, levels, basis }) => ({
    name,
    weight: read(weight) ?? weight,
    levels: levels.map(({ points, description }) => ({ points: read(points) ?? points, description })),
    basis,
  })),
});

/** The top level of each criterion times its weight, added up. Null while one of these numbers cannot be read. */
export function totalOf({ criteria }: Fields): number | null {
  let sum = 0;
  for (const { weight, levels } of criteria) {
    const points = levels.map((level) => read(level.points));
    const factor = read(weight);
    if (factor === null || points.length === 0 || points.includes(null)) return null;
    sum += Math.max(...(points as number[])) * factor;
  }
  // Weights such as 0.1 do not add up exactly.
  return Number(sum.toFixed(6));
}
