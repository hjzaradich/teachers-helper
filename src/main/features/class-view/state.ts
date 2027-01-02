// What class view shows and does. All that these functions return may be on the projector: a student's
// shown name and seat, and nothing else, in an order that tells nothing either.
// `pickStudent` and `groupStudents` must run inside a transaction.
import type { ClassViewData } from '../../../shared/contract/class-view';
import { makeGroups, type GroupSize, type Member } from '../../../shared/class-view/groups';
import { pickNext, type Random } from '../../../shared/class-view/pick';
import { shownNames } from '../../../shared/people/names';
import type { Db } from '../../vault/db';
import { getClass } from '../people/classes';
import { getRoles, pairsOf } from './private';

/** Who is in the class now, by the name that is shown. */
function shownClass(db: Db, classId: string) {
  const { info, students } = getClass(db, classId);
  const names = shownNames(students);
  return {
    info,
    students: students
      .map(({ id, seat }) => ({ id, shownName: names.get(id)!, seat }))
      .sort((a, b) => a.shownName.localeCompare(b.shownName, 'en', { numeric: true })),
  };
}

type Shown = ReturnType<typeof shownClass>['students'];

/** By group, then name. makeGroups puts those who are hardest to place first, which would show who is in a pair. */
function inOrder(members: Member[], students: Shown): Member[] {
  const place = new Map(students.map(({ id }, i) => [id, i]));
  return members
    .filter(({ studentId }) => place.has(studentId))
    .sort((a, b) => a.group - b.group || place.get(a.studentId)! - place.get(b.studentId)!);
}

const lastGrouping = (db: Db, classId: string, students: Shown): Member[] =>
  inOrder(
    db.all<Member>('SELECT student_id AS studentId, group_no AS "group", role FROM group_member WHERE class_id = ?', [classId]),
    students,
  );

/** Whether two who are to be kept apart are in one group, as when the pair is newer than the groups. */
function holdsPair(members: Member[], pairs: [string, string][]): boolean {
  const groupOf = new Map(members.map(({ studentId, group }) => [studentId, group]));
  return pairs.some(([a, b]) => groupOf.has(a) && groupOf.get(a) === groupOf.get(b));
}

export function classViewData(db: Db, classId: string): ClassViewData {
  const { info, students } = shownClass(db, classId);
  const last = lastGrouping(db, classId, students);
  return {
    className: info.name,
    practice: info.practice,
    rows: info.seatRows,
    cols: info.seatCols,
    students,
    groups: holdsPair(last, pairsOf(db, classId)) ? [] : last,
  };
}

/**
 * The next name, kept so that nobody comes twice before everyone has come once. Only from those who are
 * here, if that is said. Null if there is nobody.
 */
export function pickStudent(
  db: Db,
  { classId, here }: { classId: string; here?: string[] },
  random: Random,
): { studentId: string } | null {
  const ids = shownClass(db, classId).students.map((student) => student.id);
  const before = db
    .all<{ id: string }>('SELECT student_id AS id FROM picked WHERE class_id = ? ORDER BY position', [classId])
    .map((row) => row.id)
    .filter((id) => ids.includes(id));
  const next = pickNext(here ? ids.filter((id) => here.includes(id)) : ids, before, random);
  if (!next) return null;
  db.run('DELETE FROM picked WHERE class_id = ?', [classId]);
  next.picked.forEach((id, position) =>
    db.run('INSERT INTO picked(class_id, student_id, position) VALUES(?, ?, ?)', [classId, id, position]),
  );
  return { studentId: next.id };
}

/**
 * Groups of those who are here. If a pair would end up in one group there are none, and the last
 * grouping stays: the answer says only that it did not work, not for whom or why.
 */
export function groupStudents(
  db: Db,
  { classId, size, here }: { classId: string; size: GroupSize; here: string[] },
  random: Random,
): { members: Member[]; allKeptApart: boolean } {
  const { students } = shownClass(db, classId);
  const present = new Set(here);
  const { members, brokenPairs } = makeGroups({
    ids: students.map((student) => student.id).filter((id) => present.has(id)),
    size,
    keepApart: pairsOf(db, classId),
    last: lastGrouping(db, classId, students),
    roles: getRoles(db),
    random,
  });
  if (brokenPairs.length > 0) return { members: [], allKeptApart: false };
  if (members.length > 0) {
    db.run('DELETE FROM group_member WHERE class_id = ?', [classId]);
    for (const { studentId, group, role } of members) {
      db.run('INSERT INTO group_member(class_id, student_id, group_no, role) VALUES(?, ?, ?, ?)', [classId, studentId, group, role]);
    }
  }
  return { members: inOrder(members, students), allKeptApart: true };
}
