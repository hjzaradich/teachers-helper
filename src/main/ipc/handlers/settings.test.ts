import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SettingsStore } from '../../settings';
import { registerSettingsHandlers } from './settings';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const listeners = vi.hoisted(() => new Map<string, Listener>());

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: {},
  dialog: {},
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'th-settings-'));
  file = join(dir, 'settings.json');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

it('refuses an unknown setting, and then creates and saves nothing', async () => {
  const folder = (name: string) => join(dir, name);
  const defaults = {
    libraryDir: folder('a'),
    backupDir: folder('b'),
    handoffDir: folder('c'),
    autoLockMinutes: 15,
    shortcut: 'Control+Alt+N',
    windowBounds: null,
    reminderTime: null,
  };
  registerSettingsHandlers(new SettingsStore(file, defaults), () => {});
  const update = (patch: unknown) =>
    listeners.get('settings:update')!({ senderFrame: { url: 'app://bundle/index.html' } }, patch);

  expect(await update({ libraryDir: folder('new'), nope: 1 })).toMatchObject({ ok: false });
  expect([existsSync(folder('new')), existsSync(file)]).toEqual([false, false]);

  expect(await update({ libraryDir: folder('new') })).toMatchObject({ ok: true });
  expect([existsSync(folder('new')), existsSync(file)]).toEqual([true, true]);
});
