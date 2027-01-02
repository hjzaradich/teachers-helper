import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { link, open, readFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptBytes, encryptBytes } from '../crypto/envelope';
import { IntegrityError } from '../crypto/errors';
import { unlockWithPasscode, type KdfParams, type KeyFile } from '../crypto/keyfile';
import { generateRecoveryCode } from '../crypto/recovery-code';
import { resolvePaths, type Paths } from '../paths';
import { Attachments, newFileKey } from './attachments';
import { Backups } from './backup';
import { Db } from './db';
import { latestVersion, MIGRATIONS, type Migration } from './migrations';
import { Vault, VaultLockedError } from './vault';

// Real files throughout; a test can make `link` fail, or look at the files at each `open`.
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  const { link, open, readFile, rename, rm } = actual;
  return { ...actual, link: vi.fn(link), open: vi.fn(open), readFile: vi.fn(readFile), rename: vi.fn(rename), rm: vi.fn(rm) };
});

const FAST: KdfParams = { name: 'scrypt', N: 1024, r: 8, p: 1 };
const CORRUPT = { ok: false, reason: 'corrupt' };
const KEYS_UNUSABLE = { ok: false, reason: 'keys-unusable' };
const WRONG = { ok: false, reason: 'wrong-passcode' };
const next: Migration = { version: latestVersion() + 1, name: 'next', up: (db) => db.run('CREATE TABLE t2(x)') };
const code = generateRecoveryCode();
let root: string;
let paths: Paths;
let v: Vault;

const addTask = (vault: Vault, title: string) =>
  vault.write((db) => db.run("INSERT INTO task(id,title,created_at) VALUES(?,?,'2027-01-04')", [title, title]), ['task']);
const titles = (vault: Vault) =>
  vault.read((db) => db.all<{ title: string }>('SELECT title FROM task ORDER BY title')).map((t) => t.title);
const readKeys = () => JSON.parse(readFileSync(paths.keysFile, 'utf8')) as KeyFile;
const truncateVault = () => writeFileSync(paths.vaultFile, readFileSync(paths.vaultFile).subarray(0, 10));
/** Alters one character of the key that the recovery code opens. The file still looks whole. */
const damageRecovery = (path: string) => {
  const keys = JSON.parse(readFileSync(path, 'utf8')) as KeyFile;
  const { wrapped } = keys.recovery;
  keys.recovery.wrapped = `${wrapped.slice(0, 40)}${wrapped[40] === 'A' ? 'B' : 'A'}${wrapped.slice(41)}`;
  writeFileSync(path, JSON.stringify(keys, null, 2));
};
const damagedFiles = () => readdirSync(paths.userData).filter((name) => name.startsWith('vault.damaged-'));
/** Replaces the data file with these bytes, correctly encrypted. */
const replaceContents = (change: (plain: Buffer) => Uint8Array) => {
  const key = unlockWithPasscode(readKeys(), 'correct horse');
  const plain = decryptBytes(key, readFileSync(paths.vaultFile), 'vault');
  writeFileSync(paths.vaultFile, encryptBytes(key, change(plain), 'vault'));
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'th-vault-'));
  paths = resolvePaths(join(root, 'user'), join(root, 'documents'));
  v = new Vault(paths, { kdf: FAST });
});
afterEach(async () => {
  await v.flush().catch(() => {});
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe('Vault', () => {
  it('creates, locks and unlocks', async () => {
    expect(v.state()).toBe('none');
    await v.create('correct horse', code); expect(v.state()).toBe('unlocked');
    await v.lock(); expect(v.state()).toBe('locked');
    expect(() => v.read((db) => db.all('SELECT 1'))).toThrow(VaultLockedError);
    expect(await v.unlock('wrong horse')).toEqual({ ok: false, reason: 'wrong-passcode' });
    expect(await v.unlock('correct horse')).toEqual({ ok: true });
  });

  it('rejects a short passcode', async () => { await expect(v.create('abc12', code)).rejects.toThrow(); expect(v.state()).toBe('none'); });

  it('never overwrites an existing vault', async () => {
    await v.create('correct horse', code); await v.lock();
    const before = readFileSync(paths.vaultFile);
    await expect(new Vault(paths, { kdf: FAST }).create('another pass', generateRecoveryCode())).rejects.toThrow();
    expect(readFileSync(paths.vaultFile).equals(before)).toBe(true);
  });

  it('keeps data across a restart and never writes it in the clear', async () => {
    await v.create('correct horse', code);
    v.write((db) => db.run("INSERT INTO task(id,title,created_at) VALUES('1','Ask office about roster export','2027-01-04')"), ['task']);
    await v.flush();
    const raw = readFileSync(paths.vaultFile);
    expect(raw.subarray(0, 4).toString()).toBe('THV1');
    expect(raw.includes('roster export')).toBe(false); expect(raw.includes('SQLite format 3')).toBe(false);
    const again = new Vault(paths, { kdf: FAST }); expect(again.state()).toBe('locked');
    await again.unlock('correct horse');
    expect(again.read((db) => db.get<{ title: string }>('SELECT title FROM task'))!.title).toBe('Ask office about roster export');
  });

  it('the recovery code sets a new passcode', async () => {
    await v.create('correct horse', code); await v.lock();
    expect(await v.unlockWithRecovery(code.toLowerCase(), 'new passcode')).toEqual({ ok: true });
    await v.lock();
    expect((await v.unlock('correct horse')).ok).toBe(false); expect((await v.unlock('new passcode')).ok).toBe(true);
  });

  it('changes the passcode only with the current one', async () => {
    await v.create('correct horse', code);
    expect(await v.changePasscode('nope', 'another one')).toBe(false);
    expect(await v.changePasscode('correct horse', 'another one')).toBe(true);
    expect(v.verifyPasscode('another one')).toBe(true);
  });

  it('reports a damaged file and recovers from a snapshot', async () => {
    await v.create('correct horse', code);
    v.write((db) => db.run("INSERT INTO task(id,title,created_at) VALUES('1','kept','2027-01-04')"), ['task']);
    await v.lock();
    writeFileSync(paths.vaultFile, readFileSync(paths.vaultFile).subarray(0, 10));
    expect(await v.unlock('correct horse')).toEqual({ ok: false, reason: 'corrupt' });
    const options = await v.recoverOptions(); expect(options.length).toBeGreaterThanOrEqual(1);
    expect(await v.recoverFrom(options[0].id, 'correct horse')).toEqual({ ok: true });
    expect(v.read((db) => db.get<{ title: string }>('SELECT title FROM task'))!.title).toBe('kept');
  });

  it('replaces every snapshot with one of the data as it is now, so that what was deleted is gone from them', async () => {
    await v.create('correct horse', code);
    addTask(v, 'to be deleted');
    await v.lock();
    await v.unlock('correct horse');
    v.write((db) => db.run('DELETE FROM task'), ['task']);
    await v.renewSnapshots();
    const [only, ...more] = await v.recoverOptions();
    expect(more).toEqual([]);
    await v.lock();
    writeFileSync(paths.vaultFile, 'garbage');
    await v.recoverFrom(only.id, 'correct horse');
    expect(titles(v)).toEqual([]);
    await v.lock();
    await expect(v.renewSnapshots()).rejects.toThrow(VaultLockedError);
  });

  it('gives attachments 30 more days when a snapshot is put back, as it may not know them', async () => {
    await v.create('correct horse', code);
    await v.lock();
    mkdirSync(paths.attachmentsDir);
    const file = join(paths.attachmentsDir, 'a.tha');
    writeFileSync(file, 'x');
    utimesSync(file, new Date(0), new Date(0));
    truncateVault();
    await v.recoverFrom((await v.recoverOptions())[0].id, 'correct horse');
    expect(Date.now() - statSync(file).mtimeMs).toBeLessThan(86_400_000);
  });

  it('stays unlocked when the last save cannot be written', async () => {
    await v.create('correct horse', code);
    v.write((db) => db.run("INSERT INTO task(id,title,created_at) VALUES('1','unsaved','2027-01-04')"), ['task']);
    mkdirSync(paths.vaultFile + '.tmp');                       // makes the write fail
    await expect(v.lock()).rejects.toThrow(); expect(v.state()).toBe('unlocked');
    rmdirSync(paths.vaultFile + '.tmp');
    await v.lock(); expect(v.state()).toBe('locked');
  });

  it('refuses a file from a newer version and leaves it untouched', async () => {
    const newer = new Vault(paths, { kdf: FAST, migrations: [...MIGRATIONS, { ...next, name: 'future', up: () => {} }] });
    await newer.create('correct horse', code); await newer.lock();
    const before = readFileSync(paths.vaultFile);
    expect(await new Vault(paths, { kdf: FAST }).unlock('correct horse')).toEqual({ ok: false, reason: 'newer-version' });
    expect(readFileSync(paths.vaultFile).equals(before)).toBe(true);
  });

  it('snapshots and calls beforeMigrate before upgrading an older file', async () => {
    await v.create('correct horse', code); await v.lock();
    const calls: string[] = [];
    const upgraded = new Vault(paths, { kdf: FAST, migrations: [...MIGRATIONS, next],
      beforeMigrate: async () => { calls.push('backup'); } });
    const snapshotsBefore = readdirSync(paths.snapshotsDir).length;
    expect(await upgraded.unlock('correct horse')).toEqual({ ok: true });
    expect(calls).toEqual(['backup']); expect(readdirSync(paths.snapshotsDir).length).toBeGreaterThan(snapshotsBefore);
  });
});

describe('Vault setup', () => {
  it('rejects a malformed recovery code and writes nothing', async () => {
    await expect(v.create('correct horse', 'ABCD-1234')).rejects.toThrow();
    expect(existsSync(paths.keysFile)).toBe(false); expect(existsSync(paths.vaultFile)).toBe(false);
  });

  it('can be tried again after the data file could not be written', async () => {
    mkdirSync(paths.vaultFile + '.tmp', { recursive: true });
    await expect(v.create('correct horse', code)).rejects.toThrow();
    expect(v.state()).toBe('none'); expect(existsSync(paths.keysFile)).toBe(false);
    expect(() => v.read(() => 1)).toThrow(VaultLockedError);
    rmdirSync(paths.vaultFile + '.tmp');
    await v.create('correct horse', code); expect(v.state()).toBe('unlocked');
  });

  it('refuses when there is a data file without its keys', async () => {
    mkdirSync(paths.userData); writeFileSync(paths.vaultFile, 'precious');
    expect(v.state()).toBe('locked');
    await expect(v.create('correct horse', code)).rejects.toThrow();
    expect(readdirSync(paths.userData)).toEqual(['vault.thdb']); expect(readFileSync(paths.vaultFile, 'utf8')).toBe('precious');
  });

  it('starts over after an interrupted setup, and keeps its keys file', async () => {
    const clock = { now: () => new Date('2027-01-04T12:00:00Z') };
    mkdirSync(paths.userData);
    for (const keys of ['first', 'second']) {
      writeFileSync(paths.keysFile, keys);
      const vault = new Vault(paths, { kdf: FAST, clock }); expect(vault.state()).toBe('none');
      await vault.create('correct horse', code); expect(vault.state()).toBe('unlocked');
      rmSync(paths.vaultFile); rmSync(paths.keysFile); rmSync(paths.keysCopyFile);
    }
    const kept = readdirSync(paths.userData).sort();
    expect(kept).toEqual(['vault.keys.interrupted-20270104T120000000Z.json', 'vault.keys.interrupted-20270104T120000001Z.json']);
    expect(kept.map((f) => readFileSync(join(paths.userData, f), 'utf8'))).toEqual(['first', 'second']);
  });

  it('two setups at once make one vault', async () => {
    const results = await Promise.allSettled([v.create('correct horse', code), v.create('another pass', code)]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect(v.state()).toBe('unlocked'); expect(v.verifyPasscode('correct horse')).toBe(true);
  });

  it('unlock rejects when there is no vault', async () => {
    await expect(v.unlock('correct horse')).rejects.toThrow('no vault');
  });
});

describe('Vault events and writes', () => {
  it('announces state, changes, saves and failed saves', async () => {
    const seen: unknown[] = [];
    v.on('state', (s) => seen.push(s)); v.on('changed', (t) => seen.push(t));
    v.on('saved', () => seen.push('saved')); v.on('save-error', (e) => seen.push(e instanceof Error));
    await v.create('correct horse', code);
    addTask(v, 'a');
    mkdirSync(paths.vaultFile + '.tmp'); await expect(v.flush()).rejects.toThrow(); rmdirSync(paths.vaultFile + '.tmp');
    await v.lock(); await v.unlock('correct horse');
    expect(seen).toEqual(['unlocked', ['task'], true, 'saved', 'locked', 'unlocked']);
  });

  it('a write that throws changes nothing and announces nothing', async () => {
    await v.create('correct horse', code);
    const changed = vi.fn(); v.on('changed', changed);
    expect(() => v.write((db) => { db.run("INSERT INTO task(id,title,created_at) VALUES('1','x','')"); throw new Error('no'); }, ['task'])).toThrow('no');
    expect(titles(v)).toEqual([]); expect(changed).not.toHaveBeenCalled();
  });

  it('a listener that throws does not break the vault', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    v.on('state', () => { throw new Error('listener'); });
    await v.create('correct horse', code); await v.lock();
    expect(v.state()).toBe('locked'); expect(log).toHaveBeenCalledTimes(2);
  });
});

describe('Vault lock', () => {
  it('saves a change that arrives while it is locking', async () => {
    await v.create('correct horse', code); addTask(v, 'before');
    v.once('saved', () => addTask(v, 'during'));
    await v.lock();
    expect(v.state()).toBe('locked'); expect(() => addTask(v, 'after')).toThrow(VaultLockedError);
    await v.unlock('correct horse'); expect(titles(v)).toEqual(['before', 'during']);
    truncateVault(); const again = new Vault(paths, { kdf: FAST });
    await again.recoverFrom((await again.recoverOptions())[0].id, 'correct horse');
    expect(titles(again)).toEqual(['before', 'during']);           // the last snapshot has it too
  });

  it('overlapping locks share one, and locking a locked vault does nothing', async () => {
    await v.lock(); expect(v.state()).toBe('none');
    await v.create('correct horse', code); addTask(v, 'a');
    const states: string[] = []; v.on('state', (s) => states.push(s));
    await Promise.all([v.lock(), v.lock()]); await v.lock();
    expect(states).toEqual(['locked']); expect(await v.recoverOptions()).toHaveLength(1);
  });

  it.each<[string, () => void]>([
    ['the data file was deleted', () => rmSync(paths.vaultFile)],
    ['the data file was garbled', () => writeFileSync(paths.vaultFile, 'garbage '.repeat(50))],
    ['the keys file was deleted', () => rmSync(paths.keysFile)],
    ['the keys file was garbled', () => writeFileSync(paths.keysFile, '{')],
    ['the whole folder was deleted', () => rmSync(paths.userData, { recursive: true })],
  ])('puts back what is needed when %s while unlocked', async (_name, damage) => {
    await v.create('first passcode', code); await v.changePasscode('first passcode', 'correct horse');
    addTask(v, 'kept'); await v.flush();
    damage(); await v.lock();
    const [newest] = await v.recoverOptions();                         // the one this lock took, after the damage
    const again = new Vault(paths, { kdf: FAST });
    expect(await again.unlock('correct horse')).toEqual({ ok: true }); expect(titles(again)).toEqual(['kept']);
    await again.lock(); rmSync(paths.vaultFile);
    expect(await again.recoverFrom(newest.id, 'correct horse')).toEqual({ ok: true }); expect(titles(again)).toEqual(['kept']);
  });

  it('puts back the passcode set with the recovery code', async () => {
    await v.create('correct horse', code); await v.lock();
    await v.unlockWithRecovery(code, 'new passcode'); rmSync(paths.keysFile);
    await v.lock(); expect(await v.unlock('new passcode')).toEqual({ ok: true });
    await v.unlockWithRecovery(code, 'newer passcode'); rmSync(paths.keysFile);   // while already unlocked
    await v.lock(); expect(await v.unlock('newer passcode')).toEqual({ ok: true });
  });

  it.each(['vaultFile', 'keysFile'] as const)('stays unlocked when a missing %s cannot be put back', async (file) => {
    await v.create('correct horse', code); addTask(v, 'kept'); await v.flush();
    rmSync(paths[file]); mkdirSync(paths[file] + '.tmp');
    await expect(v.lock()).rejects.toThrow(); expect(v.state()).toBe('unlocked'); expect(titles(v)).toEqual(['kept']);
    rmdirSync(paths[file] + '.tmp'); await v.lock(); expect(await v.unlock('correct horse')).toEqual({ ok: true });
  });

  it('a lock asked for after an unlock still locks', async () => {
    await v.create('correct horse', code);
    await Promise.all([v.lock(), v.unlock('correct horse'), v.lock()]);
    expect(v.state()).toBe('locked');
  });
});

describe('Vault unlock', () => {
  beforeEach(async () => { await v.create('correct horse', code); addTask(v, 'kept'); await v.lock(); });

  it('two unlocks at once open one database', async () => {
    const open = vi.spyOn(Db, 'open');
    expect(await Promise.all([v.unlock('correct horse'), v.unlock('correct horse'), v.unlock('wrong horse')]))
      .toEqual([{ ok: true }, { ok: true }, WRONG]);
    expect(open).toHaveBeenCalledTimes(1);
    addTask(v, 'new'); await v.lock(); await v.unlock('correct horse');
    expect(titles(v)).toEqual(['kept', 'new']);
  });

  it('clears half-written files left by a crash', async () => {
    const stale = [paths.vaultFile + '.tmp', paths.keysFile + '.tmp', paths.keysCopyFile + '.tmp', join(paths.snapshotsDir, 'vault-20270104T120000000Z.thdb.tmp')];
    for (const file of stale) writeFileSync(file, 'half');
    expect(await v.unlock('correct horse')).toEqual({ ok: true }); expect(titles(v)).toEqual(['kept']);
    expect(stale.filter((file) => existsSync(file))).toEqual([]);
  });

  const withKdf = (kdf: object) => (k: KeyFile) => JSON.stringify({ ...k, kdf: { ...k.kdf, ...kdf } });
  it.each<[string, (k: KeyFile) => string]>([
    ['not JSON', () => '{"version":1,'],
    ['empty', () => ''],
    ['null', () => 'null'],
    ['no passcode part', (k) => JSON.stringify({ ...k, passcode: undefined })],
    ['no salt', (k) => JSON.stringify({ ...k, passcode: { wrapped: k.passcode.wrapped } })],
    ['a short wrapped key', (k) => JSON.stringify({ ...k, passcode: { ...k.passcode, wrapped: 'AAAA' } })],
    ['another version', (k) => JSON.stringify({ ...k, version: 2 })],
    ['a short salt', (k) => JSON.stringify({ ...k, recovery: { ...k.recovery, salt: 'AAAA' } })],
    ['another kdf', withKdf({ name: 'md5' })],
    ['N that is not a power of two', withKdf({ N: 1000 })],
    ['a huge N', withKdf({ N: 2 ** 40 })],
    ['a huge r', withKdf({ r: 2 ** 20 })],
    ['a huge p', withKdf({ p: 2 ** 20 })],
    ['a negative r', withKdf({ r: -8 })],
    ['N as text', withKdf({ N: '1024' })],
  ])('two keys files with %s are unusable, not a wrong passcode', async (_name, damage) => {
    writeFileSync(paths.keysFile, damage(readKeys())); writeFileSync(paths.keysCopyFile, readFileSync(paths.keysFile));
    const before = readFileSync(paths.keysFile);
    expect(await v.unlock('correct horse')).toEqual(KEYS_UNUSABLE);
    expect(await v.unlockWithRecovery(code, 'new passcode')).toEqual(KEYS_UNUSABLE);
    expect(await v.recoverFrom((await v.recoverOptions())[0].id, 'correct horse')).toEqual(KEYS_UNUSABLE);
    expect(() => v.verifyPasscode('correct horse')).toThrow(IntegrityError);
    await expect(v.changePasscode('correct horse', 'another one')).rejects.toThrow(IntegrityError);
    expect(readFileSync(paths.keysFile).equals(before)).toBe(true); expect(damagedFiles()).toEqual([]);
  });

  it.each([
    ['the data file', ['vaultFile'], CORRUPT],
    ['both keys files', ['keysFile', 'keysCopyFile'], KEYS_UNUSABLE],
  ] as const)('without %s it is locked and says why, and setup is refused', async (_name, files, reason) => {
    for (const file of files) rmSync(paths[file]);
    const before = readdirSync(paths.userData);
    expect(v.state()).toBe('locked'); expect(await v.unlock('correct horse')).toEqual(reason);
    await expect(v.create('another pass', code)).rejects.toThrow();
    expect(readdirSync(paths.userData)).toEqual(before);
  });

  it('keeps unknown fields in the keys file', async () => {
    writeFileSync(paths.keysFile, JSON.stringify({ ...readKeys(), hint: 'later' }));
    expect(await v.changePasscode('correct horse', 'another one')).toBe(true);
    expect(readKeys()).toMatchObject({ hint: 'later' }); expect((await v.unlock('another one')).ok).toBe(true);
  });

  it.each([
    ['no bytes', () => Buffer.alloc(0)],
    ['something else', () => Buffer.from('not a database at all, only text '.repeat(40))],
  ])('a data file that decrypts to %s is corrupt', async (_name, contents) => {
    replaceContents(contents);
    expect(await v.unlock('correct horse')).toEqual(CORRUPT); expect(v.state()).toBe('locked');
  });

  it('a short new passcode is refused everywhere, and the old one still works', async () => {
    await expect(v.unlockWithRecovery(code, 'abc12')).rejects.toThrow();
    await expect(v.changePasscode('correct horse', 'abc12')).rejects.toThrow();
    await expect(v.changePasscode('correct horse', '\u{1F9EC}'.repeat(5))).rejects.toThrow();
    expect(v.verifyPasscode('correct horse')).toBe(true); expect(v.state()).toBe('locked');
  });
});

describe('Vault upgrade', () => {
  const migrations = [...MIGRATIONS, next];
  beforeEach(async () => { await v.create('correct horse', code); addTask(v, 'kept'); await v.lock(); });

  it('saves the upgraded data, and snapshots the file as it was', async () => {
    const before = readFileSync(paths.vaultFile);
    const beforeMigrate = vi.fn(async () => { expect(readFileSync(paths.vaultFile).equals(before)).toBe(true); });
    const first = new Vault(paths, { kdf: FAST, migrations, beforeMigrate });
    await first.unlock('correct horse');
    expect(readFileSync((await first.recoverOptions())[0].path).equals(before)).toBe(true);
    const second = new Vault(paths, { kdf: FAST, migrations, beforeMigrate });
    await second.unlock('correct horse');
    expect(second.read((db) => db.userVersion())).toBe(next.version); expect(titles(second)).toEqual(['kept']);
    expect(beforeMigrate).toHaveBeenCalledTimes(1);
  });

  // An IntegrityError from these steps says nothing about the data file.
  const fail = () => { throw new IntegrityError('backup failed'); };
  it.each([
    ['beforeMigrate', { migrations, beforeMigrate: async () => fail() }],
    ['the migration', { migrations: [...MIGRATIONS, { ...next, up: fail }] }],
  ])('rejects and changes nothing when %s throws', async (_name, opts) => {
    const files = [paths.vaultFile, paths.keysFile];
    const before = files.map((f) => readFileSync(f, 'base64'));
    const failing = new Vault(paths, { kdf: FAST, ...opts });
    await expect(failing.unlock('correct horse')).rejects.toThrow('backup failed');
    await expect(failing.unlockWithRecovery(code, 'new passcode')).rejects.toThrow('backup failed');
    expect(failing.state()).toBe('locked'); expect(files.map((f) => readFileSync(f, 'base64'))).toEqual(before);
    expect(await v.unlock('correct horse')).toEqual({ ok: true });
  });

  it('opens even if the upgraded data cannot be saved yet, and says so', async () => {
    const upgraded = new Vault(paths, { kdf: FAST, migrations, beforeMigrate: async () => mkdirSync(paths.vaultFile + '.tmp') });
    const failed = vi.fn(); upgraded.on('save-error', failed);
    expect(await upgraded.unlock('correct horse')).toEqual({ ok: true });
    expect(failed).toHaveBeenCalledTimes(1); expect(titles(upgraded)).toEqual(['kept']);
    rmdirSync(paths.vaultFile + '.tmp'); await upgraded.lock();
    expect((await v.unlock('correct horse'))).toEqual({ ok: false, reason: 'newer-version' });
  });
});

describe('Vault recovery', () => {
  beforeEach(async () => { await v.create('correct horse', code); addTask(v, 'kept'); await v.lock(); });

  it('a recovery code that is wrong or malformed changes nothing', async () => {
    for (const wrong of [generateRecoveryCode(), 'hello', '']) {
      expect(await v.unlockWithRecovery(wrong, 'new passcode')).toEqual(WRONG);
    }
    expect(v.verifyPasscode('correct horse')).toBe(true); expect(v.state()).toBe('locked');
  });

  it('saves the new passcode for a damaged file, so a snapshot can be restored with it', async () => {
    truncateVault();
    expect(await v.unlockWithRecovery(code, 'new passcode')).toEqual(CORRUPT);
    expect(await v.recoverFrom((await v.recoverOptions())[0].id, 'new passcode')).toEqual({ ok: true });
    expect(titles(v)).toEqual(['kept']);
  });

  it('changes nothing on disk for a file from a newer version', async () => {
    const newer = new Vault(paths, { kdf: FAST, migrations: [...MIGRATIONS, next] });
    await newer.unlock('correct horse'); await newer.lock();
    const files = [paths.vaultFile, paths.keysFile];
    const before = files.map((f) => readFileSync(f, 'base64'));
    const refused = { ok: false, reason: 'newer-version' };
    expect(await v.unlockWithRecovery(code, 'new passcode')).toEqual(refused);
    expect(await v.recoverFrom((await v.recoverOptions())[0].id, 'correct horse')).toEqual(refused);
    expect(files.map((f) => readFileSync(f, 'base64'))).toEqual(before); expect(damagedFiles()).toEqual([]);
  });

  it('keeps every damaged file, even at the same moment', async () => {
    const clock = { now: () => new Date('2027-01-04T12:00:00Z') };
    for (const contents of ['first', 'second']) {
      writeFileSync(paths.vaultFile, contents);
      const vault = new Vault(paths, { kdf: FAST, clock });
      expect(await vault.recoverFrom((await vault.recoverOptions())[0].id, 'correct horse')).toEqual({ ok: true });
    }
    expect(damagedFiles()).toEqual(['vault.damaged-20270104T120000000Z.thdb', 'vault.damaged-20270104T120000001Z.thdb']);
    expect(damagedFiles().map((f) => readFileSync(join(paths.userData, f), 'utf8'))).toEqual(['first', 'second']);
  });

  it('recovers when the data file is missing', async () => {
    rmSync(paths.vaultFile);
    expect(await v.recoverFrom((await v.recoverOptions())[0].id, 'correct horse')).toEqual({ ok: true });
    expect(titles(v)).toEqual(['kept']); expect(damagedFiles()).toEqual([]);
  });

  it('copies the damaged file where a second name for it is not supported', async () => {
    writeFileSync(paths.vaultFile, 'damaged');
    vi.mocked(link).mockRejectedValueOnce(Object.assign(new Error('not supported'), { code: 'ENOTSUP' }));
    expect(await v.recoverFrom((await v.recoverOptions())[0].id, 'correct horse')).toEqual({ ok: true });
    expect(titles(v)).toEqual(['kept']);
    expect(damagedFiles().map((f) => readFileSync(join(paths.userData, f), 'utf8'))).toEqual(['damaged']);
  });

  it('leaves the damaged file in place when the snapshot is bad too, or the passcode is wrong', async () => {
    truncateVault(); const before = readFileSync(paths.vaultFile);
    const [snapshot] = await v.recoverOptions();
    expect(await v.recoverFrom(snapshot.id, 'wrong horse')).toEqual(WRONG);
    writeFileSync(snapshot.path, 'bad');
    expect(await v.recoverFrom(snapshot.id, 'correct horse')).toEqual(CORRUPT);
    await expect(v.recoverFrom('../vault.keys.json', 'correct horse')).rejects.toThrow();
    expect(readFileSync(paths.vaultFile).equals(before)).toBe(true); expect(damagedFiles()).toEqual([]);
  });

  it('will not replace the data file while it is open', async () => {
    await v.unlock('correct horse');
    await expect(v.recoverFrom((await v.recoverOptions())[0].id, 'correct horse')).rejects.toThrow();
    expect(v.state()).toBe('unlocked'); expect(damagedFiles()).toEqual([]);
  });
});

describe('Vault and a backup', () => {
  const files = () => ({ vaultFile: join(root, 'copy.thdb'), keysFile: join(root, 'copy.keys.json') });
  const copyFiles = () => {
    writeFileSync(files().vaultFile, readFileSync(paths.vaultFile)); writeFileSync(files().keysFile, readFileSync(paths.keysFile));
  };
  beforeEach(async () => { await v.create('correct horse', code); addTask(v, 'kept'); await v.flush(); copyFiles(); });

  it('tells whether the passcode or the recovery code opens it, and leaves the open data alone', async () => {
    addTask(v, 'unsaved');
    const temp = paths.vaultFile + '.tmp'; writeFileSync(temp, 'a save in progress');
    expect(await v.opensWith(files(), 'correct horse')).toEqual({ ok: true, value: 'passcode' });
    expect(await v.opensWith(files(), code.toLowerCase().replaceAll('-', ' '))).toEqual({ ok: true, value: 'recovery-code' });
    for (const wrong of ['wrong horse', generateRecoveryCode(), '']) expect(await v.opensWith(files(), wrong)).toEqual(WRONG);
    expect(existsSync(temp)).toBe(true); expect(titles(v)).toEqual(['kept', 'unsaved']);
  });

  it.each<['vaultFile' | 'keysFile', string]>([
    ['vaultFile', 'garbage'], ['vaultFile', 'THV1' + 'x'.repeat(500)], ['keysFile', '{'],
  ])('repairs a damaged %s before it is copied, with the latest changes', async (file, damage) => {
    addTask(v, 'latest'); writeFileSync(paths[file], damage);
    expect(await v.saveForCopy()).toBe('saved'); copyFiles();
    expect(await v.opensWith(files(), 'correct horse')).toEqual({ ok: true, value: 'passcode' });
    await v.lock(); expect(await v.saveForCopy()).toBe('saved');
    for (const f of ['vaultFile', 'keysFile'] as const) writeFileSync(paths[f], readFileSync(files()[f]));
    await v.unlock('correct horse'); expect(titles(v)).toEqual(['kept', 'latest']);
  });

  it('says whether the files can be copied when saving fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    addTask(v, 'unsaved'); mkdirSync(paths.vaultFile + '.tmp');
    expect(await v.saveForCopy()).toBe('behind');
    writeFileSync(paths.vaultFile, 'garbage'); expect(await v.saveForCopy()).toBe('unusable');
    rmdirSync(paths.vaultFile + '.tmp'); expect(await v.saveForCopy()).toBe('saved');
  });

  it('tells a damaged or incomplete one, and one from a newer version', async () => {
    for (const file of ['vaultFile', 'keysFile'] as const) {
      writeFileSync(files()[file], 'garbage'); expect(await v.opensWith(files(), 'correct horse')).toEqual(CORRUPT);
      rmSync(files()[file]); expect(await v.opensWith(files(), 'correct horse')).toEqual(CORRUPT); copyFiles();
    }
    await v.lock();
    const newer = new Vault(paths, { kdf: FAST, migrations: [...MIGRATIONS, next] });
    await newer.unlock('correct horse'); await newer.lock(); copyFiles();
    expect(await v.opensWith(files(), 'correct horse')).toEqual({ ok: false, reason: 'newer-version' });
  });

  it('lets its files be replaced only while it is locked, and not during an unlock', async () => {
    const step = vi.fn(async () => {});
    await expect(v.whileLocked(step)).rejects.toThrow(); expect(step).not.toHaveBeenCalled();
    await v.lock();
    const order: string[] = [];
    await Promise.all([
      v.whileLocked(async () => { await new Promise((done) => setTimeout(done, 20)); order.push(v.state()); }),
      v.unlock('correct horse').then(() => order.push(v.state())),
    ]);
    expect(order).toEqual(['locked', 'unlocked']);
  });
});

describe('A new recovery code', () => {
  const newCode = generateRecoveryCode();
  const keys = () => [paths.keysFile, paths.keysCopyFile].map((file) => readFileSync(file, 'utf8'));
  beforeEach(async () => { await v.create('correct horse', code); addTask(v, 'kept'); });

  it('opens the data in place of the old one, and the passcode still works', async () => {
    expect(await v.changeRecoveryCode('correct horse', newCode)).toBe(true);
    const [first, copy] = keys(); expect(copy).toBe(first);
    expect(v.verifyPasscode('correct horse')).toBe(true);
    expect(await v.unlockWithRecovery(code, 'new passcode')).toEqual(WRONG);
    await v.lock(); expect(keys()).toEqual([first, first]);   // the repair at a lock does not put the old one back

    const again = new Vault(paths, { kdf: FAST });
    expect(await again.unlockWithRecovery(code, 'new passcode')).toEqual(WRONG);
    expect(await again.unlock('correct horse')).toEqual({ ok: true }); await again.lock();
    expect(await again.unlockWithRecovery(newCode, 'new passcode')).toEqual({ ok: true }); expect(titles(again)).toEqual(['kept']);
    await again.lock();
  });

  it('needs the right passcode and a complete code, or changes nothing', async () => {
    const before = keys();
    expect(await v.changeRecoveryCode('wrong horse', newCode)).toBe(false);
    for (const incomplete of ['', 'ABCD-1234', newCode.slice(0, -1)]) {
      await expect(v.changeRecoveryCode('correct horse', incomplete)).rejects.toThrow('not complete');
    }
    expect(keys()).toEqual(before);
    await v.lock(); expect(keys()).toEqual(before);
    expect(await v.unlockWithRecovery(code, 'new passcode')).toEqual({ ok: true });
  });

  it('that cannot be saved leaves the old one working, and no secret in the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const before = keys(); const inTheWay = `${paths.keysFile}.tmp`;
    mkdirSync(inTheWay);
    mkdirSync(`${paths.keysCopyFile}.tmp`);                  // so that putting the copy back fails too, and is logged
    await expect(v.changeRecoveryCode('correct horse', newCode)).rejects.toThrow();
    expect(log).toHaveBeenCalled();
    for (const secret of [code, newCode, 'correct horse']) expect(inspect(log.mock.calls, { depth: null })).not.toContain(secret);
    rmdirSync(inTheWay); rmdirSync(`${paths.keysCopyFile}.tmp`);
    await v.lock(); expect(keys()).toEqual(before);          // the lock puts the copy back
    expect(await v.unlockWithRecovery(code, 'new passcode')).toEqual({ ok: true });
  });

  it('is not saved when a lock comes first', async () => {
    const before = keys(); const locked = v.lock();
    await expect(v.changeRecoveryCode('correct horse', newCode)).rejects.toThrow(VaultLockedError);
    await locked; expect(keys()).toEqual(before);
    expect(await v.unlockWithRecovery(code, 'new passcode')).toEqual({ ok: true });
  });

  it('takes its turn with a passcode change, so that neither undoes the other', async () => {
    const changes = [v.changePasscode('correct horse', 'newer passcode'), v.changeRecoveryCode('newer passcode', newCode)];
    expect(await Promise.all(changes)).toEqual([true, true]); await v.lock();
    expect(await v.unlock('newer passcode')).toEqual({ ok: true }); await v.lock();
    expect(await v.unlockWithRecovery(newCode, 'third passcode')).toEqual({ ok: true });
  });

  it('does not open a backup from before it; the old one does', async () => {
    await v.flush();
    const backup = { vaultFile: join(root, 'copy.thdb'), keysFile: join(root, 'copy.keys.json') };
    for (const file of ['vaultFile', 'keysFile'] as const) writeFileSync(backup[file], readFileSync(paths[file]));
    await v.changeRecoveryCode('correct horse', newCode);
    expect(await v.opensWith(backup, newCode)).toEqual(WRONG);
    expect(await v.opensWith(backup, code)).toEqual({ ok: true, value: 'recovery-code' });
  });
});

describe('The copy of the keys file', () => {
  const both = () => [paths.keysFile, paths.keysCopyFile].map((file) => readFileSync(file, 'utf8'));
  const expectSame = () => { const [first, copy] = both(); expect(copy).toBe(first); };
  const quietly = () => vi.spyOn(console, 'error').mockImplementation(() => {});
  const copyInTheWay = () => `${paths.keysCopyFile}.tmp`;
  const fresh = () => new Vault(paths, { kdf: FAST });
  beforeEach(async () => { await v.create('correct horse', code); addTask(v, 'kept'); });

  it('is the same after setup, a passcode change and a recovery', async () => {
    expectSame();
    await v.changePasscode('correct horse', 'second pass'); expectSame();
    await v.unlockWithRecovery(code, 'third passcode'); expectSame();
    await v.lock(); await v.unlockWithRecovery(code, 'fourth passcode'); expectSame();
    await v.lock(); expect((await v.unlock('fourth passcode')).ok).toBe(true);
  });

  const damages: [string, (path: string) => void][] = [
    ['missing', (path) => rmSync(path)],
    ['damaged', (path) => writeFileSync(path, '{')],
    ['cut short inside', (path) => writeFileSync(path, JSON.stringify({ ...readKeys(), passcode: { salt: 'AAAA', wrapped: 'AAAA' } }))],
  ];
  for (const file of ['keysFile', 'keysCopyFile'] as const) {
    it.each(damages)(`opens when ${file} is %s, and puts both right`, async (_name, damage) => {
      await v.lock(); const good = both()[0];
      damage(paths[file]);
      const again = fresh(); expect(again.state()).toBe('locked');
      expect(await again.unlock('wrong horse')).toEqual(WRONG);
      expect(await again.unlock('correct horse')).toEqual({ ok: true }); expect(titles(again)).toEqual(['kept']);
      expect(both()).toEqual([good, good]);
    });
  }

  it('opens with the recovery code or from a snapshot when the first is missing', async () => {
    await v.lock(); rmSync(paths.keysFile);
    expect(await v.unlockWithRecovery(code, 'new passcode')).toEqual({ ok: true }); expectSame();
    await v.lock(); rmSync(paths.keysFile); truncateVault();
    expect(await v.unlock('new passcode')).toEqual(CORRUPT);
    expect(await v.recoverFrom((await v.recoverOptions())[0].id, 'new passcode')).toEqual({ ok: true });
    expect(titles(v)).toEqual(['kept']); expectSame();
  });

  it('with snapshots is enough to recover when both other files are gone', async () => {
    await v.lock(); rmSync(paths.keysFile); rmSync(paths.vaultFile);
    const again = fresh(); expect(again.state()).toBe('locked');
    await expect(again.create('another pass', code)).rejects.toThrow('already');
    expect(await again.recoverFrom((await again.recoverOptions())[0].id, 'correct horse')).toEqual({ ok: true });
    expect(titles(again)).toEqual(['kept']);
  });

  it('never wins over a first file that can be read', async () => {
    const old = both()[0];
    await v.changePasscode('correct horse', 'newer passcode'); await v.lock();
    writeFileSync(paths.keysCopyFile, old);
    expect(await v.unlock('correct horse')).toEqual(WRONG);
    expect(await v.unlock('newer passcode')).toEqual({ ok: true }); expectSame();
  });

  it('is put right before the backup that an upgrade makes', async () => {
    await v.lock(); const good = both()[0]; rmSync(paths.keysFile);
    const beforeMigrate = vi.fn(async () => expect(both()).toEqual([good, good]));
    const upgraded = new Vault(paths, { kdf: FAST, migrations: [...MIGRATIONS, next], beforeMigrate });
    expect(await upgraded.unlock('correct horse')).toEqual({ ok: true }); expect(beforeMigrate).toHaveBeenCalledTimes(1);
  });

  it('that cannot be written does not fail a passcode change, and does not keep the old passcode', async () => {
    const log = quietly(); mkdirSync(copyInTheWay());
    expect(await v.changePasscode('correct horse', 'newer passcode')).toBe(true);
    expect(log).toHaveBeenCalled(); expect(existsSync(paths.keysCopyFile)).toBe(false);
    await v.lock(); expect(v.state()).toBe('locked');       // the first file is good, so this may go on
    rmdirSync(copyInTheWay());
    expect(await v.unlock('correct horse')).toEqual(WRONG);
    expect(await v.unlock('newer passcode')).toEqual({ ok: true }); expectSame();
  });

  it('is put right at the next lock, and an outdated one that cannot be replaced is removed', async () => {
    quietly(); const old = both()[0];
    mkdirSync(copyInTheWay()); await v.changePasscode('correct horse', 'newer passcode'); rmdirSync(copyInTheWay());
    await v.lock(); expectSame();
    await v.unlock('newer passcode');
    writeFileSync(paths.keysCopyFile, old); mkdirSync(copyInTheWay());
    await v.lock(); expect(existsSync(paths.keysCopyFile)).toBe(false);
  });

  it('is never older than the first file, whenever a passcode change is cut short', async () => {
    const old = both()[0];
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const read = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : null);
    const seen: unknown[] = [];
    vi.mocked(open).mockImplementation(async (...args) => {
      // What a crash here would leave: first with the new keys about to be put in place, then just after.
      if (String(args[0]).startsWith(join(paths.userData, 'vault.keys'))) seen.push([read(paths.keysFile), read(paths.keysCopyFile)]);
      return actual.open(...args);
    });
    await v.changePasscode('correct horse', 'newer passcode');
    vi.mocked(open).mockImplementation(actual.open);
    const updated = both()[0]; expect(updated).not.toBe(old); expectSame();
    expect(seen).toEqual([[old, null], [updated, null]]);
  });

  it('is back if a passcode change fails, also when it is the only good one', async () => {
    quietly(); const old = both()[0]; const inTheWay = `${paths.keysFile}.tmp`;
    mkdirSync(inTheWay);
    await expect(v.changePasscode('correct horse', 'newer passcode')).rejects.toThrow();
    expect(both()).toEqual([old, old]); expect(v.verifyPasscode('correct horse')).toBe(true);
    rmSync(paths.keysFile);                                  // now the copy is the only good one on disk
    await expect(v.changePasscode('correct horse', 'newer passcode')).rejects.toThrow();
    expect(readFileSync(paths.keysCopyFile, 'utf8')).toBe(old);
    rmdirSync(inTheWay); await v.lock(); expect(both()).toEqual([old, old]);
  });

  it('saves the recovery code when the first file is damaged in a way that the passcode does not show', async () => {
    await v.lock();
    damageRecovery(paths.keysFile);
    expect(await v.unlock('correct horse')).toEqual({ ok: true });
    expect(v.recoveryCodeBroken()).toBe(false);
    await v.lock();
    expect(readFileSync(paths.keysCopyFile, 'utf8')).toBe(readFileSync(paths.keysFile, 'utf8'));
    expect(await v.unlockWithRecovery(code, 'new passcode')).toEqual({ ok: true });
  });

  it('does not stop the passcode from working when both files have that damage, and a new code ends it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await v.lock();
    damageRecovery(paths.keysFile); damageRecovery(paths.keysCopyFile);
    expect(await v.unlock('correct horse')).toEqual({ ok: true });
    expect(log).toHaveBeenCalledWith('The recovery code no longer opens the data');
    expect(v.recoveryCodeBroken()).toBe(true);
    const newCode = generateRecoveryCode();
    expect(await v.changeRecoveryCode('correct horse', newCode)).toBe(true);
    expect(v.recoveryCodeBroken()).toBe(false);
    await v.lock();
    log.mockClear();
    expect(await v.unlock('correct horse')).toEqual({ ok: true }); await v.lock();
    expect(log).not.toHaveBeenCalled();
    expect(await v.unlockWithRecovery(newCode, 'new passcode')).toEqual({ ok: true });
  });

  it('saves the recovery code too when the passcode is forgotten', async () => {
    await v.lock(); damageRecovery(paths.keysFile);
    expect(await v.unlockWithRecovery(generateRecoveryCode(), 'new passcode')).toEqual(WRONG);
    expect(await v.unlockWithRecovery(code, 'new passcode')).toEqual({ ok: true }); await v.lock();
    expect(await v.unlock('correct horse')).toEqual(WRONG);
    expect(await v.unlock('new passcode')).toEqual({ ok: true }); expectSame();
  });

  it('that is cut short does not turn a mistyped code into damaged data', async () => {
    await v.lock();
    const copy = JSON.parse(readFileSync(paths.keysCopyFile, 'utf8')) as KeyFile;
    copy.recovery.wrapped = copy.recovery.wrapped.slice(0, 20);
    writeFileSync(paths.keysCopyFile, JSON.stringify(copy));
    expect(await v.unlockWithRecovery(generateRecoveryCode(), 'new passcode')).toEqual(WRONG);
  });

  it('never brings an old recovery code back', async () => {
    quietly();
    const old = readFileSync(paths.keysCopyFile);
    await v.changeRecoveryCode('correct horse', generateRecoveryCode()); await v.lock();
    writeFileSync(paths.keysCopyFile, old); damageRecovery(paths.keysFile);
    expect(await v.unlockWithRecovery(code, 'new passcode')).toEqual(WRONG);
    expect(await v.unlock('correct horse')).toEqual({ ok: true });
    expect(v.recoveryCodeBroken()).toBe(true); await v.lock();
    expect(await v.unlockWithRecovery(code, 'new passcode')).toEqual(WRONG);
  });

  it('is not used for that damage if it opens with another passcode', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const old = readFileSync(paths.keysCopyFile);
    await v.changePasscode('correct horse', 'another one'); await v.lock();
    writeFileSync(paths.keysCopyFile, old); damageRecovery(paths.keysFile);
    expect(await v.unlock('another one')).toEqual({ ok: true }); await v.lock();
    expect(await v.unlock('correct horse')).toEqual(WRONG);
    expect(await v.unlock('another one')).toEqual({ ok: true });
  });

  it('left by an earlier setup is set aside, not used', async () => {
    const old = both()[0]; await v.flush();
    rmSync(paths.vaultFile); rmSync(paths.keysFile); rmSync(paths.snapshotsDir, { recursive: true, force: true });
    const again = fresh(); expect(again.state()).toBe('none');
    quietly(); mkdirSync(copyInTheWay());                    // not even if its own copy cannot be written
    await again.create('another pass', generateRecoveryCode());
    expect(existsSync(paths.keysCopyFile)).toBe(false);
    const [kept] = readdirSync(paths.userData).filter((name) => name.startsWith('vault.keys.interrupted-'));
    expect(readFileSync(join(paths.userData, kept), 'utf8')).toBe(old);
    rmdirSync(copyInTheWay()); await again.lock(); expectSame();
  });
});

describe('New keys for the data', () => {
  const newCode = generateRecoveryCode();
  const fresh = (p = paths) => new Vault(p, { kdf: FAST });
  const quietly = () => vi.spyOn(console, 'error').mockImplementation(() => {});
  const renew = (vault = v) => vault.renewKeys('correct horse', 'battery staple', newCode);
  const files = () => [paths.keysFile, paths.keysCopyFile, paths.vaultFile].map((file) => readFileSync(file, 'base64'));
  /** Calls `before` ahead of everything that changes the disk. It can throw in place of it. */
  const beforeEachStep = async (before: () => void, work: () => Promise<unknown>) => {
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const names = { open, rename, rm };
    for (const name of ['open', 'rename', 'rm'] as const) {
      vi.mocked(names[name]).mockImplementation((async (...args: unknown[]) => {
        before();
        return (actual[name] as (...all: unknown[]) => unknown)(...args);
      }) as never);
    }
    try {
      return await work();
    } finally {
      vi.mocked(open).mockImplementation(actual.open);
      vi.mocked(rename).mockImplementation(actual.rename);
      vi.mocked(rm).mockImplementation(actual.rm);
    }
  };
  /** A copy of the folder as it is now, as a crash would leave it. */
  const crash = () => {
    const copy = resolvePaths(mkdtempSync(join(root, 'crash-')), join(root, 'documents'));
    cpSync(paths.userData, copy.userData, { recursive: true });
    return copy;
  };
  const oldKey = () => unlockWithPasscode(readKeys(), 'correct horse');
  beforeEach(async () => { await v.create('correct horse', code); addTask(v, 'kept'); });

  it('the old key, passcode and code open nothing any more, and the new ones do', async () => {
    const key = oldKey();
    await v.flush(); expect(() => decryptBytes(key, readFileSync(paths.vaultFile), 'vault')).not.toThrow();
    expect(await renew()).toBe(true);
    expect(() => decryptBytes(key, readFileSync(paths.vaultFile), 'vault')).toThrow(IntegrityError);
    expect(v.recoveryCodeBroken()).toBe(false); expect(v.verifyPasscode('battery staple')).toBe(true);
    addTask(v, 'later'); await v.lock();
    expect(() => decryptBytes(key, readFileSync(paths.vaultFile), 'vault')).toThrow(IntegrityError);
    expect(existsSync(paths.keysNextFile)).toBe(false);
    expect(readFileSync(paths.keysCopyFile, 'utf8')).toBe(readFileSync(paths.keysFile, 'utf8'));
    expect(await v.unlock('correct horse')).toEqual(WRONG);
    expect(await v.unlockWithRecovery(code, 'another one')).toEqual(WRONG);
    expect(await v.unlock('battery staple')).toEqual({ ok: true }); expect(titles(v)).toEqual(['kept', 'later']);
    await v.lock();
    expect(await v.unlockWithRecovery(newCode, 'another one')).toEqual({ ok: true }); expect(titles(v)).toEqual(['kept', 'later']);
  });

  it('a wrong passcode, a short new one, the same one, an incomplete code or a lock changes nothing', async () => {
    await v.flush(); const before = files();
    expect(await v.renewKeys('wrong horse', 'battery staple', newCode)).toBe(false);
    await expect(v.renewKeys('correct horse', 'short', newCode)).rejects.toThrow();
    await expect(v.renewKeys('correct horse', 'correct horse', newCode)).rejects.toThrow('the old one');
    await expect(v.renewKeys('correct horse', 'battery staple', 'ABCD')).rejects.toThrow();
    const locked = v.lock(); await expect(renew()).rejects.toThrow(VaultLockedError); await locked;
    expect(files()).toEqual(before); expect(existsSync(paths.keysNextFile)).toBe(false);
    expect(await v.unlock('correct horse')).toEqual({ ok: true });
  });

  it('leaves only a snapshot that the new passcode opens', async () => {
    await v.lock(); await v.unlock('correct horse'); addTask(v, 'second'); await v.lock(); await v.unlock('correct horse');
    const before = (await v.recoverOptions()).map(({ id }) => id); expect(before.length).toBeGreaterThan(1);
    await renew();
    const after = await v.recoverOptions(); expect(after).toHaveLength(1); expect(before).not.toContain(after[0].id);
    await v.lock(); truncateVault();
    expect(await v.unlock('battery staple')).toEqual(CORRUPT);
    expect(await v.recoverFrom(after[0].id, 'battery staple')).toEqual({ ok: true }); expect(titles(v)).toEqual(['kept', 'second']);
  });

  it('has every change that is made while it runs', async () => {
    let n = 0;
    await beforeEachStep(() => addTask(v, `during ${String(++n).padStart(3, '0')}`), () => renew());
    expect(n).toBeGreaterThan(5);
    await v.lock(); const again = fresh();
    expect(await again.unlock('battery staple')).toEqual({ ok: true }); expect(titles(again)).toHaveLength(n + 1);
  });

  it('is not disturbed by a save that is asked for in the middle of it', async () => {
    await v.flush(); const saves: Promise<void>[] = [];
    await beforeEachStep(() => { addTask(v, `asked ${saves.length}`); saves.push(v.flush()); }, () => renew());
    await Promise.all(saves);
    const again = fresh(crash()); expect(await again.unlock('battery staple')).toEqual({ ok: true });
    expect(titles(again)).toHaveLength(saves.length + 1);
  });

  it('whenever it is cut short, the old or the new passcode opens every row, and so does its code', async () => {
    quietly(); await v.flush();
    const crashes: Paths[] = [];
    await beforeEachStep(() => crashes.push(crash()), () => renew()); crashes.push(crash());
    let changed = 0;
    const seen = new Set<string>();
    for (const [step, at] of crashes.entries()) {
      const withCodes = resolvePaths(`${at.userData}-codes`, join(root, 'documents')); cpSync(at.userData, withCodes.userData, { recursive: true });
      const states = [at.keysNextFile, at.vaultFile, at.keysFile, at.keysCopyFile].map((file) => existsSync(file) ? readFileSync(file, 'base64').slice(0, 300) : '-');
      seen.add(states.join());
      const vault = fresh(at);
      const old = await vault.unlock('correct horse');
      // Once the data is under the new key, it stays so.
      if (old.ok) expect(changed, `step ${step}`).toBe(0); else { changed++; expect(old).toEqual(WRONG); }
      if (!old.ok) expect(await vault.unlock('battery staple'), `step ${step}`).toEqual({ ok: true });
      expect(titles(vault)).toEqual(['kept']); expect(vault.recoveryCodeBroken()).toBe(false);
      expect(existsSync(at.keysNextFile)).toBe(false);
      for (const { id, path } of await vault.recoverOptions()) expect(id && decryptBytes(unlockWithPasscode(JSON.parse(readFileSync(at.keysFile, 'utf8')), old.ok ? 'correct horse' : 'battery staple'), readFileSync(path), 'vault').length).toBeGreaterThan(0);
      await vault.lock();
      expect(readFileSync(at.keysCopyFile, 'utf8')).toBe(readFileSync(at.keysFile, 'utf8'));
      const byCode = fresh(withCodes);
      expect(await byCode.unlockWithRecovery(old.ok ? newCode : code, 'third passcode'), `step ${step}`).toEqual(WRONG);
      expect(await byCode.unlockWithRecovery(old.ok ? code : newCode, 'third passcode'), `step ${step}`).toEqual({ ok: true });
      expect(titles(byCode)).toEqual(['kept']); await byCode.lock();
      expect(existsSync(withCodes.keysNextFile)).toBe(false);
      for (const gone of ['correct horse', 'battery staple']) expect(await byCode.unlock(gone)).toEqual(WRONG);
    }
    expect(changed).toBeGreaterThan(3); expect(changed).toBeLessThan(crashes.length - 3); expect(seen.size).toBeGreaterThanOrEqual(6);
  }, 60_000);

  it.each(['one step', 'every step from there on'])('if %s fails, it says truly which passcode counts, and nothing is lost', async (how) => {
    quietly();
    for (let failing = 1; ; failing++) {
      const at = resolvePaths(join(root, `failing-${failing}`), join(root, 'documents'));
      const vault = fresh(at); await vault.create('correct horse', code); addTask(vault, 'kept'); await vault.flush();
      let step = 0;
      const result = await beforeEachStep(
        () => { step++; if (step === failing || (step > failing && how !== 'one step')) throw new Error(`step ${step} fails`); },
        () => renew(vault).catch(() => 'failed'),
      );
      if (step < failing) { expect(result).toBe(true); expect(failing).toBeGreaterThan(8); break; }
      const [right, wrong] = result === true ? ['battery staple', 'correct horse'] : ['correct horse', 'battery staple'];
      addTask(vault, 'later'); expect(vault.verifyPasscode(right)).toBe(true);
      const cut = resolvePaths(`${at.userData}-cut`, join(root, 'documents')); await vault.flush(); cpSync(at.userData, cut.userData, { recursive: true });
      await vault.lock();
      for (const place of [at, cut]) {
        const again = fresh(place);
        expect(await again.unlock(wrong), `step ${failing}`).toEqual(WRONG);
        expect(await again.unlock(right), `step ${failing}`).toEqual({ ok: true });
        expect(titles(again)).toEqual(['kept', 'later']); await again.lock();
        expect(existsSync(place.keysNextFile)).toBe(false);
      }
    }
  }, 60_000);

  /** Stops after the new keys are written, or after the data too. */
  const stopped = async (after: 'the keys' | 'the data') => {
    await v.flush();
    const crashes: Paths[] = [];
    await beforeEachStep(() => crashes.push(crash()), () => renew());
    const before = readFileSync(crashes[0].vaultFile);
    return crashes.find((at) => existsSync(at.keysNextFile) && readFileSync(at.vaultFile).equals(before) === (after === 'the keys'))!;
  };

  it('a wrong passcode at an unfinished change deletes nothing', async () => {
    for (const after of ['the keys', 'the data'] as const) {
      const at = await stopped(after); const vault = fresh(at); const before = readdirSync(at.userData).sort();
      const contents = () => before.filter((name) => name.startsWith('vault.')).map((name) => readFileSync(join(at.userData, name), 'base64'));
      const was = contents();
      for (const wrong of ['wrong horse', after === 'the keys' ? 'battery staple' : 'correct horse']) expect(await vault.unlock(wrong)).toEqual(WRONG);
      expect(readdirSync(at.userData).sort()).toEqual(before); expect(contents()).toEqual(was);
      if (v.state() === 'unlocked') { await v.lock(); rmSync(paths.userData, { recursive: true }); await v.create('correct horse', code); addTask(v, 'kept'); }
    }
  });

  it('opens with the new keys when they are the only ones left, or when the first file is damaged', async () => {
    const at = await stopped('the data');
    rmSync(at.keysFile); rmSync(at.keysCopyFile, { force: true });
    const vault = fresh(at); expect(vault.state()).toBe('locked');
    expect(await vault.unlock('battery staple')).toEqual({ ok: true }); expect(titles(vault)).toEqual(['kept']);
    await vault.lock(); expect(existsSync(at.keysFile)).toBe(true);
  });

  it('saves the recovery code from the waiting keys if the first file has hidden damage', async () => {
    const at = await stopped('the data');
    cpSync(at.keysNextFile, at.keysFile); damageRecovery(at.keysFile);
    const vault = fresh(at); expect(await vault.unlock('battery staple')).toEqual({ ok: true });
    expect(vault.recoveryCodeBroken()).toBe(false); await vault.lock();
    expect(await vault.unlockWithRecovery(newCode, 'third passcode')).toEqual({ ok: true });
  });

  it('a damaged data file at an unfinished change is told apart once both passcodes are tried, and a snapshot helps', async () => {
    quietly(); await v.lock(); await v.unlock('correct horse');
    const at = await stopped('the keys');
    const bytes = readFileSync(at.vaultFile); bytes[bytes.length - 1] ^= 1; writeFileSync(at.vaultFile, bytes);
    const vault = fresh(at);
    expect(await vault.unlock('battery staple')).toEqual(WRONG); expect(await vault.unlock('correct horse')).toEqual(CORRUPT);
    const [snapshot] = await vault.recoverOptions();
    expect(await vault.recoverFrom(snapshot.id, 'battery staple')).toEqual(WRONG);
    expect(await vault.recoverFrom(snapshot.id, 'correct horse')).toEqual({ ok: true }); expect(titles(vault)).toEqual(['kept']);
  });

  it('a data file that is missing or cut short at an unfinished change is damaged at once, also with a code', async () => {
    quietly(); await v.lock(); await v.unlock('correct horse');
    const at = await stopped('the keys'); writeFileSync(at.vaultFile, 'THV1');
    const vault = fresh(at);
    expect(await vault.unlock('correct horse')).toEqual(CORRUPT); expect(await vault.unlock('wrong horse')).toEqual(WRONG);
    expect(await vault.unlockWithRecovery(newCode, 'for the new keys')).toEqual(CORRUPT);
    expect(await vault.unlockWithRecovery(code, 'for the old keys')).toEqual(CORRUPT);
    expect(await vault.recoverFrom((await vault.recoverOptions())[0].id, 'for the old keys')).toEqual({ ok: true });
    expect(titles(vault)).toEqual(['kept']);
  });

  it('a later passcode change leaves no waiting keys that an older passcode opens', async () => {
    const waiting = () => cpSync(paths.keysFile, paths.keysNextFile);
    await renew(); waiting();
    expect(await v.changePasscode('battery staple', 'third passcode')).toBe(true); expect(existsSync(paths.keysNextFile)).toBe(false);
    waiting(); await v.unlockWithRecovery(newCode, 'fourth passcode'); expect(existsSync(paths.keysNextFile)).toBe(false);
    await v.lock(); waiting(); await v.unlockWithRecovery(newCode, 'fifth passcode'); expect(existsSync(paths.keysNextFile)).toBe(false);
  });

  it('a setup sets waiting keys aside', async () => {
    await v.flush(); const left = readFileSync(paths.keysFile, 'utf8');
    rmSync(paths.userData, { recursive: true }); mkdirSync(paths.userData); writeFileSync(paths.keysNextFile, left);
    const again = fresh(); expect(again.state()).toBe('none'); await again.create('another pass', newCode);
    expect(existsSync(paths.keysNextFile)).toBe(false); await again.lock(); expect(await again.unlock('correct horse')).toEqual(WRONG);
  });

  describe('and a backup from before', () => {
    const sampleKey = newFileKey();
    let backups: Backups;
    const samples = () => new Attachments({ dir: paths.attachmentsDir });
    beforeEach(async () => {
      backups = new Backups({ paths, getBackupDir: () => paths.defaultBackupDir, clock: { now: () => new Date() }, appVersion: '0' });
      await samples().write('s1', 'file', sampleKey, Buffer.from('a picture'));
      await v.saveForCopy(); expect((await backups.run('manual')).ok).toBe(true);
    });

    it('opens with the old passcode only, samples included, and the samples open after the change as well', async () => {
      await renew(); addTask(v, 'newer');
      expect((await samples().read('s1', 'file', sampleKey))!.toString()).toBe('a picture');
      const [{ id }] = await backups.list();
      expect(await v.opensWith(await backups.filesOf(id), 'battery staple')).toEqual(WRONG);
      expect(await v.opensWith(await backups.filesOf(id), 'correct horse')).toEqual({ ok: true, value: 'passcode' });
      await v.lock(); await samples().remove(['s1']);
      await v.whileLocked(() => backups.restore(id));
      expect(await v.unlock('battery staple')).toEqual(WRONG); expect(await v.unlock('correct horse')).toEqual({ ok: true });
      expect(titles(v)).toEqual(['kept']); expect((await samples().read('s1', 'file', sampleKey))!.toString()).toBe('a picture');
    });

    it('can be restored with a crash at any step: one of the two passcodes opens what is there', async () => {
      quietly(); await renew(); addTask(v, 'newer'); await v.lock();
      const crashes: Paths[] = [];
      await beforeEachStep(() => crashes.push(crash()), async () => v.whileLocked(async () => backups.restore((await backups.list())[0].id)));
      const opened = new Set<string>();
      for (const at of crashes) {
        const vault = fresh(at);
        const now = await vault.unlock('battery staple');
        if (!now.ok) expect(await vault.unlock('correct horse')).toEqual({ ok: true });
        opened.add(titles(vault).join()); await vault.lock(); expect(existsSync(at.keysNextFile)).toBe(false);
      }
      expect([...opened]).toEqual(['kept,newer', 'kept']);
    }, 60_000);

    it('is never made of old data with new keys, or the other way round', async () => {
      const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
      // Slow enough that a change of keys goes on between the reading of the keys and of the data.
      vi.mocked(readFile).mockImplementation((async (...args: Parameters<typeof readFile>) => {
        const bytes = await actual.readFile(...args);
        if (args[0] === paths.keysFile) await new Promise((next) => setTimeout(next, 15));
        return bytes;
      }) as never);
      const runs: Promise<unknown>[] = [];
      const places = Array.from({ length: 40 }, (_, n) =>
        new Backups({ paths: { ...paths, attachmentsDir: join(root, 'none') }, getBackupDir: () => join(root, `backups-${n}`), clock: { now: () => new Date() }, appVersion: '0' }));
      await beforeEachStep(() => { const place = places[runs.length]; if (place) runs.push(place.run('manual')); }, () => renew());
      await Promise.all(runs); vi.mocked(readFile).mockImplementation(actual.readFile);
      for (const place of places.slice(0, runs.length)) {
        const [{ id }] = await place.list(); const copy = await place.filesOf(id);
        const both = [await v.opensWith(copy, 'correct horse'), await v.opensWith(copy, 'battery staple')];
        expect(both.filter((result) => result.ok), id).toHaveLength(1);
      }
    }, 60_000);

    it('over a change that was cut short can be cut short as well: the data there opens, whatever keys the backup has', async () => {
      quietly();
      // A backup of other data, with keys of its own.
      const other = resolvePaths(join(root, 'other'), join(root, 'other-documents'));
      const otherVault = fresh(other); await otherVault.create('third passcode', generateRecoveryCode()); addTask(otherVault, 'other'); await otherVault.lock();
      const otherBackups = new Backups({ paths: other, getBackupDir: () => other.defaultBackupDir, clock: { now: () => new Date() }, appVersion: '0' });
      expect((await otherBackups.run('manual')).ok).toBe(true);
      const [{ id }] = await otherBackups.list();
      for (const [after, right] of [['the keys', 'correct horse'], ['the data', 'battery staple']] as const) {
        // `stopped` copies what `paths` has, so each round starts from a folder of its own.
        const base = resolvePaths(join(root, `round ${right}`), join(root, 'documents')); const was = paths;
        paths = base; v = fresh(base); await v.create('correct horse', code); addTask(v, 'kept');
        const at = await stopped(after); paths = at;
        expect(fresh(at).hasUnfinishedChange()).toBe(true);
        const crashes: Paths[] = [];
        const restoring = new Backups({ paths: at, getBackupDir: () => other.defaultBackupDir, clock: { now: () => new Date() }, appVersion: '0' });
        await beforeEachStep(() => crashes.push(crash()), () => restoring.restore(id));
        crashes.push(crash()); const opened = new Set<string>();
        for (const [step, place] of crashes.entries()) {
          const vault = fresh(place); const now = await vault.unlock(right);
          if (!now.ok) { expect(now).toEqual(WRONG); expect(await vault.unlock('third passcode'), `step ${step}`).toEqual({ ok: true }); }
          opened.add(titles(vault).join()); await vault.lock(); expect(vault.hasUnfinishedChange()).toBe(false);
        }
        expect([...opened]).toEqual(['kept', 'other']); paths = was; await v.lock();
      }
    }, 60_000);
  });
});

describe('What was set aside', () => {
  const names = ['pre-restore-2027-01-04T153000', 'pre-restore-2027-01-04T153000-2', 'vault.damaged-20270104T120000000Z.thdb', 'vault.keys.interrupted-20270104T120000000Z.json'];
  const others = ['pre-restore-notes', 'vault.damaged-mine.thdb', 'something.txt'];
  beforeEach(async () => {
    await v.create('correct horse', code); addTask(v, 'kept');
    for (const name of names.slice(0, 2)) { mkdirSync(join(paths.userData, name)); writeFileSync(join(paths.userData, name, 'vault.thdb'), 'x'); }
    for (const name of [...names.slice(2), ...others]) writeFileSync(join(paths.userData, name), 'x');
  });

  it('can all be removed, and nothing else goes', async () => {
    await v.removeSetAside();
    const left = readdirSync(paths.userData);
    for (const name of names) expect(left).not.toContain(name);
    expect(left).toEqual(expect.arrayContaining([...others, 'vault.thdb', 'vault.keys.json', 'vault.keys.copy.json']));
    await v.lock(); expect(await v.unlock('correct horse')).toEqual({ ok: true }); expect(titles(v)).toEqual(['kept']);
  });

  it('stays while the data is locked or cannot be saved, and says so if something cannot be deleted', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mkdirSync(`${paths.vaultFile}.tmp`); await expect(v.removeSetAside()).rejects.toThrow();
    expect(readdirSync(paths.userData)).toEqual(expect.arrayContaining(names)); rmdirSync(`${paths.vaultFile}.tmp`);
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    vi.mocked(rm).mockImplementation(async (path, options) => { if (String(path).endsWith(names[0])) throw new Error('busy'); return actual.rm(path, options); });
    await expect(v.removeSetAside()).rejects.toThrow('could not be deleted'); vi.mocked(rm).mockImplementation(actual.rm);
    expect(readdirSync(paths.userData).filter((name) => names.includes(name))).toEqual([names[0]]);
    await v.lock(); await expect(v.removeSetAside()).rejects.toThrow(VaultLockedError);
  });
});

describe('What is left in memory after a lock', () => {
  it('not the key, nor the plain bytes that were saved or opened', async () => {
    const exported = vi.spyOn(Db.prototype, 'export'); const opened = vi.spyOn(Db, 'open');
    await v.create('correct horse', code); addTask(v, 'kept'); await v.lock(); await v.unlock('correct horse');
    const { key } = (v as unknown as { session: { key: Buffer } }).session; expect(key.some(Boolean)).toBe(true);
    await v.lock();
    const plain = [key, ...exported.mock.results.map(({ value }) => value as Uint8Array), ...opened.mock.calls.map(([bytes]) => bytes)];
    expect(plain.length).toBeGreaterThan(3); expect(plain.every((bytes) => bytes.every((byte) => byte === 0))).toBe(true);
  });
});

it('a write that returns a promise is refused, and nothing of it is kept', async () => {
  await v.create('correct horse', code);
  const changed = vi.fn(); v.on('changed', changed);
  expect(() => v.write(async (db) => db.run("INSERT INTO task(id,title,created_at) VALUES('1','x','')"), ['task'])).toThrow('promise');
  expect(titles(v)).toEqual([]); expect(changed).not.toHaveBeenCalled();
});
