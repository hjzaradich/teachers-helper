import { expect, it } from 'vitest';
import { trendPoints } from './trend';

const t = (percent: number, title = 'Lab') => ({ assignmentId: title, title, day: '2026-12-01', percent });
const size = { width: 200, height: 100 };

it('draws 0 at the bottom and 100 at the top', () => expect(trendPoints([t(0), t(50), t(100)], { width: 200, height: 100 }).map((p) => p.y)).toEqual([100, 50, 0]));

it('keeps a small change small', () => expect(trendPoints([t(88), t(90)], size).map((p) => p.y)).toEqual([12, 10]));

it('spaces points evenly from edge to edge, with their numbers and names', () =>
  expect(trendPoints([t(80, 'A'), t(80, 'B'), t(80, 'C')], size)).toEqual([
    { x: 0, y: 20, percent: 80, title: 'A' },
    { x: 100, y: 20, percent: 80, title: 'B' },
    { x: 200, y: 20, percent: 80, title: 'C' },
  ]));

it('puts one point in the middle, and draws nothing for none', () => {
  expect(trendPoints([t(75)], size)).toEqual([{ x: 100, y: 25, percent: 75, title: 'Lab' }]);
  expect(trendPoints([], size)).toEqual([]);
});
