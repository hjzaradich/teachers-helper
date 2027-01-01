import { expect, it } from 'vitest';
import type { LabContent } from '../content-formats';
import { blankLab } from '../lab-record';
import { toDraft, type LabDraft } from './draft';
import { labEditSchema, sameDraft } from './edit';

const lab: LabContent = {
  ...blankLab('My lab'),
  equipment: [{ name: 'Hot plate', perGroup: 0.125, note: '' }],
  materials: [{ name: 'Yeast', amount: 1, unit: 'g', per: 'group', sds: true, note: '' }],
  dataTables: [{ title: 'Foam', columns: ['Tube', 'mL'], rows: [['A', '']] }],
  analysisQuestions: [{ question: 'Why?', answer: '' }],
  hazards: [{ hazard: 'Glass', precaution: '' }],
  prepSteps: [{ text: 'Mix', daysBefore: 0 }],
};
const from = toDraft(lab);
const fits = (change: Partial<LabDraft>, rest: object = {}) =>
  labEditSchema.safeParse({ draft: { ...from, ...change }, from, ...rest });

it('gives back exactly what was typed, however unfinished', () => {
  const change: Partial<LabDraft> = {
    title: ` ${'x'.repeat(5000)} \n`,
    periods: { min: '', max: '1.' },
    costPerGroup: 'a few',
    materials: [{ ...from.materials[0]!, name: ' ', amount: '0.' }, { ...from.materials[0]!, name: '', amount: '' }],
    hazards: Array.from({ length: 200 }, () => ({ hazard: '', precaution: '' })),
  };
  for (const pickedUnit of [undefined, null, 'u1']) {
    const edit = { draft: { ...from, ...change }, from, pickedUnit };
    expect(labEditSchema.parse(edit)).toEqual(edit);
  }
});

it('takes nothing of another shape, and no nonsense', () => {
  expect(fits({}).success).toBe(true);
  expect(fits({}, { extra: 1 }).success).toBe(false);
  expect(fits({}, { from: undefined }).success).toBe(false);
  expect(fits({}, { pickedUnit: 1 }).success).toBe(false);
  expect(fits({ periods: { min: 1, max: '1' } as never }).success).toBe(false);
  expect(fits({ extra: '' } as never).success).toBe(false);
  expect(fits({ materials: [{ ...from.materials[0]!, unit: 'stone' as never }] }).success).toBe(false);
  expect(fits({ teacherNotes: 'x'.repeat(5_000_000) }).success).toBe(false);
});

it('tells two drafts apart by what is typed, spaces too, and not by the order of their keys', () => {
  expect(sameDraft(from, Object.fromEntries(Object.entries(from).reverse()) as LabDraft)).toBe(true);
  expect(sameDraft(from, { ...from, title: 'My lab ' })).toBe(false);
  expect(sameDraft(from, { ...from, prepSteps: [...from.prepSteps, { text: '', daysBefore: '0' }] })).toBe(false);
  expect(sameDraft(from, { ...from, materials: [{ ...from.materials[0]!, sds: false }] })).toBe(false);
});
