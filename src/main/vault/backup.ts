import { mkdir, open, readdir, readFile, rm } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { z } from 'zod';
import type { BackupInfo, BackupStatus } from '../../shared/types';
import { atMost } from '../at-most';
import { assertEnvelope } from '../crypto/envelope';
import { IntegrityError } from '../crypto/errors';
import { parseKeyFile } from '../crypto/keyfile';
import type { Paths } from '../paths';
import { PlainError } from '../plain-error';
import { removeFile, writeFileAtomic } from './atomic-write';
import type { Clock } from './snapshots';

export type BackupReason = 'daily' | 'quit' | 'manual' | 'pre-migration';
export type BackupResult = { ok: true; info: BackupInfo } | { ok: false; error: string };

const VAULT = 'vault.thdb';
const KEYS = 'vault.keys.json';
const KEYS_COPY = 'vault.keys.copy.json'; // only ever in a copy aside, never in a backup
const ATTACHMENTS = 'attachments';
const MANIFEST = 'manifest.json';

/** The longest that a backup folder which does not answer can hold up anything else. */
export const BACKUP_LIMIT_MS = 15_000;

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
  /** How long a restore waits for its turn and for the backup to be read. */
  limitMs?: number;
}

/** Dated copies of the data in the folder she chose. The files are copied as they are, encrypted. */
export class Backups {
  private lastOkAt: string | null = null;
  private lastError: string | null = null;
  private lastStep: Promise<unknown> = Promise.resolve();
  private replacing: Promise<unknown> = Promise.resolve();

  /** Backups that are being restored, by id. */
  private readonly inUse = new Set<string>();

  constructor(private readonly options: BackupsOptions) {}

  /**
   * Copies the files on disk, so let the vault save and check them first. `problem` is why they
   * cannot be copied, if that is known: the run then fails with it. Never throws.
   */
  run(reason: BackupReason, problem?: string): Promise<BackupResult> {
    return this.inTurn(async () => {
      let info: BackupInfo;
      try {
        if (problem) throw new PlainError(problem);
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
      if (keep.has(info) || this.inUse.has(info.id)) continue;
      try {
        // The manifest goes first, so that a delete cut short leaves nothing that looks like a whole backup.
        await rm(join(dir, info.id, MANIFEST), { force: true });
        await rm(join(dir, info.id), { recursive: true, force: true });
      } catch (error) {
        console.error('An old backup could not be removed', error);
      }
    }
  }

  /** Until `work` has ended, no new backup makes this one too old to keep. */
  async whileKeeping<T>(id: string, work: () => Promise<T>): Promise<T> {
    this.inUse.add(id);
    try {
      return await work();
    } finally {
      this.inUse.delete(id);
    }
  }

  /**
   * True if there is no backup from today, or if nobody can tell. Also learns the last backup that
   * worked from the folder, as after a restart there may be none made to tell it.
   */
  async dueToday(): Promise<boolean> {
    await this.settled();
    const today = localDate(this.options.clock.now());
    try {
      const found = await this.list();
      const [newest] = found;
      // Never back: another folder, chosen since, may hold only older ones.
      if (newest && !(Date.parse(newest.createdAt) <= Date.parse(this.lastOkAt ?? ''))) {
        this.lastOkAt = newest.createdAt;
      }
      return !found.some(({ createdAt }) => localDate(new Date(createdAt)) === today);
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
  async restore(id: string, dir?: string): Promise<{ movedAsideTo: string }> {
    let begin = () => {};
    let begun = false;
    let gaveUp = false;
    const ready = new Promise<void>((resolve) => (begin = resolve));
    const result = this.inTurn(async () => {
      const folder = await this.find(id, dir);
      // Read before anything is changed, in case the disk with the backup goes away.
      const [vault, keys] = await Promise.all([VAULT, KEYS].map((name) => readFile(join(folder, name)))).catch(stopped);
      if (gaveUp) throw new PlainError(NO_ANSWER);
      begun = true;
      begin();
      const attachments = await readAll(join(folder, ATTACHMENTS)).catch(stopped);
      const replacing = this.replace(vault, keys, attachments);
      this.replacing = replacing.catch(() => {});
      return replacing;
    });
    // Whoever waits for this holds the vault, and with it every lock and quit.
    const inTime = await atMost(this.options.limitMs ?? BACKUP_LIMIT_MS, Promise.race([ready, result]));
    if (!inTime && !begun) {
      gaveUp = true;
      result.catch(() => {});
      throw new PlainError(NO_ANSWER);
    }
    return result;
  }

  /** Resolves once no data files are being replaced. This never waits for the backup folder. */
  async replaced(): Promise<void> {
    await this.replacing;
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
    const [vault, keys] = await Promise.all([readIfThere(paths.vaultFile), readIfThere(paths.keysFile)]);
    if (!vault || !keys) throw new PlainError('There is no data file to back up yet.');
    // All that can be checked without the passcode.
    assertEnvelope(vault);
    parseKeyFile(keys.toString());
    const folder = await makeFolder(getBackupDir(), `TH-backup-${timestamp(now)}`);
    try {
      await writeNew(join(folder, VAULT), vault);
      await writeNew(join(folder, KEYS), keys);
      await mkdir(join(folder, ATTACHMENTS));
      const attachments = await copyFolder(paths.attachmentsDir, join(folder, ATTACHMENTS));
      const bytes = vault.length + keys.length + attachments;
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

  /** Changes the data files. Everything it needs has been read, so only this computer's disk is used. */
  private async replace(
    vault: Buffer,
    keys: Buffer,
    attachments: Map<string, Buffer>,
  ): Promise<{ movedAsideTo: string }> {
    const { vaultFile, keysFile, keysCopyFile, attachmentsDir } = this.options.paths;
    const movedAsideTo = await this.copyAside().catch(stopped);
    // The vault file goes last: until then, putting the others back is enough to undo it all.
    // The copy of the keys goes before the new keys come, so that no crash leaves old keys beside new data.
    const files: { path: string; bytes: Buffer | null }[] = [
      ...[...attachments].map(([name, bytes]) => ({ path: join(attachmentsDir, name), bytes })),
      { path: keysCopyFile, bytes: null },
      { path: keysFile, bytes: keys },
      { path: vaultFile, bytes: vault },
    ];
    const begun: string[] = [];
    try {
      for (const { path, bytes } of files) {
        await mkdir(dirname(path), { recursive: true });
        begun.push(path); // first, because a write can fail after it has replaced the file
        await (bytes ? writeFileAtomic(path, bytes) : removeFile(path));
      }
    } catch (error) {
      console.error('A restore stopped halfway', error);
      const undone = await putBack(begun.reverse(), this.options.paths, movedAsideTo);
      throw new PlainError(
        undone
          ? `The backup could not be put in place, so your data is as it was. There is also a copy of it in ${movedAsideTo}`
          : `The backup could not be put in place. Please try again. The data you had is kept in ${movedAsideTo}`,
      );
    }
    // Without it all is well too: the next unlock makes one.
    await writeFileAtomic(keysCopyFile, keys).catch((error) =>
      console.error('The copy of the keys file could not be written', error),
    );
    return { movedAsideTo };
  }

  private async copyAside(): Promise<string> {
    const { userData, vaultFile, keysFile, keysCopyFile, attachmentsDir } = this.options.paths;
    const aside = await makeFolder(userData, `pre-restore-${timestamp(this.options.clock.now())}`);
    await copyIfThere(vaultFile, join(aside, VAULT));
    await copyIfThere(keysFile, join(aside, KEYS));
    await copyIfThere(keysCopyFile, join(aside, KEYS_COPY)); // it can be the only good one
    await copyFolder(attachmentsDir, join(aside, ATTACHMENTS));
    await flushFolder(aside);
    await flushFolder(userData);
    return aside;
  }

  private async find(id: string, dir = this.options.getBackupDir()): Promise<string> {
    if (!(await this.list(dir)).some((info) => info.id === id)) {
      throw new PlainError('That backup is no longer there.');
    }
    return join(dir, id);
  }
}

const NO_ANSWER = 'The backup folder does not answer. Nothing was changed. Check its disk, then open the app again.';

function stopped(error: unknown): never {
  console.error('A restore stopped before it changed anything', error);
  throw new PlainError('The backup could not be restored. Nothing was changed.');
}

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code ?? '';

function explain(error: unknown): string {
  if (error instanceof PlainError) return error.message;
  if (error instanceof IntegrityError) {
    return 'There was no backup, because your data file is damaged. Lock the app and unlock it to choose a copy to restore.';
  }
  if (codeOf(error) === 'ENOSPC') return 'There was no backup, because the disk is full.';
  return 'The backup folder cannot be used. Check that it is still there and that its disk is connected, or choose another folder.';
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
    bytes += await copyIfThere(join(from, file), join(to, file));
  }
  return bytes;
}

/** Every file in a folder, by its path relative to it. */
async function readAll(dir: string): Promise<Map<string, Buffer>> {
  const found = new Map<string, Buffer>();
  for (const file of await filesIn(dir)) found.set(file, await readFile(join(dir, file)));
  return found;
}

async function readIfThere(path: string): Promise<Buffer | undefined> {
  try {
    return await readFile(path);
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return undefined;
    throw error;
  }
}

async function copyIfThere(from: string, to: string): Promise<number> {
  const bytes = await readIfThere(from);
  if (bytes) await writeNew(to, bytes);
  return bytes?.length ?? 0;
}

/** Returns files to how they are in the copy aside, where one that did not exist is missing. False if any could not be. */
async function putBack(changed: string[], { userData, keysCopyFile }: Paths, aside: string): Promise<boolean> {
  let allBack = true;
  for (const path of changed) {
    // The vault and keys files come before it. If they are not both back, it may not belong to them.
    if (path === keysCopyFile && !allBack) continue;
    try {
      const before = await readIfThere(join(aside, relative(userData, path)));
      const now = await readIfThere(path);
      if (!before) await rm(path, { force: true });
      else if (!now?.equals(before)) await writeFileAtomic(path, before);
    } catch (error) {
      allBack = false;
      console.error('A file could not be put back after a failed restore', error);
    }
  }
  return allBack;
}

async function writeNew(path: string, bytes: Uint8Array): Promise<void> {
  const file = await open(path, 'wx', 0o600);
  try {
    await file.writeFile(bytes);
    await file.sync().catch(ignoreCannotFlush);
  } finally {
    await file.close();
  }
  if (!(await readFile(path)).equals(bytes)) throw new Error('A copy does not match what was written');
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
