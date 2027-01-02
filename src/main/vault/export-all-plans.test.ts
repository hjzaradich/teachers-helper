import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sampleAnswer } from '../handoff/samples';
import { Db } from './db';
import { exportAll } from './export-all';
import { migrate } from './migrations';

const now = new Date(2027, 0, 4, 15, 5);
let tmp: string;
let db: Db;
beforeEach(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'th-export-plans-'));
  db = await Db.create();
  migrate(db);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(tmp, { recursive: true, force: true });
});

const run = async () => (await exportAll(db, tmp, now, '0.4.0', { readSample: async () => new Uint8Array(), checkOpen: () => {} })).path;
const readme = (path: string) => readFileSync(join(path, 'README.txt'), 'utf8');
const sample = (type: string) => (sampleAnswer(type)!.jobs[0] as unknown as { output: object }).output;
const add = (table: string, id: string, title: string, content: string) =>
  db.run(`INSERT INTO ${table}(id, title, content, created_at, updated_at) VALUES(?, ?, ?, '', '')`, [id, title, content]);

it('writes a page for each outline and question set, also if two have one name', async () => {
  for (const id of ['1', '2']) add('lesson_outline', id, 'Osmosis', JSON.stringify({ ...sample('lesson-outline'), title: 'Osmosis' }));
  add('question_set', '3', 'A/B', JSON.stringify({ ...sample('question-set'), title: 'A/B' }));
  const path = await run();
  expect(readdirSync(join(path, 'outlines')).sort()).toEqual(['Osmosis 2.md', 'Osmosis.md']);
  expect(readFileSync(join(path, 'outlines/Osmosis.md'), 'utf8')).toMatch(/^\ufeff# Osmosis\n/);
  const [questions] = readdirSync(join(path, 'questions'));
  expect(readFileSync(join(path, 'questions', questions!), 'utf8')).toContain('Answer:');
  expect(readme(path)).toMatch(/^outlines\/ {2}- .*\nquestions\/ {2}- /m);
});

it('makes no folder for what is not there', async () => {
  const path = await run();
  expect(readdirSync(path).sort()).toEqual(['README.txt', 'database.sqlite', 'tables']);
  expect(readme(path)).not.toMatch(/outlines\/|questions\//);
});

it('writes everything else if one is damaged, says which, and does not log its text', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  add('lesson_outline', '1', 'Broken', '{"title": "Secret');
  add('lesson_outline', '2', 'Osmosis', JSON.stringify(sample('lesson-outline')));
  const path = await run();
  expect(readdirSync(join(path, 'outlines'))).toEqual(['Osmosis.md']);
  expect(readme(path)).toMatch(/could not be read.*\n\nBroken\n/);
  expect(readFileSync(join(path, 'tables/lesson_outline.csv'), 'utf8')).toContain('Secret');
  expect(logged.mock.calls.flat().join()).not.toContain('Secret');
});
