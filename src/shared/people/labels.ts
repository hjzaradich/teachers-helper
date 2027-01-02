// What the search box calls each class and student.
import { distinctLabels } from '../distinct-labels';
import { plainName } from './names';

/** Each student's name by id, with the code after it where another has the same name. */
export function namesWithCodes(students: { id: string; code: string; name: string }[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const { name } of students) counts.set(plainName(name), (counts.get(plainName(name)) ?? 0) + 1);
  return new Map(
    students.map(({ id, code, name }) => [id, counts.get(plainName(name))! > 1 ? `${name} (${code})` : name]),
  );
}

interface LabelledStudent {
  code: string;
  name: string;
  classNames: string[];
}

/** `taken` are the labels the box has already. No label here is the same as one of those, or as another. */
export function paletteLabels(
  taken: string[],
  classNames: string[],
  students: LabelledStudent[],
): { classes: string[]; students: string[] } {
  const named = students.map(({ name, classNames: classes }) => [name, ...classes].join(', '));
  const counts = new Map<string, number>();
  for (const label of named) counts.set(label.toLowerCase(), (counts.get(label.toLowerCase()) ?? 0) + 1);
  const coded = named.map((label, i) => (counts.get(label.toLowerCase())! > 1 ? `${label} (${students[i]!.code})` : label));

  const all = distinctLabels([...taken, ...classNames, ...coded]).slice(taken.length);
  return { classes: all.slice(0, classNames.length), students: all.slice(classNames.length) };
}
