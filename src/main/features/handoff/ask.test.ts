// From a form to a request, through the channels and on a real folder.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DIRECTIONS_FILE, FILE_LIMITS } from '../../../renderer/src/features/handoff/ask/limits';
import { whyNoText } from '../../../renderer/src/features/handoff/ask/teaching-files';
import type { Ask, HandoffInvoke, HandoffView } from '../../../shared/contract/handoff';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { requestSchema, type HandoffJob } from '../../handoff/formats';
import { JOB_TYPES, type JobTypeName } from '../../handoff/job-types';
import { labDraftJob } from '../../handoff/lab-draft';
import { sampleRequests } from '../../handoff/samples';
import type { LessonOutline } from '../../../shared/draft-formats';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { PlainError } from '../../plain-error';
import { Vault } from '../../vault/vault';
import type { FeatureContext, TeachingFiles } from '../context';
import { cut } from '../library/cut';
import { canRead } from '../library/extract';
import { buildJob } from './ask';
import { MAX_ATTACHMENT_BYTES } from './ask-directions';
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
/** What is written in them. One without an entry here is gone from the disk. */
let texts: Record<string, string | null | Error>;
/** How big they are, if that matters. */
let sizes: Record<string, number>;
/** How many were being read at the same time, at most. */
let atOnce: number;
let files: Pick<TeachingFiles, 'pathOf' | 'textOf'>;
const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);
const valueOf = async <T>(channel: string, payload?: unknown) => {
  const answer = (await ask(channel, payload)) as { ok: boolean; value: T };
  expect(answer).toMatchObject({ ok: true });
  return answer.value;
};
const add = async (one: Ask = form(), jobId: string | null = null) => (await valueOf<{ jobId: string }>('handoff:ask', { jobId, ask: one })).jobId;
const view = () => valueOf<HandoffView>('handoff:get');
const job = (id: string) => vault.read((db) => getJob(db, id));

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  opened.length = shown.length = 0;
  paths = {};
  texts = {};
  sizes = {};
  atOnce = 0;
  let reading = 0;
  root = mkdtempSync(join(tmpdir(), 'th-ask-'));
  handoffDir = join(root, 'hand-off');
  mkdirSync(handoffDir);
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  const context: Partial<FeatureContext> = {
    vault, clock: { now: () => now }, onDay: () => {},
    settings: { get: () => ({ handoffDir }), onChange: (fn: () => void) => void (changed = fn) } as unknown as FeatureContext['settings'],
  };
  files = {
    textOf: async (id, max) => {
      atOnce = Math.max(atOnce, ++reading);
      await new Promise((resolve) => setTimeout(resolve, 1));
      reading--;
      const text = texts[id];
      if (text === undefined) throw new PlainError('This file cannot be found.');
      if (text instanceof Error) throw text;
      return text === null ? null : cut(text, max);
    },
    pathOf: async (id) => {
      if (!paths[id]) throw new PlainError('That file is no longer in this unit.');
      return { path: paths[id], name: 'x', bytes: sizes[id] ?? 1 };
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
  expect(await valueOf('handoff:getAsk', { jobId: id })).toEqual({ ask: form('Gas in bread dough'), files: [] });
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

/** Puts a file into a unit, with its text. */
const put = (id: string, name: string, text: string | null | Error, unitId = 'u1') => {
  vault.write((db) => db.run("INSERT INTO material(id, unit_id, path, kind, bytes, modified_ms) VALUES(?, ?, ?, 'other', 1, 1)", [id, unitId, name]), []);
  texts[id] = text;
};
const forget = (id: string) => vault.write((db) => db.run('DELETE FROM material WHERE id = ?', [id]), []);

const addUnits = () =>
  vault.write((db) => {
    db.run("INSERT INTO course(id, name, folder, position) VALUES('c1', 'Biology', 'Biology', 0)");
    for (const [id, name, position] of [['u1', 'Transport', 0], ['u2', 'Enzymes', 1]] as const) {
      db.run("INSERT INTO unit(id, course_id, name, folder, position) VALUES(?, 'c1', ?, ?, ?)", [id, name, name, position]);
    }
  }, []);

describe('a lesson outline', () => {
  const DOES_NOT_FIT = (name: string) =>
    `“${name}” does not fit any more, because the files before it leave too little of the ${FILE_LIMITS.together.toLocaleString('en-US')} characters that can go. Ask without it, or without another of the files.`;
  type OutlineAsk = Extract<Ask, { type: 'lesson-outline' }>;
  const outline = (materialIds: string[] = [], patch: Partial<OutlineAsk['input']> = {}, unitId: string | null = 'u1'): OutlineAsk => ({
    type: 'lesson-outline', unitId, materialIds,
    input: { topic: 'Osmosis in plant cells', unit: 'Transport', classMinutes: 50, days: 2, misconceptions: [], notes: '', ...patch },
  });
  const askFor = (one: OutlineAsk, jobId: string | null = null) => ask('handoff:ask', { jobId, ask: one });
  const addOutline = async (one: OutlineAsk) => (await valueOf<{ jobId: string }>('handoff:ask', { jobId: null, ask: one })).jobId;
  const materialsOf = (id: string) => (job(id).job.input as { materials: { title: string; text: string; complete: boolean }[] }).materials;
  beforeEach(addUnits);

  it('takes the text of her files along in her order, and only the beginning of a long one', async () => {
    put('m1', 'Reading.docx', 'Water moves.\n\nQuestions');
    put('m2', 'Week 1/Notes.txt', 'Cell walls.');
    put('m3', 'Book.pdf', `${'word '.repeat(3999)}Exactly so far ${long(9000)}`);
    const id = await addOutline(outline(['m3', 'm1', 'm2']));
    const [book, ...others] = materialsOf(id);
    expect(others).toEqual([
      { title: 'Reading.docx', text: 'Water moves.\n\nQuestions', complete: true },
      { title: 'Notes.txt', text: 'Cell walls.', complete: true },
    ]);
    expect(book).toMatchObject({ title: 'Book.pdf', complete: false });
    expect(book!.text).toMatch(/^word word .* word$/);
    expect(book!.text.length).toBeGreaterThan(19_900);
    expect(book!.text.length).toBeLessThanOrEqual(20_000);
    expect(atOnce).toBe(1);
    expect(job(id)).toMatchObject({ title: 'Osmosis in plant cells', unitId: 'u1', files: [], ask: outline(['m3', 'm1', 'm2']) });
    expect(job(id).job).toMatchObject({ type: 'lesson-outline', attachments: [], input: outline().input });
    const [shown] = await valueOf<HandoffInvoke['handoff:preview'][1]>('handoff:preview', { jobIds: [id] });
    expect(shown!.told.find(({ label }) => label === 'Your file “Book.pdf”')!.text).toBe(`Only the beginning of this file goes to Claude.\n\n${book!.text}`);
  });

  it('tells the form what each file was called and whether it was cut, also once it is gone', async () => {
    put('m1', 'Week 1/Notes.txt', 'Cell walls.');
    put('m2', 'Book.pdf', long(20_001));
    put('m3', 'Notes.txt', 'Water.');
    const id = await addOutline(outline(['m2', 'm1', 'm3']));
    forget('m1');
    expect(await valueOf('handoff:getAsk', { jobId: id })).toEqual({
      ask: outline(['m2', 'm1', 'm3']),
      files: [
        { materialId: 'm2', name: 'Book.pdf', complete: false },
        { materialId: 'm1', name: 'Notes.txt in Week 1', complete: true },
        { materialId: 'm3', name: 'Notes.txt', complete: true },
      ],
    });
  });

  it('needs no unit and no files', async () => {
    const id = await addOutline(outline([], { unit: '' }, null));
    expect(materialsOf(id)).toEqual([]);
    expect(await view()).toMatchObject({ outbox: [{ type: 'lesson-outline', title: 'Osmosis in plant cells', unitName: null }] });
  });

  it('gives a later file what is left of the total, and says that it is cut', async () => {
    const ids = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'];
    for (const id of ids) put(id, `${id}.txt`, long(18_000));
    const sent = materialsOf(await addOutline(outline(ids)));
    expect(sent.map(({ text, complete }) => [text.length, complete])).toEqual([...Array(5).fill([18_000, true]), [10_000, false]]);
  });

  it('sends no scrap of a file that would hardly fit, but a short file that does', async () => {
    const ids = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'];
    for (const id of ids.slice(0, 5)) put(id, `${id}.txt`, long(id === 'm5' ? 19_501 : 20_000)); // 499 are left
    put('m6', 'm6.txt', 'Water moves through the membrane. '.repeat(15).trim());
    const refused = { ok: false, message: DOES_NOT_FIT('m6.txt') };
    expect(await askFor(outline(ids))).toEqual(refused);
    texts.m6 = 'Water moves through the membrane. '.repeat(14).trim();
    expect(materialsOf(await addOutline(outline(ids))).at(-1)).toEqual({ title: 'm6.txt', text: texts.m6, complete: true });
    texts.m5 = long(19_500);
    texts.m6 = 'Water moves through the membrane. '.repeat(15).trim();
    expect(materialsOf(await addOutline(outline(ids))).at(-1)).toMatchObject({ complete: false, text: expect.stringMatching(/^Water .* (Water|moves|through|the|membrane\.)$/) });
  });

  it('looks each file up again once it was read', async () => {
    put('m1', 'Notes.txt', 'Cell walls.');
    const change = (sql: string) => vi.spyOn(files, 'textOf').mockImplementationOnce(async () => {
      vault.write((db) => db.run(sql), []);
      return { text: 'Cell walls.', complete: true };
    });
    change("UPDATE material SET path = 'Walls.txt'");
    expect(materialsOf(await addOutline(outline(['m1'])))).toMatchObject([{ title: 'Walls.txt' }]);
    const gone = { ok: false, message: '“Walls.txt” is no longer in this unit. Ask without it, or put the file back and tick it again.' };
    change("UPDATE material SET unit_id = 'u2'");
    expect(await askFor(outline(['m1']))).toEqual(gone);
    vault.write((db) => db.run("UPDATE material SET unit_id = 'u1'"), []);
    change('DELETE FROM material');
    expect(await askFor(outline(['m1']))).toEqual(gone);
  });

  it('gives files of the same name titles that tell them apart', async () => {
    const folder = long(250);
    for (const [id, name] of [
      ['m1', 'Notes.txt'], ['m2', 'Week 1/Notes.txt'], ['m3', 'Week 2/Lab/Notes.txt'], ['m4', 'Week 2/Other.txt'],
      ['m5', `${folder}1/Notes.txt`], ['m6', `${folder}2/Notes.txt`],
    ] as const) put(id, name, 'Cell walls.');
    const titles = materialsOf(await addOutline(outline(['m1', 'm2', 'm3', 'm4', 'm5', 'm6']))).map(({ title }) => title);
    expect(titles.slice(0, 4)).toEqual(['Notes.txt', 'Notes.txt in Week 1', 'Notes.txt in Week 2 › Lab', 'Other.txt']);
    expect(new Set(titles).size).toBe(6);
    for (const title of titles.slice(4)) {
      expect(title).toMatch(/^Notes\.txt in xxx/);
      expect(title.length).toBeLessThanOrEqual(255);
    }
  });

  it('says in words that hold later if the app was locked meanwhile', async () => {
    put('m1', 'Notes.txt', 'Cell walls.');
    vi.spyOn(files, 'textOf').mockImplementationOnce(async () => {
      await vault.lock();
      throw new PlainError("Teacher's Helper is locked.");
    });
    expect(await askFor(outline(['m1']))).toEqual({ ok: false, message: "Teacher's Helper was locked before this was added. Try again." });
  });

  it('refuses a file that nothing would be left for, and names it', async () => {
    const ids = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'];
    for (const id of ids) put(id, `${id}.txt`, long(20_000));
    expect(await askFor(outline(ids))).toEqual({
      ok: false,
      message: DOES_NOT_FIT('m6.txt'),
    });
    expect((await view()).outbox).toEqual([]);
    expect(materialsOf(await addOutline(outline(ids.slice(0, 5))))).toHaveLength(5);
  });

  it.each<[string, string | null | Error | undefined, string]>([
    ['was deleted since she ticked it', undefined, '“Reading.docx”: This file cannot be found.'],
    ['has no text', null, '“Reading.docx” has no text that can be read. It may be a scan or a picture, or have a password. Ask without it, or use another file.'],
  ])('says which file it was that %s, and adds nothing', async (_, text, message) => {
    put('m1', 'Notes.txt', 'Cell walls.');
    put('m2', 'Reading.docx', 'Water moves.');
    if (text === undefined) delete texts.m2;
    else texts.m2 = text;
    expect(await askFor(outline(['m1', 'm2']))).toEqual({ ok: false, message });
    expect((await view()).outbox).toEqual([]);
  });

  it('never logs the name or the place of a file that it could not read', async () => {
    put('m1', 'Secret plan.txt', Object.assign(new Error("EIO, read '/Users/x/Secret plan.txt'"), { code: 'EIO' }));
    expect(await askFor(outline(['m1']))).toEqual({ ok: false, message: '“Secret plan.txt”: This file could not be read. Try again.' });
    const logged = vi.mocked(console.error).mock.calls.flat().map((part) => (part instanceof Error ? part.stack : String(part))).join(' ');
    expect(logged).toContain('EIO');
    expect(logged).not.toMatch(/Secret|Users|Osmosis/);
  });

  it('names a file that has left the list since the request was made', async () => {
    put('m1', 'Reading.docx', 'Water moves.');
    const id = await addOutline(outline(['m1']));
    forget('m1');
    const gone = { ok: false, message: '“Reading.docx” is no longer in this unit. Ask without it, or put the file back and tick it again.' };
    expect(await askFor(outline(['m1'], { days: 3 }), id)).toEqual(gone);
    // What was read before still goes.
    expect(materialsOf(id)).toMatchObject([{ text: 'Water moves.' }]);
    await valueOf('handoff:send', { jobIds: [id] });
    vault.write((db) => markJob(db, id, 'failed', now, 'No.'), []);
    expect(await ask('handoff:askAgain', { jobId: id })).toEqual({
      ok: false, message: '“Reading.docx” is no longer in this unit, so this cannot be asked again as it was. Fill in a new request without that file.',
    });
    expect(job(id).state).toBe('failed');
  });

  it('takes files only from the unit of the request', async () => {
    put('m1', 'Reading.docx', 'Water moves.', 'u2');
    const message = '“Reading.docx” is no longer in this unit. Ask without it, or put the file back and tick it again.';
    expect(await askFor(outline(['m1']))).toEqual({ ok: false, message });
    expect(await askFor(outline(['m1'], {}, null))).toEqual({ ok: false, message });
    expect(await askFor(outline(['never']))).toEqual({
      ok: false, message: 'A file that you ticked is no longer in this unit. Ask without it, or put the file back and tick it again.',
    });
  });

  it.each([
    'a.pdf', 'a.docx', 'A.DOCX', 'a.docm', 'a.pptx', 'a.pptm', 'a.ppsx', 'a.txt', 'a.md', 'a.csv', 'a.html', 'a.htm', 'a.b.pdf',
    'a.doc', 'a.ppt', 'a.rtf', 'a.pages', 'a.key', 'a.png', 'a.mp4', 'a.zip', 'a', '.pdf', 'pdf', 'a.pdf.zip', 'a.constructor',
  ])('can have %s ticked in the form if the library reads files of this type', (name) => {
    expect(whyNoText({ name, bytes: 1000 }) === null).toBe(canRead(name));
  });

  it('refuses a name that a request cannot hold', async () => {
    const name = `${long(300)}.txt`;
    put('m1', name, 'Water moves.');
    expect(await askFor(outline(['m1']))).toEqual({ ok: false, message: `“${name}” cannot go to Claude with this name. Give it a shorter one in Finder, and try again.` });
  });

  it.each<[string, OutlineAsk]>([
    ['21 files', outline(Array.from({ length: 21 }, (_, i) => `m${i}`))],
    ['no topic', outline([], { topic: ' ' })],
    ['11 days', outline([], { days: 11 })],
  ])('refuses %s', async (_, one) => {
    expect(await askFor(one)).toEqual({ ok: false, message: 'That could not be done.' });
  });
});

describe('questions', () => {
  type QuestionAsk = Extract<Ask, { type: 'question-set' }>;
  const questions = (patch: Partial<QuestionAsk['input']> = {}): QuestionAsk => ({
    type: 'question-set', unitId: null, input: { unit: 'Transport', topic: 'Osmosis', hooks: 3, checkIns: 8, notes: 'Short ones.', ...patch },
  });
  const askFor = (one: QuestionAsk) => ask('handoff:ask', { jobId: null, ask: one });

  it('go as they were typed, under the topic, or under the unit if there is none', async () => {
    for (const [patch, title] of [[{}, 'Osmosis'], [{ topic: ' ' }, 'Transport'], [{ unit: '' }, 'Osmosis']] as const) {
      const { jobId } = await valueOf<{ jobId: string }>('handoff:ask', { jobId: null, ask: questions(patch) });
      const { input } = questions(patch);
      expect(job(jobId)).toMatchObject({ type: 'question-set', title, files: [], job: { title, input: { ...input, topic: input.topic.trim() } } });
    }
  });

  it('need a topic or a unit, and say so', async () => {
    expect(await askFor(questions({ unit: ' ', topic: '' }))).toEqual({ ok: false, message: 'Questions need a topic or the name of a unit. Fill in one of them.' });
    expect((await view()).outbox).toEqual([]);
  });

  it.each<[string, Partial<QuestionAsk['input']>]>([
    ['none of either kind', { hooks: 0, checkIns: 0 }],
    ['21 hooks', { hooks: 21 }],
    ['31 check-ins', { checkIns: 31 }],
    ['a topic that is too long', { topic: long(501) }],
  ])('refuse %s', async (_, patch) => {
    expect(await askFor(questions(patch))).toEqual({ ok: false, message: 'That could not be done.' });
  });
});

describe('slides', () => {
  type SlideAsk = Extract<Ask, { type: 'slide-deck' }>;
  const twoDays = (sampleRequests()['slide-deck']!.jobs[0]!.input as { outline: LessonOutline }).outline;
  const slides = (patch: Partial<SlideAsk> = {}): SlideAsk => ({
    type: 'slide-deck', unitId: null, outlineId: 'o1', day: null, maxSlides: null, notes: '', ...patch,
  });
  const askFor = (one: SlideAsk, jobId: string | null = null) => ask('handoff:ask', { jobId, ask: one });
  const addSlides = async (one: SlideAsk) => (await valueOf<{ jobId: string }>('handoff:ask', { jobId: null, ask: one })).jobId;
  const save = (content: LessonOutline, id = 'o1') => vault.write((db) => db.run(
    `INSERT INTO lesson_outline(id, title, content, created_at, updated_at) VALUES(?1, ?2, ?3, 'then', 'now')
     ON CONFLICT(id) DO UPDATE SET title = ?2, content = ?3`, [id, content.title, JSON.stringify(content)],
  ), []);
  const forget = () => vault.write((db) => db.run("DELETE FROM lesson_outline WHERE id = 'o1'"), []);

  beforeEach(() => save(twoDays));

  it('are made from the outline as it is saved, and a later edit of it changes nothing', async () => {
    const id = await addSlides(slides({ day: 2, maxSlides: 12, notes: 'Few words.' }));
    save({ ...twoDays, title: 'Changed since' });
    const input = { outline: twoDays, day: 2, maxSlides: 12, notes: 'Few words.' };
    expect(job(id)).toMatchObject({ type: 'slide-deck', title: `${twoDays.title}, day 2`, files: [], job: { type: 'slide-deck', input } });
    expect(job(id).job.input).toEqual(input);
    const [shown] = await valueOf<HandoffInvoke['handoff:preview'][1]>('handoff:preview', { jobIds: [id] });
    expect(shown!.told).toContainEqual({ label: 'Lesson outline', text: twoDays.title });
    expect(shown!.told.slice(-3)).toEqual([
      { label: 'Slides for', text: 'day 2' }, { label: 'Most slides', text: '12' }, { label: 'Anything else', text: 'Few words.' },
    ]);
  });

  it('take the outline as it is then when the request is changed', async () => {
    const id = await addSlides(slides());
    expect(job(id).title).toBe(twoDays.title);
    save({ ...twoDays, title: 'Changed since' });
    expect(await askFor(slides({ maxSlides: 10 }), id)).toMatchObject({ ok: true });
    expect(job(id)).toMatchObject({ title: 'Changed since', job: { input: { outline: { title: 'Changed since' }, day: null, maxSlides: 10 } } });
  });

  it('are not for a day that the outline does not have', async () => {
    const message = (days: string) => ({ ok: false, message: `That outline has ${days}. Choose the day again.` });
    expect(await askFor(slides({ day: 3 }))).toEqual(message('2 days'));
    save({ ...twoDays, days: twoDays.days.slice(0, 1) });
    expect(await askFor(slides({ day: 2 }))).toEqual(message('1 day'));
    expect((await view()).outbox).toEqual([]);
  });

  it('say that the outline is gone, and keep what was asked before', async () => {
    const id = await addSlides(slides());
    forget();
    const gone = { ok: false, message: 'That outline is no longer there. Choose another one.' };
    expect(await askFor(slides())).toEqual(gone);
    expect(await askFor(slides({ maxSlides: 5 }), id)).toEqual(gone);
    expect(job(id).job.input).toEqual({ outline: twoDays, day: null, maxSlides: null, notes: '' });
  });

  it('say why they cannot be asked for again as they were', async () => {
    const id = await addSlides(slides({ day: 2 }));
    await valueOf('handoff:send', { jobIds: [id] });
    vault.write((db) => markJob(db, id, 'failed', now, 'No.'), []);
    const so = 'so this cannot be asked again as it was. Fill in a new request.';
    save({ ...twoDays, days: twoDays.days.slice(0, 1) });
    expect(await ask('handoff:askAgain', { jobId: id })).toEqual({ ok: false, message: `The outline now has 1 day, ${so}` });
    forget();
    expect(await ask('handoff:askAgain', { jobId: id })).toEqual({ ok: false, message: `The outline is no longer there, ${so}` });
    expect(job(id).state).toBe('failed');
  });
});

describe('the topics for an outline', () => {
  const outline = (...misconceptions: string[]): Ask => ({
    type: 'lesson-outline', unitId: null, materialIds: [],
    input: { topic: 'Osmosis', unit: '', classMinutes: 50, days: 1, misconceptions, notes: '' },
  });
  const askFor = (one: Ask, jobId: string | null = null) => ask('handoff:ask', { jobId, ask: one });
  const learn = (...topics: string[]) => vault.write((db) => topics.forEach((topic) =>
    db.run("INSERT INTO comment(id, kind, topic, text, created_at) VALUES(?1, 'misconception', ?1, 'Its text.', '')", [topic])), []);
  const unlearn = (topic: string) => vault.write((db) => db.run('DELETE FROM comment WHERE topic = ?', [topic]), []);
  const GONE = { ok: false, message: '“Cells burst” is no longer in your comment bank. Take off its tick, and try again.' };

  it('are those of the bank, and go as the words she ticked', async () => {
    learn('Cells burst', 'Water pulls');
    expect(await valueOf('handoff:topicLabels', { unitId: null })).toEqual(['Cells burst', 'Water pulls']);
    const id = await add(outline('Water pulls', 'Cells burst'));
    expect(job(id).job.input).toMatchObject({ misconceptions: ['Water pulls', 'Cells burst'] });
    expect(JSON.stringify(job(id).job)).not.toContain('Its text.');
  });

  it('are no free text, and not one that she has deleted', async () => {
    expect(await askFor(outline('Cells burst'))).toEqual(GONE);
    learn('Cells burst');
    unlearn('Cells burst');
    expect(await valueOf('handoff:topicLabels', { unitId: null })).toEqual([]);
    expect(await askFor(outline('Cells burst'))).toEqual(GONE);
    expect((await view()).outbox).toEqual([]);
  });

  it('stay in the request that had them, and do not get into another one', async () => {
    learn('Cells burst');
    const [id, other] = [await add(outline('Cells burst')), await add(outline())];
    unlearn('Cells burst');
    expect(await askFor(outline('Cells burst'), id)).toMatchObject({ ok: true });
    expect(await askFor(outline('Cells burst'), other)).toEqual(GONE);
    await valueOf('handoff:send', { jobIds: [id] });
    const { jobId } = await valueOf<{ jobId: string }>('handoff:askAgain', { jobId: id });
    expect(job(jobId).job.input).toMatchObject({ misconceptions: ['Cells burst'] });
  });
});

describe('a rubric', () => {
  type RubricAsk = Extract<Ask, { type: 'rubric-draft' }>;
  const DIRECTIONS = 'Build a model of a cell membrane. Show two proteins.';
  const rubric = (patch: Partial<Omit<RubricAsk, 'input'>> & { input?: Partial<RubricAsk['input']> } = {}): RubricAsk => ({
    type: 'rubric-draft', unitId: 'u1', materialId: null, sendFile: false, ...patch,
    input: { assignment: 'Cell model', directions: patch.materialId ? '' : DIRECTIONS, levelsPerCriterion: 4, totalPoints: null, notes: '', ...patch.input },
  });
  const fromFile = (materialId = 'm1', sendFile = false) => rubric({ materialId, sendFile });
  const askFor = (one: RubricAsk, jobId: string | null = null) => ask('handoff:ask', { jobId, ask: one });
  const addRubric = async (one: RubricAsk) => (await valueOf<{ jobId: string }>('handoff:ask', { jobId: null, ask: one })).jobId;
  const directionsOf = (id: string) => (job(id).job.input as { directions: string }).directions;
  /** Puts a file into the unit and on the disk. */
  const putFile = (id: string, name: string, text: string | null | Error) => {
    put(id, name, text);
    paths[id] = join(root, `${id} on the disk`);
    writeFileSync(paths[id], `The bytes of ${id}`);
  };
  const toldOf = async (id: string) => (await valueOf<HandoffInvoke['handoff:preview'][1]>('handoff:preview', { jobIds: [id] }))[0]!;

  beforeEach(addUnits);

  it('is made from the directions that she pasted', async () => {
    const id = await addRubric(rubric());
    expect(job(id)).toMatchObject({
      type: 'rubric-draft', title: 'Cell model', unitId: 'u1', files: [], job: { attachments: [], input: rubric().input },
    });
    expect(await valueOf('handoff:getAsk', { jobId: id })).toEqual({ ask: rubric(), files: [] });
    expect((await toldOf(id)).told).toContainEqual({ label: 'Directions', text: DIRECTIONS });
  });

  it('needs directions, and says so', async () => {
    expect(await askFor(rubric({ input: { directions: ' \n' } }))).toEqual({
      ok: false, message: 'A rubric needs the directions. Paste them, or choose the file that has them.',
    });
    expect((await view()).outbox).toEqual([]);
  });

  it('has the text of a Word file, all of it, and no file to go along', async () => {
    const text = `Build a model. ${long(DIRECTIONS_FILE.characters - 15)}`;
    putFile('m1', 'Week 1/Directions.docx', text);
    const id = await addRubric(fromFile());
    expect(directionsOf(id)).toBe(text);
    expect(job(id)).toMatchObject({ files: [], job: { attachments: [] } });
    const shown = await toldOf(id);
    expect(shown.told).toContainEqual({ label: 'Directions, from your file “Directions.docx”', text });
    expect(shown.files).toEqual([]);
    expect(await valueOf('handoff:getAsk', { jobId: id })).toEqual({
      ask: fromFile(), files: [{ materialId: 'm1', name: 'Directions.docx', complete: true }],
    });
  });

  it.each<[string, string | null, string]>([
    ['a scan', null, 'The app cannot read any text in it: it may be a scan or a picture, or have a password.'],
    ['a file with more text than fits', long(DIRECTIONS_FILE.characters + 1), 'It has more than 50,000 characters.'],
  ])('has %s as a file of the request, and says why', async (_, text, why) => {
    putFile('m1', 'Directions: two.pdf', text);
    const id = await addRubric(fromFile());
    expect(directionsOf(id)).toBe('');
    // Finder shows “:” as “/”, and a request can hold neither.
    expect(job(id)).toMatchObject({ files: [{ name: 'Directions- two.pdf', materialId: 'm1' }], job: { attachments: ['files/Directions- two.pdf'] } });
    const shown = await toldOf(id);
    expect(shown.told).toContainEqual({ label: 'Directions', text: `In your file “Directions/ two.pdf”, which goes along as it is. ${why}` });
    expect(shown.files).toEqual(['Directions- two.pdf']);
    expect(await valueOf('handoff:getAsk', { jobId: id })).toMatchObject({ files: [{ materialId: 'm1', name: 'Directions/ two.pdf' }] });

    await valueOf('handoff:send', { jobIds: [id] });
    const [batch] = readdirSync(join(handoffDir, 'requests'));
    expect(readFileSync(join(handoffDir, 'requests', batch!, 'files', 'Directions- two.pdf'), 'utf8')).toBe('The bytes of m1');
  });

  it('has both the text and the file if she wants that', async () => {
    putFile('m1', 'Directions.docx', DIRECTIONS);
    const id = await addRubric(fromFile('m1', true));
    expect(directionsOf(id)).toBe(DIRECTIONS);
    expect(job(id)).toMatchObject({ files: [{ name: 'Directions.docx', materialId: 'm1' }], job: { attachments: ['files/Directions.docx'] } });
  });

  it('takes files of up to 20 MB along, and refuses a bigger one in words for each reason', async () => {
    expect(MAX_ATTACHMENT_BYTES).toBe(DIRECTIONS_FILE.megabytes * 1024 * 1024);
    putFile('m1', 'Scan.pdf', null);
    sizes.m1 = MAX_ATTACHMENT_BYTES;
    await addRubric(fromFile());
    sizes.m1 = 21 * 1024 * 1024;
    const refused = (message: string) => ({ ok: false, message });
    expect(await askFor(fromFile())).toEqual(refused(
      '“Scan.pdf” has no text that can be read, so the file itself would have to go, and it is larger than 20 MB. Use a smaller file, or paste the directions.',
    ));
    texts.m1 = long(50_001);
    expect(await askFor(fromFile('m1', true))).toEqual(refused(
      '“Scan.pdf” has more than 50,000 characters, so the file itself would have to go, and it is larger than 20 MB. Use a smaller file, or paste the directions.',
    ));
    texts.m1 = DIRECTIONS;
    expect(await askFor(fromFile('m1', true))).toEqual(refused(
      '“Scan.pdf” is larger than 20 MB, so the file itself cannot go. Take off the tick at “Send the file itself too”, or use a smaller file.',
    ));
    expect(await askFor(fromFile())).toMatchObject({ ok: true });
    sizes.m1 = 0;
    texts.m1 = null;
    expect(await askFor(fromFile())).toEqual(refused('“Scan.pdf” is empty. Use another file, or paste the directions.'));
  });

  it('names a file that is gone, or that cannot be read or sent just now', async () => {
    putFile('m1', 'Directions.pdf', null);
    const { m1 } = paths;
    delete paths.m1;
    expect(await askFor(fromFile())).toEqual({ ok: false, message: '“Directions.pdf”: That file is no longer in this unit.' });
    paths.m1 = m1!;
    texts.m1 = new PlainError('This file is still being read. Try again in a minute.');
    expect(await askFor(fromFile())).toEqual({ ok: false, message: '“Directions.pdf”: This file is still being read. Try again in a minute.' });
    texts.m1 = Object.assign(new Error("EIO, read '/Users/x/Directions.pdf'"), { code: 'EIO' });
    vi.mocked(console.error).mockClear();
    expect(await askFor(fromFile())).toEqual({ ok: false, message: '“Directions.pdf”: This file could not be read. Try again.' });
    expect(vi.mocked(console.error).mock.calls).toEqual([['A teaching file could not be read:', 'EIO']]);
    const gone = (name: string) => ({ ok: false, message: `${name} is no longer in this unit. Choose another file, or put this one back and choose it again.` });
    expect(await askFor(rubric({ materialId: 'm1', unitId: 'u2' }))).toEqual(gone('“Directions.pdf”'));
    expect(await askFor(fromFile('never'))).toEqual(gone('The file that you chose'));
    expect((await view()).outbox).toEqual([]);
  });

  it('looks the file up again once it was read', async () => {
    putFile('m1', 'Directions.pdf', null);
    const change = (sql: string) => vi.spyOn(files, 'textOf').mockImplementationOnce(async () => {
      vault.write((db) => db.run(sql), []);
      return null;
    });
    change("UPDATE material SET path = 'Renamed.pdf'");
    expect(job(await addRubric(fromFile())).files).toEqual([{ name: 'Renamed.pdf', materialId: 'm1' }]);
    change('DELETE FROM material');
    expect(await askFor(fromFile())).toEqual({
      ok: false, message: '“Renamed.pdf” is no longer in this unit. Choose another file, or put this one back and choose it again.',
    });
  });

  describe('with a file that goes as it is', () => {
    const CHANGED = {
      ok: false,
      message: '“Scan.pdf” has changed since you added this request. Look at the file, then choose Change at the request, and Save the change.',
    };
    const send = (...jobIds: string[]) => ask('handoff:send', { jobIds });
    const requests = () => (existsSync(join(handoffDir, 'requests')) ? readdirSync(join(handoffDir, 'requests')) : []);
    const sentFile = () => readFileSync(join(handoffDir, 'requests', requests()[0]!, 'files', 'Scan.pdf'), 'utf8');
    /** As if she had saved it again a minute later, in as many bytes unless said otherwise. */
    const revise = (bytes = 'The bytes of M1') => {
      writeFileSync(paths.m1!, bytes);
      utimesSync(paths.m1!, new Date(2027, 0, 6, 10), new Date(2027, 0, 6, 10));
    };

    it('is sent if that is as it was, and no window gets to know what is compared', async () => {
      putFile('m1', 'Scan.pdf', null);
      const id = await addRubric(fromFile());
      expect(await valueOf('handoff:getAsk', { jobId: id })).toEqual({ ask: fromFile(), files: [{ materialId: 'm1', name: 'Scan.pdf', complete: true }] });
      expect(await send(id)).toMatchObject({ ok: true });
      expect(sentFile()).toBe('The bytes of m1');
    });

    it.each<[string, string | null, boolean]>([
      ['a scan', null, false],
      ['one whose text goes too', DIRECTIONS, true],
    ])('is not sent once it has changed, nor anything with it, until she has saved it again: %s', async (_, text, too) => {
      putFile('m1', 'Scan.pdf', text);
      const [id, other] = [await addRubric(fromFile('m1', too)), await addRubric(rubric())];
      revise();
      expect(await send(other, id)).toEqual(CHANGED);
      expect(requests()).toEqual([]);
      expect((await view()).outbox).toMatchObject([{ id, reason: CHANGED.message }, { id: other, reason: '' }]);
      expect(await askFor(fromFile('m1', too), id)).toMatchObject({ ok: true });
      expect((await view()).outbox).toMatchObject([{ id, reason: '' }, { id: other }]);
      expect(await send(other, id)).toMatchObject({ ok: true });
      expect(sentFile()).toBe('The bytes of M1');
    });

    it('is not sent once it has grown past 20 MB, and cannot be saved again so', async () => {
      putFile('m1', 'Scan.pdf', null);
      const id = await addRubric(fromFile());
      sizes.m1 = 21 * 1024 * 1024; // with the time it had
      expect(await send(id)).toEqual(CHANGED);
      expect(await askFor(fromFile(), id)).toMatchObject({ ok: false, message: expect.stringMatching(/^“Scan\.pdf” .* larger than 20 MB/) });
      expect(requests()).toEqual([]);
    });

    it('is named if it is gone', async () => {
      putFile('m1', 'Scan.pdf', null);
      const id = await addRubric(fromFile());
      delete paths.m1;
      const message = '“Scan.pdf”: That file is no longer in this unit.';
      expect(await send(id)).toEqual({ ok: false, message });
      expect((await view()).outbox).toMatchObject([{ id, reason: message }]);
      expect(requests()).toEqual([]);
    });

    it('does not matter if it went as text only, which goes as she saw it', async () => {
      putFile('m1', 'Scan.pdf', DIRECTIONS);
      const id = await addRubric(fromFile());
      revise();
      expect(await send(id)).toMatchObject({ ok: true });
    });
  });

  it('keeps the name of a file that went as text, for when it is gone', async () => {
    putFile('m1', 'Directions.docx', DIRECTIONS);
    const id = await addRubric(fromFile());
    forget('m1');
    expect(await valueOf('handoff:getAsk', { jobId: id })).toMatchObject({ files: [{ name: 'Directions.docx' }] });
    await valueOf('handoff:send', { jobIds: [id] });
    vault.write((db) => markJob(db, id, 'failed', now, 'No.'), []);
    expect(await ask('handoff:askAgain', { jobId: id })).toEqual({
      ok: false, message: '“Directions.docx” is no longer in this unit, so this cannot be asked again as it was. Fill in a new request without that file.',
    });
    expect(job(id).state).toBe('failed');
  });

  it.each<[string, RubricAsk]>([
    ['pasted directions beside a file', rubric({ materialId: 'm1', input: { directions: DIRECTIONS } })],
    ['to send a file that there is not', rubric({ sendFile: true })],
    ['no name', rubric({ input: { assignment: ' ' } })],
    ['directions that are too long', rubric({ input: { directions: long(50_001) } })],
    ['one level', rubric({ input: { levelsPerCriterion: 1 } })],
    ['1,001 points', rubric({ input: { totalPoints: 1001 } })],
  ])('refuses %s', async (_, one) => {
    putFile('m1', 'Directions.docx', DIRECTIONS);
    expect(await askFor(one)).toEqual({ ok: false, message: 'That could not be done.' });
  });
});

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
      { label: 'Most to spend on one group, in dollars', text: 'not said' },
      { label: 'Anything else', text: 'not said' },
    ]);
  });

  it('shows the text of a file in full, and that it is only the beginning', () => {
    const text = `Start\n\n${long(19_000)}\n  End`;
    const input = { ...sampleRequests()['lesson-outline']!.jobs[0]!.input, materials: [{ title: 'Notes.docx', text, complete: false }] };
    const found = toldTo('lesson-outline', input).find(({ label }) => label === 'Your file “Notes.docx”')!;
    expect(found.text).toBe(`Only the beginning of this file goes to Claude.\n\n${text}`);
  });

  it('tells an outline day by day, and the day and the most slides in words', () => {
    const { input } = sampleRequests()['slide-deck']!.jobs[0]!;
    const outline = (input as { outline: LessonOutline }).outline;
    const [first] = outline.days;
    const days = [{ title: 'Day 1: Water', segments: [{ ...first!.segments[0]!, minutes: 1 }] }, { title: 'The cell', segments: first!.segments }];
    const told = toldTo('slide-deck', { ...input, outline: { ...outline, days }, day: null, maxSlides: null });
    expect(told.map(({ label }) => label).slice(-5)).toEqual(['Day 1: Water', 'Day 2: The cell', 'Slides for', 'Most slides', 'Anything else']);
    expect(told.at(-5)!.text).toContain(', 1 minute)');
    expect(told.slice(-3, -1).map(({ text }) => text)).toEqual(['all days', 'not said']);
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
