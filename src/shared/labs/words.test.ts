import { expect, it } from 'vitest';
import { blankLab } from '../lab-record';
import {
  amountText, askedQuestions, costText, daysBeforeText, handoutGaps, isForTeacher, labLabels, longDate, named, perGroupText,
  periodsText, runLabels, unaskedAnswers, writtenPrepSteps,
} from './words';

it('writes amounts the way they are read', () => {
  const text = (amount: number, unit: Parameters<typeof amountText>[0]['unit']) => amountText({ amount, unit });
  expect(text(30, 'mL')).toBe('30 mL');
  expect(text(5, 'each')).toBe('5');
  expect(text(5, 'drop')).toBe('5 drops');
  expect(text(1, 'drop')).toBe('1 drop');
  expect(text(0.5, 'cup')).toBe('0.5 cup');
  expect(text(2, 'cup')).toBe('2 cups');
  expect(text(1500, 'mL')).toBe('1500 mL');
});

it('writes very small numbers in full, and never calls a cost nothing that is not', () => {
  expect(amountText({ amount: 1e-7, unit: 'g' })).toBe('0.0000001 g');
  expect(amountText({ amount: 1e-25, unit: 'each' })).toBe(`0.${'0'.repeat(24)}1`);
  expect(perGroupText(3e-7)).toBe('0.0000003 per group');
  expect(costText(0)).toBe('$0.00');
  for (const cost of [0.004, 0.009, 1e-7]) expect(costText(cost)).toBe('less than $0.01');
  expect(costText(0.01)).toBe('$0.01');
});

it('writes how many one group gets, or how many groups share one', () => {
  const cases: [number, string][] = [
    [1, '1 per group'], [2, '2 per group'], [0.5, '1 for 2 groups'], [0.125, '1 for 8 groups'], [0.4, '0.4 per group'],
  ];
  for (const [perGroup, text] of cases) expect(perGroupText(perGroup)).toBe(text);
  for (let groups = 2; groups <= 100; groups++) expect(perGroupText(1 / groups)).toBe(`1 for ${groups} groups`);
});

it('has the written prep steps in the order they are done, and questions apart from answers without one', () => {
  const lab = {
    ...blankLab('x'),
    prepSteps: [{ text: 'Fill', daysBefore: 0 }, { text: ' ', daysBefore: 3 }, { text: 'Order', daysBefore: 9 }, { text: 'Mix', daysBefore: 0 }],
    analysisQuestions: [{ question: 'Why?', answer: '' }, { question: ' ', answer: 'Algae' }, { question: '', answer: '' }],
  };
  expect(writtenPrepSteps(lab).map(({ text }) => text)).toEqual(['Order', 'Fill', 'Mix']);
  expect(lab.prepSteps[0]!.text).toBe('Fill');
  expect(askedQuestions(lab)).toEqual([{ question: 'Why?', answer: '' }]);
  expect(unaskedAnswers(lab)).toEqual(['Algae']);
  expect([named(' Yeast '), named(' ')]).toEqual(['Yeast', 'No name yet']);
});

it('writes class periods, costs and lead times', () => {
  expect(periodsText({ min: 1, max: 1 })).toBe('1 class period');
  expect(periodsText({ min: 3, max: 3 })).toBe('3 class periods');
  expect(periodsText({ min: 1, max: 2 })).toBe('1 to 2 class periods');
  expect(costText(0.75)).toBe('$0.75');
  expect(costText(4)).toBe('$4.00');
  expect(costText(null)).toBe('not known');
  expect([0, 1, 7].map(daysBeforeText)).toEqual(['On the day', '1 day before', '7 days before']);
});

it('writes a day out, with the year only if it is another one', () => {
  expect(longDate('2027-01-14', '2027-12-31')).toBe('Thursday, January 14');
  expect(longDate('2028-01-14', '2027-12-31')).toBe('Friday, January 14, 2028');
  expect(longDate('2027-01-14')).toBe('Thursday, January 14, 2027');
});

it('gives every lab a label of its own, also with equal titles', () => {
  const labels = labLabels([
    { id: 'a', title: 'Osmosis' },
    { id: 'b', title: 'Osmosis (2)' },
    { id: 'c', title: 'osmosis' },
    { id: 'd', title: 'Osmosis' },
  ]);
  expect([...labels]).toEqual([
    ['a', 'Open lab: Osmosis'],
    ['b', 'Open lab: Osmosis (2)'],
    ['c', 'Open lab: osmosis (3)'],
    ['d', 'Open lab: Osmosis (4)'],
  ]);
});

it('tells runs on one day apart, by their size and then by a number', () => {
  const size = { sections: 1, groupsPerSection: 8 };
  const labels = runLabels(
    [
      { id: 'a', date: '2027-01-14', ...size },
      { id: 'b', date: '2027-01-15', ...size },
      { id: 'c', date: '2027-01-15', sections: 5, groupsPerSection: 1 },
      { id: 'd', date: '2027-01-15', ...size },
    ],
    '2027-01-08',
  );
  expect([...labels]).toEqual([
    ['a', 'Thursday, January 14'],
    ['b', 'Friday, January 15 (1 section, 8 groups in each, run 1)'],
    ['c', 'Friday, January 15 (5 sections, 1 group in each)'],
    ['d', 'Friday, January 15 (1 section, 8 groups in each, run 2)'],
  ]);
});

it('knows what the teacher handles by how the note starts', () => {
  for (const note of ['For the teacher.', 'for the teacher, to mix', '  For the teacher']) expect(isForTeacher({ note }), note).toBe(true);
  for (const note of ['', 'Not for the teacher', 'For the teachers’ room', 'For students']) expect(isForTeacher({ note }), note).toBe(false);
});

it('says which parts a handout will not have', () => {
  const lab = blankLab('Pond water');
  const noHazards = 'No hazards are written in this lab, so the handout has no “Stay safe” part.';
  const nothingToDo = 'This version has no introduction and no steps, so the handout has no “What to do” part.';
  expect(handoutGaps(lab, 'full')).toEqual([noHazards, nothingToDo]);
  const procedures = { ...lab.procedures, questionOnly: { intro: ' ', steps: ['', 'Look'] } };
  const hazards = [{ hazard: '', precaution: 'Stay back.' }];
  expect(handoutGaps({ ...lab, procedures, hazards }, 'questionOnly')).toEqual([]);
  expect(handoutGaps({ ...lab, procedures, hazards }, 'studentDesigned')).toEqual([nothingToDo]);
});
