import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { resolvePaths, type Paths } from '../../paths';
import { SettingsStore } from '../../settings';
import { Backups } from '../../vault/backup';
import { Vault } from '../../vault/vault';
import { registerBackupHandlers } from './backup';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners, sent } = vi.hoisted(() => ({ listeners: new Map<string, Listener>(), sent: [] as unknown[] }));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: { getAllWindows: () => [{ webContents: { send: (...args: unknown[]) => sent.push(args) } }] },
  dialog: {},
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

const code = generateRecoveryCode();
let root: string;
let paths: Paths;
let vault: Vault;
let backups: Backups;
let quitting: boolean;
let held: Promise<unknown>[];

const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);
const restore = async (passcode: string) => ask('backup:restore', { id: (await backups.list())[0].id, passcode });
const addTask = (title: string) =>
  vault.write((db) => db.run("INSERT INTO task(id,title,created_at) VALUES(?,?,'2027-01-04')", [title, title]), ['task']);
const titles = () => vault.read((db) => db.all<{ title: string }>('SELECT title FROM task ORDER BY title')).map((t) => t.title);
const asides = () => readdirSync(paths.userData).filter((name) => name.startsWith('pre-restore-'));

/** Starts with one backup that holds "backed up", and "since then" added after it. */
beforeEach(async () => {
  quitting = false;
  held = [];
  root = mkdtempSync(join(tmpdir(), 'th-restore-'));
  paths = resolvePaths(join(root, 'user'), join(root, 'documents'));
  vault = new Vault(paths, { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  backups = new Backups({
    paths,
    getBackupDir: () => paths.defaultBackupDir,
    clock: { now: () => new Date() },
    appVersion: '0.1.0',
  });
  const settings = new SettingsStore(paths.settingsFile, {
    libraryDir: paths.defaultLibraryDir,
    backupDir: paths.defaultBackupDir,
    handoffDir: paths.defaultHandoffDir,
    autoLockMinutes: 15,
    shortcut: 'Control+Alt+N',
    windowBounds: null,
    reminderTime: null,
  });
  registerBackupHandlers({
    vault,
    backups,
    settings,
    backUpNow: () => backups.run('manual'),
    lock: () => vault.lock().then(() => true, () => false),
    isQuitting: () => quitting,
    holdQuit: (work) => {
      held.push(work);
      return work;
    },
  });
  await vault.create('correct horse', code);
  addTask('backed up');
  await vault.flush();
  await backups.run('manual');
  addTask('since then');
  sent.length = 0;
});
afterEach(async () => {
  await vault.flush().catch(() => {});
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

it('restores over unlocked data, and keeps the newest of it aside', async () => {
  expect(await restore('correct horse')).toEqual({ ok: true, value: { ok: true } });
  expect(titles()).toEqual(['backed up']);
  const [aside] = asides();
  const kept = { vaultFile: join(paths.userData, aside, 'vault.thdb'), keysFile: join(paths.userData, aside, 'vault.keys.json') };
  for (const file of ['vaultFile', 'keysFile'] as const) writeFileSync(paths[file], readFileSync(kept[file]));
  const before = new Vault(paths);
  await before.unlock('correct horse');
  expect(before.read((db) => db.all('SELECT title FROM task'))).toHaveLength(2);
});

it('changes nothing for a wrong passcode, a damaged backup or an id that is not listed', async () => {
  const reason = (name: string) => ({ ok: true, value: { ok: false, reason: name } });
  expect(await restore('wrong horse')).toEqual(reason('wrong-passcode'));
  const [{ id }] = await backups.list();
  writeFileSync(join(paths.defaultBackupDir, id, 'vault.thdb'), 'garbage');
  expect(await restore('correct horse')).toEqual(reason('corrupt'));
  expect(await ask('backup:restore', { id: `../Backups/${id}`, passcode: 'correct horse' }))
    .toEqual({ ok: false, message: 'That backup is no longer there.' });
  expect(vault.state()).toBe('unlocked'); expect(titles()).toEqual(['backed up', 'since then']); expect(asides()).toEqual([]);
});

it('with the recovery code the data is back but locked, and every window is told', async () => {
  expect(await restore(code.toLowerCase())).toEqual({ ok: true, value: { ok: true } });
  expect(vault.state()).toBe('locked'); expect(sent).toContainEqual(['vault:state', { state: 'locked' }]);
  await vault.unlockWithRecovery(code, 'new passcode'); expect(titles()).toEqual(['backed up']);
});

it('on a new computer it also makes the three folders', async () => {
  await vault.lock();
  rmSync(paths.userData, { recursive: true });
  expect(vault.state()).toBe('none');
  expect(await restore('correct horse')).toEqual({ ok: true, value: { ok: true } });
  for (const dir of [paths.defaultLibraryDir, paths.defaultBackupDir, paths.defaultHandoffDir]) expect(existsSync(dir)).toBe(true);
  expect(titles()).toEqual(['backed up']);
});

it('does not start if the latest changes cannot be saved first', async () => {
  const inTheWay = `${paths.vaultFile}.tmp`;
  mkdirSync(inTheWay);
  expect(await restore('correct horse')).toMatchObject({ ok: false, message: expect.stringContaining('Nothing was restored') });
  expect(titles()).toEqual(['backed up', 'since then']); expect(asides()).toEqual([]);
  rmdirSync(inTheWay);
});

it('a file that cannot be put in place leaves the current passcode and data working', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await vault.changePasscode('correct horse', 'newer passcode');
  await vault.flush();
  // Only the restore may fail, and not the save before it.
  const replace = backups.restore.bind(backups);
  vi.spyOn(backups, 'restore').mockImplementation(async (...args) => {
    mkdirSync(`${paths.vaultFile}.tmp`);
    return replace(...args).finally(() => rmdirSync(`${paths.vaultFile}.tmp`));
  });
  expect(await restore('correct horse')).toMatchObject({ ok: false, message: expect.stringContaining('your data is as it was') });
  expect(log).toHaveBeenCalled(); expect(vault.state()).toBe('locked');
  expect(await vault.unlock('newer passcode')).toEqual({ ok: true }); expect(titles()).toEqual(['backed up', 'since then']);
});

it('a quit during the secret check refuses the restore, and one during the restore waits for it', async () => {
  const check = vault.opensWith.bind(vault);
  vi.spyOn(vault, 'opensWith').mockImplementationOnce(async (...args) => {
    const result = await check(...args);
    quitting = true;
    return result;
  });
  expect(await restore('correct horse')).toMatchObject({ ok: false, message: expect.stringContaining('is closing') });
  expect(held).toEqual([]); expect(asides()).toEqual([]); expect(vault.state()).toBe('unlocked');

  quitting = false;
  const replace = backups.restore.bind(backups);
  vi.spyOn(backups, 'restore').mockImplementation((...args) => {
    quitting = true;
    return replace(...args);
  });
  const answer = restore('correct horse');
  await vi.waitFor(() => expect(held).toHaveLength(1));
  await held[0];
  expect(await answer).toEqual({ ok: true, value: { ok: true } });
  expect(vault.state()).toBe('locked'); // so the quit has nothing more to save
  await vault.unlock('correct horse'); expect(titles()).toEqual(['backed up']);
});

it('the last backup is known after a restart', async () => {
  const [{ createdAt }] = await backups.list();
  registerBackupHandlers({
    vault,
    backups: new Backups({ paths, getBackupDir: () => paths.defaultBackupDir, clock: { now: () => new Date() }, appVersion: '0.1.0' }),
  } as Parameters<typeof registerBackupHandlers>[0]);
  expect(await ask('backup:status')).toEqual({ ok: true, value: { lastOkAt: createdAt, lastError: null } });
});
