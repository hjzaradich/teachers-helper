import { expect, it } from 'vitest';
import { SCHOOL_QUESTION_KEYS, starterChecklistSchema, starterLabSchema } from '../../shared/content-formats';
import { safetySteps, schoolQuestions, starterChecklists, starterComments, starterLabs, starterRubrics } from '.';

it('has every starter file in the right shape, with different keys', () => {
  expect(schoolQuestions.map((q) => q.key)).toEqual([...SCHOOL_QUESTION_KEYS]);
  expect(safetySteps.map((s) => s.key)).toEqual(['sds', 'risks', 'actions', 'trial-run']);
  expect(starterLabs.map((l) => l.key)).toEqual(expect.arrayContaining(['cell-transport', 'enzymes', 'dna-extraction']));
  for (const l of starterLabs) starterLabSchema.parse(l);
  for (const c of starterChecklists) starterChecklistSchema.parse(c);
  expect(new Set(starterLabs.map((l) => l.key)).size).toBe(starterLabs.length);
  expect(starterChecklists.length).toBeGreaterThan(0);
  expect(new Set(starterChecklists.map((c) => c.key)).size).toBe(starterChecklists.length);
});

it('has the starter rubrics and comments', () => {
  expect(starterRubrics.map((r) => r.key)).toEqual(['lab-report', 'claim-evidence-reasoning', 'model', 'project']);
  expect(starterComments.length).toBeGreaterThan(0);
  expect(starterComments.every((c) => c.text.includes('{name}'))).toBe(true);
});
