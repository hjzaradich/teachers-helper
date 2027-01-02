import { app, shell } from 'electron';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { ALLOW_FOLDER } from '../../../shared/allow-folder';
import { MAX_SEARCH, type MaterialKind } from '../../../shared/contract/library';
import { KIND_LABELS } from '../../../shared/library/kinds';
import { atMost } from '../../at-most';
import { broadcast, handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import { isMac } from '../../platform';
import { testHooks } from '../../test-hooks';
import type { FeatureContext, TeachingFiles } from '../context';
import { addBytes, addFiles } from './add-files';
import { canRead } from './extract';
import { findOnDisk, folderName, makeFolder } from './folders';
import { LibraryIndex, type NoText } from './index-client';
import { forkIndexWorker } from './index-process';
import { LibraryFolder } from './library-folder';
import {
  courseFolder, deleteUnit, fileName, listCourses, listForIndex, materialPlace, saveCourse, saveUnit, searchHits, setKind, unitPlace,
  type UnitPlace,
} from './library';
import { insideLibrary, materialPath, readyToRead, whyNotOpen } from './open';
import type { Found } from './scan';

const NO_LIBRARY =
  'Your library folder cannot be opened. If it is on a drive, plug the drive in. If you moved the folder, choose it again in Settings. ' +
  ALLOW_FOLDER;

const NOT_OPENED = {
  program: 'This kind of file can start a program, so it is not opened from here. It is shown in Finder instead.',
  alias: 'This is an alias, which leads to something else, so it is not opened from here. It is shown in Finder instead.',
  away: 'This file still has to be downloaded, and its name does not say what it is. It is shown in Finder instead.',
};
const NOT_HERE_YET = 'This file cannot be read yet. It may still have to be downloaded, such as from iCloud. Try again in a while.';
const NOT_IN_UNIT = 'That file is no longer in this unit.';
const STILL_LOOKING = 'Your library is still being looked through. Try again in a minute.';
const NO_TEXT: Record<NoText, string> = {
  gaveUp: 'This file could not be read, because it is very large or reading it took too long. Save the part you need as a smaller file and use that.',
  unreachable: NOT_HERE_YET,
  busy: 'This file is still being read. Try again in a minute.',
  gone: NOT_IN_UNIT,
  down: "The text in your files cannot be read just now. Quit and reopen Teacher's Helper, then try again.",
};

// How long a quit waits while a half-made copy is taken away.
const CLEAN_UP_MS = 2000;

const MOST_HITS = 50;

const unlocked = { requiresUnlocked: true };

/** Called once, at start-up. `settleMs` is for the tests. */
export function registerLibrary(
  { vault, settings, paths, onDay, mainWindow }: FeatureContext,
  { settleMs }: { settleMs?: number } = {},
): TeachingFiles {
  const libraryDir = () => settings.get().libraryDir;
  // Not a table: whether the folder is there, how many files are in no unit, and that files are being read.
  const tell = () => broadcast('data:changed', { tables: ['library'] });

  // Its process starts with the first files. There are none before an unlock, so the app is ready by then.
  const index = new LibraryIndex({ dir: join(paths.userData, 'library-index'), fork: forkIndexWorker });
  let indexed = false;
  /** To be called only while unlocked. The index takes the list as the whole truth. */
  const updateIndex = (dir: string, found: Found | null) => {
    const reading = index.remaining() > 0;
    index.update(vault.read((db) => listForIndex(db, dir, found)));
    indexed = true;
    // A search on the screen can have new results although the list is the same.
    if (!reading && index.remaining() > 0) tell();
  };
  const folder = new LibraryFolder({ vault, dir: libraryDir, tell, synced: updateIndex, settleMs });

  onDay(() => folder.rescanSoon());
  // The main window only: the capture box gets the focus too, with every note.
  app.on('browser-window-focus', (_event, window) => {
    if (window === mainWindow()) folder.rescanSoon();
  });

  // Copies can take minutes, so nothing but the next copy waits for them. They go on after a lock.
  let lastCopy: Promise<unknown> = Promise.resolve();
  let copies = 0;
  const quitting = new AbortController();
  const inTurn = <T>(copy: () => Promise<T>): Promise<T> => {
    copies++;
    const result = lastCopy.then(copy).finally(() => copies--);
    lastCopy = result.catch(() => {});
    return result;
  };

  app.on('will-quit', (event) => {
    folder.stop();
    index.stop();
    if (copies > 0 && !quitting.signal.aborted) {
      // Half a copy is taken away first, and then this runs again.
      event.preventDefault();
      quitting.abort();
      void atMost(CLEAN_UP_MS, lastCopy).finally(() => app.quit());
      return;
    }
    // A disk that does not answer would keep the process from ending, and so would the rest of a big copy.
    // Everything is saved by now.
    if (quitting.signal.aborted || folder.hangs()) app.once('quit', () => process.kill(process.pid, 'SIGKILL'));
  });

  /** For after a wait, in which anything can have happened. */
  const checkUnlocked = () => {
    if (vault.state() !== 'unlocked') throw new PlainError("Teacher's Helper is locked.");
  };

  /** Throws a PlainError if the file is no longer in the list. */
  const placeOf = (materialId: string) => {
    const place = vault.read((db) => materialPlace(db, materialId));
    if (!place) throw new PlainError(NOT_IN_UNIT);
    return place;
  };

  /** Where a file is now. Throws a PlainError if it is not there. */
  const findMaterial = async (materialId: string): Promise<string> => {
    const place = placeOf(materialId);
    const dir = libraryDir();
    try {
      return await folder.answer(() => inLibrary(dir, () => materialPath(dir, place)));
    } catch (error) {
      folder.rescanSoon(); // the list can be behind
      throw error;
    }
  };

  /** For something that is to be added to a unit: finds its folder, now and again when its turn comes. */
  const folderForAdding = (unitId: string) => {
    const place = vault.read((db) => unitPlace(db, unitId));
    if (!place) throw new PlainError('That unit is no longer there, so nothing was added.');
    const dir = libraryDir();
    return async () => {
      const found = await folder.answer(() => inLibrary(dir, () => insideLibrary(dir, [place.courseFolder, place.unitFolder])));
      if (found !== null) return found;
      folder.rescanSoon();
      throw new PlainError('The folder for this unit cannot be found, so nothing was added. Put it back in Finder first.');
    };
  };

  const show = (path: string) => {
    if (testHooks) testHooks.revealCalls.push(path);
    else shell.showItemInFolder(path);
  };

  // A look into a file can go on long after she has her answer, and holds a thread that saving needs too.
  let looking = false;
  const open = async (path: string) => {
    if (looking) throw new PlainError(NOT_HERE_YET);
    looking = true;
    const look = inLibrary(libraryDir(), () => whyNotOpen(path)).finally(() => (looking = false));
    const reason = await folder.inTime(look, NOT_HERE_YET);
    if (reason) {
      show(path);
      throw new PlainError(NOT_OPENED[reason]);
    }
    if (testHooks) return void testHooks.openedPaths.push(path);
    // What it says can name the path, and is not written for her.
    if ((await shell.openPath(path)) !== '') {
      throw new PlainError('This file could not be opened. There may be no app for it on this computer.');
    }
  };

  handle(
    'library:get',
    z.void(),
    async () => {
      const seen = await folder.look();
      return { ...seen, courses: vault.read(listCourses) };
    },
    unlocked,
  );

  handle(
    'library:rescan',
    z.void(),
    async () => {
      await folder.retry();
      if (!(await folder.look()).available) throw new PlainError('Your library folder still cannot be opened.');
    },
    unlocked,
  );

  handle(
    'library:addCourse',
    z.strictObject({ name: z.string() }),
    async ({ name }) => {
      const onDisk = folderName(name);
      const dir = libraryDir();
      await folder.answer(() => inLibrary(dir, () => makeFolder(dir, onDisk)));
      const id = vault.write((db) => saveCourse(db, tidy(name), onDisk), ['course']);
      folder.edited();
      return { id };
    },
    unlocked,
  );

  handle(
    'library:addUnit',
    z.strictObject({ courseId: z.string(), name: z.string() }),
    async ({ courseId, name }) => {
      const onDisk = folderName(name);
      const course = vault.read((db) => courseFolder(db, courseId));
      if (course === undefined) throw new PlainError('That course is no longer there.');
      const dir = libraryDir();
      await folder.answer(() =>
        inLibrary(dir, async () => {
          const parent = await findOnDisk(dir, course);
          if (parent === null) {
            throw new PlainError('The folder for this course cannot be found, so nothing was added. Put it back in Finder first.');
          }
          await makeFolder(parent, onDisk);
        }),
      );
      const id = vault.write((db) => {
        if (courseFolder(db, courseId) === undefined) throw new PlainError('That course is no longer there.');
        return saveUnit(db, courseId, tidy(name), onDisk);
      }, ['unit']);
      folder.edited();
      return { id };
    },
    unlocked,
  );

  handle(
    'library:forgetUnit',
    z.strictObject({ id: z.string() }),
    async ({ id }) => {
      const place = vault.read((db) => unitPlace(db, id));
      if (!place) return;
      if (await folder.answer(() => findUnit(libraryDir(), place))) {
        folder.rescanSoon();
        throw new PlainError('The folder for this unit is there again, so the unit was kept.');
      }
      vault.write((db) => deleteUnit(db, id), ['unit', 'material', 'task', 'lab']);
      folder.edited(); // its course can go too, if that has no folder either
    },
    unlocked,
  );

  handle(
    'library:addFiles',
    z.strictObject({ unitId: z.string(), paths: z.array(z.string().refine(isAbsolute)).min(1) }),
    async ({ unitId, paths }) => {
      const findFolder = folderForAdding(unitId);
      await findFolder(); // says at once if nothing can be added
      // Once more in its turn: it can have waited for minutes.
      const result = await inTurn(async () => {
        const into = await findFolder();
        return folder.track(addFiles(into, paths, quitting.signal));
      });
      if (!quitting.signal.aborted) folder.edited();
      return result;
    },
    unlocked,
  );

  handle(
    'library:setKind',
    z.strictObject({ materialId: z.string(), kind: z.enum(Object.keys(KIND_LABELS) as MaterialKind[]) }),
    ({ materialId, kind }) => {
      placeOf(materialId);
      vault.write((db) => setKind(db, materialId, kind), ['material']);
    },
    unlocked,
  );

  const oneFile = z.strictObject({ materialId: z.string() });

  handle('library:open', oneFile, async ({ materialId }) => open(await findMaterial(materialId)), unlocked);

  handle(
    'library:preview',
    oneFile,
    async ({ materialId }) => {
      const path = await findMaterial(materialId);
      if (testHooks) testHooks.previewedPaths.push(path);
      // Quick Look shows what is in a file and runs nothing, so it may have any file.
      else if (isMac) mainWindow()?.previewFile(path);
      else await open(path);
    },
    unlocked,
  );

  handle(
    'library:reveal',
    z.union([oneFile, z.strictObject({ unitId: z.string() }), z.strictObject({ library: z.literal(true) })]),
    async (req) => {
      if ('library' in req) {
        const dir = libraryDir();
        return show(await folder.answer(() => inLibrary(dir, async () => dir)));
      }
      if ('materialId' in req) return show(await findMaterial(req.materialId));
      const place = vault.read((db) => unitPlace(db, req.unitId));
      const path = place && (await folder.answer(() => findUnit(libraryDir(), place)));
      if (!path) throw new PlainError('The folder for this unit cannot be found. Put it back in Finder first.');
      show(path);
    },
    unlocked,
  );

  handle(
    'library:search',
    z.strictObject({ text: z.string().max(MAX_SEARCH) }),
    async ({ text }) => {
      // The first scan can take long, or never end. What was read earlier is found without it.
      if (!indexed) updateIndex(libraryDir(), null);
      const { hits, incomplete } = await index.search(text, MOST_HITS + 1);
      checkUnlocked();
      return {
        hits: vault.read((db) => searchHits(db, hits.slice(0, MOST_HITS))),
        more: hits.length > MOST_HITS,
        incomplete,
        looking: !folder.hasLooked(),
        stillReading: index.remaining(),
        readerDown: index.isDown(),
        notRead: index.notRead(),
      };
    },
    unlocked,
  );

  const ready = (path: string) => folder.inTime(inLibrary(libraryDir(), () => readyToRead(path)), NOT_HERE_YET);
  const lookAgain = async () => {
    try {
      await folder.inTime(folder.rescan(), STILL_LOOKING);
    } catch (error) {
      if (error instanceof PlainError) throw error;
      throw new PlainError('Your library could not be looked through just now. Please try again.'); // it has been logged
    }
  };

  return {
    async textOf(materialId, max) {
      const path = await findMaterial(materialId);
      if (!canRead(path)) return null;
      // The index reads what the last look at the disk gave it.
      const isKnown = async () => index.isUpToDate({ key: materialId, path, ...(await ready(path)) });
      if (!(await isKnown())) {
        await lookAgain();
        checkUnlocked();
        placeOf(materialId); // says so if it has left the list
        if (!(await isKnown())) throw new PlainError('This file is changing just now. Try again in a moment.');
      }
      const text = await index.textOf(materialId, max);
      checkUnlocked();
      if (typeof text === 'string') throw new PlainError(NO_TEXT[text]);
      return text;
    },
    async pathOf(materialId) {
      const name = fileName(placeOf(materialId).path);
      const path = await findMaterial(materialId);
      const { bytes } = await ready(path);
      return { path, name, bytes };
    },
    async addFile(unitId, name, bytes) {
      const findFolder = folderForAdding(unitId);
      await findFolder(); // as for files she adds
      const path = await inTurn(async () => {
        const into = await findFolder();
        return folder.track(addBytes(into, name, bytes, quitting.signal));
      });
      if (!quitting.signal.aborted) folder.edited();
      return { path };
    },
  };
}

/** What she typed, on one line. */
const tidy = (name: string) => name.normalize('NFC').replace(/\s+/g, ' ').trim();

/** Null if the unit's folder is not there. Throws a PlainError if nobody can say. */
function findUnit(dir: string, { courseFolder: course, unitFolder: unit }: UnitPlace): Promise<string | null> {
  return inLibrary(dir, async () => {
    const parent = await findOnDisk(dir, course);
    return parent === null ? null : findOnDisk(parent, unit);
  });
}

/** Runs a step on the disk once it is sure that the library folder itself is there. */
async function inLibrary<T>(dir: string, step: () => Promise<T>): Promise<T> {
  try {
    await findOnDisk(dir, '');
  } catch {
    throw new PlainError(NO_LIBRARY);
  }
  try {
    return await step();
  } catch (error) {
    if (error instanceof PlainError) throw error;
    console.error('The library folder could not be read:', (error as NodeJS.ErrnoException).code);
    throw new PlainError('A folder in your library could not be read. Try again.');
  }
}
