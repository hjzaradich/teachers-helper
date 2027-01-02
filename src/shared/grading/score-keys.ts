// Which number key chooses which level.
import type { Criterion, Level } from './percent';

const DIGITS = /^[1-9]$/;

/** The points are their own keys only if every one of the criterion's is a whole number from 1 to 9. */
const byPoints = ({ levels }: Criterion) => levels.every(({ points }) => DIGITS.test(String(points)));

const fewestFirst = ({ levels }: Criterion) => [...levels].sort((a, b) => a.points - b.points);

/** The key shown on a level: its points, or else its place counted from the fewest. Null past the ninth. */
export function keyOfLevel(criterion: Criterion, level: Level): string | null {
  const key = String(byPoints(criterion) ? level.points : fewestFirst(criterion).findIndex(({ id }) => id === level.id) + 1);
  return DIGITS.test(key) ? key : null;
}

export const levelForKey = (criterion: Criterion, key: string): Level | undefined =>
  DIGITS.test(key) ? criterion.levels.find((level) => keyOfLevel(criterion, level) === key) : undefined;
