// From a draft to a saved question set, through the channels, with a real vault that can be locked.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Ask, Draft } from '../../../shared/contract/handoff';
import type { Plan } from '../../../shared/contract/plans';
import type { QuestionSet } from '../../../shared/draft-formats';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { sampleAnswer, sampleRequests } from '../../handoff/samples';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import type { PrintDoc } from '../../printing/printer';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { registerHandoff, type HandoffParts } from '../handoff';
import { addDraft, addJob, makeBatch, markJob } from '../handoff/store';
import { registerPlans } from '.';
import { missingInQuestions } from './questions';

type Listener = (event: unknown, payload: unknown) => Promise<{ ok: boolean; value?: unknown; message?: string }>;
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Listener>() }));
vi.mock('electron', () => ({
  app: { isPackaged: true, on: () => {} },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

const PASSCODE = 'correct horse';
const now = new Date(2027, 0, 6, 9);
const KEEP_ONE = 'Keep at least one question, then approve it again.';
const [answer] = sampleAnswer('question-set')!.jobs;
const sample = (): QuestionSet => structuredClone(answer.status === 'done' ? answer.output : null) as QuestionSet;
const ALL = [...sample().hooks.map((_, i) => `hooks.${i}`), ...sample().checkIns.map((_, i) => `checkIns.${i}`)];

let root: string;
let vault: Vault;
let changed: string[][];
let printed: { title: string; text: string; to: string }[];
const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);
const draft = async (id: string) => (await ask('drafts:get', { id })).value as Draft;
const keep = (id: string, leftOut: string[], content: unknown = sample()) => ask('drafts:save', { id, content, leftOut });
const approve = async (id: string) => {
  const approved = await ask('drafts:approve', { id });
  expect(approved).toMatchObject({ ok: true });
  return (approved.value as { becameId: string }).becameId;
};
const saved = async (id: string) => (await ask('questions:get', { id })).value as Plan<QuestionSet>;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  root = mkdtempSync(join(tmpdir(), 'th-questions-'));
  const handoffDir = join(root, 'hand-off');
  mkdirSync(handoffDir);
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  printed = [];
  const context = {
    vault, clock: { now: () => now }, onDay: () => {},
    settings: { get: () => ({ handoffDir }), onChange: () => {} },
    printer: {
      output: async (doc: PrintDoc, to: string) => {
        printed.push({ title: doc.title, text: doc.body.text, to });
        return { savedAs: to === 'file' ? '/Questions.pdf' : null };
      },
    },
  } as unknown as FeatureContext;
  registerHandoff(context, {} as HandoffParts);
  registerPlans(context);
  await vault.create(PASSCODE, generateRecoveryCode());
  vault.write((db) => {
    db.run("INSERT INTO course(id, name, folder, position) VALUES('c1', 'Biology', 'Biology', 0)");
    db.run("INSERT INTO unit(id, course_id, name, folder, position) VALUES('u1', 'c1', 'Evolution', 'Evolution', 0)");
  }, []);
  changed = [];
  vault.on('changed', (tables) => changed.push(tables));
});
afterEach(async () => {
  await vault.lock();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

/** A draft of the sample, waiting in its unit. */
const receive = () =>
  vault.write((db) => {
    const job = sampleRequests()['question-set']!.jobs[0]!;
    addJob(db, { ask: { type: 'question-set', unitId: 'u1', input: job.input } as Ask, job, files: [] }, now);
    makeBatch(db, [job.id], join(root, 'hand-off'), now);
    markJob(db, job.id, 'answered', now);
    return addDraft(db, { jobId: job.id, content: sample(), note: '' }, now);
  }, []);

it('makes an approved draft a question set in its unit', async () => {
  const becameId = await approve(receive());
  expect(await saved(becameId)).toEqual({
    id: becameId, unitId: 'u1', title: sample().title, updatedAt: now.toISOString(), content: sample(), unfinished: null, missing: null,
  });
  expect(changed.flat()).toContain('question_set');
});

it('saves only the questions that are kept, and the draft still has them all', async () => {
  const id = receive();
  await keep(id, ['hooks.2', 'checkIns.0', 'checkIns.7', 'hooks.9', 'title']);
  const { content } = await saved(await approve(id));
  expect(content).toEqual({ title: sample().title, hooks: sample().hooks.slice(0, 2), checkIns: sample().checkIns.slice(1, 7) });
  expect(await draft(id)).toMatchObject({ state: 'approved', content: sample() });
});

it('still has a question that is left out after a lock, and it can be kept again', async () => {
  const id = receive();
  await keep(id, ['hooks.2', 'checkIns.0']);
  await vault.lock();
  expect(await vault.unlock(PASSCODE)).toEqual({ ok: true });
  expect(await draft(id)).toMatchObject({ content: sample(), leftOut: ['hooks.2', 'checkIns.0'] });
  await keep(id, ['checkIns.0']);
  const { content } = await saved(await approve(id));
  expect(content).toMatchObject({ hooks: sample().hooks, checkIns: sample().checkIns.slice(1) });
});

it('approves nothing while no question is kept, or while one that is left out is not whole', async () => {
  const id = receive();
  await keep(id, ALL);
  expect(await ask('drafts:approve', { id })).toEqual({ ok: false, message: KEEP_ONE });
  await keep(id, [], { ...sample(), hooks: [], checkIns: [] });
  expect(await ask('drafts:approve', { id })).toEqual({ ok: false, message: KEEP_ONE });

  const content = sample();
  content.hooks[1]!.question = '';
  await keep(id, ['hooks.1'], content);
  expect(await ask('drafts:approve', { id })).toEqual({ ok: false, message: 'Opening question 2 needs the question.' });
  expect((await ask('questions:list')).value).toEqual([]);
  expect(await draft(id)).toMatchObject({ state: 'waiting' });

  await keep(id, ALL.slice(0, -1));
  expect((await saved(await approve(id))).content).toEqual({ title: sample().title, hooks: [], checkIns: sample().checkIns.slice(-1) });
});

it('saves a set with an answer that is none of its choices, and one without any question', async () => {
  const id = await approve(receive());
  const save = (content: unknown) => ask('questions:save', { id, unitId: 'u1', content });
  const none = sample();
  none.checkIns[0]!.answer = 'None of these';
  expect(await save(none)).toEqual({ ok: true, value: { missing: null } });
  expect(await save({ ...sample(), hooks: [], checkIns: [] })).toEqual({ ok: true, value: { missing: null } });
  expect(await saved(id)).toMatchObject({ content: { hooks: [], checkIns: [] }, unfinished: null });
});

it('prints the last whole set with answers, and for students without them', async () => {
  const id = await approve(receive());
  await ask('questions:save', { id, unitId: null, content: { ...sample(), title: '' } });
  expect(await ask('questions:print', { id, answers: true, to: 'printer' })).toEqual({ ok: true, value: { savedAs: null } });
  expect(await ask('questions:print', { id, answers: false, to: 'file' })).toEqual({ ok: true, value: { savedAs: '/Questions.pdf' } });
  expect(printed).toMatchObject([{ title: `${sample().title} (answers)`, to: 'printer' }, { title: sample().title, to: 'file' }]);
  expect(printed[0]!.text).toContain('Listen for:');
  expect(printed[1]!.text).not.toMatch(/Listen for:|Answer:|Why:/);
});

it.each<[string, (set: QuestionSet) => unknown, string]>([
  ['the title', (s) => (s.title = ' '), 'The question set needs a title.'],
  ['a question', (s) => (s.hooks[1]!.question = ''), 'Opening question 2 needs the question.'],
  ['how to run one', (s) => (s.hooks[0]!.howToUse = ''), 'Opening question 1 needs text under “How to run it”.'],
  ['what to listen for', (s) => (s.hooks[0]!.listenFor = ''), 'Opening question 1 needs text under “Listen for”.'],
  ['the question of a check-in', (s) => (s.checkIns[7]!.question = ''), 'Check-in 8 needs the question.'],
  ['the answer to an open question', (s) => (s.checkIns[1]!.answer = ''), 'Check-in 2 needs an answer.'],
  ['the right choice', (s) => (s.checkIns[2]!.answer = ''), 'Check-in 3: choose the right answer.'],
  ['a choice', (s) => (s.checkIns[2]!.choices[1] = ''), 'Check-in 3, choice B needs text.'],
  ['a right choice without text', (s) => (s.checkIns[2]!.choices[3] = s.checkIns[2]!.answer = ''), 'Check-in 3, choice D needs text.'],
  ['the reason', (s) => (s.checkIns[0]!.explanation = ''), 'Check-in 1 needs text under “Why”.'],
  ['a question that is too long', (s) => (s.hooks[0]!.question = 'x'.repeat(501)), 'Opening question 1 has a question that is too long.'],
  ['too many choices', (s) => (s.checkIns[0]!.choices = Array(6).fill('Water')), 'Check-in 1 has too many choices. There can be 5 at most.'],
  ['too many opening questions', (s) => (s.hooks = Array(21).fill(s.hooks[0])), 'The question set has too many opening questions. There can be 20 at most.'],
  ['a field that no set has', (s) => Object.assign(s.hooks[0]!, { mood: 'good' }), 'Something in this question set is missing or too long.'],
])('says where something is wrong: %s', (_, change, sentence) => {
  const set = sample();
  change(set);
  expect(missingInQuestions(set)).toBe(sentence);
});

it('has a sentence for any content, and none for a set that fits', () => {
  expect(missingInQuestions(sample())).toBeNull();
  const checkIns = (...of: unknown[]) => ({ ...sample(), checkIns: of });
  for (const content of [null, undefined, 7, 'text', [], {}, checkIns(null), checkIns({}), checkIns({ question: 'Why?', choices: 3 }), checkIns({ question: 'Why?', choices: ['a'] }), { ...sample(), hooks: { 0: 'a' } }]) {
    expect(missingInQuestions(content)).toMatch(/^[A-Z].*\.$/);
  }
});
