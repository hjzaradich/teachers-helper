import { beforeEach, expect, it } from 'vitest';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { isScoreFinal } from './final';

let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  db.run("INSERT INTO student(id, code, name, sort_name, created_at) VALUES('s', 'AAAA', 'Made Up', 'Up, Made', '')");
  db.run("INSERT INTO assignment(id, title, day, created_at) VALUES('a', 'Lab report', '2027-01-05', '')");
});

const give = (id: string, final: boolean, leftOn: string | null = null) => {
  db.run("INSERT INTO class(id, name, position, created_at) VALUES(?, ?, 0, '')", [id, id]);
  db.run('INSERT INTO assignment_class(assignment_id, class_id, final_at) VALUES(?, ?, ?)', ['a', id, final ? 'then' : null]);
  db.run('INSERT INTO enrolment(class_id, student_id, left_on) VALUES(?, ?, ?)', [id, 's', leftOn]);
};
const final = () => isScoreFinal(db, 'a', 's');

it('goes by the class the student is in', () => {
  give('one', false);
  expect(final()).toBe(false);
  db.run("UPDATE assignment_class SET final_at = 'now'");
  expect(final()).toBe(true);
});

it('is final once one of two classes is, as the score is then locked', () => {
  give('one', false);
  give('two', true);
  expect(final()).toBe(true);
});

it('stays final for a student who left', () => {
  give('one', true, '2027-01-06');
  expect(final()).toBe(true);
});

it('goes by the new class after a move, where the score can still change', () => {
  give('one', true, '2027-01-06');
  give('two', false);
  expect(final()).toBe(false);
});

it('is not final when its class was deleted', () => {
  give('one', true);
  db.run('DELETE FROM class');
  expect(final()).toBe(false);
});
