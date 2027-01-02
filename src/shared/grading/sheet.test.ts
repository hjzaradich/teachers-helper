import { expect, it } from 'vitest';
import type { ScoreSheet } from '../contract/grading';
import { applyChange } from './sheet';

const sheet: ScoreSheet = {
  assignmentId: 'a',
  classId: 'c',
  title: 'T',
  className: 'C',
  practice: true,
  final: false,
  rubric: {
    id: 'r',
    title: 'R',
    draft: false,
    criteria: ['x', 'y'].map((id) => ({ id, name: id, weight: 1, levels: [2, 1].map((points) => ({ id: id + points, points, description: '' })) })),
  },
  entries: ['ada', 'ben'].map((id) => ({
    student: { id, code: id, name: id, preferredName: '', practice: true },
    status: 'open',
    late: false,
    levels: {},
    comments: [],
    percent: null,
  })),
};
const level = (s: ScoreSheet, criterionId: string, levelId: string | null) =>
  applyChange(s, { kind: 'level', studentId: 'ada', criterionId, levelId });

it('works out status and percent as the main process does, for that student only', () => {
  const one = level(sheet, 'x', 'x2');
  expect(one.entries[0]).toMatchObject({ status: 'open', percent: null, levels: { x: 'x2' } });
  const both = level(one, 'y', 'y1');
  expect(both.entries[0]).toMatchObject({ status: 'scored', percent: 75 });
  expect(both.entries[1]).toBe(sheet.entries[1]);
  const missing = applyChange(both, { kind: 'status', studentId: 'ada', status: 'missing' });
  expect(missing.entries[0]).toMatchObject({ status: 'missing', percent: null });
  expect(level(missing, 'x', null).entries[0]).toMatchObject({ status: 'missing', levels: { y: 'y1' } });
  expect(level(missing, 'x', 'x1').entries[0]).toMatchObject({ status: 'scored', percent: 50 });
  expect(applyChange(missing, { kind: 'status', studentId: 'ada', status: 'open' }).entries[0]).toMatchObject({ status: 'scored' });
  expect(applyChange(missing, { kind: 'late', studentId: 'ada', late: true }).entries[0]).toMatchObject({ late: true, status: 'missing' });
});
