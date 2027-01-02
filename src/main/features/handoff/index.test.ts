// The channels, with a real vault and the window stood in for.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HANDOFF_CHANNELS, type Ask } from '../../../shared/contract/handoff';
import type { RubricDraft } from '../../../shared/draft-formats';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { rubricDraftJob } from '../../handoff/rubric-draft';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { HandoffEngine } from './engine';
import { addDraft, addJob, makeBatch, markJob, newJobId, saveDraft } from './store';
import { registerHandoff, type HandoffParts } from '.';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners, focus } = vi.hoisted(() => ({ listeners: new Map<string, Listener>(), focus: [] as (() => void)[] }));

vi.mock('electron', () => ({
  app: { isPackaged: true, on: (event: string, fn: () => void) => void (event === 'browser-window-focus' && focus.push(fn)) },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

const now = new Date(2027, 0, 6, 9);
const REFUSED = { ok: false, message: 'That could not be done.' };
const LOCKED = { ok: false, message: "Teacher's Helper is locked." };

const rubric: Extract<Ask, { type: 'rubric-draft' }> = {
  type: 'rubric-draft', unitId: null, materialId: null, sendFile: false,
  input: { assignment: 'Lab report', directions: 'Write a report.', levelsPerCriterion: 2, totalPoints: 10, notes: '' },
};
const answer: RubricDraft = {
  title: 'Lab report',
  criteria: [{ name: 'Data', weight: 1, levels: [{ points: 4, description: 'All there.' }, { points: 0, description: 'Missing.' }], basis: 'report' }],
};

let root: string;
let handoffDir: string;
let vault: Vault;
const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  root = mkdtempSync(join(tmpdir(), 'th-handoff-'));
  handoffDir = join(root, 'hand-off');
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), {
    kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 },
  });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  const context: Partial<FeatureContext> = {
    vault,
    clock: { now: () => now },
    onDay: () => {},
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

const addRubricJob = () =>
  vault.write((db) => addJob(db, { ask: rubric, job: rubricDraftJob(newJobId(), 'Lab report', rubric.input), files: [] }, now), []);

it('has every channel of the contract, and refuses each while locked', async () => {
  await vault.lock();
  for (const channel of Object.keys(HANDOFF_CHANNELS)) expect(await ask(channel), channel).toEqual(LOCKED);
});

const lab = { unit: 'Enzymes', idea: 'Foam', classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4, equipment: [], budgetPerGroup: null, notes: '' };
const outline = { topic: 'Osmosis', unit: '', classMinutes: 50, days: 1, misconceptions: [], notes: '' };
const questions = { unit: 'Cells', topic: '', hooks: 3, checkIns: 8, notes: '' };
const slides = { type: 'slide-deck', unitId: null, outlineId: 'o', day: null, maxSlides: null, notes: '' };

it.each<[string, object, object]>([
  ['an outline', { type: 'lesson-outline', unitId: null, input: outline, materialIds: ['m'] }, {
    ok: false, message: 'A file that you ticked is no longer in this unit. Ask without it, or put the file back and tick it again.',
  }],
  ['questions', { type: 'question-set', unitId: null, input: questions }, { ok: true, value: { jobId: expect.any(String) } }],
  ['slides', slides, { ok: false, message: 'That outline is no longer there. Choose another one.' }],
  ['a rubric', rubric, { ok: true, value: { jobId: expect.any(String) } }],
])('understands what is asked for %s', async (_, form, answer) => {
  expect(await ask('handoff:ask', { jobId: null, ask: form })).toEqual(answer);
});

it.each([
  ['a kind there is not', { type: 'poem', unitId: null, input: lab }],
  ['an idea that is too long', { type: 'lab-draft', unitId: null, input: { ...lab, idea: 'x'.repeat(2001) } }],
  ['a field that is not on the form', { type: 'lab-draft', unitId: null, input: { ...lab, students: 'x' } }],
  ['materials that do not come from a file', { type: 'lesson-outline', unitId: null, input: { ...outline, materials: [] }, materialIds: [] }],
  ['more files than a job takes', { type: 'lesson-outline', unitId: null, input: outline, materialIds: Array(21).fill('m') }],
  ['no questions at all', { type: 'question-set', unitId: null, input: { ...questions, hooks: 0, checkIns: 0 } }],
  ['two slides', { ...slides, maxSlides: 2 }],
  ['day 0', { ...slides, day: 0 }],
])('refuses %s', async (_, form) => {
  expect(await ask('handoff:ask', { jobId: null, ask: form })).toEqual(REFUSED);
});

it('gives the topics of the comment bank, and refuses what does not fit that', async () => {
  expect(await ask('handoff:topicLabels', { unitId: null })).toEqual({ ok: true, value: [] });
  for (const wrong of [undefined, { unitId: null, more: 1 }]) expect(await ask('handoff:topicLabels', wrong)).toEqual(REFUSED);
});

it.each<[string, unknown, string]>([
  ['handoff:askAgain', { jobId: 'j' }, 'That request is no longer there.'],
  ['handoff:preview', { jobIds: ['j'] }, 'That request is no longer there.'],
  ['handoff:openFile', { jobId: 'j', name: 'a.pdf' }, 'That request is no longer there.'],
  ['handoff:showRequest', { batchId: '2027-01-06-k3f9x2ab' }, 'That request is no longer there.'],
  ['handoff:showFolder', undefined, 'The hand-off folder is not there. Check that its disk is connected, or choose another folder in Settings.'],
  ['handoff:removeJob', { jobId: 'j' }, 'That request is no longer there.'],
  ['handoff:send', { jobIds: ['j'] }, 'That request is no longer there.'],
  ['handoff:importText', { text: '{}' }, 'This is not an answer from Claude that the app can use. Ask Claude to make it again.'],
  ['drafts:save', { id: 'd', content: { title: '' }, leftOut: ['hooks.2'] }, 'That draft is no longer there.'],
  ['drafts:setUnit', { id: 'd', unitId: null }, 'That draft is no longer there.'],
  ['drafts:approve', { id: 'd' }, 'That draft is no longer there.'],
  ['drafts:discard', { id: 'd' }, 'That draft is no longer there.'],
  ['drafts:bringBack', { id: 'd' }, 'That draft is no longer there.'],
])('says so when %s is about something that is not there, and refuses what does not fit it', async (channel, payload, message) => {
  expect(await ask(channel, payload)).toEqual({ ok: false, message });
  expect(await ask(channel, { more: 1 })).toEqual(REFUSED);
});

it('refuses a batch id that leads to another folder', async () => {
  expect(await ask('handoff:showRequest', { batchId: '../..' })).toEqual(REFUSED);
});

it('looks for answers when the window gets the focus', () => {
  const look = vi.spyOn(HandoffEngine.prototype, 'look');
  focus.at(-1)!();
  expect(look).toHaveBeenCalledTimes(1);
});

it('shows the outbox, and whether the hand-off folder is there', async () => {
  const jobId = addRubricJob();
  const empty = { sent: [], failed: [], problem: null };
  expect(await ask('handoff:get')).toMatchObject({ ok: true, value: { ...empty, folderOk: false, outbox: [{ id: jobId, title: 'Lab report' }] } });
  mkdirSync(handoffDir);
  expect(await ask('handoff:get')).toMatchObject({ value: { folderOk: true } });
  expect(await ask('handoff:getAsk', { jobId })).toEqual({ ok: true, value: { ask: rubric, files: [] } });
});

it('reads a draft with what deserves a second look, also after an edit that does not fit', async () => {
  const jobId = addRubricJob();
  const id = vault.write((db) => {
    makeBatch(db, [jobId], handoffDir, now);
    markJob(db, jobId, 'answered', now);
    return addDraft(db, { jobId, content: answer, note: 'Check it.' }, now);
  }, []);
  expect(await ask('drafts:list')).toMatchObject({ value: [{ id, title: 'Lab report', state: 'waiting' }] });
  expect(await ask('drafts:get', { id })).toMatchObject({
    ok: true,
    value: { id, content: answer, note: 'Check it.', lookAt: ['The rubric adds up to 4 points, and you asked for 10.'] },
  });
  expect(await ask('drafts:get', { id })).toMatchObject({ value: { newerId: null } });
  vault.write((db) => saveDraft(db, id, { content: { ...answer, title: '' }, leftOut: [] }), []);
  expect(await ask('drafts:get', { id })).toMatchObject({ ok: true, value: { edited: true, lookAt: [] } });
});
