import { randomUUID } from 'node:crypto';
import { guessKind } from '../../../shared/library/kinds';
import type { Db, SqlValue } from '../../vault/db';
import { nameBefore, sameOnDisk, shownName, withoutPlace } from './folders';
import { groupBy, isUnreadable, matchFolders, onlyMatches, without, type FoundFolder, type KnownFolder } from './match-folders';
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
  const empty = gone.filter((course) => course.units.length === 0);
  for (const { id } of empty) change('course', 'DELETE FROM course WHERE id = ?', [id]);
  planNames('course', pairs, without(gone, empty), change);

  let position = lastPosition(known);
  for (const { onDisk } of courses.fresh) {
    const { folder } = onDisk;
    const row: KnownCourse = { id: randomUUID(), folder, position: ++position, units: [] };
    change('course', 'INSERT INTO course(id, name, folder, position) VALUES(?, ?, ?, ?)', [
      row.id, shownName(folder), folder, row.position,
    ]);
    pairs.push([row, onDisk]);
  }

  for (const [course, onDisk] of pairs) {
    if (!onDisk.unreadable) planUnits(course, onDisk.units, followEmpty, change);
  }
  for (const course of gone) planUnits(course, [], followEmpty, change);
  return changes;
}

type AddChange = (table: Change['table'], sql: string, params: SqlValue[]) => void;

function planUnits(course: KnownCourse, found: FoundUnit[], followEmpty: boolean, change: AddChange): void {
  const units = matchFolders(course.units.map(knownUnit), found.map(foundUnit), followEmpty);
  const pairs = units.pairs.map(([{ row }, { onDisk }]): [KnownUnit, FoundUnit] => [row, onDisk]);
  const gone = units.gone.map(({ row }) => row);
  planNames('unit', pairs, gone, change);
  for (const [unit, onDisk] of pairs) {
    if (unit.missing) change('unit', 'UPDATE unit SET missing = 0 WHERE id = ?', [unit.id]);
    planFiles(unit.id, unit.files, onDisk, change);
  }
  for (const unit of gone) {
    if (!unit.missing) change('unit', 'UPDATE unit SET missing = 1 WHERE id = ?', [unit.id]);
  }
  let position = lastPosition(course.units);
  for (const { onDisk } of units.fresh) {
    const id = randomUUID();
    change('unit', 'INSERT INTO unit(id, course_id, name, folder, position) VALUES(?, ?, ?, ?, ?)', [
      id, course.id, shownName(onDisk.folder), onDisk.folder, ++position,
    ]);
    planFiles(id, [], onDisk, change);
  }
}

/**
 * Gives each its folder as it is now. Names can have moved around in a circle, and no two may be the same
 * at any moment, so whoever holds a name that another gets lets go of it first. One that is gone stays like that.
 */
function planNames(
  table: 'course' | 'unit',
  pairs: [{ id: string; folder: string }, { folder: string }][],
  gone: { id: string; folder: string }[],
  change: AddChange,
): void {
  const renamed = pairs.filter(([row, { folder }]) => row.folder !== folder);
  const wanted = new Set(renamed.map(([, { folder }]) => folder));
  for (const { id, folder } of [...renamed.map(([row]) => row), ...gone]) {
    if (wanted.has(folder)) change(table, `UPDATE ${table} SET folder = ? WHERE id = ?`, [withoutPlace(folder, id), id]);
  }
  for (const [row, { folder }] of renamed) {
    change(table, `UPDATE ${table} SET folder = ? WHERE id = ?`, [folder, row.id]);
    // One that gets its own folder back keeps the name she typed.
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

const foundUnit = (onDisk: FoundUnit): FoundFolder & { onDisk: FoundUnit } => ({
  onDisk,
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
