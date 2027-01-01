import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { PlainError } from '../../plain-error';

const MAX_CHARACTERS = 80;
// A disk allows 255 bytes, and one emoji takes four or more.
const MAX_BYTES = 240;

// A Mac shows these folders as one document, or as one program. The first line is what she is likely to have.
const PACKAGE = new RegExp(
  `\\.(${[
    'key|pages|numbers|key-tef|pages-tef|numbers-tef|rtfd|app|band|imovielibrary|photoslibrary|theater',
    'graffle|oo3|ooutline|logicx|fcpbundle|playground|playgroundbook|sparsebundle',
    'workflow|action|scptd|pkg|mpkg|prefpane|saver|wdgt',
  ].join('|')})$`,
  'i',
);

export const isPackage = (name: string): boolean => PACKAGE.test(name);

/** Two names with the same answer are one name to a Mac's disk, which ignores capitals and how accents are stored. */
export const sameOnDisk = (name: string): string => name.normalize('NFC').toLowerCase();

/**
 * What to keep as the folder of a unit or course that is gone when another has taken its name. A slash can be
 * in no real name, so nothing on the disk is ever taken for it.
 */
export const withoutPlace = (folder: string, id: string): string => `${nameBefore(folder)}/${id}`;

/** The name that a folder had before `withoutPlace`. Any other folder is its own. */
export const nameBefore = (folder: string): string => folder.split('/')[0];

/** What Finder shows for a folder or file: the disk keeps a typed slash as a colon. */
export const shownName = (name: string): string => name.replaceAll(':', '/');

/** A typed name as it can be on disk. Throws a PlainError if nothing is left. */
export function safeName(name: string): string {
  const cleaned = name
    .normalize('NFC')
    .replace(/[/\\:*?"<>|\p{Cc}\p{Cs}]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+/, '');
  let folder = '';
  for (const character of [...cleaned].slice(0, MAX_CHARACTERS)) {
    if (Buffer.byteLength(folder + character) > MAX_BYTES) break;
    folder += character;
  }
  folder = folder.trim();
  if (folder === '') throw new PlainError('Type a name with letters or numbers in it.');
  return folder;
}

/** What a course or unit name becomes on disk. Throws a PlainError if nothing is left, or a Mac would show a document. */
export function folderName(name: string): string {
  const folder = safeName(name);
  if (isPackage(folder)) {
    throw new PlainError(`A name cannot end in ${folder.slice(folder.lastIndexOf('.'))}, because a Mac would show the folder as a document.`);
  }
  return folder;
}

/**
 * The full path of `name` in `parent`, spelled the way the disk has it, or null if it is not there.
 * Rejects if `parent` cannot be read.
 */
export async function findOnDisk(parent: string, name: string): Promise<string | null> {
  const names = await readdir(parent);
  const exact = name.normalize('NFC');
  const match =
    names.find((n) => n === name) ??
    names.find((n) => n.normalize('NFC') === exact) ??
    names.find((n) => sameOnDisk(n) === sameOnDisk(name));
  return match === undefined ? null : join(parent, match);
}

/** Makes a new folder. `parent` itself is never made: on a drive that is unplugged, that would start a second library. */
export async function makeFolder(parent: string, folder: string): Promise<void> {
  try {
    if (await findOnDisk(parent, folder)) throw new PlainError('There is already a folder with that name.');
    await mkdir(join(parent, folder));
  } catch (error) {
    if (error instanceof PlainError) throw error;
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'EEXIST') throw new PlainError('There is already a folder with that name.');
    console.error('A folder could not be made:', code);
    throw new PlainError('The folder could not be made. Check that your library folder is there and that you can save files in it.');
  }
}
