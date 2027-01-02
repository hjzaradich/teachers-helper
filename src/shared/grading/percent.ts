// Points, weights and percent for one student's rubric.

export interface Level {
  id: string;
  points: number;
  description: string;
}

export interface Criterion {
  id: string;
  name: string;
  weight: number;
  /** From most to fewest points. */
  levels: Level[];
}

const chosenLevel = (criterion: Criterion, chosen: Record<string, string>) =>
  criterion.levels.find((level) => level.id === chosen[criterion.id]);

export function isComplete(criteria: Criterion[], chosen: Record<string, string>): boolean {
  return criteria.every((criterion) => chosenLevel(criterion, chosen));
}

// Takes off what binary arithmetic adds: 0.4 + 0.8 is 1.2000000000000002.
const tidy = (n: number, decimals = 9) => Number(n.toFixed(decimals));

/** Criterion id to level id. Null until every criterion has a level, or when nothing can be earned. */
export function total(criteria: Criterion[], chosen: Record<string, string>): { points: number; outOf: number; percent: number } | null {
  let earned = 0;
  let possible = 0;
  for (const criterion of criteria) {
    const level = chosenLevel(criterion, chosen);
    if (!level) return null;
    earned += level.points * criterion.weight;
    possible += Math.max(...criterion.levels.map((l) => l.points)) * criterion.weight;
  }
  const points = tidy(earned);
  const outOf = tidy(possible);
  if (outOf === 0) return null;
  // Ten times the percent to eight places is the percent to nine. Math.round then takes a half up.
  const percent = Math.round(tidy((points / outOf) * 1000, 8)) / 10;
  return { points, outOf, percent };
}
