import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Settings } from '../shared/types';
import { SettingsStore } from './settings';

const defaults: Settings = {
  libraryDir: '/docs/Library',
  backupDir: '/docs/Backups',
  handoffDir: '/docs/Claude hand-off',
  autoLockMinutes: 15,
  shortcut: 'Control+Alt+N',
  windowBounds: null,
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
