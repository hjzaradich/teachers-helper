import { randomUUID } from 'node:crypto';
import { guessKind } from '../../../shared/library/kinds';
import type { Db, SqlValue } from '../../vault/db';
import { sameOnDisk, shownName } from './folders';
import type { Found, FoundCourse, FoundFile, FoundUnit } from './scan';

/** One step that makes the database say what the disk says. */
export interface Change {
  table: 'course' | 'unit' | 'material';
  sql: string;
  params: SqlValue[];
}

interface KnownFile {
  id: string;
  unit_id: string;
  path: string;
  bytes: number;
  modified_ms: number;
}

interface KnownUnit {
  id: string;
  course_id: string;
  folder: string;
  position: number;
  missing: number;
  files: KnownFile[];
}

interface KnownCourse {
  id: string;
  folder: string;
  position: number;
  units: KnownUnit[];
}

/** True if anything changed. To write nothing at all when nothing did, look at `planSync` first. */
export function syncLibrary(db: Db, found: Found): boolean {
  const changes = planSync(db, found);
  applyChanges(db, changes);
  return changes.length > 0;
}

export function applyChanges(db: Db, changes: Change[]): void {
  for (const { sql, params } of changes) db.run(sql, params);
}

/** Only reads. Units are never removed here: one whose folder is gone is marked as missing. */
export function planSync(db: Db, found: Found): Change[] {
  const changes: Change[] = [];
  const change = (table: Change['table'], sql: string, params: SqlValue[]) => void changes.push({ table, sql, params });
  const known = readKnown(db);

  const courses = pairUp(known, found.courses, sameCourse);
  for (const [course, { folder }] of courses.pairs) {
    if (course.folder === folder) continue;
    change('course', 'UPDATE course SET name = ?, folder = ? WHERE id = ?', [shownName(folder), folder, course.id]);
  }
  for (const course of courses.gone) {
    if (course.units.length === 0) change('course', 'DELETE FROM course WHERE id = ?', [course.id]);
  }
  let coursePosition = lastPosition(known);
  const added = courses.fresh
    .filter((course) => !course.unreadable)
    .map((course): [KnownCourse, FoundCourse] => {
      const { folder } = course;
      const row = { id: randomUUID(), folder, position: ++coursePosition, units: [] };
      change('course', 'INSERT INTO course(id, name, folder, position) VALUES(?, ?, ?, ?)', [
        row.id, shownName(folder), folder, row.position,
      ]);
      return [row, course];
    });

  for (const [course, onDisk] of [...courses.pairs, ...added]) {
    if (!onDisk.unreadable) planUnits(course, onDisk.units, change);
  }
  for (const course of courses.gone) planUnits(course, [], change);
  return changes;
}

type AddChange = (table: Change['table'], sql: string, params: SqlValue[]) => void;

function planUnits(course: KnownCourse, found: FoundUnit[], change: AddChange): void {
  const units = pairUp(course.units, found, sameUnit);
  for (const [unit, onDisk] of units.pairs) {
    if (unit.folder !== onDisk.folder) {
      change('unit', 'UPDATE unit SET name = ?, folder = ? WHERE id = ?', [shownName(onDisk.folder), onDisk.folder, unit.id]);
    }
    if (unit.missing) change('unit', 'UPDATE unit SET missing = 0 WHERE id = ?', [unit.id]);
    planFiles(unit.id, unit.files, onDisk, change);
  }
  for (const unit of units.gone) {
    if (!unit.missing) change('unit', 'UPDATE unit SET missing = 1 WHERE id = ?', [unit.id]);
  }
  let position = lastPosition(course.units);
  for (const onDisk of units.fresh) {
    // Until it can be read, nobody can say whether it is a unit she has already, under a new name.
    if (onDisk.unreadable?.includes('')) continue;
    const id = randomUUID();
    change('unit', 'INSERT INTO unit(id, course_id, name, folder, position) VALUES(?, ?, ?, ?, ?)', [
      id, course.id, shownName(onDisk.folder), onDisk.folder, ++position,
    ]);
    planFiles(id, [], onDisk, change);
  }
}

function planFiles(unitId: string, known: KnownFile[], { files, unreadable = [] }: FoundUnit, change: AddChange): void {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const cannotSay = (path: string) => unreadable.some((at) => at === '' || path === at || path.startsWith(`${at}/`));
  const gone = known.filter(({ path }) => !byPath.has(path) && !cannotSay(path));
  const knownPaths = new Set(known.map(({ path }) => path));
  const fresh = files.filter(({ path }) => !knownPaths.has(path));

  for (const { id, path, bytes, modified_ms } of known) {
    const file = byPath.get(path);
    if (!file || (file.bytes === bytes && file.modifiedMs === modified_ms)) continue;
    change('material', 'UPDATE material SET bytes = ?, modified_ms = ? WHERE id = ?', [file.bytes, file.modifiedMs, id]);
  }
  const renamed = onlyMatches(
    gone,
    fresh,
    (file) => `${file.bytes} ${file.modified_ms}`,
    (file) => `${file.bytes} ${file.modifiedMs}`,
  );
  for (const [{ id }, { path }] of renamed) change('material', 'UPDATE material SET path = ? WHERE id = ?', [path, id]);
  for (const file of without(gone, renamed.map(([a]) => a))) {
    change('material', 'DELETE FROM material WHERE id = ?', [file.id]);
  }
  for (const { path, bytes, modifiedMs } of without(fresh, renamed.map(([, b]) => b))) {
    change('material', 'INSERT INTO material(id, unit_id, path, kind, bytes, modified_ms) VALUES(?, ?, ?, ?, ?, ?)', [
      randomUUID(), unitId, path, guessKind(path.slice(path.lastIndexOf('/') + 1)), bytes, modifiedMs,
    ]);
  }
}

interface Same<K, F> {
  known(known: K): string | null;
  found(found: F): string | null;
}

const contents = (files: (KnownFile | FoundFile)[]) => files.map(({ path, bytes }) => `${path} ${bytes}`).sort();

/** The same files, by name and size. Null is never the same as anything. */
const sameUnit: Same<KnownUnit, FoundUnit> = {
  // An empty folder looks like any other. It counts only if the unit vanished just now.
  known: ({ files, missing }) => (missing && files.length === 0 ? null : JSON.stringify(contents(files))),
  found: ({ files, unreadable }) => (unreadable ? null : JSON.stringify(contents(files))),
};

const unitsText = (units: { folder: string; files: (KnownFile | FoundFile)[] }[]) =>
  JSON.stringify(units.map(({ folder, files }) => [folder, ...contents(files)]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));

/** The same units with the same files. */
const sameCourse: Same<KnownCourse, FoundCourse> = {
  known: ({ units }) => {
    // One that was missing before the course was renamed is not in the renamed folder either.
    const there = units.filter((unit) => !unit.missing);
    return unitsText(there.length > 0 ? there : units);
  },
  found: ({ units, unreadable }) =>
    unreadable || units.some((unit) => unit.unreadable) ? null : unitsText(units),
};

/** Ties what is known to what is on the disk: by name, then ignoring capitals, then by what is inside. */
function pairUp<K extends { folder: string }, F extends { folder: string }>(known: K[], found: F[], same: Same<K, F>) {
  const pairs: [K, F][] = [];
  let gone = known;
  let fresh = found;
  const pair = (more: [K, F][]) => {
    pairs.push(...more);
    gone = without(gone, more.map(([k]) => k));
    fresh = without(fresh, more.map(([, f]) => f));
  };
  const folder = (of: { folder: string }) => of.folder;
  const loosely = (of: { folder: string }) => sameOnDisk(of.folder);
  pair(onlyMatches(gone, fresh, folder, folder));
  pair(onlyMatches(gone, fresh, loosely, loosely));
  pair(onlyMatches(gone, fresh, same.known, same.found));
  return { pairs, gone, fresh };
}

/** The pairs with the same key that nothing else, on either side, has as well. */
function onlyMatches<A, B>(
  as: A[],
  bs: B[],
  keyOfA: (a: A) => string | null,
  keyOfB: (b: B) => string | null,
): [A, B][] {
  const inA = groupBy(as, keyOfA);
  const inB = groupBy(bs, keyOfB);
  return [...inA].flatMap(([key, a]): [A, B][] => {
    const b = inB.get(key);
    return key !== null && a.length === 1 && b?.length === 1 ? [[a[0], b[0]]] : [];
  });
}

function without<T>(all: T[], some: T[]): T[] {
  const left = new Set(some);
  return all.filter((item) => !left.has(item));
}

function groupBy<T, K>(all: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of all) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

const lastPosition = (rows: { position: number }[]) => Math.max(-1, ...rows.map((row) => row.position));

function readKnown(db: Db): KnownCourse[] {
  const files = groupBy(db.all<KnownFile>('SELECT id, unit_id, path, bytes, modified_ms FROM material'), (f) => f.unit_id);
  const units = groupBy(
    db
      .all<Omit<KnownUnit, 'files'>>('SELECT id, course_id, folder, position, missing FROM unit')
      .map((unit): KnownUnit => ({ ...unit, files: files.get(unit.id) ?? [] })),
    (unit) => unit.course_id,
  );
  return db
    .all<Omit<KnownCourse, 'units'>>('SELECT id, folder, position FROM course')
    .map((course) => ({ ...course, units: units.get(course.id) ?? [] }));
}
