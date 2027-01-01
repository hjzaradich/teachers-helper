import { createHash } from 'node:crypto';
import { constants, watch as watchFolder, type BigIntStats, type FSWatcher } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, rmdir, stat, unlink, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { RESULT_MAX_BYTES, requestSchema, resultFileName, type HandoffRequest } from '../../handoff/formats';
import { PlainError } from '../../plain-error';
import { isWindows } from '../../platform';
import { writeChosenFile } from '../../vault/atomic-write';

// The folder that the app shares with the teacher's own Claude account. Its layout is in handoff/formats.ts.
// Anything can turn up in it: other programs write there, and a service may sync it. So nothing found in it
// is trusted, links are not followed, and only files of the app's own batches are touched, by exact name.
// The hand-off folder itself is her choice and may be a link.

const REQUEST = 'request.json';
const README = 'READ ME.txt';
const FILES = 'files';
/** Finder makes it in every folder she looks into. */
const FINDER = '.DS_Store';

const SETTLE_MS = 500;
const POLL_MS = 5000;
const CHUNK_BYTES = 1_000_000;
const NAME_MAX_BYTES = 200;

// A pipe would hold up an ordinary open for good. Windows has neither of these, and has no such pipes.
const READ = isWindows ? constants.O_RDONLY : constants.O_RDONLY | constants.O_NONBLOCK;
const READ_NO_LINK = isWindows ? READ : READ | constants.O_NOFOLLOW;

const NOT_THERE = 'The hand-off folder is not there. Check that its disk is connected, or choose another folder.';
const DISK_FULL = 'The request could not be written, because the disk is full.';
const NOT_WRITTEN =
  'The request could not be written to the hand-off folder. Check that the folder can be used, or choose another one.';
const SENT_ALREADY = 'This request is in the hand-off folder already.';
const NOT_CLEARED = 'The request could not be cleared from the hand-off folder. Check that the folder can be used.';

const README_TEXT = [
  "Teacher's Helper: a request for Claude",
  '',
  "The Teacher's Helper app made this folder. It holds what you asked Claude to make, and the files that go with it.",
  '',
  'What to do:',
  '',
  '1. Open the Claude app and start a Cowork task with your hand-off folder. That is the folder that holds “requests” and “results”.',
  "2. Type: Do my Teacher's Helper requests.",
  '3. When Claude is done, the draft shows up in the app. Check it before you use it.',
  '',
  'Or use a normal chat: attach “request.json” and everything in “files”, and type the same. Put the file that Claude gives you in “results”.',
  '',
  'Please do not put anything about students in here.',
  'The app clears this folder away when it is no longer needed.',
  '',
].join('\n');

/** Goes to `files/<name>` in the batch. The name is final: see `attachmentNames`. */
export interface BatchFile {
  name: string;
  from: string;
}

export interface WatchedBatch {
  id: string;
  /** An answer is still expected, so the app looks every few seconds as well. */
  waiting: boolean;
}

export interface HandoffFolderOptions {
  dir(): string;
  /**
   * Answers true once the result is dealt with. False or an error means that it is offered again.
   * It must not wait for `lookNow`, because the look that it is part of would then never end.
   */
  onResult(batchId: string, bytes: Uint8Array): Promise<boolean>;
  /** Called once for each version of a file that cannot be used. */
  onProblem(batchId: string, why: 'too-big' | 'unreadable'): void;
  settleMs?: number;
  pollMs?: number;
}

/** File names for attachments, in the order given: safe, short enough, and no two alike on a Mac. */
export function attachmentNames(wanted: string[]): string[] {
  const taken = new Set<string>();
  return wanted.map((one) => {
    const [stem, ending] = splitEnding(safeName(one));
    for (let n = 1; ; n++) {
      const tail = n === 1 ? ending : ` (${n})${ending}`;
      const name = shortened(stem, NAME_MAX_BYTES - Buffer.byteLength(tail)) + tail;
      // A Mac takes names for the same that differ only in case. Upper case also makes “ß” and “ss” alike.
      const key = name.toUpperCase();
      if (taken.has(key)) continue;
      taken.add(key);
      return name;
    }
  });
}

function safeName(wanted: string): string {
  const name = wanted
    // What leads to another folder or is not allowed on some disks, control characters, halves of
    // characters, and marks that make a name read differently from what it is.
    .replace(/[/\\:*?"<>|\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/gu, '-')
    .normalize('NFC')
    // A dot in front hides a file.
    .replace(/^[\s.]+|[\s.]+$/gu, '');
  return name || 'file';
}

function splitEnding(name: string): [stem: string, ending: string] {
  const ending = /(?<=.)\.[\p{L}\p{N}]{1,10}$/su.exec(name)?.[0] ?? '';
  return [name.slice(0, name.length - ending.length), ending];
}

/** Cuts between whole characters as she sees them, so an emoji made of several parts stays whole. */
function shortened(text: string, maxBytes: number): string {
  if (Buffer.byteLength(text) <= maxBytes) return text;
  let kept = '';
  let bytes = 0;
  for (const { segment } of new Intl.Segmenter('en').segment(text)) {
    bytes += Buffer.byteLength(segment);
    if (bytes > maxBytes) break;
    kept += segment;
  }
  return kept.replace(/[\s.]+$/u, '') || 'file';
}

export class HandoffFolder {
  private readonly options: HandoffFolderOptions;
  private readonly settleMs: number;
  private readonly pollMs: number;

  private sending: Promise<unknown> = Promise.resolve();

  /** The batches to look for, and whether each still waits for an answer. */
  private batches = new Map<string, boolean>();
  private running: Promise<void> | null = null;
  private next: Promise<void> | null = null;
  private poll: NodeJS.Timeout | null = null;
  private again: NodeJS.Timeout | null = null;
  private endPause: ((inFull: boolean) => void) | null = null;
  private watcher: { key: string; stop: () => void } | null = null;

  /** The SHA-256 of each batch's file, if the last thing that was passed on or told about it is that it was taken. */
  private readonly taken = new Map<string, string>();
  /** The version of each batch's file that needs no second reading. */
  private readonly finished = new Map<string, string>();
  /** The version of each batch's file that `onProblem` has been told about. */
  private readonly told = new Map<string, string>();

  constructor(options: HandoffFolderOptions) {
    this.options = options;
    this.settleMs = options.settleMs ?? SETTLE_MS;
    this.pollMs = options.pollMs ?? POLL_MS;
  }

  /** Puts a batch in the folder in one step. Throws a PlainError, and then leaves nothing of it behind. */
  send(request: HandoffRequest, files: BatchFile[]): Promise<void> {
    // One after the other, because each clears away the unfinished folders it finds.
    const sent = this.sending.then(() => this.write(request, files));
    this.sending = sent.catch(() => {});
    return sent;
  }

  private async write(request: HandoffRequest, files: BatchFile[]): Promise<void> {
    const { batchId } = request;
    let part: string | null = null;
    try {
      const dir = this.options.dir();
      if (!isBatchId(batchId)) throw new Error('Not a batch id');
      if (!files.every(({ name }) => isFinalName(name))) throw new Error('Not a name for an attachment');
      // Not made anew: it may be on a disk that is not connected, or she may have moved it.
      if (!(await isChosenFolder(dir))) throw new PlainError(NOT_THERE);
      const requests = join(dir, 'requests');
      await mkdir(requests, { recursive: true });
      const results = join(dir, 'results');
      await mkdir(results, { recursive: true });
      // A link here would have the app write and delete somewhere else.
      if (!(await isFolder(requests)) || !(await isFolder(results))) throw new Error('Not a real folder');
      await removeUnfinished(requests);

      part = join(requests, `.${batchId}.part`);
      await mkdir(part);
      if (files.length > 0) await mkdir(join(part, FILES));
      for (const file of files) await copyAttachment(file, join(part, FILES, file.name));
      await writeChosenFile(join(part, README), Buffer.from(README_TEXT));
      await writeChosenFile(join(part, REQUEST), Buffer.from(`${JSON.stringify(request, null, 2)}\n`));

      const batch = join(requests, batchId);
      // A rename would quietly take the place of an empty folder.
      if (await entryAt(batch)) throw new PlainError(SENT_ALREADY);
      await rename(part, batch);
      await flushFolder(requests);
    } catch (error) {
      if (part) {
        await rm(part, { recursive: true, force: true }).catch((left) =>
          console.error('An unfinished request could not be removed:', codeOf(left)),
        );
      }
      if (error instanceof PlainError) throw error;
      // The message of the error can hold a file name, so only its code goes in the log.
      console.error('A request could not be written:', codeOf(error));
      throw new PlainError(codeOf(error) === 'ENOSPC' ? DISK_FULL : NOT_WRITTEN);
    }
  }

  /** Looks for results of these batches from now on, and of no others. Also does a first look. */
  watch(batches: WatchedBatch[]): void {
    this.batches = new Map(batches.filter(({ id }) => isBatchId(id)).map(({ id, waiting }) => [id, waiting]));
    if (this.batches.size === 0) {
      this.letGo();
      return;
    }
    this.poll ??= setInterval(() => void this.pollOnce(), this.pollMs);
    void this.lookNow();
  }

  private async pollOnce(): Promise<void> {
    if (![...this.batches.values()].includes(true)) {
      // A watcher does not tell that its folder was replaced, or that one which was away is back.
      const key = await this.currentKey().catch(() => null);
      if (this.watcher && this.watcher.key === key) return;
    }
    void this.lookNow();
  }

  private async currentKey(): Promise<string | null> {
    return folderKey(join(this.options.dir(), 'results'));
  }

  /** Nothing is passed on after this, until `watch` is called again. */
  stop(): void {
    this.watch([]);
    // The data that took these in may be another by the next `watch`, such as after a restore.
    this.taken.clear();
    this.finished.clear();
    this.told.clear();
  }

  private letGo(): void {
    if (this.poll) clearInterval(this.poll);
    if (this.again) clearTimeout(this.again);
    this.poll = null;
    this.again = null;
    this.watcher?.stop();
    this.endPause?.(false);
  }

  /** Ends after a look that began now or later, and after what it found has been passed on. Never rejects. */
  lookNow(): Promise<void> {
    if (this.next) return this.next;
    if (!this.running) return this.startLook();
    // The one that is running may have gone past a file that has changed since.
    this.next = this.running.then(() => {
      this.next = null;
      return this.startLook();
    });
    return this.next;
  }

  private startLook(): Promise<void> {
    this.running = this.look()
      .catch((error) => console.error('The hand-off folder could not be looked at:', codeOf(error)))
      .finally(() => {
        this.running = null;
      });
    return this.running;
  }

  private async look(): Promise<void> {
    if (this.batches.size === 0) return;
    const results = join(this.options.dir(), 'results');
    // First the watcher, then the files: a change in between is then heard of.
    if (!(await this.followChanges(results))) return;

    const found: { id: string; path: string; before: Measured }[] = [];
    for (const id of this.batches.keys()) {
      const path = join(results, resultFileName(id));
      // One that cannot be reached is looked for again next time.
      const before = await measure(path).catch(() => null);
      if (before && before.version !== this.finished.get(id)) found.push({ id, path, before });
    }
    if (found.length === 0) return;

    // A file that is still being written has changed by the second time.
    if (!(await this.pause())) return;
    let changing = false;
    for (const { id, path, before } of found) {
      if (!this.batches.has(id)) continue;
      const read = await readSettled(path, before);
      if (!this.batches.has(id)) continue;
      if (read === 'changing') changing = true;
      else if (typeof read === 'string') this.tell(id, before.version, read);
      else await this.passOn(id, before.version, read);
    }
    if (changing && this.batches.size > 0) {
      this.again ??= setTimeout(() => {
        this.again = null;
        void this.lookNow();
      }, this.settleMs);
    }
  }

  private tell(id: string, version: string, why: 'too-big' | 'unreadable'): void {
    if (this.told.get(id) !== version) {
      try {
        this.options.onProblem(id, why);
      } catch (error) {
        // The other batches still get their turn, and this one is told again next time.
        console.error('A problem with a result could not be told:', id, codeOf(error));
        return;
      }
      this.told.set(id, version);
      this.taken.delete(id);
    }
    // One that cannot be read is tried again each time, because the reason may go away by itself.
    if (why === 'too-big') this.finished.set(id, version);
  }

  private async passOn(id: string, version: string, bytes: Uint8Array): Promise<void> {
    const sha = sha256(bytes);
    if (this.taken.get(id) !== sha) {
      try {
        if (!(await this.options.onResult(id, bytes))) return;
      } catch (error) {
        console.error('A result could not be taken in:', id, codeOf(error));
        return;
      }
      this.taken.set(id, sha);
      this.told.delete(id);
    }
    this.finished.set(id, version);
  }

  /** False if `stop` cut it short. */
  private pause(): Promise<boolean> {
    return new Promise((resolve) => {
      const end = (inFull: boolean) => {
        clearTimeout(timer);
        this.endPause = null;
        resolve(inFull);
      };
      const timer = setTimeout(() => end(true), this.settleMs);
      this.endPause = end;
    });
  }

  /**
   * Keeps a watcher on the folder that is there now, because one on a folder that was removed hears nothing
   * more. False if there is no folder, or a link in its place.
   */
  private async followChanges(results: string): Promise<boolean> {
    const key = await folderKey(results);
    if (this.watcher && this.watcher.key !== key) this.watcher.stop();
    if (key === null) return false;
    if (this.watcher || this.batches.size === 0) return true;
    let watcher: FSWatcher;
    try {
      watcher = watchFolder(results, () => void this.lookNow());
    } catch {
      return true; // Some disks cannot be watched. The app then looks every few seconds.
    }
    const stop = () => {
      watcher.close();
      if (this.watcher?.stop === stop) this.watcher = null;
    };
    watcher.on('error', stop);
    this.watcher = { key, stop };
    return true;
  }

  /** Whether the request of a batch is there. `away` means that the hand-off folder is not. Throws if nobody can say. */
  async has(batchId: string): Promise<boolean | 'away'> {
    if (!isBatchId(batchId)) throw new Error('Not a batch id');
    const dir = this.options.dir();
    if (!(await isChosenFolder(dir))) return 'away';
    const requests = join(dir, 'requests');
    return (await isRealFolder(requests)) && (await entryAt(join(requests, batchId))) !== null;
  }

  /**
   * Deletes what `send` wrote and then the result, if its SHA-256 in hex is `read`. Anything else stays,
   * and so does a folder that holds it. `away` means that the hand-off folder is not there, for example
   * because its disk is not connected. After that or a PlainError it has to be tried again.
   */
  async clear(batchId: string, names: string[], read: string | null): Promise<'cleared' | 'away'> {
    if (!isBatchId(batchId)) throw new Error('Not a batch id');
    try {
      const dir = this.options.dir();
      if (!(await isChosenFolder(dir))) return 'away';
      const requests = join(dir, 'requests');
      const results = join(dir, 'results');
      // Both before anything is deleted.
      const hasRequests = await isRealFolder(requests);
      const hasResults = await isRealFolder(results);
      // The request goes first: with its result gone, Claude would take it for one that is waiting.
      if (hasRequests) await removeBatch(join(requests, batchId), names);
      if (hasResults && read !== null) await removeResult(join(results, resultFileName(batchId)), read);
      return 'cleared';
    } catch (error) {
      console.error('A request could not be cleared:', batchId, codeOf(error));
      throw new PlainError(NOT_CLEARED);
    }
  }
}

const isBatchId = (id: string): boolean => requestSchema.shape.batchId.safeParse(id).success;

const isFinalName = (name: string): boolean => attachmentNames([name])[0] === name;

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** The code only: a message can hold a path or what she wrote. */
export const codeOf = (error: unknown): string =>
  (error as NodeJS.ErrnoException | null)?.code ?? (error instanceof Error ? error.name : 'unknown');

/** Null only if there is nothing. Any other reason why it cannot be seen is an error. */
async function ifThere<T>(found: Promise<T>): Promise<T | null> {
  try {
    return await found;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(codeOf(error))) return null;
    throw error;
  }
}

const entryAt = (path: string): Promise<BigIntStats | null> => ifThere(lstat(path, { bigint: true }));

const isChosenFolder = async (path: string): Promise<boolean> => (await ifThere(stat(path)))?.isDirectory() ?? false;

/** A link to a folder does not count inside the hand-off folder. */
const isFolder = async (path: string): Promise<boolean> => (await entryAt(path))?.isDirectory() ?? false;

/** False if there is nothing. Anything but a folder is an error. */
async function isRealFolder(path: string): Promise<boolean> {
  const found = await entryAt(path);
  if (found && !found.isDirectory()) throw new Error('Not a real folder');
  return found !== null;
}

/** Tells one folder from another that has taken its place. The inode alone can be used again. */
async function folderKey(path: string): Promise<string | null> {
  const found = await entryAt(path).catch(() => null);
  return found?.isDirectory() ? `${path} ${found.dev} ${found.ino} ${found.birthtimeNs}` : null;
}

interface Measured {
  /** Changes when the file is written to or replaced. */
  version: string;
  /** Not a link, a folder or a pipe. */
  ordinary: boolean;
}

const versionOf = (found: BigIntStats): string => `${found.ino} ${found.size} ${found.mtimeNs}`;

async function measure(path: string): Promise<Measured | null> {
  const found = await entryAt(path);
  return found && { version: versionOf(found), ordinary: found.isFile() };
}

type Unread = 'changing' | 'too-big' | 'unreadable';

/** The bytes, if the file is still the version that was measured before. Reads no more than the limit. */
async function readSettled(path: string, before: Measured): Promise<Uint8Array | Unread> {
  const read = before.ordinary ? await readVersion(path, before.version) : 'unreadable';
  if (read !== 'unreadable') return read;
  // What could not be read may be another version by now, and that one gets its own turn.
  const now = await measure(path).catch(() => before);
  return now?.version === before.version ? read : 'changing';
}

async function readVersion(path: string, version: string): Promise<Uint8Array | Unread> {
  let file: FileHandle;
  try {
    file = await open(path, READ_NO_LINK);
  } catch {
    return 'unreadable';
  }
  try {
    const found = await file.stat({ bigint: true });
    if (versionOf(found) !== version) return 'changing';
    if (found.size > RESULT_MAX_BYTES) return 'too-big';
    const bytes = Buffer.alloc(Number(found.size));
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await file.read(bytes, length, bytes.length - length, length);
      if (bytesRead === 0) return 'changing';
      length += bytesRead;
    }
    return versionOf(await file.stat({ bigint: true })) === version ? bytes : 'changing';
  } catch {
    return 'unreadable';
  } finally {
    await file.close().catch(() => {});
  }
}

/**
 * Copies the bytes and nothing else. A system copy on a Mac brings along that a file is locked or
 * read-only, and the app could then not clear it away.
 */
async function copyAttachment({ name, from }: BatchFile, to: string): Promise<void> {
  const unreadable = () =>
    new PlainError(`“${name}” could not be read. Check that the file is still there, or leave it out.`);
  const source = await open(from, READ).catch(() => {
    throw unreadable();
  });
  try {
    const found = await source.stat().catch(() => null);
    if (!found?.isFile()) throw unreadable();
    const copy = await open(to, 'wx');
    try {
      const chunk = Buffer.alloc(CHUNK_BYTES);
      for (;;) {
        const { bytesRead } = await source.read(chunk, 0, chunk.length, null).catch(() => {
          throw unreadable();
        });
        if (bytesRead === 0) break;
        await copy.writeFile(chunk.subarray(0, bytesRead));
      }
      await copy.sync();
    } finally {
      await copy.close();
    }
  } finally {
    await source.close().catch(() => {});
  }
}

/** Deletes the unfinished folders that a crash during `send` can leave. */
async function removeUnfinished(requests: string): Promise<void> {
  for (const name of await readdir(requests)) {
    const id = /^\.(.+)\.part$/.exec(name)?.[1];
    if (id === undefined || !isBatchId(id)) continue;
    // One that stays is only in the way of its own batch.
    await rm(join(requests, name), { recursive: true, force: true }).catch((error) =>
      console.error('An unfinished request could not be removed:', codeOf(error)),
    );
  }
}

// Makes the rename survive a power loss. Some disks cannot do this, and the batch is in place by now.
async function flushFolder(path: string): Promise<void> {
  if (isWindows) return;
  try {
    const folder = await open(path, 'r');
    try {
      await folder.sync();
    } finally {
      await folder.close();
    }
  } catch (error) {
    console.error('The hand-off folder could not be flushed:', codeOf(error));
  }
}

async function removeBatch(batch: string, names: string[]): Promise<void> {
  if (!(await isRealFolder(batch))) return;
  const request = join(batch, REQUEST);
  await removeOrdinary(request);
  // A link or a folder of that name stays, and Claude could still find a request there.
  if (await entryAt(request)) throw new Error('The request is still there');
  await removeOrdinary(join(batch, README));
  const files = join(batch, FILES);
  if (await isFolder(files)) {
    for (const name of names.filter(isFinalName)) await removeOrdinary(join(files, name));
    await removeOrdinary(join(files, FINDER));
    await removeIfEmpty(files);
  }
  await removeOrdinary(join(batch, FINDER));
  await removeIfEmpty(batch);
}

/** The app writes only ordinary files, so a link or a folder of that name is not its own. */
async function removeOrdinary(path: string): Promise<void> {
  if ((await entryAt(path))?.isFile()) await unlinkIfThere(path);
}

async function unlinkIfThere(path: string): Promise<void> {
  try {
    await unlink(path);
  } catch (error) {
    if (codeOf(error) !== 'ENOENT') throw error;
  }
}

async function removeIfEmpty(path: string): Promise<void> {
  try {
    await rmdir(path);
  } catch (error) {
    if (!['ENOTEMPTY', 'EEXIST', 'ENOENT'].includes(codeOf(error))) throw error;
  }
}

/** Leaves a result that is not the one with this SHA-256. One that cannot be told apart is an error. */
async function removeResult(path: string, sha: string): Promise<void> {
  const found = await measure(path);
  if (!found) return;
  const read = await readSettled(path, found);
  if (read === 'changing' || read === 'unreadable') throw new Error(`The result is ${read}`);
  // One that is too big was never read, so it is another one.
  if (read === 'too-big' || sha256(read) !== sha) return;
  const now = await measure(path);
  if (now && now.version !== found.version) throw new Error('The result is changing');
  // Claude could still replace it between that look and this call. The gap is a moment, and is accepted.
  await unlinkIfThere(path);
}
