import { mkdir, open, readdir, readFile, rm } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { z } from 'zod';
import type { BackupInfo, BackupStatus } from '../../shared/types';
import type { Paths } from '../paths';
import { PlainError } from '../plain-error';
import { writeFileAtomic } from './atomic-write';
import type { Clock } from './snapshots';

export type BackupReason = 'daily' | 'quit' | 'manual' | 'pre-migration';
export type BackupResult = { ok: true; info: BackupInfo } | { ok: false; error: string };

const VAULT = 'vault.thdb';
const KEYS = 'vault.keys.json';
const ATTACHMENTS = 'attachments';
const MANIFEST = 'manifest.json';

const KEEP_DAYS = 30;
const KEEP_MONTHS = 12;
// Only these are ever deleted.
const OWN_NAME = /^TH-backup-\d{4}-\d\d-\d\dT\d{6}(-\d+)?$/;

const manifestSchema = z.looseObject({
  createdAt: z.iso.datetime(),
  appVersion: z.string(),
  bytes: z.int().nonnegative(),
});

interface BackupsOptions {
  paths: Paths;
  getBackupDir(): string;
  clock: Clock;
  appVersion: string;
}

/** Dated copies of the data in the folder she chose. The files are copied as they are, encrypted. */
export class Backups {
  private lastOkAt: string | null = null;
  private lastError: string | null = null;
  private lastStep: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: BackupsOptions) {}

  /** Copies the files on disk, so flush the vault first. Never throws. */
  run(reason: BackupReason): Promise<BackupResult> {
    return this.inTurn(async () => {
      let info: BackupInfo;
      try {
        info = await this.write();
      } catch (error) {
        console.error(`The ${reason} backup failed`, error);
        this.lastError = explain(error);
        return { ok: false, error: this.lastError };
      }
      this.lastOkAt = info.createdAt;
      this.lastError = null;
      await this.prune().catch((error) => console.error('Old backups could not be removed', error));
      return { ok: true, info };
    });
  }

  /** Newest first. Skips anything without a valid manifest. */
  async list(dir = this.options.getBackupDir()): Promise<BackupInfo[]> {
    const found = await Promise.all((await namesIn(dir)).map((name) => readInfo(dir, name)));
    return found.filter((info) => info !== undefined).sort(newestFirst);
  }

  /**
   * Keeps the newest of each day for 30 days and of each month for 12 months, counting only days and
   * months that have one. Everything from today stays until the day is over.
   */
  async prune(): Promise<void> {
    const dir = this.options.getBackupDir();
    const own = (await this.list(dir)).filter(({ id }) => OWN_NAME.test(id));
    const today = localDate(this.options.clock.now());
    const keep = new Set<BackupInfo>();
    const days = new Set<string>();
    const months = new Set<string>();
    for (const info of own) {
      const day = localDate(new Date(info.createdAt));
      const month = day.slice(0, 7);
      if (day === today) keep.add(info);
      if (!days.has(day) && days.size < KEEP_DAYS) keep.add(info);
      if (!months.has(month) && months.size < KEEP_MONTHS) keep.add(info);
      days.add(day);
      months.add(month);
    }
    for (const info of own) {
      if (!keep.has(info)) await rm(join(dir, info.id), { recursive: true, force: true });
    }
  }

  /** True if there is no backup from today, or if nobody can tell. */
  async dueToday(): Promise<boolean> {
    await this.settled();
    const today = localDate(this.options.clock.now());
    try {
      return !(await this.list()).some(({ createdAt }) => localDate(new Date(createdAt)) === today);
    } catch {
      return true;
    }
  }

  /** The encrypted files of one listed backup, to check before restoring it. */
  async filesOf(id: string, dir?: string): Promise<{ vaultFile: string; keysFile: string }> {
    const folder = await this.find(id, dir);
    return { vaultFile: join(folder, VAULT), keysFile: join(folder, KEYS) };
  }

  /** Puts a backup in place of the current data, which is first copied aside. The vault must be locked. */
  restore(id: string, dir?: string): Promise<{ movedAsideTo: string }> {
    return this.inTurn(async () => {
      const { userData, vaultFile, keysFile, attachmentsDir } = this.options.paths;
      const folder = await this.find(id, dir);
      let movedAsideTo: string;
      let vault: Buffer;
      let keys: Buffer;
      let attachments: string[];
      try {
        // Read before anything is changed, in case the disk with the backup goes away.
        vault = await readFile(join(folder, VAULT));
        keys = await readFile(join(folder, KEYS));
        attachments = await filesIn(join(folder, ATTACHMENTS));
        movedAsideTo = await makeFolder(userData, `pre-restore-${timestamp(this.options.clock.now())}`);
        await copyIfThere(vaultFile, join(movedAsideTo, VAULT));
        await copyIfThere(keysFile, join(movedAsideTo, KEYS));
        await copyFolder(attachmentsDir, join(movedAsideTo, ATTACHMENTS));
        await flushFolder(movedAsideTo);
        await flushFolder(userData);
      } catch (error) {
        console.error('A restore stopped before it changed anything', error);
        throw new PlainError('The backup could not be restored. Nothing was changed.');
      }
      try {
        for (const file of attachments) {
          const target = join(attachmentsDir, file);
          await mkdir(dirname(target), { recursive: true });
          await writeFileAtomic(target, await readFile(join(folder, ATTACHMENTS, file)));
        }
        await writeFileAtomic(keysFile, keys);
        await writeFileAtomic(vaultFile, vault);
      } catch (error) {
        console.error('A restore stopped halfway', error);
        throw new PlainError(
          `The backup could not be put in place. Please try again. The data you had is kept in ${movedAsideTo}`,
        );
      }
      return { movedAsideTo };
    });
  }

  status(): BackupStatus {
    return { lastOkAt: this.lastOkAt, lastError: this.lastError };
  }

  /** Resolves once every backup and restore asked for so far has ended. */
  async settled(): Promise<void> {
    await this.lastStep;
  }

  // One at a time: a backup made during a restore could pair the old data with the new keys.
  private inTurn<T>(step: () => Promise<T>): Promise<T> {
    const result = this.lastStep.then(step);
    this.lastStep = result.catch(() => {});
    return result;
  }

  private async write(): Promise<BackupInfo> {
    const { paths, appVersion, clock, getBackupDir } = this.options;
    const now = clock.now();
    const folder = await makeFolder(getBackupDir(), `TH-backup-${timestamp(now)}`);
    try {
      let bytes = await copyOwn(paths.vaultFile, join(folder, VAULT));
      bytes += await copyOwn(paths.keysFile, join(folder, KEYS));
      await mkdir(join(folder, ATTACHMENTS));
      bytes += await copyFolder(paths.attachmentsDir, join(folder, ATTACHMENTS));
      const manifest = { createdAt: now.toISOString(), appVersion, bytes };
      // Last, so that a folder with a manifest is a whole backup.
      await writeNew(join(folder, MANIFEST), Buffer.from(JSON.stringify(manifest, null, 2)));
      await flushFolder(folder);
      return { id: basename(folder), ...manifest };
    } catch (error) {
      await rm(folder, { recursive: true, force: true }).catch((left) =>
        console.error('A half-made backup could not be removed', left),
      );
      throw error;
    }
  }

  private async find(id: string, dir = this.options.getBackupDir()): Promise<string> {
    if (!(await this.list(dir)).some((info) => info.id === id)) {
      throw new PlainError('That backup is no longer there.');
    }
    return join(dir, id);
  }
}

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code ?? '';

function explain(error: unknown): string {
  if (error instanceof PlainError) return error.message;
  if (codeOf(error) === 'ENOSPC') return 'There was no backup, because the disk is full.';
  return 'The backup folder cannot be used. Check that it is still there and that its disk is connected.';
}

function newestFirst(a: BackupInfo, b: BackupInfo): number {
  // The name only settles a tie: in one second the later one has the higher number.
  return Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id, 'en', { numeric: true });
}

const two = (n: number) => String(n).padStart(2, '0');

const localDate = (time: Date) => `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`;

const timestamp = (time: Date) =>
  `${localDate(time)}T${two(time.getHours())}${two(time.getMinutes())}${two(time.getSeconds())}`;

async function namesIn(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).filter((name) => !/[\\/]/.test(name));
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(codeOf(error))) return [];
    console.error('A backup folder could not be read', error);
    throw new PlainError('That folder could not be read.');
  }
}

async function readInfo(dir: string, id: string): Promise<BackupInfo | undefined> {
  try {
    const text = await readFile(join(dir, id, MANIFEST), 'utf8');
    const { createdAt, appVersion, bytes } = manifestSchema.parse(JSON.parse(text));
    return { id, createdAt, appVersion, bytes };
  } catch {
    return undefined; // not a backup, or not a whole one
  }
}

/** Makes a new folder, with -2, -3 and so on after the name if it is taken. */
async function makeFolder(parent: string, name: string): Promise<string> {
  await mkdir(parent, { recursive: true });
  for (let n = 1; ; n++) {
    const folder = join(parent, n === 1 ? name : `${name}-${n}`);
    try {
      await mkdir(folder);
      return folder;
    } catch (error) {
      if (codeOf(error) !== 'EEXIST') throw error;
    }
  }
}

/** The files in a folder and the folders inside it, as paths relative to it. None if it does not exist. */
async function filesIn(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).map((entry) => relative(dir, join(entry.parentPath, entry.name)));
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return [];
    throw error;
  }
}

async function copyFolder(from: string, to: string): Promise<number> {
  let bytes = 0;
  for (const file of await filesIn(from)) {
    await mkdir(dirname(join(to, file)), { recursive: true });
    bytes += (await copyIfThere(join(from, file), join(to, file))) ?? 0;
  }
  return bytes;
}

async function copyOwn(from: string, to: string): Promise<number> {
  const copied = await copyIfThere(from, to);
  if (copied === undefined) throw new PlainError('There is no data file to back up yet.');
  return copied;
}

async function copyIfThere(from: string, to: string): Promise<number | undefined> {
  let bytes: Buffer;
  try {
    bytes = await readFile(from);
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return undefined;
    throw error;
  }
  await writeNew(to, bytes);
  return bytes.length;
}

async function writeNew(path: string, bytes: Uint8Array): Promise<void> {
  const file = await open(path, 'wx', 0o600);
  try {
    await file.writeFile(bytes);
    await file.sync().catch(ignoreCannotFlush);
  } finally {
    await file.close();
  }
}

// Network and some external drives answer a flush with one of these. Anything else is a real fault.
function ignoreCannotFlush(error: unknown): void {
  if (!['EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EPERM'].includes(codeOf(error))) throw error;
}

// Makes the new names in the folder survive a power loss, where the disk can. The files are flushed already.
async function flushFolder(path: string): Promise<void> {
  try {
    const folder = await open(path, 'r');
    await folder.sync().finally(() => folder.close());
  } catch {
    // Many disks cannot do this.
  }
}
