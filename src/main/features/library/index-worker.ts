// A process of its own, so that a file that is hard to read never holds up the app. It keeps the text of every
// file and searches it. It logs nothing, and no error leaves it, because an error could quote a file.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { find, prepare, type Doc } from '../../../shared/library/match';
import { writeFileAtomic } from '../../vault/atomic-write';
import { isAway } from './away';
import { cut, type Beginning } from './cut';
import { canRead, extractText, MAX_TEXT, TooLargeError } from './extract';

/** Larger files are found by name only. */
export const MAX_BYTES = 200 * 1024 * 1024;

export interface Named {
  key: string;
  name: string;
}

export interface FileToRead {
  key: string;
  path: string;
  bytes: number;
  /** Changes whenever the file has to be read again. */
  stamp: string;
}

export type ToWorker =
  /** The first message. What is kept for any other file is deleted. */
  | { do: 'start'; dir: string; files: Named[] }
  /** Files that are new or have a new name, and files that are gone. */
  | { do: 'files'; set: Named[]; removed: string[] }
  /** Takes the text from what was kept earlier. */
  | { do: 'load'; file: FileToRead }
  | { do: 'read'; file: FileToRead }
  /** Keeps in mind that this file cannot be read. */
  | { do: 'giveUp'; file: FileToRead }
  | { do: 'search'; id: number; query: string; limit: number }
  /** Asks for the text of a file that has been loaded or read. */
  | { do: 'text'; id: number; key: string; max: number };

export type FromWorker =
  | { is: 'ready' }
  /** Before a file is read. `away`: it is listed, but still has to be downloaded from iCloud. */
  | { is: 'reading'; key: string; away: boolean }
  /**
   * The answer to `load` and `read`. `unread`: nothing was kept. `done`: also for a file found by name only.
   * `unreachable`: the disk did not give the file, which says nothing about what is in it. `gaveUp`: it is too
   * large, or reading it was given up earlier, so it may have text that nobody has seen.
   */
  | { is: 'file'; key: string; result: 'unread' | 'done' | 'unreachable' | 'gaveUp'; saveError?: string }
  | { is: 'hits'; id: number; hits: { key: string; snippet: string | null }[] }
  /** As it was written. Null if there is none. */
  | { is: 'text'; id: number; text: Beginning | null };

export interface Port {
  on(event: 'message', listener: (event: { data: ToWorker }) => void): unknown;
  postMessage(message: FromWorker): void;
}

/** `text` is null for a file without text, and for one that was given up. */
interface Kept {
  stamp: string;
  text: string | null;
  /** Older versions did not write this, so there nobody can say which of the two a null means. */
  gaveUp?: boolean;
}

export function serve(port: Port): void {
  const docs = new Map<string, Doc>();
  let dir = '';
  // What touches the disk goes one after another. Names and searches do not wait for it.
  let work: Promise<unknown> = Promise.resolve();
  const queue = (step: () => Promise<unknown>) => (work = work.then(step).catch(() => {}));

  const keptFile = (key: string) => join(dir, `${createHash('sha256').update(key).digest('hex')}.json`);

  /** The code of the error if it could not be saved. Searching then still works until the app is closed. */
  const keep = async (key: string, kept: Kept): Promise<string | undefined> => {
    try {
      await mkdir(dir, { recursive: true });
      await writeFileAtomic(keptFile(key), Buffer.from(JSON.stringify(kept)));
    } catch (error) {
      return (error as NodeJS.ErrnoException).code ?? 'unknown';
    }
  };

  const setNames = (files: Named[]) => {
    for (const { key, name } of files) {
      const doc = docs.get(key);
      if (doc) doc.name = name;
      else docs.set(key, { key, name, text: '' });
    }
  };

  const setText = (key: string, text: string | null) => {
    const doc = docs.get(key);
    if (!doc) return; // removed while it was being read
    doc.text = text ?? '';
    prepare(doc);
  };

  const load = async ({ key, path, bytes, stamp }: FileToRead) => {
    if (!canRead(path) || bytes > MAX_BYTES) {
      setText(key, null);
      return port.postMessage({ is: 'file', key, result: canRead(path) ? 'gaveUp' : 'done' });
    }
    const kept = await readKept(keptFile(key));
    const unclear = kept?.text === null && kept.gaveUp === undefined;
    if (kept?.stamp !== stamp || unclear) return port.postMessage({ is: 'file', key, result: 'unread' });
    setText(key, kept.text);
    port.postMessage({ is: 'file', key, result: kept.gaveUp ? 'gaveUp' : 'done' });
  };

  const read = async ({ key, path, stamp }: FileToRead) => {
    let text: string | null = null;
    let gaveUp = false;
    try {
      port.postMessage({ is: 'reading', key, away: isAway(await stat(path)) });
      text = await extractText(path);
    } catch (error) {
      // Only an error from the disk names the call that failed.
      if (typeof (error as NodeJS.ErrnoException).syscall === 'string') {
        return port.postMessage({ is: 'file', key, result: 'unreachable' });
      }
      gaveUp = error instanceof TooLargeError;
    }
    setText(key, text);
    const saveError = docs.has(key) ? await keep(key, { stamp, text, gaveUp }) : undefined;
    port.postMessage({ is: 'file', key, result: gaveUp ? 'gaveUp' : 'done', saveError });
  };

  /** Deletes what was kept for files that are gone, and what a crash left half written. */
  const sweep = async () => {
    const wanted = new Set([...docs.keys()].map(keptFile));
    const names = await readdir(dir).catch(() => []);
    for (const name of names) {
      const path = join(dir, name);
      if (/^[\da-f]{64}\.json(\.tmp)?$/.test(name) && !wanted.has(path)) await remove(path);
    }
  };

  port.on('message', ({ data: message }) => {
    switch (message.do) {
      case 'start':
        dir = message.dir;
        setNames(message.files);
        void queue(sweep);
        port.postMessage({ is: 'ready' });
        break;
      case 'files':
        setNames(message.set);
        for (const key of message.removed) docs.delete(key);
        void queue(async () => {
          for (const key of message.removed) await remove(keptFile(key));
        });
        break;
      case 'load':
        void queue(() => load(message.file));
        break;
      case 'read':
        void queue(() => read(message.file));
        break;
      case 'giveUp':
        void queue(() => keep(message.file.key, { stamp: message.file.stamp, text: null, gaveUp: true }));
        break;
      case 'search':
        port.postMessage({ is: 'hits', id: message.id, hits: find([...docs.values()], message.query, message.limit) });
        break;
      case 'text':
        port.postMessage({ is: 'text', id: message.id, text: beginning(docs.get(message.key)?.text ?? '', message.max) });
        break;
    }
  });
}

/** Of a file with more text than is kept, even all that is kept is only the beginning. */
function beginning(text: string, max: number): Beginning | null {
  const start = cut(text, max);
  return start && { ...start, complete: start.complete && text.length < MAX_TEXT };
}

const remove = (path: string) => rm(path, { force: true }).catch(() => {});

/** Null if there is nothing, or something damaged. The file is then read again. */
async function readKept(path: string): Promise<Kept | null> {
  try {
    const kept = JSON.parse(await readFile(path, 'utf8')) as Partial<Kept> | null;
    const whole = typeof kept?.stamp === 'string' && (kept.text === null || typeof kept.text === 'string');
    return whole ? (kept as Kept) : null;
  } catch {
    return null;
  }
}

// Not there in the tests, which bring their own port.
if (process.parentPort) serve(process.parentPort);
