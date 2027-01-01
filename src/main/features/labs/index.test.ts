import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LabSummary } from '../../../shared/contract/labs';
import { blankLab } from '../../../shared/lab-record';
import { starterLabs } from '../../content';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { listTasks } from '../../repos/tasks';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { registerLabs } from '.';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Listener>() }));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: {},
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

const CHANNELS = [
  'labs:list', 'labs:get', 'labs:save', 'labs:delete', 'labs:setVerified', 'labs:equipment', 'labs:setOwned',
  'labs:planRun', 'labs:moveRun', 'labs:deleteRun',
];

let root: string;
let vault: Vault;
let newDay: (today: string) => void;
let changed: string[][];

const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);
const list = async () => ((await ask('labs:list')) as { value: LabSummary[] }).value;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  root = mkdtempSync(join(tmpdir(), 'th-labs-'));
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), {
    kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 },
  });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  const context: Partial<FeatureContext> = {
    vault,
    clock: { now: () => new Date('2027-01-08T15:00:00Z') },
    onDay: (fn) => void (newDay = fn),
  };
  registerLabs(context as FeatureContext);
  await vault.create('correct horse', generateRecoveryCode());
  changed = [];
  vault.on('changed', (tables) => changed.push(tables));
});
afterEach(async () => {
  await vault.lock();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

it('has the starter labs from the first day, and writes nothing on the next', async () => {
  newDay('2027-01-08');
  expect(await list()).toHaveLength(starterLabs.length);
  expect(changed).toEqual([['lab']]);
  newDay('2027-01-09');
  expect(changed).toHaveLength(1);
});

it('saves a half-written lab, verifies it and deletes it', async () => {
  const saved = (await ask('labs:save', { id: null, content: blankLab('  My lab '), unitId: null })) as { value: { id: string } };
  const { id } = saved.value;
  expect(await ask('labs:get', { id })).toMatchObject({ ok: true, value: { content: { title: 'My lab' }, verified: true } });
  expect(await ask('labs:setVerified', { id, verified: false })).toMatchObject({ ok: true });
  expect(await list()).toMatchObject([{ id, verified: false }]);
  expect(await ask('labs:delete', { id })).toMatchObject({ ok: true });
  expect(await list()).toEqual([]);
  // Tasks go or lose their link with a lab, and show its title.
  expect(changed[0]).toContain('task');
  expect(changed.at(-1)).toEqual(expect.arrayContaining(['lab', 'lab_safety', 'lab_run', 'task']));
  expect(await ask('labs:get', { id })).toEqual({ ok: false, message: 'That lab is no longer there.' });
});

it('takes no lab out of shape and no field it does not know', async () => {
  const content = blankLab('My lab');
  for (const [channel, payload] of [
    ['labs:save', { id: null, content: blankLab(' '), unitId: null }],
    ['labs:save', { id: null, content: { ...content, extra: 1 }, unitId: null }],
    ['labs:save', { id: null, content: { ...content, studentsPerGroup: 0 }, unitId: null }],
    ['labs:save', { id: null, content, unitId: null, source: 'starter' }],
    ['labs:save', { content, unitId: null }],
    ['labs:setVerified', { id: 'x' }],
    ['labs:delete', {}],
    ['labs:setOwned', { name: ' ', owned: true }],
    ['labs:setOwned', { name: 'x'.repeat(201), owned: true }],
    ['labs:setOwned', { name: 'Tray' }],
  ] as const) {
    expect(await ask(channel, payload), JSON.stringify(payload)).toMatchObject({ ok: false });
  }
  expect(await list()).toEqual([]);
  expect(await ask('labs:equipment')).toEqual({ ok: true, value: [] });
});

it('remembers what equipment she has, and says that it changed', async () => {
  expect(await ask('labs:setOwned', { name: ' Tray ', owned: true })).toMatchObject({ ok: true });
  expect(await ask('labs:equipment')).toEqual({ ok: true, value: [{ name: 'Tray', owned: true }] });
  expect(changed).toEqual([['owned_equipment']]);
});

it('plans, moves and deletes a run, and says that runs and tasks changed', async () => {
  const content = { ...blankLab('My lab'), prepSteps: [{ text: 'Mix', daysBefore: 7 }] };
  const { id: labId } = ((await ask('labs:save', { id: null, content, unitId: null })) as { value: { id: string } }).value;
  const plan = (change: object = {}) =>
    ask('labs:planRun', { labId, date: '2027-01-14', sections: 5, groupsPerSection: 8, sparePercent: 10, ...change });
  const tasks = () => vault.read(listTasks).map(({ dueDate }) => dueDate);
  changed = [];

  for (const wrong of [{ sections: 21 }, { groupsPerSection: 31 }, { sparePercent: 101 }, { date: '2027-01-07' }, { extra: 1 }]) {
    expect(await plan(wrong), JSON.stringify(wrong)).toMatchObject({ ok: false });
  }
  expect(changed).toEqual([]);

  const { id: runId } = ((await plan()) as { value: { id: string } }).value;
  expect(tasks()).toEqual(['2027-01-08']);
  expect(await ask('labs:moveRun', { runId, date: '2027-01-21' })).toMatchObject({ ok: true });
  expect(tasks()).toEqual(['2027-01-14']);
  expect(await ask('labs:deleteRun', { runId })).toMatchObject({ ok: true });
  expect(tasks()).toEqual([]);
  expect(changed).toEqual([['lab_run', 'task'], ['lab_run', 'task'], ['lab_run', 'task']]);
});

it('answers nothing while locked', async () => {
  await vault.lock();
  for (const channel of CHANNELS) {
    expect(await ask(channel), channel).toEqual({ ok: false, message: "Teacher's Helper is locked." });
  }
});
