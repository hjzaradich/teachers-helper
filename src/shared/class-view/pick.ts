/** A number from 0 up to 1, as Math.random gives. */
export type Random = () => number;

/**
 * The next name, from those who have not had a turn. `picked` is the new list to keep.
 * When everyone has had a turn it starts again, without the student picked last.
 * Null when there is nobody to pick from.
 */
export function pickNext(
  ids: string[],
  alreadyPicked: string[],
  random: Random,
): { id: string; picked: string[] } | null {
  const here = [...new Set(ids)];
  if (here.length === 0) return null;

  const had = new Set(alreadyPicked);
  let waiting = here.filter((id) => !had.has(id));
  // Someone away today stays on the list, so they do not get a second turn on return.
  let before = alreadyPicked;
  if (waiting.length === 0) {
    const last = alreadyPicked.at(-1);
    waiting = here.length > 1 ? here.filter((id) => id !== last) : here;
    before = [];
  }

  const id = waiting[Math.floor(random() * waiting.length)]!;
  return { id, picked: [...before, id] };
}
