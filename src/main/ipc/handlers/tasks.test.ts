import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { resolvePaths } from '../../paths';
import { keepDraft, readDraft } from '../../repos/drafts';
import { Vault } from '../../vault/vault';
import { configureIpc } from '../register';
import { registerTaskHandlers } from './tasks';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Listener>() }));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: {},
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

let root: string;
let vault: Vault;
let now: Date;

const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);
const list = async () => ((await ask('tasks:list')) as { value: unknown[] }).value;
const add = async (payload: unknown) => ((await ask('tasks:add', payload)) as { value: { id: string } }).value.id;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  now = new Date('2031-03-04T07:30:00Z');
  root = mkdtempSync(join(tmpdir(), 'th-task-handler-'));
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), {
    kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 },
  });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  registerTaskHandlers(vault, { now: () => now });
  await vault.create('correct horse', generateRecoveryCode());
});
afterEach(async () => {
  await vault.lock();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

it('adds with notes, changes and stars a task', async () => {
  const id = await add({ title: 'Order yeast', dueDate: '2027-01-08', notes: 'Two packs', link: null });
  expect(await ask('tasks:update', { id, dueDate: null })).toMatchObject({ ok: true });
  expect(await ask('tasks:setStarred', { id, starred: true })).toMatchObject({ ok: true });
  expect(await list()).toMatchObject([{ title: 'Order yeast', dueDate: null, notes: 'Two packs', starred: true }]);
});

it('goes by the clock of the app', async () => {
  const id = await add({ title: 'Order yeast' });
  now = new Date('2031-03-05T09:00:00Z');
  expect(await ask('tasks:setDone', { id, done: true })).toMatchObject({ ok: true });
  expect(await list()).toMatchObject([{ createdAt: '2031-03-04T07:30:00.000Z', doneAt: '2031-03-05T09:00:00.000Z' }]);
});

it('takes no source or lab run from a window, and no field it does not know', async () => {
  const id = await add({ title: 'Order yeast' });
  const before = await list();
  for (const [channel, payload] of [
    ['tasks:add', { title: 'Mix', source: 'lab-prep' }],
    ['tasks:add', { title: 'Mix', labRunId: 'r' }],
    ['tasks:add', { title: 'Mix', link: { kind: 'course', id: 'c' } }],
    ['tasks:update', { id, source: 'checklist' }],
    ['tasks:update', { title: 'Mix' }],
    ['tasks:setStarred', { id }],
  ] as const) {
    expect(await ask(channel, payload), channel).toMatchObject({ ok: false });
  }
  expect(await list()).toEqual(before);
});

it('says in a sentence why a link is refused', async () => {
  expect(await ask('tasks:add', { title: 'Mix', link: { kind: 'unit', id: 'no' } })).toEqual({
    ok: false,
    message: 'The unit or lab for this task is no longer there.',
  });
});

it('takes a link to a student from a window', async () => {
  vault.write((db) => db.run("INSERT INTO student(id,code,name,sort_name,created_at) VALUES('s','S1','Ana Ruiz','Ruiz, Ana','')"), ['student']);
  const id = await add({ title: 'Call back', link: { kind: 'student', id: 's' } });
  expect(await list()).toMatchObject([{ link: { kind: 'student', id: 's', title: 'Ana Ruiz' } }]);
  expect(await ask('tasks:update', { id, link: { kind: 'student', id: 's' } })).toMatchObject({ ok: true });
});

it('drops what was typed in the task form in the same step that adds the task', async () => {
  vault.write((db) => {
    db.run("INSERT INTO student(id,code,name,sort_name,created_at) VALUES('s','S1','Ana Ruiz','Ruiz, Ana','')");
    keepDraft(db, 'people:task:s', '{"title":"Call back"}', now);
  }, ['student', 'draft']);
  const draft = () => vault.read((db) => readDraft(db, 'people:task:s'));
  const link = { kind: 'student', id: 's' };
  // A task that is refused leaves what she typed.
  expect(await ask('tasks:add', { title: ' ', link })).toMatchObject({ ok: false });
  expect(draft()).not.toBeNull();
  // So does a task that did not come from that form.
  await add({ title: 'Order yeast' });
  expect(draft()).not.toBeNull();

  const changed: string[][] = [];
  vault.on('changed', (tables) => changed.push(tables));
  await add({ title: 'Call back', link });
  expect(draft()).toBeNull();
  expect(changed).toEqual([['task', 'draft']]);
});
