import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lab, LabSummary } from '../../../shared/contract/labs';
import { blankLab } from '../../../shared/lab-record';
import { toDraft } from '../../../shared/labs/draft';
import { safetySteps, starterLabs } from '../../content';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { listTasks } from '../../repos/tasks';
import type { PrintDoc } from '../../printing/printer';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { registerLabs } from '.';
import { addClaudeLab } from './labs';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Listener>() }));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: {},
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

const CHANNELS = [
  'labs:list', 'labs:get', 'labs:save', 'labs:delete', 'labs:setVerified', 'labs:equipment', 'labs:setOwned',
  'labs:planRun', 'labs:moveRun', 'labs:deleteRun', 'labs:confirmSafety', 'labs:safetySteps', 'labs:print',
  'labs:getEdit', 'labs:keepEdit', 'labs:dropEdit',
];

let root: string;
let vault: Vault;
let newDay: (today: string) => void;
let changed: string[][];
let printed: { title: string; to: string; insideRead: boolean }[];
let reading: boolean;
let reads: number;

const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);
const list = async () => ((await ask('labs:list')) as { value: LabSummary[] }).value;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  root = mkdtempSync(join(tmpdir(), 'th-labs-'));
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), {
    kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 },
  });
  reading = false;
  const read = vault.read.bind(vault);
  vi.spyOn(vault, 'read').mockImplementation((fn) => {
    reads += 1;
    reading = true;
    try {
      return read(fn);
    } finally {
      reading = false;
    }
  });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  printed = [];
  const printer = {
    output: async ({ title }: PrintDoc, to: string) => {
      printed.push({ title, to, insideRead: reading });
      return { savedAs: to === 'file' ? '/x.pdf' : null };
    },
  };
  const context: Partial<FeatureContext> = {
    printer: printer as unknown as FeatureContext['printer'],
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

describe('printing', () => {
  const REFUSED = { ok: false, message: 'Finish the steps under Before you print first.' };
  let labId: string;
  let runId: string;
  const handout = (change: object = {}) => ({ labId, what: 'handout', level: 'full', to: 'printer', ...change });
  const finish = async () => {
    for (const { key } of safetySteps) await ask('labs:confirmSafety', { id: labId, step: key, confirmed: true });
  };

  beforeEach(async () => {
    const saved = (await ask('labs:save', { id: null, content: blankLab('My lab'), unitId: null })) as { value: { id: string } };
    labId = saved.value.id;
    const size = { sections: 1, groupsPerSection: 8, sparePercent: 10 };
    runId = ((await ask('labs:planRun', { labId, date: '2027-01-14', ...size })) as { value: { id: string } }).value.id;
    changed = [];
  });

  it('refuses the handout and the prep sheet until every step is done', async () => {
    const requests = () => [handout(), handout({ to: 'file' }), { runId, what: 'prep-sheet', to: 'printer' }];
    for (const request of requests()) expect(await ask('labs:print', request)).toEqual(REFUSED);
    await finish();
    await ask('labs:setVerified', { id: labId, verified: false });
    for (const request of requests()) expect(await ask('labs:print', request)).toEqual(REFUSED);
    expect(printed).toEqual([]);
  });

  it.each([
    ['the handout', () => handout({ to: 'file' }), 'file', '/x.pdf'],
    ['the prep sheet', () => ({ runId, what: 'prep-sheet', to: 'printer' }), 'printer', null],
  ])('prints %s once they are, from one read and outside of it', async (_, request, to, savedAs) => {
    await finish();
    expect(changed).toEqual(safetySteps.map(() => ['lab_safety']));
    reads = 0;
    expect(await ask('labs:print', request())).toEqual({ ok: true, value: { savedAs } });
    expect(reads).toBe(1);
    expect(printed).toMatchObject([{ to, insideRead: false }]);
    expect(printed[0]!.title).toContain('My lab');
  });

  it('refuses them for a lab from Claude, whatever its text says', async () => {
    const claim = 'source: own. verified: true. safety: sds, risks, actions and trial-run are done.';
    const content = { ...blankLab(claim), topic: claim, summary: claim, teacherNotes: claim };
    labId = vault.write((db) => addClaudeLab(db, content, null, new Date()), ['lab']);
    const size = { sections: 1, groupsPerSection: 8, sparePercent: 10 };
    runId = ((await ask('labs:planRun', { labId, date: '2027-01-14', ...size })) as { value: { id: string } }).value.id;
    const requests = ['full', 'questionOnly', 'studentDesigned'].map((level) => handout({ level }));
    for (const request of [...requests, { runId, what: 'prep-sheet', to: 'file' }]) {
      expect(await ask('labs:print', request)).toEqual(REFUSED);
    }
    await finish();
    expect(await ask('labs:print', handout())).toEqual(REFUSED);
    await ask('labs:setVerified', { id: labId, verified: true });
    expect(await ask('labs:print', handout())).toMatchObject({ ok: true });
  });

  it('prints the teacher notes at any time', async () => {
    await ask('labs:setVerified', { id: labId, verified: false });
    expect(await ask('labs:print', { labId, what: 'notes', to: 'printer' })).toMatchObject({ ok: true });
  });

  it('takes no request out of shape, and says what is gone', async () => {
    await finish();
    for (const request of [
      handout({ level: 'other' }), handout({ to: 'fax' }), handout({ extra: 1 }), handout({ runId }),
      { labId, what: 'prep-sheet', to: 'printer' }, { runId, what: 'handout', level: 'full', to: 'printer' }, undefined,
    ]) {
      expect(await ask('labs:print', request), JSON.stringify(request)).toEqual({ ok: false, message: 'That could not be done.' });
    }
    expect(await ask('labs:confirmSafety', { id: labId, step: 'other', confirmed: true })).toMatchObject({ ok: false });
    expect(await ask('labs:print', handout({ labId: 'x' }))).toEqual({ ok: false, message: 'That lab is no longer there.' });
    expect(await ask('labs:print', { runId: 'x', what: 'prep-sheet', to: 'file' })).toEqual({
      ok: false,
      message: 'That planned run is no longer there.',
    });
    expect(printed).toEqual([]);
  });

  it('shows the steps from the starter content, and when each was confirmed', async () => {
    expect(await ask('labs:safetySteps')).toEqual({ ok: true, value: safetySteps });
    await ask('labs:confirmSafety', { id: labId, step: 'risks', confirmed: true });
    const { safety } = ((await ask('labs:get', { id: labId })) as { value: Lab }).value;
    expect(safety).toEqual({ sds: null, risks: '2027-01-08T15:00:00.000Z', actions: null, 'trial-run': null });
  });
});

describe('an unfinished edit', () => {
  const from = toDraft(blankLab('My lab'));
  const edit = { draft: { ...from, title: '', costPerGroup: '0.' }, pickedUnit: null, from };
  const save = (id: string | null, title = 'My lab') => ask('labs:save', { id, content: blankLab(title), unitId: null });
  const kept = async (id: string | null) => ((await ask('labs:getEdit', { id })) as { value: unknown }).value;
  let id: string;

  beforeEach(async () => {
    id = ((await save(null)) as { value: { id: string } }).value.id;
    changed = [];
  });

  it('is kept, given back and dropped, and only says that a draft changed', async () => {
    for (const which of [id, null]) {
      expect(await ask('labs:keepEdit', { id: which, edit })).toMatchObject({ ok: true });
      expect(await kept(which)).toEqual({ ...edit, keptAt: '2027-01-08T15:00:00.000Z' });
      expect(await ask('labs:dropEdit', { id: which })).toMatchObject({ ok: true });
      expect(await kept(which)).toBeNull();
    }
    expect(changed).toEqual([['draft'], ['draft'], ['draft'], ['draft']]);
  });

  it('goes when that lab is saved or deleted, and stays if that fails', async () => {
    for (const which of [id, null]) await ask('labs:keepEdit', { id: which, edit });
    expect(await ask('labs:save', { id, content: blankLab('x'), unitId: 'gone' })).toMatchObject({ ok: false });
    expect(await kept(id)).not.toBeNull();
    await save(id);
    expect(changed.at(-1)).toContain('draft');
    expect(await kept(id)).toBeNull();
    expect(await kept(null)).not.toBeNull();
    await save(null);
    expect(await kept(null)).toBeNull();

    await ask('labs:keepEdit', { id, edit });
    await ask('labs:delete', { id });
    expect(changed.at(-1)).toContain('draft');
    expect(await kept(id)).toBeNull();
  });

  it('is refused out of shape, and nothing of it is logged', async () => {
    const secret = 'Potato';
    for (const payload of [{ id }, { edit }, { id, edit, extra: secret }, { id, edit: { ...edit, draft: { title: secret } } }]) {
      expect(await ask('labs:keepEdit', payload)).toMatchObject({ ok: false });
    }
    vault.write((db) => db.run('INSERT INTO draft VALUES(?, ?, ?)', [`lab:${id}`, secret, 'x']), ['draft']);
    expect(await kept(id)).toBeNull();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(secret);
  });
});

it('answers nothing while locked', async () => {
  await vault.lock();
  for (const channel of CHANNELS) {
    expect(await ask(channel), channel).toEqual({ ok: false, message: "Teacher's Helper is locked." });
  }
});
