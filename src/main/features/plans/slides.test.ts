// From a draft to a file in the unit's folder, with the real library and the real hand-off.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ask, Draft } from '../../../shared/contract/handoff';
import type { LibraryView, SearchAnswer } from '../../../shared/contract/library';
import type { SlideDeck } from '../../../shared/draft-formats';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { sampleAnswer, sampleRequests } from '../../handoff/samples';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { Vault } from '../../vault/vault';
import type { FeatureContext, TeachingFiles } from '../context';
import { registerHandoff, type HandoffParts } from '../handoff';
import { addDraft, addJob, makeBatch, markJob } from '../handoff/store';
import { registerLibrary } from '../library';
import { FakeProcess } from '../library/fake-index-process';
import { missingInSlides, slidesApprover } from './slides';

const SOON = { timeout: 10_000, interval: 5 };
vi.setConfig({ testTimeout: 30_000 });

type Listener = (event: unknown, payload: unknown) => Promise<{ ok: boolean; value?: unknown; message?: string }>;
const { listeners, appEvents } = vi.hoisted(() => ({
  listeners: new Map<string, Listener>(),
  appEvents: new Map<string, () => void>(),
}));
vi.mock('electron', () => ({
  app: { isPackaged: true, on: (name: string, fn: () => void) => appEvents.set(name, fn), once: () => {}, quit: () => {} },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
  shell: {},
}));
vi.mock('../library/index-process', () => ({ forkIndexWorker: () => new FakeProcess(() => {}) }));

const now = new Date(2027, 0, 6, 9);
const [answer] = sampleAnswer('slide-deck')!.jobs;
const deck = (change: Partial<SlideDeck> = {}): SlideDeck => ({
  ...structuredClone((answer.status === 'done' ? answer.output : null) as SlideDeck),
  title: 'Osmosis',
  ...change,
});

let root: string;
let dir: string;
let unitDir: string;
let unitId: string;
let vault: Vault;
/** Runs after a file was written, before the approval goes on. */
let written: () => unknown;
const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);
const approve = (id: string) => ask('drafts:approve', { id });
const read = async (id: string) => (await ask('drafts:get', { id })).value as Draft;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  root = realpathSync(mkdtempSync(join(tmpdir(), 'th-slides-')));
  dir = join(root, 'Library');
  unitDir = join(dir, 'Biology', 'Enzymes');
  mkdirSync(unitDir, { recursive: true });
  mkdirSync(join(root, 'hand-off'));
  const paths = resolvePaths(join(root, 'user'), join(root, 'documents'));
  vault = new Vault(paths, { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  const context = {
    vault, paths, clock: { now: () => now }, onDay: () => {}, mainWindow: () => null,
    settings: { get: () => ({ libraryDir: dir, handoffDir: join(root, 'hand-off') }), onChange: () => {} },
  } as unknown as FeatureContext;
  const files = registerLibrary(context, { settleMs: 60_000 });
  written = () => {};
  const addFile: TeachingFiles['addFile'] = async (...args) => {
    const added = await files.addFile(...args);
    await written();
    return added;
  };
  registerHandoff(context, { files: { ...files, addFile } } as HandoffParts);
  await vault.create('correct horse', generateRecoveryCode());
  unitId = ((await ask('library:get')).value as LibraryView).courses[0]!.units[0]!.id;
});
afterEach(async () => {
  appEvents.get('will-quit')!();
  await vault.lock();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

let jobs = 0;
const receive = (content: unknown = deck(), unit: string | null = unitId): string =>
  vault.write((db) => {
    const job = { ...sampleRequests()['slide-deck']!.jobs[0]!, id: `slides-${++jobs}` };
    addJob(db, { ask: { type: 'slide-deck', unitId: unit } as Ask, job, files: [] }, now);
    makeBatch(db, [job.id], root, now);
    markJob(db, job.id, 'answered', now);
    return addDraft(db, { jobId: job.id, content, note: '' }, now);
  }, []);

it('makes the PowerPoint file in the unit, where the library lists it as slides and finds it by a word on a slide', async () => {
  const id = receive();
  const became = { becameId: 'Biology/Enzymes/Osmosis.pptx' };
  expect(await approve(id)).toEqual({ ok: true, value: became });
  expect(await read(id)).toMatchObject({ state: 'approved', ...became });
  expect(readdirSync(unitDir)).toEqual(['Osmosis.pptx']);
  await vi.waitFor(async () => {
    const { courses } = (await ask('library:get')).value as LibraryView;
    expect(courses[0]!.units[0]!.materials).toMatchObject([{ path: 'Osmosis.pptx', kind: 'slides' }]);
    const { hits } = (await ask('library:search', { text: 'salty dressing' })).value as SearchAnswer;
    expect(hits).toMatchObject([{ name: 'Osmosis.pptx', unitId }]);
  }, SOON);
});

it('names no author in the file, and keeps the answers off the slides', async () => {
  await approve(receive());
  const parts = unzipSync(readFileSync(join(unitDir, 'Osmosis.pptx')));
  const core = strFromU8(parts['docProps/core.xml']!);
  expect(core).toContain('<dc:title>Osmosis</dc:title>');
  expect(core).not.toMatch(/creator|lastModifiedBy/);
  expect(strFromU8(parts['ppt/slides/slide2.xml']!)).not.toContain('came out of the cells');
  expect(strFromU8(parts['ppt/notesSlides/notesSlide2.xml']!)).toContain('came out of the cells');
});

it('makes one file, however often she presses', async () => {
  const id = receive();
  const all = await Promise.all([approve(id), approve(id)]);
  expect(all).toEqual([expect.objectContaining({ ok: true }), { ok: false, message: 'You have approved this draft already.' }]);
  expect(readdirSync(unitDir)).toEqual(['Osmosis.pptx']);
});

it('gives a second deck of the same name a number', async () => {
  await approve(receive());
  expect(await approve(receive())).toEqual({ ok: true, value: { becameId: 'Biology/Enzymes/Osmosis (2).pptx' } });
  expect(readdirSync(unitDir).sort()).toEqual(['Osmosis (2).pptx', 'Osmosis.pptx']);
});

it('makes a name for the file out of any title', async () => {
  const given = await approve(receive(deck({ title: 'Osmosis: in/out?' })));
  expect(given).toEqual({ ok: true, value: { becameId: 'Biology/Enzymes/Osmosis inout.pptx' } });
});

it('asks for a unit, and writes nothing without one', async () => {
  const id = receive(deck(), null);
  expect(await approve(id)).toEqual({ ok: false, message: 'Choose a unit for these slides first. The PowerPoint file goes into its folder.' });
  expect(await read(id)).toMatchObject({ state: 'waiting', becameId: null });
  expect(readdirSync(unitDir)).toEqual([]);
});

it('says that the library folder is gone, keeps the draft, and can approve it once the folder is back', async () => {
  const id = receive();
  renameSync(dir, `${dir} away`);
  expect(await approve(id)).toEqual({ ok: false, message: expect.stringContaining('Your library folder cannot be opened.') as string });
  expect(await read(id)).toMatchObject({ state: 'waiting' });
  expect(existsSync(dir)).toBe(false);
  renameSync(`${dir} away`, dir);
  expect(await approve(id)).toMatchObject({ ok: true });
});

describe('when the draft cannot be approved after the file was written', () => {
  const mine = () => writeFileSync(join(unitDir, 'mine.pptx'), 'x');

  it('takes only that file away when she changed the draft meanwhile', async () => {
    mine();
    const id = receive();
    written = () => ask('drafts:save', { id, content: deck({ title: 'Water' }), leftOut: [] });
    expect(await approve(id)).toMatchObject({ ok: false, message: expect.stringContaining('changed') as string });
    expect(readdirSync(unitDir)).toEqual(['mine.pptx']);
    expect(await read(id)).toMatchObject({ state: 'waiting', content: { title: 'Water' } });
  });

  it('takes it away though the app is locked', async () => {
    mine();
    const id = receive();
    written = () => vault.lock();
    expect(await approve(id)).toMatchObject({ ok: false });
    expect(vault.state()).toBe('locked');
    expect(readdirSync(unitDir)).toEqual(['mine.pptx']);
  });

  it('is content with a file that is gone already', async () => {
    const path = join(unitDir, 'gone.pptx');
    await expect(slidesApprover({} as HandoffParts).takeBack!({ path })).resolves.toBeUndefined();
  });
});

describe('what is missing', () => {
  const withSlide = (change: object) => {
    const content = deck();
    content.slides[3] = { ...content.slides[3]!, ...change };
    return content;
  };
  const withTable = (columns: string[], rows: string[][]) => withSlide({ tables: [{ columns, rows }] });
  const long = 'x'.repeat(3001);

  it('is nothing in a deck that fits', () => {
    expect(missingInSlides(deck())).toBeNull();
  });

  it.each<[string, unknown]>([
    ['The deck needs a title.', deck({ title: ' ' })],
    ['The deck needs at least one slide.', deck({ slides: [] })],
    ['The deck has too many slides. There can be 40 at most.', deck({ slides: Array(41).fill(deck().slides[0]) as SlideDeck['slides'] })],
    ['Slide 4 needs a title.', withSlide({ title: '' })],
    ['Slide 4 has a title that is too long.', withSlide({ title: long })],
    ['Slide 4 has too many lines of text. There can be 6 at most.', withSlide({ bullets: Array(7).fill('a') })],
    ['Slide 4, line 2 has text that is too long.', withSlide({ bullets: ['a', long] })],
    ['Slide 4 has an answer that is too long.', withSlide({ answer: long })],
    ['Slide 4 has text in its notes that is too long.', withSlide({ notes: long })],
    ['Slide 4 has a picture idea that is too long.', withSlide({ pictureIdea: long })],
    ['Slide 4, column 2 needs a heading.', withTable(['a', ''], [['1', '2']])],
    ['Slide 4, row 1 has text in a cell that is too long.', withTable(['a', 'b'], [['1', long]])],
    ['Something in these slides is missing or too long.', withTable(['a', 'b'], [['1']])],
    ['Something in these slides is missing or too long.', null],
    ['Something in these slides is missing or too long.', withSlide({ extra: 1 })],
  ])('says: %s', (sentence, content) => {
    expect(missingInSlides(content)).toBe(sentence);
  });

  it('is said when she approves, and nothing is written', async () => {
    const id = receive(withSlide({ title: '' }));
    expect(await approve(id)).toEqual({ ok: false, message: 'Slide 4 needs a title.' });
    expect(readdirSync(unitDir)).toEqual([]);
  });
});
