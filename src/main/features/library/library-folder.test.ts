import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { resolvePaths } from '../../paths';
import { Vault } from '../../vault/vault';
import { LibraryFolder } from './library-folder';
import { listCourses, saveUnit } from './library';
import * as scan from './scan';

// Ends as soon as it is so. A busy machine can take seconds for what is a moment elsewhere.
const SOON = { timeout: 10_000, interval: 5 };
vi.setConfig({ testTimeout: 30_000 });

const { brokenWatch } = vi.hoisted(() => ({ brokenWatch: { on: false } }));
vi.mock('node:fs', async (original) => {
  const real = await original<typeof fs>();
  const watch = (...args: unknown[]) => {
    if (brokenWatch.on) throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
    return (real.watch as (...a: unknown[]) => unknown)(...args);
  };
  return { ...real, watch };
});

let root: string;
let dir: string;
let vault: Vault;
let folder: LibraryFolder;
let changed: string[][];
const told = vi.fn();
const synced = vi.fn();

const put = (path: string, text = 'x') => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const courses = () => vault.read(listCourses);
const unitNames = () => courses().flatMap((c) => c.units.map((u) => u.name));

const openFolder = (settleMs: number) => new LibraryFolder({ vault, dir: () => dir, tell: told, synced, answerMs: 200, settleMs });

/** Holds the next scan up until it is let go. */
function holdScan() {
  const real = scan.scanLibrary;
  let letGo!: () => void;
  const held = new Promise<void>((resolve) => (letGo = resolve));
  const spy = vi.spyOn(scan, 'scanLibrary').mockImplementationOnce(async (d) => {
    const found = await real(d);
    await held;
    return found;
  });
  return { letGo, spy };
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'th-library-'));
  dir = join(root, 'Library');
  mkdirSync(dir);
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), {
    kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 },
  });
  await vault.create('correct horse', generateRecoveryCode());
  changed = [];
  vault.on('changed', (tables) => changed.push(tables));
  told.mockClear();
  synced.mockReset();
  // Scans are counted here, so the watch may not ask for more of them.
  folder = openFolder(60_000);
});
afterEach(async () => {
  folder.stop();
  brokenWatch.on = false;
  await vault.lock();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

it('writes only when something changed', async () => {
  put('Biology/Enzymes/notes.pdf');
  await folder.rescan();
  expect(changed).toHaveLength(1);
  // A task shows the name of its unit, and so does a lab.
  expect(changed[0]).toEqual(expect.arrayContaining(['course', 'unit', 'material', 'task', 'lab']));
  await folder.rescan();
  expect(changed).toHaveLength(1);
  put('Biology/Enzymes/more.pdf');
  await folder.rescan();
  expect(changed[1]).toEqual(['material']);
});

it('tells of loose files and of a folder that is gone without writing', async () => {
  put('Biology/Enzymes/notes.pdf');
  await folder.rescan();
  put('loose.pdf');
  await folder.rescan();
  expect(told).toHaveBeenCalledTimes(2);
  expect(await folder.look()).toEqual({ available: true, looseFiles: 1 });

  const before = courses();
  rmSync(dir, { recursive: true });
  await folder.rescan();
  expect(told).toHaveBeenCalledTimes(3);
  expect(await folder.look()).toEqual({ available: false, looseFiles: 1 });
  expect(courses()).toEqual(before);
  expect(changed).toHaveLength(1);
  await folder.rescan();
  expect(told).toHaveBeenCalledTimes(3);

  put('Biology/Enzymes/notes.pdf');
  await folder.rescan();
  expect(await folder.look()).toMatchObject({ available: true });
});

it('runs one scan at a time, and another if asked during it', async () => {
  const { letGo, spy } = holdScan();
  const first = folder.rescan();
  await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1), SOON);
  put('Biology/Enzymes/notes.pdf');
  const more = [folder.rescan(), folder.rescan()];
  letGo();
  await Promise.all([first, ...more]);
  expect(spy).toHaveBeenCalledTimes(2);
  expect(unitNames()).toEqual(['Enzymes']);
});

it('neither writes nor fails after a lock during a scan', async () => {
  put('Biology/Enzymes/notes.pdf');
  const { letGo } = holdScan();
  const running = folder.rescan();
  await vault.lock();
  letGo();
  await running;
  await folder.rescan();
  expect(changed).toEqual([]);
  await vault.unlock('correct horse');
  await folder.rescan();
  expect(unitNames()).toEqual(['Enzymes']);
});

it('drops what a scan saw before she added a unit', async () => {
  put('Biology/Cells/a.pdf');
  await folder.rescan();
  const { letGo, spy } = holdScan();
  const running = folder.rescan();
  await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1), SOON);
  mkdirSync(join(dir, 'Biology', 'Enzymes'));
  vault.write((db) => saveUnit(db, courses()[0].id, 'Enzymes', 'Enzymes'), ['unit']);
  folder.edited();
  letGo();
  await running;
  expect(courses()[0].units).toMatchObject([{ name: 'Cells', missing: false }, { name: 'Enzymes', missing: false }]);
});

it('answers although the disk hangs, and goes on with another folder', async () => {
  put('Biology/Enzymes/notes.pdf');
  const { letGo } = holdScan();
  // The folder opens, so she is not told that it is gone.
  expect(await folder.look()).toEqual({ available: true, looseFiles: 0 });
  expect(unitNames()).toEqual([]);
  expect(folder.hangs()).toBe(true);

  dir = join(root, 'Other');
  put('Art/Color/a.pdf');
  await folder.look();
  await vi.waitFor(() => expect(unitNames()).toEqual(['Color']), SOON);
  expect(await folder.look()).toEqual({ available: true, looseFiles: 0 });
  letGo();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(unitNames()).toEqual(['Color']);
  expect(folder.hangs()).toBe(false);
});

it('sees a file that is put in, without being asked', async () => {
  folder = openFolder(50);
  put('Biology/Enzymes/notes.pdf');
  await folder.rescan();
  put('Biology/Enzymes/more.pdf');
  await vi.waitFor(() => expect(courses()[0].units[0].materials).toHaveLength(2), SOON);
});

it('goes on without a watch that cannot be had, and tries again at the next scan', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  brokenWatch.on = true;
  folder = openFolder(50);
  put('Biology/Enzymes/notes.pdf');
  await folder.rescan();
  expect(unitNames()).toEqual(['Enzymes']);
  brokenWatch.on = false;
  await folder.rescan();
  put('Biology/Cells/a.pdf');
  await vi.waitFor(() => expect(unitNames()).toEqual(['Enzymes', 'Cells']), SOON);
});

it('makes no folder by itself', async () => {
  rmSync(dir, { recursive: true });
  expect(await folder.look()).toEqual({ available: false, looseFiles: 0 });
  expect(existsSync(dir)).toBe(false);
});

it('sees what was put in during the first scan, and then rests', async () => {
  put('Biology/Enzymes/notes.pdf');
  const { letGo, spy } = holdScan();
  const first = folder.rescan();
  await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1), SOON);
  put('Biology/Enzymes/more.pdf');
  letGo();
  await first;
  expect(courses()[0].units[0].materials).toHaveLength(2);
  expect(spy).toHaveBeenCalledTimes(2);
  await folder.rescan();
  expect(spy).toHaveBeenCalledTimes(3);
});

it('follows a renamed empty unit only while it goes on following one folder', async () => {
  const emptyUnit = (name: string) => mkdirSync(join(dir, 'Biology', name), { recursive: true });
  const rename = (from: string, to: string) => renameSync(join(dir, 'Biology', from), join(dir, 'Biology', to));
  emptyUnit('One');
  await folder.rescan();
  rename('One', 'Two');
  await folder.rescan();
  expect(unitNames()).toEqual(['Two']);

  await vault.lock();
  rename('Two', 'Three');
  await vault.unlock('correct horse');
  await folder.rescan();
  expect(unitNames()).toEqual(['Two', 'Three']);

  dir = join(root, 'Other');
  emptyUnit('Four');
  await folder.rescan();
  expect(courses()[0].units.map((u) => [u.name, u.missing])).toEqual([['Two', true], ['Three', true], ['Four', false]]);
});

it('does not say that a folder is silent when only the scan takes long', async () => {
  rmSync(dir, { recursive: true });
  await folder.retry();
  expect(await folder.look()).toMatchObject({ available: false });
  put('Biology/Enzymes/notes.pdf');
  const { letGo } = holdScan();
  told.mockClear();
  synced.mockReset();
  await folder.retry();
  expect(await folder.look()).toMatchObject({ available: true });
  expect(told).toHaveBeenCalled();
  letGo();
  await vi.waitFor(() => expect(unitNames()).toEqual(['Enzymes']), SOON);
});

it('tells of every sync once the vault says the same, also when nothing changed, but not while locked', async () => {
  put('Biology/Enzymes/notes.pdf');
  synced.mockImplementation(() => expect(unitNames()).toEqual(['Enzymes']));
  await folder.rescan();
  const before = synced.mock.calls.length;
  expect(before).toBeGreaterThan(0);
  await folder.rescan();
  expect(synced).toHaveBeenCalledTimes(before + 1);
  expect(synced).toHaveBeenLastCalledWith(dir, expect.objectContaining({ courses: expect.any(Array) }));
  rmSync(dir, { recursive: true });
  await folder.rescan();
  expect(synced).toHaveBeenLastCalledWith(dir, null);
  const { length } = synced.mock.calls;
  await vault.lock();
  await folder.rescan();
  expect(synced).toHaveBeenCalledTimes(length);
});

it('runs one step at a time, and never starts one whose turn does not come in time', async () => {
  const order: string[] = [];
  const step = (name: string, ms: number) => () => {
    order.push(name);
    return new Promise<string>((resolve) => setTimeout(() => resolve(name), ms));
  };
  // Each promise is listened to as soon as it is made. On a busy machine a later one can fail first, and with
  // nobody listening yet that is an unhandled rejection.
  // Quick ones all get their turn, also after one that fails.
  const failing = expect(folder.answer(() => Promise.reject(new Error('no such folder')))).rejects.toThrow('no such folder');
  const quick = Promise.all(['a', 'b', 'c'].map((name) => folder.answer(step(name, 5))));
  await failing;
  expect(await quick).toEqual(['a', 'b', 'c']);

  let end = () => {};
  const hanging = expect(folder.answer(() => new Promise<void>((resolve) => (end = resolve)))).rejects.toThrow('does not answer');
  const waiting = expect(folder.answer(step('too late', 0))).rejects.toThrow('does not answer');
  await Promise.all([hanging, waiting]);
  const started = Date.now();
  await expect(folder.answer(step('refused', 0))).rejects.toThrow('does not answer');
  expect(Date.now() - started).toBeLessThan(100);
  end();
  await new Promise((resolve) => setTimeout(resolve));
  expect(await folder.answer(step('again', 0))).toBe('again');
  expect(order).toEqual(['a', 'b', 'c', 'again']);
});

it('does not refuse a step because the scan takes long, or because another folder hung', async () => {
  const { letGo } = holdScan();
  await folder.look();
  // A timer can end a millisecond before the clock says so.
  await vi.waitFor(() => expect(folder.hangs()).toBe(true));
  expect(await folder.answer(async () => 'found')).toBe('found');

  await expect(folder.answer(() => new Promise(() => {}))).rejects.toThrow('does not answer');
  dir = join(root, 'Other');
  expect(await folder.answer(async () => 'found')).toBe('found');
  letGo();
});

it('does not refuse a step for another folder that comes while the last one may still be answered', async () => {
  const hanging = expect(folder.answer(() => new Promise(() => {}))).rejects.toThrow('does not answer');
  await new Promise((resolve) => setTimeout(resolve, 50));
  dir = join(root, 'Other');
  expect(await folder.answer(async () => 'found')).toBe('found');
  await hanging;
});

it('leaves a file thread to save with, whatever else is under way', async () => {
  let end = () => {};
  void folder.track(new Promise<void>((resolve) => (end = resolve)));
  for (let i = 0; i < 2; i++) void folder.track(new Promise(() => {}));
  const step = vi.fn(async () => 'found');
  await expect(folder.answer(step)).rejects.toThrow('does not answer');
  expect(step).not.toHaveBeenCalled();
  const waiting = folder.answer(step);
  end();
  expect(await waiting).toBe('found');
});
