import { describe, expect, it } from 'vitest';
import type { Rubric, RubricDraft } from '../contract/grading';
import { changesMoreThanWording, problemIn, RUBRIC_LIMITS } from './rubric';
import { blankDraft, copyOf, fromDraft, ontoWording, sameDraft, toDraft } from './rubric-draft';

const rubric: Rubric = {
  id: 'r',
  title: 'Posters',
  draft: true,
  criteria: [
    {
      id: 'c',
      name: 'Claim',
      weight: 0.5,
      levels: [
        { id: 'a', points: 4, description: 'Clear' },
        { id: 'b', points: 2.5, description: '' },
      ],
    },
  ],
};

const typed = (): RubricDraft => structuredClone(toDraft(rubric));

describe('a rubric in the editor', () => {
  it('goes there and back', () => {
    expect(typed().criteria[0]).toMatchObject({ weight: '0.5', levels: [{ points: '4' }, { points: '2.5' }] });
    const { id, title, criteria } = rubric;
    expect(fromDraft('r', typed())).toEqual({ id, title, criteria });
  });

  it.each(['', '  ', '1e1', '0x2', '-1', 'two', '1,5'])('does not take “%s” for points', (points) => {
    const draft = typed();
    draft.criteria[0]!.levels[0]!.points = points;
    expect(problemIn(fromDraft('r', draft))?.path).toBe('criteria.0.levels.0.points');
  });

  it.each([' 3 ', '3.', '.5', '0'])('takes “%s” for points', (points) => {
    const draft = typed();
    draft.criteria[0]!.levels[0]!.points = points;
    expect(problemIn(fromDraft('r', draft))).toBeNull();
  });

  it('starts a new one with one criterion that only needs words', () => {
    const draft = blankDraft();
    draft.title = 'Mine';
    draft.criteria[0]!.name = 'Claim';
    expect(problemIn(fromDraft(null, draft))).toBeNull();
  });

  it('tells a change of wording from a change of the rest', () => {
    const words = typed();
    words.criteria[0]!.name = 'The claim';
    words.criteria[0]!.levels.reverse();
    expect(sameDraft(words, typed())).toBe(false);
    expect(changesMoreThanWording(fromDraft('r', typed()), fromDraft('r', words))).toBe(false);
  });

  it('can be brought down to its wording, once only that may change', () => {
    const draft = typed();
    draft.title = 'New title';
    draft.criteria[0]!.name = 'The claim';
    draft.criteria[0]!.weight = '3';
    draft.criteria[0]!.levels = [
      { id: 'a', points: '9', description: 'Very clear' },
      { id: null, points: '1', description: 'Added' },
    ];
    draft.criteria.push({ id: null, name: 'Added', weight: '1', levels: [] });
    expect(ontoWording(typed(), draft)).toEqual({
      title: 'New title',
      criteria: [
        {
          id: 'c',
          name: 'The claim',
          weight: '0.5',
          levels: [
            { id: 'a', points: '4', description: 'Very clear' },
            { id: 'b', points: '2.5', description: '' },
          ],
        },
      ],
    });
  });

  it('is copied as a rubric of her own, with a title that says so and is not too long', () => {
    const copy = copyOf(rubric);
    expect(copy).toMatchObject({ id: null, title: 'Posters (copy)', criteria: [{ id: null, levels: [{ id: null }, { id: null }] }] });
    const long = copyOf({ ...rubric, title: 'x'.repeat(RUBRIC_LIMITS.title) });
    expect(long.title).toHaveLength(RUBRIC_LIMITS.title);
    expect(long.title.endsWith('x (copy)')).toBe(true);
  });
});
