import { describe, expect, it } from 'vitest';
import { labDraftInputSchema } from '../../../../../main/handoff/lab-draft';
import { EQUIPMENT_LIMITS, firstProblem, LAB_LIMITS, limitText, problemWith, type Limit } from './limits';

const input = {
  unit: 'Enzymes', idea: 'Foam', classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4,
  equipment: [] as string[], budgetPerGroup: null, notes: '',
};
const fits = (patch: object) => labDraftInputSchema.safeParse({ ...input, ...patch }).success;
const long = (length: number) => 'x'.repeat(length);

describe('the limits of the lab form', () => {
  it.each(Object.entries(LAB_LIMITS) as [string, Limit][])('are those of the job: %s', (field, limit) => {
    const step = 'max' in limit || limit.whole ? 1 : 0.01;
    const [edges, beyond] = 'max' in limit
      ? [[long(limit.max)], [long(limit.max + 1)]]
      : [[limit.from, limit.to], [limit.from - step, limit.to + step]];
    for (const value of edges) expect([fits({ [field]: value }), problemWith(String(value), limit)]).toEqual([true, null]);
    for (const value of beyond) expect([fits({ [field]: value }), problemWith(String(value), limit)]).toEqual([false, expect.any(String)]);
    const empty = 'max' in limit ? '' : limit.optional ? null : undefined;
    expect(fits({ [field]: empty })).toBe(problemWith('', limit) === null);
  });

  it('cover every field but the equipment, which has its own', () => {
    expect([...Object.keys(LAB_LIMITS), 'equipment'].sort()).toEqual(Object.keys(labDraftInputSchema.shape).sort());
    const { things, name } = EQUIPMENT_LIMITS;
    expect([fits({ equipment: Array(things).fill('Tray') }), fits({ equipment: Array(things + 1).fill('Tray') })]).toEqual([true, false]);
    expect([fits({ equipment: [long(name.max)] }), fits({ equipment: [long(name.max + 1)] })]).toEqual([true, false]);
  });
});

it('says the limits and what is wrong in words', () => {
  expect([LAB_LIMITS.idea, LAB_LIMITS.classMinutes, LAB_LIMITS.budgetPerGroup].map(limitText)).toEqual([
    'Up to 2,000 characters.', '10 to 300.', '0 to 1,000.',
  ]);
  expect(problemWith('  ', LAB_LIMITS.idea)).toBe('cannot be empty');
  expect(problemWith(long(2001), LAB_LIMITS.idea)).toBe('is too long. Keep it to 2,000 characters');
  for (const typed of ['', '9', '50.5', 'fifty', '1e2']) {
    expect(problemWith(typed, LAB_LIMITS.classMinutes)).toBe('needs to be a whole number from 10 to 300');
  }
  expect(problemWith('-1', LAB_LIMITS.budgetPerGroup)).toBe('needs to be a number from 0 to 1,000, or empty');
});

it('finds the first field that is not right', () => {
  const limits = { a: { max: 2, needed: true }, b: { from: 1, to: 3, whole: true } };
  expect(firstProblem({ a: 'x', b: '2' }, limits)).toBeNull();
  expect(firstProblem({ a: 'x', b: '4' }, limits)).toMatchObject({ field: 'b' });
  expect(firstProblem({ a: '', b: '4' }, limits)).toMatchObject({ field: 'a' });
});
