// Where each point of the grade chart goes. y grows downwards, as on a screen.
import type { SheetContent } from './draft';

/** The height is always 0 to 100 percent, so a small change never looks like a large one. */
export function trendPoints(
  trend: SheetContent['trend'],
  size: { width: number; height: number },
): { x: number; y: number; percent: number; title: string }[] {
  return trend.map(({ percent, title }, i) => ({
    // One point alone goes in the middle.
    x: trend.length === 1 ? size.width / 2 : (size.width * i) / (trend.length - 1),
    y: (size.height * (100 - percent)) / 100,
    percent,
    title,
  }));
}
