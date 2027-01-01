import type { BackUpNowResult } from './ipc/handlers/backup';
import type { BackupReason, Backups } from './vault/backup';
import type { Vault } from './vault/vault';

const CANNOT_SAVE = 'There was no backup, because your data could not be saved on this computer first.';

interface BackupScheduleOptions {
  vault: Pick<Vault, 'on' | 'state' | 'saveForCopy'>;
  backups: Pick<Backups, 'run' | 'dueToday' | 'status' | 'settled'>;
  /** The list of backups, or what is known about the last one, may be different now. */
  tellChanged(): void;
  tellFailed(): void;
}

/** Makes the daily backup, and one in a newly chosen folder. The others are made by calling what it returns. */
export function keepBackups({ vault, backups, tellChanged, tellFailed }: BackupScheduleOptions) {
  let changedSinceBackup = false;
  let daily: Promise<void> = Promise.resolve();
  let held: Promise<unknown> = Promise.resolve();

  const backUp = async (reason: BackupReason): Promise<BackUpNowResult> => {
    const hadChanges = changedSinceBackup;
    // Before the copy starts, so that a change made during it counts for the next one.
    changedSinceBackup = false;
    // What was saved earlier is still worth copying, unless it is damaged.
    const files = await vault.saveForCopy();
    const result = await backups.run(reason, files === 'unusable' ? CANNOT_SAVE : undefined);
    if (files !== 'saved' || (hadChanges && !result.ok)) changedSinceBackup = true;
    tellChanged();
    if (!result.ok) tellFailed();
    return { ...result, lacksLatest: files === 'behind' };
  };
  /** True if something has changed since the last backup began. */
  const hasNewChanges = () => changedSinceBackup;

  // One after another, and a quit waits for them.
  const backUpIfNeeded = (needed: () => boolean | Promise<boolean>) => {
    daily = daily
      .then(async () => {
        if (await needed()) await backUp('daily');
      })
      .catch((error) => console.error('The daily backup failed', error));
  };

  const dueToday = async () => {
    const due = await backups.dueToday();
    tellChanged(); // the check may have learnt when the last backup was
    return due;
  };

  vault.on('changed', () => (changedSinceBackup = true));
  vault.on('state', (state) => {
    if (state === 'unlocked') backUpIfNeeded(dueToday);
  });

  const backupDirChosen = () => {
    // In first run there is nothing to copy yet. The first unlock makes that backup.
    if (vault.state() !== 'unlocked') return;
    tellChanged(); // the list is of another folder now
    // After a failure too, so that the warning goes only once a backup has worked.
    backUpIfNeeded(async () => (await dueToday()) || backups.status().lastError !== null);
  };

  /** For a quit, after the lock: ends what is running, then backs up what has changed. */
  const finishBackups = async () => {
    await held;
    await daily;
    if (changedSinceBackup) await backUp('quit');
    await backups.settled();
  };
  /** Keeps a quit waiting until the work has ended. */
  const holdQuit = <T>(work: Promise<T>): Promise<T> => {
    held = Promise.allSettled([held, work]);
    return work;
  };
  return { backUp, hasNewChanges, backupDirChosen, finishBackups, holdQuit };
}
