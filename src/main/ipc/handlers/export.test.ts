import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { resolvePaths } from '../../paths';
import { Attachments, newFileKey } from '../../vault/attachments';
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
let attachments: Attachments;
let held: Promise<unknown>[];

const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);

beforeEach(async () => {
  held = [];
  root = mkdtempSync(join(tmpdir(), 'th-export-handler-'));
  const paths = resolvePaths(join(root, 'user'), join(root, 'documents'));
  vault = new Vault(paths, {
    kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 },
  });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  attachments = new Attachments({ dir: paths.attachmentsDir });
  registerExportHandlers({ vault, attachments }, (work) => {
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
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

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

const exportsIn = () => readdirSync(root).filter((name) => name.startsWith("Teacher's Helper export"));
const exportNow = () => ask('export:all', { passcode: 'correct horse', targetDir: root });

/** A made-up student with a work sample for each of these titles. */
async function addSamples(...titles: string[]) {
  vault.write((db) => db.run("INSERT INTO student(id, code, name, sort_name, created_at) VALUES('ana', 'AAAA', 'Ana Ruiz', '', '')"), []);
  for (const title of titles) {
    const key = newFileKey();
    await attachments.write(title, 'file', key, Buffer.from(`bytes of ${title}`));
    vault.write(
      (db) =>
        db.run("INSERT INTO sample(id, student_id, title, type, bytes, day, at, key) VALUES(?1, 'ana', ?1, 'image/jpeg', 1, '2027-01-04', '', ?2)", [title, key]),
      [],
    );
  }
}

it('writes the decrypted work samples, and logs no name for one that is damaged', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  await addSamples('good', 'damaged');
  writeFileSync(join(root, 'user/attachments/damaged.tha'), 'nothing');
  expect(await exportNow()).toMatchObject({ ok: true, value: { ok: true } });
  const folder = join(root, exportsIn()[0]!);
  expect(readFileSync(join(folder, 'work samples/Ana Ruiz/good.jpg'), 'utf8')).toBe('bytes of good');
  expect(readdirSync(join(folder, 'work samples/Ana Ruiz'))).toEqual(['good.jpg']);
  expect(logged).toHaveBeenCalled();
  expect(logged.mock.calls.flat().map(String).join()).not.toMatch(/Ana|damaged\./);
});

it('is ended by a lock, which does not wait for it, and leaves nothing', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  await addSamples('one', 'two', 'three');
  const read = attachments.read.bind(attachments);
  let goOn = () => {};
  const reading = new Promise<void>((started) => {
    vi.spyOn(attachments, 'read').mockImplementation(async (...args) => {
      started();
      await new Promise<void>((done) => (goOn = done));
      return read(...args);
    });
  });
  const exporting = exportNow();
  await reading;
  expect(exportsIn()).toHaveLength(1);
  await vault.lock();
  expect(vault.state()).toBe('locked');
  goOn();
  expect(await exporting).toEqual({ ok: true, value: { ok: false, reason: 'locked' } });
  expect(exportsIn()).toEqual([]);
  expect(attachments.read).toHaveBeenCalledTimes(1);
  expect(logged.mock.calls.flat().map(String).join()).not.toMatch(/Ana|one|two/);
});

it('logs only the code of a failure, as its message holds a path', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const gone = join(root, 'Ana Ruiz');
  expect(await ask('export:all', { passcode: 'correct horse', targetDir: gone })).toEqual({
    ok: true,
    value: { ok: false, reason: 'write-failed' },
  });
  expect(logged.mock.calls).toEqual([['The export could not be written', 'ENOENT']]);
});
