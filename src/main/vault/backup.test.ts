import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolvePaths, type Paths } from '../paths';
import { PlainError } from '../plain-error';
import { Backups } from './backup';

// Real files throughout; a test can make `open` or `rm` fail.
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return { ...actual, open: vi.fn(actual.open), rm: vi.fn(actual.rm) };
});

let now: Date;
const clock = { now: () => now, set: (to: Date) => { now = to; } };
let tmp: string;
let paths: Paths;
let backupDir: string;
let getDir: () => string;
let backups: Backups;

const two = (n: number) => String(n).padStart(2, '0');
const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = new Date(`${from}T12:00:00`); d <= new Date(`${to}T12:00:00`); d.setDate(d.getDate() + 1)) {
    out.push(`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`);
  }
  return out;
};
const daily = days;
const semiMonthly = (from: string, to: string) => days(`${from}-01`, `${to}-15`).filter((day) => /-(01|15)$/.test(day));
const seed = (name: string, createdAt: Date, manifest?: string) => {
  mkdirSync(join(backupDir, name), { recursive: true });
  const text = manifest ?? JSON.stringify({ createdAt: createdAt.toISOString(), appVersion: '0.1.0', bytes: 1 });
  writeFileSync(join(backupDir, name, 'manifest.json'), text);
};
const seedBackups = (_dir: string, noons: string[]) =>
  noons.forEach((day) => seed(`TH-backup-${day}T120000`, new Date(`${day}T12:00:00`)));
// Whole enough for what can be checked without the passcode.
const vaultText = (text: string) => `THV1${'-'.repeat(28)}${text}`;
const keysText = (salt: string) =>
  JSON.stringify({ version: 1, kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 }, passcode: { salt, wrapped: '' }, recovery: { salt, wrapped: '' } });
const [VAULT_1, VAULT_2, KEYS_1, KEYS_2] = [vaultText('1'), vaultText('2'), keysText('1'), keysText('2')];
const quietly = () => vi.spyOn(console, 'error').mockImplementation(() => {});

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'th-backup-'));
  paths = resolvePaths(join(tmp, 'user'), join(tmp, 'documents'));
  backupDir = join(tmp, 'Backups');
  getDir = () => backupDir;
  mkdirSync(paths.attachmentsDir, { recursive: true });
  writeFileSync(paths.vaultFile, VAULT_1);
  writeFileSync(paths.keysFile, KEYS_1);
  writeFileSync(join(paths.attachmentsDir, 'a1'), 'attachment');
  clock.set(new Date(2027, 0, 4, 15, 30, 0));
  backups = new Backups({ paths, getBackupDir: () => getDir(), clock, appVersion: '0.1.0' });
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(tmp, { recursive: true, force: true });
});

describe('Backups', () => {
  it('writes a complete backup folder', async () => {
    clock.set(new Date(2027, 0, 4, 15, 30, 0));
    const r = await backups.run('manual'); expect(r.ok).toBe(true);
    const dir = join(backupDir, 'TH-backup-2027-01-04T153000');
    expect(readdirSync(dir).sort()).toEqual(['attachments', 'manifest.json', 'vault.keys.json', 'vault.thdb']);
    expect(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))).toMatchObject({ appVersion: '0.1.0' });
  });
  it('is due once per local day', async () => {
    clock.set(new Date(2027, 0, 4, 8, 0)); expect(await backups.dueToday()).toBe(true);
    await backups.run('daily'); expect(await backups.dueToday()).toBe(false);
    clock.set(new Date(2027, 0, 5, 0, 1)); expect(await backups.dueToday()).toBe(true);
  });
  it('keeps 30 recent days and the newest of each of 12 months', async () => {
    // 28 backups at noon on the 1st and 15th of each month from 2027-01 through 2028-02, then one at noon each day 2028-03-01..10
    seedBackups(backupDir, [...semiMonthly('2027-01', '2028-02'), ...daily('2028-03-01', '2028-03-10')]);
    clock.set(new Date(2028, 2, 10, 12, 0)); await backups.prune();
    const kept = (await backups.list()).map((b) => b.id);
    expect(kept).toHaveLength(31);
    expect(kept.at(-1)).toBe('TH-backup-2027-04-15T120000');
    expect(kept).not.toContain('TH-backup-2027-04-01T120000');
  });
  it('reports an unusable backup folder without throwing', async () => {                 // Review Focus 2
    quietly();
    writeFileSync(join(tmp, 'blocker'), ''); getDir = () => join(tmp, 'blocker', 'Backups');
    const r = await backups.run('daily');
    expect(r.ok).toBe(false); expect(backups.status().lastError).toBeTruthy();
  });
  it('never reuses a folder when two backups fall in the same second', async () => {
    clock.set(new Date(2027, 0, 4, 15, 30, 0));
    await backups.run('daily'); await backups.run('manual');
    expect(readdirSync(backupDir).sort()).toEqual(['TH-backup-2027-01-04T153000', 'TH-backup-2027-01-04T153000-2']);
  });
  it('restore moves the current data aside first', async () => {
    await backups.run('manual'); writeFileSync(paths.vaultFile, 'changed since');
    const { movedAsideTo } = await backups.restore((await backups.list())[0].id);
    expect(readFileSync(join(movedAsideTo, 'vault.thdb'), 'utf8')).toBe('changed since');
    expect(readFileSync(paths.vaultFile, 'utf8')).not.toBe('changed since');
  });
});

describe('a backup run', () => {
  it('reports what it wrote, and the status follows each run', async () => {
    expect(backups.status()).toEqual({ lastOkAt: null, lastError: null });
    const info = {
      id: 'TH-backup-2027-01-04T153000',
      createdAt: now.toISOString(),
      appVersion: '0.1.0',
      bytes: `${VAULT_1}${KEYS_1}attachment`.length,
    };
    expect(await backups.run('manual')).toEqual({ ok: true, info });
    expect(await backups.list()).toEqual([info]);
    expect(readFileSync(join(backupDir, info.id, 'attachments', 'a1'), 'utf8')).toBe('attachment');
    expect(backups.status()).toEqual({ lastOkAt: info.createdAt, lastError: null });

    quietly();
    rmSync(paths.keysFile);
    expect(await backups.run('manual')).toEqual({ ok: false, error: 'There is no data file to back up yet.' });
    expect(backups.status()).toEqual({ lastOkAt: info.createdAt, lastError: 'There is no data file to back up yet.' });
    writeFileSync(paths.keysFile, KEYS_1);
    await backups.run('manual'); expect(backups.status().lastError).toBeNull();
  });

  it('that fails halfway removes the folder it made, and nothing else', async () => {
    quietly();
    await backups.run('manual');
    for (const file of ['vaultFile', 'keysFile'] as const) {
      const kept = readFileSync(paths[file]); rmSync(paths[file]);
      expect((await backups.run('manual')).ok).toBe(false); writeFileSync(paths[file], kept);
    }
    vi.mocked(open).mockRejectedValueOnce(Object.assign(new Error('full'), { code: 'ENOSPC' }));
    expect(await backups.run('manual')).toMatchObject({ ok: false, error: expect.stringContaining('full') });
    expect(readdirSync(backupDir)).toEqual(['TH-backup-2027-01-04T153000']);
  });

  it('works on a disk that cannot flush, and fails on one that reports a real fault', async () => {
    quietly();
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const syncFailsWith = (code: string) =>
      vi.mocked(open).mockImplementation(async (...args) => {
        const file = await actual.open(...args);
        file.sync = () => Promise.reject(Object.assign(new Error(code), { code }));
        return file;
      });
    syncFailsWith('ENOTSUP'); expect((await backups.run('manual')).ok).toBe(true);
    syncFailsWith('EIO'); expect((await backups.run('manual')).ok).toBe(false);
    vi.mocked(open).mockImplementation(actual.open);
  });

  it('still counts when old backups cannot be removed', async () => {
    const log = quietly();
    vi.spyOn(backups, 'prune').mockRejectedValue(new Error('no'));
    expect((await backups.run('manual')).ok).toBe(true); expect(log).toHaveBeenCalledTimes(1);
    expect(backups.status().lastError).toBeNull();
  });

  it('waits for the one before it', async () => {
    const results = await Promise.all([backups.run('daily'), backups.run('quit'), backups.run('manual')]);
    expect(results.map((r) => r.ok && r.info.id.slice(27))).toEqual(['', '-2', '-3']);
    expect(await backups.dueToday()).toBe(false);
    expect((await backups.list()).map((b) => b.id.slice(27))).toEqual(['-3', '-2', '']);
  });
});

describe('a backup of damaged files', () => {
  it.each([
    ['a vault file that is garbage', () => writeFileSync(paths.vaultFile, 'garbage '.repeat(50))],
    ['a vault file cut short', () => writeFileSync(paths.vaultFile, 'THV1')],
    ['a keys file that is garbage', () => writeFileSync(paths.keysFile, '{')],
  ])('is refused for %s', async (_name, damage) => {
    quietly(); damage();
    expect(await backups.run('quit')).toEqual({ ok: false, error: expect.stringContaining('your data file is damaged') });
    expect(existsSync(backupDir)).toBe(false);
  });

  it('is refused if the vault could not save first, or if a copy differs from what was read', async () => {
    quietly();
    expect(await backups.run('manual', 'The reason.')).toEqual({ ok: false, error: 'The reason.' });
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    vi.mocked(open).mockImplementationOnce(async (...args) => {
      const file = await actual.open(...args);
      file.writeFile = async () => void (await file.write('something else'));
      return file;
    });
    expect((await backups.run('manual')).ok).toBe(false); expect(await backups.list()).toEqual([]);
  });
});

describe('the list of backups', () => {
  it('has the newest first by the time in the manifest, and only folders with a valid one', async () => {
    seed('TH-backup-2027-01-03T120000', new Date(2027, 0, 1)); // the name does not decide
    seed('TH-backup-2027-01-02T120000', new Date(2027, 0, 2));
    seed('moved by hand', new Date(2027, 0, 3));
    seed('back\\slash', new Date(2027, 0, 4));
    seed('bad-1', now, '{"createdAt":');
    seed('bad-2', now, JSON.stringify({ createdAt: 'yesterday', appVersion: '0.1.0', bytes: 1 }));
    seed('bad-3', now, JSON.stringify({ createdAt: now.toISOString(), bytes: 1 }));
    mkdirSync(join(backupDir, 'TH-backup-2027-01-05T120000')); writeFileSync(join(backupDir, 'notes.txt'), '');
    expect((await backups.list()).map((b) => b.id)).toEqual(['moved by hand', 'TH-backup-2027-01-02T120000', 'TH-backup-2027-01-03T120000']);
  });

  it('is empty without a folder, and takes another folder', async () => {
    await backups.run('manual');
    expect(await backups.list(join(tmp, 'nowhere'))).toEqual([]);
    expect(await backups.list(paths.vaultFile)).toEqual([]);
    getDir = () => join(tmp, 'nowhere'); expect(await backups.list(backupDir)).toHaveLength(1);
  });
});

describe('the last backup that worked', () => {
  const lastOk = () => backups.status().lastOkAt;

  it('is learnt from the folder by the daily check, so it is known after a restart', async () => {
    seed('TH-backup-2027-01-02T120000', new Date(2027, 0, 2));
    seed('TH-backup-2027-01-04T070000', new Date(2027, 0, 4, 7));
    expect(await backups.dueToday()).toBe(false);
    expect(backups.status()).toEqual({ lastOkAt: new Date(2027, 0, 4, 7).toISOString(), lastError: null });
  });

  it('stays when another folder is chosen with only older backups, or none', async () => {
    await backups.run('manual');
    const made = lastOk();
    getDir = () => join(tmp, 'empty');
    await backups.dueToday();
    expect(lastOk()).toBe(made);
    backupDir = join(tmp, 'other');
    getDir = () => backupDir;
    seed('TH-backup-2027-01-01T120000', new Date(2027, 0, 1));
    await backups.dueToday();
    expect(lastOk()).toBe(made);
    seed('TH-backup-2027-01-05T120000', new Date(2027, 0, 5));
    await backups.dueToday();
    expect(lastOk()).toBe(new Date(2027, 0, 5).toISOString());
  });

  it('stays when the folder cannot be read', async () => {
    quietly();
    await backups.run('manual');
    const made = lastOk();
    getDir = () => join(tmp, 'x'.repeat(300)); // too long a name to be read
    expect(await backups.dueToday()).toBe(true);
    expect(lastOk()).toBe(made);
  });

  it('is the newest date there is, also one from a clock that was ahead', async () => {
    seed('TH-backup-2028-06-01T120000', new Date(2028, 5, 1));
    seed('TH-backup-2027-01-04T070000', new Date(2027, 0, 4, 7));
    await backups.dueToday();
    expect(lastOk()).toBe(new Date(2028, 5, 1).toISOString());
  });
});

describe('pruning', () => {
  it('keeps the newest of each earlier day and everything from today', async () => {
    for (const [day, hour] of [[3, 9], [3, 17], [4, 9], [4, 11]]) {
      seed(`TH-backup-2027-01-0${day}T${two(hour)}0000`, new Date(2027, 0, day, hour));
    }
    await backups.prune();
    expect(readdirSync(backupDir)).toEqual(['TH-backup-2027-01-03T170000', 'TH-backup-2027-01-04T090000', 'TH-backup-2027-01-04T110000']);
  });

  it('goes on past a folder that cannot be deleted, and deletes each manifest first', async () => {
    const log = quietly();
    for (const hour of [8, 9, 10, 11]) seed(`TH-backup-2027-01-03T${two(hour)}0000`, new Date(2027, 0, 3, hour));
    const stuck = join(backupDir, 'TH-backup-2027-01-03T100000');
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    vi.mocked(rm).mockImplementation(async (path, options) => {
      if (path === stuck) throw new Error('busy');
      return actual.rm(path, options);
    });
    await backups.prune();
    vi.mocked(rm).mockImplementation(actual.rm);
    expect(readdirSync(backupDir)).toEqual(['TH-backup-2027-01-03T100000', 'TH-backup-2027-01-03T110000']);
    expect(readdirSync(stuck)).toEqual([]); expect(log).toHaveBeenCalledTimes(1);
  });

  it('never touches what it did not make', async () => {
    const old = new Date(2020, 0, 1, 9);
    seed('TH-backup-2020-01-01T100000', new Date(2020, 0, 1, 10));
    const foreign = ['TH-backup-2020-01-01T090000 copy', 'My own copy', 'TH-backup-2020-01-01'];
    foreign.forEach((name) => seed(name, old));
    seed('TH-backup-2020-01-01T080000', old, 'not a manifest');
    mkdirSync(join(backupDir, 'TH-backup-2020-01-01T070000')); writeFileSync(join(backupDir, 'TH-backup-2020-01-01T060000'), 'a file');
    const before = readdirSync(backupDir);
    seed('TH-backup-2020-01-01T090000', old); // the only one that may go
    await backups.prune();
    expect(readdirSync(backupDir)).toEqual(before);
  });
});

describe('a backup that is being restored', () => {
  it('is not pruned by a new backup at the limit, and goes at the next one', async () => {
    const noons = days('2026-12-05', '2027-01-03'); // 30 days, so today's backup pushes the first one out
    seedBackups(backupDir, noons);
    const oldest = `TH-backup-${noons[0]}T120000`;
    const manifest = () => readFileSync(join(backupDir, oldest, 'manifest.json'), 'utf8');
    const before = manifest();
    await backups.whileKeeping(oldest, async () => {
      await backups.run('manual'); await backups.run('daily');
      expect(manifest()).toBe(before);
    });
    await expect(backups.whileKeeping(oldest, async () => { throw new Error('no'); })).rejects.toThrow('no');
    await backups.run('manual');
    expect(existsSync(join(backupDir, oldest))).toBe(false); expect(await backups.list()).toHaveLength(29 + 3);
  });
});

describe('a restore', () => {
  const contents = (dir: string) =>
    Object.fromEntries(
      readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => [join(entry.parentPath, entry.name).slice(dir.length + 1), readFileSync(join(entry.parentPath, entry.name), 'utf8')]),
    );
  const changeEverything = () => {
    writeFileSync(paths.vaultFile, VAULT_2); writeFileSync(paths.keysFile, KEYS_2);
    writeFileSync(join(paths.attachmentsDir, 'a1'), 'attachment 2'); writeFileSync(join(paths.attachmentsDir, 'a2'), 'new');
  };
  const AFTER = { 'vault.thdb': VAULT_2, 'vault.keys.json': KEYS_2, 'attachments/a1': 'attachment 2', 'attachments/a2': 'new' };

  it('puts every file back, and keeps all that was there', async () => {
    await backups.run('manual'); changeEverything();
    const [{ id }] = await backups.list();
    const first = await backups.restore(id);
    expect(contents(first.movedAsideTo)).toEqual(AFTER);
    expect([paths.vaultFile, paths.keysFile, join(paths.attachmentsDir, 'a1')].map((f) => readFileSync(f, 'utf8'))).toEqual([VAULT_1, KEYS_1, 'attachment']);
    const second = await backups.restore(id); // in the same second
    expect(second.movedAsideTo).not.toBe(first.movedAsideTo); expect(contents(first.movedAsideTo)).toEqual(AFTER);
  });

  it('works when there is no data yet', async () => {
    await backups.run('manual'); rmSync(paths.userData, { recursive: true });
    const { movedAsideTo } = await backups.restore((await backups.list())[0].id);
    expect(contents(movedAsideTo)).toEqual({}); expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_1);
  });

  it('accepts only what the list shows', async () => {
    await backups.run('manual'); changeEverything();
    for (const id of ['../Backups/TH-backup-2027-01-04T153000', '..', '', 'TH-backup-2020-01-01T000000']) {
      await expect(backups.restore(id)).rejects.toThrow(PlainError);
      await expect(backups.filesOf(id)).rejects.toThrow(PlainError);
    }
    expect(readdirSync(paths.userData).some((name) => name.startsWith('pre-restore-'))).toBe(false);
  });

  it('changes nothing if the backup cannot be read or the copy aside cannot be made', async () => {
    quietly();
    await backups.run('manual'); changeEverything();
    const [{ id }] = await backups.list();
    vi.mocked(open).mockRejectedValueOnce(new Error('full'));
    await expect(backups.restore(id)).rejects.toThrow(/Nothing was changed/);
    rmSync(join(backupDir, id, 'vault.thdb'));
    await expect(backups.restore(id)).rejects.toThrow(/Nothing was changed/);
    expect(contents(paths.userData)).toMatchObject(AFTER);
  });

  it('says where the copy is if a file cannot be put in place', async () => {
    quietly();
    await backups.run('manual'); changeEverything();
    mkdirSync(`${paths.vaultFile}.tmp`); // makes the write fail
    const error = await backups.restore((await backups.list())[0].id).then(() => null, (e: Error) => e);
    const [aside] = readdirSync(paths.userData).filter((name) => name.startsWith('pre-restore-'));
    expect(error).toBeInstanceOf(PlainError); expect(error!.message).toContain(join(paths.userData, aside));
    expect(error!.message).toContain('your data is as it was');
    expect(contents(join(paths.userData, aside))).toEqual(AFTER); expect(contents(paths.userData)).toMatchObject(AFTER);
  });

  it('takes away again what was not there before, if the vault file cannot be put in place', async () => {
    quietly();
    await backups.run('manual'); rmSync(paths.userData, { recursive: true }); mkdirSync(`${paths.vaultFile}.tmp`, { recursive: true });
    await expect(backups.restore((await backups.list())[0].id)).rejects.toThrow(PlainError);
    expect(contents(paths.userData)).toEqual({});
  });

  const copyText = () => (existsSync(paths.keysCopyFile) ? readFileSync(paths.keysCopyFile, 'utf8') : null);

  it('replaces the copy of the keys file too, and keeps the old one aside', async () => {
    await backups.run('manual'); changeEverything(); writeFileSync(paths.keysCopyFile, KEYS_2);
    const { movedAsideTo } = await backups.restore((await backups.list())[0].id);
    expect(copyText()).toBe(KEYS_1);
    expect(contents(movedAsideTo)).toEqual({ ...AFTER, 'vault.keys.copy.json': KEYS_2 });
  });

  it('never has the old copy of the keys file beside new files, whenever it is cut short', async () => {
    await backups.run('manual'); changeEverything(); writeFileSync(paths.keysCopyFile, KEYS_2);
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const seen: unknown[] = [];
    const look = () => seen.push([copyText(), readFileSync(paths.keysFile, 'utf8'), readFileSync(paths.vaultFile, 'utf8')]);
    vi.mocked(open).mockImplementation(async (...args) => {
      if (String(args[0]).startsWith(join(paths.userData, 'vault.'))) look(); // what a crash here would leave
      return actual.open(...args);
    });
    await backups.restore((await backups.list())[0].id);
    vi.mocked(open).mockImplementation(actual.open); look();
    expect(seen).toEqual([[null, KEYS_2, VAULT_2], [null, KEYS_1, VAULT_2], [null, KEYS_1, VAULT_1], [KEYS_1, KEYS_1, VAULT_1]]);
  });

  it('works without a new copy of the keys file, and then leaves none', async () => {
    quietly();
    await backups.run('manual'); changeEverything(); writeFileSync(paths.keysCopyFile, KEYS_2);
    mkdirSync(`${paths.keysCopyFile}.tmp`);
    await backups.restore((await backups.list())[0].id);
    expect(copyText()).toBeNull(); expect(readFileSync(paths.keysFile, 'utf8')).toBe(KEYS_1);
  });

  it('that fails puts the copy back, which can be the only keys file there is', async () => {
    quietly();
    await backups.run('manual'); changeEverything(); writeFileSync(paths.keysCopyFile, KEYS_2); rmSync(paths.keysFile);
    mkdirSync(`${paths.vaultFile}.tmp`);
    await expect(backups.restore((await backups.list())[0].id)).rejects.toThrow('your data is as it was');
    expect(copyText()).toBe(KEYS_2); expect(existsSync(paths.keysFile)).toBe(false);
  });

  it('gives up on a backup run that hangs, and then does not start later', async () => {
    await backups.run('manual'); changeEverything();
    const [{ id }] = await backups.list();
    const limited = new Backups({ paths, getBackupDir: () => backupDir, clock, appVersion: '0.1.0', limitMs: 50 });
    let release = () => {};
    vi.spyOn(limited, 'prune').mockReturnValue(new Promise((done) => (release = done)));
    const run = limited.run('manual');
    await expect(limited.restore(id)).rejects.toThrow('The backup folder does not answer.');
    release(); await run; await limited.settled();
    expect(contents(paths.userData)).toEqual(AFTER);
  });

  it('does not run in the middle of a backup', async () => {
    await backups.run('manual'); changeEverything();
    const [{ id }] = await backups.list();
    const [run] = await Promise.all([backups.run('manual'), backups.restore(id)]);
    expect(contents(join(backupDir, run.ok ? run.info.id : ''))).toMatchObject(AFTER);
    expect(existsSync(paths.vaultFile)).toBe(true);
  });
});

// Root can read and write everything, so this means nothing for it.
it.skipIf(process.getuid?.() === 0)('a folder that cannot be read counts as due, and says so when listed', async () => {
  mkdirSync(backupDir); chmodSync(backupDir, 0o000);
  await expect(backups.list()).rejects.toThrow(PlainError); expect(await backups.dueToday()).toBe(true);
  chmodSync(backupDir, 0o700);
});
