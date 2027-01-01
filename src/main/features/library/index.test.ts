import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LibraryView } from '../../../shared/contract/library';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { addTask, listTasks } from '../../repos/tasks';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { registerLibrary } from '.';

type Listener = (event: unknown, payload: unknown) => Promise<{ ok: boolean; value?: unknown; message?: string }>;
const { listeners, appEvents, shown } = vi.hoisted(() => ({
  listeners: new Map<string, Listener>(),
  appEvents: new Map<string, () => void>(),
  shown: [] as string[],
}));

vi.mock('electron', () => ({
  app: { isPackaged: true, on: (name: string, fn: () => void) => appEvents.set(name, fn), once: () => {} },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
  shell: { showItemInFolder: (path: string) => shown.push(path) },
}));

let root: string;
let dir: string;
let vault: Vault;
let changed: string[][];
let onDay: (today: string) => void;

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
  shown.length = 0;
  root = mkdtempSync(join(tmpdir(), 'th-library-handlers-'));
  dir = join(root, 'Library');
  mkdirSync(dir);
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), {
    kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 },
  });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  await vault.create('correct horse', generateRecoveryCode());
  changed = [];
  vault.on('changed', (tables) => changed.push(tables));
  registerLibrary({
    vault,
    settings: { get: () => ({ libraryDir: dir }) },
    onDay: (fn: typeof onDay) => (onDay = fn),
  } as unknown as FeatureContext);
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
  await vi.waitFor(async () => expect((await get()).courses).toEqual([]));
});

it('shows the folder of a unit, spelled as the disk has it', async () => {
  put('Biology/Ge\u0301ne\u0301tique/a.pdf');
  const unitId = (await get()).courses[0].units[0].id;
  expect(await ask('library:reveal', { unitId })).toMatchObject({ ok: true });
  expect(shown).toEqual([join(dir, 'Biology', 'Ge\u0301ne\u0301tique')]);
  rmSync(join(dir, 'Biology'), { recursive: true });
  expect(await ask('library:reveal', { unitId })).toMatchObject({ ok: false, message: /cannot be found/ });
});

it('looks again at a new day, when a window gets focus, and after another folder is chosen', async () => {
  await get();
  put('Biology/Enzymes/notes.pdf');
  onDay('2027-01-04');
  await vi.waitFor(async () => expect((await get()).courses).toHaveLength(1));
  put('Art/Color/a.pdf');
  appEvents.get('browser-window-focus')!();
  await vi.waitFor(async () => expect((await get()).courses).toHaveLength(2));
  dir = join(root, 'Other');
  put('Chemistry/Atoms/atoms.pdf');
  expect((await get()).courses.map((c) => [c.name, c.units[0].missing])).toEqual([
    ['Biology', true], ['Art', true], ['Chemistry', false],
  ]);
});

it('answers nothing while locked, and takes no field it does not know', async () => {
  expect(await ask('library:addCourse', { name: 'Art', folder: '../Art' })).toMatchObject({ ok: false });
  expect(await ask('library:reveal', { unitId: 'x', path: '/etc' })).toMatchObject({ ok: false });
  await vault.lock();
  onDay('2027-01-04');
  for (const channel of ['get', 'rescan', 'addCourse', 'addUnit', 'forgetUnit', 'reveal']) {
    expect(await ask(`library:${channel}`), channel).toEqual({ ok: false, message: "Teacher's Helper is locked." });
  }
});
