import { Fragment } from 'react';
import { CHART, gradeChart } from '../../../../shared/conference/chart';
import type { SheetContent } from '../../../../shared/conference/draft';

/** The same as on the printed page, which `chart` in the main process's document.ts draws. */
export function TrendChart({ trend }: { trend: SheetContent['trend'] }) {
  const { label, grid, line, points } = gradeChart(trend);
  return (
    <svg
      className="conf-chart"
      viewBox={`0 0 ${CHART.width} ${CHART.height}`}
      role="img"
      aria-label={label}
      fontSize={CHART.text}
      fill="currentColor"
      stroke="none"
    >
      {grid.map(({ y, text }) => (
        <Fragment key={text}>
          <line x1={CHART.left} x2={CHART.right} y1={y} y2={y} stroke="currentColor" strokeWidth={0.4} />
          <text x={CHART.left - 5} y={y + 3} textAnchor="end">
            {text}
          </text>
        </Fragment>
      ))}
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth={1.5} />
      {points.map(({ x, y, text, textY, day }, i) => (
        <Fragment key={i}>
          <circle cx={x} cy={y} r={2.8} />
          <text x={x} y={textY} textAnchor="middle" fontWeight={600}>
            {text}
          </text>
          <text x={x} y={CHART.height - 5} textAnchor="middle">
            {day}
          </text>
        </Fragment>
      ))}
    </svg>
  );
}
