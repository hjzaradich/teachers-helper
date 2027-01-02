import { execFileSync } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LibraryView, SearchAnswer } from '../../../shared/contract/library';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { addTask, listTasks } from '../../repos/tasks';
import { Vault } from '../../vault/vault';
import { PlainError } from '../../plain-error';
import type { FeatureContext, TeachingFiles } from '../context';
import { registerLibrary } from '.';
import { FakeProcess } from './fake-index-process';
import { saveCourse, saveUnit } from './library';
import { LibraryFolder } from './library-folder';

// Ends as soon as it is so. A busy machine can take seconds for what is a moment elsewhere.
const SOON = { timeout: 10_000, interval: 5 };
vi.setConfig({ testTimeout: 30_000 });

type Listener = (event: unknown, payload: unknown) => Promise<{ ok: boolean; value?: unknown; message?: string }>;
const { listeners, appEvents, shown, opened, previewed, quits, system, workers } = vi.hoisted(() => ({
  listeners: new Map<string, Listener>(),
  appEvents: new Map<string, (event?: unknown) => void>(),
  shown: [] as string[],
  opened: [] as string[],
  previewed: [] as string[],
  quits: [] as string[],
  workers: [] as FakeProcess[],
  system: { isMac: true, busy: false, dies: false, openError: '', copying: null as (() => Promise<void>) | null, reading: null as ((path: string) => unknown) | null, listing: null as ((path: string) => unknown) | null },
}));

vi.mock('../../platform', () => ({
  isWindows: false,
  get isMac() {
    return system.isMac;
  },
}));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof fsp>();
  const copyFile: typeof real.copyFile = async (...args) => {
    await system.copying?.();
    return real.copyFile(...args);
  };
  const open: typeof real.open = async (...args) => {
    await system.reading?.(String(args[0]));
    return real.open(...args);
  };
  const readdir = async (...args: unknown[]) => {
    await system.listing?.(String(args[0]));
    return (real.readdir as (...a: unknown[]) => unknown)(...args);
  };
  return { ...real, copyFile, open, readdir };
});

vi.mock('./index-process', () => ({
  forkIndexWorker: () => {
    const worker = new FakeProcess((message, self) => {
      if (system.dies) setImmediate(() => self.exit());
      return system.busy && message.do === 'search' ? 'hold' : undefined;
    });
    workers.push(worker);
    return worker;
  },
}));

vi.mock('electron', () => ({
  app: { isPackaged: true, on: (name: string, fn: () => void) => appEvents.set(name, fn), once: () => {}, quit: () => quits.push('quit') },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
  shell: {
    showItemInFolder: (path: string) => shown.push(path),
    openPath: async (path: string) => {
      opened.push(path);
      return system.openError;
    },
  },
}));

let root: string;
let dir: string;
let vault: Vault;
let files: TeachingFiles;
let changed: string[][];
let onDay: (today: string) => void;
const mainWindow = { previewFile: (path: string) => previewed.push(path) };
const focus = (window: object) => (appEvents.get('browser-window-focus') as (event: unknown, window: object) => void)({}, window);

const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);
const get = async () => (await ask('library:get')).value as LibraryView;
const idOf = async (channel: string, payload: unknown) => ((await ask(channel, payload)).value as { id: string }).id;
const put = (path: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), 'x');
};

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const calls of [shown, opened, previewed, quits, workers]) calls.length = 0;
  Object.assign(system, { isMac: true, busy: false, dies: false, openError: '', copying: null, reading: null, listing: null });
  root = realpathSync(mkdtempSync(join(tmpdir(), 'th-library-handlers-')));
  dir = join(root, 'Library');
  mkdirSync(dir);
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), {
    kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 },
  });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  await vault.create('correct horse', generateRecoveryCode());
  changed = [];
  vault.on('changed', (tables) => changed.push(tables));
  files = registerLibrary({
    vault,
    paths: resolvePaths(join(root, 'user'), join(root, 'documents')),
    settings: { get: () => ({ libraryDir: dir }) },
    onDay: (fn: typeof onDay) => (onDay = fn),
    mainWindow: () => mainWindow,
  } as unknown as FeatureContext, { settleMs: 60_000 }); // nothing here may pass because of the watch
});
afterEach(async () => {
  appEvents.get('will-quit')!();
  await vault.lock();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

it('adds a course and a unit, and makes their folders', async () => {
  const courseId = await idOf('library:addCourse', { name: ' AP Biology ' });
  const unitId = await idOf('library:addUnit', { courseId, name: 'Unit 3: Enzymes' });
  expect(existsSync(join(dir, 'AP Biology', 'Unit 3 Enzymes'))).toBe(true);
  await ask('library:rescan');
  expect(await get()).toEqual({
    available: true,
    looseFiles: 0,
    courses: [
      {
        id: courseId,
        name: 'AP Biology',
        units: [{ id: unitId, courseId, name: 'Unit 3: Enzymes', missing: false, materials: [] }],
      },
    ],
  });
});

it('lists files with their names and kinds, in the order Finder has', async () => {
  for (const name of ['Lab 10.docx', 'Lab 2.docx', 'old/Quiz.pdf']) put(`Biology/Enzymes/${name}`);
  const [{ materials }] = (await get()).courses[0].units;
  expect(materials).toMatchObject([
    { name: 'Lab 2.docx', path: 'Lab 2.docx', kind: 'lab', bytes: 1 },
    { name: 'Lab 10.docx', path: 'Lab 10.docx', kind: 'lab' },
    { name: 'Quiz.pdf', path: 'old/Quiz.pdf', kind: 'quiz' },
  ]);
});

it('refuses a name that gives a folder there is already, and an empty one', async () => {
  const courseId = await idOf('library:addCourse', { name: 'Biology' });
  const taken = { ok: false, message: 'There is already a folder with that name.' };
  expect(await ask('library:addCourse', { name: 'biology?' })).toEqual(taken);
  await ask('library:addUnit', { courseId, name: 'Enzymes' });
  expect(await ask('library:addUnit', { courseId, name: 'Enzymes:' })).toEqual(taken);
  expect(await ask('library:addCourse', { name: ' ../ ' })).toMatchObject({ ok: false, message: /letters/ });
  expect(await ask('library:addUnit', { courseId: 'no', name: 'Cells' })).toMatchObject({ ok: false, message: /course/ });
});

it('makes nothing while the library folder, or the one of the course, is missing', async () => {
  const courseId = await idOf('library:addCourse', { name: 'Biology' });
  await ask('library:addUnit', { courseId, name: 'Enzymes' });
  await ask('library:rescan');
  rmSync(join(dir, 'Biology'), { recursive: true });
  expect(await ask('library:addUnit', { courseId, name: 'Cells' })).toMatchObject({ ok: false, message: /folder for this course/ });
  rmSync(dir, { recursive: true });
  const before = (await get()).courses;
  for (const [channel, payload] of [
    ['library:addCourse', { name: 'Art' }],
    ['library:addUnit', { courseId, name: 'Cells' }],
    ['library:rescan', undefined],
  ] as const) {
    expect(await ask(channel, payload), channel).toMatchObject({ ok: false, message: /library folder/ });
  }
  expect(existsSync(dir)).toBe(false);
  expect(await get()).toMatchObject({ available: false, courses: before });
});

it('gives a unit added again after its folder went its old id', async () => {
  const courseId = await idOf('library:addCourse', { name: 'Biology' });
  const unitId = await idOf('library:addUnit', { courseId, name: 'Enzymes' });
  rmSync(join(dir, 'Biology'), { recursive: true });
  await ask('library:rescan');
  expect((await get()).courses[0].units[0].missing).toBe(true);
  expect(await idOf('library:addCourse', { name: 'Biology' })).toBe(courseId);
  expect(await idOf('library:addUnit', { courseId, name: 'Enzymes' })).toBe(unitId);
  expect((await get()).courses[0].units).toMatchObject([{ id: unitId, missing: false }]);
});

it('forgets a unit only if its folder is really gone, and keeps its tasks', async () => {
  put('Biology/Enzymes/notes.pdf');
  put('Biology/Cells/notes.pdf');
  const id = (await get()).courses[0].units.find((u) => u.name === 'Enzymes')!.id;
  vault.write((db) => addTask(db, { title: 'Copy notes', link: { kind: 'unit', id } }, new Date()), ['task']);
  expect(await ask('library:forgetUnit', { id })).toMatchObject({ ok: false, message: /is there/ });

  rmSync(join(dir, 'Biology', 'Enzymes'), { recursive: true });
  const away = `${dir} away`;
  renameSync(dir, away);
  expect(await ask('library:forgetUnit', { id })).toMatchObject({ ok: false, message: /library folder/ });
  renameSync(away, dir);

  changed = [];
  expect(await ask('library:forgetUnit', { id })).toMatchObject({ ok: true });
  expect(changed[0]).toEqual(expect.arrayContaining(['unit', 'task', 'lab']));
  expect((await get()).courses[0].units.map((u) => u.name)).toEqual(['Cells']);
  expect(vault.read(listTasks)).toMatchObject([{ title: 'Copy notes', link: null }]);
  expect(await ask('library:forgetUnit', { id })).toMatchObject({ ok: true });
});

it('removes a course with no folder once its last unit is forgotten', async () => {
  put('Biology/Enzymes/notes.pdf');
  const id = (await get()).courses[0].units[0].id;
  rmSync(join(dir, 'Biology'), { recursive: true });
  expect(await ask('library:forgetUnit', { id })).toMatchObject({ ok: true });
  await vi.waitFor(async () => expect((await get()).courses).toEqual([]), SOON);
});

it('shows the folder of a unit, spelled as the disk has it', async () => {
  put('Biology/Ge\u0301ne\u0301tique/a.pdf');
  const unitId = (await get()).courses[0].units[0].id;
  expect(await ask('library:reveal', { unitId })).toMatchObject({ ok: true });
  expect(shown).toEqual([join(dir, 'Biology', 'Ge\u0301ne\u0301tique')]);
  rmSync(join(dir, 'Biology'), { recursive: true });
  expect(await ask('library:reveal', { unitId })).toMatchObject({ ok: false, message: /cannot be found/ });
});

it('shows the library folder', async () => {
  expect(await ask('library:reveal', { library: true })).toMatchObject({ ok: true });
  expect(shown).toEqual([dir]);
  rmSync(dir, { recursive: true });
  expect(await ask('library:reveal', { library: true })).toMatchObject({ ok: false, message: /cannot be opened.*Files and Folders/ });
});

it('names the folders a file is in as Finder does', async () => {
  put('Biology/Enzymes/Week 1:2/old/a.pdf');
  put('Biology/Enzymes/b.pdf');
  expect((await get()).courses[0].units[0].materials).toMatchObject([
    { path: 'b.pdf', folders: [] },
    { path: 'Week 1:2/old/a.pdf', folders: ['Week 1/2', 'old'] },
  ]);
});

it('looks again at a new day, when the main window gets focus, and after another folder is chosen', async () => {
  await get();
  put('Biology/Enzymes/notes.pdf');
  onDay('2027-01-04');
  await vi.waitFor(async () => expect((await get()).courses).toHaveLength(1), SOON);
  put('Art/Color/a.pdf');
  focus(mainWindow);
  await vi.waitFor(async () => expect((await get()).courses).toHaveLength(2), SOON);
  dir = join(root, 'Other');
  put('Chemistry/Atoms/atoms.pdf');
  expect((await get()).courses.map((c) => [c.name, c.units[0].missing])).toEqual([
    ['Biology', true], ['Art', true], ['Chemistry', false],
  ]);
});

it('does not look when another window, such as the capture box, gets the focus', () => {
  const looks = vi.spyOn(LibraryFolder.prototype, 'rescanSoon');
  focus({});
  expect(looks).not.toHaveBeenCalled();
});

/** A unit with one file, and a folder outside the library to add from. */
async function withFile(name = 'notes.pdf') {
  put(`Biology/Enzymes/${name}`);
  await ask('library:rescan');
  const unit = (await get()).courses[0].units[0];
  const desktop = join(root, 'Desktop');
  mkdirSync(desktop, { recursive: true });
  const source = (file: string) => {
    writeFileSync(join(desktop, file), 'new');
    return join(desktop, file);
  };
  return { unitId: unit.id, materialId: unit.materials[0].id, unitDir: join(dir, 'Biology', 'Enzymes'), source };
}
const namesNow = async () => (await get()).courses[0].units[0].materials.map((m) => m.name);

it('adds files, and lists them without waiting for the watch', async () => {
  const { unitId, source } = await withFile();
  expect(await ask('library:addFiles', { unitId, paths: [source('Quiz.pdf'), join(root, 'gone.pdf')] })).toEqual({
    ok: true,
    value: { added: 1, refused: ['gone.pdf'] },
  });
  await vi.waitFor(async () => expect(await namesNow()).toEqual(['notes.pdf', 'Quiz.pdf']), SOON);
});

it('adds nothing to a unit that is gone or missing, or while the library is', async () => {
  const { unitId, unitDir, source } = await withFile();
  const paths = [source('Quiz.pdf')];
  expect(await ask('library:addFiles', { unitId: 'no', paths })).toMatchObject({ ok: false, message: /no longer there/ });
  for (const bad of [[''], ['Quiz.pdf'], []]) expect(await ask('library:addFiles', { unitId, paths: bad })).toMatchObject({ ok: false });
  renameSync(unitDir, join(root, 'away'));
  expect(await ask('library:addFiles', { unitId, paths })).toMatchObject({ ok: false, message: /nothing was added/ });
  expect(existsSync(unitDir)).toBe(false);
  // A link would lead the copies out of the library.
  symlinkSync(join(root, 'away'), unitDir);
  expect(await ask('library:addFiles', { unitId, paths })).toMatchObject({ ok: false });
  expect(readdirSync(join(root, 'away'))).toEqual(['notes.pdf']);
  rmSync(dir, { recursive: true });
  expect(await ask('library:addFiles', { unitId, paths })).toMatchObject({ ok: false, message: /library folder/ });
  expect(existsSync(dir)).toBe(false);
});

it('lets a second copy wait, and writes nothing to the vault after a lock', async () => {
  const { unitId, unitDir, source } = await withFile();
  let go = () => {};
  const held = new Promise<void>((resolve) => (go = resolve));
  let copies = 0;
  system.copying = () => {
    copies++;
    return held;
  };
  const first = ask('library:addFiles', { unitId, paths: [source('a.pdf')] });
  const second = ask('library:addFiles', { unitId, paths: [source('b.pdf')] });
  await vi.waitFor(() => expect(copies).toBe(1), SOON);
  await vault.lock();
  changed = [];
  go();
  expect(await first).toEqual({ ok: true, value: { added: 1, refused: [] } });
  expect(await second).toEqual({ ok: true, value: { added: 1, refused: [] } });
  expect(copies).toBe(2);
  expect(readdirSync(unitDir).sort()).toEqual(['a.pdf', 'b.pdf', 'notes.pdf']);
  expect(changed).toEqual([]);
  await vault.unlock('correct horse');
  onDay('2027-01-04');
  await vi.waitFor(async () => expect(await namesNow()).toHaveLength(3), SOON);
});

it('looks again where the unit is when its turn comes', async () => {
  const { unitId, unitDir, source } = await withFile();
  let go = () => {};
  const held = new Promise<void>((resolve) => (go = resolve));
  let begun = false;
  system.copying = () => {
    begun = true;
    return held;
  };
  void ask('library:addFiles', { unitId, paths: [source('a.pdf')] });
  // Only then the second one, or it could be the first to get its turn.
  await vi.waitFor(() => expect(begun).toBe(true), SOON);
  const second = ask('library:addFiles', { unitId, paths: [source('b.pdf')] });
  await new Promise((resolve) => setTimeout(resolve, 50)); // the second one has been let in
  renameSync(unitDir, join(root, 'away'));
  symlinkSync(join(root, 'away'), unitDir);
  go();
  expect(await second).toMatchObject({ ok: false, message: /outside your library/ });
  expect(readdirSync(join(root, 'away'))).not.toContain('b.pdf');
});

it('takes half a copy away before a quit', async () => {
  const { unitId, unitDir, source } = await withFile();
  let begun = false;
  system.copying = () => {
    begun = true;
    return new Promise(() => {});
  };
  void ask('library:addFiles', { unitId, paths: [source('a.pdf')] });
  await vi.waitFor(() => expect(begun).toBe(true), SOON);
  const event = { preventDefault: vi.fn() };
  appEvents.get('will-quit')!(event);
  expect(event.preventDefault).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(quits).toEqual(['quit']), SOON);
  expect(readdirSync(unitDir)).toEqual(['notes.pdf']);
  appEvents.get('will-quit')!(event);
  expect(event.preventDefault).toHaveBeenCalledTimes(1);
});

it('changes a kind, which a rescan keeps, also while the folder is gone', async () => {
  const { materialId } = await withFile();
  changed = [];
  expect(await ask('library:setKind', { materialId, kind: 'quiz' })).toMatchObject({ ok: true });
  expect(changed).toEqual([['material']]);
  put('Biology/Enzymes/other.pdf');
  await ask('library:rescan');
  await vi.waitFor(async () => expect(await namesNow()).toHaveLength(2), SOON);
  const kindNow = async () => (await get()).courses[0].units[0].materials.find((m) => m.id === materialId)?.kind;
  expect(await kindNow()).toBe('quiz');
  renameSync(dir, `${dir} away`);
  expect(await ask('library:setKind', { materialId, kind: 'lab' })).toMatchObject({ ok: true });
  expect(await kindNow()).toBe('lab');
  expect(await ask('library:setKind', { materialId, kind: 'song' })).toMatchObject({ ok: false });
  expect(await ask('library:setKind', { materialId: 'no', kind: 'lab' })).toMatchObject({ ok: false, message: /no longer/ });
});

it('opens, previews and shows a file', async () => {
  const { materialId, unitDir } = await withFile();
  const path = join(unitDir, 'notes.pdf');
  for (const channel of ['open', 'preview', 'reveal']) {
    expect(await ask(`library:${channel}`, { materialId }), channel).toMatchObject({ ok: true });
  }
  expect([opened, previewed, shown]).toEqual([[path], [path], [path]]);
  system.isMac = false;
  await ask('library:preview', { materialId });
  expect([opened, previewed]).toEqual([[path, path], [path]]);

  system.openError = 'Failed to open path /secret';
  const reply = await ask('library:open', { materialId });
  expect(reply).toMatchObject({ ok: false, message: /could not be opened/ });
  expect(reply.message).not.toContain('secret');

  rmSync(path);
  for (const channel of ['open', 'preview', 'reveal']) {
    expect(await ask(`library:${channel}`, { materialId }), channel).toMatchObject({ ok: false, message: /cannot be found|no longer/ });
  }
});

it('shows a program in Finder, and says why', async () => {
  const { materialId, unitDir } = await withFile('setup.command');
  const path = join(unitDir, 'setup.command');
  const refusal = { ok: false, message: 'This kind of file can start a program, so it is not opened from here. It is shown in Finder instead.' };
  expect(await ask('library:open', { materialId })).toEqual(refusal);
  expect([opened, shown]).toEqual([[], [path]]);
  // Quick Look only shows it. Elsewhere a preview opens the file.
  expect(await ask('library:preview', { materialId })).toMatchObject({ ok: true });
  system.isMac = false;
  expect(await ask('library:preview', { materialId })).toEqual(refusal);
  expect([opened, previewed]).toEqual([[], [path]]);
});

it('shows an alias in Finder, and says so plainly if a file goes at the last moment', async () => {
  const { materialId, unitDir } = await withFile();
  const path = join(unitDir, 'notes.pdf');
  writeFileSync(path, 'book\0\0\0\0mark\0\0\0\0and where it leads');
  expect(await ask('library:open', { materialId })).toMatchObject({ ok: false, message: /alias/ });
  expect([opened, shown]).toEqual([[], [path]]);

  system.reading = (opening) => opening === path && rmSync(path);
  expect(await ask('library:open', { materialId })).toMatchObject({ ok: false, message: /This file cannot be found/ });
  expect(opened).toEqual([]);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('notes');
});

it('looks into one file at a time, so that files that do not come leave room to save', async () => {
  const { materialId } = await withFile();
  let looks = 0;
  let come = () => {};
  system.reading = (path) => {
    if (!path.endsWith('notes.pdf')) return; // the data file
    looks++;
    return new Promise<void>((resolve) => (come = resolve));
  };
  const first = ask('library:open', { materialId });
  await vi.waitFor(() => expect(looks).toBe(1), SOON);
  const started = Date.now();
  const notYet = { ok: false, message: expect.stringMatching(/downloaded/) };
  for (let i = 0; i < 4; i++) expect(await ask('library:open', { materialId })).toEqual(notYet);
  expect(Date.now() - started).toBeLessThan(1000);
  expect(await first).toEqual(notYet);
  expect(await ask('library:open', { materialId })).toEqual(notYet);
  expect([looks, opened]).toEqual([1, []]);

  come();
  system.reading = null;
  await vi.waitFor(async () => expect(await ask('library:open', { materialId })).toMatchObject({ ok: true }), SOON);
  expect(opened).toHaveLength(1);
});

it('goes on saving while the disk hangs, however often she clicks', async () => {
  const { unitId, materialId, source } = await withFile();
  const courseId = (await get()).courses[0].id;
  // Opening this waits for somebody to write to it, and keeps a real file thread for as long.
  const never = join(root, 'never');
  execFileSync('mkfifo', [never]);
  let hung = 0;
  system.listing = async (path) => {
    if (!path.startsWith(dir)) return;
    hung++;
    await (await fsp.open(never, 'r')).close();
  };
  const clicks = () => [
    ask('library:reveal', { library: true }),
    ask('library:reveal', { unitId }),
    ask('library:reveal', { materialId }),
    ask('library:open', { materialId }),
    ask('library:addCourse', { name: 'Chemistry' }),
    ask('library:addUnit', { courseId, name: 'Cells' }),
    ask('library:forgetUnit', { id: unitId }),
    ask('library:addFiles', { unitId, paths: [source('Quiz.pdf')] }),
  ];
  const save = (title: string) => {
    vault.write((db) => addTask(db, { title, dueDate: null }, new Date(2027, 0, 4)), ['task']);
    const tooLong = new Promise((resolve) => setTimeout(() => resolve('too long'), 5000));
    return Promise.race([vault.flush().then(() => 'saved'), tooLong]);
  };
  let writer: number | undefined;
  try {
    onDay('2027-01-04'); // a scan
    await vi.waitFor(() => expect(hung).toBe(1), SOON);
    const replies = clicks();
    expect(await save('Order yeast')).toBe('saved');
    const silent = { ok: false, message: expect.stringMatching(/does not answer/) };
    for (const reply of await Promise.all(replies)) expect(reply).toEqual(silent);
    const again = Date.now();
    for (const reply of await Promise.all(clicks())) expect(reply).toEqual(silent);
    expect(Date.now() - again).toBeLessThan(1000);
    expect(await save('Copy handouts')).toBe('saved');
    expect(hung).toBe(2);
  } finally {
    system.listing = null;
    writer = openSync(never, 'r+'); // lets all of them go
  }
  await vi.waitFor(async () => expect(await ask('library:reveal', { unitId })).toMatchObject({ ok: true }), SOON);
  closeSync(writer);
  // What was refused is not done later either.
  expect(readdirSync(dir)).toEqual(['Biology']);
});

it('answers nothing while locked, and takes no field it does not know', async () => {
  expect(await ask('library:addCourse', { name: 'Art', folder: '../Art' })).toMatchObject({ ok: false });
  for (const payload of [{ unitId: 'x', path: '/etc' }, { library: false }, { library: true, unitId: 'x' }]) {
    expect(await ask('library:reveal', payload)).toMatchObject({ ok: false });
  }
  await vault.lock();
  onDay('2027-01-04');
  for (const channel of ['get', 'rescan', 'addCourse', 'addUnit', 'forgetUnit', 'reveal', 'addFiles', 'setKind', 'open', 'preview', 'search']) {
    expect(await ask(`library:${channel}`), channel).toEqual({ ok: false, message: "Teacher's Helper is locked." });
  }
});

const CALM = { more: false, incomplete: false, looking: false, stillReading: 0, readerDown: false, notRead: 0 };
const search = async (text: string) => (await ask('library:search', { text })).value as SearchAnswer;
const write = (path: string, text: string) => {
  put(path);
  writeFileSync(join(dir, path), text);
};
const allRead = () => vi.waitFor(async () => expect((await search('x')).stillReading).toBe(0), SOON);

it('starts nothing for an empty library, and finds files by what is in them, however the disk spells them', async () => {
  await get();
  expect(await search('osmosis')).toEqual({ hits: [], ...CALM });
  expect(workers).toHaveLength(0);
  write('Biology/Ge\u0301ne\u0301tique/Re\u0301sume\u0301.txt', 'Osmosis moves water');
  await ask('library:rescan');
  await vi.waitFor(async () => expect((await get()).courses).toHaveLength(1), SOON);
  await allRead();
  const unit = (await get()).courses[0].units[0];
  expect(await search('moves water')).toEqual({
    hits: [
      { materialId: unit.materials[0].id, unitId: unit.id, name: 'R\u00e9sum\u00e9.txt', unitName: 'G\u00e9n\u00e9tique', courseName: 'Biology', snippet: 'Osmosis moves water' },
    ],
    ...CALM,
  });
  expect(readdirSync(join(root, 'user', 'library-index'))).toHaveLength(1);
  appEvents.get('will-quit')!({});
  expect(workers.map(({ ended }) => ended)).toEqual([true]);
});

it('keeps what it read while the library, or the folder of a unit, is gone', async () => {
  write('Biology/Enzymes/a.txt', 'osmosis');
  write('Biology/Cells/b.txt', 'mitosis');
  await get();
  await allRead();
  rmSync(join(dir, 'Biology', 'Cells'), { recursive: true });
  await ask('library:rescan');
  expect(await search('mitosis')).toMatchObject({ hits: [{ name: 'b.txt', unitName: 'Cells' }], stillReading: 0 });
  renameSync(dir, `${dir} away`);
  await ask('library:rescan');
  expect((await get()).available).toBe(false);
  expect(await search('osmosis')).toMatchObject({ hits: [{ name: 'a.txt' }], stillReading: 0 });
});

it('shows nothing that is no longer in the vault', async () => {
  write('Biology/Enzymes/a.txt', 'osmosis');
  const { id } = (await get()).courses[0].units[0];
  await allRead();
  vault.write((db) => db.run('DELETE FROM unit WHERE id = ?', [id]), ['unit']);
  expect((await search('osmosis')).hits).toEqual([]);
});

it('finds by name before the first look at the disk has ended', async () => {
  write('Biology/Enzymes/a.txt', 'osmosis');
  const courseId = vault.write((db) => saveCourse(db, 'Biology', 'Biology'), ['course']);
  vault.write((db) => {
    const unitId = saveUnit(db, courseId, 'Enzymes', 'Enzymes');
    db.run('INSERT INTO material(id, unit_id, path, kind, bytes, modified_ms) VALUES(?, ?, ?, ?, ?, ?)', ['m', unitId, 'a.txt', 'other', 1, 1]);
  }, ['unit', 'material']);
  expect(await search('a.txt')).toMatchObject({ hits: [{ materialId: 'm', snippet: null }], looking: true });
  await get();
  expect((await search('a.txt')).looking).toBe(false);
});

it('gives at most 50 files, and says that there are more', async () => {
  for (let i = 1; i <= 50; i++) put(`Biology/Enzymes/sheet ${i}.png`);
  await get();
  expect(await search('sheet')).toMatchObject({ hits: { length: 50 }, more: false });
  put('Biology/Enzymes/sheet 51.png');
  await ask('library:rescan');
  await vi.waitFor(async () => expect(await search('sheet')).toMatchObject({ hits: { length: 50 }, more: true }), SOON);
  expect(await ask('library:search', { text: 'x'.repeat(201) })).toMatchObject({ ok: false });
});

it('answers a search that a lock came in between with that it is locked', async () => {
  write('Biology/Enzymes/a.txt', 'osmosis');
  await get();
  await allRead();
  system.busy = true;
  const answer = ask('library:search', { text: 'osmosis' });
  await vault.lock();
  expect(await answer).toEqual({ ok: false, message: "Teacher's Helper is locked." });
});

it('says when the process is too busy to search, and when it does not run any more', async () => {
  write('Biology/Enzymes/a.txt', 'osmosis');
  await get();
  await allRead();
  system.busy = true;
  expect(await search('osmosis')).toMatchObject({ hits: [], incomplete: true, readerDown: false });
  system.busy = false;
  expect(await search('osmosis')).toMatchObject({ hits: [{ name: 'a.txt' }], incomplete: false });
  system.dies = true;
  workers.at(-1)!.exit();
  await vi.waitFor(async () => expect((await search('a.txt')).readerDown).toBe(true), SOON);
  expect(await search('a.txt')).toEqual({ ...CALM, hits: [expect.objectContaining({ name: 'a.txt' })], readerDown: true });
});

it('counts files that could not be read yet apart from those still to be read', async () => {
  write('Biology/Enzymes/a.txt', 'osmosis');
  await get();
  await allRead();
  vault.write((db) => {
    const courseId = saveCourse(db, 'Biology', 'Biology');
    const unitId = saveUnit(db, courseId, 'Cells', 'Cells');
    for (const name of ['never.txt', 'photo.png']) {
      db.run('INSERT INTO material(id, unit_id, path, kind, bytes, modified_ms) VALUES(?, ?, ?, ?, ?, ?)', [name, unitId, name, 'other', 1, 1]);
    }
  }, ['unit', 'material']);
  await ask('library:rescan');
  await vi.waitFor(async () => expect(await search('never')).toMatchObject({ hits: [{ name: 'never.txt' }], stillReading: 0, notRead: 1 }), SOON);
});

it('still finds what it read after another library folder was chosen and then the first one again', async () => {
  write('Biology/Enzymes/a.txt', 'osmosis');
  await get();
  await allRead();
  const first = dir;
  dir = join(root, 'Other');
  write('Chemistry/Atoms/b.txt', 'electrons');
  await get();
  await allRead();
  expect((await search('electrons')).hits).toMatchObject([{ name: 'b.txt', courseName: 'Chemistry' }]);
  expect((await search('osmosis')).hits).toMatchObject([{ name: 'a.txt' }]);
  dir = first;
  await get();
  await allRead();
  expect((await search('osmosis')).hits).toMatchObject([{ name: 'a.txt', snippet: 'osmosis' }]);
  expect(workers.flatMap((worker) => worker.read())).toHaveLength(2);
});

/** A file with a size but nothing in it takes no room, like one that is still in iCloud. */
const sendAway = (path: string) => {
  writeFileSync(path, '');
  truncateSync(path, 100_000);
};
const refusal = async (work: Promise<unknown>) => {
  const error = await work.then(() => null, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(PlainError);
  return (error as PlainError).message;
};

it('gives the text of a file as it was written, and the beginning of a long one', async () => {
  const { materialId } = await withFile('notes.txt');
  const path = 'Biology/Enzymes/notes.txt';
  write(path, 'Le caf\u00e9\u2019s Osmosis\n\nStep 1:\tMIX');
  // The list does not know of the change yet.
  expect(await files.textOf(materialId, 20_000)).toEqual({ text: 'Le caf\u00e9\u2019s Osmosis\n\nStep 1:\tMIX', complete: true });
  write(path, 'word '.repeat(10_000));
  const long = await files.textOf(materialId, 20_000);
  expect(long?.complete).toBe(false);
  expect(long!.text.length).toBeLessThanOrEqual(20_000);
});

it('gives null for a file without text it can read', async () => {
  const { materialId, unitDir } = await withFile('locked.pdf');
  writeFileSync(join(unitDir, 'locked.pdf'), readFileSync(join(__dirname, 'samples', 'locked.pdf')));
  expect(await files.textOf(materialId, 100)).toBeNull();
  put('Biology/Cells/Poster.pages/Data/index');
  put('Biology/Cells/photo.png');
  await ask('library:rescan');
  const all = (await get()).courses[0].units.flatMap(({ materials }) => materials);
  expect(all).toHaveLength(3);
  for (const { id, name } of all) expect(await files.textOf(id, 100), name).toBeNull();
});

it('says where a file is, with its name and its size now', async () => {
  const { materialId, unitDir } = await withFile('Week 1:2.pdf');
  const path = join(unitDir, 'Week 1:2.pdf');
  appendFileSync(path, 'more');
  expect(await files.pathOf(materialId)).toEqual({ path, name: 'Week 1/2.pdf', bytes: 5 });
});

it('says so plainly when a file is gone, still in iCloud, an alias or a folder', async () => {
  const { materialId, unitDir } = await withFile('notes.txt');
  const path = join(unitDir, 'notes.txt');
  const both = async () => [await refusal(files.textOf(materialId, 100)), await refusal(files.pathOf(materialId))];
  writeFileSync(path, 'book\0\0\0\0mark\0\0\0\0and where it leads');
  for (const message of await both()) expect(message).toContain('alias');
  sendAway(path);
  for (const message of await both()) expect(message).toContain('iCloud');
  rmSync(path);
  for (const message of await both()) expect(message).toMatch(/cannot be found|no longer/);

  put('Biology/Cells/Poster.pages/Data/index');
  await ask('library:rescan');
  const poster = (await get()).courses[0].units.find(({ name }) => name === 'Cells')!.materials[0];
  expect(await refusal(files.pathOf(poster.id))).toContain('PDF');
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/notes|Poster/);
});

it('does not take a file that leads out of the library', async () => {
  const { materialId, unitDir } = await withFile('notes.txt');
  rmSync(join(unitDir, 'notes.txt'));
  writeFileSync(join(root, 'secret.txt'), 'x');
  symlinkSync(join(root, 'secret.txt'), join(unitDir, 'notes.txt'));
  expect(await refusal(files.textOf(materialId, 100))).toContain('outside your library');
  expect(await refusal(files.pathOf(materialId))).toContain('outside your library');
});

it('neither reads nor writes through a link to another place in the library', async () => {
  const { unitId, materialId, unitDir, source } = await withFile('notes.txt');
  write('Chemistry/Acids/key.txt', 'answers');
  const acids = join(dir, 'Chemistry', 'Acids');
  rmSync(join(unitDir, 'notes.txt'));
  symlinkSync(join(acids, 'key.txt'), join(unitDir, 'notes.txt'));
  expect(await refusal(files.textOf(materialId, 100))).toContain('link to something else');
  expect(await refusal(files.pathOf(materialId))).toContain('link to something else');

  rmSync(unitDir, { recursive: true });
  symlinkSync(acids, unitDir);
  expect(await refusal(files.addFile(unitId, 'Enzymes.pptx', new Uint8Array(1)))).toContain('link to something else');
  expect(await ask('library:addFiles', { unitId, paths: [source('a.pdf')] })).toMatchObject({ ok: false, message: /link to something else/ });
  expect(readdirSync(acids)).toEqual(['key.txt']);
});

it('works in a library that is itself reached through a link', async () => {
  const { unitId, materialId, unitDir } = await withFile('notes.txt');
  const real = dir;
  dir = join(root, 'Way');
  symlinkSync(real, dir);
  expect(await files.textOf(materialId, 100)).toEqual({ text: 'x', complete: true });
  expect(await files.pathOf(materialId)).toMatchObject({ path: join(unitDir, 'notes.txt') });
  expect(await files.addFile(unitId, 'Enzymes.pptx', new Uint8Array(1))).toEqual({ path: join(unitDir, 'Enzymes.pptx') });
});

it('says that a file could not be read when it is too large to look into, and not that it has no text', async () => {
  const { materialId, unitDir } = await withFile('notes.txt');
  system.isMac = false; // on a Mac, a file without room on the disk is one in iCloud
  truncateSync(join(unitDir, 'notes.txt'), 201 * 1024 * 1024);
  expect(await refusal(files.textOf(materialId, 100))).toContain('could not be read');
});

it('says plainly when the library cannot be looked through, or the file changes all the time', async () => {
  const { materialId, unitDir } = await withFile('notes.txt');
  const path = join(unitDir, 'notes.txt');
  const read = vault.read.bind(vault);
  appendFileSync(path, 'more');
  // The first read finds the file, and the next one belongs to the scan.
  let reads = 0;
  const broken = vi.spyOn(vault, 'read').mockImplementation((fn) => {
    if (++reads > 1) throw new Error('/secret');
    return read(fn);
  });
  expect(await refusal(files.textOf(materialId, 100))).toContain('could not be looked through');
  broken.mockRestore();

  // The scan is over by the time it reads the vault, so what it found no longer holds.
  const busy = vi.spyOn(vault, 'read').mockImplementation((fn) => {
    appendFileSync(path, 'more');
    return read(fn);
  });
  const message = await refusal(files.textOf(materialId, 100));
  expect(message).toContain('changing');
  expect(message).not.toContain('iCloud');
  busy.mockRestore();
  expect(await files.textOf(materialId, 100)).toMatchObject({ complete: true });
});

it('says that text cannot be read when the process does not run', async () => {
  const { materialId } = await withFile('notes.txt');
  system.dies = true;
  workers.at(-1)?.exit();
  expect(await refusal(files.textOf(materialId, 100))).toContain('reopen');
});

it('adds a file that the app made, lists it, and never replaces one', async () => {
  const { unitId, unitDir } = await withFile();
  const bytes = new TextEncoder().encode('deck');
  expect(await files.addFile(unitId, 'Enzymes.pptx', bytes)).toEqual({ path: join(unitDir, 'Enzymes.pptx') });
  expect(await files.addFile(unitId, 'Enzymes.pptx', bytes)).toEqual({ path: join(unitDir, 'Enzymes (2).pptx') });
  await vi.waitFor(async () => expect(await namesNow()).toEqual(['Enzymes (2).pptx', 'Enzymes.pptx', 'notes.pdf']));
  expect(readdirSync(unitDir)).toHaveLength(3);
});

it('adds no file to a unit that is gone or whose folder is', async () => {
  const { unitId, unitDir } = await withFile();
  const add = (id: string) => refusal(files.addFile(id, 'Enzymes.pptx', new Uint8Array(1)));
  expect(await add('no')).toContain('That unit is no longer there');
  rmSync(unitDir, { recursive: true });
  expect(await add(unitId)).toContain('The folder for this unit cannot be found');
  rmSync(dir, { recursive: true });
  expect(await add(unitId)).toContain('library folder');
  expect(existsSync(dir)).toBe(false);
});
