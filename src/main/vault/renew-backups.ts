// A new backup in place of the earlier ones, for when these must not stay: after a change of keys, and
// after student data is deleted.
import { atMost } from '../at-most';
import { PlainError } from '../plain-error';
import type { BackupResult, Backups } from './backup';

const NO_ANSWER = 'The backup folder does not answer.';

interface RenewBackupsOptions {
  /** Saves what is waiting, then makes a backup. Must not reject. */
  backUp(): Promise<BackupResult>;
  backups: Pick<Backups, 'list' | 'removeAll' | 'whileKeeping'>;
  /** Whether the earlier backups are to go, once the new one is made. */
  deleteOld: boolean;
  /** How long to wait for the backup folder, for each of the two things done there. */
  limitMs: number;
  /** Called after the earlier ones were removed, or some of them. */
  removed(): void;
  words: {
    /** Comes before why there is no new backup. */
    noneMade: string;
    /** That this many earlier backups are still there, which is at least one. */
    stillThere(count: number): string;
  };
}

/**
 * Makes a backup, and then deletes the others: in this order, so that she is never without one. If none
 * can be made, no earlier one is removed. `made` says whether there is a new one, and `problem` what did
 * not work, if anything. Never rejects.
 */
export async function renewBackups({
  backUp,
  backups,
  deleteOld,
  limitMs,
  removed,
  words,
}: RenewBackupsOptions): Promise<{ made: boolean; problem?: string }> {
  let made: BackupResult | undefined;
  await atMost(limitMs, backUp().then((result) => (made = result)));
  if (!made?.ok) return { made: false, problem: `${words.noneMade} ${made ? made.error : NO_ANSWER}` };
  if (!deleteOld) return { made: true };
  const { id } = made.info;
  const stillThere = (count: number) => (count < 1 ? undefined : words.stillThere(count));
  let problem: string | undefined = `${NO_ANSWER} Some of your earlier backups may still be there.`;
  const removal = async () => {
    problem = await backups
      .whileKeeping(id, () => backups.removeAll())
      .then(
        ({ kept }) => stillThere(kept - 1),
        async (error) => {
          // The code only: the message can hold a path, and with it a name.
          console.error('Not every earlier backup could be deleted', error.code ?? error.name);
          const left = await backups.list().catch(() => []);
          const reason = error instanceof PlainError ? error.message : 'Your earlier backups could not all be deleted.';
          return [reason, stillThere(left.filter((info) => info.id !== id).length)].filter(Boolean).join(' ');
        },
      );
    removed();
  };
  await atMost(limitMs, removal());
  return { made: true, problem };
}
