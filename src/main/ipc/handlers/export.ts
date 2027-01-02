import { app, shell } from 'electron';
import { z } from 'zod';
import type { IpcInvoke } from '../../../shared/ipc-contract';
import type { FeatureContext } from '../../features/context';
import { isLocked, logFailure, readSampleBytes } from '../../features/samples/samples';
import { folderSchema } from '../../settings';
import { testHooks } from '../../test-hooks';
import { exportAll, ExportLeftBehindError } from '../../vault/export-all';
import { handle } from '../register';

/** `holdQuit` keeps a quit waiting until the work has ended. */
export function registerExportHandlers(
  files: Pick<FeatureContext, 'vault' | 'attachments'>,
  holdQuit: FeatureContext['holdQuit'],
): void {
  const { vault } = files;
  // Kept here, so that a window never says which folder to open.
  let lastExport: string | null = null;

  handle(
    'export:all',
    z.strictObject({ passcode: z.string(), targetDir: folderSchema }),
    async ({ passcode, targetDir }): Promise<IpcInvoke['export:all'][1]> => {
      if (!vault.verifyPasscode(passcode)) return { ok: false, reason: 'wrong-passcode' };
      try {
        // A quit waits, so that it leaves no half-written unencrypted folder behind.
        // A lock does not wait: only the start of the export, before its first await, uses the open data.
        const done = await holdQuit(
          vault.read((db) =>
            exportAll(db, targetDir, new Date(), app.getVersion(), (id) => readSampleBytes(files, id)),
          ),
        );
        lastExport = done.path;
        return { ok: true, ...done };
      } catch (error) {
        if (isLocked(error)) return { ok: false, reason: 'locked' };
        logFailure('The export could not be written', error);
        return { ok: false, reason: error instanceof ExportLeftBehindError ? 'left-behind' : 'write-failed' };
      }
    },
    { requiresUnlocked: true },
  );
  handle(
    'export:reveal',
    z.void(),
    () => {
      if (lastExport === null) return;
      // Tests record the folder instead of opening it.
      if (testHooks) testHooks.revealCalls.push(lastExport);
      else shell.showItemInFolder(lastExport);
    },
    { requiresUnlocked: true },
  );
}
