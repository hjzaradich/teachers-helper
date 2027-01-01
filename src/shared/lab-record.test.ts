import { expect, it } from 'vitest';
import { labContentSchema, type LabContent } from './content-formats';
import { blankLab, labRecordSchema } from './lab-record';

it('accepts a half-written lab of her own', () => {
  expect(labRecordSchema.safeParse(blankLab('My lab')).success).toBe(true);
  expect(labRecordSchema.safeParse(blankLab('  ')).success).toBe(false);
  expect(labContentSchema.safeParse(blankLab('My lab')).success).toBe(false);
});

const material = { name: '', amount: 1, unit: 'g', per: 'group', sds: false, note: '' } as const;
const withLab = (change: Partial<LabContent>) => ({ ...blankLab('My lab'), ...change });

it('lets every text but the title be empty', () => {
  const procedure = { intro: '', steps: [''] };
  const lab = withLab({
    equipment: [{ name: '', perGroup: 1, note: '' }],
    materials: [material],
    procedures: { full: procedure, questionOnly: procedure, studentDesigned: procedure },
    dataTables: [{ title: '', columns: [''], rows: [['']] }],
    analysisQuestions: [{ question: '', answer: '' }],
    hazards: [{ hazard: '', precaution: '' }],
    prepSteps: [{ text: '', daysBefore: 0 }],
  });
  expect(labRecordSchema.parse(lab)).toEqual(lab);
});

it('keeps every other limit of a finished lab', () => {
  const broken: Partial<LabContent>[] = [
    { title: 'x'.repeat(201) },
    { topic: 'x'.repeat(101) },
    { periods: { min: 2, max: 1 } },
    { studentsPerGroup: 0 },
    { costPerGroup: -1 },
    { materials: [{ ...material, unit: 'litre' as 'g' }] },
    { materials: [{ ...material, amount: 0 }] },
    { materials: Array.from({ length: 61 }, () => material) },
    { dataTables: [{ title: '', columns: ['a', 'b'], rows: [['']] }] },
    { prepSteps: [{ text: '', daysBefore: 61 }] },
  ];
  for (const change of broken) {
    expect(labRecordSchema.safeParse(withLab(change)).success, JSON.stringify(change).slice(0, 80)).toBe(false);
  }
});
