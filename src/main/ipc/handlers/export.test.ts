import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { resolvePaths } from '../../paths';
import { Vault } from '../../vault/vault';
import { configureIpc } from '../register';
import { registerExportHandlers } from './export';
import { registerVaultHandlers } from './vault';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Listener>() }));

vi.mock('electron', () => ({
  app: { isPackaged: true, getVersion: () => '0.1.0' },
  BrowserWindow: {},
  dialog: {},
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
  shell: {},
}));

let root: string;
let vault: Vault;
let held: Promise<unknown>[];

const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);

beforeEach(async () => {
  held = [];
  root = mkdtempSync(join(tmpdir(), 'th-export-handler-'));
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), {
    kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 },
  });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  registerExportHandlers(vault, (work) => {
    held.push(work);
    return work;
  });
  registerVaultHandlers({
    vault,
    lock: () => vault.lock(),
    backups: { list: async () => [], removeAll: async () => ({ kept: 0 }), whileKeeping: (_id, work) => work() },
    backUpNow: async () => ({ ok: false, error: '' }),
    holdQuit: (work) => work,
  });
  await vault.create('correct horse', generateRecoveryCode());
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('says whether the passcode is right', async () => {
  expect(await ask('vault:checkPasscode', { passcode: 'correct horse' })).toEqual({ ok: true, value: { ok: true } });
  expect(await ask('vault:checkPasscode', { passcode: 'wrong horse' })).toEqual({ ok: true, value: { ok: false } });
});

it('checking the passcode while a lock is under way does not open the vault again', async () => {
  const locking = vault.lock();
  const check = ask('vault:checkPasscode', { passcode: 'correct horse' });
  await Promise.all([locking, check]);
  expect(vault.state()).toBe('locked');
});

it('makes a quit wait until the export has been written', async () => {
  const exporting = ask('export:all', { passcode: 'correct horse', targetDir: root });
  expect(held).toHaveLength(1);
  await held[0];
  const folder = readdirSync(root).find((name) => name.startsWith("Teacher's Helper export"))!;
  expect(readdirSync(join(root, folder)).sort()).toEqual(['README.txt', 'database.sqlite', 'tables']);
  expect(await exporting).toMatchObject({ ok: true, value: { ok: true, fileCount: 41 } });
});
