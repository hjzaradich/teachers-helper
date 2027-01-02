// What only the teacher sees: who to keep apart, and the roles. Nothing here may reach class view.
// `setPrivate` must run inside a transaction.
import type { ClassViewInvoke } from '../../../shared/contract/class-view';
import { FIRST_ROLES, rolesProblem } from '../../../shared/class-view/roles';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import { getClass } from '../people/classes';

const ROLES = 'group-roles';

type Private = ClassViewInvoke['classView:getPrivate'][1];

/** Every pair of the class, also one with a student who has left: it counts again if they come back. */
export function getPrivate(db: Db, classId: string): Private {
  getClass(db, classId); // refuses one that is gone
  return { keepApart: pairsOf(db, classId), roles: getRoles(db) };
}

export const pairsOf = (db: Db, classId: string): [string, string][] =>
  db
    .all<{ a: string; b: string }>('SELECT student_a AS a, student_b AS b FROM keep_apart WHERE class_id = ? ORDER BY rowid', [
      classId,
    ])
    .map(({ a, b }) => [a, b]);

export function getRoles(db: Db): string[] {
  const kept = db.get<{ value: string }>('SELECT value FROM app_value WHERE key = ?', [ROLES]);
  return kept ? (JSON.parse(kept.value) as string[]) : FIRST_ROLES;
}

/** Takes the whole list of pairs and the whole list of roles in place of what was there. */
export function setPrivate(db: Db, { classId, keepApart, roles }: Private & { classId: string }): void {
  const inClass = new Set(getClass(db, classId).students.map((student) => student.id));
  const keyOf = (pair: [string, string]) => [...pair].sort().join(' ');
  const before = new Set(pairsOf(db, classId).map(keyOf));
  for (const pair of keepApart) {
    if (pair[0] === pair[1]) throw new PlainError('Choose two different students.');
    // One that is there already may be with a student who has left.
    if (!before.has(keyOf(pair)) && !pair.every((id) => inClass.has(id))) {
      throw new PlainError('That student is not in this class now.');
    }
  }
  const problem = rolesProblem(roles);
  if (problem) throw new PlainError(problem);

  db.run('DELETE FROM keep_apart WHERE class_id = ?', [classId]);
  for (const pair of keepApart) {
    // The table has the smaller id first, so that a pair is there once.
    db.run('INSERT OR IGNORE INTO keep_apart(class_id, student_a, student_b) VALUES(?, ?, ?)', [classId, ...[...pair].sort()]);
  }
  db.run('INSERT INTO app_value(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
    ROLES, JSON.stringify(roles.map((role) => role.trim())),
  ]);
}
