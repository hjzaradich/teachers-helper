// The whole round trip, with a real vault and a real folder. The test plays Claude.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LabContent } from '../../../shared/content-formats';
import type { Ask } from '../../../shared/contract/handoff';
import { localDate } from '../../../shared/dates';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { sampleLab } from '../../handoff/fixtures';
import { requestSchema, resultFileName, type HandoffRequest } from '../../handoff/formats';
import { labDraftJob } from '../../handoff/lab-draft';
import { resolvePaths } from '../../paths';
import { PlainError } from '../../plain-error';
import { Vault } from '../../vault/vault';
import type { FeatureContext, TeachingFiles } from '../context';
import { HandoffEngine } from './engine';
import { HandoffFolder } from './folder';
import {
  addJob, bringBackDraft, decideDraft, draftsOfJob, getDraft, getJob, handoffLists, listBatches, listDrafts, makeBatch, newJobId, removeJob, saveDraft,
  type JobFile,
} from './store';

const { told } = vi.hoisted(() => ({ told: [] as string[] }));
vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: { getAllWindows: () => [{ webContents: { send: (_: string, { tables }: { tables: string[] }) => told.push(...tables) } }] },
  ipcMain: { handle: () => {} },
}));
vi.setConfig({ testTimeout: 30_000 });

const PASSCODE = 'correct horse';
const input = {
  unit: 'Enzymes', idea: 'Foam', classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4,
  equipment: [], budgetPerGroup: null, notes: '',
};

let root: string;
let dir: string;
let now: Date;
let vault: Vault;
let folder: HandoffFolder;
let folderAt: (place: string) => HandoffFolder;
let chosen: () => void;
let engine: HandoffEngine;
let arrived: number[];
let newDay: () => void;
let pathOf: TeachingFiles['pathOf'];
let errors: ReturnType<typeof vi.spyOn>;

const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true), { timeout: 15_000, interval: 5 });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The app as it starts: locked, or with no vault yet. */
function start(): void {
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  const days: ((today: string) => void)[] = [];
  newDay = () => days.forEach((fn) => fn(localDate(now)));
  const ctx = {
    vault, clock: { now: () => now }, settings: { get: () => ({ handoffDir: dir }), onChange: (fn: () => void) => (chosen = fn) }, onDay: (fn: (today: string) => void) => days.push(fn),
  } as unknown as FeatureContext;
  const folders = new Map<string, HandoffFolder>();
  folderAt = (place) => {
    const one = folders.get(place) ?? new HandoffFolder({
      dir: () => place,
      onResult: (id, bytes) => engine.fromFolder(id, bytes),
      onProblem: (id, why) => engine.foundProblem(id, why),
      settleMs: 15, pollMs: 40,
    });
    folders.set(place, one);
    return one;
  };
  folder = folderAt(dir);
  engine = new HandoffEngine({ ctx, folderAt, files: { pathOf: (id: string) => pathOf(id) } as TeachingFiles });
  arrived = [];
  engine.onArrival((added) => arrived.push(added));
  vault.on('state', (state) => void (state === 'unlocked' && newDay()));
}
/** She chooses another hand-off folder in the settings, which makes it if it is not there. */
function choose(place: string): void {
  mkdirSync(place, { recursive: true });
  dir = place;
  chosen();
}
const unlock = async () => expect(await vault.unlock(PASSCODE)).toEqual({ ok: true });
async function unlockAgain(): Promise<void> {
  await vault.lock();
  await unlock();
}
async function restart(): Promise<void> {
  await vault.lock();
  start();
  await unlock();
}

beforeEach(async () => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  told.length = 0;
  root = mkdtempSync(join(tmpdir(), 'th-engine-'));
  dir = join(root, 'hand-off');
  mkdirSync(dir);
  now = new Date(2027, 0, 6, 9);
  pathOf = async () => { throw new PlainError('That file is no longer in this unit.'); };
  start();
  await vault.create(PASSCODE, generateRecoveryCode());
});
afterEach(async () => {
  await vault.lock();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

/** An earlier test can still be at work on its own folder, so a test asks for what is its own. */
const logged = () => JSON.stringify(errors.mock.calls);

const write = <T>(fn: Parameters<typeof vault.write<T>>[0]) => vault.write(fn, []);
function add(title = 'Foam lab', files: JobFile[] = [], unitId: string | null = null): string {
  const ask: Ask = { type: 'lab-draft', unitId, input };
  return write((db) => addJob(db, { ask, job: labDraftJob(newJobId(), title, input), files }, now));
}
/** Sends these, or one that is new, and gives the id of their batch. */
async function send(...jobs: string[]): Promise<string> {
  await engine.send(jobs.length > 0 ? jobs : [add()]);
  return batches().at(-1)!.id;
}
const lists = () => vault.read(handoffLists);
const batches = () => vault.read(listBatches);
const batch = (id: string) => batches().find((one) => one.id === id);
const drafts = () => vault.read(listDrafts);
const waiting = () => drafts().filter(({ state }) => state === 'waiting');
const titles = () => waiting().map(({ title }) => title).sort();
const job = (id: string) => vault.read((db) => getJob(db, id));
const edit = (id: string, title: string) => write((db) => saveDraft(db, id, { content: { ...sampleLab(), title }, leftOut: [] }));
const discard = (id: string) => {
  write((db) => decideDraft(db, id, { state: 'discarded' }, now));
  engine.changed();
};
const discardAll = () => waiting().forEach(({ id }) => discard(id));
const giveUp = (id: string) => {
  write((db) => removeJob(db, id, now));
  engine.changed();
};

type Entry = { title: string } | { failed: string } | { output: unknown } | null;
/** A result for the jobs of a batch in their order. Null leaves one without an answer. */
function resultFor(batchId: string, ...entries: Entry[]): Buffer {
  const ids = vault.read((db) => db.all<{ id: string }>('SELECT id FROM handoff_job WHERE batch_id = ? ORDER BY created_at, rowid', [batchId]));
  const jobs = entries.flatMap((entry, i): object[] => {
    const { id } = ids[i]!;
    if (!entry) return [];
    if ('failed' in entry) return [{ id, status: 'failed', reason: entry.failed }];
    const output: unknown = 'output' in entry ? entry.output : ({ ...sampleLab(), title: entry.title } satisfies LabContent);
    return [{ id, status: 'done', note: 'Look at step 2.', output }];
  });
  return Buffer.from(JSON.stringify({ format: 'teachers-helper/result', version: 1, batchId, jobs }));
}
const resultPath = (batchId: string, at = dir) => join(at, 'results', resultFileName(batchId));
function put(batchId: string, bytes: Uint8Array | string, at = dir): void {
  const temp = join(root, 'temp.json');
  writeFileSync(temp, bytes);
  renameSync(temp, resultPath(batchId, at));
}
const requestPath = (batchId: string, at = dir) => join(at, 'requests', batchId);
const requestIn = (batchId: string): HandoffRequest =>
  requestSchema.parse(JSON.parse(readFileSync(join(requestPath(batchId), 'request.json'), 'utf8')));
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

describe('send', () => {
  it('writes one request for all, and remembers that', async () => {
    const [one, two] = [add('One'), add('Two')];
    const id = await send(one, two, one);
    expect(id).toMatch(/^2027-01-06-[a-z0-9]{8}$/);
    expect(requestIn(id)).toMatchObject({ batchId: id, createdAt: now.toISOString(), jobs: [{ id: one }, { id: two }] });
    expect(batch(id)).toMatchObject({ writtenAt: now.toISOString(), waiting: true, dir });
    expect(lists()).toMatchObject({ outbox: [], sent: [{ id, jobs: [{ id: one }, { id: two }] }] });
  });

  it('has the batch on the disk before anything is in the folder', async () => {
    const order: string[] = [];
    const flush = vault.flush.bind(vault);
    vi.spyOn(vault, 'flush').mockImplementation(async () => {
      await flush();
      order.push(`saved, ${existsSync(join(dir, 'requests')) ? 'written' : 'not written'}`);
    });
    await send();
    expect(order[0]).toBe('saved, not written');
  });

  it('writes nothing when the data cannot be saved', async () => {
    const id = add();
    vi.spyOn(vault, 'flush').mockRejectedValueOnce(new Error('disk'));
    await expect(engine.send([id])).rejects.toBeInstanceOf(PlainError);
    expect(readdirSync(dir)).toEqual([]);
    expect(lists().outbox).toMatchObject([{ id, reason: expect.stringContaining('could not be saved') as string }]);
  });

  it('goes back to the outbox when the folder cannot be written', async () => {
    const id = add();
    writeFileSync(join(dir, 'requests'), 'a file in the way');
    await expect(engine.send([id])).rejects.toBeInstanceOf(PlainError);
    expect(lists().outbox).toMatchObject([{ id, reason: expect.stringContaining('could not be written') as string }]);
    expect(batches()).toEqual([]);
    rmSync(join(dir, 'requests'));
    await engine.send([id]);
    expect(job(id)).toMatchObject({ state: 'sent', reason: '' });
  });

  it('sends a job once when she presses twice', async () => {
    const id = add();
    const both = await Promise.allSettled([engine.send([id]), engine.send([id])]);
    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(readdirSync(join(dir, 'requests'))).toHaveLength(1);
  });

  it('gives the files of a batch names that the jobs and the folder agree on', async () => {
    for (const name of ['m1', 'm2']) writeFileSync(join(root, name), name);
    pathOf = async (id) => ({ path: join(root, id), name: 'sheet.pdf', bytes: 2 });
    const id = await send(add('One', [{ name: 'sheet.pdf', materialId: 'm1' }]), add('Two', [{ name: 'sheet.pdf', materialId: 'm2' }]));
    const jobs = requestIn(id).jobs;
    expect(jobs.map(({ attachments }) => attachments)).toEqual([['files/sheet.pdf'], ['files/sheet (2).pdf']]);
    expect(readFileSync(join(requestPath(id), 'files', 'sheet (2).pdf'), 'utf8')).toBe('m2');
    expect(job(jobs[1]!.id)).toMatchObject({ files: [{ name: 'sheet (2).pdf', materialId: 'm2' }], job: jobs[1] });
    for (const { id: one } of jobs) giveUp(one);
    await until(() => batch(id)!.clearedAt !== null);
    expect(readdirSync(join(dir, 'requests'))).toEqual([]);
  });

  it('keeps a job whose file cannot be read, with the reason, and sends the others', async () => {
    const stuck = add('Stuck', [{ name: 'gone.pdf', materialId: 'm' }]);
    const reason = 'That file is no longer in this unit.';
    await expect(engine.send([stuck])).rejects.toThrow(reason);
    const fine = add('Fine');
    await engine.send([stuck, fine]);
    expect(lists()).toMatchObject({ outbox: [{ id: stuck, reason }], sent: [{ jobs: [{ id: fine }] }] });
  });

  it('does not take a batch for lost while it is still being written', async () => {
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    const real = folder.send.bind(folder);
    vi.spyOn(folder, 'send').mockImplementation(async (...args) => { await held; await real(...args); });
    const id = add();
    const sending = engine.send([id]);
    await until(() => vi.mocked(folder.send).mock.calls.length === 1);
    await unlockAgain();
    await sleep(60);
    expect(job(id).state).toBe('sent');
    letGo();
    await sending;
    expect(batches()).toMatchObject([{ writtenAt: now.toISOString() }]);
  });

  it('writes to the folder that was chosen when she sent, also if she chooses another while it waits its turn', async () => {
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    writeFileSync(join(root, 'm'), 'm');
    pathOf = async () => ({ path: join(root, 'm'), name: 'm', bytes: 1 });
    const flush = vault.flush.bind(vault);
    vi.spyOn(vault, 'flush').mockImplementationOnce(async () => { await flush(); await held; });
    const first = dir;
    const both = [engine.send([add('One')]), engine.send([add('Two', [{ name: 'm', materialId: 'm' }])])];
    await until(() => batches().length === 2);
    choose(join(root, 'another'));
    letGo();
    await Promise.all(both);
    expect(readdirSync(join(first, 'requests'))).toHaveLength(2);
    expect(readdirSync(dir)).toEqual([]);
    expect(batches().map((one) => one.dir)).toEqual([first, first]);
  });

  it('does not say that it sent a batch that the data no longer has', async () => {
    const id = add();
    await vault.lock();
    const { vaultFile } = resolvePaths(join(root, 'user'), join(root, 'documents'));
    const old = readFileSync(vaultFile);
    await unlock();
    for (const fails of [false, true]) {
      const real = HandoffFolder.prototype.send.bind(folder);
      vi.spyOn(folder, 'send').mockImplementationOnce(async (...args) => {
        await vault.lock();
        writeFileSync(vaultFile, old);
        await unlock();
        if (fails) throw new PlainError('No.');
        await real(...args);
      });
      await expect(engine.send([id])).rejects.toBeInstanceOf(PlainError);
      expect([job(id).state, batches()]).toEqual(['outbox', []]);
      if (!fails) expect(readdirSync(join(dir, 'requests'))).toEqual([]);
    }
  });

  it('does not clear a batch that is still being written when she gives up on it', async () => {
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    const real = folder.send.bind(folder);
    vi.spyOn(folder, 'send').mockImplementation(async (...args) => { await held; await real(...args); });
    const id = add();
    const sending = engine.send([id]);
    await until(() => vi.mocked(folder.send).mock.calls.length === 1);
    giveUp(id);
    await sleep(80);
    expect(batches()[0]!.clearedAt).toBeNull();
    letGo();
    await sending;
    await until(() => batches()[0]!.clearedAt !== null);
    expect(readdirSync(join(dir, 'requests'))).toEqual([]);
  });

  it('finds out at the next unlock when the app was locked while it wrote', async () => {
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    const real = folder.send.bind(folder);
    vi.spyOn(folder, 'send').mockImplementation(async (...args) => { await held; await real(...args); });
    const sending = engine.send([add()]);
    await until(() => vi.mocked(folder.send).mock.calls.length === 1);
    await vault.lock();
    letGo();
    await sending;
    await unlock();
    await until(() => batches()[0]!.writtenAt !== null);
  });
});

describe('after a crash between saving and writing', () => {
  const crashed = (id: string) => write((db) => makeBatch(db, [id], dir, now));

  it('puts the jobs back if the request is not there, and not while the folder is away', async () => {
    const id = add();
    crashed(id);
    renameSync(dir, `${dir} away`);
    await unlockAgain();
    await sleep(60);
    expect(job(id).state).toBe('sent');
    renameSync(`${dir} away`, dir);
    await unlockAgain();
    await until(() => job(id).state === 'outbox');
    expect(job(id).reason).toContain('Send it again');
  });

  it('knows a request that is there as sent', async () => {
    const id = crashed(add());
    mkdirSync(requestPath(id), { recursive: true });
    await unlockAgain();
    await until(() => batch(id)!.writtenAt !== null);
  });

  it('leaves it for the next unlock when the app is locked while it looks', async () => {
    const id = crashed(add());
    const has = folder.has.bind(folder);
    vi.spyOn(folder, 'has').mockImplementationOnce(async (one) => {
      const found = await has(one);
      await vault.lock();
      return found;
    });
    await unlockAgain();
    await until(() => vault.state() === 'locked');
    await sleep(40);
    expect(logged()).not.toMatch(/could not be (checked|looked for)/);
    await unlock();
    await until(() => batch(id) === undefined);
  });

  it('does not put back what was answered by hand', async () => {
    const [one, two] = [add('One'), add('Two')];
    const id = write((db) => makeBatch(db, [one, two], dir, now));
    engine.take(resultFor(id, { title: 'First' }));
    await unlockAgain();
    await until(() => batch(id)!.writtenAt !== null);
    expect(job(two).state).toBe('sent');
  });

  it('does not take a folder that is away for a batch that was never sent', async () => {
    const id = await send();
    const away = join(root, 'away');
    const result = resultFor(id, { title: 'First' });
    renameSync(dir, away);
    await unlockAgain();
    await sleep(60);
    expect(lists().outbox).toEqual([]);
    renameSync(away, dir);
    put(id, result);
    await until(() => waiting().length === 1);
  });
});

describe('answers', () => {
  it('takes the same answer once, by folder and by hand', async () => {
    const id = await send();
    const result = resultFor(id, { title: 'First' });
    put(id, result);
    await until(() => drafts().length === 1);
    expect(engine.take(result)).toEqual({ added: 0, message: 'You have this answer already.' });
    expect(drafts()).toHaveLength(1);
    expect(arrived).toEqual([1]);
    expect(batch(id)).toMatchObject({ readSha: sha(result) });
  });

  it('takes it once by hand and then by folder, and knows only then what is in the folder', async () => {
    const id = await send();
    const result = resultFor(id, { title: 'First' });
    expect(engine.take(result)).toEqual({ added: 1, message: null });
    expect(batch(id)!.readSha).toBeNull();
    put(id, result);
    await until(() => batch(id)!.readSha === sha(result));
    expect(drafts()).toHaveLength(1);
    expect(arrived).toEqual([]);
  });

  it('replaces a draft she has not touched, and only that', async () => {
    const id = await send();
    engine.take(resultFor(id, { title: 'First' }));
    const first = waiting()[0]!.id;
    now = new Date(2027, 0, 5); // the clock was set back
    engine.take(resultFor(id, { title: 'Second' }));
    expect(titles()).toEqual(['Second']);
    const second = waiting()[0]!.id;
    expect(vault.read((db) => getDraft(db, first))).toMatchObject({ state: 'replaced', newerId: second });
    edit(second, 'Mine');
    engine.take(resultFor(id, { title: 'Third' }));
    expect(titles()).toEqual(['Mine', 'Third']);
  });

  it('leaves the others alone when one of three is redone', async () => {
    const jobs = [add('A'), add('B'), add('C')];
    const id = await send(...jobs);
    engine.take(resultFor(id, { title: 'A' }, { title: 'B' }, { title: 'C' }));
    const [a, b, c] = jobs.map((one) => vault.read((db) => draftsOfJob(db, one))[0]!.id);
    edit(a!, 'Mine');
    write((db) => decideDraft(db, b!, { state: 'approved', becameId: 'x' }, now));
    discard(c!);
    engine.take(resultFor(id, { title: 'A' }, { title: 'B' }, { title: 'C again' }));
    expect(titles()).toEqual(['C again', 'Mine']);
  });

  it('knows an answer again after a restart', async () => {
    const id = await send();
    const result = resultFor(id, { title: 'First' });
    engine.take(result);
    discardAll();
    put(id, result);
    await restart();
    await folder.lookNow();
    expect(waiting()).toEqual([]);
  });

  it('finds what came while it was locked, and writes nothing until then', async () => {
    const id = await send();
    const result = resultFor(id, { title: 'First' });
    await vault.lock();
    put(id, result);
    expect(await engine.fromFolder(id, result)).toBe(false);
    await sleep(80);
    expect(logged()).not.toContain(id);
    await unlock();
    await until(() => waiting().length === 1);
  });

  it('takes an answer again when older data is put back', async () => {
    const id = await send();
    await vault.lock();
    const { vaultFile } = resolvePaths(join(root, 'user'), join(root, 'documents'));
    const old = readFileSync(vaultFile);
    await unlock();
    put(id, resultFor(id, { title: 'First' }));
    await until(() => waiting().length === 1);
    await vault.lock();
    writeFileSync(vaultFile, old);
    await unlock();
    await until(() => waiting().length === 1);
  });

  it('keeps the draft when its unit is gone', async () => {
    write((db) => db.run(`INSERT INTO course(id, name, folder, position) VALUES('c', 'B', 'B', 0)`));
    write((db) => db.run(`INSERT INTO unit(id, course_id, name, folder, position) VALUES('u', 'c', 'E', 'E', 0)`));
    const id = await send(add('Foam lab', [], 'u'));
    write((db) => db.run('DELETE FROM unit'));
    engine.take(resultFor(id, { title: 'First' }));
    expect(drafts()).toMatchObject([{ unitName: null }]);
  });

  it('says what failed and what is missing, and keeps the batch open', async () => {
    const jobs = [add('One'), add('Two'), add('Three'), add('Four')];
    const id = await send(...jobs);
    const result = resultFor(id, { title: 'First' }, { failed: 'The idea is too thin.' }, { output: { title: 'x' } }, null);
    const { added, message } = engine.take(result);
    expect(added).toBe(1);
    expect(message).toMatch(/could not do 2 .*1 .*no answer/s);
    expect(lists()).toMatchObject({
      sent: [{ id, partlyAnswered: true, jobs: [{ id: jobs[3] }] }],
      failed: [{ id: jobs[1], reason: 'The idea is too thin.' }, { id: jobs[2], reason: "Claude's answer did not fit. Ask again." }],
    });
    expect(engine.take(result).message).toBe('You have this answer already.');
    expect(batch(id)).toMatchObject({ finished: false, clearedAt: null });
    engine.take(resultFor(id, null, { title: 'Second' }));
    expect(titles()).toEqual(['First', 'Second']);
    expect(lists().failed).toMatchObject([{ id: jobs[2] }]);
  });

  it('shows the newest reason when a job fails again', async () => {
    const id = await send();
    engine.take(resultFor(id, { failed: 'One.' }));
    expect(engine.take(resultFor(id, { failed: 'Two.' })).message).toContain('could not do 1');
    expect(lists().failed).toMatchObject([{ reason: 'Two.' }]);
  });

  it('sees an answer in the folder that the batch was sent to, also after she has chosen another', async () => {
    const id = await send();
    const first = dir;
    choose(join(root, 'another'));
    put(id, resultFor(id, { title: 'First' }), first);
    await until(() => titles().length === 1);
    const second = resultFor(id, { title: 'Second' });
    await vault.lock();
    put(id, second, first);
    await unlock();
    await until(() => titles()[0] === 'Second');
    discardAll();
    await until(() => batch(id)!.clearedAt !== null);
    expect([existsSync(requestPath(id, first)), existsSync(resultPath(id, first))]).toEqual([false, false]);
  });

  it('looks in both folders when the window gets the focus', async () => {
    await send();
    const looks = [folder, folderAt(join(root, 'another'))].map((one) => vi.spyOn(one, 'lookNow'));
    choose(join(root, 'another'));
    looks.forEach((look) => look.mockClear());
    engine.look();
    for (const look of looks) expect(look).toHaveBeenCalledTimes(1);
  });

  it('does not take a damaged file for the last word when the one before is put back', async () => {
    const id = await send(add('One'), add('Two'));
    const part = resultFor(id, { title: 'First' }, null);
    put(id, part);
    await until(() => titles().length === 1);
    for (const bad of ['{"half', 'x'.repeat(2_000_001)]) {
      put(id, bad);
      await until(() => engine.problem() !== null);
      put(id, part);
      await until(() => engine.problem() === null);
    }
  });

  it('clears the version that is there when an older one was put back', async () => {
    const id = await send();
    const [v1, v2] = ['First', 'Second'].map((title) => resultFor(id, { title }));
    for (const one of [v1!, v2!, v1!]) {
      put(id, one);
      await until(() => batch(id)!.readSha === sha(one));
    }
    expect(titles()).toEqual(['Second']);
    discardAll();
    await until(() => batch(id)!.clearedAt !== null);
    expect(existsSync(resultPath(id))).toBe(false);
  });

  it('does not let a failure undo an answer', async () => {
    const id = await send();
    engine.take(resultFor(id, { title: 'First' }));
    engine.take(resultFor(id, { failed: 'No.' }));
    expect(titles()).toEqual(['First']);
    expect(lists().failed).toEqual([]);
  });

  it('says so when a file answers none of the jobs', async () => {
    const id = await send();
    const empty = resultFor(id, { title: 'x' }).toString().replace(/"id":"[^"]+"/, '"id":"other"');
    expect(engine.take(Buffer.from(empty))).toEqual({ added: 0, message: expect.stringContaining('no answer') as string });
    expect(lists().sent).toHaveLength(1);
  });

  it('refuses by hand what is no answer, in words', async () => {
    const id = await send();
    const result = resultFor(id, { title: 'First' }).toString();
    const refused: [string, string][] = [
      ['hello', 'not an answer from Claude'],
      [result.replaceAll(id, '2027-01-06-aaaaaaaa'), 'did not send'],
      [result.replace('"version":1', '"version":2'), 'newer version'],
      ['x'.repeat(2_000_001), 'too big'],
    ];
    for (const [text, words] of refused) {
      expect(() => engine.take(Buffer.from(text))).toThrow(PlainError);
      expect(() => engine.take(Buffer.from(text))).toThrow(words);
    }
    expect(drafts()).toEqual([]);
  });

  it('says what is wrong with a file in the folder until a good one is there', async () => {
    const id = await send();
    const other = await send();
    expect(engine.problem()).toBeNull();
    for (const bad of ['{"half', 'x'.repeat(2_000_001), resultFor(other, { title: 'Not yours' })]) {
      told.length = 0;
      put(id, bad);
      await until(() => told.includes('handoff'));
      expect(engine.problem()).toMatch(/^Claude's answer .*\.$/);
    }
    expect(drafts()).toEqual([]);
    put(id, resultFor(id, { title: 'First' }));
    await until(() => titles().length === 1);
    expect(engine.problem()).toBeNull();
  });

  it('logs no title, text or path', async () => {
    const id = await send();
    writeFileSync(resultPath(id), 'x');
    rmSync(resultPath(id));
    mkdirSync(resultPath(id));
    await until(() => engine.problem() !== null);
    giveUp(lists().sent[0]!.jobs[0]!.id);
    await until(() => batch(id)!.clearedAt !== null);
    for (const word of ['Foam', root]) expect(logged()).not.toContain(word);
  });
});

describe('clear', () => {
  it('clears the request and its result once all is decided', async () => {
    const id = await send(add('One'), add('Two'));
    put(id, resultFor(id, { title: 'First' }, { title: 'Second' }));
    await until(() => waiting().length === 2);
    discard(waiting()[0]!.id);
    await sleep(80);
    expect(existsSync(requestPath(id))).toBe(true);
    discardAll();
    await until(() => batch(id)!.clearedAt !== null);
    expect([readdirSync(join(dir, 'requests')), readdirSync(join(dir, 'results'))]).toEqual([[], []]);
  });

  it('takes in what came at the last moment before it clears', async () => {
    const id = await send();
    engine.take(resultFor(id, { title: 'First' }));
    put(id, resultFor(id, { title: 'Second' }));
    discardAll();
    await until(() => titles().includes('Second'));
    await sleep(80);
    expect(existsSync(requestPath(id))).toBe(true);
  });

  it('deletes only what is saved: a new answer or a draft brought back during the save stops it', async () => {
    const id = await send();
    put(id, resultFor(id, { title: 'First' }));
    await until(() => waiting().length === 1);
    const draft = waiting()[0]!.id;
    const flush = vault.flush.bind(vault);
    vi.spyOn(vault, 'flush').mockImplementationOnce(async () => {
      await flush();
      write((db) => bringBackDraft(db, draft));
      engine.changed();
    });
    discard(draft);
    await sleep(150);
    expect(existsSync(resultPath(id))).toBe(true);
    discard(draft);
    await until(() => !existsSync(resultPath(id)));
  });

  it('takes a last look in the folder the batch was sent to, before it clears that', async () => {
    const id = await send();
    const first = dir;
    put(id, resultFor(id, { title: 'First' }));
    await until(() => titles().length === 1);
    choose(join(root, 'another'));
    put(id, resultFor(id, { title: 'Second' }), first);
    discardAll();
    await until(() => titles().includes('Second'));
    await sleep(80);
    expect([existsSync(requestPath(id, first)), batch(id)!.clearedAt]).toEqual([true, null]);
  });

  it('goes again when another file with the same answer came during the save', async () => {
    const id = await send();
    const result = resultFor(id, { title: 'First' });
    put(id, result);
    await until(() => titles().length === 1);
    const flush = vault.flush.bind(vault);
    vi.spyOn(vault, 'flush').mockImplementationOnce(async () => {
      await flush();
      const again = Buffer.from(JSON.stringify(JSON.parse(result.toString()), null, 2));
      put(id, again);
      await engine.fromFolder(id, again);
    });
    discardAll();
    await until(() => batch(id)!.clearedAt !== null);
    await sleep(80);
    expect(existsSync(resultPath(id))).toBe(false);
  });

  it('does not call it cleared when a new answer came while it cleared', async () => {
    const id = await send();
    engine.take(resultFor(id, { title: 'First' }));
    const clear = folder.clear.bind(folder);
    vi.spyOn(folder, 'clear').mockImplementationOnce(async (...args) => {
      const done = await clear(...args);
      const late = resultFor(id, { title: 'Late' });
      put(id, late);
      await engine.fromFolder(id, late);
      return done;
    });
    discardAll();
    await until(() => titles().includes('Late'));
    await sleep(80);
    expect(batch(id)!.clearedAt).toBeNull();
    discardAll();
    await until(() => !existsSync(resultPath(id)));
  });

  it('remembers that a folder was moved, when a lock comes in the middle of clearing it', async () => {
    const id = await send();
    const result = resultFor(id, { title: 'First' });
    const moved = join(root, 'moved');
    renameSync(dir, moved);
    choose(moved);
    put(id, result);
    await until(() => titles().length === 1);
    const clear = vi.spyOn(folderAt(moved), 'clear').mockImplementationOnce(async () => {
      rmSync(requestPath(id), { recursive: true });
      await vault.lock();
      throw new PlainError('No.');
    });
    discardAll();
    await until(() => vault.state() === 'locked');
    expect(clear).toHaveBeenCalledTimes(1);
    await unlock();
    await until(() => batch(id)!.clearedAt !== null);
    expect([batch(id)!.dir, existsSync(resultPath(id))]).toEqual([moved, false]);
  });

  it('clears both when she copied the folder and chose the copy', async () => {
    const id = await send();
    const first = dir;
    cpSync(first, join(root, 'copy'), { recursive: true });
    choose(join(root, 'copy'));
    giveUp(lists().sent[0]!.jobs[0]!.id);
    await until(() => batch(id)!.clearedAt !== null);
    expect([existsSync(requestPath(id, first)), existsSync(requestPath(id))]).toEqual([false, false]);
  });

  it('does not clear when the data cannot be saved, and tries again at the next unlock', async () => {
    const id = await send();
    vi.spyOn(vault, 'flush').mockRejectedValueOnce(new Error('disk'));
    giveUp(lists().sent[0]!.jobs[0]!.id);
    await sleep(100);
    expect(existsSync(requestPath(id))).toBe(true);
    await unlockAgain();
    await until(() => batch(id)!.clearedAt !== null);
    expect(existsSync(requestPath(id))).toBe(false);
  });

  it('tries once while the folder is away, and again at the next unlock', async () => {
    const id = await send();
    const clear = vi.spyOn(folder, 'clear');
    renameSync(dir, `${dir} away`);
    giveUp(lists().sent[0]!.jobs[0]!.id);
    await until(() => clear.mock.calls.length === 1);
    for (let n = 0; n < 3; n++) engine.changed();
    await sleep(120);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(batch(id)!.clearedAt).toBeNull();
    renameSync(`${dir} away`, dir);
    await unlockAgain();
    await until(() => batch(id)!.clearedAt !== null);
    expect(existsSync(requestPath(id))).toBe(false);
  });

  it('reads a result that comes for a cleared batch, and clears that too', async () => {
    const id = await send();
    giveUp(lists().sent[0]!.jobs[0]!.id);
    await until(() => batch(id)!.clearedAt !== null);
    put(id, resultFor(id, { title: 'Late' }));
    engine.look();
    await until(() => titles().length === 1);
    discardAll();
    await until(() => !existsSync(resultPath(id)));
  });

  it('clears a batch where it was sent, also when she has chosen another folder since', async () => {
    const id = await send();
    const first = dir;
    choose(join(root, 'another'));
    giveUp(lists().sent[0]!.jobs[0]!.id);
    await until(() => batch(id)!.clearedAt !== null);
    expect(existsSync(requestPath(id, first))).toBe(false);
  });

  it('follows a folder that she moved and chose again', async () => {
    const id = await send();
    const moved = join(root, 'moved');
    renameSync(dir, moved);
    choose(moved);
    put(id, resultFor(id, { title: 'First' }));
    await until(() => waiting().length === 1);
    discardAll();
    await until(() => batch(id)!.clearedAt !== null);
    expect([existsSync(requestPath(id)), existsSync(resultPath(id))]).toEqual([false, false]);
  });

  it('does not call a batch cleared while the folder it was sent to is away', async () => {
    const id = await send();
    const first = dir;
    renameSync(first, `${first} away`);
    choose(join(root, 'another'));
    giveUp(lists().sent[0]!.jobs[0]!.id);
    await sleep(120);
    expect(batch(id)!.clearedAt).toBeNull();
    renameSync(`${first} away`, first);
    await unlockAgain();
    await until(() => batch(id)!.clearedAt !== null);
    expect(existsSync(requestPath(id, first))).toBe(false);
  });

  it('forgets a batch 60 days after the last decision', async () => {
    const id = await send();
    engine.take(resultFor(id, { title: 'First' }));
    discardAll();
    await until(() => batch(id)!.clearedAt !== null);
    now = new Date(2027, 2, 6);
    newDay();
    expect(batches()).toHaveLength(1);
    now = new Date(2027, 2, 8);
    newDay();
    expect([batches(), drafts()]).toEqual([[], []]);
  });

  it('changes nothing in the data at an unlock that finds nothing new', async () => {
    const id = await send();
    put(id, resultFor(id, { title: 'First' }));
    await until(() => waiting().length === 1);
    await vault.lock();
    const wrote = vi.spyOn(vault, 'write');
    await unlock();
    await folder.lookNow();
    await sleep(60);
    expect(wrote).not.toHaveBeenCalled();
  });
});
