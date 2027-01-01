// Student names: read from a pasted list, sorted by last name, and kept short on a screen.

export interface TypedName {
  name: string;
  sortName: string;
}

const LONGEST = 100;
const SUFFIX = /^(jr|sr|ii|iii|iv)\.?$/i;
// Numbering such as "12." or "12)", and bullets.
const MARKER = /^(\d+\s*[.)]|[•‣▪◦●·*–—-])\s*/;

const LAST_HEADERS = ['last', 'last name', 'surname', 'family name', 'student last name'];
const FIRST_HEADERS = ['first', 'first name', 'given name', 'student first name'];
const NAME_HEADERS = ['name', 'names', 'student', 'students', 'student name', 'full name'];
const HEADERS = [...LAST_HEADERS, ...FIRST_HEADERS, ...NAME_HEADERS, 'preferred name'];
// Words that begin a last name of more than one word: de la Cruz.
const PARTICLE = /^(de|da|das|del|della|der|den|di|dos|du|la|le|van|von|st\.?)$/i;
const QUOTED = /^(?:"(.*)"|“(.*)”|”(.*)”|'(.*)'|‘(.*)’)$/;
// A comma that is not inside double quotes.
const COMMA = /,(?=(?:[^"“”]*["“”][^"“”]*["“”])*[^"“”]*$)/;

/** For comparing names: lower case, no accents, straight apostrophes, single spaces. */
export function plainName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[‘’ʼ′]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/** A nickname or note in brackets is not part of the name proper. */
export function withoutBrackets(name: string): string {
  return words(name.replace(/\([^()]*\)|\[[^[\]]*\]/g, ' ')).join(' ') || name;
}

/** A pasted cell without its quotes, numbering or bullet. */
function clean(cell: string): string {
  const unquoted = (text: string) => text.trim().replace(QUOTED, '$1$2$3$4$5').trim();
  return unquoted(unquoted(cell).replace(MARKER, ''));
}

/** The name as first name, last name and any "Jr." */
function parts(name: string): { given: string[]; last: string; suffix: string } {
  const all = words(withoutBrackets(name));
  const suffix = all.length > 2 && SUFFIX.test(all[all.length - 1]!) ? all.pop()! : '';
  const last = all.length > 1 ? all.pop()! : '';
  return { given: all, last: last.replace(/,$/, ''), suffix };
}

export function sortNameOf(name: string): string {
  const { given, last, suffix } = parts(name);
  if (!last) return given.join(' ');
  return `${[last, suffix].filter(Boolean).join(' ')}, ${given.join(' ')}`;
}

function typed(first: string, last: string, suffix = ''): TypedName {
  const surname = [last, suffix].filter(Boolean).join(' ');
  return {
    name: [first, surname].filter(Boolean).join(' '),
    sortName: first && surname ? `${withoutBrackets(surname)}, ${withoutBrackets(first)}` : first || surname,
  };
}

/**
 * Whether "Lee, Sam" may have been split at its comma. A quoted cell is whole. A row with a cell too many
 * was split, so that "Garcia Lopez, Ana" keeps Ana. Otherwise only a last name alone is joined, and
 * "Jordan Kim" before a team stays as it is.
 */
function isSplit(cell: string, next: string, extra: boolean): boolean {
  if (QUOTED.test(cell.replace(MARKER, ''))) return false;
  const after = clean(next);
  if (SUFFIX.test(after) || (extra && /\p{L}/u.test(after))) return true;
  const before = words(clean(cell));
  if (before.length > 1 && SUFFIX.test(before[before.length - 1]!)) before.pop();
  const lastAlone = before.length > 0 && before.slice(0, -1).every((word) => PARTICLE.test(word));
  // A grade such as "10th" is no first name.
  return lastAlone && /^\p{L}\D*$/u.test(after);
}

/** "Kim, Jordan" is turned round. "Sam Lee, Jr." is not. */
function fromLine(line: string): TypedName {
  const pieces = line.split(',').map((piece) => words(piece).join(' ')).filter(Boolean);
  const suffixes = pieces.filter((piece, i) => i > 0 && SUFFIX.test(piece));
  const [last = '', ...first] = pieces.filter((piece, i) => i === 0 || !SUFFIX.test(piece));
  const suffix = suffixes.join(' ');
  if (first.length) {
    // "Lee Jr., Sam" keeps the Jr. after the last name.
    return typed(first.join(' '), last, suffix);
  }
  const name = [last, suffix].filter(Boolean).join(' ');
  return { name, sortName: sortNameOf(name) };
}

function cut(text: string): string {
  return Array.from(text).slice(0, LONGEST).join('').trimEnd();
}

export function readPastedNames(text: string): { names: TypedName[]; repeated: string[] } {
  const rows = text
    .split(/\r\n|\r|\n/)
    .map((line) => line.split('\t').map((cell) => cell.trim()))
    .filter((cells) => cells.some(Boolean));

  const headingOf = (cells: string[]) => cells.map((cell) => plainName(clean(cell)));
  let heading = headingOf(rows[0] ?? []);
  // "Student Name, Grade" heads a list with commas between its columns.
  const commas = heading.length === 1 && headingOf(heading[0]!.split(COMMA)).some((cell) => HEADERS.includes(cell));
  if (commas) heading = headingOf(heading[0]!.split(COMMA));
  const hasHeader = heading.some((cell) => HEADERS.includes(cell));
  if (hasHeader) rows.shift();
  const column = (titles: string[]) => (hasHeader ? heading.findIndex((cell) => titles.includes(cell)) : -1);
  const lastColumn = column(LAST_HEADERS);
  const firstColumn = column(FIRST_HEADERS);
  const nameColumn = column(NAME_HEADERS);

  const names: TypedName[] = [];
  for (const row of rows) {
    // With one column, the whole line is the name, commas and all.
    const cells = commas && heading.length > 1 ? row.join(',').split(COMMA).map((cell) => cell.trim()) : row;
    // An unquoted "Lee, Sam" under one name column takes up two.
    if (commas && nameColumn >= 0 && isSplit(cells[nameColumn] ?? '', cells[nameColumn + 1] ?? '', cells.length > heading.length)) {
      cells.splice(nameColumn, 2, `${cells[nameColumn]}, ${cells[nameColumn + 1]}`);
    }
    let found: TypedName;
    if (lastColumn >= 0 && firstColumn >= 0) {
      const cell = (i: number) => words(clean(cells[i] ?? '')).join(' ');
      found = typed(cell(firstColumn), cell(lastColumn));
    } else {
      const usable = cells.map(clean).filter((cell) => /\p{L}/u.test(cell));
      const named = clean(cells[nameColumn] ?? '');
      found = fromLine(/\p{L}/u.test(named) ? named : (usable[0] ?? ''));
    }
    if (!/\p{L}/u.test(found.name)) continue;
    const name = cut(found.name);
    names.push({ name, sortName: name === found.name ? found.sortName : sortNameOf(name) });
  }

  const seen = new Map<string, { name: string; count: number }>();
  for (const { name } of names) {
    const entry = seen.get(plainName(name));
    if (entry) entry.count += 1;
    else seen.set(plainName(name), { name, count: 1 });
  }
  const repeated = [...seen.values()].filter((entry) => entry.count > 1).map((entry) => entry.name);
  return { names, repeated };
}

/** As much of a last name as no other one starts with: "Kin." beside "Kim". */
function shortLast(last: string, others: string[]): string {
  const letters = Array.from(last.normalize('NFC'));
  const different = others.map(plainName).filter((other) => other !== plainName(last));
  for (let length = 1; length < letters.length; length += 1) {
    const start = letters.slice(0, length).join('');
    // "O'." says nothing, so a cut ends on a letter.
    if (!/\p{L}$/u.test(start)) continue;
    if (!different.some((other) => other.startsWith(plainName(start)))) return `${start}.`;
  }
  return last;
}

function groupBy<T>(items: T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return [...groups.values()];
}

/** What to show for each student, by id, so that no two look alike. */
export function shownNames(students: { id: string; name: string; preferredName: string }[]): Map<string, string> {
  const entries = students.map((student) => {
    const first = student.preferredName.trim() || (words(withoutBrackets(student.name))[0] ?? '');
    return { id: student.id, last: parts(student.name).last, shown: first };
  });

  for (const group of groupBy(entries, (entry) => plainName(entry.shown))) {
    if (group.length < 2) continue;
    const lasts = group.map((entry) => entry.last);
    for (const entry of group) {
      if (entry.last) entry.shown = `${entry.shown} ${shortLast(entry.last, lasts)}`;
    }
  }

  // Those that nothing tells apart get a number.
  for (const group of groupBy(entries, (entry) => plainName(entry.shown))) {
    if (group.length < 2) continue;
    group.forEach((entry, i) => (entry.shown = `${entry.shown} ${i + 1}`));
  }

  return new Map(entries.map((entry) => [entry.id, entry.shown]));
}
