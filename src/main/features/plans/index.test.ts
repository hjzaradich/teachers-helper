// The channels, with a real database and the window stood in for.
import { beforeEach, expect, it, vi } from 'vitest';
import { PLANS_CHANNELS } from '../../../shared/contract/plans';
import type { LessonOutline } from '../../../shared/draft-formats';
import { sampleAnswer } from '../../handoff/samples';
import { configureIpc } from '../../ipc/register';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import type { PrintDoc } from '../../printing/printer';
import type { FeatureContext } from '../context';
import { registerPlans } from '.';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Listener>() }));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: {},
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

const REFUSED = { ok: false, message: 'That could not be done.' };

let db: Db;
let unlocked: boolean;
/** True while the vault is being read: a save window may not hold that up. */
let reading: boolean;
let printed: { title: string; text: string; to: string }[];
const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db = await Db.create();
  migrate(db);
  unlocked = true;
  configureIpc({ isUnlocked: () => unlocked });
  reading = false;
  printed = [];
  registerPlans({
    vault: {
      read: (fn: (d: Db) => unknown) => {
        reading = true;
        try {
          return fn(db);
        } finally {
          reading = false;
        }
      },
      write: (fn: (d: Db) => unknown) => db.transaction(() => fn(db)),
    },
    clock: { now: () => new Date('2027-01-06T08:00:00Z') },
    printer: {
      output: async (doc: PrintDoc, to: string) => {
        expect(reading).toBe(false);
        printed.push({ title: doc.title, text: doc.body.text, to });
        return { savedAs: to === 'file' ? '/Lessons/Osmosis.pdf' : null };
      },
    },
  } as unknown as FeatureContext);
  return () => vi.restoreAllMocks();
});

it('has every channel of the contract, and refuses each while locked', async () => {
  unlocked = false;
  for (const channel of Object.keys(PLANS_CHANNELS)) {
    expect(await ask(channel), channel).toEqual({ ok: false, message: "Teacher's Helper is locked." });
  }
});

it.each([
  ['outlines', 'lesson_outline', 'lesson-outline', 'That outline is no longer there.'],
  ['questions', 'question_set', 'question-set', 'That question set is no longer there.'],
])('lists and reads %s, and takes nothing else for one', async (name, table, sample, gone) => {
  const [job] = sampleAnswer(sample)!.jobs;
  const content = job.status === 'done' ? job.output : null;
  for (const [id, title] of [['1', 'osmosis'], ['2', 'Cells']]) {
    db.run(`INSERT INTO ${table}(id, title, content, created_at, updated_at) VALUES(?, ?, ?, 'then', 'now')`, [id, title, JSON.stringify(content)]);
  }
  const cells = { id: '2', unitId: null, title: 'Cells', updatedAt: 'now' };
  expect(await ask(`${name}:list`)).toEqual({ ok: true, value: [cells, { ...cells, id: '1', title: 'osmosis' }] });
  const minutes = name === 'outlines' ? { classMinutes: null } : {};
  expect(await ask(`${name}:get`, { id: '2' })).toEqual({ ok: true, value: { ...cells, content, unfinished: null, missing: null, ...minutes } });
  expect(await ask(`${name}:get`, { id: '3' })).toEqual({ ok: false, message: gone });

  expect(await ask(`${name}:save`, { id: '2', unitId: 7, content })).toEqual(REFUSED);
  expect(await ask(`${name}:save`, { id: '2', unitId: null })).toEqual(REFUSED);
  const print = name === 'questions' ? { id: '2', answers: true, to: 'file' } : { id: '2', to: 'file' };
  expect(await ask(`${name}:print`, { ...print, to: 'screen' })).toEqual(REFUSED);
});

it('saves, prints and deletes outlines, and prints the last whole version', async () => {
  const [job] = sampleAnswer('lesson-outline')!.jobs;
  const content = (job.status === 'done' ? job.output : null) as LessonOutline;
  db.run("INSERT INTO lesson_outline(id, title, content, created_at, updated_at) VALUES('1', 'Old', ?, 'then', 'now')", [JSON.stringify(content)]);
  const save = (next: unknown) => ask('outlines:save', { id: '1', unitId: null, content: next });
  expect(await save({ ...content, title: 'Water' })).toEqual({ ok: true, value: { missing: null } });
  expect(await save({ ...content, title: '', topic: 'Unfinished' })).toEqual({ ok: true, value: { missing: 'The outline needs a title.' } });

  expect(await ask('outlines:print', { id: '1', to: 'printer' })).toEqual({ ok: true, value: { savedAs: null } });
  expect(await ask('outlines:print', { id: '1', to: 'file' })).toEqual({ ok: true, value: { savedAs: '/Lessons/Osmosis.pdf' } });
  expect(printed).toMatchObject([{ title: 'Water', to: 'printer' }, { title: 'Water', to: 'file' }]);
  expect(printed[0]!.text).not.toContain('Unfinished');

  expect(await ask('outlines:delete', { id: '1' })).toEqual({ ok: true, value: undefined });
  const gone = { ok: false, message: 'That outline is no longer there.' };
  for (const [channel, more] of [['get', {}], ['delete', {}], ['print', { to: 'file' }], ['save', { unitId: null, content }]] as const) {
    expect(await ask(`outlines:${channel}`, { id: '1', ...more }), channel).toEqual(gone);
  }
});

it('deletes a question set with its unfinished version, and has nothing for one that is gone', async () => {
  const [job] = sampleAnswer('question-set')!.jobs;
  const content = job.status === 'done' ? job.output : null;
  db.run("INSERT INTO question_set(id, title, content, created_at, updated_at) VALUES('1', 'Cells', ?, 'then', 'now')", [JSON.stringify(content)]);
  expect(await ask('questions:save', { id: '1', unitId: null, content: { title: '' } })).toMatchObject({ ok: true });
  expect(await ask('questions:get', { id: '1' })).toMatchObject({ value: { unfinished: { title: '' }, missing: 'The question set needs a title.' } });
  expect(await ask('questions:delete', { id: '1' })).toEqual({ ok: true, value: undefined });
  expect(db.all('SELECT key FROM draft')).toEqual([]);
  const gone = { ok: false, message: 'That question set is no longer there.' };
  for (const [channel, more] of [['get', {}], ['delete', {}], ['print', { answers: true, to: 'file' }], ['save', { unitId: null, content }]] as const) {
    expect(await ask(`questions:${channel}`, { id: '1', ...more }), channel).toEqual(gone);
  }
});
