import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, cp, link, lstat, mkdir, open, readdir, realpath, rename, rm, rmdir, stat, utimes, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { PlainError } from '../../plain-error';
import { isAlias } from './alias';
import { isPackage, safeName, sameOnDisk, shownName } from './folders';
import { isHidden } from './scan';

// A Mac's own disk makes such a copy at once and without using more space.
const COPY = constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE;

const MAX_NAME_BYTES = 255;

// What a copy is called until it is whole.
const hiddenName = () => `.adding-${randomUUID()}`;
const HIDDEN = /^\.adding-[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;
// A copy that is still being made is never this old. On a shared disk, another computer can be making one.
const LEFT_MS = 24 * 60 * 60 * 1000;

// In "1. Cells and membranes", what follows the dot is no extension.
const MAX_EXTENSION = 20;

// Each failure means that something else has just taken the name.
const MAX_TRIES = 100;

interface Added {
  /** How many of `sources` are in the unit now. A folder counts as one. */
  added: number;
  /** Names of what could not be added, also of single parts of a folder that was. */
  refused: string[];
}

/**
 * Copies files and folders into a unit's folder. Nothing there is ever replaced: a name that is taken gets a
 * number. What is in the unit already stays where it is, and counts as neither added nor refused.
 * Each copy is made under a hidden name, so that half of one is never listed. `signal` ends the work early.
 */
export async function addFiles(unitDir: string, sources: string[], signal?: AbortSignal): Promise<Added> {
  const result: Added = { added: 0, refused: [] };
  await sweep(unitDir);
  for (const source of new Set(sources)) {
    try {
      const left = await addOne(unitDir, source, signal);
      if (left === 'there already') continue;
      result.added++;
      result.refused.push(...left);
    } catch (error) {
      logFailure(error);
      result.refused.push(shownName(basename(source)));
    }
  }
  return result;
}

/**
 * Writes a file that the app made into a unit's folder, in the same way: under a hidden name first, and never over
 * another file. Returns where it is. Throws a PlainError if it could not be written.
 */
export async function addBytes(unitDir: string, name: string, bytes: Uint8Array, signal?: AbortSignal): Promise<string> {
  const safe = safeFileName(name);
  const hidden = join(unitDir, hiddenName());
  await sweep(unitDir);
  try {
    signal?.throwIfAborted();
    await unlessStopped(writeFile(hidden, bytes, { flag: 'wx', flush: true }), signal);
    return await putInPlace(hidden, unitDir, safe, false);
  } catch (error) {
    logFailure(error);
    throw new PlainError(
      codeOf(error) === 'ENOSPC'
        ? 'The disk is full, so the file was not added to the unit. Make some room, then try again.'
        : 'The file could not be added to the unit. Check that you can save files in its folder, then try again.',
    );
  } finally {
    await rm(hidden, { force: true, maxRetries: 3 }).catch(logFailure);
  }
}

/** Its ending stays, and the rest becomes what a unit's name would. One without a letter or digit gets another name. */
function safeFileName(name: string): string {
  const shown = withoutInvisible(name);
  const extension = /\.[a-z\d]{1,10}$/i.exec(shown)?.[0] ?? '';
  const wanted = shown.slice(0, shown.length - extension.length);
  const hasName = /[\p{L}\p{N}]/u.test(wanted);
  // Once more, because a long name can have been cut inside an emoji.
  const start = hasName ? withoutInvisible(safeName(wanted)) : /^\.pptx$/i.test(extension) ? 'Slides' : 'File';
  return `${isHidden(start) ? '_' : ''}${start}${extension}`;
}

/** Without signs that are not seen or that turn the text around, but for the one that joins emoji into one. */
const withoutInvisible = (text: string): string =>
  text.replace(/(?<=\p{Extended_Pictographic}[\ufe0f\p{Emoji_Modifier}]?)(\u200d)(?=\p{Extended_Pictographic})|\p{Cf}/gu, (_, joiner = '') => joiner);

/** Removes half copies that a crash left here long ago. */
async function sweep(unitDir: string): Promise<void> {
  try {
    for (const name of await readdir(unitDir)) {
      if (!HIDDEN.test(name)) continue;
      const path = join(unitDir, name);
      // Not the time of the content, which a copy takes over from its original.
      const { ctimeMs } = await lstat(path);
      if (Date.now() - ctimeMs > LEFT_MS) await rm(path, { recursive: true, force: true });
    }
  } catch (error) {
    logFailure(error); // no reason not to add anything
  }
}

/** Returns the parts of a folder that could not be copied. Throws if nothing was added. */
async function addOne(unitDir: string, source: string, signal?: AbortSignal): Promise<string[] | 'there already'> {
  signal?.throwIfAborted();
  const name = basename(source);
  const entry = await lstat(source);
  // She chose this one herself, so it is not left out without a word.
  if (isHidden(name) || !(entry.isFile() || entry.isDirectory())) throw new Error('Not a file or folder to add');
  if (entry.isFile() && (await isAlias(source))) throw new Error('Only leads to a file');
  const unit = await foldersUpFrom(unitDir);
  const from = await foldersUpFrom(source);
  if (unit.includes(from[0])) throw new Error('The unit is inside this folder');
  if (from.includes(unit[0])) return 'there already';

  const hidden = join(unitDir, hiddenName());
  try {
    const left = await unlessStopped(copy(source, hidden, entry.isDirectory(), signal), signal);
    await putInPlace(hidden, unitDir, name, entry.isDirectory());
    return left;
  } finally {
    await rm(hidden, { recursive: true, force: true, maxRetries: 3 }).catch(logFailure);
  }
}

/** What tells this file or folder, and each folder it is in, from any other, whatever way led there. */
async function foldersUpFrom(path: string): Promise<string[]> {
  const ids: string[] = [];
  let at = await realpath(path);
  for (;;) {
    const { dev, ino } = await stat(at, { bigint: true });
    ids.push(`${dev}:${ino}`);
    if (dirname(at) === at) return ids;
    at = dirname(at);
  }
}

/** Returns the names of what could not be copied inside a folder, each with its own folder in front. */
async function copy(from: string, to: string, isFolder: boolean, signal?: AbortSignal): Promise<string[]> {
  // On a disk that ignores capitals, two names can be one. What is there is then another file, to be left alone.
  if (await lstat(to).then(() => true, () => false)) throw new Error('The name is taken');
  if (!isFolder) {
    try {
      await copyFile(from, to, COPY);
      const { atime, mtime } = await stat(from);
      await utimes(to, atime, mtime).catch(logFailure); // nice to have
    } catch (error) {
      // The same if it has appeared just now.
      if (codeOf(error) !== 'EEXIST') await takeAway(to);
      throw error;
    }
    return [];
  }
  if (isPackage(from)) {
    // One document: all of it or nothing.
    await mkdir(to); // fails if the name is taken. `cp` would mix the two.
    try {
      await cp(from, to, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true, mode: constants.COPYFILE_FICLONE });
    } catch (error) {
      await takeAway(to);
      throw error;
    }
    return [];
  }
  const entries = await readdir(from, { withFileTypes: true });
  await mkdir(to);
  const left: string[] = [];
  for (const entry of entries) {
    if (isHidden(entry.name) || entry.isSymbolicLink()) continue;
    signal?.throwIfAborted();
    try {
      if (!entry.isFile() && !entry.isDirectory()) throw new Error('Not a file or folder to add');
      if (entry.isFile() && (await isAlias(join(from, entry.name)))) continue;
      left.push(...(await copy(join(from, entry.name), join(to, entry.name), entry.isDirectory(), signal)));
    } catch (error) {
      if (error instanceof HalfLeftError) throw error;
      logFailure(error);
      left.push(shownName(entry.name));
    }
  }
  return left.map((part) => `${shownName(basename(from))} › ${part}`);
}

/** Half a copy is under its real name and cannot be removed, so the folder around it may not be added either. */
class HalfLeftError extends Error {}

async function takeAway(half: string): Promise<void> {
  try {
    await rm(half, { recursive: true, force: true, maxRetries: 3 });
  } catch (error) {
    logFailure(error);
    throw new HalfLeftError();
  }
}

/** Ends with an error once `signal` says so, even if the disk is still busy. */
function unlessStopped<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Error('Stopped'));
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop);
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** Gives a finished copy its real name, or the first one with a number that is free. Returns where it then is. */
async function putInPlace(hidden: string, dir: string, name: string, isFolder: boolean): Promise<string> {
  const taken = new Set<string>();
  for (let tries = 0; tries < MAX_TRIES; tries++) {
    for (const other of await readdir(dir)) taken.add(sameOnDisk(other));
    let number = 1;
    while (taken.has(sameOnDisk(numbered(name, number, isFolder)))) number++;
    const free = numbered(name, number, isFolder);
    if (await (isFolder ? placeFolder : placeFile)(hidden, join(dir, free))) return join(dir, free);
    taken.add(sameOnDisk(free));
  }
  throw new Error('No name was free');
}

/** "notes (2).pdf". A very long name is cut so that the number fits. */
function numbered(name: string, number: number, isFolder: boolean): string {
  if (number === 1) return name;
  const afterDot = isFolder && !isPackage(name) ? '' : extname(name);
  const extension = afterDot.length > MAX_EXTENSION || /\s/.test(afterDot) ? '' : afterDot;
  const end = ` (${number})${extension}`;
  const start = [...name.slice(0, name.length - extension.length)];
  while (start.length > 0 && Buffer.byteLength(start.join('') + end) > MAX_NAME_BYTES) start.pop();
  return start.join('') + end;
}

// Both say false if something has taken the name, and never replace it.

/**
 * A rename would replace a file that has appeared in the meantime. A second link to the copy cannot, and the
 * hidden name is removed after it. Disks without links, such as a USB stick, get an empty file first, which
 * cannot replace anything either, and the rename then replaces only that.
 */
async function placeFile(hidden: string, target: string): Promise<boolean> {
  try {
    await link(hidden, target);
    return true;
  } catch (error) {
    if (codeOf(error) === 'EEXIST') return false;
  }
  try {
    await (await open(target, 'wx')).close();
  } catch (error) {
    if (codeOf(error) === 'EEXIST') return false;
    throw error;
  }
  try {
    await rename(hidden, target);
    return true;
  } catch (error) {
    const empty = await lstat(target).then(({ size }) => size === 0, () => false);
    if (empty) await rm(target, { force: true }).catch(logFailure);
    throw error;
  }
}

/** Making an empty folder fails if the name is taken. The rename then replaces that one, as long as it is empty. */
async function placeFolder(hidden: string, target: string): Promise<boolean> {
  try {
    await mkdir(target);
  } catch (error) {
    if (codeOf(error) === 'EEXIST') return false;
    throw error;
  }
  try {
    await rename(hidden, target);
    return true;
  } catch {
    // Something was put in it at once, or this disk replaces no folder at all. Only an empty one can be removed.
    try {
      await rmdir(target);
    } catch (error) {
      if (['ENOTEMPTY', 'EEXIST'].includes(codeOf(error) ?? '')) return false;
      throw error;
    }
    await rename(hidden, target);
    return true;
  }
}

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code;

// The code only: the message names the file.
const logFailure = (error: unknown) => console.error('Something could not be added to a unit:', codeOf(error) ?? 'refused');
