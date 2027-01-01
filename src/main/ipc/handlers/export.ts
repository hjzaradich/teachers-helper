import { app, shell } from 'electron';
import { z } from 'zod';
import type { IpcInvoke } from '../../../shared/ipc-contract';
import { folderSchema } from '../../settings';
import { testHooks } from '../../test-hooks';
import { exportAll } from '../../vault/export-all';
import type { Vault } from '../../vault/vault';
import { handle } from '../register';

/** `holdQuit` keeps a quit waiting until the work has ended. */
export function registerExportHandlers(vault: Vault, holdQuit: <T>(work: Promise<T>) => Promise<T>): void {
  // Kept here, so that a window never says which folder to open.
  let lastExport: string | null = null;

  handle(
    'export:checkPasscode',
    z.strictObject({ passcode: z.string() }),
    ({ passcode }) => ({ ok: vault.verifyPasscode(passcode) }),
    { requiresUnlocked: true },
  );
  handle(
    'export:all',
    z.strictObject({ passcode: z.string(), targetDir: folderSchema }),
    async ({ passcode, targetDir }): Promise<IpcInvoke['export:all'][1]> => {
      if (!vault.verifyPasscode(passcode)) return { ok: false, reason: 'wrong-passcode' };
      try {
        // A quit waits, so that it leaves no half-written unencrypted folder behind.
        const done = await holdQuit(vault.read((db) => exportAll(db, targetDir, new Date(), app.getVersion())));
        lastExport = done.path;
        return { ok: true, ...done };
      } catch (error) {
        console.error('The export could not be written', error);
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
