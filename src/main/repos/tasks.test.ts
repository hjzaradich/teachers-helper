import { beforeEach, expect, it } from 'vitest';
import { Db } from '../vault/db';
import { migrate, MIGRATIONS } from '../vault/migrations';
import { addTask, deleteTask, listTasks, setTaskDone, setTaskStarred, updateTask } from './tasks';

const now = new Date('2027-01-04T08:00:00Z');
let db: Db;

beforeEach(async () => {
  db = await Db.create();
  migrate(db);
});

it('orders open tasks by due date, then undated, then done', () => {
  addTask(db, { title: 'undated' }, new Date('2027-01-04T08:00:00Z'));
  const b = addTask(db, { title: 'later', dueDate: '2027-01-09' }, new Date('2027-01-04T08:01:00Z'));
  const c = addTask(db, { title: 'sooner', dueDate: '2027-01-05' }, new Date('2027-01-04T08:02:00Z'));
  setTaskDone(db, c.id, true, now);
  expect(listTasks(db).map((t) => t.title)).toEqual(['later', 'undated', 'sooner']);
  expect(b).toMatchObject({ dueDate: '2027-01-09', done: false });
});

it('trims titles, keeps emoji, and refuses empty or very long ones', () => {
  expect(addTask(db, { title: '  Order yeast 🧪  ' }, now).title).toBe('Order yeast 🧪');
  expect(() => addTask(db, { title: '   ' }, now)).toThrow();
  expect(() => addTask(db, { title: 'x'.repeat(501) }, now)).toThrow();
});

it('allows 500 characters, counting an emoji once', () => {
  const title = '🧪'.repeat(500);
  expect(addTask(db, { title }, now).title).toBe(title);
});

it('refuses a due date that is not a real day, and adds nothing', () => {
  for (const dueDate of ['', '2027-1-5', '01/05/2027', '2027-02-29', '2027-13-01', '2027-01-05T00:00:00Z']) {
    expect(() => addTask(db, { title: 'Order yeast', dueDate }, now), dueDate).toThrow('due date');
  }
  expect(listTasks(db)).toEqual([]);
  expect(addTask(db, { title: 'Leap day', dueDate: '2028-02-29' }, now).dueDate).toBe('2028-02-29');
});

it('says what to do about a year typed with two digits, and only then', () => {
  const message = 'That due date is not a real date.';
  const { id } = addTask(db, { title: 'Order yeast' }, now);
  const refusal = (dueDate: string) => {
    try {
      updateTask(db, id, { dueDate });
    } catch (error) {
      return (error as Error).message;
    }
  };
  expect(refusal('0027-01-08')).toBe(`${message} Type the year with four digits.`);
  expect(refusal('2027-02-30')).toBe(message);
  expect(listTasks(db)[0]?.dueDate).toBeNull();
});

it('lists a task as it was added, and keeps the order of tasks added in the same moment', () => {
  const tasks = ['c', 'a', 'b'].map((title) => addTask(db, { title }, now));
  expect(listTasks(db)).toEqual(tasks);
  expect(tasks[0]).toEqual({
    id: expect.any(String),
    title: 'c',
    dueDate: null,
    done: false,
    doneAt: null,
    createdAt: '2027-01-04T08:00:00.000Z',
    notes: '',
    starred: false,
    source: 'own',
    link: null,
  });
});

it('marks a task not done again, and deletes only the one named', () => {
  const [a, b] = ['a', 'b'].map((title) => addTask(db, { title }, now));
  setTaskDone(db, a.id, true, now);
  setTaskDone(db, a.id, false, now);
  expect(listTasks(db)).toEqual([a, b]);
  deleteTask(db, a.id);
  expect(listTasks(db)).toEqual([b]);
});

const addLab = (id: string, title: string) =>
  db.run("INSERT INTO lab(id,title,content,source,created_at,updated_at) VALUES(?,?,'{}','own','','')", [id, title]);
const addUnit = (id: string, name: string) => {
  db.run("INSERT INTO course(id,name,folder,position) VALUES('c','Biology','Biology',0)");
  db.run("INSERT INTO unit(id,course_id,name,folder,position) VALUES(?,'c',?,?,0)", [id, name, name]);
};
const addStudent = (id: string, name: string) =>
  db.run("INSERT INTO student(id,code,name,sort_name,created_at) VALUES(?,?,?,?,'')", [id, id, name, name]);
const only = () => listTasks(db)[0]!;

it('keeps tasks from version 1 and gives them the new fields', async () => {
  db = await Db.create();
  migrate(db, MIGRATIONS.slice(0, 1));
  db.run("INSERT INTO task(id,title,created_at) VALUES('1','Order yeast','2027-01-04T08:00:00Z')");
  migrate(db);
  expect(listTasks(db)).toEqual([expect.objectContaining({ id: '1', notes: '', starred: false, source: 'own', link: null })]);
});

it('refuses a fourth star, and a finished task holds none', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((title) => addTask(db, { title }, now));
  for (const t of [a!, b!, c!]) setTaskStarred(db, t.id, true);
  expect(() => setTaskStarred(db, d!.id, true)).toThrow('You have three starred tasks already. Take a star off one first.');
  setTaskDone(db, a!.id, true, now);
  setTaskStarred(db, d!.id, true);
  setTaskDone(db, a!.id, false, now);
  expect(listTasks(db).filter((t) => t.starred).map((t) => t.title).sort()).toEqual(['b', 'c', 'd']);
});

it('lets a star be set again or taken off, and gives a finished task none', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((title) => addTask(db, { title }, now));
  for (const t of [a!, b!, c!]) setTaskStarred(db, t.id, true);
  setTaskStarred(db, a!.id, true); // already starred, so it is not a fourth
  setTaskStarred(db, a!.id, false);
  expect(listTasks(db).map((t) => t.starred)).toEqual([false, true, true]);
  setTaskDone(db, a!.id, true, now);
  expect(() => setTaskStarred(db, a!.id, true)).toThrow('A finished task cannot have a star.');
  expect(listTasks(db).filter((t) => t.starred)).toHaveLength(2);
});

it('names what a task is linked to, and survives its removal', () => {
  addLab('l', 'Enzymes');
  const t = addTask(db, { title: 'Mix', link: { kind: 'lab', id: 'l' } }, now);
  expect(t.link).toEqual({ kind: 'lab', id: 'l', title: 'Enzymes' });
  expect(only()).toEqual(t);
  db.run('DELETE FROM lab');
  expect(only().link).toBeNull();
});

it('keeps notes, and where a task came from', () => {
  addLab('l', 'Enzymes');
  db.run("INSERT INTO lab_run VALUES('r','l','2027-01-11',1,6,10,'')");
  const t = addTask(db, { title: 'Mix', notes: 'Use the new yeast', source: 'lab-prep', labRunId: 'r', prepDaysBefore: 0 }, now);
  expect(t).toMatchObject({ notes: 'Use the new yeast', source: 'lab-prep' });
  expect(db.all('SELECT lab_run_id, prep_days_before FROM task')).toEqual([{ lab_run_id: 'r', prep_days_before: 0 }]);
  db.run('DELETE FROM lab_run'); // a run that is called off takes its prep tasks with it
  expect(listTasks(db)).toEqual([]);
});

it('changes only the fields it is given, and null clears a date or a link', () => {
  addUnit('u', 'Cells');
  addLab('l', 'Enzymes');
  const added = addTask(db, { title: 'Mix', dueDate: '2027-01-08', notes: 'n', link: { kind: 'lab', id: 'l' } }, now);
  updateTask(db, added.id, {});
  updateTask(db, added.id, { title: undefined, notes: undefined });
  expect(only()).toEqual(added);
  updateTask(db, added.id, { title: '  Stir  ' });
  expect(only()).toEqual({ ...added, title: 'Stir' });
  updateTask(db, added.id, { link: { kind: 'unit', id: 'u' } });
  expect(only().link).toEqual({ kind: 'unit', id: 'u', title: 'Cells' });
  updateTask(db, added.id, { dueDate: null, link: null, notes: '' });
  expect(only()).toEqual({ ...added, title: 'Stir', dueDate: null, notes: '', link: null });
});

it('links a task to a student by name', () => {
  addStudent('s', 'Ana Ruiz');
  const t = addTask(db, { title: 'Call back', link: { kind: 'student', id: 's' } }, now);
  expect(t.link).toEqual({ kind: 'student', id: 's', title: 'Ana Ruiz' });
  expect(only()).toEqual(t);
  db.run('UPDATE student SET practice = 1');
  expect(only().link).toEqual({ kind: 'student', id: 's', title: 'Ana Ruiz', practice: true });
});

it('moves a link between a student and a lab, holding one at a time', () => {
  addStudent('s', 'Ana Ruiz');
  addLab('l', 'Enzymes');
  const { id } = addTask(db, { title: 'Call back', link: { kind: 'lab', id: 'l' } }, now);
  updateTask(db, id, { link: { kind: 'student', id: 's' } });
  expect(db.all('SELECT unit_id, lab_id, student_id FROM task')).toEqual([{ unit_id: null, lab_id: null, student_id: 's' }]);
  updateTask(db, id, { link: { kind: 'lab', id: 'l' } });
  expect(db.all('SELECT unit_id, lab_id, student_id FROM task')).toEqual([{ unit_id: null, lab_id: 'l', student_id: null }]);
});

it('refuses a link to a student who is not there', () => {
  expect(() => addTask(db, { title: 'Call back', link: { kind: 'student', id: 'no' } }, now)).toThrow(
    'The student for this task is no longer there.',
  );
  expect(listTasks(db)).toEqual([]);
});

it('refuses a link to a unit or lab that is not there, and changes nothing', () => {
  const gone = 'The unit or lab for this task is no longer there.';
  for (const kind of ['unit', 'lab'] as const) {
    expect(() => addTask(db, { title: 'Mix', link: { kind, id: 'no' } }, now)).toThrow(gone);
  }
  expect(listTasks(db)).toEqual([]);
  const added = addTask(db, { title: 'Mix' }, now);
  expect(() => updateTask(db, added.id, { title: 'Stir', link: { kind: 'lab', id: 'no' } })).toThrow(gone);
  expect(only()).toEqual(added);
});

it('holds titles, dates and notes to the same limits when a task is changed', () => {
  const notes = '🧪'.repeat(5000);
  const added = addTask(db, { title: 'Mix', notes }, now);
  expect(added.notes).toBe(notes);
  expect(() => addTask(db, { title: 'Mix', notes: notes + 'x' }, now)).toThrow('5000 characters');
  for (const patch of [{ title: ' ' }, { title: 'x'.repeat(501) }, { dueDate: '2027-02-29' }, { notes: notes + 'x' }]) {
    expect(() => updateTask(db, added.id, patch)).toThrow();
  }
  expect(listTasks(db)).toEqual([added]);
});

it('says so when the task to change is gone', () => {
  const { id } = addTask(db, { title: 'Mix' }, now);
  deleteTask(db, id);
  const gone = 'That task is no longer there.';
  for (const patch of [{ title: 'Stir' }, {}]) expect(() => updateTask(db, id, patch)).toThrow(gone);
  for (const starred of [true, false]) expect(() => setTaskStarred(db, id, starred)).toThrow(gone);
});

it('remembers when a task was first finished, until that is undone', () => {
  const at = (hour: number) => new Date(Date.UTC(2027, 0, 5, hour));
  const { id } = addTask(db, { title: 'Mix' }, now);
  setTaskDone(db, id, true, at(9));
  setTaskDone(db, id, true, at(10));
  expect(only()).toMatchObject({ done: true, doneAt: '2027-01-05T09:00:00.000Z' });
  setTaskDone(db, id, false, at(11));
  expect(only()).toMatchObject({ done: false, doneAt: null });
  setTaskDone(db, id, true, at(12));
  expect(only().doneAt).toBe('2027-01-05T12:00:00.000Z');
});

it('does not make up a time for a task that was done under version 1', async () => {
  db = await Db.create();
  migrate(db, MIGRATIONS.slice(0, 1));
  db.run("INSERT INTO task(id,title,done,created_at) VALUES('1','Order yeast',1,'2027-01-04T08:00:00Z')");
  migrate(db);
  setTaskDone(db, '1', true, now);
  expect(only()).toMatchObject({ done: true, doneAt: null });
});
