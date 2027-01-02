// Deleting all student data: the rows first, saved, and then every file in the app's own folder that
// still holds them, and with them the old backups if she asks.
import { readdir } from 'node:fs/promises';
import type { PeopleInvoke } from '../../../shared/contract/people';
import { atMost } from '../../at-most';
import { broadcast } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import { removeFile } from '../../vault/atomic-write';
import { owedFile } from '../../vault/attachments';
import { BACKUP_LIMIT_MS, type Backups } from '../../vault/backup';
import type { Db } from '../../vault/db';
import type { Vault } from '../../vault/vault';
import type { AttachmentStore } from '../context';

const CHANGED_TABLES = [
  'class', 'student', 'enrolment', 'seat', 'keep_apart', 'picked', 'group_member', 'note', 'note_draft', 'contact',
  'assignment', 'assignment_class', 'score', 'criterion_score', 'comment_use', 'sample', 'conference_sheet', 'task',
  'draft', 'app_value',
];
/**
 * In app_value from when the rows go until nothing is left to remove, so that a deletion that was cut
 * short can be told of. 'backups' if the old backups are still to go, and 'copies' if only files here are.
 */
const UNFINISHED = 'deletion-unfinished';
/** A sample's file or thumbnail, whole or half written. The first group is the sample's id. */
const SAMPLE_FILE = /^([A-Za-z0-9_-]{1,80})(\.thumb)?\.tha(\.tmp)?$/;

const NOT_SAVED =
  'The deletion could not be saved on this computer. Check that it has free space, then press Delete all student data again';
const BACKUPS_OWED = 'Your earlier backups were not deleted, so they may still hold student data.';
const SAMPLES_LEFT = 'Some work sample files on this Mac could not be deleted.';
const SET_ASIDE_LEFT =
  "Some older copies in the app's own folder on this Mac, such as the one from before a restore, could not be deleted.";
const SNAPSHOTS_LEFT = 'The recent copies that the app keeps on this Mac could not be replaced, and may still hold it.';
const BACKUP_NO_ANSWER = 'The backup folder does not answer.';

/**
 * Takes out every student and all that hangs on them, which the database does, and what is typed and
 * not saved. Says whether old backups are to go, now or from a time before. To be called inside a
 * transaction.
 */
function deleteStudentRows(db: Db, backupsToo: boolean): boolean {
  db.run('DELETE FROM student');
  db.run('UPDATE assignment_class SET final_at = NULL');
  // A draft can name a student without referring to them. Only those of labs and rubrics are known not to.
  db.run("DELETE FROM draft WHERE instr(key, 'lab:') <> 1 AND instr(key, 'rubric:') <> 1");
  const before = db.get<{ value: string }>('SELECT value FROM app_value WHERE key = ?', [UNFINISHED]);
  const backupsOwed = backupsToo || before?.value === 'backups';
  db.run('INSERT INTO app_value(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
    UNFINISHED, backupsOwed ? 'backups' : 'copies',
  ]);
  return backupsOwed;
}

interface DeleteAllOptions {
  vault: Pick<
    Vault,
    'verifyPasscode' | 'write' | 'flush' | 'removeSetAside' | 'renewSnapshots' | 'saveForCopy' | 'state' | 'once'
  >;
  attachments: AttachmentStore;
  attachmentsDir: string;
  backups: Pick<Backups, 'run' | 'list' | 'removeAll' | 'whileKeeping'>;
  /** How long to wait for the backup folder, for each of the two things done there. */
  backupLimitMs?: number;
}

type Request = PeopleInvoke['students:deleteAll'][0];

/** What answers `students:deleteAll`. One at a time. Running it again finishes what did not work. */
export function studentDataDeleter(options: DeleteAllOptions) {
  let running = false;
  return async ({ passcode, backupsToo }: Request): Promise<{ ok: boolean }> => {
    if (running) throw new PlainError('Your student data is already being deleted. Wait for it to finish.');
    if (!options.vault.verifyPasscode(passcode)) return { ok: false };
    running = true;
    try {
      await deleteAll(options, backupsToo);
      return { ok: true };
    } finally {
      running = false;
    }
  };
}

async function deleteAll(options: DeleteAllOptions, backupsToo: boolean): Promise<void> {
  const { vault } = options;
  const backupsOwed = vault.write((db) => deleteStudentRows(db, backupsToo), CHANGED_TABLES);
  // Asked for before anything is awaited, so that a lock waits behind them. Each saves first, and
  // removes nothing if that fails.
  const setAside = problemOf(vault.removeSetAside(), SET_ASIDE_LEFT);
  const snapshots = problemOf(vault.renewSnapshots(), SNAPSHOTS_LEFT);
  // The files of the samples go only once their rows are gone from the disk too.
  const saved = await vault.flush().then(
    () => true,
    (error) => {
      console.error('Deleted student data could not be saved', codeOf(error));
      return false;
    },
  );
  const copies = await Promise.all([setAside, snapshots]);
  const again = backupsOwed ? ', with Delete those backups too ticked' : '';
  if (!saved) throw new PlainError(`${NOT_SAVED}${again}.`);
  const problems = [
    await problemOf(removeSampleFiles(options), SAMPLES_LEFT),
    ...copies,
    // Last, so that the new backup holds none of it.
    backupsToo ? await replaceBackups(options) : backupsOwed ? BACKUPS_OWED : undefined,
  ].filter(Boolean);
  if (problems.length === 0) return clearNote(vault);
  throw new PlainError(
    `Your student records are deleted, but not everything else. ${problems.join(' ')} To finish, press Delete all student data again${again}.`,
  );
}

/** After a lock that came meanwhile, at the next unlock. After a quit the note stays, and pressing again clears it. */
function clearNote(vault: DeleteAllOptions['vault']): void {
  const clear = () =>
    void vault.write((db) => db.run('DELETE FROM app_value WHERE key = ?', [UNFINISHED]), ['app_value']);
  if (vault.state() === 'unlocked') return clear();
  // Only an unlock can come after a lock.
  vault.once('state', clear);
}

/** All that is logged of an error: its message can hold a path, and with it a name. */
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code ?? (error as Error).name;

/** What to tell her if `step` fails. */
const problemOf = (step: Promise<unknown>, words: string): Promise<string | undefined> =>
  step.then(
    () => undefined,
    (error) => {
      console.error('Student data was not all deleted', codeOf(error));
      return words;
    },
  );

/** Every sample is a student's, so every file goes, those that no row knew too, and the list of those owed. */
async function removeSampleFiles({ attachments, attachmentsDir }: DeleteAllOptions): Promise<void> {
  const names = await readdir(attachmentsDir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  await attachments.remove([...new Set(names.flatMap((name) => SAMPLE_FILE.exec(name)?.[1] ?? []))]);
  for (const path of [owedFile(attachmentsDir), `${owedFile(attachmentsDir)}.tmp`]) await removeFile(path);
}

/**
 * Makes a backup of the data as it is now, and then deletes the others: in this order, so that she is
 * never without a backup of the rest of her work. Returns what did not work, if anything.
 */
async function replaceBackups({
  vault,
  backups,
  backupLimitMs = BACKUP_LIMIT_MS,
}: DeleteAllOptions): Promise<string | undefined> {
  const files = await vault.saveForCopy();
  const unsaved = files === 'saved' ? undefined : 'Your data could not be saved on this computer first.';
  let made: Awaited<ReturnType<Backups['run']>> | undefined;
  await atMost(backupLimitMs, backups.run('manual', unsaved).then((result) => (made = result)));
  if (!made?.ok) {
    broadcast('backup:changed', null);
    const why = made ? made.error : BACKUP_NO_ANSWER;
    return `Your earlier backups were not deleted, because a new one could not be made first. ${why}`;
  }
  const { id } = made.info;
  let problem: string | undefined = `${BACKUP_NO_ANSWER} Some of your earlier backups may still be there.`;
  const removal = async () => {
    problem = await backups
      .whileKeeping(id, () => backups.removeAll())
      .then(
        ({ kept }) => stillThere(kept - 1),
        async (error) => {
          console.error('Not every earlier backup could be deleted', codeOf(error));
          const left = await backups.list().catch(() => []);
          const reason = error instanceof PlainError ? error.message : 'Your earlier backups could not all be deleted.';
          return [reason, stillThere(left.filter((info) => info.id !== id).length)].filter(Boolean).join(' ');
        },
      );
    broadcast('backup:changed', null);
  };
  await atMost(backupLimitMs, removal());
  return problem;
}

function stillThere(count: number): string | undefined {
  if (count < 1) return undefined;
  const one = count === 1;
  return `${count} earlier ${one ? 'backup is' : 'backups are'} still in the backup folder, because you renamed ${one ? 'it' : 'them'} or ${one ? 'it' : 'they'} could not be deleted. ${one ? 'It still holds' : 'They still hold'} student data, so delete ${one ? 'it' : 'them'} yourself.`;
}
