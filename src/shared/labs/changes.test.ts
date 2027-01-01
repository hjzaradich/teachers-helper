import { expect, it } from 'vitest';
import type { LabContent } from '../content-formats';
import { blankLab } from '../lab-record';
import { changesPrep, restartsSafetyCheck } from './changes';

const lab: LabContent = {
  ...blankLab('My lab'),
  hazards: [{ hazard: 'Glass', precaution: 'Wear goggles.' }],
  materials: [{ name: 'Yeast', amount: 1, unit: 'g', per: 'group', sds: false, note: '' }],
  prepSteps: [{ text: 'Mix', daysBefore: 1 }, { text: 'Fill', daysBefore: 0 }],
};
const [mix, fill] = lab.prepSteps as [LabContent['prepSteps'][number], LabContent['prepSteps'][number]];

it('restarts the safety check for what can make a lab less safe, also while it is half typed', () => {
  const restarts = (change: Partial<LabContent>) => restartsSafetyCheck(lab, { ...lab, ...change });
  expect(restarts({})).toBe(false);
  expect(restarts({ title: 'x', teacherNotes: 'x', costPerGroup: 1 })).toBe(false);
  expect(restarts({ hazards: [] })).toBe(true);
  expect(restarts({ hazards: [{ hazard: 'Glass', precaution: 'Wear gloves.' }] })).toBe(true);
  expect(restarts({ materials: [{ ...lab.materials[0]!, amount: NaN }] })).toBe(true);
  expect(restarts({ prepSteps: [{ ...mix, text: 'Mix it' }, fill] })).toBe(true);
  expect(restarts({ prepSteps: [{ ...mix, daysBefore: 2 }, fill] })).toBe(false);
});

it('takes no notice of spaces at the ends, which are not saved', () => {
  const spaced = { ...lab, hazards: [{ hazard: 'Glass ', precaution: 'Wear goggles.\n' }], prepSteps: [{ ...mix, text: ' Mix' }, fill] };
  expect(restartsSafetyCheck(lab, spaced)).toBe(false);
  expect(changesPrep(lab, spaced)).toBe(false);
});

it('notices other prep by its words and its day, not by its place or by what is empty', () => {
  const changes = (...prepSteps: LabContent['prepSteps']) => changesPrep(lab, { ...lab, prepSteps });
  expect(changes(fill, mix, { text: ' ', daysBefore: 3 })).toBe(false);
  expect(changes(mix)).toBe(true);
  expect(changes(mix, fill, mix)).toBe(true);
  expect(changes({ ...mix, text: 'Mix it' }, fill)).toBe(true);
  expect(changes({ ...mix, daysBefore: 2 }, fill)).toBe(true);
  expect(changes({ ...mix, daysBefore: 0 }, { ...fill, daysBefore: 1 })).toBe(true);
});
