import { beforeEach, expect, it } from 'vitest';
import { Db } from '../vault/db';
import { migrate, MIGRATIONS } from '../vault/migrations';
import { dropDraft, keepDraft, readDraft } from './drafts';

const now = new Date('2027-01-04T08:00:00Z');
let db: Db;

beforeEach(async () => {
  db = await Db.create();
  migrate(db);
});

it('keeps the newest text under a key, and nothing once it is dropped', () => {
  expect(readDraft(db, 'lab:1')).toBeNull();
  keepDraft(db, 'lab:1', 'first', now);
  keepDraft(db, 'lab:1', 'Gärröhrchen 🧪', new Date('2027-01-04T08:05:00Z'));
  keepDraft(db, 'lab:2', 'other', now);
  expect(readDraft(db, 'lab:1')).toEqual({ content: 'Gärröhrchen 🧪', updatedAt: '2027-01-04T08:05:00.000Z' });
  dropDraft(db, 'lab:1');
  expect(readDraft(db, 'lab:1')).toBeNull();
  expect(readDraft(db, 'lab:2')?.content).toBe('other');
});

it('can drop what was never kept', () => {
  expect(() => dropDraft(db, 'lab:9')).not.toThrow();
});

it('is added to data made with version 2, whose tasks stay', async () => {
  const older = await Db.create();
  migrate(older, MIGRATIONS.slice(0, 2));
  older.run("INSERT INTO task(id, title, created_at) VALUES('t', 'Order yeast', '2027-01-04T08:00:00Z')");
  expect(migrate(older).from).toBe(2);
  expect(older.get<{ title: string }>('SELECT title FROM task')?.title).toBe('Order yeast');
  expect(readDraft(older, 'lab:1')).toBeNull();
});
