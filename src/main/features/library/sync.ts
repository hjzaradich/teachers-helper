import { randomUUID } from 'node:crypto';
import { guessKind } from '../../../shared/library/kinds';
import type { Db, SqlValue } from '../../vault/db';
import { nameBefore, sameOnDisk, shownName, withoutPlace } from './folders';
import { groupBy, isUnreadable, matchFiles, matchFolders, onlyMatches, without, type FoundFolder, type KnownFolder } from './match-folders';
import type { Found, FoundCourse, FoundUnit } from './scan';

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

interface SyncOptions {
  /** True while the same library folder has been followed without a break, so that what vanished did so just now. */
  followEmpty?: boolean;
}

/** True if anything changed. To write nothing at all when nothing did, look at `planSync` first. */
export function syncLibrary(db: Db, found: Found, options?: SyncOptions): boolean {
  const changes = planSync(db, found, options);
  applyChanges(db, changes);
  return changes.length > 0;
}

export function applyChanges(db: Db, changes: Change[]): void {
  for (const { sql, params } of changes) db.run(sql, params);
}

/** Only reads. Units are never removed here: one whose folder is gone is marked as missing. */
export function planSync(db: Db, found: Found, { followEmpty = false }: SyncOptions = {}): Change[] {
  const changes: Change[] = [];
  const change = (table: Change['table'], sql: string, params: SqlValue[]) => void changes.push({ table, sql, params });
  const known = readKnown(db);

  const courses = matchFolders(known.map(knownCourse), found.courses.map(foundCourse), followEmpty);
  const pairs = courses.pairs.map(([{ row }, { onDisk }]): [KnownCourse, FoundCourse] => [row, onDisk]);
  const gone = courses.gone.map(({ row }) => row);
  planPlaces('course', pairs, gone, change);
  let position = lastPosition(known);
  for (const { onDisk } of courses.fresh) {
    const { folder } = onDisk;
    const row: KnownCourse = { id: randomUUID(), folder, position: ++position, units: [] };
    change('course', 'INSERT INTO course(id, name, folder, position) VALUES(?, ?, ?, ?)', [
      row.id, shownName(folder), folder, row.position,
    ]);
    pairs.push([row, onDisk]);
  }

  // What is in a course that cannot be read stays as it is.
  const readable = pairs.filter(([, onDisk]) => !onDisk.unreadable);
  const left = planUnits([...readable, ...gone.map((course): [KnownCourse, null] => [course, null])], followEmpty, change);
  // Last, because a course takes its units with it, and they can have moved to another.
  for (const { id } of gone) {
    if (!left.has(id)) change('course', 'DELETE FROM course WHERE id = ?', [id]);
  }
  return changes;
}

type AddChange = (table: Change['table'], sql: string, params: SqlValue[]) => void;

/** Returns the ids of the courses that still have units after it. A course without a folder comes with null. */
function planUnits(courses: [KnownCourse, FoundCourse | null][], followEmpty: boolean, change: AddChange): Set<string> {
  const inCourses = courses.map(([course, onDisk]) =>
    matchFolders(
      course.units.map(knownUnit),
      (onDisk?.units ?? []).map((unit) => foundUnit(unit, course.id)),
      followEmpty,
    ),
  );
  // What is left over in one course can have been moved to another.
  const moved = matchFiles(
    inCourses.flatMap((units) => units.gone),
    inCourses.flatMap((units) => [...units.fresh, ...units.unsure]),
  );
  const unsure = new Set([...moved.unsure, ...inCourses.flatMap((units) => units.unsure)]);
  const pairs = [...inCourses.flatMap((units) => units.pairs), ...moved.pairs];
  const gone = moved.gone.map(({ row }) => row);

  const lastIn = new Map(courses.map(([course]) => [course.id, lastPosition(course.units)]));
  const nextIn = (courseId: string) => {
    lastIn.set(courseId, lastIn.get(courseId)! + 1);
    return lastIn.get(courseId)!;
  };
  planPlaces('unit', pairs.map(([{ row }, place]) => [row, place]), gone, change);
  for (const [{ row }, { course_id }] of moved.pairs) {
    change('unit', 'UPDATE unit SET position = ? WHERE id = ?', [nextIn(course_id), row.id]);
  }
  for (const [{ row }, { onDisk }] of pairs) {
    if (row.missing) change('unit', 'UPDATE unit SET missing = 0 WHERE id = ?', [row.id]);
    planFiles(row.id, row.files, onDisk, change);
  }
  for (const unit of gone) {
    if (!unit.missing) change('unit', 'UPDATE unit SET missing = 1 WHERE id = ?', [unit.id]);
  }
  for (const unit of moved.fresh) {
    if (unsure.has(unit)) continue;
    const { course_id, folder, onDisk } = unit;
    const id = randomUUID();
    change('unit', 'INSERT INTO unit(id, course_id, name, folder, position) VALUES(?, ?, ?, ?, ?)', [
      id, course_id, shownName(folder), folder, nextIn(course_id),
    ]);
    planFiles(id, [], onDisk, change);
  }
  return new Set([...pairs.map(([, { course_id }]) => course_id), ...gone.map(({ course_id }) => course_id)]);
}

/** Where a folder is. No two units, and no two courses, may ever have the same place. */
interface Place {
  folder: string;
  /** For a unit. */
  course_id?: string;
}

const placeKey = ({ folder, course_id }: Place) => JSON.stringify([course_id, folder]);

/**
 * Gives each its place as it is now. They can have moved around in a circle, so whoever holds a place that
 * another gets lets go of it first. One that is gone stays like that.
 */
function planPlaces(
  table: 'course' | 'unit',
  pairs: [Place & { id: string }, Place][],
  gone: (Place & { id: string })[],
  change: AddChange,
): void {
  const moved = pairs.filter(([row, place]) => placeKey(row) !== placeKey(place));
  const wanted = new Set(moved.map(([, place]) => placeKey(place)));
  for (const row of [...moved.map(([row]) => row), ...gone]) {
    if (!wanted.has(placeKey(row))) continue;
    change(table, `UPDATE ${table} SET folder = ? WHERE id = ?`, [withoutPlace(row.folder, row.id), row.id]);
  }
  for (const [row, { folder, course_id }] of moved) {
    if (course_id === undefined) change(table, `UPDATE ${table} SET folder = ? WHERE id = ?`, [folder, row.id]);
    else change(table, `UPDATE ${table} SET course_id = ?, folder = ? WHERE id = ?`, [course_id, folder, row.id]);
    // One whose folder has the same name keeps the name she typed.
    if (nameBefore(row.folder) !== folder) {
      change(table, `UPDATE ${table} SET name = ? WHERE id = ?`, [shownName(folder), row.id]);
    }
  }
}

const knownUnit = (row: KnownUnit): KnownFolder & { row: KnownUnit } => ({
  row,
  folder: row.folder,
  files: row.files,
  emptyLook: row.missing ? null : '',
});

const foundUnit = (onDisk: FoundUnit, course_id: string): FoundFolder & { onDisk: FoundUnit; course_id: string } => ({
  onDisk,
  course_id,
  folder: onDisk.folder,
  files: onDisk.files,
  unreadable: onDisk.unreadable ?? [],
  emptyLook: '',
});

function knownCourse(row: KnownCourse): KnownFolder & { row: KnownCourse } {
  // A unit that was missing already is no longer in the course's folder, wherever that is now.
  const there = row.units.filter((unit) => !unit.missing);
  const units = there.length > 0 ? there : row.units;
  const vanishedNow = there.length > 0 || row.units.length === 0;
  return { row, folder: row.folder, files: filesOf(units), emptyLook: vanishedNow ? namesOf(units) : null };
}

function foundCourse(onDisk: FoundCourse): FoundFolder & { onDisk: FoundCourse } {
  const inUnits = onDisk.units.flatMap(({ folder, unreadable = [] }) =>
    unreadable.map((path) => (path === '' ? folder : `${folder}/${path}`)),
  );
  return {
    onDisk,
    folder: onDisk.folder,
    files: filesOf(onDisk.units),
    unreadable: onDisk.unreadable ? [''] : inUnits,
    emptyLook: namesOf(onDisk.units),
  };
}

/** The files of all units, each path with its unit in front. */
const filesOf = (units: { folder: string; files: { path: string; bytes: number }[] }[]) =>
  units.flatMap(({ folder, files }) =>
    files.map(({ path, bytes }) => ({ path: `${nameBefore(folder)}/${path}`, bytes })),
  );

const namesOf = (units: { folder: string }[]) => JSON.stringify(units.map(({ folder }) => sameOnDisk(folder)).sort());

function planFiles(unitId: string, known: KnownFile[], { files, unreadable = [] }: FoundUnit, change: AddChange): void {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const knownPaths = new Set(known.map(({ path }) => path));
  const gone = known.filter(({ path }) => !byPath.has(path) && !isUnreadable(path, unreadable));
  const fresh = files.filter(({ path }) => !knownPaths.has(path));

  const sameName = onlyMatches(gone, fresh, (file) => sameOnDisk(file.path), (file) => sameOnDisk(file.path));
  const sameFile = onlyMatches(
    without(gone, sameName.map(([file]) => file)),
    without(fresh, sameName.map(([, file]) => file)),
    (file) => `${file.bytes} ${file.modified_ms}`,
    (file) => `${file.bytes} ${file.modifiedMs}`,
  );
  const renamed = [...sameName, ...sameFile];

  for (const { id, path, bytes, modified_ms } of known) {
    const file = byPath.get(path);
    if (!file || (file.bytes === bytes && file.modifiedMs === modified_ms)) continue;
    change('material', 'UPDATE material SET bytes = ?, modified_ms = ? WHERE id = ?', [file.bytes, file.modifiedMs, id]);
  }
  for (const [{ id }, { path, bytes, modifiedMs }] of renamed) {
    change('material', 'UPDATE material SET path = ?, bytes = ?, modified_ms = ? WHERE id = ?', [path, bytes, modifiedMs, id]);
  }
  for (const { id } of without(gone, renamed.map(([file]) => file))) {
    change('material', 'DELETE FROM material WHERE id = ?', [id]);
  }
  for (const { path, bytes, modifiedMs } of without(fresh, renamed.map(([, file]) => file))) {
    change('material', 'INSERT INTO material(id, unit_id, path, kind, bytes, modified_ms) VALUES(?, ?, ?, ?, ?, ?)', [
      randomUUID(), unitId, path, guessKind(path.slice(path.lastIndexOf('/') + 1)), bytes, modifiedMs,
    ]);
  }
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
