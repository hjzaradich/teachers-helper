import { app, shell } from 'electron';
import { z } from 'zod';
import type { IpcInvoke } from '../../../shared/ipc-contract';
import type { FeatureContext } from '../../features/context';
import { readSampleBytes } from '../../features/samples/samples';
import { isLocked, logFailure } from '../../failures';
import { folderSchema } from '../../settings';
import { testHooks } from '../../test-hooks';
import { exportAll, ExportLeftBehindError } from '../../vault/export-all';
import { VaultLockedError } from '../../vault/vault';
import { handle } from '../register';

/** `holdQuit` keeps a quit waiting until the work has ended. */
export function registerExportHandlers(
  files: Pick<FeatureContext, 'vault' | 'attachments'>,
  holdQuit: FeatureContext['holdQuit'],
): void {
  const { vault } = files;
  let locks = 0;
  vault.on('state', (state) => {
    if (state === 'locked') locks++;
  });
  // Kept here, so that a window never says which folder to open.
  let lastExport: string | null = null;

  handle(
    'export:all',
    z.strictObject({ passcode: z.string(), targetDir: folderSchema }),
    async ({ passcode, targetDir }): Promise<IpcInvoke['export:all'][1]> => {
      if (!vault.verifyPasscode(passcode)) return { ok: false, reason: 'wrong-passcode' };
      const before = locks;
      const checkOpen = () => {
        if (locks !== before) throw new VaultLockedError();
      };
      try {
        // A quit waits, so that it leaves no half-written unencrypted folder behind.
        // A lock does not wait for this: it ends the export.
        const done = await holdQuit(
          vault.read((db) =>
            exportAll(db, targetDir, new Date(), app.getVersion(), {
              readSample: (id) => readSampleBytes(files, id),
              checkOpen,
            }),
          ),
        );
        lastExport = done.path;
        return { ok: true, ...done };
      } catch (error) {
        if (isLocked(error)) return { ok: false, reason: 'locked' };
        if (error instanceof ExportLeftBehindError) {
          logFailure('The export could not be written', error.cause);
          logFailure('A half-made export could not be removed', error.removal);
          return { ok: false, reason: 'left-behind' };
        }
        logFailure('The export could not be written', error);
        return { ok: false, reason: 'write-failed' };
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
