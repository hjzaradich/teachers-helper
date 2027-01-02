import { createHash } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { z } from 'zod';
import type { BackupInfo, BackupStatus } from '../../shared/types';
import { atMost } from '../at-most';
import { assertEnvelope } from '../crypto/envelope';
import { IntegrityError } from '../crypto/errors';
import { parseKeyFile } from '../crypto/keyfile';
import { codeOf } from '../failures';
import type { Paths } from '../paths';
import { PlainError } from '../plain-error';
import { removeFile, writeFileAtomic } from './atomic-write';
import {
  isAttachmentName,
  isThumbName,
  localName,
  owedBytes,
  owedFile,
  readOwed,
  restartStrayClocks,
  STORED_NAME,
  whileAttachmentsHeld,
  type Owed,
} from './attachments';
import { keptKeys, keptKeysName } from './set-aside';
import type { Clock } from './snapshots';

export type BackupReason = 'daily' | 'quit' | 'manual' | 'pre-migration';
export type BackupResult = { ok: true; info: BackupInfo } | { ok: false; error: string };

const VAULT = 'vault.thdb';
const KEYS = 'vault.keys.json';
const KEYS_COPY = 'vault.keys.copy.json'; // only ever in a copy aside, never in a backup
const KEYS_NEXT = 'vault.keys.next.json'; // the same
const ATTACHMENTS = 'attachments';
const MANIFEST = 'manifest.json';
/** One folder for the attachments of every backup beside it, so that each is kept once. */
const SHARED = 'TH-attachments';
/** Where a restore gathers what it needs on this Mac. Only encrypted files, and only until it ends. */
const STAGING = 'restore-staging';
const CHUNK = 256 * 1024;
/** The most reads that may be waiting with no answer at once. */
const MOST_UNANSWERED = 2;
/** What a file gets on top of the limit before it first answers: time to come in at 100 kB a second. */
const MS_PER_BYTE = 0.01;
/** How long a backup without a manifest may still be on its way, in days. */
const ARRIVING_DAYS = 4;

/** The longest that a backup folder which does not answer can hold up anything else. */
export const BACKUP_LIMIT_MS = 15_000;

/** How often to look again, and how long to wait, while a change of keys replaces the two files. */
const PAIR_TRIES = 25;
const PAIR_WAIT_MS = 200;

const KEEP_DAYS = 30;
const KEEP_MONTHS = 12;
// Only these are ever deleted.
const OWN_NAME = /^TH-backup-\d{4}-\d\d-\d\dT\d{6}(-\d+)?$/;

const manifestSchema = z.looseObject({
  createdAt: z.iso.datetime(),
  appVersion: z.string(),
  bytes: z.int().nonnegative(),
  /** What this backup needs from the shared folder. Without it, an earlier version made a copy of its own. */
  attachments: z.array(z.object({ name: z.string().regex(STORED_NAME), bytes: z.int().nonnegative() })).optional(),
});

type Listed = NonNullable<z.infer<typeof manifestSchema>['attachments']>[number];

/** A file to put in place. `load` gives its bytes, null to delete it, or nothing to leave it as it is. */
interface Incoming {
  path: string;
  load(): Promise<Buffer | null | undefined>;
}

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

  /** True once a read of the backup folder was given up on. It may still be waiting. */
  private stranded = false;

  /** One for each restore that has not ended, to abandon it by. */
  private readonly restores = new Set<AbortController>();

  constructor(private readonly options: BackupsOptions) {
    // A crash in the middle of a restore leaves what it had gathered.
    this.lastStep = removeFolder(join(options.paths.userData, STAGING));
  }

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
        console.error(`The ${reason} backup failed`, codeOf(error));
        this.lastError = explain(error);
        return { ok: false, error: this.lastError };
      }
      this.lastOkAt = info.createdAt;
      this.lastError = null;
      await this.prune().catch((error) => console.error('Old backups could not be removed', codeOf(error)));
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
        console.error('An old backup could not be removed', codeOf(error));
      }
    }
    // Without the list of what is still to come, nobody can tell which shared files are needed.
    if (await readOwed(this.options.paths.attachmentsDir)) await removeUnlisted(dir, this.options.clock.now());
  }

  /**
   * Deletes the backups in the chosen folder. Only what the app made goes: a backup that she renamed
   * stays, with the attachments it needs. `kept` is how many folders there still hold a backup.
   */
  removeAll(): Promise<{ kept: number }> {
    return this.inTurn(async () => {
      const dir = this.options.getBackupDir();
      // A disk that is not connected must not look like one with nothing left on it.
      await stat(dir).catch((error) => {
        console.error('The backup folder could not be found', codeOf(error));
        throw new PlainError('The backup folder is not there, so no backup was deleted. Connect its disk and try again.');
      });
      for (const folder of await foldersIn(dir)) {
        if (!OWN_NAME.test(folder) || this.inUse.has(folder)) continue;
        await emptyBackup(join(dir, folder)).catch((error) => console.error('A backup could not be removed', codeOf(error)));
      }
      const allGone = await removeUnlisted(dir, this.options.clock.now()).catch((error) => {
        console.error('Old attachments could not be removed', codeOf(error));
        return false;
      });
      await rmdir(join(dir, SHARED)).catch(() => {}); // only if it is empty
      this.lastOkAt = null;
      let kept = 0;
      for (const folder of await foldersIn(dir)) {
        // One of its own that cannot be looked into may still hold everything.
        const names = await namesIn(join(dir, folder)).catch(() => (OWN_NAME.test(folder) ? [VAULT] : []));
        if (BACKUP_PARTS.some((part) => names.includes(part))) kept++;
      }
      if (!allGone) {
        throw new PlainError(
          'Not every work sample in the backup folder could be deleted. What is left is in its folder TH-attachments.',
        );
      }
      return { kept };
    });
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

  /**
   * Puts a backup in place of the current data, which is first copied aside. The vault must be locked.
   * `missing` counts the attachment files that the backup lists and that are not there or are damaged,
   * `unanswered` those that the folder did not give in time. Neither counts one this computer still has.
   */
  async restore(id: string, dir?: string): Promise<{ movedAsideTo: string; missing: number; unanswered: number }> {
    let begin = () => {};
    let begun = false;
    let gaveUp = false;
    const ready = new Promise<void>((resolve) => (begin = resolve));
    const abandon = new AbortController();
    this.restores.add(abandon);
    const result = this.inTurn(async () => {
      const folder = await this.find(id, dir);
      // Read before anything is changed, in case the disk with the backup goes away.
      const [vault, keys] = await Promise.all([VAULT, KEYS].map((name) => readFile(join(folder, name)))).catch(stopped);
      const { attachments: listed } = await readManifest(folder).catch(stopped);
      if (gaveUp) throw new PlainError(NO_ANSWER);
      begun = true;
      begin();
      return this.gatherAndReplace(folder, vault, keys, listed, abandon.signal);
    });
    const ended = () => void this.restores.delete(abandon);
    result.then(ended, ended);
    // Whoever waits for this holds the vault, and with it every lock and quit.
    const inTime = await atMost(this.options.limitMs ?? BACKUP_LIMIT_MS, Promise.race([ready, result]));
    if (!inTime && !begun) {
      gaveUp = true;
      result.catch(() => {});
      throw new PlainError(NO_ANSWER);
    }
    return result;
  }

  /** Ends every restore that has not started to replace files yet. Nothing is changed by those. */
  abandonRestore(): void {
    for (const restore of this.restores) restore.abort();
  }

  /** True if a read that was given up on may keep the process from ending by itself. */
  leftReading(): boolean {
    return this.stranded;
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

  /**
   * Everything is copied from the backup folder to this Mac first, so that a folder which stops
   * answering cannot hold up the replacing, or a quit that waits for it.
   */
  private async gatherAndReplace(
    folder: string,
    vault: Buffer,
    keys: Buffer,
    listed: Listed[] | undefined,
    signal: AbortSignal,
  ): Promise<{ movedAsideTo: string; missing: number; unanswered: number }> {
    const { userData, attachmentsDir } = this.options.paths;
    const staging = join(userData, STAGING);
    const wait: Wait = { limitMs: this.options.limitMs ?? BACKUP_LIMIT_MS, signal, pending: new Set() };
    try {
      const { incoming, ...counts } = await (async () => {
        await removeFolder(staging);
        await mkdir(staging, { recursive: true });
        return listed
          ? gatherShared(join(dirname(folder), SHARED), listed, attachmentsDir, staging, wait)
          : gatherOwnCopy(join(folder, ATTACHMENTS), attachmentsDir, staging, wait);
      })().catch((error) => {
        if (error instanceof PlainError) throw error;
        return stopped(error);
      });
      if (signal.aborted) throw new PlainError(ABANDONED);
      // A sweep that is still running has an older list of samples, so it ends first.
      const replacing = whileAttachmentsHeld(attachmentsDir, () => this.replace(vault, keys, incoming));
      this.replacing = replacing.catch(() => {});
      return { ...(await replacing), ...counts };
    } finally {
      if (wait.pending.size > 0 || signal.aborted) this.stranded = true;
      await removeFolder(staging);
    }
  }

  private async write(): Promise<BackupInfo> {
    const { paths, appVersion, clock, getBackupDir } = this.options;
    const now = clock.now();
    const { vault, keys } = await readPair(paths);
    if (!vault || !keys) throw new PlainError('There is no data file to back up yet.');
    // All that can be checked without the passcode.
    assertEnvelope(vault);
    parseKeyFile(keys.toString());
    const folder = await makeFolder(getBackupDir(), `TH-backup-${timestamp(now)}`);
    try {
      await writeNew(join(folder, VAULT), vault);
      await writeNew(join(folder, KEYS), keys);
      const attachments = await share(paths.attachmentsDir, join(dirname(folder), SHARED));
      const bytes = attachments.reduce((sum, file) => sum + file.bytes, vault.length + keys.length);
      const info = { createdAt: now.toISOString(), appVersion, bytes };
      // Last, so that a folder with a manifest is a whole backup.
      await writeWhole(join(folder, MANIFEST), Buffer.from(JSON.stringify({ ...info, attachments }, null, 2)));
      await flushFolder(folder);
      return { id: basename(folder), ...info };
    } catch (error) {
      await rm(folder, { recursive: true, force: true }).catch((left) =>
        console.error('A half-made backup could not be removed', codeOf(left)),
      );
      throw error;
    }
  }

  /** Changes the data files. Everything it needs is on this computer, so only its disk is used. */
  private async replace(vault: Buffer, keys: Buffer, attachments: Incoming[]): Promise<{ movedAsideTo: string }> {
    const { userData, vaultFile, keysFile, keysCopyFile, keysNextFile, attachmentsDir } = this.options.paths;
    const movedAsideTo = await this.copyAside().catch(stopped);
    // The backup may not know the newest samples. First, so that no crash leaves them to a sweep.
    await restartStrayClocks(attachmentsDir, this.options.clock.now());
    // The backup can have keys of its own, and a crash can come between any two files. So the keys that
    // are there first get another name as well, which the next unlock also tries. Keys that wait there
    // already, after something else was cut short, stay until the data is replaced: they may be the ones.
    // The vault file goes last, so that from then on the backup's keys are there for it.
    // The copy of the keys goes before the new keys come, so that it is never older than they are.
    // Attachments of the current data that the backup lacks stay: nothing of hers is deleted here.
    const current = (await Promise.all([keysFile, keysCopyFile].map(readIfThere))).filter((bytes) => bytes !== undefined);
    const different = current.filter((bytes, at) => current.findIndex((other) => other.equals(bytes)) === at);
    const files: Incoming[] = [
      ...attachments,
      // A second apart, because a name is only looked for and not yet used.
      ...different.map((bytes, at) => ({
        path: keptKeysName(userData, new Date(this.options.clock.now().getTime() + at * 1000)),
        load: async () => bytes,
      })),
      { path: keysCopyFile, load: async () => null },
      { path: keysFile, load: async () => keys },
      { path: vaultFile, load: async () => vault },
    ];
    const begun: string[] = [];
    try {
      for (const { path, load } of files) {
        const bytes = await load();
        if (bytes === undefined) continue;
        await mkdir(dirname(path), { recursive: true });
        begun.push(path); // first, because a write can fail after it has replaced the file
        await (bytes ? writeFileAtomic(path, bytes) : removeFile(path));
      }
    } catch (error) {
      console.error('A restore stopped halfway', codeOf(error));
      const undone = await putBack(begun.reverse(), this.options.paths, movedAsideTo);
      throw new PlainError(
        undone
          ? `The backup could not be put in place, so your data is as it was. There is also a copy of it in ${movedAsideTo}`
          : `The backup could not be put in place. Please try again. The data you had is kept in ${movedAsideTo}`,
      );
    }
    // Left there, they do no harm: the next unlock sees that they are not needed.
    for (const path of [keysNextFile, ...keptKeys(userData)]) {
      await removeFile(path).catch((error) => console.error('Waiting keys could not be removed', codeOf(error)));
    }
    // Without it all is well too: the next unlock makes one.
    await writeFileAtomic(keysCopyFile, keys).catch((error) =>
      console.error('The copy of the keys file could not be written', codeOf(error)),
    );
    return { movedAsideTo };
  }

  private async copyAside(): Promise<string> {
    const { userData, vaultFile, keysFile, keysCopyFile, keysNextFile, attachmentsDir } = this.options.paths;
    const aside = await makeFolder(userData, `pre-restore-${timestamp(this.options.clock.now())}`);
    await copyIfThere(vaultFile, join(aside, VAULT));
    await copyIfThere(keysFile, join(aside, KEYS));
    await copyIfThere(keysCopyFile, join(aside, KEYS_COPY)); // it can be the only good one
    await copyIfThere(keysNextFile, join(aside, KEYS_NEXT)); // so can this, and these
    for (const path of keptKeys(userData)) await copyIfThere(path, join(aside, basename(path)));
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
const ABANDONED = "Nothing was restored, because Teacher's Helper is closing.";
const BACKUP_PARTS = [VAULT, MANIFEST, ATTACHMENTS, `.${VAULT}.icloud`, `.${MANIFEST}.icloud`];

function stopped(error: unknown): never {
  console.error('A restore stopped before it changed anything', codeOf(error));
  const why = codeOf(error) === 'ENOSPC' ? ', because the disk on this Mac is full' : '';
  throw new PlainError(`The backup could not be restored${why}. Nothing was changed.`);
}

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
    console.error('A backup folder could not be read', codeOf(error));
    throw new PlainError('That folder could not be read.');
  }
}

async function readManifest(folder: string) {
  return manifestSchema.parse(JSON.parse(await readFile(join(folder, MANIFEST), 'utf8')));
}

async function readInfo(dir: string, id: string): Promise<BackupInfo | undefined> {
  try {
    const { createdAt, appVersion, bytes } = await readManifest(join(dir, id));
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

/**
 * Puts the attachments on this computer into the shared folder, and returns what this backup needs of
 * it. Only a file that is new there is read, as the folder can be a slow one in the cloud.
 */
async function share(from: string, shared: string): Promise<Listed[]> {
  // In turn: this backup would otherwise list, and so keep, files that are just being deleted.
  const names = (await whileAttachmentsHeld(from, () => namesIn(from))).filter(isAttachmentName).sort();
  const listed: Listed[] = [];
  // What a restore could not bring back is listed as it was, until it is here again.
  const here = new Set(names);
  const owed = ((await readOwed(from)) ?? []).filter(({ name }) => !here.has(localName(name)));
  if (names.length === 0) return owed;
  await mkdir(shared, { recursive: true });
  for (const name of names) {
    const path = join(from, name);
    const thumb = isThumbName(name) ? await readIfThere(path) : undefined;
    const size = isThumbName(name) ? thumb?.length : await sizeOf(path);
    if (size === undefined) continue; // removed meanwhile
    // A new thumbnail gets a new name, so that an older backup keeps the one it was made with.
    const stored = thumb ? name.replace(/\.tha$/, `.${shortHash(thumb)}.tha`) : name;
    const there = await sizeOf(join(shared, stored));
    // A copy that was cut off is shorter. So is a file damaged here, which must not replace a whole one.
    if (there !== undefined && there >= size) {
      listed.push({ name: stored, bytes: there });
      continue;
    }
    const bytes = thumb ?? (await readIfThere(path));
    if (!bytes) continue;
    await writeWhole(join(shared, stored), bytes);
    listed.push({ name: stored, bytes: bytes.length });
  }
  await flushFolder(shared);
  await flushFolder(dirname(shared));
  return [...listed, ...owed];
}

const shortHash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

/** What a restore waits for from the backup folder, and what it has seen of it. */
interface Wait {
  /** The longest with nothing arriving. */
  limitMs: number;
  signal: AbortSignal;
  /** What was asked for, given up on for now, and has still not answered. */
  pending: Set<Promise<unknown>>;
}

class NoAnswer extends Error {
  override name = 'NoAnswer';
}

/**
 * `work`, unless the restore is abandoned or nothing arrives: for the limit, and for `extraMs` more
 * before the first piece. `onPiece` is given what to call when a piece arrives.
 */
function answer<T>(
  work: Promise<T>,
  { limitMs, signal }: Wait,
  { extraMs = 0, onPiece }: { extraMs?: number; onPiece?: (arrived: () => void) => void } = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let over = false;
    let timer: NodeJS.Timeout | undefined;
    const end = () => {
      over = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abandon);
    };
    const give = (error: unknown) => {
      if (over) return;
      end();
      reject(error);
    };
    const abandon = () => give(new PlainError(ABANDONED));
    const startTimer = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => give(new NoAnswer()), ms);
    };
    work.then((value) => {
      if (over) return;
      end();
      resolve(value);
    }, give);
    signal.addEventListener('abort', abandon);
    if (signal.aborted) return abandon();
    startTimer(limitMs + extraMs);
    onPiece?.(() => {
      if (!over) startTimer(limitMs);
    });
  });
}

/** Counts something as unanswered until it answers, if it ever does. */
function stillWaiting(wait: Wait, work: Promise<unknown>): void {
  if (wait.pending.has(work)) return;
  wait.pending.add(work);
  const answered = () => void wait.pending.delete(work);
  work.then(answered, answered);
}

/** A file of a backup being read, which goes on when nobody waits for it any more. */
interface Reading<T> {
  result: Promise<T>;
  /** Settles when the read does. The same for all who wait for one read, and holds none of its bytes. */
  asked: Promise<void>;
  onPiece(arrived: () => void): void;
}

/** Reads in pieces, so that a slow disk is given time as long as pieces arrive. */
function startReading(path: string): Reading<Buffer> {
  let arrived = () => {};
  const read = async () => {
    const file = await open(path, 'r');
    try {
      const pieces: Buffer[] = [];
      for (;;) {
        const { bytesRead, buffer } = await file.read(Buffer.alloc(CHUNK), 0, CHUNK);
        arrived();
        if (bytesRead === 0) return Buffer.concat(pieces);
        pieces.push(buffer.subarray(0, bytesRead));
      }
    } finally {
      await file.close().catch(() => {});
    }
  };
  const bytes = read();
  bytes.catch(() => {}); // handled by whoever waits, if anyone still does
  const asked = bytes.then(
    () => {},
    () => {},
  );
  return { result: bytes, asked, onPiece: (fn) => (arrived = fn) };
}

interface Wanted {
  from: string;
  /** As the backup lists it, or 0 where that is not known. */
  size: number;
}

/** What came of asking for a file: what was read, a failure to read it, or nothing yet. */
type Outcome<T> = { value: T } | { failed: unknown } | 'unanswered';

async function outcomeOf<T>(reading: Reading<T>, { size }: Wanted, wait: Wait): Promise<Outcome<T>> {
  try {
    // A cloud folder says nothing until it has the whole file, so a large one is given longer.
    const extraMs = size * MS_PER_BYTE;
    return { value: await answer(reading.result, wait, { extraMs, onPiece: reading.onPiece }) };
  } catch (error) {
    if (error instanceof PlainError) throw error;
    if (!(error instanceof NoAnswer)) return { failed: error };
    stillWaiting(wait, reading.asked);
    console.error('A file in the backup folder did not answer');
    return 'unanswered';
  }
}

/**
 * True if another file may be asked for. Each unanswered one holds one of the few file threads, so
 * with too many this waits for one of them. If none comes within the limit, the folder is not
 * answering.
 */
async function roomToAsk(wait: Wait): Promise<boolean> {
  if (wait.pending.size < MOST_UNANSWERED) return true;
  const one = Promise.race([...wait.pending].map((work) => work.then(() => {}, () => {})));
  await answer(one, wait).catch((error) => {
    if (!(error instanceof NoAnswer)) throw error;
  });
  return wait.pending.size < MOST_UNANSWERED;
}

/**
 * Asks the folder for each file in turn, and at the end once more for those that did not answer.
 * `got` is called once for each that answered, as soon as it does. Returns those that never did.
 */
async function askForEach<F extends Wanted>(
  files: F[],
  wait: Wait,
  got: (file: F, outcome: Exclude<Outcome<Buffer>, 'unanswered'>) => Promise<void>,
): Promise<F[]> {
  const handled = new Map<F, Promise<void>>();
  let closed = false;
  const handle = (file: F, outcome: Exclude<Outcome<Buffer>, 'unanswered'>) => {
    let done = handled.get(file);
    if (!done && !closed) {
      done = got(file, outcome);
      done.catch(() => {}); // thrown at the end
      handled.set(file, done);
    }
    return done;
  };
  const later: { file: F; late?: Reading<boolean> }[] = [];
  // Once the folder has been given up on, it is not waited for again until something comes after all,
  // or until the second round.
  let silent = false;
  const mayAsk = async () => {
    silent = silent ? wait.pending.size >= MOST_UNANSWERED : !(await roomToAsk(wait));
    return !silent;
  };
  const ask = async (file: F) => {
    const reading = startReading(file.from);
    const outcome = await outcomeOf(reading, file, wait);
    if (outcome !== 'unanswered') {
      await handle(file, outcome);
      return { failed: 'failed' in outcome };
    }
    // Handled the moment it comes, so that what comes late does not pile up in memory.
    const result = reading.result.then((value) => (void handle(file, { value }), true));
    result.catch(() => {});
    return { late: { result, asked: reading.asked, onPiece: reading.onPiece } };
  };
  try {
    for (const file of files) {
      if (!(await mayAsk())) later.push({ file });
      else {
        const { late } = await ask(file);
        if (late) later.push({ file, late });
      }
    }
    silent = false;
    for (const { file, late } of later) {
      // What was asked for may have come by now. If not, and there is room, it is asked for afresh.
      const outcome: Outcome<boolean> = late ? await outcomeOf(late, file, wait) : 'unanswered';
      if (handled.has(file)) continue;
      const again = (await mayAsk()) ? await ask(file) : undefined;
      // With no room to ask again, a failure to read is what there is to report.
      if (!again && outcome !== 'unanswered' && 'failed' in outcome) await handle(file, outcome);
    }
    // Nothing more is taken from here on: it would be neither put in place nor counted.
    closed = true;
    await Promise.all(handled.values());
    return files.filter((file) => !handled.has(file));
  } finally {
    // What comes from now on is of no use, and the place for it may be another restore's.
    closed = true;
  }
}

/** Keeps the bytes on this Mac until it is their turn to be put in place. */
async function stage(staged: string, path: string, bytes: Buffer): Promise<Incoming> {
  await writeFile(staged, bytes, { mode: 0o600 });
  const load = async () => {
    const found = await readFile(staged);
    return (await readIfThere(path))?.equals(found) ? undefined : found;
  };
  return { path, load };
}

async function gatherShared(shared: string, listed: Listed[], to: string, staging: string, wait: Wait) {
  const wanted = listed.map(({ name, bytes: size }, index) => ({
    from: join(shared, name),
    size,
    name,
    path: join(to, localName(name)),
    staged: join(staging, String(index)),
  }));
  const incoming: Incoming[] = [];
  // Whether this computer has a file that will do instead. An older thumbnail still shows the sample.
  const isHere = async ({ path, size }: (typeof wanted)[number]) => {
    const here = await sizeOf(path);
    return here !== undefined && (isThumbName(path) || here === size);
  };
  // Those that this computer can do without come last, so that a slow folder is asked for the others first.
  const here = new Set<(typeof wanted)[number]>();
  for (const file of wanted) if (await isHere(file)) here.add(file);
  const inTurn = [...wanted].sort((a, b) => Number(here.has(a)) - Number(here.has(b)));
  let missing = 0;
  const lost: Owed[] = [];
  const isLost = async (file: (typeof wanted)[number]) => {
    if (await isHere(file)) return false;
    lost.push({ name: file.name, bytes: file.size });
    return true;
  };
  const never = await askForEach(inTurn, wait, async (file, outcome) => {
    // One that cannot be read must not keep her from the rest of her data.
    if ('failed' in outcome) console.error('An attachment could not be read from a backup', codeOf(outcome.failed));
    else if (outcome.value.length === file.size && isEnvelope(outcome.value)) {
      incoming.push(await stage(file.staged, file.path, outcome.value));
      return;
    }
    if (await isLost(file)) missing++;
  });
  let unanswered = 0;
  for (const file of never) if (await isLost(file)) unanswered++;
  const before = lost.length > 0 ? await readOwed(to) : null;
  // A list that cannot be read is left as it is. While it is there, no shared file is removed.
  if (before) {
    // With what was owed before: the data being replaced may yet come back.
    const owed = new Map([...before, ...lost].map((file) => [localName(file.name), file]));
    const bytes = owedBytes([...owed.values()]);
    // First, so that no crash leaves the data in place without it.
    incoming.unshift({ path: owedFile(to), load: async () => bytes });
  }
  return { incoming, missing, unanswered };
}

/** The attachments of a backup made before they were shared. */
async function gatherOwnCopy(from: string, to: string, staging: string, wait: Wait) {
  const listing = filesIn(from);
  const files = await answer(listing, wait).catch((error) => {
    if (!(error instanceof NoAnswer)) throw error;
    stillWaiting(wait, listing);
    throw new PlainError(NO_ANSWER);
  });
  // Their sizes are not listed, and asking the folder for each could hang as well.
  const wanted = files.map((name, index) => ({
    from: join(from, name),
    size: 0,
    path: join(to, name),
    staged: join(staging, String(index)),
  }));
  const incoming: Incoming[] = [];
  const never = await askForEach(wanted, wait, async (file, outcome) => {
    if ('failed' in outcome) throw outcome.failed;
    incoming.push(await stage(file.staged, file.path, outcome.value));
  });
  return { incoming, missing: 0, unanswered: never.length };
}

/** Never rejects. */
async function removeFolder(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true }).catch((error) =>
    console.error('A folder could not be removed', codeOf(error)),
  );
}

function isEnvelope(bytes: Buffer): boolean {
  try {
    assertEnvelope(bytes);
    return true;
  } catch {
    return false;
  }
}

async function sizeOf(path: string): Promise<number | undefined> {
  try {
    return (await stat(path)).size;
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return undefined;
    throw error;
  }
}

async function foldersIn(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory() && entry.name !== SHARED).map((entry) => entry.name);
}

/** True for a backup of the last days that holds data and no manifest: half made, or still arriving. */
async function mayStillArrive(dir: string, folder: string, now: Date): Promise<boolean> {
  if (!OWN_NAME.test(folder)) return false;
  const made = new Date(`${folder.slice(10, 20)}T00:00:00`);
  if (now.getTime() - made.getTime() >= ARRIVING_DAYS * 86_400_000) return false;
  const vaults = await Promise.all([VAULT, `.${VAULT}.icloud`].map((name) => sizeOf(join(dir, folder, name))));
  return vaults.some((size) => size !== undefined);
}

/** What the backup in a folder needs from the shared folder. Null or a throw if that cannot be told. */
async function listedBy(dir: string, folder: string, now: Date): Promise<Listed[] | null> {
  try {
    return (await readManifest(join(dir, folder))).attachments ?? [];
  } catch (error) {
    // No manifest, no backup. Unless iCloud has taken it off this Mac, which leaves a file by this name.
    const placeholder = join(dir, folder, `.${MANIFEST}.icloud`);
    if (codeOf(error) !== 'ENOENT' || (await sizeOf(placeholder)) !== undefined) throw error;
    return (await mayStillArrive(dir, folder, now)) ? null : [];
  }
}

/**
 * Removes the shared files that no backup lists. None goes while any list cannot be told. False if
 * some that may be unlisted are still there.
 */
async function removeUnlisted(dir: string, now: Date): Promise<boolean> {
  const shared = join(dir, SHARED);
  const isStored = (name: string) => STORED_NAME.test(name.replace(/\.tmp$/, ''));
  const names = await namesIn(shared);
  const ours = names.filter(isStored);
  // What iCloud leaves of a file that it has taken off this Mac.
  const away = names.flatMap((name) => /^\.(.+)\.icloud$/.exec(name)?.[1] ?? []).filter(isStored);
  if (ours.length + away.length === 0) return true;
  const needed = new Set<string>();
  for (const folder of await foldersIn(dir)) {
    const listed = await listedBy(dir, folder, now);
    if (!listed) return false;
    for (const { name } of listed) needed.add(name);
  }
  let allGone = away.every((name) => needed.has(name));
  for (const name of ours) {
    if (needed.has(name)) continue;
    await rm(join(shared, name), { force: true }).catch((error) => {
      console.error('A shared file could not be removed', codeOf(error));
      allGone = false;
    });
  }
  return allGone;
}

/** Deletes what a backup is made of, and then its folder if nothing else is in it. */
async function emptyBackup(folder: string): Promise<void> {
  // The manifest first, as in pruning. The last is what the Mac leaves in a folder that was looked at.
  for (const name of [MANIFEST, `${MANIFEST}.tmp`, VAULT, KEYS, '.DS_Store']) {
    await rm(join(folder, name), { force: true });
  }
  await rm(join(folder, ATTACHMENTS), { recursive: true, force: true });
  await rmdir(folder).catch((error) => {
    if (codeOf(error) !== 'ENOTEMPTY') throw error;
  });
}

/** Writes under another name first, so that a file with the right name is a whole one. */
async function writeWhole(path: string, bytes: Uint8Array): Promise<void> {
  const temp = `${path}.tmp`;
  try {
    await rm(temp, { force: true });
    await writeNew(temp, bytes);
    await rename(temp, path);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

/**
 * The data file and the keys that open it. A change of keys replaces one after the other, and its new
 * keys wait beside them from before the first until after the second. So the two belong together if
 * nothing else waits once the data is read, and the keys are still the same after that.
 */
async function readPair({ userData, vaultFile, keysFile, keysNextFile }: Paths) {
  for (let tries = 1; ; tries++) {
    const keys = await readIfThere(keysFile);
    const vault = await readIfThere(vaultFile);
    const waiting = await Promise.all([keysNextFile, ...keptKeys(userData)].map(readIfThere));
    const after = await readIfThere(keysFile);
    const same = (other: Buffer | undefined) => (keys && other ? keys.equals(other) : keys === other);
    if (same(after) && waiting.every((other) => !other || same(other))) return { vault, keys };
    if (tries === PAIR_TRIES) {
      throw new PlainError(
        'There was no backup, because a change of your passcode or a restore is not finished. Lock the app, unlock it and press Back up now.',
      );
    }
    await new Promise((resolve) => setTimeout(resolve, PAIR_WAIT_MS));
  }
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
async function putBack(changed: string[], { userData, attachmentsDir }: Paths, aside: string): Promise<boolean> {
  let allBack = true;
  for (const path of changed) {
    // The vault file comes first. If it is not back, the backup's keys must stay with it. If the keys
    // are not, the ones that were kept must stay, which then open it.
    if (!allBack && dirname(path) !== attachmentsDir) continue;
    try {
      const before = await readIfThere(join(aside, relative(userData, path)));
      const now = await readIfThere(path);
      if (!before) await rm(path, { force: true });
      else if (!now?.equals(before)) await writeFileAtomic(path, before);
    } catch (error) {
      allBack = false;
      console.error('A file could not be put back after a failed restore', codeOf(error));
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
