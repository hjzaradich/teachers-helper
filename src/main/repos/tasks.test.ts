import { beforeEach, expect, it } from 'vitest';
import { Db } from '../vault/db';
import { migrate } from '../vault/migrations';
import { addTask, deleteTask, listTasks, setTaskDone } from './tasks';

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
  setTaskDone(db, c.id, true);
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

it('lists a task as it was added, and keeps the order of tasks added in the same moment', () => {
  const tasks = ['c', 'a', 'b'].map((title) => addTask(db, { title }, now));
  expect(listTasks(db)).toEqual(tasks);
  expect(tasks[0]).toEqual({
    id: expect.any(String),
    title: 'c',
    dueDate: null,
    done: false,
    createdAt: '2027-01-04T08:00:00.000Z',
  });
});

it('marks a task not done again, and deletes only the one named', () => {
  const [a, b] = ['a', 'b'].map((title) => addTask(db, { title }, now));
  setTaskDone(db, a.id, true);
  setTaskDone(db, a.id, false);
  expect(listTasks(db)).toEqual([a, b]);
  deleteTask(db, a.id);
  expect(listTasks(db)).toEqual([b]);
});
