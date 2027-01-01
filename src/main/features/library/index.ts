import { app, shell } from 'electron';
import { z } from 'zod';
import { broadcast, handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import { testHooks } from '../../test-hooks';
import type { FeatureContext } from '../context';
import { findOnDisk, folderName, makeFolder } from './folders';
import { LibraryFolder } from './library-folder';
import { courseFolder, deleteUnit, listCourses, saveCourse, saveUnit, unitPlace, type UnitPlace } from './library';

const NO_LIBRARY =
  'Your library folder cannot be opened. If it is on a drive, plug the drive in. If you moved the folder, choose it again in Settings.';

const unlocked = { requiresUnlocked: true };

/** Called once, at start-up. */
export function registerLibrary({ vault, settings, onDay }: FeatureContext): void {
  const libraryDir = () => settings.get().libraryDir;
  const folder = new LibraryFolder({
    vault,
    dir: libraryDir,
    // Not a table: whether the folder is there, and how many files are in no unit.
    tell: () => broadcast('data:changed', { tables: ['library'] }),
  });

  onDay(() => folder.rescanSoon());
  app.on('browser-window-focus', () => folder.rescanSoon());
  app.on('will-quit', () => {
    folder.stop();
    // A disk that does not answer would keep the process from ending. Everything is saved by now.
    if (folder.hangs()) app.once('quit', () => process.kill(process.pid, 'SIGKILL'));
  });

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
      await folder.answer(folder.rescan());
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
      await folder.answer(inLibrary(dir, () => makeFolder(dir, onDisk)));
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
      await folder.answer(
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
      if (await folder.answer(findUnit(libraryDir(), place))) {
        folder.rescanSoon();
        throw new PlainError('The folder for this unit is there again, so the unit was kept.');
      }
      vault.write((db) => deleteUnit(db, id), ['unit', 'material', 'task', 'lab']);
      folder.edited(); // its course can go too, if that has no folder either
    },
    unlocked,
  );

  handle(
    'library:reveal',
    z.strictObject({ unitId: z.string() }),
    async (req) => {
      const place = 'unitId' in req ? vault.read((db) => unitPlace(db, req.unitId)) : undefined;
      const path = place && (await folder.answer(findUnit(libraryDir(), place)));
      if (!path) throw new PlainError('The folder for this unit cannot be found.');
      if (testHooks) testHooks.revealCalls.push(path);
      else shell.showItemInFolder(path);
    },
    unlocked,
  );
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
    throw new PlainError('A folder in your library could not be read. Please try again.');
  }
}
