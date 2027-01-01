import { createHash } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, rmdir, stat } from 'node:fs/promises';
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
import { isAttachmentName, isThumbName } from './attachments';
import type { Clock } from './snapshots';

export type BackupReason = 'daily' | 'quit' | 'manual' | 'pre-migration';
export type BackupResult = { ok: true; info: BackupInfo } | { ok: false; error: string };

const VAULT = 'vault.thdb';
const KEYS = 'vault.keys.json';
const KEYS_COPY = 'vault.keys.copy.json'; // only ever in a copy aside, never in a backup
const ATTACHMENTS = 'attachments';
const MANIFEST = 'manifest.json';
/** One folder for the attachments of every backup beside it, so that each is kept once. */
const SHARED = 'TH-attachments';

/** The longest that a backup folder which does not answer can hold up anything else. */
export const BACKUP_LIMIT_MS = 15_000;

const KEEP_DAYS = 30;
const KEEP_MONTHS = 12;
// Only these are ever deleted.
const OWN_NAME = /^TH-backup-\d{4}-\d\d-\d\dT\d{6}(-\d+)?$/;

// A file in the shared folder. A thumbnail can be written again, so its name there says which one it is.
const STORED_NAME = /^[A-Za-z0-9_-]{1,80}(\.thumb\.[0-9a-f]{16})?\.tha$/;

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
    await removeUnlisted(dir);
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
        await emptyBackup(join(dir, folder)).catch((error) => console.error('A backup could not be removed', error));
      }
      await removeUnlisted(dir).catch((error) => console.error('Old attachments could not be removed', error));
      await rmdir(join(dir, SHARED)).catch(() => {}); // only if it is empty
      this.lastOkAt = null;
      let kept = 0;
      for (const folder of await foldersIn(dir)) {
        // One of its own that cannot be looked into may still hold everything.
        const names = await namesIn(join(dir, folder)).catch(() => (OWN_NAME.test(folder) ? [VAULT] : []));
        if (names.includes(MANIFEST) || names.includes(VAULT)) kept++;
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
   * `missing` counts the attachments that the backup lists and that could not be brought back.
   */
  async restore(id: string, dir?: string): Promise<{ movedAsideTo: string; missing: number }> {
    let begin = () => {};
    let begun = false;
    let gaveUp = false;
    const ready = new Promise<void>((resolve) => (begin = resolve));
    const result = this.inTurn(async () => {
      const folder = await this.find(id, dir);
      // Read before anything is changed, in case the disk with the backup goes away.
      const [vault, keys] = await Promise.all([VAULT, KEYS].map((name) => readFile(join(folder, name)))).catch(stopped);
      const { attachments: listed } = await readManifest(folder).catch(stopped);
      if (gaveUp) throw new PlainError(NO_ANSWER);
      begun = true;
      begin();
      const { attachmentsDir } = this.options.paths;
      let missing = 0;
      const incoming = listed
        ? fromShared(join(dirname(folder), SHARED), listed, attachmentsDir, () => missing++)
        : await fromOwnCopy(join(folder, ATTACHMENTS), attachmentsDir).catch(stopped);
      const replacing = this.replace(vault, keys, incoming);
      this.replacing = replacing.catch(() => {});
      return { ...(await replacing), missing };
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
      const attachments = await share(paths.attachmentsDir, join(dirname(folder), SHARED));
      const bytes = attachments.reduce((sum, file) => sum + file.bytes, vault.length + keys.length);
      const info = { createdAt: now.toISOString(), appVersion, bytes };
      // Last, so that a folder with a manifest is a whole backup.
      await writeWhole(join(folder, MANIFEST), Buffer.from(JSON.stringify({ ...info, attachments }, null, 2)));
      await flushFolder(folder);
      return { id: basename(folder), ...info };
    } catch (error) {
      await rm(folder, { recursive: true, force: true }).catch((left) =>
        console.error('A half-made backup could not be removed', left),
      );
      throw error;
    }
  }

  /** Changes the data files. Everything it needs has been read, so only this computer's disk is used. */
  private async replace(vault: Buffer, keys: Buffer, attachments: Incoming[]): Promise<{ movedAsideTo: string }> {
    const { vaultFile, keysFile, keysCopyFile } = this.options.paths;
    const movedAsideTo = await this.copyAside().catch(stopped);
    // The vault file goes last: until then, putting the others back is enough to undo it all.
    // The copy of the keys goes before the new keys come, so that no crash leaves old keys beside new data.
    // Attachments of the current data that the backup lacks stay: nothing of hers is deleted here.
    const files: Incoming[] = [
      ...attachments,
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
  const names = (await namesIn(from)).filter(isAttachmentName).sort();
  const listed: Listed[] = [];
  if (names.length === 0) return listed;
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
  return listed;
}

const shortHash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

/** The listed attachments, each read only when it is its turn to be put in place. */
function fromShared(shared: string, listed: Listed[], to: string, countMissing: () => void): Incoming[] {
  return listed.map(({ name, bytes: size }) => {
    const path = join(to, name.replace(/\.thumb\.[0-9a-f]{16}\.tha$/, '.thumb.tha'));
    const load = async () => {
      // One that cannot be read must not keep her from the rest of her data.
      const bytes = await readIfThere(join(shared, name)).catch((error) => {
        console.error('An attachment could not be read from a backup', codeOf(error));
        return undefined;
      });
      if (bytes?.length === size && isEnvelope(bytes)) {
        return (await readIfThere(path))?.equals(bytes) ? undefined : bytes;
      }
      // What is on this computer stays. An older thumbnail still shows the sample.
      const here = await sizeOf(path);
      if (here === undefined || (!isThumbName(path) && here !== size)) countMissing();
      return undefined;
    };
    return { path, load };
  });
}

/** The attachments of a backup made before they were shared. */
async function fromOwnCopy(from: string, to: string): Promise<Incoming[]> {
  return (await filesIn(from)).map((file) => ({ path: join(to, file), load: () => readFile(join(from, file)) }));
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

/** What the backup in a folder needs from the shared folder. Throws if that cannot be told. */
async function listedBy(folder: string): Promise<Listed[]> {
  try {
    return (await readManifest(folder)).attachments ?? [];
  } catch (error) {
    // No manifest, no backup. Unless iCloud has taken it off this Mac, which leaves a file by this name.
    const none = codeOf(error) === 'ENOENT' && (await sizeOf(join(folder, `.${MANIFEST}.icloud`))) === undefined;
    if (none) return [];
    throw error;
  }
}

/** Removes the shared files that no backup lists. None goes if any list cannot be read. */
async function removeUnlisted(dir: string): Promise<void> {
  const shared = join(dir, SHARED);
  const ours = (await namesIn(shared)).filter((name) => STORED_NAME.test(name.replace(/\.tmp$/, '')));
  if (ours.length === 0) return;
  const needed = new Set<string>();
  for (const folder of await foldersIn(dir)) {
    for (const { name } of await listedBy(join(dir, folder))) needed.add(name);
  }
  for (const name of ours) {
    if (!needed.has(name)) await rm(join(shared, name), { force: true });
  }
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
