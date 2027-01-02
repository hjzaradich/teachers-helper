// The grade chart as numbers and texts, so that the screen and the paper draw the same one.
import { shortDay, type SheetContent } from './draft';
import { trendPoints } from './trend';

/** In units of the SVG's view box. On paper, one is a point. */
export const CHART = { width: 520, height: 128, left: 34, right: 504, text: 9 } as const;
const TOP = 16;
const BOTTOM = 110;
const ABOVE = -6;
const BELOW = 13;
/** Lower than this, a number under its point would be on top of the days. */
const LOW = 15;

export interface GradeChart {
  /** What it shows, for somebody who does not see it. */
  label: string;
  grid: { y: number; text: string }[];
  /** For a polyline. Empty for fewer than two points. */
  line: string;
  points: { x: number; y: number; text: string; textY: number; day: string }[];
}

const tidy = (n: number) => Math.round(n * 10) / 10;

export function gradeChart(trend: SheetContent['trend']): GradeChart {
  const size = { width: CHART.right - CHART.left - 24, height: BOTTOM - TOP };
  const places = trendPoints(trend, size).map(({ x, y }) => ({ x: tidy(x + CHART.left + 12), y: tidy(y + TOP) }));
  const isDip = (i: number) => {
    const { percent } = trend[i]!;
    const beside = [trend[i - 1], trend[i + 1]].flatMap((other) => (other ? [other.percent] : []));
    return percent >= LOW && beside.length > 0 && beside.every((other) => other > percent);
  };
  const words = trend.map(({ title, day, percent }) => `${title}, ${shortDay(day)}, ${percent}%`);
  return {
    label: `Grades from 0 to 100 percent: ${words.join('; ')}.`,
    grid: [100, 50, 0].map((percent) => ({ y: tidy(TOP + (size.height * (100 - percent)) / 100), text: `${percent}%` })),
    line: places.length > 1 ? places.map(({ x, y }) => `${x},${y}`).join(' ') : '',
    points: places.map(({ x, y }, i) => ({
      x,
      y,
      text: String(trend[i]!.percent),
      textY: tidy(y + (isDip(i) ? BELOW : ABOVE)),
      day: shortDay(trend[i]!.day),
    })),
  };
}
