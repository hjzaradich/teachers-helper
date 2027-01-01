import { randomUUID } from 'node:crypto';
import type { LibraryView, Material, MaterialKind, Unit } from '../../../shared/contract/library';
import type { Db } from '../../vault/db';
import { nameBefore, sameOnDisk, shownName } from './folders';
import { byName } from './scan';

// What the database holds about the library. Nothing here looks at the disk.

/** Where a unit's folder is, inside the library folder. */
export interface UnitPlace {
  courseFolder: string;
  unitFolder: string;
}

/** Courses and units in the order they were added, files by name. */
export function listCourses(db: Db): LibraryView['courses'] {
  const files = new Map<string, Material[]>();
  for (const { unit_id, modified_ms, ...row } of db.all<
    Omit<Material, 'name' | 'modifiedMs'> & { unit_id: string; modified_ms: number }
  >('SELECT id, unit_id, path, kind, bytes, modified_ms FROM material')) {
    const name = shownName(row.path.slice(row.path.lastIndexOf('/') + 1));
    if (!files.has(unit_id)) files.set(unit_id, []);
    files.get(unit_id)!.push({ ...row, name, modifiedMs: modified_ms });
  }
  const units = db
    .all<{ id: string; course_id: string; name: string; missing: number }>(
      'SELECT id, course_id, name, missing FROM unit ORDER BY position',
    )
    .map(({ id, course_id, name, missing }): Unit => ({
      id,
      courseId: course_id,
      name,
      missing: missing !== 0,
      materials: (files.get(id) ?? []).sort((a, b) => byName(a.path, b.path)),
    }));
  return db
    .all<{ id: string; name: string }>('SELECT id, name FROM course ORDER BY position')
    .map((course) => ({ ...course, units: units.filter((unit) => unit.courseId === course.id) }));
}

export const courseFolder = (db: Db, id: string): string | undefined =>
  db.get<{ folder: string }>('SELECT folder FROM course WHERE id = ?', [id])?.folder;

export const unitPlace = (db: Db, id: string): UnitPlace | undefined =>
  db.get<UnitPlace>(
    `SELECT course.folder AS courseFolder, unit.folder AS unitFolder
     FROM unit JOIN course ON course.id = unit.course_id WHERE unit.id = ?`,
    [id],
  );

/** Where a file is. Its path is inside the unit, with '/'. */
export interface MaterialPlace extends UnitPlace {
  path: string;
}

export const materialPlace = (db: Db, id: string): MaterialPlace | undefined =>
  db.get<MaterialPlace>(
    `SELECT course.folder AS courseFolder, unit.folder AS unitFolder, material.path AS path
     FROM material JOIN unit ON unit.id = material.unit_id JOIN course ON course.id = unit.course_id
     WHERE material.id = ?`,
    [id],
  );

export const setKind = (db: Db, id: string, kind: MaterialKind): void =>
  db.run('UPDATE material SET kind = ? WHERE id = ?', [kind, id]);

/** After its folder was made. A scan can have added it already, and one whose folder was gone is there again. */
export function saveCourse(db: Db, name: string, folder: string): string {
  const same = sameFolder(db.all('SELECT id, folder FROM course'), folder);
  if (same) {
    db.run('UPDATE course SET name = ?, folder = ? WHERE id = ?', [name, folder, same]);
    return same;
  }
  const id = randomUUID();
  db.run('INSERT INTO course(id, name, folder, position) SELECT ?, ?, ?, coalesce(max(position) + 1, 0) FROM course', [
    id, name, folder,
  ]);
  return id;
}

/** As `saveCourse`. */
export function saveUnit(db: Db, courseId: string, name: string, folder: string): string {
  const same = sameFolder(db.all('SELECT id, folder FROM unit WHERE course_id = ?', [courseId]), folder);
  if (same) {
    db.run('UPDATE unit SET name = ?, folder = ?, missing = 0 WHERE id = ?', [name, folder, same]);
    return same;
  }
  const id = randomUUID();
  db.run(
    `INSERT INTO unit(id, course_id, name, folder, position)
     SELECT ?1, ?2, ?3, ?4, coalesce(max(position) + 1, 0) FROM unit WHERE course_id = ?2`,
    [id, courseId, name, folder],
  );
  return id;
}

/** Its files go from the list too. Its labs and tasks stay, without a unit. */
export function deleteUnit(db: Db, id: string): void {
  db.run('DELETE FROM unit WHERE id = ?', [id]);
}

function sameFolder(rows: { id: string; folder: string }[], folder: string): string | undefined {
  const match =
    rows.find((row) => row.folder === folder) ??
    rows.find((row) => sameOnDisk(row.folder) === sameOnDisk(folder)) ??
    rows.find((row) => sameOnDisk(nameBefore(row.folder)) === sameOnDisk(folder));
  return match?.id;
}
