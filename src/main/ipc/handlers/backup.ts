import { z } from 'zod';
import type { IpcInvoke } from '../../../shared/ipc-contract';
import type { UnlockResult } from '../../../shared/types';
import { atMost } from '../../at-most';
import { PlainError } from '../../plain-error';
import { folderSchema, type SettingsStore } from '../../settings';
import { BACKUP_LIMIT_MS, type Backups, type BackupResult } from '../../vault/backup';
import type { Vault } from '../../vault/vault';
import { broadcast, handle } from '../register';
import { makeFolders } from './settings';

/** `lacksLatest`: a backup was made, but the newest changes could not be saved for it. */
export type BackUpNowResult = BackupResult & { lacksLatest?: boolean };

interface BackupHandlersOptions {
  vault: Vault;
  backups: Backups;
  settings: SettingsStore;
  /** Saves what is waiting, then makes a backup. Must not reject. */
  backUpNow(): Promise<BackUpNowResult>;
  /** True if something has changed since the last backup began. */
  hasNewChanges(): boolean;
  /** False if something could not be saved: the vault then stays unlocked. */
  lock(): Promise<boolean>;
  isQuitting(): boolean;
  /** Keeps a quit waiting until the work has ended. */
  holdQuit<T>(work: Promise<T>): Promise<T>;
  /** How long a restore waits for the backup before it. */
  backupLimitMs?: number;
}

type RestoreRequest = IpcInvoke['backup:restore'][0];

const CLOSING = "Nothing was restored, because Teacher's Helper is closing.";
const LOCKED = "Nothing was restored, because Teacher's Helper was locked before it could start.";
const UNSAVED = 'Nothing was restored, because your latest changes could not be saved first.';
const NO_ANSWER =
  'Nothing was restored, because the backup folder does not answer. Check its disk, then open the app again.';

const dir = folderSchema.optional();

export function registerBackupHandlers(options: BackupHandlersOptions): void {
  const { vault, backups, settings, backUpNow, hasNewChanges, lock, isQuitting, holdQuit, backupLimitMs } = options;

  /** Puts what is in the app now at the top of the list of backups. Throws if that did not work. */
  const backUpFirst = async () => {
    let result: BackUpNowResult | undefined;
    await atMost(backupLimitMs ?? BACKUP_LIMIT_MS, backUpNow().then((made) => (result = made)));
    if (!result) throw new PlainError(NO_ANSWER);
    if (!result.ok) {
      throw new PlainError(
        `Nothing was restored, because what is in the app now could not be backed up first. ${result.error}`,
      );
    }
    if (result.lacksLatest) throw new PlainError(UNSAVED);
  };

  const replaceData = async (
    req: RestoreRequest,
    secretKind: 'passcode' | 'recovery-code',
    wasOpen: boolean,
  ): Promise<UnlockResult> => {
    const firstRun = vault.state() === 'none';
    if (wasOpen) {
      await backUpFirst();
      if (isQuitting()) throw new PlainError(CLOSING);
      // She, or the Mac going to sleep, locked it meanwhile. The unlock below must not undo that.
      if (vault.state() !== 'unlocked') throw new PlainError(LOCKED);
    }
    if (!(await lock())) throw new PlainError(UNSAVED);
    // The app could be used during the backup. What was added then must be in the list too.
    if (wasOpen && hasNewChanges()) await backUpFirst();
    if (isQuitting()) throw new PlainError(CLOSING);
    // Asked again inside: a quit from here on finds the restore there, and abandons it.
    const { missing, unanswered } = await vault.whileLocked(async () => {
      if (isQuitting()) throw new PlainError(CLOSING);
      return backups.restore(req.id, req.dir);
    });
    const done: UnlockResult = {
      ok: true,
      ...(missing > 0 && { missingFiles: missing }),
      ...(unanswered > 0 && { unansweredFiles: unanswered }),
    };
    if (firstRun) await makeFolders(settings.get());
    if (isQuitting()) return done; // and stay locked
    if (secretKind === 'passcode') {
      const unlocked = await vault.unlock(req.passcode);
      return unlocked.ok ? done : unlocked;
    }
    // A recovery code only opens the vault together with a new passcode, which the unlock screen asks for.
    broadcast('vault:state', { state: vault.state() });
    return done;
  };

  handle('backup:list', z.strictObject({ dir }), (req) => backups.list(req.dir));
  handle(
    'backup:runNow',
    z.void(),
    async () => {
      const result = await backUpNow();
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    },
    { requiresUnlocked: true },
  );
  handle('backup:status', z.void(), async () => {
    const status = backups.status();
    if (status.lastOkAt) return status;
    // None has worked since the app was opened, so the newest one in the folder is the last.
    const [newest] = await backups.list().catch((error) => {
      if (status.lastError) return []; // which says what is wrong already
      throw error;
    });
    return { ...status, lastOkAt: newest?.createdAt ?? null };
  });
  handle(
    'backup:restore',
    z.strictObject({ id: z.string(), dir, passcode: z.string() }),
    async (req): Promise<UnlockResult> => {
      const wasOpen = vault.state() === 'unlocked';
      const files = await backups.filesOf(req.id, req.dir);
      const check = await vault.opensWith(files, req.passcode).catch((error) => {
        console.error('A backup could not be read', error);
        throw new PlainError('That backup could not be read. Nothing was changed.');
      });
      if (!check.ok) return check;
      if (isQuitting()) throw new PlainError(CLOSING);
      return holdQuit(backups.whileKeeping(req.id, () => replaceData(req, check.value, wasOpen)));
    },
  );
}
