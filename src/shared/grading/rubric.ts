// What a rubric has to be, for the editor to say where and for the main process to insist.
import { z } from 'zod';
import type { RubricInput } from '../contract/grading';

export const RUBRIC_LIMITS = {
  criteria: 12,
  fewestLevels: 2,
  levels: 6,
  weight: 10,
  points: 100,
  title: 200,
  name: 200,
  description: 2000,
} as const;

export const ASSIGNMENT_TITLE_LENGTH = 200;

export const WORDING_ONLY = 'Scores exist, so only the wording can change.';

const text = (max: number) => z.string().trim().max(max);
const id = z.string().nullable();

/** The shape only, with room to spare in the counts: `problemIn` says what is wrong in words. */
export const rubricInputSchema = z.strictObject({
  id,
  title: text(RUBRIC_LIMITS.title),
  criteria: z
    .array(
      z.strictObject({
        id,
        name: text(RUBRIC_LIMITS.name),
        weight: z.number(),
        levels: z
          .array(z.strictObject({ id, points: z.number(), description: text(RUBRIC_LIMITS.description) }))
          .max(50),
      }),
    )
    .max(50),
});

export interface RubricProblem {
  /** Where in the rubric, as in "criteria.0.weight". */
  path: string;
  text: string;
}

/** The first thing that keeps a rubric from being saved, or null. */
export function problemIn({ title, criteria }: RubricInput): RubricProblem | null {
  const problem = (path: string, text: string) => ({ path, text });
  const { fewestLevels, levels: mostLevels, weight: mostWeight, points: mostPoints } = RUBRIC_LIMITS;
  if (!title.trim()) return problem('title', 'Give the rubric a title.');
  if (criteria.length < 1 || criteria.length > RUBRIC_LIMITS.criteria) {
    return problem('criteria', `A rubric needs 1 to ${RUBRIC_LIMITS.criteria} criteria.`);
  }
  for (const [i, { name, weight, levels }] of criteria.entries()) {
    const path = `criteria.${i}`;
    const of = `criterion ${i + 1}`;
    if (!name.trim()) return problem(`${path}.name`, `Name ${of}.`);
    if (!(weight > 0 && weight <= mostWeight)) {
      return problem(`${path}.weight`, `The weight of ${of} must be a number above 0, up to ${mostWeight}.`);
    }
    if (levels.length < fewestLevels || levels.length > mostLevels) {
      return problem(`${path}.levels`, `Give ${of} ${fewestLevels} to ${mostLevels} levels.`);
    }
    const seen = new Set<number>();
    for (const [j, { points }] of levels.entries()) {
      const at = `${path}.levels.${j}.points`;
      if (!(points >= 0 && points <= mostPoints)) {
        return problem(at, `The points in ${of} must be numbers from 0 to ${mostPoints}.`);
      }
      if (seen.has(points)) return problem(at, `Two levels of ${of} have the same points. Change one of them.`);
      seen.add(points);
    }
  }
  return null;
}

/** True if more than the words differ: which criteria and levels there are, their order, weights or points. */
export function changesMoreThanWording(saved: Omit<RubricInput, 'id'>, next: Omit<RubricInput, 'id'>): boolean {
  const structure = ({ criteria }: Omit<RubricInput, 'id'>) =>
    JSON.stringify(
      criteria.map(({ id, weight, levels }) => [
        id,
        weight,
        // By id, so that the order in which levels were typed does not count.
        levels.map((level) => `${level.id} ${level.points}`).sort(),
      ]),
    );
  return structure(saved) !== structure(next);
}
