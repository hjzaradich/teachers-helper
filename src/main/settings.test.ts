import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '../shared/types';
import { isWindows } from './platform';
import { settingsPatchSchema, SettingsStore } from './settings';

const defaults: Settings = {
  libraryDir: '/docs/Library',
  backupDir: '/docs/Backups',
  handoffDir: '/docs/Claude hand-off',
  autoLockMinutes: 15,
  shortcut: 'Control+Alt+N',
  windowBounds: null,
  reminderTime: '07:30',
};

let dir: string;
let file: string;
let store: SettingsStore;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'th-settings-'));
  file = join(dir, 'settings.json');
  store = new SettingsStore(file, defaults);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('clamps auto-lock minutes and persists', () => {
  expect(store.update({ autoLockMinutes: 3 }).autoLockMinutes).toBe(5);
  expect(store.update({ autoLockMinutes: 61 }).autoLockMinutes).toBe(60);
  expect(new SettingsStore(file, defaults).get().autoLockMinutes).toBe(60);
});

it('falls back to defaults when the file is damaged', () => {
  writeFileSync(file, '{not json');
  expect(new SettingsStore(file, defaults).get()).toEqual(defaults);
});

it.each(['null', '[]', '"text"'])('falls back to defaults when the file holds %s', (text) => {
  writeFileSync(file, text);
  expect(new SettingsStore(file, defaults).get()).toEqual(defaults);
});

it('keeps what is valid in a partly wrong file and drops what it does not know', () => {
  const bounds = { x: 1, y: 2, width: 900, height: 700 };
  writeFileSync(
    file,
    JSON.stringify({ libraryDir: 7, backupDir: '/b', handoffDir: 'relative', autoLockMinutes: 600, windowBounds: bounds, extra: 1 }),
  );
  expect(new SettingsStore(file, defaults).get()).toEqual({
    ...defaults,
    backupDir: '/b',
    autoLockMinutes: 60,
    windowBounds: bounds,
  });
});

it('reminds at the usual time until told otherwise, and keeps a reminder that is off', () => {
  const oldFile: Partial<Settings> = { ...defaults };
  delete oldFile.reminderTime;
  writeFileSync(file, JSON.stringify(oldFile));
  expect(new SettingsStore(file, defaults).get().reminderTime).toBe('07:30');
  store.update({ reminderTime: null });
  expect(new SettingsStore(file, defaults).get().reminderTime).toBeNull();
});

it.each([['00:00', true], ['23:59', true], [null, true], ['7:30', false], ['24:00', false], ['25:00', false], ['07:60', false], ['07:30\n', false], ['', false]])(
  'takes %j as a reminder time: %s',
  (reminderTime, taken) => expect(settingsPatchSchema.safeParse({ reminderTime }).success).toBe(taken),
);

it('changes only what it is given, and leaves no temporary file', () => {
  store.update({ backupDir: '/b' });
  store.update({ libraryDir: '/l', backupDir: undefined });
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ ...defaults, libraryDir: '/l', backupDir: '/b' });
  expect(existsSync(`${file}.tmp`)).toBe(false);
});

it('writes nothing until something is changed', () => {
  expect(store.get()).toEqual(defaults);
  expect(existsSync(file)).toBe(false);
});

it('keeps the old settings when the new ones cannot be saved', () => {
  mkdirSync(`${file}.tmp`);
  expect(() => store.update({ backupDir: '/b' })).toThrow();
  expect(store.get()).toEqual(defaults);
});

// A link to itself exists but cannot be read, even by root. Like a file without read permission, it can be replaced.
describe('a file that is there but cannot be read', () => {
  let log: ReturnType<typeof vi.spyOn>;
  beforeEach(({ skip }) => {
    log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      symlinkSync(file, file);
    } catch (error) {
      // Windows lets only some accounts make links.
      if (isWindows && (error as NodeJS.ErrnoException).code === 'EPERM') skip();
      throw error;
    }
    store = new SettingsStore(file, defaults);
  });
  afterEach(() => vi.restoreAllMocks());

  it('is logged without its path, and is never overwritten', () => {
    expect(store.get()).toEqual(defaults);
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain(dir);
    expect(() => store.update({ backupDir: '/b' })).toThrow();
    expect(lstatSync(file).isSymbolicLink()).toBe(true);
    expect(store.get()).toEqual(defaults);
  });

  it('is read again at the next change, so what it holds is kept', () => {
    rmSync(file);
    writeFileSync(file, JSON.stringify({ ...defaults, libraryDir: '/l' }));
    expect(store.update({ backupDir: '/b' })).toEqual({ ...defaults, libraryDir: '/l', backupDir: '/b' });
  });
});

it('does not log a missing or damaged file as unreadable', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  writeFileSync(file, '{not json');
  expect(new SettingsStore(file, defaults).update({ backupDir: '/b' }).backupDir).toBe('/b');
  expect(log).not.toHaveBeenCalled();
  log.mockRestore();
});

it('tells of a change once it is saved, and a listener that fails does not undo it', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const store = new SettingsStore(file, defaults);
  const seen: string[] = [];
  store.onChange(() => { throw new Error('no'); });
  store.onChange(() => seen.push(store.get().handoffDir));
  expect(store.update({ handoffDir: '/h' }).handoffDir).toBe('/h');
  expect(seen).toEqual(['/h']);
  log.mockRestore();
});

it('takes no shortcut from a screen, as capture:setShortcut checks it, but reads it from the file', () => {
  expect(settingsPatchSchema.safeParse({ shortcut: 'Control+Alt+J' }).success).toBe(false);
  expect(settingsPatchSchema.safeParse({ autoLockMinutes: 20 }).success).toBe(true);
});
