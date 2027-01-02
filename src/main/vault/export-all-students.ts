// Where the pages and the work samples of students go in the export.
import { studentMarkdown, studentRecord } from '../features/conference/student-markdown';
import { listSamples } from '../features/samples/samples';
import type { Db } from './db';
import { asOnDisk, safeName, uniqueNames } from './export-all-names';

export const STUDENTS = 'students';
export const SAMPLES = 'work samples';
const NO_CLASS = 'Not in a class now';

interface SampleFile {
  id: string;
  /** Relative to the export folder, like `name`. */
  folder: string;
  name: string;
}

/** All that is needed from the database, so that the rest can be written after a lock. */
export interface StudentsPart {
  /** Each after the one it is in. */
  folders: string[];
  samples: SampleFile[];
  /** To be called once it is known which samples could not be read. */
  pages(unreadable: Set<string>): { name: string; text: string }[];
}

export function studentsPart(db: Db): StudentsPart {
  const students = studentNames(db);
  const places = classFolders(db, students);
  const samples = students.flatMap(({ id, name }) => {
    const folder = `${SAMPLES}/${name}`;
    const unique = uniqueNames();
    return listSamples(db, id).map((sample) => ({
      id: sample.id,
      folder,
      name: `${folder}/${unique(safeName(sample.title, 'Work sample'))}.${sample.type === 'application/pdf' ? 'pdf' : 'jpg'}`,
    }));
  });
  const records = students.map(({ id, name }) => ({ name, record: studentRecord(db, id), folders: places.of(id) }));
  const fileOf = new Map(samples.map(({ id, name }) => [id, name]));
  return {
    folders: students.length > 0 ? [STUDENTS, ...places.all] : [],
    samples,
    pages: (unreadable) =>
      records.flatMap(({ name, record, folders }) => {
        const text = studentMarkdown(record, (id) => (unreadable.has(id) ? null : fileOf.get(id)!));
        return folders.map((folder) => ({ name: `${folder}/${name}.md`, text }));
      }),
  };
}

/** The same name for a student everywhere. Two with one name both get their code, so that neither looks like the only one. */
function studentNames(db: Db): { id: string; name: string }[] {
  const students = db
    .all<{ id: string; code: string; name: string }>('SELECT id, code, name FROM student ORDER BY sort_name COLLATE NOCASE, code')
    .map(({ id, code, name }) => ({ id, code, name: safeName(name, 'Student') }));
  const count = new Map<string, number>();
  for (const { name } of students) count.set(asOnDisk(name), (count.get(asOnDisk(name)) ?? 0) + 1);
  const unique = uniqueNames();
  return students.map(({ id, code, name }) => ({
    id,
    name: unique(count.get(asOnDisk(name))! > 1 ? `${name} (${code})` : name),
  }));
}

/** A folder for each class that has students now, and one for the students who are in none. */
function classFolders(db: Db, students: { id: string }[]): { all: string[]; of(studentId: string): string[] } {
  const unique = uniqueNames();
  const noClass = `${STUDENTS}/${unique(NO_CLASS)}`;
  const classes = db.all<{ id: string; name: string }>('SELECT id, name FROM class ORDER BY position, rowid');
  const folderOf = new Map(classes.map(({ id, name }) => [id, `${STUDENTS}/${unique(safeName(name, 'Class'))}`]));
  const places = new Map<string, string[]>();
  const enrolled = db.all<{ classId: string; studentId: string }>(
    'SELECT class_id AS classId, student_id AS studentId FROM enrolment WHERE left_on IS NULL',
  );
  for (const { classId, studentId } of enrolled) {
    places.set(studentId, [...(places.get(studentId) ?? []), folderOf.get(classId)!]);
  }
  const of = (studentId: string) => places.get(studentId) ?? [noClass];
  return { all: [...new Set(students.flatMap(({ id }) => of(id)))], of };
}
