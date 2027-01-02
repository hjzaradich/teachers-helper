import { lstat, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, relative, sep } from 'node:path';
import { PlainError } from '../../plain-error';
import { isMac } from '../../platform';
import { isAlias } from './alias';
import { isAway } from './away';
import { findOnDisk } from './folders';
import type { MaterialPlace } from './library';

const GONE = 'This file cannot be found. It may have been moved, renamed or deleted in Finder.';

/**
 * The real path of what is at `names` in the library folder, one folder in the next, or null if it is not
 * there. Throws a PlainError if any of them is a link, because what it leads to is not what she sees in the list.
 * The library folder itself may be a link.
 */
export async function insideLibrary(libraryDir: string, names: string[]): Promise<string | null> {
  const root = await realpath(libraryDir);
  let path = root;
  let linked = false;
  try {
    for (const name of names) {
      const next = await findOnDisk(path, name);
      if (next === null) return null;
      // Asked of the disk and not told from the names, which a Mac can spell in more than one way.
      linked ||= (await lstat(next)).isSymbolicLink();
      path = next;
    }
    path = await realpath(path);
  } catch (error) {
    if (saysGone(error)) return null;
    throw error;
  }
  const inside = relative(root, path);
  if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new PlainError('This is a link to something outside your library folder, so it is not used from here.');
  }
  if (linked) {
    throw new PlainError('This is a link to something else in your library, so it is not used from here. Put the real file or folder in its place.');
  }
  return path;
}

/** Throws a PlainError if the file is gone or leads outside the library. */
export async function materialPath(libraryDir: string, m: MaterialPlace): Promise<string> {
  const path = await insideLibrary(libraryDir, [m.courseFolder, m.unitFolder, ...m.path.split('/')]).catch((error) => {
    if (saysGone(error)) return null;
    throw error;
  });
  if (path === null) throw new PlainError(GONE);
  return path;
}

/**
 * Why a file is shown in Finder rather than opened, or null if it may be opened. Throws a PlainError if it is
 * gone. A file that is away is not read: that would hold one of the app's few file threads until it is here.
 */
export async function whyNotOpen(path: string): Promise<'program' | 'alias' | 'away' | null> {
  try {
    if (!mayOpen(path, await isExecutable(path))) return 'program';
    const file = await stat(path);
    if (!file.isFile()) return null; // a document that is a folder
    // The Mac downloads a document when it opens it. Without such a name it could be an alias, or anything.
    if (isAway(file)) return DOCUMENTS.has(extensionOf(path)) ? null : 'away';
    return (await isAlias(path)) ? 'alias' : null;
  } catch (error) {
    throw saysGone(error) ? new PlainError(GONE) : error;
  }
}

/**
 * The size and time of a file that is to be read as a whole. Throws a PlainError if it is gone, still has to be
 * downloaded, or is no file of its own. What is away is not looked into, for the same reason as above.
 */
export async function readyToRead(path: string): Promise<{ bytes: number; modifiedMs: number }> {
  try {
    const file = await stat(path);
    if (!file.isFile()) throw new PlainError('This document is made of several files, so it cannot be used here. Save it as a PDF and use that.');
    // Elsewhere a very small file can look the same.
    if (isMac && isAway(file)) throw new PlainError('This file is still in iCloud. Open it once so that it downloads, then try again.');
    if (await isAlias(path)) throw new PlainError('This is an alias, which leads to something else. Use the file itself.');
    return { bytes: file.size, modifiedMs: Math.trunc(file.mtimeMs) };
  } catch (error) {
    throw saysGone(error) ? new PlainError(GONE) : error;
  }
}

const saysGone = (error: unknown): boolean =>
  ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');

const extensions = (list: string) => new Set(list.trim().split(/\s+/).map((name) => `.${name}`));

// The last line is links. A link file can hold any address, also that of a program on the disk, and the
// system follows it without asking. So web links are shown in Finder too, where she can open them herself.
const PROGRAMS = extensions(`
  app command tool sh bash zsh csh tcsh ksh fish terminal workflow action scpt scptd applescript osascript pkg mpkg dmg
  prefpane saver wdgt mobileconfig jar jnlp js mjs cjs jse py pyw pyc pl rb php exe com scr bat cmd ps1 msi msc vbs vbe wsf wsh hta reg desktop appimage
  webloc url inetloc fileloc ftploc afploc vncloc lnk
`);

// On a USB stick every file can be marked as a program, so the mark says nothing about these.
const DOCUMENTS = extensions(`
  pdf doc docx docm dot dotx rtf rtfd odt pages txt md tex xls xlsx xlsm xltx ods numbers csv tsv
  ppt pptx pptm pps ppsx potx odp key epub htm html xml json ics zip
  png jpg jpeg gif heic heif tif tiff bmp webp svg psd
  mp4 m4v mov avi mkv webm mpg mpeg wmv mp3 m4a wav aif aiff
`);

/** In small letters. Windows ignores dots and spaces at the end of a name. */
const extensionOf = (path: string) => extname(path.replace(/[. ]+$/, '')).toLowerCase();

/** False for what would run on her computer, rather than be shown. `executable` is what `isExecutable` says. */
export function mayOpen(path: string, executable = false): boolean {
  const extension = extensionOf(path);
  return !PROGRAMS.has(extension) && (!executable || DOCUMENTS.has(extension));
}

/** True for a file that is marked as a program. Only the Mac opens one because of that mark. */
export async function isExecutable(path: string): Promise<boolean> {
  if (!isMac) return false;
  const file = await stat(path);
  return file.isFile() && (file.mode & 0o111) !== 0;
}
