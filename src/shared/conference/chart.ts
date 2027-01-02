// The grade chart, one picture for the screen and the paper.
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

/**
 * For an <img>, which both the window and a printed page may show. Nothing in it was typed by anybody:
 * the titles are in `label` only, which goes in `alt`.
 */
export function chartImage(trend: SheetContent['trend']): { src: string; label: string } {
  const { label, grid, line, points } = gradeChart(trend);
  const { width, height, left, right, text: size } = CHART;
  const text = (x: number, y: number, anchor: string, words: string, weight = 400) =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" font-weight="${weight}">${words}</text>`;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="system-ui, sans-serif" font-size="${size}">`,
    ...grid.map(
      ({ y, text: percent }) =>
        `<line x1="${left}" x2="${right}" y1="${y}" y2="${y}" stroke="black" stroke-width="0.4"/>${text(left - 5, y + 3, 'end', percent)}`,
    ),
    `<polyline points="${line}" fill="none" stroke="black" stroke-width="1.5"/>`,
    ...points.map(
      ({ x, y, text: percent, textY, day }) =>
        `<circle cx="${x}" cy="${y}" r="2.8"/>${text(x, textY, 'middle', percent, 600)}${text(x, height - 5, 'middle', day)}`,
    ),
    '</svg>',
  ];
  return { src: `data:image/svg+xml,${encodeURIComponent(svg.join(''))}`, label };
}
