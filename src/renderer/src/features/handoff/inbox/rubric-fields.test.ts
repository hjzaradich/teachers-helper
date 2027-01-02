import { describe, expect, it } from 'vitest';
import sample from '../../../../../main/handoff/samples/rubric-draft/result.json';
import { toContent, toFields, totalOf } from './rubric-fields';

const output = sample.jobs[0]!.output;
const fields = () => toFields(output)!;
const first = (change: { weight?: string; points?: string }) => {
  const all = fields();
  const [one] = all.criteria;
  if (change.weight !== undefined) one!.weight = change.weight;
  if (change.points !== undefined) one!.levels[0]!.points = change.points;
  return all;
};
const stored = (change: { weight?: string; points?: string }) => {
  const { criteria } = toContent(first(change)) as { criteria: { weight: unknown; levels: { points: unknown }[] }[] };
  return [criteria[0]!.weight, criteria[0]!.levels[0]!.points];
};

it('gives the fields of the editor and back, without a change', () => {
  expect(toContent(fields())).toEqual(output);
  expect(fields().criteria[0]).toMatchObject({ weight: '1', basis: output.criteria[0]!.basis });
  expect(fields().criteria[0]!.levels[0]!.points).toBe('8');
});

it('stores a number that can be read as a number', () => {
  expect(stored({ weight: '1.5', points: ' 7 ' })).toEqual([1.5, 7]);
  expect(stored({ weight: '.5', points: '0' })).toEqual([0.5, 0]);
  expect(stored({ weight: '1e-7' })).toEqual([1e-7, 8]);
});

it.each(['abc', '', '  ', '1,5', '0x2', 'NaN', 'Infinity', '8 points'])('keeps %j as she typed it', (typed) => {
  expect(stored({ weight: typed, points: typed })).toEqual([typed, typed]);
  const back = toFields(toContent(first({ weight: typed, points: typed })))!;
  expect([back.criteria[0]!.weight, back.criteria[0]!.levels[0]!.points]).toEqual([typed, typed]);
});

it('gives nothing, and does not throw, for what is not a rubric', () => {
  const [criterion] = output.criteria;
  for (const content of [
    null, undefined, 7, 'text', [], {}, { title: 7, criteria: [] }, { title: '', criteria: {} },
    { title: '', criteria: [null] }, { title: '', criteria: [{ ...criterion, levels: null }] },
    { title: '', criteria: [{ ...criterion, levels: [null] }] }, { title: '', criteria: [{ ...criterion, name: 1 }] },
    { title: '', criteria: [{ ...criterion, weight: null }] }, { title: '', criteria: [{ ...criterion, basis: undefined }] },
    { title: '', criteria: [{ ...criterion, levels: [{ points: 1, description: 2 }] }] },
  ]) {
    expect(toFields(content), JSON.stringify(content)).toBeNull();
  }
});

describe('the total', () => {
  const of = (...criteria: [string, string[]][]) =>
    totalOf({
      title: '',
      criteria: criteria.map(([weight, points]) => ({
        id: null, name: '', basis: '', weight, levels: points.map((p) => ({ id: null, points: p, description: '' })),
      })),
    });

  it('is the top level of each criterion times its weight, added up', () => {
    expect(totalOf(fields())).toBe(40); // 8 + 8 + 4 for the model and the same for the writing
    expect(of(['2', ['1', '4', '0']], ['1', ['3', '0']])).toBe(11);
  });

  it('has no floating-point tail', () => {
    expect(of(['0.1', ['1', '0']], ['0.2', ['1', '0']])).toBe(0.3);
  });

  it('is nothing while a number cannot be read', () => {
    expect(of(['one', ['1', '0']])).toBeNull();
    expect(of(['1', ['4', '']])).toBeNull();
  });
});
