import { app, BrowserWindow, dialog, type OpenDialogOptions, type WebContents } from 'electron';
import { constants } from 'node:fs';
import { access, mkdir } from 'node:fs/promises';
import { z } from 'zod';
import { ALLOW_FOLDER } from '../../../shared/allow-folder';
import type { Settings } from '../../../shared/types';
import { PlainError } from '../../plain-error';
import { settingsPatchSchema, type SettingsStore } from '../../settings';
import { testHooks } from '../../test-hooks';
import { handle } from '../register';

/** `backupDirChosen` is called once a backup folder has been saved. It must not throw. */
export function registerSettingsHandlers(settings: SettingsStore, backupDirChosen: () => void): void {
  // On a disk that hangs, each try would keep one of the few file threads, and saving needs one.
  let trying = false;
  const tryFolder = async (dir: string) => {
    if (trying) throw new PlainError('The folder you chose before has not answered yet. Check its drive, then try again.');
    trying = true;
    try {
      await makeUsable(dir);
    } finally {
      trying = false;
    }
  };

  handle('app:version', z.void(), () => app.getVersion());
  handle('settings:get', z.void(), () => settings.get());
  handle('settings:update', settingsPatchSchema, async (patch) => {
    for (const dir of [patch.libraryDir, patch.backupDir, patch.handoffDir]) {
      if (dir !== undefined) await tryFolder(dir);
    }
    let saved: Settings;
    try {
      saved = settings.update(patch);
    } catch (error) {
      console.error('The settings could not be saved', error);
      throw new PlainError('Your settings could not be saved. Try again.');
    }
    if (patch.backupDir !== undefined) backupDirChosen();
    return saved;
  });
  handle(
    'dialog:pickFolder',
    z.strictObject({ title: z.string(), defaultPath: z.string().optional() }),
    ({ title, defaultPath }, event) => pickFolder(event.sender, title, defaultPath),
  );
}

/** Creates the three folders. One that cannot be made is only logged: she can choose another later. */
export async function makeFolders({ libraryDir, backupDir, handoffDir }: Settings): Promise<void> {
  // A failure has been logged by makeUsable.
  for (const dir of [libraryDir, backupDir, handoffDir]) await makeUsable(dir).catch(() => {});
}

/** Creates the folder if it is missing, and checks that files can be put in it. */
async function makeUsable(dir: string): Promise<void> {
  try {
    await mkdir(dir, { recursive: true });
    await access(dir, constants.W_OK);
  } catch (error) {
    console.error('A folder cannot be used', error);
    if (['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) {
      throw new PlainError(`That folder cannot be used. ${ALLOW_FOLDER} Or choose another one in place of ${dir}`);
    }
    throw new PlainError(`That folder cannot be used. Choose another one in place of ${dir}`);
  }
}

async function pickFolder(page: WebContents, title: string, defaultPath?: string): Promise<string | null> {
  if (testHooks) return testHooks.nextFolderPick;
  const options: OpenDialogOptions = {
    title,
    message: title, // a Mac shows this and not the title
    defaultPath,
    properties: ['openDirectory', 'createDirectory'],
  };
  const win = BrowserWindow.fromWebContents(page);
  const { canceled, filePaths } = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options));
  return canceled ? null : (filePaths[0] ?? null);
}
