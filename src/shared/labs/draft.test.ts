import { expect, it } from 'vitest';
import type { LabContent } from '../content-formats';
import { blankLab } from '../lab-record';
import { fromDraft, problemIn, toDraft, type LabDraft } from './draft';

const lab: LabContent = {
  ...blankLab('My lab'),
  costPerGroup: 0.75,
  equipment: [{ name: 'Hot plate', perGroup: 0.125, note: '' }],
  materials: [{ name: 'Yeast', amount: 1, unit: 'g', per: 'group', sds: false, note: '' }],
  dataTables: [{ title: 'Foam', columns: ['Tube', 'mL'], rows: [['A', '']] }],
  prepSteps: [{ text: 'Mix', daysBefore: 0 }],
};

const problem = (change: Partial<LabDraft>) => problemIn(fromDraft({ ...toDraft(lab), ...change }));

it('holds numbers as text, and gives the same lab back', () => {
  const draft = toDraft(lab);
  expect(draft.materials[0]!.amount).toBe('1');
  expect(draft.costPerGroup).toBe('0.75');
  expect(fromDraft(draft)).toEqual(lab);
  expect(toDraft(blankLab('x')).costPerGroup).toBe('');
  expect(fromDraft(toDraft(blankLab('x')))).toEqual(blankLab('x'));
});

it('finds nothing wrong with a half-written lab', () => {
  expect(problem({})).toBeNull();
  expect(problem({ topic: '', costPerGroup: ' ' })).toBeNull();
});

it('reads plain numbers only, with or without commas between thousands', () => {
  const amount = (text: string) => {
    const draft = toDraft(lab);
    return fromDraft({ ...draft, materials: [{ ...draft.materials[0]!, amount: text }] }).materials[0]!.amount;
  };
  const read: [string, number][] = [
    ['30', 30], [' 0.5 ', 0.5], ['.5', 0.5], ['5.', 5], ['-2', -2], ['007', 7],
    ['1,000', 1000], ['12,500.25', 12500.25], ['1,000,000', 1_000_000],
  ];
  for (const [text, number] of read) expect(amount(text), text).toBe(number);
  // "0,125" is a decimal comma, so it must not become 125.
  for (const text of ['0x10', '1e3', 'Infinity', '1,00', '1,0000', '1000,000', ',5', '0,125', '1.000,5', '1 000', '1.2.3', '.', '-', '$5']) {
    expect(amount(text), text).toBeNaN();
  }
});

it('writes a very small number so that it can be read again', () => {
  const small = { ...lab, materials: [{ ...lab.materials[0]!, amount: 0.0000005 }] };
  expect(toDraft(small).materials[0]!.amount).toBe('0.0000005');
  expect(fromDraft(toDraft(small))).toEqual(small);
});

it('says which field is wrong, and how', () => {
  const draft = toDraft(lab);
  const material = (amount: string) => ({ materials: [draft.materials[0]!, { ...draft.materials[0]!, amount }] });
  const periods = (min: string, max: string) => ({ periods: { min, max } });
  const cases: [Partial<LabDraft>, string, string][] = [
    [{ title: '  ' }, 'title', 'cannot be empty'],
    [{ title: 'x'.repeat(201) }, 'title', 'is too long. Keep it to 200 characters'],
    [{ costPerGroup: 'a few' }, 'costPerGroup', 'needs to be a number'],
    [{ costPerGroup: '-1' }, 'costPerGroup', 'has to be 0 or more'],
    [{ studentsPerGroup: '' }, 'studentsPerGroup', 'needs to be a number'],
    [{ studentsPerGroup: '2.5' }, 'studentsPerGroup', 'needs to be a whole number'],
    [{ studentsPerGroup: '11' }, 'studentsPerGroup', 'cannot be more than 10'],
    [material(''), 'materials.1.amount', 'needs to be a number'],
    [material('0'), 'materials.1.amount', 'has to be more than 0'],
    [material('200000'), 'materials.1.amount', 'cannot be more than 100,000'],
    [periods('3', '2'), 'periods.min', 'cannot be more than the most'],
    [periods('', '2'), 'periods.min', 'needs to be a number'],
  ];
  for (const [change, path, text] of cases) {
    expect(problem(change), JSON.stringify(change).slice(0, 80)).toEqual({ path, text });
  }
});
