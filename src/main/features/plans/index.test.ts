// The channels, with a real database and the window stood in for.
import { beforeEach, expect, it, vi } from 'vitest';
import { PLANS_CHANNELS } from '../../../shared/contract/plans';
import { sampleAnswer } from '../../handoff/samples';
import { configureIpc } from '../../ipc/register';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import type { FeatureContext } from '../context';
import { registerPlans } from '.';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Listener>() }));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: {},
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

const NOT_READY = { ok: false, message: 'This is not ready yet.' };
const REFUSED = { ok: false, message: 'That could not be done.' };

let db: Db;
let unlocked: boolean;
const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db = await Db.create();
  migrate(db);
  unlocked = true;
  configureIpc({ isUnlocked: () => unlocked });
  registerPlans({ vault: { read: (fn: (d: Db) => unknown) => fn(db) } } as unknown as FeatureContext);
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
  expect(await ask(`${name}:get`, { id: '2' })).toEqual({ ok: true, value: { ...cells, content, unfinished: null, ...minutes } });
  expect(await ask(`${name}:get`, { id: '3' })).toEqual({ ok: false, message: gone });

  expect(await ask(`${name}:save`, { id: '2', unitId: null, content })).toEqual(NOT_READY);
  expect(await ask(`${name}:save`, { id: '2', unitId: 7, content })).toEqual(REFUSED);
  expect(await ask(`${name}:delete`, { id: '2' })).toEqual(NOT_READY);
  const print = name === 'questions' ? { id: '2', answers: true, to: 'file' } : { id: '2', to: 'file' };
  expect(await ask(`${name}:print`, print)).toEqual(NOT_READY);
  expect(await ask(`${name}:print`, { ...print, to: 'screen' })).toEqual(REFUSED);
});
