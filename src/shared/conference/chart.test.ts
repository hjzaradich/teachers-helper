import { expect, it } from 'vitest';
import { CHART, chartImage, gradeChart } from './chart';

const point = (title: string, day: string, percent: number) => ({ assignmentId: title, title, day, percent });

it('has a number for each point, its day under it, and lines at 0, 50 and 100', () => {
  const chart = gradeChart([point('Enzyme lab', '2026-12-01', 81.3), point('Cell model', '2027-01-05', 0)]);
  expect(chart.points.map(({ text, day }) => [text, day])).toEqual([['81.3', 'Dec 1'], ['0', 'Jan 5']]);
  expect(chart.grid.map(({ text }) => text)).toEqual(['100%', '50%', '0%']);
  expect(chart.grid[2]!.y).toBe(chart.points[1]!.y);
  expect(chart.line.split(' ')).toHaveLength(2);
});

it('says in words what it shows, for a screen reader', () => {
  const chart = gradeChart([point('Enzyme lab', '2026-12-01', 81.3), point('Cell model', '2027-01-05', 0)]);
  expect(chart.label).toBe('Grades from 0 to 100 percent: Enzyme lab, Dec 1, 81.3%; Cell model, Jan 5, 0%.');
});

it('shows one point without a line', () => {
  const chart = gradeChart([point('Enzyme lab', '2026-12-01', 75)]);
  expect(chart.points).toHaveLength(1);
  expect(chart.line).toBe('');
});

it('puts a number below its point in a dip, and else above, always inside the chart', () => {
  const numbers = (...percents: number[]) => gradeChart(percents.map((p) => point('A', '2026-12-01', p))).points.map((p) => p.textY - p.y > 0);
  expect(numbers(90, 60, 90)).toEqual([false, true, false]);
  // Under these it would be on top of the days.
  expect(numbers(90, 5, 90)).toEqual([false, false, false]);
  for (const p of gradeChart([point('A', '2026-12-01', 100), point('A', '2026-12-01', 0)]).points) {
    expect(p.textY).toBeGreaterThan(8);
    expect(p.textY).toBeLessThan(CHART.height);
  }
});

it('is one picture, with its numbers as text and no title in it', () => {
  const { src, label } = chartImage([point('<Enzyme> & lab', '2026-12-01', 81.3)]);
  const svg = decodeURIComponent(src.replace('data:image/svg+xml,', ''));
  expect(svg).toContain('>81.3</text>');
  expect(svg).not.toContain('Enzyme');
  expect(label).toContain('<Enzyme> & lab');
});
