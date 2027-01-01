import { expect, it } from 'vitest';
import { asOutline, BLANK_SEGMENT, linesOf, minutesFrom, minutesOf, moved, startsOf, totalText } from './outline-edit';

const segment = (title: string, minutes: number, questions: string[] = []) => ({
  minutes, kind: 'teach', title, teacherDoes: 'Explain.', studentsDo: 'Listen.', uses: ['Board'],
  checkIns: questions.map((question) => ({ question, answer: 'Yes.', misconception: '' })),
});
const outline = {
  title: 'Osmosis', topic: 'Water', summary: 'Short.', objectives: ['Explain it.'],
  days: [{ title: 'Day 1', segments: [segment('Hook', 5), segment('Model', 30, ['Why?']), segment('Close', 15)] }],
};

it('moves a part with its questions, and the start times follow', () => {
  const { segments } = asOutline(outline).days[0]!;
  const next = moved(segments, 1, 0);
  expect(next.map(({ title }) => title)).toEqual(['Model', 'Hook', 'Close']);
  expect(next[0]!.checkIns).toEqual([{ question: 'Why?', answer: 'Yes.', misconception: '' }]);
  expect(startsOf(segments)).toEqual([0, 5, 35]);
  expect(startsOf(next)).toEqual([0, 30, 35]);
  expect(moved(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
});

it('leaves an outline that fits as it is', () => {
  expect(asOutline(outline)).toEqual(outline);
});

it('makes something to show of any content, and keeps what can be read of it', () => {
  const empty = { title: '', topic: '', summary: '', objectives: [], days: [] };
  for (const content of [null, undefined, 7, 'text', [], {}, { title: 3, objectives: 'x', days: { 0: 'x' } }]) {
    expect(asOutline(content)).toEqual(empty);
  }
  const broken = { ...outline, days: [null, { title: 'Day 2', segments: [7, { ...segment('Model', 5), minutes: '1o', kind: 'toString', checkIns: [null, { question: 'Why?' }] }] }] };
  const { days } = asOutline(broken);
  expect(days[0]).toEqual({ title: '', segments: [] });
  expect(days[1]!.segments[0]).toMatchObject({ title: '', minutes: '', kind: '', uses: [], checkIns: [] });
  expect(days[1]!.segments[1]).toMatchObject({
    title: 'Model', minutes: '1o', kind: '',
    checkIns: [{ question: '', answer: '', misconception: '' }, { question: 'Why?', answer: '', misconception: '' }],
  });
});

it('reads minutes only from a whole number, and keeps anything else as typed', () => {
  expect(['10', ' 7 ', '0', '', '1o', '2.5', '-3', '99999999999999999999'].map(minutesFrom)).toEqual([10, 7, 0, '', '1o', '2.5', '-3', '99999999999999999999']);
  expect([10, '1o', ''].map((minutes) => minutesOf({ ...BLANK_SEGMENT, minutes }))).toEqual([10, 0, 0]);
});

it('says how the minutes of a day compare with the class', () => {
  const of = (...minutes: (number | string)[]) => minutes.map((each) => ({ ...BLANK_SEGMENT, minutes: each }));
  expect(totalText(of(20, 30), 50)).toBe('50 of 50 minutes');
  expect(totalText(of(25, 30), 50)).toBe('55 of 50 minutes, 5 over');
  expect(totalText(of(45, '1o'), 50)).toBe('45 of 50 minutes, 5 under');
  expect(totalText([], 50)).toBe('0 of 50 minutes, 50 under');
  expect(totalText(of(50), null)).toBe('50 minutes');
  expect(totalText(of(1), null)).toBe('1 minute');
});

it('counts only whole minutes of 0 or more, so that no start goes backwards', () => {
  const segments = [20, 2.5, -5, NaN, 30].map((minutes) => ({ ...BLANK_SEGMENT, minutes }));
  expect(segments.map(minutesOf)).toEqual([20, 0, 0, 0, 30]);
  expect(startsOf(segments)).toEqual([0, 20, 20, 20, 20]);
  expect(totalText(segments, 50)).toBe('50 of 50 minutes');
});

it('takes one thing from each line', () => {
  expect(linesOf('Board\n\n  \nRed, blue pens\n')).toEqual(['Board', 'Red, blue pens']);
  expect(linesOf('')).toEqual([]);
});
