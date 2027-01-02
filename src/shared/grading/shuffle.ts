// The order of students while names are hidden.

/** FNV-1a, mixed once more: by itself, texts that differ only at the end come out close together. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * The same order each time for one seed, and never that of the list, for two or more. Each one's place comes
 * from its own id, so that one who joins leaves the others as they were.
 */
export function shuffled<T extends { id: string }>(list: T[], seed: string): T[] {
  const place = new Map(list.map(({ id }) => [id, hash(`${seed}/${id}`)]));
  const order = [...list].sort((a, b) => place.get(a.id)! - place.get(b.id)! || a.id.localeCompare(b.id));
  if (order.length > 1 && order.every((one, i) => one === list[i])) order.push(order.shift()!);
  return order;
}
