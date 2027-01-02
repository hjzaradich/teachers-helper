// Classes, their rosters and their students. The functions that write must run inside a transaction.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { ClassInfo, RosterEntry, RosterStudent, Student } from '../../../shared/contract/people';
import { localDate } from '../../../shared/dates';
import { plainName, sortNameOf } from '../../../shared/people/names';
import { MOST_SEATS_EACH_WAY, type Seat } from '../../../shared/people/seating';
import type { StudentRef } from '../../../shared/people/types';
import { PlainError } from '../../plain-error';
import { html } from '../../printing/html';
import { dropDraft, keepDraft, readDraft } from '../../repos/drafts';
import type { PrintDoc } from '../../printing/printer';
import type { Db } from '../../vault/db';
import { dropRubricDrafts } from '../grading/edits';
import { newStudentCode } from './seed';

const NO_CLASS = 'That class is not there any more. Go back to Classes.';
const NO_STUDENT = 'That student is not there any more. Go back to Classes.';
const SCHOOL_OK = 'school-ok';
// A whole year's students at once is far below this.
const MOST_AT_ONCE = 500;
// A draft of names to add: `roster:new` for a new class, `roster:<classId>` for one that is there.
const ROSTER_DRAFT = 'roster:';
const rosterDraftKey = (classId: string | null) => `${ROSTER_DRAFT}${classId ?? 'new'}`;

export const rosterDraftSchema = z.strictObject({
  name: z.string().max(100),
  form: z.strictObject({
    // Far more than a whole year's names.
    pasted: z.string().max(100_000),
    edits: z.record(
      z.string(),
      z.strictObject({
        name: z.string().max(100).optional(),
        same: z.strictObject({ name: z.string(), id: z.string().nullable() }).optional(),
      }),
    ),
  }),
});

type RosterDraft = z.infer<typeof rosterDraftSchema>;

type StudentRow = Omit<StudentRef, 'practice'> & { practice: number; sortName: string };

const STUDENT = 'student.id, code, name, sort_name AS sortName, preferred_name AS preferredName, student.practice';

const bySortName = <T extends { sortName: string }>(a: T, b: T) => a.sortName.localeCompare(b.sortName, 'en');

const toRef = ({ id, code, name, preferredName, practice }: StudentRow): StudentRef => ({
  id, code, name, preferredName, practice: practice !== 0,
});

// In her order. Students who have left are not counted.
export function listClasses(db: Db): ClassInfo[] {
  return db
    .all<Omit<ClassInfo, 'practice'> & { practice: number }>(
      `SELECT id, name, practice, seat_rows AS seatRows, seat_cols AS seatCols,
         (SELECT count(*) FROM enrolment WHERE class_id = class.id AND left_on IS NULL) AS students
       FROM class ORDER BY position, rowid`,
    )
    .map((row) => ({ ...row, practice: row.practice !== 0 }));
}

function classOf(db: Db, id: string): ClassInfo {
  const found = listClasses(db).find((each) => each.id === id);
  if (!found) throw new PlainError(NO_CLASS);
  return found;
}

/** The roster by last name, and those who have left. */
export function getClass(db: Db, id: string): { info: ClassInfo; students: RosterStudent[]; former: StudentRef[] } {
  const info = classOf(db, id);
  const rows = db
    .all<StudentRow & { leftOn: string | null; row: number | null; col: number | null; lastNoteDay: string | null }>(
      `SELECT ${STUDENT}, enrolment.left_on AS leftOn, seat.row, seat.col,
         (SELECT max(day) FROM note WHERE student_id = student.id) AS lastNoteDay
       FROM enrolment JOIN student ON student.id = enrolment.student_id
       LEFT JOIN seat ON seat.class_id = enrolment.class_id AND seat.student_id = student.id
       WHERE enrolment.class_id = ?`,
      [id],
    )
    .sort(bySortName);
  return {
    info,
    students: rows
      .filter(({ leftOn }) => leftOn === null)
      .map((s) => ({
        ...toRef(s),
        sortName: s.sortName,
        seat: s.row === null ? null : { row: s.row, col: s.col! },
        lastNoteDay: s.lastNoteDay,
      })),
    former: rows.filter(({ leftOn }) => leftOn !== null).map(toRef),
  };
}

export function isSchoolOk(db: Db): boolean {
  return !!db.get('SELECT 1 FROM app_value WHERE key = ?', [SCHOOL_OK]);
}

/** The name as it is kept, if no other class has it. */
function checkClassName(db: Db, name: string, ownId: string | null): string {
  const trimmed = name.trim();
  if (!trimmed) throw new PlainError('Type a name for the class.');
  const other = listClasses(db).find((each) => each.id !== ownId && plainName(each.name) === plainName(trimmed));
  if (other?.practice) {
    throw new PlainError(
      'The practice class already has a class with that name. Type another name, or remove the practice class in Settings.',
    );
  }
  if (other) throw new PlainError('You already have a class with that name. Type another name.');
  return trimmed;
}

function checkStudentName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new PlainError('Type a name for each student.');
  return trimmed;
}

/** Null also for one that no longer has the right shape, such as after an update. */
export function getRosterDraft(db: Db, classId: string | null): RosterDraft | null {
  const kept = readDraft(db, rosterDraftKey(classId));
  return (kept && rosterDraftSchema.safeParse(parsed(kept.content)).data) ?? null;
}

// An error from JSON.parse quotes the text, so it must not get as far as the log.
function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

/** A draft of null drops it. Nothing is kept for a class that is gone. */
export function setRosterDraft(db: Db, classId: string | null, draft: RosterDraft | null, now: Date): void {
  const key = rosterDraftKey(classId);
  if (!draft) dropDraft(db, key);
  else if (classId === null || db.get('SELECT 1 FROM class WHERE id = ?', [classId])) {
    keepDraft(db, key, JSON.stringify(draft), now);
  }
}

/**
 * What is typed and names a made-up student or a practice class. To be called before the practice class is
 * removed, which takes students and classes out without `deleteStudent` or `deleteClass`.
 */
export function dropPracticeDrafts(db: Db): void {
  for (const { id } of db.all<{ id: string }>('SELECT id FROM student WHERE practice')) {
    db.run('DELETE FROM draft WHERE instr(key, ?) > 0', [id]);
  }
  for (const { id } of db.all<{ id: string }>('SELECT id FROM class WHERE practice')) dropDraft(db, rosterDraftKey(id));
}

/** A class of her own. The practice classes are loaded elsewhere, and need no confirmation. */
export function createClass(
  db: Db,
  { name, students, schoolOk }: { name: string; students: RosterEntry[]; schoolOk: boolean },
  now: Date,
): { id: string } {
  const checked = checkClassName(db, name, null);
  if (!isSchoolOk(db)) {
    if (!schoolOk) throw new PlainError('Check with your school first, and tick the box.');
    db.run("INSERT INTO app_value(key, value) VALUES(?, 'yes')", [SCHOOL_OK]);
  }
  const id = randomUUID();
  db.run(
    `INSERT INTO class(id, name, position, created_at)
     VALUES(?, ?, (SELECT coalesce(max(position) + 1, 0) FROM class), ?)`,
    [id, checked, now.toISOString()],
  );
  addStudents(db, id, students, now);
  dropDraft(db, rosterDraftKey(null));
  return { id };
}

export function renameClass(db: Db, id: string, name: string): void {
  classOf(db, id);
  db.run('UPDATE class SET name = ? WHERE id = ?', [checkClassName(db, name, id), id]);
}

export function addStudents(db: Db, classId: string, entries: RosterEntry[], now: Date): void {
  const { practice } = classOf(db, classId);
  if (entries.length > MOST_AT_ONCE) {
    throw new PlainError(
      `You can add ${MOST_AT_ONCE} names at a time. Save the first ${MOST_AT_ONCE}, then add the rest with Add students.`,
    );
  }
  for (const entry of entries) {
    const studentId = entry.studentId ?? addStudent(db, entry, practice, now);
    if (entry.studentId) {
      const found = db.get<{ practice: number }>('SELECT practice FROM student WHERE id = ?', [studentId]);
      if (!found) throw new PlainError(NO_STUDENT);
      if ((found.practice !== 0) !== practice) {
        throw new PlainError('Practice students and your own students cannot be in the same class.');
      }
    }
    db.run(
      `INSERT INTO enrolment(class_id, student_id) VALUES(?, ?)
       ON CONFLICT(class_id, student_id) DO UPDATE SET left_on = NULL`,
      [classId, studentId],
    );
  }
}

/**
 * Adds what she typed, and in the same step drops what was kept of it. Adding back students who left
 * drops nothing, as the names she typed are others.
 */
export function addToRoster(db: Db, classId: string, entries: RosterEntry[], now: Date): void {
  const left = new Set(getClass(db, classId).former.map((student) => student.id));
  addStudents(db, classId, entries, now);
  if (!entries.every(({ studentId }) => studentId && left.has(studentId))) dropDraft(db, rosterDraftKey(classId));
}

function addStudent(db: Db, entry: RosterEntry, practice: boolean, now: Date): string {
  const id = randomUUID();
  const name = checkStudentName(entry.name);
  db.run('INSERT INTO student(id, code, name, sort_name, practice, created_at) VALUES(?, ?, ?, ?, ?, ?)', [
    id, newStudentCode(db), name, entry.sortName.trim() || sortNameOf(name), practice ? 1 : 0, now.toISOString(),
  ]);
  return id;
}

/** Everything about the student stays. Only their place in the room and in today's groups goes. */
export function removeStudent(db: Db, classId: string, studentId: string, now: Date): void {
  const where = 'WHERE class_id = ? AND student_id = ?';
  db.run(`UPDATE enrolment SET left_on = ? ${where} AND left_on IS NULL`, [localDate(now), classId, studentId]);
  for (const table of ['seat', 'group_member', 'picked']) db.run(`DELETE FROM ${table} ${where}`, [classId, studentId]);
}

/** Those whose seats are outside the new size go back to the list. */
export function setGrid(db: Db, classId: string, rows: number, cols: number): void {
  classOf(db, classId);
  const fits = (n: number) => Number.isInteger(n) && n >= 1 && n <= MOST_SEATS_EACH_WAY;
  if (!fits(rows) || !fits(cols)) throw new PlainError('A seating chart has 1 to 12 rows and seats in a row.');
  db.run('DELETE FROM seat WHERE class_id = ? AND (row >= ? OR col >= ?)', [classId, rows, cols]);
  db.run('UPDATE class SET seat_rows = ?, seat_cols = ? WHERE id = ?', [rows, cols, classId]);
}

/**
 * Puts a student in a seat, or with null back on the list. Whoever sat there changes places with
 * them, and goes to the list if they had no seat.
 */
export function setSeat(db: Db, classId: string, studentId: string, seat: Seat | null): void {
  const { seatRows, seatCols } = classOf(db, classId);
  const enrolled = 'SELECT 1 FROM enrolment WHERE class_id = ? AND student_id = ? AND left_on IS NULL';
  if (!db.get(enrolled, [classId, studentId])) throw new PlainError('That student is not in this class now.');
  if (seat && !(seat.row >= 0 && seat.row < seatRows && seat.col >= 0 && seat.col < seatCols)) {
    throw new PlainError('That seat is not in the seating chart.');
  }
  const from = db.get<Seat>('SELECT row, col FROM seat WHERE class_id = ? AND student_id = ?', [classId, studentId]);
  const there =
    seat &&
    db.get<{ studentId: string }>(
      'SELECT student_id AS studentId FROM seat WHERE class_id = ? AND row = ? AND col = ?',
      [classId, seat.row, seat.col],
    );
  if (there?.studentId === studentId) return;

  // Both go before either is put back, because a seat holds one student.
  const unseat = (id: string) => db.run('DELETE FROM seat WHERE class_id = ? AND student_id = ?', [classId, id]);
  const put = (id: string, { row, col }: Seat) =>
    db.run('INSERT INTO seat(class_id, student_id, row, col) VALUES(?, ?, ?, ?)', [classId, id, row, col]);
  unseat(studentId);
  if (there) unseat(there.studentId);
  if (seat) put(studentId, seat);
  if (there && from) put(there.studentId, from);
}

/** Takes out a student and everything about them. Returns the sample files to delete. */
export function deleteStudent(db: Db, id: string): { sampleIds: string[] } {
  const sampleIds = db.all<{ id: string }>('SELECT id FROM sample WHERE student_id = ?', [id]).map((s) => s.id);
  // Everything in a table that is about them goes with the row. An unfinished edit names them in its key.
  db.run('DELETE FROM draft WHERE instr(key, ?) > 0', [id]);
  db.run('DELETE FROM student WHERE id = ?', [id]);
  return { sampleIds };
}

/** The class, and the students who are in no other one. Returns the sample files to delete. */
export function deleteClass(db: Db, id: string): { sampleIds: string[] } {
  const onlyHere = db.all<{ id: string }>(
    `SELECT student_id AS id FROM enrolment
     WHERE class_id = ? AND student_id NOT IN (SELECT student_id FROM enrolment WHERE class_id <> ?)`,
    [id, id],
  );
  const sampleIds = onlyHere.flatMap((student) => deleteStudent(db, student.id).sampleIds);
  db.run('DELETE FROM class WHERE id = ?', [id]);
  dropDraft(db, rosterDraftKey(id));
  // Else they would still count as a loaded practice class, which could then not be loaded again.
  db.run('DELETE FROM assignment WHERE practice AND id NOT IN (SELECT assignment_id FROM assignment_class)');
  dropRubricDrafts(db);
  return { sampleIds };
}

/** Every student by last name, with the classes they are in now. */
export function listStudents(db: Db): (StudentRef & { classNames: string[] })[] {
  const names = new Map<string, string[]>();
  const enrolments = db.all<{ studentId: string; name: string }>(
    `SELECT student_id AS studentId, class.name FROM enrolment JOIN class ON class.id = enrolment.class_id
     WHERE left_on IS NULL ORDER BY class.position, class.rowid`,
  );
  for (const { studentId, name } of enrolments) names.set(studentId, [...(names.get(studentId) ?? []), name]);
  return db
    .all<StudentRow>(`SELECT ${STUDENT} FROM student`)
    .sort(bySortName)
    .map((s) => ({ ...toRef(s), classNames: names.get(s.id) ?? [] }));
}

export function getStudent(db: Db, id: string): Student {
  const row = db.get<StudentRow & { pronunciation: string }>(
    `SELECT ${STUDENT}, pronunciation FROM student WHERE id = ?`,
    [id],
  );
  if (!row) throw new PlainError(NO_STUDENT);
  const classes = db.all<{ id: string; name: string }>(
    `SELECT class.id, class.name FROM enrolment JOIN class ON class.id = enrolment.class_id
     WHERE student_id = ? AND left_on IS NULL ORDER BY class.position, class.rowid`,
    [id],
  );
  return { ...toRef(row), sortName: row.sortName, pronunciation: row.pronunciation, classes };
}

export function updateStudent(
  db: Db,
  input: { id: string; name: string; sortName: string; preferredName: string; pronunciation: string },
): void {
  getStudent(db, input.id);
  const name = checkStudentName(input.name);
  db.run('UPDATE student SET name = ?, sort_name = ?, preferred_name = ?, pronunciation = ? WHERE id = ?', [
    name, input.sortName.trim() || sortNameOf(name), input.preferredName.trim(), input.pronunciation.trim(), input.id,
  ]);
}

/** Names beside codes, for scoring with names hidden. */
export function codeListDoc({ info, students }: { info: ClassInfo; students: RosterStudent[] }): PrintDoc {
  return {
    title: `Code list, ${info.name}`,
    body: html`<h1>Code list, ${info.name}</h1>
      ${info.practice ? html`<p class="notice">Practice class: these students are made up.</p>` : null}
      <table>
        <thead>
          <tr><th>Name</th><th>Code</th></tr>
        </thead>
        <tbody>
          ${students.map((s) => html`<tr><td>${s.name}</td><td>${s.code}</td></tr>`)}
        </tbody>
      </table>`,
  };
}
