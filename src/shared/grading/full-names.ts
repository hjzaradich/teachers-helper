// Names as they are shown: a full name that two students have gets the code after it. Only for showing, never
// for finding names in a comment.
interface Listed {
  id: string;
  name: string;
  code: string;
}

const folded = (name: string) => name.trim().normalize('NFC').toLowerCase();

export function fullNames(students: readonly Listed[]): (student: Listed) => string {
  const ids = new Map<string, Set<string>>();
  for (const { id, name } of students) ids.set(folded(name), (ids.get(folded(name)) ?? new Set()).add(id));
  return ({ name, code }) => ((ids.get(folded(name))?.size ?? 0) > 1 ? `${name} (${code})` : name);
}
