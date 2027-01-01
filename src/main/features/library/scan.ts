import type { Dirent } from 'node:fs';
import { lstat, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { isPackage } from './folders';

export interface FoundFile {
  /** Inside the unit, with '/'. */
  path: string;
  bytes: number;
  modifiedMs: number;
}

export interface FoundUnit {
  folder: string;
  files: FoundFile[];
  /** Paths inside the unit that are there but cannot be read. '' is the unit's own folder. */
  unreadable?: string[];
}

export interface FoundCourse {
  folder: string;
  units: FoundUnit[];
  /** It is there, but what is in it cannot be read. */
  unreadable?: true;
}

export interface Found {
  courses: FoundCourse[];
  looseFiles: number;
  /**
   * Where a file really is, by its path inside the library as it is listed here. Only for files whose path the
   * disk spells in another way, such as with split accents.
   */
  spelled?: Map<string, string>;
}

/** In the order Finder lists names. */
export const byName = new Intl.Collator('en', { numeric: true }).compare;

/**
 * What is in the library folder, or null if that folder cannot be read. Hidden files and links are left out.
 * All names are NFC. One thing at a time, so that a disk that hangs holds up no more than one thread.
 */
export async function scanLibrary(dir: string): Promise<Found | null> {
  try {
    const before = await stat(dir);
    const found = await scanCourses(dir);
    // A drive that was pulled out halfway looks like one with everything deleted.
    const after = await stat(dir);
    return after.dev === before.dev && after.ino === before.ino ? found : null;
  } catch (error) {
    if (!('code' in (error as Error))) throw error;
    return null;
  }
}

async function scanCourses(dir: string): Promise<Found> {
  const found: Found = { courses: [], looseFiles: 0 };
  const spelled = new Map<string, string>();
  for (const entry of await list(dir)) {
    if (!isFolder(entry)) {
      found.looseFiles++;
      continue;
    }
    const course: FoundCourse = { folder: nameOf(entry), units: [] };
    const inside = await orUnreadable(() => list(join(dir, entry.name)));
    if (inside === 'gone') continue;
    found.courses.push(course);
    if (inside === 'unreadable') {
      course.unreadable = true;
      continue;
    }
    for (const child of inside) {
      if (!isFolder(child)) {
        found.looseFiles++;
        continue;
      }
      const listed = `${nameOf(entry)}/${nameOf(child)}`;
      const unit = await scanUnit(join(dir, entry.name, child.name), nameOf(child), (path, onDisk) => {
        if (onDisk !== join(dir, listed, path)) spelled.set(`${listed}/${path}`, onDisk);
      });
      if (unit) course.units.push(unit);
    }
  }
  return spelled.size > 0 ? { ...found, spelled } : found;
}

/** `onFile` hears of each file: its path inside the unit, and where it is on the disk. */
async function scanUnit(
  dir: string,
  folder: string,
  onFile: (path: string, onDisk: string) => void,
): Promise<FoundUnit | null> {
  const files: FoundFile[] = [];
  const unreadable: string[] = [];

  const walk = async (from: string, inside: string): Promise<'gone' | void> => {
    const entries = await orUnreadable(() => list(from));
    if (entries === 'gone') return 'gone';
    if (entries === 'unreadable') return void unreadable.push(inside);
    for (const entry of entries) {
      const path = inside === '' ? nameOf(entry) : `${inside}/${nameOf(entry)}`;
      const onDisk = join(from, entry.name);
      if (isFolder(entry)) {
        await walk(onDisk, path);
        continue;
      }
      const size = await orUnreadable(() => measure(onDisk, entry));
      if (size === 'gone') continue;
      onFile(path, onDisk);
      if (size === 'unreadable') unreadable.push(path);
      else files.push({ path, ...size });
    }
  };

  if ((await walk(dir, '')) === 'gone') return null;
  return unreadable.length > 0 ? { folder, files, unreadable } : { folder, files };
}

type Size = Omit<FoundFile, 'path'>;

/** The size and time of a file, or of all that is inside a document that is really a folder. */
async function measure(path: string, entry: Dirent): Promise<Size> {
  const own = await lstat(path);
  if (!entry.isDirectory()) return { bytes: own.size, modifiedMs: Math.trunc(own.mtimeMs) };
  const total: Size = { bytes: 0, modifiedMs: 0 };
  // What vanishes inside it is left out. An app that saves a document replaces the files in it.
  const add = async (dir: string): Promise<void> => {
    const children = await unlessGone(readdir(dir, { withFileTypes: true }));
    for (const child of children ?? []) {
      if (child.isDirectory()) await add(join(dir, child.name));
      const file = child.isFile() && (await unlessGone(lstat(join(dir, child.name))));
      if (!file) continue;
      const { size, mtimeMs } = file;
      total.bytes += size;
      total.modifiedMs = Math.max(total.modifiedMs, Math.trunc(mtimeMs));
    }
  };
  await add(path);
  return total.modifiedMs === 0 ? { ...total, modifiedMs: Math.trunc(own.mtimeMs) } : total;
}

const nameOf = (entry: Dirent): string => entry.name.normalize('NFC');
const isFolder = (entry: Dirent): boolean => entry.isDirectory() && !isPackage(entry.name);

// Word keeps a "~$" file beside an open document, and Finder keeps a folder's own picture in "Icon\r".
export const isHidden = (name: string): boolean => name.startsWith('.') || name.startsWith('~$') || name === 'Icon\r';

/** The files and folders in a folder, by name. Two spellings of one name are listed once. */
async function list(dir: string): Promise<Dirent[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const byNfc = new Map(
    entries.filter((e) => !isHidden(e.name) && (e.isFile() || e.isDirectory())).map((e) => [nameOf(e), e]),
  );
  return [...byNfc.values()].sort((a, b) => byName(nameOf(a), nameOf(b)));
}

/** What vanished since its folder was listed is simply not there. Any other failure says that it cannot be read. */
async function orUnreadable<T>(read: () => Promise<T>): Promise<T | 'gone' | 'unreadable'> {
  try {
    return await read();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === undefined) throw error;
    return saysGone(error) ? 'gone' : 'unreadable';
  }
}

async function unlessGone<T>(reading: Promise<T>): Promise<T | null> {
  try {
    return await reading;
  } catch (error) {
    if (saysGone(error)) return null;
    throw error;
  }
}

const saysGone = (error: unknown): boolean =>
  ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');
