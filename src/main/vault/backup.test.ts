import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { open, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolvePaths, type Paths } from '../paths';
import { PlainError } from '../plain-error';
import { Attachments, newFileKey, whileAttachmentsHeld } from './attachments';
import { Backups } from './backup';
import { keptKeys } from './set-aside';

// Real files throughout; a test can make a file operation fail or hang.
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  const { open, readdir, rm, utimes, writeFile } = actual;
  return { ...actual, open: vi.fn(open), readdir: vi.fn(readdir), rm: vi.fn(rm), utimes: vi.fn(utimes), writeFile: vi.fn(writeFile) };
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
const [VAULT_1, VAULT_2, KEYS_1, KEYS_2, KEYS_3] = [vaultText('1'), vaultText('2'), keysText('1'), keysText('2'), keysText('3')];
const ATTACHMENT = vaultText('attachment');
const quietly = () => vi.spyOn(console, 'error').mockImplementation(() => {});

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'th-backup-'));
  paths = resolvePaths(join(tmp, 'user'), join(tmp, 'documents'));
  backupDir = join(tmp, 'Backups');
  getDir = () => backupDir;
  mkdirSync(paths.attachmentsDir, { recursive: true });
  writeFileSync(paths.vaultFile, VAULT_1);
  writeFileSync(paths.keysFile, KEYS_1);
  writeFileSync(join(paths.attachmentsDir, 'a1.tha'), ATTACHMENT);
  clock.set(new Date(2027, 0, 4, 15, 30, 0));
  backups = new Backups({ paths, getBackupDir: () => getDir(), clock, appVersion: '0.1.0' });
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(tmp, { recursive: true, force: true });
});

describe('A backup during a change of keys', () => {
  it('waits until the data file and the keys belong together', async () => {
    writeFileSync(paths.keysNextFile, KEYS_2); writeFileSync(paths.vaultFile, VAULT_2);
    const run = backups.run('manual');
    setTimeout(() => { writeFileSync(paths.keysFile, KEYS_2); rmSync(paths.keysNextFile); }, 50);
    const made = await run;
    if (!made.ok) throw new Error(made.error);
    expect(readFileSync(join(backupDir, made.info.id, 'vault.keys.json'), 'utf8')).toBe(KEYS_2);
  });

  it('is not made if the change stays unfinished, but is once only the waiting keys are left over', async () => {
    quietly();
    writeFileSync(paths.keysNextFile, KEYS_2);
    expect(await backups.run('manual')).toMatchObject({ ok: false, error: expect.stringContaining('not finished') });
    expect(existsSync(backupDir) ? readdirSync(backupDir) : []).toEqual([]);
    writeFileSync(paths.keysFile, KEYS_2);
    expect((await backups.run('manual')).ok).toBe(true);
  }, 15_000);
});

describe('Backups', () => {
  it('writes a complete backup folder', async () => {
    clock.set(new Date(2027, 0, 4, 15, 30, 0));
    const r = await backups.run('manual'); expect(r.ok).toBe(true);
    const dir = join(backupDir, 'TH-backup-2027-01-04T153000');
    expect(readdirSync(dir).sort()).toEqual(['manifest.json', 'vault.keys.json', 'vault.thdb']);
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
    expect(readdirSync(backupDir).sort()).toEqual(['TH-attachments', 'TH-backup-2027-01-04T153000', 'TH-backup-2027-01-04T153000-2']);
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
      bytes: `${VAULT_1}${KEYS_1}${ATTACHMENT}`.length,
    };
    expect(await backups.run('manual')).toEqual({ ok: true, info });
    expect(await backups.list()).toEqual([info]);
    expect(readFileSync(join(backupDir, 'TH-attachments', 'a1.tha'), 'utf8')).toBe(ATTACHMENT);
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
    expect(readdirSync(backupDir)).toEqual(['TH-attachments', 'TH-backup-2027-01-04T153000']);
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
    writeFileSync(join(paths.attachmentsDir, 'a1.tha'), 'attachment 2'); writeFileSync(join(paths.attachmentsDir, 'a2.tha'), 'new');
  };
  const AFTER = { 'vault.thdb': VAULT_2, 'vault.keys.json': KEYS_2, 'attachments/a1.tha': 'attachment 2', 'attachments/a2.tha': 'new' };

  it('puts every file back, and keeps all that was there', async () => {
    await backups.run('manual'); changeEverything();
    const [{ id }] = await backups.list();
    const first = await backups.restore(id);
    expect(contents(first.movedAsideTo)).toEqual(AFTER);
    expect([paths.vaultFile, paths.keysFile, join(paths.attachmentsDir, 'a1.tha')].map((f) => readFileSync(f, 'utf8'))).toEqual([VAULT_1, KEYS_1, ATTACHMENT]);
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
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    vi.mocked(open).mockImplementation((...args) =>
      String(args[0]).includes('pre-restore-') ? Promise.reject(new Error('full')) : actual.open(...args),
    );
    await expect(backups.restore(id)).rejects.toThrow(/Nothing was changed/);
    vi.mocked(open).mockImplementation(actual.open);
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

  const nextText = () => (existsSync(paths.keysNextFile) ? readFileSync(paths.keysNextFile, 'utf8') : null);
  const lookAtEachWrite = async (restore: () => Promise<unknown>) => {
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const seen: unknown[] = [];
    const look = () => seen.push([nextText(), keptKeys(paths.userData).map((path) => readFileSync(path, 'utf8')).join(), copyText(), readFileSync(paths.keysFile, 'utf8'), readFileSync(paths.vaultFile, 'utf8')]);
    vi.mocked(open).mockImplementation(async (...args) => {
      if (String(args[0]).startsWith(join(paths.userData, 'vault.'))) look(); // what a crash here would leave
      return actual.open(...args);
    });
    await restore();
    vi.mocked(open).mockImplementation(actual.open); look();
    return seen;
  };

  it('has the keys for both the old data and the new, whenever it is cut short', async () => {
    await backups.run('manual'); changeEverything(); writeFileSync(paths.keysCopyFile, KEYS_2);
    const seen = await lookAtEachWrite(async () => backups.restore((await backups.list())[0].id));
    expect(seen).toEqual([
      [null, '', KEYS_2, KEYS_2, VAULT_2], [null, KEYS_2, null, KEYS_2, VAULT_2], [null, KEYS_2, null, KEYS_1, VAULT_2],
      [null, '', null, KEYS_1, VAULT_1], [null, '', KEYS_1, KEYS_1, VAULT_1],
    ]);
  });

  it('keeps keys that a change left waiting until the data is replaced, and a copy of them aside', async () => {
    await backups.run('manual'); changeEverything(); writeFileSync(paths.keysNextFile, KEYS_3); writeFileSync(paths.keysCopyFile, KEYS_3);
    let aside = '';
    const seen = await lookAtEachWrite(async () => { aside = (await backups.restore((await backups.list())[0].id)).movedAsideTo; });
    expect(seen).toEqual([
      [KEYS_3, '', KEYS_3, KEYS_2, VAULT_2], [KEYS_3, KEYS_2, KEYS_3, KEYS_2, VAULT_2], [KEYS_3, `${KEYS_2},${KEYS_3}`, null, KEYS_2, VAULT_2],
      [KEYS_3, `${KEYS_2},${KEYS_3}`, null, KEYS_1, VAULT_2], [null, '', null, KEYS_1, VAULT_1], [null, '', KEYS_1, KEYS_1, VAULT_1],
    ]);
    expect(contents(aside)).toEqual({ ...AFTER, 'vault.keys.next.json': KEYS_3, 'vault.keys.copy.json': KEYS_3 });
  });

  it('that fails at the keys puts everything back, and takes the waiting keys away', async () => {
    quietly();
    await backups.run('manual'); changeEverything(); mkdirSync(`${paths.keysFile}.tmp`);
    await expect(backups.restore((await backups.list())[0].id)).rejects.toThrow('your data is as it was');
    expect(contents(paths.userData)).toMatchObject(AFTER); expect(keptKeys(paths.userData)).toEqual([]);
  });

  it('whose keys cannot be taken back keeps the ones for the data that is there', async () => {
    quietly();
    await backups.run('manual'); changeEverything();
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    let keysWritten = false;
    vi.mocked(open).mockImplementation((...args) => {
      const path = String(args[0]);
      if (path === `${paths.vaultFile}.tmp` || (path === `${paths.keysFile}.tmp` && keysWritten)) return Promise.reject(new Error('stuck'));
      if (path === `${paths.keysFile}.tmp`) keysWritten = true;
      return actual.open(...args);
    });
    await expect(backups.restore((await backups.list())[0].id)).rejects.toThrow('Please try again');
    vi.mocked(open).mockImplementation(actual.open);
    expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_2); expect(readFileSync(paths.keysFile, 'utf8')).toBe(KEYS_1);
    expect(keptKeys(paths.userData).map((path) => readFileSync(path, 'utf8'))).toEqual([KEYS_2]);

    // A second restore before any unlock copies those keys aside too, with the data they open.
    const earlier = readdirSync(paths.userData).filter((name) => name.startsWith('pre-restore-'));
    clock.set(new Date(clock.now().getTime() + 60_000));
    await backups.restore((await backups.list())[0].id);
    const aside = readdirSync(paths.userData).find((name) => name.startsWith('pre-restore-') && !earlier.includes(name))!;
    expect(keptKeys(join(paths.userData, aside)).map((path) => readFileSync(path, 'utf8'))).toEqual([KEYS_2]);
  });

  it('whose data cannot be taken back keeps the keys that came with it', async () => {
    quietly();
    await backups.run('manual'); changeEverything();
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    let writes = 0;
    vi.mocked(open).mockImplementation((...args) => {
      const replaced = () => readFileSync(paths.vaultFile, 'utf8') === VAULT_1;
      // The folder cannot be flushed after the data is in place, and the data not be written again.
      if ((args[0] === paths.userData && replaced()) || (args[0] === `${paths.vaultFile}.tmp` && writes++ > 0)) return Promise.reject(new Error('stuck'));
      return actual.open(...args);
    });
    await expect(backups.restore((await backups.list())[0].id)).rejects.toThrow('Please try again');
    vi.mocked(open).mockImplementation(actual.open);
    expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_1); expect(readFileSync(paths.keysFile, 'utf8')).toBe(KEYS_1);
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
    const made = join(backupDir, run.ok ? run.info.id : '');
    expect(contents(made)).toMatchObject({ 'vault.thdb': VAULT_2, 'vault.keys.json': KEYS_2 });
    const { attachments } = JSON.parse(readFileSync(join(made, 'manifest.json'), 'utf8'));
    expect(attachments.map((file: { name: string }) => file.name)).toEqual(['a1.tha', 'a2.tha']);
    expect(existsSync(paths.vaultFile)).toBe(true);
  });
});

describe('attachments in backups', () => {
  const key = newFileKey();
  let files: Attachments;
  const shared = () => join(backupDir, 'TH-attachments');
  const sharedNames = () => readdirSync(shared()).sort();
  /** The attachment files here, without the list of those still to come. */
  const localNames = () => readdirSync(paths.attachmentsDir).filter((name) => name !== 'owed.json').sort();
  const addFile = (id: string, text = `sample ${id}`) => files.write(id, 'file', key, Buffer.from(text));
  const setThumb = (id: string, text: string) => files.write(id, 'thumb', key, Buffer.from(text));
  const open_ = async (id: string, part: 'file' | 'thumb' = 'file') => (await files.read(id, part, key))?.toString() ?? null;
  const run = async () => {
    const result = await backups.run('manual');
    if (!result.ok) throw new Error(result.error);
    return result.info;
  };
  const manifestOf = (id: string) => JSON.parse(readFileSync(join(backupDir, id, 'manifest.json'), 'utf8'));
  const tomorrow = () => clock.set(new Date(now.getTime() + 86_400_000));
  beforeEach(() => {
    rmSync(paths.attachmentsDir, { recursive: true });
    files = new Attachments({ dir: paths.attachmentsDir });
  });

  it('copies an attachment once, however many backups there are', async () => {
    await addFile('a'); await run();
    const first = statSync(join(shared(), 'a.tha')).ino;
    await run(); await addFile('b'); const last = await run();
    expect(sharedNames()).toEqual(['a.tha', 'b.tha']);
    expect(statSync(join(shared(), 'a.tha')).ino).toBe(first);
    const size = (name: string) => statSync(join(paths.attachmentsDir, name)).size;
    expect(manifestOf(last.id).attachments).toEqual([{ name: 'a.tha', bytes: size('a.tha') }, { name: 'b.tha', bytes: size('b.tha') }]);
    expect(last.bytes).toBe(VAULT_1.length + KEYS_1.length + size('a.tha') + size('b.tha'));
    expect(existsSync(join(backupDir, last.id, 'attachments'))).toBe(false);
  });

  it('copies again a shared file that is only partly there', async () => {
    await addFile('a'); await run();
    const whole = readFileSync(join(shared(), 'a.tha'));
    writeFileSync(join(shared(), 'a.tha'), whole.subarray(0, 40));
    writeFileSync(join(shared(), 'a.tha.tmp'), 'left by a crash');
    await run();
    expect(readFileSync(join(shared(), 'a.tha')).equals(whole)).toBe(true);
    expect(sharedNames()).toEqual(['a.tha']);
  });

  it('does not replace a whole shared file with a cut-off one from this computer', async () => {
    await addFile('a'); await run();
    const whole = readFileSync(join(shared(), 'a.tha'));
    writeFileSync(join(paths.attachmentsDir, 'a.tha'), whole.subarray(0, 40));
    const info = await run();
    expect(readFileSync(join(shared(), 'a.tha')).equals(whole)).toBe(true);
    expect(manifestOf(info.id).attachments).toEqual([{ name: 'a.tha', bytes: whole.length }]);
    await backups.restore(info.id);
    expect(await open_('a')).toBe('sample a');
  });

  it('never gives a half-copied file the name of a whole one', async () => {
    quietly(); await addFile('a');
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    vi.mocked(open).mockImplementation(async (...args) => {
      const file = await actual.open(...args);
      if (String(args[0]).startsWith(shared())) {
        file.writeFile = async () => {
          await file.write('half');
          throw Object.assign(new Error('full'), { code: 'ENOSPC' });
        };
      }
      return file;
    });
    expect((await backups.run('manual')).ok).toBe(false);
    vi.mocked(open).mockImplementation(actual.open);
    expect(sharedNames()).toEqual([]); expect(await backups.list()).toEqual([]);
  });

  it('keeps each backup with the thumbnail it was made with', async () => {
    await addFile('a'); await setThumb('a', 'before'); const first = await run();
    tomorrow(); await setThumb('a', 'after'); const second = await run();
    expect(sharedNames().filter((name) => name.includes('.thumb.'))).toHaveLength(2);
    await backups.restore(first.id);
    expect(await open_('a', 'thumb')).toBe('before');
    await backups.restore(second.id);
    expect(await open_('a', 'thumb')).toBe('after');
    expect(localNames()).toEqual(['a.tha', 'a.thumb.tha']);
  });

  it('removes an attachment with the last backup that lists it', async () => {
    await addFile('a'); await setThumb('a', 'x'); await addFile('b');
    await run(); await files.remove(['a']);
    writeFileSync(join(shared(), 'notes.txt'), 'hers');
    writeFileSync(join(shared(), 'c.tha.tmp'), 'left by a crash');
    for (let day = 1; day <= 29; day++) { tomorrow(); await run(); }
    expect(sharedNames()).toContain('a.tha'); // the first day is still kept, as one of 30 days
    for (let day = 30; day <= 31; day++) { tomorrow(); await run(); }
    // 2027-01-04, the only day in January with `a`, is no longer the newest of its month either.
    expect(sharedNames()).toEqual(['b.tha', 'notes.txt']);
  });

  it('made while work samples are being deleted keeps none of them', async () => {
    await addFile('a'); await addFile('b');
    let release = () => {};
    const held = whileAttachmentsHeld(paths.attachmentsDir, () => new Promise<void>((done) => (release = done)));
    const removed = files.remove(['a']);
    const made = run();
    await new Promise((done) => setTimeout(done, 100));
    release();
    await Promise.all([held, removed]);
    expect(manifestOf((await made).id).attachments.map(({ name }: { name: string }) => name)).toEqual(['b.tha']);
    expect(sharedNames()).toEqual(['b.tha']);
  });

  it.each([
    ['cut short', '{"createdAt":'],
    ['not a manifest', '{"createdAt":"yesterday"}'],
    ['naming a file outside', JSON.stringify({ createdAt: new Date(2027, 0, 1).toISOString(), appVersion: '1', bytes: 1, attachments: [{ name: '../vault.thdb', bytes: 1 }] })],
  ])('removes no shared file while a manifest is %s', async (_name, manifest) => {
    await addFile('a'); await run(); await files.remove(['a']);
    rmSync(join(backupDir, 'TH-backup-2027-01-04T153000'), { recursive: true });
    seed('TH-backup-2027-01-02T120000', new Date(2027, 0, 2), manifest);
    await run();
    expect(sharedNames()).toEqual(['a.tha']);
    rmSync(join(backupDir, 'TH-backup-2027-01-02T120000'), { recursive: true });
    await backups.prune();
    expect(sharedNames()).toEqual([]);
  });

  it('removes no shared file while a manifest is only in iCloud', async () => {
    await addFile('a'); await run(); await files.remove(['a']);
    const folder = join(backupDir, 'TH-backup-2027-01-04T153000');
    renameSync(join(folder, 'manifest.json'), join(folder, '.manifest.json.icloud'));
    await run();
    expect(sharedNames()).toEqual(['a.tha']);
  });

  it('keeps the files of a backup that she renamed', async () => {
    await addFile('a'); const first = await run(); await files.remove(['a']);
    renameSync(join(backupDir, first.id), join(backupDir, 'before the trip'));
    await run();
    expect(sharedNames()).toEqual(['a.tha']);
    await backups.restore('before the trip');
    expect(await open_('a')).toBe('sample a');
  });

  it('restores what was listed, and leaves the files that the backup does not have', async () => {
    await addFile('a'); await setThumb('a', 'x'); const info = await run();
    await files.remove(['a']); await addFile('later');
    const { movedAsideTo, missing } = await backups.restore(info.id);
    expect(missing).toBe(0);
    expect(await open_('a')).toBe('sample a'); expect(await open_('a', 'thumb')).toBe('x');
    expect(await open_('later')).toBe('sample later');
    expect(readdirSync(join(movedAsideTo, 'attachments'))).toEqual(['later.tha']);
  });

  it('restores with a file missing or cut short, and says how many', async () => {
    for (const id of ['a', 'b', 'c', 'd', 'e']) await addFile(id);
    const info = await run();
    await files.remove(['a', 'b']);
    writeFileSync(paths.vaultFile, VAULT_2);
    rmSync(join(shared(), 'a.tha'));
    writeFileSync(join(shared(), 'b.tha'), 'THV1');
    rmSync(join(shared(), 'c.tha')); // still whole on this computer, so not missing
    writeFileSync(join(shared(), 'd.tha'), 'THV1'); // and this one is not put in place of a whole one
    await files.remove(['e']); // right length, but nothing in it
    writeFileSync(join(shared(), 'e.tha'), Buffer.alloc(statSync(join(shared(), 'e.tha')).size));
    expect((await backups.restore(info.id)).missing).toBe(3);
    expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_1);
    expect(localNames()).toEqual(['c.tha', 'd.tha']);
    expect(await open_('d')).toBe('sample d');
  });

  it('restores a backup from before this change', async () => {
    const old = join(backupDir, 'TH-backup-2027-01-01T120000');
    seed('TH-backup-2027-01-01T120000', new Date(2027, 0, 1));
    writeFileSync(join(old, 'vault.thdb'), VAULT_2); writeFileSync(join(old, 'vault.keys.json'), KEYS_2);
    mkdirSync(join(old, 'attachments')); writeFileSync(join(old, 'attachments', 'a1'), 'attachment');
    await addFile('mine');
    expect((await backups.restore('TH-backup-2027-01-01T120000')).missing).toBe(0);
    expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_2);
    expect(readFileSync(join(paths.attachmentsDir, 'a1'), 'utf8')).toBe('attachment');
    expect(await open_('mine')).toBe('sample mine');
  });

  it('takes the shared files from the folder that the backup is in', async () => {
    await addFile('a'); const info = await run(); await files.remove(['a']);
    const chosen = backupDir;
    getDir = () => join(tmp, 'another');
    expect((await backups.restore(info.id, chosen)).missing).toBe(0);
    expect(await open_('a')).toBe('sample a');
  });

  it('puts the attachments back as they were if the restore fails', async () => {
    quietly();
    await addFile('a'); await setThumb('a', 'before'); await addFile('b'); const info = await run();
    await files.remove(['b']); await setThumb('a', 'after'); await addFile('c');
    mkdirSync(`${paths.vaultFile}.tmp`);
    await expect(backups.restore(info.id)).rejects.toThrow('your data is as it was');
    expect(localNames()).toEqual(['a.tha', 'a.thumb.tha', 'c.tha']);
    expect(await open_('a', 'thumb')).toBe('after');
  });

  describe('a restore from a folder that is slow or stops answering', () => {
    const staging = () => join(paths.userData, 'restore-staging');
    const limited = (limitMs: number) =>
      new Backups({ paths, getBackupDir: () => backupDir, clock, appVersion: '0.1.0', limitMs });
    /** `open` does what `instead` says for the files in a folder of the backups. */
    const onRead = async (folder: () => string, instead: (path: string, real: () => ReturnType<typeof open>) => ReturnType<typeof open>) => {
      const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
      vi.mocked(open).mockImplementation((...args) => {
        const path = String(args[0]);
        return path.startsWith(folder()) ? instead(path, () => actual.open(...args)) : actual.open(...args);
      });
      return () => vi.mocked(open).mockImplementation(actual.open);
    };
    const never = () => new Promise<never>(() => {});
    const backedUp = async (...ids: string[]) => {
      for (const id of ids) await addFile(id);
      const info = await run();
      await files.remove(ids);
      writeFileSync(paths.vaultFile, VAULT_2);
      return info;
    };

    it('reports a file that never answers as unanswered, not as missing, and ends', async () => {
      quietly();
      const info = await backedUp('a', 'b', 'c');
      const again = await onRead(shared, (path, real) => (path.endsWith('a.tha') ? never() : real()));
      const restoring = limited(100);
      expect(restoring.leftReading()).toBe(false);
      expect(await restoring.restore(info.id)).toMatchObject({ missing: 0, unanswered: 1 });
      expect(restoring.leftReading()).toBe(true);
      await restoring.replaced();
      again();
      expect(localNames()).toEqual(['b.tha', 'c.tha']);
      expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_1);
      expect(existsSync(staging())).toBe(false);
    });

    it('stops asking a folder that answers nothing, so that few reads are left hanging', async () => {
      quietly();
      const info = await backedUp('a', 'b', 'c', 'd', 'e');
      let asked = 0;
      const again = await onRead(shared, () => (asked++, never()));
      const began = Date.now();
      expect(await limited(50).restore(info.id)).toMatchObject({ missing: 0, unanswered: 5 });
      expect(Date.now() - began).toBeLessThan(2000);
      again();
      expect(asked).toBe(2);
      expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_1);
    });

    it('takes as long as it needs while files keep coming', async () => {
      const info = await backedUp('a', 'b', 'c', 'd');
      const again = await onRead(shared, (_path, real) => new Promise((done) => setTimeout(() => done(real()), 60)));
      expect((await limited(150).restore(info.id)).missing).toBe(0);
      again();
      expect(localNames()).toEqual(['a.tha', 'b.tha', 'c.tha', 'd.tha']);
    });

    const after = <T>(ms: number, work: () => Promise<T>) => new Promise<T>((done) => setTimeout(() => done(work()), ms));
    const ten = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];

    it.each([
      ['two files', ['b.tha', 'c.tha']],
      ['every file', ten.map((id) => `${id}.tha`)],
    ])('brings everything back when %s answers after the limit', async (_name, slow) => {
      quietly();
      const info = await backedUp(...ten);
      const again = await onRead(shared, (path, real) => (slow.includes(basename(path)) ? after(150, real) : real()));
      const restoring = limited(100);
      expect(await restoring.restore(info.id)).toMatchObject({ missing: 0, unanswered: 0 });
      expect(restoring.leftReading()).toBe(false);
      again();
      expect(localNames()).toHaveLength(10);
    });

    it('ends just as soon when a folder that answers nothing has a great many files', async () => {
      quietly();
      const info = await backedUp(...Array.from({ length: 40 }, (_, i) => `f${i}`));
      const again = await onRead(shared, never);
      const began = Date.now();
      expect(await limited(50).restore(info.id)).toMatchObject({ unanswered: 40 });
      expect(Date.now() - began).toBeLessThan(1500);
      again();
    });

    it('asks last for the files that this computer has already', async () => {
      const info = await backedUp('a', 'b', 'c');
      await backups.restore(info.id);
      await files.remove(['c']);
      const asked: string[] = [];
      const again = await onRead(shared, (path, real) => (asked.push(basename(path)), real()));
      await backups.restore(info.id);
      again();
      expect(asked).toEqual(['c.tha', 'a.tha', 'b.tha']);
    });

    it('puts a late file on this computer as soon as it comes, while it asks for the others', async () => {
      quietly();
      const info = await backedUp('a', 'b', 'c');
      let staged: string[] = [];
      const again = await onRead(shared, (path, real) => {
        if (path.endsWith('a.tha')) return after(150, real);
        if (path.endsWith('c.tha')) staged = readdirSync(staging());
        return after(80, real);
      });
      expect(await limited(100).restore(info.id)).toMatchObject({ missing: 0, unanswered: 0 });
      again();
      expect(staged).toContain('0');
      expect(localNames()).toEqual(['a.tha', 'b.tha', 'c.tha']);
    });

    it('takes nothing more that arrives while the last files are being written here', async () => {
      quietly();
      const info = await backedUp('a', 'b', 'c');
      const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
      vi.mocked(writeFile).mockImplementation(async (path, data, options) => {
        // The first two files are slow to write here, the third is not.
        if (String(path).startsWith(staging()) && !String(path).endsWith('2')) await after(600, async () => {});
        return actual.writeFile(path, data, options);
      });
      let askedForB = 0;
      const again = await onRead(shared, (path, real) => {
        if (path.endsWith('a.tha')) return after(90, real);
        // b comes only when it is no longer waited for, and a is still being written.
        if (path.endsWith('b.tha')) return askedForB++ ? never() : after(340, real);
        return real();
      });
      expect(await limited(60).restore(info.id)).toMatchObject({ missing: 0, unanswered: 1 });
      again();
      vi.mocked(writeFile).mockImplementation(actual.writeFile);
      expect(localNames()).toEqual(['a.tha', 'c.tha']);
      expect(readFileSync(join(paths.attachmentsDir, 'owed.json'), 'utf8')).toContain('b.tha');
    });

    it('asks again at the end for a file that did not answer the first time', async () => {
      quietly();
      const info = await backedUp('a', 'b');
      let asked = 0;
      const again = await onRead(shared, (path, real) => (path.endsWith('a.tha') && !asked++ ? never() : real()));
      expect(await limited(80).restore(info.id)).toMatchObject({ missing: 0, unanswered: 0 });
      again();
      expect(localNames()).toEqual(['a.tha', 'b.tha']);
    });

    it('gives a large file more time, as a cloud folder answers only once it has all of it', async () => {
      await addFile('a', 'x'.repeat(100_000));
      const info = await run();
      await files.remove(['a']);
      const again = await onRead(shared, (_path, real) => after(300, real));
      const restoring = limited(80); // and a second for the size
      expect(await restoring.restore(info.id)).toMatchObject({ missing: 0, unanswered: 0 });
      expect(restoring.leftReading()).toBe(false);
      again();
    });

    it('says that the disk is full, and changes nothing', async () => {
      quietly();
      const info = await backedUp('a');
      const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
      vi.mocked(writeFile).mockImplementation(async () => {
        throw Object.assign(new Error('full'), { code: 'ENOSPC' });
      });
      await expect(backups.restore(info.id)).rejects.toThrow('the disk on this Mac is full. Nothing was changed.');
      vi.mocked(writeFile).mockImplementation(actual.writeFile);
      expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_2);
    });

    it('ends when a folder of own copies cannot even be listed', async () => {
      quietly();
      const old = join(backupDir, 'TH-backup-2027-01-01T120000');
      seed('TH-backup-2027-01-01T120000', new Date(2027, 0, 1));
      writeFileSync(join(old, 'vault.thdb'), VAULT_2); writeFileSync(join(old, 'vault.keys.json'), KEYS_2);
      const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
      vi.mocked(readdir).mockImplementation(((path: string, options: never) =>
        path === join(old, 'attachments') ? never() : actual.readdir(path, options)) as typeof readdir);
      const restoring = limited(80);
      await expect(restoring.restore('TH-backup-2027-01-01T120000')).rejects.toThrow('does not answer');
      vi.mocked(readdir).mockImplementation(actual.readdir);
      expect(restoring.leftReading()).toBe(true);
      expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_1);
    });

    it('is abandoned by a quit, with nothing changed', async () => {
      quietly();
      const info = await backedUp('a', 'b');
      let reached = () => {};
      const hanging = new Promise<void>((resolve) => (reached = resolve));
      const again = await onRead(shared, (path, real) => (path.endsWith('b.tha') ? (reached(), never()) : real()));
      const result = backups.restore(info.id); // with the real limit
      await hanging;
      await backups.replaced(); // nothing is being replaced yet
      backups.abandonRestore();
      await expect(result).rejects.toThrow('Nothing was restored');
      await backups.settled();
      expect(backups.leftReading()).toBe(true);
      again();
      expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_2);
      expect(localNames()).toEqual([]);
      expect(existsSync(staging())).toBe(false);
      expect(readdirSync(paths.userData).some((name) => name.startsWith('pre-restore-'))).toBe(false);
    });

    it('does the same with a backup that has its own copies', async () => {
      quietly();
      const old = join(backupDir, 'TH-backup-2027-01-01T120000');
      seed('TH-backup-2027-01-01T120000', new Date(2027, 0, 1));
      writeFileSync(join(old, 'vault.thdb'), VAULT_2); writeFileSync(join(old, 'vault.keys.json'), KEYS_2);
      mkdirSync(join(old, 'attachments'));
      for (const name of ['a1', 'a2']) writeFileSync(join(old, 'attachments', name), name);
      const again = await onRead(() => join(old, 'attachments'), (path, real) => (path.endsWith('a1') ? never() : real()));
      expect(await limited(100).restore('TH-backup-2027-01-01T120000')).toMatchObject({ missing: 0, unanswered: 1 });
      again();
      expect(localNames()).toEqual(['a2']);
      expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_2);
    });

    it('leaves no staged files behind, also not those of a crash', async () => {
      mkdirSync(staging(), { recursive: true }); writeFileSync(join(staging(), '0'), 'left by a crash');
      await limited(100).settled();
      expect(existsSync(staging())).toBe(false);
    });
  });

  describe('files that a restore could not bring back', () => {
    const listedIn = (id: string) => manifestOf(id).attachments.map((file: { name: string }) => file.name);
    /** Backs up three files, loses them here, and restores while the folder does not give `a`. */
    const restoredWithoutA = async (hide: () => void) => {
      for (const id of ['a', 'b', 'c']) await addFile(id);
      const info = await run();
      await files.remove(['a', 'b', 'c']);
      // Removing is what takes a row's file off every list, so put the shared copies back as they were.
      hide();
      await backups.restore(info.id);
      return info;
    };
    const away = () => renameSync(join(shared(), 'a.tha'), join(tmp, 'a.tha'));
    const back = () => renameSync(join(tmp, 'a.tha'), join(shared(), 'a.tha'));

    it('stay listed by later backups, so that they are not removed with the one restored', async () => {
      const first = await restoredWithoutA(away);
      back();
      rmSync(join(backupDir, first.id), { recursive: true }); // as pruning would, some day
      tomorrow();
      const later = await run();
      expect(listedIn(later.id)).toEqual(['b.tha', 'c.tha', 'a.tha']);
      expect(sharedNames()).toEqual(['a.tha', 'b.tha', 'c.tha']);
      expect(await backups.restore(later.id)).toMatchObject({ missing: 0 });
      expect(await open_('a')).toBe('sample a');
      tomorrow();
      expect(listedIn((await run()).id)).toEqual(['a.tha', 'b.tha', 'c.tha']);
    });

    it('are still listed while the folder does not have them either', async () => {
      await restoredWithoutA(away);
      tomorrow();
      expect(listedIn((await run()).id)).toContain('a.tha');
    });

    it('are forgotten when their rows are gone', async () => {
      const first = await restoredWithoutA(away);
      back();
      await files.remove(['a']);
      rmSync(join(backupDir, first.id), { recursive: true });
      tomorrow();
      expect(listedIn((await run()).id)).toEqual(['b.tha', 'c.tha']);
      expect(sharedNames()).toEqual(['b.tha', 'c.tha']);
      await files.remove(['b', 'c']);
      expect(localNames()).toEqual([]);
    });

    it('are not forgotten by a restore that fails', async () => {
      quietly();
      const first = await restoredWithoutA(away);
      back();
      mkdirSync(`${paths.vaultFile}.tmp`);
      writeFileSync(paths.vaultFile, VAULT_2);
      await expect(backups.restore(first.id)).rejects.toThrow('your data is as it was');
      rmSync(`${paths.vaultFile}.tmp`, { recursive: true });
      tomorrow();
      expect(listedIn((await run()).id)).toContain('a.tha');
    });
  });

  describe('a list of files still to come that cannot be read', () => {
    const list = () => join(paths.attachmentsDir, 'owed.json');
    const damaged = '[{"name":';

    it('does not stop a backup, and keeps every shared file', async () => {
      quietly();
      await addFile('a'); await addFile('b'); const first = await run(); await files.remove(['a']);
      writeFileSync(list(), damaged);
      rmSync(join(backupDir, first.id), { recursive: true });
      tomorrow();
      await run();
      expect(sharedNames()).toEqual(['a.tha', 'b.tha']);
      await files.remove(['b']);
      expect(readFileSync(list(), 'utf8')).toBe(damaged);
    });

    it('is not written over by a restore that has files to add to it', async () => {
      quietly();
      await addFile('a'); const info = await run(); await files.remove(['a']);
      rmSync(join(shared(), 'a.tha'));
      writeFileSync(list(), damaged);
      expect((await backups.restore(info.id)).missing).toBe(1);
      expect(readFileSync(list(), 'utf8')).toBe(damaged);
    });
  });

  describe('files that a restored database does not know', () => {
    const longAgo = () => {
      const then = new Date(now.getTime() - 40 * 86_400_000);
      for (const name of localNames()) utimesSync(join(paths.attachmentsDir, name), then, then);
    };

    it('get 30 days from the restore, not from when they were made', async () => {
      const older = await run();
      await addFile('a'); tomorrow(); const newer = await run();
      longAgo();
      await backups.restore(older.id);
      expect(await files.sweep(new Set(), now)).toBe(0);
      expect(await open_('a')).toBe('sample a');
      await backups.restore(newer.id);
      expect(await open_('a')).toBe('sample a');
      expect(await files.sweep(new Set(), new Date(now.getTime() + 31 * 86_400_000))).toBe(1);
    });

    it('are restored around even if their time cannot be set', async () => {
      quietly();
      await addFile('a'); const info = await run();
      vi.mocked(utimes).mockRejectedValueOnce(new Error('no'));
      expect((await backups.restore(info.id)).missing).toBe(0);
    });

    it('are left alone by a sweep while they are put in place, as the two take turns', async () => {
      const info = await run();
      writeFileSync(paths.vaultFile, VAULT_2);
      let release = () => {};
      const held = whileAttachmentsHeld(paths.attachmentsDir, () => new Promise<void>((done) => (release = done)));
      const result = backups.restore(info.id);
      await new Promise((done) => setTimeout(done, 100));
      expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_2);
      release();
      await Promise.all([held, result]);
      expect(readFileSync(paths.vaultFile, 'utf8')).toBe(VAULT_1);
    });
  });

  it.each([
    ['a vault but no manifest', 'vault.thdb'],
    ['only an iCloud placeholder for its vault', '.vault.thdb.icloud'],
  ])('removes no shared file while a backup of the last days has %s', async (_name, file) => {
    await addFile('a'); await run(); await files.remove(['a']);
    rmSync(join(backupDir, 'TH-backup-2027-01-04T153000'), { recursive: true });
    mkdirSync(join(backupDir, 'TH-backup-2027-01-03T120000'));
    writeFileSync(join(backupDir, 'TH-backup-2027-01-03T120000', file), VAULT_1);
    await backups.prune();
    expect(sharedNames()).toEqual(['a.tha']);
    clock.set(new Date(2027, 0, 9));
    await backups.prune();
    expect(sharedNames()).toEqual([]);
  });

  describe('removeAll', () => {
    it('does not claim to be done while a sample is only in iCloud', async () => {
      quietly();
      await addFile('a'); await run();
      writeFileSync(join(shared(), '.b.tha.icloud'), '');
      await expect(backups.removeAll()).rejects.toThrow('TH-attachments');
      expect(readdirSync(shared())).toEqual(['.b.tha.icloud']);
    });

    it('does not claim to be done when a shared file cannot be deleted', async () => {
      quietly();
      await addFile('a'); await addFile('b'); await run();
      const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
      vi.mocked(rm).mockImplementation(async (path, options) => {
        if (String(path).endsWith('a.tha')) throw new Error('busy');
        return actual.rm(path, options);
      });
      await expect(backups.removeAll()).rejects.toThrow(PlainError);
      vi.mocked(rm).mockImplementation(actual.rm);
      expect(sharedNames()).toEqual(['a.tha']);
    });

    it('does not claim to be done while it cannot tell what is still needed', async () => {
      quietly();
      await addFile('a'); await run();
      seed('renamed', now, '{');
      await expect(backups.removeAll()).rejects.toThrow(PlainError);
    });

    it('deletes only its own backups', async () => {
      await addFile('a'); await setThumb('a', 'x');
      mkdirSync(backupDir); writeFileSync(join(backupDir, 'holiday.jpg'), '');
      await run(); await run();
      // Made by an earlier version, and one that a crash cut short.
      seed('TH-backup-2027-01-01T120000', new Date(2027, 0, 1));
      mkdirSync(join(backupDir, 'TH-backup-2027-01-01T120000', 'attachments'));
      writeFileSync(join(backupDir, 'TH-backup-2027-01-01T120000', 'attachments', 'a1'), 'old');
      writeFileSync(join(backupDir, 'TH-backup-2027-01-01T120000', '.DS_Store'), '');
      mkdirSync(join(backupDir, 'TH-backup-2027-01-02T120000'));
      writeFileSync(join(backupDir, 'TH-backup-2027-01-02T120000', 'vault.thdb'), VAULT_1);
      expect(await backups.removeAll()).toEqual({ kept: 0 });
      expect(readdirSync(backupDir)).toEqual(['holiday.jpg']);
      expect(backups.status().lastOkAt).toBeNull();
    });

    it('leaves what is not its own, and counts the backups that it left', async () => {
      await addFile('a'); const first = await run(); await run(); await addFile('b'); await run();
      renameSync(join(backupDir, first.id), join(backupDir, 'my copy'));
      writeFileSync(join(backupDir, 'TH-backup-2027-01-04T153000-2', 'notes.txt'), 'hers');
      writeFileSync(join(shared(), 'notes.txt'), 'hers');
      expect(await backups.removeAll()).toEqual({ kept: 1 });
      expect(readdirSync(backupDir).sort()).toEqual(['TH-attachments', 'TH-backup-2027-01-04T153000-2', 'my copy']);
      expect(readdirSync(join(backupDir, 'TH-backup-2027-01-04T153000-2'))).toEqual(['notes.txt']);
      expect(sharedNames()).toEqual(['a.tha', 'notes.txt']); // `my copy` still needs a.tha
    });

    it('says so if the folder is not there, as with a disk that is not connected', async () => {
      await expect(backups.removeAll()).rejects.toThrow(PlainError);
    });
  });
});

// Root can read and write everything, so this means nothing for it.
it.skipIf(process.getuid?.() === 0)('a folder that cannot be read counts as due, and says so when listed', async () => {
  mkdirSync(backupDir); chmodSync(backupDir, 0o000);
  await expect(backups.list()).rejects.toThrow(PlainError); expect(await backups.dueToday()).toBe(true);
  chmodSync(backupDir, 0o700);
});
