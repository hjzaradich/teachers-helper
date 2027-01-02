import { watch, type FSWatcher } from 'node:fs';
import { opendir } from 'node:fs/promises';
import { atMost } from '../../at-most';
import { PlainError } from '../../plain-error';
import type { Vault } from '../../vault/vault';
import { scanLibrary, type Found } from './scan';
import { applyChanges, planSync } from './sync';

// How long a screen or button waits for the disk.
const ANSWER_MS = 2000;
const SETTLE_MS = 500;

// Node has four threads for files, and saving needs one. Work on a disk that hangs keeps its thread.
const MOST_AT_ONCE = 3;

const NO_ANSWER = 'The disk with your library folder does not answer. Check the drive, then try again.';

interface LibraryFolderOptions {
  vault: Vault;
  /** The folder in the settings. It can change at any time. */
  dir(): string;
  /** Called when something changed that is not in the vault. What is in it is announced by the vault. */
  tell(): void;
  /**
   * Called at the end of every sync, also when nothing changed. The vault then lists the files as they are in `dir`,
   * or as they were last seen if that cannot be read. `found` is null then.
   */
  synced(dir: string, found: Found | null): void;
  answerMs?: number;
  /** How long after the last change on the disk to look. */
  settleMs?: number;
}

interface Seen {
  available: boolean;
  looseFiles: number;
}

/** One scan after another of one folder, until nobody asks for more. */
interface Run {
  dir: string;
  again: boolean;
  /** True once the folder itself has opened. */
  opened: boolean;
  /** True once it has scanned again because the watch was new. */
  rechecked: boolean;
  done: Promise<void>;
}

/** Keeps the vault's courses, units and files the same as the library folder. It never changes that folder. */
export class LibraryFolder {
  private readonly answerMs: number;
  private run: Run | undefined;
  private seen: (Seen & { dir: string }) | undefined;
  /** The folder that the last sync was of, unless something has come between. */
  private followed: string | undefined;
  private edits = 0;
  private watching: { dir: string; watcher: FSWatcher } | undefined;
  private settling: NodeJS.Timeout | undefined;
  /** When each piece of disk work that has not ended was started. */
  private readonly waitingFor = new Map<Promise<unknown>, number>();
  /** The step that `answer` started last, until it ends. */
  private answering: { dir: string; work: Promise<unknown> } | undefined;

  constructor(private readonly options: LibraryFolderOptions) {
    this.answerMs = options.answerMs ?? ANSWER_MS;
    // While locked nothing is followed, and a restore can put other data in place.
    options.vault.on('state', () => (this.followed = undefined));
  }

  /** What is known about the folder in the settings. Scans first if that is a new one, but waits only so long. */
  async look(): Promise<Seen> {
    const dir = this.options.dir();
    if (this.seen?.dir !== dir) {
      const scan = this.run?.dir === dir ? this.run.done : this.rescan();
      await atMost(this.answerMs, scan).catch(() => {}); // a failure has been logged
    }
    if (this.seen?.dir === dir) return { available: this.seen.available, looseFiles: this.seen.looseFiles };
    // A big library on a slow disk takes longer. That is no reason to say that it is gone.
    return { available: this.run?.dir === dir && this.run.opened, looseFiles: 0 };
  }

  /** True once the folder in the settings has been looked through, or found to be gone. */
  hasLooked(): boolean {
    return this.seen?.dir === this.options.dir();
  }

  /** Resolves once the vault says what the disk said after this call, or the vault is locked. */
  rescan(): Promise<void> {
    const dir = this.options.dir();
    if (!this.isUnlocked()) return Promise.resolve();
    if (this.run?.dir === dir) {
      this.run.again = true;
      return this.run.done;
    }
    // A run for another folder is left behind, because it may never end. What it finds is not used.
    const run: Run = { dir, again: false, opened: false, rechecked: false, done: Promise.resolve() };
    this.run = run;
    if (this.followed !== dir) this.followed = undefined;
    run.done = this.track(
      this.scan(run)
        .catch((error) => {
          console.error('The library folder could not be followed', error);
          throw error;
        })
        .finally(() => {
          if (this.run === run) this.run = undefined;
        }),
    );
    return run.done;
  }

  /** As `rescan`, for when she waits for it. Throws a PlainError if the folder does not answer in time. */
  async retry(): Promise<void> {
    const ended = await atMost(this.answerMs, this.rescan());
    // A folder that has opened answers. What is in it follows when the scan ends.
    if (!ended && !this.run?.opened) throw new PlainError(NO_ANSWER);
  }

  /** As `rescan`, for when nobody waits for it. */
  rescanSoon(): void {
    this.rescan().catch(() => {}); // logged already
  }

  /** To be called with every change made here to the disk and the vault. A scan from before it knows only half of it. */
  edited(): void {
    this.edits++;
    this.rescanSoon();
  }

  /**
   * Runs a step on the disk of the library, one at a time, and waits for it, but not forever. Throws a PlainError if
   * the disk does not answer. While an earlier step gets no answer, and if its turn does not come in time, the step is
   * never started: each one that hangs keeps a thread that saving needs.
   */
  async answer<T>(step: () => Promise<T>): Promise<T> {
    const dir = this.options.dir();
    const until = Date.now() + this.answerMs;
    for (;;) {
      const before = this.answering;
      const isLate = before !== undefined && this.isLate(before.work);
      if (isLate && before.dir === dir) throw new PlainError(NO_ANSWER);
      // One for another folder is left behind, as a scan is.
      const first = before && !isLate ? [before.work] : this.waitingFor.size >= MOST_AT_ONCE ? [...this.waitingFor.keys()] : [];
      if (first.length === 0) break;
      const over = Promise.race(first).catch(() => {});
      const left = until - Date.now();
      // One for another folder is in the way only until it is late itself.
      const late = before && !isLate && before.dir !== dir ? this.untilLate(before.work) : Infinity;
      const isOver = await atMost(Math.max(0, Math.min(left, late)), over);
      if (!isOver && left <= late) throw new PlainError(NO_ANSWER);
    }
    const work = step();
    const mine = { dir, work };
    this.answering = mine;
    const ended = () => {
      if (this.answering === mine) this.answering = undefined;
    };
    work.then(ended, ended);
    return this.inTime(work, NO_ANSWER);
  }

  /** Waits for work that has been started, but not forever. Throws a PlainError that says `tooLong`. */
  async inTime<T>(work: Promise<T>, tooLong: string): Promise<T> {
    if (!(await atMost(this.answerMs, this.track(work)))) throw new PlainError(tooLong);
    return work;
  }

  /** True while the disk has kept something waiting for too long. */
  hangs(): boolean {
    return [...this.waitingFor.keys()].some((work) => this.isLate(work));
  }

  /** Counts work on the disk until it ends. */
  track<T>(work: Promise<T>): Promise<T> {
    if (this.waitingFor.has(work)) return work;
    this.waitingFor.set(work, Date.now());
    const ended = () => void this.waitingFor.delete(work);
    work.then(ended, ended);
    return work;
  }

  stop(): void {
    this.stopWatching();
    clearTimeout(this.settling);
  }

  private async scan(run: Run): Promise<void> {
    do {
      run.again = false;
      run.opened = false;
      const { edits } = this;
      run.opened = await opens(run.dir);
      if (run.opened && this.run === run) this.isBack(run.dir);
      const found = run.opened ? await scanLibrary(run.dir) : null;
      // Anything can have happened meanwhile.
      if (this.run !== run || !this.isUnlocked()) return;
      if (edits === this.edits) this.sync(run, found);
      else run.again = true;
    } while (run.again);
  }

  /** Windows need not wait for the scan to hear that the folder is there again. */
  private isBack(dir: string): void {
    if (this.seen?.dir !== dir || this.seen.available) return;
    this.seen.available = true;
    this.options.tell();
  }

  private sync(run: Run, found: Found | null): void {
    const { dir } = run;
    const { vault, tell } = this.options;
    const before = this.seen?.dir === dir ? this.seen : undefined;
    // Before any window hears of a change, and asks.
    this.seen = { dir, available: found !== null, looseFiles: found?.looseFiles ?? before?.looseFiles ?? 0 };
    const followEmpty = this.followed === dir;
    this.followed = undefined;
    const changes = found ? vault.read((db) => planSync(db, found, { followEmpty })) : [];
    if (changes.length > 0) {
      const tables = new Set<string>(changes.map((change) => change.table));
      // Tasks and labs show the name of their unit.
      if (tables.has('unit')) tables.add('task').add('lab');
      vault.write((db) => applyChanges(db, changes), [...tables]);
    }
    if (before?.available !== this.seen.available || before.looseFiles !== this.seen.looseFiles) tell();
    if (found) {
      this.followed = dir;
      if (this.watch(dir) && !run.rechecked) {
        // For what was put in after the scan had passed and before the watch began.
        run.rechecked = true;
        run.again = true;
      }
    } else {
      this.stopWatching();
    }
    this.options.synced(dir, found);
  }

  // True if a watch has begun. The other reasons to scan still work without one, so a failure is only
  // logged, and the next scan tries again.
  private watch(dir: string): boolean {
    if (this.watching?.dir === dir) return false;
    this.stopWatching();
    try {
      const watcher = watch(dir, { recursive: true }, () => this.settle());
      this.watching = { dir, watcher };
      watcher.on('error', (error) => {
        logWatch(error);
        if (this.watching?.watcher === watcher) this.stopWatching();
      });
      return true;
    } catch (error) {
      logWatch(error);
      return false;
    }
  }

  private stopWatching(): void {
    this.watching?.watcher.close();
    this.watching = undefined;
  }

  private settle(): void {
    clearTimeout(this.settling);
    this.settling = setTimeout(() => this.rescanSoon(), this.options.settleMs ?? SETTLE_MS);
  }

  private isLate(work: Promise<unknown>): boolean {
    return this.untilLate(work) <= 0;
  }

  /** How many milliseconds work may still take. Without end for work that has ended. */
  private untilLate(work: Promise<unknown>): number {
    const since = this.waitingFor.get(work);
    return since === undefined ? Infinity : since + this.answerMs - Date.now();
  }

  private isUnlocked(): boolean {
    return this.options.vault.state() === 'unlocked';
  }
}

async function opens(dir: string): Promise<boolean> {
  try {
    await (await opendir(dir)).close();
    return true;
  } catch {
    return false;
  }
}

// The code only: the message names the folder.
const logWatch = (error: unknown) =>
  console.error('The library folder cannot be watched:', (error as NodeJS.ErrnoException).code);
