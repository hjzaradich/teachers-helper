// From a form to a request, through the channels and on a real folder.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ask, HandoffInvoke, HandoffView } from '../../../shared/contract/handoff';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { requestSchema, type HandoffJob } from '../../handoff/formats';
import { JOB_TYPES, type JobTypeName } from '../../handoff/job-types';
import { labDraftJob } from '../../handoff/lab-draft';
import { sampleRequests } from '../../handoff/samples';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { PlainError } from '../../plain-error';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { buildJob } from './ask';
import { toldTo } from './ask-preview';
import { addJob, getJob, markJob, type JobFile } from './store';
import { registerHandoff, type HandoffParts } from '.';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners, opened, shown } = vi.hoisted(() => ({
  listeners: new Map<string, Listener>(), opened: [] as string[], shown: [] as string[],
}));
vi.mock('electron', () => ({
  app: { isPackaged: true, on: () => {} },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
  shell: { openPath: async (path: string) => (opened.push(path), ''), showItemInFolder: (path: string) => void shown.push(path) },
}));

const now = new Date(2027, 0, 6, 9);
const form = (idea = 'Foam at three temperatures'): Extract<Ask, { type: 'lab-draft' }> => ({
  type: 'lab-draft', unitId: null,
  input: {
    unit: 'Enzymes', idea, classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4,
    equipment: ['Beakers'], budgetPerGroup: 2, notes: '',
  },
});

let root: string;
let handoffDir: string;
let vault: Vault;
let changed: () => void;
/** Her files in the library, by id. */
let paths: Record<string, string>;
const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);
const valueOf = async <T>(channel: string, payload?: unknown) => {
  const answer = (await ask(channel, payload)) as { ok: boolean; value: T };
  expect(answer).toMatchObject({ ok: true });
  return answer.value;
};
const add = async (one = form(), jobId: string | null = null) => (await valueOf<{ jobId: string }>('handoff:ask', { jobId, ask: one })).jobId;
const view = () => valueOf<HandoffView>('handoff:get');
const job = (id: string) => vault.read((db) => getJob(db, id));

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  opened.length = shown.length = 0;
  paths = {};
  root = mkdtempSync(join(tmpdir(), 'th-ask-'));
  handoffDir = join(root, 'hand-off');
  mkdirSync(handoffDir);
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  const context: Partial<FeatureContext> = {
    vault, clock: { now: () => now }, onDay: () => {},
    settings: { get: () => ({ handoffDir }), onChange: (fn: () => void) => void (changed = fn) } as unknown as FeatureContext['settings'],
  };
  const files = {
    pathOf: async (id: string) => {
      if (!paths[id]) throw new PlainError('That file is no longer in this unit.');
      return { path: paths[id], name: 'x', bytes: 1 };
    },
  };
  registerHandoff(context as FeatureContext, { files } as unknown as HandoffParts);
  await vault.create('correct horse', generateRecoveryCode());
});
afterEach(async () => {
  await vault.lock();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

it('puts a lab in the outbox and sends what was typed', async () => {
  const id = await add();
  expect(await view()).toMatchObject({ outbox: [{ id, type: 'lab-draft', title: 'Foam at three temperatures' }], folderOk: true });
  await valueOf('handoff:send', { jobIds: [id] });
  const [batch] = readdirSync(join(handoffDir, 'requests'));
  const request = requestSchema.parse(JSON.parse(readFileSync(join(handoffDir, 'requests', batch!, 'request.json'), 'utf8')));
  expect(request.jobs).toMatchObject([{ id, type: 'lab-draft', input: form().input }]);
  expect(await view()).toMatchObject({ outbox: [], sent: [{ id: batch, jobs: [{ id }] }] });
});

it('changes one in the outbox under the same id', async () => {
  const id = await add();
  expect(await add(form('Gas in bread dough'), id)).toBe(id);
  expect(await view()).toMatchObject({ outbox: [{ id, title: 'Gas in bread dough' }] });
  expect(await valueOf('handoff:getAsk', { jobId: id })).toEqual(form('Gas in bread dough'));
});

it('makes a short title of a long idea, on one line and between two words', async () => {
  const { title } = job(await add(form(`Foam\n${'and yeast 🧬 '.repeat(100)}`)));
  expect(title).toMatch(/^Foam and yeast 🧬 and .*[a-z🧬]…$/u);
  expect([...title].length).toBeLessThanOrEqual(81);
});

it('asks again with a new request, and closes the one that failed', async () => {
  const id = await add();
  expect(await ask('handoff:askAgain', { jobId: id })).toEqual({ ok: false, message: 'This request has not been sent yet.' });
  await valueOf('handoff:send', { jobIds: [id] });
  vault.write((db) => markJob(db, id, 'failed', now, 'No.'), []);
  const { jobId } = await valueOf<{ jobId: string }>('handoff:askAgain', { jobId: id });
  expect(jobId).not.toBe(id);
  expect(job(id).state).toBe('closed');
  expect(job(jobId)).toMatchObject({ state: 'outbox', ask: form(), job: { id: jobId } });
  await vi.waitFor(() => expect(readdirSync(join(handoffDir, 'requests'))).toEqual([]));
});

it('asks again for something that was answered, and leaves that as it is', async () => {
  const id = await add();
  await valueOf('handoff:send', { jobIds: [id] });
  vault.write((db) => markJob(db, id, 'answered', now), []);
  const { jobId } = await valueOf<{ jobId: string }>('handoff:askAgain', { jobId: id });
  expect([job(id).state, job(jobId).state]).toEqual(['answered', 'outbox']);
});

it('removes one from the outbox, and gives up on one that was sent', async () => {
  const [kept, sent] = [await add(), await add()];
  await valueOf('handoff:removeJob', { jobId: kept });
  await valueOf('handoff:send', { jobIds: [sent] });
  await valueOf('handoff:removeJob', { jobId: sent });
  expect(await view()).toMatchObject({ outbox: [], sent: [], failed: [] });
  await vi.waitFor(() => expect(readdirSync(join(handoffDir, 'requests'))).toEqual([]));
});

describe('buildJob', () => {
  it('makes a job that a request can hold, with everything that was typed', async () => {
    const input = { ...form().input, budgetPerGroup: 1.5, notes: 'No open flames.' };
    const { ask: kept, job: made, files } = await buildJob({ type: 'lab-draft', unitId: null, input }, 'j1', {} as never);
    const request = { format: 'teachers-helper/request', version: 1, forClaude: 'x', batchId: 'b1', createdAt: now.toISOString(), jobs: [made] };
    expect(requestSchema.parse(request).jobs[0]).toMatchObject({ id: 'j1', type: 'lab-draft', input });
    expect([kept.unitId, files]).toEqual([null, []]);
  });
});

const long = (length: number) => 'x'.repeat(length);
it.each<[string, Partial<ReturnType<typeof form>['input']>]>([
  ['no unit', { unit: ' ' }],
  ['a unit that is too long', { unit: long(201) }],
  ['no idea', { idea: '' }],
  ['an idea that is too long', { idea: long(2001) }],
  ['9 minutes', { classMinutes: 9 }],
  ['301 minutes', { classMinutes: 301 }],
  ['half a minute', { classMinutes: 50.5 }],
  ['21 periods', { periods: 21 }],
  ['31 groups', { groupsPerSection: 31 }],
  ['11 students in a group', { studentsPerGroup: 11 }],
  ['101 pieces of equipment', { equipment: Array(101).fill('Tray') }],
  ['a name of equipment that is too long', { equipment: [long(201)] }],
  ['a budget over the most', { budgetPerGroup: 1000.01 }],
  ['a budget below nothing', { budgetPerGroup: -1 }],
  ['notes that are too long', { notes: long(2001) }],
])('refuses %s, and keeps nothing of it', async (_, wrong) => {
  const one = { ...form(), input: { ...form().input, ...wrong } };
  expect(await ask('handoff:ask', { jobId: null, ask: one })).toEqual({ ok: false, message: 'That could not be done.' });
  expect(await view()).toMatchObject({ outbox: [] });
});

type Preview = HandoffInvoke['handoff:preview'][1];
const preview = (...jobIds: string[]) => valueOf<Preview>('handoff:preview', { jobIds });

describe('what Claude gets', () => {
  /** Every text and number in a value, however deep it is. */
  const leaves = (value: unknown): string[] =>
    typeof value === 'object' && value !== null ? Object.values(value).flatMap(leaves)
      : ['string', 'number'].includes(typeof value) && value !== '' ? [String(value)] : [];
  const samples: [string, HandoffJob][] = [
    ['lab-draft', labDraftJob('lab-1', 'Foam', { ...form().input, notes: 'No open flames.' })],
    ...Object.entries(sampleRequests()).map(([type, { jobs }]): [string, HandoffJob] => [type, jobs[0]!]),
  ];

  it('has a sample of each kind', () => {
    expect(samples.map(([type]) => type).sort()).toEqual(Object.keys(JOB_TYPES).sort());
  });

  it.each(samples)('tells everything that is in a job of the kind %s', (type, { input }) => {
    const told = toldTo(type as JobTypeName, input);
    const text = told.map((one) => `${one.label}\n${one.text}`).join('\n');
    expect(leaves(input).filter((leaf) => !text.includes(leaf))).toEqual([]);
    for (const one of told) expect(one.text.trim(), one.label).not.toBe('');
  });

  it('says what was left empty', () => {
    const told = toldTo('lab-draft', { ...form().input, equipment: [], budgetPerGroup: null, notes: '' });
    expect(told.slice(-3)).toEqual([
      { label: 'Equipment you have', text: 'not said' },
      { label: 'Most to spend on one group', text: 'not said' },
      { label: 'Anything else', text: 'not said' },
    ]);
  });

  it('shows the text of a file in full, and that it is only the beginning', () => {
    const text = `Start\n\n${long(19_000)}\n  End`;
    const input = { ...sampleRequests()['lesson-outline']!.jobs[0]!.input, materials: [{ title: 'Notes.docx', text, complete: false }] };
    const found = toldTo('lesson-outline', input).find(({ label }) => label === 'Your file “Notes.docx”')!;
    expect(found.text).toBe(`Only the beginning of this file goes to Claude.\n\n${text}`);
  });

  it('shows a field that it has no words for as it is', () => {
    expect(toldTo('lab-draft', { ...form().input, colour: ['red'] }).at(-1)).toEqual({ label: 'colour', text: '["red"]' });
  });

  it('is read from the job that is kept, in the order asked for, with everything that is always the same', async () => {
    const [one, other] = [await add(), await add(form('Gas in bread dough'))];
    const [second, first] = await preview(other, one);
    expect([second, first]).toMatchObject([{ jobId: other, title: 'Gas in bread dough' }, { jobId: one, files: [] }]);
    const { job: kept } = job(one);
    vault.write((db) => db.run('UPDATE handoff_job SET job = ? WHERE id = ?', [JSON.stringify({ ...kept, input: { ...kept.input, idea: 'As kept' } }), one]), []);
    const [changedOne] = await preview(one);
    expect(changedOne!.told).toContainEqual({ label: 'Idea', text: 'As kept' });
    for (const part of [kept.instructions, 'This file is a request from the Teacher\'s Helper app.', JSON.stringify(kept.outputSchema, null, 2), JSON.stringify(kept.outputRules, null, 2)]) {
      expect(changedOne!.instructions).toContain(part);
    }
    expect(await ask('handoff:preview', { jobIds: ['gone'] })).toEqual({ ok: false, message: 'That request is no longer there.' });
  });
});

describe('the files of a request', () => {
  const withFiles = (files: JobFile[]) => {
    const one = form();
    const made = { ...labDraftJob('with-files', 'Foam', one.input), attachments: files.map(({ name }) => `files/${name}`) };
    return vault.write((db) => addJob(db, { ask: one, job: made, files }, now), []);
  };

  it('are named, and opened from her library', async () => {
    paths = { m1: join(root, 'Directions.pdf') };
    writeFileSync(paths.m1!, 'x');
    const jobId = withFiles([{ name: 'Directions.pdf', materialId: 'm1' }]);
    expect(await preview(jobId)).toMatchObject([{ files: ['Directions.pdf'] }]);
    await valueOf('handoff:openFile', { jobId, name: 'Directions.pdf' });
    expect(opened).toEqual([paths.m1]);
  });

  it('are the only ones that are opened, and never by their name', async () => {
    const jobId = withFiles([{ name: 'Gone.pdf', materialId: 'm2' }]);
    for (const name of ['../Gone.pdf', 'Other.pdf', join(root, 'user')]) {
      expect(await ask('handoff:openFile', { jobId, name })).toEqual({ ok: false, message: 'This file is not part of the request.' });
    }
    expect(await ask('handoff:openFile', { jobId, name: 'Gone.pdf' })).toEqual({ ok: false, message: 'That file is no longer in this unit.' });
    expect(opened).toEqual([]);
  });

  it('are never named in the log, also when the disk refuses', async () => {
    paths = { m1: join(root, 'Secret plan.pdf') };
    symlinkSync(paths.m1!, paths.m1!); // leads to itself
    const jobId = withFiles([{ name: 'Secret plan.pdf', materialId: 'm1' }]);
    vi.mocked(console.error).mockClear();
    expect(await ask('handoff:openFile', { jobId, name: 'Secret plan.pdf' })).toEqual({
      ok: false, message: 'This file could not be opened. Try again.',
    });
    const logged = vi.mocked(console.error).mock.calls.flat().map((part) => (part instanceof Error ? part.stack : String(part))).join(' ');
    expect(logged).toContain('ELOOP');
    expect(logged).not.toContain('Secret');
    expect(logged).not.toContain(root);
  });

  it('are shown and not opened if they could start a program', async () => {
    paths = { m1: join(root, 'Start.command') };
    writeFileSync(paths.m1!, 'x');
    const jobId = withFiles([{ name: 'Start.command', materialId: 'm1' }]);
    expect(await ask('handoff:openFile', { jobId, name: 'Start.command' })).toEqual({
      ok: false, message: 'This kind of file can start a program, so it is not opened from here. It is shown in Finder instead.',
    });
    expect([opened, shown]).toEqual([[], [paths.m1]]);
  });
});

describe('the hand-off folder', () => {
  const NOT_THERE = { ok: false, message: 'The hand-off folder is not there. Check that its disk is connected, or choose another folder in Settings.' };
  const NO_FILE = { ok: false, message: 'The file of this request is not in the hand-off folder any more.' };
  const send = async () => {
    await valueOf('handoff:send', { jobIds: [await add()] });
    return (await view()).sent.at(-1)!.id;
  };
  const requestIn = (dir: string, batchId: string) => join(dir, 'requests', batchId, 'request.json');

  it('is shown, or is said to be gone', async () => {
    await valueOf('handoff:showFolder');
    expect(shown).toEqual([handoffDir]);
    rmSync(handoffDir, { recursive: true });
    expect(await ask('handoff:showFolder')).toEqual(NOT_THERE);
    writeFileSync(handoffDir, 'a file');
    expect(await ask('handoff:showFolder')).toEqual(NOT_THERE);
  });

  it('shows a request where it was sent to, also after she has chosen another folder', async () => {
    const batchId = await send();
    const before = handoffDir;
    handoffDir = join(root, 'another');
    mkdirSync(handoffDir);
    changed();
    await valueOf('handoff:showRequest', { batchId });
    expect(shown).toEqual([requestIn(before, batchId)]);
  });

  it('finds a request in a folder that she has moved and chosen again', async () => {
    const batchId = await send();
    const before = handoffDir;
    handoffDir = join(root, 'moved');
    renameSync(before, handoffDir);
    await valueOf('handoff:showRequest', { batchId });
    expect(shown).toEqual([requestIn(handoffDir, batchId)]);
  });

  it('says so if the request, or the whole folder, is not there', async () => {
    const batchId = await send();
    const file = requestIn(handoffDir, batchId);
    rmSync(file);
    expect(await ask('handoff:showRequest', { batchId })).toEqual(NO_FILE);
    symlinkSync(join(root, 'user'), file);
    expect(await ask('handoff:showRequest', { batchId })).toEqual(NO_FILE);
    rmSync(handoffDir, { recursive: true });
    expect(await ask('handoff:showRequest', { batchId })).toEqual(NOT_THERE);
    expect(await ask('handoff:showRequest', { batchId: 'unknown' })).toEqual({ ok: false, message: 'That request is no longer there.' });
    expect(shown).toEqual([]);
  });
});

it('keeps why a request could not be sent, and never logs what is in it', async () => {
  const id = await add();
  rmSync(handoffDir, { recursive: true });
  const { ok, message } = (await ask('handoff:send', { jobIds: [id] })) as { ok: boolean; message: string };
  expect(ok).toBe(false);
  expect(await view()).toMatchObject({ outbox: [{ id, reason: message }], sent: [], folderOk: false });
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/Foam|Enzymes/);
});

it('sends a request once, however often it is asked to', async () => {
  const id = await add();
  const answers = (await Promise.all([1, 2].map(() => ask('handoff:send', { jobIds: [id] })))) as { ok: boolean }[];
  expect(answers.map(({ ok }) => ok).sort()).toEqual([false, true]);
  expect(readdirSync(join(handoffDir, 'requests'))).toHaveLength(1);
});
