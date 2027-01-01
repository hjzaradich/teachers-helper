// From a form to a request, through the channels and on a real folder.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Ask, HandoffView } from '../../../shared/contract/handoff';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { requestSchema } from '../../handoff/formats';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { getJob, markJob } from './store';
import { registerHandoff, type HandoffParts } from '.';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Listener>() }));
vi.mock('electron', () => ({
  app: { isPackaged: true, on: () => {} },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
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
  root = mkdtempSync(join(tmpdir(), 'th-ask-'));
  handoffDir = join(root, 'hand-off');
  mkdirSync(handoffDir);
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  const context: Partial<FeatureContext> = {
    vault, clock: { now: () => now }, onDay: () => {},
    settings: { get: () => ({ handoffDir }), onChange: () => {} } as unknown as FeatureContext['settings'],
  };
  registerHandoff(context as FeatureContext, {} as HandoffParts);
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
