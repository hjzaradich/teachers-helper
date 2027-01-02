import { extname } from 'node:path';
import type { UtilityProcess } from 'electron';
import { find, type Doc } from '../../../shared/library/match';
import type { Beginning } from './cut';
import type { FileToRead, FromWorker, Named, ToWorker } from './index-worker';

export interface IndexedFile {
  /** Stays the same when the file is renamed or moved. */
  key: string;
  path: string;
  name: string;
  bytes: number;
  modifiedMs: number;
  /**
   * True while its folder or drive is not there. Then it is not looked for, but what was read earlier counts. As soon
   * as it is back, it is read if it has not been.
   */
  missing?: boolean;
}

interface Hit {
  key: string;
  snippet: string | null;
}

interface Answer {
  hits: Hit[];
  /** True if text that was read could not be searched just now. Asking again later gives more. */
  incomplete: boolean;
}

/**
 * Why there is no answer to what a file says. `gaveUp`: it is too large, took too long, or ended the process.
 * `unreachable`: the disk did not give it. `busy`: it has not been read yet. `gone`: it is not in the list.
 * `down`: the process does not run.
 */
export type NoText = 'gaveUp' | 'unreachable' | 'busy' | 'gone' | 'down';

/** For one file, and for the start of the process. */
const TIMEOUT_MS = 30_000;
/** After this a search is answered from the names, because the process is busy with a file. */
const SEARCH_MS = 1500;
/** After this she hears that a text is not there yet. The file is still read, so asking again later can help. */
const TEXT_MS = 15_000;
/**
 * A file that the disk did not give is asked for again with an update, but not more often than this. If it took too
 * long, the process had to be ended for it, so the wait doubles each time.
 */
const RETRY_MS = 60_000;
const MAX_RETRY_MS = 60 * 60_000;
/** A process that ends by itself this many times, each time within a minute, is not started again. */
const MAX_ENDS = 3;
const MINUTE = 60_000;

/** Raise this when more or other text is read from files, so that all are read again. */
const FORMAT = 2;

/** `new`: what was kept earlier has not been looked at. `gaveUp`: it is too large, reading it ended the process, or took too long. */
type State = 'new' | 'unread' | 'done' | 'unreachable' | 'gaveUp';

interface Entry {
  doc: Doc; // without text, for finding it by name here
  file: FileToRead;
  state: State;
  missing: boolean;
  /** True if its text was there for searching before the process was last started. */
  wasDone: boolean;
  /** When it was last asked for with `read`. 0: never. */
  triedAt: number;
  /** How often that took too long because it had to be downloaded. */
  timeouts: number;
}

interface Worker {
  child: UtilityProcess;
  ready: boolean;
  startedAt: number;
}

/** Somebody who waits for the text of a file. */
interface Reader {
  key: string;
  /** True while the process has been asked for the text, and not only for the file to be read. */
  asked: boolean;
  /** Without an answer: something has changed, so look again. */
  go(answer?: Beginning | null): void;
}

/**
 * Finds files by their name and by the text in them. The work is done in a process of its own, one file at a time.
 * If that process is busy, being restarted or cannot run at all, files are still found by name.
 */
export class LibraryIndex {
  private readonly entries = new Map<string, Entry>();
  private worker: Worker | null = null;
  /** The file that the process has been asked for. */
  private current: { file: FileToRead; reading: boolean; away: boolean } | null = null;
  private clock: NodeJS.Timeout | undefined;
  private ends = 0;
  private stopped = false;
  private readonly searches = new Map<number, (hits: Hit[] | null) => void>();
  private searchId = 0;
  private readonly readers = new Map<number, Reader>();
  private toldOfSaveError = false;

  constructor(private readonly options: { dir: string; fork(): UtilityProcess; timeoutMs?: number }) {}

  /**
   * Takes the whole list of files. What was kept for a file that is not in it is deleted, so a library that cannot
   * be reached for now is no reason to pass an empty list.
   */
  update(files: IndexedFile[]): void {
    if (this.stopped) return;
    const set: Named[] = [];
    const gone = new Set(this.entries.keys());
    for (const { key, path, name, bytes, modifiedMs, missing = false } of files) {
      gone.delete(key);
      const before = this.entries.get(key);
      if (before?.doc.name !== name) set.push({ key, name });
      const file = { key, path, bytes, stamp: stampOf({ path, bytes, modifiedMs }) };
      if (before?.file.stamp !== file.stamp) {
        this.entries.set(key, { doc: { key, name, text: '' }, file, state: 'new', missing, wasDone: false, triedAt: 0, timeouts: 0 });
      } else {
        const elsewhere = before.file.path !== path || before.missing;
        if (before.state === 'unreachable' && (elsewhere || Date.now() - before.triedAt >= retryAfter(before))) before.state = 'unread';
        before.missing = missing;
        before.file = file;
        before.doc.name = name;
      }
    }
    for (const key of gone) this.entries.delete(key);
    if (this.worker && (set.length > 0 || gone.size > 0)) this.send({ do: 'files', set, removed: [...gone] });
    this.next();
    this.wake();
  }

  /** Always answers, and within two seconds. By name only if the process cannot answer. */
  search(query: string, limit: number): Promise<Answer> {
    if (!this.worker?.ready) return Promise.resolve(this.byName(query, limit));
    const id = ++this.searchId;
    return new Promise((resolve) => {
      const answer = (hits: Hit[] | null) => {
        clearTimeout(timer);
        this.searches.delete(id);
        // The process may not have heard yet that a file is gone.
        if (!hits) return resolve(this.byName(query, limit));
        resolve({ hits: hits.filter(({ key }) => this.entries.has(key)), incomplete: this.isComingBack() });
      };
      const timer = setTimeout(() => answer(null), SEARCH_MS);
      this.searches.set(id, answer);
      this.send({ do: 'search', id, query, limit });
    });
  }

  /** False if the file has changed since the last update, or was not there to be read. */
  isUpToDate(file: Pick<IndexedFile, 'key' | 'path' | 'bytes' | 'modifiedMs'>): boolean {
    const entry = this.entries.get(file.key);
    return entry !== undefined && !entry.missing && entry.file.stamp === stampOf(file);
  }

  /**
   * The text of a file as it was written, or its beginning if it is longer than `max`. Null if no text can be read
   * from it. A file that has not been read yet is read before all others.
   */
  async textOf(key: string, max: number, waitMs = TEXT_MS): Promise<Beginning | null | NoText> {
    const id = ++this.searchId;
    const reader: Reader = { key, asked: false, go: () => {} };
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      reader.go();
    }, waitMs);
    this.readers.set(id, reader);
    try {
      const before = this.entries.get(key);
      if (before?.state === 'unreachable') before.state = 'unread'; // somebody waits for it now
      this.next();
      for (;;) {
        const entry = this.entries.get(key);
        if (this.stopped || this.isDown()) return 'down';
        if (!entry) return 'gone';
        if (entry.state === 'gaveUp') return 'gaveUp';
        if (entry.state === 'unreachable' || (entry.state === 'unread' && entry.missing)) return 'unreachable';
        if (late) return 'busy';
        reader.asked = entry.state === 'done';
        const answer = await new Promise<Beginning | null | undefined>((resolve) => {
          reader.go = resolve;
          if (reader.asked) this.send({ do: 'text', id, key, max });
        });
        // Not if the file changed or went while the process was answering.
        if (answer !== undefined && this.entries.get(key) === entry) return answer;
      }
    } finally {
      clearTimeout(timer);
      this.readers.delete(id);
    }
  }

  /** How many files may still turn out to hold what she looks for. */
  remaining(): number {
    if (this.stopped || this.isDown()) return 0;
    return [...this.entries.values()].filter((entry) => entry.state === 'new' || isToRead(entry)).length;
  }

  /** How many files are found by name only because the disk did not give them. Zero if nothing is read at all. */
  notRead(): number {
    if (this.stopped || this.isDown()) return 0;
    return [...this.entries.values()].filter((entry) => entry.state === 'unreachable' || (entry.state === 'unread' && entry.missing)).length;
  }

  /** True if the process has been given up, so that files are found by name only. */
  isDown(): boolean {
    return this.ends >= MAX_ENDS;
  }

  /** Ends the process. After this, files are found by name only. */
  stop(): void {
    this.stopped = true;
    this.release()?.child.kill();
  }

  private byName(query: string, limit: number): Answer {
    const hits = find([...this.entries.values()].map(({ doc }) => doc), query, limit);
    return { hits, incomplete: this.entries.size > 0 && !this.stopped && !this.isDown() };
  }

  /** True while text that could be searched before a restart of the process has not all been loaded again. */
  private isComingBack(): boolean {
    return [...this.entries.values()].some((entry) => entry.wasDone && (entry.state === 'new' || isToRead(entry)));
  }

  private send(message: ToWorker): void {
    this.worker?.child.postMessage(message);
  }

  /** Has those look again who wait for a file to be read. */
  private wake(): void {
    for (const reader of [...this.readers.values()]) if (!reader.asked) reader.go();
  }

  /**
   * Asks for the next file, if the process is free. One that somebody waits for comes first, then what was kept,
   * because that takes no time, then what was never tried.
   */
  private next(): void {
    if (this.stopped || this.isDown() || this.current) return;
    const entries = [...this.entries.values()];
    const entry =
      [...this.readers.values()].map(({ key }) => this.entries.get(key)).find((e) => e && (e.state === 'new' || isToRead(e))) ??
      entries.find(({ state }) => state === 'new') ??
      entries.filter(isToRead).sort((a, b) => a.triedAt - b.triedAt)[0];
    if (!entry) return;
    if (!this.worker) return this.start();
    if (!this.worker.ready) return;
    const reading = entry.state === 'unread';
    this.current = { file: entry.file, reading, away: false };
    this.startClock();
    this.send({ do: reading ? 'read' : 'load', file: entry.file });
  }

  private start(): void {
    let child: UtilityProcess;
    try {
      child = this.options.fork();
    } catch {
      return this.ended();
    }
    const worker: Worker = { child, ready: false, startedAt: Date.now() };
    this.worker = worker;
    child.on('message', (message: FromWorker) => {
      if (this.worker === worker) this.receive(message);
    });
    child.on('exit', () => {
      if (this.worker === worker) this.ended();
    });
    // Without a listener this would be thrown in the app. 'exit' follows.
    child.on('error', () => {});
    // A new process knows no text, so what was read has to be loaded again.
    for (const entry of this.entries.values()) {
      if (entry.state === 'done') Object.assign(entry, { state: 'new', wasDone: true });
    }
    this.startClock();
    this.send({ do: 'start', dir: this.options.dir, files: [...this.entries.values()].map(({ doc }) => ({ key: doc.key, name: doc.name })) });
  }

  private receive(message: FromWorker): void {
    switch (message.is) {
      case 'ready':
        this.stopClock();
        this.worker!.ready = true;
        for (const { state, file } of this.entries.values()) if (state === 'gaveUp') this.send({ do: 'giveUp', file });
        this.next();
        break;
      case 'reading':
        if (this.current?.file.key === message.key) this.current.away = message.away;
        break;
      case 'file':
        this.fileDone(message);
        break;
      case 'hits':
        this.searches.get(message.id)?.(message.hits);
        break;
      case 'text':
        this.readers.get(message.id)?.go(message.text);
        break;
    }
  }

  private fileDone({ key, result, saveError }: Extract<FromWorker, { is: 'file' }>): void {
    const { file: asked, reading } = this.current ?? {};
    if (asked?.key !== key) return;
    this.stopClock();
    this.current = null;
    if (saveError !== undefined && !this.toldOfSaveError) {
      this.toldOfSaveError = true;
      console.error('The library index could not be saved:', saveError);
    }
    const entry = this.entries.get(key);
    // A file that changed meanwhile is read again, and so is one that was not found because it was moved.
    if (entry?.file.stamp === asked.stamp && !(result === 'unreachable' && entry.file.path !== asked.path)) {
      entry.state = result;
      if (reading) entry.triedAt = Date.now();
    }
    this.next();
    this.wake();
  }

  /** The process has ended by itself, could not be started, or was ended because it took too long. */
  private ended(tookTooLong = false): void {
    const asked = this.current;
    const worker = this.release();
    const entry = asked && this.entries.get(asked.file.key);
    if (entry && entry.file.stamp === asked.file.stamp) {
      // Loading what was kept says nothing about the file, so then it is read anew. A slow download does not either.
      if (!asked.reading) {
        entry.state = 'unread';
      } else {
        const slowDownload = tookTooLong && asked.away;
        entry.state = slowDownload ? 'unreachable' : 'gaveUp';
        entry.triedAt = Date.now();
        if (slowDownload) entry.timeouts++;
      }
    }
    if (!asked?.reading) {
      const lasted = worker?.ready && Date.now() - worker.startedAt >= MINUTE;
      this.ends = lasted ? 1 : this.ends + 1;
    }
    if (this.stopped || this.entries.size === 0) return;
    if (this.isDown()) console.error('The library index does not run. Files are found by name only.');
    else this.start();
  }

  /** Lets go of the process, and answers the searches it was asked for. Who waits for a text looks again. */
  private release(): Worker | null {
    const worker = this.worker;
    this.worker = null;
    this.current = null;
    this.stopClock();
    for (const answer of [...this.searches.values()]) answer(null);
    for (const reader of [...this.readers.values()]) reader.go();
    return worker;
  }

  /** Counts in steps, so that the time a sleeping Mac is away is not held against the file. */
  private startClock(): void {
    const steps = 10;
    let left = steps;
    this.clock = setInterval(() => {
      if (--left > 0) return;
      this.worker?.child.kill();
      this.ended(true);
    }, (this.options.timeoutMs ?? TIMEOUT_MS) / steps);
  }

  private stopClock(): void {
    clearInterval(this.clock);
  }
}

// The type decides how a file is read, so a new one counts as a change.
const stampOf = ({ path, bytes, modifiedMs }: Pick<IndexedFile, 'path' | 'bytes' | 'modifiedMs'>): string =>
  `${FORMAT} ${bytes} ${modifiedMs} ${extname(path).toLowerCase()}`;
const isToRead = ({ state, missing }: Entry): boolean => state === 'unread' && !missing;
const retryAfter = ({ timeouts }: Entry): number => Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** Math.max(0, timeouts - 1));
