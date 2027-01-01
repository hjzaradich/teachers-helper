import { shell } from 'electron';
import { lstat, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { atMost } from '../../at-most';
import { PlainError } from '../../plain-error';
import { testHooks } from '../../test-hooks';
import { whyNotOpen } from '../library/open';
import { codeOf } from './folder';

// What she can look at herself around a request. Each throws a PlainError if it is not there.

const FOLDER_GONE = 'The hand-off folder is not there. Check that its disk is connected, or choose another folder in Settings.';
const REQUEST_GONE = 'The file of this request is not in the hand-off folder any more.';
const NOT_OPENED = 'This file could not be opened. Try again.';
const NO_ANSWER = 'This file cannot be read yet. It may still have to be downloaded, such as from iCloud. Try again in a while.';
const SHOWN_INSTEAD = {
  program: 'This kind of file can start a program, so it is not opened from here. It is shown in Finder instead.',
  alias: 'This is an alias, which leads to something else, so it is not opened from here. It is shown in Finder instead.',
  away: 'This file still has to be downloaded, and its name does not say what it is. It is shown in Finder instead.',
};

/** A disk that is gone may never answer. */
const ANSWER_MS = 2000;

const show = (path: string): void => {
  if (testHooks) testHooks.revealCalls.push(path);
  else shell.showItemInFolder(path);
};

// A look can go on after she has her answer, and holds a thread that saving needs too.
let looking = false;

/** For a path that the library gave. It is opened in its own app, unless it could do more than be read. */
export async function openOwnFile(path: string): Promise<void> {
  if (looking) throw new PlainError(NO_ANSWER);
  looking = true;
  const look = whyNotOpen(path)
    .catch((error) => {
      if (error instanceof PlainError) throw error;
      // Its message holds the path.
      console.error('A file of a request could not be looked at:', codeOf(error));
      throw new PlainError(NOT_OPENED);
    })
    .finally(() => (looking = false));
  if (!(await atMost(ANSWER_MS, look))) throw new PlainError(NO_ANSWER);
  const reason = await look;
  if (reason) {
    show(path);
    throw new PlainError(SHOWN_INSTEAD[reason]);
  }
  if (testHooks) return void testHooks.openedPaths.push(path);
  // What it says can name the path, and is not written for her.
  if ((await shell.openPath(path)) !== '') {
    throw new PlainError('This file could not be opened. There may be no app for it on this computer.');
  }
}

/** The hand-off folder is her choice, so it may be a link. */
const isFolder = (dir: string): Promise<boolean> => holds(stat(dir).then((found) => found.isDirectory()));

/** Nothing but a file of its own, as the app writes it. */
const isFile = (path: string): Promise<boolean> => holds(lstat(path).then((found) => found.isFile()));

async function holds(check: Promise<boolean>): Promise<boolean> {
  const safe = check.catch(() => false);
  return (await atMost(ANSWER_MS, safe)) && safe;
}

export async function showFolder(dir: string): Promise<void> {
  if (!(await isFolder(dir))) throw new PlainError(FOLDER_GONE);
  show(dir);
}

/** `dirs` are the places where the request can be: the folder it was sent to, and that folder after a move. */
export async function showRequest(batchId: string, dirs: string[]): Promise<void> {
  let folderIsThere = false;
  for (const dir of dirs) {
    if (!(await isFolder(dir))) continue;
    folderIsThere = true;
    const path = join(dir, 'requests', batchId, 'request.json');
    if (await isFile(path)) return show(path);
  }
  throw new PlainError(folderIsThere ? REQUEST_GONE : FOLDER_GONE);
}
