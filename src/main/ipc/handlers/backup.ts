import { z } from 'zod';
import type { UnlockResult } from '../../../shared/types';
import { PlainError } from '../../plain-error';
import { folderSchema, type SettingsStore } from '../../settings';
import type { Backups, BackupResult } from '../../vault/backup';
import type { Vault } from '../../vault/vault';
import { broadcast, handle } from '../register';
import { makeFolders } from './settings';

interface BackupHandlersOptions {
  vault: Vault;
  backups: Backups;
  settings: SettingsStore;
  /** Saves what is waiting, then makes a backup. Must not reject. */
  backUpNow(): Promise<BackupResult>;
  /** False if something could not be saved: the vault then stays unlocked. */
  lock(): Promise<boolean>;
}

const dir = folderSchema.optional();

export function registerBackupHandlers({ vault, backups, settings, backUpNow, lock }: BackupHandlersOptions): void {
  handle('backup:list', z.strictObject({ dir }), (req) => backups.list(req.dir));
  handle(
    'backup:runNow',
    z.void(),
    async () => {
      const result = await backUpNow();
      return result.ok ? { ok: true } : result;
    },
    { requiresUnlocked: true },
  );
  handle('backup:status', z.void(), async () => {
    const status = backups.status();
    if (status.lastOkAt || status.lastError) return status;
    // Nothing has run since the app was opened, so the newest one in the folder is the last.
    const [newest] = await backups.list();
    return { ...status, lastOkAt: newest?.createdAt ?? null };
  });
  handle(
    'backup:restore',
    z.strictObject({ id: z.string(), dir, passcode: z.string() }),
    async (req): Promise<UnlockResult> => {
      const files = await backups.filesOf(req.id, req.dir);
      const check = await vault.opensWith(files, req.passcode).catch((error) => {
        console.error('A backup could not be read', error);
        throw new PlainError('That backup could not be read. Nothing was changed.');
      });
      if (!check.ok) return check;

      const firstRun = vault.state() === 'none';
      if (!(await lock())) {
        throw new PlainError('Nothing was restored, because your latest changes could not be saved first.');
      }
      await vault.whileLocked(() => backups.restore(req.id, req.dir));
      if (firstRun) await makeFolders(settings.get());
      if (check.value === 'passcode') return vault.unlock(req.passcode);
      // A recovery code only opens the vault together with a new passcode, which the unlock screen asks for.
      broadcast('vault:state', { state: vault.state() });
      return { ok: true };
    },
  );
}
