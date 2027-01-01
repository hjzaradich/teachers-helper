import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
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

// Real folders, unless a test puts something in the way of making one.
const disk = vi.hoisted(() => ({ making: null as (() => Promise<void>) | null }));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof fsp>();
  const mkdir = async (...args: unknown[]) => {
    await disk.making?.();
    return (real.mkdir as (...a: unknown[]) => unknown)(...args);
  };
  return { ...real, mkdir };
});

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'th-settings-'));
  file = join(dir, 'settings.json');
  disk.making = null;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const folder = (name: string) => join(dir, name);
const register = () => {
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
};
const update = (patch: unknown) =>
  listeners.get('settings:update')!({ senderFrame: { url: 'app://bundle/index.html' } }, patch);

it('refuses an unknown setting, and then creates and saves nothing', async () => {
  register();
  expect(await update({ libraryDir: folder('new'), nope: 1 })).toMatchObject({ ok: false });
  expect([existsSync(folder('new')), existsSync(file)]).toEqual([false, false]);

  expect(await update({ libraryDir: folder('new') })).toMatchObject({ ok: true });
  expect([existsSync(folder('new')), existsSync(file)]).toEqual([true, true]);
});

it.each(['EPERM', 'EACCES'])('says how to allow a folder that the Mac refuses with %s', async (code) => {
  register();
  disk.making = () => Promise.reject(Object.assign(new Error('refused'), { code }));
  expect(await update({ libraryDir: folder('new') })).toEqual({
    ok: false,
    message:
      "That folder cannot be used. If your Mac asked about your Documents folder and you chose Don't Allow, turn it on in " +
      'System Settings, Privacy & Security, Files and Folders, then quit and reopen the app. ' +
      `Or choose another one in place of ${folder('new')}`,
  });
});

it('only asks for another folder when something else is wrong', async () => {
  register();
  disk.making = () => Promise.reject(Object.assign(new Error('full'), { code: 'ENOSPC' }));
  expect(await update({ libraryDir: folder('new') })).toEqual({
    ok: false,
    message: `That folder cannot be used. Choose another one in place of ${folder('new')}`,
  });
});

it('tries one folder at a time, so that disks that hang leave room to save', async () => {
  register();
  let go = () => {};
  let tries = 0;
  disk.making = () => {
    tries++;
    return new Promise((resolve) => (go = resolve));
  };
  const first = update({ libraryDir: folder('new') });
  for (let i = 0; i < 4; i++) {
    expect(await update({ libraryDir: folder('other') })).toMatchObject({ ok: false, message: /not answered yet/ });
  }
  expect(tries).toBe(1);
  expect(await update({ autoLockMinutes: 30 })).toMatchObject({ ok: true }); // needs no folder
  disk.making = null;
  go();
  expect(await first).toMatchObject({ ok: true });
  expect(await update({ libraryDir: folder('other') })).toMatchObject({ ok: true });
});
