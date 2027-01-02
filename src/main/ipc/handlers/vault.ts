import type { WebContents } from 'electron';
import { z } from 'zod';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { PlainError } from '../../plain-error';
import { askToPrint } from '../../printing/printer';
import { testHooks } from '../../test-hooks';
import { BACKUP_LIMIT_MS, type Backups } from '../../vault/backup';
import { renewBackups } from '../../vault/renew-backups';
import type { Vault } from '../../vault/vault';
import { broadcast, handle } from '../register';
import type { BackUpNowResult } from './backup';

interface VaultHandlersOptions {
  vault: Vault;
  /** Must not reject: it says itself what went wrong. */
  lock(): Promise<void>;
  backups: Pick<Backups, 'list' | 'removeAll' | 'whileKeeping'>;
  /** Saves what is waiting, then makes a backup. Must not reject. */
  backUpNow(): Promise<BackUpNowResult>;
  /** Keeps a quit waiting until the work has ended. */
  holdQuit<T>(work: Promise<T>): Promise<T>;
  /** How long to wait for the backup folder, for each of the two things done there. */
  backupLimitMs?: number;
}

const SET_ASIDE_LEFT =
  "Some older copies in the app's own folder on this Mac could not be deleted. They open with your old passcode.";

export function registerVaultHandlers(options: VaultHandlersOptions): void {
  const { vault, lock, holdQuit } = options;
  handle('vault:status', z.void(), () => ({
    state: vault.state(),
    recoveryCodeBroken: vault.recoveryCodeBroken(),
    unfinishedChange: vault.hasUnfinishedChange(),
  }));
  handle('vault:newRecoveryCode', z.void(), () => ({ recoveryCode: generateRecoveryCode() }));
  handle(
    'vault:create',
    z.strictObject({ passcode: z.string(), recoveryCode: z.string() }),
    async ({ passcode, recoveryCode }) => {
      try {
        await vault.create(passcode, recoveryCode);
      } catch (error) {
        console.error('Setup failed', error);
        throw new PlainError(
          'Your data file could not be created. Check that this computer has free space, then try again.',
        );
      }
    },
  );
  handle('vault:unlock', z.strictObject({ passcode: z.string() }), ({ passcode }) => vault.unlock(passcode));
  handle(
    'vault:unlockWithRecovery',
    z.strictObject({ recoveryCode: z.string(), newPasscode: z.string() }),
    ({ recoveryCode, newPasscode }) => vault.unlockWithRecovery(recoveryCode, newPasscode),
  );
  handle('vault:lock', z.void(), () => lock());
  handle(
    'vault:changePasscode',
    z.strictObject({ current: z.string(), next: z.string() }),
    async ({ current, next }) => {
      try {
        return { ok: await vault.changePasscode(current, next) };
      } catch (error) {
        console.error('The passcode could not be changed', error);
        throw new PlainError(
          'Your passcode was not changed. Check that this computer has free space, then try again.',
        );
      }
    },
    { requiresUnlocked: true },
  );
  handle(
    'vault:checkPasscode',
    z.strictObject({ passcode: z.string() }),
    ({ passcode }) => ({ ok: vault.verifyPasscode(passcode) }),
    { requiresUnlocked: true },
  );
  handle(
    'vault:changeRecoveryCode',
    z.strictObject({ passcode: z.string(), recoveryCode: z.string() }),
    async ({ passcode, recoveryCode }) => {
      try {
        return { ok: await vault.changeRecoveryCode(passcode, recoveryCode) };
      } catch (error) {
        console.error('The recovery code could not be changed', error);
        throw new PlainError(
          'The new code was not saved, and your old one still works. Check that this computer has free space, then try again.',
        );
      }
    },
    { requiresUnlocked: true },
  );
  handle(
    'vault:renewKeys',
    z.strictObject({ current: z.string(), next: z.string(), recoveryCode: z.string(), deleteOldBackups: z.boolean() }),
    ({ current, next, recoveryCode, deleteOldBackups }) =>
      holdQuit(
        (async () => {
          const ok = await vault.renewKeys(current, next, recoveryCode).catch((error) => {
            console.error('The keys could not be changed', error);
            throw new PlainError(
              'Nothing was changed, and your old passcode and recovery code still work. Check that this computer has free space, then try again.',
            );
          });
          if (!ok) return { ok };
          // At once, because the backup folder can take its time and a lock can come first.
          broadcast('vault:keysChanged', null);
          // The change is done, so what goes wrong from here on is a note.
          const backupNote = await finishNewKeys(options, deleteOldBackups);
          return { ok, ...(backupNote && { backupNote }) };
        })(),
      ),
    { requiresUnlocked: true },
  );
  handle('vault:recoverOptions', z.void(), async () =>
    (await vault.recoverOptions()).map(({ id, takenAt }) => ({ id, takenAt: takenAt.toISOString() })),
  );
  handle('vault:recoverFrom', z.strictObject({ id: z.string(), passcode: z.string() }), async ({ id, passcode }) => {
    try {
      return await vault.recoverFrom(id, passcode);
    } catch (error) {
      console.error('A snapshot could not be restored', error);
      throw new PlainError('That copy could not be restored. Try again, or choose another one.');
    }
  });
  handle('print:window', z.void(), (_req, event) => printPage(event.sender));
}

/**
 * Makes a backup with the new keys, and then deletes the others if she wants that, as well as what was
 * set aside on this Mac. Returns what did not work, if anything.
 */
async function finishNewKeys(
  { vault, backups, backUpNow, backupLimitMs = BACKUP_LIMIT_MS }: VaultHandlersOptions,
  deleteOld: boolean,
): Promise<string | undefined> {
  const { made, problem } = await renewBackups({
    backUp: backUpNow,
    backups,
    deleteOld,
    limitMs: backupLimitMs,
    removed: () => broadcast('backup:changed', null),
    words: {
      noneMade: deleteOld
        ? 'Your earlier backups were not deleted, because a new one could not be made first.'
        : 'There is no backup with your new passcode yet.',
      stillThere: (count) =>
        count === 1
          ? '1 earlier backup is still in the backup folder, because you renamed it or it could not be deleted. It opens with your old passcode.'
          : `${count} earlier backups are still in the backup folder, because you renamed them or they could not be deleted. They open with your old passcode.`,
    },
  });
  // Not without a new backup, as one of the copies could be all there is then.
  if (!deleteOld || !made) return problem;
  const setAside = await vault.removeSetAside().then(
    () => undefined,
    (error) => {
      console.error('What was set aside could not all be deleted', error.code ?? error.name);
      return SET_ASIDE_LEFT;
    },
  );
  return [problem, setAside].filter(Boolean).join(' ') || undefined;
}

async function printPage(page: WebContents): Promise<void> {
  if (testHooks) {
    testHooks.printCalls += 1;
    return;
  }
  const problem = await askToPrint(page);
  if (problem === null) return;
  console.error('Printing failed:', problem);
  throw new PlainError('Printing did not work. You can write it down instead.');
}
