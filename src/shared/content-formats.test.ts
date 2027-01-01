import { expect, it } from 'vitest';
import { z } from 'zod';
import { labContentSchema, repeatRuleSchema, type LabContent } from './content-formats';

const lab: LabContent = {
  title: 'Made-up lab',
  topic: 'Enzymes',
  drivingQuestion: 'What changes how fast an enzyme works?',
  summary: 'Students compare foam heights.',
  periods: { min: 1, max: 2 },
  studentsPerGroup: 4,
  costPerGroup: null,
  equipment: [{ name: 'Balance', perGroup: 0.5, note: '' }],
  materials: [{ name: 'Potato', amount: 0.25, unit: 'each', per: 'group', sds: false, note: '' }],
  procedures: {
    full: { intro: 'Follow the steps.', steps: ['Cut the potato.'] },
    questionOnly: { intro: 'Plan your own steps.', steps: [] },
    studentDesigned: { intro: 'Choose your own question.', steps: [] },
  },
  dataTables: [{ title: 'Foam', columns: ['Tube', 'Height (cm)'], rows: [['1', '']] }],
  analysisQuestions: [{ question: 'What happened?', answer: '' }],
  teacherNotes: '',
  hazards: [{ hazard: 'Knife', precaution: 'Cut away from your hand.' }],
  prepSteps: [{ text: 'Buy potatoes.', daysBefore: 2 }],
};

it('takes a complete lab as it is', () => {
  expect(labContentSchema.parse(lab)).toEqual(lab);
});

it('refuses a lab whose parts do not fit together', () => {
  const refuses = (change: object) => expect(labContentSchema.safeParse({ ...lab, ...change }).success).toBe(false);
  refuses({ periods: { min: 3, max: 2 } });
  refuses({ dataTables: [{ title: 'Foam', columns: ['Tube', 'Height'], rows: [['1']] }] });
  refuses({ procedures: { ...lab.procedures, full: { intro: 'Follow the steps.', steps: [] } } });
  refuses({ verified: true }); // whether it is verified is never up to the content
  refuses({ title: '   ' });
});

it('can be written as a JSON Schema, for the Claude hand-off', () => {
  expect(z.toJSONSchema(labContentSchema, { io: 'input' })).toMatchObject({ type: 'object', additionalProperties: false });
});

it('takes only the repeat rules the app knows', () => {
  expect(repeatRuleSchema.safeParse({ kind: 'weekly', weekday: 5 }).success).toBe(true);
  expect(repeatRuleSchema.safeParse({ kind: 'weekly' }).success).toBe(false);
  expect(repeatRuleSchema.safeParse({ kind: 'daily' }).success).toBe(false);
});
