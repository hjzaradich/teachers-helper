type Entry = { assignmentId: string; title: string; day: string; percent?: number };

const isSame = (a: Entry, b: Entry) =>
  a.assignmentId === b.assignmentId && a.title === b.title && a.day === b.day && a.percent === b.percent;

/**
 * Which entries of a list are still in `chosen`, which can only have lost some. Null if anything in
 * `chosen` was added, changed, doubled or moved.
 */
export function kept<T extends Entry>(list: T[], chosen: T[]): boolean[] | null {
  let at = 0;
  const flags = list.map((entry) => at < chosen.length && isSame(entry, chosen[at]!) && ++at > 0);
  return at === chosen.length ? flags : null;
}
