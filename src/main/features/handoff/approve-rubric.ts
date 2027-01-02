import type { RubricDraft } from '../../../shared/draft-formats';
import { addClaudeRubric } from '../grading/rubrics';
import type { Approver } from './approve';
import type { HandoffParts } from '.';

// The limits of the draft's format. The words are those of the rubric editor, as far as it has words for the same thing.
// Its own check is not used, because this feature takes nothing from grading but `addClaudeRubric`.
const MOST = { title: 200, criteria: 12, name: 200, weight: 10, fewestLevels: 2, levels: 6, points: 100, description: 1000 };

const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const partsOf = (value: unknown) => (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
const tooLong = (what: string, most: number) => `${what} is too long. Use at most ${most} characters.`;

/** What is wrong and where. Null if this finds nothing. A number that could not be read is still text here. */
function missing(content: unknown): string | null {
  const { title, criteria } = partsOf(content);
  if (!textOf(title)) return 'Give the rubric a title.';
  if (textOf(title).length > MOST.title) return tooLong('The title', MOST.title);
  const all = listOf(criteria);
  if (all.length < 1 || all.length > MOST.criteria) return `A rubric needs 1 to ${MOST.criteria} criteria.`;
  for (const [i, criterion] of all.entries()) {
    const of = `criterion ${i + 1}`;
    const { name, weight, levels } = partsOf(criterion);
    if (!textOf(name)) return `Name ${of}.`;
    if (textOf(name).length > MOST.name) return tooLong(`The name of ${of}`, MOST.name);
    if (!(typeof weight === 'number' && weight > 0 && weight <= MOST.weight)) {
      return `The weight of ${of} must be a number above 0, up to ${MOST.weight}.`;
    }
    const its = listOf(levels);
    if (its.length < MOST.fewestLevels || its.length > MOST.levels) {
      return `Give ${of} ${MOST.fewestLevels} to ${MOST.levels} levels.`;
    }
    for (const [j, one] of its.entries()) {
      const level = `level ${j + 1}`;
      const { points, description } = partsOf(one);
      if (!(typeof points === 'number' && points >= 0 && points <= MOST.points)) {
        return `The points in ${of} must be numbers from 0 to ${MOST.points}.`;
      }
      if (!Number.isInteger(points)) {
        return `The points of ${level} in ${of} must be a whole number here. You can set half points under Rubrics once it is approved.`;
      }
      if (!textOf(description)) return `Describe ${level} of ${of}.`;
      if (textOf(description).length > MOST.description) {
        return tooLong(`The description of ${level} in ${of}`, MOST.description);
      }
    }
  }
  return null;
}

/** It becomes a rubric template of her own, with no draft mark. */
export const rubricApprover = (_parts: HandoffParts): Approver => ({ // eslint-disable-line @typescript-eslint/no-unused-vars
  tables: ['rubric', 'criterion', 'level'],
  missing,
  approve: ({ db, content, now }) => addClaudeRubric(db, content as RubricDraft, now),
});
